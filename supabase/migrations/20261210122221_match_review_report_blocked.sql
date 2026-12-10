-- REVIEW-REPORT: the venue's staff can report a review from a player they
-- blocked, or who blocked them (Panos, 10 December, option b).
--
-- On the dashboard (venue_dashboard_reviews) a review between a staff member
-- and a player who blocked each other, either way, shows as "A player", with
-- no name and no avatar (N3b, Panos, 7 December). Until now that staff member
-- couldn't report it, because a report needed the review to show to the
-- reporter on the venue page (venue_review_visible). From now on the venue's
-- staff can report any review their dashboard shows. The report is stored
-- with the real author (reports.reported_user_id) for the founders. The staff
-- member still sees only "A player": the report is an insert with nothing read
-- back (the only policy on reports is for insert), and its errors name nobody.
--
-- (my call) The staff path also needs the review to pass
-- venue_review_visible(f, null), the dashboard's own filter, so staff can't
-- report a review that is hidden, unchecked or by a deleted account.
-- game_feedback.venue_id is the review's venue, as on the dashboard.
--
-- report_involves_minor is unchanged: the reports_bind_target trigger runs
-- before reports_flag_urgent (alphabetical order of BEFORE INSERT triggers),
-- so a review by an under-18 is still urgent. The public venue page
-- (venue_reviews) is unchanged: it always passes p_anonymous = false, and
-- blocks still hide reviews there both ways. Replies (venue_review_reply) are
-- unchanged.
--
-- Re-created from their latest definitions in
-- 20261206202656_match_n3b_public_reviews.sql, word for word apart from the
-- change (the diffs are in the PR). Signatures unchanged.

-- venue_review_json, re-created from 20261206202656_match_n3b_public_reviews.sql.
-- Changed: can_report no longer depends on p_anonymous, so the dashboard's
-- "A player" rows (a block between this staff member and the reviewer) can
-- be reported. The public page always passes p_anonymous = false.
--
-- One review as the app sees it: a first name for adults ("A player" in the
-- app when name is null, for under-18s), the avatar's look for adults only
-- (the five avatar columns; avatar_player holds only six look choices, never
-- a name or an id: profiles_avatar_player_check), never a profile id, birth
-- date or surname. p_anonymous: shown as "A player" whatever the age (the
-- dashboard, for a review between players who blocked each other).
create or replace function public.venue_review_json(p_feedback public.game_feedback, p_viewer uuid, p_anonymous boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_feedback.id,
    'name', case when p_anonymous or public.is_minor(pr.id) then null
                 else public.minor_first_name(pr.first_name, pr.full_name) end,
    'avatar', case when p_anonymous or public.is_minor(pr.id) then null else jsonb_build_object(
      'avatar_style', pr.avatar_style,
      'avatar_kit_colour', pr.avatar_kit_colour,
      'avatar_number', pr.avatar_number,
      'avatar_illustration', pr.avatar_illustration,
      'avatar_player', pr.avatar_player) end,
    'stars', p_feedback.stars,
    'created_at', p_feedback.created_at,
    'comment', p_feedback.comment,
    'can_report', p_viewer is distinct from p_feedback.profile_id,
    'reply', (
      select jsonb_build_object(
        'id', rr.id,
        'venue_name', v.name,
        'body', rr.body,
        'created_at', rr.created_at,
        'updated_at', rr.updated_at,
        'can_report', p_viewer is distinct from rr.written_by)
      from public.venue_review_replies rr
      join public.venues v on v.id = rr.venue_id
      where rr.match_id = p_feedback.match_id and rr.profile_id = p_feedback.profile_id
        and rr.hidden_at is null))
  from public.profiles pr
  where pr.id = p_feedback.profile_id;
$$;

-- reports_bind_target, re-created from 20261206202656_match_n3b_public_reviews.sql.
-- Changed: a venue_review can also be reported by the staff of the review's
-- venue when their dashboard shows it, blocks or not.
create or replace function public.reports_bind_target()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_feedback public.game_feedback;
begin
  if new.context not in ('post', 'comment', 'venue_review', 'venue_review_reply') then
    return new;
  end if;
  if new.context_id is null then
    raise exception 'report_target_required';
  end if;
  if new.context = 'post' then
    if not public.post_visible_to(new.reporter_id, new.context_id) then
      raise exception 'not_found';
    end if;
    select p.author_id into new.reported_user_id from public.posts p where p.id = new.context_id;
  elsif new.context = 'comment' then
    if not public.comment_visible_to(new.reporter_id, new.context_id) then
      raise exception 'not_found';
    end if;
    select c.author_id into new.reported_user_id from public.post_comments c where c.id = new.context_id;
  elsif new.context = 'venue_review' then
    select f.* into v_feedback from public.game_feedback f where f.id = new.context_id;
    if not found or not (public.venue_review_visible(v_feedback, new.reporter_id)
                         or (public.venue_review_visible(v_feedback, null)
                             and public.is_venue_staff(v_feedback.venue_id, new.reporter_id))) then
      raise exception 'not_found';
    end if;
    new.reported_user_id := v_feedback.profile_id;
  else
    select f.* into v_feedback from public.game_feedback f
    join public.venue_review_replies rr on rr.match_id = f.match_id and rr.profile_id = f.profile_id
    where rr.id = new.context_id and rr.hidden_at is null;
    if not found or not public.venue_review_visible(v_feedback, new.reporter_id) then
      raise exception 'not_found';
    end if;
    select rr.written_by into new.reported_user_id from public.venue_review_replies rr where rr.id = new.context_id;
  end if;
  if new.reported_user_id = new.reporter_id then
    raise exception 'cannot_report_self';
  end if;
  if exists (
    select 1 from public.reports r
    where r.reporter_id = new.reporter_id and r.context = new.context and r.context_id = new.context_id
      and r.resolved_at is null
  ) then
    return null;
  end if;
  return new;
end;
$$;

revoke all on function public.venue_review_json(public.game_feedback, uuid, boolean) from public, anon, authenticated;
grant execute on function public.venue_review_json(public.game_feedback, uuid, boolean) to service_role;
revoke all on function public.reports_bind_target() from public, anon, authenticated;
