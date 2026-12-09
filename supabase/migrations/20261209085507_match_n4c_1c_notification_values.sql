-- N4c-1c: notifications for matches and leagues in the player's language.
--
-- The N4c-1a pattern (20261208134139): each converted writer still stores
-- today's English in title and body (for app builds already on phones and
-- for WhatsApp, whose templates read them), and adds the values its words are
-- built from plus the marker "words": "values" to data. The inbox
-- (lib/notification-words.ts) and notify-send-pushes
-- (_shared/notification-text.ts) build the words in the reader's language.
--
-- Every function below is re-created from its latest definition, word for
-- word apart from the lines marked "N4c-1c". Clauses built in SQL become
-- values: match_score_line → side_a, score_a, score_b, side_b
-- (match_score_values below); match_day_word → a variant (today / tomorrow;
-- any other day has no words, so the stored English shows); match_roster_line
-- → players_clause / players_count and paid_clause / paid_count
-- (match_roster_values below). Dedupe and who is told are unchanged.

-- N4c-1c: the values of match_score_line ("Bibs 5–3 Non-bibs"): the side
-- labels as stored, and the two scores.
create function public.match_score_values(p_match_id uuid, p_a integer, p_b integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'side_a', (select label from public.match_sides where match_id = p_match_id and side = 'a'),
    'score_a', p_a,
    'score_b', p_b,
    'side_b', (select label from public.match_sides where match_id = p_match_id and side = 'b'));
$$;

