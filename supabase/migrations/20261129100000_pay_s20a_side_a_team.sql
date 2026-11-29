-- S20A follow-up (decided by Panos, 28 November; spec 13, "Booking modes"):
-- "The booker's team (side A) is the team he captains that he picks when
-- inviting the opposition; it can't change after the opposition accepts."
--
--   * invite_opposition takes p_side_a_team_id ("Play as") and, when it
--     invites at least one team, saves it on side A's booking_sides.team_id.
--     The existing booking_match_on_side trigger carries it to the match,
--     so a game between two teams counts for the power ranking. book_slot
--     is unchanged.
--   * set_booking_side_a_team is the one place that sets side A's team, for
--     S20C's matching to reuse: a team the captain captains, not deleted,
--     never one of the teams invited to the booking, and locked once side B
--     exists. Null means "No team". Before anyone accepts, inviting again
--     with another Play as team changes it ("withdraw" isn't built).
--   * my_play_as_teams lists the teams he can play as, with the default:
--     side A's current team, then the booking's own team (Gipedo Pano), then
--     his only team.
--   * my_opposition_invites shows the invited captain side A's team as it is
--     now (read live, never saved on the invite).
--
-- invite_opposition is re-created from 20261123180000_pay_b1c_opposition.sql
-- and my_opposition_invites from 20261124110000_pay_b1d_losers_pay.sql (their
-- latest definitions), with only the changes above. Both are dropped and
-- created because their signatures change.

-- Sets side A's team on a half-pitch booking. p_captain_id is who picks it:
-- side A's captain (invite_opposition) or, later, S20C's matching.
create function public.set_booking_side_a_team(p_booking_id uuid, p_captain_id uuid, p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.venue_bookings where id = p_booking_id for update;
  if not found or not exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'a') then
    raise exception 'not_found';
  end if;
  if exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b') then
    raise exception 'side_a_team_locked';
  end if;
  if p_team_id is not null then
    if not exists (select 1 from public.teams t where t.id = p_team_id and t.deleted_at is null) then
      raise exception 'team_not_found';
    end if;
    if not public.is_team_captain(p_team_id, p_captain_id) then
      raise exception 'not_team_captain';
    end if;
    if exists (select 1 from public.booking_opposition_invites i
               where i.booking_id = p_booking_id and i.invited_team_id = p_team_id) then
      raise exception 'team_invited';
    end if;
  end if;
  update public.booking_sides set team_id = p_team_id
  where booking_id = p_booking_id and side = 'a' and team_id is distinct from p_team_id;
end;
$$;

-- Side A's captain invites friends and teams to be the opposition. Returns
-- how many new invites were sent (the booker himself, people already in the
-- booking and anyone already invited are skipped). S20A: when he invites a
-- team, p_side_a_team_id is the team he plays as (null: no team).
drop function public.invite_opposition(uuid, uuid[], uuid[]);
create function public.invite_opposition(
  p_booking_id uuid,
  p_profile_ids uuid[] default '{}',
  p_team_ids uuid[] default '{}',
  p_side_a_team_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_error text;
  v_inviter text;
  v_invite public.booking_opposition_invites;
  v_captain uuid;
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if v_booking.created_by is distinct from auth.uid()
     and not exists (select 1 from public.booking_sides s
                     where s.booking_id = p_booking_id and s.side = 'a' and s.captain_id = auth.uid()) then
    raise exception 'not_your_booking';
  end if;
  v_error := public.opposition_open_error(v_booking);
  if v_error is not null then
    raise exception '%', v_error;
  end if;
  if exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b') then
    raise exception 'opposition_found';
  end if;
  perform public.assert_venue_live(v_booking.venue_id);
  select coalesce(username, full_name, 'A player') into v_inviter from public.profiles where id = auth.uid();

  for v_invite in
    insert into public.booking_opposition_invites (booking_id, invited_profile_id, invited_by)
    select p_booking_id, p.id, auth.uid()
    from (select distinct unnest(coalesce(p_profile_ids, '{}')) as id) x
    join public.profiles p on p.id = x.id
    where p.id <> auth.uid()
      and not exists (select 1 from public.booking_payment_shares s
                      where s.booking_id = p_booking_id and s.profile_id = p.id
                        and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due'))
    on conflict (booking_id, invited_profile_id) where invited_profile_id is not null do nothing
    returning *
  loop
    perform public.send_notification(v_invite.invited_profile_id, 'opposition_invite', jsonb_build_object(
      'title', 'Play against us?',
      'body', format('%s invited you to bring a team and play against them at %s.', v_inviter, public.booking_label(v_booking)),
      'bookingId', p_booking_id, 'inviteId', v_invite.id));
    v_count := v_count + 1;
  end loop;

  for v_invite in
    insert into public.booking_opposition_invites (booking_id, invited_team_id, invited_by)
    select p_booking_id, t.id, auth.uid()
    from (select distinct unnest(coalesce(p_team_ids, '{}')) as id) x
    join public.teams t on t.id = x.id
    on conflict (booking_id, invited_team_id) where invited_team_id is not null do nothing
    returning *
  loop
    for v_captain in
      select tm.profile_id from public.team_members tm
      where tm.team_id = v_invite.invited_team_id and tm.role = 'captain' and tm.profile_id <> auth.uid()
    loop
      perform public.send_notification(v_captain, 'opposition_invite', jsonb_build_object(
        'title', 'Play against us?',
        'body', format('%s invited your team to play against them at %s.', v_inviter, public.booking_label(v_booking)),
        'bookingId', p_booking_id, 'inviteId', v_invite.id, 'teamId', v_invite.invited_team_id));
    end loop;
    v_count := v_count + 1;
  end loop;

  -- S20A: inviting a team sets the team he plays as. After the invites, so
  -- it can't be one of them; a refusal undoes the invites.
  if cardinality(coalesce(p_team_ids, '{}')) > 0 then
    perform public.set_booking_side_a_team(p_booking_id, auth.uid(), p_side_a_team_id);
  end if;
  return v_count;
end;
$$;

-- The teams side A's captain can play as: his captained teams, not deleted
-- and not invited to this booking, with the one to prefill.
create function public.my_play_as_teams(p_booking_id uuid)
returns table (team_id uuid, name text, is_default boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_current uuid;
  v_default uuid;
  v_teams uuid[];
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if auth.uid() is null
     or v_booking.id is null
     or (v_booking.created_by is distinct from auth.uid()
         and not exists (select 1 from public.booking_sides s
                         where s.booking_id = p_booking_id and s.side = 'a' and s.captain_id = auth.uid())) then
    raise exception 'not_your_booking';
  end if;
  select s.team_id into v_current from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'a';
  select array_agg(t.id) into v_teams
  from public.teams t
  where t.deleted_at is null
    and public.is_team_captain(t.id, auth.uid())
    and not exists (select 1 from public.booking_opposition_invites i
                    where i.booking_id = p_booking_id and i.invited_team_id = t.id);
  v_teams := coalesce(v_teams, '{}');
  v_default := case
    when v_current = any (v_teams) then v_current
    when v_booking.team_id = any (v_teams) then v_booking.team_id
    when cardinality(v_teams) = 1 then v_teams[1]
  end;
  return query
    select t.id, t.name, t.id = v_default
    from public.teams t
    where t.id = any (v_teams)
    order by t.name;
end;
$$;

-- As in 20261124110000_pay_b1d_losers_pay.sql, plus S20A: side A's team as
-- it is now.
drop function public.my_opposition_invites();
create function public.my_opposition_invites()
returns table (
  invite_id uuid,
  booking_id uuid,
  team_id uuid,
  venue_name text,
  booking_day date,
  start_time time,
  end_time time,
  format text,
  pitch_label text,
  side_pitch_cents integer,
  side_players integer,
  pay_all_cents integer,
  each_pays_cents integer,
  guarantee_cents integer,
  found boolean,
  losers_pay boolean,
  losers_pay_all_cents integer,
  losers_each_pays_cents integer,
  losers_spot_cents integer,
  side_a_team_id uuid,
  side_a_team_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, b.id, i.invited_team_id, v.name, b.booking_day, b.start_time, b.end_time, b.format,
         public.pitch_choice_label(array(select bp.pitch_id from public.booking_pitches bp where bp.booking_id = b.id)),
         b.amount_cents / 2, b.capacity / 2,
         (select m.card_cents from public.money_share(b.amount_cents / 2, b.capacity / 2, 'pay_all', true, me.is_premium, 'card') m),
         (select m.card_cents from public.money_share(b.amount_cents / 2, b.capacity / 2, 'each_pays_responsible', true, me.is_premium, 'card') m),
         b.amount_cents / 2,
         exists (select 1 from public.booking_sides s where s.booking_id = b.id and s.side = 'b'),
         b.losers_pay,
         (select m.card_cents from public.money_losers_pay_hold(b.amount_cents, b.capacity, 'pay_all', true, me.is_premium) m),
         (select m.card_cents from public.money_losers_pay_hold(b.amount_cents, b.capacity, 'each_pays_responsible', true, me.is_premium) m),
         (select m.card_cents from public.money_losers_pay_hold(b.amount_cents, b.capacity, 'each_pays_responsible', false, false) m),
         side_a.team_id,
         side_a.name
  from public.booking_opposition_invites i
  join public.venue_bookings b on b.id = i.booking_id
  join public.venues v on v.id = b.venue_id
  cross join (select coalesce(p.is_premium, false) as is_premium from public.profiles p where p.id = auth.uid()) me
  left join lateral (select t.id as team_id, t.name
                     from public.booking_sides s
                     join public.teams t on t.id = s.team_id and t.deleted_at is null
                     where s.booking_id = b.id and s.side = 'a') side_a on true
  where (i.invited_profile_id = auth.uid() or public.is_team_captain(i.invited_team_id, auth.uid()))
    and b.status <> 'cancelled'
    and public.booking_kickoff_at(b.booking_day, b.start_time) > now()
  order by b.booking_day, b.start_time;
$$;

revoke all on function public.set_booking_side_a_team(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.set_booking_side_a_team(uuid, uuid, uuid) to service_role;
revoke all on function public.invite_opposition(uuid, uuid[], uuid[], uuid) from public, anon;
grant execute on function public.invite_opposition(uuid, uuid[], uuid[], uuid) to authenticated, service_role;
revoke all on function public.my_play_as_teams(uuid) from public, anon;
grant execute on function public.my_play_as_teams(uuid) to authenticated, service_role;
revoke all on function public.my_opposition_invites() from public, anon;
grant execute on function public.my_opposition_invites() to authenticated, service_role;
