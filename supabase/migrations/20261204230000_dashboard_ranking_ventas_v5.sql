CREATE OR REPLACE FUNCTION public.dashboard_ranking_ventas_v5(p_desde date, p_hasta date, p_grupo text DEFAULT ''::text, p_vendedor text DEFAULT ''::text, p_referidas boolean DEFAULT false)
 RETURNS TABLE(vendedor text, porta bigint, ln bigint, baf bigint, "bafFinalizadas" bigint)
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
operaciones_filtradas AS (
    SELECT
        o.id_operacion,
        imp.computa_vendedor,
        btrim(coalesce(o.vendedor, '')) AS nombre
    FROM public.operaciones o
    CROSS JOIN LATERAL public.resolver_imputacion_comercial(o.vendedor, o.origen_dato) imp
    WHERE
        (
            (
                NOT p_referidas
                AND imp.computa_vendedor
                AND o.vendedor ILIKE 'L1 %'
                AND (p_grupo = '' OR p_grupo = 'L1')
            )
            OR
            (
                p_referidas
                AND (p_grupo = '' OR imp.grupo_comercial = p_grupo)
            )
        )
        AND (
            p_vendedor = ''
            OR btrim(coalesce(o.vendedor, '')) = p_vendedor
        )
),
productos AS (
    SELECT
        p.id,
        p.tipo_producto,
        p.plan_snapshot,
        CASE
            WHEN p_referidas THEN
                coalesce(
                    btrim(r.vendedor),
                    'SIN RESPONSABLE L1'
                )
            ELSE o.nombre
        END AS nombre
    FROM public.operacion_productos p
    JOIN operaciones_filtradas o
        ON o.id_operacion = p.operacion_id
    LEFT JOIN public.profiles r
        ON r.id = p.responsable_id
        AND r.vendedor ILIKE 'L1 %'
    WHERE p.activo = true
      AND (
          NOT p_referidas OR (
              r.id IS NOT NULL
              AND nullif(btrim(r.vendedor), '') IS NOT NULL
              AND (
                  NOT o.computa_vendedor
                  OR upper(btrim(regexp_replace(regexp_replace(r.vendedor, '<[^>]*>', '', 'g'), '[[:space:]]+', ' ', 'g')))
                     <> upper(btrim(regexp_replace(regexp_replace(o.nombre, '<[^>]*>', '', 'g'), '[[:space:]]+', ' ', 'g')))
              )
          )
      )
),
movil AS (
    SELECT
        p.nombre,
        CASE WHEN p.tipo_producto = 'PORTA'
            THEN 1 ELSE 0 END AS porta,
        CASE WHEN p.tipo_producto = 'LINEA_NUEVA'
            THEN 1 ELSE 0 END AS ln,
        0 AS baf,
        0 AS finalizadas
    FROM productos p
    JOIN public.gestion_producto_movil g
        ON g.producto_operacion_id = p.id
    JOIN public.estados_bboo e
        ON e.id = g.estado_bboo_id
    LEFT JOIN public.operacion_producto_movil d
        ON d.producto_operacion_id = p.id
    CROSS JOIN limites l
    WHERE
        d.es_fwa IS NOT TRUE
        AND coalesce(p.plan_snapshot, '') !~* '\mFWA\M'
        AND coalesce(g.plan_cargado, '') !~* '\mFWA\M'
        AND (
            (
                p.tipo_producto = 'PORTA'
                AND upper(btrim(e.nombre)) = 'ACTIVA NRO PORTADO'
                AND g.fecha_porta >= l.inicio
                AND g.fecha_porta < l.fin
            )
            OR
            (
                p.tipo_producto = 'LINEA_NUEVA'
                AND upper(btrim(e.nombre)) LIKE '%LINEA NUEVA ACTIVA%'
                AND g.fecha_carga_stl >= l.inicio
                AND g.fecha_carga_stl < l.fin
            )
        )
),
internet AS (
    SELECT
        p.nombre,
        0 AS porta,
        0 AS ln,
        1 AS baf,
        CASE
            WHEN upper(btrim(g.estado_claro)) = 'FINALIZADA'
            THEN 1 ELSE 0
        END AS finalizadas
    FROM productos p
    JOIN public.gestion_producto_baf g
        ON g.producto_operacion_id = p.id
    JOIN public.estados_baf e
        ON e.id = g.estado_baf_id
    CROSS JOIN limites l
    WHERE p.tipo_producto = 'BAF'
        AND upper(btrim(e.codigo)) = 'CARGADO'
        AND nullif(btrim(g.sds), '') IS NOT NULL
        AND g.fecha_gestion >= l.inicio
        AND g.fecha_gestion < l.fin
),
ventas AS (
    SELECT * FROM movil
    UNION ALL
    SELECT * FROM internet
)
SELECT
    v.nombre,
    sum(v.porta),
    sum(v.ln),
    sum(v.baf),
    sum(v.finalizadas)
FROM ventas v
WHERE v.nombre <> ''
GROUP BY v.nombre
ORDER BY v.nombre;
$function$;
ALTER FUNCTION public.dashboard_ranking_ventas_v5(date,date,text,text,boolean) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.dashboard_ranking_ventas_v5(date,date,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_ranking_ventas_v5(date,date,text,text,boolean) TO service_role;

