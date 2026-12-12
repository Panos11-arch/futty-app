// A6 and A6b share cards (docs/specs/05-product.md section 6): result, man
// of the match, hat-trick and Team of the Week, at Instagram story
// proportions. Each is a react-native-svg <Svg> (words and shapes) with the
// Futty logo and the team avatars laid over it as views, all in one view
// that the export captures. The canvas is 360 x 640 card units, a third of
// 1080 x 1920, so the type tokens apply at their own sizes; a card drawn at
// any width scales as one. Every word comes from the server through
// lib/match/share-card.ts, unchanged.
//
// Instagram (Anghelo, 29 November): nothing is drawn in the top or bottom
// 250 px (SAFE_TOP, SAFE_BOTTOM), where the story's own controls sit. At the
// foot of the safe area, a band the content never enters: the "Book on
// Futty" QR (https://futty.app, drawn as one <Path> so it is in the PNG),
// futty.app, and the venue's "@handle" when it has one.
//
// The look (Futty Night, Panos 11 December), fixed whatever the phone's mode
// (the PNG is the same for everyone), from darkPalette only: the canvas, the
// Futty logo (logo-mark.png) left of the "Futty" wordmark in ink, the date
// and venue in muted, a small pill in the card's feature colour (result and
// hat-trick: Matches; man of the match: Leagues; Team of the Week: Team of
// the Week), then a rounded night panel. On the result card the panel holds
// both team avatars (components/match/team-badge.tsx) with a thin ring in the
// kit colour, the score in green between them, each name under its avatar and
// the scorers in two columns; under it, a surface strip with the man of the
// match. The QR is dark on a white square (lightPalette's surface and ink) so
// phones can scan it. Green is used only on the night panel.
import { Image } from 'expo-image';
import { Fragment, type ReactNode, type Ref } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';

import { TeamBadge } from '@/components/match/team-badge';
import { darkPalette, kitColours, lightPalette, radius, space, type } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { formatScore, scoreLine } from '@/lib/match/score-format';
import {
  bookQr,
  type HatTrickCardData,
  type ShareCardData,
  type ShareCardTeam,
  type TotwPlayerCardData,
  type TotwTeamCardData,
} from '@/lib/match/share-card';
import { storyPoints } from '@/lib/match/share-export';
import { teamKit } from '@/lib/team-kit';
import { gameFormatLabel } from '@/lib/i18n/game-format';

/** The card's colours: Futty Night, whatever the phone's mode. */
const C = darkPalette;

const LOGO_MARK = require('@/assets/images/logo-mark.png');

/** The canvas, in card units: a third of the 1080 x 1920 PNG. */
export const CARD = { width: 360, height: 640 } as const;
/** Instagram's overlays: 250 px at the top and the bottom of the 1920 px story. */
export const SAFE_TOP = 250 / 3;
export const SAFE_BOTTOM = CARD.height - 250 / 3;
/** The QR's white square: 216 px in the PNG. */
export const QR_SIZE = 72;
/** The white margin around the code, so a phone finds its edges. */
const QR_QUIET = space.xs;
/** The code itself, inside the square. */
export const QR_CODE_SIZE = QR_SIZE - QR_QUIET * 2;
/** The footer band (QR, Book on Futty, futty.app, @handle); content stays above it. */
export const BAND_TOP = SAFE_BOTTOM - QR_SIZE;

const MID = CARD.width / 2;
const EDGE = space.xl;
const WIDTH = CARD.width - EDGE * 2;
/** The score is drawn at twice the display size, smaller when it must fit. */
const SCORE = { ...type.display, fontSize: type.display.fontSize * 2, lineHeight: type.display.lineHeight * 2 };

