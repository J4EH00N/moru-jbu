-- Enable the two hooks only on the hosted project. Local Mailpit tests use isolated accounts.
create or replace function public.moru_school_signup(event jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when lower(event #>> '{user,email}') ~ '^[^@[:space:]]+@jmail[.]ac[.]kr$'
    then '{}'::jsonb
    else '{"error":{"http_code":403,"message":"Use your school Google account (@jmail.ac.kr)."}}'::jsonb end;
$$;

create or replace function public.moru_school_token(event jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when
    (event->>'authentication_method' = 'oauth' or
      (event->>'authentication_method' = 'token_refresh' and
       event #> '{claims,amr}' @> '[{"method":"oauth"}]'::jsonb))
    and lower(event #>> '{claims,email}') ~ '^[^@[:space:]]+@jmail[.]ac[.]kr$'
    and exists (
      select 1 from auth.identities i
      where i.user_id = (event->>'user_id')::uuid and i.provider = 'google'
        and lower(i.email) = lower(event #>> '{claims,email}')
        and i.identity_data->>'email_verified' = 'true'
    )
    then jsonb_build_object('claims', event->'claims')
    else '{"error":{"http_code":403,"message":"Use your school Google account (@jmail.ac.kr)."}}'::jsonb end;
$$;

revoke execute on function public.moru_school_signup(jsonb), public.moru_school_token(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.moru_school_signup(jsonb), public.moru_school_token(jsonb) to supabase_auth_admin;
