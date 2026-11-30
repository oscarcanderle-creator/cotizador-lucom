-- WebChat PGL - etapa 1: avisos privados de nuevos mensajes.
-- No cambia los permisos ni las politicas de public.chat_*.
-- Ejecutar manualmente en Supabase solo tras revisar el plan de prueba.
-- Requiere que Realtime Broadcast y autorizacion de canales privados esten habilitados.
--
-- Reversion:
--   drop trigger if exists chat_mensajes_avisar_realtime on public.chat_mensajes;
--   drop function if exists public.chat_avisar_realtime();
--   drop policy if exists webchat_realtime_escuchar_propio on realtime.messages;

-- Un usuario autenticado solo puede suscribirse a su propia casilla.
-- No se concede INSERT: el navegador no puede generar notificaciones ajenas.
drop policy if exists webchat_realtime_escuchar_propio on realtime.messages;

create policy webchat_realtime_escuchar_propio
on realtime.messages
for select
to authenticated
using (
  extension = 'broadcast'
  and (select auth.uid()) is not null
  and (select realtime.topic()) =
    ('webchat:usuario:' || (select auth.uid())::text)
);

-- El mensaje se guarda como hasta ahora; el trigger envia solamente
-- un aviso sin contenido, IDs de conversacion ni datos personales.
create or replace function public.chat_avisar_realtime()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid;
begin
  for v_usuario in
    select p.usuario_id
    from public.chat_participantes p
    where p.conversacion_id = new.conversacion_id
  loop
    begin
      perform realtime.send(
        '{}'::jsonb,
        'webchat_novedad',
        'webchat:usuario:' || v_usuario::text,
        true
      );
    exception when others then
      -- Una falla de Realtime nunca debe impedir guardar un mensaje.
      raise warning 'WebChat Realtime no pudo emitir un aviso: %', sqlerrm;
    end;
  end loop;

  return new;
end;
$$;

revoke all on function public.chat_avisar_realtime()
  from public, anon, authenticated;

drop trigger if exists chat_mensajes_avisar_realtime on public.chat_mensajes;

create trigger chat_mensajes_avisar_realtime
after insert on public.chat_mensajes
for each row execute function public.chat_avisar_realtime();
