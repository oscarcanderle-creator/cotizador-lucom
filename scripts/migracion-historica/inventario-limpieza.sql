-- Inventario de limpieza: exclusivamente lectura.
-- Ejecutar en SQL Editor. No elimina ni modifica registros.
-- Supabase SQL Editor: las consultas SELECT no modifican datos.
-- No se abre una transacción para facilitar la presentación de resultados.
SELECT n.nspname AS esquema,c.relname AS tabla,
       c.reltuples::bigint AS filas_estimadas
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p')
ORDER BY c.relname;
SELECT con.conrelid::regclass::text AS tabla_dependiente,
       con.confrelid::regclass::text AS tabla_referenciada,
       con.conname AS restriccion,
       pg_get_constraintdef(con.oid) AS definicion
FROM pg_constraint con
JOIN pg_namespace n ON n.oid=con.connamespace
WHERE con.contype='f' AND n.nspname='public'
ORDER BY 2,1,3;
SELECT 'operaciones' AS tabla,count(*) FROM public.operaciones
UNION ALL SELECT 'clientes',count(*) FROM public.clientes
UNION ALL SELECT 'domicilios',count(*) FROM public.domicilios
UNION ALL SELECT 'operacion_productos',count(*) FROM public.operacion_productos
UNION ALL SELECT 'gestion_producto_baf',count(*) FROM public.gestion_producto_baf
UNION ALL SELECT 'gestion_producto_movil',count(*) FROM public.gestion_producto_movil
UNION ALL SELECT 'migracion_historica_registros',count(*) FROM public.migracion_historica_registros
UNION ALL SELECT 'migracion_historica_lotes',count(*) FROM public.migracion_historica_lotes;
