do $$
declare
  latest_run record;
  latest_response record;
begin
  select status, return_message
  into latest_run
  from cron.job_run_details
  where jobid = (
    select jobid
    from cron.job
    where jobname = 'flowpal-reminders-every-five-minutes'
  )
  order by start_time desc
  limit 1;

  if latest_run is null or latest_run.status <> 'succeeded' then
    raise exception 'FlowPal cron smoke test failed: %', coalesce(latest_run.return_message, 'no cron run found');
  end if;

  select status_code, content, timed_out, error_msg
  into latest_response
  from net._http_response
  order by created desc
  limit 1;

  if latest_response is null then
    raise exception 'FlowPal cron smoke test failed: no HTTP response found';
  end if;

  if latest_response.timed_out
     or latest_response.error_msg is not null
     or latest_response.status_code <> 200
     or coalesce((latest_response.content::jsonb ->> 'ok')::boolean, false) is not true
     or coalesce((latest_response.content::jsonb ->> 'sent')::integer, -1) <> 0 then
    raise exception 'FlowPal cron smoke test failed: status %, body %, error %',
      latest_response.status_code,
      latest_response.content,
      latest_response.error_msg;
  end if;
end
$$;
