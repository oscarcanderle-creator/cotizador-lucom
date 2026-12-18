BEGIN;

-- Texto literal. Los signos % y _ no son comodines. Los campos numéricos
-- conservan los ceros iniciales y descartan separadores de presentación.
CREATE FUNCTION public.gestion_ventas_coincide_v9(
  valor text, termino text, exacta boolean, modo text
) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
  a text;
  b text;
BEGIN
  IF modo = 'digitos' THEN
    a := regexp_replace(valor, '[^0-9]', '', 'g');
    b := regexp_replace(termino, '[^0-9]', '', 'g');
  ELSE
    a := btrim(regexp_replace(translate(lower(valor),'áéíóúü','aeiouu'), '[[:space:]]+', ' ', 'g'));
    b := btrim(regexp_replace(translate(lower(termino),'áéíóúü','aeiouu'), '[[:space:]]+', ' ', 'g'));
  END IF;
  IF b = '' THEN RETURN false; END IF;
  IF exacta THEN RETURN a = b; END IF;
  IF modo = 'palabras' THEN
    RETURN NOT EXISTS (SELECT FROM unnest(string_to_array(b, ' ')) palabra WHERE strpos(a, palabra) = 0);
  END IF;
  RETURN strpos(a,b) > 0;
END;
$$;

