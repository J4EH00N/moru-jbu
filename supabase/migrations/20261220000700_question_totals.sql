-- Only aggregate counts. No per-request rows, account IDs, or private chat history.
create table moru.question_totals (
  topic text primary key check (char_length(topic) between 1 and 80),
  total bigint not null default 1 check (total > 0)
);
alter table moru.question_totals enable row level security;
revoke all on moru.question_totals from public, anon, authenticated;
grant select, insert (topic), update (total) on moru.question_totals to moru_app;
create policy server_access on moru.question_totals to moru_app using (true) with check (true);

-- Only the question explicitly attached to a feedback submission.
alter table moru.answer_feedback add column shared_question text
  check (shared_question is null or (rating='down' and char_length(shared_question) between 1 and 4096));

do $$
begin
  if exists (select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('moru-expire-shared-questions', '23 * * * *',
      $job$update moru.answer_feedback set shared_question=null
           where shared_question is not null and created_at <= now()-interval '30 days'$job$);
  end if;
end;
$$;
