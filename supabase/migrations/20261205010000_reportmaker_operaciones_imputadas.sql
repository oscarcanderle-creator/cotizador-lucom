CREATE OR REPLACE FUNCTION public.reportmaker_operaciones_imputadas_v1(
    p_desde date, p_hasta date, p_sigla text DEFAULT NULL
)
RETURNS TABLE (
    id_operacion text, tipo text, fecha_hora timestamptz,
    vendedor text, origen_dato text, cliente_id bigint, domicilio_id bigint,
    grupo_comercial text, computa_vendedor boolean
)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    SELECT o.id_operacion, o.tipo, o.fecha_hora, o.vendedor,
           o.origen_dato, o.cliente_id, o.domicilio_id,
           imp.grupo_comercial, imp.computa_vendedor
    FROM public.operaciones o
    CROSS JOIN LATERAL public.resolver_imputacion_comercial(o.vendedor, o.origen_dato) imp
    WHERE o.tipo IN ('BAF', 'PORTA')
      AND o.fecha_hora >= (p_desde::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires')
      AND o.fecha_hora < ((p_hasta + 1)::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires')
      AND (p_sigla IS NULL OR (p_sigla ~ '^[A-Z0-9]{2}$' AND imp.grupo_comercial = p_sigla));
$$;
REVOKE ALL ON FUNCTION public.reportmaker_operaciones_imputadas_v1(date,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reportmaker_operaciones_imputadas_v1(date,date,text) TO service_role;
