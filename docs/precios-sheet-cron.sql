-- Ejecutar como postgres solo después de configurar Vault, pg_cron, pg_net y Vercel.
-- El destino debe ser la URL HTTPS canónica de producción sin barra final.
begin;
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'pgl_sheet_url'
                 and decrypted_secret ~ '^https://[a-zA-Z0-9.-]+$')
    or not exists (select 1 from vault.decrypted_secrets where name = 'pgl_sheet_token'
                   and length(decrypted_secret) >= 32) then
    raise exception 'Revisar URL y token de Vault';
  end if;
end $$;

select cron.schedule('pgl-precios-hora', '0 * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='pgl_sheet_url')
           || '/api/cron/precios',
    headers := jsonb_build_object('Content-Type','application/json','Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='pgl_sheet_token')),
    body := '{}'::jsonb,
    timeout_milliseconds := 90000
  );
$job$);
commit;
