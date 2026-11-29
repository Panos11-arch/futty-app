// S7b (part 2): the app's side of players' posts (server: #256,
// 20261128210000_match_s7b_posts.sql and the community-post Edge Function).
// Every rule is the server's: who can see, like and comment, the audiences an
// under-18 may pick, photos, the daily limits. The app only sends what the
// player typed and picked, and shows what comes back.
import { readFunctionError } from '@/lib/edge-functions';
import { supabase } from '@/lib/supabase';

export type Audience = 'everyone' | 'followers' | 'city';

export const AUDIENCE_LABEL: Record<Audience, string> = {
  everyone: 'Everyone',
  followers: 'Followers',
  city: 'My city',
};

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
export const FLAG_CATEGORY_WORDS: Record<string, string> = {
  harassment: 'harassment',
  hate: 'hate',
  sexual: 'sexual content',
  threat: 'a threat',
  self_harm: 'self-harm',
  child_safety: 'child safety',
  private_info: 'private information',
  spam: 'spam',
};

export const POST_UNAVAILABLE = "This post isn't available.";
const FALLBACK = 'Something went wrong. Try again.';

/** One line per refusal: what happened and what to do. */
const LINES: Record<string, string> = {
  photo_flagged: "This photo can't be posted.",
  check_unavailable: "Couldn't post right now, try again.",
  daily_limit: "You've posted a lot today. Try again tomorrow.",
  account_suspended: 'Your account is suspended. See your notifications.',
  account_banned: "Your account can't post. See your notifications.",
  date_of_birth_required: 'Add your date of birth to post.',
  too_young: 'You must be 14 or older to use Futty.',
  guidelines_required: 'Agree to the guidelines to post.',
  posts_disabled: "Posts are off right now. Try again later.",
  post_not_found: POST_UNAVAILABLE,
  not_found: POST_UNAVAILABLE,
  community_mismatch: POST_UNAVAILABLE,
  followers_only: 'Only their followers can comment here.',
  audience_not_allowed: 'Pick who can see this.',
  invalid_audience: 'Pick who can see this.',
  city_required: 'Add your city to your profile first.',
  match_not_shareable: "This result can't be shared.",
  post_empty: 'Write something, add a photo or a result.',
  body_too_long: `Keep it to ${POST_MAX} characters.`,
  comment_length: `Comments are 1 to ${COMMENT_MAX} characters.`,
  photo_missing: "Couldn't upload a photo. Try again.",
  invalid_photos: "Couldn't upload a photo. Try again.",
  upload_failed: "Couldn't upload a photo. Try again.",
  minor_photos_refused: "Photos aren't available on your account.",
  not_yours: "You can't delete this.",
  cannot_report_self: "You can't report your own post.",
};

export function postErrorMessage(code: string, category?: string | null, kind: 'post' | 'comment' = 'post'): string {
  if (code === 'text_flagged') {
    const words = category ? FLAG_CATEGORY_WORDS[category] : undefined;
    return words
      ? `This ${kind} can't be published: it looks like ${words}`
      : `This ${kind} can't be published.`;
  }
  return LINES[code] ?? FALLBACK;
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
  return { error: error ? "Couldn't save. Try again." : null };
}

async function callCommunityPost(body: Record<string, unknown>, kind: 'post' | 'comment') {
  try {
    const { data, error } = await supabase.functions.invoke<Record<string, string>>('community-post', { body });
    if (!error && data) return { data, error: null };
    const { message, body: errorBody } = await readFunctionError(error);
    const category = typeof errorBody?.category === 'string' ? errorBody.category : null;
    return { data: null, error: postErrorMessage(message, category, kind) };
  } catch {
    return { data: null, error: FALLBACK };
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
