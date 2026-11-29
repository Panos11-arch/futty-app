// S7b's routes, in one place.
import type { Href } from 'expo-router';

export const NEW_POST_HREF: Href = '/post/new';
export const GUIDELINES_HREF: Href = '/community-guidelines';
/** From Help: the same guidelines to read, with no "I agree". */
export const GUIDELINES_READ_HREF: Href = { pathname: '/community-guidelines', params: { read: '1' } };
export const CHILD_SAFETY_HREF: Href = '/account/child-safety';
export const MODERATION_HREF: Href = '/admin/moderation';

export function postHref(postId: string): Href {
  return { pathname: '/post/[id]', params: { id: postId } };
}

export function moderationItemHref(kind: string, id: string): Href {
  return { pathname: '/admin/moderation/[kind]/[id]', params: { kind, id } };
}
