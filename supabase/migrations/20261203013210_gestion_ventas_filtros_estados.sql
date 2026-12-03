-- Respaldo reproducible de las funciones de busqueda instaladas y validadas en Supabase.
-- Requiere las tablas y funciones auxiliares preexistentes en public.
BEGIN;

CREATE OR REPLACE FUNCTION public.gestion_ventas_estados_especificos_v1()
 RETURNS TABLE(operacion_id text, estado_baf text[], estado_vendedor text[], estado_bboo text[])
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$

WITH productos AS MATERIALIZED (
    SELECT
        p.operacion_id,
        p.tipo_producto,

        CASE WHEN p.tipo_producto = 'BAF'
            THEN COALESCE(NULLIF(eb.nombre,''),'Sin gestión')
        END AS baf,

        CASE WHEN p.tipo_producto IN ('PORTA','LINEA_NUEVA')
            THEN COALESCE(NULLIF(ep.nombre,''),'Sin gestión')
        END AS vendedor,

        CASE WHEN p.tipo_producto IN ('PORTA','LINEA_NUEVA')
            THEN COALESCE(NULLIF(bb.nombre,''),'Sin gestión')
        END AS bboo,

        COALESCE(bloqueo.pendiente, false) AS pendiente_ot

    FROM public.operacion_productos p

    JOIN public.operaciones o
        ON o.id_operacion = p.operacion_id

    LEFT JOIN public.gestion_producto_baf gb
        ON gb.producto_operacion_id = p.id
        AND p.tipo_producto = 'BAF'

    LEFT JOIN public.gestion_producto_movil gm
        ON gm.producto_operacion_id = p.id
        AND p.tipo_producto IN ('PORTA','LINEA_NUEVA')

    LEFT JOIN public.estados_baf eb
        ON eb.id = gb.estado_baf_id

    LEFT JOIN public.estados_porta ep
        ON ep.id = gm.estado_porta_id

    LEFT JOIN public.estados_bboo bb
        ON bb.id = gm.estado_bboo_id

    LEFT JOIN LATERAL (
        SELECT EXISTS (
            SELECT 1
            FROM public.operacion_contexto_comercial ctx
            CROSS JOIN LATERAL
                public.evaluar_habilitacion_producto_movil(p.id) h
            WHERE ctx.operacion_id = p.operacion_id
              AND ctx.es_conexion_full IS TRUE
              AND h.habilitado IS FALSE
         AND h.motivo = 'BAF_NUEVO_PENDIENTE_OT'
        ) AS pendiente
        WHERE p.tipo_producto IN ('PORTA','LINEA_NUEVA')
    ) bloqueo ON true

    WHERE p.activo IS TRUE
      AND o.tipo IN ('BAF','PORTA')
),

historicas AS (
    SELECT
        o.id_operacion AS operacion_id,

        CASE WHEN o.tipo = 'BAF'
            THEN COALESCE(NULLIF(eb.nombre,''),'Sin gestión')
        END AS baf,

        CASE WHEN o.tipo = 'PORTA'
            THEN COALESCE(NULLIF(ep.nombre,''),'Sin gestión')
        END AS vendedor,

        CASE WHEN o.tipo = 'PORTA'
            THEN COALESCE(NULLIF(bb.nombre,''),'Sin gestión')
        END AS bboo

    FROM public.operaciones o

    LEFT JOIN public.gestion_baf gb
        ON gb.operacion_id = o.id_operacion
        AND o.tipo = 'BAF'

    LEFT JOIN public.gestion_porta gp
        ON gp.operacion_id = o.id_operacion
        AND o.tipo = 'PORTA'

    LEFT JOIN public.estados_baf eb
        ON eb.id = gb.estado_baf_id

    LEFT JOIN public.estados_porta ep
        ON ep.id = gp.estado_porta_id

    LEFT JOIN public.estados_bboo bb
        ON bb.id = gp.estado_bboo_id

    WHERE o.tipo IN ('BAF','PORTA')
      AND NOT EXISTS (
          SELECT 1
          FROM productos p
          WHERE p.operacion_id = o.id_operacion
      )
),

