-- Release with the demo venue (decided by Panos, 1 December): release_check
-- passes with a signed live venue or the demo venue, never flags the demo
-- venue as an unsigned live venue, and checks the demo account sees it and
-- reaches its payment screen with Pay at venue as the only way to pay.
-- release_unlive_unsigned never switches it off.
begin;

do $$
declare
  v_demo uuid := tests.create_venue();
  v_review uuid := tests.create_user('release-demo@futty.test');
  v_result jsonb;
  v_count integer;
begin
  -- Only the test's venues: every other venue is switched off.
  update public.venues set is_live = false where id <> v_demo;
  update public.venues set is_demo = true, is_live = true, signed_at = null where id = v_demo;
  update public.profiles set app_review = true where id = v_review;

  -- Only the demo venue, as 'everyone' and as 'review': passes.
  perform tests.act_as_service_role();
  v_result := public.release_check('release-demo@futty.test');
  perform tests.act_as_postgres();
  assert (v_result ->> 'ok')::boolean, format('passes with only the demo venue, got %s', v_result);
  assert not (v_result -> 'problems') @> '[{"problem": "unsigned_venue_live"}]', 'the demo venue is not an unsigned live venue';
  assert (v_result -> 'demo' ->> 'venue_id')::uuid = v_demo, format('it checked the demo venue, got %s', v_result);
  assert (v_result -> 'demo' -> 'ways') = '["pay_at_venue"]'::jsonb, format('Pay at venue only, got %s', v_result);

  update public.app_rules set demo_venue_visibility = 'review';
  perform tests.act_as_service_role();
  v_result := public.release_check('release-demo@futty.test');
  perform tests.act_as_postgres();
  assert (v_result ->> 'ok')::boolean, format('the review account sees it with ''review'', got %s', v_result);

  -- 'review' and a demo account without app_review: it can't see the demo venue.
  update public.profiles set app_review = false where id = v_review;
  perform tests.act_as_service_role();
  v_result := public.release_check('release-demo@futty.test');
  perform tests.act_as_postgres();
  assert not (v_result ->> 'ok')::boolean, 'fails when the demo account cannot see it';
  assert (v_result -> 'problems') @> '[{"problem": "demo_cannot_see_demo_venue"}]', format('says so, got %s', v_result);
  update public.profiles set app_review = true where id = v_review;

  -- Without the demo venue and with no signed venue: fails.
  update public.venues set is_demo = false, is_live = false where id = v_demo;
  perform tests.act_as_service_role();
  v_result := public.release_check('release-demo@futty.test');
  perform tests.act_as_postgres();
  assert not (v_result ->> 'ok')::boolean, format('fails with neither, got %s', v_result);
  assert (v_result -> 'problems') @> '[{"problem": "no_signed_venue"}]', format('no venue to book, got %s', v_result);

  -- release_unlive_unsigned leaves the demo venue live, and switches off an
  -- unsigned venue as before.
  update public.venues set is_demo = true, is_live = true where id = v_demo;
  update public.venues set is_live = true, signed_at = null
  where id = (select id from public.venues where id <> v_demo order by id limit 1);
  perform tests.act_as_service_role();
  v_count := public.release_unlive_unsigned();
  perform tests.act_as_postgres();
  assert v_count = 1, format('one unsigned venue switched off, got %s', v_count);
  assert (select is_live from public.venues where id = v_demo), 'the demo venue stays live';
end $$;

select 'pay demo venue release passed' as result;

rollback;
