// Paying the difference of a move to a bigger format in the app (spec 13,
// moving bookings, section 4). See handler.ts for the rules.
//
// Body: { bookingId }
// Returns { clientSecret, customerId, amountCents, payBy }.

import { createClient } from 'npm:@supabase/supabase-js@2';
import Stripe from 'npm:stripe@^22';
import { dbFromSupabase } from '../_shared/db.ts';
import { payMoveDifference } from './handler.ts';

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

  const result = await payMoveDifference(
    { stripe, db: dbFromSupabase(createClient(supabaseUrl, serviceRoleKey)) },
    { id: userData.user.id, email: userData.user.email },
    { bookingId: typeof body.bookingId === 'string' ? body.bookingId : undefined },
  );
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'Content-Type': 'application/json' },
  });
});

/*
DEPLOYMENT:
  supabase functions deploy pay-move-difference
Uses the existing STRIPE_SECRET_KEY secret.
*/