CREATE FUNCTION public.gestion_ventas_candidatos_v9(
  campo text, termino text, exacta boolean, ventas boolean, consultas boolean
) RETURNS TABLE(id text, registro text)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  q text := upper(btrim(termino));
BEGIN
  IF coalesce(q,'') = '' THEN RETURN; END IF;
  IF campo IN ('dni','telefono','linea') AND (q !~ '[0-9]' OR q ~ '[^0-9+(). /-]') THEN RETURN; END IF;
  IF ventas THEN
    CASE campo
    WHEN 'id' THEN
      -- Los IDs nativos son numéricos con guiones y los HIST se guardan en mayúsculas.
      IF exacta THEN
        RETURN QUERY SELECT o.id_operacion::text, 'VENTA'::text
          FROM public.operaciones o WHERE o.id_operacion = q;
      ELSE
        RETURN QUERY SELECT o.id_operacion::text, 'VENTA'::text
          FROM public.operaciones o WHERE strpos(upper(o.id_operacion),q) > 0;
      END IF;
    WHEN 'dni', 'telefono', 'nombre' THEN
      RETURN QUERY
        SELECT o.id_operacion::text, 'VENTA'::text
        FROM public.clientes c JOIN public.operaciones o ON o.cliente_id = c.id
        WHERE CASE campo
          WHEN 'dni' THEN public.gestion_ventas_coincide_v9(c.dni, q, exacta, 'digitos')
          WHEN 'telefono' THEN public.gestion_ventas_coincide_v9(c.telefono, q, exacta, 'digitos')
          ELSE public.gestion_ventas_coincide_v9(concat_ws(' ', c.apellido, c.nombre), q, exacta, 'palabras')
            OR (exacta AND public.gestion_ventas_coincide_v9(concat_ws(' ', c.nombre, c.apellido), q, true, 'palabras'))
        END;
    WHEN 'domicilio' THEN
      RETURN QUERY SELECT o.id_operacion::text, 'VENTA'::text
        FROM public.domicilios d JOIN public.operaciones o ON o.domicilio_id = d.id
        WHERE public.gestion_ventas_coincide_v9(
          concat_ws(' ', d.calle_nro, d.piso, d.dpto, d.entre_calles, d.barrio, d.localidad), q, exacta, 'palabras');
    WHEN 'ge' THEN
      RETURN QUERY SELECT DISTINCT g.operacion_id::text, 'VENTA'::text FROM public.gestiones_entrega g
        WHERE public.gestion_ventas_coincide_v9(g.codigo_gestion, q, exacta, 'literal');
    WHEN 'linea' THEN
      RETURN QUERY
        SELECT p.operacion_id::text, 'VENTA'::text
        FROM public.operacion_producto_movil m JOIN public.operacion_productos p ON p.id=m.producto_operacion_id
        WHERE p.activo AND p.tipo_producto IN ('PORTA','LINEA_NUEVA')
          AND (public.gestion_ventas_coincide_v9(m.nim::text,q,exacta,'digitos')
            OR public.gestion_ventas_coincide_v9(m.numero_linea::text,q,exacta,'digitos'))
        UNION
        SELECT h.operacion_id::text, 'VENTA'::text FROM public.operaciones_porta h
        WHERE (public.gestion_ventas_coincide_v9(h.nim::text,q,exacta,'digitos')
            OR public.gestion_ventas_coincide_v9(h.numero_linea::text,q,exacta,'digitos'))
          AND NOT EXISTS (SELECT FROM public.operacion_productos p WHERE p.operacion_id=h.operacion_id AND p.activo);
    WHEN 'ot', 'sds' THEN
      RETURN QUERY
        SELECT p.operacion_id::text, 'VENTA'::text
        FROM public.gestion_producto_baf g JOIN public.operacion_productos p ON p.id=g.producto_operacion_id
        WHERE p.activo AND p.tipo_producto='BAF'
          AND public.gestion_ventas_coincide_v9(CASE WHEN campo='ot' THEN g.orden_trabajo ELSE g.sds END,q,exacta,'literal')
        UNION
        SELECT h.operacion_id::text, 'VENTA'::text FROM public.gestion_baf h
        WHERE public.gestion_ventas_coincide_v9(CASE WHEN campo='ot' THEN h.orden_trabajo ELSE h.sds END,q,exacta,'literal')
          AND NOT EXISTS (SELECT FROM public.operacion_productos p WHERE p.operacion_id=h.operacion_id AND p.activo);
      IF campo='sds' THEN
        RETURN QUERY
          SELECT p.operacion_id::text, 'VENTA'::text
          FROM public.gestion_producto_movil g JOIN public.operacion_productos p ON p.id=g.producto_operacion_id
          WHERE p.activo AND p.tipo_producto IN ('PORTA','LINEA_NUEVA')
            AND public.gestion_ventas_coincide_v9(g.sds,q,exacta,'literal')
          UNION
          SELECT h.operacion_id::text, 'VENTA'::text FROM public.gestion_porta h
          WHERE public.gestion_ventas_coincide_v9(h.sds,q,exacta,'literal')
            AND NOT EXISTS (SELECT FROM public.operacion_productos p WHERE p.operacion_id=h.operacion_id AND p.activo);
      END IF;
    ELSE RAISE EXCEPTION 'Campo de búsqueda inválido';
    END CASE;
  END IF;

  -- La fuente autorizada de V8 se vuelve a aplicar al construir las filas.
  IF consultas AND campo IN ('id','nombre','dni','telefono','domicilio') THEN
    RETURN QUERY SELECT c.id::text, 'CONSULTA'::text FROM public.consultas c
    WHERE CASE campo
      WHEN 'id' THEN CASE WHEN exacta THEN c.operacion_id = q ELSE strpos(upper(c.operacion_id),q)>0 END
      WHEN 'nombre' THEN public.gestion_ventas_coincide_v9(c.cliente,q,exacta,'palabras')
      WHEN 'dni' THEN public.gestion_ventas_coincide_v9(c.dni,q,exacta,'digitos')
      WHEN 'telefono' THEN public.gestion_ventas_coincide_v9(c.telefono,q,exacta,'digitos')
      WHEN 'domicilio' THEN public.gestion_ventas_coincide_v9(concat_ws(' ',c.domicilio,c.entrecalles,c.localidad),q,exacta,'palabras')
    END;
  END IF;
END;
$$;

-- Misma estrategia de versionado que V6-V8. Copiar únicamente a V9 y abortar
-- si falta un ancla. Las condiciones, el orden y el JSON proceden de la V8 instalada.
DO $migration$
DECLARE
  d text := pg_get_functiondef('public.gestion_ventas_busqueda_v8(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text,text)'::regprocedure);
  firma text := $a$p_bboo_asignado text DEFAULT ''::text)$a$;
  inicio int;
  fin int;
