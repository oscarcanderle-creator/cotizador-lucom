-- Autorizar la lectura requerida al suscribirse a canales privados de Presence.
-- Conserva las restricciones comerciales y no concede permisos de publicacion.
begin;

alter policy webchat_presence_escuchar
on realtime.messages
using (
  extension in ('presence', 'broadcast')
  and public.chat_puede_observar_presencia((select realtime.topic()))
);

commit;
