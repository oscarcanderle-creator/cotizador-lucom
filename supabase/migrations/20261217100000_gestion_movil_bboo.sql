BEGIN;

-- Aplicar la regla al estado anterior, permitiendo la transición a Venta Validada.
-- La RPC de producto ya bloquea la fila y contrasta la versión antes del UPDATE.
-- Conservar su firma, ACL, validaciones de sesión y la rama BAF instalada.
DO $migration$
DECLARE
  firma regprocedure := 'public.guardar_gestion_producto_atomica(bigint,text,uuid,uuid,uuid,uuid,timestamptz,jsonb)'::regprocedure;
  ddl text := pg_get_functiondef(firma);
  punto text := 'v_movil := jsonb_populate_record(v_movil, p_payload);';
BEGIN
  IF array_length(string_to_array(ddl, punto), 1) <> 2 OR
     position('v_gestion_movil_protegida' in ddl) > 0 THEN
    RAISE EXCEPTION 'Revisar la versión instalada de guardar_gestion_producto_atomica';
  END IF;
  EXECUTE replace(ddl, punto, $guard$
  -- v_gestion_movil_protegida
  IF v_rol = 'VENDEDOR' AND EXISTS (
    SELECT FROM public.estados_porta e WHERE e.id = v_movil.estado_porta_id
      AND (upper(trim(e.nombre)) = 'VENTA VALIDADA'
        OR upper(trim(e.codigo)) IN ('VALIDACION','VALIDADO','VENTA_VALIDADA'))
  ) THEN
    RAISE EXCEPTION 'Venta Validada. Solo consulta.';
  END IF;

  IF v_rol = 'BBOO' THEN
    IF p_payload ? 'pin_lnva_nro' AND (p_payload->>'pin_lnva_nro') IS DISTINCT FROM v_movil.pin_lnva_nro
       AND EXISTS (
         SELECT FROM (
           SELECT codigo, nombre FROM public.estados_porta WHERE id = v_movil.estado_porta_id
           UNION ALL SELECT codigo, nombre FROM public.estados_bboo WHERE id = v_movil.estado_bboo_id
         ) e, LATERAL unnest(array[e.codigo,e.nombre]) t(valor)
         WHERE translate(upper(trim(valor)), 'Í ', 'I_') IN
           ('ACTIVA_NRO_PORTADO','LINEA_NUEVA_ACTIVA','CANCELADA','CANCELADO','RECHAZADO','RECHAZADA','RECHAZADO_PORTA')
       ) THEN
      RAISE EXCEPTION 'No se puede cambiar el PIN en un estado final.';
    END IF;
    IF p_payload - 'pin_lnva_nro' = '{}'::jsonb AND p_payload ? 'pin_lnva_nro' THEN
      IF v_existe THEN
        UPDATE public.gestion_producto_movil
        SET pin_lnva_nro = p_payload->>'pin_lnva_nro', updated_at = v_ahora, updated_by = p_actor_id
        WHERE producto_operacion_id = p_producto_operacion_id RETURNING * INTO v_movil;
        RETURN to_jsonb(v_movil);
      END IF;
      -- Sin fila previa, el INSERT original conserva el Responsable del producto.
    ELSIF v_movil.bboo_id IS NOT NULL AND v_movil.bboo_id <> p_actor_id THEN
      RAISE EXCEPTION 'La gestión está asignada a otro BBOO.';
    END IF;
  END IF;
  $guard$ || punto);
END;
$migration$;

-- Las RPC legacy admiten llamadas authenticated directas, incluso fuera de Next.
CREATE FUNCTION public.proteger_gestion_porta_validada() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := auth.uid();
  rol_actor text;
BEGIN
  SELECT rol INTO rol_actor FROM public.profiles WHERE id = actor;
  IF rol_actor = 'VENDEDOR' AND EXISTS (
    SELECT FROM public.estados_porta e WHERE e.id = OLD.estado_porta_id
      AND (upper(trim(e.nombre)) = 'VENTA VALIDADA'
        OR upper(trim(e.codigo)) IN ('VALIDACION','VALIDADO','VENTA_VALIDADA'))
  ) THEN
    RAISE EXCEPTION 'Venta Validada. Solo consulta.';
  END IF;
  IF rol_actor = 'BBOO' THEN
    IF NEW.pin_lnva_nro IS DISTINCT FROM OLD.pin_lnva_nro AND EXISTS (
      SELECT FROM (
        SELECT codigo, nombre FROM public.estados_porta WHERE id = OLD.estado_porta_id
        UNION ALL SELECT codigo, nombre FROM public.estados_bboo WHERE id = OLD.estado_bboo_id
      ) e, LATERAL unnest(array[e.codigo,e.nombre]) t(valor)
      WHERE translate(upper(trim(valor)), 'Í ', 'I_') IN
        ('ACTIVA_NRO_PORTADO','LINEA_NUEVA_ACTIVA','CANCELADA','CANCELADO','RECHAZADO','RECHAZADA','RECHAZADO_PORTA')
    ) THEN
      RAISE EXCEPTION 'No se puede cambiar el PIN en un estado final.';
    END IF;
    -- Una RPC legacy no puede tomar la venta por reenviar el responsable
    -- junto con el PIN o al guardar exactamente los datos existentes.
    IF (to_jsonb(NEW) - ARRAY['pin_lnva_nro','updated_at','updated_by','bboo_id']) IS NOT DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['pin_lnva_nro','updated_at','updated_by','bboo_id']) THEN
      NEW.bboo_id := OLD.bboo_id;
    END IF;
    IF OLD.bboo_id IS NOT NULL AND OLD.bboo_id <> actor AND
       (to_jsonb(NEW) - ARRAY['pin_lnva_nro','updated_at','updated_by']) IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['pin_lnva_nro','updated_at','updated_by']) THEN
      RAISE EXCEPTION 'La gestión está asignada a otro BBOO.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.proteger_gestion_porta_validada() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER proteger_gestion_porta_validada_trg BEFORE UPDATE ON public.gestion_porta
FOR EACH ROW EXECUTE FUNCTION public.proteger_gestion_porta_validada();

COMMIT;
