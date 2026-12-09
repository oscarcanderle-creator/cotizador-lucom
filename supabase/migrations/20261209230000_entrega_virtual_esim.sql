-- eSIM se considera ENTREGADO a nivel de distribución, sin despacho físico.
-- En operaciones mixtas se distribuyen únicamente SIMCARD físicas.
-- Definiciones originales obtenidas de la base de datos el 09/12/2026.
BEGIN;

-- Entrega lógica de eSIM: no crea GE, lote ni evidencia física.
-- Una operación mixta queda fuera hasta que su SIMCARD real se entregue.
CREATE OR REPLACE FUNCTION public.operaciones_esim_entregadas(p_operacion_ids text[] DEFAULT NULL)
RETURNS TABLE (operacion_id text)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH moviles AS (
    SELECT p.operacion_id,
      (UPPER(BTRIM(COALESCE(d.tipo_sim, ''))) = 'ESIM'
       OR UPPER(BTRIM(COALESCE(g.sim, ''))) = 'ESIM') AS es_esim
    FROM public.operacion_productos p
    LEFT JOIN public.operacion_producto_movil d
      ON d.producto_operacion_id = p.id
    LEFT JOIN public.gestion_producto_movil g
      ON g.producto_operacion_id = p.id
    LEFT JOIN public.estados_bboo eb ON eb.id = g.estado_bboo_id
    WHERE p.activo = true
      AND p.tipo_producto IN ('PORTA', 'LINEA_NUEVA')
      AND UPPER(BTRIM(COALESCE(eb.codigo, ''))) <> 'CANCELADO'
      AND (p_operacion_ids IS NULL OR p.operacion_id = ANY(p_operacion_ids))
  ),
  nuevas_esim AS (
    SELECT m.operacion_id
    FROM moviles m
    GROUP BY m.operacion_id
    HAVING COUNT(*) > 0 AND BOOL_AND(m.es_esim)
  ),
  candidatas AS (
    SELECT operacion_id FROM nuevas_esim
    UNION
    -- Compatibilidad con ventas anteriores a operacion_productos.
    SELECT o.id_operacion
    FROM public.operaciones o
    JOIN public.operaciones_porta porta ON porta.operacion_id = o.id_operacion
    LEFT JOIN public.gestion_porta gestion ON gestion.operacion_id = o.id_operacion
    LEFT JOIN public.estados_bboo eb ON eb.id = gestion.estado_bboo_id
    WHERE UPPER(BTRIM(COALESCE(porta.tipo_sim, ''))) = 'ESIM'
      AND UPPER(BTRIM(COALESCE(eb.codigo, ''))) <> 'CANCELADO'
      AND (p_operacion_ids IS NULL OR o.id_operacion = ANY(p_operacion_ids))
      AND NOT EXISTS (
        SELECT 1 FROM public.operacion_productos p
        WHERE p.operacion_id = o.id_operacion AND p.activo = true
      )
  )
  SELECT c.operacion_id
  FROM candidatas c
  WHERE NOT EXISTS (
    SELECT 1 FROM public.gestiones_entrega ge
    WHERE ge.operacion_id = c.operacion_id
  );
