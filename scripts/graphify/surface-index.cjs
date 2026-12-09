#!/usr/bin/env node
'use strict';

// Builds graphify-out/surfaces/project-index.json: a content-free index of the surfaces Graphify's
// code-only AST graph does not model — Supabase SQL (tables, RPCs, policies, RLS, grants), native
// modules, config plugins, docs→code references, test→source links and per-file freshness hashes.
// Only metadata, symbol names and relations are stored — never file contents, secrets or user data.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execSync } = require('node:child_process');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'graphify-out', 'surfaces');
const INDEX_FILE = path.join(OUT, 'project-index.json');

const TEXT_EXT = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.cjs', '.mjs', '.json', '.sql', '.md', '.kt', '.swift',
  '.gradle', '.xml', '.yml', '.yaml', '.html', '.css', '.txt', '.sh', '.ps1', '.py', '.properties',
]);
const CODE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.cjs', '.mjs']);
const SKIP_SEGMENTS = new Set([
  'node_modules', '.git', '.expo', 'build', '.cxx', 'dist', 'web-build', 'coverage',
  'graphify-out', '.gradle', '.idea', '.next',
]);
const SKIP_FILENAMES = new Set([
  'package-lock.json', 'expo-env.d.ts', 'yarn.lock', 'pnpm-lock.yaml',
]);
const SECRET_FILENAME = /\.(keystore|jks|pem|key|p12|p8|apk|aab|env)$/i;
const ENV_FILENAME = /^\.env(\..+)?$/i;

