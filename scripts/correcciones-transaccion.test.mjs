import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { iniciar, ejecutar, token, venta } from './fixtures/correcciones-venta.mjs'
import { claveCorreccion } from '../lib/correccionVenta.ts'

const db = await iniciar()
after(()=>db.close())
const directa = (clave = crypto.randomUUID(), datos = venta, sesion = token) =>
  ejecutar(db,'corregir_datos_venta',{ p_operacion_id:'venta', p_clave:clave, p_sesion_token:sesion, p_datos:datos })
const solicitud = (clave = crypto.randomUUID(), accion='RESOLVER') =>
  ejecutar(db,'resolver_correccion_venta',{p_operacion_id:'venta',p_solicitud_id:1,p_clave:clave,p_datos:{accion}})
const fila = async sql => (await db.query(sql)).rows[0]
const tablas = ['clientes','domicilios','operaciones','operacion_productos','operacion_producto_movil',
  'operacion_producto_baf','historial_correcciones_venta','solicitudes_correccion_venta','correccion_privada.intentos']
const foto = () => fila('select '+tablas.map((t,i)=>'(select jsonb_agg(t) from '+t+' t) as t'+i).join(','))

// Los disparadores se instalan exclusivamente en la base efímera.
await db.exec(`
  create function provocar_fallo() returns trigger language plpgsql as $$
  begin
    if tg_table_name=current_setting('prueba.fallo',true) then
      if tg_table_name <> 'historial_correcciones_venta' or tg_op='INSERT' and
          to_jsonb(new)->>'campo'='modalidad_actual' then
        raise exception 'fallo inducido en %',tg_table_name;
      end if;
    end if;
    return new;
  end $$;
`+tablas.map(t=>'create trigger fallo after insert or update on '+t+' for each row execute function provocar_fallo();').join('\n'))

for (const [ruta,guardar,destinos] of [
  ['Directa',directa,['clientes','domicilios','operacion_productos','operacion_producto_movil','historial_correcciones_venta','intentos']],
  ['Solicitud',solicitud,['operacion_producto_movil','historial_correcciones_venta','solicitudes_correccion_venta','intentos']],
]) {
  for (const tabla of destinos) test(ruta+' revierte todo al fallar '+tabla,async()=>{
    const antes = await foto()
    await db.exec("set prueba.fallo='"+tabla+"'")
    try { await assert.rejects(guardar(),new RegExp('fallo inducido en '+tabla)) }
    finally { await db.exec("set prueba.fallo=''") }
    assert.deepEqual(await foto(),antes)
  })
}

test('Actor del JWT, permisos de ejecución y bloqueo vigente',async()=>{
  await db.exec('set role anon')
  await assert.rejects(directa(),/permission denied/)
  await db.exec('set role authenticated')
  await assert.rejects(db.query('select * from correccion_privada.intentos'),/permission denied/)
  await assert.rejects(directa(undefined,venta,crypto.randomUUID()),/Bloqueo/)
  await db.exec('reset role; update profiles set activo=false')
  await assert.rejects(solicitud(),/permiso/)
  await db.exec("update profiles set activo=true,rol='VENDEDOR',puede_gestionar_ventas=true; insert into estados_porta values(23,'Venta Validada','VALIDADO'); insert into gestion_producto_movil values(1,23)")
  await assert.rejects(directa(),/Venta Validada/)
  await db.exec("delete from gestion_producto_movil; update profiles set rol='ADMIN'; update bloqueos_gestion set vence_en=now()")
  await assert.rejects(directa(),/Bloqueo/)
  await db.exec("update bloqueos_gestion set vence_en=now()+interval '1 hour'")
})

test('Conflictos y campos ajenos revierten también el cliente ya escrito',async()=>{
  const antes = await foto()
  for (const modificar of [
    x=>x.esperados.domicilio.piso='viejo',
    x=>x.productos[0].detalle.responsable_id='otro',
    x=>x.productos[0].id=42,
    x=>x.productos[0].oferta.precio_cliente=600,
    x=>x.productos[0].contratado=77,
    x=>x.productos.push(x.productos[0]),
    x=>x.productos[0].esperados.modalidad_actual='POS',
  ]) {
    const datos = structuredClone(venta)
    modificar(datos)
    await assert.rejects(directa(undefined,datos))
    assert.deepEqual(await foto(),antes)
  }
})

