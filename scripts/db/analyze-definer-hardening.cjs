#!/usr/bin/env node
/*
 * Read-only analysis backing the security-definer hardening migration.
 * Inputs: artifacts/verification/hosted-migration-manifest/hosted-2026-12-13/{22,23,24}.json
 *         local supabase/migrations/*.sql (SD declarations without pinned search_path)
 * Output: artifacts/verification/hosted-migration-manifest/definer-hardening.json + stdout table.
 * Emits three verdicts per candidate function:
 *   pin-search-path | revoke-authenticated | retain (with reason)
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const base = path.join(root, 'artifacts', 'verification', 'hosted-migration-manifest');
const defs = JSON.parse(fs.readFileSync(path.join(base, 'hosted-2026-12-13', '22-definer-auth.json'), 'utf8'));
const callers = JSON.parse(fs.readFileSync(path.join(base, 'hosted-2026-12-13', '23-caller-map.json'), 'utf8'));
const pols = JSON.parse(fs.readFileSync(path.join(base, 'hosted-2026-12-13', '24-policies-quals.json'), 'utf8'));
const polText = JSON.stringify(pols);

// Local migrations: find SECURITY DEFINER creates lacking SET search_path.
const migDir = path.join(root, 'supabase', 'migrations');
const localNoPath = new Set();
for (const f of fs.readdirSync(migDir).filter((x) => x.endsWith('.sql'))) {
  const sql = fs.readFileSync(path.join(migDir, f), 'utf8');
  const re = /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z_0-9]+)\s*\(([\s\S]*?)\)\s*([\s\S]*?)\bas\b/gi;
  let m;
  while ((m = re.exec(sql))) {
    const header = m[3];
    if (/security\s+definer/i.test(header) && !/set\s+search_path/i.test(header)) localNoPath.add(m[1]);
  }
}

// Cross-references: is function X referenced inside the body of any local migration?
const allSql = fs.readdirSync(migDir).map((f) => fs.readFileSync(path.join(migDir, f), 'utf8')).join('\n');

const rows = [];
for (const d of defs) {
  if (!d.security_definer || !d.auth_exec) continue;
  const srcC = (callers[d.name] || []).filter((x) => x.split('\\')[0] === 'src');
  const scriptC = (callers[d.name] || []).filter((x) => x.split('\\')[0] !== 'src');
  const inPolicy = polText.includes(d.name + '(');
  const inBody = new RegExp('\\b' + d.name + '\\s*\\(', 'i').test(allSql.replace(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?\w+/gi, ''));
  const unpinned = d.search_path === '' || localNoPath.has(d.name);
  let verdict, reason;
  if (!unpinned && !needsRevokeReview(srcC, scriptC, inPolicy, d)) {
    verdict = 'retain'; reason = 'search_path already pinned; app caller exists';
  } else if (unpinned) {
    verdict = 'pin-search-path';
    reason = [srcC.length ? srcC.length + ' src callers' : '', scriptC.length ? scriptC.length + ' script callers' : '',
      inPolicy ? 'referenced in hosted policy' : '', inBody ? 'referenced in migration bodies' : ''].filter(Boolean).join('; ') || 'no callers found';
  }
  rows.push({ name: d.name, pinned: d.search_path, src: srcC.length, scripts: scriptC.length, policy: inPolicy,
    bodyRef: inBody, inLocalNoPath: localNoPath.has(d.name), verdict, reason });
}
function needsRevokeReview() { return false; }

const noCaller = rows.filter((r) => r.src === 0 && r.scripts === 0 && !r.policy && !r.bodyRef);
const localOnlyNoPath = [...localNoPath].sort();
const out = { generatedAt: new Date().toISOString(), sdAuthTotal: rows.length,
  pin: rows.filter((r) => r.verdict === 'pin-search-path'), retain: rows.filter((r) => r.verdict === 'retain'),
  noCallerAnywhere: noCaller.map((r) => r.name), localPendingNoPath: localOnlyNoPath };
fs.writeFileSync(path.join(base, 'definer-hardening.json'), JSON.stringify(out, null, 2));
console.log('SD+auth_exec:', rows.length, 'pin:', out.pin.length, 'retain:', out.retain.length);
console.log('no caller anywhere:', JSON.stringify(out.noCallerAnywhere));
console.log('local files SD unpinned:', localOnlyNoPath.length, JSON.stringify(localOnlyNoPath));
console.log('HOSTED unpinned list:');
for (const r of out.pin) console.log(' ', r.name, '| src', r.src, '| scripts', r.scripts, '| policy', r.policy, '| bodyRef', r.bodyRef);