const HIGH_CONFIDENCE_SECRETS = [
  ['private-key-block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['supabase-access-token', /\bsbp_[a-f0-9]{20,}\b/],
  ['openai-style-key', /\bsk-[A-Za-z0-9]{20,}\b/],
  ['service-role-key-material', /service_role[^\n]{0,40}['"][A-Za-z0-9._-]{20,}['"]/i],
];
const REVIEW_SECRETS = [
  ['jwt-literal', /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./],
  ['assigned-secret-literal', /(?:password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*['"][^'"]{8,}['"]/i],
  ['service-role-mention', /\bservice_role\b/i],
];

const ROOTS = [
  { dir: 'src', surface: 'app-src' },
  { dir: '__tests__', surface: 'test' },
  { dir: 'modules', surface: 'native-module' },
  { dir: 'plugins', surface: 'config-plugin' },
  { dir: 'supabase', surface: 'supabase' },
  { dir: 'scripts', surface: 'script' },
  { dir: 'docs', surface: 'doc' },
  { dir: 'content', surface: 'content' },
  { dir: 'public', surface: 'web-static' },
  { dir: '.github', surface: 'ci' },
  { dir: '.argon', surface: 'local-memory', mdOnly: true, maxDepth: 1 },
  { dir: 'artifacts', surface: 'evidence-doc', mdOnly: true },
];
const ROOT_CONFIG_FILES = [
  'app.config.ts', 'babel.config.js', 'eslint.config.js', 'jest.config.js', 'jest.resolver.js',
  'jest.setup.js', 'metro.config.js', 'package.json', 'tsconfig.json', '.env.example', 'README.md',
  'CHANGELOG.md', 'AGENTS.md', 'SECURITY.md', 'CONTRIBUTING.md',
];

const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');
const sha1 = (text) => crypto.createHash('sha1').update(text).digest('hex');
const countLines = (text) => {
  let n = 1;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};

function collectFiles() {
  const files = [];
  const skipped = { directory: {}, filename: {}, binary: {}, secret: [] };

  const walk = (absDir, spec, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(absDir, entry.name);
      const r = rel(abs);
      if (entry.isDirectory()) {
        if (SKIP_SEGMENTS.has(entry.name) || (spec.mdOnly && spec.maxDepth && depth >= spec.maxDepth)) {
          skipped.directory[r] = spec.surface;
          continue;
        }
        walk(abs, spec, depth + 1);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (spec.mdOnly && ext !== '.md') continue;
      if (SKIP_FILENAMES.has(entry.name) || ENV_FILENAME.test(entry.name) || SECRET_FILENAME.test(entry.name)) {
        skipped.filename[r] = 'excluded-name';
        continue;
      }
      if (!TEXT_EXT.has(ext)) {
        skipped.binary[ext || '(none)'] = (skipped.binary[ext || '(none)'] || 0) + 1;
        continue;
      }
      files.push({ abs, path: r, surface: spec.surface, ext });
    }
  };

  for (const spec of ROOTS) {
    const abs = path.join(ROOT, spec.dir);
    if (fs.existsSync(abs)) walk(abs, spec, 0);
  }
  for (const name of ROOT_CONFIG_FILES) {
    const abs = path.join(ROOT, name);
    if (fs.existsSync(abs)) files.push({ abs, path: name, surface: 'config', ext: path.extname(name).toLowerCase() });
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, skipped };
}

function resolveSpecifier(fromAbs, spec) {
  let base;
  if (spec.startsWith('@/')) base = path.join(ROOT, 'src', spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromAbs), spec);
  else return null;

  const exts = ['.ts', '.tsx', '.js', '.jsx', '.cjs', '.mjs', '.json'];
  const candidates = [base, ...exts.map((e) => base + e), ...exts.map((e) => path.join(base, 'index' + e))];
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch (_) {
      /* keep trying */
    }
  }
  return null;
}

function importedSymbols(clause) {
  const syms = [];
  if (!clause) return syms;
  if (clause.name) syms.push('default');
  if (clause.namedBindings) {
    if (ts.isNamespaceImport(clause.namedBindings)) syms.push('*');
    else for (const el of clause.namedBindings.elements) syms.push(el.propertyName ? el.propertyName.text : el.name.text);
  }
  return syms;
}

function isExported(node) {
  return Boolean(node.modifiers && node.modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
}

function calleeInfo(node) {
  const e = node.expression;
  if (ts.isIdentifier(e)) return { name: e.text, receiver: null };
  if (ts.isPropertyAccessExpression(e)) {
    return { name: e.name.text, receiver: ts.isIdentifier(e.expression) ? e.expression.text : null };
  }
  return null;
}

function parseCodeFile(abs, text) {
  const ext = path.extname(abs).toLowerCase();
  const kind = ext === '.tsx' ? ts.ScriptKind.TSX : ext === '.jsx' ? ts.ScriptKind.JSX : CODE_EXT.has(ext) && ext !== '.ts' ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, kind);
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

  const declarations = [];
  const localNames = new Set();
  const importSpecs = [];

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      importSpecs.push({ spec: stmt.moduleSpecifier.text, symbols: importedSymbols(stmt.importClause), kind: 'import' });
      continue;
    }
    if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const syms = stmt.exportClause && ts.isNamedExports(stmt.exportClause)
        ? stmt.exportClause.elements.map((el) => (el.propertyName || el.name).text)
        : ['*'];
      importSpecs.push({ spec: stmt.moduleSpecifier.text, symbols: syms, kind: 're-export' });
      continue;
    }
    const exported = isExported(stmt);
    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      declarations.push({ name: stmt.name.text, kind: 'function', line: lineOf(stmt), exported });
      localNames.add(stmt.name.text);
    } else if (ts.isClassDeclaration(stmt) && stmt.name) {
      declarations.push({ name: stmt.name.text, kind: 'class', line: lineOf(stmt), exported });
      localNames.add(stmt.name.text);
    } else if (ts.isInterfaceDeclaration(stmt)) {
      declarations.push({ name: stmt.name.text, kind: 'interface', line: lineOf(stmt), exported });
    } else if (ts.isTypeAliasDeclaration(stmt)) {
      declarations.push({ name: stmt.name.text, kind: 'type', line: lineOf(stmt), exported });
    } else if (ts.isEnumDeclaration(stmt)) {
      declarations.push({ name: stmt.name.text, kind: 'enum', line: lineOf(stmt), exported });
      localNames.add(stmt.name.text);
    } else if (ts.isVariableStatement(stmt)) {
      for (const d of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) continue;
        const fnLike = d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer));
        declarations.push({ name: d.name.text, kind: fnLike ? 'function-const' : 'const', line: lineOf(d), exported });
        localNames.add(d.name.text);
      }
    }
  }

  const importedFrom = new Map();
  for (const imp of importSpecs) {
    const target = resolveSpecifier(abs, imp.spec);
    if (!target) continue;
    for (const s of imp.symbols) if (!importedFrom.has(s)) importedFrom.set(s, rel(target));
  }

  const calls = [];
  const requires = [];
  const walk = (node, enclosing) => {
    let current = enclosing;
    if (ts.isFunctionDeclaration(node) && node.name) current = node.name.text;
    else if (ts.isMethodDeclaration(node) && node.name && ts.isIdentifier(node.name)) current = node.name.text;
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) current = node.name.text;

    if (ts.isCallExpression(node)) {
      const info = calleeInfo(node);
      if (info) {
        if (info.name === 'require' && info.receiver === null && node.arguments.length === 1 &&
          ts.isStringLiteral(node.arguments[0])) {
          requires.push({ spec: node.arguments[0].text, line: lineOf(node) });
        }
        if (importedFrom.has(info.name)) {
          calls.push({ caller: current, callee: info.name, target: importedFrom.get(info.name), resolution: 'import', line: lineOf(node) });
        } else if (localNames.has(info.name)) {
          calls.push({ caller: current, callee: info.name, target: null, resolution: 'local', line: lineOf(node) });
        }
      }
    }
    ts.forEachChild(node, (child) => walk(child, current));
  };
  walk(sf, null);

  return { declarations, importSpecs, requires, calls };
}

