// S7b (part 2): the app's side of players' posts (server: #256,
// 20261128210000_match_s7b_posts.sql and the community-post Edge Function).
// Every rule is the server's: who can see, like and comment, the audiences an
// under-18 may pick, photos, the daily limits. The app only sends what the
// player typed and picked, and shows what comes back.
import { readFunctionError } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

export type Audience = 'everyone' | 'followers' | 'city';

/** Words read each time they're used, in the app's language at that moment
 *  (N4b-3a): never frozen when this file is imported. */
function liveWords<K extends string>(keys: Record<K, string>): Record<K, string> {
  const words = {} as Record<K, string>;
  for (const [name, key] of Object.entries(keys) as [K, string][]) {
    Object.defineProperty(words, name, { enumerable: true, get: () => t(key) });
  }
  return words;
}

export const AUDIENCE_LABEL: Record<Audience, string> = liveWords({
  everyone: 'community.post.audience.everyone',
  followers: 'community.post.audience.followers',
  city: 'community.post.audience.city',
});

/** The server's limits (posts.body, post_comments.body); it checks them again. */
export const POST_MAX = 1000;
export const COMMENT_MAX = 500;
export const MAX_PHOTOS = 4;

/** What the composer may offer this player (my_post_defaults). */
export type PostDefaults = {
  audiences: Audience[];
  defaultAudience: Audience;
  /** False for under-18s: no photo buttons at all. */
  photos: boolean;
  agreed: boolean;
  guidelinesVersion: number;
};

/** One post as the viewer sees it (post_json). */
export type Post = {
  id: string;
  authorId: string;
  authorName: string;
  avatarStyle?: string | null;
  avatarKitColour?: string | null;
  avatarNumber?: number | null;
  avatarIllustration?: string | null;
  body: string | null;
  audience: Audience;
  matchId: string | null;
  photoPaths: string[];
  likeCount: number;
  commentCount: number;
  liked: boolean;
  mine: boolean;
  hidden: boolean;
  createdAt: string;
};

export type PostComment = {
  id: string;
  author_id: string;
  author_name: string;
  avatar_style?: string | null;
  avatar_kit_colour?: string | null;
  avatar_number?: number | null;
  avatar_illustration?: string | null;
  body: string;
  mine: boolean;
  hidden: boolean;
  created_at: string;
};

export type ShareableMatch = {
  match_id: string;
  kickoff_at: string;
  format: string | null;
  side_a_label: string;
  side_b_label: string;
  side_a_score: number | null;
  side_b_score: number | null;
};

// ---- Words ---------------------------------------------------------------------

/** text_flagged's 8 categories (community-post), in plain words. */
export const FLAG_CATEGORY_WORDS: Record<string, string> = liveWords({
  harassment: 'community.errors.categories.harassment',
  hate: 'community.errors.categories.hate',
  sexual: 'community.errors.categories.sexual',
  threat: 'community.errors.categories.threat',
  self_harm: 'community.errors.categories.self_harm',
  child_safety: 'community.errors.categories.child_safety',
  private_info: 'community.errors.categories.private_info',
  spam: 'community.errors.categories.spam',
});

const has = (words: object, key: string) => Object.prototype.hasOwnProperty.call(words, key);

/** "This post isn't available.", in the app's language. */
export function postUnavailable(): string {
  return t('community.errors.unavailable');
}

/** One line per refusal: what happened and what to do (community.errors.*). */
const LINES: Record<string, string> = {
  photo_flagged: 'photoFlagged',
  check_unavailable: 'checkUnavailable',
  daily_limit: 'dailyLimit',
  account_suspended: 'accountSuspended',
  account_banned: 'accountBanned',
  date_of_birth_required: 'dateOfBirthRequired',
  too_young: 'tooYoung',
  guidelines_required: 'guidelinesRequired',
  posts_disabled: 'postsDisabled',
  post_not_found: 'unavailable',
  not_found: 'unavailable',
  community_mismatch: 'unavailable',
  followers_only: 'followersOnly',
  audience_not_allowed: 'pickAudience',
  invalid_audience: 'pickAudience',
  city_required: 'cityRequired',
  match_not_shareable: 'matchNotShareable',
  post_empty: 'postEmpty',
  body_too_long: 'bodyTooLong',
  comment_length: 'commentLength',
  photo_missing: 'uploadFailed',
  invalid_photos: 'uploadFailed',
  upload_failed: 'uploadFailed',
  minor_photos_refused: 'minorPhotosRefused',
  not_yours: 'notYours',
  cannot_report_self: 'cannotReportSelf',
};

export function postErrorMessage(code: string, category?: string | null, kind: 'post' | 'comment' = 'post'): string {
  if (code === 'text_flagged') {
    return category && has(FLAG_CATEGORY_WORDS, category)
      ? t(`community.errors.flagged.${kind}`, { category: FLAG_CATEGORY_WORDS[category] })
      : t(`community.errors.flaggedPlain.${kind}`);
  }
  const line = has(LINES, code) ? LINES[code] : null;
  if (!line) return t('community.errors.generic');
  return t(`community.errors.${line}`, { max: code === 'comment_length' ? COMMENT_MAX : POST_MAX });
}

/** Why a post can't be sent yet, or null. */
export function postProblem(p: { body: string; photos: number; matchId: string | null }): string | null {
  const body = p.body.trim();
  if (!body && p.photos === 0 && !p.matchId) return 'post_empty';
  if (body.length > POST_MAX) return 'body_too_long';
  return null;
}