pendientes_ot AS (
    SELECT DISTINCT p.operacion_id
    FROM productos p
    WHERE p.pendiente_ot IS TRUE
      AND EXISTS (
          SELECT 1
          FROM productos b
          WHERE b.operacion_id = p.operacion_id
            AND b.tipo_producto = 'BAF'
      )
),

universo AS (
    SELECT p.operacion_id, p.baf, p.vendedor, p.bboo
    FROM productos p

    UNION ALL

    SELECT h.operacion_id, h.baf, h.vendedor, h.bboo
    FROM historicas h

    UNION ALL

    SELECT
        p.operacion_id,
        'Pendiente OT'::text,
        NULL::text,
        NULL::text
    FROM pendientes_ot p
)

SELECT
    u.operacion_id,

    COALESCE(
        array_agg(DISTINCT u.baf)
        FILTER (WHERE u.baf IS NOT NULL),
        ARRAY[]::text[]
    ),

    COALESCE(
        array_agg(DISTINCT u.vendedor)
        FILTER (WHERE u.vendedor IS NOT NULL),
        ARRAY[]::text[]
    ),

    COALESCE(
        array_agg(DISTINCT u.bboo)
        FILTER (WHERE u.bboo IS NOT NULL),
        ARRAY[]::text[]
    )

FROM universo u
GROUP BY u.operacion_id;

$function$;

REVOKE ALL ON FUNCTION public.gestion_ventas_estados_especificos_v1() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gestion_ventas_estados_especificos_v1() TO service_role;

