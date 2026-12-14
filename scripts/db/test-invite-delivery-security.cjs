// A04 independent security/concurrency harness for 0061_invite_delivery_reconciliation.sql.
// Written by the QA role, NOT by the migration author. It replays the same real chain as
// scripts/db/test-invite-delivery-lifecycle.cjs (fixtures -> shared web baseline -> 0012-0035 ->
// delivery batch 0037-0061) and then attacks public.admin_reconcile_instructor_invitation_delivery
// across 11 audit dimensions. Read-only against the repository; every claim here is a real SQL call.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '../..');
const migrationDir = path.join(root, 'supabase', 'migrations');
const sharedDir = process.env.BEUN_SHARED_MIGRATIONS || path.resolve(root, '../BEUN Academy Web/supabase/migrations');
const sharedFiles = fs.readdirSync(sharedDir).filter((n) => /^\d{12}_.*\.sql$/.test(n)).sort();
const baseFiles = fs.readdirSync(migrationDir).filter((n) => /^00(?:1[2-9]|2\d|3[0-5])_.*\.sql$/.test(n)).sort();
const deliveryFiles = fs.readdirSync(migrationDir)
  .filter((n) => /^00(?:3[7-9]|4[0-9]|5[0-9]|6[0-9])_.*\.sql$/.test(n)).sort();
const fixtureFile = path.join(root, 'supabase', 'tests', 'role-and-content-fixtures.sql');

const admin = '00000000-0000-4000-8000-000000000001';
const admin2 = '00000000-0000-4000-8000-000000000002';
const outsider = '00000000-0000-4000-8000-000000000004';
const suspended = '00000000-0000-4000-8000-000000000005';
const foreign = '11111111-1111-4111-8111-111111111111';

const results = [];
async function dimension(id, title, fn) {
  try {
    await fn();
    results.push({ id, ok: true, title });
    console.log('PASS D' + id + ' ' + title);
  } catch (error) {
    results.push({ id, ok: false, title, error });
    console.log('FAIL D' + id + ' ' + title + ' :: ' + (error && error.message ? error.message : error));
  }
}

async function one(tx, sql, args = []) {
  const r = await tx.query(sql, args);
  return r.rows[0];
}

async function withRole(db, id, callback, role = 'authenticated') {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE ' + role);
    await tx.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true)", [id, role]);
    return callback(tx);
  });
}

