// N3b: review comments and venue replies are saved only through here, after
// the text check (handler.ts). Signed-in players and staff only; the database
// is called with the service role, so the *_internal functions stay out of the
// app's reach.
//
// DEPLOYMENT (Panos):
//   1. Secrets: ANTHROPIC_API_KEY (existing, as community-post). Optional:
//      TEXT_CHECK_MODEL overrides claude-haiku-5-5 without a redeploy.
//   2. supabase functions deploy review-text   (with JWT verification)
//   3. Once, as a founder (signed in to the app as one, with their access
//      token): POST {"kind": "backfill"} until the answer's "remaining" is 0.
//      Comments saved since N3 went live stay hidden until then.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { getCallerId } from '../_shared/caller.ts';
import { dbFromSupabase } from '../_shared/db.ts';
import { anthropicTextModel, TEXT_MODEL_ID } from '../_shared/text-check.ts';
import { handle } from './handler.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anthropicApiKey = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
const textModelId = Deno.env.get('TEXT_CHECK_MODEL') ?? TEXT_MODEL_ID;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const userId = await getCallerId(req);
  if (!userId) return new Response('Unauthorized', { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'invalid_request' });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  try {
    const result = await handle(
      {
        db: dbFromSupabase(admin),
        textModel: anthropicTextModel(fetch, anthropicApiKey, { model: textModelId }),
      },
      userId,
      body,
    );
    return json(result.status, result.body);
  } catch (err) {
    console.error('review-text failed:', err);
    return json(503, { error: 'check_unavailable' });
  }
});
