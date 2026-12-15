// S10A page: the tournament reads and writes (match-record.md decision 1o;
// server in 20261127130100..130400_match_s10a_*.sql) and the pure helpers
// that shape them for the screens. Standings, tiebreaks, the knockout and
// every result come from the server; nothing here computes one. The entry
// fee is the server's integer cents, only formatted.
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import type { CompetitionPlayer } from '@/lib/match/competition-api';
import { formatScore } from '@/lib/match/score-format';
import { formatEurosShort } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { greekDayLabel, tCount } from '@/lib/i18n/format';
import { eventParts, withEventTimeLabel } from '@/lib/calendar/event-time';

type RpcError = { message: string } | null;

export type TournamentStatus = 'coming_soon' | 'registration' | 'groups' | 'knockout' | 'finished' | 'cancelled';
/** One sign-up status (Panos, 1 December), from the server (tournament_header_json):
 *  not open yet (coming_soon), open (registration, before its deadline),
 *  closed (registration, deadline passed); null once the groups start. Home
 *  and the tournament page both show this field. */
export type SignUpStatus = 'not_open' | 'open' | 'closed';
export type TournamentStage = 'group' | 'qf' | 'sf' | 'final';
export type GroupLetter = 'A' | 'B' | 'C' | 'D';

export const GROUP_LETTERS: readonly GroupLetter[] = ['A', 'B', 'C', 'D'];

/** What every read starts with (tournament_header_json). */
export type TournamentHeader = {
  id: string;
  name: string;
  area: string;
  country: string;
  format: string;
  status: TournamentStatus;
  comingSoon: boolean;
  signUp: SignUpStatus | null;
  startDate: string | null;
  endDate: string | null;
  venueId: string | null;
  venueName: string | null;
  /** 16; null only for the EFEK tournament with no team limit (E1). */
  maxTeams: number | null;
  /** E1: the EFEK tournament. */
  efek?: boolean;
  /** S10B: the teams with a spot. */
  teamsCount: number;
  /** S10B: teams waiting for a spot. */
  waitingCount?: number;
  entryFeeCents: number;
  /** S10B: the earliest kick-off, once set (the Events cards' time). */
  firstKickoffAt?: string | null;
  championTeamId: string | null;
};

export type TournamentFixture = {
  fixtureId: string;
  stage: TournamentStage;
  group: GroupLetter | null;
  slot: string;
  kickoffAt: string | null;
  status: 'scheduled' | 'completed';
  homeTeamId: string | null;
  homeTeamName: string | null;
  homeKitColour: string | null;
  awayTeamId: string | null;
  awayTeamName: string | null;
  awayKitColour: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homePens: number | null;
  awayPens: number | null;
  decidedBy: 'match' | 'organiser' | null;
  winnerTeamId: string | null;
  matchId: string | null;
};

export type TournamentTeam = {
  teamId: string;
  teamName: string;
  kitColour: string;
  group: GroupLetter | null;
  groupPos: number | null;
};

/** S10B: a squad member, with his role and whether his entry is paid. */
export type SquadMember = CompetitionPlayer & { role?: 'starter' | 'sub'; paid?: boolean };

export type MyTournamentTeam = {
  teamId: string;
  teamName: string;
  kitColour: string;
  isCaptain: boolean;
  canEditSquad: boolean;
  /** S10B: the captain can withdraw it (before the deadline). */
  canWithdraw?: boolean;
  /** S10B: a spot, or waiting (with its place in line). */
  place?: 'spot' | 'waiting';
  waitingPosition?: number | null;
  confirmed?: boolean;
  squad: SquadMember[];
};

/** S10B: what I pay (the server's amount), by when, and whether I can now. */
export type MyEntry = { paid: boolean; canPay: boolean; amountCents: number; deadline: string | null };

/** get_tournament: the header only while Coming soon, then everything. */
export type Tournament = TournamentHeader & {
  registrationDeadline?: string | null;
  matchMinutes?: number;
  squadMin?: number;
  squadMax?: number;
  progress?: { played: number; total: number };
  featured?: TournamentFixture | null;
  teams?: TournamentTeam[];
  myTeams?: MyTournamentTeam[];
  myEntry?: MyEntry | null;
};