/** The Futty logo beside the wordmark. */
const LOGO = space.xxl;
const WORDMARK = type.display;
/** About how wide "Futty" is in the wordmark font. */
const WORDMARK_WIDTH = WORDMARK.fontSize * 0.5 * 'Futty'.length;
const BRAND_LEFT = MID - (LOGO + space.sm + WORDMARK_WIDTH) / 2;
const WORDMARK_Y = SAFE_TOP + WORDMARK.lineHeight;
/** The logo's top: centred on the wordmark's letters. */
const LOGO_TOP = WORDMARK_Y - WORDMARK.fontSize * 0.35 - LOGO / 2;
const WHEN_Y = WORDMARK_Y + type.callout.lineHeight + space.sm;

const PILL_TOP = WHEN_Y + space.md;
const PILL_HEIGHT = type.caption.lineHeight + space.sm;
/** Where a card's own content starts and must end. */
export const CONTENT_TOP = PILL_TOP + PILL_HEIGHT + space.lg;
export const CONTENT_BOTTOM = BAND_TOP - space.lg;

/** The surface strip under a card's night panel. */
const STRIP_HEIGHT = space.md * 2 + type.caption.lineHeight + type.headline.lineHeight;
const STRIP_TOP = CONTENT_BOTTOM - STRIP_HEIGHT;
/** A night panel's foot when a strip sits under it. */
const PANEL_ABOVE_STRIP = STRIP_TOP - space.md;

type Font = { fontSize: number; lineHeight: number; fontFamily: string };

/** Shrinks a font so a line of `text` fits `width` (an average glyph is about `em` of the size). */
function fit(font: Font, text: string, width = WIDTH, em = 0.6): Font {
  const size = Math.min(font.fontSize, width / Math.max(1, text.length * em));
  return { ...font, fontSize: size };
}

type LineProps = {
  y: number;
  font: Font;
  fill?: string;
  x?: number;
  anchor?: 'start' | 'middle' | 'end';
  testID?: string;
  children: string;
};

/** One line of text; y is its baseline. */
function Line({ y, font, fill = C.ink, x = MID, anchor = 'middle', testID, children }: LineProps) {
  return (
    <SvgText
      testID={testID}
      x={x}
      y={y}
      fill={fill}
      fontSize={font.fontSize}
      fontFamily={font.fontFamily}
      textAnchor={anchor}>
      {children}
    </SvgText>
  );
}

/** A five-pointed star centred on (cx, cy), `r` to its points: an SVG path, its commands as separate codes. */
function starPath(cx: number, cy: number, r: number): string {
  const inner = r * 0.42;
  const points = Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const d = i % 2 === 0 ? r : inner;
    return `${(cx + d * Math.cos(angle)).toFixed(2)} ${(cy + d * Math.sin(angle)).toFixed(2)}`;
  });
  return [...points.flatMap((point, i) => [i === 0 ? 'M' : 'L', point]), 'Z'].join(' ');
}

/** The man-of-the-match star: Leagues on its Soft disc. */
function Star({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <>
      <Circle testID="card-motm-star-disc" cx={cx} cy={cy} r={r} fill={C.featureLeaguesSoft} />
      <Path testID="card-motm-star" d={starPath(cx, cy, r * 0.55)} fill={C.featureLeagues} />
    </>
  );
}

/** Each feature's colour, Soft and Line (the card's pill). */
const FEATURES = {
  matches: { ink: C.featureMatches, soft: C.featureMatchesSoft, line: C.featureMatchesLine },
  leagues: { ink: C.featureLeagues, soft: C.featureLeaguesSoft, line: C.featureLeaguesLine },
  teamOfWeek: { ink: C.featureTeamOfWeek, soft: C.featureTeamOfWeekSoft, line: C.featureTeamOfWeekLine },
} as const;

type Feature = keyof typeof FEATURES;

/** The small pill under the "when" line, in the card's feature colour. */
function Pill({ label, feature }: { label: string; feature: Feature }) {
  const colours = FEATURES[feature];
  const font = fit(type.caption, label, WIDTH - space.md * 2);
  const width = Math.min(WIDTH, label.length * font.fontSize * 0.6 + space.md * 2);
  return (
    <>
      <Rect
        testID="card-pill"
        x={MID - width / 2}
        y={PILL_TOP}
        width={width}
        height={PILL_HEIGHT}
        rx={PILL_HEIGHT / 2}
        fill={colours.soft}
        stroke={colours.line}
        strokeWidth={1}
      />
      <Line y={PILL_TOP + PILL_HEIGHT / 2 + font.fontSize * 0.35} font={font} fill={colours.ink} testID="card-pill-label">
        {label}
      </Line>
    </>
  );
}

