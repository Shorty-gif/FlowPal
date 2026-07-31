do $$
begin
  if not exists (select 1 from vault.secrets where name = 'flowpal_cron_secret') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'flowpal_cron_secret'
    );
  end if;

  if not exists (select 1 from vault.secrets where name = 'flowpal_project_url') then
    perform vault.create_secret(
      'https://etrnmoowtxpzrhpiurgd.supabase.co',
      'flowpal_project_url'
    );
  end if;
end
$$;

select cron.schedule(
  'flowpal-reminders-every-five-minutes',
  '*/5 * * * *',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'flowpal_project_url') || '/functions/v1/flowpal-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-flowpal-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'flowpal_cron_secret')
    ),
    body := '{}'::jsonb
  );
  $cron$
);