/** Why a comment can't be sent yet, or null. */
export function commentProblem(body: string): string | null {
  const trimmed = body.trim();
  return trimmed.length < 1 || trimmed.length > COMMENT_MAX ? 'comment_length' : null;
}

// ---- Server calls ---------------------------------------------------------------

type RpcError = { message?: string } | null;
const code = (error: RpcError) => error?.message ?? 'unknown';

/** The launch switch (app_rules.posts_enabled). Anything but a clear true is off. */
export async function fetchPostsEnabled(): Promise<boolean> {
  try {
    const { data, error } = await supabase.from('app_rules').select('posts_enabled').single();
    return !error && (data as { posts_enabled?: unknown } | null)?.posts_enabled === true;
  } catch {
    return false;
  }
}

export async function fetchPostDefaults(): Promise<{ data: PostDefaults | null; error: string | null }> {
  const { data, error } = await supabase.rpc('my_post_defaults');
  if (error || !data) return { data: null, error: code(error) };
  return { data: data as PostDefaults, error: null };
}

export async function agreeGuidelines(): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc('agree_guidelines');
  return { error: error ? t('community.errors.saveFailed') : null };
}

async function callCommunityPost(body: Record<string, unknown>, kind: 'post' | 'comment') {
  try {
    const { data, error } = await supabase.functions.invoke<Record<string, string>>('community-post', { body });
    if (!error && data) return { data, error: null };
    const { message, body: errorBody } = await readFunctionError(error);
    const category = typeof errorBody?.category === 'string' ? errorBody.category : null;
    return { data: null, error: postErrorMessage(message, category, kind) };
  } catch {
    return { data: null, error: t('community.errors.generic') };
  }
}

export async function createPost(p: {
  body: string;
  audience: Audience;
  matchId: string | null;
  photoPaths: string[];
}): Promise<{ postId: string | null; error: string | null }> {
  const { data, error } = await callCommunityPost(
    { kind: 'post', body: p.body.trim(), audience: p.audience, match_id: p.matchId, photo_paths: p.photoPaths },
    'post',
  );
  return { postId: data?.post_id ?? null, error };
}

export async function addComment(postId: string, body: string): Promise<{ commentId: string | null; error: string | null }> {
  const { data, error } = await callCommunityPost({ kind: 'comment', post_id: postId, body: body.trim() }, 'comment');
  return { commentId: data?.comment_id ?? null, error };
}

export async function toggleLike(
  postId: string,
): Promise<{ data: { liked: boolean; likeCount: number } | null; error: string | null }> {
  const { data, error } = await supabase.rpc('toggle_like', { p_post_id: postId });
  if (error || !data) return { data: null, error: postErrorMessage(code(error)) };
  return { data: data as { liked: boolean; likeCount: number }, error: null };
}

export async function deletePost(postId: string): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc('delete_post', { p_post_id: postId });
  return { error: error ? postErrorMessage(code(error)) : null };
}

export async function deleteComment(commentId: string): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc('delete_comment', { p_comment_id: commentId });
  return { error: error ? postErrorMessage(code(error)) : null };
}

/** Codes that mean the viewer may not see the post now: deleted, hidden,
 *  blocked, the other community, or posts switched off. */
const UNAVAILABLE = new Set(['post_not_found', 'not_found', 'posts_disabled', 'community_mismatch']);

export type PostLoad = { status: 'ready'; post: Post } | { status: 'unavailable' } | { status: 'error' };

export async function getPost(postId: string): Promise<PostLoad> {
  const { data, error } = await supabase.rpc('get_post', { p_post_id: postId });
  if (error) return UNAVAILABLE.has(code(error)) ? { status: 'unavailable' } : { status: 'error' };
  if (!data) return { status: 'unavailable' };
  return { status: 'ready', post: data as Post };
}

export function isUnavailableCode(c: string | null): boolean {
  return c !== null && UNAVAILABLE.has(c);
}

export const COMMENTS_PAGE_SIZE = 30;

export async function fetchComments(
  postId: string,
  after: { at: string; id: string } | null = null,
): Promise<{ data: PostComment[] | null; error: string | null }> {
  const { data, error } = await supabase.rpc('post_comments_page', {
    p_post_id: postId,
    p_after_at: after?.at ?? null,
    p_after_id: after?.id ?? null,
    p_limit: COMMENTS_PAGE_SIZE,
  });
  if (error) return { data: null, error: code(error) };
  return { data: (data as PostComment[] | null) ?? [], error: null };
}

/** S22: a liker, as post_likers returns them (newest first, up to 200). */
export type PostLiker = {
  profile_id: string;
  name: string;
  avatar_style?: string | null;
  avatar_kit_colour?: string | null;
  avatar_number?: number | null;
  avatar_illustration?: string | null;
  avatar_player?: unknown;
};

/** Who liked a post. The server leaves out anyone blocked either way, the
 *  other age community and deleted accounts; the app shows the rows as they are. */
export async function fetchPostLikers(postId: string): Promise<{ data: PostLiker[] | null; error: string | null }> {
  const { data, error } = await supabase.rpc('post_likers', { p_post_id: postId });
  if (error) return { data: null, error: code(error) };
  return { data: (data as PostLiker[] | null) ?? [], error: null };
}

export async function fetchShareableMatches(): Promise<{ data: ShareableMatch[] | null; error: string | null }> {
  const { data, error } = await supabase.rpc('my_shareable_matches');
  if (error) return { data: null, error: code(error) };
  return { data: (data as ShareableMatch[] | null) ?? [], error: null };
}
