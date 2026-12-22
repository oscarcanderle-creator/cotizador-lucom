begin;

-- Corrección para safeupdate: limitar cada UPDATE a la fila de control.
-- CREATE OR REPLACE conserva el propietario y los permisos existentes.
-- Cada RPC es una transacción corta. Nunca mantener conexiones durante la llamada a Google.
create or replace function public.pgl_sheet_iniciar(p_token uuid, p_origen text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_token is null or p_origen not in ('manual','horaria','cambio') then
    raise exception 'Solicitud inválida';
  end if;
  perform 1 from public.pgl_sheet_estado where id = true for update;
  update public.pgl_sheet_estado set pendiente = true,
    horario = case when p_origen = 'horaria' then now() else horario end
    where id = true;
  update public.pgl_sheet_estado set propietario = p_token, vence = now() + interval '5 minutes',
    pendiente = false, origen = p_origen, ultima = now()
    where id = true and (vence is null or vence <= now());
  return found;
end $$;

-- Si llegó otro guardado, el propietario vuelve a leer todo antes de liberar.
create or replace function public.pgl_sheet_finalizar(p_token uuid, p_error text, p_repetir boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare repetir boolean;
begin
  select pendiente and p_repetir and p_error is null into repetir
    from public.pgl_sheet_estado where id = true and propietario = p_token and vence > now() for update;
  if not found then raise exception 'Bloqueo vencido'; end if;
  update public.pgl_sheet_estado set
    propietario = case when repetir then p_token end,
    vence = case when repetir then now() + interval '5 minutes' end,
    pendiente = not repetir and (pendiente or p_error is not null),
    exito = case when p_error is null then now() else exito end,
    error = p_error
    where id = true and propietario = p_token and vence > now();
  return repetir;
end $$;

commit;