test('Reintento directo tras pérdida de respuesta, sin duplicar auditoría',async()=>{
  const ref = {current:null}
  const clave = claveCorreccion(ref,venta)
  await db.exec('set role authenticated')
  const recibo = await directa(clave)
  assert.equal(recibo.ok,true)
  assert.deepEqual(await directa(claveCorreccion(ref,venta)),recibo)
  await assert.rejects(directa(clave,{}),/reutilizada/)
  assert.notEqual(claveCorreccion(ref,{}),clave)
  await db.exec('reset role')
  assert.equal(Number((await fila('select count(*) n from historial_correcciones_venta')).n),recibo.cambios)
  assert.equal((await fila('select nombre from clientes')).nombre,'Bea')
  assert.equal((await fila('select piso from domicilios')).piso,'2')
  assert.equal((await fila('select plan_snapshot from operacion_productos')).plan_snapshot,'7GB')
  await assert.rejects(solicitud(),/ya cambió/)
})

test('BBOO puede resolver pero no editar directamente. Resolución y rechazo son idempotentes',async()=>{
  await db.exec("update profiles set rol='BBOO'; update solicitudes_correccion_venta set campo_referido='Cliente — Nombre', valor_actual='Bea',valor_sugerido='Eva'")
  await assert.rejects(directa(),/permiso/)
  const clave = crypto.randomUUID()
  const recibo = await solicitud(clave)
  assert.deepEqual(await solicitud(clave),recibo)
  await assert.rejects(solicitud(),/procesada/)
  assert.equal((await fila('select estado from solicitudes_correccion_venta')).estado,'RESUELTA')
  assert.equal((await fila('select nombre from clientes')).nombre,'Eva')
  const antes = await fila('select count(*) from historial_correcciones_venta')
  await db.exec("update solicitudes_correccion_venta set estado='PENDIENTE'")
  const rechazo = crypto.randomUUID()
  assert.deepEqual(await solicitud(rechazo,'RECHAZAR'),await solicitud(rechazo,'RECHAZAR'))
  assert.equal((await fila('select estado from solicitudes_correccion_venta')).estado,'RECHAZADA')
  assert.deepEqual(await fila('select count(*) from historial_correcciones_venta'),antes)
})

test('BAF conserva el tipo booleano de TV y rechaza otra categoría sin dejar cambios', async()=>{
  await db.exec(`
    update profiles set rol='SUPERVISOR';
    insert into operacion_productos(id,operacion_id,activo,tipo_producto,producto_id)
      values(9,'venta',true,'BAF',10);
    insert into operacion_producto_baf(producto_operacion_id,tv,cantidad_decos) values(9,false,0);
  `)
  const datos = {productos:[{id:9,contratado:10,detalle:{tv:true,cantidad_decos:2},esperados:{tv:false,cantidad_decos:0}}]}
  const antes = await foto()
  await assert.rejects(directa(undefined,{productos:[{...datos.productos[0],producto_id:3,oferta:venta.productos[0].oferta}]}),/BAF/)
  assert.deepEqual(await foto(),antes)
  assert.equal((await directa(undefined,datos)).cambios,2)
  assert.deepEqual(await fila('select tv,cantidad_decos from operacion_producto_baf'),{tv:true,cantidad_decos:2})
})

test('Fallo después de escribir BAF revierte también los otros productos',async()=>{
  const datos = structuredClone(venta)
  datos.cliente.nombre='Lucía'
  datos.esperados.cliente.nombre='Eva'
  datos.esperados.domicilio.piso='2'
  datos.domicilio.piso='4'
  datos.productos=[{id:1,contratado:3,detalle:{tipo_sim:'ESIM'},esperados:{tipo_sim:'SIMCARD'}},
    {id:9,contratado:10,detalle:{tv:false},esperados:{tv:true}}]
  const antes = await foto()
  await db.exec("set prueba.fallo='operacion_producto_baf'")
  try { await assert.rejects(directa(undefined,datos),/fallo inducido en operacion_producto_baf/) }
  finally { await db.exec("set prueba.fallo=''") }
  assert.deepEqual(await foto(),antes)
})
