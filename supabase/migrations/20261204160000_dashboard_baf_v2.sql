CREATE OR REPLACE FUNCTION public.dashboard_baf_v2(p_desde date, p_hasta date, p_sigla text DEFAULT NULL::text)
 RETURNS TABLE(fecha date, indicador text, categoria text, vendedor text, canal text, cantidad bigint, grupo_comercial text, computa_vendedor boolean)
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
        r.grupo_comercial,
        r.computa_vendedor,
        o.fecha_hora,
        g.fecha_gestion,
        g.fecha_cierre,

        coalesce(
            nullif(btrim(o.vendedor), ''),
            'SIN VENDEDOR'
        ) AS vendedor,

        upper(
            btrim(
                regexp_replace(
                    coalesce(o.vendedor, ''),
                    '[[:space:]]+', ' ', 'g'
                )
            )
        ) AS vendedor_normalizado,

        upper(
            split_part(
                btrim(
                    regexp_replace(
                        coalesce(o.vendedor, ''),
                        '[[:space:]]+', ' ', 'g'
                    )
                ),
                ' ', 1
            )
        ) AS sigla,

        upper(
            btrim(
                regexp_replace(
                    coalesce(o.origen_dato, ''),
                    '[[:space:]]+', ' ', 'g'
                )
            )
        ) AS origen,

        btrim(coalesce(o.obs, '')) AS obs,

        upper(btrim(coalesce(e.codigo, '')))
            AS estado_baf,

        upper(btrim(coalesce(g.estado_claro, '')))
            AS estado_claro,

        upper(btrim(coalesce(g.sds, ''))) AS sds,

        CASE
            WHEN upper(btrim(coalesce(p.plan_snapshot, '')))
                = 'AÑADIR TV'
                THEN 'AÑADIR TV'

            WHEN upper(btrim(coalesce(g.sds, '')))
                LIKE '%FAE'
                THEN '2PLAY'

            WHEN upper(btrim(coalesce(g.sds, '')))
                LIKE '%TAE'
                THEN '3PLAY'

            ELSE 'SIN CLASIFICAR'
        END AS categoria

    FROM public.operaciones o
    CROSS JOIN LATERAL public.resolver_imputacion_comercial(o.vendedor, o.origen_dato) r

    JOIN public.operacion_productos p
        ON p.operacion_id = o.id_operacion

    LEFT JOIN public.gestion_producto_baf g
        ON g.producto_operacion_id = p.id

    LEFT JOIN public.estados_baf e
        ON e.id = g.estado_baf_id

    CROSS JOIN limites l

    WHERE o.tipo = 'BAF'
        AND p.tipo_producto = 'BAF'

        AND (p_sigla IS NULL OR r.grupo_comercial = p_sigla)

        AND (
            (
                o.fecha_hora >= l.inicio
                AND o.fecha_hora < l.fin
            )
            OR (
                g.fecha_gestion >= l.inicio
                AND g.fecha_gestion < l.fin
            )
            OR (
                g.fecha_cierre >= p_desde
                AND g.fecha_cierre <= p_hasta
            )
        )
),
clasificados AS (
    SELECT
        b.*,

        CASE
            WHEN NOT b.computa_vendedor THEN coalesce(gc.nombre, b.grupo_comercial)
            WHEN b.origen IN (
                'REDES LUCOM',
                'BOT TREBLE',
                'TREBLE',
                'CRM LUCOM'
            )
            OR b.vendedor_normalizado = 'L CHATBOT360'
                THEN 'REDES LUCOM'

            WHEN b.sigla = 'L1'
                AND b.origen IN (
                    'BOT DRIVE LC',
                    'BOT IA LC'
                )
                THEN 'LUCOM BOT-IA'

            WHEN b.sigla = 'L1'
                AND b.origen = 'PSR'
                AND b.obs <> ''
                THEN 'DISTRIBUCIÓN'

            WHEN b.sigla = 'L1'
                THEN 'CALL LUCOM'

            WHEN b.sigla = 'LT'
                THEN 'LUCOM TERRENO'

            WHEN b.sigla IN (
                'N1', 'C1', 'T1', 'P1',
                'J1', 'F1', 'B1', 'R1'
            )
                THEN 'REFERIDOS'

            ELSE 'SIN CLASIFICAR'
        END AS canal

    FROM base b
    LEFT JOIN public.grupos_comerciales gc ON gc.sigla = b.grupo_comercial
),
eventos AS (

    -- VENTAS INGRESADAS

    SELECT
        (
            c.fecha_hora AT TIME ZONE
            'America/Argentina/Buenos_Aires'
        )::date AS fecha,
        'ingresadas'::text AS indicador,
        c.categoria,
        c.vendedor,
        c.canal,
        c.grupo_comercial,
        c.computa_vendedor

    FROM clasificados c
    CROSS JOIN limites l

    WHERE c.fecha_hora >= l.inicio
        AND c.fecha_hora < l.fin

    UNION ALL

    -- VENTAS CARGADAS

    SELECT
        (
            c.fecha_gestion AT TIME ZONE
            'America/Argentina/Buenos_Aires'
        )::date,
        'cargadas'::text,
        c.categoria,
        c.vendedor,
        c.canal,
        c.grupo_comercial,
        c.computa_vendedor

    FROM clasificados c
    CROSS JOIN limites l

    WHERE c.estado_baf = 'CARGADO'
        AND c.sds <> ''
        AND c.fecha_gestion >= l.inicio
        AND c.fecha_gestion < l.fin

    UNION ALL

    -- VENTAS FINALIZADAS

    SELECT
        c.fecha_cierre,
        'finalizadas'::text,
        c.categoria,
        c.vendedor,
        c.canal,
        c.grupo_comercial,
        c.computa_vendedor

    FROM clasificados c

    WHERE c.estado_claro = 'FINALIZADA'
        AND c.fecha_cierre >= p_desde
        AND c.fecha_cierre <= p_hasta

    UNION ALL

    -- VENTAS CANCELADAS

    SELECT
        c.fecha_cierre,
        'canceladas'::text,
        c.categoria,
        c.vendedor,
        c.canal,
        c.grupo_comercial,
        c.computa_vendedor

    FROM clasificados c

    WHERE c.estado_claro = 'CANCELADA'
        AND c.fecha_cierre >= p_desde
        AND c.fecha_cierre <= p_hasta
)
SELECT
    ev.fecha,
    ev.indicador,
    ev.categoria,
    ev.vendedor,
    ev.canal,
    count(*) AS cantidad,
    ev.grupo_comercial,
    ev.computa_vendedor

FROM eventos ev

GROUP BY
    ev.fecha,
    ev.indicador,
    ev.categoria,
    ev.vendedor,
    ev.canal,
    ev.grupo_comercial,
    ev.computa_vendedor

ORDER BY
    ev.fecha,
    ev.indicador,
    ev.categoria,
    ev.vendedor,
    ev.canal;
$function$;
ALTER FUNCTION public.dashboard_baf_v2(date,date,text) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.dashboard_baf_v2(date,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_baf_v2(date,date,text) TO service_role;

