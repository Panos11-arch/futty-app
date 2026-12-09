// The venue dashboard's "Set up your venue" card (S5A): which parts the
// venue has entered, worked out by the server (venue_setup_status, staff of
// that venue only), each opening its setup screen. Hidden once complete.
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

export type SetupStatus = {
  photos: boolean;
  amenities: boolean;
  menu: boolean;
  hours: boolean;
  contact: boolean;
  pitches: boolean;
  prices: boolean;
  complete: boolean;
};

type StepKey = Exclude<keyof SetupStatus, 'complete'>;

// N4b-6c: each step's name is a key, read when the card shows. Most are the
// setup screens' own titles (6a's venueToday.dashboard.setup keys).
const STEPS = [
  { key: 'photos', labelKey: 'venueToday.dashboard.setup.photos', pathname: '/venue-photos' },
  { key: 'amenities', labelKey: 'venueToday.dashboard.setup.amenities', pathname: '/venue-amenities' },
  { key: 'menu', labelKey: 'venueSetup.checklist.menu', pathname: '/venue-menu' },
  { key: 'hours', labelKey: 'venueToday.dashboard.setup.hours', pathname: '/venue-hours' },
  { key: 'contact', labelKey: 'venueSetup.checklist.contact', pathname: '/venue-contact' },
  { key: 'pitches', labelKey: 'venueToday.dashboard.setup.pitches', pathname: '/venue-pitches' },
  { key: 'prices', labelKey: 'venueToday.dashboard.setup.prices', pathname: '/venue-prices' },
] as const satisfies readonly { key: StepKey; labelKey: string; pathname: string }[];

export type SetupPathname = (typeof STEPS)[number]['pathname'];

export function setupSteps(status: SetupStatus) {
  return STEPS.map(({ key, labelKey, pathname }) => ({ key, label: t(labelKey), pathname, done: status[key] }));
}

export async function fetchSetupStatus(venueId: string): Promise<SetupStatus> {
  const { data, error } = await supabase.rpc('venue_setup_status', { p_venue_id: venueId });
  if (error || !data) throw new Error(t('venueSetup.checklist.loadFailed'));
  return data as SetupStatus;
}
