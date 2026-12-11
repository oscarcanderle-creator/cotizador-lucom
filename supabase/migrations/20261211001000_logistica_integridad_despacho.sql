BEGIN;

-- Validación centralizada de una GE, reutilizando el control del destinatario.
CREATE OR REPLACE FUNCTION public.logistica_validar_destinatario_ge(p_ge_id bigint)
RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v_ge record; v_faltantes text[];
BEGIN
 SELECT operacion_id, codigo_gestion INTO STRICT v_ge
 FROM public.gestiones_entrega WHERE id = p_ge_id;
 v_faltantes := public.logistica_datos_destinatario_faltantes(v_ge.operacion_id);
 IF cardinality(v_faltantes) > 0 THEN
   RAISE EXCEPTION 'GE % - Datos de entrega incompletos: %', v_ge.codigo_gestion, array_to_string(v_faltantes, ', ');
 END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.logistica_validar_destinatario_ge(bigint) FROM PUBLIC;

-- Conservar las definiciones vigentes y sus permisos; abortar si cambia un ancla.
DO $migration$
DECLARE
 v_sig text;
 v_def text;
 v_anchor text;
 v_insert text;
BEGIN
 FOR v_sig, v_anchor, v_insert IN
 SELECT * FROM (VALUES
 ('confirmar_gestion_entrega_lista(bigint)', 'SELECT id' || chr(10) || '  INTO v_estado_lista_id', 'PERFORM public.logistica_validar_destinatario_ge(p_gestion_entrega_id);'),
 ('registrar_impresion_gestion_entrega(bigint)', 'v_numero_impresion := COALESCE(v_numero_impresion, 0) + 1;', 'PERFORM public.logistica_validar_destinatario_ge(p_gestion_entrega_id);'),
 ('preparar_reintento_gestion_entrega(bigint)', 'v_fecha := clock_timestamp();', 'PERFORM public.logistica_validar_destinatario_ge(p_gestion_entrega_id);'),
 ('reasignar_gestion_entrega(bigint,bigint,text)', 'v_fecha_reasignacion := clock_timestamp();', 'PERFORM public.logistica_validar_destinatario_ge(p_gestion_entrega_id);'),
 ('crear_lote_despacho(bigint[])', 'INSERT INTO public.lotes_despacho (', 'PERFORM public.logistica_validar_destinatario_ge(ge.id) FROM public.gestiones_entrega ge WHERE ge.id = ANY(p_gestiones_entrega_ids) ORDER BY ge.id;'),
 ('entregar_lote_transporte(bigint,uuid)', 'UPDATE public.lotes_despacho', 'PERFORM public.logistica_validar_destinatario_ge(ldg.gestion_entrega_id) FROM public.lote_despacho_gestiones ldg WHERE ldg.lote_despacho_id = p_lote_despacho_id ORDER BY ldg.gestion_entrega_id;')
 ) AS x(sig, anchor, insertion)
 LOOP
  v_def := pg_get_functiondef(('public.' || v_sig)::regprocedure);
  IF (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'Ancla inesperada en %', v_sig;
  END IF;
  v_def := replace(v_def,v_anchor,v_insert || chr(10) || '  ' || v_anchor);
  IF v_sig = 'confirmar_gestion_entrega_lista(bigint)' THEN
    v_anchor := 'AND COALESCE(eb.codigo, '''') <> ''CANCELADO'';';
    IF (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor) <> 1 THEN
      RAISE EXCEPTION 'Ancla de conteo físico inesperada';
    END IF;
    v_def := replace(v_def,v_anchor,
      'AND UPPER(BTRIM(COALESCE(eb.codigo, ''''))) <> ''CANCELADO''
       AND UPPER(BTRIM(COALESCE(gpm.sim, ''''))) <> ''ESIM''
       AND NOT EXISTS (SELECT 1 FROM public.operacion_producto_movil d
         WHERE d.producto_operacion_id = op.id AND UPPER(BTRIM(COALESCE(d.tipo_sim, ''''))) = ''ESIM'');');
    v_anchor := 'AND gpm.fecha_carga_stl IS NOT NULL';
    IF (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor) <> 1 THEN
      RAISE EXCEPTION 'Ancla de items físicos inesperada';
    END IF;
    v_def := replace(v_def,v_anchor,v_anchor || '
      AND NULLIF(BTRIM(gpm.sds), '''') IS NOT NULL
      AND UPPER(BTRIM(COALESCE(gpm.sim, ''''))) <> ''ESIM''
      AND NOT EXISTS (SELECT 1 FROM public.operacion_producto_movil d
        WHERE d.producto_operacion_id = op.id AND UPPER(BTRIM(COALESCE(d.tipo_sim, ''''))) = ''ESIM'')');
  END IF;
  EXECUTE v_def;
 END LOOP;
END;
$migration$;

COMMIT;
