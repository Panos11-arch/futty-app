// S20B: the APNs payloads for the "next game" Live Activity.
//
// expo-widgets 55 has one ActivityAttributes type for every Live Activity,
// LiveActivityAttributes, with no attributes and a content state of
// { name, props }: name is the activity's name in the app
// (createLiveActivity('NextGame', …) and app.json's widgets entry), props
// the JSON string its layout reads (node_modules/expo-widgets/ios/Widgets/
// WidgetLiveActivity.swift). Every time is in seconds since 1970.

/** The activity's name; the app's createLiveActivity and app.json widgets entry use the same. */
export const ACTIVITY_NAME = 'NextGame';
export const ATTRIBUTES_TYPE = 'LiveActivityAttributes';

/** What the server says the activity shows (live_activity_props). */
export type NextGameProps = {
  bookingId: string;
  venue: string | null;
  pitch: string | null;
  format: string;
  kickoffAt: string;
  endsAt: string;
  time: string;
  paid: number;
  spots: number;
  weather: string | null;
  status: 'upcoming' | 'playing';
};

const seconds = (d: Date | string) => Math.floor((typeof d === 'string' ? Date.parse(d) : d.getTime()) / 1000);

function contentState(props: NextGameProps) {
  return { name: ACTIVITY_NAME, props: JSON.stringify(props) };
}

/** Push-to-start: the activity appears with an alert, even if the app is closed. */
export function startPayload(props: NextGameProps, now: Date) {
  return {
    aps: {
      timestamp: seconds(now),
      event: 'start',
      'attributes-type': ATTRIBUTES_TYPE,
      attributes: {},
      'content-state': contentState(props),
      'stale-date': seconds(props.endsAt),
      alert: { title: 'Next game', body: props.venue ? `${props.venue}, ${props.time}` : props.time },
    },
  };
}

/** A new paid count, kick-off ("Playing now"), the weather. */
export function updatePayload(props: NextGameProps, now: Date) {
  return {
    aps: {
      timestamp: seconds(now),
      event: 'update',
      'content-state': contentState(props),
      'stale-date': seconds(props.endsAt),
    },
  };
}

/** Ended: removed from the lock screen at once. */
export function endPayload(props: NextGameProps, now: Date) {
  return {
    aps: {
      timestamp: seconds(now),
      event: 'end',
      'content-state': contentState(props),
      'dismissal-date': seconds(now),
    },
  };
}