CREATE OR REPLACE FUNCTION public.gestion_ventas_avanzados_ids_v7(p_incluir_consultas boolean DEFAULT false, p_filtros jsonb DEFAULT '[]'::jsonb)
 RETURNS TABLE(id text, registro text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$

DECLARE
    v_filtro jsonb;
    v_campo text;
    v_condicion text;
    v_valor text;
    v_valor2 text;
    v_conector text;
    v_es_fecha boolean;

    v_cantidad integer := 0;

    v_base boolean := false;
         v_estados_especificos boolean := false;
    v_estado boolean := false;
    
        v_movil boolean := false;

        v_movil_productos boolean := false;

        v_mp_agregados text := '';
        v_mp_campos text := '';
        v_mp_predicado text;
        v_mp_agregado text;
        v_mp_columna text;
        v_mp_defecto boolean;

    v_logistica boolean := false;

    v_expresion text := 'true';
    v_actual text;
    v_condicion_sql text;

    v_sql text;
    v_ventas text;
    v_consultas text;

BEGIN

    IF p_filtros IS NOT NULL
       AND JSONB_TYPEOF(p_filtros) <> 'array'
    THEN
        RAISE EXCEPTION
            'Formato de filtros inválido';
    END IF;

    FOR v_filtro IN

        SELECT f.value

        FROM JSONB_ARRAY_ELEMENTS(
            COALESCE(p_filtros, '[]'::jsonb)
        ) WITH ORDINALITY AS f(value, posicion)

        ORDER BY f.posicion

    LOOP

        v_campo := BTRIM(
            COALESCE(v_filtro->>'campo', '')
        );

        v_condicion := BTRIM(
            COALESCE(v_filtro->>'condicion', '')
        );

        IF v_campo = ''
           OR v_condicion = ''
        THEN
            CONTINUE;
        END IF;

        v_cantidad := v_cantidad + 1;

        IF v_cantidad > 4 THEN
            RAISE EXCEPTION
                'Se permiten hasta cuatro filtros avanzados';
        END IF;

        v_valor := BTRIM(
            COALESCE(v_filtro->>'valor', '')
        );

        v_valor2 := BTRIM(
            COALESCE(v_filtro->>'valor2', '')
        );

        v_conector := COALESCE(
            v_filtro->>'conector', 'AND'
        );

        v_es_fecha := v_campo IN (
            'fecha_carga_stl',
            'fecha_porta',
            'fecha_legajo_enviado',
            'fecha_lista_entrega',
            'fecha_primera_distribucion',
            'fecha_reingreso',
            'fecha_entrega'
        );

        -- Identificar fuentes necesarias.

        IF v_campo IN (
            'estado_baf',
            'estado_vendedor',
            'estado_bboo'
         ) THEN
            v_estados_especificos := true;
         ELSIF v_campo = 'estado' THEN

            v_estado := true;

        ELSIF v_campo IN (
            'tipo',
            'servicios',
            'vendedor',
            'responsable',
            'dni',
            'telefono'
        ) THEN

            v_base := true;

        ELSIF v_campo IN (
            'estado_baf',
            'estado_vendedor',
            'estado_bboo'
        ) THEN

            v_condicion_sql := FORMAT(
                'public.gestion_ventas_condicion_movil_v1(
                    ARRAY(
                        SELECT jsonb_array_elements_text(
                            COALESCE(
                                u.campos->%L,
                                ''[]''::jsonb
                            )
                        )
                    ),
                    %L, %L, %L, false
                )',
                v_campo,
                v_condicion,
                v_valor,
                v_valor2
            );

        ELSIF v_campo IN (
            'tipo_sim',
            'compania_actual',
            'fecha_carga_stl',
            'fecha_porta',
            'pin',
            'sim_operativo',
            'numero_seguimiento'
        ) THEN

            v_movil_productos := true;

        ELSIF v_campo IN (
            'bboo',
            'medio_despacho',
            'documentacion_dni'
        ) THEN

            v_movil := true;

        ELSIF v_campo IN (
            'legajo_enviado',
            'fecha_legajo_enviado',
            'estado_logistico',
            'codigo_gestion_entrega',
            'fecha_lista_entrega',
            'fecha_primera_distribucion',
            'fecha_reingreso',
            'fecha_entrega'
        ) THEN

            v_logistica := true;

        END IF;

        -- Construir la condicion SQL.

        v_actual := FORMAT(
            'COALESCE(u.campos->>%L, %L)',
            v_campo,
            ''
        );

        IF v_campo IN (
            'estado_baf',
            'estado_vendedor',
            'estado_bboo'
        ) THEN

            v_condicion_sql := FORMAT(
                'public.gestion_ventas_condicion_movil_v1(
                    ARRAY(
                        SELECT jsonb_array_elements_text(
                            COALESCE(
                                u.campos->%L,
                                ''[]''::jsonb
                            )
                        )
                    ),
                    %L, %L, %L, false
                )',
                v_campo,
                v_condicion,
                v_valor,
                v_valor2
            );

        ELSIF v_campo IN (
            'tipo_sim',
            'compania_actual',
            'fecha_carga_stl',
            'fecha_porta',
            'pin',
            'sim_operativo',
            'numero_seguimiento'
        ) THEN

            v_mp_columna :=
                'f' || v_cantidad::text;

            IF v_condicion = 'vacio' THEN

                v_mp_agregado := FORMAT(
                    'NOT BOOL_OR(
                        BTRIM(COALESCE(p.%I, '''')) <> ''''
                    )',
                    v_campo
                );

            ELSIF v_condicion = 'no_vacio' THEN

                v_mp_agregado := FORMAT(
                    'BOOL_OR(
                        BTRIM(COALESCE(p.%I, '''')) <> ''''
                    )',
                    v_campo
                );

            ELSIF v_condicion = 'no_es' THEN

                v_mp_predicado := FORMAT(
                    'public.gestion_ventas_condicion_v2(
                        p.%I, ''es'', %L, %L, %L::boolean
                    )',
                    v_campo,
                    v_valor,
                    v_valor2,
                    v_es_fecha
                );

                v_mp_agregado := FORMAT(
                    'NOT BOOL_OR(%s)',
                    v_mp_predicado
                );

            ELSE

                v_mp_predicado := FORMAT(
                    'public.gestion_ventas_condicion_v2(
                        p.%I, %L, %L, %L, %L::boolean
                    )',
                    v_campo,
                    v_condicion,
                    v_valor,
                    v_valor2,
                    v_es_fecha
                );

                v_mp_agregado := FORMAT(
                    'BOOL_OR(%s)',
                    v_mp_predicado
                );

            END IF;

            -- Resultado para operaciones sin moviles.

            v_mp_defecto :=
                public.gestion_ventas_condicion_movil_v1(
                    ARRAY[]::text[],
                    v_condicion,
                    v_valor,
                    v_valor2,
                    v_es_fecha
                );

            -- Agregar columna booleana a la fuente.

            v_mp_agregados :=
                v_mp_agregados || FORMAT(
                    ', %s AS %I',
                    v_mp_agregado,
                    v_mp_columna
                );

            -- Incorporar solamente el resultado booleano.

            v_mp_campos :=
                v_mp_campos || FORMAT(
                    ' || JSONB_BUILD_OBJECT(
                        %L,
                        COALESCE(mp.%I, %L::boolean)
                    )',
                    v_mp_columna,
                    v_mp_columna,
                    v_mp_defecto
                );

            -- Evaluar resultado ya calculado.
            -- El valor por defecto contempla consultas.

            v_condicion_sql := FORMAT(
                'COALESCE(
                    (u.campos->>%L)::boolean,
                    %L::boolean
                )',
                v_mp_columna,
                v_mp_defecto
            );

        ELSE

            v_condicion_sql := FORMAT(
                'public.gestion_ventas_condicion_v2(
                    %s, %L, %L, %L, %L::boolean
                )',
                v_actual,
                v_condicion,
                v_valor,
                v_valor2,
                v_es_fecha
            );

        END IF;

        -- Mantener evaluacion secuencial.

        IF v_cantidad = 1 THEN

            v_expresion := v_condicion_sql;

        ELSIF v_conector = 'OR' THEN

            v_expresion := FORMAT(
                '(%s OR %s)',
                v_expresion,
                v_condicion_sql
            );

        ELSE

            v_expresion := FORMAT(
                '(%s AND %s)',
                v_expresion,
                v_condicion_sql
            );

        END IF;

    END LOOP;

    -- Construir fuente de ventas.

    v_ventas := $sql$

        SELECT
            o.id_operacion AS id,
            'VENTA'::text AS registro,

            JSONB_BUILD_OBJECT(
                'registro', 'VENTA'
            )

    $sql$;

    IF v_base THEN

        v_ventas := v_ventas || $sql$

            ||

            JSONB_BUILD_OBJECT(
                'tipo', b.servicios,
                'servicios', b.servicios,
                'estado', b.estado,
                'vendedor', b.vendedor,

                'responsable',
                    CASE
                        WHEN b.responsable IN (
                            'Sin responsable',
                            'Sin BBOO asignado',
                            '-'
                        )
                        THEN ''
                        ELSE b.responsable
                    END,

                'dni',
                    COALESCE(NULLIF(b.dni, '-'), ''),

                'telefono',
                    COALESCE(NULLIF(b.telefono, '-'), '')
            )

        $sql$;

    END IF;

    IF v_estado AND NOT v_base THEN

        v_ventas := v_ventas || $sql$

            ||

            JSONB_BUILD_OBJECT(
                'estado', e.estado
            )

        $sql$;

    END IF;

    IF v_estados_especificos THEN

        v_ventas := v_ventas || $sql$

            || JSONB_BUILD_OBJECT(
                'estado_baf',
                    COALESCE(
                        ee.estado_baf,
                        ARRAY[]::text[]
                    ),
                'estado_vendedor',
                    COALESCE(
                        ee.estado_vendedor,
                        ARRAY[]::text[]
                    ),
                'estado_bboo',
                    COALESCE(
                        ee.estado_bboo,
                        ARRAY[]::text[]
                    )
            )

        $sql$;

    END IF;

    IF v_movil THEN

        v_ventas := v_ventas || $sql$

            ||

            (
                COALESCE(TO_JSONB(m), '{}'::jsonb)
                - 'operacion_id'
            )

        $sql$;

    END IF;

    IF v_logistica THEN

        v_ventas := v_ventas || $sql$

            ||

            (
                COALESCE(TO_JSONB(l), '{}'::jsonb)
                - 'operacion_id'
            )

        $sql$;

    END IF;

    IF v_movil_productos THEN

        v_ventas :=
            v_ventas || v_mp_campos;

    END IF;

    v_ventas := v_ventas || $sql$

        AS campos

        FROM public.operaciones o

    $sql$;

    IF v_base THEN

        v_ventas := v_ventas || $sql$

            INNER JOIN public.gestion_ventas_base_v1() b
                ON b.operacion_id = o.id_operacion

        $sql$;

    END IF;

    IF v_estado AND NOT v_base THEN

        v_ventas := v_ventas || $sql$

            LEFT JOIN
                public.gestion_ventas_estados_fuente_v1() e

                ON e.operacion_id = o.id_operacion

        $sql$;

    END IF;

    IF v_estados_especificos THEN

        v_ventas := v_ventas || $sql$

            LEFT JOIN
                public.gestion_ventas_estados_especificos_v1() ee
                ON ee.operacion_id = o.id_operacion

        $sql$;

    END IF;

    IF v_movil THEN

        v_ventas := v_ventas || $sql$

            LEFT JOIN public.gestion_ventas_movil_v1() m
                ON m.operacion_id = o.id_operacion

        $sql$;

    END IF;

    IF v_logistica THEN

        v_ventas := v_ventas || $sql$

            LEFT JOIN public.gestion_ventas_logistica_v1() l
                ON l.operacion_id = o.id_operacion

        $sql$;

    END IF;

    IF v_movil_productos THEN

        v_ventas := v_ventas || FORMAT(

            ' LEFT JOIN (

                SELECT
                    p.operacion_id
                    %s

                FROM
                    public.gestion_ventas_movil_productos_v2() p

                GROUP BY p.operacion_id

            ) mp

                ON mp.operacion_id = o.id_operacion ',

            v_mp_agregados

        );

    END IF;

    v_ventas := v_ventas || $sql$

        WHERE o.tipo IN ('BAF', 'PORTA')

    $sql$;

    -- Incorporar consultas solamente si corresponde.

    v_consultas := '';

    IF p_incluir_consultas IS TRUE THEN

        v_consultas := $sql$

            UNION ALL

            SELECT
                c.consulta_id AS id,
                'CONSULTA'::text AS registro,

                JSONB_BUILD_OBJECT(
                    'registro', 'CONSULTA',
                    'tipo', c.tipo,
                    'servicios', c.tipo,
                    'estado', c.estado,
         'estado_consulta', c.estado,
                    'vendedor', c.vendedor,

                    'responsable',
                        COALESCE(
                            NULLIF(
                                c.responsable,
                                'Sin asignar'
                            ),
                            ''
                        ),

                    'dni',
                        COALESCE(NULLIF(c.dni, '-'), ''),

                    'telefono',
                        COALESCE(NULLIF(c.telefono, '-'), ''),

                    'domicilio',
                        COALESCE(NULLIF(c.domicilio, '-'), ''),

                    'localidad',
                        COALESCE(NULLIF(c.localidad, '-'), ''),

                    'operacion_vinculada',
                        COALESCE(
                            NULLIF(c.operacion_vinculada, '-'),
                            ''
                        ),

                    'observaciones',
                        COALESCE(
                            NULLIF(c.observaciones, '-'),
                            ''
                        ),

                    'documentacion_dni', ''
                ) AS campos

            FROM public.gestion_ventas_consultas_v1() c

        $sql$;

    END IF;

    -- Ejecutar una unica consulta consolidada.

    v_sql := FORMAT(

        'WITH universo AS (
            %s
            %s
        )

        SELECT
            u.id,
            u.registro

        FROM universo u

        WHERE %s',

        v_ventas,
        v_consultas,
        v_expresion
    );

    RETURN QUERY EXECUTE v_sql;

