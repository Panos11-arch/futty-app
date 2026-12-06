// Follow Futty (spec 05 section 17): a heading and a pill per site, with its
// name. At the bottom of the Account menu and on Help; not on Home or the
// game screens.
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/section-header';
import { space } from '@/constants/futty-theme';
import { FOLLOW_LINKS, openFollowLink } from '@/lib/follow-futty';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export function FollowFutty() {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.section} testID="follow-futty">
      <SectionHeader title={t('followFutty.title')} />
      <View style={styles.pills}>
        {FOLLOW_LINKS.map((link) => (
          <Button
            key={link.site}
            testID={`follow-futty-${link.site.toLowerCase()}`}
            label={link.site}
            variant="secondary"
            accessibilityLabel={
              link.handle
                ? t('followFutty.a11yHandle', { site: link.site, handle: link.handle })
                : t('followFutty.a11y', { site: link.site })
            }
            onPress={() => openFollowLink(link)}
          />
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  section: { gap: space.sm },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