/** A rounded night panel. */
function Panel({ top, bottom }: { top: number; bottom: number }) {
  return <Rect testID="card-panel" x={EDGE} y={top} width={WIDTH} height={bottom - top} rx={radius.card} fill={C.night} />;
}

/** The band at the foot of the safe area: Book on Futty, futty.app, @handle, and the QR. */
function BookOnFutty({ instagram }: { instagram: string | null }) {
  const { t } = useTranslation();
  const qr = bookQr(QR_CODE_SIZE);
  const first = BAND_TOP + type.headline.lineHeight;
  return (
    <>
      <Line y={first} x={EDGE} anchor="start" font={type.headline} testID="card-book">
        {t('match.share.bookOnFutty')}
      </Line>
      <Line y={first + type.caption.lineHeight} x={EDGE} anchor="start" font={type.caption} fill={C.muted} testID="card-site">
        futty.app
      </Line>
      {instagram ? (
        <Line
          y={first + type.caption.lineHeight * 2}
          x={EDGE}
          anchor="start"
          font={fit(type.caption, `@${instagram}`, WIDTH - QR_SIZE - space.lg)}
          fill={C.muted}
          testID="card-instagram">
          {`@${instagram}`}
        </Line>
      ) : null}
      <G testID="share-card-qr" x={CARD.width - EDGE - QR_SIZE} y={BAND_TOP}>
        <Rect testID="share-card-qr-square" width={QR_SIZE} height={QR_SIZE} rx={space.xs} fill={lightPalette.surface} />
        <G x={QR_QUIET} y={QR_QUIET}>
          <Path testID="share-card-qr-path" d={qr.path} stroke={lightPalette.ink} strokeWidth={qr.cellSize} strokeLinecap="butt" />
        </G>
      </G>
    </>
  );
}

export type CardProps<T> = {
  data: T;
  /** On-screen width; the height follows the story shape. */
  width: number;
  /** The venue's Instagram handle, without the @. */
  instagram?: string | null;
  /** The view the PNG is captured from (the hidden full-size copy's). */
  ref?: Ref<View>;
};

/** The result and man-of-the-match cards' props (A6). */
export type ShareCardProps = CardProps<ShareCardData>;

/** A view laid over the card, placed in card units; render gets the card's scale and the view's place on screen. */
type Overlay = { key: string; left: number; top: number; size: number; render: (scale: number, place: ViewStyle) => ReactNode };

/** The card: canvas, logo and wordmark, "when" line and pill at the top, the Book on Futty band at the foot. */
function Canvas({
  width,
  when,
  pill,
  instagram = null,
  overlays = [],
  ref,
  testID,
  children,
}: {
  width: number;
  when: string;
  pill: { label: string; feature: Feature };
  instagram?: string | null;
  overlays?: Overlay[];
  ref?: Ref<View>;
  testID: string;
  children: ReactNode;
}) {
  const scale = width / CARD.width;
  const height = CARD.height * scale;
  const at = (left: number, top: number, size: number) => ({
    position: 'absolute' as const,
    left: left * scale,
    top: top * scale,
    width: size * scale,
    height: size * scale,
  });
  return (
    <View ref={ref} testID={testID} collapsable={false} style={{ width, height }}>
      <Svg testID="card-svg" width={width} height={height} viewBox={`0 0 ${CARD.width} ${CARD.height}`}>
        <Rect testID="card-background" x={0} y={0} width={CARD.width} height={CARD.height} fill={C.canvas} />
        <Line y={WORDMARK_Y} x={BRAND_LEFT + LOGO + space.sm} anchor="start" font={WORDMARK} testID="card-wordmark">
          Futty
        </Line>
        <Line y={WHEN_Y} font={fit(type.callout, when)} fill={C.muted} testID="card-when">
          {when}
        </Line>
        <Pill label={pill.label} feature={pill.feature} />
        {children}
        <BookOnFutty instagram={instagram} />
      </Svg>
      <Image testID="card-logo" source={LOGO_MARK} contentFit="contain" style={at(BRAND_LEFT, LOGO_TOP, LOGO)} />
      {overlays.map((o) => (
        <Fragment key={o.key}>{o.render(scale, at(o.left, o.top, o.size))}</Fragment>
      ))}
    </View>
  );
}

