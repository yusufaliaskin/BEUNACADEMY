// Replay harness for the instructor invitation delivery claim lifecycle (0037 + 0053 + 0057 + 0058 + 0061).
// Proves the database half of the Edge Function retry contract: a claim blocks a second send,
// a mismatched release cannot steal it, a released claim becomes retryable again, and a claim left
// by an uncertain provider outcome is reconciled from authoritative auth.users evidence.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '../..');
const migrationDir = path.join(root, 'supabase', 'migrations');
const sharedDir = process.env.BEUN_SHARED_MIGRATIONS || path.resolve(root, '../BEUN Academy Web/supabase/migrations');
const sharedFiles = fs.readdirSync(sharedDir).filter((name) => /^\d{12}_.*\.sql$/.test(name)).sort();
const baseFiles = fs.readdirSync(migrationDir).filter((name) => /^00(?:1[2-9]|2\d|3[0-5])_.*\.sql$/.test(name)).sort();
// 0053 fails closed unless every routine from the 0037-0052 batch exists, so the whole
// post-0036 set is replayed in order; that is also the order the rollout manifest applies.
const deliveryFiles = fs.readdirSync(migrationDir)
  .filter((name) => /^00(?:3[7-9]|4[0-9]|5[0-9]|6[0-9])_.*\.sql$/.test(name)).sort();
const fixtureFile = path.join(root, 'supabase', 'tests', 'role-and-content-fixtures.sql');
const admin = '00000000-0000-4000-8000-000000000001';
const outsider = '00000000-0000-4000-8000-000000000004';
const invitee = '00000000-0000-4000-8000-000000000006';
const foreign = '11111111-1111-4111-8111-111111111111';

