// S13A: Futty AI chats. The chats and their messages are the server's
// (public.ai_chats, public.ai_chat_messages; the owner reads them). A message
// goes to the futty-ai-chat function, which answers from app_rules and spec
// 13, and saves the question and the answer together. Chats and their
// photos are deleted 7 days after the last message.
import type { Href } from 'expo-router';
import { Platform } from 'react-native';

import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { CONTACT_EMAIL } from '@/lib/contact';
import { supabase } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { dateFormat } from '@/lib/i18n/format';

export const AI_PHOTO_BUCKET = 'ai-chat-photos';
export const MAX_AI_PHOTOS = 3;
/** The chat route's id for a chat not started yet. */
export const NEW_CHAT = 'new';

/** Account → Help → "Ask Futty AI": my chats. */
export const FUTTY_AI_HREF: Href = '/futty-ai';

/** One chat, or a new one. From a venue page, the venue too: Tina then
 *  knows its cancellation rules (bug hunt bug 13). From a booking, the
 *  booking as well: she knows its own fee and refund (re-check N5). */
export function futtyAiHref(chatId: string, venueId?: string | null, bookingId?: string | null): Href {
  return {
    pathname: '/futty-ai/[id]',
    params: { id: chatId, ...(venueId ? { venueId } : {}), ...(bookingId ? { bookingId } : {}) },
  };
}

export type AiChat = { id: string; title: string; created_at: string; last_message_at: string };

export type AiMessage = {
  id: string;
  role: 'user' | 'assistant';
  body: string;
  actions: string[];
  /** Storage paths, for photoUrls. */
  photo_paths: string[];
  created_at: string;
  /** Mine only, before the server has it. */
  pending?: 'sending' | 'failed';
  /** Mine only, before the server has it: the photos on the phone. */
  local_photos?: string[];
};

/** An empty chat's quick replies (ids keep their testIDs). */
const QUICK_REPLY_IDS = ['book-a-pitch', 'cancel-a-booking', 'how-do-payments-work', 'premium'] as const;
const QUICK_REPLY_KEYS: Record<(typeof QUICK_REPLY_IDS)[number], string> = {
  'book-a-pitch': 'ai.quick.book',
  'cancel-a-booking': 'ai.quick.cancel',
  'how-do-payments-work': 'ai.quick.payments',
  premium: 'ai.quick.premium',
};

export type QuickReply = { id: (typeof QUICK_REPLY_IDS)[number]; text: string };

/** The quick replies in the player's language. A tap sends the words shown:
 *  nothing on the server matches them (futty-ai-chat answers any text). The
 *  AI's own replies follow the player's language from N4c. */
export function quickReplies(): QuickReply[] {
  return QUICK_REPLY_IDS.map((id) => ({ id, text: t(QUICK_REPLY_KEYS[id]) }));
}

// ---- Action buttons -------------------------------------------------------------

/** The screen each action tag opens (the server's whitelist, futty-ai-chat/answer.ts); support is an email. */
const ACTIONS = {
  book: { label: 'ai.actions.book', href: '/book' },
  my_bookings: { label: 'ai.actions.myBookings', href: '/my-bookings' },
  payments: { label: 'ai.actions.payments', href: '/account/payments' },
  premium: { label: 'ai.actions.premium', href: '/account/premium' },
  find_game: { label: 'ai.actions.findGame', href: '/squads' },
  leagues: { label: 'ai.actions.leagues', href: '/leagues' },
  settings: { label: 'ai.actions.settings', href: '/account/settings' },
  contact_support: { label: 'ai.actions.support', href: null },
} as const satisfies Record<string, { label: string; href: Href | null }>;

export type AiAction = keyof typeof ACTIONS;
export type AiActionButton = { tag: AiAction; label: string; href: Href | null };

/** The buttons under an answer: known tags only, at most two. */
export function actionButtons(tags: readonly string[]): AiActionButton[] {
  return tags
    .filter((t): t is AiAction => Object.prototype.hasOwnProperty.call(ACTIONS, t))
    .slice(0, 2)
    .map((tag) => ({ tag, label: t(ACTIONS[tag].label), href: ACTIONS[tag].href }));
}

// ---- Server calls -----------------------------------------------------------------

const CHAT_COLUMNS = 'id, title, created_at, last_message_at';
const MESSAGE_COLUMNS = 'id, role, body, actions, photo_paths, created_at';

