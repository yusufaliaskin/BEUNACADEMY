#!/usr/bin/env node
'use strict';

// Query CLI over graphify-out/surfaces/project-index.json.
// Covers the surfaces Graphify's code graph does not model (SQL/RLS/RPC, native, docs, test links).
// For code discovery prefer the Graphify CLI: def, callers, callees, outline, importers, query, affected.

const fs = require('node:fs');
const { checkFreshness, INDEX_FILE } = require('./surface-index.cjs');

function load() {
  if (!fs.existsSync(INDEX_FILE)) {
    console.error('surface index yok. Önce çalıştır: npm run graphify:surfaces');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
}

const out = (lines) => console.log(lines.join('\n'));
const fileInfo = (index, p) => index.files.find((f) => f.path === p);

function reverseClosure(index, start) {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    for (const importer of index.importers[cur] || []) {
      if (!seen.has(importer)) {
        seen.add(importer);
        queue.push(importer);
      }
    }
  }
  seen.delete(start);
  return [...seen].sort();
}

const commands = {
  status(index) {
    const f = checkFreshness(index);
    out([
      `index head ${f.index_head} · current head ${f.current_head} · head_moved=${f.head_moved} · dirty=${f.dirty_paths}`,
      `indexed files ${index.files.length} · changed ${f.changed.length} · deleted ${f.deleted.length} · generated ${index.meta.generated_at}`,
      f.fresh ? 'FRESH' : 'STALE — çalıştır: npm run graphify:surfaces',
    ]);
    if (f.changed.length) out(['', 'changed:', ...f.changed.slice(0, 20).map((p) => `  ${p}`)]);
    if (f.deleted.length) out(['', 'deleted:', ...f.deleted.slice(0, 20).map((p) => `  ${p}`)]);
  },

  search(index, term) {
    const t = term.toLowerCase();
    const syms = index.symbols.filter((s) => s.name.toLowerCase().includes(t)).slice(0, 25);
    const files = index.files.filter((f) => f.path.toLowerCase().includes(t)).slice(0, 25);
    const routes = index.routes.filter((r) => r.url.toLowerCase().includes(t) || r.file.toLowerCase().includes(t));
    const db = [...index.supabase.tables, ...index.supabase.views, ...index.supabase.functions].filter((o) => o.name.includes(t));
    out([
      `symbols (${syms.length}${syms.length === 25 ? '+' : ''}):`,
      ...syms.map((s) => `  ${s.name} · ${s.kind}${s.exported ? ' · export' : ''} · ${s.file}:${s.line}`),
      `files (${files.length}${files.length === 25 ? '+' : ''}):`,
      ...files.map((f) => `  ${f.path} · ${f.surface} · ${f.lines}L`),
      `routes (${routes.length}):`,
      ...routes.map((r) => `  ${r.url || '/'} · ${r.kind} · ${r.file}`),
      `db objects (${db.length}):`,
      ...db.map((o) => `  ${o.name} · ${o.definedIn.join(', ')}`),
    ]);
  },

  file(index, target) {
    const f = fileInfo(index, target);
    if (!f) return out([`index'te yok: ${target}`]);
    const syms = index.symbols.filter((s) => s.file === target);
    const deps = index.imports.filter((i) => i.from === target && i.to);
    const callers = index.importers[target] || [];
    out([
      `${f.path} · ${f.surface} · ${f.lines} satır · ${f.bytes} bayt`,
      `semboller (${syms.length}): ${syms.map((s) => `${s.name}(${s.kind})`).join(', ') || '-'}`,
      `imports (${deps.length}): ${deps.map((d) => d.to).join(', ') || '-'}`,
      `importers (${callers.length}): ${callers.join(', ') || '-'}`,
    ]);
  },

  deps(index, target) {
    const edges = index.imports.filter((i) => i.from === target && i.to);
    const calls = index.calls.filter((c) => c.file === target && c.target);
    const grouped = new Map();
    for (const c of calls) grouped.set(c.target, (grouped.get(c.target) || 0) + 1);
    out([
      `imports (${edges.length}):`,
      ...edges.map((e) => `  ${e.to} · ${e.kind} · [${e.symbols.join(', ')}]`),
      `çağrılan dış semboller (${grouped.size} hedef dosya):`,
      ...[...grouped.entries()].map(([t, n]) => `  ${t} · ${n} çağrı`),
    ]);
  },

  impact(index, target) {
    const closure = reverseClosure(index, target);
    const closureSet = new Set([target, ...closure]);
    const tests = [...new Set(index.tests.links.filter((l) => closureSet.has(l.source)).map((l) => l.test))];
    const docs = index.docs.filter((d) => d.references.some((r) => closureSet.has(r)));
    const usage = index.supabase.usage.filter((u) => closureSet.has(u.file));
    out([
      `etki alanı: ${closure.length} dosya (transitive importers)`,
      ...closure.slice(0, 40).map((p) => `  ${p}`),
      closure.length > 40 ? `  … +${closure.length - 40}` : '',
      `testler (${tests.length}): ${tests.join(', ') || '-'}`,
      `dokümanlar (${docs.length}): ${docs.map((d) => d.path).join(', ') || '-'}`,
      `supabase kullanımı (${usage.length}): ${[...new Set(usage.map((u) => `${u.kind}:${u.name}`))].join(', ') || '-'}`,
    ].filter(Boolean));
  },

  symbol(index, name) {
    const decls = index.symbols.filter((s) => s.name === name);
    const sites = index.calls.filter((c) => c.callee === name);
    const byFile = new Map();
    for (const c of sites) {
      if (!byFile.has(c.file)) byFile.set(c.file, []);
      byFile.get(c.file).push(`${c.caller || '<top>'}@${c.line}`);
    }
    out([
      `bildirimler (${decls.length}):`,
      ...decls.map((d) => `  ${d.file}:${d.line} · ${d.kind}${d.exported ? ' · export' : ''}`),
      `çağrı zinciri (${sites.length} çağrı, ${byFile.size} dosya):`,
      ...[...byFile.entries()].map(([f, list]) => `  ${f} ← ${list.slice(0, 6).join(', ')}${list.length > 6 ? ` … +${list.length - 6}` : ''}`),
    ]);
  },

  tests(index, target) {
    const direct = index.tests.links.filter((l) => l.source === target);
    const viaClosure = index.tests.links.filter((l) => reverseClosure(index, target).includes(l.source));
    out([
      `doğrudan test (${direct.length}): ${direct.map((l) => l.test).join(', ') || '-'}`,
      `dolaylı (transitive importers üzerinden) (${viaClosure.length}): ${[...new Set(viaClosure.map((l) => l.test))].join(', ') || '-'}`,
    ]);
  },

  db(index, name) {
    const n = name.toLowerCase();
    const table = index.supabase.tables.find((t) => t.name === n);
    const view = index.supabase.views.find((v) => v.name === n);
    const fn = index.supabase.functions.find((f) => f.name === n);
    if (!table && !view && !fn) {
      const usageOnly = index.supabase.usage.filter((u) => u.name === n);
      return out([
        `tanım yok (mobil migration'larda): ${n}`,
        `kullanım (${usageOnly.length}): ${usageOnly.map((u) => `${u.file}:${u.line}`).join(', ') || '-'}`,
      ]);
    }
    const obj = table || view || fn;
    const policies = index.supabase.policies.filter((p) => p.table === n);
    const rls = index.supabase.rls_enabled.find((r) => r.name === n);
    const grants = index.supabase.grants.filter((g) => g.object === n);
    const usage = index.supabase.usage.filter((u) => u.name === n);
    out([
      `${n} · ${table ? 'table' : view ? 'view' : 'function'} · tanım: ${obj.definedIn.join(', ')}`,
      `RLS: ${rls ? rls.definedIn.join(', ') : 'kayıt yok'} · policy (${policies.length}): ${policies.map((p) => `${p.name}@${p.definedIn}`).join(' | ') || '-'}`,
      `grant (${grants.length}): ${grants.map((g) => `${g.privileges}→${g.grantee}@${g.definedIn}`).join(' | ') || '-'}`,
      `kullanım (${usage.length}): ${[...new Set(usage.map((u) => `${u.file}:${u.line}`))].slice(0, 30).join(', ') || '-'}`,
    ]);
  },

  routes(index, term) {
    const t = (term || '').toLowerCase();
    const routes = index.routes.filter((r) => !t || r.url.toLowerCase().includes(t) || r.file.toLowerCase().includes(t));
    out([`routes (${routes.length}):`, ...routes.map((r) => `  ${r.url || '/'} · ${r.kind}${r.group ? ' · ' + r.group : ''} · ${r.file}`)]);
  },

  nav(index, target) {
    const hits = index.navigation.filter((n) => n.target === target || n.target.includes(target));
    out([`navigation → ${target} (${hits.length}):`, ...hits.map((n) => `  ${n.file}:${n.line} · ${n.kind} · ${n.target}`)]);
  },

  gaps(index) {
    const unresolved = [...new Set(index.supabase.usage.filter((u) => u.defined === false).map((u) => `${u.kind}:${u.name}`))];
    out([
      'kapsanmayan / doğrulanamayan:',
      ...index.meta.limitations.map((l) => `  - ${l}`),
      `mobil migration'larda tanımı olmayan ama src'te kullanılan DB nesneleri (${unresolved.length}): ${unresolved.join(', ') || '-'}`,
      `doğrudan test import'u olmayan app kaynak dosyaları: ${index.tests.untested_by_import.length}`,
      `güvenlik incelemesi bayraklı dosyalar: ${index.meta.security_review.length}`,
      `ikili/medya dosyalar (indekslenmez): ${Object.values(index.meta.excluded.binary_by_extension).reduce((a, b) => a + b, 0)}`,
    ]);
  },
};

const [cmd, rawArg] = process.argv.slice(2);
// Git Bash (MSYS) rewrites arguments that start with "/" into absolute Windows paths.
const arg = rawArg ? rawArg.replace(/^[A-Za-z]:[\\/].*?[\\/]Git[\\/]/, '/') : rawArg;

if (!cmd || !commands[cmd]) {
  console.error('kullanım: node scripts/graphify/surface-query.cjs <status|search|file|deps|impact|symbol|tests|db|routes|nav|gaps> [arg]');
  process.exit(1);
}
commands[cmd](load(), arg);
