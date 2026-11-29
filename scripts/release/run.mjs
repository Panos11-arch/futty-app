#!/usr/bin/env node
// The release steps (P7). See docs/release-checklist.md and release.ts.
// Needs Node 24 (it runs release.ts directly).
//
//   node scripts/release/run.mjs <demo-account | unlive-unsigned | check | demo-posts> [--allow-remote]
//
// Uses SUPABASE_URL (default the local stack) and SUPABASE_SERVICE_ROLE_KEY.
// A URL that isn't local is refused unless --allow-remote is given: only
// Panos runs these against production. demo-account also needs
// FUTTY_DEMO_PASSWORD. demo-posts (S7b) needs posts switched on and the demo
// account made; it only adds what's missing and never deletes.
import { randomBytes, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';

import { createClient } from '@supabase/supabase-js';

import {
  DEMO_DATE_OF_BIRTH,
  DEMO_EMAIL,
  DEMO_FRIEND_EMAIL,
  DEMO_POSTS,
  DEMO_REPORT_REASON,
  demoFriendAttributes,
  demoPostsToCreate,
  demoUserAttributes,
  describeDemoPostsError,
  describeCheck,
  isLocalUrl,
  parseCommand,
  readDemoPassword,
} from './release.ts';

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'allow-remote': { type: 'boolean', default: false } },
});

const command = parseCommand(positionals[0]);
if (!command) {
  console.error('Usage: node scripts/release/run.mjs <demo-account | unlive-unsigned | check | demo-posts> [--allow-remote]');
  process.exit(2);
}

const url = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!key) {
  console.error('Set SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(2);
}
if (!isLocalUrl(url) && !args['allow-remote']) {
  console.error(`Refusing to use ${url}: not local. Pass --allow-remote to run against it.`);
  process.exit(2);
}

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

if (command === 'demo-account') {
  const read = readDemoPassword(process.env);
  if ('error' in read) {
    console.error(read.error);
    process.exit(2);
  }
  const { data: existing, error: findError } = await supabase
    .from('profiles')
    .select('id')
    .ilike('email', DEMO_EMAIL)
    .maybeSingle();
  if (findError) throw new Error(`find ${DEMO_EMAIL}: ${findError.message}`);

  const attributes = demoUserAttributes(read.password);
  if (existing) {
    const { error } = await supabase.auth.admin.updateUserById(existing.id, {
      password: attributes.password,
      email_confirm: true,
    });
    if (error) throw new Error(`update ${DEMO_EMAIL}: ${error.message}`);
    console.log(`${DEMO_EMAIL} exists; its password was reset to FUTTY_DEMO_PASSWORD.`);
  } else {
    const { error } = await supabase.auth.admin.createUser(attributes);
    if (error) throw new Error(`create ${DEMO_EMAIL}: ${error.message}`);
    console.log(`${DEMO_EMAIL} created.`);
  }
} else if (command === 'unlive-unsigned') {
  const { data, error } = await supabase.rpc('release_unlive_unsigned');
  if (error) throw new Error(`release_unlive_unsigned: ${error.message}`);
  console.log(`Switched off ${data} unsigned venue(s).`);
} else if (command === 'demo-posts') {
  const fail = (code) => {
    console.error(describeDemoPostsError(code));
    process.exit(1);
  };
  const { data: rules, error: rulesError } = await supabase
    .from('app_rules')
    .select('posts_enabled, community_guidelines_version')
    .single();
  if (rulesError) throw new Error(`app_rules: ${rulesError.message}`);
  if (!rules.posts_enabled) fail('posts_disabled');

  const profileId = async (email) => {
    const { data, error } = await supabase.from('profiles').select('id, date_of_birth').ilike('email', email).maybeSingle();
    if (error) throw new Error(`find ${email}: ${error.message}`);
    return data;
  };
  const demo = await profileId(DEMO_EMAIL);
  if (!demo) fail('demo_account_missing');
  let friend = await profileId(DEMO_FRIEND_EMAIL);
  if (!friend) {
    // A random password nobody keeps: the friend never signs in.
    const { error } = await supabase.auth.admin.createUser(demoFriendAttributes(randomBytes(32).toString('base64url')));
    if (error) throw new Error(`create ${DEMO_FRIEND_EMAIL}: ${error.message}`);
    friend = await profileId(DEMO_FRIEND_EMAIL);
    console.log(`${DEMO_FRIEND_EMAIL} created.`);
  }

  for (const p of [demo, friend]) {
    // Posting needs a known age: set only where none is set.
    if (!p.date_of_birth) {
      const { error } = await supabase.from('profiles').update({ date_of_birth: DEMO_DATE_OF_BIRTH }).eq('id', p.id).is('date_of_birth', null);
      if (error) throw new Error(`date of birth ${p.id}: ${error.message}`);
    }
    const { error } = await supabase
      .from('guideline_agreements')
      .upsert({ profile_id: p.id, version: rules.community_guidelines_version }, { ignoreDuplicates: true });
    if (error) throw new Error(`guidelines ${p.id}: ${error.message}`);
  }

  const { data: existing, error: postsError } = await supabase
    .from('posts')
    .select('id, author_id, body')
    .in('author_id', [demo.id, friend.id])
    .is('deleted_at', null);
  if (postsError) throw new Error(`posts: ${postsError.message}`);
  const ids = new Map(existing.map((p) => [p.body, p.id]));
  for (const post of demoPostsToCreate(existing.map((p) => p.body))) {
    const { data, error } = await supabase.rpc('create_post_internal', {
      p_author: post.author === 'demo' ? demo.id : friend.id,
      p_post_id: randomUUID(),
      p_body: post.body,
      p_audience: post.audience,
      p_match_id: null,
      p_photo_count: 0,
    });
    if (error) fail(error.message);
    ids.set(post.body, data);
  }

  // The test report: the demo account reports the friend's post (a repeat is dropped by the server).
  const friendPost = ids.get(DEMO_POSTS.find((p) => p.author === 'friend').body);
  const { error: reportError } = await supabase
    .from('reports')
    .insert({ reporter_id: demo.id, context: 'post', context_id: friendPost, reason: DEMO_REPORT_REASON });
  if (reportError) throw new Error(`report: ${reportError.message}`);
  console.log(`Demo posts ready: ${ids.size} posts, and a test report on ${friendPost}.`);
} else {
  const { data, error } = await supabase.rpc('release_check', { p_demo_email: DEMO_EMAIL });
  if (error) throw new Error(`release_check: ${error.message}`);
  for (const line of describeCheck(data)) console.log(line);
  process.exit(data.ok ? 0 : 1);
}
