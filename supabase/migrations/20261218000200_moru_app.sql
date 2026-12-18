-- Server-only connection. Set a login password outside source control on the host.
-- The API checks ownership after verifying the Supabase Auth user. The background
-- worker needs to process subscriptions across accounts, but never reads auth.users.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'moru_app') then
    create role moru_app nologin noinherit;
  end if;
end $$;

grant usage on schema moru to moru_app;
grant select, insert, update on moru.profiles to moru_app;
grant select, insert on moru.notice_versions to moru_app;
grant select, insert, update, delete on moru.subscriptions, moru.notifications to moru_app;
grant usage on sequence moru.notice_versions_id_seq, moru.subscriptions_id_seq,
  moru.notifications_id_seq to moru_app;

create policy server_access on moru.profiles to moru_app using (true) with check (true);
create policy server_access on moru.notice_versions to moru_app using (true) with check (true);
create policy server_access on moru.subscriptions to moru_app using (true) with check (true);
create policy server_access on moru.notifications to moru_app using (true) with check (true);
