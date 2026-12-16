// Requiere PG_BIN y el cliente pg de Node. Siempre crea su propio clúster sin TCP.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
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
    await control.query(`
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      create table gestion_producto_baf(producto_operacion_id bigint, estado_baf_id bigint);
      alter table operaciones add tipo text default 'PORTA', add grupo_operacion text;
      alter table operaciones add foreign key(cliente_id) references clientes(id), add foreign key(domicilio_id) references domicilios(id);
      alter table historial_correcciones_venta add foreign key(operacion_id) references operaciones(id_operacion) on delete cascade;
      alter table operacion_productos add responsable_id uuid;
    `)
    await control.query(readFileSync(new URL('../supabase/migrations/20261214210000_gestion_compartida_ventas.sql',import.meta.url),'utf8'))
    const firmas = await control.query(`select proname,encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex') as huella
      from pg_proc where pronamespace='public'::regnamespace and proname in ('guardar_gestion_producto_atomica','transferir_gestion_producto')`)
    // Huellas de pg_get_functiondef del diagnóstico real de PGL (PostgreSQL 17).
    assert.deepEqual(Object.fromEntries(firmas.rows.map(r=>[r.proname,r.huella])),{
      guardar_gestion_producto_atomica:'ca8b27124ab8ee88bc3da5125f69cd821f1fc64734e6555864ceb01b6e9f3875',
      transferir_gestion_producto:'4d791e55d65b048f8e544aa9b36d747477ff9075ae671502c3b1011096a3594a'
    })
    await control.query(`revoke execute on function guardar_gestion_producto_atomica from public,anon,authenticated;
      grant execute on function guardar_gestion_producto_atomica to service_role`)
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
    assert.equal((await control.query('select * from historial_correcciones_venta')).rowCount,5)
    assert.equal((await control.query('select * from correccion_privada.intentos')).rowCount,3)
    await control.query(`update profiles set rol='ADMIN';
      insert into profiles(id,rol,puede_gestionar_ventas) values ('00000000-0000-4000-8000-000000000003','VENDEDOR',true);
      update operaciones set grupo_operacion='grupo' where id_operacion='venta'`)
    const actor='00000000-0000-4000-8000-000000000001'
    await t.test('guardar_gestion_producto_atomica espera la corrección y revisa responsable',async()=>{
      await b.query('set role service_role')
      const [,error] = await simultaneas(()=>editar(a,crypto.randomUUID(),'venta','Ana','Eva'),
        ()=>b.query("select public.guardar_gestion_producto_atomica(1,'venta',$1,$2,$2,null,null,'{}')",[token,actor]))
      await b.query('set role authenticated')
      assert.match(error.message,/Responsable cambió/)
    })
    await t.test('transferir_gestion_producto espera la corrección y respeta el bloqueo de sesión',async()=>{
      const [,error] = await simultaneas(()=>editar(a,crypto.randomUUID(),'venta','Luz','Ana'),
        ()=>b.query("select public.transferir_gestion_producto(1,'00000000-0000-4000-8000-000000000003','prueba','venta',null)"))
      assert.match(error.message,/abierta en Gestión/)
    })
  } finally {
    await Promise.all(sesiones.map(s=>s.end()))
    if (activo) bin('pg_ctl','-m','fast','-w','stop')
    rmSync(dir,{recursive:true,force:true})
  }
})
