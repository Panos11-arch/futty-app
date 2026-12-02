-- S7b's local Maestro journeys (.maestro/local/posts.yaml, posts-report.yaml).
-- LOCAL STACK ONLY: run against 127.0.0.1:54322 after `npx supabase db reset`:
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -f .maestro/local/setup.sql
-- Never on staging or production. Turning posts on in staging for the e2e
-- workflow waits for Panos's OK, so these flows are kept out of flows/
-- (config.yaml runs flows/* only).
--
-- community-post needs ANTHROPIC_API_KEY and GOOGLE_CLOUD_VISION_API_KEY in
-- supabase/functions/.env (never committed); without them it fails closed
-- ("Couldn't post right now, try again.").
\set ON_ERROR_STOP on

-- Stops unless this is the local seed: its @futty.test logins exist only in
-- supabase/seed.sql, never on staging or production.
do $$
begin
  if (select count(*) from auth.users
      where email in ('player1@futty.test', 'player2@futty.test')) <> 2 then
    raise exception 'local stack only: the local seed''s logins are missing';
  end if;
end $$;

update public.app_rules set posts_enabled = true;

-- Adults with a known age, so they can post (the seed sets none).
update public.profiles set date_of_birth = date '1995-05-05'
where id in ('a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003')
  and date_of_birth is null;

-- Invite friends to a post (post-invite.yaml): the two players are friends.
insert into public.friendships (requester_id, addressee_id, status)
values ('a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'accepted')
on conflict do nothing;
update public.friendships set status = 'accepted'
where least(requester_id, addressee_id) = 'a0000000-0000-4000-8000-000000000002'
  and greatest(requester_id, addressee_id) = 'a0000000-0000-4000-8000-000000000003';
