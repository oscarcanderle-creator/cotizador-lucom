-- Bloque A. Sustituir SOLO el marcador por los 64 caracteres obtenidos en 01.
-- Ejecutar antes de invocar V9. Si el resultado no es OK, no habilitar el motor.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH esperado AS (SELECT lower('PEGAR_SHA256_V8') AS hash),
actual AS (
 SELECT encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS hash
 FROM pg_proc p WHERE p.prokind='f' AND p.oid=to_regprocedure(
 'public.gestion_ventas_busqueda_v8(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text,text)')
),
firmas(nombre,firma,retorno,conjunto) AS (VALUES
 ('gestion_ventas_busqueda_v8','boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text,text','jsonb',false),
 ('gestion_ventas_busqueda_v9','boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text,text,text,boolean','jsonb',false),
 ('gestion_ventas_coincide_v9','text,text,boolean,text','boolean',false),
 ('gestion_ventas_candidatos_v9','text,text,boolean,boolean,boolean','record',true)
),
permisos AS (
 SELECT nombre,p.oid,pg_get_function_result(p.oid) AS resultado,
   NOT p.prosecdef AND p.prorettype=to_regtype(retorno) AND p.proretset=conjunto AS contrato,
   has_function_privilege(to_regrole('service_role'),p.oid,'EXECUTE') AS servicio,
   has_function_privilege(to_regrole('anon'),p.oid,'EXECUTE') AS anonimo,
   has_function_privilege(to_regrole('authenticated'),p.oid,'EXECUTE') AS autenticado,
   EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))
          WHERE grantee=0 AND privilege_type='EXECUTE') AS publico
 FROM firmas LEFT JOIN pg_proc p ON p.prokind='f' AND p.oid=to_regprocedure('public.'||nombre||'('||firma||')')
)
SELECT 'SHA256_V8' AS control,
 CASE WHEN esperado.hash !~ '^[a-f0-9]{64}$' THEN 'FALTA HUELLA PREVIA'
      WHEN actual.hash=esperado.hash THEN 'OK' ELSE 'BLOQUEO' END AS estado,
 coalesce(actual.hash,'V8 ausente') AS detalle FROM esperado LEFT JOIN actual ON true
UNION ALL
SELECT nombre,CASE WHEN contrato AND servicio AND NOT (anonimo OR autenticado OR publico) THEN 'OK' ELSE 'BLOQUEO' END,
 format('%s | service_role=%s PUBLIC=%s anon=%s authenticated=%s',coalesce(resultado,'AUSENTE'),servicio,publico,anonimo,autenticado)
FROM permisos;
ROLLBACK;

-- Bloque B. Igualdad completa del JSON, incluyendo totales y posición de cada registro.
-- Cada par comparte instantánea. Solo se muestran indicadores y recuentos.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH pares AS MATERIALIZED (
 SELECT q, public.gestion_ventas_busqueda_v8(p_incluir_consultas=>true,p_pagina=>1,p_por_pagina=>50,p_q=>q) AS v8,
 public.gestion_ventas_busqueda_v9(p_incluir_consultas=>true,p_pagina=>1,p_por_pagina=>50,p_q=>q,p_campo=>'general') AS v9
 FROM (VALUES (''),('HIST-MOVIL-009539')) casos(q)
)
SELECT CASE WHEN q='' THEN 'Listado' ELSE 'General por ID' END AS control,
 CASE WHEN v8=v9 AND jsonb_typeof(v8->'registros')='array' AND v8 ?& ARRAY['total','total_paginas','pagina','por_pagina']
      THEN 'OK' ELSE 'DIFERENCIA' END AS estado,
 v8->>'total' AS total_v8,v9->>'total' AS total_v9,
 jsonb_array_length(v9->'registros') AS filas_v9
FROM pares;
ROLLBACK;

-- Bloque C. Referencia independiente, sin exigir igualdad entre texto libre y búsqueda dirigida.
-- Contempla consultas autorizadas vinculadas, aun cuando el ID de venta sea único.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH casos(exacta,q) AS (VALUES (true,'HIST-MOVIL-009539'),(false,'009539'),(true,'HIST-MOVIL-009539-INEXISTENTE')),
resultados AS MATERIALIZED (
 SELECT exacta,q,public.gestion_ventas_busqueda_v9(p_incluir_consultas=>true,p_pagina=>1,p_por_pagina=>50,
    p_campo=>'id',p_exacta=>exacta,p_q=>q) AS respuesta FROM casos
),
referencia AS (
 SELECT k.q,o.id_operacion::text AS id,'VENTA' AS registro,o.fecha_hora AS fecha_ingreso
 FROM casos k JOIN public.operaciones o ON CASE WHEN k.exacta THEN o.id_operacion=k.q
   ELSE upper(o.id_operacion) LIKE '%'||k.q||'%' END WHERE o.tipo IN ('BAF','PORTA')
 UNION ALL
 SELECT k.q,c.id::text,'CONSULTA',v.fecha_ingreso
 FROM casos k JOIN public.consultas c ON CASE WHEN k.exacta THEN c.operacion_id=k.q
   ELSE upper(c.operacion_id) LIKE '%'||k.q||'%' END
 JOIN public.gestion_ventas_consultas_v1() v ON v.consulta_id=c.id::text
),
ordenados AS (
 SELECT *,row_number() OVER(PARTITION BY q ORDER BY fecha_ingreso DESC NULLS LAST,registro,id DESC) AS posicion
 FROM referencia
),
esperados AS (
 SELECT k.q,count(o.id) AS total,coalesce(jsonb_agg(jsonb_build_object(
   'id',o.id,'registro',o.registro,'fecha_ingreso',o.fecha_ingreso) ORDER BY posicion)
   FILTER(WHERE posicion<=50),'[]'::jsonb) AS filas
 FROM casos k LEFT JOIN ordenados o USING(q) GROUP BY k.q
)
SELECT q,exacta,total AS total_referencia,respuesta->>'total' AS total_v9,
 CASE WHEN respuesta=jsonb_build_object('total',total,'pagina',1,'por_pagina',50,
               'total_paginas',ceil(total::numeric/50)::integer,'registros',filas)
   THEN CASE WHEN q LIKE '%-INEXISTENTE' AND total<>0 THEN 'REVISAR CASO NEGATIVO'
             WHEN q NOT LIKE '%-INEXISTENTE' AND total=0 THEN 'SIN MUESTRA'
             ELSE 'OK' END
   ELSE 'DIFERENCIA' END AS estado
FROM resultados JOIN esperados USING(q) ORDER BY q;
ROLLBACK;
