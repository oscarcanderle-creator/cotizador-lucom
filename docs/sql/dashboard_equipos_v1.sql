-- PGL: respaldo de Dashboard Equipos y optimizaciones, 2026-11-29.
-- Requiere el esquema PGL existente y roles Supabase. Ejecutar solo para restauración revisada.
BEGIN;
CREATE TABLE IF NOT EXISTS public.grupos_comerciales (
 sigla text PRIMARY KEY,
 nombre text NOT NULL,
 activo boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT grupos_comerciales_sigla_check CHECK (sigla ~ '^[A-Z0-9]{2}$'),
 CONSTRAINT grupos_comerciales_nombre_check CHECK (length(trim(nombre)) > 0)
);
ALTER TABLE public.grupos_comerciales ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.grupos_comerciales FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.grupos_comerciales TO service_role;
INSERT INTO public.grupos_comerciales (sigla,nombre) VALUES
 ('B1','GRUPO FERREIRA'), ('C1','GRUPO DATACOM'), ('J1','GRUPO JEREMIAS'),
 ('L1','CALL LUCOM'), ('LT','LUCOM TERRENO'), ('M1','GRUPO M1'),
 ('N1','GRUPO NOYA'), ('P1','GRUPO P1'), ('T1','GRUPO GARCIA')
ON CONFLICT (sigla) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_gpb_fecha_cierre ON public.gestion_producto_baf USING btree (fecha_cierre);
CREATE INDEX IF NOT EXISTS idx_gpb_fecha_gestion ON public.gestion_producto_baf USING btree (fecha_gestion);
CREATE INDEX IF NOT EXISTS idx_gpm_fecha_carga_stl ON public.gestion_producto_movil USING btree (fecha_carga_stl);
CREATE INDEX IF NOT EXISTS idx_gpm_fecha_porta ON public.gestion_producto_movil USING btree (fecha_porta);

CREATE OR REPLACE FUNCTION public.dashboard_baf_v1(p_desde date, p_hasta date, p_sigla text DEFAULT NULL::text)
 RETURNS TABLE(fecha date, indicador text, categoria text, vendedor text, canal text, cantidad bigint)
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

    JOIN public.operacion_productos p
        ON p.operacion_id = o.id_operacion

    LEFT JOIN public.gestion_producto_baf g
        ON g.producto_operacion_id = p.id

    LEFT JOIN public.estados_baf e
        ON e.id = g.estado_baf_id

    CROSS JOIN limites l

    WHERE o.tipo = 'BAF'
        AND p.tipo_producto = 'BAF'

        AND (
            p_sigla IS NULL
            OR (
                o.vendedor ILIKE (p_sigla || ' %')
                AND upper(
                    split_part(
                        btrim(
                            regexp_replace(
                                coalesce(o.vendedor, ''),
                                '[[:space:]]+', ' ', 'g'
                            )
                        ),
                        ' ', 1
                    )
                ) = p_sigla
            )
        )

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
        c.canal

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
        c.canal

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
        c.canal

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
        c.canal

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
    count(*) AS cantidad

FROM eventos ev

GROUP BY
    ev.fecha,
    ev.indicador,
    ev.categoria,
    ev.vendedor,
    ev.canal

ORDER BY
    ev.fecha,
    ev.indicador,
    ev.categoria,
    ev.vendedor,
    ev.canal;
