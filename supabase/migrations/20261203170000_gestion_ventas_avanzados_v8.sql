BEGIN;

DO $migration$
DECLARE
    v_def text;
    v_anterior text;
BEGIN

    SELECT pg_get_functiondef(
        'public.gestion_ventas_avanzados_ids_v7(boolean,jsonb)'::regprocedure
    ) INTO v_def;

    v_def := REPLACE(
        v_def,
        'public.gestion_ventas_avanzados_ids_v7(',
        'public.gestion_ventas_avanzados_ids_v8('
    );

    -- Incorporar indicador de fuente SDS.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        'v_base boolean := false;',
        'v_base boolean := false;
         v_sds boolean := false;'
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro declaracion de fuentes';
    END IF;

    -- Identificar cuando se necesita consultar SDS.

    v_anterior := v_def;

    v_def := REGEXP_REPLACE(
        v_def,
        '(-- Identificar fuentes necesarias\.[[:space:]]*)IF v_campo IN',
        E'\\1IF v_campo = ''sds'' THEN\n'
        || E'            v_sds := true;\n'
        || '        ELSIF v_campo IN'
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro identificacion de fuentes';
    END IF;

    -- Evaluar SDS mediante la funcion validada.

    v_anterior := v_def;

    v_def := REGEXP_REPLACE(
        v_def,
        '(v_actual := FORMAT\([^;]+;[[:space:]]*)IF v_campo IN',
        E'\\1' || $patch$IF v_campo = 'sds' THEN

            v_condicion_sql := FORMAT(
                '(u.registro = ''VENTA''
                  AND public.gestion_ventas_condicion_sds_v1(
                    ARRAY(
                        SELECT jsonb_array_elements_text(
                            COALESCE(
                                u.campos->''sds'',
                                ''[]''::jsonb
                            )
                        )
                    ),
                    %L, %L
                ))',
                v_condicion,
                v_valor
            );

        ELSIF v_campo IN$patch$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro evaluacion de condiciones';
    END IF;

    -- Incorporar SDS al objeto JSON de ventas.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        $old$    v_ventas := v_ventas || $sql$

        AS campos$old$,

        $new$    IF v_sds THEN

        v_ventas := v_ventas || $sql$

            || JSONB_BUILD_OBJECT(
                'sds',
                COALESCE(ss.sds, ARRAY[]::text[])
            )

        $sql$;

    END IF;

    v_ventas := v_ventas || $sql$

        AS campos$new$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro construccion JSON';
    END IF;

    -- Consultar la fuente SDS solamente cuando corresponda.

    v_anterior := v_def;

    v_def := REPLACE(
        v_def,
        $old$    v_ventas := v_ventas || $sql$

        WHERE o.tipo IN ('BAF', 'PORTA')$old$,

        $new$    IF v_sds THEN

        v_ventas := v_ventas || $sql$

            LEFT JOIN public.gestion_ventas_sds_v1() ss
                ON ss.operacion_id = o.id_operacion

        $sql$;

    END IF;

    v_ventas := v_ventas || $sql$

        WHERE o.tipo IN ('BAF', 'PORTA')$new$
    );

    IF v_def = v_anterior THEN
        RAISE EXCEPTION 'No se encontro incorporacion de fuentes';
    END IF;

    EXECUTE v_def;

END;
$migration$;

REVOKE ALL ON FUNCTION
    public.gestion_ventas_avanzados_ids_v8(boolean,jsonb)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.gestion_ventas_avanzados_ids_v8(boolean,jsonb)
TO service_role;

COMMIT;