const matchWhen = (d: { date: string; venue: string | null }) => [d.date, d.venue].filter(Boolean).join(' · ');

// The result card's places, top to bottom.
/** A team avatar, its thin kit ring and the gap between them. */
const AVATAR = 56;
const RING = 2;
const RING_GAP = 2;
const AVATAR_BOX = AVATAR + (RING + RING_GAP) * 2;
const AVATAR_TOP = CONTENT_TOP + space.lg;
const AVATAR_MID_Y = AVATAR_TOP + AVATAR_BOX / 2;
/** Each side's column: avatar, name and scorers. */
const COLUMN = { a: EDGE + WIDTH / 4, b: CARD.width - EDGE - WIDTH / 4 } as const;
const NAME_Y = AVATAR_TOP + AVATAR_BOX + space.sm + type.headline.fontSize;
const SCORERS_TITLE_Y = NAME_Y + space.md + type.caption.lineHeight;

/** A team's avatar (the app's own), with a thin ring in its kit colour; a team with no kit has no ring. */
function TeamAvatar({ name, team, scale, place, testID }: { name: string; team: ShareCardTeam; scale: number; place: ViewStyle; testID: string }) {
  const kit = teamKit({ kit_colour: team.kitColour });
  return (
    <View
      testID={testID}
      style={[styles.ring, place, kit ? { borderWidth: RING * scale, borderColor: kitColours[kit].shirt } : null]}>
      <TeamBadge name={name} kitColour={team.kitColour} size={AVATAR * scale} />
    </View>
  );
}

/** Each side's scorers in a column under its name, in the server's order; lines tighten when there are many. */
function Scorers({ data, bottom, titleY }: { data: ShareCardData; bottom: number; titleY: number }) {
  const { t } = useTranslation();
  const most = Math.max(data.a.scorers.length, data.b.scorers.length);
  if (most === 0) return null;
  const step = Math.min(type.callout.lineHeight, (bottom - titleY) / most);
  const font = { ...type.callout, fontSize: Math.min(type.callout.fontSize, step) };
  const column = (names: string[], side: 'a' | 'b') =>
    names.map((name, i) => (
      <Line
        key={`${side}${i}`}
        y={titleY + step * (i + 1)}
        x={COLUMN[side]}
        font={fit(font, name, WIDTH / 2 - space.lg)}
        fill={C.onNight}
        testID={`card-scorer-${side}`}>
        {name}
      </Line>
    ));
  return (
    <>
      <Line y={titleY} font={type.caption} fill={C.onNightMuted}>
        {t('match.page.scorers')}
      </Line>
      {column(data.a.scorers, 'a')}
      {column(data.b.scorers, 'b')}
    </>
  );
}

/** The surface strip under the result card's panel: the star, "Man of the match" and the names. */
function MotmStrip({ names, top = STRIP_TOP }: { names: string; top?: number }) {
  const { t } = useTranslation();
  const r = STRIP_HEIGHT / 2 - space.md;
  const cx = EDGE + space.md + r;
  const textX = cx + r + space.md;
  const labelY = top + space.md + type.caption.fontSize;
  return (
    <>
      <Rect testID="card-motm-strip" x={EDGE} y={top} width={WIDTH} height={STRIP_HEIGHT} rx={radius.control} fill={C.surface} />
      <Star cx={cx} cy={top + STRIP_HEIGHT / 2} r={r} />
      <Line y={labelY} x={textX} anchor="start" font={type.caption} fill={C.featureLeagues} testID="card-motm-label">
        {t('match.motm.title')}
      </Line>
      <Line
        y={labelY + type.headline.lineHeight}
        x={textX}
        anchor="start"
        font={fit(type.headline, names, EDGE + WIDTH - space.md - textX)}
        testID="card-motm">
        {names}
      </Line>
    </>
  );
}

