'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// RFC 4180 CSV parser: baseline notes can contain commas and quoted newlines.
function parseCsv(text) {
  const rows = []; let row = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') { if (field) throw new Error('Invalid CSV quote'); quoted = true; }
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (quoted) throw new Error('Unclosed CSV quote');
  if (field || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row); }
  if (!rows.length) throw new Error('Empty baseline');
  const header = rows.shift();
  if (new Set(header).size !== header.length) throw new Error('Duplicate CSV column');
  return rows.map((r) => { if (r.length !== header.length) throw new Error('Invalid CSV row'); return Object.fromEntries(header.map((key, i) => [key, r[i]])); });
}

function safeFile(root, relative) {
  if (typeof relative !== 'string' || !/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(relative) || relative.split('/').some((p) => p === '.' || p === '..' || p.endsWith('.'))) throw new Error('Unsafe relative path');
  const absoluteRoot = path.resolve(root);
  let current = path.parse(absoluteRoot).root;
  for (const part of absoluteRoot.slice(current.length).split(path.sep).filter(Boolean).concat(relative.split('/'))) {
    current = path.join(current, part);
    const st = fs.lstatSync(current);
    if (st.isSymbolicLink()) throw new Error('Unsafe link');
  }
  const st = fs.lstatSync(current);
  if (!st.isFile() || st.nlink !== 1) throw new Error('Unsafe file');
  return current;
}

function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

function readBaseline(root) {
  const csv = safeFile(root, 'SCREENSHOT-INDEX.csv');
  const rows = parseCsv(fs.readFileSync(csv, 'utf8'));
  const keys = new Set(); const pairs = new Map();
  for (const r of rows) {
    if (!/^[a-z0-9-]+$/.test(r.id) || !['guest', 'student', 'instructor', 'admin', 'development'].includes(r.role) || !['light', 'dark'].includes(r.theme) || !r.route.startsWith('/') || r.route.startsWith('//') || /[\\\u0000-\u001f]/.test(r.route) || new URL(r.route, 'http://127.0.0.1:1').origin !== 'http://127.0.0.1:1' || !/^[a-f0-9]{64}$/.test(r.sha)) throw new Error('Invalid baseline row');
    const key = `${r.role}|${r.id}|${r.theme}`;
    if (keys.has(key)) throw new Error('Duplicate baseline row');
    keys.add(key);
    if (sha256(safeFile(root, r.file)) !== r.sha) throw new Error('Baseline image hash mismatch');
    const pair = `${r.role}|${r.id}`;
    pairs.set(pair, (pairs.get(pair) || 0) + 1);
  }
  if (rows.length !== 396 || pairs.size !== 198 || [...pairs.values()].some((n) => n !== 2)) throw new Error('Baseline pair coverage mismatch');
  return rows.map((r) => {
    let baselineState = 'DEFAULT';
    if (r.id === 'system-auth-required') baselineState = 'GUARD';
    else if (r.id === 'system-not-found') baselineState = 'NOT_FOUND';
    else if (r.id === 'system-auth-callback') baselineState = 'CALLBACK_ERROR';
    else if (/^(?:instructor|admin)-shared-lesson$/.test(r.id)) baselineState = 'PREREQUISITE';
    else if (/^(?:instructor|admin)-shared-quiz-history-detail$/.test(r.id)) baselineState = 'RESULT_UNAVAILABLE';
    else if (/^(?:instructor|admin)-shared-quiz-result$/.test(r.id)) baselineState = 'SYNC_PENDING';
    else if (r.id === 'admin-studio-revision-reviews' || r.id.endsWith('category-detail') || r.id.endsWith('course-projects')) baselineState = 'EMPTY_STATE';
    else if (r.role === 'development') baselineState = 'DEVELOPMENT_ONLY';
    return { id: r.id, role: r.role, route: r.route, theme: r.theme, state: 'default', baselineState, baselineFile: r.file, baselineSha: r.sha, status: 'NOT_RUN', reason: 'NOT_ATTEMPTED' };
  });
}

function selectRows(rows, { roles, themes, ids } = {}) {
  return rows.filter((r) => (!roles || roles.includes(r.role)) && (!themes || themes.includes(r.theme)) && (!ids || ids.includes(r.id)));
}

