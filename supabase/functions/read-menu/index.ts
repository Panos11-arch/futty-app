// P3a: venue staff read a menu photo or PDF into draft items with Claude.
// See handler.ts for the rules.
//
// Body: { venueId, path } (a file staff uploaded to the menu-uploads bucket).
// Returns { drafts: [{ name, category, priceCents }], readsToday, limit }.
// Nothing is saved.
//
// The Messages API is called directly via fetch, as futty-ai-chat does, with
// the same ANTHROPIC_API_KEY secret (server-side only) and model.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { dbFromSupabase } from '../_shared/db.ts';
import { type ModelRequest, readMenu } from './handler.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anthropicApiKey = Deno.env.get('ANTHROPIC_API_KEY')!;

// The same model as futty-ai-chat; overridable without a redeploy:
// supabase secrets set ANTHROPIC_MODEL=...
const MODEL = Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-sonnet-5-5';

async function callAnthropic(request: ModelRequest): Promise<unknown> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': anthropicApiKey,
      'anthropic-version': '2023-06-01',
      // A request the model declines is re-run on the fallback model the API
      // picks for it, in the same call.
      'anthropic-beta': 'server-side-fallback-2026-07-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ model: MODEL, fallbacks: 'default', ...request }),
  });
  if (!res.ok) throw new Error(`Anthropic API error ${res.status}: ${await res.text()}`);
  return await res.json();
}

Deno.serve(async (req) => {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return new Response('Unauthorized', { status: 401 });

  const supabaseAsUser = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userError } = await supabaseAsUser.auth.getUser();
  if (userError || !userData.user) return new Response('Unauthorized', { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return new Response('Invalid JSON body', { status: 400 });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const result = await readMenu(
    {
      db: dbFromSupabase(admin),
      download: async (path) => {
        const { data, error } = await admin.storage.from('menu-uploads').download(path);
        if (error || !data) throw new Error(`menu-uploads ${path}: ${error?.message ?? 'no file'}`);
        return new Uint8Array(await data.arrayBuffer());
      },
      model: callAnthropic,
    },
    { id: userData.user.id },
    { venueId: body.venueId, path: body.path },
  );
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'Content-Type': 'application/json' },
  });
});

/*
DEPLOYMENT (Panos; staging first, after the pay_menu_reads migration):
  supabase functions deploy read-menu
Uses the ANTHROPIC_API_KEY (and ANTHROPIC_MODEL, if set) secrets futty-ai-chat
already has. The menu-uploads bucket is made by the migration.
*/
