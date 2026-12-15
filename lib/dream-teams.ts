// S21: dream teams (decided by Dimitris, 28 November 2026). A dream team is
// real footballers (Wikidata) in one format, with a formation preset: the
// goalkeeper on top, then defence, midfield and attack, and a bench of up to
// three. Everything here mirrors the server (supabase/migrations/
// 20261128191628_match_s21_dream_teams.sql), which checks it all again; the
// app never sends anything the server trusts.
import { countryText } from '@/lib/flags';
import { t } from '@/lib/i18n';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { supabase } from '@/lib/supabase';

export const DREAM_FORMATS = [5, 6, 7, 9, 11] as const;
export type DreamFormat = (typeof DREAM_FORMATS)[number];

/** Defence-midfield-attack; two numbers are defence and attack. The first is the default. */
export const FORMATIONS: Record<DreamFormat, readonly string[]> = {
  5: ['1-2-1', '2-1-1', '2-2'],
  6: ['2-1-2', '2-2-1', '3-1-1'],
  7: ['2-3-1', '3-2-1', '3-1-2'],
  9: ['3-3-2', '3-2-3', '4-3-1'],
  11: ['4-3-3', '4-4-2', '3-5-2'],
};

export const BENCH_SLOTS = ['B1', 'B2', 'B3'] as const;
/** How many players auto-fill may ask for at once (the server's cap). */
const AUTOFILL_MAX = 14;

export type Position = 'GK' | 'DEF' | 'MID' | 'FWD';
export const POSITIONS: readonly Position[] = ['GK', 'DEF', 'MID', 'FWD'];

/** N4b-5d: a position in full ("Goalkeeper"), in the language shown now. */
const POSITION_NAME_KEYS: Record<Position, string> = {
  GK: 'games.positionNames.gk',
  DEF: 'games.positionNames.def',
  MID: 'games.positionNames.mid',
  FWD: 'games.positionNames.fwd',
};

/** N4b-5d: a position's short code (GK, DEF, MID, FWD). Android bug hunt
 *  12 Dec (bug 18): Greek has its own («ΤΕΡ», «ΑΜΥ», «ΚΕΝ», «ΕΠΙ»), only for
 *  the Dream Team pitch's empty slots and the Grid's position circles; every
 *  other place says the position in full (positionName). */
const POSITION_CODE_KEYS: Record<Position, string> = {
  GK: 'games.positions.gk',
  DEF: 'games.positions.def',
  MID: 'games.positions.mid',
  FWD: 'games.positions.fwd',
};

export function positionName(position: Position): string {
  const key = POSITION_NAME_KEYS[position];
  return key ? t(key) : position;
}

export function positionCode(position: Position): string {
  const key = POSITION_CODE_KEYS[position];
  return key ? t(key) : position;
}

/** The bench's code on an empty disc (SUB). */
export function benchCode(): string {
  return t('games.positions.sub');
}

export type Footballer = {
  id: string;
  name: string;
  nationality: string | null;
  position: Position;
  birthYear: number | null;
  activeFrom: number | null;
  activeTo: number | null;
  /** The country's flag colours, hex, from the server's data (never theme colours). */
  shirtColours: string[];
  /** Futty Games v2: "Ronaldo (Brazil)" when two share a name; the name otherwise. */
  displayName?: string;
  /** Futty Games v2: the flag's code for lib/flags ("ES", "GB-ENG"). */
  countryCode?: string | null;
};

export type DreamPlayer = Footballer & { slot: string };

export type DreamTeam = {
  ownerId: string;
  ownerName: string;
  /** Null for a minor seen by someone else (A5). */
  ownerUsername: string | null;
  mine: boolean;
  /** Only an adult owner with a username; a minor shares the image only. */
  canShareLink: boolean;
  format: DreamFormat;
  /** Null until the team is first saved. */
  formation: string | null;
  updatedAt: string | null;
  players: DreamPlayer[];
};

export type DreamSummary = { format: DreamFormat; saved: boolean; formation: string | null; starters: number }[];

export type Slot = { key: string; position: Position };
/** Slot key → footballer. Starters are S1..S<format>; the bench B1..B3. */
export type Lineup = Partial<Record<string, Footballer>>;

export function isDreamFormat(n: number): n is DreamFormat {
  return (DREAM_FORMATS as readonly number[]).includes(n);
}

