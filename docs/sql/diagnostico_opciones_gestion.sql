-- Ejecutar cada bloque por separado en SQL Editor. Guardar la salida antes y después.
-- 1. Esperamos una única función con p_incluir_consultas boolean, retorno json/jsonb.
-- Revisar el cuerpo, la volatilidad y proconfig antes de medir. No compartir secretos.
BEGIN READ ONLY;
SELECT p.oid::regprocedure AS firma, pg_get_function_arguments(p.oid) AS argumentos,
       pg_get_function_result(p.oid) AS retorno, p.provolatile, p.prosecdef,
       pg_get_userbyid(p.proowner) AS propietario, p.proacl, p.proconfig,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS servicio,
       current_setting('work_mem') AS memoria_sesion,
       encode(sha256(convert_to(p.prosrc,'UTF8')), 'hex') AS sha256_cuerpo,
       pg_get_functiondef(p.oid) AS definicion
FROM pg_proc p
WHERE p.pronamespace='public'::regnamespace AND p.proname='gestion_ventas_opciones_v1'
  AND p.prokind='f';
ROLLBACK;

-- 2. Una ejecución por modalidad. Comparar con datos estables y el mismo rol.
-- Huella estricta del JSONB y huella sin orden de las listas, conservando duplicados.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';
WITH datos AS MATERIALIZED (
  SELECT incluir, public.gestion_ventas_opciones_v1(p_incluir_consultas => incluir)::jsonb AS opciones
  FROM (VALUES (false),(true)) AS casos(incluir)
)
SELECT incluir, encode(sha256(convert_to(opciones::text,'UTF8')), 'hex') AS sha256_jsonb,
       clave, jsonb_array_length(opciones->clave) AS cantidad,
       encode(sha256(convert_to(coalesce((
         SELECT jsonb_agg(elemento ORDER BY elemento::text COLLATE "C")
         FROM jsonb_array_elements(opciones->clave) AS lista(elemento)
       ),'[]'::jsonb)::text,'UTF8')), 'hex') AS sha256_lista
FROM datos CROSS JOIN unnest(ARRAY['vendedores','responsables','estados','companias','bboo_asignados']) AS k(clave)
ORDER BY incluir, clave;
ROLLBACK;

-- 3. Una medición por ejecución. Cambiar false por true para vendedor gestor.
-- Antes de instalar se puede repetir con SET LOCAL work_mem = '8MB'.
-- Tras instalar, dejar SET LOCAL work_mem comentado. El SET de función prevalece.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';
-- SET LOCAL work_mem = '8MB';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY ON)
SELECT public.gestion_ventas_opciones_v1(p_incluir_consultas => false);
ROLLBACK;

-- 4. Control V8. Variar un parámetro por vez según el informe. Sin cambiar memoria.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY ON)
SELECT public.gestion_ventas_busqueda_v8(
  p_incluir_consultas => false, p_pagina => 1, p_por_pagina => 50,
  p_orden_ultima_gestion => '', p_dni => '', p_telefono => '', p_sds => '', p_q => ''
);
ROLLBACK;

-- 5. Aislar la búsqueda del último evento. Estimación sin ejecutar por defecto.
-- Para medir en una réplica usar EXPLAIN (ANALYZE, BUFFERS, TIMING OFF).
BEGIN READ ONLY;
EXPLAIN
SELECT op.operacion_id, max(h.fecha_hora)
FROM public.operacion_productos op
JOIN LATERAL (
  SELECT hp.fecha_hora FROM public.historial_producto hp
  WHERE hp.producto_operacion_id=op.id AND hp.tipo_accion='MODIFICACION'
    AND hp.rol_actor IN ('ADMIN','SUPERVISOR','BBOO','VENDEDOR')
  ORDER BY hp.fecha_hora DESC LIMIT 1
) h ON true
GROUP BY op.operacion_id;
ROLLBACK;
