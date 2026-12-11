-- Share cards (Panos, 11 December): get_match_page gives each side its
-- team's kit colour, so the result card can draw both team avatars. A side
-- with no team (a pickup) and a team made before S20A (no kit) get null.
begin;

do $$
declare
  v_home uuid := tests.create_team('Kit Home');
  v_away uuid := tests.create_team('Kit Away');
  viewer uuid := tests.create_user('kit-viewer@futty.test');
  named uuid;
  pickup uuid;
  v_page jsonb;
begin
  update public.teams set kit_colour = 'kitRed' where id = v_home;
  named := tests.form_match(now() - interval '3 hours', 'confirmed', 3, 1, v_home, v_away);
  pickup := tests.form_match(now() - interval '3 hours', 'confirmed', 2, 2);

  v_page := tests.page_as(viewer, named);
  assert v_page -> 'sides' -> 0 ->> 'side' = 'a' and v_page -> 'sides' -> 0 ->> 'teamId' = v_home::text, 'side a is the home team';
  assert v_page -> 'sides' -> 0 ->> 'kitColour' = 'kitRed', 'home kit';
  assert v_page -> 'sides' -> 1 ? 'kitColour' and v_page -> 'sides' -> 1 -> 'kitColour' = 'null', 'a team with no kit: null';
  assert v_page -> 'sides' -> 0 ->> 'label' = 'Kit Home' and (v_page -> 'sides' -> 0 ->> 'score')::int = 3, 'label and score unchanged';

  v_page := tests.page_as(viewer, pickup);
  assert v_page -> 'sides' -> 0 -> 'teamId' = 'null' and v_page -> 'sides' -> 0 -> 'kitColour' = 'null', 'pickup side a: no team, no kit';
  assert v_page -> 'sides' -> 1 -> 'kitColour' = 'null', 'pickup side b: no kit';

  -- Grants are unchanged: anon still can't read the page.
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.get_match_page(%L)', named)) like 'permission denied%', 'anon';
  perform tests.act_as_postgres();

  raise notice 'match-share-team-kits: passed';
end;
$$;

rollback;
