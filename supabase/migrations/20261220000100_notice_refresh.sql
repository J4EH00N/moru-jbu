-- The scheduler overwrites any expired ticket. Only the app can consume it.
create table moru.refresh_ticket (
  singleton boolean primary key default true check (singleton),
  ticket uuid not null,
  issued_at timestamptz not null default now()
);
alter table moru.refresh_ticket enable row level security;
revoke all on moru.refresh_ticket from public, anon, authenticated;
grant select, delete on moru.refresh_ticket to moru_app;
create policy server_access on moru.refresh_ticket to moru_app using (true);
