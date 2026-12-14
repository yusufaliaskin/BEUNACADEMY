'use strict';
// Metadata and SQL preview ONLY. Never executes SQL or writes to a database.
// Inputs come from the recorded Git commit, not dirty historical files.
// W1.2 (A03): bundle keys are DERIVED from the tracked migration set with the
// same generic 0037-0099 numeric-pending classifier as gen-rollout-manifest.cjs
// — a new numeric migration now invalidates/extends the preview automatically
// instead of silently riding on the stale literal list (which ended at 0061).
// Importable without side effects for scripts/db/test-gen-rollout-manifest.cjs.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Staged direct-apply slot order (proven in 05_DATABASE + ROLLOUT_MANIFEST):
// 0037..0052 -> v16 legacy slot -> 0053..0060 -> 20261213130000/150000
// -> tail numerics ascending (0061, 0062, 0063, ...). 0035/0036 never appear
// (ledger repair / deliberate skip); 0037-0060 lower bound is fixed by the
// pending-chain start.
function deriveKeys(files /* basenames */) {
  const numerics = [...new Set(files.filter((f) => /^00(?:3[7-9]|[4-9]\d)_/.test(f)).map((f) => f.split('_')[0]))].sort();
  const core = numerics.filter((k) => Number(k) <= 60);
  const tail = numerics.filter((k) => Number(k) > 60);
  const reconcile = [...new Set(files.filter((f) => /^20261213(?:130000|150000)_/.test(f)).map((f) => f.split('_')[0]))].sort();
  const hasV16 = files.some((f) => f.startsWith('v16_') && f.endsWith('.sql'));
  const keys = [];
  for (const k of core) { keys.push(k); if (k === '0052' && hasV16) keys.push('v16'); }
  if (hasV16 && !core.includes('0052')) keys.push('v16');
  keys.push(...reconcile, ...tail);
  return keys;
}

// Split SQL at top-level semicolons, respecting quoted and dollar-quoted bodies
// and nested comments. A malformed lexical state aborts rather than guessing.
function statements(sql) {
  const result = [];
  let start = 0, i = 0, state = 'plain', tag = '', depth = 0;
  while (i < sql.length) {
    const c = sql[i], n = sql[i+1];
    if (state === 'line') { if (c === '\n') state='plain'; i++; continue; }
    if (state === 'block') { if (c==='/' && n==='*') { depth++; i+=2; } else if (c==='*' && n==='/') { if (--depth===0) state='plain'; i+=2; } else i++; continue; }
    if (state === 'single') { if (c==="'" && n==="'") i+=2; else if (c==="'") {state='plain'; i++;} else if (c==='\\' && sql[i+1]) i+=2; else i++; continue; }
    if (state === 'double') { if (c==='"' && n==='"') i+=2; else if (c==='"') {state='plain'; i++;} else i++; continue; }
    if (state === 'dollar') { if (sql.startsWith(tag,i)) {i+=tag.length;state='plain';} else i++; continue; }
    if (c==='-' && n==='-') { state='line'; i+=2; continue; }
    if (c==='/' && n==='*') { state='block';depth=1;i+=2;continue; }
    if (c==="'") {state='single';i++;continue;}
    if (c==='"') {state='double';i++;continue;}
    if (c==='$') { const m=sql.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/); if(m){tag=m[0];state='dollar';i+=tag.length;continue;} }
    if (c===';') { result.push(sql.slice(start,i+1));start=i+1; } i++;
  }
  if (!['plain','line'].includes(state)) throw new Error('unterminated SQL ' + state);
  const tail=sql.slice(start); if (tail.trim()) result.push(tail);
  return result;
}
function executable(s) { return s.replace(/\/\*[\s\S]*?\*\//g,' ').replace(/--[^\n]*/g,' ').trim(); }
function unwrap(sql,name) {
  const parts=statements(sql); const useful=parts.map((p,i)=>[i,executable(p)]).filter(([,v])=>v);
  const controls=useful.filter(([,v])=>/^(?:begin|start\s+transaction|commit|rollback|savepoint|release\s+savepoint|prepare\s+transaction|set\s+transaction)\b/i.test(v));
  if (controls.length) {
    if(controls.length!==2 || controls[0][0]!==useful[0][0] || controls[1][0]!==useful[useful.length-1][0] || !/^begin\s*;$/i.test(controls[0][1]) || !/^commit\s*;$/i.test(controls[1][1])) throw new Error('unsafe transaction structure: '+name);
    parts[controls[0][0]]=''; parts[controls[1][0]]='';
  }
  return parts.join('');
}
function buildPreview() {
  const git = (...args) => cp.execFileSync('git', args, {cwd:root, maxBuffer: 16 * 1024 * 1024});
  const commit = git('rev-parse', 'HEAD').toString().trim();
  const tracked = git('ls-tree', '-r', '--name-only', commit, '--', 'supabase/migrations').toString().trim().split(/\r?\n/);
  const keys = deriveKeys(tracked.map((p) => path.basename(p)));
  const records=[]; const sqlParts=[];
  for (const key of keys) {
    const matches=tracked.filter((p)=>key==='v16' ? p.endsWith('/v16_push_devices.sql') : path.basename(p).startsWith(key+'_'));
    if (matches.length!==1) throw new Error('source missing or ambiguous: '+key);
    const file=matches[0], bytes=git('show', commit+':'+file), sql=bytes.toString('utf8');
    const body=unwrap(sql,file); records.push({source:file,sha256:hash(bytes),bytes:bytes.length});
    sqlParts.push('\n-- SOURCE '+file+' sha256 '+hash(bytes)+'\n'+body+'\n');
  }
  const bundle='-- HELD LOCAL REHEARSAL ONLY. NOT A DEPLOYMENT OR LEDGER REPAIR.\nBEGIN;\nSET LOCAL lock_timeout = \'5s\';\n'+sqlParts.join('')+'\nCOMMIT;\n';
  const preview={status:'HELD',commit,source_count:records.length,sources:records,bundle_sha256:hash(bundle),
    critical:'Single transaction preview contains no migration ledger writes. CLI history reconciliation and atomic recording are unresolved. Never run on hosted.',
    holds:['0035 full equivalence and ledger reconciliation incomplete','Physical row-level backup still blocked on the missing BEUN Academy:database-backup credential (schema restore parity itself is verified PASS by scripts/db/test-restore-parity.cjs)','Hosted upgrade rehearsal and current drift preflight incomplete','CLI transaction and ledger integration unproven','Explicit user approval required']};
  return { preview, bundle };
}

if (require.main === module) {
  const { preview, bundle } = buildPreview();
  const records = preview.sources;
  const arg=process.argv[2]; if(!arg) {console.log(JSON.stringify(preview,null,2));process.exit(0);}
  const target=path.resolve(arg); const tmp=path.resolve(os.tmpdir());
  if(!target.startsWith(tmp+path.sep)) throw new Error('output must be a new directory inside the OS temporary directory');
  fs.mkdirSync(target); // deliberately fails if it already exists
  fs.writeFileSync(path.join(target,'HELD-atomic-rehearsal.sql'),bundle,{flag:'wx'});
  fs.writeFileSync(path.join(target,'manifest.json'),JSON.stringify(preview,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({status:preview.status,source_count:records.length,commit:preview.commit,bundle_sha256:preview.bundle_sha256,directory:target},null,2));
}

module.exports = { deriveKeys, statements, unwrap, buildPreview };