export type GroupRow = {
  pos: number;
  teamId: string;
  teamName: string;
  kitColour: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  qualifies: boolean;
};

export type GroupStandings = { group: GroupLetter; needsDraw: boolean; rows: GroupRow[] };
export type TournamentStandings = { rules: string; rulesCode?: string | null; groups: GroupStandings[] };

/** A knockout slot: the fixture once it exists, its sources always. */
export type KnockoutSlot = Partial<TournamentFixture> & {
  stage: Exclude<TournamentStage, 'group'>;
  slot: string;
  homeSource: string;
  awaySource: string;
};

// ---- Reads ---------------------------------------------------------------

export async function listTournaments() {
  const { data, error } = await supabase.rpc('list_tournaments');
  return { tournaments: (data as TournamentHeader[] | null) ?? [], error: error as RpcError };
}

export async function getTournament(tournamentId: string) {
  const { data, error } = await supabase.rpc('get_tournament', { p_tournament_id: tournamentId });
  return { tournament: (data as Tournament | null) ?? null, error: error as RpcError };
}

export async function getTournamentStandings(tournamentId: string) {
  const { data, error } = await supabase.rpc('get_tournament_standings', { p_tournament_id: tournamentId });
  return { standings: (data as TournamentStandings | null) ?? { rules: '', groups: [] }, error: error as RpcError };
}

export async function getTournamentMatches(tournamentId: string, teamId: string | null = null) {
  const { data, error } = await supabase.rpc('get_tournament_matches', { p_tournament_id: tournamentId, p_team_id: teamId });
  return { matches: (data as TournamentFixture[] | null) ?? [], error: error as RpcError };
}

export async function getTournamentKnockout(tournamentId: string) {
  const { data, error } = await supabase.rpc('get_tournament_knockout', { p_tournament_id: tournamentId });
  return { slots: (data as KnockoutSlot[] | null) ?? [], error: error as RpcError };
}

/** Shows or hides the admin screen; every admin call is checked on the server. */
export async function isAppAdmin() {
  try {
    const { data, error } = await supabase.rpc('is_app_admin');
    return { admin: data === true, error: error as RpcError };
  } catch (e) {
    // Offline or signed out: no admin entry.
    return { admin: false, error: { message: e instanceof Error ? e.message : 'is_app_admin failed' } };
  }
}

// ---- Captains ------------------------------------------------------------

/** The captain registers one of his teams with its kit colour and squad;
 *  S10B: subs are the members he marked as subs, the rest are starters. */
export async function registerTeam(tournamentId: string, teamId: string, kitColour: string, squad: string[], subs: string[]) {
  const { error } = await supabase.rpc('register_team_for_tournament', {
    p_tournament_id: tournamentId,
    p_team_id: teamId,
    p_kit_colour: kitColour,
    p_squad: squad,
    p_subs: subs,
  });
  return { error: error as RpcError };
}

export async function setSquad(tournamentId: string, teamId: string, squad: string[], subs: string[]) {
  const { error } = await supabase.rpc('set_tournament_squad', {
    p_tournament_id: tournamentId,
    p_team_id: teamId,
    p_squad: squad,
    p_subs: subs,
  });
  return { error: error as RpcError };
}

// ---- Admins --------------------------------------------------------------

/** The admin form's fields, as the server's JSON keys. Dates are Cyprus days
 *  (YYYY-MM-DD); the deadline is an ISO instant. */
export type TournamentInput = {
  name: string;
  area: string;
  format: string;
  entryFeeCents: number;
  matchMinutes: number;
  squadSubs: number;
  country?: string;
  venueId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  registrationDeadline?: string | null;
  /** E1 decision 1: 16, or null for no team limit (EFEK only). */
  maxTeams?: number | null;
  /** E1: chosen at creation only. */
  efek?: boolean;
};

export async function adminCreateTournament(input: TournamentInput) {
  const { data, error } = await supabase.rpc('admin_create_tournament', { p: { maxTeams: 16, ...input } });
  return { id: (data as string | null) ?? null, error: error as RpcError };
}

