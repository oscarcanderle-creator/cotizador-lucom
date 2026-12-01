begin;
drop policy if exists webchat_disponibilidad_privada_escuchar on realtime.messages;
create policy webchat_disponibilidad_privada_escuchar
on realtime.messages for select to authenticated
using (extension = 'broadcast'
  and (select realtime.topic()) = 'webchat:disponibilidad:privada:' || (select auth.uid())::text
  and public.chat_presencia_puede_leer(false));

create or replace function public.chat_disponibilidad_avisar()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_publico boolean;
  v_admin boolean;
  v_destino uuid;
  v_payload jsonb;
begin
  select (p.rol in ('SUPERVISOR','BBOO')
    or (p.rol = 'VENDEDOR' and p.puede_gestionar_ventas is true))
    , p.rol = 'ADMIN' into v_publico, v_admin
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
    if v_admin then
      for v_destino in
        select distinct otro.usuario_id
        from public.chat_participantes propio
        join public.chat_participantes otro on otro.conversacion_id = propio.conversacion_id
        join public.profiles p on p.id = otro.usuario_id
        where propio.usuario_id = new.usuario_id
          and otro.usuario_id <> new.usuario_id and p.activo is true
          and not (p.rol in ('ADMIN','SUPERVISOR','BBOO')
            or (p.rol = 'VENDEDOR' and p.puede_gestionar_ventas is true))
      loop
        perform realtime.send(v_payload, 'webchat_disponibilidad',
          'webchat:disponibilidad:privada:' || v_destino::text, true);
      end loop;
    end if;
  exception when others then
    raise warning 'WebChat disponibilidad: %', sqlerrm;
  end;
  return new;
end;
$$;

commit;
