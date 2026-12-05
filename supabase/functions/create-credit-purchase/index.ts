// R7b: the caller adds credit at one venue. See handler.ts for the rules.
//
// Body: { venueId, amountCents }. The amount is checked against app_rules on
// the server; nothing else the app sends is trusted.
// Returns { purchaseId, clientSecret, customerId, ephemeralKey, amountCents, venueName }.

import { createClient } from 'npm:@supabase/supabase-js@2';
import Stripe from 'npm:stripe@^22';
import { dbFromSupabase } from '../_shared/db.ts';
import { isLiveKey } from '../_shared/stripe-mode.ts';
import { createCreditPurchase } from './handler.ts';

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

  const result = await createCreditPurchase(
    { stripe, db: dbFromSupabase(createClient(supabaseUrl, serviceRoleKey)), livemode: isLiveKey(stripeKey) },
    { id: userData.user.id, email: userData.user.email },
    { venueId: body.venueId, amountCents: body.amountCents },
  );
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'Content-Type': 'application/json' },
  });
});

/*
DEPLOYMENT (Panos; staging first, after the pay_r7b_add_credit migration):
  supabase functions deploy create-credit-purchase
Uses the existing STRIPE_SECRET_KEY secret. Its payments carry metadata.kind
'credit_purchase'; stripe-webhook (redeployed with R7b) issues the credit.
Add credit stays off until app_rules.credit_purchase_enabled is set to true.
*/