/** Only the keys sent change (the server merges them). */
export async function adminUpdateTournament(tournamentId: string, input: Partial<TournamentInput>) {
  const { error } = await supabase.rpc('admin_update_tournament', { p_tournament_id: tournamentId, p: input });
  return { error: error as RpcError };
}

export async function adminOpenRegistration(tournamentId: string) {
  const { error } = await supabase.rpc('admin_open_registration', { p_tournament_id: tournamentId });
  return { error: error as RpcError };
}

export type GroupsInput = Record<GroupLetter, string[]>;

export async function adminSetGroups(tournamentId: string, groups: GroupsInput) {
  const { error } = await supabase.rpc('admin_set_groups', { p_tournament_id: tournamentId, p_groups: groups });
  return { error: error as RpcError };
}

export async function adminDrawGroups(tournamentId: string) {
  const { error } = await supabase.rpc('admin_draw_groups', { p_tournament_id: tournamentId });
  return { error: error as RpcError };
}

export async function adminSetFixtureTime(fixtureId: string, kickoffAt: string) {
  const { error } = await supabase.rpc('admin_set_fixture_time', { p_fixture_id: fixtureId, p_kickoff_at: kickoffAt });
  return { error: error as RpcError };
}

/** Pens only for a level knockout score; null otherwise (the server checks). */
export async function adminSetResult(
  fixtureId: string,
  home: number,
  away: number,
  pens: { home: number; away: number } | null,
) {
  const { error } = await supabase.rpc('admin_set_result', {
    p_fixture_id: fixtureId,
    p_home: home,
    p_away: away,
    p_home_pens: pens?.home ?? null,
    p_away_pens: pens?.away ?? null,
  });
  return { error: error as RpcError };
}

/** The organiser's draw: the tied teams of one group, highest first. */
export async function adminSetDrawOrder(tournamentId: string, group: GroupLetter, teamIds: string[]) {
  const { error } = await supabase.rpc('admin_set_draw_order', {
    p_tournament_id: tournamentId,
    p_group: group,
    p_team_ids: teamIds,
  });
  return { error: error as RpcError };
}

export async function adminCloseTournament(tournamentId: string) {
  const { error } = await supabase.rpc('admin_close_tournament', { p_tournament_id: tournamentId });
  return { error: error as RpcError };
}

// ---- Admin squads ---------------------------------------------------------

/** One squad change (tournament_squad_changes), as the admin reads it. */
export type SquadChange = {
  player: CompetitionPlayer;
  change: 'added' | 'removed';
  byAdmin: boolean;
  /** null when that account is gone. */
  changedBy: CompetitionPlayer | null;
  changedAt: string;
};

/** S10B: a squad member, with the role the captain (or an admin) gave him. */
export type AdminSquadPlayer = CompetitionPlayer & { role?: 'starter' | 'sub' };

export type AdminSquadTeam = {
  teamId: string;
  teamName: string;
  kitColour: string;
  squad: AdminSquadPlayer[];
  /** The team's members in no squad of this tournament. */
  candidates: CompetitionPlayer[];
  /** The last 20, newest first. */
  changes: SquadChange[];
};

export type AdminSquads = { squadMin: number; squadMax: number; teams: AdminSquadTeam[] };

/** Every registered team's squad, its possible additions and its log
 *  (admins only; the server refuses anyone else with not_admin). */
export async function adminGetTournamentSquads(tournamentId: string) {
  const { data, error } = await supabase.rpc('admin_get_tournament_squads', { p_tournament_id: tournamentId });
  if (error || !data) return { squads: null, error: error as RpcError };
  const raw = data as Partial<AdminSquads>;
  const squads: AdminSquads = {
    squadMin: raw.squadMin ?? 0,
    squadMax: raw.squadMax ?? 0,
    teams: (raw.teams ?? []).map((t) => ({ ...t, squad: t.squad ?? [], candidates: t.candidates ?? [], changes: t.changes ?? [] })),
  };
  return { squads, error: null as RpcError };
}

/** An admin sets a team's squad at any stage before the tournament ends,
 *  with its subs (S10B: the rest are starters); the server checks the size,
 *  the starters, membership and one squad per player. */
