-- Sólo para la instancia sintética, tras correcciones-venta.sql.
-- Subconjunto de restricciones y columnas del CSV que intervienen en las escrituras.
create table auth.users(id uuid primary key);
insert into auth.users values(auth.uid());
update profiles set puede_gestionar_ventas=false;
alter table profiles add column dni_vendedor varchar(8),
  add foreign key(id) references auth.users(id) on delete cascade,
  alter rol set not null, alter activo set not null, alter puede_gestionar_ventas set not null,
  add check(rol in ('ADMIN','SUPERVISOR','VENDEDOR','BBOO','TERRENO','CADETERIA'));
alter table bloqueos_gestion add unique(tipo_recurso,recurso_clave),
  add foreign key(usuario_id) references auth.users(id) on delete cascade;
alter table operaciones add foreign key(cliente_id) references clientes(id),
  add foreign key(domicilio_id) references domicilios(id);
update productos set precio_lista=500;
insert into productos(id,activo,producto,origen,plan,negocio,precio_lista)
  values(10,true,'INTERNET','BAF','100MB','MASIVO',500);
alter table productos alter precio_lista set not null,alter plan set not null,alter producto set not null,
  add check(negocio in ('MASIVO','PYME')),add unique(negocio,producto,origen,plan),
  add foreign key(catalogo_plan_id) references catalogo_planes_porta(id);
alter table catalogo_modems_fwa add check(max_cuotas_factura between 1 and 60);
update operacion_productos set producto_snapshot='PORTABILIDAD',plan_snapshot='4GB',precio_lista_snapshot=500;
alter table operacion_productos add column responsable_id uuid references profiles(id) on delete set null,
  add foreign key(operacion_id) references operaciones(id_operacion) on delete cascade,
  add foreign key(producto_id) references productos(id) on delete restrict,
  add foreign key(updated_by) references profiles(id) on delete set null,
  alter producto_id set not null,alter producto_snapshot set not null,alter plan_snapshot set not null,
  alter precio_lista_snapshot set not null,alter precio_lista_snapshot set default 0,
  add check(tipo_producto in ('PORTA','LINEA_NUEVA','FWA','BAF','TV','PACK','DECO'));
create unique index un_baf_por_operacion on operacion_productos(operacion_id) where tipo_producto='BAF';
update operacion_producto_movil set es_fwa=false,linea_titular=true;
alter table operacion_producto_movil alter es_fwa set not null,alter es_fwa set default false,
  alter linea_titular set not null,alter linea_titular set default false,
  add foreign key(producto_operacion_id) references operacion_productos(id) on delete cascade,
  add check(cuotas_modem between 1 and 60),add check(forma_pago_modem in ('CONTRA_FACTURA','EFECTIVO','TARJETA')),
  add check(modalidad_actual in ('PRE','POS')),add check(tipo_sim in ('ESIM','SIMCARD'));
alter table operacion_producto_baf alter tv set not null,alter cantidad_decos set not null,
  add check(cantidad_decos>=0),add foreign key(producto_operacion_id) references operacion_productos(id) on delete cascade;
alter table estados_porta add primary key(id),alter codigo set not null,alter nombre set not null,add unique(codigo);
alter table gestion_producto_movil add unique(producto_operacion_id),
  add foreign key(producto_operacion_id) references operacion_productos(id) on delete cascade,
  add foreign key(estado_porta_id) references estados_porta(id) on delete set null,add column bboo_id uuid;
alter table solicitudes_correccion_venta alter estado set not null, add check(estado in ('PENDIENTE','RESUELTA','RECHAZADA')),
  add foreign key(operacion_id) references operaciones(id_operacion) on delete cascade,
  add foreign key(resuelto_por) references auth.users(id);
alter table historial_correcciones_venta add column id bigserial primary key,
  add column created_at timestamptz not null default now(), alter operacion_id set not null,alter campo set not null,
  alter tabla_origen set not null, alter modificado_por set not null,
  add foreign key(modificado_por) references auth.users(id),
  add foreign key(operacion_id) references operaciones(id_operacion) on delete cascade,
  add foreign key(producto_operacion_id) references operacion_productos(id) on delete set null,
  add foreign key(solicitud_id) references solicitudes_correccion_venta(id) on delete set null;
-- Detectar invocaciones inesperadas. No imitan los cuerpos de las funciones instaladas.
create table gestion_producto_baf(producto_operacion_id bigint,estado_baf_id bigint);
create table estados_baf(id bigint primary key);
create function disparador_prohibido() returns trigger language plpgsql as $$
begin raise exception 'Se disparó %',tg_name; end $$;
create trigger fecha before insert or update on gestion_producto_baf for each row execute function disparador_prohibido();
create trigger responsable_baf before insert or update on gestion_producto_baf for each row execute function disparador_prohibido();
create trigger bboo before update of bboo_id on gestion_producto_movil for each row execute function disparador_prohibido();
create trigger responsable_movil before insert or update on gestion_producto_movil for each row execute function disparador_prohibido();
create trigger responsable before update of responsable_id on operacion_productos for each row execute function disparador_prohibido();
create trigger dni after update of dni_vendedor on profiles for each row when (old.dni_vendedor is distinct from new.dni_vendedor) execute function disparador_prohibido();
grant all on all tables in schema public to anon,authenticated,service_role;
revoke all on bloqueos_gestion from anon,authenticated;
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='public' loop
    execute format('alter table public.%I enable row level security',t);
  end loop;
end $$;
