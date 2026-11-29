// S7b: the community guidelines (shown before a player's first post or
// comment, and again when app_rules.community_guidelines_version changes)
// and the Child safety section (guidelines, terms, Help and the report
// sheet). Words rules: headings of 1-3 words, one-line points. The legal
// wording is for Panos to check.

export const SAFETY_EMAIL = 'safety@futty.app';

export type GuidelineSection = { heading: string; points: string[] };

export const CHILD_SAFETY: GuidelineSection = {
  heading: 'Child safety',
  points: [
    'Zero tolerance for child sexual abuse or exploitation.',
    `Report it in the app or email ${SAFETY_EMAIL}.`,
    'We act on every report within 24 hours.',
  ],
};

export const GUIDELINES: GuidelineSection[] = [
  { heading: 'Be respectful', points: ['No harassment, hate, threats or bullying.', 'Argue about football, not about people.'] },
  { heading: 'Keep it clean', points: ['No sexual content, violence or self-harm.', 'No spam, ads or fake accounts.'] },
  { heading: 'Protect privacy', points: ['Never share someone’s number, address or photo without consent.'] },
  { heading: 'Under 18s', points: ['Under-18s and adults never see each other’s posts.'] },
  CHILD_SAFETY,
  {
    heading: 'Breaking them',
    points: ['Posts get removed; accounts get suspended or banned.', `Appeal by email: ${SAFETY_EMAIL}.`],
  },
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
