-- Solo PGlite vacío. Fuentes mínimas para dependencias externas al DDL del buscador.
create role anon;
create role authenticated;
create role service_role;
create table operaciones(id_operacion text primary key,tipo text,cliente_id int,domicilio_id int,vendedor text,fecha_hora timestamptz);
create table clientes(id int primary key,dni text,telefono text,nombre text,apellido text);
create table domicilios(id int primary key,calle_nro text,piso text,dpto text,entre_calles text,barrio text,localidad text);
create table consultas(id text primary key,operacion_id text,cliente text,dni text,telefono text,domicilio text,entrecalles text,localidad text);
create table operacion_productos(id int primary key,operacion_id text,tipo_producto text,activo boolean);
create table operacion_producto_movil(producto_operacion_id int,nim text,numero_linea text);
create table operaciones_porta(operacion_id text,nim text,numero_linea text,es_linea_nueva boolean);
create table gestion_producto_baf(producto_operacion_id int,sds text,orden_trabajo text);
create table gestion_producto_movil(producto_operacion_id int,sds text,bboo_id int);
create table gestion_baf(operacion_id text,sds text,orden_trabajo text);
create table gestion_porta(operacion_id text,sds text,bboo_id int);
create table gestiones_entrega(operacion_id text,codigo_gestion text);
create table profiles(id int,vendedor text,nombre text);
create table historial_producto(producto_operacion_id int,fecha_hora timestamptz,tipo_accion text,rol_actor text);
create function gestion_ventas_consultas_v1() returns table(consulta_id text,fecha_ingreso timestamptz,
 tipo_codigo text,tipo text,estado text,vendedor text,responsable text,dni text,telefono text,domicilio text,
 localidad text,operacion_vinculada text,observaciones text) language sql stable as $$
 select id,'2026-04-01'::timestamptz,'PEDIDO','Pedido','Abierta','V','R',dni,telefono,domicilio,
 localidad,operacion_id,'' from consultas where id <> 'no-visible' $$;
create function gestion_ventas_texto_busqueda_v1(boolean) returns table(id text,registro text,texto text)
 language sql stable as $$ select id_operacion,'VENTA',lower(concat_ws(' ',id_operacion,vendedor,dni,telefono))
 from operaciones o left join clientes c on o.cliente_id=c.id
 union all select id,'CONSULTA',lower(cliente) from consultas where $1 $$;
create function gestion_ventas_responsable_v2(text) returns table(operacion_id text)
 language sql stable as $$ select id_operacion from operaciones where $1='R' $$;
create function gestion_ventas_estado_v2(text) returns table(operacion_id text)
 language sql stable as $$ select id_operacion from operaciones where $1='Abierta' $$;
create function gestion_ventas_estados_especificos_v1() returns table(operacion_id text,estado_baf text[],estado_vendedor text[],estado_bboo text[])
 language sql stable as $$ select id_operacion,array['Activo'],array['Vendido'],array['OK'] from operaciones $$;
create function gestion_ventas_condicion_movil_v1(text[],text,text,text,boolean) returns boolean
 language sql immutable as $$ select $3=any($1) $$;
create function gestion_ventas_condicion_v2(text,text,text,text,boolean) returns boolean
 language sql immutable as $$ select $2='es' and $1=$3 $$;
create function gestion_ventas_directa_v2(boolean,integer,integer) returns jsonb language sql stable as $$
 select jsonb_build_object('total',count(*),'pagina',$2,'por_pagina',$3,'total_paginas',1,
 'registros',jsonb_agg(jsonb_build_object('id',id_operacion,'registro','VENTA') order by fecha_hora desc)) from operaciones $$;

insert into clientes values (1,'20-12345678-3','(11) 5555-1234','José','Pérez'),(2,'00000999','1100000000','Otra','Persona');
insert into domicilios values (1,'Calle Sur 55',null,null,null,null,'Córdoba'),(2,'Norte 7',null,null,null,null,null);
insert into operaciones values
 ('HIST-MOVIL-009539','PORTA',1,1,'V','2026-01-01'),
 ('20260401-120000-123-12345678','BAF',2,2,'V','2026-03-01'),
 ('HIST-BAF-000123','BAF',1,2,'W','2026-02-01');
insert into consultas values ('C','HIST-MOVIL-009539','José Pérez','20123456783','1155551234','Calle Sur 55',null,'Córdoba'),
 ('no-visible',null,'José Pérez','20123456783',null,null,null,null);
insert into operacion_productos values (1,'20260401-120000-123-12345678','BAF',true),
 (2,'20260401-120000-123-12345678','PORTA',true),(3,'20260401-120000-123-12345678','LINEA_NUEVA',true),
 (4,'HIST-MOVIL-009539','PORTA',false);
insert into operacion_producto_movil values (2,'1112345678','1112345678'),(3,null,'1199999999'),(4,'999',null);
insert into operaciones_porta values ('HIST-MOVIL-009539','1177777777','1177777777',false),
 ('20260401-120000-123-12345678','888',null,false);
insert into gestion_producto_baf values (1,'S-123','OT-1');
insert into gestion_producto_movil values (2,'S-123',1),(3,'S-124',null);
insert into profiles values (1,'Operador',null);
insert into gestion_baf values ('HIST-BAF-000123','S-125','OT-2');
insert into gestion_porta values ('HIST-MOVIL-009539','S-126',null);
insert into gestiones_entrega values ('HIST-MOVIL-009539','GE-123'),('HIST-MOVIL-009539','GE-124');
insert into historial_producto values (1,'2026-03-05','MODIFICACION','ADMIN');
grant select on all tables in schema public to service_role;
