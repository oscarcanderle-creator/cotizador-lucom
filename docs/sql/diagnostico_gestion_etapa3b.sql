-- Solo en entorno autorizado. Ejecutar un bloque por vez con valores representativos.
-- Los valores son sintéticos. No compartir salidas que incluyan datos personales.
-- El plan externo de PL/pgSQL mide el coste total y no expone sus planes anidados.
BEGIN READ ONLY;
SELECT tablename, indexname, indexdef FROM pg_indexes
WHERE schemaname='public' AND tablename IN (
  'operaciones','clientes','consultas','domicilios','gestiones_entrega','operacion_productos',
  'operacion_producto_movil','operaciones_porta','gestion_producto_baf','gestion_producto_movil',
  'gestion_baf','gestion_porta'
) ORDER BY tablename,indexname;
SELECT proname, pg_get_function_identity_arguments(oid),prosecdef,proacl
FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('gestion_ventas_busqueda_v8','gestion_ventas_busqueda_v9','gestion_ventas_candidatos_v9','gestion_ventas_coincide_v9');
ROLLBACK;

-- Aislar acceso por clave primaria
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT id_operacion FROM public.operaciones WHERE id_operacion='HIST-MOVIL-009539';
ROLLBACK;

-- General V8
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v8(p_q=>'HIST-MOVIL-009539');
ROLLBACK;

-- General V9
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_q=>'HIST-MOVIL-009539');
ROLLBACK;

-- id exacta
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'id',p_q=>'HIST-MOVIL-009539',p_exacta=>true);
ROLLBACK;

-- id parcial
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'id',p_q=>'009539',p_exacta=>false);
ROLLBACK;

-- id exacta
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'id',p_q=>'20260401-120000-123-12345678',p_exacta=>true);
ROLLBACK;

-- id parcial
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'id',p_q=>'120000-123',p_exacta=>false);
ROLLBACK;

-- dni exacta
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'dni',p_q=>'20123456783',p_exacta=>true);
ROLLBACK;

-- dni parcial
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'dni',p_q=>'12345678',p_exacta=>false);
ROLLBACK;

-- nombre exacta
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'nombre',p_q=>'Pérez José',p_exacta=>true);
ROLLBACK;

-- nombre parcial
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'nombre',p_q=>'per jos',p_exacta=>false);
ROLLBACK;

-- telefono exacta
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'telefono',p_q=>'1155551234',p_exacta=>true);
ROLLBACK;

-- telefono parcial
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'telefono',p_q=>'5555',p_exacta=>false);
ROLLBACK;

-- linea exacta
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'linea',p_q=>'1112345678',p_exacta=>true);
ROLLBACK;

-- linea parcial
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'linea',p_q=>'34567',p_exacta=>false);
ROLLBACK;

-- sds exacta
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'sds',p_q=>'S-123',p_exacta=>true);
ROLLBACK;

-- sds parcial
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'sds',p_q=>'S-12',p_exacta=>false);
ROLLBACK;

-- ot exacta
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'ot',p_q=>'OT-1',p_exacta=>true);
ROLLBACK;

-- ot parcial
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'ot',p_q=>'OT-',p_exacta=>false);
ROLLBACK;

-- domicilio exacta
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'domicilio',p_q=>'Calle Sur 55 Córdoba',p_exacta=>true);
ROLLBACK;

-- domicilio parcial
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'domicilio',p_q=>'Sur 55',p_exacta=>false);
ROLLBACK;

-- ge exacta
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'ge',p_q=>'GE-123',p_exacta=>true);
ROLLBACK;

-- ge parcial
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'ge',p_q=>'GE-12',p_exacta=>false);
ROLLBACK;

-- Con consultas y filtros
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.gestion_ventas_busqueda_v9(p_campo=>'nombre',p_q=>'per',p_incluir_consultas=>true,
  p_responsable=>'R',p_filtros=>'[{"campo":"sds","condicion":"contiene","valor":"123"}]'::jsonb);
ROLLBACK;
