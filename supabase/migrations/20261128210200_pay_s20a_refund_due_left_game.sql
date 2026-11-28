-- Follow-up to #249 (Panos and Dimitris, 28 November): a share waiting for its
-- refund (refund_due) counts as left the game, alongside refunded, credited
-- and forfeited. Inviting him is refused with player_left_game, and Invite a
-- team / Invite all friends skip him (both call this function).
--
-- Re-created from its latest definition
-- (20261128200000_pay_s20a_booking_invites.sql:184-210); only 'refund_due' is
-- added to the left-the-game list. create or replace keeps its grants
-- (service_role only).

-- Why p_profile can't be invited to p_booking (already in, already invited,
-- left the game), or null. Only an ACTIVE share counts as already in: a
-- lapsed player (cancelled, never paid) can be invited again. A player who
-- left after paying (refunded, credited, forfeited or refund_due) can't
-- rejoin (player_left_game; Panos, 27 November, for now).
create or replace function public.booking_invitee_refusal(p_booking_id uuid, p_inviter uuid, p_profile uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_profile = p_inviter
         or exists (select 1 from public.booking_payment_shares s
                    where s.booking_id = p_booking_id and s.profile_id = p_profile
                      and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due'))
      then 'already_in_booking'
    when exists (select 1 from public.booking_payment_shares s
                 where s.booking_id = p_booking_id and s.profile_id = p_profile
                   and s.status in ('refunded', 'credited', 'forfeited', 'refund_due'))
      then 'player_left_game'
    when exists (select 1 from public.invites i
                 where i.kind = 'booking' and i.booking_id = p_booking_id and i.invited_profile_id = p_profile
                   and i.status = 'pending')
      then 'already_invited'
  end;
$$;
