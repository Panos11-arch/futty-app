-- R1: search suggestions while typing, for players and teams.
--
-- search_players: re-created from its latest definition
-- (20261129170554_match_s18b_avatar_player.sql). Changes only:
--   * one character is allowed: it matches the start of the username or the
--     start of any word of the name the caller sees; 2+ characters behave as
--     before (username prefix, or anywhere in the name);
--   * order: friends first, then matches at the start, then the rest, then by
--     name;
--   * p_limit (default 20, at most 20) and is_friend.
-- Same visibility as before: community_player_visible (blocks either way,
-- same age group, no deleted accounts), name_hidden, never yourself.
--
-- search_teams: new. Non-deleted teams by name (1 character: start of any
-- word; 2+: anywhere), my teams first, then teams I follow, then by name.
-- Every signed-in player can already read every team (RLS "Authenticated
-- users can read teams" using (true)), so this returns nothing new; deleted
-- teams are left out.

-- search_players (latest: 20261129170554_match_s18b_avatar_player.sql) --------

drop function public.search_players(text);

create function public.search_players(p_query text, p_limit integer default 20)
 RETURNS TABLE(id uuid, username text, full_name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb, is_friend boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_q text := trim(coalesce(p_query, ''));
  v_like text;
  v_one boolean;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 20);
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if char_length(v_q) < 1 then
    return;
  end if;
  v_one := char_length(v_q) = 1;
  v_like := replace(replace(replace(left(v_q, 50), '\', '\\'), '%', '\%'), '_', '\_');

  return query
    select c.id, c.username, c.full_name,
           c.avatar_style, c.avatar_kit_colour, c.avatar_number, c.avatar_illustration, c.avatar_player,
           c.is_friend
    from (
      select p.id,
             case when public.name_hidden(p.id, p.date_of_birth) then null else p.username end as username,
             public.community_display_name(p) as full_name,
             p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player,
             public.are_friends(v_me, p.id) as is_friend
      from public.profiles p
      where p.username is not null
        and p.id <> v_me
        and public.community_player_visible(v_me, p.id)
    ) c
    -- c.username is null when the name is hidden, so a hidden username never matches.
    where c.username ilike v_like || '%'
       or c.full_name ilike v_like || '%'
       or (v_one and c.full_name ilike '% ' || v_like || '%')
       or (not v_one and c.full_name ilike '%' || v_like || '%')
    order by c.is_friend desc,
             (coalesce(c.username ilike v_like || '%', false) or c.full_name ilike v_like || '%') desc,
             c.full_name, c.id
    limit v_limit;
end;
$function$;

revoke all on function public.search_players(text, integer) from public, anon;
grant execute on function public.search_players(text, integer) to authenticated, service_role;

-- search_teams (new) ---------------------------------------------------------

create function public.search_teams(p_query text, p_limit integer default 20)
 RETURNS TABLE(id uuid, name text, city text, kit_colour text, is_member boolean, is_followed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_q text := trim(coalesce(p_query, ''));
  v_like text;
  v_one boolean;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 20);
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if char_length(v_q) < 1 then
    return;
  end if;
  v_one := char_length(v_q) = 1;
  v_like := replace(replace(replace(left(v_q, 50), '\', '\\'), '%', '\%'), '_', '\_');

  return query
    select t.id, t.name, t.city, t.kit_colour,
           exists (select 1 from public.team_members m where m.team_id = t.id and m.profile_id = v_me),
           exists (select 1 from public.user_follows f
                   where f.follower_id = v_me and f.target_type = 'team' and f.target_id = t.id)
    from public.teams t
    where t.deleted_at is null
      and (case when v_one
                then t.name ilike v_like || '%' or t.name ilike '% ' || v_like || '%'
                else t.name ilike '%' || v_like || '%' end)
    order by 5 desc, 6 desc, t.name, t.id
    limit v_limit;
end;
$function$;

revoke all on function public.search_teams(text, integer) from public, anon;
grant execute on function public.search_teams(text, integer) to authenticated, service_role;
