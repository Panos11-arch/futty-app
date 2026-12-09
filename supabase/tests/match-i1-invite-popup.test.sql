-- I1: one pop-up for every invite (migration match_i1_invite_popup).
--   - preview_invite_link: what a link would do, changing nothing; a refusal names nobody.
--   - accept_invite_link: a plain link makes friends at once (an open request
--     either way is closed); a game link joins the game as accepting its invite
--     does, by card or cash, and doesn't make friends.
--   - my_waiting_invites: only the caller's pending game and team invites, games
--     by kickoff then teams by when they were sent, names as get_public_profile.
--   - decline_invite: the inviter is told once (game, team); the kind can be turned off.
-- Amounts: spec 13 example 3, a €40.00 5-a-side pitch where each pays: €4.45 by card.
begin;

update public.booking_v2_settings set half_pitch_enabled = false;

create function tests.i1_user(p_first text, p_age integer default 30)
returns uuid
language sql
as $$
  select tests.create_user(format('i1-%s-%s@futty.test', lower(p_first), left(gen_random_uuid()::text, 8)),
    jsonb_build_object(
      'date_of_birth', (tests.cyprus_today() - make_interval(years => p_age) - interval '1 day')::date,
      'full_name', p_first || ' Tester',
      'username', 'i1' || replace(left(gen_random_uuid()::text, 12), '-', '')));
$$;

-- A booking p_days away on a €40.00 5-a-side pitch, the booker's share held.
create function tests.i1_book(p_days integer default 3, p_mode text default 'each_pays_responsible',
  out booking uuid, out booker uuid)
language plpgsql
as $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 0);
  v public.venue_bookings;
begin
  booker := tests.i1_user('Panos');
  perform tests.create_pitch(v_venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.act_as(booker);
  v := public.book_slot(v_venue, tests.cyprus_today() + p_days, '12:00', '13:00', 1, '5-a-side', 5,
                        p_mode, p_kind => 'whole');
  perform tests.act_as_postgres();
  booking := v.id;
  if p_mode = 'each_pays_responsible' then
    perform tests.hold_share((tests.share_of(booking, booker)).id, 'pi_i1_' || gen_random_uuid());
  end if;
end;
$$;

create function tests.i1_link(p_as uuid, p_booking uuid default null)
returns text
language plpgsql
as $$
declare
  v text;
begin
  perform tests.act_as(p_as);
  v := public.my_invite_link(p_booking);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.i1_preview(p_as uuid, p_code text)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_as);
  v := public.preview_invite_link(p_code);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.i1_accept(p_as uuid, p_code text, p_method text default null)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_as);
  v := public.accept_invite_link(p_code, p_method);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.i1_waiting(p_as uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_as);
  v := public.my_waiting_invites();
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.i1_friends(p_a uuid, p_b uuid)
returns boolean
language sql
as $$
  select exists (select 1 from public.friendships f
                 where least(f.requester_id, f.addressee_id) = least(p_a, p_b)
                   and greatest(f.requester_id, f.addressee_id) = greatest(p_a, p_b)
                   and f.status = 'accepted');
$$;

-- Rows a preview must never change.
create function tests.i1_rows()
returns bigint[]
language sql
as $$
  select array[(select count(*) from public.friendships), (select count(*) from public.invites),
               (select count(*) from public.notifications), (select count(*) from public.booking_payment_shares),
               (select count(*) from public.conversations), (select count(*) from public.friend_request_games)];
$$;

create function tests.i1_notified(p_profile uuid, p_type text)
returns integer
language sql
as $$ select count(*)::integer from public.notifications where profile_id = p_profile and type = p_type $$;

-- A game invite from p_from (internal, as add_booking_player sends it).
create function tests.i1_game_invite(p_booking uuid, p_from uuid, p_to uuid)
returns uuid
language sql
as $$
  select (public.booking_invite_send((select b from public.venue_bookings b where b.id = p_booking), p_from, p_to)).id;
$$;

create function tests.i1_team_invite(p_team uuid, p_from uuid, p_to uuid, p_ago interval default '0')
returns uuid
language sql
as $$
  insert into public.invites (kind, team_id, team_role, invited_profile_id, invited_by, created_at)
  values ('team', p_team, 'player', p_to, p_from, now() - p_ago)
  returning id;