function parseSql(text) {
  const cleaned = text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/--[^\n]*/g, '');
  const out = { tables: [], functions: [], views: [], policies: [], rls: [], grants: [] };
  const push = (list, re, mapper) => {
    let m;
    while ((m = re.exec(cleaned))) out[list].push(mapper(m));
  };
  push('tables', /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z0-9_]+)/gi, (m) => ({ name: m[1].toLowerCase() }));
  push('functions', /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z0-9_]+)/gi, (m) => ({ name: m[1].toLowerCase() }));
  push('views', /create\s+(?:or\s+replace\s+)?(?:materialized\s+)?view\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z0-9_]+)/gi, (m) => ({ name: m[1].toLowerCase() }));
  push('policies', /create\s+policy\s+"?([a-z0-9_ ]+?)"?\s+on\s+(?:public\.)?([a-z0-9_]+)/gi, (m) => ({ name: m[1].trim(), table: m[2].toLowerCase() }));
  push('rls', /alter\s+table\s+(?:public\.)?([a-z0-9_]+)\s+enable\s+row\s+level\s+security/gi, (m) => ({ table: m[1].toLowerCase() }));
  push('grants', /grant\s+([a-z ,]+?)\s+on\s+(?:table\s+)?(?:public\.)?([a-z0-9_]+)\s+to\s+([a-z0-9_]+)/gi, (m) => ({
    privileges: m[1].trim().toLowerCase(), object: m[2].toLowerCase(), grantee: m[3].toLowerCase(),
  }));
  return out;
}

