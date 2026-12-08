/* Prepares QA fixture accounts for authenticated screen rendering.
 * Signs in as each QA account and completes only the split-name fields through the
 * normal self-service RLS path. Previous values are stored locally so they can be
 * restored with --restore. No credential is printed or stored.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'verification', 'qa-fixture');
const RESTORE = process.argv.includes('--restore');

function readEnv(file) {
  const map = {};
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) return map;
  for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) map[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
  return map;
}

const env = { ...readEnv('.env.local'), ...readEnv('.env.qa.local') };
const url = env.EXPO_PUBLIC_SUPABASE_URL;
const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const snapshotFile = path.join(OUT, 'before.json');

const accounts = [
  { id: 'student', email: env.BEUN_QA_STUDENT_EMAIL, password: env.BEUN_QA_STUDENT_PASSWORD, first: 'QA', last: 'Öğrenci' },
  { id: 'admin', email: env.BEUN_QA_ADMIN_EMAIL, password: env.BEUN_QA_ADMIN_PASSWORD, first: 'QA', last: 'Yönetici' },
];

function loadSnapshot() {
  try {
    return JSON.parse(fs.readFileSync(snapshotFile, 'utf8'));
  } catch {
    return {};
  }
}

async function main() {
  if (!url || !key) throw new Error('missing_supabase_configuration');
  fs.mkdirSync(OUT, { recursive: true });
  const snapshot = loadSnapshot();

  for (const account of accounts) {
    if (!account.email || !account.password) {
      console.log(`BLOCKED ${account.id} :: missing credentials`);
      continue;
    }
    const client = createClient(url, key, { auth: { persistSession: false } });
    const { data: auth, error } = await client.auth.signInWithPassword({
      email: account.email,
      password: account.password,
    });
    if (error || !auth.user) {
      console.log(`FAIL ${account.id}:signin :: ${error ? error.message : 'no user'}`);
      continue;
    }
    console.log(`PASS ${account.id}:signin`);

    const { data: current, error: readError } = await client
      .from('profiles')
      .select('id,display_name,first_name,last_name')
      .eq('id', auth.user.id)
      .single();
    if (readError) {
      console.log(`FAIL ${account.id}:read :: ${readError.message}`);
      await client.auth.signOut();
      continue;
    }

    if (!snapshot[account.id]) {
      snapshot[account.id] = {
        id: current.id,
        display_name: current.display_name,
        first_name: current.first_name,
        last_name: current.last_name,
      };
    }

    const previous = snapshot[account.id];
    const patch = RESTORE
      ? { first_name: previous.first_name, last_name: previous.last_name, display_name: previous.display_name }
      : {
          first_name: account.first,
          last_name: account.last,
          display_name: current.display_name || `${account.first} ${account.last}`,
        };

    const { error: updateError } = await client
      .from('profiles')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', auth.user.id);
    console.log(
      updateError
        ? `FAIL ${account.id}:${RESTORE ? 'restore' : 'prepare'} :: ${updateError.message}`
        : `PASS ${account.id}:${RESTORE ? 'restore' : 'prepare'} :: ${patch.first_name} ${patch.last_name}`,
    );
    await client.auth.signOut();
  }

  fs.writeFileSync(snapshotFile, JSON.stringify(snapshot, null, 2));
  console.log(`Snapshot: ${RESTORE ? 'restored' : 'saved'} (${Object.keys(snapshot).length} accounts)`);
}

void main().catch((error) => {
  console.log(`FAIL qa-fixture:crash :: ${String(error && error.message ? error.message : error)}`);
  process.exitCode = 1;
});