/** Android re-check (12 December): the score's own line in the tall layout,
 *  as a share of its size (digits: no descenders). */
const SCORE_BOX = 1.1;
/** Where the score's baseline sits in that line, as a share of its size. */
const SCORE_BASELINE = 0.9;
/** About how wide a headline letter is, for wrapping names between words (Inter: Latin about 0.5, Greek about 0.61); each line is drawn to fit its column. */
const NAME_EM = 0.55;
/** Each side's column for its name. */
const NAME_WIDTH = WIDTH / 2 - space.lg;
/** About how many letters of a name fit a line of its column. */
const NAME_LETTERS = Math.floor(NAME_WIDTH / (type.headline.fontSize * NAME_EM));

/**
 * Android re-check (12 December): a name in lines between words, at most
 * `max` letters a line where the words allow, balanced so the last line is
 * never one short word on its own. A word longer than a line is a line of
 * its own (drawn smaller); a name is never cut.
 */
export function wrapName(text: string, max = NAME_LETTERS): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const greedy = (width: number) => {
    const out: string[] = [];
    for (const word of words) {
      const last = out.at(-1);
      if (last !== undefined && last.length + 1 + word.length <= width) out[out.length - 1] = `${last} ${word}`;
      else out.push(word);
    }
    return out;
  };
  let best = greedy(max);
  for (let width = max - 1; width > 0; width -= 1) {
    const next = greedy(width);
    if (next.length > best.length) break;
    best = next;
  }
  return best;
}

/** The tall layout's places: the score on its own line across the panel, the avatars and names under it. */
type Tall = { scoreFont: Font; scoreY: number; avatarTop: number; nameY: number; names: { a: string[]; b: string[] } };

/**
 * Android bug hunt 12 Dec (bug 29): where the result card's night panel and
 * strip go. The panel ends a gap under its last line instead of running to a
 * fixed foot, and the panel (with the man of the match strip under it) sits
 * in the middle of the room between the pill and the Book on Futty band (my
 * call). When the scorers need all the room, it is the old full panel and
 * the lines tighten as before. `dy` moves everything in the panel down.
 *
 * Android re-check (12 December): the panel was limited by its width (the
 * score squeezed between the avatars), so it still left a large empty band.
 * When the room allows, the card is tall: the score on its own line across
 * the panel at full size (smaller only to fit, never below the side-by-side
 * size), each team's avatar under it with its name wrapping between words
 * (my call, Anghelo's choice). Both sides need a team for it; otherwise, and
 * when the room is too short, it is the side-by-side card as before.
 */
