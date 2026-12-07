-- N3b: public venue reviews (05-product.md section 17, decisions by Panos on
-- 6 December). A comment left in "How was the game?" shows on the venue page
-- once it has passed the same text check as Community posts; the venue's
-- staff can reply (one reply per review, checked the same way), anyone signed
-- in can report a review or a reply, and the founders hide or restore them.
--
-- What is a review: a game_feedback row with stars and a comment, whose
-- comment passed the check (text_checked_at), not hidden by the founders,
-- written at or after app_rules.game_feedback_from, by a player who is
-- game_feedback_eligible for that game right now and whose account isn't
-- deleted. On the venue page, blocks hide reviews both ways (as
-- get_public_profile does). On the dashboard (venue_dashboard_reviews) the
-- venue's staff see every review so the venue can read and reply to all its
-- feedback; one between a staff member and a player who blocked each other
-- (either way) shows as "A player" there (Panos, 7 December). Under-18s show
-- as "A player": the server sends no name and no avatar for them.
--
-- Writes of checked text are made only by the review-text Edge Function as
-- the service role, after the text check (supabase/functions/review-text).
-- submit_game_feedback is unchanged: a comment sent straight to it stays
-- unchecked, so it never shows.
--
-- (my call) game_feedback gets an id (reports.context_id is a uuid and the
-- table's key is two columns); venue_review_replies has its own id for the
-- same reason. The app only ever sees these ids, never a profile id.
--
-- Re-created from their latest definitions, word for word apart from the
-- change (the diffs are in the PR):
--   venue_rating             20261205103138_match_game_feedback.sql: hidden
--                            reviews and deleted accounts don't count.
--                            venue_page and venue_weekly_kpis_internal call
--                            it, so they follow without being re-created.
--   reports_bind_target      20261128210100_match_s7b_moderation.sql: the
--                            venue_review and venue_review_reply contexts.
--   report_involves_minor    20261128210100_match_s7b_moderation.sql: a
--                            review by an under-18, or a reply to one.
--   admin_moderation_queue   20261128210100_match_s7b_moderation.sql
--   admin_moderation_item    20261128210100_match_s7b_moderation.sql
--   admin_moderate           20261128210100_match_s7b_moderation.sql: remove
--                            and restore for the two new kinds. The author
--                            gets the existing content_removed notice
--                            ("Your content was removed").
--   moderation_actions target_kind check: the two new kinds.

-- ---- Reviews --------------------------------------------------------------------------

alter table public.game_feedback
  add column id uuid not null default gen_random_uuid(),
  -- When the comment passed the text check. Null: not checked, never shown.
  add column text_checked_at timestamptz,
  -- When the one-off check of comments saved before N3b refused it: never
  -- shown, and never checked again.
  add column text_flagged_at timestamptz,
  -- Set only by the founders (admin_moderate).
  add column hidden_at timestamptz,
  add column hidden_by uuid references public.profiles (id) on delete set null,
  add constraint game_feedback_id_key unique (id),
  add constraint game_feedback_checked_or_flagged check (text_checked_at is null or text_flagged_at is null),
  add constraint game_feedback_hidden_by_check check (hidden_by is null or hidden_at is not null);

comment on column public.game_feedback.text_checked_at is
  'N3b: when the comment passed the text check. Only checked comments show on the venue page.';
comment on column public.game_feedback.text_flagged_at is
  'N3b: when the one-off check of older comments refused this one. It stays hidden and is not checked again.';
comment on column public.game_feedback.hidden_at is
  'N3b: hidden by the founders. A hidden review does not show and does not count in the rating.';

-- ---- The venue's replies ------------------------------------------------------------------

create table public.venue_review_replies (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null,
  profile_id uuid not null,
  venue_id uuid not null references public.venues (id) on delete cascade,
  body text not null check (body = btrim(body) and body <> ''),
  written_by uuid references public.profiles (id) on delete set null,
  text_checked_at timestamptz not null,
  hidden_at timestamptz,
  hidden_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One reply per review; it goes with the review.
  unique (match_id, profile_id),
  foreign key (match_id, profile_id) references public.game_feedback (match_id, profile_id) on delete cascade,
  check (hidden_by is null or hidden_at is not null)
);
create index venue_review_replies_venue_idx on public.venue_review_replies (venue_id);

comment on table public.venue_review_replies is
  'N3b: a venue''s reply to a review, shown under it with the venue''s name. Written only through review-text.';

alter table public.venue_review_replies enable row level security;
revoke all on table public.venue_review_replies from public, anon, authenticated;
grant all on table public.venue_review_replies to service_role;

-- ---- Helpers ------------------------------------------------------------------------------

-- Whether a review shows to p_viewer (decisions 2, 5, 7 and 8).
create function public.venue_review_visible(p_feedback public.game_feedback, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_feedback.stars is not null
     and p_feedback.comment is not null
     and p_feedback.text_checked_at is not null
     and p_feedback.hidden_at is null
     and p_feedback.created_at >= (select r.game_feedback_from from public.app_rules r where r.id)
     and not public.profile_is_deleted(p_feedback.profile_id)
     and public.game_feedback_eligible(p_feedback.match_id, p_feedback.profile_id)
     and (p_viewer is null or p_viewer = p_feedback.profile_id
          or not public.blocked_between(p_viewer, p_feedback.profile_id));
$$;

-- One review as the app sees it: a first name for adults ("A player" in the
-- app when name is null, for under-18s), the avatar's look for adults only
-- (the five avatar columns; avatar_player holds only six look choices, never
-- a name or an id: profiles_avatar_player_check), never a profile id, birth
-- date or surname. p_anonymous: shown as "A player" whatever the age (the
-- dashboard, for a review between players who blocked each other), and not
-- reportable from there (a report needs the review to show to the reporter).
create function public.venue_review_json(p_feedback public.game_feedback, p_viewer uuid, p_anonymous boolean)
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
    'can_report', p_viewer is distinct from p_feedback.profile_id and not p_anonymous,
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

-- ---- The rating ---------------------------------------------------------------------------

-- venue_rating, re-created from 20261205103138_match_game_feedback.sql.
-- Added: a review the founders hid doesn't count (decision 5), nor does a
-- deleted account's (decision 8; (my call) also for a soft-deleted one).
create or replace function public.venue_rating(p_venue_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when count(*) >= (select r.venue_rating_min_count from public.app_rules r where r.id)
              then jsonb_build_object('average', round(avg(f.stars)::numeric, 1), 'count', count(*)) end
  from public.game_feedback f
  where f.venue_id = p_venue_id and f.stars is not null
    and f.hidden_at is null
    and not public.profile_is_deleted(f.profile_id)
    and public.game_feedback_eligible(f.match_id, f.profile_id);
$$;

-- ---- App-facing -------------------------------------------------------------------------

-- The venue's reviews, newest first, p_limit at a time (1 to 50) before
-- p_before. Signed-in only, for the venues venue_page shows.
-- {can_reply, reviews: [...], has_more}; can_reply is true for the venue's
-- staff. Blocks hide reviews both ways here; the dashboard reads
-- venue_dashboard_reviews instead.
create function public.venue_reviews(p_venue_id uuid, p_before timestamptz, p_limit integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_rows jsonb;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if not public.venue_visible(p_venue_id) then
    raise exception 'venue_not_found';
  end if;

  with shown as (
    select f from public.game_feedback f
    where f.venue_id = p_venue_id
      and (p_before is null or f.created_at < p_before)
      and public.venue_review_visible(f, v_uid)
    order by f.created_at desc, f.id desc
    limit v_limit + 1
  ),
  numbered as (
    select s.f, row_number() over (order by (s.f).created_at desc, (s.f).id desc) as n from shown s
  )
  select coalesce(jsonb_agg(public.venue_review_json(x.f, v_uid, false) order by x.n) filter (where x.n <= v_limit), '[]'),
         count(*)
  into v_rows, v_count
  from numbered x;

  return jsonb_build_object(
    'can_reply', public.is_venue_staff(p_venue_id, v_uid),
    'reviews', v_rows,
    'has_more', v_count > v_limit);
end;
$$;

-- The dashboard's reviews, for the venue's staff only (anyone else:
-- not_found): every review of the venue, newest first, p_limit at a time
-- (1 to 50) before p_before, blocks or not, so the venue can read and reply
-- to all its feedback. A review between this staff member and a player who
-- blocked each other (either way) shows as "A player", with no name and no
-- avatar (Panos, 7 December). The same shape as venue_reviews.
create function public.venue_dashboard_reviews(p_venue_id uuid, p_before timestamptz, p_limit integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_rows jsonb;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id, v_uid) then
    raise exception 'not_found';
  end if;

  with shown as (
    select f from public.game_feedback f
    where f.venue_id = p_venue_id
      and (p_before is null or f.created_at < p_before)
      and public.venue_review_visible(f, null)
    order by f.created_at desc, f.id desc
    limit v_limit + 1
  ),
  numbered as (
    select s.f, row_number() over (order by (s.f).created_at desc, (s.f).id desc) as n from shown s
  )
  select coalesce(jsonb_agg(
           public.venue_review_json(x.f, v_uid, public.blocked_between(v_uid, (x.f).profile_id))
           order by x.n) filter (where x.n <= v_limit), '[]'),
         count(*)
  into v_rows, v_count
  from numbered x;

  return jsonb_build_object('can_reply', true, 'reviews', v_rows, 'has_more', v_count > v_limit);
end;
$$;

-- Whether the caller's review would show their first name (decision 1): the
-- line under the comment field. Under-18s: false ("without your name").
create function public.my_review_shows_name()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  return not public.is_minor(auth.uid());
end;
$$;

-- The venue's staff delete their reply. Anyone else: not_found.
create function public.delete_venue_review_reply(p_review_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_feedback public.game_feedback;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select f.* into v_feedback from public.game_feedback f where f.id = p_review_id;
  if not found or not public.is_venue_staff(v_feedback.venue_id, v_uid) then
    raise exception 'not_found';
  end if;
  delete from public.venue_review_replies rr
  where rr.match_id = v_feedback.match_id and rr.profile_id = v_feedback.profile_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

-- ---- For review-text (service role) ---------------------------------------------------------

-- The checks submit_game_feedback makes, before the text check.
create function public.game_feedback_precheck_internal(
  p_profile_id uuid, p_match_id uuid, p_stars integer, p_comment text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_venue_id uuid;
  v_comment text := nullif(btrim(p_comment), '');
begin
  if p_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  v_venue_id := public.game_feedback_check(p_match_id, p_profile_id);
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'invalid_stars';
  end if;
  if char_length(v_comment) > (select r.game_feedback_comment_max from public.app_rules r where r.id) then
    raise exception 'comment_too_long';
  end if;
  return v_venue_id;
end;
$$;

-- The answer, after its comment passed the text check: as submit_game_feedback,
-- with text_checked_at set. Returns {google_review_url}.
create function public.submit_checked_game_feedback_internal(
  p_profile_id uuid, p_match_id uuid, p_stars integer, p_comment text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_venue_id uuid := public.game_feedback_precheck_internal(p_profile_id, p_match_id, p_stars, p_comment);
  v_comment text := nullif(btrim(p_comment), '');
begin
  insert into public.game_feedback (match_id, profile_id, venue_id, stars, comment, text_checked_at)
  values (p_match_id, p_profile_id, v_venue_id, p_stars, v_comment, case when v_comment is not null then now() end)
  on conflict do nothing;
  if not found then
    raise exception 'already_answered';
  end if;
  return jsonb_build_object('google_review_url', (select v.google_review_url from public.venues v where v.id = v_venue_id));
end;
$$;

-- Before a reply is checked: the caller is that venue's staff, the review
-- shows on the dashboard (blocks or not: the venue replies to all its
-- feedback, Panos, 7 December), and a reply the founders hid can't be edited
-- ((my call): not_found). The reply is at most game_feedback_comment_max long
-- (Anghelo, 6 December: the same limit as comments).
create function public.venue_review_reply_check_internal(p_profile_id uuid, p_review_id uuid, p_body text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_feedback public.game_feedback;
  v_body text := nullif(btrim(p_body), '');
begin
  if p_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  select f.* into v_feedback from public.game_feedback f where f.id = p_review_id;
  if not found
     or not public.is_venue_staff(v_feedback.venue_id, p_profile_id)
     or not public.venue_review_visible(v_feedback, null)
     or exists (select 1 from public.venue_review_replies rr
                where rr.match_id = v_feedback.match_id and rr.profile_id = v_feedback.profile_id
                  and rr.hidden_at is not null) then
    raise exception 'not_found';
  end if;
  if v_body is null then
    raise exception 'reply_empty';
  end if;
  if char_length(v_body) > (select r.game_feedback_comment_max from public.app_rules r where r.id) then
    raise exception 'reply_too_long';
  end if;
end;
$$;

-- The reply, after it passed the text check: written or edited. Returns its id.
create function public.save_venue_review_reply_internal(p_profile_id uuid, p_review_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_feedback public.game_feedback;
  v_id uuid;
begin
  perform public.venue_review_reply_check_internal(p_profile_id, p_review_id, p_body);
  select f.* into v_feedback from public.game_feedback f where f.id = p_review_id;
  insert into public.venue_review_replies (match_id, profile_id, venue_id, body, written_by, text_checked_at)
  values (v_feedback.match_id, v_feedback.profile_id, v_feedback.venue_id, btrim(p_body), p_profile_id, now())
  on conflict (match_id, profile_id) do update
    set body = excluded.body, written_by = excluded.written_by,
        text_checked_at = excluded.text_checked_at, updated_at = now()
    where public.venue_review_replies.hidden_at is null
  returning id into v_id;
  if v_id is null then
    raise exception 'not_found';
  end if;
  return v_id;
end;
$$;

-- The one-off check of comments saved before N3b (Panos runs it once after
-- deploying): founders only. The oldest unchecked comments, p_limit at a time
-- (1 to 100). A comment refused once (text_flagged_at) is never returned again.
create function public.unchecked_review_comments_internal(p_admin_id uuid, p_limit integer)
returns table (id uuid, comment text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_admin_id is null or not exists (select 1 from public.app_admins a where a.profile_id = p_admin_id) then
    raise exception 'not_admin';
  end if;
  return query
    select f.id, f.comment
    from public.game_feedback f
    where f.comment is not null and f.text_checked_at is null and f.text_flagged_at is null
    order by f.created_at, f.id
    limit greatest(1, least(coalesce(p_limit, 20), 100));
end;
$$;

-- How many are left for the one-off check.
create function public.unchecked_review_comments_count_internal(p_admin_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_admin_id is null or not exists (select 1 from public.app_admins a where a.profile_id = p_admin_id) then
    raise exception 'not_admin';
  end if;
  return (select count(*)::integer from public.game_feedback f
          where f.comment is not null and f.text_checked_at is null and f.text_flagged_at is null);
end;
$$;

-- The one-off check's verdict on one comment. Passed: it can show. Refused:
-- text_flagged_at is set (it stays hidden and is never checked again) and the
-- founders get one auto_text flag ((my call), as a refused post does). A
-- comment already decided is left alone, so a second call adds no flag.
create function public.mark_review_comment_checked_internal(
  p_admin_id uuid, p_review_id uuid, p_passed boolean, p_details jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile uuid;
  v_comment text;
begin
  if p_admin_id is null or not exists (select 1 from public.app_admins a where a.profile_id = p_admin_id) then
    raise exception 'not_admin';
  end if;
  if p_passed then
    update public.game_feedback set text_checked_at = now()
    where id = p_review_id and text_checked_at is null and text_flagged_at is null;
  else
    update public.game_feedback set text_flagged_at = now()
    where id = p_review_id and text_checked_at is null and text_flagged_at is null
    returning profile_id, comment into v_profile, v_comment;
    if v_profile is not null then
      perform public.record_check_flag(v_profile, 'auto_text',
        coalesce(p_details, '{}') || jsonb_build_object('text', v_comment, 'kind', 'review'));
    end if;
  end if;
end;
$$;

-- ---- Reports ------------------------------------------------------------------------------

-- reports_bind_target, re-created from 20261128210100_match_s7b_moderation.sql.
-- Added: venue_review (the reported player is the reviewer) and
-- venue_review_reply (the staff member who wrote it); the reporter must see it.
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
    if not found or not public.venue_review_visible(v_feedback, new.reporter_id) then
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

-- report_involves_minor, re-created from 20261128210100_match_s7b_moderation.sql.
-- Added: a review by an under-18, or a reply to one.
create or replace function public.report_involves_minor(p_report public.reports)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_minor(p_report.reporter_id)
      or (p_report.reported_user_id is not null and public.is_minor(p_report.reported_user_id))
      or (p_report.context = 'fixture_chat' and p_report.context_id is not null
          and public.fixture_has_minor_captain(p_report.context_id))
      or (p_report.context = 'team' and p_report.context_id is not null and exists (
            select 1 from public.team_members tm
            where tm.team_id = p_report.context_id and public.is_minor(tm.profile_id)))
      or (p_report.context = 'post' and p_report.context_id is not null and exists (
            select 1 from public.posts p
            where p.id = p_report.context_id and (p.community = 'minor' or public.is_minor(p.author_id))))
      or (p_report.context = 'comment' and p_report.context_id is not null and exists (
            select 1 from public.post_comments c
            where c.id = p_report.context_id and (c.community = 'minor' or public.is_minor(c.author_id))))
      or (p_report.context = 'venue_review' and p_report.context_id is not null and exists (
            select 1 from public.game_feedback f
            where f.id = p_report.context_id and public.is_minor(f.profile_id)))
      or (p_report.context = 'venue_review_reply' and p_report.context_id is not null and exists (
            select 1 from public.venue_review_replies rr
            where rr.id = p_report.context_id and public.is_minor(rr.profile_id)));
$$;

-- ---- Moderation -------------------------------------------------------------------------

alter table public.moderation_actions
  drop constraint moderation_actions_target_kind_check,
  add constraint moderation_actions_target_kind_check
    check (target_kind in ('post', 'comment', 'profile', 'flag', 'report', 'venue_review', 'venue_review_reply'));

-- admin_moderation_queue, re-created from 20261128210100_match_s7b_moderation.sql.
-- Added: hidden and preview for venue_review and venue_review_reply.
create or replace function public.admin_moderation_queue()
returns table (
  target_kind text,
  target_id uuid,
  source text,
  subject_id uuid,
  subject_name text,
  report_count integer,
  reasons text[],
  urgent boolean,
  hidden boolean,
  preview text,
  oldest_at timestamptz,
  age_hours integer,
  over_12h boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_app_admin();
  return query
    with groups as (
      select r.context, coalesce(r.context_id, r.reported_user_id) as item_id,
             max(r.reported_user_id::text)::uuid as subject,
             count(distinct r.reporter_id)::integer as n,
             array_agg(r.reason order by r.created_at) as why,
             bool_or(r.urgent) as is_urgent,
             min(r.created_at) as first_at
      from public.reports r
      where r.resolved_at is null and coalesce(r.context_id, r.reported_user_id) is not null
      group by r.context, coalesce(r.context_id, r.reported_user_id)
    ),
    report_items as (
      select g.context, g.item_id, 'report'::text, g.subject,
             g.n, g.why, g.is_urgent,
             case g.context
               when 'post' then (select p.hidden_reason is not null from public.posts p where p.id = g.item_id)
               when 'comment' then (select c.hidden_reason is not null from public.post_comments c where c.id = g.item_id)
               when 'venue_review' then (select f.hidden_at is not null from public.game_feedback f where f.id = g.item_id)
               when 'venue_review_reply' then (select rr.hidden_at is not null from public.venue_review_replies rr where rr.id = g.item_id)
               else false
             end,
             case g.context
               when 'post' then (select left(coalesce(p.body, ''), 200) from public.posts p where p.id = g.item_id)
               when 'comment' then (select left(c.body, 200) from public.post_comments c where c.id = g.item_id)
               when 'venue_review' then (select left(coalesce(f.comment, ''), 200) from public.game_feedback f where f.id = g.item_id)
               when 'venue_review_reply' then (select left(rr.body, 200) from public.venue_review_replies rr where rr.id = g.item_id)
             end,
             g.first_at
      from groups g
    ),
    flag_items as (
      select 'flag'::text, f.id, f.kind, f.profile_id, 0, array[]::text[], f.urgent, false,
             left(coalesce(f.details ->> 'text', ''), 200), f.created_at
      from public.moderation_flags f
      where f.resolved_at is null
    ),
    everything (k, id, src, subject, n, why, is_urgent, is_hidden, prev, first_at) as (
      select * from report_items
      union all
      select * from flag_items
    )
    select e.k, e.id, e.src, e.subject,
           (select coalesce(public.community_display_name(pr), 'Player') from public.profiles pr where pr.id = e.subject),
           e.n, e.why, e.is_urgent, coalesce(e.is_hidden, false), e.prev, e.first_at,
           floor(extract(epoch from now() - e.first_at) / 3600)::integer,
           now() - e.first_at > interval '12 hours'
    from everything e
    order by e.is_urgent desc, e.first_at, e.id;
end;
$$;

-- admin_moderation_item, re-created from 20261128210100_match_s7b_moderation.sql.
-- Added: review (with the venue's name) and reply (with the review it answers).
create or replace function public.admin_moderation_item(p_target_kind text, p_target_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_app_admin();
  return jsonb_build_object(
    'post', (select to_jsonb(p) || jsonb_build_object('photoPaths',
               coalesce((select jsonb_agg(ph.path order by ph.idx) from public.post_photos ph where ph.post_id = p.id), '[]'))
             from public.posts p where p_target_kind = 'post' and p.id = p_target_id),
    'comment', (select to_jsonb(c) from public.post_comments c where p_target_kind = 'comment' and c.id = p_target_id),
    'flag', (select to_jsonb(f) from public.moderation_flags f where p_target_kind = 'flag' and f.id = p_target_id),
    'review', (select to_jsonb(f) || jsonb_build_object('venueName', v.name)
               from public.game_feedback f join public.venues v on v.id = f.venue_id
               where p_target_kind = 'venue_review' and f.id = p_target_id),
    'reply', (select to_jsonb(rr) || jsonb_build_object('venueName', v.name, 'reviewComment', f.comment,
                                                        'reviewStars', f.stars)
              from public.venue_review_replies rr
              join public.venues v on v.id = rr.venue_id
              join public.game_feedback f on f.match_id = rr.match_id and f.profile_id = rr.profile_id
              where p_target_kind = 'venue_review_reply' and rr.id = p_target_id),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'reporterId', r.reporter_id, 'reason', r.reason,
                                          'urgent', r.urgent, 'createdAt', r.created_at, 'resolvedAt', r.resolved_at)
                       order by r.created_at)
      from public.reports r
      where coalesce(r.context_id, r.reported_user_id) = p_target_id), '[]'),
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object('adminId', a.admin_id, 'action', a.action, 'reason', a.reason,
                                          'until', a.until, 'createdAt', a.created_at)
                       order by a.created_at)
      from public.moderation_actions a
      where a.target_id = p_target_id), '[]')
  );
end;
$$;

-- admin_moderate, re-created from 20261128210100_match_s7b_moderation.sql.
-- Added: venue_review and venue_review_reply (remove hides, restore shows
-- again; hiding a review hides its reply too, as a reply shows only under
-- its review). A reply whose writer deleted their account has no subject:
-- it can still be hidden, and no notice is sent.
create or replace function public.admin_moderate(
  p_target_kind text,
  p_target_id uuid,
  p_action text,
  p_reason text,
  p_until timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_reason text := nullif(trim(p_reason), '');
  v_subject uuid;
  v_what text;
  v_action_id uuid;
begin
  if v_reason is null then
    raise exception 'reason_required';
  end if;
  if p_target_kind is null
     or p_target_kind not in ('post', 'comment', 'profile', 'flag', 'report', 'venue_review', 'venue_review_reply') then
    raise exception 'invalid_target';
  end if;
  if p_action is null or p_action not in ('remove', 'restore', 'dismiss', 'warn', 'suspend', 'ban', 'lift') then
    raise exception 'invalid_action';
  end if;

  -- Who the item is about.
  case p_target_kind
    when 'post' then select author_id into v_subject from public.posts where id = p_target_id;
    when 'comment' then select author_id into v_subject from public.post_comments where id = p_target_id;
    when 'profile' then select id into v_subject from public.profiles where id = p_target_id;
    when 'flag' then select profile_id into v_subject from public.moderation_flags where id = p_target_id;
    when 'venue_review' then select profile_id into v_subject from public.game_feedback where id = p_target_id;
    when 'venue_review_reply' then
      if not exists (select 1 from public.venue_review_replies where id = p_target_id) then
        raise exception 'not_found';
      end if;
      select written_by into v_subject from public.venue_review_replies where id = p_target_id;
    when 'report' then
      select r.reported_user_id into v_subject from public.reports r
      where coalesce(r.context_id, r.reported_user_id) = p_target_id and r.reported_user_id is not null
      order by r.created_at limit 1;
  end case;
  if v_subject is null and p_target_kind not in ('report', 'venue_review_reply') then
    raise exception 'not_found';
  end if;
  v_what := case p_target_kind when 'post' then 'post' when 'comment' then 'comment' else 'content' end;

  if p_action in ('remove', 'restore')
     and p_target_kind not in ('post', 'comment', 'venue_review', 'venue_review_reply') then
    raise exception 'invalid_action';
  end if;
  if p_action = 'lift' and p_target_kind <> 'profile' then
    raise exception 'invalid_action';
  end if;
  if p_action in ('warn', 'suspend', 'ban') and v_subject is null then
    raise exception 'not_found';
  end if;
  if p_action = 'suspend' and (p_until is null or p_until <= now()) then
    raise exception 'until_required';
  end if;

  -- The content.
  if p_action = 'remove' then
    if p_target_kind = 'post' then
      update public.posts set hidden_reason = 'admin', hidden_at = now() where id = p_target_id;
    elsif p_target_kind = 'comment' then
      update public.post_comments set hidden_reason = 'admin', hidden_at = now() where id = p_target_id;
    elsif p_target_kind = 'venue_review' then
      update public.game_feedback set hidden_at = now(), hidden_by = v_admin where id = p_target_id;
    else
      update public.venue_review_replies set hidden_at = now(), hidden_by = v_admin where id = p_target_id;
    end if;
  elsif p_action = 'restore' and p_target_kind = 'venue_review' then
    update public.game_feedback set hidden_at = null, hidden_by = null where id = p_target_id;
  elsif p_action = 'restore' and p_target_kind = 'venue_review_reply' then
    update public.venue_review_replies set hidden_at = null, hidden_by = null where id = p_target_id;
  elsif p_action = 'restore' or (p_action = 'dismiss' and p_target_kind in ('post', 'comment')) then
    if p_target_kind = 'post' then
      update public.posts set hidden_reason = null, hidden_at = null
      where id = p_target_id and (p_action = 'restore' or hidden_reason = 'reports');
    else
      update public.post_comments set hidden_reason = null, hidden_at = null
      where id = p_target_id and (p_action = 'restore' or hidden_reason = 'reports');
    end if;
  end if;

  -- The player.
  if p_action = 'suspend' then
    insert into public.account_restrictions (profile_id, kind, until, reason, admin_id)
    values (v_subject, 'suspend', p_until, v_reason, v_admin);
  elsif p_action = 'ban' then
    insert into public.account_restrictions (profile_id, kind, until, reason, admin_id)
    values (v_subject, 'ban', null, v_reason, v_admin);
  elsif p_action = 'lift' then
    update public.account_restrictions set lifted_at = now()
    where profile_id = v_subject and lifted_at is null;
  end if;

  -- The item's reports or flag are dealt with.
  if p_target_kind = 'flag' then
    update public.moderation_flags set resolved_at = now() where id = p_target_id and resolved_at is null;
  else
    update public.reports set resolved_at = now()
    where resolved_at is null
      and (coalesce(context_id, reported_user_id) = p_target_id
           or (p_target_kind = 'profile' and context = 'player' and reported_user_id = p_target_id));
  end if;

  insert into public.moderation_actions (admin_id, target_kind, target_id, subject_id, action, reason, until)
  values (v_admin, p_target_kind, p_target_id, v_subject, p_action, v_reason,
          case when p_action = 'suspend' then p_until end)
  returning id into v_action_id;

  -- The statement of reasons (DSA): what, why, and how to appeal.
  if p_action = 'remove' and v_subject is not null then
    perform public.send_notification(v_subject, 'content_removed', jsonb_build_object(
      'title', initcap(v_what) || ' removed',
      'body', format('Your %s was removed: %s. Appeal: %s', v_what, v_reason, public.moderation_appeal_email()),
      p_target_kind || '_id', p_target_id, 'action_id', v_action_id));
  elsif p_action = 'warn' then
    perform public.send_notification(v_subject, 'account_warned', jsonb_build_object(
      'title', 'Warning',
      'body', format('You broke our community guidelines: %s. Appeal: %s', v_reason, public.moderation_appeal_email()),
      'action_id', v_action_id));
  elsif p_action = 'suspend' then
    perform public.send_notification(v_subject, 'account_restricted', jsonb_build_object(
      'title', 'Account suspended',
      'body', format('You can''t post, comment or like until %s: %s. Appeal: %s',
                     to_char(p_until at time zone 'Asia/Nicosia', 'DD/MM/YYYY HH24:MI'), v_reason,
                     public.moderation_appeal_email()),
      'until', p_until, 'action_id', v_action_id));
  elsif p_action = 'ban' then
    perform public.send_notification(v_subject, 'account_restricted', jsonb_build_object(
      'title', 'Account banned',
      'body', format('You can no longer post, comment or like: %s. Appeal: %s', v_reason, public.moderation_appeal_email()),
      'action_id', v_action_id));
  end if;

  return v_action_id;
end;
$$;

-- ---- Grants -------------------------------------------------------------------------------

revoke all on function public.venue_review_visible(public.game_feedback, uuid) from public, anon, authenticated;
revoke all on function public.venue_review_json(public.game_feedback, uuid, boolean) from public, anon, authenticated;
revoke all on function public.game_feedback_precheck_internal(uuid, uuid, integer, text) from public, anon, authenticated;
revoke all on function public.submit_checked_game_feedback_internal(uuid, uuid, integer, text) from public, anon, authenticated;
revoke all on function public.venue_review_reply_check_internal(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.save_venue_review_reply_internal(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.unchecked_review_comments_internal(uuid, integer) from public, anon, authenticated;
revoke all on function public.unchecked_review_comments_count_internal(uuid) from public, anon, authenticated;
revoke all on function public.mark_review_comment_checked_internal(uuid, uuid, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.venue_review_visible(public.game_feedback, uuid) to service_role;
grant execute on function public.venue_review_json(public.game_feedback, uuid, boolean) to service_role;
grant execute on function public.game_feedback_precheck_internal(uuid, uuid, integer, text) to service_role;
grant execute on function public.submit_checked_game_feedback_internal(uuid, uuid, integer, text) to service_role;
grant execute on function public.venue_review_reply_check_internal(uuid, uuid, text) to service_role;
grant execute on function public.save_venue_review_reply_internal(uuid, uuid, text) to service_role;
grant execute on function public.unchecked_review_comments_internal(uuid, integer) to service_role;
grant execute on function public.unchecked_review_comments_count_internal(uuid) to service_role;
grant execute on function public.mark_review_comment_checked_internal(uuid, uuid, boolean, jsonb) to service_role;

revoke all on function public.venue_reviews(uuid, timestamptz, integer) from public, anon;
revoke all on function public.venue_dashboard_reviews(uuid, timestamptz, integer) from public, anon;
revoke all on function public.my_review_shows_name() from public, anon;
revoke all on function public.delete_venue_review_reply(uuid) from public, anon;
grant execute on function public.venue_reviews(uuid, timestamptz, integer) to authenticated, service_role;
grant execute on function public.venue_dashboard_reviews(uuid, timestamptz, integer) to authenticated, service_role;
grant execute on function public.my_review_shows_name() to authenticated, service_role;
grant execute on function public.delete_venue_review_reply(uuid) to authenticated, service_role;
