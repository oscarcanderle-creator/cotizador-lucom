BEGIN;

-- Maestro compartido con la futura Auditoría de Ventas.
CREATE TABLE public.estados_auditoria (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo text NOT NULL UNIQUE CHECK (codigo ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  nombre text NOT NULL CHECK (btrim(nombre) <> '' AND char_length(nombre) <= 120),
  orden integer NOT NULL DEFAULT 0 CHECK (orden >= 0),
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX estados_auditoria_nombre_unique
  ON public.estados_auditoria (lower(btrim(nombre)));

INSERT INTO public.estados_auditoria(codigo, nombre, orden) VALUES
  ('APROBADA', 'Aprobada', 10),
  ('DOMICILIO_NO_VALIDADO', 'Domicilio no Validado', 20),
  ('RECHAZADA', 'Rechazada', 30);

-- Una gestión por registro WFM (nro_ot es UNIQUE en la fuente).
-- Los textos pueden guardarse antes de establecer el resultado.
-- El primer estado establecido fija Auditor y fecha definitivamente.
CREATE TABLE public.auditorias_cancelaciones_baf (
  reporte_wfm_id bigint PRIMARY KEY REFERENCES public.reporte_wfm(id) ON DELETE RESTRICT,
  ot text NOT NULL CHECK (btrim(ot) <> ''),
  datos_wfm jsonb NOT NULL CHECK (jsonb_typeof(datos_wfm) = 'object'),
  datos_venta jsonb NOT NULL CHECK (jsonb_typeof(datos_venta) = 'object'),
  motivo_real text CHECK (char_length(motivo_real) <= 20000),
  observaciones_auditoria text CHECK (char_length(observaciones_auditoria) <= 20000),
  estado_auditoria_id bigint REFERENCES public.estados_auditoria(id) ON DELETE RESTRICT,
  estado_codigo_snapshot text,
  estado_nombre_snapshot text,
  auditor_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  auditor_nombre text,
  fecha_auditoria timestamptz,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT auditorias_cancelaciones_baf_resultado_completo CHECK (
    (estado_auditoria_id IS NULL AND estado_codigo_snapshot IS NULL
      AND estado_nombre_snapshot IS NULL AND auditor_id IS NULL
      AND auditor_nombre IS NULL AND fecha_auditoria IS NULL)
    OR
    (estado_auditoria_id IS NOT NULL AND estado_codigo_snapshot IS NOT NULL
      AND estado_nombre_snapshot IS NOT NULL AND auditor_id IS NOT NULL
      AND auditor_nombre IS NOT NULL AND fecha_auditoria IS NOT NULL)
  )
);

CREATE TABLE public.historial_auditorias_cancelaciones_baf (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporte_wfm_id bigint NOT NULL
    REFERENCES public.auditorias_cancelaciones_baf(reporte_wfm_id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_nombre text NOT NULL,
  fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
  anterior jsonb,
  nuevo jsonb NOT NULL
);

CREATE INDEX historial_auditorias_cancelaciones_baf_caso_idx
  ON public.historial_auditorias_cancelaciones_baf(reporte_wfm_id, id DESC);

ALTER TABLE public.estados_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auditorias_cancelaciones_baf ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.historial_auditorias_cancelaciones_baf ENABLE ROW LEVEL SECURITY;
-- No acceso directo: todas las lecturas y escrituras se hacen mediante RPCs
-- que verifican al usuario autenticado y su rol vigente.
REVOKE ALL ON public.estados_auditoria, public.auditorias_cancelaciones_baf,
  public.historial_auditorias_cancelaciones_baf FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.estados_auditoria_id_seq,
  public.historial_auditorias_cancelaciones_baf_id_seq FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.proteger_resultado_auditoria_cancelacion_baf()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.reporte_wfm_id IS DISTINCT FROM OLD.reporte_wfm_id
      OR NEW.ot IS DISTINCT FROM OLD.ot
      OR NEW.datos_wfm IS DISTINCT FROM OLD.datos_wfm
      OR NEW.created_by IS DISTINCT FROM OLD.created_by
      OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'No se puede cambiar la identificación ni la información WFM original de la auditoría.'
      USING ERRCODE = '23514';
  END IF;
  IF OLD.estado_auditoria_id IS NOT NULL AND (
      NEW.estado_auditoria_id IS DISTINCT FROM OLD.estado_auditoria_id
      OR NEW.estado_codigo_snapshot IS DISTINCT FROM OLD.estado_codigo_snapshot
      OR NEW.estado_nombre_snapshot IS DISTINCT FROM OLD.estado_nombre_snapshot
      OR NEW.auditor_id IS DISTINCT FROM OLD.auditor_id
      OR NEW.auditor_nombre IS DISTINCT FROM OLD.auditor_nombre
      OR NEW.fecha_auditoria IS DISTINCT FROM OLD.fecha_auditoria
      OR NEW.datos_venta IS DISTINCT FROM OLD.datos_venta
  ) THEN
    RAISE EXCEPTION 'El estado de auditoría, Auditor y datos de venta al cierre son inalterables.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER proteger_resultado_auditoria_cancelacion_baf_trg
BEFORE UPDATE ON public.auditorias_cancelaciones_baf
FOR EACH ROW EXECUTE FUNCTION public.proteger_resultado_auditoria_cancelacion_baf();
REVOKE ALL ON FUNCTION public.proteger_resultado_auditoria_cancelacion_baf() FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.validar_acceso_auditorias_pgl(p_solo_admin boolean DEFAULT false)
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_rol text;
BEGIN
  SELECT upper(btrim(rol::text)) INTO v_rol
  FROM public.profiles WHERE id = v_actor AND activo IS TRUE;
  IF v_rol IS NULL OR v_rol NOT IN ('ADMIN','SUPERVISOR','BBOO')
      OR (p_solo_admin AND v_rol <> 'ADMIN') THEN
    RAISE EXCEPTION 'Sin permisos para auditorías.' USING ERRCODE = '42501';
  END IF;
  RETURN v_actor;
END;
$$;
REVOKE ALL ON FUNCTION public.validar_acceso_auditorias_pgl(boolean) FROM PUBLIC, anon, authenticated, service_role;

-- Consulta privada. Se usa exactamente el criterio comprobado por OT.
-- No se elige arbitrariamente una venta si hay coincidencias ambiguas.
CREATE VIEW public.gestion_cancelaciones_baf_fuente_v1 AS
SELECT
  w.id AS reporte_wfm_id,
  w.nro_ot AS ot,
  (nullif(btrim(w.motivo_cierre), '') IS NOT NULL
    AND lower(btrim(w.motivo_cierre)) <> 'instalada exitosamente') AS cancelada_actual_wfm,
  COALESCE(a.datos_wfm, jsonb_build_object(
    'fecha_cierre', w.fecha_cierre,
    'ot', w.nro_ot,
    'domicilio', w.domicilio,
    'cliente', w.cliente,
    'contratista', w.contratista,
    'tecnico', w.tecnico,
    'motivo_cierre', w.motivo_cierre
  )) AS datos_wfm,
  CASE WHEN a.estado_auditoria_id IS NOT NULL THEN a.datos_venta
    ELSE jsonb_build_object(
      'vinculacion', CASE WHEN vinc.cantidad = 1 THEN 'VINCULADA'
                         WHEN vinc.cantidad = 0 THEN 'SIN_VINCULAR'
                         ELSE 'AMBIGUA' END,
      'producto_operacion_id', p.id::text,
      'operacion_id', p.operacion_id,
      'sds', g.sds,
      'vendedor', o.vendedor,
      'responsable_id', COALESCE(p.responsable_id, g.responsable_id),
      'responsable', COALESCE(nullif(btrim(pr.nombre), ''), nullif(btrim(pr.vendedor), ''))
    )
  END AS datos_venta,
  a.motivo_real,
  a.observaciones_auditoria,
  a.estado_auditoria_id,
  a.estado_codigo_snapshot AS estado_codigo,
  a.estado_nombre_snapshot AS estado_nombre,
  a.auditor_id,
  a.auditor_nombre,
  a.fecha_auditoria,
  a.updated_at AS gestion_updated_at
FROM public.reporte_wfm w
LEFT JOIN public.auditorias_cancelaciones_baf a ON a.reporte_wfm_id = w.id
LEFT JOIN LATERAL (
  SELECT count(*) AS cantidad, min(gb.producto_operacion_id) AS producto_id
  FROM public.gestion_producto_baf gb
  JOIN public.operacion_productos pp ON pp.id = gb.producto_operacion_id
  WHERE btrim(gb.orden_trabajo::text) = btrim(w.nro_ot)
) vinc ON true
LEFT JOIN public.operacion_productos p ON vinc.cantidad = 1 AND p.id = vinc.producto_id
LEFT JOIN public.gestion_producto_baf g ON g.producto_operacion_id = p.id
  AND btrim(g.orden_trabajo::text) = btrim(w.nro_ot)
LEFT JOIN public.operaciones o ON o.id_operacion = p.operacion_id
LEFT JOIN public.profiles pr ON pr.id = COALESCE(p.responsable_id, g.responsable_id)
WHERE (nullif(btrim(w.motivo_cierre), '') IS NOT NULL
       AND lower(btrim(w.motivo_cierre)) <> 'instalada exitosamente')
   OR a.reporte_wfm_id IS NOT NULL;

REVOKE ALL ON public.gestion_cancelaciones_baf_fuente_v1 FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.listar_estados_auditoria()
RETURNS TABLE(id bigint, codigo text, nombre text, orden integer, activo boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.validar_acceso_auditorias_pgl(false);
  RETURN QUERY SELECT e.id, e.codigo, e.nombre, e.orden, e.activo
    FROM public.estados_auditoria e ORDER BY e.orden, e.nombre, e.id;
END;
$$;

CREATE FUNCTION public.guardar_estado_auditoria(
  p_id bigint, p_codigo text, p_nombre text, p_orden integer, p_activo boolean
)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_id bigint;
  v_codigo text := upper(btrim(coalesce(p_codigo, '')));
  v_nombre text := btrim(coalesce(p_nombre, ''));
BEGIN
  PERFORM public.validar_acceso_auditorias_pgl(true);
  IF v_nombre = '' OR char_length(v_nombre) > 120 OR p_orden IS NULL
     OR p_orden < 0 OR p_activo IS NULL THEN
    RAISE EXCEPTION 'Datos del estado inválidos.' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    IF v_codigo !~ '^[A-Z][A-Z0-9_]{0,63}$' THEN
      RAISE EXCEPTION 'Código interno inválido.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.estados_auditoria(codigo, nombre, orden, activo)
      VALUES(v_codigo, v_nombre, p_orden, p_activo) RETURNING id INTO v_id;
  ELSE
    -- Nunca se modifica el código interno ni se elimina un estado usado.
    UPDATE public.estados_auditoria
      SET nombre = v_nombre, orden = p_orden, activo = p_activo, updated_at = clock_timestamp()
      WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Estado de auditoría inexistente.' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.listar_gestion_cancelaciones_baf(
  p_desde date DEFAULT NULL,
  p_hasta date DEFAULT NULL,
  p_buscar text DEFAULT NULL,
  p_estado_id bigint DEFAULT NULL,
  p_motivo_cierre text DEFAULT NULL,
  p_pagina integer DEFAULT 1,
  p_limite integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_buscar text := nullif(btrim(p_buscar), '');
  v_resultado jsonb;
BEGIN
  PERFORM public.validar_acceso_auditorias_pgl(false);
  IF (p_desde IS NOT NULL AND p_hasta IS NOT NULL AND p_desde > p_hasta)
     OR p_pagina IS NULL OR p_pagina < 1 OR p_pagina > 100000
     OR p_limite IS NULL OR p_limite < 1 OR p_limite > 200
     OR (p_estado_id IS NOT NULL AND p_estado_id < 0)
     OR char_length(v_buscar) > 200 THEN
    RAISE EXCEPTION 'Filtros de auditoría inválidos.' USING ERRCODE = '22023';
  END IF;

  WITH filtradas AS MATERIALIZED (
    SELECT f.* FROM public.gestion_cancelaciones_baf_fuente_v1 f
    WHERE (p_desde IS NULL OR (f.datos_wfm->>'fecha_cierre')::date >= p_desde)
      AND (p_hasta IS NULL OR (f.datos_wfm->>'fecha_cierre')::date <= p_hasta)
      AND (p_estado_id IS NULL
        OR (p_estado_id = 0 AND f.estado_auditoria_id IS NULL)
        OR f.estado_auditoria_id = p_estado_id)
      AND (nullif(btrim(p_motivo_cierre), '') IS NULL
        OR lower(btrim(f.datos_wfm->>'motivo_cierre')) = lower(btrim(p_motivo_cierre)))
      AND (v_buscar IS NULL OR
        strpos(lower(concat_ws(' ', f.ot, f.datos_venta->>'sds',
          f.datos_wfm->>'cliente', f.datos_wfm->>'domicilio',
          f.datos_venta->>'vendedor', f.datos_venta->>'responsable',
          f.datos_wfm->>'contratista', f.datos_wfm->>'tecnico', f.auditor_nombre)), lower(v_buscar)) > 0)
  ), pagina AS (
    SELECT * FROM filtradas
    ORDER BY (datos_wfm->>'fecha_cierre')::date DESC NULLS LAST, reporte_wfm_id DESC
    LIMIT p_limite OFFSET ((p_pagina - 1)::bigint * p_limite)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtradas),
    'pendientes', (SELECT count(*) FROM filtradas WHERE estado_auditoria_id IS NULL),
    'auditadas', (SELECT count(*) FROM filtradas WHERE estado_auditoria_id IS NOT NULL),
    'registros', COALESCE((SELECT jsonb_agg(
      to_jsonb(p) || jsonb_build_object('reporte_wfm_id', p.reporte_wfm_id::text)
        ORDER BY (p.datos_wfm->>'fecha_cierre')::date DESC NULLS LAST, p.reporte_wfm_id DESC
      ) FROM pagina p), '[]'::jsonb),
    'pagina', p_pagina,
    'limite', p_limite
  ) INTO v_resultado;
  RETURN v_resultado;
END;
$$;

CREATE FUNCTION public.guardar_gestion_cancelaciones_baf(
  p_reporte_wfm_id bigint,
  p_motivo_real text,
  p_observaciones_auditoria text,
  p_estado_auditoria_id bigint,
  p_updated_at_esperado timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := public.validar_acceso_auditorias_pgl(false);
  v_actor_nombre text;
  v_estado_codigo text;
  v_estado_nombre text;
  v_motivo text := nullif(btrim(p_motivo_real), '');
  v_observaciones text := nullif(btrim(p_observaciones_auditoria), '');
  v_anterior public.auditorias_cancelaciones_baf%ROWTYPE;
  v_nuevo public.auditorias_cancelaciones_baf%ROWTYPE;
  v_fuente public.gestion_cancelaciones_baf_fuente_v1%ROWTYPE;
  v_existe boolean;
  v_ahora timestamptz;
BEGIN
  SELECT COALESCE(nullif(btrim(p.nombre), ''), nullif(btrim(p.vendedor), ''), p.id::text)
    INTO v_actor_nombre FROM public.profiles p WHERE p.id = v_actor;
  IF p_reporte_wfm_id IS NULL OR char_length(v_motivo) > 20000
      OR char_length(v_observaciones) > 20000 THEN
    RAISE EXCEPTION 'Datos de auditoría inválidos.' USING ERRCODE = '22023';
  END IF;

  -- Serializa guardados del mismo caso, incluso si aún no hay auditoría.
  -- No se cambia la fila WFM; el bloqueo se libera al concluir la transacción.
  PERFORM 1 FROM public.reporte_wfm w WHERE w.id = p_reporte_wfm_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Orden WFM inexistente.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_anterior FROM public.auditorias_cancelaciones_baf a
    WHERE a.reporte_wfm_id = p_reporte_wfm_id FOR UPDATE;
  v_existe := FOUND;
  IF (v_existe AND v_anterior.updated_at IS DISTINCT FROM p_updated_at_esperado)
      OR (NOT v_existe AND p_updated_at_esperado IS NOT NULL) THEN
    RAISE EXCEPTION 'La gestión fue modificada. Actualizá la ficha y revisá los datos antes de guardar.'
      USING ERRCODE = '40001';
  END IF;
  IF v_existe AND v_anterior.estado_auditoria_id IS NOT NULL
      AND p_estado_auditoria_id IS DISTINCT FROM v_anterior.estado_auditoria_id THEN
    RAISE EXCEPTION 'El estado de auditoría ya fue establecido y no se puede modificar.'
      USING ERRCODE = '23514';
  END IF;
  IF p_estado_auditoria_id IS NOT NULL
      AND (NOT v_existe OR v_anterior.estado_auditoria_id IS NULL) THEN
    SELECT e.codigo, e.nombre INTO v_estado_codigo, v_estado_nombre
      FROM public.estados_auditoria e
      WHERE e.id = p_estado_auditoria_id AND e.activo IS TRUE FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Seleccioná un estado de auditoría activo.' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT * INTO v_fuente FROM public.gestion_cancelaciones_baf_fuente_v1 f
    WHERE f.reporte_wfm_id = p_reporte_wfm_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La orden WFM no está identificada como cancelada.' USING ERRCODE = '22023';
  END IF;
  IF NOT v_existe AND NOT COALESCE(v_fuente.cancelada_actual_wfm, false) THEN
    RAISE EXCEPTION 'La orden WFM no está identificada como cancelada.' USING ERRCODE = '22023';
  END IF;
  -- No bloquear la auditoría por falta de validador o vinculación PGL.
  -- La vinculación ambigua se presenta explícitamente, sin inventar datos.
  IF NOT v_existe AND v_motivo IS NULL AND v_observaciones IS NULL AND p_estado_auditoria_id IS NULL THEN
    RAISE EXCEPTION 'Ingresá información para guardar la gestión.' USING ERRCODE = '22023';
  END IF;

  v_ahora := clock_timestamp();
  IF NOT v_existe THEN
    INSERT INTO public.auditorias_cancelaciones_baf(
      reporte_wfm_id, ot, datos_wfm, datos_venta, motivo_real, observaciones_auditoria,
      estado_auditoria_id, estado_codigo_snapshot, estado_nombre_snapshot, auditor_id, auditor_nombre, fecha_auditoria,
      created_by, updated_by, created_at, updated_at
    ) VALUES(
      p_reporte_wfm_id, v_fuente.ot, v_fuente.datos_wfm, v_fuente.datos_venta,
      v_motivo, v_observaciones, p_estado_auditoria_id, v_estado_codigo, v_estado_nombre,
      CASE WHEN p_estado_auditoria_id IS NOT NULL THEN v_actor END,
      CASE WHEN p_estado_auditoria_id IS NOT NULL THEN v_actor_nombre END,
      CASE WHEN p_estado_auditoria_id IS NOT NULL THEN v_ahora END,
      v_actor, v_actor, v_ahora, v_ahora
    ) RETURNING * INTO v_nuevo;
  ELSE
    IF v_anterior.motivo_real IS NOT DISTINCT FROM v_motivo
       AND v_anterior.observaciones_auditoria IS NOT DISTINCT FROM v_observaciones
       AND v_anterior.estado_auditoria_id IS NOT DISTINCT FROM p_estado_auditoria_id THEN
      RETURN jsonb_build_object('ok', true, 'sin_cambios', true,
        'updated_at', v_anterior.updated_at, 'auditor_id', v_anterior.auditor_id,
        'estado_auditoria_id', v_anterior.estado_auditoria_id);
    END IF;
    UPDATE public.auditorias_cancelaciones_baf a
      SET motivo_real = v_motivo, observaciones_auditoria = v_observaciones,
        estado_auditoria_id = p_estado_auditoria_id,
        estado_codigo_snapshot = CASE WHEN a.estado_auditoria_id IS NULL THEN v_estado_codigo ELSE a.estado_codigo_snapshot END,
        estado_nombre_snapshot = CASE WHEN a.estado_auditoria_id IS NULL THEN v_estado_nombre ELSE a.estado_nombre_snapshot END,
        auditor_id = CASE WHEN a.estado_auditoria_id IS NULL AND p_estado_auditoria_id IS NOT NULL
          THEN v_actor ELSE a.auditor_id END,
        auditor_nombre = CASE WHEN a.estado_auditoria_id IS NULL AND p_estado_auditoria_id IS NOT NULL
          THEN v_actor_nombre ELSE a.auditor_nombre END,
        fecha_auditoria = CASE WHEN a.estado_auditoria_id IS NULL AND p_estado_auditoria_id IS NOT NULL
          THEN v_ahora ELSE a.fecha_auditoria END,
        datos_venta = CASE WHEN a.estado_auditoria_id IS NULL
          THEN v_fuente.datos_venta ELSE a.datos_venta END,
        updated_by = v_actor, updated_at = v_ahora
      WHERE a.reporte_wfm_id = p_reporte_wfm_id RETURNING * INTO v_nuevo;
  END IF;

  INSERT INTO public.historial_auditorias_cancelaciones_baf(
    reporte_wfm_id, actor_id, actor_nombre, fecha, anterior, nuevo
  ) VALUES(
    p_reporte_wfm_id, v_actor, v_actor_nombre, v_ahora,
    CASE WHEN v_existe THEN to_jsonb(v_anterior) - 'datos_wfm' - 'datos_venta' END,
    to_jsonb(v_nuevo) - 'datos_wfm' - 'datos_venta'
  );
  RETURN jsonb_build_object('ok', true, 'updated_at', v_nuevo.updated_at,
    'auditor_id', v_nuevo.auditor_id, 'auditor_nombre', v_nuevo.auditor_nombre,
    'estado_auditoria_id', v_nuevo.estado_auditoria_id);
END;
$$;

CREATE FUNCTION public.historial_gestion_cancelaciones_baf(p_reporte_wfm_id bigint)
RETURNS TABLE(id bigint, fecha timestamptz, actor_nombre text, anterior jsonb, nuevo jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.validar_acceso_auditorias_pgl(false);
  RETURN QUERY SELECT h.id, h.fecha, h.actor_nombre, h.anterior, h.nuevo
  FROM public.historial_auditorias_cancelaciones_baf h
  WHERE h.reporte_wfm_id = p_reporte_wfm_id ORDER BY h.id DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.listar_estados_auditoria(),
  public.guardar_estado_auditoria(bigint,text,text,integer,boolean),
  public.listar_gestion_cancelaciones_baf(date,date,text,bigint,text,integer,integer),
  public.guardar_gestion_cancelaciones_baf(bigint,text,text,bigint,timestamptz),
  public.historial_gestion_cancelaciones_baf(bigint)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.listar_estados_auditoria(),
  public.guardar_estado_auditoria(bigint,text,text,integer,boolean),
  public.listar_gestion_cancelaciones_baf(date,date,text,bigint,text,integer,integer),
  public.guardar_gestion_cancelaciones_baf(bigint,text,text,bigint,timestamptz),
  public.historial_gestion_cancelaciones_baf(bigint)
  TO authenticated;

COMMIT;
