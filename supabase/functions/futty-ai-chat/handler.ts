// "Futty AI": answers questions about how Futty works, from a system prompt
// built from public.app_rules (prompt.ts). Everything outside this file is
// passed in (deps), so tests run it with a mocked model and database.
//
// Tool loop: the model can call check_pitch_availability for real free times
// and prices. It runs as the signed-in player on the venue model
// (venues_free_at, venue_free_slots, booking_quote): live venues only, the
// server's price per player, the player's own booking window. It never
// guesses or computes a price.
//
// Saved chats (S13A): the app sends one message ({ chat_id?, text, photos? })
// and the server reads the chat's history itself, so the model only ever
// sees what this player and Futty AI really said. The question and the
// answer are saved together once the model has answered: when it fails,
// nothing is saved and "Try again" sends the same message. The old body
// ({ messages }, the whole conversation from the app) still answers, with
// nothing saved, for app builds from before S13A.
import type { Db } from '../_shared/db.ts';
import { type AppRules, euros } from '../_shared/rules.ts';
import { type AiAction, splitAnswer, titleFrom } from './answer.ts';
import { type Photo, readPhotos } from './photos.ts';
import { ANDROID_PREMIUM, systemBlocks } from './prompt.ts';
import { bookingRules } from './booking-rules.ts';
import { venueRules } from './venue-rules.ts';

export const MAX_TOOL_ITERATIONS = 4;

// Cost controls. Each request re-sends the whole conversation, so both the
// history length and the per-message size are capped, plus a per-user rate
// limit (counted in public.ai_chat_usage).
export const MAX_HISTORY_MESSAGES = 20;
export const MAX_MESSAGE_CHARS = 2000;
export const MAX_REQUESTS_PER_HOUR = 20;
export const MAX_REQUESTS_PER_DAY = 60;
const MAX_OUTPUT_TOKENS = 1024;

// N4c-2b: the server's own replies in the caller's profiles.language: Greek
// for 'el', English for anything else (Panos, 9 December).
type Language = 'en' | 'el';
type Replies = { fallback: string; trouble: string; rateLimited: string };
export const REPLIES: Record<Language, Replies> = {
  en: {
    fallback: "Sorry, I can't help with that one. Ask me anything about booking, paying or playing on Futty.",
    trouble: "Sorry, I'm having trouble with that — try rephrasing?",
    rateLimited: "You've sent a lot of messages — please try again a bit later.",
  },
  el: {
    fallback: 'Συγγνώμη, δεν μπορώ να βοηθήσω σε αυτό. Ρώτα με ό,τι θέλεις για κρατήσεις, πληρωμές ή παιχνίδι στο Futty.',
    trouble: 'Συγγνώμη, δυσκολεύομαι με αυτό. Δοκίμασε να το γράψεις αλλιώς;',
    rateLimited: 'Έστειλες πολλά μηνύματα. Δοκίμασε ξανά λίγο αργότερα.',
  },
};
export const FALLBACK_REPLY = REPLIES.en.fallback;

const languageOf = (value: string | null): Language => (value === 'el' ? 'el' : 'en');

type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: string; [key: string]: unknown };

/** What the Messages API returns, the parts used here. */
export type ModelResponse = { stop_reason: string | null; content: ContentBlock[] };

export type ChatDeps = {
  modelId: string;
  /** Spec 13's rules (public.app_rules), read for each request. */
  rules: () => Promise<AppRules>;
  /** The caller's profiles.language, read on the server for the signed-in
   *  user (never from the request body). 'el' is Greek; anything else English. */
  language: () => Promise<string | null>;
  /** POST /v1/messages with this body. */
  model: (body: Record<string, unknown>) => Promise<ModelResponse>;
  /** Database functions as the signed-in player (their RLS, window, Premium). */
  userDb: Db;
  /** Live venues the player may see, optionally narrowed by city or name. */
  liveVenues: (filter: { city?: string; name?: string }) => Promise<{ id: string; name: string; city: string | null }[]>;
  /** The player's Futty AI requests since an instant, and recording this one. */
  usage: { countSince: (iso: string) => Promise<number>; record: () => Promise<void> };
  /** Today in Cyprus, YYYY-MM-DD. */
  today: () => string;
  now?: () => Date;
  /** The caller's saved chats (S13A). */
  store?: ChatStore;
  /** Bug hunt bug 13: a venue's name, read as the player (null if they can't see it). */
  venueName?: (venueId: string) => Promise<string | null>;
};

/** One saved message, as public.ai_chat_messages has it. */
export type StoredMessage = {
  id: string;
  role: 'user' | 'assistant';
  body: string;
  actions: string[];
  photo_paths: string[];
  created_at: string;
};

