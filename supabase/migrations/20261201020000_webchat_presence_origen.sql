begin;
alter table public.chat_presencia
  add column if not exists ultima_actividad_legacy_en timestamptz,
  add column if not exists ultima_actividad_realtime_en timestamptz;

update public.chat_presencia
set ultima_actividad_legacy_en = ultima_actividad_en
where ultima_actividad_legacy_en is null
  and ultima_actividad_realtime_en is null;

create or replace function public.chat_presencia_clasificar()
returns trigger language plpgsql set search_path = '' as $$
begin
  if TG_OP = 'INSERT' then
    if NEW.ultima_actividad_realtime_en is null then
      NEW.ultima_actividad_legacy_en := NEW.ultima_actividad_en;
    end if;
  elsif NEW.ultima_actividad_realtime_en is not distinct from OLD.ultima_actividad_realtime_en then
    NEW.ultima_actividad_legacy_en := NEW.ultima_actividad_en;
  end if;
  return NEW;
end;
$$;
drop trigger if exists chat_presencia_clasificar on public.chat_presencia;
create trigger chat_presencia_clasificar
before insert or update on public.chat_presencia
for each row execute function public.chat_presencia_clasificar();
commit;
