-- Sincroniza ventas BAF CARGADO con los registros de Reporte Fija.
CREATE OR REPLACE FUNCTION public.sincronizar_baf_desde_reporte_fija(p_registros jsonb, p_usuario_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_registro jsonb;
  v_sds text;
  v_estado_nuevo text;
  v_motivo_nuevo text;
  v_fecha_nueva date;

  v_actualizados integer := 0;
  v_sin_coincidencia integer := 0;
  v_no_cargados integer := 0;
  v_protegidos integer := 0;
  v_sin_cambios integer := 0;

  v_gestion record;
begin

  if p_registros is null
     or jsonb_typeof(p_registros) <> 'array' then
    raise exception 'Los registros de Reporte Fija deben ser un array JSON.';
  end if;

  for v_registro in
    select value
    from jsonb_array_elements(p_registros)
  loop

    v_sds := nullif(trim(v_registro->>'sds'), '');
    v_estado_nuevo :=
      nullif(upper(trim(v_registro->>'estado_agenda')), '');
    v_motivo_nuevo :=
      nullif(trim(v_registro->>'motivo_cierre'), '');
    v_fecha_nueva :=
      nullif(v_registro->>'fecha_instalacion', '')::date;

    if v_sds is null then
      continue;
    end if;

    /*
     * Puede existir más de una gestión BAF con el mismo SDS.
     * Solo se consideran las que actualmente tengan Estado BAF CARGADO.
     */
    for v_gestion in
      select
        g.id,
        g.estado_claro,
        g.motivo_cierre,
        g.fecha_cierre
      from public.gestion_producto_baf g
      join public.estados_baf e
        on e.id = g.estado_baf_id
      where trim(g.sds) = v_sds
        and upper(trim(e.codigo)) = 'CARGADO'
      -- Evaluar el estado vigente bajo bloqueo ante sincronizaciones concurrentes.
      for no key update of g
    loop

      -- Un estado terminal solo admite su mismo estado, nunca NULL.
      if upper(trim(v_gestion.estado_claro)) in ('FINALIZADA', 'CANCELADA')
         and v_estado_nuevo is distinct from upper(trim(v_gestion.estado_claro))
      then
        v_protegidos := v_protegidos + 1;
        continue;
      end if;

      /*
       * Si el SDS está presente en el reporte, sus tres campos son
       * autoritativos. Por eso NULL también reemplaza el valor anterior.
       */
      if row(
        v_gestion.estado_claro,
        v_gestion.motivo_cierre,
        v_gestion.fecha_cierre
      )
      is distinct from
      row(
        v_estado_nuevo,
        v_motivo_nuevo,
        v_fecha_nueva
      )
      then

        update public.gestion_producto_baf
        set
          estado_claro = v_estado_nuevo,
          motivo_cierre = v_motivo_nuevo,
          fecha_cierre = v_fecha_nueva,
          updated_at = now(),
          updated_by = p_usuario_id
        where id = v_gestion.id;

        v_actualizados := v_actualizados + 1;

      else

        v_sin_cambios := v_sin_cambios + 1;

      end if;

    end loop;

    /*
     * Contadores informativos.
     * No afectan la sincronización.
     */
    if not exists (
      select 1
      from public.gestion_producto_baf g
      where trim(g.sds) = v_sds
    ) then

      v_sin_coincidencia := v_sin_coincidencia + 1;

    elsif not exists (
      select 1
      from public.gestion_producto_baf g
      join public.estados_baf e
        on e.id = g.estado_baf_id
      where trim(g.sds) = v_sds
        and upper(trim(e.codigo)) = 'CARGADO'
    ) then

      v_no_cargados := v_no_cargados + 1;

    end if;

  end loop;

  return jsonb_build_object(
    'ok', true,
    'actualizados', v_actualizados,
    'sin_cambios', v_sin_cambios,
    'protegidos', v_protegidos,
    'sin_coincidencia', v_sin_coincidencia,
    'no_cargados', v_no_cargados
  );

end;
$function$;
