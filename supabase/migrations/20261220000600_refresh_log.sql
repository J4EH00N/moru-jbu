create table moru.refresh_log (
  finished_at timestamptz primary key default clock_timestamp(),
  complete boolean not null,
  boards int not null,
  updated int not null,
  failures int not null
);
alter table moru.refresh_log enable row level security;
revoke all on moru.refresh_log from public, anon, authenticated;
grant select,insert,delete on moru.refresh_log to moru_app;
create policy server_access on moru.refresh_log to moru_app using(true) with check(true);