/** A route param ("5", or ["5"]) as a format, or null. */
export function parseFormat(param: string | string[] | undefined): DreamFormat | null {
  const raw = Array.isArray(param) ? param[0] : param;
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return isDreamFormat(n) ? n : null;
}

export function formatTitle(format: DreamFormat, ownerFirstName: string | null): string {
  const label = gameFormatLabel(format);
  return ownerFirstName ? t('games.dream.owners', { owner: ownerFirstName, format: label }) : t('games.dream.yours', { format: label });
}

function rowCounts(format: DreamFormat, formation: string): number[] | null {
  const parts = formation.split('-').map(Number);
  if (parts.some((n) => !Number.isInteger(n) || n < 1)) return null;
  if (parts.reduce((a, b) => a + b, 0) !== format - 1) return null;
  return parts;
}

function rowPositions(parts: number[]): Position[] {
  if (parts.length === 2) return ['DEF', 'FWD'];
  return ['DEF', 'MID', 'FWD'];
}

/** The starting slots in rows, top to bottom: the goalkeeper, then the
 *  formation's lines. A formation that doesn't fit uses the default. */
export function slotRows(format: DreamFormat, formation: string | null): Slot[][] {
  const parts = (formation && rowCounts(format, formation)) || rowCounts(format, FORMATIONS[format][0])!;
  const positions = rowPositions(parts);
  const rows: Slot[][] = [[{ key: 'S1', position: 'GK' }]];
  let next = 2;
  parts.forEach((count, i) => {
    rows.push(Array.from({ length: count }, () => ({ key: `S${next++}`, position: positions[i] })));
  });
  return rows;
}

export function slotPosition(format: DreamFormat, formation: string | null, key: string): Position | null {
  return slotRows(format, formation).flat().find((slot) => slot.key === key)?.position ?? null;
}

const isStarter = (key: string) => key.startsWith('S');

export function starterCount(lineup: Lineup): number {
  return Object.entries(lineup).filter(([key, f]) => isStarter(key) && f).length;
}

/** Puts a footballer in a slot. A footballer appears once per team, so one
 *  already in the team moves. */
export function place(lineup: Lineup, slot: string, footballer: Footballer): Lineup {
  const next: Lineup = {};
  for (const [key, f] of Object.entries(lineup)) {
    if (f && f.id !== footballer.id) next[key] = f;
  }
  next[slot] = footballer;
  return next;
}

export function removeSlot(lineup: Lineup, slot: string): Lineup {
  const next = { ...lineup };
  delete next[slot];
  return next;
}

/** Drag and drop: the two slots trade players (either may be empty). */
export function swapSlots(lineup: Lineup, a: string, b: string): Lineup {
  if (a === b) return lineup;
  const next = { ...lineup };
  const fa = lineup[a];
  const fb = lineup[b];
  delete next[a];
  delete next[b];
  if (fb) next[a] = fb;
  if (fa) next[b] = fa;
  return next;
}

/** What save_dream_team takes: slot → Wikidata id, only slots the format has. */
export function lineupPayload(lineup: Lineup, format: DreamFormat): Record<string, string> {
  const payload: Record<string, string> = {};
  for (const [key, f] of Object.entries(lineup)) {
    if (!f) continue;
    const fits = isStarter(key) ? Number(key.slice(1)) <= format : (BENCH_SLOTS as readonly string[]).includes(key);
    if (fits) payload[key] = f.id;
  }
  return payload;
}

export function lineupFromPlayers(players: DreamPlayer[]): Lineup {
  const lineup: Lineup = {};
  for (const { slot, ...footballer } of players) lineup[slot] = footballer;
  return lineup;
}

export function emptyStarterSlots(format: DreamFormat, formation: string | null, lineup: Lineup): Slot[] {
  return slotRows(format, formation)
    .flat()
    .filter((slot) => !lineup[slot.key]);
}

export type AutofillFetch = (position: Position, exclude: string[], count: number) => Promise<Footballer[]>;

/** Fills the empty starting spots with well-known players of each spot's
 *  position. Filled spots and the bench stay as they are. */
