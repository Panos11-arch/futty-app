// P3a: a player orders from the venue's menu. See handler.ts for the rules.
//
// Body: { bookingId, timing: 'before_kickoff' | 'after_match',
//         items: [{ itemId, quantity }] }. Prices, the fee and the total come
// from the database; anything else the app sends is ignored.
// Returns { orderId, clientSecret, customerId, ephemeralKey, itemsCents,
//           serviceFeeCents, totalCents, venueName }.

import { createClient } from 'npm:@supabase/supabase-js@2';
import Stripe from 'npm:stripe@^22';
import { dbFromSupabase } from '../_shared/db.ts';
import { isLiveKey } from '../_shared/stripe-mode.ts';
import { createOrderPayment } from './handler.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const stripeKey = Deno.env.get('STRIPE_SECRET_KEY')!;
const stripe = new Stripe(stripeKey);

Deno.serve(async (req) => {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return new Response('Unauthorized', { status: 401 });

  const supabaseAsUser = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await supabaseAsUser.auth.getUser();
  if (userError || !userData.user) return new Response('Unauthorized', { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return new Response('Invalid JSON body', { status: 400 });
  }

  const result = await createOrderPayment(
    { stripe, db: dbFromSupabase(createClient(supabaseUrl, serviceRoleKey)), livemode: isLiveKey(stripeKey) },
    { id: userData.user.id, email: userData.user.email },
    { bookingId: body.bookingId, timing: body.timing, items: body.items },
  );
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'Content-Type': 'application/json' },
  });
});

/*
DEPLOYMENT (Panos; staging first, after the pay_menu_orders migration):
  supabase functions deploy create-order-payment
Uses the existing STRIPE_SECRET_KEY secret. Its payments carry metadata.kind
'venue_order'; stripe-webhook (redeployed with P3a) marks the order paid.
*/
