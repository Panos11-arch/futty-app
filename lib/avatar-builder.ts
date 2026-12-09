// S18b: what the footballer builder (app/edit-avatar.tsx) asks the server.
// Facial hair is for adults only: the server knows the age
// (my_ad_settings.under_age, from is_minor_dob on the Cyprus date) and its
// profiles_avatar_player_guard refuses a beard for an under-18 anyway. The
// app never works out an age.
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

/** True for an adult, false for an under-18, null when the server could not say (facial hair stays hidden). */
export async function canPickFacialHair(): Promise<boolean | null> {
  try {
    const { data, error } = await supabase.rpc('my_ad_settings');
    if (error || !data) return null;
    const underAge = (data as { under_age?: unknown }).under_age;
    return typeof underAge === 'boolean' ? !underAge : null;
  } catch {
    return null;
  }
}

/** One line for a refused save: what happened and what to do. */
export function describeAvatarSaveError(message: string): string {
  if (message === 'avatar_facial_hair_adults_only') return t('profile.avatar.facialHairAdults');
  return t('profile.avatar.saveFailed', { message });
}
