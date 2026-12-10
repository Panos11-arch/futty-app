import { FunctionsHttpError } from '@supabase/supabase-js';

import { t } from '@/lib/i18n';

/**
 * supabase.functions.invoke() puts only a generic "Edge Function returned a
 * non-2xx status code" in error.message — the actual JSON body our own
 * functions return (e.g. { error: "too_late_to_cancel" }) is only reachable
 * via error.context, the raw Response object supabase-js wraps but never
 * reads for you. Confirmed directly this session: several real error
 * messages (Apple verification failures, "not a captain", etc.) were being
 * silently replaced by that generic string, only visible by digging into
 * Edge Function logs. Every caller should go through this instead of
 * reading error.message directly.
 */
export async function describeFunctionError(error: unknown): Promise<string> {
  return (await readFunctionError(error)).message;
}

/**
 * The same message as describeFunctionError, plus the function's whole JSON
 * body when it sent one (e.g. { error, reason: 'money_owed', owed_cents }),
 * for callers that act on more than the message. A Response body can only
 * be read once, so read it through here, not twice.
 */
export async function readFunctionError(
  error: unknown
): Promise<{ message: string; body: Record<string, unknown> | null; reason: string | null }> {
  if (error instanceof FunctionsHttpError) {
    try {
      const text = await error.context.text();
      try {
        const body = JSON.parse(text);
        if (body && typeof body === 'object' && typeof body.error === 'string') {
          // The function's code (N4c-3, Decision 6): the caller shows its own
          // words for it. `error` is the English the function sent before codes.
          return { message: body.error, body, reason: typeof body.reason === 'string' ? body.reason : null };
        }
      } catch {
        // Not JSON — a plain-text Response body (e.g. "Unauthorized") is
        // already a reasonable message on its own.
      }
      if (text) return { message: text, body: null, reason: null };
    } catch {
      // context wasn't readable at all — fall through to the generic message.
    }
  }
  return { message: error instanceof Error ? error.message : t('ui.errors.generic'), body: null, reason: null };
}

/**
 * The words for a function's refusal, from its `reason` code (N4c-3): a
 * known code shows the key's words; an unknown code shows the general line.
 * No code at all is a function not yet redeployed with codes, so its own
 * message (today's English) is shown, as before.
 */
export function wordsForReason(reason: string | null, message: string, keys: Record<string, string>): string {
  if (reason === null) return message;
  const key = keys[reason];
  return key ? t(key) : t('ui.errors.generic');
}
