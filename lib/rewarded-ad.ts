// G4b: the reward video, the ONLY full-screen ad in Futty. The player chooses
// it ("Watch") in a game they've run out of lives in. Nothing here gives a
// life: the server does, only after AdMob's verified callback reaches the
// admob-reward Edge Function. So the video carries the player's id and the
// grant id (game_reward_start) as server-side verification, and the app then
// reads the game until the server says it's back to playing.
//
// Same rules as the banners (lib/ads.ts): only for a player the server says
// may see ads (not Premium Plus), after the under-age setting and Google's
// consent form, always non-personalised; Google's TEST unit outside
// production; never in the e2e build. Production has no rewarded unit yet
// (REWARDED_IDS), so it offers no video until Panos adds one.
import { Platform } from 'react-native';
import { AdEventType, RewardedAd, RewardedAdEventType } from 'react-native-google-mobile-ads';

import { AD_REQUEST_OPTIONS, adsReady, adsSupported, isLiveAdsBuild, rewardedUnitId } from '@/lib/ads';
import { supabase } from '@/lib/supabase';

/** earned: watched to the end; closed: left early (no life); failed: no video. */
export type VideoResult = 'earned' | 'closed' | 'failed';

/** Whether this build can offer a video at all (the server decides who may watch). */
export function rewardedVideoAvailable(
  env: { supported: boolean; unitId: string | null } = {
    supported: adsSupported(),
    unitId: rewardedUnitId(Platform.OS, isLiveAdsBuild()),
  },
): boolean {
  return env.supported && env.unitId !== null;
}

async function myUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id ?? null;
  } catch {
    return null;
  }
}

/** Loads and shows one reward video for a grant. Never throws. */
export async function showRewardedVideo(grantId: string): Promise<VideoResult> {
  const unitId = rewardedUnitId(Platform.OS, isLiveAdsBuild());
  if (!unitId || !adsSupported()) return 'failed';
  const userId = await myUserId();
  if (!userId || !(await adsReady())) return 'failed';

  let ad: RewardedAd;
  try {
    ad = RewardedAd.createForAdRequest(unitId, {
      ...AD_REQUEST_OPTIONS,
      serverSideVerificationOptions: { userId, customData: grantId },
    });
  } catch {
    return 'failed';
  }

  return new Promise<VideoResult>((resolve) => {
    let earned = false;
    let done = false;
    const unsubscribe: (() => void)[] = [];
    const finish = (result: VideoResult) => {
      if (done) return;
      done = true;
      unsubscribe.forEach((off) => off());
      resolve(result);
    };
    unsubscribe.push(
      ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
        ad.show().catch(() => finish('failed'));
      }),
      ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
        earned = true;
      }),
      ad.addAdEventListener(AdEventType.CLOSED, () => finish(earned ? 'earned' : 'closed')),
      ad.addAdEventListener(AdEventType.ERROR, () => finish('failed')),
    );
    try {
      ad.load();
    } catch {
      finish('failed');
    }
  });
}
