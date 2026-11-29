// S7b's age backup (#256's plan, Panos's #258 module). Once after sign-in and
// at most once a Cyprus day after that, ask the phone for the age range a
// parent shared (Apple's Declared Age Range, Google Play Age Signals). Only a
// shared range goes to the server (report_declared_age_range), which flags a
// range that disagrees with the date of birth for the founders. It never
// blocks: anything else, or any failure, does nothing and shows nothing.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { cyprusDateKey } from '@/lib/days';
import { requestDeclaredAgeRange } from '@/modules/declared-age-range';
import { supabase } from '@/lib/supabase';

const KEY = (userId: string) => `futty.age-range.asked.${userId}`;
const inFlight = new Set<string>();

export type AgeRangeOutcome = 'reported' | 'nothing' | 'skipped';

export async function maybeReportAgeRange(userId: string | null, now: Date = new Date()): Promise<AgeRangeOutcome> {
  if (!userId || inFlight.has(userId)) return 'skipped';
  inFlight.add(userId);
  try {
    const today = cyprusDateKey(now);
    let last: string | null = null;
    try {
      last = await AsyncStorage.getItem(KEY(userId));
    } catch {
      // No storage: ask; the server still allows one report per source a day.
    }
    if (last === today) return 'skipped';
    try {
      await AsyncStorage.setItem(KEY(userId), today);
    } catch {
      // Not remembered; harmless.
    }

    const answer = await requestDeclaredAgeRange();
    if (answer.status !== 'shared') return 'nothing';
    const { error } = await supabase.rpc('report_declared_age_range', {
      // A range with no lower bound ("under 14") starts at 0: the server needs a lower bound.
      p_lower: answer.lower ?? 0,
      p_upper: answer.upper,
      p_source: Platform.OS === 'ios' ? 'ios' : 'android',
    });
    return error ? 'nothing' : 'reported';
  } catch {
    return 'nothing';
  } finally {
    inFlight.delete(userId);
  }
}

/** Home, once signed in: asks at most once a Cyprus day. Never throws, shows nothing. */
export function useAgeRangeCheck() {
  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        await maybeReportAgeRange(data.session?.user.id ?? null);
      } catch {
        // Nothing to show.
      }
    })();
  }, []);
}