$$;

-- ---- 1. preview_invite_link: a plain link and a game link ----------------------------------
do $$
declare
  b record := tests.i1_book();
  me uuid := tests.i1_user('Andreas');
  v_plain text := tests.i1_link(b.booker);
  v_game text := tests.i1_link(b.booker, b.booking);
  v_before bigint[];
  v jsonb;
begin
  v_before := tests.i1_rows();

  v := tests.i1_preview(me, v_plain);
  assert v ->> 'kind' = 'friend', 'a plain link is a friend card, got ' || v::text;
  assert v -> 'owner' ->> 'id' = b.booker::text and v -> 'owner' ->> 'firstName' = 'Panos'
    and v -> 'owner' ->> 'username' = (select username from public.profiles where id = b.booker),
    'the owner, first name and username, got ' || v::text;
  assert v -> 'game' = 'null'::jsonb, 'no game on a plain link';

  v := tests.i1_preview(me, v_game);
  assert v ->> 'kind' = 'game', 'a game link is a game card, got ' || v::text;
  assert (v -> 'game' ->> 'bookingId')::uuid = b.booking, 'the booking';
  assert (v -> 'game' ->> 'day')::date = tests.cyprus_today() + 3 and v -> 'game' ->> 'startTime' = '12:00',
    'day and time in Cyprus, got ' || v::text;
  assert v -> 'game' ->> 'format' = '5-a-side' and v -> 'game' ->> 'venueName' is not null, 'format and venue';
  -- Spec 13 example 3: €4.00 + €0.45 = €4.45 by card.
  assert (v -> 'game' ->> 'shareCents')::integer = 445, 'his share is €4.45, got ' || v::text;
  assert (v -> 'game' ->> 'cashOk')::boolean, 'a whole pitch where each pays: cash allowed';

  assert tests.i1_rows() = v_before, 'a preview changes no row';
  assert not tests.i1_friends(me, b.booker), 'and makes nobody friends';

  -- Signed out.
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.preview_invite_link(%L)', v_plain)) is not null, 'anon refused';
  perform tests.act_as_postgres();
  perform tests.set_claims('authenticated', null);
  assert tests.error_of(format('select public.preview_invite_link(%L)', v_plain)) = 'not_authenticated',
    'no user: not_authenticated';
  perform tests.act_as_postgres();
end $$;

-- ---- 2. preview: Pay for everyone shows nothing to pay; a closed game falls back ------------
do $$
declare
  b record := tests.i1_book(3, 'pay_all');
  c record := tests.i1_book();
  me uuid := tests.i1_user('Maria');
  v jsonb;
  v_code text;
begin
  v := tests.i1_preview(me, tests.i1_link(b.booker, b.booking));
  assert v ->> 'kind' = 'game' and (v -> 'game' ->> 'shareCents')::integer = 0,
    'Pay for everyone: nothing to pay, got ' || v::text;

  -- The game is cancelled after the link was shared: it falls back to a plain link.
  v_code := tests.i1_link(c.booker, c.booking);
  update public.venue_bookings set status = 'cancelled' where id = c.booking;
  v := tests.i1_preview(me, v_code);
  assert v ->> 'kind' = 'friend' and v -> 'game' = 'null'::jsonb, 'fell back to a plain link, got ' || v::text;
end $$;

-- ---- 3. preview and accept: every refusal names nobody --------------------------------------
do $$
declare
  owner uuid := tests.i1_user('Owner');
  me uuid := tests.i1_user('Me');
  gone uuid := tests.i1_user('Gone');
  adult uuid := tests.i1_user('Adult');
  minor uuid := tests.i1_user('Minor', 15);
  nodob uuid := tests.create_user(format('i1-nodob-%s@futty.test', left(gen_random_uuid()::text, 8)),
    jsonb_build_object('full_name', 'No Dob', 'date_of_birth', null,
                       'username', 'i1' || replace(left(gen_random_uuid()::text, 12), '-', '')));
  v_code text := tests.i1_link(owner);
  v_gone text := tests.i1_link(gone);
  v_before bigint[];
  v jsonb;