-- N4c-1c: the values of match_roster_line ("6 in, 2 haven't paid."): who is
-- in, and, when the game has a booking, who hasn't paid (paid_clause
-- all_paid or unpaid; null without a booking, so the words show nothing
-- there). The same counts as match_roster_line.
create function public.match_roster_values(p_match_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_in integer;
  v_booking uuid;
  v_unpaid integer;
begin
  select count(*) into v_in from public.match_players mp
  where mp.match_id = p_match_id and mp.left_at is null and (mp.share_id is not null or mp.guest_name is not null);
  select m.booking_id into v_booking from public.matches m where m.id = p_match_id;
  if v_booking is not null then
    v_unpaid := public.booking_unpaid_count(v_booking);
  end if;
  return jsonb_build_object('players_clause', 'in', 'players_count', v_in)
    || case
         when v_unpaid is null then jsonb_build_object('paid_clause', null)
         when v_unpaid = 0 then jsonb_build_object('paid_clause', 'all_paid')
         else jsonb_build_object('paid_clause', 'unpaid', 'paid_count', v_unpaid)
       end;
end;
$$;

revoke all on function public.match_score_values(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.match_score_values(uuid, integer, integer) to service_role;
revoke all on function public.match_roster_values(uuid) from public, anon, authenticated;
grant execute on function public.match_roster_values(uuid) to service_role;

-- match_notify: from its latest definition (20261110200003_match_record_result).
-- N4c-1c: a new last parameter, p_values, added to each notice's data (the
-- variant, values and marker). Every caller passes seven arguments by
-- position, so they bind as before and get '{}' (submit_match_result,
-- respond_to_match_result, log_match_result, match_confirm_result,
-- set_match_stats, match_dispute_result; all re-created below). Dropped and
-- re-created: no overload.
drop function public.match_notify(uuid, text, text, text, text[], boolean, uuid);
create function public.match_notify(
  p_match_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_sides text[],
  p_unsided boolean,
  p_except uuid,
  p_values jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile uuid;
begin
  for v_profile in
    select mp.profile_id from public.match_players mp
    where mp.match_id = p_match_id and mp.profile_id is not null and mp.left_at is null
      and (mp.side = any (p_sides) or (p_unsided and mp.side is null))
    union
    select s.captain_profile_id from public.match_sides s
    where s.match_id = p_match_id and s.captain_profile_id is not null and s.side = any (p_sides)
  loop
    if v_profile is distinct from p_except then
      perform public.send_notification(v_profile, p_type,
        jsonb_build_object('title', p_title, 'body', p_body, 'matchId', p_match_id)
        || coalesce(p_values, '{}'::jsonb));  -- N4c-1c: the caller's values.
    end if;
  end loop;
end;
$$;

revoke all on function public.match_notify(uuid, text, text, text, text[], boolean, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.match_notify(uuid, text, text, text, text[], boolean, uuid, jsonb) to service_role;

-- submit_match_result: from its latest definition (20261110200003_match_record_result;
-- service_role only since 20261125140100).
create or replace function public.submit_match_result(p_match_id uuid, p_side_a_score integer, p_side_b_score integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_side text;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'match_not_found';
  end if;

  v_side := public.match_captain_side(p_match_id, v_uid);
  if v_side is null then
    if not exists (select 1 from public.match_players mp
                   where mp.match_id = p_match_id and mp.profile_id = v_uid and mp.left_at is null) then
      raise exception 'not_in_match';
    end if;
    raise exception 'not_captain';
  end if;

  if v_match.status not in ('scheduled', 'played') or now() < v_match.kickoff_at or now() >= v_match.result_deadline_at then
    raise exception 'result_window_closed';
  end if;
  if exists (select 1 from public.match_result_submissions where match_id = p_match_id) then
    raise exception 'result_already_submitted';
  end if;
  if p_side_a_score is null or p_side_b_score is null or p_side_a_score < 0 or p_side_b_score < 0 then
    raise exception 'invalid_score';
  end if;

  insert into public.match_result_submissions (match_id, side, side_a_score, side_b_score, submitted_by)
  values (p_match_id, v_side, p_side_a_score, p_side_b_score, v_uid);

  perform public.match_notify(p_match_id, 'match_result_submitted', 'Check the score',
    public.match_score_line(p_match_id, p_side_a_score, p_side_b_score) || '. Accept or reject it in the match.',
    array[case when v_side = 'a' then 'b' else 'a' end], v_match.kind = 'pickup', v_uid,
    -- N4c-1c: the variant and values the words are built from.
    jsonb_build_object('words', 'values', 'variant', 'check')
      || public.match_score_values(p_match_id, p_side_a_score, p_side_b_score));
end;
$$;

-- respond_to_match_result: from its latest definition (20261110200003_match_record_result;
-- service_role only since 20261125140100).
create or replace function public.respond_to_match_result(p_match_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_submission public.match_result_submissions;
  v_captain_side text;
  v_player public.match_players;
  v_other text;
  v_allowed boolean;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'match_not_found';
  end if;

  v_captain_side := public.match_captain_side(p_match_id, v_uid);
  select * into v_player from public.match_players mp
  where mp.match_id = p_match_id and mp.profile_id = v_uid and mp.left_at is null;
  if v_captain_side is null and v_player.id is null then
    raise exception 'not_in_match';
  end if;

  select * into v_submission from public.match_result_submissions where match_id = p_match_id for update;
  if not found then
    raise exception 'no_result_submitted';
  end if;

  -- Named game: the other side's captain. Pickup: any player on the other
  -- side; a player with no side can't answer (decisions 3 and 1a.5).
  v_other := case when v_submission.side = 'a' then 'b' else 'a' end;
  v_allowed := case
    when v_match.kind = 'named' then v_captain_side = v_other
    else v_player.side = v_other
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'not_allowed';
  end if;
  if v_submission.response is not null then
    raise exception 'already_answered';
  end if;
  if v_match.status not in ('scheduled', 'played') or now() >= v_match.result_deadline_at then
    raise exception 'result_window_closed';
  end if;
  if p_accept is null then
    raise exception 'invalid_answer';
  end if;

  update public.match_result_submissions
  set response = case when p_accept then 'accepted' else 'rejected' end,
      responded_by = v_uid,
      responded_at = now()
  where id = v_submission.id;

  if p_accept then
    update public.matches
    set status = 'confirmed', side_a_score = v_submission.side_a_score, side_b_score = v_submission.side_b_score,
        confirmed_via = 'agreed', confirmed_at = now()
    where id = p_match_id;
    perform public.match_notify(p_match_id, 'match_result_confirmed', 'Result confirmed',
      public.match_score_line(p_match_id, v_submission.side_a_score, v_submission.side_b_score),
      array['a', 'b'], true, v_uid,
      -- N4c-1c: the values the words are built from.
      jsonb_build_object('words', 'values')
        || public.match_score_values(p_match_id, v_submission.side_a_score, v_submission.side_b_score));
  else
    update public.matches set status = 'disputed' where id = p_match_id;
    perform public.match_notify(p_match_id, 'match_result_disputed', 'Result disputed',
      public.match_score_line(p_match_id, v_submission.side_a_score, v_submission.side_b_score)
        || ' was rejected. The match won''t count.',
      array['a', 'b'], true, v_uid,
      -- N4c-1c: the variant and values the words are built from.
      jsonb_build_object('words', 'values', 'variant', 'rejected')
        || public.match_score_values(p_match_id, v_submission.side_a_score, v_submission.side_b_score));
  end if;
end;
$$;

-- log_match_result: from its latest definition (20261202221000_match_no_score_without_opponent).
create or replace function public.log_match_result(p_match_id uuid, p_side_a_score integer, p_side_b_score integer,
                                        p_stats jsonb, p_side_a_pens integer default null,
                                        p_side_b_pens integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_sides text[];
  v_side text;
  v_other text;
  v_mine public.match_score_entries;
  v_theirs public.match_score_entries;
  v_own_score integer;
  v_own_changed boolean;
  v_numbers_changed boolean;
  v_max integer := (public.app_rules_now()).match_score_tries;
  v_knockout boolean;
  s text;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'match_not_found';
  end if;
  v_sides := public.match_side_writer(p_match_id, v_uid);
  if v_sides is null then
    if public.match_is_member(p_match_id, v_uid) then
      raise exception 'not_captain';
    end if;
    raise exception 'not_in_match';
  end if;
  if v_match.status not in ('scheduled', 'played') or now() >= v_match.result_deadline_at then
    raise exception 'result_window_closed';
  end if;
  -- Change: logging opens at the end of the match, not at kickoff.
  if now() < v_match.ends_at then
    raise exception 'too_early';
  end if;
  -- Change: no score for a game with nobody to play against.
  if not coalesce(public.match_has_opponent(p_match_id), false) then
    raise exception 'no_opponent';
  end if;
  v_knockout := exists (select 1 from public.tournament_fixtures f
                        where f.id = v_match.tournament_fixture_id and f.stage <> 'group');
  perform public.tournament_check_result(v_knockout, p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens);
  if p_stats is null or jsonb_typeof(p_stats) <> 'object' then
    raise exception 'invalid_stats';
  end if;
  -- Stats for a side he doesn't write: those players aren't his.
  for s in select k from jsonb_object_keys(p_stats) k loop
    if s not in ('a', 'b') then
      raise exception 'invalid_stats';
    end if;
    if not s = any (v_sides) then
      raise exception 'not_your_player';
    end if;
  end loop;

  -- One captain writes both sides: his score is the result.
  if cardinality(v_sides) = 2 then
    if not (p_stats ? 'a' and p_stats ? 'b') then
      raise exception 'stats_required';
    end if;
    perform public.match_write_side_stats(p_match_id, 'a', p_stats -> 'a', p_side_a_score, v_uid);
    perform public.match_write_side_stats(p_match_id, 'b', p_stats -> 'b', p_side_b_score, v_uid);
    perform public.match_write_side_attendance(p_match_id, 'a', p_stats -> 'a', v_uid);
    perform public.match_write_side_attendance(p_match_id, 'b', p_stats -> 'b', v_uid);
    insert into public.match_score_entries (match_id, side, entered_by, side_a_score, side_b_score, side_a_pens, side_b_pens)
    values (p_match_id, 'a', v_uid, p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens)
    on conflict (match_id, side) do update
    set entered_by = excluded.entered_by, side_a_score = excluded.side_a_score, side_b_score = excluded.side_b_score,
        side_a_pens = excluded.side_a_pens, side_b_pens = excluded.side_b_pens, entered_at = now();
    insert into public.match_result_submissions (match_id, side, side_a_score, side_b_score, submitted_by)
    values (p_match_id, 'a', p_side_a_score, p_side_b_score, v_uid)
    on conflict (match_id) do nothing;
    update public.matches set score_tries = score_tries + 1 where id = p_match_id;
    perform public.match_confirm_result(p_match_id, p_side_a_score, p_side_b_score, 'agreed', now(), v_uid);
    -- The players who played check it for levels (decision 1l item 11).
    perform public.match_open_score_check(p_match_id);
    return jsonb_build_object('status', 'confirmed', 'tries', v_match.score_tries + 1, 'maxTries', v_max);
  end if;

  -- Two captains: each logs both scores and his own side's stats.
  v_side := v_sides[1];
  v_other := case v_side when 'a' then 'b' else 'a' end;
  v_own_score := case v_side when 'a' then p_side_a_score else p_side_b_score end;
  select * into v_mine from public.match_score_entries where match_id = p_match_id and side = v_side;
  v_own_changed := v_mine.match_id is null
                   or v_own_score <> case v_side when 'a' then v_mine.side_a_score else v_mine.side_b_score end;
  v_numbers_changed := v_mine.match_id is null
                       or (v_mine.side_a_score, v_mine.side_b_score, v_mine.side_a_pens, v_mine.side_b_pens)
                          is distinct from (p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens);

  if p_stats ? v_side then
    perform public.match_write_side_stats(p_match_id, v_side, p_stats -> v_side, v_own_score, v_uid);
    perform public.match_write_side_attendance(p_match_id, v_side, p_stats -> v_side, v_uid);
  elsif v_own_changed or public.match_side_goal_count(p_match_id, v_side) <> v_own_score then
    raise exception 'stats_required';
  end if;

  insert into public.match_score_entries (match_id, side, entered_by, side_a_score, side_b_score, side_a_pens, side_b_pens)
  values (p_match_id, v_side, v_uid, p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens)
  on conflict (match_id, side) do update
  set entered_by = excluded.entered_by, side_a_score = excluded.side_a_score, side_b_score = excluded.side_b_score,
      side_a_pens = excluded.side_a_pens, side_b_pens = excluded.side_b_pens, entered_at = now();
  insert into public.match_result_submissions (match_id, side, side_a_score, side_b_score, submitted_by)
  values (p_match_id, v_side, p_side_a_score, p_side_b_score, v_uid)
  on conflict (match_id) do nothing;

  select * into v_theirs from public.match_score_entries where match_id = p_match_id and side = v_other;
  if v_theirs.match_id is null then
    -- The other captain logs his.
    if v_mine.match_id is null then
      perform public.match_notify(p_match_id, 'match_result_submitted', 'Log the score',
        'The other captain logged the score. Add yours.', array[v_other], false, v_uid,
        -- N4c-1c: the variant the words are built from.
        jsonb_build_object('words', 'values', 'variant', 'log'));
    end if;
    return jsonb_build_object('status', 'waiting', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;
  if not v_numbers_changed then
    -- Only his stats changed: no new try.
    return jsonb_build_object('status', 'mismatch', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;

  update public.matches set score_tries = score_tries + 1 where id = p_match_id
  returning * into v_match;
  if (v_theirs.side_a_score, v_theirs.side_b_score, v_theirs.side_a_pens, v_theirs.side_b_pens)
     is not distinct from (p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens) then
    perform public.match_confirm_result(p_match_id, p_side_a_score, p_side_b_score, 'agreed', now(), v_uid);
    return jsonb_build_object('status', 'confirmed', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;
  if v_match.score_tries >= v_max then
    perform public.match_dispute_result(p_match_id, now());
    return jsonb_build_object('status', 'disputed', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;
  perform public.send_notification(c.captain, 'match_score_mismatch', jsonb_build_object(
    'title', 'Scores don''t match',
    'body', format('Check the score with the other captain. %s of %s tries left.', v_max - v_match.score_tries, v_max),
    'matchId', p_match_id,
    -- N4c-1c: the values the words are built from.
    'words', 'values', 'tries_left', v_max - v_match.score_tries, 'max_tries', v_max))
  from (select distinct coalesce(e.entered_by, ms.captain_profile_id) as captain
        from public.match_sides ms
        left join public.match_score_entries e on e.match_id = ms.match_id and e.side = ms.side
        where ms.match_id = p_match_id) c
  where c.captain is not null;
  return jsonb_build_object('status', 'mismatch', 'tries', v_match.score_tries, 'maxTries', v_max);
end;
$$;

-- match_confirm_result: from its latest definition (20261127130200_match_s10a_tournament_play).
create or replace function public.match_confirm_result(p_match_id uuid, p_a integer, p_b integer, p_via text,
                                                       p_at timestamptz, p_by uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pa integer;
  v_pb integer;
begin
  if p_a = p_b then
    select e.side_a_pens, e.side_b_pens into v_pa, v_pb
    from public.match_score_entries e
    where e.match_id = p_match_id and e.side_a_score = p_a and e.side_b_score = p_b
    order by e.entered_at limit 1;
  end if;
  update public.matches
  set status = 'confirmed', side_a_score = p_a, side_b_score = p_b, confirmed_via = p_via, confirmed_at = p_at,
      side_a_pens = v_pa, side_b_pens = v_pb
  where id = p_match_id;
  update public.match_result_submissions
  set response = 'accepted', responded_by = coalesce(responded_by, p_by), responded_at = coalesce(responded_at, p_at)
  where match_id = p_match_id and response is null;
  perform public.match_notify(p_match_id, 'match_result_confirmed', 'Result confirmed',
    public.match_score_line(p_match_id, p_a, p_b), array['a', 'b'], true, p_by,
    -- N4c-1c: the values the words are built from.
    jsonb_build_object('words', 'values') || public.match_score_values(p_match_id, p_a, p_b));
  perform public.match_compute_ratings(p_match_id, p_at);
end;
$$;

-- set_match_stats: from its latest definition (20261125140100_match_s13b_logging).
create or replace function public.set_match_stats(p_match_id uuid, p_stats jsonb,
                                                  p_side_a_score integer default null,
                                                  p_side_b_score integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_sides text[];
  v_score_changed boolean := false;
  s text;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'match_not_found';
  end if;
  v_sides := public.match_side_writer(p_match_id, v_uid);
  if v_sides is null then
    if public.match_is_member(p_match_id, v_uid) then
      raise exception 'not_captain';
    end if;
    raise exception 'not_in_match';
  end if;
  if v_match.status <> 'confirmed' or v_match.forfeit_side is not null then
    raise exception 'match_not_confirmed';
  end if;
  if now() >= v_match.confirmed_at + interval '24 hours' then
    raise exception 'scorers_window_closed';
  end if;
  if p_stats is null or jsonb_typeof(p_stats) <> 'object' or p_stats = '{}'::jsonb then
    raise exception 'invalid_stats';
  end if;

  if p_side_a_score is not null or p_side_b_score is not null then
    if p_side_a_score is null or p_side_b_score is null or p_side_a_score < 0 or p_side_b_score < 0 then
      raise exception 'invalid_score';
    end if;
    v_score_changed := (p_side_a_score, p_side_b_score) <> (v_match.side_a_score, v_match.side_b_score);
  end if;
  if v_score_changed then
    if cardinality(v_sides) < 2
       or public.match_score_check_state(v_match) = 'accepted'
       or exists (select 1 from public.venue_bookings b where b.id = v_match.booking_id and b.losers_pay) then
      raise exception 'score_locked';
    end if;
    if (p_side_a_score <> v_match.side_a_score and not p_stats ? 'a')
       or (p_side_b_score <> v_match.side_b_score and not p_stats ? 'b') then
      raise exception 'stats_required';
    end if;
    update public.matches set side_a_score = p_side_a_score, side_b_score = p_side_b_score
    where id = p_match_id
    returning * into v_match;
    update public.match_score_entries set side_a_score = p_side_a_score, side_b_score = p_side_b_score
    where match_id = p_match_id and side = 'a';
  end if;

  for s in select k from jsonb_object_keys(p_stats) k loop
    if s not in ('a', 'b') then
      raise exception 'invalid_stats';
    end if;
    if not s = any (v_sides) then
      raise exception 'not_your_player';
    end if;
    perform public.match_write_side_stats(p_match_id, s, p_stats -> s,
      case s when 'a' then v_match.side_a_score else v_match.side_b_score end, v_uid);
    perform public.match_write_side_attendance(p_match_id, s, p_stats -> s, v_uid);
  end loop;
  perform public.match_compute_ratings(p_match_id);

  if v_score_changed then
    perform public.match_notify(p_match_id, 'match_result_confirmed', 'Score corrected',
      public.match_score_line(p_match_id, p_side_a_score, p_side_b_score), array['a', 'b'], true, v_uid,
      -- N4c-1c: a score correction is its own variant; the values the words are built from.
      jsonb_build_object('words', 'values', 'variant', 'corrected')
        || public.match_score_values(p_match_id, p_side_a_score, p_side_b_score));
    perform public.match_open_score_check(p_match_id);
  end if;
end;
$$;

-- match_dispute_result: from its latest definition (20261125140100_match_s13b_logging).
create or replace function public.match_dispute_result(p_match_id uuid, p_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.matches set status = 'disputed' where id = p_match_id;
  update public.match_result_submissions
  set response = 'rejected', responded_at = coalesce(responded_at, p_at)
  where match_id = p_match_id and response is null;
  perform public.match_notify(p_match_id, 'match_result_disputed', 'Result disputed',
    'The captains'' scores didn''t match. The match won''t count.', array['a', 'b'], true, null,
    -- N4c-1c: the variant the words are built from.
    jsonb_build_object('words', 'values', 'variant', 'no_match'));
end;
$$;

-- match_open_score_check: from its latest definition (20261125140100_match_s13b_logging).
create or replace function public.match_open_score_check(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_to uuid[];
begin
  select * into v_match from public.matches where id = p_match_id;
  select array_agg(c) into v_to from public.match_score_checkers(p_match_id) c;
  if not v_match.is_competitive or v_to is null then
    update public.matches
    set score_check = null, score_check_since = null, score_check_by = null, score_check_at = null
    where id = p_match_id;
    return;
  end if;
  update public.matches
  set score_check = 'pending', score_check_since = now(), score_check_by = null, score_check_at = null
  where id = p_match_id;
  perform public.send_notification(c, 'match_score_check', jsonb_build_object(
    'title', 'Check the score',
    'body', public.match_score_line(p_match_id, v_match.side_a_score, v_match.side_b_score) || '. Accept or reject it.',
    'matchId', p_match_id)
    -- N4c-1c: the values the words are built from.
    || jsonb_build_object('words', 'values')
    || public.match_score_values(p_match_id, v_match.side_a_score, v_match.side_b_score))
  from unnest(v_to) c;
end;
$$;

-- match_motm_notify: from its latest definition (20261112154119_match_goals_motm).
create or replace function public.match_motm_notify(p_match_id uuid, p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_closes timestamptz;
  v_body text;
  v_profile uuid;
begin
  select * into v_match from public.matches where id = p_match_id;
  if not found or v_match.status <> 'confirmed' or v_match.forfeit_side is not null then
    return;
  end if;
  v_closes := v_match.confirmed_at + interval '24 hours';
  if now() >= v_closes then
    return;
  end if;
  v_body := format('%s. Who was man of the match? Voting closes %s at %s.',
                   public.match_score_line(p_match_id, v_match.side_a_score, v_match.side_b_score),
                   public.match_day_word(v_closes, now()),
                   to_char(v_closes at time zone 'Asia/Nicosia', 'HH24:MI'));
  for v_profile in
    select mp.profile_id from public.match_players mp
    join public.match_attendance a on a.match_id = mp.match_id and a.profile_id = mp.profile_id
    where mp.match_id = p_match_id and mp.left_at is null
      and (p_profile_id is null or mp.profile_id = p_profile_id)
  loop
    perform public.match_notify_once(p_match_id, v_profile, 'motm_vote_open',
      jsonb_build_object('title', 'Man of the match', 'body', v_body, 'matchId', p_match_id)
      -- N4c-1c: the day word is the variant (today or tomorrow: voting closes
      -- within 24 hours; any other day has no words, so the stored English
      -- shows); the values the words are built from.
      || jsonb_build_object('words', 'values', 'variant', public.match_day_word(v_closes, now()),
                            'time', to_char(v_closes at time zone 'Asia/Nicosia', 'HH24:MI'))
      || public.match_score_values(p_match_id, v_match.side_a_score, v_match.side_b_score));
  end loop;
end;
$$;

-- notify_followed_team_result: from its latest definition (20261112000801_match_followed_teams).
create or replace function public.notify_followed_team_result()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.match_sides;
  v_b public.match_sides;
  v_body text;
  v_row record;
begin
  select * into v_a from public.match_sides where match_id = new.id and side = 'a';
  select * into v_b from public.match_sides where match_id = new.id and side = 'b';
  if new.forfeit_side is not null then
    v_body := format('Result: %s v %s · Forfeit, %s %s', v_a.label, v_b.label,
                     case new.forfeit_side when 'a' then v_a.label else v_b.label end,
                     case new.forfeit_reason when 'pulled_out' then 'pulled out' else 'didn''t show' end);
  else
    v_body := 'Result: ' || public.match_score_line(new.id, new.side_a_score, new.side_b_score);
  end if;

  for v_row in
    select distinct on (f.follower_id) f.follower_id, s.team_id, s.label
    from public.match_sides s
    join public.user_follows f on f.target_type = 'team' and f.target_id = s.team_id
    where s.match_id = new.id and s.team_id is not null
      and not public.match_is_member(new.id, f.follower_id)
    order by f.follower_id, s.side
  loop
    perform public.match_notify_once(new.id, v_row.follower_id, 'followed_team_result', jsonb_build_object(
      'title', v_row.label, 'body', v_body, 'matchId', new.id, 'teamId', v_row.team_id)
      -- N4c-1c: the variant (a score or the forfeit's reason) and the values the words are built from.
      || jsonb_build_object('words', 'values', 'team', v_row.label,
           'variant', case when new.forfeit_side is null then 'score'
                           when new.forfeit_reason = 'pulled_out' then 'forfeit_pulled_out'
                           else 'forfeit_no_show' end)
      || public.match_score_values(new.id, new.side_a_score, new.side_b_score)
      || case when new.forfeit_side is null then '{}'::jsonb
              else jsonb_build_object('forfeit_team', case new.forfeit_side when 'a' then v_a.label else v_b.label end)
         end);
  end loop;
  return null;
end;
$$;

-- notify_followed_team_opponent_wanted: from its latest definition (20261112000801_match_followed_teams).
create or replace function public.notify_followed_team_opponent_wanted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team text;
  v_follower uuid;
begin
  select name into v_team from public.teams where id = new.team_id;
  for v_follower in
    select distinct f.follower_id from public.user_follows f
    where f.target_type = 'team' and f.target_id = new.team_id
      and f.follower_id is distinct from new.posted_by
  loop
    perform public.send_notification(v_follower, 'followed_team_opponent_wanted', jsonb_build_object(
      'title', v_team,
      'body', v_team || ' want an opponent'
              || coalesce(' on ' || to_char(new.scheduled_at at time zone 'Asia/Nicosia', 'FMDay'), '') || '.',
      'postId', new.id, 'teamId', new.team_id,
      -- N4c-1c: the values the words are built from. The day (Cyprus time) as
      -- its weekday code; a post with no kickoff is its own variant.
      'words', 'values', 'team', v_team)
      || case when new.scheduled_at is null then jsonb_build_object('variant', 'no_day')
              else jsonb_build_object('on_weekday_code',
                     lower(to_char(new.scheduled_at at time zone 'Asia/Nicosia', 'FMDay')))
         end);
  end loop;
  return null;
end;
$$;

-- match_reminders_tick: from its latest definition (20261205103138_match_game_feedback).
create or replace function public.match_reminders_tick(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_24h integer := 0;
  v_2h integer := 0;
  v_followed integer := 0;
  v_after integer := 0;
  v_feedback integer := 0;
  v_time text;
  v_day text;
begin
  -- 24 hours before.
  for v_row in
    select m.id, m.booking_id, m.kickoff_at, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled'
      and mp.profile_id is not null and mp.left_at is null
      and m.kickoff_at - interval '24 hours' <= p_now and p_now < m.kickoff_at - interval '2 hours'
      and m.created_at <= m.kickoff_at - interval '24 hours'
    order by m.kickoff_at, m.id, mp.profile_id
  loop
    v_day := public.match_day_word(v_row.kickoff_at, p_now);
    v_time := to_char(v_row.kickoff_at at time zone 'Asia/Nicosia', 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_reminder_24h', jsonb_build_object(
         'title', 'Game ' || v_day,
         'body', case when v_row.venue_name is null then initcap(left(v_day, 1)) || substr(v_day, 2)
                      else v_row.venue_name || ', ' || v_day end
                 || ' at ' || v_time || '. ' || public.match_roster_line(v_row.id),
         'matchId', v_row.id, 'bookingId', v_row.booking_id,
         -- N4c-1c: the day word (today or tomorrow in this window; any other
         -- day has no words, so the stored English shows) and a game with no
         -- venue make the variant; the values the words are built from.
         'words', 'values', 'variant', v_day || case when v_row.venue_name is null then '_no_venue' else '' end,
         'venue', v_row.venue_name, 'time', v_time)
         || public.match_roster_values(v_row.id)) then
      v_24h := v_24h + 1;
    end if;
  end loop;

  -- 2 hours before.
  for v_row in
    select m.id, m.booking_id, m.kickoff_at, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled'
      and mp.profile_id is not null and mp.left_at is null
      and m.kickoff_at - interval '2 hours' <= p_now and p_now < m.kickoff_at
      and m.created_at <= m.kickoff_at - interval '2 hours'
    order by m.kickoff_at, m.id, mp.profile_id
  loop
    v_time := to_char(v_row.kickoff_at at time zone 'Asia/Nicosia', 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_reminder_2h', jsonb_build_object(
         'title', 'Kick-off in 2 hours',
         'body', coalesce(v_row.venue_name || ' at ', 'At ') || v_time || '. ' || public.match_roster_line(v_row.id),
         'matchId', v_row.id, 'bookingId', v_row.booking_id,
         -- N4c-1c: a game with no venue is its own variant; the values the words are built from.
         'words', 'values', 'venue', v_row.venue_name, 'time', v_time)
         || case when v_row.venue_name is null then jsonb_build_object('variant', 'no_venue') else '{}'::jsonb end
         || public.match_roster_values(v_row.id)) then
      v_2h := v_2h + 1;
    end if;
  end loop;

  -- "X play Y tonight": followers of a named team who aren't in the match,
  -- once each (a follower of both teams hears about side a).
  for v_row in
    select distinct on (m.id, f.follower_id)
           m.id, m.kickoff_at, f.follower_id, s.team_id, s.label, o.label as opponent_label, v.name as venue_name
    from public.matches m
    join public.match_sides s on s.match_id = m.id and s.team_id is not null
    join public.match_sides o on o.match_id = m.id and o.side <> s.side
    join public.user_follows f on f.target_type = 'team' and f.target_id = s.team_id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled' and m.kind = 'named'
      and m.kickoff_at - interval '2 hours' <= p_now and p_now < m.kickoff_at
      and m.created_at <= m.kickoff_at - interval '2 hours'
      and not public.match_is_member(m.id, f.follower_id)
    order by m.id, f.follower_id, s.side
  loop
    v_time := to_char(v_row.kickoff_at at time zone 'Asia/Nicosia', 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.follower_id, 'followed_team_match', jsonb_build_object(
         'title', v_row.label,
         'body', format('%s play %s %s at %s%s.', v_row.label, v_row.opponent_label,
                        case when (v_row.kickoff_at at time zone 'Asia/Nicosia')::time >= time '18:00'
                             then 'tonight' else 'today' end,
                        v_time, coalesce(', ' || v_row.venue_name, '')),
         'matchId', v_row.id, 'teamId', v_row.team_id,
         -- N4c-1c: tonight (from 18:00, Cyprus time) or today, and a game with
         -- no venue, make the variant; the values the words are built from.
         'words', 'values',
         'variant', case when (v_row.kickoff_at at time zone 'Asia/Nicosia')::time >= time '18:00'
                         then 'tonight' else 'today' end
                    || case when v_row.venue_name is null then '_no_venue' else '' end,
         'team', v_row.label, 'opponent', v_row.opponent_label, 'time', v_time, 'venue', v_row.venue_name)) then
      v_followed := v_followed + 1;
    end if;
  end loop;

  -- After the game: from the end until the result deadline.
  for v_row in
    select m.id, m.booking_id, mp.profile_id
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    where m.status <> 'void'
      and mp.profile_id is not null and mp.left_at is null
      and m.ends_at <= p_now and p_now < m.result_deadline_at
      and coalesce(public.match_has_opponent(m.id), false)
    order by m.ends_at, m.id, mp.profile_id
  loop
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_after_game', jsonb_build_object(
         'title', 'How did it go?',
         'body', 'Confirm the score, vote for man of the match and rate the players.',
         'matchId', v_row.id, 'bookingId', v_row.booking_id,
         'words', 'values')) then  -- N4c-1c: fixed words, no values.
      v_after := v_after + 1;
    end if;
  end loop;

  -- N3 (05 section 17): a game with nothing to log gets no after-game push,
  -- so its players get one "How was the game at <venue>?" instead: in the
  -- same window, only for games that ended once this went live, and not
  -- for players who already answered or said "Not now".
  for v_row in
    select m.id, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    join public.venues v on v.id = m.venue_id
    where m.status <> 'void' and not v.is_demo
      and mp.profile_id is not null and mp.left_at is null
      and m.ends_at <= p_now and p_now < m.result_deadline_at
      and m.ends_at >= (select r.game_feedback_from from public.app_rules r where r.id)
      and not coalesce(public.match_has_opponent(m.id), true)
      and public.game_feedback_eligible(m.id, mp.profile_id)
      and not exists (select 1 from public.game_feedback f where f.match_id = m.id and f.profile_id = mp.profile_id)
    order by m.ends_at, m.id, mp.profile_id
  loop
    if public.match_notify_once(v_row.id, v_row.profile_id, 'game_feedback', jsonb_build_object(
         'title', format('How was the game at %s?', v_row.venue_name),
         'matchId', v_row.id,
         'words', 'values', 'venue', v_row.venue_name)) then  -- N4c-1c: the values the words are built from.
      v_feedback := v_feedback + 1;
    end if;
  end loop;

  return jsonb_build_object('reminder_24h', v_24h, 'reminder_2h', v_2h,
                            'followed_team_match', v_followed, 'after_game', v_after,
                            'game_feedback', v_feedback);
end;
$$;

-- team_of_the_week_tick: from its latest definition (20261126220000_match_totw_one_team).
create or replace function public.team_of_the_week_tick(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local timestamp := p_now at time zone 'Asia/Nicosia';
  v_monday date := date_trunc('week', v_local)::date;
  v_week date := v_monday - 7;
  v_from timestamptz := v_week::timestamp at time zone 'Asia/Nicosia';
  v_to timestamptz := v_monday::timestamp at time zone 'Asia/Nicosia';
  v_scope record;
  v_cand record;
  v_shape public.team_of_the_week_shapes;
  v_team_id uuid;
  v_teams integer := 0;
  v_picked jsonb;
  v_count integer;
  v_scope_rank integer;
  v_area_name text;
  v_told record;
begin
  if v_local < v_monday + time '09:00' then
    return 0;
  end if;
  insert into public.team_of_the_week_runs (week_start, teams) values (v_week, 0)
  on conflict (week_start) do nothing;
  if not found then
    return 0;
  end if;

  -- The counted games of the week, one row per player per game.
  create temporary table totw_rows on commit drop as
  select s.profile_id, s.match_id, m.format, s.league_id, s.venue_id, s.city_key, s.goals, s.assists,
         (s.team_goals_against = 0) as clean_sheet, s.rating
  from public.match_stat_players s
  join public.matches m on m.id = s.match_id
  where s.kickoff_at >= v_from and s.kickoff_at < v_to
    and s.competitive and not s.is_forfeit and s.rating is not null;

  -- Every pick and skip of the week; each player is told once, after all
  -- teams are made (Panos, 25 November).
  create temporary table totw_told (
    picked boolean not null,
    profile_id uuid not null,
    team_id uuid not null,
    scope_rank integer not null,
    games integer not null,
    rating numeric not null,
    players integer not null,
    area_name text not null,
    format text not null
  ) on commit drop;

  -- Players already in a general team of a format this week (Panos, 26
  -- November): a player is in at most one of them. League picks never go
  -- here, so league teams and other formats stay separate.
  create temporary table totw_used (
    format text not null,
    profile_id uuid not null,
    primary key (format, profile_id)
  ) on commit drop;

  for v_scope in
    with scopes as (
      select distinct 'league' as kind, 'league' as area, r.league_id::text as area_key, r.league_id, null::uuid as venue_id,
             1 as ord
      from totw_rows r where r.league_id is not null
      union all
      select distinct 'general', 'all', '', null::uuid, null::uuid, 2
      from totw_rows r where r.league_id is null
      union all
      select distinct 'general', 'city', r.city_key, null::uuid, null::uuid, 3
      from totw_rows r where r.league_id is null and r.city_key is not null
      union all
      select distinct 'general', 'venue', r.venue_id::text, null::uuid, r.venue_id, 4
      from totw_rows r
      where r.league_id is null and r.venue_id is not null
        and (select count(*) from public.matches m
             left join public.league_fixtures lf on lf.id = m.league_fixture_id
             where m.venue_id = r.venue_id and m.status = 'confirmed' and m.competitive and lf.league_id is null
               and m.kickoff_at >= v_from and m.kickoff_at < v_to) >= 4
    )
    select sc.*, f.format, f.players,
           (select count(distinct r.match_id) from totw_rows r
            where r.format = f.format
              and case sc.area
                    when 'league' then r.league_id = sc.league_id
                    when 'all' then r.league_id is null
                    when 'city' then r.league_id is null and r.city_key = sc.area_key
                    else r.league_id is null and r.venue_id = sc.venue_id
                  end) as team_matches,
           case sc.area
             when 'league' then coalesce((select l.name from public.leagues l where l.id = sc.league_id), 'League')
             when 'all' then 'All Cyprus'
             when 'city' then (select min(btrim(v.city)) from public.venues v where lower(btrim(v.city)) = sc.area_key)
             else (select v.name from public.venues v where v.id = sc.venue_id)
           end as area_name
    from scopes sc
    cross join public.team_of_the_week_shapes f
    where exists (
      select 1 from totw_rows r
      where r.format = f.format
        and case sc.area
              when 'league' then r.league_id = sc.league_id
              when 'all' then r.league_id is null
              when 'city' then r.league_id is null and r.city_key = sc.area_key
              else r.league_id is null and r.venue_id = sc.venue_id
            end)
    -- League teams, then All Cyprus, then cities, then venues: a general
    -- team is picked before the lower ones. Two teams at the same level
    -- (two cities, two venues) go by more matches that week first, then
    -- the area name (an assumption, flagged for Panos on the PR).
    order by sc.ord, team_matches desc, area_name, sc.area_key, f.players
  loop
    select * into v_shape from public.team_of_the_week_shapes s where s.format = v_scope.format;
    v_scope_rank := case v_scope.area when 'all' then 1 when 'league' then 2 when 'city' then 3 else 4 end;
    v_area_name := coalesce(v_scope.area_name, v_scope.area_key);

    insert into public.team_of_the_week (week_start, kind, area, area_key, area_name, league_id, venue_id, format, matches)
    values (v_week, v_scope.kind, v_scope.area, v_scope.area_key, v_area_name,
            v_scope.league_id, v_scope.venue_id, v_scope.format,
            (select count(distinct r.match_id) from totw_rows r
             where r.format = v_scope.format
               and case v_scope.area
                     when 'league' then r.league_id = v_scope.league_id
                     when 'all' then r.league_id is null
                     when 'city' then r.league_id is null and r.city_key = v_scope.area_key
                     else r.league_id is null and r.venue_id = v_scope.venue_id
                   end))
    returning id into v_team_id;
    v_teams := v_teams + 1;

    -- Walk the ranking: Premium players are picked until the shape is
    -- full; a non-Premium player above the last pick is skipped.
    v_picked := '[]'::jsonb;
    v_count := 0;
    for v_cand in
      select r.profile_id,
             count(distinct r.match_id)::integer as games,
             sum(r.goals)::integer as goals,
             sum(r.assists)::integer as assists,
             count(*) filter (where r.clean_sheet)::integer as clean_sheets,
             round(avg(r.rating), 2) as rating,
             pr.created_at as signed_up_at,
             pr.is_premium
      from totw_rows r
      join public.profiles pr on pr.id = r.profile_id
      where r.format = v_scope.format
        and case v_scope.area
              when 'league' then r.league_id = v_scope.league_id
              when 'all' then r.league_id is null
              when 'city' then r.league_id is null and r.city_key = v_scope.area_key
              else r.league_id is null and r.venue_id = v_scope.venue_id
            end
      group by r.profile_id, pr.created_at, pr.is_premium
      order by round(avg(r.rating), 2) desc, count(distinct r.match_id) desc, pr.created_at, r.profile_id
    loop
      exit when v_count >= v_shape.players;
      -- Already in a higher general team of this format: passed over, and
      -- the next best eligible player takes the place. Not a skip, so no
      -- Premium nudge for it.
      if v_scope.kind = 'general'
         and exists (select 1 from totw_used u where u.format = v_scope.format and u.profile_id = v_cand.profile_id) then
        continue;
      end if;
      if v_cand.is_premium then
        v_count := v_count + 1;
        v_picked := v_picked || jsonb_build_array(jsonb_build_object(
          'profile_id', v_cand.profile_id, 'games', v_cand.games, 'goals', v_cand.goals, 'assists', v_cand.assists,
          'clean_sheets', v_cand.clean_sheets, 'rating', v_cand.rating, 'signed_up_at', v_cand.signed_up_at));
      else
        insert into totw_told values (false, v_cand.profile_id, v_team_id, v_scope_rank, v_cand.games, v_cand.rating,
                                      v_shape.players, v_area_name, v_scope.format);
      end if;
    end loop;

    insert into public.team_of_the_week_players (team_of_the_week_id, profile_id, slot, sort, games, goals, assists,
                                                 clean_sheets, average_rating, player_of_the_week)
    select v_team_id, x.profile_id, x.slot, x.sort, (p ->> 'games')::integer, (p ->> 'goals')::integer,
           (p ->> 'assists')::integer, (p ->> 'clean_sheets')::integer, (p ->> 'rating')::numeric, x.player_of_the_week
    from public.team_of_the_week_place(v_scope.format, v_picked) x
    join jsonb_array_elements(v_picked) p on (p ->> 'profile_id')::uuid = x.profile_id;

    insert into totw_told
    select true, (p ->> 'profile_id')::uuid, v_team_id, v_scope_rank, (p ->> 'games')::integer, (p ->> 'rating')::numeric,
           v_shape.players, v_area_name, v_scope.format
    from jsonb_array_elements(v_picked) p;

    if v_scope.kind = 'general' then
      insert into totw_used (format, profile_id)
      select v_scope.format, (p ->> 'profile_id')::uuid from jsonb_array_elements(v_picked) p
      on conflict do nothing;
    end if;
  end loop;

  -- One of each per player: the best team by scope (All Cyprus, league,
  -- city, venue), then the format he played most, then his higher rating
  -- there, then the smaller format (then the area name, to be certain).
  for v_told in
    select distinct on (t.picked, t.profile_id) t.*
    from totw_told t
    order by t.picked, t.profile_id, t.scope_rank, t.games desc, t.rating desc, t.players, t.area_name, t.team_id
  loop
    if v_told.picked then
      if not exists (select 1 from public.notifications n
                     where n.profile_id = v_told.profile_id and n.type = 'team_of_the_week'
                       and n.data ->> 'weekStart' = v_week::text) then
        perform public.send_notification(v_told.profile_id, 'team_of_the_week', jsonb_build_object(
          'title', 'Team of the Week',
          'body', format('You''re in the %s %s Team of the Week.', v_told.area_name, v_told.format),
          'teamOfTheWeekId', v_told.team_id,
          'weekStart', v_week,
          -- N4c-1c: the values the words are built from. All Cyprus (scope
          -- rank 1) is its own variant, so its name is translated; other
          -- areas are names. The format as its raw code (shown as stored
          -- until it has words, as in N4c-1b).
          'words', 'values', 'area', v_told.area_name, 'format_code', v_told.format)
          || case when v_told.scope_rank = 1 then jsonb_build_object('variant', 'all_cyprus') else '{}'::jsonb end);
      end if;
    else
      insert into public.team_of_the_week_skips (week_start, scope_key, profile_id, rating)
      values (v_week, public.team_of_the_week_skip_scope('general', 'all', ''), v_told.profile_id, v_told.rating)
      on conflict do nothing;
      if found then
        perform public.send_notification(v_told.profile_id, 'premium_offers', jsonb_build_object(
          'title', 'Team of the Week',
          'body', format('You''d have made the %s %s Team of the Week (%s). Get Futty Premium to be eligible.',
                         v_told.area_name, v_told.format, to_char(round(v_told.rating, 1), 'FM990.0')),
          'kind', 'team_of_the_week_skipped',
          'teamOfTheWeekId', v_told.team_id,
          'weekStart', v_week,
          -- N4c-1c: as above, plus the rating in tenths (the same rounding as
          -- the English), shown with the language's decimal separator.
          'words', 'values', 'area', v_told.area_name, 'format_code', v_told.format,
          'rating_tenths', (round(v_told.rating, 1) * 10)::integer)
          || case when v_told.scope_rank = 1 then jsonb_build_object('variant', 'all_cyprus') else '{}'::jsonb end);
      end if;
    end if;
  end loop;

  drop table totw_used;
  drop table totw_told;
  drop table totw_rows;
  update public.team_of_the_week_runs set teams = v_teams where week_start = v_week;
  return v_teams;
end;
$$;

-- streak_badges_tick: from its latest definition (20261118184516_match_streaks).
create or replace function public.streak_badges_tick(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local timestamp := p_now at time zone 'Asia/Nicosia';
  v_monday date := date_trunc('week', v_local)::date;
  v_week date := v_monday - 7;
  -- The last instant of last Sunday, Cyprus time.
  v_end timestamptz := (v_monday::timestamp at time zone 'Asia/Nicosia') - interval '1 microsecond';
  v_awarded integer := 0;
  v_profile uuid;
  v_best integer;
  v_premium boolean;
  v_new record;
begin
  if v_local < v_monday + time '09:00' then
    return 0;
  end if;
  insert into public.streak_badge_runs (week_start) values (v_week) on conflict (week_start) do nothing;
  if not found then
    return 0;
  end if;

  for v_profile in
    select distinct fp.profile_id from public.match_form_players fp where fp.kickoff_at <= v_end
  loop
    select s.best_weeks into v_best from public.player_streak(v_profile, v_end) s;
    continue when v_best < 2;
    v_premium := coalesce((select p.is_premium from public.profiles p where p.id = v_profile), false);
    for v_new in
      insert into public.streak_badges (profile_id, badge, awarded_at)
      select v_profile, l.badge, p_now from public.streak_badge_levels l where l.weeks <= v_best
      on conflict (profile_id, badge) do nothing
      returning badge
    loop
      perform public.send_notification(v_profile, 'streak_badge', (
        select jsonb_build_object(
          'title', 'Streak badge',
          'body', case when v_premium then format('You''ve earned the %s streak badge', l.label)
                       else format('You''ve earned the %s streak badge. Go Premium to unlock it.', l.label) end,
          'badge', l.badge,
          'weeks', l.weeks,
          -- N4c-1c: the badge as its code (its name has words; not "badge_code",
          -- whose {badge} would clash with the existing badge key); a player
          -- without Premium is its own variant.
          'words', 'values', 'streak_badge_code', l.badge)
          || case when v_premium then '{}'::jsonb else jsonb_build_object('variant', 'not_premium') end
        from public.streak_badge_levels l where l.badge = v_new.badge));
      v_awarded := v_awarded + 1;
    end loop;
  end loop;

  update public.streak_badge_runs set awarded = v_awarded where week_start = v_week;
  return v_awarded;
end;
$$;

-- notify_fixture_agreed: from its latest definition (20261201110754_pay_notification_ids).
CREATE OR REPLACE FUNCTION public.notify_fixture_agreed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_recipient uuid;
  v_home_name text;
  v_away_name text;
begin
  if new.status <> 'agreed' or old.status is not distinct from new.status then
    return new;
  end if;

  select name into v_home_name from public.teams where id = new.home_team_id;
  select name into v_away_name from public.teams where id = new.away_team_id;

  for v_recipient in
    select profile_id from public.team_members
    where team_id in (new.home_team_id, new.away_team_id) and role = 'captain'
  loop
    insert into public.notifications (profile_id, type, title, body, data)
    values (
      v_recipient,
      'fixture_agreed',
      'Fixture confirmed',
      coalesce(v_home_name, 'Home') || ' vs ' || coalesce(v_away_name, 'Away') || ' is locked in.',
      jsonb_build_object('fixtureId', new.id)
        || public.notice_ids(null, case when exists (select 1 from public.team_members tm
                                                  where tm.team_id = new.home_team_id and tm.profile_id = v_recipient
                                                    and tm.role = 'captain')
                                      then new.away_team_id else new.home_team_id end)
        -- N4c-1c: the values the words are built from (the names as the English shows them).
        || jsonb_build_object('words', 'values',
             'home', coalesce(v_home_name, 'Home'), 'away', coalesce(v_away_name, 'Away'))
    );
  end loop;

  return new;
end;
$function$;

-- notify_fixture_message: from its latest definition (20261201110754_pay_notification_ids).
CREATE OR REPLACE FUNCTION public.notify_fixture_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_home uuid;
  v_away uuid;
  v_other_team uuid;
  v_recipient uuid;
  v_sender_name text;
begin
  select home_team_id, away_team_id into v_home, v_away
  from public.league_fixtures where id = new.fixture_id;

  v_other_team := case when new.sender_team_id = v_home then v_away else v_home end;

  select profile_id into v_recipient
  from public.team_members
  where team_id = v_other_team and role = 'captain'
  limit 1;

  if v_recipient is null then
    return new;
  end if;

  select name into v_sender_name from public.teams where id = new.sender_team_id;

  insert into public.notifications (profile_id, type, title, body, data)
  values (
    v_recipient,
    'fixture_message',
    coalesce(v_sender_name, 'The other captain') || ' sent a message',
    left(new.message, 120),
    jsonb_build_object('fixtureId', new.fixture_id)
      || public.notice_ids(null, new.sender_team_id)
      -- N4c-1c: the values the words are built from; the message as typed.
      || jsonb_build_object('words', 'values',
           'sender', coalesce(v_sender_name, 'The other captain'), 'message', left(new.message, 120))
  );

  return new;
end;
$function$;

-- tournament_move_up: from its latest definition (20261129120000_pay_s10b_tournament_entry).
create or replace function public.tournament_move_up(p_tournament_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments;
  v_team uuid;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if (select count(*) from public.tournament_teams where tournament_id = p_tournament_id and place = 'spot')
     >= v_tournament.max_teams then
    return null;
  end if;
  select tt.team_id into v_team from public.tournament_teams tt
  where tt.tournament_id = p_tournament_id and tt.place = 'waiting'
  order by tt.registered_at, tt.team_id limit 1;
  if v_team is null then
    return null;
  end if;
  update public.tournament_teams set place = 'spot' where tournament_id = p_tournament_id and team_id = v_team;
  perform public.tournament_notify(public.tournament_squad_ids(p_tournament_id, v_team), 'tournament_moved_up',
    'You''re in', v_tournament.name,
    jsonb_build_object('tournamentId', p_tournament_id, 'teamId', v_team,
      'words', 'values', 'tournament', v_tournament.name));  -- N4c-1c: the values.
  return v_team;
end;
$$;

-- admin_cancel_tournament: from its latest definition (20261129120000_pay_s10b_tournament_entry).
create or replace function public.admin_cancel_tournament(p_tournament_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_tournament public.tournaments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  if v_tournament.status in ('finished', 'cancelled') then
    raise exception 'invalid_status';
  end if;
  update public.tournaments set status = 'cancelled', updated_at = now() where id = p_tournament_id;
  update public.matches m set status = 'void'
  from public.tournament_fixtures f
  where f.tournament_id = p_tournament_id and m.tournament_fixture_id = f.id
    and m.status in ('scheduled', 'played', 'disputed', 'no_result');
  perform public.tournament_refund_paid(p_tournament_id, null, null, 'cancelled');
  perform public.tournament_notify(
    array(select s.profile_id from public.tournament_squads s where s.tournament_id = p_tournament_id),
    'tournament_cancelled', 'Tournament cancelled', v_tournament.name,
    jsonb_build_object('tournamentId', p_tournament_id,
      'words', 'values', 'tournament', v_tournament.name));  -- N4c-1c: the values.
end;
$$;

-- tournament_entry_refunded: from its latest definition (20261129120000_pay_s10b_tournament_entry).
create or replace function public.tournament_entry_refunded(p_payment_id uuid, p_refund_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.tournament_entry_payments;
  v_name text;
begin
  select * into v_payment from public.tournament_entry_payments where id = p_payment_id for update;
  if not found or v_payment.status <> 'refund_due' then
    return false;
  end if;
  insert into public.money_ledger (tournament_payment_id, kind, amount_cents, stripe_intent_id, stripe_id,
                                   venue_cents, futty_cents, stripe_fee_cents, reason)
  values (v_payment.id, 'refund', v_payment.amount_cents, v_payment.stripe_intent_id, p_refund_id,
          0, -v_payment.amount_cents, 0, 'tournament_entry_refund')
  on conflict (kind, stripe_id) do nothing;
  update public.tournament_entry_payments
  set status = 'refunded', stripe_refund_id = p_refund_id, refunded_at = now(), refund_error = null
  where id = p_payment_id;
  select name into v_name from public.tournaments where id = v_payment.tournament_id;
  perform public.tournament_notify(array[v_payment.profile_id], 'tournament_entry_refunded', 'Entry fee refunded', v_name,
    jsonb_build_object('tournamentId', v_payment.tournament_id, 'amountCents', v_payment.amount_cents,
      'words', 'values', 'tournament', v_name));  -- N4c-1c: the values (no amount in the words, as in the English).
  return true;
end;
$$;

-- admin_set_groups: from its latest definition (20261129120000_pay_s10b_tournament_entry).
create or replace function public.admin_set_groups(p_tournament_id uuid, p_groups jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_tournament public.tournaments;
  v_letter text;
  v_ids uuid[];
  v_all uuid[] := '{}';
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  if v_tournament.status <> 'registration' then
    raise exception 'invalid_status';
  end if;
  if v_tournament.registration_deadline is not null and v_tournament.deadline_done_at is null then
    raise exception 'deadline_not_passed';
  end if;
  if (select count(*) from public.tournament_teams where tournament_id = p_tournament_id and place = 'spot')
     <> v_tournament.max_teams then
    raise exception 'teams_missing';
  end if;
  if p_groups is null or jsonb_typeof(p_groups) <> 'object'
     or (select array_agg(k order by k) from jsonb_object_keys(p_groups) k) is distinct from array['A', 'B', 'C', 'D'] then
    raise exception 'invalid_groups';
  end if;
  foreach v_letter in array array['A', 'B', 'C', 'D'] loop
    begin
      v_ids := array(select x::uuid from jsonb_array_elements_text(p_groups -> v_letter) x);
    exception when others then
      raise exception 'invalid_groups';
    end;
    if cardinality(v_ids) <> 4 then
      raise exception 'invalid_groups';
    end if;
    v_all := v_all || v_ids;
  end loop;
  if (select count(distinct x) from unnest(v_all) x) <> 16
     or exists (select 1 from unnest(v_all) x
                where not exists (select 1 from public.tournament_teams tt
                                  where tt.tournament_id = p_tournament_id and tt.team_id = x and tt.place = 'spot')) then
    raise exception 'invalid_groups';
  end if;

  perform public.tournament_notify(
    array(select s.profile_id from public.tournament_squads s join public.tournament_teams tt
            on tt.tournament_id = s.tournament_id and tt.team_id = s.team_id
          where s.tournament_id = p_tournament_id and tt.place = 'waiting'),
    'tournament_team_released', 'Not in the tournament', v_tournament.name,
    jsonb_build_object('tournamentId', p_tournament_id, 'reason', 'no_spot',
      'words', 'values', 'tournament', v_tournament.name));  -- N4c-1c: the values.
  delete from public.tournament_teams where tournament_id = p_tournament_id and place = 'waiting';

  update public.tournament_teams tt
  set group_letter = g.letter, group_pos = g.pos
  from (
    select l.letter, x.team_id::uuid as team_id, x.pos::smallint as pos
    from unnest(array['A', 'B', 'C', 'D']) l(letter)
    cross join lateral jsonb_array_elements_text(p_groups -> l.letter) with ordinality x(team_id, pos)
  ) g
  where tt.tournament_id = p_tournament_id and tt.team_id = g.team_id;

  -- Each group: 1 v 2 and 3 v 4, 1 v 3 and 2 v 4, 1 v 4 and 2 v 3.
  insert into public.tournament_fixtures (tournament_id, stage, group_letter, slot, home_team_id, away_team_id)
  select p_tournament_id, 'group', l.letter, l.letter || '-' || p.n,
         (select tt.team_id from public.tournament_teams tt
          where tt.tournament_id = p_tournament_id and tt.group_letter = l.letter and tt.group_pos = p.home),
         (select tt.team_id from public.tournament_teams tt
          where tt.tournament_id = p_tournament_id and tt.group_letter = l.letter and tt.group_pos = p.away)
  from unnest(array['A', 'B', 'C', 'D']) l(letter)
  cross join (values (1, 1, 2), (2, 3, 4), (3, 1, 3), (4, 2, 4), (5, 1, 4), (6, 2, 3)) p(n, home, away);

  insert into public.tournament_fixtures (tournament_id, stage, slot)
  select p_tournament_id, b.stage, b.slot from public.tournament_bracket() b;

  update public.tournaments set status = 'groups', updated_at = now() where id = p_tournament_id;
  return p_groups;
end;
$$;

-- tournament_deadline_tick: from its latest definition (20261206082359_pay_t1_register_then_fill).
create or replace function public.tournament_deadline_tick()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.tournaments;
  v_team record;
  v_free integer;
  v_unpaid uuid[];
  v_count integer := 0;
  v_dropped integer := 0;
  v_released integer := 0;
  v_moved integer := 0;
  v_paid boolean;
  v_short boolean;
begin
  for v_t in
    select * from public.tournaments t
    where t.status = 'registration' and t.deadline_done_at is null
      and t.registration_deadline is not null and t.registration_deadline <= now()
    for update skip locked
  loop
    v_count := v_count + 1;

    for v_team in
      select tt.team_id, tt.place from public.tournament_teams tt
      where tt.tournament_id = v_t.id
      order by (tt.place = 'waiting'), tt.registered_at, tt.team_id
    loop
      -- T1 (Panos, 6 December): the format's number of starters, all paid
      -- (a free tournament: all there); a team with fewer is released.
      v_short := (select count(*) from public.tournament_squads s
                  where s.tournament_id = v_t.id and s.team_id = v_team.team_id and s.role = 'starter')
                 < public.tournament_starters(v_t.format);
      v_paid := not v_short
                and (v_t.entry_fee_cents = 0 or public.tournament_starters_paid(v_t.id, v_team.team_id));
      v_free := v_t.max_teams - (select count(*) from public.tournament_teams tt
                                 where tt.tournament_id = v_t.id and tt.place = 'spot');
      if v_paid and (v_team.place = 'spot' or v_free > 0) then
        -- Confirmed; its unpaid subs dropped and told.
        if v_t.entry_fee_cents > 0 then
          select coalesce(array_agg(s.profile_id), '{}') into v_unpaid from public.tournament_squads s
          where s.tournament_id = v_t.id and s.team_id = v_team.team_id and s.role = 'sub' and not s.covered
            and not exists (select 1 from public.tournament_entry_payments p
                            where p.tournament_id = v_t.id and p.profile_id = s.profile_id and p.status = 'paid');
          if cardinality(v_unpaid) > 0 then
            delete from public.tournament_squads s
            where s.tournament_id = v_t.id and s.profile_id = any (v_unpaid);
            insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
            select v_t.id, v_team.team_id, x, 'removed', null, false from unnest(v_unpaid) x;
            perform public.tournament_notify(v_unpaid, 'tournament_sub_dropped', 'Dropped from the squad', v_t.name,
              jsonb_build_object('tournamentId', v_t.id, 'teamId', v_team.team_id,
                'words', 'values', 'tournament', v_t.name));  -- N4c-1c: the values.
            v_dropped := v_dropped + cardinality(v_unpaid);
          end if;
        end if;
        update public.tournament_teams set place = 'spot', confirmed_at = now()
        where tournament_id = v_t.id and team_id = v_team.team_id;
        if v_team.place = 'waiting' then
          perform public.tournament_notify(public.tournament_squad_ids(v_t.id, v_team.team_id), 'tournament_moved_up',
            'You''re in', v_t.name, jsonb_build_object('tournamentId', v_t.id, 'teamId', v_team.team_id,
              'words', 'values', 'tournament', v_t.name));  -- N4c-1c: the values.
          v_moved := v_moved + 1;
        end if;
      else
        -- Released (starters unpaid), or waiting with no spot left: everyone who paid gets it all back.
        perform public.tournament_refund_paid(v_t.id, v_team.team_id, null, case when v_paid then 'no_spot' else 'released' end);
        perform public.tournament_notify(public.tournament_squad_ids(v_t.id, v_team.team_id), 'tournament_team_released',
          'Not in the tournament', v_t.name,
          jsonb_build_object('tournamentId', v_t.id, 'teamId', v_team.team_id,
                             'reason', case when v_paid then 'no_spot' when v_short then 'short_squad' else 'not_paid' end,
                             'words', 'values', 'tournament', v_t.name));  -- N4c-1c: the values.
        insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
        select v_t.id, v_team.team_id, s.profile_id, 'removed', null, false
        from public.tournament_squads s where s.tournament_id = v_t.id and s.team_id = v_team.team_id;
        delete from public.tournament_teams where tournament_id = v_t.id and team_id = v_team.team_id;
        v_released := v_released + 1;
      end if;
    end loop;

    update public.tournaments set deadline_done_at = now(), updated_at = now() where id = v_t.id;
  end loop;
  return jsonb_build_object('tournaments', v_count, 'dropped', v_dropped, 'released', v_released, 'moved_up', v_moved);
end;
$$;

-- admin_update_tournament: from its latest definition (20261206204506_match_e1_efek_signup).
create or replace function public.admin_update_tournament(p_tournament_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_old public.tournaments;
  r public.tournaments;
begin
  select * into v_old from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  r := public.tournament_merge(v_old, p);
  if (r.format <> v_old.format or r.squad_subs <> v_old.squad_subs)
     and exists (select 1 from public.tournament_teams where tournament_id = p_tournament_id) then
    raise exception 'format_locked';
  end if;
  -- E1 decision 1: an EFEK limit can't go below the teams already signed up.
  if r.efek and r.max_teams is not null
     and (select count(*) from public.tournament_teams where tournament_id = p_tournament_id) > r.max_teams then
    raise exception 'too_many_teams';
  end if;
  if v_old.status <> 'coming_soon' and r.entry_fee_cents <> v_old.entry_fee_cents then
    raise exception 'fee_fixed';
  end if;
  if v_old.status = 'registration'
     and (r.registration_deadline is distinct from v_old.registration_deadline
          or r.start_date is distinct from v_old.start_date) then
    if v_old.deadline_done_at is not null then
      raise exception 'deadline_passed';
    end if;
    if v_old.registration_deadline is not null
       and (r.registration_deadline is null or r.registration_deadline < v_old.registration_deadline) then
      raise exception 'deadline_earlier';
    end if;
    perform public.tournament_check_deadline(r);
  end if;
  update public.tournaments
  set name = r.name, venue_id = r.venue_id, area = r.area, country = r.country, format = r.format,
      start_date = r.start_date, end_date = r.end_date, registration_deadline = r.registration_deadline,
      max_teams = r.max_teams, squad_subs = r.squad_subs, entry_fee_cents = r.entry_fee_cents, match_minutes = r.match_minutes,
      updated_at = now()
  where id = p_tournament_id;
  if v_old.status = 'registration' and r.registration_deadline is distinct from v_old.registration_deadline then
    perform public.tournament_notify(
      array(select s.profile_id from public.tournament_squads s where s.tournament_id = p_tournament_id),
      'tournament_deadline_moved', 'New deadline', r.name,
      jsonb_build_object('tournamentId', p_tournament_id, 'deadline', r.registration_deadline,
        'words', 'values', 'tournament', r.name));  -- N4c-1c: the values (the deadline stays in data only, as in the English).
  end if;
end;
$$;

