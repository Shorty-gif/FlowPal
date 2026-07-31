create or replace function public.flowpal_cron_health()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'cron', (
      select jsonb_build_object(
        'status', status,
        'return_message', return_message,
        'started_at', start_time,
        'ended_at', end_time
      )
      from cron.job_run_details
      where jobid = (
        select jobid from cron.job
        where jobname = 'flowpal-reminders-every-five-minutes'
      )
      order by start_time desc
      limit 1
    ),
    'http', (
      select jsonb_build_object(
        'status_code', status_code,
        'content', content,
        'timed_out', timed_out,
        'error_msg', error_msg,
        'created_at', created
      )
      from net._http_response
      order by created desc
      limit 1
    )
  );
$$;

revoke all on function public.flowpal_cron_health() from public;
grant execute on function public.flowpal_cron_health() to service_role;