export function resultLayout(data: ShareCardData) {
  const most = Math.max(data.a.scorers.length, data.b.scorers.length);
  const strip = data.motm.length > 0 ? space.md + STRIP_HEIGHT : 0;
  const room = CONTENT_BOTTOM - CONTENT_TOP;
  const score = formatScore(data.a.score, data.b.score);
  const sideBySide = fit(SCORE, score, COLUMN.b - COLUMN.a - AVATAR_BOX - space.sm, 0.45);

  if (data.a.team && data.b.team) {
    const names = { a: wrapName(data.a.label), b: wrapName(data.b.label) };
    const nameLines = Math.max(names.a.length, names.b.length);
    const scorers = most > 0 ? space.md + type.caption.lineHeight + type.callout.lineHeight * most : 0;
    // Everything but the score's line.
    const rest =
      space.lg * 2 + space.sm + AVATAR_BOX + space.sm + type.headline.fontSize + (nameLines - 1) * type.headline.lineHeight + scorers;
    const full = fit(SCORE, score, WIDTH - space.lg * 2, 0.45);
    const size = Math.min(full.fontSize, (room - strip - rest) / SCORE_BOX);
    if (size >= sideBySide.fontSize) {
      const height = rest + size * SCORE_BOX;
      const panelTop = CONTENT_TOP + (room - strip - height) / 2;
      const scoreTop = panelTop + space.lg;
      const avatarTop = scoreTop + size * SCORE_BOX + space.sm;
      const nameY = avatarTop + AVATAR_BOX + space.sm + type.headline.fontSize;
      const titleY = nameY + (nameLines - 1) * type.headline.lineHeight + space.md + type.caption.lineHeight;
      const panelBottom = panelTop + height;
      const tall: Tall = { scoreFont: { ...full, fontSize: size }, scoreY: scoreTop + size * SCORE_BASELINE, avatarTop, nameY, names };
      return { dy: 0, panelTop, panelBottom, stripTop: panelBottom + space.md, titleY, tall };
    }
  }

  const lastLine = most > 0 ? SCORERS_TITLE_Y + type.callout.lineHeight * most : NAME_Y;
  const panelHeight = lastLine + space.lg - CONTENT_TOP;
  if (panelHeight + strip >= room) {
    const bottom = strip ? PANEL_ABOVE_STRIP : CONTENT_BOTTOM;
    return { dy: 0, panelTop: CONTENT_TOP, panelBottom: bottom, stripTop: STRIP_TOP, titleY: SCORERS_TITLE_Y, tall: null };
  }
  const dy = (room - panelHeight - strip) / 2;
  const panelTop = CONTENT_TOP + dy;
  const panelBottom = panelTop + panelHeight;
  return { dy, panelTop, panelBottom, stripTop: panelBottom + space.md, titleY: SCORERS_TITLE_Y + dy, tall: null };
}

/** Result card: both teams' avatars, the score, names and scorers on night; the man of the match once decided. */
export function ResultCard({ data, width, instagram, ref }: CardProps<ShareCardData>) {
  const { t } = useTranslation();
  const motm = data.motm.join(', ');
  const { dy, panelTop, panelBottom, stripTop, titleY, tall } = resultLayout(data);
  const score = formatScore(data.a.score, data.b.score);
  const scoreFont = tall ? tall.scoreFont : fit(SCORE, score, COLUMN.b - COLUMN.a - AVATAR_BOX - space.sm, 0.45);
  const avatarTop = tall ? tall.avatarTop : AVATAR_TOP + dy;
  const sides = (['a', 'b'] as const).map((side) => ({ side, ...data[side] }));
  const overlays: Overlay[] = sides.flatMap(({ side, label, team }) =>
    team
      ? [
          {
            key: side,
            left: COLUMN[side] - AVATAR_BOX / 2,
            top: avatarTop,
            size: AVATAR_BOX,
            render: (scale: number, place: ViewStyle) => (
              <TeamAvatar name={label} team={team} scale={scale} place={place} testID={`card-avatar-${side}`} />
            ),
          },
        ]
      : [],
  );
  return (
    <Canvas
      width={width}
      when={matchWhen(data)}
      pill={{ label: t('match.fixtures.fullTime'), feature: 'matches' }}
      instagram={instagram}
      overlays={overlays}
      ref={ref}
      testID="result-card">
      <Panel top={panelTop} bottom={panelBottom} />
      <Line
        y={tall ? tall.scoreY : AVATAR_MID_Y + dy + scoreFont.fontSize * 0.35}
        font={scoreFont}
        fill={C.green}
        testID="card-score">
        {score}
      </Line>
      {tall
        ? sides.flatMap(({ side }) =>
            tall.names[side].map((line, i) => (
              <Line
                key={`${side}${i}`}
                y={tall.nameY + i * type.headline.lineHeight}
                x={COLUMN[side]}
                font={fit(type.headline, line, NAME_WIDTH)}
                fill={C.onNight}
                testID={`card-side-${side}`}>
                {line}
              </Line>
            )),
          )
        : sides.map(({ side, label, team }) =>
            team ? (
              <Line key={side} y={NAME_Y + dy} x={COLUMN[side]} font={fit(type.headline, label, WIDTH / 2 - space.lg)} fill={C.onNight} testID={`card-side-${side}`}>
                {label}
              </Line>
            ) : (
              // A side with no team (a pickup): its name alone, where the avatar would be.
              <Line
                key={side}
                y={AVATAR_MID_Y + dy + type.title.fontSize * 0.35}
                x={COLUMN[side]}
                font={fit(type.title, label, WIDTH / 2 - space.lg)}
                fill={C.onNight}
                testID={`card-side-${side}`}>
                {label}
              </Line>
            ),
          )}
      <Scorers data={data} bottom={panelBottom - space.md} titleY={titleY} />
      {motm ? <MotmStrip names={motm} top={stripTop} /> : null}
    </Canvas>
  );
}

