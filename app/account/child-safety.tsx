// S7b: Child safety (Google Play's Child Safety Standards, checked by Apple
// too). Reachable from Help and the report sheet. Wording for Panos to check.
import { Stack } from 'expo-router';

import { DocBullet, DocEmailLink, DocHeading, DocScreen } from '@/components/doc-screen';
import { CHILD_SAFETY, SAFETY_EMAIL } from '@/lib/posts/guidelines';

export default function ChildSafetyScreen() {
  return (
    <DocScreen>
      <Stack.Screen options={{ title: 'Child safety' }} />
      <DocHeading>{CHILD_SAFETY.heading}</DocHeading>
      {CHILD_SAFETY.points.map((p) => (
        <DocBullet key={p}>{p}</DocBullet>
      ))}
      <DocEmailLink email={SAFETY_EMAIL} subject="Child safety" />
    </DocScreen>
  );
}
