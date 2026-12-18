-- The academic cohort is optional. Never persist full student numbers.
alter table moru.profiles add column cohort smallint
  check (cohort between 2000 and 2099);
