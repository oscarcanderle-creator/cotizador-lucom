alter table public.estados_bboo add column if not exists notificar_bboo boolean not null default false;
alter table public.notificaciones add column if not exists destinatario_cc text;
