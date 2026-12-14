begin;
create function public.importar_vocalcom_comercial(
  p_tipo text, p_usuario uuid, p_archivo text, p_filas jsonb, p_duplicados integer, p_rechazados integer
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
  if p_tipo is null or p_tipo not in ('ventas', 'prospectos') then
    raise exception 'Tipo de reporte inválido';
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended('public.vocalcom_' || p_tipo, 0)) then
    return jsonb_build_object('estado', 'ocupado');
  end if;

  insert into vocalcom_importaciones(tipo, archivo, usuario_id, leidos, duplicados, rechazados)
  values (p_tipo, p_archivo, p_usuario, jsonb_array_length(p_filas) + p_duplicados + p_rechazados,
          p_duplicados, p_rechazados)
  returning * into auditoria;

  -- El subbloque revierte todos los lotes si falla alguno y conserva la auditoría.
  begin
    for lote in
      select jsonb_agg(valor) from jsonb_array_elements(p_filas) with ordinality as f(valor, n)
      group by (n - 1) / 500 order by (n - 1) / 500
    loop
      numero_lote := numero_lote + 1;
      if p_tipo = 'ventas' then
        etapa := 'actualizar';
        update vocalcom_ventas c set (
          fechaventa, indice, tiponegocio, id_estado, tipo_estado, tipificacion,
          detalle_estado, subdetalle_estado, nombre1, apellido1, tipodoc, documento, email,
          fechanac, cp, provincia1, localidad1, domicilio, numero, piso, departamento,
          empresaactual, nim, telporta, idvendedor, nombrevendedor, codigopromocion,
          codigoplan, descripcionplan, provinciaentrega, localidadentrega, entregadomicilio,
          campania1, obs, fecha_stealth, fecha_inicio_stealth, agrupamiento_stealth,
          estado_stealth, nim_normalizado, telporta_normalizado, actualizado_en,
          importacion_id
        ) = (
          f.fechaventa, f.indice, f.tiponegocio, f.id_estado, f.tipo_estado, f.tipificacion,
          f.detalle_estado, f.subdetalle_estado, f.nombre1, f.apellido1, f.tipodoc,
          f.documento, f.email, f.fechanac, f.cp, f.provincia1, f.localidad1, f.domicilio,
          f.numero, f.piso, f.departamento, f.empresaactual, f.nim, f.telporta, f.idvendedor,
          f.nombrevendedor, f.codigopromocion, f.codigoplan, f.descripcionplan,
          f.provinciaentrega, f.localidadentrega, f.entregadomicilio, f.campania1, f.obs,
          f.fecha_stealth, f.fecha_inicio_stealth, f.agrupamiento_stealth, f.estado_stealth,
          f.nim_normalizado, f.telporta_normalizado,
          clock_timestamp(), auditoria.id
        )
        from jsonb_populate_recordset(null::vocalcom_ventas, lote) f
        where c.idventa1 = f.idventa1 and (
          c.fechaventa, c.indice, c.tiponegocio, c.id_estado, c.tipo_estado, c.tipificacion,
          c.detalle_estado, c.subdetalle_estado, c.nombre1, c.apellido1, c.tipodoc,
          c.documento, c.email, c.fechanac, c.cp, c.provincia1, c.localidad1, c.domicilio,
          c.numero, c.piso, c.departamento, c.empresaactual, c.nim, c.telporta, c.idvendedor,
          c.nombrevendedor, c.codigopromocion, c.codigoplan, c.descripcionplan,
          c.provinciaentrega, c.localidadentrega, c.entregadomicilio, c.campania1, c.obs,
          c.fecha_stealth, c.fecha_inicio_stealth, c.agrupamiento_stealth, c.estado_stealth,
          c.nim_normalizado, c.telporta_normalizado
        ) is distinct from (
          f.fechaventa, f.indice, f.tiponegocio, f.id_estado, f.tipo_estado, f.tipificacion,
          f.detalle_estado, f.subdetalle_estado, f.nombre1, f.apellido1, f.tipodoc,
          f.documento, f.email, f.fechanac, f.cp, f.provincia1, f.localidad1, f.domicilio,
          f.numero, f.piso, f.departamento, f.empresaactual, f.nim, f.telporta, f.idvendedor,
          f.nombrevendedor, f.codigopromocion, f.codigoplan, f.descripcionplan,
          f.provinciaentrega, f.localidadentrega, f.entregadomicilio, f.campania1, f.obs,
          f.fecha_stealth, f.fecha_inicio_stealth, f.agrupamiento_stealth, f.estado_stealth,
          f.nim_normalizado, f.telporta_normalizado
        );
        get diagnostics cantidad = row_count;
        cambios := cambios + cantidad;

        etapa := 'insertar';
        insert into vocalcom_ventas (
          idventa1, fechaventa, indice, tiponegocio, id_estado, tipo_estado, tipificacion,
          detalle_estado, subdetalle_estado, nombre1, apellido1, tipodoc, documento, email,
          fechanac, cp, provincia1, localidad1, domicilio, numero, piso, departamento,
          empresaactual, nim, telporta, idvendedor, nombrevendedor, codigopromocion,
          codigoplan, descripcionplan, provinciaentrega, localidadentrega, entregadomicilio,
          campania1, obs, fecha_stealth, fecha_inicio_stealth, agrupamiento_stealth,
          estado_stealth, nim_normalizado, telporta_normalizado, importacion_id
        )
        select
          idventa1, fechaventa, indice, tiponegocio, id_estado, tipo_estado, tipificacion,
          detalle_estado, subdetalle_estado, nombre1, apellido1, tipodoc, documento, email,
          fechanac, cp, provincia1, localidad1, domicilio, numero, piso, departamento,
          empresaactual, nim, telporta, idvendedor, nombrevendedor, codigopromocion,
          codigoplan, descripcionplan, provinciaentrega, localidadentrega, entregadomicilio,
          campania1, obs, fecha_stealth, fecha_inicio_stealth, agrupamiento_stealth,
          estado_stealth, nim_normalizado, telporta_normalizado, auditoria.id
        from jsonb_populate_recordset(null::vocalcom_ventas, lote)
        on conflict (idventa1) do nothing;
        get diagnostics cantidad = row_count;
        altas := altas + cantidad;
      else
        etapa := 'actualizar';
        update vocalcom_prospectos c set (
          fecha_ingreso, telefonokiosco, razon_social, telefono, nombre, apellido, mail,
          dni_prospecto_customer, obs, ult_estado, ult_actualizacion, venta_realizada,
          vendedor, ult_estado_stealth, negocio_text, fecha_llamada, campania,
          tiempo_de_conversacion, agente, calificacion, telefono_normalizado,
          telefonokiosco_normalizado, actualizado_en, importacion_id
        ) = (
          f.fecha_ingreso, f.telefonokiosco, f.razon_social, f.telefono, f.nombre, f.apellido,
          f.mail, f.dni_prospecto_customer, f.obs, f.ult_estado, f.ult_actualizacion,
          f.venta_realizada, f.vendedor, f.ult_estado_stealth, f.negocio_text,
          f.fecha_llamada, f.campania, f.tiempo_de_conversacion, f.agente, f.calificacion,
          f.telefono_normalizado, f.telefonokiosco_normalizado,
          clock_timestamp(), auditoria.id
        )
        from jsonb_populate_recordset(null::vocalcom_prospectos, lote) f
        where c.indice = f.indice and (
          c.fecha_ingreso, c.telefonokiosco, c.razon_social, c.telefono, c.nombre, c.apellido,
          c.mail, c.dni_prospecto_customer, c.obs, c.ult_estado, c.ult_actualizacion,
          c.venta_realizada, c.vendedor, c.ult_estado_stealth, c.negocio_text,
          c.fecha_llamada, c.campania, c.tiempo_de_conversacion, c.agente, c.calificacion,
          c.telefono_normalizado, c.telefonokiosco_normalizado
        ) is distinct from (
          f.fecha_ingreso, f.telefonokiosco, f.razon_social, f.telefono, f.nombre, f.apellido,
          f.mail, f.dni_prospecto_customer, f.obs, f.ult_estado, f.ult_actualizacion,
          f.venta_realizada, f.vendedor, f.ult_estado_stealth, f.negocio_text,
          f.fecha_llamada, f.campania, f.tiempo_de_conversacion, f.agente, f.calificacion,
          f.telefono_normalizado, f.telefonokiosco_normalizado
        );
        get diagnostics cantidad = row_count;
        cambios := cambios + cantidad;

        etapa := 'insertar';
        insert into vocalcom_prospectos (
          fecha_ingreso, indice, telefonokiosco, razon_social, telefono, nombre, apellido,
          mail, dni_prospecto_customer, obs, ult_estado, ult_actualizacion, venta_realizada,
          vendedor, ult_estado_stealth, negocio_text, fecha_llamada, campania,
          tiempo_de_conversacion, agente, calificacion, telefono_normalizado,
          telefonokiosco_normalizado, importacion_id
        )
        select
          fecha_ingreso, indice, telefonokiosco, razon_social, telefono, nombre, apellido,
          mail, dni_prospecto_customer, obs, ult_estado, ult_actualizacion, venta_realizada,
          vendedor, ult_estado_stealth, negocio_text, fecha_llamada, campania,
          tiempo_de_conversacion, agente, calificacion, telefono_normalizado,
          telefonokiosco_normalizado, auditoria.id
        from jsonb_populate_recordset(null::vocalcom_prospectos, lote)
        on conflict (indice) do nothing;
        get diagnostics cantidad = row_count;
        altas := altas + cantidad;
      end if;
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
revoke all on function public.importar_vocalcom_comercial(text,uuid,text,jsonb,integer,integer) from public, anon, authenticated;
grant execute on function public.importar_vocalcom_comercial(text,uuid,text,jsonb,integer,integer) to service_role;
commit;
