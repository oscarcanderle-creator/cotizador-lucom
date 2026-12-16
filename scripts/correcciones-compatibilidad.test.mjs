import { readFileSync } from 'node:fs'
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { esquema, migracion, ejecutar, token, venta } from './fixtures/correcciones-venta.mjs'

const db = new PGlite()
after(()=>db.close())
const fila = async sql => (await db.query(sql)).rows[0]
const directa = (datos=venta) => ejecutar(db,'corregir_datos_venta',{
  p_operacion_id:'venta', p_clave:crypto.randomUUID(), p_sesion_token:token, p_datos:datos
})
const resolver = () => ejecutar(db,'resolver_correccion_venta',{
  p_operacion_id:'venta', p_clave:crypto.randomUUID(), p_solicitud_id:1, p_datos:{accion:'RESOLVER'}
})
const producto = (detalle,esperados,id=1,contratado=2) => ({id,contratado,detalle,esperados})

await db.exec(esquema)
await db.exec(readFileSync(new URL('./fixtures/compatibilidad-pgl.sql',import.meta.url),'utf8'))
venta.productos[0].oferta.precio_lista=500
await db.exec(`
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges grant execute on functions to anon, authenticated, service_role;
  alter default privileges grant select on tables to anon, authenticated, service_role;

`)
// Simular una concesión indirecta aislada justo antes del control final.
// El rol intermedio y todos los objetos deben desaparecer con el rollback.
for (const permiso of [
  'execute on function public.corregir_datos_venta(text,uuid,uuid,jsonb)',
  'execute on function public.resolver_correccion_venta(text,uuid,bigint,jsonb)',
  'usage on schema correccion_privada',
  'create on schema correccion_privada',
  'select on table correccion_privada.intentos',
  'update (resultado) on correccion_privada.intentos',
  'execute on function correccion_privada.fwa(text,text)'
]) test('Revierte la instalación si service_role hereda '+permiso,async()=>{
  const marca='do $verificar$'
  const instalacion=migracion.replace(marca,`
    create role acceso_indirecto;
    grant acceso_indirecto to service_role;
    grant ${permiso} to acceso_indirecto;
    ${marca}`)
  await assert.rejects(db.exec(instalacion),/Privilegios efectivos/)
  await db.exec('rollback')
  assert.deepEqual(await fila(`select to_regnamespace('correccion_privada') privado,
    to_regclass('correccion_privada.intentos') intentos,
    to_regprocedure('public.corregir_datos_venta(text,uuid,uuid,jsonb)') directa,
    to_regprocedure('public.resolver_correccion_venta(text,uuid,bigint,jsonb)') solicitud,
    to_regrole('acceso_indirecto') rol`),
    {privado:null,intentos:null,directa:null,solicitud:null,rol:null})
})

test('La migración aborta si anon hereda EXECUTE de authenticated',async()=>{
  await db.exec('grant authenticated to anon')
  await assert.rejects(db.exec(migracion),/Privilegios efectivos/)
  await db.exec('rollback')
  assert.equal((await fila("select to_regnamespace('correccion_privada') as privado")).privado,null)
  await db.exec('revoke authenticated from anon')
  await db.exec(migracion)
})

test('Privilegios predeterminados amplios quedan revocados para clientes',async()=>{
  for(const rol of ['anon','authenticated','service_role']) {
    assert.deepEqual(await fila(`select
      has_schema_privilege('${rol}','correccion_privada','USAGE,CREATE') as esquema,
      has_table_privilege('${rol}','correccion_privada.intentos','SELECT,UPDATE,INSERT,DELETE') as recibos,
      (select bool_or(has_function_privilege('${rol}',oid,'EXECUTE')) from pg_proc
        where pronamespace='correccion_privada'::regnamespace) as auxiliares`),
    {esquema:false,recibos:false,auxiliares:false})
  }
  await db.exec('set role anon')
  try {
    await assert.rejects(directa(),/permission denied/)
    await assert.rejects(resolver(),/permission denied/)
  } finally {await db.exec('reset role')}
})

