// No QR check-in anywhere (decided by Panos, 30 November): venues have no QR
// codes, so the player's Check-in panel is gone. Who played is the captain's
// tick and the venue's "Mark arrived".
//
// Only the match page (app/match/[id].tsx) still imports this; PR 306 removes
// that import. Until then it renders nothing. Delete this file once PR 306 is
// merged.
export function CheckInSection(_props: { matchId: string } | { bookingId: string }): null {
  return null;
}
