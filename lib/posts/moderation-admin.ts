// S7b: the founders' queue (admins only; every call is checked on the server
// with require_app_admin). admin_moderation_queue lists open reports grouped
// by item and open check flags, urgent first then oldest; admin_moderate acts
// and logs who, when, what and why. We act within 24 hours, so anything over
// 12 hours is highlighted.
// N3b: venue reviews and the venue's replies (venue_review,
// venue_review_reply) are hidden and restored like posts and comments.
import { supabase } from '@/lib/supabase';

/** Under the reason field (#256, Panos's wording). */
export const REASON_HINT = 'Short reason only. No post text or personal details.';

export type QueueItem = {
  /** post, comment or flag; or the context of any other report (player, message, ...). */
  target_kind: string;
  target_id: string;
  /** 'report', or the flag's kind (auto_text, auto_image, age_mismatch). */
  source: string;
  subject_id: string | null;
  subject_name: string | null;
  report_count: number;
  reasons: string[];
  urgent: boolean;
  hidden: boolean;
  preview: string | null;
  oldest_at: string;
  age_hours: number;
  over_12h: boolean;
};

export type ModerationItem = {
  post: (Record<string, unknown> & { body?: string | null; photoPaths?: string[] }) | null;
  comment: (Record<string, unknown> & { body?: string }) | null;
  flag: (Record<string, unknown> & { kind?: string; details?: Record<string, unknown> }) | null;
  /** N3b: a venue review, with the venue's name. */
  review?: (Record<string, unknown> & { comment?: string | null; stars?: number; venueName?: string }) | null;
  /** N3b: a venue's reply, with the review it answers. */
  reply?:
    | (Record<string, unknown> & { body?: string; venueName?: string; reviewComment?: string | null; reviewStars?: number })
    | null;
  reports: { id: string; reporterId: string; reason: string; urgent: boolean; createdAt: string; resolvedAt: string | null }[];
  actions: { adminId: string | null; action: string; reason: string; until: string | null; createdAt: string }[];
};

export type ModerationAction = 'remove' | 'restore' | 'dismiss' | 'warn' | 'suspend' | 'ban' | 'lift';

export const ACTION_LABEL: Record<ModerationAction, string> = {
  remove: 'Remove',
  restore: 'Restore',
  dismiss: 'Dismiss',
  warn: 'Warn',
  suspend: 'Suspend',
  ban: 'Ban',
  lift: 'Lift',
};

type ModerateKind = 'post' | 'comment' | 'profile' | 'flag' | 'report' | 'venue_review' | 'venue_review_reply';

/** Items that can be hidden and shown again. */
const CONTENT_KINDS = new Set(['post', 'comment', 'venue_review', 'venue_review_reply']);

/** What admin_moderate takes for a queue item's kind. */
export function moderateTarget(kind: string): ModerateKind {
  if (CONTENT_KINDS.has(kind) || kind === 'flag') return kind as ModerateKind;
  return 'report';
}

/** The actions an item allows (remove and restore only on content; lift is on the player). */
export function actionsFor(kind: string): ModerationAction[] {
  const content = CONTENT_KINDS.has(kind);
  return [...(content ? (['remove', 'restore'] as const) : []), 'dismiss', 'warn', 'suspend', 'ban', 'lift'];
}

const ERRORS: Record<string, string> = {
  reason_required: 'Add a reason.',
  until_required: 'Pick an end date.',
  not_found: 'This item is gone. Go back.',
  invalid_action: "That action doesn't fit this item.",
  invalid_target: "That action doesn't fit this item.",
};
const FALLBACK = 'Something went wrong. Try again.';

type RpcError = { message?: string } | null;

export async function fetchModerationQueue(): Promise<{ data: QueueItem[] | null; error: string | null }> {
  const { data, error } = await supabase.rpc('admin_moderation_queue');
  if (error) return { data: null, error: (error as RpcError)?.message ?? 'error' };
  return { data: (data as QueueItem[] | null) ?? [], error: null };
}

export async function fetchModerationItem(
  kind: string,
  id: string,
): Promise<{ data: ModerationItem | null; error: string | null }> {
  const { data, error } = await supabase.rpc('admin_moderation_item', { p_target_kind: kind, p_target_id: id });
  if (error || !data) return { data: null, error: (error as RpcError)?.message ?? 'error' };
  return { data: data as ModerationItem, error: null };
}

export async function adminModerate(p: {
  kind: string;
  id: string;
  subjectId: string | null;
  action: ModerationAction;
  reason: string;
  /** ISO end of a suspension. */
  until?: string | null;
}): Promise<{ error: string | null }> {
  const reason = p.reason.trim();
  if (!reason) return { error: ERRORS.reason_required };
  if (p.action === 'suspend' && !p.until) return { error: ERRORS.until_required };
  const lift = p.action === 'lift';
  if (lift && !p.subjectId) return { error: ERRORS.not_found };
  const { error } = await supabase.rpc('admin_moderate', {
    p_target_kind: lift ? 'profile' : moderateTarget(p.kind),
    p_target_id: lift ? p.subjectId : p.id,
    p_action: p.action,
    p_reason: reason,
    p_until: p.action === 'suspend' ? (p.until ?? null) : null,
  });
  if (!error) return { error: null };
  return { error: ERRORS[(error as RpcError)?.message ?? ''] ?? FALLBACK };
}

/** "5 h", "1 d 6 h". */
export function ageLabel(hours: number): string {
  if (hours < 1) return '<1 h';
  if (hours < 24) return `${hours} h`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

const FLAG_TITLES: Record<string, string> = {
  age_mismatch: 'Age check',
  auto_text: 'Text check',
  auto_image: 'Photo check',
};

/** A row's heading: what kind of item it is. */
export function queueItemTitle(item: Pick<QueueItem, 'target_kind' | 'source'>): string {
  if (item.target_kind === 'flag') return FLAG_TITLES[item.source] ?? 'Check';
  const words = item.target_kind.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
