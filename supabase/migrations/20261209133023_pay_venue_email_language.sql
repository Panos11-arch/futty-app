-- N4c-2a: the Monday venue email in the venue's language.
--   * Decision 4 (Panos, 8 December): a language setting next to the venue's
--     contact email, Greek by default. The founders' emails
--     (notify-founder-kpis, notify-urgent-reports) stay English.
--   * It lives in venue_report_settings with the contact email (my call: the
--     smallest change, and that table is already staff and service role only,
--     never on the public venues rows). 'el' or 'en'; a venue with no row
--     reads 'el', and every existing row becomes 'el', so venues that get the
--     email today get it in Greek from the next Monday.
--   * Venue > Contact sets it on tap (Dimitris, 9 December) through
--     set_venue_email_language, staff of that venue only.
--   * notify-venue-weekly-report reads it from venue_weekly_reports_due.
--
-- Re-created from their latest definitions (the diff is in the PR):
--   venue_weekly_email_settings (20261206194053_pay_venue_weekly_report): plus email_language.
--   venue_weekly_reports_due    (20261206194053_pay_venue_weekly_report): plus email_language
--                               (its return table changes, so dropped and re-created).

alter table public.venue_report_settings
  add column email_language text not null default 'el' check (email_language in ('el', 'en'));

-- ---- venue_weekly_email_settings: plus the email language -------------------------------

-- Staff: the contact email and whether the weekly email is on. Only here:
-- venue_page is public and never has the email.
create or replace function public.venue_weekly_email_settings(p_venue_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;
  return jsonb_build_object(
    'email', (select s.contact_email from public.venue_report_settings s where s.venue_id = p_venue_id),
    'weekly_report_on', coalesce((select s.weekly_report_on from public.venue_report_settings s
                                  where s.venue_id = p_venue_id), true),
    -- N4c-2a: the weekly email's language, Greek by default (decision 4).
    'email_language', coalesce((select s.email_language from public.venue_report_settings s
                                where s.venue_id = p_venue_id), 'el'));
end;
$$;

revoke all on function public.venue_weekly_email_settings(uuid) from public, anon;
grant execute on function public.venue_weekly_email_settings(uuid) to authenticated, service_role;

-- ---- set_venue_email_language: new ---------------------------------------------------------

-- Staff choose the weekly email's language: 'el' or 'en' (invalid_setting
-- otherwise). Returns the language now saved.
create function public.set_venue_email_language(p_venue_id uuid, p_language text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;
  if p_language is null or p_language not in ('el', 'en') then
    raise exception 'invalid_setting';
  end if;
  insert into public.venue_report_settings (venue_id, email_language) values (p_venue_id, p_language)
  on conflict (venue_id) do update set email_language = excluded.email_language, updated_at = now();
  return p_language;
end;
$$;

revoke all on function public.set_venue_email_language(uuid, text) from public, anon;
grant execute on function public.set_venue_email_language(uuid, text) to authenticated, service_role;

-- ---- venue_weekly_reports_due: plus the email language -----------------------------------

drop function public.venue_weekly_reports_due(date);

-- The venues to send p_week_start's report to: live, not the demo venue,
-- with a contact email, the email on, and not sent yet.
create function public.venue_weekly_reports_due(p_week_start date)
returns table (venue_id uuid, venue_name text, email text, email_language text)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.name, s.contact_email, s.email_language
  from public.venues v
  join public.venue_report_settings s on s.venue_id = v.id
  where v.is_live and not v.is_demo
    and s.contact_email is not null and s.weekly_report_on
    and not exists (select 1 from public.venue_reports_sent r where r.venue_id = v.id and r.week_start = p_week_start)
  order by v.name, v.id;
$$;

revoke all on function public.venue_weekly_reports_due(date) from public, anon, authenticated;
grant execute on function public.venue_weekly_reports_due(date) to service_role;
