// S20B: the "NextGame" Live Activity, on the lock screen and in the Dynamic
// Island (decided by Panos, 22 November; like SofaScore's live match card).
// expo-widgets 55 (alpha): https://docs.expo.dev/versions/v55.0.0/sdk/widgets/
//
// The layout below is a 'widget' function: Babel turns it into a string
// that runs inside the widget extension, where @expo/ui's SwiftUI views
// (VStack, HStack, Text, Image, Spacer) and modifiers (font,
// foregroundStyle, padding, lineLimit, monospacedDigit,
// accessibilityLabel) are globals. So it can use nothing from outside its
// own body: no imports, no helpers, no theme tokens. It keeps to SwiftUI's
// system styles (hierarchical colours, default spacing and type), which
// follow light and dark mode; Cairo isn't in the extension, so the wordmark
// is the system font in black weight.
//
// It shows: FUTTY and the weather icon, the venue and pitch, the format and
// kick-off ("Tomorrow 20:00") with a live countdown ("in 2 hr, 15 min"),
// then "8/10 paid"; "Playing now" once the game kicks off. Every value
// comes from the server (live_activity_props) or, for an activity the app
// starts, from booking_detail. The server's pushes use the same name and
// props (supabase/functions/live-activity-pushes/payload.ts).
//
// Only on iPhone: expo-widgets loads its native module on import, which
// Android doesn't have (lib/next-game-activity.tsx is the stand-in).
import type { LiveActivity, LiveActivityFactory } from 'expo-widgets';

import { NEXT_GAME_ACTIVITY, type NextGameProps } from '@/lib/next-game';

/** What a listener returns: remove() stops it. */
export type Subscription = { remove: () => void };

// The widget extension's globals (see the header); declared for TypeScript only.
declare const VStack: (props: any) => any;
declare const HStack: (props: any) => any;
declare const Text: (props: any) => any;
declare const Image: (props: any) => any;
declare const Spacer: (props: any) => any;
declare const font: (params: any) => any;
declare const foregroundStyle: (style: any) => any;
declare const padding: (params?: any) => any;
declare const lineLimit: (limit: number) => any;
declare const monospacedDigit: () => any;
declare const accessibilityLabel: (label: string) => any;

export const NextGameLayout = (props: NextGameProps) => {
  'widget';
  const kickoff = new Date(props.kickoffAt);
  const playing = props.status === 'playing';
  const cyprusDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Nicosia' }).format(d);
  const kickoffDay = cyprusDay(kickoff);
  const today = cyprusDay(new Date());
  const tomorrow = cyprusDay(new Date(Date.now() + 86400000));
  const when = (kickoffDay === today ? 'Today ' : kickoffDay === tomorrow ? 'Tomorrow ' : '') + props.time;
  const place = props.venue && props.pitch ? props.venue + ' · ' + props.pitch : props.venue || props.pitch || '';
  const paid = props.paid + '/' + props.spots + ' paid';
  const symbols: Record<string, string> = {
    Clear: 'sun.max.fill',
    MostlyClear: 'sun.max.fill',
    PartlyCloudy: 'cloud.sun.fill',
    MostlyCloudy: 'cloud.fill',
    Cloudy: 'cloud.fill',
    Haze: 'sun.haze.fill',
    Foggy: 'cloud.fog.fill',
    Windy: 'wind',
    Breezy: 'wind',
    Drizzle: 'cloud.drizzle.fill',
    Rain: 'cloud.rain.fill',
    HeavyRain: 'cloud.heavyrain.fill',
    Thunderstorms: 'cloud.bolt.rain.fill',
    IsolatedThunderstorms: 'cloud.bolt.fill',
    ScatteredThunderstorms: 'cloud.bolt.fill',
    StrongStorms: 'cloud.bolt.rain.fill',
    Snow: 'cloud.snow.fill',
    Hail: 'cloud.hail.fill',
  };
  const weather = props.weather ? symbols[props.weather] || 'cloud.fill' : null;
  const muted = foregroundStyle({ type: 'hierarchical', style: 'secondary' });
  const countdown = playing ? (
    <Text modifiers={[font({ weight: 'semibold' })]}>Playing now</Text>
  ) : (
    <HStack>
      <Text modifiers={[muted]}>in </Text>
      <Text date={kickoff} dateStyle="relative" modifiers={[muted, monospacedDigit()]} />
    </HStack>
  );
  const weatherIcon = weather ? <Image systemName={weather} modifiers={[accessibilityLabel(props.weather || '')]} /> : null;

  return {
    banner: (
      <VStack alignment="leading" modifiers={[padding()]}>
        <HStack>
          <Text modifiers={[font({ weight: 'black' })]}>FUTTY</Text>
          <Spacer />
          {weatherIcon}
        </HStack>
        <Text modifiers={[font({ weight: 'semibold' }), lineLimit(1)]}>{place}</Text>
        <HStack>
          <Text modifiers={[muted]}>{props.format + ' · ' + when}</Text>
          <Spacer />
          {countdown}
        </HStack>
        <Text modifiers={[muted]}>{paid}</Text>
      </VStack>
    ),
    compactLeading: <Image systemName="soccerball" modifiers={[accessibilityLabel('Next game')]} />,
    compactTrailing: playing ? (
      <Text>Live</Text>
    ) : (
      <Text date={kickoff} dateStyle="timer" modifiers={[monospacedDigit()]} />
    ),
    minimal: <Image systemName="soccerball" modifiers={[accessibilityLabel('Next game')]} />,
    expandedLeading: <Text modifiers={[font({ weight: 'semibold' })]}>{when}</Text>,
    expandedTrailing: countdown,
    expandedBottom: (
      <VStack alignment="leading">
        <Text modifiers={[lineLimit(1)]}>{place}</Text>
        <HStack>
          <Text modifiers={[muted]}>{paid}</Text>
          <Spacer />
          {weatherIcon}
        </HStack>
      </VStack>
    ),
  };
};

type WidgetsModule = typeof import('expo-widgets');

let widgets: WidgetsModule | null | undefined;
let factory: LiveActivityFactory<NextGameProps> | null | undefined;

/** expo-widgets, or null when this build doesn't have it (an older development build). */
function widgetsModule(): WidgetsModule | null {
  if (widgets === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      widgets = require('expo-widgets') as WidgetsModule;
    } catch {
      widgets = null;
    }
  }
  return widgets;
}

/** The NextGame factory. Creating it also stores the layout for the widget
 *  extension, so a push-started activity can draw. */
export function nextGameActivity(): LiveActivityFactory<NextGameProps> | null {
  if (factory === undefined) {
    const module = widgetsModule();
    try {
      factory = module ? module.createLiveActivity<NextGameProps>(NEXT_GAME_ACTIVITY, NextGameLayout as never) : null;
    } catch {
      factory = null;
    }
  }
  return factory;
}

/** The iPhone's push-to-start token, now and whenever it changes. */
export function addPushToStartTokenListener(listener: (token: string) => void): Subscription | null {
  const module = widgetsModule();
  if (!module) return null;
  try {
    return module.addPushToStartTokenListener((event) => listener(event.activityPushToStartToken));
  } catch {
    return null;
  }
}

export type NextGameInstance = LiveActivity<NextGameProps>;

/** For tests. */
export function resetNextGameActivity() {
  widgets = undefined;
  factory = undefined;
}
