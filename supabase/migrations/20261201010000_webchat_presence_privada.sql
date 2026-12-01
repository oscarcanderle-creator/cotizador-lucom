-- Etapa 2: autorizacion de Presence por usuario, sin acceso global.
-- No modifica las tablas de chat ni activa el cliente.
begin;

create or replace function public.chat_puede_observar_presencia(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles origen
    join public.profiles destino
      on p_topic = 'webchat:presencia:' || destino.id::text
    where origen.id = (select auth.uid())
      and origen.activo is true
      and destino.activo is true
      and (
        origen.id = destino.id
        or origen.rol in ('ADMIN', 'SUPERVISOR', 'BBOO')
        or (origen.rol = 'VENDEDOR' and origen.puede_gestionar_ventas is true)
        or destino.rol in ('SUPERVISOR', 'BBOO')
        or (destino.rol = 'VENDEDOR' and destino.puede_gestionar_ventas is true)
      )
  );
$$;

revoke all on function public.chat_puede_observar_presencia(text)
  from public, anon, authenticated;
grant execute on function public.chat_puede_observar_presencia(text)
  to authenticated;

drop policy if exists webchat_presence_escuchar on realtime.messages;
create policy webchat_presence_escuchar
on realtime.messages for select to authenticated
using (
  extension = 'presence'
  and public.chat_puede_observar_presencia((select realtime.topic()))
);

drop policy if exists webchat_presence_publicar_propia on realtime.messages;
create policy webchat_presence_publicar_propia
on realtime.messages for insert to authenticated
with check (
  extension = 'presence'
  and (select realtime.topic()) =
    ('webchat:presencia:' || (select auth.uid())::text)
  and public.chat_puede_observar_presencia((select realtime.topic()))
);

commit;

-- Reversion:
-- drop policy if exists webchat_presence_publicar_propia on realtime.messages;
-- drop policy if exists webchat_presence_escuchar on realtime.messages;
-- drop function if exists public.chat_puede_observar_presencia(text);
