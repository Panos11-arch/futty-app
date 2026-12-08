// S20B: the next game on the lock screen (decided by Panos, 22 and 29
// November). Every minute: asks the database what to start, update or end
// (live_activities_due), sends each to APNs, and records what happened
// (live_activity_sent). The database decides when: from 8 hours before the
// end of the booking (or when the player joined, if later) until its end;
// ended at once on cancelling, leaving or switching it off.
//
// start:  push-to-start to every iPhone of the player; sent once any took it.
// update: to the activity's own token (the app sends it when it runs).
// end:    to that token, if there is one; recorded as ended either way.
// One failure never stops the others.
import { type ApnsEnvironment, type ApnsResult, type ApnsSend } from '../_shared/apns.ts';
import { type Db, rpc } from '../_shared/db.ts';
import { endPayload, type NextGameProps, startPayload, updatePayload } from './payload.ts';

type Token = { token: string; environment: ApnsEnvironment | null };

export type DueItem =
  | { kind: 'start'; bookingId: string; profileId: string; tokens: Token[]; props: NextGameProps }
  | {
    kind: 'update';
    bookingId: string;
    profileId: string;
    token: string;
    environment: ApnsEnvironment | null;
    props: NextGameProps;
  }
  | {
    kind: 'end';
    bookingId: string;
    profileId: string;
    token: string | null;
    environment: ApnsEnvironment | null;
    props: NextGameProps | null;
    reason: string;
  };

export type Deps = { db: Db; send: ApnsSend; now: () => Date };

export type Summary = { started: number; updated: number; ended: number; failed: number };

/** The environment a push teaches us about its token: only one that took
 *  it. A failure that says nothing about the token (Apple busy, a timeout)
 *  must not pin the environment it happened in: a TestFlight build's
 *  production token would then be sent straight to sandbox next time,
 *  refused, and thrown away (TestFlight beta, 1 December). */
function acceptedIn(result: ApnsResult | Error): ApnsEnvironment | null {
  return !(result instanceof Error) && result.ok ? result.environment : null;
}

function errorOf(result: ApnsResult | Error): string {
  if (result instanceof Error) return result.message;
  return result.ok ? '' : result.reason;
}

async function trySend(deps: Deps, token: string, payload: unknown, environment: ApnsEnvironment | null) {
  try {
    return await deps.send(token, payload, { environment });
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
}

/** N4c-1a: each starting player's profiles.language, read once per run. If
 *  it can't be read (before the migration that adds profile_languages), every
 *  alert is English, as before. */
async function languagesOf(db: Db, due: DueItem[]): Promise<Record<string, string>> {
  const ids = [...new Set(due.filter((item) => item.kind === 'start').map((item) => item.profileId))];
  if (ids.length === 0) return {};
  try {
    return (await rpc<Record<string, string> | null>(db, 'profile_languages', { p_profile_ids: ids })) ?? {};
  } catch (err) {
    console.error('live-activity-pushes: profile_languages failed, alerts in English:', err);
    return {};
  }
}

async function start(
  deps: Deps,
  item: Extract<DueItem, { kind: 'start' }>,
  now: Date,
  language: string | null,
): Promise<boolean> {
  const payload = startPayload(item.props, now, language);
  let accepted: ApnsEnvironment | null = null;
  const errors: string[] = [];
  for (const t of item.tokens) {
    const result = await trySend(deps, t.token, payload, t.environment);
    // Recorded only when APNs answered about the token: taken, or gone.
    if (!(result instanceof Error) && (result.ok || result.gone)) {
      await rpc(deps.db, 'live_activity_start_token_result', {
        p_token: t.token,
        p_environment: result.environment,
        p_gone: !result.ok && result.gone,
      });
    }
    if (!(result instanceof Error) && result.ok) accepted ??= result.environment;
    else errors.push(errorOf(result));
  }
  await rpc(deps.db, 'live_activity_sent', {
    p_booking_id: item.bookingId,
    p_profile_id: item.profileId,
    p_kind: 'start',
    p_props: item.props,
    p_environment: accepted,
    p_error: accepted ? null : errors.join('; ') || 'no_token',
  });
  return accepted !== null;
}

async function update(deps: Deps, item: Extract<DueItem, { kind: 'update' }>, now: Date): Promise<boolean> {
  const result = await trySend(deps, item.token, updatePayload(item.props, now), item.environment);
  if (!(result instanceof Error) && !result.ok && result.gone) {
    // The app sends a new token when it runs.
    await rpc(deps.db, 'live_activity_token_gone', { p_booking_id: item.bookingId, p_profile_id: item.profileId });
    return false;
  }
  const ok = !(result instanceof Error) && result.ok;
  await rpc(deps.db, 'live_activity_sent', {
    p_booking_id: item.bookingId,
    p_profile_id: item.profileId,
    p_kind: 'update',
    p_props: item.props,
    p_environment: acceptedIn(result),
    p_error: ok ? null : errorOf(result),
  });
  return ok;
}

async function end(deps: Deps, item: Extract<DueItem, { kind: 'end' }>, now: Date): Promise<boolean> {
  let result: ApnsResult | Error | null = null;
  if (item.token && item.props) result = await trySend(deps, item.token, endPayload(item.props, now), item.environment);
  const ok = result === null || (!(result instanceof Error) && result.ok);
  await rpc(deps.db, 'live_activity_sent', {
    p_booking_id: item.bookingId,
    p_profile_id: item.profileId,
    p_kind: 'end',
    p_props: item.props,
    p_environment: result === null ? null : acceptedIn(result),
    p_error: ok ? null : errorOf(result as ApnsResult | Error),
    p_reason: item.reason,
  });
  return ok;
}

export async function runLiveActivityPushes(deps: Deps): Promise<Summary> {
  const now = deps.now();
  const summary: Summary = { started: 0, updated: 0, ended: 0, failed: 0 };
  const due = await rpc<DueItem[]>(deps.db, 'live_activities_due', { p_now: now.toISOString() });
  const languages = await languagesOf(deps.db, due ?? []);
  for (const item of due ?? []) {
    try {
      const ok = item.kind === 'start'
        ? await start(deps, item, now, languages[item.profileId] ?? null)
        : item.kind === 'update'
        ? await update(deps, item, now)
        : await end(deps, item, now);
      if (!ok) summary.failed += 1;
      else if (item.kind === 'start') summary.started += 1;
      else if (item.kind === 'update') summary.updated += 1;
      else summary.ended += 1;
    } catch (err) {
      summary.failed += 1;
      console.error(`live-activity-pushes: ${item.kind} for booking ${item.bookingId} failed:`, err);
    }
  }
  return summary;
}