$function$;
ALTER FUNCTION public.dashboard_baf_v1(date,date,text) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.dashboard_baf_v1(date,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_baf_v1(date,date,text) TO service_role;

CREATE OR REPLACE FUNCTION public.dashboard_equipo_v1(p_desde date, p_hasta date, p_sigla text)
 RETURNS TABLE(vendedor text, fecha date, indicador text, categoria text, cantidad bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$

WITH operaciones_grupo AS (
    SELECT
        o.id_operacion,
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
    WHERE p_sigla ~ '^[A-Z0-9]{2}$'
      AND p_sigla <> 'L1'
      AND p_desde <= p_hasta
      AND o.vendedor ILIKE p_sigla || ' %'
      AND upper(
          split_part(
              btrim(regexp_replace(
                  o.vendedor,
                  '[[:space:]]+',
                  ' ',
                  'g'
              )),
              ' ',
              1
          )
      ) = p_sigla
),

productos AS (
    SELECT
        p.id,
        p.tipo_producto,
        p.plan_snapshot,
        o.vendedor,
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
    count(*)::bigint AS cantidad

FROM eventos e

GROUP BY
    e.vendedor,
    e.fecha,
    e.indicador,
    e.categoria

ORDER BY
    e.vendedor,
    e.fecha,
    e.indicador,
    e.categoria;

$function$;
ALTER FUNCTION public.dashboard_equipo_v1(date,date,text) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.dashboard_equipo_v1(date,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_equipo_v1(date,date,text) TO service_role;

CREATE OR REPLACE FUNCTION public.dashboard_gestion_baf_v1(p_periodo date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
WITH limites AS (
    SELECT
        date_trunc('month', p_periodo)::date AS inicio,
        (
            date_trunc('month', p_periodo)
            + interval '1 month'
        )::date AS fin
),
base AS (
    SELECT
        id,
        upper(btrim(coalesce(promo, ''))) AS promo,
        right(
            upper(btrim(coalesce(sds, ''))), 3
        ) AS sufijo,
        upper(btrim(coalesce(estado_agenda, ''))) AS estado,
        coalesce(
            nullif(
                upper(btrim(coalesce(motivo_cierre, ''))),
                ''
            ),
            'SIN MOTIVO'
        ) AS motivo,
        fecha_carga,
        fecha_instalacion
    FROM public.reporte_fija
    WHERE negocio = 'IF'
),
clasificados AS (
    SELECT
        b.*,
        (
            (
                promo IN ('5222', '5224', '5324')
                AND sufijo = 'FAE'
            )
            OR
            (
                promo IN ('5223', '5225', '5325')
                AND sufijo = 'TAE'
            )
        ) AS valido
    FROM base b
),
validos AS (
    SELECT *
    FROM clasificados
    WHERE valido
),
totales AS (
    SELECT
        count(*) FILTER (
            WHERE fecha_carga >= l.inicio
              AND fecha_carga < l.fin
        ) AS preventas_ok,

        count(*) FILTER (
            WHERE estado = 'FINALIZADA'
              AND fecha_instalacion >= l.inicio
              AND fecha_instalacion < l.fin
        ) AS finalizadas,

        count(*) FILTER (
            WHERE estado = 'CANCELADA'
              AND fecha_instalacion >= l.inicio
              AND fecha_instalacion < l.fin
        ) AS canceladas,

        count(*) FILTER (
            WHERE estado = 'ASIGNADA'
        ) AS backlog,

        count(*) AS registros,

        count(*) FILTER (
            WHERE estado = ''
        ) AS sin_estado,

        count(*) FILTER (
            WHERE estado IN ('FINALIZADA', 'CANCELADA')
              AND fecha_instalacion IS NULL
        ) AS cierres_sin_fecha

    FROM validos
    CROSS JOIN limites l
),
motivos AS (
    SELECT
        motivo,
        count(*) AS cantidad
    FROM validos
    CROSS JOIN limites l
    WHERE estado = 'CANCELADA'
      AND fecha_instalacion >= l.inicio
      AND fecha_instalacion < l.fin
    GROUP BY motivo
),
excluidas AS (
    SELECT
        coalesce(nullif(promo, ''), 'SIN PROMO')
        || ' / ' ||
        coalesce(nullif(sufijo, ''), 'SIN SDS')
        AS clasificacion,
        count(*) AS cantidad,
        min(id) AS primer_id
    FROM clasificados
    WHERE NOT valido
    GROUP BY 1
),
historico AS (
    SELECT
        periodo,
        preventas_ok,
        finalizadas
    FROM public.dashboard_baf_historico
)
SELECT jsonb_build_object(
    'periodo', to_char(p_periodo, 'YYYY-MM'),
    'provisional', true,

    'fija', jsonb_build_object(
        'preventas_ok', t.preventas_ok,
        'finalizadas', t.finalizadas,
        'canceladas', t.canceladas,
        'backlog', t.backlog,
        'porcentaje_canceladas',
            CASE
                WHEN t.finalizadas + t.canceladas > 0
                THEN round(
                    100.0 * t.canceladas
                    / (t.finalizadas + t.canceladas),
                    2
                )
                ELSE NULL
            END
    ),

    'historico', coalesce(
        (
            SELECT jsonb_agg(
                to_jsonb(h) ORDER BY h.periodo
            )
            FROM historico h
        ),
        '[]'::jsonb
    ),

    'motivos', coalesce(
        (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'motivo', m.motivo,
                    'cantidad', m.cantidad
                )
                ORDER BY m.cantidad DESC, m.motivo
            )
            FROM motivos m
        ),
        '[]'::jsonb
    ),

    'control', jsonb_build_object(
        'registros', t.registros,
        'sin_estado', t.sin_estado,
        'cierres_sin_fecha', t.cierres_sin_fecha,
        'excluidas', coalesce(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'clasificacion', e.clasificacion,
                        'cantidad', e.cantidad
                    )
                    ORDER BY e.primer_id
                )
                FROM excluidas e
            ),
            '[]'::jsonb
        )
    )
)
FROM totales t;
$function$;
ALTER FUNCTION public.dashboard_gestion_baf_v1(date) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.dashboard_gestion_baf_v1(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_gestion_baf_v1(date) TO service_role;

CREATE OR REPLACE FUNCTION public.dashboard_gestion_ventas_v1(p_desde date, p_hasta date, p_grupo text DEFAULT ''::text, p_vendedor text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
WITH limites AS (
    SELECT
        p_desde::timestamp
            AT TIME ZONE 'America/Argentina/Buenos_Aires'
            AS inicio,
        (p_hasta + 1)::timestamp
            AT TIME ZONE 'America/Argentina/Buenos_Aires'
            AS fin
),
operaciones_base AS (
    SELECT
        o.id_operacion,
        coalesce(
            nullif(btrim(o.vendedor), ''),
            'SIN VENDEDOR'
        ) AS vendedor
    FROM public.operaciones o
    CROSS JOIN limites l
    WHERE o.fecha_hora >= l.inicio
      AND o.fecha_hora < l.fin
),
operaciones_clasificadas AS (
    SELECT
        o.*,
        CASE
            WHEN upper(
                substring(o.vendedor FROM '^[^[:space:]]+')
            ) ~ '^[A-Z0-9]{2}$'
            THEN upper(
                substring(o.vendedor FROM '^[^[:space:]]+')
            )
            ELSE 'SIN GRUPO'
        END AS grupo
    FROM operaciones_base o
),
operaciones_filtradas AS (
    SELECT *
    FROM operaciones_clasificadas
    WHERE (coalesce(p_grupo, '') = ''
           OR grupo = p_grupo)
      AND (coalesce(p_vendedor, '') = ''
           OR vendedor = p_vendedor)
),
productos_base AS (
    SELECT
        p.id,
        p.tipo_producto,
        upper(btrim(coalesce(p.plan_snapshot, '')))
            AS plan,
        b.tv,
        coalesce(m.es_fwa, false) AS es_fwa
    FROM operaciones_filtradas o
    JOIN public.operacion_productos p
        ON p.operacion_id = o.id_operacion
    LEFT JOIN public.operacion_producto_baf b
        ON b.producto_operacion_id = p.id
       AND p.tipo_producto = 'BAF'
    LEFT JOIN public.operacion_producto_movil m
        ON m.producto_operacion_id = p.id
       AND p.tipo_producto IN ('PORTA', 'LINEA_NUEVA')
    WHERE p.activo = true
      AND p.tipo_producto IN (
          'BAF', 'PORTA', 'LINEA_NUEVA'
      )
      AND NOT (
          p.tipo_producto = 'BAF'
          AND upper(btrim(coalesce(p.plan_snapshot, '')))
              = 'AÑADIR TV'
      )
),
productos_clasificados AS (
    SELECT
        p.*,
        CASE
            WHEN tipo_producto = 'BAF' THEN 'baf'
            WHEN es_fwa OR plan ~ '\mFWA\M' THEN 'fwa'
            WHEN tipo_producto = 'PORTA' THEN 'porta'
            ELSE 'ln'
        END AS negocio
    FROM productos_base p
),
productos_categorizados AS (
    SELECT
        negocio,
        CASE
            WHEN negocio = 'baf' THEN
                CASE
                    WHEN tv IS TRUE THEN '3PLAY'
                    WHEN tv IS FALSE THEN '2PLAY'
                    ELSE 'SIN CLASIFICAR'
                END
            WHEN negocio = 'fwa' THEN
                'FWA 5G 400G'
            WHEN plan ~
                '(?:^|[^0-9])([0-9]+)[[:space:]]*(?:GB|GIGAS?|G)(?:\M|$)'
            THEN (
                regexp_match(
                    plan,
                    '(?:^|[^0-9])([0-9]+)[[:space:]]*(?:GB|GIGAS?|G)(?:\M|$)'
                )
            )[1]::numeric::text || ' GB'
            ELSE coalesce(nullif(plan, ''), 'SIN PLAN')
        END AS categoria
    FROM productos_clasificados
),
cantidades AS (
    SELECT
        negocio,
        categoria,
        count(*) AS cantidad
    FROM productos_categorizados
    GROUP BY negocio, categoria
),
totales AS (
    SELECT
        count(*) FILTER (
            WHERE negocio = 'baf'
        ) AS baf,
        count(*) FILTER (
            WHERE negocio = 'porta'
        ) AS porta,
        count(*) FILTER (
            WHERE negocio = 'ln'
        ) AS ln,
        count(*) FILTER (
            WHERE negocio = 'fwa'
        ) AS fwa
    FROM productos_categorizados
),
grupos AS (
    SELECT
        grupo AS nombre,
        jsonb_agg(
            DISTINCT vendedor ORDER BY vendedor
        ) AS vendedores
    FROM operaciones_clasificadas
    GROUP BY grupo
)
SELECT jsonb_build_object(
    'desde', p_desde,
    'hasta', p_hasta,

    'totales', jsonb_build_object(
        'baf', t.baf,
        'porta', t.porta,
        'ln', t.ln,
        'fwa', t.fwa,
        'total_movil', t.porta + t.ln
    ),

    'composicion', jsonb_build_object(
        'baf', coalesce(
            (
                SELECT jsonb_object_agg(categoria, cantidad)
                FROM cantidades
                WHERE negocio = 'baf'
            ), '{}'::jsonb
        ),
        'porta', coalesce(
            (
                SELECT jsonb_object_agg(categoria, cantidad)
                FROM cantidades
                WHERE negocio = 'porta'
            ), '{}'::jsonb
        ),
        'ln', coalesce(
            (
                SELECT jsonb_object_agg(categoria, cantidad)
                FROM cantidades
                WHERE negocio = 'ln'
            ), '{}'::jsonb
        ),
        'fwa', coalesce(
            (
                SELECT jsonb_object_agg(categoria, cantidad)
                FROM cantidades
                WHERE negocio = 'fwa'
            ), '{}'::jsonb
        )
    ),

    'grupos', coalesce(
        (
            SELECT jsonb_agg(
                to_jsonb(g) ORDER BY g.nombre
            )
            FROM grupos g
        ), '[]'::jsonb
    )
)
FROM totales t;
$function$;
ALTER FUNCTION public.dashboard_gestion_ventas_v1(date,date,text,text) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.dashboard_gestion_ventas_v1(date,date,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_gestion_ventas_v1(date,date,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.dashboard_planes_movil_v1(p_desde date, p_hasta date, p_sigla text DEFAULT NULL::text)
 RETURNS TABLE(fecha date, plan text, porta bigint, ln bigint, fwa bigint)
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

    CROSS JOIN limites l

    WHERE p.activo = true

        AND p.tipo_producto IN (
            'PORTA',
            'LINEA_NUEVA'
        )

        AND upper(btrim(e.nombre)) = 'CARGADO STL'

        AND g.fecha_carga_stl >= l.inicio
        AND g.fecha_carga_stl < l.fin

        AND (
            p_sigla IS NULL
            OR (
                o.vendedor ILIKE (p_sigla || ' %')
                AND upper(
                    split_part(
                        regexp_replace(
                            btrim(o.vendedor),
                            '[[:space:]]+',
                            ' ',
                            'g'
                        ),
                        ' ',
                        1
                    )
                ) = p_sigla
            )
        )
),
clasificados AS (
    SELECT
        b.dia,
        b.tipo_producto,
        b.es_fwa,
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
    )

FROM clasificados c

GROUP BY
    c.dia,
    c.plan_normalizado

ORDER BY
    c.dia,
    c.plan_normalizado;
$function$;
ALTER FUNCTION public.dashboard_planes_movil_v1(date,date,text) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.dashboard_planes_movil_v1(date,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_planes_movil_v1(date,date,text) TO service_role;

CREATE OR REPLACE FUNCTION public.dashboard_ranking_ventas_v1(p_desde date, p_hasta date, p_grupo text DEFAULT ''::text, p_vendedor text DEFAULT ''::text, p_referidas boolean DEFAULT false)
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
        btrim(coalesce(o.vendedor, '')) AS nombre
    FROM public.operaciones o
    WHERE
        (
            (
                NOT p_referidas
                AND o.vendedor ILIKE 'L1 %'
                AND (p_grupo = '' OR p_grupo = 'L1')
            )
            OR
            (
                p_referidas
                AND upper(split_part(
                    btrim(coalesce(o.vendedor, '')), ' ', 1
                )) <> 'L1'
                AND (
                    p_grupo = ''
                    OR upper(split_part(
                        btrim(coalesce(o.vendedor, '')), ' ', 1
                    )) = p_grupo
                )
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
ALTER FUNCTION public.dashboard_ranking_ventas_v1(date,date,text,text,boolean) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.dashboard_ranking_ventas_v1(date,date,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_ranking_ventas_v1(date,date,text,text,boolean) TO service_role;

COMMIT;
