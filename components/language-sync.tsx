// N4: saves the language Futty uses on the signed-in player's profile
// (public.set_my_language), so the server sends pushes and emails in it.
// LANGUAGE (Panos, 11 December): that is the language chosen in Settings ›
// Language, or the phone's with «Όπως το τηλέφωνο» (Same as the phone). Renders nothing. Mounted in app/_layout.tsx for signed-in
// players; importing it also starts lib/i18n before any screen renders.
//
// N4c-2c: the Supabase auth emails (confirm email, reset password) read the
// language from user metadata instead, so after the profile is saved the same
// language goes into user_metadata.language when it differs. updateUser merges
// into the metadata, so no other key changes.
//
// Sent when a player is signed in, and again whenever the language changes
// (picked in Settings › Language, or the phone's, which lib/i18n re-reads
// each time Futty comes back to the front). The
// same player and language are sent once, so the USER_UPDATED event that
// updateUser causes never sends it again; a failed save of either is tried
// again the next time Futty comes to the front.
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

export function LanguageSync() {
  const { user } = useAuth();
  const { i18n } = useTranslation();
  const language = i18n.language === 'el' ? 'el' : 'en';
  const saved = useRef<string | null>(null);
  const [retry, setRetry] = useState(0);
  // Read when the save finishes, so a new user object alone never re-runs it.
  const metadataLanguage = useRef<unknown>(undefined);
  const userMetadataLanguage: unknown = user?.user_metadata?.language;
  // Declared before the save below, so it has run by the time that one does.
  useEffect(() => {
    metadataLanguage.current = userMetadataLanguage;
  }, [userMetadataLanguage]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && saved.current === null) setRetry((n) => n + 1);
    });
    return () => subscription.remove();
  }, []);

  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId) return;
    const key = `${userId}:${language}`;
    if (saved.current === key) return;
    saved.current = key;
    const forget = () => {
      if (saved.current === key) saved.current = null;
    };
    supabase
      .rpc('set_my_language', { p_language: language })
      .then(({ error }) => {
        if (error) return forget();
        if (metadataLanguage.current === language) return;
        return supabase.auth.updateUser({ data: { language } }).then(({ error: updateError }) => {
          if (updateError) forget();
        });
      })
      .then(undefined, forget);
  }, [userId, language, retry]);

  return null;
}
