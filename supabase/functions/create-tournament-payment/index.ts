// S10B: the caller pays a tournament's entry fee for himself. See
// handler.ts for the rules.
//
// Body: { tournamentId }. Any amount sent is ignored: the fee is the server's.
// Returns { clientSecret, customerId, amountCents }.

import { createClient } from 'npm:@supabase/supabase-js@2';
import Stripe from 'npm:stripe@^22';
import { dbFromSupabase } from '../_shared/db.ts';
import { createTournamentPayment } from './handler.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!);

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

  const result = await createTournamentPayment(
    { stripe, db: dbFromSupabase(createClient(supabaseUrl, serviceRoleKey)) },
    { id: userData.user.id, email: userData.user.email },
    { tournamentId: typeof body.tournamentId === 'string' ? body.tournamentId : undefined },
  );
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'Content-Type': 'application/json' },
  });
});

/*
DEPLOYMENT (Panos; staging first, after the pay_s10b_tournament_entry migration):
  supabase functions deploy create-tournament-payment
Uses the existing STRIPE_SECRET_KEY secret. Its payments carry metadata.kind
'tournament_entry'; stripe-webhook (redeployed with S10B) records them.
*/
