-- FlowPal's low-cost reminder runner.
-- The Edge Function needs LINE_CHANNEL_ACCESS_TOKEN in Supabase secrets.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

alter table public.study_sessions
  add column if not exists status text not null default 'planned',
  add column if not exists start_reminder_sent_at timestamptz;

create index if not exists study_sessions_start_reminder_index
  on public.study_sessions (user_id, starts_at)
  where status = 'planned' and start_reminder_sent_at is null;

-- Generate these once inside Vault. Never place their values in Git.
-- select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'flowpal_cron_secret');
-- select vault.create_secret('https://YOUR_PROJECT_REF.supabase.co', 'flowpal_project_url');

-- After the Edge Function has been deployed, schedule this job. It checks every
-- five minutes; the function only sends at 07:00, 10:00, 13:00, 16:00, 19:00,
-- 22:00 in each student's own timezone, or just before a planned session.
--
-- select cron.schedule(
--   'flowpal-reminders-every-five-minutes',
--   '*/5 * * * *',
--   $$
--   select net.http_post(
--     url := (select decrypted_secret from vault.decrypted_secrets where name = 'flowpal_project_url') || '/functions/v1/flowpal-reminders',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-flowpal-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'flowpal_cron_secret')
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );
