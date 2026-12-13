-- ENSAYO exclusivamente: termina en ROLLBACK, no persiste eliminaciones.
-- Ejecutar con operatoria suspendida. No ejecutar parcialmente.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
DO $$
DECLARE
 tablas text[] := ARRAY['agenda_gestion_historial',
'agenda_gestion',
'evidencias_entrega',
'gestion_entrega_impresiones',
'gestion_entrega_items',
'historial_reasignaciones_entrega',
'lote_despacho_gestiones',
'lotes_despacho',
'gestiones_entrega',
'historial_consultas',
'historial_estados_consultas',
'historial_pedidos',
'historial_estados_pedidos',
'historial_correcciones_venta',
'solicitudes_correccion_venta',
'historial_estados_producto',
'historial_producto',
'transferencias_bboo_producto',
'transferencias_gestion_producto',
'documentos_producto_movil',
'historial_estados_operacion',
'historial_operacion',
'historial_bloqueos_gestion',
'bloqueos_gestion',
'operacion_contexto_comercial',
'gestion_producto_baf',
'gestion_producto_movil',
'operacion_producto_baf',
'operacion_producto_movil',
'gestion_baf',
'gestion_porta',
'operaciones_baf',
'operaciones_porta',
'operaciones_factibilidad',
'consultas',
'pedidos',
'migracion_historica_registros',
'migracion_historica_lotes',
'operacion_productos',
'operaciones',
'cliente_servicios',
'domicilios',
'clientes'];
 t text;
 n bigint;
BEGIN
 -- Impide efectos FK sobre tablas externas a la lista, salvo notificaciones
 -- vinculadas a operaciones, que se eliminan expresamente.
 IF EXISTS (
 SELECT 1 FROM pg_constraint c
 WHERE c.contype='f'
 AND c.confrelid IN (SELECT to_regclass('public.'||x) FROM unnest(tablas) x)
 AND c.conrelid NOT IN (SELECT to_regclass('public.'||x) FROM unnest(tablas||ARRAY['notificaciones']) x)
 ) THEN RAISE EXCEPTION 'Dependencia externa no prevista: revisar antes de limpiar'; END IF;
 DELETE FROM public.notificaciones WHERE operacion_id IN (SELECT id_operacion FROM public.operaciones);
 FOREACH t IN ARRAY tablas LOOP
 EXECUTE format('DELETE FROM public.%I',t);
 GET DIAGNOSTICS n = ROW_COUNT;
 RAISE NOTICE '%: % eliminados en ensayo',t,n;
 END LOOP;
 FOREACH t IN ARRAY tablas LOOP
 EXECUTE format('SELECT count(*) FROM public.%I',t) INTO n;
 IF n<>0 THEN RAISE EXCEPTION 'Tabla no vacia: %',t; END IF;
 END LOOP;
 RAISE NOTICE 'ENSAYO COMPLETO: se revertiran todas las eliminaciones';
END $$;
ROLLBACK;