BEGIN
  IF strpos(d,'public.gestion_ventas_busqueda_v8(')=0 OR strpos(d,firma)=0
    OR strpos(d,'-- RUTA 1: Sin filtros.')=0 THEN
    RAISE EXCEPTION 'Firma o rutas de V8 incompatibles';
  END IF;
  d := replace(d,'public.gestion_ventas_busqueda_v8(','public.gestion_ventas_busqueda_v9(');
  d := replace(d,firma,$a$p_bboo_asignado text DEFAULT ''::text, p_campo text DEFAULT 'general', p_exacta boolean DEFAULT false)$a$);
  inicio := strpos(d,'-- RUTA 1: Sin filtros.');
  fin := strpos(d,'estados_especificos_ids AS MATERIALIZED (');
  IF fin <= inicio THEN RAISE EXCEPTION 'Fuentes de V8 incompatibles'; END IF;
  d := left(d,inicio-1) || $ruta$
    IF p_campo IS NULL OR p_campo NOT IN ('general','id','dni','nombre','telefono','linea','sds','ot','domicilio','ge')
       OR p_exacta IS NULL THEN RAISE EXCEPTION 'Modalidad de búsqueda inválida'; END IF;
    IF p_campo='general' OR v_q='' THEN
      RETURN public.gestion_ventas_busqueda_v8(p_incluir_consultas,p_registro,p_tipo,p_vendedor,
        p_responsable,p_estado,p_dni,p_telefono,p_filtros,p_pagina,p_por_pagina,p_q,p_estado_baf,
        p_estado_vendedor,p_estado_bboo,p_sds,p_orden_ultima_gestion,p_bboo_asignado);
    END IF;

    WITH candidatos AS MATERIALIZED (
      SELECT DISTINCT k.id,k.registro
      FROM public.gestion_ventas_candidatos_v9(p_campo,v_q,p_exacta,
        v_registro IN ('','VENTA'),
        p_incluir_consultas IS TRUE AND v_registro IN ('','CONSULTA') AND NOT v_estados_especificos AND v_sds='') k
    ),
    avanzados AS MATERIALIZED (
      SELECT k.id,k.registro FROM candidatos k
      WHERE NOT v_avanzados OR EXISTS (
        SELECT FROM public.gestion_ventas_avanzados_ids_v8(p_incluir_consultas,v_filtros) f
        WHERE f.id=k.id AND f.registro=k.registro
      )
    ),
    sds_ids AS MATERIALIZED (
      SELECT s.operacion_id,s.sds FROM public.gestion_ventas_sds_v1() s WHERE v_sds <> ''
    ),
    $ruta$ || substr(d,fin);
  -- Exponer también la igualdad al planificador del JOIN exterior. El número de
  -- filas de una función SETOF es una estimación y puede inducir un hash join global.
  IF strpos(d,$a$WHERE a.registro = 'VENTA'$a$)=0 THEN
    RAISE EXCEPTION 'Ancla de ventas V8 incompatible';
  END IF;
  d := replace(d,$a$WHERE a.registro = 'VENTA'$a$,
    $a$WHERE a.registro = 'VENTA'
          AND (p_campo <> 'id' OR NOT p_exacta OR o.id_operacion = upper(v_q))$a$);
  inicio := strpos(d,'coincidencias AS MATERIALIZED (');
  fin := strpos(d,'totales AS (');
  IF inicio=0 OR fin <= inicio THEN RAISE EXCEPTION 'Paginación de V8 incompatible'; END IF;
  d := left(d,inicio-1) || $union$
    coincidencias AS MATERIALIZED (
      SELECT * FROM ventas UNION ALL SELECT * FROM consultas
    ),
    $union$ || substr(d,fin);
  EXECUTE d;
END;
$migration$;

REVOKE ALL ON FUNCTION public.gestion_ventas_coincide_v9(text,text,boolean,text),
  public.gestion_ventas_candidatos_v9(text,text,boolean,boolean,boolean),
  public.gestion_ventas_busqueda_v9(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text,text,text,boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gestion_ventas_coincide_v9(text,text,boolean,text),
  public.gestion_ventas_candidatos_v9(text,text,boolean,boolean,boolean),
  public.gestion_ventas_busqueda_v9(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text,text,text,boolean)
  TO service_role;
COMMIT;