function verifyExport(runRoot, baseline, dispositions, fingerprints, supplemental = [], allowedSources = [fingerprints.source], toolSources = null) {
  const { PNG } = require('pngjs');
  if (!Array.isArray(baseline) || baseline.length !== 396 || !Array.isArray(dispositions) || dispositions.length !== 396) throw new Error('Incomplete baseline dispositions');
  if (!fingerprints || !/^[a-f0-9]{40}$/.test(fingerprints.head) || !/^[a-f0-9]{64}$/.test(fingerprints.source) || !/^[a-f0-9]{64}$/.test(fingerprints.fixture) || !/^[a-f0-9]{64}$/.test(fingerprints.baseline)) throw new Error('Missing export provenance');
  const key = (r) => `${r.role}|${r.id}|${r.theme}`;
  const expected = new Map(baseline.map((r) => [key(r), r]));
  if (expected.size !== 396) throw new Error('Duplicate baseline dispositions');
  const seen = new Set(); const files = []; const rows = [];
  const reasons = new Set(['PREREQUISITE', 'ROLE_NOT_APPLICABLE', 'SCREEN_UNREACHABLE', 'RENDER_ERROR', 'UNVERIFIED', 'NOT_IN_SCOPE', 'PRIVACY_REJECTED']);
  const observedStates = new Set(['DEFAULT', 'PREREQUISITE', 'RESULT_UNAVAILABLE', 'SYNC_PENDING', 'GUARD', 'NOT_FOUND', 'CALLBACK_ERROR', 'EMPTY_STATE']);
  for (const r of dispositions) {
    const k = key(r); const base = expected.get(k);
    if (!base || seen.has(k) || r.route !== base.route) throw new Error('Disposition does not match baseline');
    const captureSource = r.captureSource || fingerprints.source;
    if (!allowedSources.includes(captureSource)) throw new Error('Unverified capture source');
    if (toolSources && r.captureTool !== toolSources[captureSource]) throw new Error('Unverified capture tool');
    seen.add(k);
    if (r.status === 'NOT_APPLICABLE') {
      if (base.role !== 'development' || r.reason !== 'DEVELOPMENT_ONLY' || r.file || r.sha256) throw new Error('Invalid development disposition');
      rows.push({ id: r.id, role: r.role, route: r.route, theme: r.theme, baseline_state: base.baselineState, status: r.status, reason: r.reason, file: '', sha256: '', source_sha256: captureSource, tool_sha256: r.captureTool || '' });
      continue;
    }
    if (r.status === 'BLOCKED' || r.status === 'ROLE_NOT_APPLICABLE') {
      if (!reasons.has(r.reason) || r.file || r.sha256) throw new Error('Invalid blocked disposition');
      rows.push({ id: r.id, role: r.role, route: r.route, theme: r.theme, baseline_state: base.baselineState, status: r.status, reason: r.reason, file: '', sha256: '', source_sha256: captureSource, tool_sha256: r.captureTool || '' });
      continue;
    }
    if (!['MATCH', 'CHANGED'].includes(r.status) || r.semanticVerified !== true || r.themeVerified !== true || r.privacyScanPassed !== true || r.captureMethod !== 'OWNED_PLAYWRIGHT' || !observedStates.has(r.observedState)) throw new Error('Unverified capture');
    if (r.state !== 'default' || typeof r.capturedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.capturedAt) || !Number.isFinite(Date.parse(r.capturedAt))) throw new Error('Missing capture provenance');
    const expectedFile = `screenshots/${r.role}/${r.id}__${r.theme}.png`;
    if (r.file !== expectedFile || !/^[a-f0-9]{64}$/.test(r.sha256)) throw new Error('Invalid capture path or hash');
    const bytes = fs.readFileSync(safeFile(runRoot, r.file));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== r.sha256) throw new Error('Capture hash mismatch');
    const png = PNG.sync.read(bytes);
    if (png.width !== 780 || png.height !== 1688) throw new Error('Capture dimensions mismatch');
    const beforeRoot = path.resolve(__dirname, '../../artifacts/visual-review/V29');
    const beforeBytes = fs.readFileSync(safeFile(beforeRoot, base.baselineFile));
    if (crypto.createHash('sha256').update(beforeBytes).digest('hex') !== base.baselineSha) throw new Error('Baseline image hash mismatch');
    files.push({ name: r.file, bytes, beforeBytes });
    rows.push({ id: r.id, role: r.role, route: r.route, theme: r.theme, baseline_state: base.baselineState, status: r.status, reason: '', file: r.file, sha256: r.sha256, state: r.state, observed_state: r.observedState, captured_at: r.capturedAt, source_sha256: captureSource, tool_sha256: r.captureTool || '' });
  }
  if (!Array.isArray(supplemental)) throw new Error('Invalid supplemental states');
  const extraSeen = new Set();
  for (const r of supplemental) {
    const k = `${key(r)}|${r.state}`; const base = expected.get(key(r));
    if (!base || extraSeen.has(k) || r.route !== base.route || r.role !== 'student' || r.id !== 'student-my-learning' || r.state !== 'not-started') throw new Error('Invalid supplemental state');
    const captureSource = r.captureSource || fingerprints.source;
    if (!allowedSources.includes(captureSource)) throw new Error('Unverified supplemental source');
    if (toolSources && r.captureTool !== toolSources[captureSource]) throw new Error('Unverified supplemental tool');
    extraSeen.add(k);
    if (r.status === 'BLOCKED') {
      if (r.reason !== 'UNVERIFIED' || r.file || r.sha256) throw new Error('Invalid blocked supplemental state');
      rows.push({ id: r.id, role: r.role, route: r.route, theme: r.theme, state: r.state, status: r.status, reason: r.reason, file: '', sha256: '', source_sha256: captureSource, tool_sha256: r.captureTool || '' });
      continue;
    }
    if (r.status !== 'SUPPLEMENTAL' || r.interactionVerified !== true || r.semanticVerified !== true || r.themeVerified !== true || r.privacyScanPassed !== true || r.captureMethod !== 'OWNED_PLAYWRIGHT' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.capturedAt || '')) throw new Error('Unverified supplemental capture');
    const expectedFile = `supplemental/${r.role}/${r.id}__${r.theme}__${r.state}.png`;
    if (r.file !== expectedFile || !/^[a-f0-9]{64}$/.test(r.sha256)) throw new Error('Invalid supplemental path');
    const bytes = fs.readFileSync(safeFile(runRoot, r.file));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== r.sha256) throw new Error('Supplemental hash mismatch');
    const png = PNG.sync.read(bytes);
    if (png.width !== 780 || png.height !== 1688) throw new Error('Supplemental dimensions mismatch');
    files.push({ name: r.file, bytes });
    rows.push({ id: r.id, role: r.role, route: r.route, theme: r.theme, state: r.state, status: r.status, reason: '', file: r.file, sha256: r.sha256, captured_at: r.capturedAt, source_sha256: captureSource, tool_sha256: r.captureTool || '' });
  }
  if (!files.length) throw new Error('No verified captures');
  const expectedPaths = new Set(files.map((f) => f.name));
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = `${prefix}/${entry.name}`; const absolute = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Unsafe export link');
      if (entry.isDirectory()) walk(absolute, rel);
      else if (!entry.isFile() || !expectedPaths.has(rel)) throw new Error('Unexpected export file');
    }
  };
  walk(path.join(runRoot, 'screenshots'), 'screenshots');
  if (fs.existsSync(path.join(runRoot, 'supplemental'))) walk(path.join(runRoot, 'supplemental'), 'supplemental');
  return { rows, files, fingerprints };
}

