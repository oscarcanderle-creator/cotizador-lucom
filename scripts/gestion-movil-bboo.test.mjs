import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { esquema, token } from './fixtures/correcciones-venta.mjs'
import { ventaValidada, pinCerrado, movimientoBboo } from '../lib/gestionMovil.ts'

const leer = nombre => readFileSync(new URL('../supabase/migrations/'+nombre+'.sql',import.meta.url),'utf8')
const finales = ['Activa Nro Portado','Línea Nueva Activa','Cancelada','Rechazada']
test('PIN independiente, sin autoasignación por valores vacíos o iguales',()=>{
  assert.ok(ventaValidada({codigo:'VALIDACION'}))
  assert.ok(!pinCerrado({nombre:'Venta Validada'}))
  for(const nombre of finales) assert.ok(pinCerrado({nombre}))
  const actual={bboo_id:'otro',estado_bboo_id:null,sds:'123',pin_lnva_nro:'1'}
  assert.equal(movimientoBboo({bboo_id:'actor',estado_bboo_id:null,legajo_enviado:false},null),'ninguno')
  assert.equal(movimientoBboo({...actual,pin_lnva_nro:'2'},actual),'pin')
  assert.equal(movimientoBboo({...actual,pin_lnva_nro:'2',sds:'456'},actual),'gestion')
  assert.equal(movimientoBboo({estado_bboo_id:2},null),'gestion')
})

test('Protecciones de gestión sobre las RPC instaladas en PostgreSQL aislado', async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await db.exec(esquema)
  await db.exec(`
    create table gestion_producto_baf(producto_operacion_id bigint,estado_baf_id bigint);
    alter table operacion_productos add responsable_id uuid;
    create table estados_bboo(id int,nombre text,codigo text);
    alter table gestion_producto_movil add responsable_id uuid,add bboo_id uuid,add estado_bboo_id int,
      add pin_lnva_nro text,add updated_at timestamptz default now(),add updated_by uuid,
      add sim text,add plan_cargado text,add sds text,add spn text,add fecha_carga_stl timestamptz,
      add documentacion_dni boolean,add fecha_porta timestamptz,add observaciones_gestion text,
      add numero_seguimiento text,add id_envio text,add legajo_enviado boolean,add fecha_legajo_enviado timestamptz;
    create table gestion_porta(like gestion_producto_movil);
    insert into estados_porta values(23,'Venta Validada','VALIDACION');
    insert into gestion_producto_movil(producto_operacion_id,estado_porta_id,sim) values(1,23,'ESIM');
    insert into gestion_porta select * from gestion_producto_movil;
    update profiles set puede_gestionar_ventas=true;
  `)
  await db.exec(leer('20261214210000_gestion_compartida_ventas'))
  const proteccion=leer('20261211150000_reasignacion_bboo')
  await db.exec(proteccion.slice(proteccion.indexOf('CREATE FUNCTION public.proteger_bboo_asignado'),proteccion.lastIndexOf('COMMIT;')))
  await db.exec(leer('20261217100000_gestion_movil_bboo'))
  const guardar=async (payload,sesion=token)=>(await db.query(`
    select guardar_gestion_producto_atomica(1,'venta',$1,auth.uid(),p.responsable_id,p.responsable_id,g.updated_at,$2) as guardado
    from operacion_productos p join gestion_producto_movil g on g.producto_operacion_id=p.id
  `,[sesion,payload])).rows[0].guardado
  for(const tipo of ['PORTA','LINEA_NUEVA']) {
    for(const responsable of ['auth.uid()',"'"+token+"'"]) {
      await t.test(tipo+' validada deniega incluso al gestor asignado '+responsable,async()=>{
        await db.exec(`update profiles set rol='VENDEDOR'; update operacion_productos set tipo_producto='${tipo}', responsable_id=${responsable}`)
        await assert.rejects(guardar({sim:'otro'}),responsable==='auth.uid()'?/Venta Validada/:/otro Responsable/)
        await assert.rejects(db.exec("update gestion_porta set sim='otro'"),/Venta Validada/)
      })
    }
  }
  for(const rol of ['ADMIN','SUPERVISOR']) await t.test(rol+' conserva edición',async()=>{
    await db.exec(`update profiles set rol='${rol}'; update gestion_porta set sim='${rol}'`)
    assert.equal((await guardar({sim:rol})).sim,rol)
  })
  await db.exec("update profiles set rol='BBOO'")
  await t.test('PIN sin asignación y bloqueo obligatorio',async()=>{
    await assert.rejects(guardar({pin_lnva_nro:'0'},crypto.randomUUID()),/bloqueo/)
    await db.exec("update gestion_porta set pin_lnva_nro='123',bboo_id=auth.uid()")
    assert.equal((await db.query('select bboo_id from gestion_porta')).rows[0].bboo_id,null)
    const g=await guardar({pin_lnva_nro:'123'})
    assert.equal(g.bboo_id,null)
    assert.equal(g.estado_bboo_id,null)
    assert.equal(g.pin_lnva_nro,'123')
    assert.equal(g.responsable_id,token)
  })
  await t.test('Gestión efectiva asigna y PIN ajeno conserva todo lo demás',async()=>{
    const actor='00000000-0000-4000-8000-000000000001'
    assert.equal((await guardar({bboo_id:actor,estado_bboo_id:12})).bboo_id,actor)
    await assert.rejects(db.exec(`update gestion_producto_movil set bboo_id='${token}'`),/Reasignar BBOO/)
    await db.exec(`begin; set local pgl.transferencia_bboo_autorizada='si';
      update gestion_producto_movil set bboo_id='${token}';
      update gestion_porta set bboo_id='${token}',estado_bboo_id=12; commit`)
    const g=await guardar({pin_lnva_nro:'567'})
    assert.equal(g.bboo_id,token)
    assert.equal(g.estado_bboo_id,12)
    assert.equal(g.pin_lnva_nro,'567')
    assert.equal(g.sim,'SUPERVISOR')
    await assert.rejects(guardar({pin_lnva_nro:'0',sim:'otro'}),/otro BBOO/)
    await db.exec("update gestion_porta set pin_lnva_nro='567'")
    await assert.rejects(db.exec("update gestion_porta set sim='otro'"),/otro BBOO/)
  })
  for(const nombre of finales) await t.test(nombre+' impide cambios de PIN',async()=>{
    await db.exec(`delete from estados_bboo; insert into estados_bboo values (12,'${nombre}',null);
      update profiles set rol='ADMIN'; update gestion_porta set estado_bboo_id=12; update profiles set rol='BBOO'`)
    await assert.rejects(guardar({pin_lnva_nro:'0'}),/estado final/)
    await assert.rejects(db.exec("update gestion_porta set pin_lnva_nro='0'"),/estado final/)
  })
})

