CREATE OR REPLACE FUNCTION public.dashboard_equipo_v2(p_desde date, p_hasta date, p_sigla text)
 RETURNS TABLE(vendedor text, fecha date, indicador text, categoria text, cantidad bigint, computa_vendedor boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$

WITH operaciones_grupo AS (
    SELECT
        o.id_operacion,
        r.computa_vendedor,
        upper(
            btrim(
                regexp_replace(
                    regexp_replace(
                        coalesce(o.vendedor, ''),
                        '[[:space:]]*<[^<>]*>[[:space:]]*$',
                        ''
                    ),
                    '[[:space:]]+',
                    ' ',
                    'g'
                )
            )
        ) AS vendedor,
        (
            o.fecha_hora AT TIME ZONE
            'America/Argentina/Buenos_Aires'
        )::date AS ingreso
    FROM public.operaciones o
    CROSS JOIN LATERAL public.resolver_imputacion_comercial(o.vendedor, o.origen_dato) r
    WHERE p_sigla ~ '^[A-Z0-9]{2}$'
      AND p_sigla <> 'L1'
      AND p_desde <= p_hasta
      AND r.grupo_comercial = p_sigla
),

productos AS (
    SELECT
        p.id,
        p.tipo_producto,
        p.plan_snapshot,
        o.vendedor,
        o.computa_vendedor,
        o.ingreso
    FROM operaciones_grupo o
    JOIN public.operacion_productos p
        ON p.operacion_id = o.id_operacion
    WHERE p.activo = true
      AND p.tipo_producto IN (
          'BAF', 'PORTA', 'LINEA_NUEVA'
      )
),

baf AS (
    SELECT
        p.vendedor,
        p.computa_vendedor,
        p.ingreso,
        (
            g.fecha_gestion AT TIME ZONE
            'America/Argentina/Buenos_Aires'
        )::date AS gestion,
        g.fecha_cierre AS cierre,

        upper(btrim(coalesce(e.codigo, ''))) AS estado,
        upper(btrim(coalesce(g.estado_claro, ''))) AS claro,
        btrim(coalesce(g.sds, '')) AS sds,

        CASE
            WHEN upper(btrim(regexp_replace(
                coalesce(p.plan_snapshot, ''),
                '[[:space:]]+', ' ', 'g'
            ))) = 'AÑADIR TV'
                THEN 'AÑADIR TV'

            WHEN upper(btrim(coalesce(g.sds, '')))
                LIKE '%FAE'
                THEN '2PLAY'

            WHEN upper(btrim(coalesce(g.sds, '')))
                LIKE '%TAE'
                THEN '3PLAY'

            ELSE 'SIN CLASIFICAR'
        END AS categoria

    FROM productos p
    LEFT JOIN public.gestion_producto_baf g
        ON g.producto_operacion_id = p.id
    LEFT JOIN public.estados_baf e
        ON e.id = g.estado_baf_id
    WHERE p.tipo_producto = 'BAF'
),

movil_base AS (
    SELECT
        p.vendedor,
        p.computa_vendedor,
        p.tipo_producto,
        p.ingreso,

        (
            g.fecha_porta AT TIME ZONE
            'America/Argentina/Buenos_Aires'
        )::date AS fecha_porta,

        (
            g.fecha_carga_stl AT TIME ZONE
            'America/Argentina/Buenos_Aires'
        )::date AS carga,

        upper(btrim(coalesce(e.codigo, ''))) AS estado,

        (
            coalesce(d.es_fwa, false)
            OR upper(coalesce(p.plan_snapshot, '')) ~ '\mFWA\M'
            OR upper(coalesce(g.plan_cargado, '')) ~ '\mFWA\M'
            OR upper(btrim(coalesce(e.codigo, ''))) = 'FWA_CARGADO'
        ) AS es_fwa,

        upper(btrim(regexp_replace(
            coalesce(
                nullif(g.plan_cargado, ''),
                p.plan_snapshot,
                ''
            ),
            '[[:space:]]+',
            ' ',
            'g'
        ))) AS plan_texto

    FROM productos p
    LEFT JOIN public.gestion_producto_movil g
        ON g.producto_operacion_id = p.id
    LEFT JOIN public.operacion_producto_movil d
        ON d.producto_operacion_id = p.id
    LEFT JOIN public.estados_bboo e
        ON e.id = g.estado_bboo_id
    WHERE p.tipo_producto IN ('PORTA', 'LINEA_NUEVA')
),

movil AS (
    SELECT
        m.*,

        CASE
            WHEN r.coincidencia IS NOT NULL
                THEN (r.coincidencia[1])::numeric::text || ' GB'
            ELSE coalesce(nullif(m.plan_texto, ''), 'SIN PLAN')
        END AS plan

    FROM movil_base m

    CROSS JOIN LATERAL (
        SELECT regexp_match(
            m.plan_texto,
            '(?:^|[^0-9])([0-9]+)[[:space:]]*(?:GB|GIGAS?|G)(?:\M|$)'
        ) AS coincidencia
    ) r
),

eventos_baf AS (
    SELECT
        b.vendedor,
        b.computa_vendedor,
        x.fecha,
        x.indicador,
        b.categoria
    FROM baf b

    CROSS JOIN LATERAL (
        VALUES
            (
                b.ingreso,
                'baf_ingresadas',
                true
            ),
            (
                b.gestion,
                'baf_cargadas',
                b.estado = 'CARGADO' AND b.sds <> ''
            ),
            (
                b.cierre,
                'baf_finalizadas',
                b.claro = 'FINALIZADA'
            ),
            (
                b.cierre,
                'baf_canceladas',
                b.claro = 'CANCELADA'
            ),
            (
                b.gestion,
                'baf_asignadas',
                b.claro = 'ASIGNADA'
            ),
            (
                NULL::date,
                'baf_backlog',
                b.claro = 'ASIGNADA'
            )
    ) x(fecha, indicador, valido)

    WHERE x.valido
      AND (
          x.indicador = 'baf_backlog'
          OR x.fecha BETWEEN p_desde AND p_hasta
      )
),

eventos_movil AS (
    SELECT
        m.vendedor,
        m.computa_vendedor,
        x.fecha,
        x.indicador,
        CASE
            WHEN m.es_fwa THEN NULL::text
            ELSE m.plan
        END AS categoria

    FROM movil m

    CROSS JOIN LATERAL (
        VALUES
            (
                m.ingreso,
                'fwa_ingresadas',
                m.es_fwa
            ),
            (
                m.carga,
                'fwa_cargadas',
                m.es_fwa AND m.estado IN (
                    'FWA_CARGADO', 'CARGADO_STL'
                )
            ),
            (
                m.ingreso,
                'porta_ingresadas',
                NOT m.es_fwa
                AND m.tipo_producto = 'PORTA'
            ),
            (
                m.fecha_porta,
                'porta_activadas',
                NOT m.es_fwa
                AND m.tipo_producto = 'PORTA'
                AND m.estado = 'ACTIVA_NRO_PORTADO'
            ),
            (
                m.ingreso,
                'ln_ingresadas',
                NOT m.es_fwa
                AND m.tipo_producto = 'LINEA_NUEVA'
            ),
            (
                m.carga,
                'ln_activadas',
                NOT m.es_fwa
                AND m.tipo_producto = 'LINEA_NUEVA'
                AND m.estado IN (
                    'LINEA_NUEVA_ACTIVA',
                    'LINEA_NUEVA_ACTIVA_S_LEGAJO'
                )
            ),
            (
                m.ingreso,
                'movil_ingresadas',
                NOT m.es_fwa
            ),
            (
                m.fecha_porta,
                'movil_activadas',
                NOT m.es_fwa
                AND m.tipo_producto = 'PORTA'
                AND m.estado = 'ACTIVA_NRO_PORTADO'
            ),
            (
                m.carga,
                'movil_activadas',
                NOT m.es_fwa
                AND m.tipo_producto = 'LINEA_NUEVA'
                AND m.estado IN (
                    'LINEA_NUEVA_ACTIVA',
                    'LINEA_NUEVA_ACTIVA_S_LEGAJO'
                )
            )
    ) x(fecha, indicador, valido)

    WHERE x.valido
      AND x.fecha BETWEEN p_desde AND p_hasta
),

eventos AS (
    SELECT * FROM eventos_baf
    UNION ALL
    SELECT * FROM eventos_movil
)

SELECT
    e.vendedor,
    e.fecha,
    e.indicador,
    e.categoria,
    count(*)::bigint AS cantidad,
    e.computa_vendedor

FROM eventos e

GROUP BY
    e.vendedor,
    e.fecha,
    e.indicador,
    e.categoria,
    e.computa_vendedor

ORDER BY
    e.vendedor,
    e.fecha,
    e.indicador,
    e.categoria,
    e.computa_vendedor;

$function$;
ALTER FUNCTION public.dashboard_equipo_v2(date,date,text) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.dashboard_equipo_v2(date,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_equipo_v2(date,date,text) TO service_role;
