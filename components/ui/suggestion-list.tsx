import type { ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import type { AvatarLook } from '@/lib/avatar';
import { makeStyles, useTheme } from '@/lib/theme';

export type Suggestion = {
  key: string;
  /** Read in full by screen readers; the typed part is bold. */
  name: string;
  /** "@stavros", "5-a-side · Nicosia": read as the row's hint. */
  subtitle?: string;
  /** A player: their avatar. */
  avatar?: { name: string; photoUrl?: string | null; kit?: AvatarLook | null };
  /** A team or anything else: a circle the screen draws (a ClubBadge). */
  badge?: ReactNode;
  /** Opens what the row names (the profile, the team page). */
  onPress?: () => void;
  /** A small pill at the end ("Invite"). Read as "<label> <name>" unless given its own words. */
  action?: {
    label: string;
    onPress: () => void;
    variant?: 'dark' | 'secondary';
    accessibilityLabel?: string;
    testID?: string;
  };
  testID?: string;
};

export type SuggestionSection = { title: string; items: Suggestion[] };

export type SuggestionListProps = {
  sections: SuggestionSection[];
  /** What was typed: the matching start of a name is bold. */
  query: string;
  /** One skeleton row after any results. */
  loading?: boolean;
  /** The scroll area gets `${testID}-scroll`. */
  testID?: string;
};

/**
 * Where the typed text starts a name or one of its words, case ignored:
 * [start, end), or null when it doesn't.
 */
export function matchRange(name: string, query: string): [number, number] | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const lower = name.toLowerCase();
  let at = lower.startsWith(q) ? 0 : -1;
  for (let i = lower.indexOf(' '); at < 0 && i >= 0; i = lower.indexOf(' ', i + 1)) {
    if (lower.startsWith(q, i + 1)) at = i + 1;
  }
  return at < 0 ? null : [at, at + q.length];
}

/** About five rows show before the list scrolls. */
const ROW = 60;
const MAX_ROWS = 5;

/**
 * The dropdown under a search field (Futty Redesign 2, 01 Booking). Shows
 * what the screen passes in; never fetches. Renders nothing when there is
 * nothing to show and nothing loading.
 */
export function SuggestionList({ sections, query, loading = false, testID }: SuggestionListProps) {
  const styles = useStyles();
  const shown = sections.filter((s) => s.items.length > 0);
  if (shown.length === 0 && !loading) return null;
  return (
    <View testID={testID} style={styles.card}>
      <ScrollView
        testID={testID ? `${testID}-scroll` : undefined}
        style={styles.scroll}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled">
        {shown.map((section) => (
          <View key={section.title}>
            <Text variant="caption" tone="inkMuted" accessibilityRole="header" style={styles.heading}>
              {section.title}
            </Text>
            {section.items.map((item) => (
              <Row key={item.key} item={item} query={query} />
            ))}
          </View>
        ))}
        {loading ? (
          <View testID="suggestion-skeleton" style={styles.row}>
            <SkeletonBlock width={controlSize.circle.md} height={controlSize.circle.md} rounded="pill" />
            <View style={styles.text}>
              <SkeletonText lines={2} variant="callout" />
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Row({ item, query }: { item: Suggestion; query: string }) {
  const styles = useStyles();
  const { fonts } = useTheme();
  const range = matchRange(item.name, query);
  const name = range ? (
    <>
      {item.name.slice(0, range[0])}
      <Text variant="body" style={{ fontFamily: fonts.body.bold }}>
        {item.name.slice(range[0], range[1])}
      </Text>
      {item.name.slice(range[1])}
    </>
  ) : (
    item.name
  );
  // The row reads the name; its avatar or badge is decoration.
  const leading = (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {item.avatar ? (
        <Avatar name={item.avatar.name} photoUrl={item.avatar.photoUrl} kit={item.avatar.kit} size={controlSize.circle.md} />
      ) : (
        item.badge
      )}
    </View>
  );
  const text = (
    <View style={styles.text}>
      {/* A long name or username wraps onto more lines, never "…" (3 December). */}
      <Text variant="body">
        {name}
      </Text>
      {item.subtitle ? (
        <Text variant="caption" tone="inkMuted">
          {item.subtitle}
        </Text>
      ) : null}
    </View>
  );
  const main = item.onPress ? (
    <Pressable
      testID={item.testID}
      accessibilityRole="button"
      accessibilityLabel={item.name}
      accessibilityHint={item.subtitle}
      onPress={item.onPress}
      style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
      {leading}
      {text}
    </Pressable>
  ) : (
    <View testID={item.testID} accessible accessibilityLabel={item.name} accessibilityHint={item.subtitle} style={styles.main}>
      {leading}
      {text}
    </View>
  );
  return (
    <View style={styles.row}>
      {main}
      {item.action ? (
        <Button
          label={item.action.label}
          accessibilityLabel={item.action.accessibilityLabel ?? `${item.action.label} ${item.name}`}
          variant={item.action.variant ?? 'dark'}
          size="sm"
          onPress={item.action.onPress}
          testID={item.action.testID}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    paddingVertical: space.sm,
    overflow: 'hidden',
  },
  scroll: { maxHeight: ROW * MAX_ROWS },
  heading: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.xs,
  },
  row: {
    minHeight: ROW,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.sm,
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
    paddingHorizontal: space.sm,
    borderRadius: radius.pill,
  },
  pressed: { backgroundColor: colors.fill },
  text: { flex: 1, gap: 2 },
}));
