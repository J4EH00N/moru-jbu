alter table moru.profiles
  add column campus text not null default '' check (campus in ('', '고양창의캠퍼스', '충청국제캠퍼스')),
  add column interests text[] not null default '{}' check (
    cardinality(interests) <= 6 and interests <@ array['장학금','기숙사','수강신청','취업','비교과','졸업']
  ),
  add column history_enabled boolean not null default false;

create table moru.chat_history (
  id int generated always as identity primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  question text not null check (char_length(question) between 1 and 4096),
  answer text not null,
  created_at timestamptz not null default now()
);
create index history_by_owner on moru.chat_history (owner, id desc);
alter table moru.chat_history enable row level security;
revoke all on moru.chat_history from public, anon, authenticated;
grant select, insert, delete on moru.chat_history to moru_app;
grant usage on sequence moru.chat_history_id_seq to moru_app;
create policy server_access on moru.chat_history to moru_app using (true) with check (true);
