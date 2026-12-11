-- La Rouleta: one team per player, a public post per team (Panos, 11 December;
-- spec 13 "La Rouleta quick tournaments", "Public post per team").
--   * squad_posts.la_rouleta_team_id: a post for one La Rouleta team's
--     missing places. Every post on a La Rouleta booking must be one
--     (la_rouleta_team_post_only), however it is made (create_squad_post,
--     publish_booking, ...): a guard trigger checks each insert.
--   * create_la_rouleta_team_post(booking, team): that team's captain posts
--     its missing places, counted by the server (not the booking's 20).
--   * join_la_rouleta_player(booking, team, post): a Premium player who isn't
--     a member joins through that team's open post, up to the format size
--     (5 on a 5-a-side). Members still join as subs up to the team's roster
--     size. A player is never in two teams (already_in_la_rouleta). The post
--     joiner plays for that team in this La Rouleta only: never added to
--     team_members. Money is unchanged: la_rouleta_add_share before
--     confirmation, the replaced player's share after it.
--   * Joiners of a La Rouleta post come only through join_la_rouleta_player
--     (join_squad_post and add_house_player are refused by the joiner guard),
--     the share trigger skips them (join_la_rouleta_player made the share),
--     and leaving the post is cancelling the spot (leave_squad_post refuses).
--   * squad_post_price: a La Rouleta post's price is the team's share per
--     place (what is held, €12.00), or after confirmation the share of the
--     player being replaced; no service fee (every player is Premium).
--   * booking_post_quotes leaves La Rouleta posts out (no Booking v2 row).
--   * la_rouleta_detail: each team's missing places, its captain's name and
--     its open post; anyone can read a La Rouleta that has an open post.
--   * A team that leaves closes its open post.

-- ---- The column and its indexes --------------------------------------------------------------

alter table public.squad_posts
  add column la_rouleta_team_id uuid references public.la_rouleta_teams (id);

-- One open players post per booking side stays for every other booking; a
-- La Rouleta has one open post per team instead.
drop index public.squad_posts_one_open_players_post;
create unique index squad_posts_one_open_players_post on public.squad_posts (venue_booking_id, coalesce(side, 'a'))
  where type = 'players' and status = 'open' and venue_booking_id is not null and la_rouleta_team_id is null;
create unique index squad_posts_one_open_rouleta_post on public.squad_posts (la_rouleta_team_id)
  where status = 'open' and la_rouleta_team_id is not null;

-- ---- Missing places --------------------------------------------------------------------------

-- How many players a La Rouleta team still takes from a post. Before
-- confirmation: the format size less its players in play. After it: the
-- spots left empty since (a released or cancelled share nobody has filled),
-- and never past the format size.
create or replace function public.la_rouleta_team_missing(p_team_row_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when t.left_at is not null then 0
    when r.confirmed_at is null then greatest(r.format_players - a.active, 0)
    else least(greatest(r.format_players - a.active, 0), (
      select count(*)::integer from public.booking_payment_shares s
      where s.rouleta_team_id = t.id and s.rouleta_split_cents is not null
        and s.status not in ('pending', 'authorized', 'paid')
        and not exists (select 1 from public.booking_payment_shares x
                        where x.replaces_share_id = s.id and x.status in ('pending', 'authorized', 'paid'))))
  end
  from public.la_rouleta_teams t
  join public.la_rouleta_bookings r on r.booking_id = t.booking_id
  cross join lateral (
    select count(*)::integer as active from public.booking_payment_shares s
    where s.rouleta_team_id = t.id and s.status in ('pending', 'authorized', 'paid')) a
  where t.id = p_team_row_id;
$$;

-- What a post joiner pays: the team's share per place before confirmation
-- (as la_rouleta_add_share works it out for a player who isn't the
-- captain); after it, the share of the earliest empty spot, which he fills
-- (as join_la_rouleta_player picks it). Null when there is no such spot.
create or replace function public.la_rouleta_post_share_cents(p_team_row_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when r.confirmed_at is null then
      (select m.card_cents from public.money_share(r.team_cents, r.format_players, 'each_pays_responsible',
                                                   false, true, 'card') m)
    else (
      select s.rouleta_split_cents from public.booking_payment_shares s
      where s.rouleta_team_id = t.id and s.rouleta_split_cents is not null
        and s.status not in ('pending', 'authorized', 'paid')
        and not exists (select 1 from public.booking_payment_shares x
                        where x.replaces_share_id = s.id and x.status in ('pending', 'authorized', 'paid'))
      order by s.created_at, s.id
      limit 1)
  end
  from public.la_rouleta_teams t
  join public.la_rouleta_bookings r on r.booking_id = t.booking_id
  where t.id = p_team_row_id and t.left_at is null;
$$;

-- ---- The guards ------------------------------------------------------------------------------

-- A post on a La Rouleta is a players post for one of its teams, and a
-- team's post belongs to that team's La Rouleta.
create or replace function public.squad_posts_rouleta_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.la_rouleta_team_id is not null then
    if new.type is distinct from 'players' or new.venue_booking_id is distinct from
       (select t.booking_id from public.la_rouleta_teams t where t.id = new.la_rouleta_team_id) then
      raise exception 'la_rouleta_team_post_only';
    end if;
  elsif new.venue_booking_id is not null
        and exists (select 1 from public.venue_bookings b
                    where b.id = new.venue_booking_id and b.booking_kind = 'la_rouleta') then
    raise exception 'la_rouleta_team_post_only';
  end if;
  return new;
end;
$$;

create trigger squad_posts_rouleta_guard
  before insert or update of venue_booking_id, la_rouleta_team_id, type on public.squad_posts
  for each row execute function public.squad_posts_rouleta_guard();

-- A La Rouleta post's joiners come only through join_la_rouleta_player,
-- which names the post it is joining in futty.la_rouleta_post.
create or replace function public.squad_post_joiners_rouleta_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.squad_posts p where p.id = new.post_id and p.la_rouleta_team_id is not null)
     and current_setting('futty.la_rouleta_post', true) is distinct from new.post_id::text then
    raise exception 'use_la_rouleta_join';
  end if;
  return new;
end;
$$;

create trigger squad_post_joiners_rouleta_guard
  before insert on public.squad_post_joiners
  for each row execute function public.squad_post_joiners_rouleta_guard();

-- A team that leaves its La Rouleta closes its open post.
create or replace function public.la_rouleta_team_left_close_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.squad_posts set status = 'closed'
  where la_rouleta_team_id = new.id and status = 'open';
  return new;
end;
$$;

create trigger la_rouleta_team_left_close_post
  after update of left_at on public.la_rouleta_teams
  for each row when (old.left_at is null and new.left_at is not null)
  execute function public.la_rouleta_team_left_close_post();

-- ---- The share trigger skips La Rouleta posts ------------------------------------------------
-- Re-created from its latest definition (20261123220000_pay_b1e_publish.sql)
-- with only the La Rouleta line added.

create or replace function public.auto_add_booking_share_on_join()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_post public.squad_posts;
  v_booking public.venue_bookings;
  v_side text;
  v_room integer;
begin
  if new.profile_id is null then
    return new; -- house player — no account to attach a payment share to
  end if;

  select * into v_post from public.squad_posts where id = new.post_id;

  -- La Rouleta: join_la_rouleta_player has made the share already.
  if v_post.la_rouleta_team_id is not null then
    return new;
  end if;

  if v_post.id is not null and v_post.venue_booking_id is not null and v_post.type = 'players' then
    select * into v_booking from public.venue_bookings where id = v_post.venue_booking_id;
    if v_booking.booking_kind is null then
      perform public.add_booking_share_internal(v_post.venue_booking_id, new.profile_id);
      return new;
    end if;
    -- B1e: Booking v2.
    v_side := case when v_booking.booking_kind = 'half' then coalesce(v_post.side, 'a') end;
    v_room := coalesce((select s.players from public.booking_sides s where s.booking_id = v_booking.id and s.side = v_side),
                       v_booking.capacity)
      - (select count(*) from public.booking_payment_shares s
         where s.booking_id = v_booking.id and (v_side is null or s.side = v_side)
           and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due'));
    if v_room <= 0 then
      raise exception 'squad_full';
    end if;
    if v_side is null then
      perform public.add_booking_share_internal(v_booking.id, new.profile_id);
    else
      perform public.add_booking_side_share_internal(v_booking.id, new.profile_id, v_side);
    end if;
    if (select count(*) from public.squad_post_joiners j where j.post_id = v_post.id) >= v_post.players_needed then
      update public.squad_posts set status = 'closed' where id = v_post.id and status = 'open';
    end if;
  end if;

  return new;
end;
$$;

-- ---- One open post per side, La Rouleta posts apart ------------------------------------------
-- Re-created from its latest definition (20261130190000_pay_one_players_post.sql)
-- with only the La Rouleta line added: those posts are one per team.

create or replace function public.close_duplicate_players_posts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_closed integer;
begin
  with ranked as (
    select p.id,
           first_value(p.id) over w as keep_id,
           row_number() over w as n
    from public.squad_posts p
    where p.type = 'players' and p.status = 'open' and p.venue_booking_id is not null
      and p.la_rouleta_team_id is null
    window w as (partition by p.venue_booking_id, coalesce(p.side, 'a')
                 order by p.created_at desc nulls last, p.id desc)
  )
  update public.squad_posts p
  set status = 'closed', duplicate_of = r.keep_id
  from ranked r
  where p.id = r.id and r.n > 1;
  get diagnostics v_closed = row_count;
  return v_closed;
end;
$$;

-- ---- Leaving a La Rouleta post is cancelling the spot ----------------------------------------
-- Re-created from its latest definition with only the La Rouleta check added.

create or replace function public.leave_squad_post(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if exists (select 1 from public.squad_posts p where p.id = p_post_id and p.la_rouleta_team_id is not null) then
    raise exception 'use_cancel_spot';
  end if;

  delete from public.squad_post_joiners
  where post_id = p_post_id and profile_id = auth.uid();

  get diagnostics v_deleted = row_count;

  if v_deleted = 0 then
    raise exception 'not_joined';
  end if;
end;
$$;

-- ---- A team's post ---------------------------------------------------------------------------

-- The captain of a team in a La Rouleta posts its missing places. His open
-- post comes back if he has one. Refused when the team takes nobody more.
create or replace function public.create_la_rouleta_team_post(p_booking_id uuid, p_team_id uuid)
returns public.squad_posts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_rouleta public.la_rouleta_bookings;
  v_team_row public.la_rouleta_teams;
  v_missing integer;
  v_post public.squad_posts;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking_id;
  if v_booking.id is null or v_rouleta.booking_id is null then
    raise exception 'not_found';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if now() >= public.la_rouleta_kickoff(v_booking) then
    raise exception 'booking_started';
  end if;
  if v_rouleta.confirmed_at is null and now() >= public.la_rouleta_deadline(v_booking) then
    raise exception 'signups_closed';
  end if;
  select * into v_team_row from public.la_rouleta_teams
  where booking_id = p_booking_id and team_id = p_team_id and left_at is null;
  if v_team_row.id is null then
    raise exception 'team_not_in_la_rouleta';
  end if;
  if v_team_row.captain_id is distinct from auth.uid() then
    raise exception 'not_team_captain';
  end if;
  perform public.assert_venue_live(v_booking.venue_id);
  perform public.assert_not_demo_venue(v_booking.venue_id);

  select * into v_post from public.squad_posts where la_rouleta_team_id = v_team_row.id and status = 'open';
  if v_post.id is not null then
    return v_post;
  end if;

  v_missing := public.la_rouleta_team_missing(v_team_row.id);
  if v_missing < 1 then
    raise exception 'team_full';
  end if;

  insert into public.squad_posts
    (venue_id, scheduled_at, format, type, team_id, players_needed, posted_by, status,
     venue_booking_id, payment_mode, la_rouleta_team_id)
  values
    (v_booking.venue_id, public.la_rouleta_kickoff(v_booking), v_booking.format, 'players', p_team_id, v_missing,
     auth.uid(), 'open', p_booking_id, 'split', v_team_row.id)
  returning * into v_post;
  return v_post;
end;
$$;

-- ---- Joining a team ----------------------------------------------------------------------------
-- From 20261209120000_pay_la_rouleta.sql, with p_post_id: a member joins as
-- before (up to the roster size); a Premium player who isn't a member joins
-- through the team's open post, up to the format size.

drop function public.join_la_rouleta_player(uuid, uuid);

create function public.join_la_rouleta_player(p_booking_id uuid, p_team_id uuid, p_post_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_rouleta public.la_rouleta_bookings;
  v_team_row public.la_rouleta_teams;
  v_post public.squad_posts;
  v_member boolean;
  v_active integer;
  v_open public.booking_payment_shares;
  v_share_id uuid;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking_id;
  if v_booking.id is null or v_rouleta.booking_id is null then
    raise exception 'not_found';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if now() >= public.la_rouleta_kickoff(v_booking) then
    raise exception 'booking_started';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_premium) then
    raise exception 'premium_required';
  end if;
  if public.profile_has_debt(auth.uid()) then
    raise exception 'player_in_debt';
  end if;
  select * into v_team_row from public.la_rouleta_teams
  where booking_id = p_booking_id and team_id = p_team_id and left_at is null;
  if v_team_row.id is null then
    raise exception 'team_not_in_la_rouleta';
  end if;
  v_member := exists (select 1 from public.team_members tm where tm.team_id = p_team_id and tm.profile_id = auth.uid());
  if not v_member then
    -- Not a member: only through this team's open post.
    if p_post_id is not null then
      select * into v_post from public.squad_posts where id = p_post_id for update;
    end if;
    if v_post.id is null or v_post.la_rouleta_team_id is distinct from v_team_row.id then
      raise exception 'not_team_member';
    end if;
    if v_post.status <> 'open' then
      raise exception 'post_closed';
    end if;
  end if;
  -- One team per player: any share in this La Rouleta, in any team.
  if exists (select 1 from public.booking_payment_shares s where s.booking_id = p_booking_id and s.profile_id = auth.uid()) then
    raise exception 'already_in_la_rouleta';
  end if;

  select count(*)::integer into v_active from public.booking_payment_shares s
  where s.rouleta_team_id = v_team_row.id and s.status in ('pending', 'authorized', 'paid');
  -- A post joiner only up to the format size; subs come from the members.
  if not v_member and v_active >= v_rouleta.format_players then
    raise exception 'team_full';
  end if;

  if v_rouleta.confirmed_at is null then
    if now() >= public.la_rouleta_deadline(v_booking) then
      raise exception 'signups_closed';
    end if;
    if v_member and v_active >= (select t.roster_size from public.teams t where t.id = p_team_id) then
      raise exception 'team_full';
    end if;
    v_share_id := public.la_rouleta_add_share(p_booking_id, v_team_row.id, auth.uid(), false);
    v_result := jsonb_build_object('booking_id', p_booking_id, 'share_id', v_share_id, 'slot', v_team_row.slot);
  else
    -- After confirmation: the earliest spot of his team left empty.
    select s.* into v_open from public.booking_payment_shares s
    where s.rouleta_team_id = v_team_row.id and s.rouleta_split_cents is not null
      and s.status not in ('pending', 'authorized', 'paid')
      and not exists (select 1 from public.booking_payment_shares r
                      where r.replaces_share_id = s.id and r.status in ('pending', 'authorized', 'paid'))
    order by s.created_at, s.id
    limit 1;
    if v_open.id is null then
      raise exception 'no_free_spot';
    end if;
    insert into public.booking_payment_shares
      (booking_id, profile_id, amount_cents, pitch_cents, fee_cents, cash_cents, is_booker, status, rouleta_team_id,
       payment_method, rouleta_split_cents, replaces_share_id)
    values
      (p_booking_id, auth.uid(), v_open.rouleta_split_cents, v_open.rouleta_split_cents, 0, 0, false, 'pending',
       v_team_row.id, 'card', v_open.rouleta_split_cents, v_open.id)
    returning id into v_share_id;
    v_result := jsonb_build_object('booking_id', p_booking_id, 'share_id', v_share_id, 'slot', v_team_row.slot,
                                   'share_cents', v_open.rouleta_split_cents);
  end if;

  if v_post.id is not null then
    -- The joiner guard lets this one row in; the poster is told as usual.
    perform set_config('futty.la_rouleta_post', v_post.id::text, true);
    insert into public.squad_post_joiners (post_id, profile_id) values (v_post.id, auth.uid());
    perform set_config('futty.la_rouleta_post', '', true);
    if public.la_rouleta_team_missing(v_team_row.id) < 1
       or (select count(*) from public.squad_post_joiners j where j.post_id = v_post.id) >= v_post.players_needed then
      update public.squad_posts set status = 'closed' where id = v_post.id and status = 'open';
    end if;
  end if;
  return v_result;
end;
$$;

-- ---- The price of a post -----------------------------------------------------------------------
-- Re-created from 20261118213845_pay_squad_post_prices.sql: every other post
-- as before; a La Rouleta post at la_rouleta_post_share_cents, no fee.

create or replace function public.squad_post_price(p_post_id uuid)
returns table (share_cents integer, fee_cents integer, pitch_cents integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    case
      when b.payment_mode is not null then m.card_cents
      when b.service_fee_cents_per_player is not null
        then b.amount_cents / public.booking_total_shares_needed(b.id) + b.service_fee_cents_per_player
      -- Older bookings had the fee folded into amount_cents.
      else round(b.amount_cents::numeric / public.format_player_count(b.format))::integer
    end,
    case when b.payment_mode is not null then m.fee_cents else b.service_fee_cents_per_player end,
    -- U7: the pitch part, as the server works it out (unknown for the oldest
    -- bookings, whose fee is folded in).
    case
      when b.payment_mode is not null then m.pitch_cents
      when b.service_fee_cents_per_player is not null
        then b.amount_cents / public.booking_total_shares_needed(b.id)
    end
  from public.squad_posts p
  join public.venue_bookings b on b.id = p.venue_booking_id
  left join lateral public.money_share(
    b.amount_cents, b.capacity, coalesce(b.payment_mode, 'each_pays_own_spot'), false,
    exists (select 1 from public.profiles pr where pr.id = auth.uid() and pr.is_premium), 'card'
  ) m on b.payment_mode is not null
  where p.id = p_post_id and b.status <> 'cancelled' and b.amount_cents > 0 and p.la_rouleta_team_id is null
  union all
  select x.cents, 0, x.cents
  from public.squad_posts p
  join public.venue_bookings b on b.id = p.venue_booking_id
  cross join lateral (select public.la_rouleta_post_share_cents(p.la_rouleta_team_id) as cents) x
  where p.id = p_post_id and p.la_rouleta_team_id is not null and b.status <> 'cancelled' and x.cents is not null;
$$;

-- ---- What the La Rouleta page reads ----------------------------------------------------------
-- From 20261209120000_pay_la_rouleta.sql, with: anyone can read one with an
-- open team post; each team's captain_name, missing and open_post.

create or replace function public.la_rouleta_detail(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_rouleta public.la_rouleta_bookings;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking_id;
  if v_booking.id is null or v_rouleta.booking_id is null then
    raise exception 'not_found';
  end if;
  if not (public.can_view_booking(p_booking_id)
          or v_rouleta.is_public
          or exists (select 1 from public.la_rouleta_invites i
                     join public.team_members tm on tm.team_id = i.team_id
                     where i.booking_id = p_booking_id and tm.profile_id = auth.uid())
          or exists (select 1 from public.la_rouleta_teams t
                     join public.team_members tm on tm.team_id = t.team_id
                     where t.booking_id = p_booking_id and t.left_at is null and tm.profile_id = auth.uid())
          or exists (select 1 from public.squad_posts p
                     where p.venue_booking_id = p_booking_id and p.la_rouleta_team_id is not null
                       and p.status = 'open')) then
    raise exception 'not_found';
  end if;

  return jsonb_build_object(
    'booking_id', v_booking.id,
    'venue_id', v_booking.venue_id,
    'venue_name', (select name from public.venues where id = v_booking.venue_id),
    'day', v_booking.booking_day,
    'start_time', v_booking.start_time,
    'end_time', v_booking.end_time,
    'format', v_booking.format,
    'kickoff_at', public.la_rouleta_kickoff(v_booking),
    'signups_close_at', public.la_rouleta_deadline(v_booking),
    'status', case when v_booking.status = 'cancelled' then 'cancelled'
                   when v_rouleta.confirmed_at is not null then 'confirmed' else 'open' end,
    'confirmed', v_rouleta.confirmed_at is not null,
    'confirmed_at', v_rouleta.confirmed_at,
    'is_public', v_rouleta.is_public,
    'is_booker', v_booking.created_by = auth.uid(),
    'team_cents', v_rouleta.team_cents,
    'format_players', v_rouleta.format_players,
    'pitches', coalesce((
      select jsonb_agg(jsonb_build_object('number', n, 'pitch_id', p.id, 'name', p.name) order by n)
      from (select p.*, row_number() over (order by p.sort_order, p.name, p.id) as n
            from public.pitches p
            join public.booking_pitches bp on bp.pitch_id = p.id and bp.booking_id = v_booking.id) p), '[]'::jsonb),
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slot', t.slot, 'team_id', t.team_id, 'name', tm.name, 'captain_id', t.captain_id,
        'captain_name', (select nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), '')
                         from public.profiles pr where pr.id = t.captain_id),
        'counted', t.counted_at is not null,
        'missing', public.la_rouleta_team_missing(t.id),
        'open_post', (select jsonb_build_object(
                        'id', sp.id, 'players_needed', sp.players_needed,
                        'joined', (select count(*) from public.squad_post_joiners j where j.post_id = sp.id))
                      from public.squad_posts sp where sp.la_rouleta_team_id = t.id and sp.status = 'open'),
        'players', coalesce((
          select jsonb_agg(jsonb_build_object(
            'profile_id', s.profile_id,
            'name', nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
            'is_captain', s.profile_id = t.captain_id,
            'card_saved', s.card_saved_at is not null or s.status in ('authorized', 'paid'),
            'status', s.status,
            'share_cents', coalesce(s.rouleta_split_cents, s.pitch_cents + coalesce(s.fee_cents, 0)))
            order by s.profile_id = t.captain_id desc, s.created_at, s.id)
          from public.booking_payment_shares s
          join public.profiles pr on pr.id = s.profile_id
          where s.rouleta_team_id = t.id and s.status in ('pending', 'authorized', 'paid')), '[]'::jsonb))
        order by t.slot)
      from public.la_rouleta_teams t
      join public.teams tm on tm.id = t.team_id
      where t.booking_id = v_booking.id and t.left_at is null), '[]'::jsonb));
