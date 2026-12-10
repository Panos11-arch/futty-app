// The player's saved cards (R7b, the "No saved card yet" fix), from the
// list-payment-methods Edge Function. It reads the player's Stripe customer
// from profiles on the server, so the app sends nothing; Stripe is the only
// record of what's saved. Cards saved at checkout are listed too.
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

/** One card, as list-payment-methods returns it. */
export type SavedCard = { id: string; brand: string; last4: string; expMonth: number; expYear: number };

export type SavedCardsResult = { cards: SavedCard[] } | { error: string };


export async function fetchSavedCards(): Promise<SavedCardsResult> {
  try {
    const { data, error } = await supabase.functions.invoke<{ paymentMethods?: SavedCard[] }>('list-payment-methods');
    if (error || !Array.isArray(data?.paymentMethods)) return { error: t('payments.cards.loadError') };
    return { cards: data.paymentMethods };
  } catch {
    return { error: t('payments.cards.loadError') };
  }
}

// Stripe's card.brand values.
const BRANDS: Record<string, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  diners: 'Diners Club',
  discover: 'Discover',
  jcb: 'JCB',
  unionpay: 'UnionPay',
};

function brandName(card: SavedCard): string {
  return BRANDS[card.brand] ?? t('payments.cards.card');
}

/** "Visa •••• 4242". */
export function cardTitle(card: SavedCard): string {
  return `${brandName(card)} •••• ${card.last4}`;
}

/** What VoiceOver reads for a card: "Visa ending 4242" (N4b-4c: a key, was
 *  the title with •••• replaced on the screen). */
export function cardSpoken(card: SavedCard): string {
  return t('payments.cards.spokenLabel', { brand: brandName(card), last4: card.last4 });
}

/** "Expires 08/28", or null when Stripe gave no expiry. */
export function cardExpiry(card: SavedCard): string | null {
  if (!card.expMonth || !card.expYear) return null;
  return t('payments.expires', {
    date: `${String(card.expMonth).padStart(2, '0')}/${String(card.expYear % 100).padStart(2, '0')}`,
  });
}
