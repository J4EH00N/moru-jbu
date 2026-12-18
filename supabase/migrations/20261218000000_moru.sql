-- Only the Node API connects to this schema. The browser uses Supabase Auth only.
create schema moru;
revoke all on schema moru from public, anon, authenticated;

create table moru.profiles (
  owner uuid primary key references auth.users(id) on delete cascade,
  major text not null default '' check (char_length(major) <= 64),
  grade text not null default '',
  student_group text not null default ''
);
create table moru.notice_versions (
  id int generated always as identity primary key,
  url text not null,
  title text not null,
  board text not null,
  posted text not null,
  digest text not null,
  observed_at timestamptz not null default now()
);
create index version_by_url on moru.notice_versions(url, id desc);
create table moru.subscriptions (
  id int generated always as identity primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  url text not null,
  title text not null,
  latest_url text not null,
  student_group text not null default '',
  watching boolean not null default true,
  deadline date,
  manual boolean not null default false,
  unique(owner, url)
);
create table moru.notifications (
  id int generated always as identity primary key,
  subscription int not null references moru.subscriptions(id) on delete cascade,
  event_key text not null,
  url text not null,
  title text not null,
  summary text not null,
  created_at timestamptz not null default now(),
  seen boolean not null default false,
  unique(subscription, event_key)
);
alter table moru.profiles enable row level security;
alter table moru.notice_versions enable row level security;
alter table moru.subscriptions enable row level security;
alter table moru.notifications enable row level security;
