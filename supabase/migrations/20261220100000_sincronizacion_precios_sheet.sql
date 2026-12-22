begin;
create table public.pgl_sheet_estado (
  id boolean primary key default true check (id),
  propietario uuid,
  vence timestamptz,
  pendiente boolean not null default false,
  ultima timestamptz,
  exito timestamptz,
  origen text,
  error text,
  horario timestamptz
);
insert into public.pgl_sheet_estado default values;
alter table public.pgl_sheet_estado enable row level security;
revoke all on public.pgl_sheet_estado from public, anon, authenticated, service_role;

-- Cada RPC es una transacción corta. Nunca mantener conexiones durante la llamada a Google.
create function public.pgl_sheet_iniciar(p_token uuid, p_origen text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_token is null or p_origen not in ('manual','horaria','cambio') then
    raise exception 'Solicitud inválida';
  end if;
  perform 1 from public.pgl_sheet_estado where id for update;
  update public.pgl_sheet_estado set pendiente = true,
    horario = case when p_origen = 'horaria' then now() else horario end;
  update public.pgl_sheet_estado set propietario = p_token, vence = now() + interval '5 minutes',
    pendiente = false, origen = p_origen, ultima = now()
    where vence is null or vence <= now();
  return found;
end $$;

-- Si llegó otro guardado, el propietario vuelve a leer todo antes de liberar.
create function public.pgl_sheet_finalizar(p_token uuid, p_error text, p_repetir boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare repetir boolean;
begin
  select pendiente and p_repetir and p_error is null into repetir
    from public.pgl_sheet_estado where propietario = p_token and vence > now() for update;
  if not found then raise exception 'Bloqueo vencido'; end if;
  update public.pgl_sheet_estado set
    propietario = case when repetir then p_token end,
    vence = case when repetir then now() + interval '5 minutes' end,
    pendiente = not repetir and (pendiente or p_error is not null),
    exito = case when p_error is null then now() else exito end,
    error = p_error;
  return repetir;
end $$;

create function public.pgl_sheet_consultar()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare programada boolean := false;
begin
  if to_regclass('cron.job') is not null then
    execute $job$select exists(select 1 from cron.job where jobname='pgl-precios-hora'
      and active and schedule='0 * * * *')$job$ into programada;
  end if;
  return (select (to_jsonb(e) - 'propietario' - 'id') ||
    jsonb_build_object('programada',programada,'ahora',now()) from public.pgl_sheet_estado e);
end $$;

revoke all on function public.pgl_sheet_iniciar(uuid,text), public.pgl_sheet_finalizar(uuid,text,boolean),
  public.pgl_sheet_consultar() from public, anon, authenticated;
grant execute on function public.pgl_sheet_iniciar(uuid,text), public.pgl_sheet_finalizar(uuid,text,boolean),
  public.pgl_sheet_consultar() to service_role;
commit;
