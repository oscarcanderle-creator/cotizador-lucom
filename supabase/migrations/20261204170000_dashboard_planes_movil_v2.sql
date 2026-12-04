CREATE OR REPLACE FUNCTION public.dashboard_planes_movil_v2(p_desde date, p_hasta date, p_sigla text DEFAULT NULL::text)
 RETURNS TABLE(fecha date, plan text, porta bigint, ln bigint, fwa bigint, grupo_comercial text, vendedor text, computa_vendedor boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
WITH limites AS (
    SELECT
        p_desde::timestamp
            AT TIME ZONE 'America/Argentina/Buenos_Aires' AS inicio,
        (p_hasta + 1)::timestamp
            AT TIME ZONE 'America/Argentina/Buenos_Aires' AS fin
),
base AS (
    SELECT
        (
            g.fecha_carga_stl AT TIME ZONE
            'America/Argentina/Buenos_Aires'
        )::date AS dia,

        p.tipo_producto,
        r.grupo_comercial,
        btrim(o.vendedor) AS vendedor,
        r.computa_vendedor,

        upper(
            btrim(
                regexp_replace(
                    coalesce(
                        nullif(g.plan_cargado, ''),
                        p.plan_snapshot,
                        ''
                    ),
                    '[[:space:]]+',
                    ' ',
                    'g'
                )
            )
        ) AS plan_original,

        (
            d.es_fwa IS TRUE
            OR coalesce(g.plan_cargado, '') ~* '\mFWA\M'
            OR coalesce(p.plan_snapshot, '') ~* '\mFWA\M'
        ) AS es_fwa

    FROM public.gestion_producto_movil g

    JOIN public.operacion_productos p
        ON p.id = g.producto_operacion_id

    JOIN public.operaciones o
        ON o.id_operacion = p.operacion_id

    JOIN public.estados_bboo e
        ON e.id = g.estado_bboo_id

    LEFT JOIN public.operacion_producto_movil d
        ON d.producto_operacion_id = p.id

    CROSS JOIN LATERAL public.resolver_imputacion_comercial(o.vendedor, o.origen_dato) r
    CROSS JOIN limites l

    WHERE p.activo = true

        AND p.tipo_producto IN (
            'PORTA',
            'LINEA_NUEVA'
        )

        AND upper(btrim(e.nombre)) = 'CARGADO STL'

        AND g.fecha_carga_stl >= l.inicio
        AND g.fecha_carga_stl < l.fin

        AND (p_sigla IS NULL OR r.grupo_comercial = p_sigla)
),
clasificados AS (
    SELECT
        b.dia,
        b.tipo_producto,
        b.es_fwa,
        b.grupo_comercial,
        b.vendedor,
        b.computa_vendedor,
        CASE
            WHEN b.es_fwa THEN 'FWA'
            WHEN m.gb IS NOT NULL
                THEN (m.gb[1])::numeric::text || ' GB'
            ELSE coalesce(
                nullif(b.plan_original, ''),
                'SIN PLAN'
            )
        END AS plan_normalizado

    FROM base b

    LEFT JOIN LATERAL (
        SELECT regexp_match(
            b.plan_original,
            '(?:^|[^0-9])([0-9]+)[[:space:]]*(?:GB|GIGAS?|G)(?:\M|$)'
        ) AS gb
    ) m ON true
)
SELECT
    c.dia,
    c.plan_normalizado,

    count(*) FILTER (
        WHERE NOT c.es_fwa
        AND c.tipo_producto = 'PORTA'
    ),

    count(*) FILTER (
        WHERE NOT c.es_fwa
        AND c.tipo_producto = 'LINEA_NUEVA'
    ),

    count(*) FILTER (
        WHERE c.es_fwa
    ),
    c.grupo_comercial,
    c.vendedor,
    c.computa_vendedor

FROM clasificados c

GROUP BY
    c.dia,
    c.plan_normalizado,
    c.grupo_comercial,
    c.vendedor,
    c.computa_vendedor

ORDER BY
    c.dia,
    c.plan_normalizado,
    c.grupo_comercial,
    c.vendedor,
    c.computa_vendedor;
$function$;
ALTER FUNCTION public.dashboard_planes_movil_v2(date,date,text) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.dashboard_planes_movil_v2(date,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_planes_movil_v2(date,date,text) TO service_role;

