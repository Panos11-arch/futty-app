-- A signed-out phone stops getting the last player's pushes (decided by
-- Panos, 30 November).
--
-- Sign-out sends the push-to-start token this iPhone last registered
-- (register_live_activity_start_token, S20B) so live-activity-pushes can no
-- longer start the player's next game on a phone he has left. Only the
-- caller's own row goes: another player's token is left alone, without an
-- error, so the app can't learn whose a token is. The player who signs in
-- next registers the token again, as today.
-- No existing function or table is changed.

create function public.unregister_live_activity_start_token(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'not_signed_in';
  end if;
  delete from public.live_activity_start_tokens
  where token = p_token
    and profile_id = v_me;
end;
$$;

revoke all on function public.unregister_live_activity_start_token(text) from public, anon;
grant execute on function public.unregister_live_activity_start_token(text) to authenticated, service_role;
