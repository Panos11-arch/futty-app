-- No QR check-in anywhere (decided by Panos, 30 November). Venues have no QR
-- codes, so nobody scans one: the app no longer shows a check-in code
-- (get_match_check_in_code) or checks a player in by code
-- (check_in_to_match). Who played is recorded only by the captain's tick
-- (captain_mark_attendance) and the venue's "Mark arrived"
-- (venue_mark_arrived), with their windows unchanged.
--
-- Both functions become internal: service_role only. Nothing is dropped:
-- match_check_in_codes and every match_attendance row (QR ones included)
-- stay, and everything that counts a check-in reads them as before.

revoke all on function public.get_match_check_in_code(uuid) from public, anon, authenticated;
grant execute on function public.get_match_check_in_code(uuid) to service_role;

revoke all on function public.check_in_to_match(uuid, text) from public, anon, authenticated;
grant execute on function public.check_in_to_match(uuid, text) to service_role;