export async function adminSetSquad(tournamentId: string, teamId: string, squad: string[], subs: string[]) {
  const { error } = await supabase.rpc('admin_set_squad', {
    p_tournament_id: tournamentId,
    p_team_id: teamId,
    p_squad: squad,
    p_subs: subs,
  });
  return { error: error as RpcError };
}

// ---- Helpers -------------------------------------------------------------

/** N4b-5b: the month codes whose short English names are in the words files
 *  ("Sep", not Intl's "Sept"). */
export const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "Dec" for a month number (1 to 12), from the words files. */
export function shortMonth(month: number): string {
  return t(`leagues.months.${MONTH_KEYS[month - 1]}`);
}

/** "6 Dec" for a date key. */
function dayLabel(key: string): string {
  return greekDayLabel(key, { day: 'numeric', month: 'short' }) ?? `${Number(key.slice(8, 10))} ${shortMonth(Number(key.slice(5, 7)))}`;
}

/** "6–14 Dec", "6 Dec", or "Coming soon" when the dates aren't set yet. */
export function tournamentDates(tour: Pick<TournamentHeader, 'startDate' | 'endDate'>): string {
  if (!tour.startDate) return t('leagues.stage.comingSoon');
  if (!tour.endDate || tour.endDate === tour.startDate) return dayLabel(tour.startDate);
  const sameMonth = tour.startDate.slice(0, 7) === tour.endDate.slice(0, 7);
  return sameMonth
    ? `${Number(tour.startDate.slice(8, 10))}–${dayLabel(tour.endDate)}`
    : `${dayLabel(tour.startDate)} – ${dayLabel(tour.endDate)}`;
}

/** "€12 per player" (Home's featured card, S10B): the server's cents, shown
 *  only. Whole euros drop the cents. */
export function entryFeeAmount(entryFeeCents: number): string {
  return t('ui.perPlayer', { price: formatEurosShort(entryFeeCents) });
}

/** "€12 per player" (S10B: collected in the app, spec 13 "Tournament
 *  entry"); "Free" with no fee. */
export function entryFeeLine(entryFeeCents: number): string {
  if (entryFeeCents === 0) return t('leagues.tournament.free');
  return entryFeeAmount(entryFeeCents);
}

/** The words for the server's sign-up status, everywhere it shows. */
export function signUpLabel(signUp: SignUpStatus): string {
  return t(`leagues.tournament.signUp.${signUp}`);
}

/** The status in words: before the groups, the sign-up status (signUpLabel). */
export function tournamentStatusLabel(tour: Pick<TournamentHeader, 'status' | 'signUp'>): string {
  if ((tour.status === 'coming_soon' || tour.status === 'registration') && tour.signUp) return signUpLabel(tour.signUp);
  return t(`leagues.tournament.status.${tour.status}`);
}

/** "NC" for Nuevo Campo Cup. */
export function tournamentBadge(name: string): string {
  const words = name.replace(/[^A-Za-z ]/g, ' ').trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '').slice(0, 2)).toUpperCase();
}

export function stageTitle(stage: TournamentStage): string {
  return t(`leagues.tournament.stages.${stage}`);
}

/** A drawn knockout match decided on penalties. */
export function wentToPens(f: Pick<TournamentFixture, 'homePens' | 'awayPens'>): boolean {
  return f.homePens != null && f.awayPens != null;
}

const cyprusParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: CYPRUS_TIME_ZONE,
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Android bug hunt 12 Dec (bug 11): an EFEK tournament shows its days and
 *  times in UK time (lib/calendar/event-time.ts); every other in Cyprus time. */
type Shown = { efek?: boolean };

function parts(iso: string, { efek = false }: Shown = {}): Record<string, string> {
  if (efek) {
    const p = eventParts(iso, { efek });
    return { ...p, year: p.year.slice(-2) };
  }
  const out: Record<string, string> = {};
  for (const p of cyprusParts.formatToParts(new Date(iso))) out[p.type] = p.value;
  return out;
}

