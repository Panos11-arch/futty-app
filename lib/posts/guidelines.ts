// S7b: the community guidelines (shown before a player's first post or
// comment, and again when app_rules.community_guidelines_version changes)
// and the Child safety section (guidelines, terms, Help and the report
// sheet). Words rules: headings of 1-3 words, one-line points. The legal
// wording is for Panos to check. N4b-3a: the on-screen guidelines are in
// lib/i18n (community.guidelines); the Terms below keep their own English
// and Greek (lib/terms.ts, lib/terms-el.ts and the site).

import { t } from '@/lib/i18n';

export const SAFETY_EMAIL = 'safety@futty.app';

export type GuidelineSection = { readonly heading: string; readonly points: string[] };

/** One section, read in the app's language each time it's shown (N4b-3a):
 *  community.guidelines.<id>.heading and .p1, .p2 … */
function section(id: string, points: number): GuidelineSection {
  const key = `community.guidelines.${id}`;
  return {
    get heading() {
      return t(`${key}.heading`);
    },
    get points() {
      return Array.from({ length: points }, (_, n) => t(`${key}.p${n + 1}`, { email: SAFETY_EMAIL }));
    },
  };
}

export const CHILD_SAFETY: GuidelineSection = section('childSafety', 3);

export const GUIDELINES: GuidelineSection[] = [
  section('respectful', 2),
  section('clean', 2),
  section('privacy', 1),
  section('under18', 1),
  CHILD_SAFETY,
  section('breaking', 2),
];

// ---- The terms (lib/terms.ts, lib/terms-el.ts, site/terms, site/el/terms) -----------

export const TERMS_POSTS = {
  heading: 'Posts and comments',
  bullets: [
    'Posts, photos and comments go only to the audience you pick: everyone, your followers or your city.',
    'Players under 18 and adults are two separate communities: neither sees the other’s posts, likes or comments.',
    'Under-18s can’t post photos or post to their city, and only their followers can comment on their posts.',
    'You must agree to the community guidelines before you post or comment.',
    'Before anything goes live, automated checks look at the text (Anthropic’s Claude) and photos (Google Cloud Vision). Anything they flag isn’t published.',
    'You can report or block anyone from a post, comment or profile. A post or comment reported by 3 people is hidden until we review it.',
    `We act on every report within 24 hours. If we remove something or restrict your account, we tell you what and why, and you can appeal by email to ${SAFETY_EMAIL}.`,
  ],
};

export const TERMS_CHILD_SAFETY = {
  heading: 'Child safety',
  bullets: [
    'Futty has zero tolerance for child sexual abuse and exploitation.',
    `Report it from any post, comment or profile, or email ${SAFETY_EMAIL}.`,
    'We act on every report within 24 hours: we remove the content, close the account and report it to the authorities where the law requires.',
  ],
};

export const TERMS_POSTS_EL = {
  heading: 'Αναρτήσεις και σχόλια',
  bullets: [
    'Οι αναρτήσεις, οι φωτογραφίες και τα σχόλια φτάνουν μόνο στο κοινό που διαλέγετε: όλους, τους ακολούθους σας ή την πόλη σας.',
    'Οι παίκτες κάτω των 18 και οι ενήλικες είναι δύο ξεχωριστές κοινότητες: καμία δεν βλέπει τις αναρτήσεις, τα likes ή τα σχόλια της άλλης.',
    'Οι παίκτες κάτω των 18 δεν μπορούν να ανεβάζουν φωτογραφίες ή να δημοσιεύουν στην πόλη τους, και μόνο οι ακόλουθοί τους μπορούν να σχολιάζουν τις αναρτήσεις τους.',
    'Πρέπει να αποδεχτείτε τους κανόνες της κοινότητας πριν δημοσιεύσετε ή σχολιάσετε.',
    'Πριν δημοσιευτεί οτιδήποτε, αυτόματοι έλεγχοι εξετάζουν το κείμενο (Claude της Anthropic) και τις φωτογραφίες (Google Cloud Vision). Ό,τι επισημαίνουν δεν δημοσιεύεται.',
    'Μπορείτε να αναφέρετε ή να αποκλείσετε οποιονδήποτε από μια ανάρτηση, ένα σχόλιο ή ένα προφίλ. Μια ανάρτηση ή ένα σχόλιο που αναφέρουν 3 άτομα κρύβεται μέχρι να το ελέγξουμε.',
    `Εξετάζουμε κάθε αναφορά μέσα σε 24 ώρες. Αν αφαιρέσουμε κάτι ή περιορίσουμε τον λογαριασμό σας, σας λέμε τι και γιατί, και μπορείτε να κάνετε ένσταση με email στο ${SAFETY_EMAIL}.`,
  ],
};

export const TERMS_CHILD_SAFETY_EL = {
  heading: 'Ασφάλεια παιδιών',
  bullets: [
    'Το Futty έχει μηδενική ανοχή στη σεξουαλική κακοποίηση και εκμετάλλευση παιδιών.',
    `Αναφέρετέ το από οποιαδήποτε ανάρτηση, σχόλιο ή προφίλ, ή στείλτε email στο ${SAFETY_EMAIL}.`,
    'Εξετάζουμε κάθε αναφορά μέσα σε 24 ώρες: αφαιρούμε το περιεχόμενο, κλείνουμε τον λογαριασμό και το αναφέρουμε στις αρχές όπου το απαιτεί ο νόμος.',
  ],
};
