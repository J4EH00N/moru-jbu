-- Hosted moru project only. Run after deploying the server and migrations.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function moru.request_notice_refresh()
returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  ticket_id uuid := gen_random_uuid();
begin
  insert into moru.refresh_ticket (ticket) values (ticket_id)
  on conflict (singleton) do update set ticket = excluded.ticket, issued_at = now();
  return net.http_post(
    url := 'https://moru-jbu.azurewebsites.net/api/refresh',
    headers := jsonb_build_object('Content-Type','application/json','X-Moru-Ticket',ticket_id),
    body := '{}'::jsonb,
    timeout_milliseconds := 180000
  );
end;
$$;
revoke all on function moru.request_notice_refresh() from public, anon, authenticated, moru_app;

select cron.schedule('moru-notices', '7,37 * * * *', 'select moru.request_notice_refresh()');