async function apply(db, files, dir = migrationDir) {
  for (const file of files) {
    try {
      await db.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch (error) {
      throw new Error(file + ' [' + error.code + '] ' + error.message, { cause: error });
    }
  }
}

async function boot() {
  const db = new PGlite();
  await db.exec(fs.readFileSync(fixtureFile, 'utf8'));
  // The fixtures are a simplified auth.users stand-in; real Supabase auth.users carries is_sso_user
  // (NOT NULL DEFAULT false) and 0061's F4 email match filters on it. Mirror the production column.
  await db.exec('ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS is_sso_user boolean NOT NULL DEFAULT false;');
  await apply(db, sharedFiles, sharedDir);
  const bootstrapSql = fs.readFileSync(path.join(migrationDir, '0004_rls_grants_views_and_triggers.sql'), 'utf8');
  for (const name of ['is_content_manager', 'is_course_published', 'guard_profile_role']) {
    const body = bootstrapSql.split('CREATE OR REPLACE FUNCTION public.' + name + '(')[1].split('$$;')[0];
    await db.exec('CREATE OR REPLACE FUNCTION public.' + name + '(' + body + '$$;');
  }
  await db.exec('CREATE TRIGGER trg_profiles_guard_role BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();');
  await db.exec(`
    INSERT INTO public.categories(id,slug,name) VALUES ('existing','existing','Existing catalogue');
    INSERT INTO public.courses(id,slug,category_id,title,published)
    SELECT id,id,'existing','Existing course',true
    FROM unnest(ARRAY['course-beun-cybersec-101','course-beun-linux-101','course-beun-network-101']) AS courses(id);
  `);
  for (const [prefix, table] of [['0001', 'user_preferences'], ['0002', 'user_levels']]) {
    const file = fs.readdirSync(migrationDir).find((n) => n.startsWith(prefix + '_'));
    const sql = fs.readFileSync(path.join(migrationDir, file), 'utf8');
    const decl = 'CREATE TABLE IF NOT EXISTS public.' + table + ' (';
    await db.exec(decl + sql.split(decl)[1].split(';')[0] + ';');
  }
  await apply(db, baseFiles);
  await db.query(
    'insert into auth.users(id,email,email_confirmed_at,encrypted_password) select id, email, now(), $3 from unnest($1::uuid[], $2::text[]) as u(id,email)',
    [[admin, admin2, outsider], ['admin@example.test', 'admin2@example.test', 'outsider@example.test'], 'fixture'],
  );
  await db.exec('ALTER TABLE public.profiles DISABLE TRIGGER USER');
  await db.query("update public.profiles set role = 'admin' where id in ($1, $2)", [admin, admin2]);
  await db.exec('ALTER TABLE public.profiles ENABLE TRIGGER USER');
  await apply(db, deliveryFiles);
  return db;
}

async function main() {
  const db = await boot();
  try {
    const create = (email, actor = admin) => withRole(db, actor, async (tx) =>
      (await one(tx, 'select (public.admin_create_instructor_invitation($1,$2,$3)).id as id', [email, 'First', 'Last'])).id);
    const begin = (id, actor = admin) => withRole(db, actor, async (tx) =>
      one(tx, 'select public.admin_begin_instructor_invitation_delivery($1) as claim', [id]));
    const release = (id, did, actor = admin, role = 'service_role') => withRole(db, actor, async (tx) =>
      one(tx, 'select public.release_instructor_invitation_delivery($1,$2,$3) as out', [id, did, actor]), role);
    const recon = (id, actor = admin, role = 'authenticated') => withRole(db, actor, async (tx) =>
      one(tx, 'select public.admin_reconcile_instructor_invitation_delivery($1) as out', [id]), role);
    const state = (id) => one(db,
      'select status, delivery_id, auth_user_id, delivery_attempts, delivery_requested_at, last_sent_at from public.instructor_invitations where id = $1', [id]);
    const audits = (id) => one(db,
      "select count(*)::int as n from public.audit_events where action = 'instructor.invitation_delivery_reconciled' and entity_id = $1", [id]);
    const age = (id, seconds) => db.query(
      'update public.instructor_invitations set delivery_requested_at = now() - make_interval(secs => $2) where id = $1', [id, seconds]);
    const resetWindow = () => db.query(
      "update public.audit_events set created_at = created_at - interval '2 hours' where action = 'instructor.invitation_delivery_requested'");
    const expectErr = async (fn, code, label) => {
      let caught = null;
      try { await fn(); } catch (error) { caught = error; }
      assert.ok(caught, label + ': expected a rejection, got none');
      assert.equal(caught.code, code, label + ': expected ' + code + ', got ' + caught.code + ' ' + caught.message);
      return caught;
    };
    const invite = async (email) => {
      await resetWindow();
      const id = await create(email);
      const claim = (await begin(id)).claim;
      assert.ok(typeof claim.deliveryId === 'string', 'setup claim failed for ' + email + ': ' + JSON.stringify(claim));
      return { id, claim };
    };

    // ---------------------------------------------------------------- D1 unauthorized access
    await dimension('1 unauthorized RPC access', 'anon / non-admin / service_role all rejected, admin allowed', async () => {
      const { id } = await invite('D1@example.test');
      await age(id, 600);
      const anonErr = await expectErr(() => recon(id, outsider, 'anon'), '42501', 'anon');
      assert.match(anonErr.message, /permission denied for function/, 'anon must be rejected by the GRANT, not only by is_admin: ' + anonErr.message);
      const svcErr = await expectErr(() => recon(id, admin, 'service_role'), '42501', 'service_role');
      assert.match(svcErr.message, /permission denied for function/, 'service_role must have no EXECUTE: ' + svcErr.message);
      const naiveErr = await expectErr(() => recon(id, outsider), '42501', 'authenticated non-admin');
      assert.match(naiveErr.message, /admin_required/, 'non-admin must hit the is_admin guard: ' + naiveErr.message);
      const noJwt = await expectErr(() => recon(id, ''), '42501', 'authenticated without subject claim');
      assert.match(noJwt.message, /admin_required/);
      assert.equal((await state(id)).delivery_id !== null, true, 'rejected calls must not lift the claim');
      assert.equal((await recon(id)).out.outcome, 'not_delivered', 'a real admin must reach the RPC');
      const privs = await one(db,
        "select has_function_privilege('anon',fn,'execute') as anon,"
        + " has_function_privilege('authenticated',fn,'execute') as authed,"
        + " has_function_privilege('service_role',fn,'execute') as svc"
        + " from (select 'public.admin_reconcile_instructor_invitation_delivery(uuid)'::regprocedure as fn) s");
      assert.deepEqual(privs, { anon: false, authed: true, svc: false }, 'EXECUTE surface: ' + JSON.stringify(privs));
    });

    // ---------------------------------------------------------------- D2 ownership / blast radius
    await dimension('2 invitation ownership', 'admin2 reconciles admin1 invite (by design) and nothing else moves', async () => {
      const target = await invite('D2-target@example.test');
      const bystander = await invite('D2-bystander@example.test');
      const snapInvites = () => one(db,
        "select coalesce(md5(string_agg(id::text || coalesce(delivery_id::text,'~') || coalesce(auth_user_id::text,'~') || status"
        + " || coalesce(extract(epoch from delivery_requested_at)::text,'~') || coalesce(extract(epoch from last_sent_at)::text,'~'), ',' order by id)),'-') as sig,"
        + " count(*)::int as n from public.instructor_invitations where id <> $1", [target.id]);
      const snapAuth = () => one(db,
        "select count(*)::int as n, coalesce(md5(string_agg(id::text || coalesce(email,'~') || coalesce(invited_at::text,'~')"
        + " || coalesce(email_confirmed_at::text,'~'), ',' order by id)),'-') as sig from auth.users");
      const snapProfiles = () => one(db,
        "select count(*)::int as n, coalesce(md5(string_agg(id::text || role || account_status"
        + " || coalesce(extract(epoch from updated_at)::text,'~'), ',' order by id)),'-') as sig from public.profiles");
      const invitesBefore = await snapInvites();
      const authBefore = await snapAuth();
      const profileBefore = await snapProfiles();
      await age(target.id, 600);
      const out = (await recon(target.id, admin2)).out;
      assert.equal(out.outcome, 'not_delivered', 'a second admin must be able to reconcile (single global admin pool): ' + JSON.stringify(out));
      const actor = await one(db,
        "select actor_id from public.audit_events where action = 'instructor.invitation_delivery_reconciled' and entity_id = $1", [target.id]);
      assert.equal(actor.actor_id, admin2, 'the audit row must name the admin who actually called it');
      assert.deepEqual(await snapInvites(), invitesBefore, 'no other invitation row may change (blast radius is one row)');
      assert.deepEqual(await snapAuth(), authBefore, 'reconcile must never write auth.users');
      assert.deepEqual(await snapProfiles(), profileBefore, 'reconcile must never write profiles');
      assert.equal((await state(bystander.id)).delivery_id !== null, true, 'an unrelated pending claim must survive untouched');
      await expectErr(() => recon(target.id, outsider), '42501', 'non-admin reconcile after resolution');
    });

    // ---------------------------------------------------------------- D3 role validation
    await dimension('3 role validation via is_admin()', 'instructor / suspended admin / reactivated admin behave live', async () => {
      const { id } = await invite('D3@example.test');
      await age(id, 600);
      // Both principals go through the auth bootstrap so their profiles are real rows.
      await db.query(
        "insert into auth.users(id,email,email_confirmed_at,encrypted_password) values ($1,'instructor@example.test',now(),'fixture'), ($2,'suspended@example.test',now(),'fixture')",
        ['44444444-4444-4444-8444-444444444444', suspended]);
      await db.exec('ALTER TABLE public.profiles DISABLE TRIGGER USER');
      await db.query("update public.profiles set role = 'instructor' where id = $1", ['44444444-4444-4444-8444-444444444444']);
      await db.query("update public.profiles set role = 'admin', account_status = 'suspended' where id = $1", [suspended]);
      await db.exec('ALTER TABLE public.profiles ENABLE TRIGGER USER');
      const probe = await withRole(db, suspended, async (tx) =>
        one(tx, "select public.is_admin() as is_admin, public.is_admin_uuid($1) as by_uuid", [suspended]));
      assert.deepEqual(probe, { is_admin: false, by_uuid: false },
        'both admin helpers must deny a suspended admin (RPC guard and RLS policy agree): ' + JSON.stringify(probe));
      await expectErr(() => recon(id, '44444444-4444-4444-8444-444444444444'), '42501', 'instructor role');
      await expectErr(() => recon(id, suspended), '42501', 'suspended admin must be rejected by account_status');
      assert.equal((await state(id)).delivery_id !== null, true, 'a rejected reconcile leaves the claim locked');
      await db.exec('ALTER TABLE public.profiles DISABLE TRIGGER USER');
      await db.query("update public.profiles set account_status = 'active' where id = $1", [suspended]);
      await db.exec('ALTER TABLE public.profiles ENABLE TRIGGER USER');
      assert.equal((await recon(id, suspended)).out.outcome, 'not_delivered', 'reactivation must take effect on the next call (live check, not token state)');
    });

    // ---------------------------------------------------------------- D4 concurrency
    await dimension('4 concurrency: advisory lock scope + row lock', 'same key for begin/release/reconcile, held for the transaction, serialized outcomes', async () => {
      const srcs = await db.query(
        "select p.proname, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace"
        + " where n.nspname = 'public' and p.proname in ('admin_begin_instructor_invitation_delivery','release_instructor_invitation_delivery','admin_reconcile_instructor_invitation_delivery')");
      assert.equal(srcs.rows.length, 3, 'all three claim-lifecycle routines must exist');
      for (const row of srcs.rows) {
        const norm = row.def.replace(/\s+/g, ' ').toLowerCase();
        assert.ok(norm.includes("perform pg_advisory_xact_lock(hashtextextended('instructor.delivery', 0))"),
          row.proname + ' must take the shared instructor.delivery advisory xact lock');
        assert.ok(norm.includes('for update'), row.proname + ' must lock the invitation row with FOR UPDATE');
      }
      const { id } = await invite('D4@example.test');
      await age(id, 600);
      const held = await withRole(db, admin, async (tx) => {
        await one(tx, 'select public.admin_reconcile_instructor_invitation_delivery($1) as out', [id]);
        return one(tx,
          'select count(*)::int as mine from pg_locks, (select hashtextextended($1,0) as k) s'
          + " where locktype = 'advisory' and classid::bigint = ((s.k >> 32) & 4294967295::bigint) and objid::bigint = (s.k & 4294967295::bigint)",
          ['instructor.delivery']);
      });
      assert.equal(held.mine, 1, 'reconcile must actually hold the instructor.delivery advisory lock inside its transaction');
      const after = await one(db, "select count(*)::int as n from pg_locks where locktype = 'advisory'");
      assert.equal(after.n, 0, 'the xact lock must be released at commit (no session-scoped leak)');
      // Serialized second mover sees the first mover's state: no lost update, no double release.
      assert.equal((await recon(id)).out.outcome, 'nothing_to_reconcile', 'a concurrent-ordered second reconcile must be inert');
      assert.equal((await state(id)).delivery_id, null);
    });

    // ---------------------------------------------------------------- D5 duplicate invitation
    await dimension('5 duplicate invitation risk', 'delivered links auth_user_id, keeps pending, and closes every second-send path', async () => {
      const { id, claim } = await invite('D5@example.test');
      await age(id, 600);
      const landed = '55555555-5555-5555-8555-555555555555';
      const authBefore = await one(db, 'select count(*)::int as n from auth.users');
      await db.query("insert into auth.users(id,email,invited_at) values ($1,'d5@example.test',now())", [landed]);
      const out = (await recon(id)).out;
      assert.equal(out.outcome, 'delivered');
      assert.equal(out.authUserId, landed);
      const row = await state(id);
      assert.equal(row.auth_user_id, landed, 'delivered must link the provider identity');
      assert.equal(row.status, 'pending', 'delivered must NOT advance the lifecycle (acceptance stays with the invitee)');
      assert.equal(row.delivery_id, null, 'delivered must clear the claim');
      assert.notEqual(row.last_sent_at, null, 'delivered must record the send it just proved');
      assert.equal((await one(db, 'select count(*)::int as n from auth.users')).n, authBefore.n + 1,
        'reconcile itself must not create any auth user');
      assert.equal((await begin(id)).claim.error, 'invitation_already_delivered', 'no second provider send after reconcile');
      assert.equal((await release(id, claim.deliveryId)).out.reason, 'claim_mismatch', 'no late release can reopen it');
      await expectErr(() => create('D5@example.test'), '23505', 'a second pending invitation for the same address');
      const replayFinish = await withRole(db, '', async (tx) =>
        one(tx, 'select public.finish_instructor_invitation_delivery($1,$2,$3,$4) as ok', [id, claim.deliveryId, landed, admin]), 'service_role');
      assert.equal(replayFinish.ok, false, 'a late finish cannot re-link after reconcile');
      const idx = await one(db,
        "select string_agg(indexdef, ' ; ') as defs from pg_indexes where tablename = 'instructor_invitations'"
        + " and indexname in ('ux_instructor_invitations_pending_email','ux_instructor_invitations_pending_auth_user')");
      assert.match(idx.defs, /ux_instructor_invitations_pending_email|lower\(email\).*pending/, 'pending-email uniqueness must still be enforced: ' + idx.defs);
      assert.match(idx.defs, /auth_user_id.*pending/, 'one linked identity per pending invitation must still be enforced: ' + idx.defs);
    });

    // ---------------------------------------------------------------- D6 replay
    await dimension('6 replay idempotence', 'every resolved outcome replays as nothing_to_reconcile with a single audit row', async () => {
      const absent = await invite('D6-absent@example.test');
      await age(absent.id, 600);
      assert.equal((await recon(absent.id)).out.outcome, 'not_delivered');
      assert.equal((await recon(absent.id)).out.outcome, 'nothing_to_reconcile');
      assert.equal((await audits(absent.id)).n, 1, 'not_delivered must audit exactly once');

      const landed = await invite('D6-landed@example.test');
      await age(landed.id, 600);
      await db.query("insert into auth.users(id,email,invited_at) values ($1,'d6-landed@example.test',now())", ['66666666-6666-4666-8666-666666666666']);
      assert.equal((await recon(landed.id)).out.outcome, 'delivered');
      assert.equal((await recon(landed.id)).out.outcome, 'nothing_to_reconcile');
      assert.equal((await audits(landed.id)).n, 1, 'delivered must audit exactly once');

      const pre = await invite('D6-pre@example.test');
      await age(pre.id, 600);
      await db.query("insert into auth.users(id,email,email_confirmed_at,encrypted_password) values ($1,'d6-pre@example.test',now(),'fixture')", ['77777777-7777-4777-8777-777777777777']);
      assert.equal((await recon(pre.id)).out.outcome, 'existing_account');
      assert.equal((await recon(pre.id)).out.outcome, 'nothing_to_reconcile');
      assert.equal((await audits(pre.id)).n, 1, 'existing_account must audit exactly once');
      assert.equal((await recon(foreign)).out.outcome, 'not_found', 'unknown ids must not audit anything');
      assert.equal((await audits(foreign)).n, 0);
    });

    // ---------------------------------------------------------------- D7 uncertain / too soon
    await dimension('7 uncertain outcome inside the lease', 'reconcile_too_soon preserves delivery_id and delivery_requested_at and audits nothing', async () => {
      const { id, claim } = await invite('D7@example.test');
      const before = await state(id);
      assert.equal((await recon(id)).out.outcome, 'reconcile_too_soon');
      assert.equal((await recon(id)).out.deliveryId, claim.deliveryId);
      const after = await state(id);
      assert.equal(after.delivery_id, before.delivery_id, 'the horizon must not alter the claim');
      assert.equal(String(after.delivery_requested_at), String(before.delivery_requested_at), 'the horizon must not alter the lease marker');
      assert.equal(after.auth_user_id, null);
      assert.equal((await audits(id)).n, 0, 'an inert horizon refusal must not audit');
      await age(id, 89);
      assert.equal((await recon(id)).out.outcome, 'reconcile_too_soon', '89s must still be inside the horizon');
      await age(id, 90);
      assert.notEqual((await recon(id)).out.outcome, 'reconcile_too_soon', 'the guard is a strict >, so exactly 90s resolves');

      // F1: a claim with delivery_id set but a NULL lease marker must be treated as still in flight,
      // not judged absent (the protective side of the horizon comparison must be the NULL).
      const orphan = await invite('D7-orphan@example.test');
      await db.query('update public.instructor_invitations set delivery_requested_at = null where id = $1', [orphan.id]);
      const orphanOut = (await recon(orphan.id)).out;
      assert.equal(orphanOut.outcome, 'reconcile_too_soon',
        'F1: a NULL delivery_requested_at with a live delivery_id must never fall through to the evidence lookup');
      assert.equal((await state(orphan.id)).delivery_id, orphan.claim.deliveryId, 'F1: the NULL-lease horizon must not clear the claim');
      assert.equal((await audits(orphan.id)).n, 0, 'F1: the inert horizon refusal must not audit');
    });

    // ---------------------------------------------------------------- D8 vs 0057 contract
    await dimension('8 claim/release contract vs 0057', 'reconcile and release agree on claim_mismatch / not_pending / not_found', async () => {
      const { id, claim } = await invite('D8@example.test');
      assert.equal((await release(id, foreign)).out.reason, 'claim_mismatch');
      assert.equal((await release(foreign, claim.deliveryId)).out.reason, 'not_found');
      await age(id, 600);
      assert.equal((await recon(id)).out.outcome, 'not_delivered');
      assert.equal((await release(id, claim.deliveryId)).out.reason, 'claim_mismatch', 'the consumed delivery id must never release a fresh state');
      await db.query("update public.instructor_invitations set status = 'revoked' where id = $1", [id]);
      assert.equal((await release(id, claim.deliveryId)).out.reason, 'not_pending');
      const settled = await invite('D8-settle@example.test');
      await db.query("update public.instructor_invitations set status = 'accepted' where id = $1", [settled.id]);
      await age(settled.id, 600);
      // F2: reconcile must refuse terminal invitations exactly like release_instructor_invitation_delivery
      // does (status <> 'pending' -> not_pending, no write, no audit) instead of resolving their claims.
      const settledBefore = await state(settled.id);
      assert.equal((await recon(settled.id)).out.outcome, 'not_pending',
        'F2: reconcile must never resolve a claim on an accepted/revoked invitation');
      const settledAfter = await state(settled.id);
      assert.equal(settledAfter.delivery_id, settledBefore.delivery_id, 'F2: a not_pending refusal must not clear the claim');
      assert.equal(settledAfter.auth_user_id, settledBefore.auth_user_id, 'F2: a not_pending refusal must not link an identity');
      assert.equal((await audits(settled.id)).n, 0, 'F2: a not_pending refusal must not audit');
    });

    // ---------------------------------------------------------------- D9 retry ceiling
    await dimension('9 hourly retry ceiling', 'reconcile cannot mint a send past the ceiling and the ceiling guard is unwidened', async () => {
      await resetWindow();
      const locked = await invite('D9-locked@example.test');
      await age(locked.id, 600);
      const countCeil = () => one(db,
        "select count(*)::int as n from public.audit_events where action = 'instructor.invitation_delivery_requested' and created_at > now() - interval '1 hour'");
      let blocked = null;
      for (let i = 0; i < 8 && !blocked; i += 1) {
        const other = await create('D9-fill-' + i + '@example.test');
        const res = (await begin(other)).claim;
        if (res.error) { blocked = res.error; break; }
        await release(other, res.deliveryId);
      }
      assert.equal(blocked, 'invite_rate_limited', 'the ceiling must be reached: ' + blocked);
      const ceilingBefore = (await countCeil()).n;
      assert.ok(ceilingBefore >= 5, 'ceiling rows counted: ' + ceilingBefore);
      assert.equal((await recon(locked.id)).out.outcome, 'not_delivered', 'reconcile itself must still resolve the lock');
      assert.equal((await countCeil()).n, ceilingBefore, 'reconcile must not add to the delivery_requested ceiling counter');
      assert.equal((await begin(locked.id)).claim.error, 'invite_rate_limited', 'the ceiling must still bind the reconciled invitation');
      const guard = await one(db,
        "select pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace"
        + " where n.nspname = 'public' and p.proname = 'admin_begin_instructor_invitation_delivery'");
      const norm = guard.def.replace(/\s+/g, ' ');
      assert.ok(norm.includes("action = 'instructor.invitation_delivery_requested'"), 'ceiling still counts the documented action');
      assert.ok(norm.includes("interval '1 hour'"), 'ceiling window must still be 1 hour');
      assert.ok(norm.includes('>= 5'), 'ceiling must still be 5');
      assert.ok(norm.includes("interval '90 seconds'"), 'per-row lease must still be 90 seconds');
      const redefines = fs.readdirSync(migrationDir)
        .filter((n) => /^00(?:5[9]|6\d)_.*\.sql$/.test(n))
        .filter((n) => /admin_begin_instructor_invitation_delivery/i.test(fs.readFileSync(path.join(migrationDir, n), 'utf8')));
      assert.deepEqual(redefines, [], 'no migration after 0058 may redefine the ceiling routine');
    });

    // ---------------------------------------------------------------- D10 terminal recovery
    await dimension('10 permanent-lock recovery', 'every reachable claim state reaches a terminal outcome; no dead end found', async () => {
      const a = await invite('D10-a@example.test');
      await age(a.id, 600);
      assert.equal((await recon(a.id)).out.outcome, 'not_delivered');
      await resetWindow();
      assert.equal(typeof (await begin(a.id)).claim.deliveryId, 'string', 'not_delivered -> retryable');

      const b = await invite('D10-b@example.test');
      await age(b.id, 600);
      await db.query("insert into auth.users(id,email,invited_at) values ($1,'d10-b@example.test',now())", ['88888888-8888-4888-8888-888888888888']);
      assert.equal((await recon(b.id)).out.outcome, 'delivered');
      assert.equal((await begin(b.id)).claim.error, 'invitation_already_delivered', 'delivered -> terminal, no identity theft');

      const c = await invite('D10-c@example.test');
      await age(c.id, 600);
      await db.query("insert into auth.users(id,email,email_confirmed_at,encrypted_password) values ($1,'d10-c@example.test',now(),'fixture')", ['99999999-9999-4999-8999-999999999999']);
      assert.equal((await recon(c.id)).out.outcome, 'existing_account');
      assert.equal((await state(c.id)).auth_user_id, null, 'the promotion path must not attach someone else identity');
      assert.equal((await begin(c.id)).claim.error, 'existing_account_use_promotion', 'promotion stays the only way forward');
      assert.equal((await state(c.id)).delivery_id, null, 'and the claim is still lifted');

      const d = await invite('D10-d@example.test');
      assert.notEqual((await recon(d.id)).out.outcome, 'not_delivered', 'fresh claim is refused first');
      await age(d.id, 600);
      assert.equal((await recon(d.id)).out.outcome, 'not_delivered', 'waiting past the horizon is always sufficient to resolve');
      const e = await invite('D10-e@example.test');
      assert.equal(await withRole(db, admin, async (tx) =>
        (await one(tx, 'select public.admin_cancel_instructor_invitation($1) as ok', [e.id])).ok), true,
        'cancel must clear a live claim as the operator escape hatch');      assert.equal((await state(e.id)).delivery_id, null);

      // F3: an auth.users row whose invited_at predates the claim cannot be the evidence of THIS send.
      const f = await invite('D10-f@example.test');
      await age(f.id, 600);
      await db.query("insert into auth.users(id,email,invited_at) values ($1,'d10-f@example.test',now() - interval '30 days')", ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']);
      const stale = (await recon(f.id)).out;
      assert.equal(stale.outcome, 'existing_account',
        'F3: an invited_at older than delivery_requested_at predates this claim, so the identity must not be linked as delivered');
      assert.equal((await state(f.id)).auth_user_id, null, 'F3: a predating invited_at row must never be attached to the invitation');
      assert.equal((await state(f.id)).delivery_id, null, 'F3: the stale claim must still be cleared via the promotion path');
    });

    // ---------------------------------------------------------------- D11 hygiene
    await dimension('11 RLS + grant hygiene', 'definer/pin/acl/comment/static-SQL/audit-detail all conform', async () => {
      const cat = await one(db,
        "select p.oid, p.prosecdef, p.provolatile, p.proconfig, pg_get_userbyid(p.proowner) as owner,"
        + " p.proacl::text as acl, obj_description(p.oid,'pg_proc') as comment, p.prosrc as body,"
        + " pg_get_functiondef(p.oid) as def"
        + " from pg_proc p join pg_namespace n on n.oid = p.pronamespace"
        + " where n.nspname = 'public' and p.proname = 'admin_reconcile_instructor_invitation_delivery'");
      assert.equal(cat.prosecdef, true, 'must be SECURITY DEFINER');
      assert.ok((cat.proconfig || []).some((c) => c.toLowerCase().startsWith('search_path=pg_catalog')),
        'search_path must be pinned to pg_catalog only: ' + JSON.stringify(cat.proconfig));
      assert.equal(cat.provolatile, 'v', 'a writing function must not be marked STABLE');
      assert.match(cat.acl, /authenticated=X/, 'authenticated EXECUTE must be granted: ' + cat.acl);
      assert.ok(!/[{,]=X\//.test(cat.acl), 'no PUBLIC EXECUTE entry allowed: ' + cat.acl);
      assert.ok(!/anon=/.test(cat.acl), 'anon must hold no EXECUTE: ' + cat.acl);
      assert.ok(!/service_role=/.test(cat.acl), 'service_role must hold no EXECUTE: ' + cat.acl);
      assert.ok(typeof cat.comment === 'string' && cat.comment.length > 0, 'COMMENT ON FUNCTION must be present');
      const body = cat.body.replace(/\s+/g, ' ').toLowerCase();
      assert.ok(!/\bexecute\b|\bformat\(|query_to_xml|\bdynamic\b/.test(body), 'no dynamic SQL allowed in a definer routine');
      for (const ref of ['public.instructor_invitations', 'public.audit_events', 'auth.users', 'public.is_admin()', 'auth.uid()']) {
        assert.ok(body.includes(ref.toLowerCase()), 'every object reference must be schema-qualified: ' + ref);
      }
      const rls = await one(db,
        "select c.relrowsecurity as rls, (select count(*)::int from pg_policies where tablename = 'instructor_invitations') as policies"
        + ' from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relname = $2', ['public', 'instructor_invitations']);
      assert.equal(rls.rls, true, 'instructor_invitations must stay RLS-enabled');
      assert.ok(rls.policies >= 1, 'the admin RLS policy must still exist');
      const direct = await one(db,
        "select has_table_privilege('authenticated','public.instructor_invitations','update') as upd");
      assert.equal(direct.upd, false, 'the client must not gain a direct UPDATE path while the RPC exists');
      const detail = await one(db,
        "select count(*)::int as total, count(*) filter (where jsonb_typeof(detail) = 'object' and detail ? 'outcome')::int as with_outcome"
        + " from public.audit_events where action = 'instructor.invitation_delivery_reconciled'");
      assert.ok(detail.total > 0, 'reconcile must audit');
      assert.equal(detail.total, detail.with_outcome, 'every reconcile audit row must carry a jsonb outcome detail');
      const outcomes = (await one(db,
        "select string_agg(distinct detail->>'outcome', ',' order by detail->>'outcome') as o from public.audit_events"
        + " where action = 'instructor.invitation_delivery_reconciled'")).o;
      assert.equal(outcomes, 'delivered,existing_account,not_delivered', 'only state-changing outcomes audit: ' + outcomes);
    });

    // ------------------------------------------------------------- extra: edge-function contract
    await dimension('12 edge plan mapping (planAfterReconciliation)', 'each DB outcome maps to one safe HTTP behaviour', async () => {
      const mod = path.join(root, 'supabase', 'functions', 'admin-invite-instructor', 'validation.ts');
      const src = fs.readFileSync(mod, 'utf8');
      const plan = src.split('export function planAfterReconciliation')[1];
      for (const outcome of ['not_delivered', 'existing_account', 'delivered']) {
        assert.ok(plan.includes("'" + outcome + "'"), 'plan must name ' + outcome);
      }
      assert.ok(!plan.includes('reconcile_too_soon'), 'reconcile_too_soon must fall through to keep_locked (fail closed)');
      assert.ok(plan.includes('return \'keep_locked\'') || plan.includes("return 'keep_locked'"), 'default branch must keep the claim locked');
      const idx = fs.readFileSync(path.join(root, 'supabase', 'functions', 'admin-invite-instructor', 'index.ts'), 'utf8');
      const keepLine = idx.split('\n').find((line) => line.includes("'keep_locked'"));
      assert.ok(keepLine && keepLine.includes("error: 'invite_delivery_unconfirmed'") && keepLine.includes('409'),
        'keep_locked must answer 409 invite_delivery_unconfirmed, got: ' + keepLine);
      const deliveredLine = idx.split('\n').find((line) => line.includes("'report_delivered'"));
      assert.ok(deliveredLine && deliveredLine.includes("error: 'invitation_already_delivered'") && deliveredLine.includes('409'),
        'report_delivered must answer 409 invitation_already_delivered, got: ' + deliveredLine);
      assert.ok(idx.includes("action === 'retry_claim'") || idx.includes('attempt = await claimDelivery()'),
        'a proven-absent send must re-claim through begin, never call the provider directly');
      assert.ok(!/reconcile.*inviteUserByEmail/i.test(idx.replace(/\s+/g, ' ')),
        'the reconcile branch must never call the provider itself');
    });

    // ------------------------------------------------------------- extra: email-match determinism (F4)
    await dimension('13 email-match determinism (F4)', 'is_sso_user filter + single-row LIMIT keep the evidence lookup deterministic', async () => {
      // The fixture keeps email UNIQUE, so two rows cannot share one address here. Hosted auth.users
      // enforces uniqueness only partially (WHERE is_sso_user = false), so an SSO row CAN share the
      // invited address. F4's real risk vector is the un-filtered SELECT matching an SSO account (or,
      // if the schema ever drifts, >1 row -> "more than one row" error). We exercise the filter with a
      // single SSO row: it must NOT be treated as the invite-created identity.
      const { id } = await invite('D13@example.test');
      await age(id, 600);
      await db.query("insert into auth.users(id,email,invited_at,is_sso_user) values ($1,'d13@example.test',now(),true)",
        ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']);
      const out = (await recon(id)).out;
      assert.equal(out.outcome, 'not_delivered',
        'F4: the invite created no non-SSO row, so an SSO account on the same address must not be linked as delivered');
      assert.equal((await state(id)).auth_user_id, null, 'F4: an SSO row must never be attached as the delivered identity');
      // The genuine invite-created (non-SSO) row is the authoritative evidence the lookup must accept.
      const { id: id2 } = await invite('D13b@example.test');
      await age(id2, 600);
      await db.query("insert into auth.users(id,email,invited_at,is_sso_user) values ($1,'d13b@example.test',now(),false)",
        ['cccccccc-cccc-4ccc-8ccc-cccccccccccc']);
      assert.equal((await recon(id2)).out.outcome, 'delivered', 'F4: the newest non-SSO row is authoritative evidence');
      assert.equal((await state(id2)).auth_user_id, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'F4: delivered links the non-SSO identity');
      // A pre-existing, un-invited account (is_sso_user false, invited_at NULL) stays the promotion path.
      const { id: id3 } = await invite('D13c@example.test');
      await age(id3, 600);
      await db.query("insert into auth.users(id,email,email_confirmed_at,encrypted_password,is_sso_user) values ($1,'d13c@example.test',now(),'fixture',false)",
        ['dddddddd-dddd-4ddd-8ddd-dddddddddddd']);
      assert.equal((await recon(id3)).out.outcome, 'existing_account', 'F4: an invited_at-NULL non-SSO row is an existing account');
      assert.equal((await state(id3)).auth_user_id, null, 'F4: existing_account must not link an identity');
    });

    const failed = results.filter((r) => !r.ok);
    console.log('---- A04 0061 security harness: ' + (results.length - failed.length) + '/' + results.length + ' dimensions PASS');
    if (failed.length) {
      for (const f of failed) console.log('FAILED D' + f.id + ' :: ' + (f.error && f.error.stack ? f.error.stack.split('\n').slice(0, 4).join(' | ') : f.error));
      process.exitCode = 1;
    } else {
      console.log('invite-delivery-security: PASS');
    }
  } finally {
    await db.close();
  }
}

main().catch((error) => { console.error(error.stack); process.exitCode = 1; });
