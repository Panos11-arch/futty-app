-- A deleted account is "Former player" everywhere (lib/messages.ts
-- FORMER_PLAYER, message_display_name, get_public_profiles). delete-account
-- used to scrub the profile's name to "Deleted player"; it now writes
-- "Former player". This renames the profiles it scrubbed before, and only
-- those: a live player who is really called "Deleted player" keeps the name.
update public.profiles
   set full_name = 'Former player'
 where full_name = 'Deleted player'
   and public.profile_is_deleted(id);
