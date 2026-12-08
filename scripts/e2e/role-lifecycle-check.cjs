/* Live, self-restoring role lifecycle check (hosted QA admin + QA student accounts).
 * Promotes the QA student to instructor, verifies the backend role, then revokes it.
 * Credentials come from local env files and are never printed.
 * This is a real hosted-backend check, not a fixture.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');

const ROOT = path.resolve(__dirname, '..', '..');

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
const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const adminEmail = env.BEUN_QA_ADMIN_EMAIL;
const adminPassword = env.BEUN_QA_ADMIN_PASSWORD;
const studentEmail = env.BEUN_QA_STUDENT_EMAIL;

const results = [];
const record = (id, status, detail = '') => {
  results.push({ id, status, detail });
  console.log(`${status} ${id}${detail ? ` :: ${detail}` : ''}`);
};

async function main() {
  if (!url || !key || !adminEmail || !adminPassword || !studentEmail) {
    record('role-lifecycle', 'BLOCKED_EXTERNAL', 'missing QA configuration');
    return;
  }
  const client = createClient(url, key, { auth: { persistSession: false } });
  const { error: signInError } = await client.auth.signInWithPassword({
    email: adminEmail,
    password: adminPassword,
  });
  if (signInError) {
    record('role-lifecycle:admin-signin', 'FAIL', signInError.message);
    return;
  }
  record('role-lifecycle:admin-signin', 'PASS');

  const findUser = async () => {
    const { data, error } = await client.rpc('admin_list_users', {
      p_search: studentEmail,
      p_role: null,
      p_status: null,
      p_limit: 10,
      p_offset: 0,
    });
    if (error) return { error };
    const rows = Array.isArray(data) ? data : [];
    return { row: rows.find((entry) => String(entry.email || '').toLowerCase() === studentEmail.toLowerCase()) };
  };

  const before = await findUser();
  if (before.error || !before.row) {
    record('role-lifecycle:find-student', 'FAIL', (before.error && before.error.message) || 'student not found');
    return;
  }
  record('role-lifecycle:find-student', 'PASS', `role=${before.row.role}`);
  if (before.row.role !== 'user') {
    record('role-lifecycle:promote', 'BLOCKED_EXTERNAL', `student is already ${before.row.role}; left untouched`);
    await client.auth.signOut();
    return;
  }

  const { data: promoteData, error: promoteError } = await client.rpc('admin_promote_instructor', {
    p_email: studentEmail,
  });
  record(
    'role-lifecycle:promote',
    !promoteError && promoteData === 'promoted' ? 'PASS' : 'FAIL',
    promoteError ? promoteError.message : String(promoteData),
  );
  if (promoteError || promoteData !== 'promoted') {
    await client.auth.signOut();
    return;
  }

  const after = await findUser();
  record(
    'role-lifecycle:role-visible',
    after.row && after.row.role === 'instructor' ? 'PASS' : 'FAIL',
    after.row ? `role=${after.row.role}` : 'missing',
  );

  const { data: revokeData, error: revokeError } = await client.rpc('admin_revoke_instructor', {
    p_profile_id: before.row.id,
  });
  record(
    'role-lifecycle:revoke',
    !revokeError && revokeData === 'revoked' ? 'PASS' : 'FAIL',
    revokeError ? revokeError.message : String(revokeData),
  );

  const restored = await findUser();
  record(
    'role-lifecycle:restored-user-role',
    restored.row && restored.row.role === 'user' ? 'PASS' : 'FAIL',
    restored.row ? `role=${restored.row.role}` : 'missing',
  );
  await client.auth.signOut();
}

void main().then(() => {
  fs.mkdirSync(path.join(ROOT, 'artifacts', 'verification', 'role-lifecycle'), { recursive: true });
  fs.writeFileSync(
    path.join(ROOT, 'artifacts', 'verification', 'role-lifecycle', 'role-lifecycle.json'),
    JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2),
  );
  const failed = results.filter((entry) => entry.status === 'FAIL');
  process.exitCode = failed.length ? 1 : 0;
}).catch((error) => {
  console.error('FAIL role-lifecycle:crash ::', String(error && error.message ? error.message : error));
  process.exitCode = 1;
});
