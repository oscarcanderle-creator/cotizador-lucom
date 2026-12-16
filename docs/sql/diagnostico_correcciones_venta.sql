-- Diagnóstico previo a 20261215110000_correcciones_venta_atomicas.sql.
-- Ejecutar completo en Supabase SQL Editor y exportar el único resultado como CSV.
-- Sólo metadatos de pg_catalog. No se invocan RPC ni se leen filas de la aplicación.
-- Los tipos de referencia corresponden al ensayo sintético. REVISAR TIPO no
-- implica incompatibilidad automática. PREVISTO indica un objeto nuevo.
-- Las ACL muestran concesiones explícitas o predeterminadas. Los permisos
-- efectivos incluyen herencia. Las políticas RLS se evalúan por separado.
with
referencia(tabla, columnas) as (values
  ('profiles', 'id:uuid,rol:text,activo:boolean,puede_gestionar_ventas:boolean,nombre:text,vendedor:text'),
  ('bloqueos_gestion', 'tipo_recurso:text,recurso_clave:text,usuario_id:uuid,sesion_token:uuid,vence_en:timestamp with time zone'),
  ('clientes', 'id:bigint,tipo_documento:text,dni:text,nombre:text,apellido:text,fecha_nacimiento:date,email:text,telefono:text,telefono_alternativo:text'),
  ('domicilios', 'id:bigint,cliente_id:bigint,calle_nro:text,piso:text,dpto:text,entre_calles:text,barrio:text,localidad:text,coordenadas:text,datos_extras:text'),
  ('operaciones', 'id_operacion:text,cliente_id:bigint,domicilio_id:bigint,origen_dato:text'),
  ('operacion_productos', 'id:bigint,operacion_id:text,activo:boolean,tipo_producto:text,producto_id:bigint,producto_snapshot:text,origen_snapshot:text,plan_snapshot:text,precio_lista_snapshot:numeric,descuento_snapshot:numeric,precio_cliente_snapshot:numeric,beneficios_snapshot:text,updated_by:uuid'),
  ('operacion_producto_movil', 'producto_operacion_id:bigint,numero_linea:text,nim:text,compania_actual:text,modalidad_actual:text,tipo_sim:text,linea_titular:boolean,es_fwa:boolean,forma_pago_modem:text,cuotas_modem:integer'),
  ('operacion_producto_baf', 'producto_operacion_id:bigint,modalidad_plan:text,tv:boolean,cantidad_decos:integer,horario_contacto:text'),
  ('productos', 'id:bigint,activo:boolean,producto:text,origen:text,plan:text,negocio:text,catalogo_plan_id:bigint,precio_lista:numeric,descuento_normal:numeric,precio_cliente:numeric,beneficios:text'),
  ('catalogo_planes_porta', 'id:bigint,activo:boolean,negocio:text,disponible_porta:boolean,solo_linea_nueva:boolean,disponible_linea_nueva:boolean'),
  ('catalogo_modems_fwa', 'id:bigint,activo:boolean,orden:integer,max_cuotas_factura:integer'),
  ('gestion_producto_movil', 'producto_operacion_id:bigint,estado_porta_id:bigint'),
  ('estados_porta', 'id:bigint,nombre:text,codigo:text'),
  ('solicitudes_correccion_venta', 'id:bigint,operacion_id:text,estado:text,observacion:text,campo_referido:text,valor_actual:text,valor_sugerido:text,resuelto_por:uuid,resuelto_por_nombre:text,resolucion_observacion:text,resolved_at:timestamp with time zone'),
  ('historial_correcciones_venta', 'operacion_id:text,producto_operacion_id:bigint,solicitud_id:bigint,tabla_origen:text,campo:text,valor_anterior:text,valor_nuevo:text,modificado_por:uuid,modificado_por_nombre:text,motivo:text')
),
objetivos(esquema,tabla) as (
  select 'public',tabla from referencia
  union all values ('correccion_privada','intentos'),('public','gestion_producto_baf'),('public','estados_baf')
),
roles as (
  select oid,rolname from pg_catalog.pg_roles where rolname in ('anon','authenticated','service_role','postgres',current_user)
),
esquemas as (
  select * from pg_catalog.pg_namespace where nspname in ('public','auth','correccion_privada')
),
tablas as (
  select o.*,o.esquema||'.'||o.tabla as objeto,c.oid,c.relkind,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity
  from objetivos o left join esquemas n on n.nspname=o.esquema
  left join pg_catalog.pg_class c on c.relnamespace=n.oid and c.relname=o.tabla
),
esperadas as (
  select tabla,split_part(x,':',1) as columna,split_part(x,':',2) as tipo
  from referencia cross join lateral unnest(string_to_array(columnas,',')) x
),
actuales as (
  select t.tabla,a.attname::text as columna,pg_catalog.format_type(a.atttypid,a.atttypmod) as tipo,
    a.attnum,a.attnotnull,a.attidentity,a.attgenerated,a.attacl,a.atthasdef,a.atttypid
  from tablas t join pg_catalog.pg_attribute a on a.attrelid=t.oid and a.attnum>0 and not a.attisdropped
),
disparadores as (
  select t.objeto,g.* from tablas t join pg_catalog.pg_trigger g on g.tgrelid=t.oid
  where not g.tgisinternal
),
firmas(esquema,nombre,nueva) as (values
  ('auth','uid',false),('auth','jwt',false),
  ('public','guardar_gestion_producto_atomica',false),('public','transferir_gestion_producto',false),
  ('public','adquirir_bloqueo_gestion',false),('public','validar_bloqueo_gestion',false),
  ('public','corregir_datos_venta',true),('public','resolver_correccion_venta',true)
),
funciones as (
  select n.nspname as esquema,p.*,n.nspname||'.'||p.proname||'('||
    pg_catalog.pg_get_function_identity_arguments(p.oid)||')' as objeto
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where p.prokind='f' and (
    exists(select from firmas f where f.esquema=n.nspname and f.nombre=p.proname)
    or p.oid in (select tgfoid from disparadores)
    or n.nspname='correccion_privada'
    or (n.nspname='public' and p.proname ~ '(bloqueo_gestion|gestion_producto|correccion_venta|corregir_datos_venta)')
  )
),
informe(seccion,objeto,estado,detalle) as (
  select '01 esquema',s.nombre,
    case when n.oid is null then case when s.nombre='correccion_privada' then 'PREVISTO' else 'FALTA' end
         when s.nombre='correccion_privada' then 'REVISAR EXISTENTE' else 'PRESENTE' end,
    jsonb_build_object('propietario',pg_catalog.pg_get_userbyid(n.nspowner),'acl',coalesce(n.nspacl,acldefault('n',n.nspowner)),
      'permisos',(select jsonb_object_agg(r.rolname,jsonb_build_object(
        'uso',has_schema_privilege(r.oid,n.oid,'USAGE'),'crear',has_schema_privilege(r.oid,n.oid,'CREATE'))) from roles r))
  from (values ('public'),('auth'),('correccion_privada')) s(nombre)
  left join esquemas n on n.nspname=s.nombre
  union all
  select '02 tabla',t.objeto,
    case when t.oid is null then case when esquema='correccion_privada' then 'PREVISTO' else 'FALTA' end
         when relkind not in ('r','p') then 'REVISAR CLASE' else 'PRESENTE' end,
    jsonb_build_object('clase',relkind,'propietario',pg_get_userbyid(relowner),'rls',relrowsecurity,
      'rls_forzado',relforcerowsecurity,'acl',coalesce(relacl,acldefault('r',relowner)),
      'permisos',(select jsonb_object_agg(r.rolname,jsonb_build_object(
        'leer',has_table_privilege(r.oid,t.oid,'SELECT'),'insertar',has_table_privilege(r.oid,t.oid,'INSERT'),
        'editar',has_table_privilege(r.oid,t.oid,'UPDATE'),'borrar',has_table_privilege(r.oid,t.oid,'DELETE'))) from roles r))
  from tablas t
  union all
  select '03 columna',t.objeto||'.'||coalesce(e.columna,a.columna),
    case when a.columna is null then 'FALTA' when e.columna is null then 'ADICIONAL'
         when e.tipo<>a.tipo then 'REVISAR TIPO' else 'COINCIDE' end,
    jsonb_build_object('referencia',e.tipo,'real',a.tipo,'posicion',a.attnum,'no_nula',a.attnotnull,
      'tiene_default',a.atthasdef,'identidad',a.attidentity,'generada',a.attgenerated,'acl',a.attacl,
      'enum',(select jsonb_agg(en.enumlabel order by en.enumsortorder) from pg_catalog.pg_enum en where en.enumtypid=a.atttypid))
  from esperadas e full join actuales a using(tabla,columna)
  join tablas t on t.tabla=coalesce(e.tabla,a.tabla)
  union all
  select '04 restricción',t.objeto||'.'||k.conname,case when k.convalidated then 'VALIDADA' else 'SIN VALIDAR' end,
    jsonb_build_object('tipo',k.contype,'definicion',pg_get_constraintdef(k.oid,true),
      'diferible',k.condeferrable,'diferida',k.condeferred)
  from tablas t join pg_catalog.pg_constraint k on k.conrelid=t.oid
  union all
  select '05 índice',t.objeto||'.'||i.relname,case when x.indisvalid and x.indisready then 'VÁLIDO' else 'REVISAR' end,
    jsonb_build_object('unico',x.indisunique,'primario',x.indisprimary,'definicion',pg_get_indexdef(i.oid))
  from tablas t join pg_catalog.pg_index x on x.indrelid=t.oid join pg_catalog.pg_class i on i.oid=x.indexrelid
  union all
  select '06 política',t.objeto||'.'||p.polname,case when t.relrowsecurity then 'RLS ACTIVA' else 'RLS INACTIVA' end,
    jsonb_build_object('comando',p.polcmd,'permisiva',p.polpermissive,
      'roles',(select jsonb_agg(case when x=0 then 'PUBLIC' else pg_get_userbyid(x)::text end) from unnest(p.polroles) x),
      'using',pg_get_expr(p.polqual,p.polrelid),'with_check',pg_get_expr(p.polwithcheck,p.polrelid))
  from tablas t join pg_catalog.pg_policy p on p.polrelid=t.oid
  union all
  select '07 disparador',g.objeto||'.'||g.tgname,g.tgenabled::text,
    jsonb_build_object('funcion',g.tgfoid::regprocedure::text,'definicion',pg_get_triggerdef(g.oid,true))
  from disparadores g
  union all
  select '08 función',s.esquema||'.'||s.nombre,case when nueva then 'PREVISTO' else 'FALTA' end,
    jsonb_build_object('existe',false)
  from firmas s where not exists(select from funciones f where f.esquema=s.esquema and f.proname=s.nombre)
  union all
  select '08 función',f.objeto,
    case when f.esquema='correccion_privada' or f.proname in ('corregir_datos_venta','resolver_correccion_venta')
      then 'REVISAR EXISTENTE' else 'PRESENTE' end,
    jsonb_build_object('propietario',r.rolname,'superusuario',r.rolsuper,'bypass_rls',r.rolbypassrls,
      'security_definer',f.prosecdef,'retorno',pg_get_function_result(f.oid),
      'search_path',(select cfg from unnest(f.proconfig) cfg where cfg like 'search_path=%' limit 1),
      'acl',coalesce(f.proacl,acldefault('f',f.proowner)),
      'ejecucion',(select jsonb_object_agg(u.rolname,has_function_privilege(u.oid,f.oid,'EXECUTE')) from roles u),
      'sha256_ddl',encode(sha256(convert_to(pg_get_functiondef(f.oid),'UTF8')),'hex'),
      'usa_bloqueo_venta',f.prosrc ~* 'hashtextextended\s*\(\s*''VENTA:',
      'usa_for_update',f.prosrc ~* 'for\s+update')
  from funciones f join pg_catalog.pg_roles r on r.oid=f.proowner
  union all
  select '09 privilegios por defecto',pg_get_userbyid(d.defaclrole)||'.'||coalesce(n.nspname,'GLOBAL'),
    d.defaclobjtype::text,jsonb_build_object('acl',d.defaclacl)
  from pg_catalog.pg_default_acl d left join esquemas n on n.oid=d.defaclnamespace
  where (d.defaclnamespace=0 or n.oid is not null) and d.defaclobjtype in ('r','f','n')
)
select seccion,objeto,estado,detalle
from informe order by seccion,objeto,estado;
