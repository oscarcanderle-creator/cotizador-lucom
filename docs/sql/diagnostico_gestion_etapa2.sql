-- Ejecutar individualmente, sin concurrencia. Reemplazar los dos filtros por
-- los valores exactos enviados por el listado. No compartir filtros personales.
-- Repetir con ambos vacíos, sólo responsable, sólo estado y ambos.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v8(
  p_incluir_consultas => false, p_pagina => 1, p_por_pagina => 50,
  p_responsable => '<RESPONSABLE>', p_estado_vendedor => 'Venta Validada'
);
ROLLBACK;

-- Aislar el coste del conjunto de estados. El plan exterior de la RPC
-- PL/pgSQL no desglosa sus CTE. Esta prueba no reproduce el plan interno.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT count(*) FROM public.gestion_ventas_estados_especificos_v1() e
WHERE public.gestion_ventas_condicion_movil_v1(e.estado_vendedor,'es','Venta Validada','',false);
ROLLBACK;

BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT count(*) FROM public.gestion_ventas_responsable_v2('<RESPONSABLE>');
ROLLBACK;

-- Comparar contratos antes de evaluar sustitución por lote.
SELECT p.oid::regprocedure, pg_get_function_result(p.oid), p.prosecdef, p.proconfig,
       pg_get_functiondef(p.oid)
FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname IN
('evaluar_habilitacion_producto_movil','evaluar_habilitaciones_productos_moviles');
