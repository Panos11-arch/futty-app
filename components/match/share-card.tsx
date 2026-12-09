// A6 and A6b share cards (docs/specs/05-product.md section 6): result, man
// of the match, hat-trick and Team of the Week, each a react-native-svg
// <Svg> at Instagram story proportions. The canvas is 360 x 640, a third of
// 1080 x 1920, so the type tokens apply at their own sizes; the export
// (lib/match/share-export.ts) renders it at 1080 x 1920. Every word comes
// from the server through lib/match/share-card.ts, unchanged.
//
// Instagram (Anghelo, 29 November): nothing is drawn in the top or bottom
// 250 px (SAFE_TOP, SAFE_BOTTOM), where the story's own controls sit. At the
// foot of the safe area, a band the content never enters: the "Book on
// Futty" QR (https://futty.app, drawn as one <Path> so it is in the PNG),
// futty.app, and the venue's "@handle" when it has one.
//
// The Futty wordmark is in ink, like the sign-in wordmark (spec 15: brand is
// for buttons and selected states only); green appears only on the night
// panel of the Team of the Week card.
import type { ReactNode, Ref } from 'react';
import Svg, { G, Path, Rect, Text as SvgText } from 'react-native-svg';

import { colors, space, type } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { formatScore, scoreLine } from '@/lib/match/score-format';
import {
  bookQr,
  type HatTrickCardData,
  type ShareCardData,
  type TotwPlayerCardData,
  type TotwTeamCardData,
} from '@/lib/match/share-card';

/** The canvas, in card units: a third of the 1080 x 1920 PNG. */
export const CARD = { width: 360, height: 640 } as const;
/** Instagram's overlays: 250 px at the top and the bottom of the 1920 px story. */
export const SAFE_TOP = 250 / 3;
export const SAFE_BOTTOM = CARD.height - 250 / 3;
/** The QR's side: 216 px in the PNG. */
export const QR_SIZE = 72;
/** The footer band (QR, Book on Futty, futty.app, @handle); content stays above it. */
export const BAND_TOP = SAFE_BOTTOM - QR_SIZE;

const MID = CARD.width / 2;
const EDGE = space.xl;
const WIDTH = CARD.width - EDGE * 2;
/** The score is drawn at twice the display size. */
const SCORE = { ...type.display, fontSize: type.display.fontSize * 2, lineHeight: type.display.lineHeight * 2 };

const WORDMARK_Y = SAFE_TOP + type.display.lineHeight;
const WHEN_Y = WORDMARK_Y + type.callout.lineHeight + space.sm;
/** Where a card's own content starts and must end. */
export const CONTENT_TOP = WHEN_Y + space.xl;
export const CONTENT_BOTTOM = BAND_TOP - space.lg;

type Font = { fontSize: number; lineHeight: number; fontFamily: string };

