// N4c-2b (Decision 7, Panos, 8 December): Futty AI answers in the player's
// language. The language is the caller's profiles.language, read on the
// server (deps.language), never from the request body. 'el' adds one Greek
// line to the system instructions and gives the server's fixed replies in
// Greek; 'en', none or anything else changes nothing. A mocked model only.
import { deepStrictEqual, ok, strictEqual } from 'node:assert/strict';
import glossary from '../../../lib/i18n/greek-glossary.json' with { type: 'json' };
import el from '../../../lib/i18n/el.json' with { type: 'json' };
import { createDbFake } from '../_shared/db-fake.ts';
import { SPEC_RULES } from '../_shared/rules.fixtures.ts';
import { chat, type ChatDeps, type ChatStore, FALLBACK_REPLY, type ModelResponse, REPLIES, type StoredMessage } from './handler.ts';
import { buildSystemPrompt, GREEK_LINE, GREEK_SCREEN_NAMES, GREEK_SCREENS, systemBlocks } from './prompt.ts';

const NEW_CHAT = '33333333-3333-4333-8333-333333333333';
const TODAY = "Today's date in Cyprus is 2026-12-09.";

function memoryStore() {
  const chats = new Map<string, string>();
  const rows = new Map<string, StoredMessage[]>();
  let n = 0;
  const store: ChatStore = {
    ownsChat: (id) => Promise.resolve(chats.has(id)),
    history: (id, limit) => Promise.resolve((rows.get(id) ?? []).slice(-limit)),
    newChatId: () => NEW_CHAT,
    savePhotos: () => Promise.resolve([]),
    removePhotos: () => Promise.resolve(),
    createChat: (id, title) => {
      chats.set(id, title);
      rows.set(id, []);
      return Promise.resolve();
    },
    addMessages: (id, messages) => {
      const saved = messages.map((m) => ({ ...m, id: `m${++n}` }));
      rows.get(id)!.push(...saved);
      return Promise.resolve(saved);
    },
  };
  return { store, chats };
}

