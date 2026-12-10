// The food and drink menu (P6e; spec 13 "Venue photos, amenities and menu";
// spec 05 section 12): every item, switched off ones too, by category and
// then the staff's order, as the server sends them. Tap one to edit it, give
// it a photo, move it, switch it off or delete it. Players see the items
// that are on under "Food and drink" on the venue page.
//
// P3b: above the list, staff upload a photo of their menu and publish the
// items read from it (MenuReadSection); each item has an Alcohol switch
// (shown on the menu, never orderable in the app).
import { useState } from 'react';
import { View } from 'react-native';

import { EmptyState, ListRow, SectionHeader } from '@/components/ui';
import { MenuItemSheet } from '@/components/venue/menu-item-sheet';
import { MenuReadSection } from '@/components/venue/menu-read-section';
import { SetupFrame } from '@/components/venue/setup-parts';
import { t, useTranslation } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { useVenueMedia } from '@/lib/use-venue-media';
import {
  deleteMenuItem,
  describeMediaError,
  groupMenu,
  moveMenuItem,
  pickAndCompressPhoto,
  removeMenuItemPhoto,
  reorderMenuItems,
  saveMenuItem,
  setMenuItemActive,
  setMenuItemPhoto,
  type MenuItem,
} from '@/lib/venue-media';
import { offerWhen } from '@/lib/venue-page';

/** The server's prices, unchanged: "€4.00 · post-match offer €3.00 · Mon–Fri, 17:00–23:00". */
function itemLine(item: MenuItem): string {
  const parts = [
    item.active ? null : t('venueSetup.menu.switchedOff'),
    item.is_alcohol ? t('venueSetup.menuItem.alcohol') : null,
    item.price_cents !== null ? formatEuros(item.price_cents) : t('venueSetup.menu.noPrice'),
    item.is_post_match_offer
      ? item.offer_price_cents !== null
        ? t('venueSetup.menu.offerPrice', { price: formatEuros(item.offer_price_cents) })
        : t('venueSetup.menu.offer')
      : null,
    offerWhen(item),
  ];
  return parts.filter(Boolean).join(' · ');
}

export function MenuView({ venueId }: { venueId: string }) {
  const { t } = useTranslation();
  const { state, write, retry } = useVenueMedia(venueId);
  /** The item open in the sheet: 'new' to add one. */
  const [editing, setEditing] = useState<string | null>(null);

  async function addPhoto(itemId: string): Promise<string | null> {
    let uri: string | null;
    try {
      uri = await pickAndCompressPhoto();
    } catch {
      return describeMediaError('picker_failed');
    }
    return uri ? write(setMenuItemPhoto(venueId, itemId, uri)) : null;
  }

  return (
    <SetupFrame state={state} retry={retry}>
      {(media) => {
        const item = editing && editing !== 'new' ? (media.items.find((i) => i.id === editing) ?? null) : null;
        const groups = groupMenu(media.items);
        return (
          <>
            <MenuReadSection venueId={venueId} onPublished={() => void write(Promise.resolve({ error: null }))} />
            <SectionHeader
              title={t('venueToday.dashboard.setup.food')}
              action={{ label: t('venueSetup.menu.addItem'), onPress: () => setEditing('new') }}
            />
            {media.items.length === 0 ? (
              <EmptyState icon="cup.and.saucer.fill" message={t('venueSetup.menu.empty')} />
            ) : null}

            {groups.map((group) => (
              <View key={group.title ?? 'items'} testID={`menu-group-${group.title ?? 'items'}`}>
                {group.title ? <SectionHeader title={group.title} /> : null}
                {group.items.map((i) => (
                  <ListRow
                    variant="pill"
                    key={i.id}
                    testID={`item-${i.id}`}
                    title={i.name}
                    subtitle={itemLine(i)}
                    leading={{ icon: 'cup.and.saucer.fill' }}
                    chevron
                    onPress={() => setEditing(i.id)}
                  />
                ))}
              </View>
            ))}

            {editing !== null && (editing === 'new' || item) ? (
              <MenuItemSheet
                key={editing}
                item={item}
                photoUrl={item?.photo_path ? media.photoUrls[item.photo_path] : undefined}
                canAddPhoto={media.photo_permission !== null}
                canMoveUp={item ? moveMenuItem(media.items, item.id, 'up') !== null : false}
                canMoveDown={item ? moveMenuItem(media.items, item.id, 'down') !== null : false}
                onClose={() => setEditing(null)}
                onSave={(input) => write(saveMenuItem(venueId, item?.id ?? null, input))}
                onMove={async (move) => {
                  const ids = moveMenuItem(media.items, item!.id, move);
                  return ids ? write(reorderMenuItems(venueId, ids)) : null;
                }}
                onSetActive={(active) => write(setMenuItemActive(item!.id, active))}
                onAddPhoto={() => addPhoto(item!.id)}
                onRemovePhoto={() => write(removeMenuItemPhoto(item!.id))}
                onDelete={() => write(deleteMenuItem(item!.id))}
              />
            ) : null}
          </>
        );
      }}
    </SetupFrame>
  );
}