/** Shrinks a font so a line of `text` fits `width` (an average glyph is about 0.6 em). */
function fit(font: Font, text: string, width = WIDTH): Font {
  const size = Math.min(font.fontSize, width / Math.max(1, text.length * 0.6));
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
function Line({ y, font, fill = colors.ink, x = MID, anchor = 'middle', testID, children }: LineProps) {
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

/** The band at the foot of the safe area: Book on Futty, futty.app, @handle, and the QR. */
function BookOnFutty({ instagram }: { instagram: string | null }) {
  const { t } = useTranslation();
  const qr = bookQr(QR_SIZE);
  const first = BAND_TOP + type.headline.lineHeight;
  return (
    <>
      <Line y={first} x={EDGE} anchor="start" font={type.headline} testID="card-book">
        {t('match.share.bookOnFutty')}
      </Line>
      <Line y={first + type.caption.lineHeight} x={EDGE} anchor="start" font={type.caption} fill={colors.inkMuted} testID="card-site">
        futty.app
      </Line>
      {instagram ? (
        <Line
          y={first + type.caption.lineHeight * 2}
          x={EDGE}
          anchor="start"
          font={fit(type.caption, `@${instagram}`, WIDTH - QR_SIZE - space.lg)}
          fill={colors.inkMuted}
          testID="card-instagram">
          {`@${instagram}`}
        </Line>
      ) : null}
      <G testID="share-card-qr" x={CARD.width - EDGE - QR_SIZE} y={BAND_TOP}>
        <Rect width={QR_SIZE} height={QR_SIZE} fill={colors.surface} />
        <Path testID="share-card-qr-path" d={qr.path} stroke={colors.ink} strokeWidth={qr.cellSize} strokeLinecap="butt" />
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
  ref?: Ref<Svg>;
};

/** The result and man-of-the-match cards' props (A6). */
export type ShareCardProps = CardProps<ShareCardData>;

/** The white card: the wordmark and a "when" line at the top, the Book on Futty band at the foot. */
function Canvas({
  width,
  when,
  instagram = null,
  ref,
  testID,
  children,
}: {
  width: number;
  when: string;
  instagram?: string | null;
  ref?: Ref<Svg>;
  testID: string;
  children: ReactNode;
}) {
  return (
    <Svg
      ref={ref}
      testID={testID}
      width={width}
      height={(width * CARD.height) / CARD.width}
      viewBox={`0 0 ${CARD.width} ${CARD.height}`}>
      <Rect x={0} y={0} width={CARD.width} height={CARD.height} fill={colors.surface} />
      <Line y={WORDMARK_Y} font={type.display} testID="card-wordmark">
        Futty
      </Line>
      <Line y={WHEN_Y} font={fit(type.callout, when)} fill={colors.inkMuted} testID="card-when">
        {when}
      </Line>
      {children}
      <BookOnFutty instagram={instagram} />
    </Svg>
  );
}

const matchWhen = (d: { date: string; venue: string | null }) => [d.date, d.venue].filter(Boolean).join(' · ');

// The result card's places, top to bottom.
const LABEL_A = CONTENT_TOP + type.title.lineHeight;
const SCORE_Y = LABEL_A + SCORE.fontSize + space.md;
const LABEL_B = SCORE_Y + space.md + type.title.lineHeight;
const SCORERS_TOP = LABEL_B + space.xl;
const MOTM_NAME_Y = CONTENT_BOTTOM;
const MOTM_LABEL_Y = MOTM_NAME_Y - type.headline.lineHeight;

/** Each side's scorers in a column, in the server's order; lines tighten when there are many. */
function Scorers({ data, bottom }: { data: ShareCardData; bottom: number }) {
  const { t } = useTranslation();
  const most = Math.max(data.a.scorers.length, data.b.scorers.length);
  if (most === 0) return null;
  const step = Math.min(type.callout.lineHeight, (bottom - SCORERS_TOP) / most);
  const font = { ...type.callout, fontSize: Math.min(type.callout.fontSize, step) };
  const column = (names: string[], x: number, anchor: 'start' | 'end', side: string) =>
    names.map((name, i) => (
      <Line
        key={`${side}${i}`}
        y={SCORERS_TOP + step * (i + 1)}
        x={x}
        anchor={anchor}
        font={fit(font, name, WIDTH / 2 - space.sm)}
        testID={`card-scorer-${side}`}>
        {name}
      </Line>
    ));
  return (
    <>
      <Line y={SCORERS_TOP - space.xs} font={type.caption} fill={colors.inkMuted}>
        {t('match.page.scorers')}
      </Line>
      {column(data.a.scorers, EDGE, 'start', 'a')}
      {column(data.b.scorers, CARD.width - EDGE, 'end', 'b')}
    </>
  );
}

/** Result card: score, both sides, scorers, man of the match once decided, venue and date. */
export function ResultCard({ data, width, instagram, ref }: CardProps<ShareCardData>) {
  const { t } = useTranslation();
  const motm = data.motm.join(', ');
  return (
    <Canvas width={width} when={matchWhen(data)} instagram={instagram} ref={ref} testID="result-card">
      <Line y={LABEL_A} font={fit(type.title, data.a.label)} testID="card-side-a">
        {data.a.label}
      </Line>
      <Line y={SCORE_Y} font={SCORE} testID="card-score">
        {formatScore(data.a.score, data.b.score)}
      </Line>
      <Line y={LABEL_B} font={fit(type.title, data.b.label)} testID="card-side-b">
        {data.b.label}
      </Line>
      <Scorers data={data} bottom={motm ? MOTM_LABEL_Y - type.caption.lineHeight : CONTENT_BOTTOM} />
      {motm ? (
        <>
          <Line y={MOTM_LABEL_Y} font={type.caption} fill={colors.inkMuted}>
            {t('match.motm.title')}
          </Line>
          <Line y={MOTM_NAME_Y} font={fit(type.headline, motm)} testID="card-motm">
            {motm}
          </Line>
        </>
      ) : null}
    </Canvas>
  );
}

/** Man-of-the-match card: the winner or every tied winner, the match, venue and date. */
export function MotmCard({ data, width, instagram, ref }: CardProps<ShareCardData>) {
  const { t } = useTranslation();
  const heading = CONTENT_TOP + space.xxl + type.headline.lineHeight;
  const matchY = CONTENT_BOTTOM;
  const room = matchY - type.headline.lineHeight - space.xl - heading;
  const step = Math.min(type.display.lineHeight, room / Math.max(1, data.motm.length));
  const font = { ...type.display, fontSize: Math.min(type.display.fontSize, step) };
  const match = scoreLine(data.a.label, data.a.score, data.b.score, data.b.label);
  return (
    <Canvas width={width} when={matchWhen(data)} instagram={instagram} ref={ref} testID="motm-card">
      <Line y={heading} font={type.headline} fill={colors.inkMuted}>
        {t('match.motm.title')}
      </Line>
      {data.motm.map((name, i) => (
        <Line key={i} y={heading + space.md + step * (i + 1)} font={fit(font, name)} testID="card-motm">
          {name}
        </Line>
      ))}
      <Line y={matchY} font={fit(type.headline, match)} testID="card-match">
        {match}
      </Line>
    </Canvas>
  );
}

/** Hat-trick card: the scorer, his goals as the server counted them, the match, venue and date. */
export function HatTrickCard({ data, width, instagram, ref }: CardProps<HatTrickCardData>) {
  const { t } = useTranslation();
  const heading = CONTENT_TOP + space.xxl + type.headline.lineHeight;
  const nameY = heading + space.lg + type.display.lineHeight;
  const goalsY = nameY + space.lg + SCORE.fontSize;
  const match = scoreLine(data.a.label, data.a.score, data.b.score, data.b.label);
  return (
    <Canvas width={width} when={matchWhen(data)} instagram={instagram} ref={ref} testID="hattrick-card">
      <Line y={heading} font={type.headline} fill={colors.inkMuted}>
        {t('match.share.hatTrick')}
      </Line>
      <Line y={nameY} font={fit(type.display, data.name)} testID="card-player">
        {data.name}
      </Line>
      <Line y={goalsY} font={SCORE} testID="card-goals">
        {tCount('match.share.goals', data.goals)}
      </Line>
      <Line y={CONTENT_BOTTOM} font={fit(type.headline, match)} testID="card-match">
        {match}
      </Line>
    </Canvas>
  );
}

const totwWhen = (d: { week: string; area: string }) => `${d.week} · ${d.area}`;

/** The night panel with the card's title: the only place green is used, on night. */
function NightTitle({ title, y }: { title: string; y: number }) {
  const height = type.title.lineHeight + space.lg;
  return (
    <>
      <Rect x={EDGE} y={y} width={WIDTH} height={height} rx={space.md} fill={colors.night} />
      <Line y={y + space.sm + type.title.fontSize} font={fit(type.title, title, WIDTH - space.lg)} fill={colors.green} testID="card-title">
        {title}
      </Line>
    </>
  );
}

/** "I made Team of the Week": the picked player, the format, week and area. */
export function TotwPlayerCard({ data, width, instagram, ref }: CardProps<TotwPlayerCardData>) {
  const { t } = useTranslation();
  const panel = CONTENT_TOP + space.xxl;
  const nameY = panel + type.title.lineHeight + space.lg + space.xxl + type.display.lineHeight;
  return (
    <Canvas width={width} when={totwWhen(data)} instagram={instagram} ref={ref} testID="totw-player-card">
      <NightTitle title={t('games.totw.iMadeIt')} y={panel} />
      <Line y={nameY} font={fit(type.display, data.name)} testID="card-player">
        {data.name}
      </Line>
      <Line y={nameY + space.md + type.headline.lineHeight} font={type.headline} fill={colors.inkMuted} testID="card-format">
        {data.format}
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

/** Team of the Week: the format, week and area, and the players by line as the server placed them. */
export function TotwTeamCard({ data, width, instagram, ref }: CardProps<TotwTeamCardData>) {
  const { t } = useTranslation();
  const panel = CONTENT_TOP;
  const formatY = panel + type.title.lineHeight + space.lg + space.md + type.headline.lineHeight;
  const namesTop = formatY + space.lg;
  const all = lines(data.rows);
  const gap = space.sm;
  const step = Math.min(type.callout.lineHeight + gap, (CONTENT_BOTTOM - namesTop) / Math.max(1, all.length));
  return (
    <Canvas width={width} when={totwWhen(data)} instagram={instagram} ref={ref} testID="totw-team-card">
      <NightTitle title={t('games.totw.title')} y={panel} />
      <Line y={formatY} font={type.headline} fill={colors.inkMuted} testID="card-format">
        {data.format}
      </Line>
      {all.map((text, i) => (
        <Line
          key={i}
          y={namesTop + step * (i + 1)}
          font={fit({ ...type.callout, fontSize: Math.min(type.callout.fontSize, step - gap) }, text)}
          testID="card-team-line">
          {text}
        </Line>
      ))}
    </Canvas>
  );
}
