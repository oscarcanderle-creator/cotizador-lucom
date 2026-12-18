-- Seleccionar un bloque completo cada vez. Ejecutar tres rondas de 01 a 07.
-- Anotar Execution Time y Buffers del nodo raíz (sin sumar los hijos ni Planning).
-- Si falla un bloque ejecutar ROLLBACK antes del siguiente. No ejecutar como carga.

-- 01 · Listado V8
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY ON)
SELECT public.gestion_ventas_busqueda_v8(
  p_incluir_consultas => true, p_pagina => 1, p_por_pagina => 50
);
ROLLBACK;

-- 02 · Listado V9
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY ON)
SELECT public.gestion_ventas_busqueda_v9(
  p_incluir_consultas => true, p_pagina => 1, p_por_pagina => 50, p_campo => 'general'
);
ROLLBACK;

-- 03 · General V8 por ID
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY ON)
SELECT public.gestion_ventas_busqueda_v8(
  p_incluir_consultas => true, p_pagina => 1, p_por_pagina => 50, p_q => 'HIST-MOVIL-009539'
);
ROLLBACK;

-- 04 · General V9 por ID
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY ON)
SELECT public.gestion_ventas_busqueda_v9(
  p_incluir_consultas => true, p_pagina => 1, p_por_pagina => 50, p_q => 'HIST-MOVIL-009539', p_campo => 'general'
);
ROLLBACK;

-- 05 · Dirigida exacta V9
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY ON)
SELECT public.gestion_ventas_busqueda_v9(
  p_incluir_consultas => true, p_pagina => 1, p_por_pagina => 50, p_q => 'HIST-MOVIL-009539', p_campo => 'id', p_exacta => true
);
ROLLBACK;

-- 06 · Dirigida parcial V9
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY ON)
SELECT public.gestion_ventas_busqueda_v9(
  p_incluir_consultas => true, p_pagina => 1, p_por_pagina => 50, p_q => '009539', p_campo => 'id', p_exacta => false
);
ROLLBACK;

-- 07 · PK según diagnóstico versionado
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY ON)
SELECT id_operacion FROM public.operaciones WHERE id_operacion='HIST-MOVIL-009539';
ROLLBACK;
