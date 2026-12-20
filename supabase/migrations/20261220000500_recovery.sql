-- Private, short-lived recovery copies. No auth data, chat text or feedback.
create table moru.recovery (
  snapshot_day date not null,
  owner uuid not null references auth.users(id) on delete cascade,
  profile jsonb not null,
  saved jsonb not null,
  primary key(snapshot_day,owner)
);
alter table moru.recovery enable row level security;
revoke all on moru.recovery from public, anon, authenticated, moru_app;

create function moru.snapshot_profiles() returns void
language plpgsql set search_path='' as $$
declare
  day_kst date := (now() at time zone 'Asia/Seoul')::date;
begin
  delete from moru.recovery where snapshot_day <= day_kst - 7;
  insert into moru.recovery(snapshot_day,owner,profile,saved)
    select day_kst, p.owner,
      jsonb_build_object('major',p.major,'grade',p.grade,'cohort',p.cohort,
        'campus',p.campus,'student_group',p.student_group,'interests',p.interests),
      coalesce((select jsonb_agg(to_jsonb(s)-'id'-'owner')
        from moru.subscriptions s where s.owner=p.owner),'[]'::jsonb)
    from moru.profiles p where p.policy_version is not null
    on conflict do nothing;
end;
$$;

-- Restore missing rows only. Reconfirm privacy choices before resuming storage.
create function moru.restore_missing(account_id uuid, day_kst date) returns void
language plpgsql set search_path='' as $$
declare snap moru.recovery;
begin
  select * into strict snap from moru.recovery where owner=account_id and snapshot_day=day_kst;
  insert into moru.profiles(owner,major,grade,cohort,campus,student_group,interests)
    select account_id,major,grade,cohort,campus,student_group,interests
    from jsonb_populate_record(null::moru.profiles,snap.profile)
    on conflict do nothing;
  insert into moru.subscriptions(owner,url,title,latest_url,student_group,watching,deadline,manual)
    select account_id,url,title,latest_url,student_group,watching,deadline,manual
    from jsonb_populate_recordset(null::moru.subscriptions,snap.saved)
    on conflict do nothing;
end;
$$;
revoke all on function moru.snapshot_profiles(), moru.restore_missing(uuid,date) from public, anon, authenticated, moru_app;
do $$
begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('moru-recovery','15 18 * * *','select moru.snapshot_profiles()');
  end if;
end;
$$;