/** "AP" (after penalties), "FT", the kick-off time ("19:00" Cyprus, "17:00 UK time" for EFEK), or "". */
export function fixtureStatusLabel(f: Pick<TournamentFixture, 'status' | 'kickoffAt' | 'homePens' | 'awayPens'>, shown: Shown = {}): string {
  if (f.status === 'completed') return wentToPens(f) ? t('leagues.tournament.ap') : t('leagues.status.ft');
  if (!f.kickoffAt) return '';
  const p = parts(f.kickoffAt, shown);
  return withEventTimeLabel(`${p.hour}:${p.minute}`, shown.efek === true);
}

/** "07/12/26": the day (UK for EFEK, Cyprus otherwise); empty without a kick-off. */
export function fixtureDateLabel(f: Pick<TournamentFixture, 'kickoffAt'>, shown: Shown = {}): string {
  if (!f.kickoffAt) return '';
  const p = parts(f.kickoffAt, shown);
  return `${p.day}/${p.month}/${p.year}`;
}

/** "AP 4 : 3": the shootout, home first (formatScore); null when there was none. */
export function shootoutText(f: Pick<TournamentFixture, 'homePens' | 'awayPens'>): string | null {
  return wentToPens(f) ? t('leagues.tournament.shootout', { score: formatScore(f.homePens, f.awayPens) }) : null;
}

export type FixtureSection = { key: string; title: string; data: TournamentFixture[] };

/** "Not scheduled": the section of matches without a kick-off. */
export function notScheduled(): string {
  return t('leagues.status.notScheduled');
}

/** By date: one section per day (UK for EFEK, Cyprus otherwise), earliest first, then Not scheduled. */
export function groupFixturesByDate(rows: TournamentFixture[], shown: Shown = {}): FixtureSection[] {
  const dated = rows.filter((f) => f.kickoffAt).sort((a, b) => a.kickoffAt!.localeCompare(b.kickoffAt!));
  const sections: FixtureSection[] = [];
  for (const f of dated) {
    const p = parts(f.kickoffAt!, shown);
    const key = `20${p.year}-${p.month}-${p.day}`;
    const last = sections[sections.length - 1];
    if (last && last.key === key) last.data.push(f);
    else {
      const title =
        greekDayLabel(key, { weekday: 'short', day: 'numeric', month: 'short' }) ??
        `${p.weekday} ${Number(p.day)} ${shortMonth(Number(p.month))}`;
      sections.push({ key, title, data: [f] });
    }
  }
  const undated = rows.filter((f) => !f.kickoffAt);
  if (undated.length > 0) sections.push({ key: 'none', title: notScheduled(), data: undated });
  return sections;
}

/** By group: Group A to D, the group's matches only. */
export function groupFixturesByGroup(rows: TournamentFixture[]): FixtureSection[] {
  return GROUP_LETTERS.map((g) => ({
    key: g,
    title: t('leagues.standings.group', { group: g }),
    data: rows.filter((f) => f.stage === 'group' && f.group === g),
  })).filter((s) => s.data.length > 0);
}

const STAGE_ORDER: TournamentStage[] = ['group', 'qf', 'sf', 'final'];

/** By round: Group stage, Quarter-finals, Semi-finals, Final. */
export function groupFixturesByRound(rows: TournamentFixture[]): FixtureSection[] {
  return STAGE_ORDER.map((stage) => ({
    key: stage,
    title: stageTitle(stage),
    data: rows.filter((f) => f.stage === stage),
  })).filter((s) => s.data.length > 0);
}

/** The bracket as drawn (decision 1o, changed 24 November): the left half is
 *  QF1 and QF3 into SF1, the right half QF2 and QF4 into SF2, then the final,
 *  so a group's two teams can only meet in the final. */
export function bracketHalves(slots: KnockoutSlot[]) {
  const bySlot = new Map(slots.map((s) => [s.slot, s]));
  const pick = (names: string[]) => names.map((n) => bySlot.get(n)).filter((slot): slot is KnockoutSlot => !!slot);
  return {
    left: { quarters: pick(['QF1', 'QF3']), semi: bySlot.get('SF1') ?? null },
    right: { quarters: pick(['QF2', 'QF4']), semi: bySlot.get('SF2') ?? null },
    final: bySlot.get('F') ?? null,
  };
}

