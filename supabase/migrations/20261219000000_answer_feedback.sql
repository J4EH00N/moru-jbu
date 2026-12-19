-- Only explicit feedback is stored. No account, chat history or transcript references.
create table moru.answer_feedback (
  id int generated always as identity primary key,
  answer_id uuid not null unique,
  rating text not null check (rating in ('up', 'down')),
  reason text check (reason in ('schedule', 'contact', 'source', 'unclear', 'other')),
  note text not null default '' check (char_length(note) <= 200),
  topic text not null,
  source_title text,
  source_url text,
  generated boolean not null,
  status text not null default 'new' check (status in ('new', 'reviewing', 'fixed', 'dismissed')),
  decision text not null default '' check (char_length(decision) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_at timestamptz,
  check ((rating = 'up' and reason is null and note = '' and status = 'new')
      or (rating = 'down' and reason is not null)),
  check (status not in ('fixed', 'dismissed') or btrim(decision) <> '')
);

alter table moru.answer_feedback enable row level security;
revoke all on moru.answer_feedback from public, anon, authenticated;
grant select, insert, update, delete on moru.answer_feedback to moru_app;
grant usage on sequence moru.answer_feedback_id_seq to moru_app;
create policy server_access on moru.answer_feedback to moru_app using (true) with check (true);
create index feedback_pending on moru.answer_feedback (status, updated_at desc) where rating = 'down';