function writeExport(runRoot, dispositions, fingerprints) {
  const { spawnSync } = require('node:child_process');
  const expectedRoot = path.resolve(__dirname, '../../artifacts/visual-review/after-refinement');
  if (path.dirname(path.resolve(runRoot)) !== expectedRoot) throw new Error('Export must belong to an AFTER run');
  const { resumeRun, currentFingerprints, applicationFingerprint, requireRecoveryGate } = require('./after-refinement-capture.cjs');
  const actual = currentFingerprints();
  if (actual.head !== fingerprints.head || actual.source !== fingerprints.source || actual.fixture !== fingerprints.fixture || actual.baseline !== fingerprints.baseline) throw new Error('Current source fingerprint differs from run');
  const run = resumeRun(expectedRoot, path.basename(runRoot), fingerprints);
  const baseline = readBaseline(path.resolve(__dirname, '../../artifacts/visual-review/V29'));
  let allowedSources = [fingerprints.source]; let toolSources = null;
  if (run.provenance) {
    const application = applicationFingerprint();
    const editor = !!run.provenance.editorSource;
    const followup = !!run.provenance.followupSource;
    const recoveryGate = requireRecoveryGate(expectedRoot, fingerprints, application, editor ? 3 : followup);
    const originalGate = JSON.parse(fs.readFileSync(safeFile(expectedRoot, 'Q03-PREFLIGHT.json'), 'utf8'));
    if (run.provenance.application !== application || run.provenance.originalSource !== originalGate.fingerprints.source) throw new Error('Promotion provenance mismatch');
    if (editor) {
      if (run.provenance.recoverySource !== recoveryGate.firstSource || run.provenance.recoveryTool !== recoveryGate.firstTool || run.provenance.recoveryIndex !== recoveryGate.firstIndex || run.provenance.followupSource !== recoveryGate.previousSource || run.provenance.followupTool !== recoveryGate.previousTool || run.provenance.followupIndex !== recoveryGate.previousIndex || run.provenance.editorSource !== fingerprints.source || run.provenance.editorTool !== recoveryGate.recoveryTool || run.provenance.editorIndex !== recoveryGate.recoveryIndex || run.provenance.originalTool !== recoveryGate.originalTool || run.provenance.originalIndex !== recoveryGate.originalIndex) throw new Error('Editor provenance mismatch');
    } else if (followup) {
      if (run.provenance.recoverySource !== recoveryGate.previousSource || run.provenance.followupSource !== fingerprints.source ||
          run.provenance.originalTool !== recoveryGate.originalTool || run.provenance.originalIndex !== recoveryGate.originalIndex ||
          run.provenance.recoveryTool !== recoveryGate.previousTool || run.provenance.recoveryIndex !== recoveryGate.previousIndex ||
          run.provenance.followupTool !== recoveryGate.recoveryTool || run.provenance.followupIndex !== recoveryGate.recoveryIndex) throw new Error('Follow-up provenance mismatch');
    } else if (run.provenance.recoverySource !== fingerprints.source || ['originalTool', 'recoveryTool', 'originalIndex', 'recoveryIndex'].some((key) => run.provenance[key] !== recoveryGate[key])) throw new Error('Promotion provenance mismatch');
    allowedSources = [run.provenance.originalSource, run.provenance.recoverySource, ...(followup ? [run.provenance.followupSource] : []), ...(editor ? [run.provenance.editorSource] : [])];
    toolSources = { [run.provenance.originalSource]: run.provenance.originalTool, [run.provenance.recoverySource]: run.provenance.recoveryTool };
    if (followup) toolSources[run.provenance.followupSource] = run.provenance.followupTool;
    if (editor) toolSources[run.provenance.editorSource] = run.provenance.editorTool;
  }
  const verified = verifyExport(runRoot, baseline, dispositions, fingerprints, run.supplemental || [], allowedSources, toolSources);
  const images = new Map(run.images.map((image) => [image.path, image.sha256]));
  if (verified.files.some((file) => images.get(file.name) !== crypto.createHash('sha256').update(file.bytes).digest('hex'))) throw new Error('Export image missing from run provenance');
  // Hold verified bytes in memory so archive creation cannot follow a replaced path.
  const target = path.join(path.resolve(runRoot), 'BEUN-Academy-AFTER-ALL-SCREENS.zip');
  const columns = ['id', 'role', 'route', 'theme', 'state', 'baseline_state', 'observed_state', 'status', 'reason', 'file', 'sha256', 'captured_at', 'viewport', 'dpr', 'source_head', 'source_sha256', 'tool_sha256', 'fixture_sha256', 'baseline_sha256', 'privacy_review'];
  const entries = verified.files.map((f) => ({ name: f.name, data: f.bytes.toString('base64'), before: f.beforeBytes ? f.beforeBytes.toString('base64') : null }));
  const rows = verified.rows.map((r) => ({ ...r, viewport: '390x844', dpr: '2', source_head: fingerprints.head, source_sha256: r.source_sha256 || fingerprints.source,
    fixture_sha256: fingerprints.fixture, baseline_sha256: fingerprints.baseline, privacy_review: r.file ? 'AUTOMATED_SCAN_ONLY' : '' }));
  const python = `import sys,json,base64,zipfile,io,csv,collections
from PIL import Image,ImageChops,ImageDraw
p=json.load(sys.stdin); items=[]; comparisons=[]
for e in p['entries']:
 data=base64.b64decode(e['data'],validate=True)
 im=Image.open(io.BytesIO(data)).convert('RGB'); thumb=im.copy(); thumb.thumbnail((240,520)); items.append((e['name'],data,thumb))
 if e['before']:
  old=Image.open(io.BytesIO(base64.b64decode(e['before'],validate=True))).convert('RGB')
  diff=ImageChops.difference(old.resize((195,422)),im.resize((195,422))).convert('L').point(lambda x:255 if x>8 else 0)
  if diff.histogram()[255]/(195*422)>=0.01:
   old.thumbnail((240,520)); comparisons.append((e['name'],old,thumb))
def imagebytes(im):
 out=io.BytesIO(); im.save(out,format='PNG'); return out.getvalue()
extra=[]
for off in range(0,len(items),8):
 group=items[off:off+8]; sheet=Image.new('RGB',(1040,1220),'white'); draw=ImageDraw.Draw(sheet)
 for i,(name,data,im) in enumerate(group):
  thumb=im.copy(); thumb.thumbnail((240,520)); x=(i%4)*260+10; y=(i//4)*610+20; sheet.paste(thumb,(x,y)); draw.text((x,y+525),name.split('/')[-1][:38],fill='black')
 extra.append(('contact-sheets/contact-%03d.png'%(off//8+1),imagebytes(sheet)))
for off in range(0,len(comparisons),4):
 group=comparisons[off:off+4]; sheet=Image.new('RGB',(1040,1220),'white'); draw=ImageDraw.Draw(sheet)
 for i,(name,old,new) in enumerate(group):
  x=(i%2)*520+10; y=(i//2)*610+20
  for j,im in enumerate((old,new)):
   thumb=im.copy(); thumb.thumbnail((240,520)); sheet.paste(thumb,(x+j*250,y))
  draw.text((x,y+525),name.split('/')[-1][:38]+'  BEFORE / AFTER',fill='black')
 extra.append(('comparisons/comparison-%03d.png'%(off//4+1),imagebytes(sheet)))
index=io.StringIO(newline=''); writer=csv.DictWriter(index,fieldnames=p['columns'],extrasaction='ignore',lineterminator='\\n'); writer.writeheader(); writer.writerows(p['rows'])
counts=collections.Counter(r['status'] for r in p['rows']); summary='EXPO_WEB_LOCAL_QA\\nBaseline: 198 role/screen pairs, 396 theme rows.\\nStatus counts: '+str(dict(sorted(counts.items())))+'\\nSupplemental states are separate rows. Material-comparison candidates: '+str(len(comparisons))+' (sampled pixel difference >8 in at least 1% of pixels; heuristic, independent visual review required).\\nPrivacy: automated text scan only; independent review required.\\nSource HEAD: '+p['head']+'\\n'
with open(p['target'],'xb') as f:
 with zipfile.ZipFile(f,'w',zipfile.ZIP_DEFLATED) as z:
  for name,data,im in items: z.writestr(name,data)
  for name,data in extra: z.writestr(name,data)
  z.writestr('SCREENSHOT-INDEX.csv',index.getvalue().encode('utf8')); z.writestr('COVERAGE-SUMMARY.txt',summary.encode('utf8'))
with zipfile.ZipFile(p['target']) as z:
 assert z.testzip() is None and len(z.namelist())==len(items)+len(extra)+2
 print(json.dumps({'entries':len(z.namelist()),'contacts':sum(n.startswith('contact-sheets/') for n,d in extra),'comparisons':len(comparisons)}))
`;
  const result = spawnSync('python', ['-I', '-c', python], { input: JSON.stringify({ target, entries, rows, columns, head: fingerprints.head }), encoding: 'utf8', maxBuffer: 1024 * 1024, windowsHide: true });
  if (result.status !== 0) throw new Error('Archive creation or verification failed');
  const summary = JSON.parse(result.stdout);
  return { file: target, sha256: sha256(target), ...summary };
}

module.exports = { parseCsv, safeFile, sha256, readBaseline, selectRows, verifyExport, writeExport };
