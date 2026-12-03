BEGIN;

-- 1. Índice para recuperar el último evento de cada producto.
CREATE INDEX IF NOT EXISTS historial_producto_ultima_gestion_idx
ON public.historial_producto (
    producto_operacion_id,
    fecha_hora DESC
);

-- 2. Incorporación de la columna al catálogo de vistas.
INSERT INTO public.catalogo_columnas_gestion_ventas (
    campo,
    etiqueta_default,
    ancho_default,
    orden_default,
    activo,
    aplica_baf,
    aplica_porta,
    aplica_ln,
    aplica_consulta
)
VALUES (
    'ultima_gestion',
    'Última Gestión',
    160,
    34,
    true,
    true,
    true,
    true,
    false
)
ON CONFLICT (campo) DO NOTHING;

-- 3. Recuperar la última gestión por operación.
CREATE OR REPLACE FUNCTION public.gestion_ventas_ultima_gestion_v1(
    p_operacion_ids text[]
)
RETURNS TABLE (
    operacion_id text,
    ultima_gestion timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $function$
    SELECT
        op.operacion_id,
        MAX(h.fecha_hora) AS ultima_gestion
    FROM public.operacion_productos op
    JOIN LATERAL (
        SELECT hp.fecha_hora
        FROM public.historial_producto hp
        WHERE hp.producto_operacion_id = op.id
          AND hp.tipo_accion = 'MODIFICACION'
          AND hp.rol_actor IN (
              'ADMIN',
              'SUPERVISOR',
              'BBOO',
              'VENDEDOR'
          )
        ORDER BY hp.fecha_hora DESC
        LIMIT 1
    ) h ON true
    WHERE op.operacion_id = ANY(p_operacion_ids)
    GROUP BY op.operacion_id;
$function$;

REVOKE ALL ON FUNCTION
    public.gestion_ventas_ultima_gestion_v1(text[])
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.gestion_ventas_ultima_gestion_v1(text[])
TO service_role;

COMMIT;
