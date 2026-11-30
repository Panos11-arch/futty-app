-- pay_former_player_name: a deleted account's profile is named "Former
-- player", as the app shows it (lib/messages.ts FORMER_PLAYER,
-- message_display_name). The migration renames profiles that delete-account
-- scrubbed to "Deleted player" before that changed, and nothing else. The
-- test runs the migration file itself on rows it sets up.
begin;

create temporary table ids (name text primary key, id uuid) on commit drop;
insert into ids values
  ('scrubbed', tests.create_user('fp-scrubbed@test.cy')),
  ('real', tests.create_user('fp-real@test.cy')),
  ('deleted_other', tests.create_user('fp-deleted-other@test.cy'));

-- A deleted account delete-account scrubbed with the old name.
update public.profiles set full_name = 'Deleted player', username = null
 where id = (select id from ids where name = 'scrubbed');
update auth.users set deleted_at = now() where id = (select id from ids where name = 'scrubbed');

-- A live player who is really called "Deleted player".
update public.profiles set full_name = 'Deleted player' where id = (select id from ids where name = 'real');

-- A deleted account with any other name.
update public.profiles set full_name = 'Ana Ioannou' where id = (select id from ids where name = 'deleted_other');
update auth.users set deleted_at = now() where id = (select id from ids where name = 'deleted_other');

do $$
begin
  assert public.profile_is_deleted((select id from ids where name = 'scrubbed')), 'setup: the scrubbed account is deleted';
  assert not public.profile_is_deleted((select id from ids where name = 'real')), 'setup: the real player is live';
end;
$$;

\ir ../migrations/20261130233415_pay_former_player_name.sql

do $$
begin
  assert (select full_name from public.profiles where id = (select id from ids where name = 'scrubbed')) = 'Former player',
    'a deleted profile named "Deleted player" becomes "Former player"';
  assert (select full_name from public.profiles where id = (select id from ids where name = 'real')) = 'Deleted player',
    'a live player really called "Deleted player" is left alone';
  assert (select full_name from public.profiles where id = (select id from ids where name = 'deleted_other')) = 'Ana Ioannou',
    'a deleted profile with another name is left alone';
  -- Only the name changes: the scrubbed row keeps its cleared username.
  assert (select username from public.profiles where id = (select id from ids where name = 'scrubbed')) is null,
    'nothing else on the row changes';
  raise notice 'pay-former-player-name: passed';
end;
$$;

rollback;
