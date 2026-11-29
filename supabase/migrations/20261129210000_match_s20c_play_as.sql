-- S20C follow-up (decided by Anghelo, 29 November): Play as without inviting
-- a team. Find me an opponent (request_opponent) needs side A's team, but the
-- app could only set it through invite_opposition while inviting a team. This
-- adds one signed-in call for side A's captain. It sets the team through the
-- existing set_booking_side_a_team (#264), which keeps its rules: a team he
-- captains, not deleted, never one invited to the booking, locked once side B
-- exists. set_booking_side_a_team stays service_role only.
--
--   * Half pitch only, before the opposition deadline (opposition_open_error).
--   * Refused while an offer is out for the booking (the search is 'offered'
--     or an offer is open): opponent_search_open. Searching or none left, it
--     is allowed: the next offer is computed from whatever side A team is set
--     then (decided by Anghelo, 29 November; for Panos to confirm).
--   * Age checks first (assert_age_ok, A1/A2), as every S20C captain call.
--   * Locks: the booking first, as every S20C function.

create function public.set_my_side_a_team(p_booking_id uuid, p_team_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_error text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  -- The booker or side A's captain, as invite_opposition (a whole pitch then
  -- gets not_half_pitch below; set_booking_side_a_team checks side A exists).
  if v_booking.created_by is distinct from auth.uid()
     and not exists (select 1 from public.booking_sides s
                     where s.booking_id = p_booking_id and s.side = 'a' and s.captain_id = auth.uid()) then
    raise exception 'not_your_booking';
  end if;
  v_error := public.opposition_open_error(v_booking);
  if v_error is not null then
    raise exception '%', v_error;
  end if;
  -- Only while an offer is out: the offer names side A's team. Searching or
  -- none left, the next offer is computed from the team set then.
  if exists (select 1 from public.opponent_requests r where r.booking_id = p_booking_id and r.status = 'offered')
     or exists (select 1 from public.opponent_offers o where o.booking_id = p_booking_id and o.status = 'open') then
    raise exception 'opponent_search_open';
  end if;
  if p_team_id is null then
    raise exception 'team_not_found';
  end if;
  perform public.set_booking_side_a_team(p_booking_id, auth.uid(), p_team_id);
  return p_team_id;
end;
$$;

revoke all on function public.set_my_side_a_team(uuid, uuid) from public, anon;
grant execute on function public.set_my_side_a_team(uuid, uuid) to authenticated, service_role;
