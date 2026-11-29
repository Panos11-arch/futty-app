// Futty's age-range module (S7b's age backup). iOS 26+: Apple's Declared Age
// Range shows Apple's sheet asking the person to share their age range.
// Android: Google Play Age Signals (beta) may show Play's prompt. Call it at a
// moment that makes sense to the person (Apple and Play show their own UI),
// and at most once per source a day (report_declared_age_range's limit).
//
// It never throws and never blocks: a missing module (Expo Go, a build from
// before this module, the web), a native error or a malformed answer all
// resolve as "unavailable".
import { requireOptionalNativeModule } from 'expo';

export type DeclaredAgeRange =
  | { status: 'shared'; lower: number | null; upper: number | null }
  | { status: 'declined' }
  | { status: 'unavailable'; reason: string };

type NativeAgeRange = { requestAgeRange(gates: number[]): Promise<unknown> };

/** The age gates Futty asks Apple for: under 14, 14 to 17, 18 and over. */
export const AGE_GATES = [14, 18] as const;

function nativeModule(): NativeAgeRange | null {
  return requireOptionalNativeModule<NativeAgeRange>('FuttyDeclaredAgeRange');
}

export function isDeclaredAgeRangeAvailable(): boolean {
  return nativeModule() !== null;
}

const isAge = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 150;

function normalise(answer: unknown): DeclaredAgeRange {
  if (!answer || typeof answer !== 'object') return { status: 'unavailable', reason: 'malformed' };
  const a = answer as Record<string, unknown>;
  if (a.status === 'declined') return { status: 'declined' };
  if (a.status === 'unavailable') {
    return { status: 'unavailable', reason: typeof a.reason === 'string' ? a.reason : 'unknown' };
  }
  if (a.status === 'shared') {
    const lower = a.lower ?? null;
    const upper = a.upper ?? null;
    const ok =
      (lower === null || isAge(lower)) &&
      (upper === null || isAge(upper)) &&
      (lower !== null || upper !== null) &&
      (lower === null || upper === null || lower <= upper);
    if (ok) return { status: 'shared', lower: lower as number | null, upper: upper as number | null };
  }
  return { status: 'unavailable', reason: 'malformed' };
}

export async function requestDeclaredAgeRange(): Promise<DeclaredAgeRange> {
  const native = nativeModule();
  if (!native) return { status: 'unavailable', reason: 'module_missing' };
  try {
    return normalise(await native.requestAgeRange([...AGE_GATES]));
  } catch {
    return { status: 'unavailable', reason: 'native_error' };
  }
}
