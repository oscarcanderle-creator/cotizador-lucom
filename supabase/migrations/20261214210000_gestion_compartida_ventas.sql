-- Migración candidata: requiere API coordinada y pruebas antes de producción.
BEGIN;

CREATE OR REPLACE FUNCTION public.guardar_gestion_producto_atomica(p_producto_operacion_id bigint, p_recurso_clave text, p_sesion_token uuid, p_actor_id uuid, p_responsable_esperado uuid, p_responsable_nuevo uuid, p_gestion_updated_at_esperada timestamp with time zone, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_clave text;
  v_tipo text;
  v_responsable_actual uuid;
  v_rol text;
  v_habilitado boolean;
  v_baf public.gestion_producto_baf%ROWTYPE;
  v_movil public.gestion_producto_movil%ROWTYPE;
  v_existe boolean;
  v_estado_actual integer;
  v_estado_nuevo integer;
  v_final_actual boolean;
  v_final_nuevo boolean;
  v_cierre_gestor boolean := false;
  v_responsable_calculado uuid;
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

  IF v_tipo = 'BAF' THEN
    SELECT estado_baf_id INTO v_estado_actual FROM public.gestion_producto_baf
    WHERE producto_operacion_id = p_producto_operacion_id FOR UPDATE;
    v_estado_nuevo := CASE WHEN p_payload ? 'estado_baf_id'
      THEN (p_payload->>'estado_baf_id')::integer ELSE v_estado_actual END;
    v_final_actual := coalesce(v_estado_actual IN (1,2), false);
    v_final_nuevo := coalesce(v_estado_nuevo IN (1,2), false);
  ELSE
    SELECT estado_porta_id INTO v_estado_actual FROM public.gestion_producto_movil
    WHERE producto_operacion_id = p_producto_operacion_id FOR UPDATE;
    v_estado_nuevo := CASE WHEN p_payload ? 'estado_porta_id'
      THEN (p_payload->>'estado_porta_id')::integer ELSE v_estado_actual END;
    v_final_actual := coalesce(v_estado_actual IN (23,26), false);
    v_final_nuevo := coalesce(v_estado_nuevo IN (23,26), false);
  END IF;

  IF v_rol = 'VENDEDOR' THEN
    IF v_final_actual AND v_responsable_actual IS DISTINCT FROM p_actor_id THEN
      RAISE EXCEPTION 'La gestión finalizada pertenece a otro Responsable.';
    END IF;
    v_cierre_gestor := NOT v_final_actual AND v_final_nuevo;
    v_responsable_calculado := CASE WHEN v_cierre_gestor THEN p_actor_id
      ELSE coalesce(v_responsable_actual, p_actor_id) END;
    IF p_responsable_nuevo IS DISTINCT FROM v_responsable_calculado THEN
      RAISE EXCEPTION 'Responsable incompatible con el estado de gestión. Actualizá la ficha.';
    END IF;
  END IF;

  IF v_rol = 'BBOO' AND p_responsable_nuevo IS DISTINCT FROM v_responsable_actual THEN
    RAISE EXCEPTION 'BBOO no puede cambiar al Responsable comercial.';
  END IF;

  IF p_responsable_nuevo IS DISTINCT FROM v_responsable_actual THEN
    IF NOT v_cierre_gestor AND EXISTS (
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

    IF v_cierre_gestor THEN
      PERFORM set_config('pgl.transferencia_gestion_autorizada', 'si', true);
    END IF;
    UPDATE public.operacion_productos
    SET responsable_id = p_responsable_nuevo,
        updated_at = v_ahora, updated_by = p_actor_id
    WHERE id = p_producto_operacion_id;
    IF v_cierre_gestor THEN
      PERFORM set_config('pgl.transferencia_gestion_autorizada', '', true);
    END IF;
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
$function$;

CREATE OR REPLACE FUNCTION public.transferir_gestion_producto(p_producto_operacion_id bigint, p_responsable_nuevo_id uuid, p_motivo text, p_recurso_clave text, p_responsable_anterior_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_rol_actor text;
  v_clave text;
  v_grupo_clave text;
  v_puede_gestionar boolean;
  v_tipo text;
  v_responsable_anterior uuid;
  v_anterior_nombre text;
  v_nuevo_nombre text;
  v_motivo text := trim(COALESCE(p_motivo, ''));
  v_ahora timestamptz := now();
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Sesión no válida.';
  END IF;
  IF p_producto_operacion_id IS NULL OR p_producto_operacion_id <= 0 OR p_responsable_nuevo_id IS NULL THEN
    RAISE EXCEPTION 'Producto o nuevo Responsable inválido.';
  END IF;
  IF length(v_motivo) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'El motivo de la transferencia es obligatorio (máximo 500 caracteres).';
  END IF;

  SELECT p.rol, p.puede_gestionar_ventas
  INTO v_rol_actor, v_puede_gestionar
  FROM public.profiles p
  WHERE p.id = v_actor_id AND p.activo = true;
  IF v_rol_actor IS NULL OR NOT (
    v_rol_actor IN ('ADMIN', 'SUPERVISOR')
    OR (v_rol_actor = 'VENDEDOR' AND v_puede_gestionar = true)
  ) THEN
    RAISE EXCEPTION 'No tenés permiso para transferir gestiones.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_responsable_nuevo_id
      AND p.activo = true
      AND p.rol = 'VENDEDOR'
      AND p.puede_gestionar_ventas = true
  ) THEN
    RAISE EXCEPTION 'El nuevo Responsable debe ser un vendedor gestor activo.';
  END IF;

  SELECT op.operacion_id::text INTO v_clave
  FROM public.operacion_productos op
  WHERE op.id = p_producto_operacion_id AND op.activo = true;
  IF v_clave IS NULL OR p_recurso_clave IS DISTINCT FROM v_clave THEN
    RAISE EXCEPTION 'Recurso o sesión de gestión inválidos.';
  END IF;
  -- La ficha legacy de PORTA utiliza grupo_operacion como clave de bloqueo.
  -- Comprobar ambas claves evita transferir una operación todavía abierta.
  SELECT CASE
    WHEN upper(btrim(coalesce(o.tipo, ''))) = 'PORTA'
      THEN nullif(btrim(o.grupo_operacion), '')
    ELSE NULL
  END INTO v_grupo_clave
  FROM public.operaciones o
  WHERE o.id_operacion = v_clave
  LIMIT 1;

  PERFORM pg_advisory_xact_lock(hashtextextended('VENTA:' || v_clave, 0));
  IF v_grupo_clave IS NOT NULL AND v_grupo_clave <> v_clave THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('VENTA:' || v_grupo_clave, 0));
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.bloqueos_gestion b
    WHERE b.tipo_recurso = 'VENTA'
      AND (b.recurso_clave = v_clave OR b.recurso_clave = v_grupo_clave)
      AND b.vence_en > clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'La venta está abierta en Gestión. Cerrá la sesión antes de reasignar.';
  END IF;

  -- Orden común al guardado: bloqueo de venta, producto y después gestión.
  -- Evita interbloqueos en solicitudes simultáneas de guardado/transferencia.
  SELECT upper(trim(op.tipo_producto)), op.responsable_id
  INTO v_tipo, v_responsable_anterior
  FROM public.operacion_productos op
  WHERE op.id = p_producto_operacion_id AND op.activo = true
  FOR UPDATE;

  IF v_tipo = 'BAF' THEN
    PERFORM 1 FROM public.gestion_producto_baf g
    WHERE g.producto_operacion_id = p_producto_operacion_id
    FOR UPDATE;
  ELSIF v_tipo IN ('PORTA', 'LINEA_NUEVA') THEN
    PERFORM 1 FROM public.gestion_producto_movil g
    WHERE g.producto_operacion_id = p_producto_operacion_id
    FOR UPDATE;
  END IF;

  IF NOT FOUND OR v_tipo NOT IN ('BAF', 'PORTA', 'LINEA_NUEVA') THEN
    RAISE EXCEPTION 'El producto no existe o no admite transferencia.';
  END IF;
  IF v_responsable_anterior IS DISTINCT FROM p_responsable_anterior_id THEN
    RAISE EXCEPTION 'El Responsable cambió. Actualizá la ficha.';
  END IF;
  IF v_responsable_anterior IS NULL THEN
    RAISE EXCEPTION 'El producto todavía no tiene Responsable asignado.';
  END IF;
  IF v_responsable_anterior = p_responsable_nuevo_id THEN
    RAISE EXCEPTION 'El nuevo Responsable debe ser diferente del actual.';
  END IF;
  IF v_rol_actor = 'VENDEDOR' AND v_responsable_anterior <> v_actor_id THEN
    RAISE EXCEPTION 'Solo el Responsable actual puede transferir su gestión.';
  END IF;

  IF v_tipo = 'BAF' THEN
    IF EXISTS (
      SELECT 1
      FROM public.gestion_producto_baf g
      JOIN public.estados_baf e ON e.id = g.estado_baf_id
      WHERE g.producto_operacion_id = p_producto_operacion_id
        AND (
          replace(upper(trim(COALESCE(e.codigo, ''))), '_', ' ') IN ('CARGADO', 'FINALIZADA', 'FINALIZADO', 'CANCELADA', 'CANCELADO')
          OR replace(upper(trim(COALESCE(e.nombre, ''))), '_', ' ') IN ('CARGADO', 'FINALIZADA', 'FINALIZADO', 'CANCELADA', 'CANCELADO')
        )
    ) OR EXISTS (
      SELECT 1
      FROM public.historial_estados_producto h
      JOIN public.estados_baf e ON (
        h.estado_nuevo = e.id::text
        OR replace(upper(trim(h.estado_nuevo)), '_', ' ') = replace(upper(trim(COALESCE(e.codigo, ''))), '_', ' ')
      )
      WHERE h.producto_operacion_id = p_producto_operacion_id
        AND h.tipo_estado = 'BAF'
        AND (
          replace(upper(trim(COALESCE(e.codigo, ''))), '_', ' ') IN ('CARGADO', 'FINALIZADA', 'FINALIZADO', 'CANCELADA', 'CANCELADO')
          OR replace(upper(trim(COALESCE(e.nombre, ''))), '_', ' ') IN ('CARGADO', 'FINALIZADA', 'FINALIZADO', 'CANCELADA', 'CANCELADO')
        )
    ) THEN
      RAISE EXCEPTION 'La gestión BAF alcanzó un estado final y no puede transferirse.';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM public.gestion_producto_movil g
      JOIN public.estados_porta e ON e.id = g.estado_porta_id
      WHERE g.producto_operacion_id = p_producto_operacion_id
        AND (
          replace(upper(trim(COALESCE(e.codigo, ''))), '_', ' ') IN ('VALIDACION', 'VENTA VALIDADA', 'RECHAZADO PORTA')
          OR replace(upper(trim(COALESCE(e.nombre, ''))), '_', ' ') IN ('VENTA VALIDADA', 'RECHAZADO')
        )
    ) OR EXISTS (
      SELECT 1
      FROM public.historial_estados_producto h
      JOIN public.estados_porta e ON (
        h.estado_nuevo = e.id::text
        OR replace(upper(trim(h.estado_nuevo)), '_', ' ') = replace(upper(trim(COALESCE(e.codigo, ''))), '_', ' ')
      )
      WHERE h.producto_operacion_id = p_producto_operacion_id
        AND h.tipo_estado = 'VENDEDOR'
        AND (
          replace(upper(trim(COALESCE(e.codigo, ''))), '_', ' ') IN ('VALIDACION', 'VENTA VALIDADA', 'RECHAZADO PORTA')
          OR replace(upper(trim(COALESCE(e.nombre, ''))), '_', ' ') IN ('VENTA VALIDADA', 'RECHAZADO')
        )
    ) THEN
      RAISE EXCEPTION 'La gestión móvil alcanzó un estado final y no puede transferirse.';
    END IF;
  END IF;

  SELECT COALESCE(NULLIF(trim(p.vendedor), ''), NULLIF(trim(p.nombre), ''), p.id::text)
  INTO v_anterior_nombre FROM public.profiles p WHERE p.id = v_responsable_anterior;
  SELECT COALESCE(NULLIF(trim(p.vendedor), ''), NULLIF(trim(p.nombre), ''), p.id::text)
  INTO v_nuevo_nombre FROM public.profiles p WHERE p.id = p_responsable_nuevo_id;

  -- Estas actualizaciones, la bitácora y el historial son atómicos.
  PERFORM set_config('pgl.transferencia_gestion_autorizada', 'si', true);
  UPDATE public.operacion_productos
    SET responsable_id = p_responsable_nuevo_id,
        updated_at = v_ahora, updated_by = v_actor_id
    WHERE id = p_producto_operacion_id;

  IF v_tipo = 'BAF' THEN
    UPDATE public.gestion_producto_baf
      SET responsable_id = p_responsable_nuevo_id,
          updated_at = v_ahora, updated_by = v_actor_id
      WHERE producto_operacion_id = p_producto_operacion_id;
  ELSE
    UPDATE public.gestion_producto_movil
      SET responsable_id = p_responsable_nuevo_id,
          updated_at = v_ahora, updated_by = v_actor_id
      WHERE producto_operacion_id = p_producto_operacion_id;
  END IF;

  INSERT INTO public.transferencias_gestion_producto (
    producto_operacion_id, responsable_anterior_id, responsable_nuevo_id, usuario_id, motivo
  ) VALUES (
    p_producto_operacion_id, v_responsable_anterior, p_responsable_nuevo_id, v_actor_id, v_motivo
  );

  INSERT INTO public.historial_producto (
    producto_operacion_id, tipo_accion, campo, etiqueta, valor_anterior,
    valor_nuevo, usuario_id, rol_actor, observacion
  ) VALUES (
    p_producto_operacion_id, 'MODIFICACION', 'Responsable', 'Transferencia de gestión',
    COALESCE(v_anterior_nombre, v_responsable_anterior::text),
    COALESCE(v_nuevo_nombre, p_responsable_nuevo_id::text),
    v_actor_id, v_rol_actor, 'Motivo: ' || v_motivo
  );

  RETURN jsonb_build_object(
    'producto_operacion_id', p_producto_operacion_id,
    'responsable_anterior_id', v_responsable_anterior,
    'responsable_nuevo_id', p_responsable_nuevo_id
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.transferir_gestion_producto(bigint, uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transferir_gestion_producto(bigint, uuid, text, text, uuid) TO authenticated, service_role;

COMMIT;
