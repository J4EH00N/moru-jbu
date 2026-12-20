-- Use the current verified session regardless of when the user signed in.
create or replace function moru.delete_account(account_id uuid, login_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.users u
  using auth.sessions s
  where u.id = account_id and s.user_id = u.id and s.id = login_id;
  return found;
end;
$$;
