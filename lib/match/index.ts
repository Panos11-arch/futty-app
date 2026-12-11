// The match record in the app (docs/specs/match-record.md).
export { formResult, formSide, playerForm, teamForm } from './form';
export { formatKickoff, formatMatchDate, formatMatchWhen } from './format';
export type * from './types';
export { captainSideOf, otherSide, resultState, submittedScoreLine, toListItem, viewerRole } from './result';
export type { ResultMatch, ResultState, ViewerRole } from './result';
export { describeMatchResultError } from './result-errors';
export {
  getHeadToHead,
  getMyTeammates,
  getPlayerForm,
  getPlayerRecentMatches,
  getTeamForm,
  recentRowToListItem,
} from './profile-api';
export {
  BOOK_ON_FUTTY_URL,
  bookQr,
  canShareMotm,
  hatTrickCardData,
  instagramHandle,
  shareCardData,
  totwPlayerCardData,
  totwTeamCardData,
  type HatTrickCardData,
  type ShareCardData,
  type ShareCardSide,
  type TotwPlayerCardData,
  type TotwTeamCardData,
} from './share-card';
export {
  shareCardFile,
  shareCardPng,
  writeCardPng,
  type CardFileResult,
  type CardView,
  type ShareCardResult,
} from './share-export';
