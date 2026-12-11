BEGIN;
DO $migration$
DECLARE v_def text; v_anchor text := 'AND STRPOS(f.texto, v_q) > 0';
BEGIN
 v_def := pg_get_functiondef('public.gestion_ventas_busqueda_v6(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text)'::regprocedure);
 IF (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor) <> 1 THEN
   RAISE EXCEPTION 'Ancla de busqueda inesperada';
 END IF;
 v_def := replace(v_def,'public.gestion_ventas_busqueda_v6(','public.gestion_ventas_busqueda_v7(');
 v_def := replace(v_def,v_anchor,$patch$AND STRPOS(f.texto, v_q) > 0

        UNION
        SELECT ge.operacion_id, 'VENTA'::text
        FROM public.gestiones_entrega ge
        WHERE v_q <> '' AND STRPOS(LOWER(ge.codigo_gestion), v_q) > 0

        UNION
        SELECT o.id_operacion, 'VENTA'::text
        FROM public.operaciones o
        LEFT JOIN public.clientes c ON c.id = o.cliente_id
        LEFT JOIN public.domicilios d ON d.id = o.domicilio_id
        CROSS JOIN LATERAL (
          SELECT translate(lower(concat_ws(' ', c.nombre, c.apellido,
            d.calle_nro, d.piso, d.dpto, d.entre_calles, d.barrio, d.localidad)),
            'áéíóúü','aeiouu') AS texto
        ) t
        WHERE v_q <> ''
          AND NOT EXISTS (
            SELECT 1 FROM regexp_split_to_table(translate(v_q,'áéíóúü','aeiouu'), '[[:space:]]+') AS palabra(valor)
            WHERE palabra.valor <> '' AND strpos(t.texto,palabra.valor) = 0
          )$patch$);
 EXECUTE v_def;
END;
$migration$;
REVOKE ALL ON FUNCTION public.gestion_ventas_busqueda_v7(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gestion_ventas_busqueda_v7(boolean,text,text,text,text,text,text,text,jsonb,integer,integer,text,text,text,text,text,text) TO service_role;
COMMIT;
