// S7b: a post's photos, only through signed links the server grants to
// people who may see the post. The grid keeps its size while the links load,
// so nothing jumps.
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { SkeletonBlock } from '@/components/ui/skeleton';
import { radius, space } from '@/constants/futty-theme';
import { signedPhotoUrls } from '@/lib/posts/photos';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

/** Where community-post puts photo n of a post. */
export function postPhotoPaths(postId: string, count: number): string[] {
  return Array.from({ length: Math.max(0, Math.min(count, 4)) }, (_, n) => `posts/${postId}/${n}.jpg`);
}

export function PostPhotos({ paths, testID }: { paths: string[]; testID: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [urls, setUrls] = useState<(string | null)[] | null>(null);
  const key = paths.join('|');

  useEffect(() => {
    let live = true;
    setUrls(null);
    signedPhotoUrls(key ? key.split('|') : []).then((u) => {
      if (live) setUrls(u);
    });
    return () => {
      live = false;
    };
  }, [key]);

  if (paths.length === 0) return null;
  const single = paths.length === 1;
  return (
    <View testID={testID} style={styles.grid}>
      {paths.map((p, i) => {
        const url = urls?.[i] ?? null;
        const cell = single ? styles.single : styles.cell;
        return (
          <View key={p} style={[cell, styles.frame]}>
            {urls === null ? (
              <SkeletonBlock width="100%" height="100%" rounded="control" />
            ) : url ? (
              <Image
                testID={`${testID}-${i}`}
                source={{ uri: url }}
                style={styles.image}
                contentFit="cover"
                accessibilityLabel={t('community.post.photoOf', { n: i + 1, total: paths.length })}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  single: { width: '100%', aspectRatio: 4 / 3 },
  cell: { width: '49%', aspectRatio: 1 },
  frame: { borderRadius: radius.control, overflow: 'hidden', backgroundColor: colors.canvas },
  image: { width: '100%', height: '100%' },
}));