/** A player whose profiles.language is `language`, talking to a mocked model. */
function fake(language: string | null, replies: ModelResponse[] = [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Ναι.' }] }], used = 0) {
  const { store, chats } = memoryStore();
  const requests: Record<string, unknown>[] = [];
  let reads = 0;
  const deps: ChatDeps = {
    modelId: 'claude-sonnet-5-5',
    rules: () => Promise.resolve(SPEC_RULES),
    language: () => {
      reads += 1;
      return Promise.resolve(language);
    },
    model: (body) => {
      requests.push(structuredClone(body));
      return Promise.resolve(replies[Math.min(requests.length - 1, replies.length - 1)]);
    },
    userDb: createDbFake().db,
    liveVenues: () => Promise.resolve([]),
    usage: { countSince: () => Promise.resolve(used), record: () => Promise.resolve() },
    today: () => '2026-12-09',
    now: () => new Date('2026-12-09T10:00:00Z'),
    store,
  };
  return { deps, requests, chats, reads: () => reads };
}

const systemOf = (request: Record<string, unknown>) => request.system as { type: string; text: string; cache_control?: unknown }[];
const GREEK_BLOCKS = [{ type: 'text', text: GREEK_LINE }, { type: 'text', text: GREEK_SCREENS }];
const TODAYS_BLOCKS = [
  { type: 'text', text: buildSystemPrompt(SPEC_RULES), cache_control: { type: 'ephemeral' } },
  { type: 'text', text: TODAY },
];

// --- The instructions -------------------------------------------------------

Deno.test("'el': the Greek line comes after the date; the cached rules' prompt is the same in both languages", () => {
  const greek = systemBlocks(SPEC_RULES, '2026-12-09', 'el');
  deepStrictEqual(greek, [...TODAYS_BLOCKS, ...GREEK_BLOCKS]);
  deepStrictEqual(greek[0], systemBlocks(SPEC_RULES, '2026-12-09', 'en')[0], 'one cached prefix for both languages');
  ok(!GREEK_LINE.includes('\n'), 'one line');
  ok(/reply in Greek/.test(GREEK_LINE));
  for (const word of ['«Πληρώνουν οι χαμένοι»', '«5x5»', '«Χρέωση ακύρωσης»', '«Τίνα»']) ok(GREEK_LINE.includes(word), `names ${word}`);
  ok(GREEK_LINE.includes('[[action:TAG]]'), 'the action tags stay as written');
});

Deno.test("'en', none or anything else: nothing is added, English as today", () => {
  for (const language of ['en', null, undefined, '', 'fr', 'EL']) {
    deepStrictEqual(systemBlocks(SPEC_RULES, '2026-12-09', language), TODAYS_BLOCKS, `language ${language}`);
  }
});

// --- Greek checked against the glossary -------------------------------------

type Banned = { form: string; match: string; stem?: boolean; exceptions: string[] };
type Term = { el: string };
type Pattern = { el: string };
const GLOSSARY = glossary as unknown as { terms: Term[]; patterns: Pattern[]; banned: Banned[] };

/** As tests/greek-glossary.test.ts: a banned form as a whole word (a stem only needs a word start), any case. */
function bannedRegExp(b: Banned): RegExp {
  const end = b.stem ? '' : '(?!\\p{L})';
  return new RegExp(`(?<!\\p{L})(?:${b.match})${end}`, 'iu');
}

const fold = (text: string) => text.trim().toLocaleLowerCase('el-GR');
const GLOSSARY_WORDS = new Set(GLOSSARY.terms.map((t) => fold(t.el)));
/** «Χρέωση ακύρωσης» isn't a glossary term: it's the app's own (el.json) and named by the prompt. */
const CANCELLATION_FEE = (el as unknown as { venueMoney: { debtReasons: { cancellationFee: string } } }).venueMoney.debtReasons.cancellationFee;

const GREEK_TEXTS = { GREEK_LINE, GREEK_SCREENS, ...Object.fromEntries(Object.entries(REPLIES.el).map(([k, v]) => [`REPLIES.el.${k}`, v])) };

Deno.test('the Greek holds no banned form from the glossary', () => {
  for (const [name, text] of Object.entries(GREEK_TEXTS)) {
    for (const b of GLOSSARY.banned) {
      const clean = b.exceptions.reduce((t, e) => t.replaceAll(e, ''), text);
      ok(!bannedRegExp(b).test(clean), `${name} uses banned «${b.form}»`);
    }
  }
});

Deno.test("every «word» the Greek line names is the glossary's (or the app's «Χρέωση ακύρωσης»)", () => {
  const named = [...GREEK_LINE.matchAll(/«([^»]+)»/g)].map((m) => m[1]);
  ok(named.length >= 10);
  const voice = GLOSSARY.patterns.some((p) => p.el.includes('εσύ'));
  for (const word of named) {
    const known = GLOSSARY_WORDS.has(fold(word)) || word === CANCELLATION_FEE || (word === 'εσύ' && voice);
    ok(known, `«${word}» is not in the glossary`);
  }
  strictEqual(CANCELLATION_FEE, 'Χρέωση ακύρωσης');
  ok(GREEK_LINE.includes('6,45 €'), "amounts as the glossary's Money pattern");
});

// --- Through the handler ----------------------------------------------------

Deno.test("'el': the Greek line reaches the model, on a saved chat and on the old body", async () => {
  const saved = fake('el');
  await chat(saved.deps, { text: 'Πώς κλείνω γήπεδο;' });
  deepStrictEqual(systemOf(saved.requests[0]).slice(-2), GREEK_BLOCKS);

  const old = fake('el');
  await chat(old.deps, { messages: [{ role: 'user', content: 'Γεια' }] });
  deepStrictEqual(systemOf(old.requests[0]).slice(-2), GREEK_BLOCKS);
});

Deno.test("'en' and none: the model gets today's instructions, nothing added", async () => {
  for (const language of ['en', null]) {
    const f = fake(language);
    await chat(f.deps, { text: 'How do I book?' });
    deepStrictEqual(systemOf(f.requests[0]), TODAYS_BLOCKS, `language ${language}`);
  }
});

Deno.test('the language is the database\'s, whatever the request body claims', async () => {
  const greek = fake('el');
  // deno-lint-ignore no-explicit-any
  await chat(greek.deps, { text: 'Hi', language: 'en', lang: 'en', locale: 'en' } as any);
  deepStrictEqual(systemOf(greek.requests[0]).slice(-2), GREEK_BLOCKS);

  const english = fake(null);
  // deno-lint-ignore no-explicit-any
  await chat(english.deps, { messages: [{ role: 'user', content: 'Hi' }], language: 'el' } as any);
  deepStrictEqual(systemOf(english.requests[0]), TODAYS_BLOCKS);
  strictEqual(english.reads(), 1, 'read once per request');
});

Deno.test('the tool loop keeps the Greek line on every model call', async () => {
  const f = fake('el', [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'nope', input: {} }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Ναι.' }] },
  ]);
  await chat(f.deps, { text: 'Πότε;' });
  strictEqual(f.requests.length, 2);
  for (const request of f.requests) deepStrictEqual(systemOf(request).slice(-2), GREEK_BLOCKS);
});

