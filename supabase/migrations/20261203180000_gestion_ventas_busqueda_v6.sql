BEGIN;

DO $migration$
DECLARE
    v_def text;
    v_anterior text;
BEGIN

    SELECT pg_get_functiondef(
        'public.gestion_ventas_busqueda_v5(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text)'::regprocedure
    ) INTO v_def;

    -- Crear nueva version.

    v_def := REPLACE(
        v_def,
        'public.gestion_ventas_busqueda_v5(',
        'public.gestion_ventas_busqueda_v6('
    );

    -- Incorporar parametros.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        $old$p_estado_bboo text DEFAULT ''::text)$old$,
        $new$p_estado_bboo text DEFAULT ''::text,
        p_sds text DEFAULT ''::text,
        p_orden_ultima_gestion text DEFAULT ''::text)$new$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro firma del motor';
    END IF;

    -- Declarar variables nuevas.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        'v_avanzados boolean;',
        $patch$v_avanzados boolean;

    v_sds text :=
        UPPER(BTRIM(COALESCE(p_sds, '')));

    v_orden text :=
        LOWER(BTRIM(COALESCE(p_orden_ultima_gestion, '')));

    v_ruta_simple boolean;
$patch$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro declaracion';
    END IF;

    -- Validar orden y conservar semantica de filtros simples.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        '-- RUTA 1: Sin filtros.',
        $patch$IF v_orden NOT IN ('', 'asc', 'desc') THEN
        RAISE EXCEPTION 'Orden de ultima gestion invalido';
    END IF;

    v_ruta_simple :=
        NOT v_estados_especificos
        AND NOT v_avanzados
        AND v_q = '';

    -- RUTA 1: Sin filtros.$patch$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro ruta directa';
    END IF;

    -- Mantener rutas optimizadas cuando no se utilizan
    -- las nuevas funcionalidades.

    v_anterior := v_def;

    v_def := REGEXP_REPLACE(
        v_def,
        $regex$AND v_q = ''([[:space:]]+THEN)$regex$,
        $replacement$AND v_q = ''
       AND v_sds = ''
       AND v_orden = ''\1$replacement$,
        'g'
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontraron rutas optimizadas';
    END IF;

    -- Utilizar motor avanzado v8.

    v_def := REPLACE(
        v_def,
        'public.gestion_ventas_avanzados_ids_v7(',
        'public.gestion_ventas_avanzados_ids_v8('
    );

    -- Fuente SDS compartida entre filtro simple y rapido.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        'WITH busqueda_libre AS MATERIALIZED (',
        $patch$WITH sds_ids AS MATERIALIZED (

        SELECT s.operacion_id, s.sds

        FROM public.gestion_ventas_sds_v1() s

        WHERE v_sds <> '' OR v_q <> ''

    ),

    busqueda_libre AS MATERIALIZED ($patch$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro busqueda libre';
    END IF;

    -- Incorporar SDS a la busqueda rapida.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        'AND STRPOS(f.texto, v_q) > 0',
        $patch$AND STRPOS(f.texto, v_q) > 0

        UNION

        SELECT
            s.operacion_id AS id,
            'VENTA'::text AS registro

        FROM sds_ids s

        WHERE v_q <> ''

          AND public.gestion_ventas_condicion_sds_v1(
              s.sds,
              'contiene',
              v_q
          )$patch$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro filtro rapido';
    END IF;

    -- Incorporar SDS al filtro simple.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        $old$WHERE a.registro = 'VENTA'$old$,
        $patch$WHERE a.registro = 'VENTA'

          AND (
              v_sds = ''

              OR EXISTS (
                  SELECT 1
                  FROM sds_ids s
                  WHERE s.operacion_id = o.id_operacion
                    AND public.gestion_ventas_condicion_sds_v1(
                        s.sds,
                        'contiene',
                        v_sds
                    )
              )
          )$patch$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro filtro de ventas';
    END IF;

    -- SDS no corresponde a consultas.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        $old$WHERE a.registro = 'CONSULTA'$old$,
        $patch$WHERE a.registro = 'CONSULTA'
          AND v_sds = ''$patch$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro filtro de consultas';
    END IF;

    -- Preservar tratamiento de vendedor de ruta simple.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        'OR BTRIM(o.vendedor) = v_vendedor',
        $patch$OR (
                  CASE
                      WHEN v_ruta_simple
                      THEN COALESCE(
                          NULLIF(BTRIM(o.vendedor), ''),
                          '-'
                      )
                      ELSE BTRIM(o.vendedor)
                  END
              ) = v_vendedor$patch$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro filtro vendedor';
    END IF;

    -- Recuperar ultima gestion antes de paginar.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        $old$    pagina AS (

        SELECT *

        FROM coincidencias

        ORDER BY$old$,

        $patch$    ultimas AS MATERIALIZED (

        SELECT u.operacion_id, u.ultima_gestion

        FROM public.gestion_ventas_ultima_gestion_v1(
            CASE
                WHEN v_orden IN ('asc', 'desc')
                THEN ARRAY(
                    SELECT id
                    FROM coincidencias
                    WHERE registro = 'VENTA'
                )
                ELSE ARRAY[]::text[]
            END
        ) u

    ),

    pagina AS (

        SELECT
            c.*,
            u.ultima_gestion

        FROM coincidencias c

        LEFT JOIN ultimas u
            ON c.registro = 'VENTA'
           AND u.operacion_id = c.id

        ORDER BY

            CASE WHEN v_orden = 'asc'
                THEN u.ultima_gestion
            END ASC NULLS LAST,

            CASE WHEN v_orden = 'desc'
                THEN u.ultima_gestion
            END DESC NULLS LAST,
$patch$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro paginacion';
    END IF;

    -- Conservar el mismo orden en el JSON devuelto.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        $old$                            p.fecha_ingreso
                                DESC NULLS LAST,$old$,

        $patch$                            CASE WHEN v_orden = 'asc'
                                THEN p.ultima_gestion
                            END ASC NULLS LAST,

                            CASE WHEN v_orden = 'desc'
                                THEN p.ultima_gestion
                            END DESC NULLS LAST,

                            p.fecha_ingreso
                                DESC NULLS LAST,$patch$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro orden JSON';
    END IF;

    EXECUTE v_def;

END;
$migration$;

REVOKE ALL ON FUNCTION
    public.gestion_ventas_busqueda_v6(
        boolean,
        text,text,text,text,text,text,text,
        jsonb,integer,integer,
        text,text,text,text,text,text
    )
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.gestion_ventas_busqueda_v6(
        boolean,
        text,text,text,text,text,text,text,
        jsonb,integer,integer,
        text,text,text,text,text,text
    )
TO service_role;

COMMIT;