async function one(tx, sql, args = []) {
  const result = await tx.query(sql, args);
  return result.rows[0];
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

async function main() {
  const db = new PGlite();
  try {
    await db.exec(fs.readFileSync(fixtureFile, 'utf8'));
    // Fixtures are a simplified auth.users; real Supabase carries is_sso_user (NOT NULL DEFAULT false)
    // and 0061 F4 filters the email match on it. Mirror the production column so reconcile can execute.
    await db.exec('ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS is_sso_user boolean NOT NULL DEFAULT false;');
    await apply(db, sharedFiles, sharedDir);
    const bootstrapSql = fs.readFileSync(path.join(migrationDir, '0004_rls_grants_views_and_triggers.sql'), 'utf8');
    for (const name of ['is_content_manager', 'is_course_published', 'guard_profile_role']) {
      const functionSql = bootstrapSql.split('CREATE OR REPLACE FUNCTION public.' + name + '(')[1].split('$$;')[0];
      await db.exec('CREATE OR REPLACE FUNCTION public.' + name + '(' + functionSql + '$$;');
    }
    await db.exec(`
      CREATE TRIGGER trg_profiles_guard_role BEFORE INSERT OR UPDATE ON public.profiles
        FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();
    `);
    await db.exec(`
      INSERT INTO public.categories(id,slug,name) VALUES ('existing','existing','Existing catalogue');
      INSERT INTO public.courses(id,slug,category_id,title,published)
      SELECT id,id,'existing','Existing course',true
      FROM unnest(ARRAY['course-beun-cybersec-101','course-beun-linux-101','course-beun-network-101']) AS courses(id);
    `);
    for (const [prefix, table] of [['0001', 'user_preferences'], ['0002', 'user_levels']]) {
      const file = fs.readdirSync(migrationDir).find((name) => name.startsWith(prefix + '_'));
      const sql = fs.readFileSync(path.join(migrationDir, file), 'utf8');
      const declaration = 'CREATE TABLE IF NOT EXISTS public.' + table + ' (';
      await db.exec(declaration + sql.split(declaration)[1].split(';')[0] + ';');
    }
    await apply(db, baseFiles);
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at,encrypted_password) select id, email, now(), 'fixture' from unnest($1::uuid[], $2::text[]) as u(id,email)",
      [[admin, outsider], ['admin@example.test', 'outsider@example.test']],
    );
    await db.exec('ALTER TABLE public.profiles DISABLE TRIGGER USER');
    await db.query("update public.profiles set role = 'admin' where id = $1", [admin]);
    await db.exec('ALTER TABLE public.profiles ENABLE TRIGGER USER');
    await apply(db, deliveryFiles);

    const create = (email) => withRole(db, admin, async (tx) =>
      (await one(tx, "select (public.admin_create_instructor_invitation($1,'First','Last')).id as id", [email])).id);
    const begin = (id) => withRole(db, admin, async (tx) =>
      one(tx, 'select public.admin_begin_instructor_invitation_delivery($1) as claim', [id]));
    // 0057 grants EXECUTE to service_role only, which is how the Edge Function calls it.
    const release = (id, deliveryId, actor = admin, role = 'service_role') =>
      withRole(db, actor, async (tx) =>
        one(tx, 'select public.release_instructor_invitation_delivery($1,$2,$3) as out', [id, deliveryId, actor]), role);
    const state = (id) => one(db,
      'select status, delivery_id, auth_user_id, delivery_attempts, delivery_requested_at from public.instructor_invitations where id = $1', [id]);

    const invitation = await create('CLAIM-ONCE@example.test');
    const first = (await begin(invitation)).claim;
    assert.ok(typeof first.deliveryId === 'string', 'begin must return a delivery claim');
    assert.equal(first.email, 'claim-once@example.test', 'begin must hand the normalized email to the provider');
    let row = await state(invitation);
    assert.equal(row.delivery_attempts, 1, 'a claim counts exactly one attempt');
    assert.equal(row.delivery_id, first.deliveryId);

    const second = (await begin(invitation)).claim;
    assert.equal(second.error, 'invite_delivery_unconfirmed', '0058 must refuse a second send while a claim is held');
    row = await state(invitation);
    assert.equal(row.delivery_id, first.deliveryId, 'a refused begin must not rotate the claim');
    assert.equal(row.delivery_attempts, 1, 'a refused begin must not burn an attempt');
    console.log('PASS one active claim per invitation, no duplicate send and no burned attempt');

    const stolen = (await release(invitation, foreign)).out;
    assert.equal(stolen.released, false);
    assert.equal(stolen.reason, 'claim_mismatch', 'an unknown delivery id cannot release the claim');
    assert.equal((await state(invitation)).delivery_id, first.deliveryId, 'the claim survives a mismatched release');
    await assert.rejects(() => withRole(db, outsider, async (tx) =>
      tx.query('select public.release_instructor_invitation_delivery($1,$2,$3)', [invitation, first.deliveryId, outsider])),
    (error) => error.code === '42501', 'release must not be callable by an authenticated client');
    assert.equal((await state(invitation)).delivery_id, first.deliveryId, 'a rejected release changes nothing');
    console.log('PASS release rejects a foreign delivery id and an unprivileged caller (42501)');

    const released = (await release(invitation, first.deliveryId)).out;
    assert.equal(released.reason, 'released');
    assert.equal(released.released, true);
    row = await state(invitation);
    assert.equal(row.delivery_id, null, 'release clears the claim');
    assert.equal(row.delivery_requested_at, null, 'release clears the delivery lease marker');
    assert.equal(row.status, 'pending', 'release must not change the invitation lifecycle');
    assert.equal(row.delivery_attempts, 1, 'release must preserve attempt history');
    assert.equal((await one(db, "select count(*)::int as n from public.audit_events where action = 'instructor.invitation_delivery_released'", [])).n, 1);

    // 0057 clears delivery_requested_at with the claim, so a released invitation is retryable
    // immediately. The bounded guard is the global audit window in 0058, not a per-row cooldown.
    const retried = (await begin(invitation)).claim;
    assert.ok(typeof retried.deliveryId === 'string', 'a released claim must be re-deliverable: ' + JSON.stringify(retried));
    assert.notEqual(retried.deliveryId, first.deliveryId, 'the retry must carry a fresh delivery id');
    assert.equal((await state(invitation)).delivery_attempts, 2, 'the retry is counted');
    console.log('PASS release then retry re-delivers the same invitation with a fresh claim');

    const settled = await create('RELEASE-REPLAY@example.test');
    const settledClaim = (await begin(settled)).claim;
    assert.ok(typeof settledClaim.deliveryId === 'string', 'setup claim must succeed: ' + JSON.stringify(settledClaim));
    assert.equal((await release(settled, settledClaim.deliveryId)).out.reason, 'released');
    assert.equal((await release(settled, settledClaim.deliveryId)).out.reason, 'claim_mismatch', 'replaying a release must be inert');
    await db.query("update public.instructor_invitations set status = 'accepted' where id = $1", [settled]);
    assert.equal((await release(settled, settledClaim.deliveryId)).out.reason, 'not_pending',
      'release must never touch a settled invitation');
    assert.equal((await release(foreign, settledClaim.deliveryId)).out.reason, 'not_found');
    assert.equal((await begin(foreign)).claim.error, 'invitation_not_found');
    console.log('PASS release is idempotent and respects the invitation lifecycle');

    const linked = await create('ALREADY-LINKED@example.test');
    const linkedClaim = (await begin(linked)).claim;
    await db.query('insert into auth.users(id,email,invited_at) values ($1,$2,now())', [invitee, 'already-linked@example.test']);
    const finish = (id, deliveryId) => withRole(db, '', async (tx) =>
      one(tx, 'select public.finish_instructor_invitation_delivery($1,$2,$3,$4) as ok', [id, deliveryId, invitee, admin]), 'service_role');
    assert.equal((await finish(linked, linkedClaim.deliveryId)).ok, true);
    assert.equal((await finish(linked, linkedClaim.deliveryId)).ok, false, 'replaying finish must be inert');
    row = await state(linked);
    assert.equal(row.auth_user_id, invitee, 'finish links the invited identity');
    assert.equal(row.delivery_id, null, 'finish clears the claim itself');
    assert.equal((await begin(linked)).claim.error, 'invitation_already_delivered', 'a linked invitation cannot be re-sent');
    assert.equal((await release(linked, linkedClaim.deliveryId)).out.reason, 'claim_mismatch',
      'a late release cannot reopen a delivered invitation');
    console.log('PASS finish is idempotent and a delivered invitation can never be re-sent');

    await assert.rejects(() => withRole(db, admin, async (tx) =>
      tx.query('select public.release_instructor_invitation_delivery($1,$2,$3)', [null, first.deliveryId, admin]), 'service_role'),
    (error) => error.code === '22023', 'a null invitation id is rejected as INVALID_DELIVERY_RELEASE');
    console.log('PASS release input validation');

    const reconcile = (id, actor = admin) => withRole(db, actor, async (tx) =>
      one(tx, 'select public.admin_reconcile_instructor_invitation_delivery($1) as out', [id]));
    const ageClaim = (id) => db.query(
      "update public.instructor_invitations set delivery_requested_at = now() - interval '10 minutes' where id = $1", [id]);
    // The hourly ceiling is a global audit window, already proven by the last section. Aging those
    // rows keeps the reconcile cases inside the window they were written for instead of throttling.
    const resetDeliveryWindow = () => db.query(
      "update public.audit_events set created_at = created_at - interval '2 hours' where action = 'instructor.invitation_delivery_requested'",
      [],
    );
    await resetDeliveryWindow();

    const lost = await create('LOST-SEND@example.test');
    const lostClaim = (await begin(lost)).claim;
    assert.ok(typeof lostClaim.deliveryId === 'string', 'setup claim must succeed: ' + JSON.stringify(lostClaim));
    await ageClaim(lost);
    assert.equal((await reconcile(lost)).out.outcome, 'not_delivered',
      'a stale claim with no provider row is provably unsent because GoTrue commits invite and send together');
    row = await state(lost);
    assert.equal(row.delivery_id, null, 'reconcile must clear the stuck claim');
    assert.equal(row.delivery_requested_at, null, 'reconcile must clear the delivery lease marker');
    assert.equal(row.auth_user_id, null, 'reconcile must not invent an identity');
    assert.equal((await reconcile(lost)).out.outcome, 'nothing_to_reconcile', 'reconcile must be idempotent');
    const lostRetry = (await begin(lost)).claim;
    assert.ok(typeof lostRetry.deliveryId === 'string', 'a reconciled unsent claim must be retryable: ' + JSON.stringify(lostRetry));
    assert.equal((await release(lost, lostRetry.deliveryId)).out.reason, 'released');
    console.log('PASS an unsent uncertain outcome reconciles to a retryable invitation');

    const inflight = await create('IN-FLIGHT@example.test');
    const inflightClaim = (await begin(inflight)).claim;
    assert.ok(typeof inflightClaim.deliveryId === 'string', 'setup claim must succeed: ' + JSON.stringify(inflightClaim));
    assert.equal((await reconcile(inflight)).out.outcome, 'reconcile_too_soon',
      'a send still inside the provider horizon must never be judged absent');
    assert.equal((await state(inflight)).delivery_id, inflightClaim.deliveryId, 'the horizon must not alter the claim');
    console.log('PASS reconcile refuses to judge an in-flight send');

    const landed = await create('LANDED@example.test');
    const landedClaim = (await begin(landed)).claim;
    await ageClaim(landed);
    const landedUser = '22222222-2222-4222-8222-222222222222';
    await db.query('insert into auth.users(id,email,invited_at) values ($1,$2,now())', [landedUser, 'landed@example.test']);
    assert.equal((await reconcile(landed)).out.outcome, 'delivered',
      'an invite-created provider row is authoritative evidence the lost response actually sent');
    row = await state(landed);
    assert.equal(row.auth_user_id, landedUser, 'reconcile must link the identity the provider created');
    assert.equal(row.delivery_id, null, 'reconcile must clear the claim it resolves');
    assert.equal(row.status, 'pending', 'reconcile must not advance the invitation lifecycle');
    assert.equal((await begin(landed)).claim.error, 'invitation_already_delivered', 'a reconciled delivery cannot be re-sent');
    assert.equal((await release(landed, landedClaim.deliveryId)).out.reason, 'claim_mismatch',
      'a late release cannot reopen a reconciled delivery');
    assert.equal((await reconcile(landed)).out.outcome, 'nothing_to_reconcile');
    console.log('PASS a delivered uncertain outcome reconciles to the real identity without a duplicate send');

    const clash = await create('PRE-EXISTING@example.test');
    await resetDeliveryWindow();
    const clashClaim = (await begin(clash)).claim;
    assert.ok(typeof clashClaim.deliveryId === 'string', 'setup claim must succeed: ' + JSON.stringify(clashClaim));
    await ageClaim(clash);
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at,encrypted_password) values ($1,$2,now(),'fixture')",
      ['33333333-3333-4333-8333-333333333333', 'pre-existing@example.test'],
    );
    assert.equal((await reconcile(clash)).out.outcome, 'existing_account',
      'a confirmed account that was not invite-created must be reported for promotion, not linked');
    row = await state(clash);
    assert.equal(row.auth_user_id, null, 'an existing account must never be attached to the invitation');
    assert.equal(row.delivery_id, null, 'the stuck claim must still be cleared');
    assert.equal((await begin(clash)).claim.error, 'existing_account_use_promotion',
      'the promotion guard must keep rejecting a send to an existing account after reconciliation');
    console.log('PASS a pre-existing account reconciles to promotion without stealing an identity');

    assert.equal((await reconcile(foreign)).out.outcome, 'not_found', 'an unknown invitation reconciles to not_found');
    await assert.rejects(() => reconcile(inflight, outsider), (error) => error.code === '42501',
      'reconcile must not be callable by a non-admin');
    const reconciledAudits = await one(db,
      "select string_agg(distinct detail->>'outcome', ',' order by detail->>'outcome') as outcomes"
      + " from public.audit_events where action = 'instructor.invitation_delivery_reconciled'", []);
    assert.equal(reconciledAudits.outcomes, 'delivered,existing_account,not_delivered',
      'every state-changing reconcile outcome is audited and the inert ones are not');
    console.log('PASS reconcile is admin-only, audited and safe on unknown ids');

    // Runs last: it deliberately exhausts the global hourly delivery ceiling.
    let throttled = null;
    for (let round = 0; round < 8 && !throttled; round += 1) {
      const active = (await state(invitation)).delivery_id;
      if (active) await release(invitation, active);
      const next = (await begin(invitation)).claim;
      if (next.error) {
        throttled = next.error;
        break;
      }
    }
    assert.equal(throttled, 'invite_rate_limited', 'repeated release/retry must hit the hourly delivery ceiling');
    assert.ok((await state(invitation)).delivery_attempts <= 6, 'the ceiling must bound burned attempts');
    console.log('PASS release/retry loops stay bounded by the hourly invitation delivery ceiling');
  } finally {
    await db.close();
  }
}

main().then(() => {
  console.log('invite-delivery-lifecycle: PASS');
}).catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
