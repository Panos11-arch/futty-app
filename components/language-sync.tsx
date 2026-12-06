// N4 decision 2: saves the language Futty uses on the signed-in player's
// profile (public.set_my_language), so the server can later send pushes and
// emails in it. Renders nothing. Mounted in app/_layout.tsx for signed-in
// players; importing it also starts lib/i18n before any screen renders.
//
// Sent when a player is signed in, and again whenever the language changes
// (lib/i18n re-reads the phone each time Futty comes back to the front). The
// same player and language are sent once; a failed save is tried again the
// next time Futty comes to the front.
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
        if (error) forget();
      }, forget);
  }, [userId, language, retry]);

  return null;
}