/** Bug hunt 15 Dec, bug 9: a knockout slot's code in the app's language
 *  ("QF1" / «Προημ. 1», "SF2" / «Ημιτ. 2», "F" / «Τελικός»). The codes come
 *  from tournament_bracket(); anything else shows as the server sends it. */
export function slotText(slot: string): string {
  if (slot === 'F') return t('leagues.tournament.final');
  const m = /^(QF|SF)(\d)$/.exec(slot);
  if (!m) return slot;
  return t(m[1] === 'QF' ? 'leagues.tournament.slot.qf' : 'leagues.tournament.slot.sf', { n: m[2] });
}

/** Bug hunt 15 Dec, bug 9: where a side's team comes from, until it is
 *  known: "Winner QF1" / «Νικήτρια Προημ. 1», "A1" / «Όμιλος A #1». */
export function sourceText(source: string): string {
  const winner = /^Winner ((QF|SF)\d)$/.exec(source);
  if (winner) return t('leagues.tournament.source.winner', { slot: slotText(winner[1]) });
  const group = /^([A-D])([12])$/.exec(source);
  if (group) return t('leagues.tournament.source.group', { group: group[1], position: group[2] });
  return source;
}

/** The team, or where it comes from ("Winner QF1", "A1") until it is known. */
export function slotSide(s: KnockoutSlot, side: 'home' | 'away'): { teamId: string | null; name: string; kitColour: string | null } {
  const id = side === 'home' ? s.homeTeamId : s.awayTeamId;
  const name = side === 'home' ? s.homeTeamName : s.awayTeamName;
  const kit = side === 'home' ? s.homeKitColour : s.awayKitColour;
  if (id && name) return { teamId: id, name, kitColour: kit ?? null };
  return { teamId: null, name: sourceText(side === 'home' ? s.homeSource : s.awaySource), kitColour: null };
}

/** The registration card's main action: Register while sign-up is open and
 *  I captain a team that isn't in; Edit squad while the server lets me. */
export function registrationAction(
  t: Pick<Tournament, 'status' | 'signUp' | 'myTeams' | 'teamsCount' | 'maxTeams'>,
  captainTeamIds: string[],
): 'register' | 'edit' | null {
  if (t.status !== 'registration') return null;
  const mine = t.myTeams ?? [];
  if (mine.some((m) => m.isCaptain && m.canEditSquad)) return 'edit';
  // Sign-up closed: no new teams (the server refuses them too).
  if (t.signUp !== 'open') return null;
  const registered = new Set(mine.map((m) => m.teamId));
  if (t.maxTeams !== null && t.teamsCount >= t.maxTeams) return null;
  if (captainTeamIds.length === 0 || captainTeamIds.some((id) => !registered.has(id))) return 'register';
  return null;
}

/** "3 of 16 teams"; with no team limit (the EFEK tournament, E1) just the
 *  count: "1 team", "5 teams" (Panos, 7 December: it read "1 of null teams"). */
export function teamsCountLabel(tour: Pick<Tournament, 'teamsCount' | 'maxTeams'>): string {
  if (tour.maxTeams === null || tour.maxTeams === undefined) return tCount('leagues.tournament.teams', tour.teamsCount);
  return tCount('leagues.tournament.teamsOf', tour.teamsCount, { max: tour.maxTeams });
}

/** "6 of 5–7": the squad against the tournament's min and max. */
export function squadCountLabel(count: number, min: number, max: number): string {
  return t('leagues.tournament.squadCount', { size: count, range: min === max ? String(min) : `${min}–${max}` });
}

/** "Added Nikos" or "Removed Nikos". */
export function squadChangeTitle(c: Pick<SquadChange, 'player' | 'change'>): string {
  return t(c.change === 'added' ? 'leagues.tournament.added' : 'leagues.tournament.removed', { name: c.player.name });
}

/** "Admin Panos · 06/12/26 19:05": who (and as what), then when in Cyprus time. */
export function squadChangeMeta(c: Pick<SquadChange, 'byAdmin' | 'changedBy' | 'changedAt'>): string {
  const who = [t(c.byAdmin ? 'leagues.tournament.byAdmin' : 'leagues.tournament.byCaptain'), c.changedBy?.name].filter(Boolean).join(' ');
  const p = parts(c.changedAt);
  return `${who} · ${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}