// Restricciones representativas. No sustituyen las definiciones reales.
test('Venta Validada superior a int32, FK y estado nulo',async()=>{
  await db.exec(`
    alter table gestion_producto_movil disable trigger responsable_movil;
    insert into estados_porta values(4294967297,'Venta Validada','VALIDADO');
    insert into gestion_producto_movil values(1,4294967297);
    update profiles set rol='VENDEDOR',puede_gestionar_ventas=true;
  `)
  await assert.rejects(directa(),/Venta Validada/)
  await db.exec('update gestion_producto_movil set estado_porta_id=null; alter table gestion_producto_movil enable trigger responsable_movil')
  await directa({cliente:{apellido:'Nuevo'},esperados:{cliente:{id:6,apellido:null}}})
  assert.deepEqual(await fila("select valor_anterior,valor_nuevo from historial_correcciones_venta where campo='apellido'"),
    {valor_anterior:null,valor_nuevo:'Nuevo'})
})

test('Matriz de roles para las dos RPC, incluidas excepciones de Venta Validada',async()=>{
  for(const [rol,gestor,permite,sol] of [
    ['ADMIN',false,true,true],['SUPERVISOR',false,true,true],['BBOO',false,false,true],
    ['VENDEDOR',true,false,true],['VENDEDOR',false,false,false],['TERRENO',false,false,false],['CADETERIA',false,false,false]
  ]) {
    for(const [accion,ok] of [[directa,permite],[resolver,sol]]) {
      await db.exec(`begin; alter table gestion_producto_movil disable trigger responsable_movil; update gestion_producto_movil set estado_porta_id=4294967297; alter table gestion_producto_movil enable trigger responsable_movil;
        update profiles set rol='${rol}',puede_gestionar_ventas=${gestor}; set local role authenticated`)
      try {
        if (ok) assert.equal((await accion()).ok,true)
        else await assert.rejects(accion(),/permiso|Venta Validada/)
      } finally {await db.exec('rollback')}
    }
  }
  await db.exec("update profiles set rol='ADMIN'")
})

test('NOT NULL, FK de auditoría y trigger que modifica otro campo provocan rollback',async()=>{
  for(const [ddl,error] of [
    ['select 1',/not-null/],
    ['create table actores(id uuid primary key); alter table historial_correcciones_venta add foreign key(modificado_por) references actores(id) not valid',/foreign key/],
    [`create function desviar() returns trigger language plpgsql as $$
      begin new.barrio:='ajeno'; return new; end $$;
      create trigger desviar before update on domicilios for each row execute function desviar()`,/no solicitada/]
  ]) {
    await db.exec('begin; '+ddl+'; savepoint intento')
    const datos = structuredClone(venta)
    if (error.source==='not-null') {
      datos.cliente.dni=null
      datos.esperados.cliente.dni='12345678'
    }
    try {
      await assert.rejects(directa(datos),error)
      await db.exec('rollback to intento')
      assert.equal((await fila('select nombre from clientes')).nombre,'Ana')
      assert.equal((await fila('select piso from domicilios')).piso,'1')
      assert.equal((await fila("select count(*)::int n from historial_correcciones_venta where campo='nombre'")).n,0)
    } finally {await db.exec('rollback')}
  }
})

test('Cliente y domicilio compartidos cambian para ambas fichas y se auditan ambas operaciones',async()=>{
  await db.exec("begin; insert into operaciones values('segunda',6,7,'Otro')")
  try {
    await directa()
    const {rows} = await db.query(`select c.nombre,d.piso from operaciones o join clientes c on c.id=o.cliente_id
      join domicilios d on d.id=o.domicilio_id`)
    assert.deepEqual(rows,[{nombre:'Bea',piso:'2'},{nombre:'Bea',piso:'2'}])
    assert.deepEqual(await fila("select count(distinct (operacion_id,campo))::int n,bool_and(motivo like 'Operación de origen venta · %') origen from historial_correcciones_venta where campo in ('nombre','piso')"),{n:4,origen:true})
  } finally {await db.exec('rollback')}
})

test('BAF rechaza decos sin TV y fuera de rango, conserva datos históricos ajenos',async()=>{
  await db.exec(`begin; insert into operacion_productos(id,operacion_id,activo,tipo_producto,producto_id,producto_snapshot,plan_snapshot)
    values(8,'venta',true,'BAF',10,'INTERNET','100MB');
    insert into operacion_producto_baf(producto_operacion_id,tv,cantidad_decos) values(8,false,4)`)
  try {
    await directa({productos:[producto({horario_contacto:'Tarde'},{horario_contacto:null},8,10)]})
    for (const [tv,cantidad_decos] of [[false,1],[true,3],[true,-1]]) {
      await db.exec('savepoint intento')
      await assert.rejects(directa({productos:[producto({tv,cantidad_decos},{tv:false,cantidad_decos:4},8,10)]}),/Decos|check constraint/)
      await db.exec('rollback to intento')
    }
  } finally {await db.exec('rollback')}
})

