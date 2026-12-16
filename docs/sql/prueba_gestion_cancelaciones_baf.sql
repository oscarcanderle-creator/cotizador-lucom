-- Ejecutar dentro de una transacción con la migración candidata:
-- quitar BEGIN/COMMIT de la migración, añadir este archivo y terminar ROLLBACK.
-- No ejecutar esta prueba sin ROLLBACK sobre datos reales.
DO $pruebas$
DECLARE
  v_admin uuid;
  v_otro uuid;
  v_vendedor uuid;
  v_wfm bigint;
  v_aprobada bigint;
  v_rechazada bigint;
  v_resultado jsonb;
  v_updated timestamptz;
  v_original jsonb;
  v_original_venta jsonb;
  v_final_fecha timestamptz;
  v_pruebas integer := 0;
BEGIN
  SELECT id INTO v_admin FROM public.profiles
    WHERE activo IS TRUE AND rol::text = 'ADMIN' ORDER BY id LIMIT 1;
  SELECT id INTO v_otro FROM public.profiles
    WHERE activo IS TRUE AND rol::text IN ('SUPERVISOR','BBOO') ORDER BY id LIMIT 1;
  SELECT id INTO v_vendedor FROM public.profiles
    WHERE activo IS TRUE AND rol::text = 'VENDEDOR' ORDER BY id LIMIT 1;
  SELECT w.id INTO v_wfm FROM public.reporte_wfm w
    WHERE nullif(btrim(w.motivo_cierre), '') IS NOT NULL
      AND lower(btrim(w.motivo_cierre)) <> 'instalada exitosamente'
      AND NOT EXISTS (SELECT 1 FROM public.auditorias_cancelaciones_baf a WHERE a.reporte_wfm_id = w.id)
    ORDER BY w.id LIMIT 1;
  IF v_admin IS NULL OR v_otro IS NULL OR v_vendedor IS NULL OR v_wfm IS NULL THEN
    RAISE EXCEPTION 'Faltan perfiles o caso WFM disponible para la prueba reversible.';
  END IF;
  SELECT to_jsonb(w) INTO v_original FROM public.reporte_wfm w WHERE w.id = v_wfm;
  SELECT id INTO v_aprobada FROM public.estados_auditoria WHERE codigo = 'APROBADA';
  SELECT id INTO v_rechazada FROM public.estados_auditoria WHERE codigo = 'RECHAZADA';
  IF (SELECT count(*) FROM public.estados_auditoria WHERE codigo IN ('APROBADA','DOMICILIO_NO_VALIDADO','RECHAZADA')) <> 3 THEN
    RAISE EXCEPTION 'No se crearon los tres estados iniciales.';
  END IF;
  v_pruebas := v_pruebas + 1;

  IF has_table_privilege('authenticated', 'public.auditorias_cancelaciones_baf', 'SELECT')
     OR has_table_privilege('authenticated', 'public.auditorias_cancelaciones_baf', 'INSERT')
     OR has_table_privilege('anon', 'public.gestion_cancelaciones_baf_fuente_v1', 'SELECT')
     OR has_table_privilege('service_role', 'public.auditorias_cancelaciones_baf', 'UPDATE')
     OR has_function_privilege('anon', 'public.guardar_gestion_cancelaciones_baf(bigint,text,text,bigint,timestamptz)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.guardar_gestion_cancelaciones_baf(bigint,text,text,bigint,timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Privilegios directos incorrectos.';
  END IF;
  v_pruebas := v_pruebas + 1;

  PERFORM set_config('request.jwt.claim.sub', v_vendedor::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',v_vendedor,'role','authenticated')::text, true);
  BEGIN
    PERFORM public.listar_gestion_cancelaciones_baf();
    RAISE EXCEPTION 'Un vendedor pudo listar las cancelaciones.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.guardar_gestion_cancelaciones_baf(v_wfm, 'Prueba', NULL, v_aprobada, NULL);
    RAISE EXCEPTION 'Un vendedor pudo guardar una auditoría.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_pruebas := v_pruebas + 1;

  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',v_admin,'role','authenticated')::text, true);
  v_resultado := public.listar_gestion_cancelaciones_baf(p_estado_id := 0);
  IF (v_resultado->>'total')::bigint < 1 OR jsonb_typeof(v_resultado->'registros') <> 'array' THEN
    RAISE EXCEPTION 'No se detectaron casos pendientes.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.gestion_cancelaciones_baf_fuente_v1 f
    WHERE NOT f.cancelada_actual_wfm
      AND f.gestion_updated_at IS NULL
  ) THEN RAISE EXCEPTION 'Apareció una orden no cancelada sin auditoría histórica.'; END IF;
  v_pruebas := v_pruebas + 1;

  v_resultado := public.guardar_gestion_cancelaciones_baf(v_wfm, 'PRUEBA REVERSIBLE', NULL, NULL, NULL);
  v_updated := (v_resultado->>'updated_at')::timestamptz;
  IF v_updated IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.auditorias_cancelaciones_baf a
    WHERE a.reporte_wfm_id = v_wfm AND a.auditor_id IS NULL AND a.estado_auditoria_id IS NULL
  ) THEN RAISE EXCEPTION 'El borrador asignó indebidamente Auditor o estado.'; END IF;
  v_pruebas := v_pruebas + 1;

  PERFORM set_config('request.jwt.claim.sub', v_otro::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',v_otro,'role','authenticated')::text, true);
  BEGIN
    PERFORM public.guardar_estado_auditoria(NULL, 'PRUEBA', 'Prueba', 100, true);
    RAISE EXCEPTION 'Un no ADMIN pudo administrar estados.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_pruebas := v_pruebas + 1;

  v_resultado := public.guardar_gestion_cancelaciones_baf(v_wfm, 'PRUEBA REVERSIBLE',
    'Observaciones de prueba', v_aprobada, v_updated);
  v_updated := (v_resultado->>'updated_at')::timestamptz;
  IF (v_resultado->>'auditor_id')::uuid IS DISTINCT FROM v_otro THEN
    RAISE EXCEPTION 'El Auditor no coincide con quien estableció el estado.';
  END IF;
  SELECT a.fecha_auditoria, a.datos_venta INTO v_final_fecha, v_original_venta
    FROM public.auditorias_cancelaciones_baf a WHERE a.reporte_wfm_id = v_wfm;
  IF v_final_fecha IS NULL THEN RAISE EXCEPTION 'No se registró la fecha de auditoría.'; END IF;
  v_pruebas := v_pruebas + 1;

  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',v_admin,'role','authenticated')::text, true);
  BEGIN
    PERFORM public.guardar_gestion_cancelaciones_baf(v_wfm, 'Cambio', 'Cambio', v_rechazada, v_updated);
    RAISE EXCEPTION 'Se permitió cambiar un resultado establecido.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM public.guardar_gestion_cancelaciones_baf(v_wfm, 'Cambio', 'Cambio', NULL, v_updated);
    RAISE EXCEPTION 'Se permitió borrar un resultado establecido.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.auditorias_cancelaciones_baf SET auditor_id = v_admin WHERE reporte_wfm_id = v_wfm;
    RAISE EXCEPTION 'El trigger permitió reemplazar al Auditor.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  v_pruebas := v_pruebas + 1;

  BEGIN
    PERFORM public.guardar_gestion_cancelaciones_baf(v_wfm, 'Cambio', 'Cambio', v_aprobada, NULL);
    RAISE EXCEPTION 'Se permitió guardar sobre una versión obsoleta.';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  v_pruebas := v_pruebas + 1;

  v_resultado := public.guardar_gestion_cancelaciones_baf(v_wfm, 'PRUEBA REVERSIBLE',
    'Observaciones complementarias', v_aprobada, v_updated);
  IF NOT EXISTS (SELECT 1 FROM public.auditorias_cancelaciones_baf a
    WHERE a.reporte_wfm_id = v_wfm AND a.auditor_id = v_otro AND a.estado_auditoria_id = v_aprobada
      AND a.fecha_auditoria = v_final_fecha AND a.updated_by = v_admin
      AND a.datos_venta = v_original_venta) THEN
    RAISE EXCEPTION 'La edición de textos alteró el resultado o Auditor original.';
  END IF;
  IF (SELECT count(*) FROM public.historial_auditorias_cancelaciones_baf h WHERE h.reporte_wfm_id = v_wfm) <> 3 THEN
    RAISE EXCEPTION 'Historial incorrecto.';
  END IF;
  IF (SELECT to_jsonb(w) FROM public.reporte_wfm w WHERE w.id = v_wfm) IS DISTINCT FROM v_original THEN
    RAISE EXCEPTION 'Se alteró el registro fuente WFM.';
  END IF;
  v_pruebas := v_pruebas + 1;

  IF v_pruebas <> 10 THEN RAISE EXCEPTION 'Pruebas incompletas: %', v_pruebas; END IF;
  RAISE NOTICE 'OK: 10 grupos de validaciones de Gestión Cancelaciones BAF.';
END;
$pruebas$;
