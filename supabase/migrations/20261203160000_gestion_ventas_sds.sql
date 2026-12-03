BEGIN;

CREATE OR REPLACE FUNCTION public.gestion_ventas_sds_v1()
RETURNS TABLE (
    operacion_id text,
    sds text[]
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $function$

WITH productos_activos AS MATERIALIZED (
    SELECT
        p.id,
        p.operacion_id,
        p.tipo_producto
    FROM public.operacion_productos p
    WHERE p.activo IS TRUE
),

fuentes AS (

    -- BAF: modelo actual.

    SELECT
        p.operacion_id,
        g.sds
    FROM productos_activos p
    JOIN public.gestion_producto_baf g
        ON g.producto_operacion_id = p.id
    WHERE p.tipo_producto = 'BAF'

    UNION ALL

    -- PORTA y LN: modelo actual.

    SELECT
        p.operacion_id,
        g.sds
    FROM productos_activos p
    JOIN public.gestion_producto_movil g
        ON g.producto_operacion_id = p.id
    WHERE p.tipo_producto IN (
        'PORTA', 'LINEA_NUEVA'
    )

    UNION ALL

    -- BAF: modelo historico.

    SELECT
        g.operacion_id,
        g.sds
    FROM public.gestion_baf g
    WHERE NOT EXISTS (
        SELECT 1
        FROM productos_activos p
        WHERE p.operacion_id = g.operacion_id
    )

    UNION ALL

    -- PORTA y LN: modelo historico.

    SELECT
        g.operacion_id,
        g.sds
    FROM public.gestion_porta g
    WHERE NOT EXISTS (
        SELECT 1
        FROM productos_activos p
        WHERE p.operacion_id = g.operacion_id
    )
)

SELECT
    f.operacion_id,
    ARRAY_AGG(
        DISTINCT UPPER(BTRIM(f.sds))
        ORDER BY UPPER(BTRIM(f.sds))
    ) AS sds
FROM fuentes f
WHERE BTRIM(COALESCE(f.sds, '')) <> ''
GROUP BY f.operacion_id;

$function$;

REVOKE ALL ON FUNCTION
    public.gestion_ventas_sds_v1()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.gestion_ventas_sds_v1()
TO service_role;

COMMIT;