Deno.test('the support email stays English: the button is the same tag, and the chat keeps the player\'s own title', async () => {
  const f = fake('el', [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Γράψε στην υποστήριξη.\n[[action:contact_support]]' }] }]);
  const result = await chat(f.deps, { text: 'Δεν μπορώ να πληρώσω\nβοήθεια' });
  const [, answer] = result.body.messages as StoredMessage[];
  deepStrictEqual({ body: answer.body, actions: answer.actions }, { body: 'Γράψε στην υποστήριξη.', actions: ['contact_support'] });
  strictEqual(f.chats.get(NEW_CHAT), 'Δεν μπορώ να πληρώσω', "the first line the player wrote, not a translation");
});

// --- The server's own replies ------------------------------------------------

Deno.test('the plain reply (a refusal or an empty answer): Greek for el, English otherwise', async () => {
  for (const [language, expected] of [['el', REPLIES.el.fallback], ['en', FALLBACK_REPLY], [null, FALLBACK_REPLY]] as const) {
    const refused = fake(language, [{ stop_reason: 'refusal', content: [] }]);
    deepStrictEqual(await chat(refused.deps, { messages: [{ role: 'user', content: 'Hi' }] }), { status: 200, body: { reply: expected } });

    const empty = fake(language, [{ stop_reason: 'end_turn', content: [{ type: 'text', text: '[[action:book]]' }] }]);
    const saved = await chat(empty.deps, { text: 'Hi' });
    strictEqual((saved.body.messages as StoredMessage[])[1].body, expected, `only tags, language ${language}`);
  }
  strictEqual(REPLIES.en.fallback, FALLBACK_REPLY);
});

Deno.test('the "trouble" reply after too many tool calls: Greek for el, English otherwise', async () => {
  const loop: ModelResponse = { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'nope', input: {} }] };
  for (const [language, expected] of [['el', REPLIES.el.trouble], ['en', REPLIES.en.trouble], [null, REPLIES.en.trouble]] as const) {
    const f = fake(language, [loop]);
    deepStrictEqual(await chat(f.deps, { messages: [{ role: 'user', content: 'Hi' }] }), { status: 200, body: { reply: expected } });
  }
  strictEqual(REPLIES.en.trouble, "Sorry, I'm having trouble with that — try rephrasing?");
});

Deno.test('the rate-limit reply: Greek for el, English otherwise, on both bodies', async () => {
  for (const [language, expected] of [['el', REPLIES.el.rateLimited], ['en', REPLIES.en.rateLimited], [null, REPLIES.en.rateLimited]] as const) {
    const saved = fake(language, undefined, 20);
    deepStrictEqual(await chat(saved.deps, { text: 'Hi' }), { status: 429, body: { error: expected, reason: 'rate_limited' } });
    strictEqual(saved.requests.length, 0);
    const old = fake(language, undefined, 60);
    deepStrictEqual(await chat(old.deps, { messages: [{ role: 'user', content: 'Hi' }] }), { status: 429, body: { error: expected, reason: 'rate_limited' } });
  }
  strictEqual(REPLIES.en.rateLimited, "You've sent a lot of messages — please try again a bit later.");
  for (const text of Object.values(REPLIES.el)) ok(/[α-ω]/i.test(text) && text !== '', 'Greek');
});

// --- Re-check N6: the Greek app's screen names -------------------------------

type ElTree = { [key: string]: string | ElTree };
const elValues = (tree: ElTree): string[] => Object.values(tree).flatMap((v) => (typeof v === 'string' ? [v] : elValues(v)));
const EL_WORDS = new Set(elValues(el as unknown as ElTree));

Deno.test("every Greek screen name is the app's own word (el.json)", () => {
  ok(GREEK_SCREEN_NAMES.length >= 30);
  for (const [english, greek] of GREEK_SCREEN_NAMES) ok(EL_WORDS.has(greek), `«${greek}» (${english}) is not an el.json word`);
});

Deno.test('the re-check\'s English names have their Greek ones, and she is told to use them', () => {
  for (const [english, greek] of [['Join an event', 'Μπες σε διοργάνωση'], ["the venue's Book tab", 'Κράτηση'], ['the Type filter', 'Τύπος'], ['format', 'Μορφή']]) {
    ok(GREEK_SCREENS.includes(`${english} = «${greek}»`), `${english} = «${greek}»`);
  }
  ok(GREEK_SCREENS.includes('never the English names'));
  ok(!GREEK_SCREENS.includes('\n'), 'one line');
  ok(buildSystemPrompt(SPEC_RULES).includes("as the app shows it in the language you are answering in"));
});