/** The caller's chats, in public.ai_chats and the ai-chat-photos bucket (service role, scoped to the caller). */
export type ChatStore = {
  /** True only for a chat the caller owns. */
  ownsChat(chatId: string): Promise<boolean>;
  /** The chat's last `limit` messages, oldest first. */
  history(chatId: string, limit: number): Promise<StoredMessage[]>;
  newChatId(): string;
  /** Uploads the photos into the caller's folder for this chat; returns their paths. */
  savePhotos(chatId: string, photos: Uint8Array[]): Promise<string[]>;
  removePhotos(paths: string[]): Promise<void>;
  createChat(chatId: string, title: string): Promise<void>;
  /** Saves the messages and moves the chat's last-message time on. */
  addMessages(chatId: string, messages: Omit<StoredMessage, 'id'>[]): Promise<StoredMessage[]>;
};

export type ChatResult = { status: number; body: Record<string, unknown> };

export const CHECK_AVAILABILITY_TOOL = {
  name: 'check_pitch_availability',
  description:
    "Checks REAL pitch availability and prices for a given day and format, optionally at a start time, narrowed by city or venue name. Always use this instead of guessing when a user asks about available times, venues or prices — never state real times, venues or prices without calling this first. Ask the user for whichever of day/format you don't already know before calling it.",
  input_schema: {
    type: 'object',
    properties: {
      day: { type: 'string', description: 'The date to check, as YYYY-MM-DD (Cyprus).' },
      format: { type: 'string', enum: ['5-a-side', '7-a-side', '9-a-side', '11-a-side'], description: 'The game format.' },
      duration_hours: {
        type: 'number',
        enum: [1, 1.5, 2],
        description: 'How long the game should be. Defaults to 1 hour if not specified.',
      },
      start_time: { type: 'string', description: 'Optional — a start time as HH:MM, on the hour or half hour.' },
      players_per_side: {
        type: 'number',
        enum: [5, 6],
        description: 'Optional — 6 for 6 v 6 on a 5-a-side pitch, at venues that allow it. Defaults to 5.',
      },
      city: { type: 'string', description: 'Optional — narrows the search to one city.' },
      venue_name: { type: 'string', description: 'Optional — narrows the search to venues matching this name.' },
    },
    required: ['day', 'format'],
  },
};

type AvailabilityInput = {
  day?: unknown;
  format?: unknown;
  duration_hours?: unknown;
  start_time?: unknown;
  players_per_side?: unknown;
  city?: unknown;
  venue_name?: unknown;
};

const hhmm = (time: string) => time.slice(0, 5);
const matches = (value: string | null, filter: string | undefined) =>
  !filter || (value ?? '').toLowerCase().includes(filter.toLowerCase());

/** Real availability, as the player, from the server. Every price is the server's. */
export async function checkAvailability(deps: ChatDeps, raw: AvailabilityInput): Promise<Record<string, unknown>> {
  const day = typeof raw.day === 'string' ? raw.day : '';
  const format = typeof raw.format === 'string' ? raw.format : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !format) return { error: 'day (YYYY-MM-DD) and format are required' };
  const duration = raw.duration_hours === 1.5 || raw.duration_hours === 2 ? raw.duration_hours : 1;
  const minutes = duration * 60;
  const playersPerSide = raw.players_per_side === 6 ? 6 : 5;
  const city = typeof raw.city === 'string' && raw.city ? raw.city : undefined;
  const name = typeof raw.venue_name === 'string' && raw.venue_name ? raw.venue_name : undefined;

  if (typeof raw.start_time === 'string' && raw.start_time) {
    const { data, error } = await deps.userDb.rpc('venues_free_at', {
      p_day: day, p_start: raw.start_time, p_minutes: minutes, p_format: format, p_players_per_side: playersPerSide,
    });
    if (error) return { error: error.message };
    const venues = ((data ?? []) as { name: string; city: string | null; player_cents: number; next_starts: string[] }[])
      .filter((v) => matches(v.name, name) && matches(v.city, city))
      .map((v) => ({
        venue: v.name,
        city: v.city,
        price_per_player: euros(v.player_cents),
        later_free_times: v.next_starts.map(hhmm),
      }));
    return { day, format, start_time: raw.start_time, duration_hours: duration, players_per_side: playersPerSide, venues };
  }

  const venues = await deps.liveVenues({ city, name });
  const results = [];
  for (const venue of venues) {
    const { data, error } = await deps.userDb.rpc('venue_free_slots', {
      p_venue_id: venue.id, p_day: day, p_format: format, p_minutes: minutes, p_players_per_side: playersPerSide,
    });
    if (error) return { error: error.message };
    const slots = (data ?? []) as { start_time: string; end_time: string }[];
    if (slots.length === 0) continue;
    const first = slots[0];
    const quote = await deps.userDb.rpc('booking_quote', {
      p_venue_id: venue.id, p_day: day, p_start: first.start_time, p_end: first.end_time,
      p_format: format, p_players_per_side: playersPerSide,
    });
    if (quote.error) return { error: quote.error.message };
    const playerCents = (quote.data as { each_pays?: { player_cents?: number } } | null)?.each_pays?.player_cents;
    results.push({
      venue: venue.name,
      city: venue.city,
      free_start_times: slots.map((s) => hhmm(s.start_time)),
      price_per_player_at_first_time: Number.isInteger(playerCents) ? euros(playerCents!) : null,
    });
  }
  return { day, format, duration_hours: duration, players_per_side: playersPerSide, venues: results };
}

