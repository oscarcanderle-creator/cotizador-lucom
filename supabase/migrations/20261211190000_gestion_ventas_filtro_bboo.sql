BEGIN;
DO $migration$
DECLARE d text; a text;
BEGIN
 d:=pg_get_functiondef('public.gestion_ventas_busqueda_v7(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text)'::regprocedure);
 a:='p_orden_ultima_gestion text DEFAULT ''''::text)';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'Firma inesperada'; END IF;
 d:=replace(d,a,'p_orden_ultima_gestion text DEFAULT ''''::text, p_bboo_asignado text DEFAULT ''''::text)');
 a:='OR BTRIM(COALESCE(p_estado_bboo, '''')) <> ''''';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'Ancla estados inesperada'; END IF;
 d:=replace(d,a,a||' OR BTRIM(COALESCE(p_bboo_asignado, '''')) <> ''''');
 a:='WHERE v_estados_especificos';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'Ancla filtro inesperada'; END IF;
 d:=replace(d,a,a||$patch$
 AND (BTRIM(COALESCE(p_bboo_asignado,'')) = '' OR EXISTS (
 SELECT 1 FROM public.operacion_productos p
 LEFT JOIN public.gestion_producto_movil gm ON gm.producto_operacion_id=p.id
 LEFT JOIN public.profiles pr ON pr.id=gm.bboo_id
 WHERE p.operacion_id=e.operacion_id AND p.activo AND p.tipo_producto IN ('PORTA','LINEA_NUEVA')
 AND COALESCE(NULLIF(pr.vendedor,''),NULLIF(pr.nombre,''),CASE WHEN gm.bboo_id IS NULL THEN 'Sin BBOO asignado' ELSE 'Usuario no disponible' END)=p_bboo_asignado
 ) OR EXISTS (
 SELECT 1 FROM public.operaciones o LEFT JOIN public.gestion_porta gp ON gp.operacion_id=o.id_operacion
 LEFT JOIN public.profiles pr ON pr.id=gp.bboo_id
 WHERE o.id_operacion=e.operacion_id AND o.tipo='PORTA'
 AND NOT EXISTS(SELECT 1 FROM public.operacion_productos p WHERE p.operacion_id=o.id_operacion AND p.activo)
 AND COALESCE(NULLIF(pr.vendedor,''),NULLIF(pr.nombre,''),CASE WHEN gp.bboo_id IS NULL THEN 'Sin BBOO asignado' ELSE 'Usuario no disponible' END)=p_bboo_asignado
 ))
$patch$);
 d:=replace(d,'public.gestion_ventas_busqueda_v7(','public.gestion_ventas_busqueda_v8(');
 EXECUTE d;
END;
$migration$;
REVOKE ALL ON FUNCTION public.gestion_ventas_busqueda_v8(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gestion_ventas_busqueda_v8(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text,text) TO service_role;
COMMIT;