/** A surface strip under the panel with one centred line (the match). */
function Strip({ children, testID }: { children: string; testID: string }) {
  return (
    <>
      <Rect testID="card-strip" x={EDGE} y={STRIP_TOP} width={WIDTH} height={STRIP_HEIGHT} rx={radius.control} fill={C.surface} />
      <Line y={STRIP_TOP + STRIP_HEIGHT / 2 + type.headline.fontSize * 0.35} font={fit(type.headline, children, WIDTH - space.lg * 2)} testID={testID}>
        {children}
      </Line>
    </>
  );
}

/** Man-of-the-match card: the star and the winner or every tied winner on night, the match on a strip. */
export function MotmCard({ data, width, instagram, ref }: CardProps<ShareCardData>) {
  const { t } = useTranslation();
  const starR = space.xl;
  const starY = CONTENT_TOP + space.lg + starR;
  const namesTop = starY + starR + space.md;
  const room = PANEL_ABOVE_STRIP - space.lg - namesTop;
  const step = Math.min(type.display.lineHeight, room / Math.max(1, data.motm.length));
  const font = { ...type.display, fontSize: Math.min(type.display.fontSize, step) };
  const match = scoreLine(data.a.label, data.a.score, data.b.score, data.b.label);
  return (
    <Canvas
      width={width}
      when={matchWhen(data)}
      pill={{ label: t('match.motm.title'), feature: 'leagues' }}
      instagram={instagram}
      ref={ref}
      testID="motm-card">
      <Panel top={CONTENT_TOP} bottom={PANEL_ABOVE_STRIP} />
      <Star cx={MID} cy={starY} r={starR} />
      {data.motm.map((name, i) => (
        <Line key={i} y={namesTop + step * (i + 1)} font={fit(font, name, WIDTH - space.lg * 2)} fill={C.onNight} testID="card-motm">
          {name}
        </Line>
      ))}
      <Strip testID="card-match">{match}</Strip>
    </Canvas>
  );
}

/** Hat-trick card: the scorer and his goals as the server counted them on night, the match on a strip. */
export function HatTrickCard({ data, width, instagram, ref }: CardProps<HatTrickCardData>) {
  const { t } = useTranslation();
  const nameY = CONTENT_TOP + space.xxl + type.display.lineHeight;
  const goalsY = nameY + space.lg + SCORE.fontSize;
  const match = scoreLine(data.a.label, data.a.score, data.b.score, data.b.label);
  return (
    <Canvas
      width={width}
      when={matchWhen(data)}
      pill={{ label: t('match.share.hatTrick'), feature: 'matches' }}
      instagram={instagram}
      ref={ref}
      testID="hattrick-card">
      <Panel top={CONTENT_TOP} bottom={PANEL_ABOVE_STRIP} />
      <Line y={nameY} font={fit(type.display, data.name, WIDTH - space.lg * 2)} fill={C.onNight} testID="card-player">
        {data.name}
      </Line>
      <Line y={goalsY} font={fit(SCORE, tCount('match.share.goals', data.goals), WIDTH - space.lg * 2)} fill={C.green} testID="card-goals">
        {tCount('match.share.goals', data.goals)}
      </Line>
      <Strip testID="card-match">{match}</Strip>
    </Canvas>
  );
}

