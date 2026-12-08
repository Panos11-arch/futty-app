import { Pressable, View } from 'react-native';

import type { ChatLook } from '@/components/messages/chat-look';
import { Avatar } from '@/components/ui/avatar';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconButton } from '@/components/ui/icon-button';
import { Text } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import type { AvatarLook } from '@/lib/avatar';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export type ChatHeaderProps = {
  title: string;
  subtitle?: string | null;
  kit?: AvatarLook | null;
  onBack: () => void;
  /** Opens the profile (or the team, when the title is the team). */
  onOpenTitle?: () => void;
  /** Opens the team page from the line under the name. */
  onOpenSubtitle?: () => void;
  /** The ⋯ menu: Report, Block. */
  onMore?: () => void;
  /** R8: 'pills' (Fixture chat) is a circle Back, no avatar, a title that
   *  wraps and the facts as grey pills. 'classic' (the default) is as before. */
  look?: ChatLook;
  /** 'pills' only: one fact per pill (day, time, venue). */
  facts?: string[];
};

/** Back, avatar, name with the team under it, and ⋯. */
export function ChatHeader({
  title,
  subtitle,
  kit,
  onBack,
  onOpenTitle,
  onOpenSubtitle,
  onMore,
  look = 'classic',
  facts = [],
}: ChatHeaderProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const pills = look === 'pills';
  return (
    <View style={[styles.bar, pills && styles.barPills]}>
      <IconButton
        testID="chat-back"
        icon="chevron.left"
        accessibilityLabel={t('profile.back')}
        onPress={onBack}
        {...(pills ? { variant: 'surface' as const } : {})}
      />
      <Pressable
        testID="chat-header-name"
        accessibilityRole={onOpenTitle ? 'button' : 'header'}
        accessibilityLabel={subtitle ? t('messages.titleWithTeam', { title, subtitle }) : title}
        onPress={onOpenTitle}
        disabled={!onOpenTitle}
        style={({ pressed }) => [styles.who, pressed && styles.pressed]}>
        {pills ? null : (
          <View testID="chat-header-avatar">
            <Avatar name={title} kit={kit} size={space.xxl + space.xs} />
          </View>
        )}
        <View style={styles.names}>
          <Text variant="headline">
            {title}
          </Text>
          {subtitle ? (
            <Text
              variant="caption"
              tone="inkMuted"
              onPress={onOpenSubtitle}
              accessibilityRole={onOpenSubtitle ? 'link' : undefined}
              testID="chat-header-team">
              {subtitle}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {onMore ? <IconButton testID="chat-more" icon="ellipsis" accessibilityLabel={t('messages.more')} onPress={onMore} /> : null}
      {pills && facts.length > 0 ? (
        <View style={styles.facts}>
          {facts.map((fact, i) => (
            <View key={`${i}-${fact}`} testID={`fixture-chat-fact-${i}`} accessible accessibilityLabel={fact} style={styles.fact}>
              <Text variant="caption" tabular>
                {fact}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.xs,
    paddingVertical: space.xs,
    backgroundColor: colors.surface,
    borderBottomWidth: hairline,
    borderBottomColor: colors.border,
  },
  // R8: on the canvas, the pills wrap onto their own line under the title.
  barPills: {
    flexWrap: 'wrap',
    columnGap: space.sm,
    rowGap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    backgroundColor: colors.canvas,
  },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: MIN_TOUCH },
  names: { flex: 1 },
  pressed: { opacity: 0.8 },
  // Lines up under the title: the Back circle's width plus the gap.
  facts: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    paddingLeft: MIN_TOUCH + space.sm,
  },
  fact: {
    backgroundColor: colors.fill,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
}));