test('Rutas reales con cliente simulado. Tomar, cancelar, guardar, auditar y asignar',async()=>{
  const ts=(await import('typescript')).default
  const tablas={
    profiles:{rol:'BBOO',activo:true,puede_gestionar_ventas:true},
    operaciones_porta:{es_linea_nueva:false},
    gestion_porta:{estado_porta_id:23,estados_porta:{nombre:'Venta Validada'},bboo_id:'otro',sim:'ESIM'},
    operaciones:{tipo:'PORTA',id_operacion:'venta'},
    operacion_productos:{id:1,tipo_producto:'PORTA',responsable_id:'vendedor'},
    gestion_producto_movil:{estado_porta_id:23,estados_porta:{nombre:'Venta Validada'},bboo_id:null},
    operacion_producto_movil:{tipo_sim:'ESIM'},
    estados_porta:{nombre:'Venta Validada'},
    estados_bboo:{nombre:'En proceso'}
  }
  const llamadas=[], auditoria=[]
  const cliente={
    auth:{getUser:()=>({data:{user:{id:'actor'}}})},
    from(tabla){
      assert.ok(tabla in tablas || tabla.startsWith('historial_'),tabla)
      const fila={data:tablas[tabla]}
      return {
        limit:()=>({data:[]}),select(){return this},eq(){return this},single:()=>fila,maybeSingle:()=>fila,
        in:()=>({data:[]}),
        insert:filas=>{auditoria.push(...filas);return {}}
      }
    },
    rpc(nombre,args){
      llamadas.push(nombre)
      if(nombre==='super_guardar_gestion_porta'){
        assert.equal(args.p_bboo_id,'otro')
        assert.equal(args.p_estado_porta_id,23)
        assert.equal(args.p_estado_bboo_id,null)
        assert.equal(args.p_sim,'ESIM')
        assert.equal(args.p_pin_lnva_nro,'999')
        return {error:null}
      }
      if(nombre==='guardar_gestion_producto_atomica'){
        assert.equal(args.p_responsable_nuevo,'vendedor')
        tablas.gestion_producto_movil={...tablas.gestion_producto_movil,...args.p_payload}
        return {data:tablas.gestion_producto_movil}
      }
      return {data:nombre==='validar_bloqueo_gestion'?true:{adquirido:true,liberado:true}}
    }
  }
  const modulos={
    '@/lib/simDespacho':await import('../lib/simDespacho.ts'),
    '@/lib/validarSim':await import('../lib/validarSim.ts'),
    'next/server':{NextResponse:Response},
    '@/lib/gestionMovil':{ventaValidada,pinCerrado,movimientoBboo},
    '@/lib/liberarBloqueoVenta':await import('../lib/liberarBloqueoVenta.ts'),
    '../../../../utils/supabase/admin':{createAdminClient:()=>cliente},
    '../../../../utils/supabase/server':{createClient:()=>cliente}
  }
  function ruta(nombre){
    const src=readFileSync(new URL('../app/api/gestion/'+nombre+'/route.ts',import.meta.url),'utf8')
    const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
    const api={}
    new Function('exports','require',js)(api,k=>modulos[k]??{})
    return datos=>api.POST({json:async()=>({tipo:'PORTA',tipo_recurso:'VENTA',operacion_id:'venta',producto_operacion_id:1,
      recurso_clave:'venta',sesion_token:token,...datos})})
  }
  const bloquear=ruta('bloqueo'), guardar=ruta('venta')
  for(const accion of ['ADQUIRIR','LIBERAR','ADQUIRIR'])
    assert.equal((await bloquear({accion,autoasignar_gestion:true})).status,200)
  assert.equal((await guardar({estado_bboo_id:null,pin_lnva_nro:null})).status,200)
  assert.ok(!llamadas.includes('guardar_gestion_producto_atomica'))
  assert.equal((await guardar({pin_lnva_nro:'123'})).status,200)
  assert.equal(tablas.gestion_producto_movil.bboo_id,null)
  assert.deepEqual(auditoria.map(a=>a.campo),['PIN / LNVA NRO'])
  tablas.gestion_producto_movil.bboo_id='otro'
  assert.equal((await guardar({pin_lnva_nro:'456'})).status,200)
  assert.equal(tablas.gestion_producto_movil.bboo_id,'otro')
  assert.equal((await guardar({pin_lnva_nro:'789',estado_bboo_id:3})).status,403)
  assert.equal(tablas.gestion_producto_movil.pin_lnva_nro,'456')
  tablas.gestion_producto_movil.bboo_id=null
  assert.equal((await guardar({pin_lnva_nro:'456',estado_bboo_id:3})).status,200)
  assert.equal(tablas.gestion_producto_movil.bboo_id,'actor')
  tablas.operacion_producto_movil.tipo_sim='SIMCARD'
  tablas.medios_despacho_chip={nombre:'Andreani'}
  assert.equal((await guardar({medio_despacho_chip_id:7,sim:'999999999999',estado_bboo_id:3,numero_seguimiento:'ABC'})).status,200)
  assert.equal(tablas.gestion_producto_movil.sim,null)
  assert.equal(tablas.gestion_producto_movil.numero_seguimiento,'ABC')
  const legacy={producto_operacion_id:null,pin_lnva_nro:'999'}
  assert.equal((await guardar(legacy)).status,200)
  assert.ok(llamadas.includes('super_guardar_gestion_porta'))
  assert.equal((await guardar({...legacy,sim:'distinto'})).status,403)
  tablas.profiles.rol='VENDEDOR'
  assert.equal((await guardar(legacy)).status,403)
  for(const tipo of ['PORTA','LINEA_NUEVA']){
    tablas.operacion_productos.tipo_producto=tipo
    for(const id of ['actor','otro']){
      tablas.operacion_productos.responsable_id=id
      assert.equal((await guardar({estado_porta_id:null})).status,403)
    }
  }
})