$function$;
REVOKE ALL ON FUNCTION public.operaciones_esim_entregadas(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.operaciones_esim_entregadas(text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.crear_gestion_entrega(p_operacion_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario_id uuid;
  v_usuario_rol text;

  v_estado_preparacion_id bigint;
  v_medio_id bigint;
  v_gestion_id bigint;

  v_total_vigentes integer;
  v_con_carga_stl integer;
  v_con_sim integer;
  v_con_medio_logistico integer;
  v_transportes_distintos integer;
  v_items_insertados integer;
BEGIN

  -- ----------------------------------------------------------
  -- Seguridad: usuario autenticado y autorizado
  -- ----------------------------------------------------------

  v_usuario_id := auth.uid();

  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION
      'Debe existir un usuario autenticado para crear una Gestión de Entrega';
  END IF;

  SELECT p.rol
  INTO v_usuario_rol
  FROM public.profiles p
  WHERE p.id = v_usuario_id
    AND p.activo = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'El usuario autenticado no existe o se encuentra inactivo';
  END IF;

  IF v_usuario_rol NOT IN ('ADMIN', 'SUPERVISOR', 'BBOO') THEN
    RAISE EXCEPTION
      'El usuario no posee permisos para crear Gestiones de Entrega';
  END IF;


  -- ----------------------------------------------------------
  -- Estado inicial de una nueva GE
  -- ----------------------------------------------------------

  SELECT id
  INTO v_estado_preparacion_id
  FROM public.estados_entrega
  WHERE codigo = 'EN_PREPARACION'
    AND activo = true;

  IF v_estado_preparacion_id IS NULL THEN
    RAISE EXCEPTION
      'No existe el estado activo EN_PREPARACION';
  END IF;


  -- ----------------------------------------------------------
  -- Evitar más de una GE abierta para la misma operación.
  -- En esta primera etapa cualquier GE existente bloquea
  -- una nueva creación.
  -- ----------------------------------------------------------

  IF EXISTS (
    SELECT 1
    FROM public.gestiones_entrega ge
    WHERE ge.operacion_id = p_operacion_id
  ) THEN
    RAISE EXCEPTION
      'La operación % ya posee una Gestión de Entrega',
      p_operacion_id;
  END IF;


  -- ----------------------------------------------------------
  -- Analizar solamente PORTA / LINEA_NUEVA activos
  -- y excluir productos cuyo Estado BBOO sea CANCELADO.
  -- ----------------------------------------------------------

  SELECT
    count(*),

    count(*) FILTER (
      WHERE gpm.fecha_carga_stl IS NOT NULL
    ),

    count(*) FILTER (
      WHERE NULLIF(trim(gpm.sim), '') IS NOT NULL
    ),

    count(*) FILTER (
      WHERE gpm.medio_despacho_chip_id IN (
        SELECT mdc.id
        FROM public.medios_despacho_chip mdc
        WHERE mdc.activo = true
          AND mdc.nombre IN ('Cadeteria', 'Lucom Terreno')
      )
    ),

    count(DISTINCT gpm.medio_despacho_chip_id) FILTER (
      WHERE gpm.medio_despacho_chip_id IN (
        SELECT mdc.id
        FROM public.medios_despacho_chip mdc
        WHERE mdc.activo = true
          AND mdc.nombre IN ('Cadeteria', 'Lucom Terreno')
      )
    ),

    min(gpm.medio_despacho_chip_id) FILTER (
      WHERE gpm.medio_despacho_chip_id IN (
        SELECT mdc.id
        FROM public.medios_despacho_chip mdc
        WHERE mdc.activo = true
          AND mdc.nombre IN ('Cadeteria', 'Lucom Terreno')
      )
    )

  INTO
    v_total_vigentes,
    v_con_carga_stl,
    v_con_sim,
    v_con_medio_logistico,
    v_transportes_distintos,
    v_medio_id

  FROM public.operacion_productos op

  LEFT JOIN public.gestion_producto_movil gpm
    ON gpm.producto_operacion_id = op.id

  LEFT JOIN public.operacion_producto_movil detalle
    ON detalle.producto_operacion_id = op.id

  LEFT JOIN public.estados_bboo eb
    ON eb.id = gpm.estado_bboo_id

  WHERE op.operacion_id = p_operacion_id
    AND op.activo = true
    AND op.tipo_producto IN ('PORTA', 'LINEA_NUEVA')
    AND COALESCE(eb.codigo, '') <> 'CANCELADO'
    AND UPPER(BTRIM(COALESCE(detalle.tipo_sim, ''))) <> 'ESIM'
    AND UPPER(BTRIM(COALESCE(gpm.sim, ''))) <> 'ESIM';


  -- ----------------------------------------------------------
  -- Validaciones de elegibilidad
  -- ----------------------------------------------------------

  IF v_total_vigentes = 0 THEN
    RAISE EXCEPTION
      'La operación % no posee SIMCARD físicas vigentes que requieran distribución',
      p_operacion_id;
  END IF;

  IF v_con_carga_stl <> v_total_vigentes THEN
    RAISE EXCEPTION
      'La operación % todavía posee productos sin CARGADO STL',
      p_operacion_id;
  END IF;

  IF v_con_sim <> v_total_vigentes THEN
    RAISE EXCEPTION
      'La operación % todavía posee productos sin SIM',
      p_operacion_id;
  END IF;

  IF v_con_medio_logistico <> v_total_vigentes THEN
    RAISE EXCEPTION
      'Todos los productos de la operación % deben utilizar Cadeteria o Lucom Terreno',
      p_operacion_id;
  END IF;

  IF v_transportes_distintos <> 1 THEN
    RAISE EXCEPTION
      'Los productos de la operación % no poseen un único transporte',
      p_operacion_id;
  END IF;


  -- ----------------------------------------------------------
  -- Crear cabecera GE
  -- ----------------------------------------------------------

  INSERT INTO public.gestiones_entrega (
    operacion_id,
    estado_entrega_id,
    medio_despacho_chip_id,
    created_by,
    updated_by
  )
  VALUES (
    p_operacion_id,
    v_estado_preparacion_id,
    v_medio_id,
    v_usuario_id,
    v_usuario_id
  )
  RETURNING id
  INTO v_gestion_id;


  -- ----------------------------------------------------------
  -- Incorporar todos los PORTA / LINEA_NUEVA vigentes.
  -- Solo se incorporan SIMCARD físicas: ESIM no requiere despacho.
  -- ----------------------------------------------------------

  INSERT INTO public.gestion_entrega_items (
    gestion_entrega_id,
    producto_operacion_id,
    sim_snapshot,
    created_by
  )
  SELECT
    v_gestion_id,
    op.id,
    trim(gpm.sim),
    v_usuario_id

  FROM public.operacion_productos op

  JOIN public.gestion_producto_movil gpm
    ON gpm.producto_operacion_id = op.id

  LEFT JOIN public.operacion_producto_movil detalle
    ON detalle.producto_operacion_id = op.id

  LEFT JOIN public.estados_bboo eb
    ON eb.id = gpm.estado_bboo_id

  WHERE op.operacion_id = p_operacion_id
    AND op.activo = true
    AND op.tipo_producto IN ('PORTA', 'LINEA_NUEVA')
    AND COALESCE(eb.codigo, '') <> 'CANCELADO'
    AND UPPER(BTRIM(COALESCE(detalle.tipo_sim, ''))) <> 'ESIM'
    AND UPPER(BTRIM(COALESCE(gpm.sim, ''))) <> 'ESIM';

  GET DIAGNOSTICS v_items_insertados = ROW_COUNT;


  -- Protección adicional.
  IF v_items_insertados <> v_total_vigentes THEN
    RAISE EXCEPTION
      'Inconsistencia al crear la GE: se esperaban % items y se insertaron %',
      v_total_vigentes,
      v_items_insertados;
  END IF;


  -- ----------------------------------------------------------
  -- Resultado
  -- ----------------------------------------------------------

  RETURN jsonb_build_object(
    'ok', true,
    'gestion_entrega_id', v_gestion_id,
    'codigo_gestion',
      'GE-' || lpad(v_gestion_id::text, 8, '0'),
    'operacion_id', p_operacion_id,
    'items', v_items_insertados,
    'medio_despacho_chip_id', v_medio_id,
    'estado', 'EN_PREPARACION'
  );

END;
$function$
;

CREATE OR REPLACE FUNCTION public.logistica_operaciones_para_preparar()
 RETURNS TABLE(operacion_id text)
 LANGUAGE sql
 STABLE
AS $function$
    WITH productos_vigentes AS (
        SELECT
            p.operacion_id,
            g.fecha_carga_stl,
            g.sds,
            g.medio_despacho_chip_id,
            m.nombre AS medio_nombre,
            m.activo AS medio_activo
        FROM public.operacion_productos p
        LEFT JOIN public.gestion_producto_movil g
            ON g.producto_operacion_id = p.id
        LEFT JOIN public.operacion_producto_movil detalle
            ON detalle.producto_operacion_id = p.id
        LEFT JOIN public.estados_bboo e
            ON e.id = g.estado_bboo_id
        LEFT JOIN public.medios_despacho_chip m
            ON m.id = g.medio_despacho_chip_id
        WHERE p.activo = true
          AND p.tipo_producto IN ('PORTA', 'LINEA_NUEVA')
          AND UPPER(TRIM(COALESCE(e.codigo, ''))) <> 'CANCELADO'
          AND UPPER(BTRIM(COALESCE(detalle.tipo_sim, ''))) <> 'ESIM'
          AND UPPER(BTRIM(COALESCE(g.sim, ''))) <> 'ESIM'
    )
    SELECT p.operacion_id
    FROM productos_vigentes p
    WHERE NOT EXISTS (
        SELECT 1
        FROM public.gestiones_entrega ge
        WHERE ge.operacion_id = p.operacion_id
    )
    GROUP BY p.operacion_id
    HAVING COUNT(*) > 0
       AND BOOL_AND(p.fecha_carga_stl IS NOT NULL)
       AND BOOL_AND(NULLIF(TRIM(p.sds), '') IS NOT NULL)
       AND BOOL_AND(
           p.medio_activo IS TRUE
           AND UPPER(TRIM(COALESCE(p.medio_nombre, '')))
               IN ('CADETERIA', 'LUCOM TERRENO')
       )
       AND COUNT(DISTINCT p.medio_despacho_chip_id) = 1
       AND (
           p.operacion_id NOT LIKE 'HIST-%'
           OR p.operacion_id IN (
               'HIST-MOVIL-000005',
               'HIST-MOVIL-000006',
               'HIST-MOVIL-000012',
               'HIST-MOVIL-000014',
               'HIST-MOVIL-000015',
               'HIST-MOVIL-000016',
               'HIST-MOVIL-000018',
               'HIST-MOVIL-000019',
               'HIST-MOVIL-000023',
               'HIST-MOVIL-000026',
               'HIST-MOVIL-000003',
               'HIST-MOVIL-000004',
               'HIST-MOVIL-000013',
               'HIST-MOVIL-000020',
               'HIST-MOVIL-000021',
               'HIST-MOVIL-000045',
               'HIST-MOVIL-000058',
               'HIST-MOVIL-000063',
               'HIST-MOVIL-000072',
               'HIST-MOVIL-000081'
           )
       );
$function$
;

CREATE OR REPLACE FUNCTION public.gestion_ventas_logistica_v1()
 RETURNS TABLE(operacion_id text, legajo_enviado text, fecha_legajo_enviado text, estado_logistico text, codigo_gestion_entrega text, fecha_lista_entrega text, fecha_primera_distribucion text, fecha_reingreso text, fecha_entrega text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$

WITH entregas_esim AS (
    SELECT operacion_id FROM public.operaciones_esim_entregadas(NULL::text[])
),
legajos AS (
    SELECT
        p.operacion_id,

        CASE
            WHEN BOOL_AND(
                gm.legajo_enviado IS TRUE
            ) THEN 'Sí'

            WHEN BOOL_OR(
                gm.legajo_enviado IS TRUE
            ) THEN 'Parcial'

            ELSE 'No'
        END AS legajo_enviado,

        COUNT(DISTINCT gm.fecha_legajo_enviado)
            AS cantidad_fechas,

        MIN(gm.fecha_legajo_enviado)
            AS fecha_legajo

    FROM public.operacion_productos p

    LEFT JOIN public.gestion_producto_movil gm
        ON gm.producto_operacion_id = p.id

    WHERE p.activo = true
      AND p.tipo_producto IN (
          'PORTA', 'LINEA_NUEVA'
      )

    GROUP BY p.operacion_id
),

ultima_gestion AS (
    SELECT DISTINCT ON (ge.operacion_id)
        ge.operacion_id,
        ge.estado_entrega_id,
        ge.codigo_gestion,
        ge.fecha_lista_entrega,
        ge.fecha_primera_distribucion,
        ge.fecha_reingreso

    FROM public.gestiones_entrega ge

    ORDER BY
        ge.operacion_id,
        ge.created_at DESC NULLS LAST,
        ge.id DESC
),

entregas_efectivas AS (
    SELECT
        ge.operacion_id,

        MAX(ldg.fecha_resultado)
            AS fecha_entrega

    FROM public.gestiones_entrega ge

    INNER JOIN public.lote_despacho_gestiones ldg
        ON ldg.gestion_entrega_id = ge.id

    WHERE ldg.resultado = 'ENTREGADO'
      AND ldg.fecha_resultado IS NOT NULL

    GROUP BY ge.operacion_id
)

SELECT
    o.id_operacion,

    COALESCE(l.legajo_enviado, ''),

    CASE
        WHEN l.cantidad_fechas = 1
        THEN TO_CHAR(
            l.fecha_legajo AT TIME ZONE
                'America/Argentina/Buenos_Aires',
            'YYYY-MM-DD'
        )
        ELSE ''
    END,

    CASE
        WHEN ee.codigo IS NULL AND esim.operacion_id IS NOT NULL THEN 'ENTREGADO'
        ELSE COALESCE(ee.codigo, '')
    END,

    COALESCE(ug.codigo_gestion, ''),

    COALESCE(
        TO_CHAR(
            ug.fecha_lista_entrega AT TIME ZONE
                'America/Argentina/Buenos_Aires',
            'YYYY-MM-DD'
        ),
        ''
    ),

    COALESCE(
        TO_CHAR(
            ug.fecha_primera_distribucion AT TIME ZONE
                'America/Argentina/Buenos_Aires',
            'YYYY-MM-DD'
        ),
        ''
    ),

    COALESCE(
        TO_CHAR(
            ug.fecha_reingreso AT TIME ZONE
                'America/Argentina/Buenos_Aires',
            'YYYY-MM-DD'
        ),
        ''
    ),

    COALESCE(
        TO_CHAR(
            ef.fecha_entrega AT TIME ZONE
                'America/Argentina/Buenos_Aires',
            'YYYY-MM-DD'
        ),
        ''
    )

FROM public.operaciones o

LEFT JOIN legajos l
    ON l.operacion_id = o.id_operacion

LEFT JOIN ultima_gestion ug
    ON ug.operacion_id = o.id_operacion

LEFT JOIN public.estados_entrega ee
    ON ee.id = ug.estado_entrega_id

LEFT JOIN entregas_efectivas ef
    ON ef.operacion_id = o.id_operacion

LEFT JOIN entregas_esim esim
    ON esim.operacion_id = o.id_operacion

WHERE o.tipo IN ('BAF', 'PORTA');

$function$
;

COMMIT;