test('PORTA controla NIM y permite intercambiar la titular en una sola transacción',async()=>{
  await db.exec(`begin; insert into operacion_productos(id,operacion_id,activo,tipo_producto,producto_id,producto_snapshot,plan_snapshot)
    values(9,'venta',true,'PORTA',2,'PORTABILIDAD','4GB');
    update operacion_producto_movil set linea_titular=true;
    insert into operacion_producto_movil(producto_operacion_id,nim,linea_titular) values(9,'1111111111',false)`)
  try {
    const quitar=producto({linea_titular:false},{linea_titular:true})
    for(const cambio of [quitar,producto({nim:'5111111111'},{nim:null}),producto({nim:'1111111111'},{nim:null})]) {
      await db.exec('savepoint intento')
      await assert.rejects(directa({productos:[cambio]}),/titular|NIM/)
      await db.exec('rollback to intento')
    }
    await directa({productos:[quitar,producto({linea_titular:true},{linea_titular:false},9)]})
    assert.equal(Number((await fila('select producto_operacion_id from operacion_producto_movil where linea_titular')).producto_operacion_id),9)
  } finally {await db.exec('rollback')}
})

test('Operación sin vínculos y domicilio de otro cliente no habilitan correcciones cruzadas',async()=>{
  for (const preparacion of [
    'update operaciones set cliente_id=null',
    'update operaciones set domicilio_id=null',
    "insert into clientes(id,dni) values(8,'22222222'); update domicilios set cliente_id=8"
  ]) {
    await db.exec('begin; '+preparacion)
    try { await assert.rejects(directa(),e=>e.code==='PT409') }
    finally {await db.exec('rollback')}
  }
})

test('La auditoría con FK exige un actor real y admite nulos en campos opcionales',async()=>{
  await db.exec("begin; insert into auth.users values ('00000000-0000-4000-8000-000000000003')")
  try {
    await directa({cliente:{nombre:null},esperados:{cliente:{id:6,nombre:'Ana'}}})
    assert.deepEqual(await fila("select valor_nuevo, producto_operacion_id, solicitud_id from historial_correcciones_venta where campo='nombre'"),
      {valor_nuevo:null,producto_operacion_id:null,solicitud_id:null})
    await assert.rejects(db.exec("update historial_correcciones_venta set modificado_por='00000000-0000-4000-8000-000000000004'"),/foreign key/)
  } finally {await db.exec('rollback')}
})

test('Ambas rutas conservan sus permisos con el RLS activo y disparadores de control',async()=>{
  for(const [rol,puede] of [['ADMIN',true],['SUPERVISOR',true],['VENDEDOR',true],['BBOO',false],['TERRENO',false],['CADETERIA',false]]) {
    await db.exec(`begin; update profiles set rol='${rol}',puede_gestionar_ventas=true; set local role authenticated`)
    try {
      if (puede) assert.equal((await directa()).ok,true)
      else await assert.rejects(directa(),/permiso/)
    } finally {await db.exec('rollback')}
  }
})

test('Privilegios de instalación y suspensión reversible sin perder recibos',async()=>{
  const firmas='public.corregir_datos_venta(text,uuid,uuid,jsonb),public.resolver_correccion_venta(text,uuid,bigint,jsonb)'
  const recibos=await fila('select count(*) n from correccion_privada.intentos')
  await db.exec('begin; revoke execute on function '+firmas+' from public,anon,authenticated,service_role')
  try {
    for(const rol of ['anon','authenticated','service_role']) {
      for(const firma of firmas.split('),').map(x=>x.endsWith(')')?x:x+')')) {
        assert.equal((await fila(`select has_function_privilege('${rol}','${firma}','EXECUTE') permitido`)).permitido,false)
      }
    }
    assert.deepEqual(await fila('select count(*) n from correccion_privada.intentos'),recibos)
  } finally {await db.exec('rollback')}
})

