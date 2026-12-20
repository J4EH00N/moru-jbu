-- Existing profiles have no recorded agreement. Never backdate consent.
alter table moru.profiles add column policy_version text;
create table moru.consent_events (
  id bigint generated always as identity primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  policy_version text not null,
  history_enabled boolean not null,
  recorded_at timestamptz not null default now()
);
alter table moru.consent_events enable row level security;
revoke all on moru.consent_events from public, anon, authenticated, moru_app;
create index on moru.consent_events(owner, recorded_at);
create function moru.record_consent() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.policy_version is not null and
    (tg_op = 'INSERT' or old.policy_version is distinct from new.policy_version
      or old.history_enabled is distinct from new.history_enabled) then
    insert into moru.consent_events(owner,policy_version,history_enabled)
      values (new.owner,new.policy_version,new.history_enabled);
  end if;
  return new;
end;
$$;
revoke all on function moru.record_consent() from public, anon, authenticated;
create trigger record_consent after insert or update on moru.profiles
  for each row execute function moru.record_consent();
