import { router, Stack } from 'expo-router';
import { useState } from 'react';

import { SavedSearchesList } from '@/components/booking/saved-searches-list';
import { useLoad } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { deleteSavedSearch, fetchSavedSearches } from '@/lib/saved-searches';

/** The player's saved searches (decided 18 November): see them, delete any. */
export default function SavedSearchesScreen() {
  const { t } = useTranslation();
  const searches = useLoad('saved-searches', fetchSavedSearches);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(id: string) {
    setDeletingId(id);
    setError(null);
    try {
      await deleteSavedSearch(id);
      searches.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('nav.savedSearches.deleteFailed'));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: t('account.menu.savedSearches') }} />
      <SavedSearchesList
        searches={searches.state}
        deletingId={deletingId}
        error={error}
        onDelete={remove}
        onRetry={searches.reload}
        // S4: Save left Book a pitch; a new search opens the form directly.
        onNewSearch={() => router.push('/saved-search')}
      />
    </>
  );
}