/** My chats, newest first. */
export async function fetchAiChats(): Promise<AiChat[]> {
  const { data, error } = await supabase.from('ai_chats').select(CHAT_COLUMNS).order('last_message_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as AiChat[];
}

/** One of my chats and its messages, oldest first. */
export async function fetchAiChat(chatId: string): Promise<{ chat: AiChat; messages: AiMessage[] }> {
  const [chat, messages] = await Promise.all([
    supabase.from('ai_chats').select(CHAT_COLUMNS).eq('id', chatId).maybeSingle(),
    supabase.from('ai_chat_messages').select(MESSAGE_COLUMNS).eq('chat_id', chatId).order('created_at', { ascending: true }),
  ]);
  if (chat.error) throw new Error(chat.error.message);
  if (messages.error) throw new Error(messages.error.message);
  if (!chat.data) throw new Error('chat_not_found');
  return { chat: chat.data as AiChat, messages: (messages.data ?? []) as AiMessage[] };
}

/** One line for a failed send: what happened, and what to do. */
export function aiErrorLine(status: number | null, code: string | null, reason: string | null = null): string {
  // The rate limit's code (N4c-3), or its 429 from a function not yet redeployed.
  if (reason === 'rate_limited' || status === 429) return t('ai.errors.rateLimited');
  if (code === 'message_too_long') return t('ai.errors.tooLong');
  if (code === 'too_many_photos') return t('ai.errors.tooManyPhotos', { max: MAX_AI_PHOTOS });
  if (code === 'bad_photo') return t('ai.errors.badPhoto');
  if (code === 'chat_not_found') return t('ai.errors.chatNotFound');
  return t('ai.errors.unreachable');
}

type InvokeError = { context?: { status?: number; json?: () => Promise<{ error?: unknown; reason?: unknown }> } } | null;

async function errorLine(error: InvokeError): Promise<string> {
  const status = typeof error?.context?.status === 'number' ? error.context.status : null;
  let code: string | null = null;
  let reason: string | null = null;
  try {
    const body = await error?.context?.json?.();
    code = typeof body?.error === 'string' ? body.error : null;
    reason = typeof body?.reason === 'string' ? body.reason : null;
  } catch {
    // Not JSON: the generic line.
  }
  return aiErrorLine(status, code, reason);
}

export type SendResult = { chat_id: string; messages: AiMessage[] };

/** Sends one message (and up to 3 base64 JPEGs); the server reads the history itself. Throws one line. */
export async function sendAiMessage(input: {
  chatId: string | null;
  text: string;
  photos: string[];
  /** The venue the chat was opened from: the server reads its rules itself. */
  venueId?: string | null;
  /** The booking it was opened from (re-check N5): the server works out its
   *  fee and refund itself, for the caller only. */
  bookingId?: string | null;
  /** The phone's platform (Platform.OS): on Android, Tina says Premium is
   *  coming soon there (Android retest, 14 December). For tests. */
  platform?: string;
}): Promise<SendResult> {
  const { data, error } = await supabase.functions.invoke<SendResult>('futty-ai-chat', {
    body: {
      chat_id: input.chatId,
      text: input.text,
      photos: input.photos,
      platform: input.platform ?? Platform.OS,
      ...(input.venueId ? { venue_id: input.venueId } : {}),
      ...(input.bookingId ? { booking_id: input.bookingId } : {}),
    },
  });
  if (error || !data?.chat_id) throw new Error(await errorLine(error as InvokeError));
  return data;
}

/** Signed links to my chat's photos (private bucket), by path. */
export async function photoUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await supabase.storage.from(AI_PHOTO_BUCKET).createSignedUrls(paths, 60 * 60);
  if (error) throw new Error(error.message);
  const urls: Record<string, string> = {};
  for (const item of data ?? []) if (item.path && item.signedUrl) urls[item.path] = item.signedUrl;
  return urls;
}

// ---- Cyprus dates and times -----------------------------------------------------------

const dayMonth = () => dateFormat({ timeZone: CYPRUS_TIME_ZONE, day: 'numeric', month: 'short' });
const dayMonthYear = () => dateFormat({ timeZone: CYPRUS_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric' });
/** Only to compare years (digits), never shown. */
const year = new Intl.DateTimeFormat('en-GB', { timeZone: CYPRUS_TIME_ZONE, year: 'numeric' });
const clock = () => dateFormat({ timeZone: CYPRUS_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** The chat header: "Started 20 Nov at 17:53". */
export function startedLabel(iso: string): string {
  const at = new Date(iso);
  return t('ai.started', { date: dayMonth().format(at), time: clock().format(at) });
}

/** A chat in the list: "20 Nov", or "30 Dec 2025" from another year. */
export function chatDateLabel(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  return year.format(at) === year.format(now) ? dayMonth().format(at) : dayMonthYear().format(at);
}

/** Under my latest message: "Sent · Just now", "Sent · 5 min ago", then "Sent · 17:54". */
export function sentLabel(iso: string, now: Date = new Date()): string {
  const seconds = (now.getTime() - Date.parse(iso)) / 1000;
  if (seconds < 60) return t('ai.sentJustNow');
  if (seconds < 60 * 60) return t('ai.sentMinutesAgo', { minutes: Math.floor(seconds / 60) });
  return t('ai.sentAt', { time: clock().format(new Date(iso)) });
}

// ---- Contact support -------------------------------------------------------------------

/** How much of the chat goes in the email (mail apps cut long links). */
const MAIL_BODY_MAX = 1800;

// The email goes to Futty support, who read English: its subject and the
// chat's "Me" / "Futty AI" / "[1 photo]" lines stay English on every phone
// (N4b-3b, my call, like the support email's subject in N4b-1a), so they are
// always read from en.json.
const SUPPORT = { lng: 'en' } as const;

function transcriptLine(m: AiMessage): string {
  const who = t(m.role === 'user' ? 'ai.supportEmail.me' : 'ai.name', SUPPORT);
  const photos = m.photo_paths.length || m.local_photos?.length || 0;
  const note = photos ? `\n${t('ai.supportEmail.photos', { ...SUPPORT, count: photos })}` : '';
  return `${t('ai.supportEmail.line', { ...SUPPORT, who, body: m.body })}${note}`;
}

/** An email to support with the chat's text, its latest messages when long. */
export function supportMailto(title: string, messages: AiMessage[]): string {
  const lines: string[] = [];
  let length = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const line = transcriptLine(messages[i]);
    const added = line.length + (lines.length > 0 ? 2 : 0);
    if (length + added > MAIL_BODY_MAX) break;
    lines.unshift(line);
    length += added;
  }
  const subject = encodeURIComponent(t('ai.supportEmail.subject', { ...SUPPORT, title }));
  return `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${encodeURIComponent(lines.join('\n\n'))}`;
}
