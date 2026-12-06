#!/usr/bin/env node
/**
 * PREPARED CONTRACT — DO NOT RUN AGAINST REAL USERS.
 * Dry-run by default. Requires server-side service-role credentials in the operator env.
 * Usage: node account-deletion-contract.example.mjs --user <uuid> [--confirm-delete]
 */
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const userIndex = process.argv.indexOf('--user');
const userId = userIndex >= 0 ? process.argv[userIndex + 1] : null;
const confirm = process.argv.includes('--confirm-delete');

if (!url || !serviceKey) {
  console.error('BLOCKED_CREDENTIAL: server-side SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(2);
}
if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) {
  console.error('Usage: node account-deletion-contract.example.mjs --user <uuid> [--confirm-delete]');
  process.exit(2);
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

const folder = `${userId}/`;
const { data: objects, error: listError } = await admin.storage.from('avatars').list(userId);
if (listError) throw listError;
console.log(JSON.stringify({ mode: confirm ? 'DELETE' : 'DRY_RUN', userId, avatarObjects: objects?.length ?? 0 }));

if (!confirm) {
  console.log('Dry run complete. Pass --confirm-delete only in an approved environment with legal sign-off.');
  process.exit(0);
}

if (objects?.length) {
  const paths = objects.map((item) => `${folder}${item.name}`);
  const { error: removeError } = await admin.storage.from('avatars').remove(paths);
  if (removeError) throw removeError;
}
const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
if (deleteError) throw deleteError;
console.log('Account deleted; Postgres cascades removed personal rows. Record an audit entry without personal content.');
