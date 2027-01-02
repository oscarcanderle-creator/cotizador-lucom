BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH buscada AS (
 SELECT to_regprocedure('public.importar_operacion_historica(bigint,text,integer,jsonb)') AS firma
)
SELECT firma, p.prosecdef AS security_definer,
 encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') AS huella_cuerpo,
 has_function_privilege('service_role',p.oid,'EXECUTE') AS servicio,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS autenticados,
 has_function_privilege('anon',p.oid,'EXECUTE') AS anonimo,
 encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS sha256,
 pg_get_functiondef(p.oid) AS definicion
FROM buscada LEFT JOIN pg_proc p ON p.oid=firma;
SELECT table_name,column_name,data_type,is_nullable
FROM information_schema.columns WHERE table_schema='public'
 AND table_name IN ('migracion_historica_lotes','migracion_historica_registros','operaciones','operacion_productos','clientes','gestion_producto_baf','gestion_producto_movil','operacion_producto_movil')
ORDER BY table_name,ordinal_position;
SELECT tablename,indexdef FROM pg_indexes WHERE schemaname='public'
 AND tablename IN ('migracion_historica_registros','clientes','gestion_producto_baf','gestion_producto_movil')
 AND indexdef LIKE 'CREATE UNIQUE%';
ROLLBACK;
