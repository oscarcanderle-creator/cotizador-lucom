-- Exclusivo para una base efímera vacía.
create role service_role;
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$select current_setting('prueba.usuario',true)::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
set prueba.usuario='00000000-0000-4000-8000-000000000001';
create table profiles(id uuid primary key default auth.uid(),rol text,activo bool default true,puede_gestionar_ventas bool,nombre text,vendedor text);
create table bloqueos_gestion(tipo_recurso text,recurso_clave text,usuario_id uuid,sesion_token uuid,vence_en timestamptz);
create table clientes(id bigint primary key,tipo_documento text check(tipo_documento in ('DNI','CUIT','LC','LE')),dni text not null,nombre text,apellido text,fecha_nacimiento date,email text,telefono text,telefono_alternativo text);
create table domicilios(id bigint primary key,cliente_id bigint not null references clientes(id) on delete cascade,calle_nro text,piso text,dpto text,entre_calles text,barrio text,localidad text,coordenadas text,datos_extras text);
create table operaciones(id_operacion text primary key,cliente_id bigint,domicilio_id bigint,origen_dato text);
create table operacion_productos(id bigint primary key,operacion_id text,activo bool,tipo_producto text,producto_id bigint,
 producto_snapshot text,origen_snapshot text,plan_snapshot text,precio_lista_snapshot numeric,descuento_snapshot numeric,
 precio_cliente_snapshot numeric,beneficios_snapshot text,updated_by uuid);
create table operacion_producto_movil(producto_operacion_id bigint primary key,numero_linea text,nim text,compania_actual text,
 modalidad_actual text, tipo_sim text,linea_titular boolean,es_fwa boolean,forma_pago_modem text,cuotas_modem int);
create table operacion_producto_baf(producto_operacion_id bigint primary key,modalidad_plan text,tv boolean,cantidad_decos int,horario_contacto text);
create table productos(id bigint primary key,activo bool,producto text,origen text,plan text,negocio text,catalogo_plan_id bigint,
 precio_lista numeric,descuento_normal numeric,precio_cliente numeric,beneficios text);
create table catalogo_planes_porta(id bigint primary key,activo bool,negocio text,disponible_porta bool,solo_linea_nueva bool,disponible_linea_nueva bool);
create table catalogo_modems_fwa(id bigint primary key,activo bool,orden int,max_cuotas_factura int);
create table gestion_producto_movil(producto_operacion_id bigint,estado_porta_id bigint);
create table estados_porta(id bigint,nombre text,codigo text);
create table solicitudes_correccion_venta(id bigint primary key,operacion_id text,estado text,observacion text,campo_referido text,valor_actual text,
 valor_sugerido text,resuelto_por uuid,resuelto_por_nombre text,resolucion_observacion text,resolved_at timestamptz);
create table historial_correcciones_venta(operacion_id text,producto_operacion_id bigint,solicitud_id bigint,tabla_origen text,
 campo text,valor_anterior text,valor_nuevo text,modificado_por uuid,modificado_por_nombre text,motivo text);
insert into profiles(rol,nombre) values ('ADMIN','Prueba');
insert into bloqueos_gestion values('VENTA','venta',auth.uid(),'00000000-0000-4000-8000-000000000002',now()+interval '1 hour');
insert into clientes(id,nombre,dni) values(6,'Ana','12345678');
insert into domicilios(id,cliente_id,piso) values(7,6,'1');
insert into operaciones values('venta',6,7,'Web');
insert into operacion_productos(id,operacion_id,activo,tipo_producto,producto_id,origen_snapshot) values(1,'venta',true,'PORTA',2,'PERSONAL');
insert into operacion_producto_movil(producto_operacion_id,compania_actual,modalidad_actual,tipo_sim) values(1,'PERSONAL','PRE','SIMCARD');
insert into productos(id,activo,producto,origen,plan,negocio,catalogo_plan_id,precio_cliente) values
 (2,false,'PORTABILIDAD','PERSONAL','4GB','MASIVO',null,250),(3,true,'PORTABILIDAD','MOVISTAR','7GB','MASIVO',4,400);
insert into catalogo_planes_porta values(4,true,'MASIVO',true,false,true);
insert into catalogo_modems_fwa values(1,true,1,12);
insert into solicitudes_correccion_venta(id,operacion_id,estado,campo_referido,valor_actual,valor_sugerido)
 values(1,'venta','PENDIENTE','movil.1.modalidad_actual','PRE','POS');