export async function autofillLineup(
  format: DreamFormat,
  formation: string | null,
  lineup: Lineup,
  fetch: AutofillFetch,
): Promise<Lineup> {
  const empty = emptyStarterSlots(format, formation, lineup);
  if (empty.length === 0) return lineup;
  let next = lineup;
  for (const position of POSITIONS) {
    const slots = empty.filter((slot) => slot.position === position);
    if (slots.length === 0) continue;
    const exclude = Object.values(next)
      .filter((f): f is Footballer => Boolean(f))
      .map((f) => f.id);
    const picks = await fetch(position, exclude, Math.min(slots.length, AUTOFILL_MAX));
    picks.slice(0, slots.length).forEach((footballer, i) => {
      next = place(next, slots[i].key, footballer);
    });
  }
  return next;
}

// ---- Words ---------------------------------------------------------------------

/** Name particles kept with the surname: "De Bruyne", "van Dijk". */
const PARTICLES = new Set(['de', 'da', 'das', 'do', 'dos', 'di', 'del', 'della', 'van', 'von', 'der', 'den', 'la', 'le', 'el', 'al', 'ter', 'ten', 'du', 'st']);

/** The shirt's name: the last name with its particles. */
export function surname(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return words[0] ?? '';
  let start = words.length - 1;
  while (start > 1 && PARTICLES.has(words[start - 1].toLowerCase())) start -= 1;
  return words.slice(start).join(' ');
}

export function yearsActive(from: number | null, to: number | null): string | null {
  // Bug hunt 15 Dec, bug 11: a spell inside one year is that year («2019»).
  if (from !== null && to !== null) return from === to ? String(from) : `${from}–${to}`;
  if (from !== null) return t('games.clues.sinceNow', { from });
  if (to !== null) return t('games.clues.until', { to });
  return null;
}

export function footballerLine(f: Footballer): string {
  return [countryText(f.nationality, f.countryCode), positionName(f.position), yearsActive(f.activeFrom, f.activeTo)].filter(Boolean).join(' · ');
}

export function dreamTeamLink(username: string, format: DreamFormat): string {
  return `https://futty.app/p/${encodeURIComponent(username)}/dream/${format}`;
}

/** One line: what happened and what to do (spec 15, errors). */
export function dreamErrorMessage(message: string): string {
  if (message.includes('blocked')) return t('games.dream.errors.blocked');
  if (message.includes('duplicate_footballer')) return t('games.dream.errors.duplicate');
  if (message.includes('unknown_footballer')) return t('games.dream.errors.unknown');
  if (message.includes('too_young')) return t('games.errors.tooYoung');
  return t('ui.errors.tryAgain');
}

// ---- Server --------------------------------------------------------------------

export type Result<T> = { data: T; error: null } | { data: null; error: string };

async function call<T>(fn: string, args: Record<string, unknown>): Promise<Result<T>> {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) return { data: null, error: dreamErrorMessage(error.message ?? '') };
    return { data: data as T, error: null };
  } catch {
    return { data: null, error: dreamErrorMessage('') };
  }
}

export function fetchDreamTeam(profileId: string, format: DreamFormat) {
  return call<DreamTeam | null>('get_dream_team', { p_profile_id: profileId, p_format: format });
}

export function fetchDreamTeamByUsername(username: string, format: DreamFormat) {
  return call<DreamTeam | null>('get_dream_team_by_username', { p_username: username, p_format: format });
}

export function fetchDreamTeamSummary(profileId: string) {
  return call<DreamSummary | null>('get_dream_team_summary', { p_profile_id: profileId });
}

export function saveDreamTeam(format: DreamFormat, formation: string, lineup: Lineup) {
  return call<DreamTeam>('save_dream_team', {
    p_format: format,
    p_formation: formation,
    p_players: lineupPayload(lineup, format),
  });
}

export function searchFootballers(query: string, position: Position | null) {
  return call<Footballer[]>('search_footballers', { p_query: query, p_position: position, p_limit: 30 });
}

/** The games' guess list (12 December): one row per name, so nothing in it
 *  tells same-name footballers apart; the server accepts the name if any
 *  footballer of that name is right. */
export function searchGuessFootballers(query: string) {
  return call<Footballer[]>('search_guess_footballers', { p_query: query, p_limit: 30 });
}

export const fetchAutofill: AutofillFetch = async (position, exclude, count) => {
  const result = await call<Footballer[]>('footballers_for_autofill', {
    p_position: position,
    p_exclude: exclude,
    p_count: count,
  });
  if (result.error !== null) throw new Error(result.error);
  return result.data ?? [];
};