const totwWhen = (d: { week: string; area: string }) => `${d.week} · ${d.area}`;

/** "I made Team of the Week" on night, in green: the picked player, the format, week and area. */
export function TotwPlayerCard({ data, width, instagram, ref }: CardProps<TotwPlayerCardData>) {
  const { t } = useTranslation();
  const title = t('games.totw.iMadeIt');
  const titleY = CONTENT_TOP + space.xl + type.title.fontSize;
  const nameY = titleY + space.xxl + type.display.lineHeight;
  const formatY = nameY + space.md + type.headline.lineHeight;
  return (
    <Canvas
      width={width}
      when={totwWhen(data)}
      pill={{ label: t('games.totw.title'), feature: 'teamOfWeek' }}
      instagram={instagram}
      ref={ref}
      testID="totw-player-card">
      <Panel top={CONTENT_TOP} bottom={formatY + space.xl} />
      <Line y={titleY} font={fit(type.title, title, WIDTH - space.lg * 2)} fill={C.green} testID="card-title">
        {title}
      </Line>
      <Line y={nameY} font={fit(type.display, data.name, WIDTH - space.lg * 2)} fill={C.onNight} testID="card-player">
        {data.name}
      </Line>
      <Line y={formatY} font={type.headline} fill={C.onNightMuted} testID="card-format">
        {gameFormatLabel(data.format)}
      </Line>
    </Canvas>
  );
}

/** Two names a line at most, so long names still fit. */
function lines(rows: string[][]): string[] {
  return rows.flatMap((row) => {
    const out: string[] = [];
    for (let i = 0; i < row.length; i += 2) out.push(row.slice(i, i + 2).join('  ·  '));
    return out;
  });
}

/** Team of the Week: the format, week and area, and the players by line as the server placed them, on night. */
export function TotwTeamCard({ data, width, instagram, ref }: CardProps<TotwTeamCardData>) {
  const { t } = useTranslation();
  const formatY = CONTENT_TOP + space.lg + type.headline.lineHeight;
  const namesTop = formatY + space.sm;
  const all = lines(data.rows);
  const gap = space.sm;
  const bottom = CONTENT_BOTTOM - space.lg;
  const step = Math.min(type.callout.lineHeight + gap, (bottom - namesTop) / Math.max(1, all.length));
  return (
    <Canvas
      width={width}
      when={totwWhen(data)}
      pill={{ label: t('games.totw.title'), feature: 'teamOfWeek' }}
      instagram={instagram}
      ref={ref}
      testID="totw-team-card">
      <Panel top={CONTENT_TOP} bottom={CONTENT_BOTTOM} />
      <Line y={formatY} font={type.headline} fill={C.onNightMuted} testID="card-format">
        {gameFormatLabel(data.format)}
      </Line>
      {all.map((text, i) => (
        <Line
          key={i}
          y={namesTop + step * (i + 1)}
          font={fit({ ...type.callout, fontSize: Math.min(type.callout.fontSize, step - gap) }, text, WIDTH - space.lg * 2)}
          fill={C.onNight}
          testID="card-team-line">
          {text}
        </Line>
      ))}
    </Canvas>
  );
}

const styles = StyleSheet.create({
  ring: { borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  offscreen: { position: 'absolute', top: 0 },
});

/** The full-size copy's width: 1080 pixels on this phone (lib/match/share-export.ts). */
export const fullSizeWidth = () => storyPoints().width;

/**
 * The hidden full-size copies of a sheet's cards, which the PNGs are
 * captured from (never the previews): left of the screen, so nobody sees
 * them, hidden from screen readers and not tappable.
 */
export function FullSizeCopies({ children }: { children: ReactNode }) {
  const width = fullSizeWidth();
  return (
    <View
      testID="share-card-export"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={[styles.offscreen, { left: -(width + space.xxl) }]}>
      {children}
    </View>
  );
}
