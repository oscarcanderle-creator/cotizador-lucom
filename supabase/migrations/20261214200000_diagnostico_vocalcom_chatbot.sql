begin;
alter table public.vocalcom_importaciones add column diagnostico jsonb;

create or replace function public.importar_vocalcom_chatbot(
  p_usuario uuid, p_archivo text, p_filas jsonb, p_duplicados integer, p_rechazados integer
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  auditoria vocalcom_importaciones%rowtype;
  lote jsonb;
  altas integer := 0;
  cambios integer := 0;
  cantidad integer;
  numero_lote integer := 0;
  etapa text := 'preparar';
  restriccion text;
  columna text;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('public.vocalcom_chatbot', 0)) then
    return jsonb_build_object('estado', 'ocupado');
  end if;

  insert into vocalcom_importaciones(tipo, archivo, usuario_id, leidos, duplicados, rechazados)
  values ('chatbot', p_archivo, p_usuario, jsonb_array_length(p_filas) + p_duplicados + p_rechazados,
          p_duplicados, p_rechazados)
  returning * into auditoria;

  -- El subbloque revierte todos los lotes si falla alguno y conserva la auditoría.
  begin
    for lote in
      select jsonb_agg(valor) from jsonb_array_elements(p_filas) with ordinality as f(valor, n)
      group by (n - 1) / 500 order by (n - 1) / 500
    loop
      numero_lote := numero_lote + 1;
      etapa := 'actualizar';
      update vocalcom_chatbot c set
        entidadnombre = f.entidadnombre, clicktowhatsapp = f.clicktowhatsapp,
        ventachatbot = f.ventachatbot, ventavendedores = f.ventavendedores,
        telefono_normalizado = f.telefono_normalizado,
        actualizado_en = clock_timestamp(), importacion_id = auditoria.id
      from jsonb_populate_recordset(null::vocalcom_chatbot, lote) f
      where (c.customerid, c.campania, c.telefono, c.fecha) =
            (f.customerid, f.campania, f.telefono, f.fecha)
        and (c.entidadnombre, c.clicktowhatsapp, c.ventachatbot, c.ventavendedores, c.telefono_normalizado)
        is distinct from
            (f.entidadnombre, f.clicktowhatsapp, f.ventachatbot, f.ventavendedores, f.telefono_normalizado);
      get diagnostics cantidad = row_count;
      cambios := cambios + cantidad;

      etapa := 'insertar';
      insert into vocalcom_chatbot(fecha, customerid, entidadnombre, campania, telefono,
        telefono_normalizado, clicktowhatsapp, ventachatbot, ventavendedores, importacion_id)
      select fecha, customerid, entidadnombre, campania, telefono,
        telefono_normalizado, clicktowhatsapp, ventachatbot, ventavendedores, auditoria.id
      from jsonb_populate_recordset(null::vocalcom_chatbot, lote)
      on conflict (customerid, campania, telefono, fecha) do nothing;
      get diagnostics cantidad = row_count;
      altas := altas + cantidad;
    end loop;

    etapa := 'finalizar';
    update vocalcom_importaciones set estado = 'completado', finalizado_en = clock_timestamp(),
      nuevos = altas, actualizados = cambios, sin_cambios = jsonb_array_length(p_filas) - altas - cambios
    where id = auditoria.id returning * into auditoria;
  exception when others then
    -- No guardar mensajes, valores ni contexto SQL que puedan incluir datos de clientes.
    get stacked diagnostics restriccion = constraint_name, columna = column_name;
    update vocalcom_importaciones set estado = 'error', finalizado_en = clock_timestamp(),
      diagnostico = jsonb_strip_nulls(jsonb_build_object(
        'sqlstate', sqlstate, 'etapa', etapa, 'lote', numero_lote,
        'restriccion', nullif(restriccion, ''), 'columna', nullif(columna, '')
      ))
    where id = auditoria.id returning * into auditoria;
  end;
  return to_jsonb(auditoria) - 'usuario_id' - 'diagnostico';
end;
$$;
revoke all on function public.importar_vocalcom_chatbot(uuid,text,jsonb,integer,integer) from public, anon, authenticated;
grant execute on function public.importar_vocalcom_chatbot(uuid,text,jsonb,integer,integer) to service_role;
commit;
