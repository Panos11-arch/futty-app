// How Futty works: where explanations live (Words rules, S23c). Kept short,
// plain and true to spec 13: no amounts or day counts written in; the app
// shows those from the server.
import { DocBullet, DocHeading, DocParagraph, DocScreen } from '@/components/doc-screen';

export default function HowFuttyWorksScreen() {
  return (
    <DocScreen>
      <DocParagraph>Book a pitch, fill the game, and Futty keeps the score.</DocParagraph>

      <DocHeading>1. Book a pitch</DocHeading>
      <DocParagraph>
        Tap Book a pitch on Home, tap a time, pick a pitch, then Continue and Pay. The venue gets
        its full pitch price, and Futty adds a service fee per player. You see every amount before
        you pay.
      </DocParagraph>

      <DocHeading>2. Fill the game</DocHeading>
      <DocBullet>Need players? Post it from your booking and anyone can join.</DocBullet>
      <DocBullet>Need opposition? Post it as a team and another captain can take it.</DocBullet>
      <DocBullet>Open posts show in Community.</DocBullet>

      <DocHeading>3. Leagues</DocHeading>
      <DocParagraph>
        Enter your team from Leagues on Home. The two captains agree a date for each fixture. Each
        captain logs the score after the game; once both match, it&apos;s confirmed.
      </DocParagraph>

      <DocHeading>4. Stats and Premium</DocHeading>
      <DocParagraph>
        Every confirmed result adds to your games, goals and win rate. Premium players book
        further ahead and pay no service fee on their own spot.
      </DocParagraph>
    </DocScreen>
  );
}
