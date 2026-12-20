-- Only the server can invoke this with the verified Google session and its owner.
create function moru.delete_account(account_id uuid, login_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.users u
  using auth.sessions s
  where u.id = account_id and s.user_id = u.id and s.id = login_id
    and s.created_at >= now() - interval '10 minutes';
  return found;
end;
$$;
revoke all on function moru.delete_account(uuid, uuid) from public, anon, authenticated;
grant execute on function moru.delete_account(uuid, uuid) to moru_app;
