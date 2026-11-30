-- get_public_profiles follow-up (decided by Panos, 30 November).
--
-- 1. assert_age_ok first: a player with no date of birth (needs_dob) or under
--    14 (too_young) is refused, as by every other player function (A1).
-- 2. A deleted account reads as "Former player", exactly as messages show it
--    (profile_is_deleted, message_display_name), with no username, avatar or
--    XP.
-- 3. Across a block either way (blocked_between): the display name and avatar
--    only; username and XP are null. You always see yourself in full.
-- 4. Unchanged: it still accepts any ids, and a minor's name is the first name
--    only to everyone but themselves (A5, name_hidden).
--
-- With no caller it now returns no rows, as get_public_profile does since S22
-- (20261130005342_match_s22_followup.sql). Anon still can't call it.
--
-- Latest: 20261129170554_match_s18b_avatar_player.sql. Same signature,
-- columns and order; now plpgsql for assert_age_ok. Re-created with create or
-- replace, so the grants stay as they are (restated).
create or replace function public.get_public_profiles(p_profile_ids uuid[])
 RETURNS TABLE(id uuid, username text, full_name text, xp integer, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
begin
  perform public.assert_age_ok();
  return query
  select p.id,
    case when x.gone or x.blocked or public.name_hidden(p.id, p.date_of_birth) then null else p.username end,
    case
      when x.gone then public.message_display_name(p.id)
      when public.name_hidden(p.id, p.date_of_birth) then public.minor_first_name(p.first_name, p.full_name)
      else p.full_name
    end,
    case when x.gone or x.blocked then null else p.xp end,
    case when x.gone then null else p.avatar_style end,
    case when x.gone then null else p.avatar_kit_colour end,
    case when x.gone then null else p.avatar_number end,
    case when x.gone then null else p.avatar_illustration end,
    case when x.gone then null else p.avatar_player end
  from public.profiles p
  cross join lateral (
    select public.profile_is_deleted(p.id) as gone,
           p.id <> v_me and public.blocked_between(v_me, p.id) as blocked
  ) x
  where v_me is not null
    and p.id = any(p_profile_ids);
end;
$function$;

revoke all on function public.get_public_profiles(uuid[]) from public, anon;
grant execute on function public.get_public_profiles(uuid[]) to authenticated, service_role;
