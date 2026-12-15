// Requiere PG_BIN y el cliente pg de Node. Siempre crea su propio clúster sin TCP.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { setTimeout as esperar } from 'node:timers/promises'
import { esquema, migracion, token, ejecutar } from './fixtures/correcciones-venta.mjs'

test('Dos sesiones PostgreSQL independientes serializan las correcciones', {
  skip: process.env.PG_BIN ? false : 'Definí PG_BIN para ejecutar la prueba con PostgreSQL local',
}, async t=>{
  const {Client} = createRequire(import.meta.url)('pg')
  const dir = mkdtempSync(join(tmpdir(),'pgl-tx-'))
  const bin = (programa,...args)=>execFileSync(join(process.env.PG_BIN,programa),['-D',dir,...args])
  const sesiones = []
  let activo = false
  try {
    bin('initdb','-U','postgres','-A','trust','--no-locale','-E','UTF8')
    bin('pg_ctl','-l',join(dir,'prueba.log'),'-o',`-k '${dir}' -h ''`,'-w','start')
    activo = true
    for (let i=0;i<3;i++) {
      const db = new Client({host:dir,port:5432,database:'postgres',user:'postgres',ssl:false})
      await db.connect()
      sesiones.push(db)
      await db.query("set prueba.usuario='00000000-0000-4000-8000-000000000001'; set statement_timeout='8s'")
    }
    const [a,b,control] = sesiones
    await control.query(esquema)
    await control.query(migracion)
    await control.query(`insert into operaciones values ('otra',6,7,'Web');
      insert into bloqueos_gestion select tipo_recurso,'otra',usuario_id,sesion_token,vence_en from bloqueos_gestion`)
    for (const db of [a,b]) await db.query('set role authenticated')
    const editar = (db,clave,venta,nombre,anterior) => ejecutar(db,'corregir_datos_venta',{
      p_operacion_id:venta,p_clave:clave,p_sesion_token:token,
      p_datos:{cliente:{nombre},esperados:{cliente:{id:6,nombre:anterior}}}
    })
    const resolver = db=>ejecutar(db,'resolver_correccion_venta',{
      p_operacion_id:'venta',p_solicitud_id:1,p_clave:crypto.randomUUID(),p_datos:{accion:'RESOLVER'}
    })

    async function simultaneas(primera,segunda) {
      await a.query('begin')
      const recibo = await primera()
      const resultado = segunda().catch(e=>e)
      let bloqueada = false
      for(let i=0;i<100;i++) {
        const {rows} = await control.query('select $1::int=any(pg_blocking_pids($2)) as espera',[a.processID,b.processID])
        if (rows[0].espera) { bloqueada=true; break }
        await esperar(10)
      }
      await a.query('commit')
      assert.ok(bloqueada,'La segunda sesión debió esperar a la primera')
      return [recibo,await resultado]
    }

    await t.test('misma clave devuelve un solo recibo',async()=>{
      const clave = crypto.randomUUID()
      const [uno,dos] = await simultaneas(()=>editar(a,clave,'venta','Bea','Ana'),()=>editar(b,clave,'venta','Bea','Ana'))
      assert.deepEqual(uno,dos)
    })
    await t.test('dos ventas de un mismo cliente no pisan la edición confirmada',async()=>{
      const [,otro] = await simultaneas(()=>editar(a,crypto.randomUUID(),'venta','Eva','Bea'),
        ()=>editar(b,crypto.randomUUID(),'otra','Luz','Bea'))
      assert.equal(otro.code,'PT409')
      assert.equal((await control.query('select nombre from clientes')).rows[0].nombre,'Eva')
    })
    await t.test('solicitud resuelta una sola vez',async()=>{
      const [,otro] = await simultaneas(()=>resolver(a),()=>resolver(b))
      assert.equal(otro.code,'PT409')
      assert.equal((await control.query('select * from historial_correcciones_venta where solicitud_id=1')).rowCount,1)
    })
    await t.test('Venta Validada concurrente se comprueba después de adquirir el bloqueo',async()=>{
      await control.query("update profiles set rol='VENDEDOR',puede_gestionar_ventas=true; insert into estados_porta values(23,'Venta Validada','VALIDADO')")
      await a.query('reset role')
      const [,otro] = await simultaneas(async()=>{
        await a.query("select pg_advisory_xact_lock(hashtextextended('VENTA:venta',0))")
        await a.query('insert into gestion_producto_movil values(1,23)')
      },()=>editar(b,crypto.randomUUID(),'venta','Lucía','Eva'))
      assert.equal(otro.code,'PT409')
      assert.match(otro.message,/Venta Validada/)
      assert.equal((await control.query('select nombre from clientes')).rows[0].nombre,'Eva')
    })
    assert.equal((await control.query('select * from historial_correcciones_venta')).rowCount,3)
    assert.equal((await control.query('select * from correccion_privada.intentos')).rowCount,3)
  } finally {
    await Promise.all(sesiones.map(s=>s.end()))
    if (activo) bin('pg_ctl','-m','fast','-w','stop')
    rmSync(dir,{recursive:true,force:true})
  }
})