function parseUsage(text) {
  const usage = [];
  const taken = [];
  const add = (kind, name, index, line) => usage.push({ kind, name: name.toLowerCase(), line });

  const lineAt = (index) => {
    let line = 1;
    for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
    return line;
  };

  const scan = (re, kind) => {
    let m;
    while ((m = re.exec(text))) {
      taken.push(m.index);
      add(kind, m[1], m.index, lineAt(m.index));
    }
  };
  scan(/storage\s*\.\s*from\(\s*['"]([A-Za-z0-9_.-]+)['"]/g, 'bucket');
  scan(/functions\s*\.\s*invoke\(\s*['"]([A-Za-z0-9_-]+)['"]/g, 'edge-function');
  scan(/\.rpc\(\s*['"]([A-Za-z0-9_]+)['"]/g, 'rpc');
  scan(/\.from\(\s*['"]([A-Za-z0-9_]+)['"]/g, 'table');
  return usage;
}

function parseNavigation(text) {
  const nav = [];
  const lineAt = (index) => {
    let line = 1;
    for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
    return line;
  };
  const scan = (re, kind) => {
    let m;
    while ((m = re.exec(text))) nav.push({ kind, target: m[2] || m[1], line: lineAt(m.index) });
  };
  scan(/(?:router|navigation|nav)\s*\.\s*(push|replace|navigate)\s*\(\s*['"`]([^'"`]+)['"`]/g, 'router');
  scan(/<Link[^>]*?href=\s*['"]([^'"]+)['"]/g, 'link');
  scan(/<Redirect[^>]*?href=\s*['"]([^'"]+)['"]/g, 'redirect');
  return nav;
}

function parseRoutes(files) {
  const routes = [];
  for (const f of files) {
    if (!f.path.startsWith('src/app/') || !/\.(tsx|ts)$/.test(f.path)) continue;
    const raw = f.path.split('/').slice(2);
    const base = raw[raw.length - 1].replace(/\.(tsx|ts)$/, '');
    const seg = [...raw.slice(0, -1), base];
    const groups = seg.filter((s) => s.startsWith('(') && s.endsWith(')'));
    const staticSeg = seg.filter((s) => !s.startsWith('(') && !s.startsWith('+') && !s.startsWith('_'));
    const url = '/' + staticSeg
      .map((s) => (s === 'index' ? '' : s.replace(/^\[\.\.\.(\w+)\]$/, '*$1').replace(/^\[(\w+)\]$/, ':$1')))
      .filter(Boolean)
      .join('/');
    routes.push({
      file: f.path,
      url: (groups.length ? '/' + groups.join('/') : '') + url,
      kind: base === '_layout' ? 'layout' : base.startsWith('+') ? 'special' : staticSeg.some((s) => s.startsWith('[')) ? 'dynamic' : 'screen',
      group: groups[0] || null,
    });
  }
  return routes;
}

function parseKotlin(text) {
  const names = [];
  let m;
  const re = /^\s*(?:internal\s+|public\s+|private\s+)?(?:class|object|fun|interface)\s+([A-Za-z0-9_]+)/gm;
  while ((m = re.exec(text))) names.push(m[1]);
  return [...new Set(names)];
}

function docReferences(text) {
  const refs = new Set();
  const re = /`([A-Za-z0-9_./-]+\.(?:ts|tsx|js|jsx|cjs|mjs|sql|md|json|kt|swift|gradle|xml|yml|yaml))`/g;
  let m;
  while ((m = re.exec(text))) {
    const candidate = m[1].replace(/^\.\//, '');
    if (fs.existsSync(path.join(ROOT, candidate))) refs.add(candidate);
  }
  return [...refs].sort();
}

function gitInfo() {
  const info = { head: 'unknown', dirty: null, branch: 'unknown' };
  try {
    info.head = execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
    info.branch = execSync('git rev-parse --abbrev-ref HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
    const status = execSync('git status --porcelain', { cwd: ROOT, encoding: 'utf8' });
    info.dirty = status.split('\n').filter((l) => l.trim().length > 0).length;
  } catch (_) {
    /* git unavailable */
  }
  return info;
}

function build() {
  const { files: candidates, skipped } = collectFiles();
  const git = gitInfo();

  const files = [];
  const symbols = [];
  const imports = [];
  const calls = [];
  const usage = [];
  const navigation = [];
  const native = { modules: {}, plugins: [], kotlin: [] };
  const sql = { tables: {}, functions: {}, views: {}, policies: [], rls: {}, grants: [] };
  const docs = [];
  const security = { excluded: [], review: [] };
  const edgeFunctions = [];

  for (const c of candidates) {
    let text;
    try {
      text = fs.readFileSync(c.abs, 'utf8');
    } catch (_) {
      skipped.filename[c.path] = 'unreadable';
      continue;
    }

    const secretHit = HIGH_CONFIDENCE_SECRETS.find(([, re]) => re.test(text));
    if (secretHit) {
      security.excluded.push({ path: c.path, reason: secretHit[0] });
      continue;
    }
    const reviewHit = REVIEW_SECRETS.find(([, re]) => re.test(text));
    if (reviewHit) security.review.push({ path: c.path, reason: reviewHit[0] });

    const entry = {
      path: c.path,
      surface: c.surface,
      ext: c.ext,
      lines: countLines(text),
      bytes: Buffer.byteLength(text),
      sha1: sha1(text),
    };
    files.push(entry);

    if (CODE_EXT.has(c.ext)) {
      const parsed = parseCodeFile(c.abs, text);
      for (const d of parsed.declarations) symbols.push({ file: c.path, ...d });
      for (const imp of [...parsed.importSpecs, ...parsed.requires.map((r) => ({ spec: r.spec, symbols: ['*'], kind: 'require' }))]) {
        const target = resolveSpecifier(c.abs, imp.spec);
        imports.push({
          from: c.path,
          to: target ? rel(target) : null,
          spec: imp.spec,
          kind: imp.kind,
          symbols: imp.symbols,
        });
      }
      for (const call of parsed.calls) calls.push({ file: c.path, ...call });
      if (c.path.startsWith('src/')) {
        for (const u of parseUsage(text)) usage.push({ file: c.path, ...u });
        for (const n of parseNavigation(text)) navigation.push({ file: c.path, ...n });
      }
      if (c.path.startsWith('supabase/functions/')) {
        const name = c.path.split('/')[2];
        if (!edgeFunctions.includes(name)) edgeFunctions.push(name);
      }
    }

    if (c.ext === '.sql') {
      const parsed = parseSql(text);
      const add = (bucket, key, value) => {
        if (!bucket[key]) bucket[key] = { name: key, definedIn: [] };
        bucket[key].definedIn.push(c.path);
        if (value) Object.assign(bucket[key], value);
      };
      parsed.tables.forEach((t) => add(sql.tables, t.name));
      parsed.functions.forEach((f) => add(sql.functions, f.name));
      parsed.views.forEach((v) => add(sql.views, v.name));
      parsed.policies.forEach((p) => sql.policies.push({ ...p, definedIn: c.path }));
      parsed.rls.forEach((r) => add(sql.rls, r.table));
      parsed.grants.forEach((g) => sql.grants.push({ ...g, definedIn: c.path }));
    }

    if (c.ext === '.kt') native.kotlin.push({ file: c.path, declarations: parseKotlin(text) });

    if (c.path.startsWith('modules/')) {
      const mod = c.path.split('/')[1];
      if (!native.modules[mod]) native.modules[mod] = { name: mod, files: [], kotlin: [], ts: [] };
      native.modules[mod].files.push(c.path);
      if (c.ext === '.kt' || c.ext === '.swift') native.modules[mod].kotlin.push(c.path);
      if (CODE_EXT.has(c.ext)) native.modules[mod].ts.push(c.path);
    }
    if (c.path.startsWith('plugins/')) native.plugins.push(c.path);

    if (c.ext === '.md') docs.push({ path: c.path, lines: entry.lines, references: docReferences(text) });
  }

  const routes = parseRoutes(candidates.filter((c) => c.path.startsWith('src/app/')));

  const importEdges = imports.filter((i) => i.to);
  const importersOf = new Map();
  for (const e of importEdges) {
    if (!importersOf.has(e.to)) importersOf.set(e.to, []);
    importersOf.get(e.to).push(e.from);
  }

  const testFiles = files.filter((f) => f.surface === 'test');
  const sqlTests = files.filter((f) => f.path.startsWith('supabase/tests/'));
  const testLinks = [];
  for (const t of testFiles) {
    for (const e of importEdges.filter((x) => x.from === t.path)) testLinks.push({ test: t.path, source: e.to });
  }
  const testedSources = new Set(testLinks.map((l) => l.source));
  const appSources = files.filter((f) => f.surface === 'app-src').map((f) => f.path);
  const untestedByImport = appSources.filter((p) => !testedSources.has(p));

  const dbNames = new Set([...Object.keys(sql.tables), ...Object.keys(sql.views)]);
  const rpcNames = new Set(Object.keys(sql.functions));
  const usageResolved = usage.map((u) => ({
    ...u,
    defined: u.kind === 'table' ? dbNames.has(u.name) : u.kind === 'rpc' ? rpcNames.has(u.name) : null,
  }));

  const surfaces = {};
  for (const f of files) surfaces[f.surface] = (surfaces[f.surface] || 0) + 1;

  const index = {
    meta: {
      generator: `scripts/graphify/surface-index.cjs (TypeScript ${ts.version} AST + SQL/regex extractors)`,
      graphify_cli_installed: true,
      graphify_mcp_connected: false,
      generated_at: new Date().toISOString(),
      git,
      file_count: files.length,
      surfaces,
      excluded: {
        directories: skipped.directory,
        filenames: skipped.filename,
        binary_by_extension: skipped.binary,
        secret_files: security.excluded,
        policy: 'node_modules, .git, .expo, android/, ios/, build outputs, caches, .env*, keys, binaries and artifacts evidence are never read or indexed',
      },
      security_review: security.review,
      limitations: [
        'Call edges resolve only identifiers imported from project files or declared in the same file; dynamic dispatch, HOCs and prop callbacks are not resolved.',
        'Supabase table/RPC usage is detected from string literals; constants, template strings and generated helpers are missed.',
        'SQL parsing is statement-level (create table/function/view/policy/grant/RLS); column types, constraints and policy bodies are not modelled.',
        'Kotlin/Swift files are inventoried with declaration names only; no native call graph or JNI bridge resolution.',
        'Test links come from static imports; behaviour covered indirectly through providers or hooks is not attributed.',
        'Route and navigation targets are static strings; runtime redirects and guards are not modelled.',
      ],
    },
    files,
    symbols,
    imports,
    calls,
    routes,
    navigation,
    supabase: {
      tables: Object.values(sql.tables),
      views: Object.values(sql.views),
      functions: Object.values(sql.functions),
      policies: sql.policies,
      rls_enabled: Object.values(sql.rls),
      grants: sql.grants,
      edge_functions: edgeFunctions,
      usage: usageResolved,
    },
    native,
    tests: {
      jest_files: testFiles.map((f) => f.path),
      sql_tests: sqlTests.map((f) => f.path),
      links: testLinks,
      untested_by_import: untestedByImport,
      jest_ignores_supabase_tests: true,
    },
    docs,
    importers: Object.fromEntries([...importersOf.entries()].map(([k, v]) => [k, [...new Set(v)].sort()])),
  };

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(INDEX_FILE, JSON.stringify(index));

  const summary = `# BEÜN Academy — Surface Index (Graphify dışı yüzeyler)

- Generated: \`${index.meta.generated_at}\` · Git \`${git.head}\` (${git.branch}, ${git.dirty === null ? 'unknown' : git.dirty} changed paths)
- Generator: \`${index.meta.generator}\`
- Graphify CLI 0.9.129 owns \`graphify-out/graph.json\` (code AST). This index covers what that graph does not: SQL/RLS/RPC, native modules, docs and test links.

## Coverage

| Surface | Files |
|---|---:|
${Object.entries(surfaces).sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${k} | ${v} |`).join('\n')}
| **total** | **${files.length}** |

## Extracted relations

- symbols: ${symbols.length} · import edges: ${importEdges.length} · call edges: ${calls.length}
- routes: ${routes.length} · navigation targets: ${navigation.length}
- Supabase: ${Object.keys(sql.tables).length} tables, ${Object.keys(sql.views).length} views, ${Object.keys(sql.functions).length} functions, ${sql.policies.length} policies, ${Object.keys(sql.rls).length} RLS-enabled tables, ${sql.grants.length} grants, ${edgeFunctions.length} edge functions
- Supabase usage sites in \`src/\`: ${usage.length} (unresolved literals: ${usageResolved.filter((u) => u.defined === false).length})
- tests: ${testFiles.length} Jest files, ${testLinks.length} test→source links, ${untestedByImport.length} app sources without a direct test import
- native: ${Object.keys(native.modules).length} Expo modules, ${native.plugins.length} config plugins, ${native.kotlin.length} Kotlin files
- docs: ${docs.length} markdown files with ${docs.reduce((n, d) => n + d.references.length, 0)} verified code references

## Excluded by policy

- directories: ${Object.keys(skipped.directory).length} · filenames: ${Object.keys(skipped.filename).length} · binary files: ${Object.values(skipped.binary).reduce((a, b) => a + b, 0)}
- secret-pattern files excluded: ${security.excluded.length}${security.excluded.length ? ' (' + security.excluded.map((s) => s.path).join(', ') + ')' : ''}
- files flagged for manual review: ${security.review.length}

## Known limits

${index.meta.limitations.map((l) => `- ${l}`).join('\n')}

Regenerate: \`npm run graphify:surfaces\` · Query: \`node scripts/graphify/surface-query.cjs status|search|file|deps|impact|symbol|tests|db|routes|nav|gaps\`
`;
  fs.writeFileSync(path.join(OUT, 'PROJECT_INDEX.md'), summary);

  console.log(`project-index.json: ${files.length} files, ${symbols.length} symbols, ${importEdges.length} imports, ${calls.length} calls, HEAD ${git.head}`);
  return index;
}

function checkFreshness(index) {
  const changed = [];
  const deleted = [];
  for (const f of index.files) {
    const abs = path.join(ROOT, f.path);
    let text;
    try {
      text = fs.readFileSync(abs, 'utf8');
    } catch (_) {
      deleted.push(f.path);
      continue;
    }
    if (sha1(text) !== f.sha1) changed.push(f.path);
  }
  const git = gitInfo();
  return {
    index_head: index.meta.git.head,
    current_head: git.head,
    head_moved: index.meta.git.head !== git.head,
    dirty_paths: git.dirty,
    changed,
    deleted,
    fresh: !changed.length && !deleted.length && index.meta.git.head === git.head,
  };
}

module.exports = { build, checkFreshness, INDEX_FILE, ROOT };

if (require.main === module) build();
