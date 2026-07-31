create or replace function public.verify_flowpal_cron_secret(candidate text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from vault.decrypted_secrets
    where name = 'flowpal_cron_secret'
      and decrypted_secret = candidate
  );
$$;

revoke all on function public.verify_flowpal_cron_secret(text) from public;
grant execute on function public.verify_flowpal_cron_secret(text) to service_role;