begin
  v_before := tests.i1_rows();
  assert tests.i1_preview(me, 'ZZZZZZZZZZ') = '{"error": "link_not_found"}'::jsonb, 'unknown code';
  assert tests.i1_preview(owner, v_code) = '{"error": "own_link"}'::jsonb, 'own link';
  update auth.users set deleted_at = now() where id = gone;
  assert tests.i1_preview(me, v_gone) = '{"error": "link_not_found"}'::jsonb, 'a deleted owner';
  assert tests.i1_preview(nodob, v_code) = '{"error": "needs_dob"}'::jsonb, 'no date of birth yet';

  insert into public.blocked_users (blocker_id, blocked_id) values (owner, me);
  assert tests.i1_preview(me, v_code) = '{"error": "blocked"}'::jsonb, 'blocked: the error alone';
  assert tests.error_as(me, format('select public.accept_invite_link(%L)', v_code)) = 'blocked', 'accept: blocked';
  delete from public.blocked_users where blocker_id = owner and blocked_id = me;

  v := tests.i1_preview(adult, tests.i1_link(minor));
  assert v ? 'error' and not v ? 'owner', 'an adult opening a minor''s link learns nothing, got ' || v::text;
  assert tests.i1_preview(minor, tests.i1_link(adult)) = '{"error": "age_pair_refused"}'::jsonb, 'a minor, an adult''s link';
  assert tests.error_as(minor, format('select public.accept_invite_link(%L)', tests.i1_link(adult))) = 'age_pair_refused',
    'accept: age pair refused';

  assert tests.error_as(me, 'select public.accept_invite_link(''ZZZZZZZZZZ'')') = 'link_not_found', 'accept: unknown code';
  assert tests.error_as(owner, format('select public.accept_invite_link(%L)', v_code)) = 'own_link', 'accept: own link';
  assert tests.error_as(nodob, format('select public.accept_invite_link(%L)', v_code)) = 'needs_dob', 'accept: needs_dob';
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.accept_invite_link(%L)', v_code)) is not null, 'accept: anon refused';
  perform tests.set_claims('authenticated', null);
  assert tests.error_of(format('select public.accept_invite_link(%L)', v_code)) = 'not_authenticated', 'accept: signed out';
  perform tests.act_as_postgres();
  -- The links made above are the only new rows (invite_links isn't counted).
  assert tests.i1_rows() = v_before, 'refusals change nothing';

  -- Already friends: redeem's line.
  insert into public.friendships (requester_id, addressee_id, status, accepted_at) values (owner, me, 'accepted', now());
  assert tests.i1_preview(me, v_code) = '{"error": "already_friends"}'::jsonb, 'already friends';
  assert tests.error_as(me, format('select public.accept_invite_link(%L)', v_code)) = 'already_friends',
    'accept: already friends';
end $$;

-- ---- 4. accept_invite_link: a plain link makes friends at once ------------------------------
do $$
declare
  owner uuid := tests.i1_user('Owner');
  me uuid := tests.i1_user('Me');
  asked uuid := tests.i1_user('Asked');
  asker uuid := tests.i1_user('Asker');
  v_code text := tests.i1_link(owner);
  v jsonb;
begin
  v := tests.i1_accept(me, v_code);
  assert v = jsonb_build_object('kind', 'friend', 'ownerId', owner), 'friend result, got ' || v::text;
  assert tests.i1_friends(me, owner), 'friends at once';
  assert tests.i1_notified(owner, 'friend_request') = 0, 'no request for the owner to accept';
  assert exists (select 1 from public.conversations c where c.kind = 'friends'
                 and c.profile_a_id = least(me, owner) and c.profile_b_id = greatest(me, owner)), 'their chat opens';

  -- He had already asked the owner: that request is closed as accepted.
  perform tests.act_as(asked);
  perform public.send_friend_request(owner);
  perform tests.act_as_postgres();
  v := tests.i1_accept(asked, v_code);
  assert tests.i1_friends(asked, owner), 'his own open request closed as accepted';
  assert (select count(*) from public.friendships where least(requester_id, addressee_id) = least(asked, owner)
          and greatest(requester_id, addressee_id) = greatest(asked, owner)) = 1, 'one row for the pair';
  assert not exists (select 1 from public.notifications where profile_id = owner and type = 'friend_request'
                     and read_at is null), 'the owner''s request notice is read';

  -- The owner had asked him: closed as accepted, the owner told as for Accept in Friends.
  perform tests.act_as(owner);
  perform public.send_friend_request(asker);
  perform tests.act_as_postgres();
  v := tests.i1_accept(asker, v_code);
  assert tests.i1_friends(asker, owner), 'the owner''s open request closed as accepted';
  assert tests.i1_notified(owner, 'friend_accepted') = 1, 'the owner hears it once';
end $$;

-- ---- 5. accept_invite_link: a game link joins the game, by card and by cash -----------------
do $$
declare
  b record := tests.i1_book();
  card uuid := tests.i1_user('Card');
  cash uuid := tests.i1_user('Cash');
  invited uuid := tests.i1_user('Invited');
  v_code text := tests.i1_link(b.booker, b.booking);
  v jsonb;
  s public.booking_payment_shares;
  v_invite uuid;
begin
  v := tests.i1_accept(card, v_code);
  assert v = jsonb_build_object('kind', 'game', 'bookingId', b.booking), 'game result, got ' || v::text;
  s := tests.share_of(b.booking, card);
  assert s.amount_cents = 445 and s.status = 'pending' and s.pay_by is not null,
    format('card: €4.45 with 15 minutes to pay, got %s %s', s.amount_cents, s.status);
  assert exists (select 1 from public.invites where booking_id = b.booking and invited_profile_id = card
                 and invited_by = b.booker and status = 'accepted'), 'an accepted invite from the owner';
  assert not tests.i1_friends(card, b.booker), 'a game link makes nobody friends';
  assert tests.i1_notified(card, 'booking_invite') = 0, 'no invite notice: none was sent';

  v := tests.i1_accept(cash, v_code, 'cash');
  s := tests.share_of(b.booking, cash);
  -- Spec 13 example 3: €0.45 in the app, €4.00 in cash at the venue.
  assert s.payment_method = 'cash' and s.amount_cents = 45 and s.cash_cents = 400,
    format('cash: 45 / 400, got %s / %s', s.amount_cents, s.cash_cents);

  -- Already in: accept_invite's and redeem's name.
  assert tests.i1_preview(card, v_code) = '{"error": "already_in_booking"}'::jsonb, 'preview: already in';
  assert tests.error_as(card, format('select public.accept_invite_link(%L)', v_code)) = 'already_in_booking',
    'accept: already in';

  -- Already invited: accepting the link answers that invite.
  v_invite := tests.i1_game_invite(b.booking, b.booker, invited);
  assert tests.i1_preview(invited, v_code) ->> 'kind' = 'game', 'already invited: still the game card';
  perform tests.i1_accept(invited, v_code);
  assert (select status from public.invites where id = v_invite) = 'accepted', 'the waiting invite is the one accepted';

  -- accept_invite's refusals come through: an unknown method.
  assert tests.error_as(tests.i1_user('Bad'), format('select public.accept_invite_link(%L, ''paypal'')', v_code)) = 'invalid_method',
    'accept_invite''s invalid_method';
end $$;

-- A full game: booking_full, and nothing is left behind.
do $$
declare
  b record := tests.i1_book();
  me uuid := tests.i1_user('Late');
  v_code text := tests.i1_link(b.booker, b.booking);
begin
  while (select count(*) from public.booking_payment_shares
         where booking_id = b.booking and status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')) < 10 loop
    perform tests.join_booking(b.booking, tests.i1_user('Filler'));
  end loop;
  assert tests.error_as(me, format('select public.accept_invite_link(%L)', v_code)) = 'booking_full', 'a full game';
  assert not exists (select 1 from public.invites where booking_id = b.booking and invited_profile_id = me),
    'all or nothing: no invite left behind';
end $$;

-- ---- 6. my_waiting_invites -------------------------------------------------------------------
do $$
declare
  late record := tests.i1_book(4);
  soon record := tests.i1_book(2);
  me uuid := tests.i1_user('Me');
  other uuid := tests.i1_user('Other');
  captain uuid := tests.i1_user('Giorgos');
  minor uuid := tests.i1_user('Kid', 15);
  teen uuid := tests.i1_user('Teen', 16);
  t_old uuid := tests.create_team('Latsia FC');
  t_new uuid := tests.create_team('Soton FC');
  t_done uuid := tests.create_team('Done FC');
  i_late uuid;
  i_soon uuid;
  i_old uuid;
  i_new uuid;
  v jsonb;
begin
  i_late := tests.i1_game_invite(late.booking, late.booker, me);
  i_soon := tests.i1_game_invite(soon.booking, soon.booker, me);
  i_new := tests.i1_team_invite(t_new, minor, me, '1 hour');
  i_old := tests.i1_team_invite(t_old, captain, me, '1 day');
  perform tests.i1_team_invite(t_done, captain, me, '2 days');
  update public.invites set status = 'declined' where team_id = t_done;
  perform tests.i1_game_invite(late.booking, late.booker, other);

  v := tests.i1_waiting(me);
  assert jsonb_array_length(v) = 4, 'only his four pending invites, got ' || v::text;
  assert array(select (e ->> 'inviteId')::uuid from jsonb_array_elements(v) e) = array[i_soon, i_late, i_old, i_new],
    'games by kickoff, then teams oldest first, got ' || v::text;
  assert v -> 0 ->> 'kind' = 'booking' and (v -> 0 -> 'game' ->> 'shareCents')::integer = 445
    and (v -> 0 -> 'game' ->> 'bookingId')::uuid = soon.booking, 'a game with his share in cents';
  assert v -> 0 -> 'from' ->> 'firstName' = 'Panos', 'who sent it';
  assert v -> 2 ->> 'kind' = 'team' and v -> 2 -> 'team' ->> 'name' = 'Latsia FC'
    and v -> 2 -> 'from' ->> 'firstName' = 'Giorgos', 'a team invite with its team and sender';
  -- As get_public_profile: an adult never sees a minor, so a minor's invite names nobody.
  assert v -> 3 -> 'from' = '{"id": null, "username": null, "firstName": null}'::jsonb,
    'a minor, seen by an adult: nobody, got ' || (v -> 3)::text;
  -- Another minor sees a minor's first name only, never the username.
  perform tests.i1_team_invite(t_new, minor, teen);
  v := tests.i1_waiting(teen);
  assert v -> 0 -> 'from' ->> 'firstName' = 'Kid' and v -> 0 -> 'from' -> 'username' = 'null'::jsonb,
    'a hidden minor: first name only, got ' || (v -> 0)::text;

  -- He blocked the captain: the invite still waits, its sender named nobody.
  insert into public.blocked_users (blocker_id, blocked_id) values (me, captain);
  v := tests.i1_waiting(me);
  assert v -> 2 -> 'from' = '{"id": null, "username": null, "firstName": null}'::jsonb,
    'a blocked sender is nobody, got ' || (v -> 2)::text;

  assert jsonb_array_length(tests.i1_waiting(other)) = 1, 'the other player sees only his own';
  assert jsonb_array_length(tests.i1_waiting(tests.i1_user('Nobody'))) = 0, 'nothing waiting: an empty list';
  perform tests.set_claims('authenticated', null);
  assert tests.error_of('select public.my_waiting_invites()') = 'not_authenticated', 'signed out';
  perform tests.act_as_anon();
  assert tests.error_of('select public.my_waiting_invites()') is not null, 'anon refused';
  perform tests.act_as_postgres();
end $$;

-- ---- 7. decline_invite tells the inviter -------------------------------------------------------
do $$
declare
  b record := tests.i1_book();
  me uuid := tests.i1_user('Andreas');
  quiet uuid := tests.i1_user('Quiet');
  captain uuid := tests.i1_user('Giorgos');
  t uuid := tests.create_team('Latsia FC');
  i_game uuid;
  i_team uuid;
  v_body text;
  -- A game on the 5th of a month: the day has no leading zero ("Sat 5 Dec").
  v_day date := (date_trunc('month', tests.cyprus_today() + 40) + interval '4 days')::date;
begin
  insert into public.push_tokens (profile_id, token, platform) values (b.booker, 'ExponentPushToken[i1-booker]', 'ios');
  insert into public.push_tokens (profile_id, token, platform) values (captain, 'ExponentPushToken[i1-captain]', 'ios');

  i_game := tests.i1_game_invite(b.booking, b.booker, me);
  update public.venue_bookings set booking_day = v_day where id = b.booking;
  perform tests.act_as(me);
  perform public.decline_invite(i_game);
  perform tests.act_as_postgres();
  assert tests.i1_notified(b.booker, 'booking_invite_declined') = 1, 'the inviter is told once about the game';
  select body into v_body from public.notifications where profile_id = b.booker and type = 'booking_invite_declined';
  assert v_body = format('Andreas declined your game invite for %s 5 %s at 12:00.', to_char(v_day, 'Dy'), to_char(v_day, 'Mon')),
    'the words, "5" with no leading zero, got ' || v_body;
  -- N4c-1a: the values the words are built from, and the marker.
  assert (select data from public.notifications where profile_id = b.booker and type = 'booking_invite_declined')
         @> jsonb_build_object('words', 'values', 'name', 'Andreas', 'day', to_char(v_day, 'YYYY-MM-DD'), 'time', '12:00'),
    'N4c-1a values, got ' || (select data::text from public.notifications where profile_id = b.booker and type = 'booking_invite_declined');
  assert exists (select 1 from public.notification_deliveries d join public.notifications n on n.id = d.notification_id
                 where n.profile_id = b.booker and n.type = 'booking_invite_declined'), 'and pushed';

  i_team := tests.i1_team_invite(t, captain, me);
  perform tests.act_as(me);
  perform public.decline_invite(i_team);
  perform tests.act_as_postgres();
  assert tests.i1_notified(captain, 'team_invite_declined') = 1, 'the captain is told once about the team';
  assert (select body from public.notifications where profile_id = captain and type = 'team_invite_declined')
    = 'Andreas declined to join Latsia FC.', 'the team words';
  assert (select (data ->> 'words', data ->> 'name', data ->> 'team') from public.notifications
          where profile_id = captain and type = 'team_invite_declined') = ('values'::text, 'Andreas'::text, 'Latsia FC'::text),
    'N4c-1b values for the team decline';

  -- Turned off: still in his list, never pushed.
  insert into public.notification_settings (profile_id, type, enabled) values (captain, 'team_invite_declined', false);
  i_team := tests.i1_team_invite(t, captain, quiet);
  perform tests.act_as(quiet);
  perform public.decline_invite(i_team);
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.notification_deliveries d join public.notifications n on n.id = d.notification_id
                     where n.profile_id = captain and n.type = 'team_invite_declined' and n.body like 'Quiet%'),
    'switched off: no push';
  assert not (select always_sent from public.notification_types where type = 'booking_invite_declined')
    and not (select always_sent from public.notification_types where type = 'team_invite_declined'),
    'both kinds can be turned off';

  -- Still only for the invited player, still once.
  assert tests.error_as(me, format('select public.decline_invite(%L)', i_team)) = 'not_your_invite', 'someone else''s invite';
  assert tests.error_as(quiet, format('select public.decline_invite(%L)', i_team)) = 'invite_not_pending', 'answered once';
end $$;

-- ---- 8. Grants -----------------------------------------------------------------------------------
do $$
begin
  assert not has_function_privilege('anon', 'public.preview_invite_link(text)', 'execute'), 'anon: preview';
  assert not has_function_privilege('anon', 'public.accept_invite_link(text, text)', 'execute'), 'anon: accept';
  assert not has_function_privilege('anon', 'public.my_waiting_invites()', 'execute'), 'anon: waiting';
  assert has_function_privilege('authenticated', 'public.my_waiting_invites()', 'execute'), 'authenticated: waiting';
  assert not has_function_privilege('authenticated', 'public.invite_share_cents(public.venue_bookings, uuid, uuid)', 'execute'),
    'internal: share';
  assert not has_function_privilege('authenticated', 'public.befriend_by_link_internal(uuid, uuid)', 'execute'),
    'internal: befriend';
  assert not has_function_privilege('authenticated', 'public.invite_link_checked(text)', 'execute'), 'internal: checks';
end $$;

rollback;