type IncomingMessage = { role?: unknown; content?: unknown };

/** The conversation as the API takes it: user/assistant text only, capped, starting with the user. */
export function cleanMessages(messages: unknown): { role: 'user' | 'assistant'; content: string }[] | null {
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const cleaned = (messages as IncomingMessage[])
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: (m.content as string).slice(0, MAX_MESSAGE_CHARS) }));
  while (cleaned.length > 0 && cleaned[0].role !== 'user') cleaned.shift();
  return cleaned.length > 0 ? cleaned : null;
}


const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** What the model sees for a photo sent without words. */
const PHOTO_ONLY = '(Photo only)';

/** True (and nothing recorded) when the player is over the hourly or daily limit; otherwise records this request. */
async function overLimit(deps: ChatDeps, now: Date): Promise<boolean> {
  const [lastHour, lastDay] = await Promise.all([
    deps.usage.countSince(new Date(now.getTime() - 60 * 60 * 1000).toISOString()),
    deps.usage.countSince(new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()),
  ]);
  if (lastHour >= MAX_REQUESTS_PER_HOUR || lastDay >= MAX_REQUESTS_PER_DAY) return true;
  await deps.usage.record();
  return false;
}

/** The model's answer to this conversation, through the availability tool loop; never empty. */
async function answer(
  deps: ChatDeps,
  language: Language,
  // deno-lint-ignore no-explicit-any
  messages: any[],
  venueId: string | null = null,
  bookingId: string | null = null,
  android = false,
): Promise<string> {
  // The rules first: with no rules, no answer (never stale or guessed numbers).
  const rules = await deps.rules();
  // Bug hunt bug 13: opened from a venue, that venue's cancellation rules
  // from the server (cancellation_terms), as its checkout shows them.
  const venue = venueId && deps.venueName ? await venueRules(deps.userDb, deps.venueName, venueId) : null;
  // Re-check N5: opened from a booking, that booking's own fee and refund
  // (booking_cancellation_moments, read as the player).
  const booking = bookingId ? await bookingRules(deps.userDb, bookingId) : null;
  // Android retest, 14 December: no Premium to buy on Android yet.
  const context = [venue, booking, android ? ANDROID_PREMIUM : null].filter(Boolean).join('\n\n') || null;
  const system = systemBlocks(rules, deps.today(), language, context);
  const replies = REPLIES[language];

  for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
    const response = await deps.model({
      model: deps.modelId,
      max_tokens: MAX_OUTPUT_TOKENS,
      system,
      messages,
      tools: [CHECK_AVAILABILITY_TOOL],
    });

    if (response.stop_reason === 'refusal') return replies.fallback;

    if (response.stop_reason !== 'tool_use') {
      const text = response.content
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n')
        .trim();
      return text || replies.fallback;
    }

    // Append the whole content (thinking blocks included) before the results.
    messages.push({ role: 'assistant', content: response.content });
    const toolResults = [];
    for (const block of response.content) {
      if (block.type !== 'tool_use') continue;
      const use = block as { id: string; name: string; input: Record<string, unknown> };
      const result = use.name === CHECK_AVAILABILITY_TOOL.name
        ? await checkAvailability(deps, use.input)
        : { error: `Unknown tool ${use.name}` };
      toolResults.push({
        type: 'tool_result',
        tool_use_id: use.id,
        content: JSON.stringify(result),
        ...('error' in result ? { is_error: true } : {}),
      });
    }
    messages.push({ role: 'user', content: toolResults });
  }

  return replies.trouble;
}

/** The answer's text and buttons; an answer that was only tags becomes the
 *  plain reply. On Android there's no Premium button: it can't be bought
 *  there yet (Android retest, 14 December). */
function shownAnswer(raw: string, language: Language, android = false): { text: string; actions: AiAction[] } {
  const split = splitAnswer(raw);
  if (!split.text) return { text: REPLIES[language].fallback, actions: [] };
  return android ? { ...split, actions: split.actions.filter((a) => a !== 'premium') } : split;
}