END;

$function$;

REVOKE ALL ON FUNCTION public.gestion_ventas_avanzados_ids_v7(boolean,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gestion_ventas_avanzados_ids_v7(boolean,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.gestion_ventas_busqueda_v5(p_incluir_consultas boolean DEFAULT false, p_registro text DEFAULT ''::text, p_tipo text DEFAULT ''::text, p_vendedor text DEFAULT ''::text, p_responsable text DEFAULT ''::text, p_estado text DEFAULT ''::text, p_dni text DEFAULT ''::text, p_telefono text DEFAULT ''::text, p_filtros jsonb DEFAULT '[]'::jsonb, p_pagina integer DEFAULT 1, p_por_pagina integer DEFAULT 50, p_q text DEFAULT ''::text, p_estado_baf text DEFAULT ''::text, p_estado_vendedor text DEFAULT ''::text, p_estado_bboo text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$

DECLARE

    v_registro text :=
        UPPER(BTRIM(COALESCE(p_registro, '')));

    v_tipo text :=
        UPPER(BTRIM(COALESCE(p_tipo, '')));

    v_vendedor text :=
        BTRIM(COALESCE(p_vendedor, ''));

    v_responsable text :=
        BTRIM(COALESCE(p_responsable, ''));

    v_estado text :=
        BTRIM(COALESCE(p_estado, ''));

    v_dni text :=
        REGEXP_REPLACE(
            COALESCE(p_dni, ''),
            '[^0-9]', '', 'g'
        );

    v_telefono text :=
        REGEXP_REPLACE(
            COALESCE(p_telefono, ''),
            '[^0-9]', '', 'g'
        );

    v_pagina integer :=
        GREATEST(COALESCE(p_pagina, 1), 1);

    v_por_pagina integer :=
        CASE
            WHEN p_por_pagina IN (25, 50, 100, 200)
            THEN p_por_pagina
            ELSE 50
        END;

    v_filtros jsonb :=
        COALESCE(p_filtros, '[]'::jsonb);

    v_q text :=
        LOWER(BTRIM(COALESCE(p_q, '')));

    v_avanzados boolean;

         v_estados_especificos boolean :=
             BTRIM(COALESCE(p_estado_baf, '')) <> ''
             OR BTRIM(COALESCE(p_estado_vendedor, '')) <> ''
             OR BTRIM(COALESCE(p_estado_bboo, '')) <> '';
    v_simples boolean;
    v_resultado jsonb;

BEGIN

    IF JSONB_TYPEOF(v_filtros) <> 'array' THEN
        RAISE EXCEPTION
            'Formato de filtros inválido';
    END IF;

    SELECT EXISTS (

        SELECT 1

        FROM JSONB_ARRAY_ELEMENTS(v_filtros) f

        WHERE BTRIM(
            COALESCE(f->>'campo', '')
        ) <> ''

        AND BTRIM(
            COALESCE(f->>'condicion', '')
        ) <> ''

    )
    INTO v_avanzados;

    v_simples :=

           v_registro <> ''
        OR v_tipo <> ''
        OR v_vendedor <> ''
        OR v_responsable <> ''
        OR v_estado <> ''
        OR v_dni <> ''
        OR v_telefono <> '';

    -- RUTA 1: Sin filtros.

    IF NOT v_estados_especificos
           AND NOT v_simples
       AND NOT v_avanzados
       AND v_q = ''
    THEN

        RETURN public.gestion_ventas_directa_v2(
            p_incluir_consultas,
            v_pagina,
            v_por_pagina
        );

    END IF;

    -- RUTA 2: Solamente filtros simples.

    IF NOT v_estados_especificos
           AND NOT v_avanzados
       AND v_q = ''
    THEN

        RETURN public.gestion_ventas_simple_completa_v2(
            p_incluir_consultas,
            v_registro,
            v_tipo,
            v_vendedor,
            v_responsable,
            v_estado,
            v_dni,
            v_telefono,
            v_pagina,
            v_por_pagina
        );

    END IF;

    -- RUTA 3: Filtros avanzados,
    -- con o sin filtros simples.

    WITH busqueda_libre AS MATERIALIZED (

        SELECT
            f.id,
            f.registro

        FROM public.gestion_ventas_texto_busqueda_v1(
            p_incluir_consultas        ) f

        WHERE v_q <> ''
          AND STRPOS(f.texto, v_q) > 0

    ),

    avanzados AS MATERIALIZED (

        SELECT
            a.id,
            a.registro

        FROM public.gestion_ventas_avanzados_ids_v7(
            p_incluir_consultas,
            v_filtros
        ) a

    ),

    estados_especificos_ids AS MATERIALIZED (

            SELECT e.operacion_id

            FROM public.gestion_ventas_estados_especificos_v1() e

            WHERE v_estados_especificos

              AND (
                  BTRIM(COALESCE(p_estado_baf, '')) = ''
                  OR public.gestion_ventas_condicion_movil_v1(
                      e.estado_baf,
                      'es', p_estado_baf, '', false
                  )
              )

              AND (
                  BTRIM(COALESCE(p_estado_vendedor, '')) = ''
                  OR public.gestion_ventas_condicion_movil_v1(
                      e.estado_vendedor,
                      'es', p_estado_vendedor, '', false
                  )
              )

              AND (
                  BTRIM(COALESCE(p_estado_bboo, '')) = ''
                  OR public.gestion_ventas_condicion_movil_v1(
                      e.estado_bboo,
                      'es', p_estado_bboo, '', false
                  )
              )

        ),

        responsables_ids AS MATERIALIZED (

        SELECT r.operacion_id

        FROM public.gestion_ventas_responsable_v2(
            v_responsable
        ) r

        WHERE v_responsable <> ''
          AND v_registro <> 'CONSULTA'

    ),

    estados_ids AS MATERIALIZED (

        SELECT e.operacion_id

        FROM public.gestion_ventas_estado_v2(
            v_estado
        ) e

        WHERE v_estado <> ''
          AND v_registro <> 'CONSULTA'

    ),

    ventas AS (

        SELECT

            o.id_operacion AS id,
            'VENTA'::text AS registro,
            o.fecha_hora AS fecha_ingreso

        FROM avanzados a

        INNER JOIN public.operaciones o
            ON o.id_operacion = a.id

        LEFT JOIN public.clientes c
            ON c.id = o.cliente_id

        WHERE a.registro = 'VENTA'

          AND (
              NOT v_estados_especificos
              OR o.id_operacion IN (
                  SELECT operacion_id
                  FROM estados_especificos_ids
              )
          )

          AND o.tipo IN ('BAF', 'PORTA')

          AND (
              v_registro = ''
              OR v_registro = 'VENTA'
          )

          AND (
              v_vendedor = ''
              OR BTRIM(o.vendedor) = v_vendedor
          )

          AND (
              v_responsable = ''

              OR o.id_operacion IN (
                  SELECT r.operacion_id
                  FROM responsables_ids r
              )
          )

          AND (
              v_estado = ''

              OR o.id_operacion IN (
                  SELECT e.operacion_id
                  FROM estados_ids e
              )
          )

          AND (
              v_dni = ''

              OR STRPOS(
                  REGEXP_REPLACE(
                      COALESCE(c.dni, ''),
                      '[^0-9]', '', 'g'
                  ),
                  v_dni
              ) > 0
          )

          AND (
              v_telefono = ''

              OR STRPOS(
                  REGEXP_REPLACE(
                      COALESCE(c.telefono, ''),
                      '[^0-9]', '', 'g'
                  ),
                  v_telefono
              ) > 0
          )

          AND (

              v_tipo = ''

              OR EXISTS (

                  SELECT 1

                  FROM public.operacion_productos p

                  WHERE p.operacion_id =
                        o.id_operacion

                    AND p.activo IS TRUE

                    AND CASE

                        WHEN p.tipo_producto =
                             'LINEA_NUEVA'
                        THEN 'LN'

                        ELSE p.tipo_producto

                    END = v_tipo

              )

              OR (

                  NOT EXISTS (

                      SELECT 1

                      FROM public.operacion_productos p

                      WHERE p.operacion_id =
                            o.id_operacion

                        AND p.activo IS TRUE

                  )

                  AND CASE

                      WHEN o.tipo = 'PORTA'

                       AND EXISTS (

                           SELECT 1

                           FROM public.operaciones_porta h

                           WHERE h.operacion_id =
                                 o.id_operacion

                             AND h.es_linea_nueva IS TRUE

                       )

                      THEN 'LN'

                      ELSE o.tipo

                  END = v_tipo

              )

          )

    ),

    consultas AS (

        SELECT

            c.consulta_id AS id,
            'CONSULTA'::text AS registro,
            c.fecha_ingreso

        FROM avanzados a

        INNER JOIN
            public.gestion_ventas_consultas_v1() c

            ON c.consulta_id = a.id

        WHERE a.registro = 'CONSULTA'
          AND NOT v_estados_especificos

          AND p_incluir_consultas IS TRUE

          AND (
              v_registro = ''
              OR v_registro = 'CONSULTA'
          )

          AND (
              v_tipo = ''
              OR UPPER(c.tipo_codigo) = v_tipo
          )

          AND (
              v_vendedor = ''
              OR c.vendedor = v_vendedor
          )

          AND (
              v_responsable = ''
              OR c.responsable = v_responsable
          )

          AND (
              v_estado = ''
              OR c.estado = v_estado
          )

          AND (
              v_dni = ''

              OR STRPOS(
                  REGEXP_REPLACE(
                      COALESCE(c.dni, ''),
                      '[^0-9]', '', 'g'
                  ),
                  v_dni
              ) > 0
          )

          AND (
              v_telefono = ''

              OR STRPOS(
                  REGEXP_REPLACE(
                      COALESCE(c.telefono, ''),
                      '[^0-9]', '', 'g'
                  ),
                  v_telefono
              ) > 0
          )

    ),

    coincidencias AS MATERIALIZED (

        SELECT v.*

        FROM ventas v

        WHERE v_q = ''

           OR EXISTS (

               SELECT 1
               FROM busqueda_libre q

               WHERE q.id = v.id
                 AND q.registro = v.registro

           )

        UNION ALL

        SELECT c.*

        FROM consultas c

        WHERE v_q = ''

           OR EXISTS (

               SELECT 1
               FROM busqueda_libre q

               WHERE q.id = c.id
                 AND q.registro = c.registro

           )

    ),

    totales AS (

        SELECT COUNT(*) AS total

        FROM coincidencias

    ),

    pagina AS (

        SELECT *

        FROM coincidencias

        ORDER BY

            fecha_ingreso DESC NULLS LAST,
            registro ASC,
            id DESC

        LIMIT v_por_pagina

        OFFSET (
            (v_pagina::bigint - 1)
            * v_por_pagina
        )

    )

    SELECT JSONB_BUILD_OBJECT(

        'total', t.total,

        'pagina', v_pagina,

        'por_pagina', v_por_pagina,

        'total_paginas',

            CEIL(
                t.total::numeric / v_por_pagina
            )::integer,

        'registros',

            COALESCE(

                (
                    SELECT JSONB_AGG(

                        JSONB_BUILD_OBJECT(
                            'id', p.id,
                            'registro', p.registro,
                            'fecha_ingreso',
                                p.fecha_ingreso
                        )

                        ORDER BY

                            p.fecha_ingreso
                                DESC NULLS LAST,

                            p.registro ASC,
                            p.id DESC

                    )

                    FROM pagina p
                ),

                '[]'::jsonb

            )

    )

    INTO v_resultado

    FROM totales t;

    RETURN v_resultado;

END;

$function$;

REVOKE ALL ON FUNCTION public.gestion_ventas_busqueda_v5(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gestion_ventas_busqueda_v5(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text) TO service_role;

COMMIT;