const vinculadas = `begin;
  insert into operaciones values ('final',6,7,'Web'),('solo_cliente',6,null,'Web'),
    ('solo_domicilio',null,7,'Web'),('ajena',null,null,'Web');
  update solicitudes_correccion_venta set campo_referido='domicilio.piso',valor_actual='1',valor_sugerido='2';
  insert into operacion_productos(id,operacion_id,activo,tipo_producto,producto_id,producto_snapshot,
    plan_snapshot,precio_lista_snapshot,responsable_id) values(22,'final',true,'PORTA',2,'PORTABILIDAD','4GB',350,auth.uid());
  insert into estados_porta values(87,'Venta Validada','VALIDADA');
  alter table gestion_producto_movil add column responsable_id uuid, add column fecha_porta timestamptz;
  alter table gestion_producto_movil disable trigger responsable_movil;
  insert into gestion_producto_movil(producto_operacion_id,estado_porta_id,responsable_id,fecha_porta)
    values(22,87,auth.uid(),'2025-05-10T12:00Z');
  alter table gestion_producto_movil enable trigger responsable_movil;`
const fichaFinal = () => fila(`select to_jsonb(o) venta,to_jsonb(p) producto,to_jsonb(g) gestion
  from operaciones o join operacion_productos p on p.operacion_id=o.id_operacion
  join gestion_producto_movil g on g.producto_operacion_id=p.id where o.id_operacion='final'`)

test('Las dos FK determinan historiales independientes y se conserva la gestión final completa',async()=>{
  await db.exec(vinculadas)
  try {
    const antes=await fichaFinal()
    await db.exec("update profiles set rol='VENDEDOR',puede_gestionar_ventas=true; set local role authenticated")
    await directa()
    await db.exec('reset role')
    assert.deepEqual(await fichaFinal(),antes)
    const {rows}=await db.query(`select campo,array_agg(operacion_id order by operacion_id) ids,
      bool_and(modificado_por=auth.uid() and created_at=now() and motivo like 'Operación de origen venta · %') autor,
      min(valor_anterior) anterior,min(valor_nuevo) nuevo from historial_correcciones_venta
      where created_at=now() and tabla_origen in ('clientes','domicilios') group by campo order by campo`)
    assert.deepEqual(rows,[
      {campo:'nombre',ids:['final','solo_cliente','venta'],autor:true,anterior:'Ana',nuevo:'Bea'},
      {campo:'piso',ids:['final','solo_domicilio','venta'],autor:true,anterior:'1',nuevo:'2'}
    ])
    assert.equal((await fila("select count(*)::int n from historial_correcciones_venta where operacion_id<>'venta' and producto_operacion_id is not null")).n,0)
  } finally {await db.exec('rollback')}
})

test('La resolución conserva la solicitud y su origen en cada venta vinculada',async()=>{
  await db.exec(vinculadas)
  try {
    await resolver()
    assert.deepEqual(await fila(`select array_agg(operacion_id order by operacion_id) ids from historial_correcciones_venta
      where solicitud_id=1 and motivo like 'Operación de origen venta · %' and campo='piso' and valor_nuevo='2'`),
      {ids:['final','solo_domicilio','venta']})
    assert.equal((await fila('select estado from solicitudes_correccion_venta')).estado,'RESUELTA')
  } finally {await db.exec('rollback')}
})

for (const [modo,guardar,fallo,error] of [
  ['directa',directa,"raise exception 'Auditoría vinculada fallida'",/Auditoría vinculada fallida/],
  ['solicitud',resolver,'return null',/historial completo/]
]) test('Fallo en el historial de otra operación revierte todo en '+modo,async()=>{
  await db.exec(vinculadas+`
    create function fallo_vinculada() returns trigger language plpgsql as $$
    begin
      if new.operacion_id='solo_domicilio' then ${fallo}; end if;
      return new;
    end $$;
    create trigger fallo before insert on historial_correcciones_venta for each row execute function fallo_vinculada();
    savepoint previo;`)
  try {
    const estado=()=>fila(`select (select nombre from clientes where id=6) nombre,(select piso from domicilios where id=7) piso,
      (select estado from solicitudes_correccion_venta where id=1) estado,
      (select count(*) from historial_correcciones_venta) historial,(select count(*) from correccion_privada.intentos) recibos`)
    const antes=await estado()
    await assert.rejects(guardar(),error)
    await db.exec('rollback to previo')
    assert.deepEqual(await estado(),antes)
  } finally {await db.exec('rollback')}
})
