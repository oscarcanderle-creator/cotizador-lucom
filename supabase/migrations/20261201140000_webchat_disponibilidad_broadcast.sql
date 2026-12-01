-- WebChat: canal compartido de disponibilidad autenticada.
-- Aditivo: no altera canales ni permisos existentes.
begin;

create or replace function public.chat_presencia_puede_leer(p_global boolean)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.activo is true
      and (not p_global or p.rol in ('ADMIN','SUPERVISOR','BBOO')
        or (p.rol = 'VENDEDOR' and p.puede_gestionar_ventas is true))
  );
$$;
revoke all on function public.chat_presencia_puede_leer(boolean) from public, anon, authenticated;
grant execute on function public.chat_presencia_puede_leer(boolean) to authenticated;

drop policy if exists webchat_disponibilidad_escuchar on realtime.messages;
create policy webchat_disponibilidad_escuchar
on realtime.messages for select to authenticated
using (
  extension = 'broadcast'
  and (
    ((select realtime.topic()) = 'webchat:disponibilidad:gestores'
      and public.chat_presencia_puede_leer(false))
    or ((select realtime.topic()) = 'webchat:disponibilidad:global'
      and public.chat_presencia_puede_leer(true))
  )
);

-- Cada heartbeat renueva un vencimiento autenticado. Los clientes
-- calculan la expiracion localmente; no se requiere un cron.
-- No se concede INSERT a navegadores en estos canales.
create or replace function public.chat_disponibilidad_avisar()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_publico boolean;
  v_payload jsonb;
begin
  select (p.rol in ('SUPERVISOR','BBOO')
    or (p.rol = 'VENDEDOR' and p.puede_gestionar_ventas is true))
    into v_publico
  from public.profiles p
  where p.id = new.usuario_id and p.activo is true;
  if not found then return new; end if;
  v_payload := jsonb_build_object(
    'usuario_id', new.usuario_id,
    'vence_en', new.ultima_actividad_en + interval '60 seconds'
  );
  begin
    perform realtime.send(v_payload, 'webchat_disponibilidad',
      case when v_publico then 'webchat:disponibilidad:gestores'
      else 'webchat:disponibilidad:global' end, true);
  exception when others then
    raise warning 'WebChat disponibilidad: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.chat_disponibilidad_avisar() from public, anon, authenticated;

drop trigger if exists chat_presencia_avisar_disponibilidad on public.chat_presencia;
create trigger chat_presencia_avisar_disponibilidad
after insert or update of ultima_actividad_en on public.chat_presencia
for each row execute function public.chat_disponibilidad_avisar();

commit;
