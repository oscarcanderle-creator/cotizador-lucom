-- Ejecutar completo antes de instalar. Una sola consulta de catálogo, sin invocar RPC.
-- Guardar la fila SHA256_V8 y la definición fuera del repositorio.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH
roles AS (
  SELECT to_regrole('service_role')::oid AS srv, to_regrole('anon')::oid AS anonimo,
         to_regrole('authenticated')::oid AS autenticado
),
v8 AS (
  SELECT p.*, pg_get_functiondef(p.oid) AS ddl
  FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.gestion_ventas_busqueda_v8(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text,text)')
    AND p.prokind='f'
),
anclas(n, literal) AS (VALUES
  (1,'public.gestion_ventas_busqueda_v8('),
  (2,$a$p_bboo_asignado text DEFAULT ''::text)$a$),
  (3,'-- RUTA 1: Sin filtros.'),
  (4,'estados_especificos_ids AS MATERIALIZED ('),
  (5,$a$WHERE a.registro = 'VENTA'$a$),
  (6,'coincidencias AS MATERIALIZED ('),
  (7,'totales AS (')
),
posiciones AS (
  SELECT n,literal,strpos(ddl,literal) AS pos,
         (length(ddl)-length(replace(ddl,literal,'')))/length(literal) AS veces
  FROM anclas LEFT JOIN v8 ON true
),
-- Campos directos del selector y del cuerpo heredado de V8.
-- Las claves de enlace se comprueban también contra su contraparte.
modelo(tabla,grupo,campos) AS (VALUES
 ('operaciones','texto','id_operacion tipo vendedor'),
 ('operaciones','fecha','fecha_hora'),
 ('operaciones','clave','cliente_id domicilio_id'),
 ('clientes','clave','id'),
 ('clientes','texto','dni telefono nombre apellido'),
 ('domicilios','clave','id'),
 ('domicilios','concat','calle_nro piso dpto entre_calles barrio localidad'),
 ('consultas','clave','id'),
 ('consultas','texto','operacion_id cliente dni telefono'),
 ('consultas','concat','domicilio entrecalles localidad'),
 ('gestiones_entrega','texto','operacion_id codigo_gestion'),
 ('operacion_productos','clave','id'),
 ('operacion_productos','texto','operacion_id tipo_producto'),
 ('operacion_productos','bool','activo'),
 ('operacion_producto_movil','clave','producto_operacion_id'),
 ('operacion_producto_movil','concat','nim numero_linea'),
 ('operaciones_porta','texto','operacion_id'),
 ('operaciones_porta','concat','nim numero_linea'),
 ('operaciones_porta','bool','es_linea_nueva'),
 ('gestion_producto_baf','clave','producto_operacion_id'),
 ('gestion_producto_baf','texto','orden_trabajo sds'),
 ('gestion_producto_movil','clave','producto_operacion_id bboo_id'),
 ('gestion_producto_movil','texto','sds'),
 ('gestion_baf','texto','operacion_id orden_trabajo sds'),
 ('gestion_porta','texto','operacion_id sds'),
 ('gestion_porta','clave','bboo_id'),
 ('profiles','clave','id'),
 ('profiles','texto','nombre vendedor')
),
columnas AS (
 SELECT tabla, campo, grupo, a.atttypid AS tipo, format_type(a.atttypid,a.atttypmod) AS real,
        has_column_privilege(r.srv,a.attrelid,a.attnum,'SELECT') AS lectura
 FROM modelo CROSS JOIN LATERAL unnest(string_to_array(campos,' ')) AS c(campo)
 CROSS JOIN roles r LEFT JOIN pg_attribute a ON a.attrelid=to_regclass('public.'||tabla)
   AND a.attname=campo AND a.attnum>0 AND NOT a.attisdropped
),
enlaces(origen,destino) AS (VALUES
 ('operaciones.cliente_id','clientes.id'),('operaciones.domicilio_id','domicilios.id'),
 ('gestion_producto_baf.producto_operacion_id','operacion_productos.id'),
 ('gestion_producto_movil.producto_operacion_id','operacion_productos.id'),
 ('operacion_producto_movil.producto_operacion_id','operacion_productos.id'),
 ('gestion_producto_movil.bboo_id','profiles.id'),('gestion_porta.bboo_id','profiles.id')
),
-- Firma exacta y columnas de retorno que consume el motor. Se toleran salidas adicionales.
requisitos(firma,retorno,salidas) AS (VALUES
 ('busqueda_v8(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text,text)','jsonb',''),
 ('directa_v2(boolean,integer,integer)','jsonb',''),
 ('simple_completa_v2(boolean,text,text,text,text,text,text,text,integer,integer)','jsonb',''),
 ('texto_busqueda_v1(boolean)','tabla','id:text registro:text texto:text'),
 ('avanzados_ids_v8(boolean,jsonb)','tabla','id:text registro:text'),
 ('base_v1()','tabla','operacion_id:text servicios:text estado:text vendedor:text responsable:text dni:text telefono:text'),
 ('condicion_v2(text,text,text,text,boolean)','boolean',''),
 ('estados_fuente_v1()','tabla','operacion_id:text estado:text'),
 ('movil_v1()','tabla','operacion_id:text'),
 ('movil_productos_v2()','tabla','operacion_id:text'),
 ('logistica_v1()','tabla','operacion_id:text'),
 ('estados_especificos_v1()','tabla','operacion_id:text estado_baf:text[] estado_vendedor:text[] estado_bboo:text[]'),
 ('responsable_v2(text)','tabla','operacion_id:text'),
 ('estado_v2(text)','tabla','operacion_id:text'),
 ('sds_v1()','tabla','operacion_id:text sds:text[]'),
 ('condicion_sds_v1(text[],text,text)','boolean',''),
 ('condicion_movil_v1(text[],text,text,text,boolean)','boolean',''),
 ('consultas_v1()','tabla','consulta_id:text fecha_ingreso:timestamptz tipo_codigo:text vendedor:text responsable:text estado:text dni:text telefono:text'),
 ('ultima_gestion_v1(text[])','tabla','operacion_id:text ultima_gestion:timestamptz')
),
funciones AS (
 SELECT firma, retorno, salidas, p.oid, pg_get_function_result(p.oid) AS resultado,
   CASE WHEN retorno='tabla' THEN p.proretset AND NOT EXISTS (
     SELECT FROM unnest(string_to_array(salidas,' ')) s
     WHERE NOT EXISTS (
       SELECT FROM generate_subscripts(p.proallargtypes,1) i
       WHERE p.proargmodes[i] IN ('o','b','t') AND p.proargnames[i]=split_part(s,':',1)
         AND (p.proallargtypes[i]=to_regtype(split_part(s,':',2))
           OR (split_part(s,':',2)='text' AND p.proallargtypes[i]='varchar'::regtype))
     )
   ) ELSE NOT p.proretset AND p.prorettype=to_regtype(retorno) END AS compatible,
   has_function_privilege(r.srv,p.oid,'EXECUTE') AS servicio,
   has_function_privilege(r.anonimo,p.oid,'EXECUTE') AS anonimo,
   has_function_privilege(r.autenticado,p.oid,'EXECUTE') AS autenticado,
   EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
     WHERE grantee=0 AND privilege_type='EXECUTE') AS publico
 FROM requisitos CROSS JOIN roles r
 LEFT JOIN pg_proc p ON p.oid=to_regprocedure('public.gestion_ventas_'||firma) AND p.prokind='f'
),
controles(grupo,objeto,estado,detalle) AS (
 SELECT '01 motor','V8',CASE WHEN oid IS NOT NULL AND NOT prosecdef AND provolatile='s'
   AND pronargdefaults=18 AND prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
   AND proargnames=string_to_array('p_incluir_consultas p_registro p_tipo p_vendedor p_responsable p_estado p_dni p_telefono p_filtros p_pagina p_por_pagina p_q p_estado_baf p_estado_vendedor p_estado_bboo p_sds p_orden_ultima_gestion p_bboo_asignado',' ')
   THEN 'OK' ELSE 'BLOQUEO' END,
   coalesce(pg_get_function_arguments(oid)||' | invoker='||(NOT prosecdef)::text||' | volatilidad='||provolatile::text,'Falta firma exacta V8')
 FROM (VALUES(1)) z LEFT JOIN v8 ON true
 UNION ALL
 SELECT '01 motor','Firmas V8 en public',CASE WHEN count(*)=1 THEN 'OK' ELSE 'REVISAR' END,
   coalesce(string_agg(oid::regprocedure::text,', '),'Ninguna')
 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='gestion_ventas_busqueda_v8'
 UNION ALL
 SELECT '01 motor','Roles y esquema',CASE WHEN srv IS NOT NULL AND anonimo IS NOT NULL AND autenticado IS NOT NULL
   AND has_schema_privilege(srv,'public','USAGE') THEN 'OK' ELSE 'BLOQUEO' END,
   'Se requieren service_role con USAGE, anon y authenticated' FROM roles
 UNION ALL
 SELECT '01 motor','Clave primaria',CASE WHEN EXISTS (
   SELECT FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[0]
   WHERE i.indrelid=to_regclass('public.operaciones') AND indisprimary AND indisvalid AND indnkeyatts=1
   AND attname='id_operacion') THEN 'OK' ELSE 'BLOQUEO' END,'operaciones.id_operacion'
 UNION ALL
 SELECT '02 ancla',n||' '||literal,CASE WHEN veces=1 AND pos>previa THEN 'OK' ELSE 'BLOQUEO' END,
   format('apariciones=%s posición=%s',coalesce(veces,0),pos)
 FROM (SELECT *,lag(pos,1,0) OVER(ORDER BY n) AS previa FROM posiciones) a
 UNION ALL
 SELECT '03 columna',tabla||'.'||campo,CASE
   WHEN tipo IS NULL OR lectura IS NOT TRUE THEN 'BLOQUEO'
   WHEN grupo='clave' AND tipo NOT IN ('uuid'::regtype,'text'::regtype,'varchar'::regtype,
     'int2'::regtype,'int4'::regtype,'int8'::regtype,'numeric'::regtype) THEN 'REVISAR'
   WHEN grupo IN ('concat','clave') OR (grupo='bool' AND tipo='boolean'::regtype)
     OR (grupo='fecha' AND tipo IN ('timestamp'::regtype,'timestamptz'::regtype))
     OR (grupo='texto' AND tipo IN ('text'::regtype,'varchar'::regtype,'bpchar'::regtype)) THEN 'OK'
   ELSE 'REVISAR' END,
   format('tipo=%s esperado=%s SELECT service_role=%s',coalesce(real,'AUSENTE'),grupo,lectura)
 FROM columnas
 UNION ALL
 SELECT '04 enlace',origen||' = '||destino,CASE WHEN a.tipo=b.tipo OR EXISTS (
   SELECT FROM pg_operator WHERE oprname='=' AND oprleft=a.tipo AND oprright=b.tipo
   AND oprnamespace='pg_catalog'::regnamespace) THEN 'OK' ELSE 'REVISAR' END,
   format('%s frente a %s',a.real,b.real)
 FROM enlaces JOIN columnas a ON origen=a.tabla||'.'||a.campo JOIN columnas b ON destino=b.tabla||'.'||b.campo
 UNION ALL
 SELECT '05 función',firma,CASE WHEN oid IS NULL OR servicio IS NOT TRUE THEN 'BLOQUEO'
   WHEN compatible IS NOT TRUE AND retorno<>'tabla' THEN 'BLOQUEO'
   WHEN compatible IS NOT TRUE THEN 'REVISAR'
   WHEN publico OR anonimo OR autenticado THEN CASE WHEN firma LIKE 'busqueda_v8(%' THEN 'BLOQUEO' ELSE 'REVISAR' END
   ELSE 'OK' END,
   format('%s | esperado=%s %s | EXECUTE service_role=%s PUBLIC=%s anon=%s authenticated=%s',
          coalesce(resultado,'AUSENTE'),retorno,salidas,
          servicio,publico,anonimo,autenticado)
 FROM funciones
 UNION ALL
 SELECT '06 colisión',nombre,CASE WHEN count(p.oid)=0 THEN 'OK' ELSE 'BLOQUEO' END,
   coalesce(string_agg(p.oid::regprocedure::text,', '),'Ausente')
 FROM (VALUES ('gestion_ventas_busqueda_v9'),('gestion_ventas_candidatos_v9'),('gestion_ventas_coincide_v9')) x(nombre)
 LEFT JOIN pg_proc p ON p.pronamespace='public'::regnamespace AND p.proname=nombre GROUP BY nombre
 UNION ALL
 SELECT '07 evidencia','SHA256_V8','INFO',encode(sha256(convert_to(ddl,'UTF8')),'hex') FROM v8
 UNION ALL
 SELECT '07 evidencia','DDL_V8','INFO',ddl FROM v8
)
SELECT * FROM (
 SELECT '00 resumen' AS grupo,'Decisión previa' AS objeto,
   CASE WHEN bool_or(estado='BLOQUEO') THEN 'BLOQUEO' WHEN bool_or(estado='REVISAR') THEN 'REVISAR' ELSE 'OK' END AS estado,
   format('%s bloqueos, %s revisiones. Conservar SHA256_V8.',count(*) FILTER(WHERE estado='BLOQUEO'),
     count(*) FILTER(WHERE estado='REVISAR')) AS detalle FROM controles
 UNION ALL SELECT * FROM controles
) informe ORDER BY CASE WHEN grupo='00 resumen' THEN 0 WHEN estado='BLOQUEO' THEN 1
 WHEN estado='REVISAR' THEN 2 WHEN objeto='SHA256_V8' THEN 3 ELSE 4 END,grupo,objeto;
ROLLBACK;
