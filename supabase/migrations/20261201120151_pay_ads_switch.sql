-- One switch for ads (decided by Panos, 1 December). AdMob hasn't approved
-- Futty's account yet (it's resubmitted once the app is live in the stores),
-- so no ad can show. Until a founder switches app_rules.ads_live on:
--
--   * my_ad_settings() says ads_allowed: false for everyone, so the app never
--     starts the Mobile Ads SDK or the consent form, shows no banner and
--     loads no reward video (lib/ads.ts, lib/rewarded-ad.ts);
--   * it also returns ads_live, so the app hides what only makes sense with
--     ads: the Watch card in Futty Games and the Premium Plus offer ("no
--     ads"). A player already on Premium Plus keeps it.
--
-- Switched on, every answer is as before, with no app build:
--   update public.app_rules set ads_live = true;
-- app_rules_record_change keeps the change, with what it was, in
-- app_rules_history.

alter table public.app_rules
  add column ads_live boolean not null default false;

-- From its latest definition (20261127120656_pay_g4a_ad_settings.sql); the
-- only change is ads_live.
create or replace function public.my_ad_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_dob date;
  v_live boolean := (public.app_rules_now()).ads_live;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  select p.date_of_birth into v_dob from public.profiles p where p.id = v_me;
  return jsonb_build_object(
    'ads_live', v_live,
    'ads_allowed', v_live and public.ads_allowed(v_me),
    'under_age', v_dob is null or public.is_minor_dob(v_dob)
  );
end;
$$;

revoke all on function public.my_ad_settings() from public, anon;
grant execute on function public.my_ad_settings() to authenticated, service_role;