end;
$$;

-- ---- Booking v2 post quotes leave La Rouleta posts out --------------------------------------
-- Re-created from its latest definition (20261124133924_pay_b1d_followups.sql)
-- with only "and p.la_rouleta_team_id is null" added: a La Rouleta post is
-- priced by squad_post_price (the team's share per place), not as a
-- Booking v2 post (which gave it a row with no price).

CREATE OR REPLACE FUNCTION public.booking_post_quotes(p_post_ids uuid[])
 RETURNS TABLE(post_id uuid, kind text, side text, mine boolean, open boolean, closes_at timestamp with time zone, join_cents integer, join_pitch_cents integer, join_fee_cents integer, pay_all_cents integer, each_pays_cents integer, guarantee_cents integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_premium boolean;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if cardinality(p_post_ids) > 50 then
    raise exception 'too_many_posts';
  end if;
  v_premium := coalesce((select pr.is_premium from public.profiles pr where pr.id = auth.uid()), false);

  return query
    select
      p.id,
      p.type,
      p.side,
      -- As unpublish_post: the post's author or that side's captain.
      (p.posted_by is not distinct from auth.uid()
       or exists (select 1 from public.booking_sides s
                  where s.booking_id = b.id and s.captain_id = auth.uid() and s.side = coalesce(p.side, 'a'))),
      case
        when p.type = 'players'
          then p.status = 'open' and b.status <> 'cancelled' and now() < public.booking_kickoff_at(b.booking_day, b.start_time)
        else p.status = 'open' and public.opposition_open_error(b) is null
             and not exists (select 1 from public.booking_sides s where s.booking_id = b.id and s.side = 'b')
      end,
      case
        when p.type = 'players' then public.booking_kickoff_at(b.booking_day, b.start_time)
        else public.booking_kickoff_at(b.booking_day, b.start_time) - public.rule_gipedo_opponent_lead()
      end,
      j.card_cents,
      j.pitch_cents,
      j.fee_cents,
      o.pay_all_cents,
      o.each_pays_cents,
      o.guarantee_cents
    from public.squad_posts p
    join public.venue_bookings b on b.id = p.venue_booking_id
    left join public.booking_sides sd
      on b.booking_kind = 'half' and sd.booking_id = b.id and sd.side = coalesce(p.side, 'a')
    -- A players post: the joiner pays as his side pays.
    left join lateral (
      select
        -- B1d follow-up (b): after a late pull-out a joiner pays nothing.
        case when m.mode = 'pay_all' or b.losers_pay_pulled_out_at is not null then 0 else x.card_cents end as card_cents,
        case when m.mode = 'pay_all' or b.losers_pay_pulled_out_at is not null then 0 else x.pitch_cents end as pitch_cents,
        case when m.mode = 'pay_all' or b.losers_pay_pulled_out_at is not null then 0 else x.fee_cents end as fee_cents
      from (select coalesce(sd.payment_mode, b.payment_mode) as mode,
                   coalesce(sd.pitch_cents, b.amount_cents) as pitch,
                   coalesce(sd.players, b.capacity) as players) m
      left join lateral (
        -- B1d: on a Losers pay side paying for myself, a joiner's hold.
        select y.pitch_cents, y.fee_cents, y.card_cents
        from public.money_losers_pay_hold(b.amount_cents, b.capacity, 'each_pays_responsible', false, v_premium) y
        where b.losers_pay
        union all
        select z.pitch_cents, z.fee_cents, z.card_cents
        from public.money_share(m.pitch, m.players, m.mode, false, v_premium, 'card') z
        where not b.losers_pay
      ) x on m.mode = 'each_pays_responsible'
      where p.type = 'players' and m.mode in ('pay_all', 'each_pays_responsible')
        and (b.booking_kind = 'whole' or sd.booking_id is not null)
    ) j on true
    -- An opposition post: side B's price, as my_opposition_invites.
    left join lateral (
      select
        case when b.losers_pay
             then (select x.card_cents from public.money_losers_pay_hold(b.amount_cents, b.capacity, 'pay_all', true, v_premium) x)
             else (select x.card_cents from public.money_share(b.amount_cents / 2, b.capacity / 2, 'pay_all', true, v_premium, 'card') x)
        end as pay_all_cents,
        case when b.losers_pay
             then (select x.card_cents from public.money_losers_pay_hold(b.amount_cents, b.capacity, 'each_pays_responsible', true, v_premium) x)
             else (select x.card_cents from public.money_share(b.amount_cents / 2, b.capacity / 2, 'each_pays_responsible', true, v_premium, 'card') x)
        end as each_pays_cents,
        b.amount_cents / 2 as guarantee_cents
      where p.type = 'opposition' and b.booking_kind = 'half'
    ) o on true
    where p.id = any (coalesce(p_post_ids, '{}')) and b.booking_kind is not null and p.la_rouleta_team_id is null;
end;
$function$;


-- ---- Who may call what -----------------------------------------------------------------------

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.create_la_rouleta_team_post(uuid, uuid)',
    'public.join_la_rouleta_player(uuid, uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
  foreach v_fn in array array[
    'public.la_rouleta_team_missing(uuid)',
    'public.la_rouleta_post_share_cents(uuid)',
    'public.squad_posts_rouleta_guard()',
    'public.squad_post_joiners_rouleta_guard()',
    'public.la_rouleta_team_left_close_post()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;
