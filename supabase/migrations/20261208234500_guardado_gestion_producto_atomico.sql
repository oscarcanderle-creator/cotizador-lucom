-- Guardado de gestión por producto y asignación de Responsable en una sola transacción.
-- RPC exclusiva para el backend con service_role: la API mantiene las validaciones comerciales.
CREATE OR REPLACE FUNCTION public.guardar_gestion_producto_atomica(
  p_producto_operacion_id bigint,
  p_recurso_clave text,
  p_sesion_token uuid,
  p_actor_id uuid,
  p_responsable_esperado uuid,
  p_responsable_nuevo uuid,
  p_gestion_updated_at_esperada timestamptz,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_clave text;
  v_tipo text;
  v_responsable_actual uuid;
  v_rol text;
  v_habilitado boolean;
  v_baf public.gestion_producto_baf%ROWTYPE;
  v_movil public.gestion_producto_movil%ROWTYPE;
  v_existe boolean;
  v_ahora timestamptz := clock_timestamp();
BEGIN
  IF p_producto_operacion_id IS NULL OR p_producto_operacion_id <= 0
    OR p_actor_id IS NULL OR p_sesion_token IS NULL
    OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
  THEN
    RAISE EXCEPTION 'Solicitud de guardado inválida.';
  END IF;

  SELECT op.operacion_id INTO v_clave
  FROM public.operacion_productos op
  WHERE op.id = p_producto_operacion_id AND op.activo IS TRUE;
  IF v_clave IS NULL OR v_clave IS DISTINCT FROM btrim(coalesce(p_recurso_clave, '')) THEN
    RAISE EXCEPTION 'La sesión de edición no corresponde al producto.';
  END IF;

  -- Serialización idéntica a adquirir_bloqueo_gestion y transferir_gestion_producto.
  PERFORM pg_advisory_xact_lock(hashtextextended('VENTA:' || v_clave, 0));

  PERFORM 1 FROM public.bloqueos_gestion b
  WHERE b.tipo_recurso = 'VENTA'
    AND b.recurso_clave = v_clave
    AND b.usuario_id = p_actor_id
    AND b.sesion_token = p_sesion_token
    AND b.vence_en > clock_timestamp()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La sesión ya no posee el bloqueo vigente de Gestión.';
  END IF;

  SELECT p.rol, p.puede_gestionar_ventas
    INTO v_rol, v_habilitado
  FROM public.profiles p
  WHERE p.id = p_actor_id AND p.activo IS TRUE;

  IF v_rol IS NULL OR NOT (
    v_rol IN ('ADMIN', 'SUPERVISOR', 'BBOO')
    OR (v_rol = 'VENDEDOR' AND v_habilitado IS TRUE)
  ) THEN
    RAISE EXCEPTION 'El usuario no está habilitado para gestionar ventas.';
  END IF;

  SELECT upper(btrim(op.tipo_producto)), op.responsable_id
    INTO v_tipo, v_responsable_actual
  FROM public.operacion_productos op
  WHERE op.id = p_producto_operacion_id AND op.activo IS TRUE
  FOR UPDATE;

  IF NOT FOUND OR v_tipo NOT IN ('BAF', 'PORTA', 'LINEA_NUEVA') THEN
    RAISE EXCEPTION 'Producto no disponible para gestión.';
  END IF;

  IF v_responsable_actual IS DISTINCT FROM p_responsable_esperado THEN
    RAISE EXCEPTION 'El Responsable cambió. Actualizá la ficha antes de guardar.';
  END IF;

  IF v_rol = 'VENDEDOR' AND (
    (v_responsable_actual IS NOT NULL AND v_responsable_actual <> p_actor_id)
    OR p_responsable_nuevo IS DISTINCT FROM p_actor_id
  ) THEN
    RAISE EXCEPTION 'El producto está asignado a otro gestor.';
  END IF;

  IF v_rol = 'BBOO' AND p_responsable_nuevo IS DISTINCT FROM v_responsable_actual THEN
    RAISE EXCEPTION 'BBOO no puede cambiar al Responsable comercial.';
  END IF;

  IF p_responsable_nuevo IS DISTINCT FROM v_responsable_actual THEN
    IF EXISTS (
      SELECT 1 FROM public.transferencias_gestion_producto t
      WHERE t.producto_operacion_id = p_producto_operacion_id
    ) THEN
      RAISE EXCEPTION 'El Responsable ya fue transferido. Usá Reasignar gestión.';
    END IF;

    IF p_responsable_nuevo IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = p_responsable_nuevo AND p.activo IS TRUE
        AND p.rol = 'VENDEDOR' AND p.puede_gestionar_ventas IS TRUE
    ) THEN
      RAISE EXCEPTION 'El nuevo Responsable debe ser un vendedor gestor activo.';
    END IF;

    UPDATE public.operacion_productos
    SET responsable_id = p_responsable_nuevo,
        updated_at = v_ahora, updated_by = p_actor_id
    WHERE id = p_producto_operacion_id;
  END IF;

  IF v_tipo = 'BAF' THEN
    SELECT * INTO v_baf FROM public.gestion_producto_baf
    WHERE producto_operacion_id = p_producto_operacion_id
    FOR UPDATE;
    v_existe := FOUND;
    IF (v_existe AND (p_gestion_updated_at_esperada IS NULL
         OR v_baf.updated_at IS DISTINCT FROM p_gestion_updated_at_esperada))
       OR (NOT v_existe AND p_gestion_updated_at_esperada IS NOT NULL)
    THEN
      RAISE EXCEPTION 'La gestión BAF cambió. Actualizá la ficha antes de guardar.';
    END IF;

    v_baf := jsonb_populate_record(v_baf, p_payload);
    IF v_existe THEN
      UPDATE public.gestion_producto_baf SET
        responsable_id = p_responsable_nuevo,
        fecha_gestion = v_baf.fecha_gestion,
        prospector = v_baf.prospector,
        cia_celular = v_baf.cia_celular,
        sds = v_baf.sds,
        orden_trabajo = v_baf.orden_trabajo,
        linea_fija = v_baf.linea_fija,
        fecha_instalacion = v_baf.fecha_instalacion,
        ciclo_cuenta = v_baf.ciclo_cuenta,
        motivo_estado = v_baf.motivo_estado,
        estado_baf_id = v_baf.estado_baf_id,
        updated_at = v_ahora,
        updated_by = p_actor_id
      WHERE producto_operacion_id = p_producto_operacion_id
      RETURNING * INTO v_baf;
    ELSE
      INSERT INTO public.gestion_producto_baf (
        producto_operacion_id, responsable_id, fecha_gestion, prospector,
        cia_celular, sds, orden_trabajo, linea_fija, fecha_instalacion,
        ciclo_cuenta, motivo_estado, estado_baf_id, updated_at, updated_by
      ) VALUES (
        p_producto_operacion_id, p_responsable_nuevo, v_baf.fecha_gestion,
        v_baf.prospector, v_baf.cia_celular, v_baf.sds, v_baf.orden_trabajo,
        v_baf.linea_fija, v_baf.fecha_instalacion, v_baf.ciclo_cuenta,
        v_baf.motivo_estado, v_baf.estado_baf_id, v_ahora, p_actor_id
      ) RETURNING * INTO v_baf;
    END IF;
    RETURN to_jsonb(v_baf);
  END IF;

  SELECT * INTO v_movil FROM public.gestion_producto_movil
  WHERE producto_operacion_id = p_producto_operacion_id
  FOR UPDATE;
  v_existe := FOUND;
  IF (v_existe AND (p_gestion_updated_at_esperada IS NULL
       OR v_movil.updated_at IS DISTINCT FROM p_gestion_updated_at_esperada))
     OR (NOT v_existe AND p_gestion_updated_at_esperada IS NOT NULL)
  THEN
    RAISE EXCEPTION 'La gestión móvil cambió. Actualizá la ficha antes de guardar.';
  END IF;

  v_movil := jsonb_populate_record(v_movil, p_payload);
  IF v_existe THEN
    UPDATE public.gestion_producto_movil SET
      responsable_id = p_responsable_nuevo,
      bboo_id = v_movil.bboo_id,
      fecha_carga_stl = v_movil.fecha_carga_stl,
      sim = v_movil.sim,
      plan_cargado = v_movil.plan_cargado,
      sds = v_movil.sds,
      spn = v_movil.spn,
      pin_lnva_nro = v_movil.pin_lnva_nro,
      documentacion_dni = v_movil.documentacion_dni,
      fecha_porta = v_movil.fecha_porta,
      observaciones_gestion = v_movil.observaciones_gestion,
      estado_porta_id = v_movil.estado_porta_id,
      estado_bboo_id = v_movil.estado_bboo_id,
      numero_seguimiento = v_movil.numero_seguimiento,
      id_envio = v_movil.id_envio,
      legajo_enviado = v_movil.legajo_enviado,
      fecha_legajo_enviado = v_movil.fecha_legajo_enviado,
      updated_at = v_ahora,
      updated_by = p_actor_id
    WHERE producto_operacion_id = p_producto_operacion_id
    RETURNING * INTO v_movil;
  ELSE
    INSERT INTO public.gestion_producto_movil (
      producto_operacion_id, responsable_id, bboo_id, fecha_carga_stl, sim,
      plan_cargado, sds, spn, pin_lnva_nro, documentacion_dni, fecha_porta,
      observaciones_gestion, estado_porta_id, estado_bboo_id, numero_seguimiento,
      id_envio, legajo_enviado, fecha_legajo_enviado, updated_at, updated_by
    ) VALUES (
      p_producto_operacion_id, p_responsable_nuevo, v_movil.bboo_id,
      v_movil.fecha_carga_stl, v_movil.sim, v_movil.plan_cargado, v_movil.sds,
      v_movil.spn, v_movil.pin_lnva_nro, v_movil.documentacion_dni,
      v_movil.fecha_porta, v_movil.observaciones_gestion, v_movil.estado_porta_id,
      v_movil.estado_bboo_id, v_movil.numero_seguimiento, v_movil.id_envio,
      coalesce(v_movil.legajo_enviado, false), v_movil.fecha_legajo_enviado,
      v_ahora, p_actor_id
    ) RETURNING * INTO v_movil;
  END IF;
  RETURN to_jsonb(v_movil);
END;
$$;

REVOKE ALL ON FUNCTION public.guardar_gestion_producto_atomica(
  bigint, text, uuid, uuid, uuid, uuid, timestamptz, jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guardar_gestion_producto_atomica(
  bigint, text, uuid, uuid, uuid, uuid, timestamptz, jsonb
) TO service_role;

COMMENT ON FUNCTION public.guardar_gestion_producto_atomica(
  bigint, text, uuid, uuid, uuid, uuid, timestamptz, jsonb
) IS 'Guarda gestion y responsabilidad por producto bajo bloqueo propio. Solo invocable por el backend service_role.';