/** A saved message as the model sees it again: text only, earlier photos noted. */
function historyTurn(m: StoredMessage, language: Language): { role: 'user' | 'assistant'; content: string } {
  if (m.role === 'assistant') return { role: 'assistant', content: m.body || REPLIES[language].fallback };
  const photos = m.photo_paths.length;
  const note = photos === 0 ? '' : `[${photos} photo${photos === 1 ? '' : 's'} sent earlier]`;
  const text = m.body.slice(0, MAX_MESSAGE_CHARS);
  return { role: 'user', content: [text, note].filter(Boolean).join('\n') || PHOTO_ONLY };
}

/** This message for the model: its photos as JPEG images, then its text. */
function currentTurn(text: string, photos: Photo[]) {
  return {
    role: 'user' as const,
    content: [
      ...photos.map((p) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p.base64 } })),
      { type: 'text', text: text || PHOTO_ONLY },
    ],
  };
}

type SavedChatBody = {
  chat_id?: unknown;
  text?: unknown;
  photos?: unknown;
  venue_id?: unknown;
  booking_id?: unknown;
  /** The app's Platform.OS: 'android' says Premium is coming soon there. */
  platform?: unknown;
};

/** S13A: one message in a saved chat (a new one when there's no chat id). */
async function chatInSavedChat(deps: ChatDeps, store: ChatStore, body: SavedChatBody): Promise<ChatResult> {
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (text.length > MAX_MESSAGE_CHARS) return { status: 400, body: { error: 'message_too_long' } };
  const read = readPhotos(body.photos);
  if ('error' in read) return { status: 400, body: { error: read.error } };
  const { photos } = read;
  if (!text && photos.length === 0) return { status: 400, body: { error: 'empty_message' } };

  const existing = body.chat_id === undefined || body.chat_id === null ? null : body.chat_id;
  if (existing !== null && (typeof existing !== 'string' || !UUID.test(existing))) {
    return { status: 400, body: { error: 'bad_chat' } };
  }
  if (existing !== null && !(await store.ownsChat(existing))) return { status: 404, body: { error: 'chat_not_found' } };

  const language = languageOf(await deps.language());
  const clock = deps.now ?? (() => new Date());
  const askedAt = clock();
  if (await overLimit(deps, askedAt)) return { status: 429, body: { error: REPLIES[language].rateLimited, reason: 'rate_limited' } };

  const history = existing ? await store.history(existing, MAX_HISTORY_MESSAGES - 1) : [];
  const turns = history.map((m) => historyTurn(m, language));
  while (turns.length > 0 && turns[0].role !== 'user') turns.shift();
  // The venue the chat was opened from (bug hunt bug 13); anything else is ignored.
  const venueId = typeof body.venue_id === 'string' && UUID.test(body.venue_id) ? body.venue_id : null;
  // The booking the chat was opened from (re-check N5); the server checks it is the caller's.
  const bookingId = typeof body.booking_id === 'string' && UUID.test(body.booking_id) ? body.booking_id : null;
  // The player's platform (Android retest, 14 December); anything but 'android' adds nothing.
  const android = body.platform === 'android';
  const reply = shownAnswer(
    await answer(deps, language, [...turns, currentTurn(text, photos)], venueId, bookingId, android),
    language,
    android,
  );
  const answeredAt = clock();

  // Saved only now the model has answered.
  const chatId = existing ?? store.newChatId();
  const paths = photos.length > 0 ? await store.savePhotos(chatId, photos.map((p) => p.bytes)) : [];
  try {
    if (!existing) await store.createChat(chatId, titleFrom(text));
    const messages = await store.addMessages(chatId, [
      { role: 'user', body: text, actions: [], photo_paths: paths, created_at: askedAt.toISOString() },
      { role: 'assistant', body: reply.text, actions: reply.actions, photo_paths: [], created_at: answeredAt.toISOString() },
    ]);
    return { status: 200, body: { chat_id: chatId, messages } };
  } catch (err) {
    if (paths.length > 0) await store.removePhotos(paths).catch(() => {});
    throw err;
  }
}

export async function chat(deps: ChatDeps, body: SavedChatBody & { messages?: unknown }): Promise<ChatResult> {
  const saved = body.text !== undefined || body.photos !== undefined || body.chat_id !== undefined;
  if (saved) {
    if (!deps.store) throw new Error('futty-ai-chat: no chat store');
    return chatInSavedChat(deps, deps.store, body);
  }

  // The old body: the whole conversation from the app, nothing saved.
  const cleaned = cleanMessages(body.messages);
  if (!cleaned) return { status: 400, body: { error: 'Missing messages' } };
  const language = languageOf(await deps.language());
  if (await overLimit(deps, (deps.now ?? (() => new Date()))())) return { status: 429, body: { error: REPLIES[language].rateLimited, reason: 'rate_limited' } };
  return { status: 200, body: { reply: shownAnswer(await answer(deps, language, cleaned), language).text } };
}
