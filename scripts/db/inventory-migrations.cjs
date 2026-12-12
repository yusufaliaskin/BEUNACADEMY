#!/usr/bin/env node
/*
 * Read-only inventory of supabase/migrations/*.sql.
 * Extracts declarations (tables, functions, policies, indexes, grants, triggers,
 * views, types, storage bucket inserts) plus per-file sha256.
 * Usage: node scripts/db/inventory-migrations.cjs [--json]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..', '..');
const dir = path.join(root, 'supabase', 'migrations');
const outPath = path.join(root, 'artifacts', 'verification', 'hosted-migration-manifest', 'migration-inventory.json');

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

function stripComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');
}

function collect(re, text, group) {
  const out = [];
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let m;
  while ((m = g.exec(text))) {
    out.push((group ? m[group] : m[0]).replace(/\s+/g, ' ').trim().toLowerCase());
  }
  return out;
}

const items = [];
for (const file of files) {
  const full = path.join(dir, file);
  const raw = fs.readFileSync(full, 'utf8');
  const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
  const sql = stripComments(raw).toLowerCase();
  const versionMatch = file.match(/^(\d{4,}|v\d+[a-z]*_[^.]+)/);
  items.push({
    file,
    version: versionMatch ? versionMatch[1] : file.replace(/\.sql$/, ''),
    bytes: Buffer.byteLength(raw),
    lines: raw.split('\n').length,
    sha256,
    tables: [...new Set(collect(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:([a-z_]+\.)?[a-z_"]+|public\.[a-z_]+|auth\.[a-z_]+)/, sql, 1))],
    functions: [...new Set(collect(/create\s+(?:or\s+replace\s+)?function\s+(?:[a-z_]+\.)?([a-z_0-9]+)\s*\(/, sql, 1))],
    policies: [...new Set(collect(/create\s+policy\s+"?([a-z_0-9]+)"?\s+on\s+(?:[a-z_]+\.)?([a-z_0-9]+)/, sql, 0))],
    rlsEnable: [...new Set(collect(/alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:[a-z_]+\.)?([a-z_0-9]+)\s+enable\s+row\s+level\s+security/, sql, 1))],
    rlsDisable: [...new Set(collect(/alter\s+table\s+(?:[a-z_]+\.)?([a-z_0-9]+)\s+disable\s+row\s+level\s+security/, sql, 1))],
    indexes: [...new Set(collect(/create\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?([a-z_0-9]+)/, sql, 1))],
    indexDefs: [...new Set(collect(/create\s+unique\s+index\s+(?:if\s+not\s+exists\s+)?[a-z_0-9]+\s+on\s+([a-z_]+\.)?([a-z_0-9]+)/, sql, 2))],
    uniqueIndexes: [...new Set(collect(/create\s+unique\s+index\s+(?:if\s+not\s+exists\s+)?[a-z_0-9]+\s+on\s+([a-z_]+\.)?([a-z_0-9]+)/, sql, 2))],
    grants: [...new Set(collect(/grant\s+[a-z_,\s()]+?\s+on\s+([a-z_]+\.)?([a-z_0-9]+)\s+to\s+([a-z_ ,]+)/, sql, 0).map((s) => s.replace(/\s+/g, ' ')))],
    triggers: [...new Set(collect(/create\s+trigger\s+([a-z_0-9]+)\s+(?:before|after|instead\s+of)?[^;]*?\s+on\s+([a-z_]+\.)?([a-z_0-9]+)/, sql, 1))],
    types: [...new Set(collect(/create\s+type\s+(?:[a-z_]+\.)?([a-z_0-9]+)/, sql, 1))],
    views: [...new Set(collect(/create\s+(?:or\s+replace\s+)?(?:view|materialized\s+view)\s+(?:[a-z_]+\.)?([a-z_0-9]+)/, sql, 1))],
    buckets: [...new Set(collect(/insert\s+into\s+storage\.buckets[^;]*?'([a-z_0-9-]+)'/, sql, 1))],
    alterTable: [...new Set(collect(/alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:[a-z_]+\.)?([a-z_0-9]+)/, sql, 1))],
    dropTables: [...new Set(collect(/drop\s+table\s+(?:if\s+exists\s+)?(?:[a-z_]+\.)?([a-z_0-9]+)/, sql, 1))],
    drops: [...new Set(collect(/drop\s+(?:function|policy|index|type|view)\s+(?:if\s+exists\s+)?([a-z_0-9.]+)/, sql, 1))],
    securityDefiner: /security\s+definer/.test(sql),
    searchPathPinned: /set\s+search_path/.test(sql),
  });
}

const summary = {
  generatedAt: new Date().toISOString(),
  count: items.length,
  migrations: items,
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(summary, null, 2));

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  for (const it of items) {
    console.log(`\n## ${it.file}  (${it.lines} lines, sha256 ${it.sha256.slice(0, 12)}…)`);
    for (const key of ['tables', 'functions', 'policies', 'rlsEnable', 'uniqueIndexes', 'triggers', 'types', 'views', 'buckets', 'dropTables', 'drops']) {
      if (it[key].length) console.log(`  ${key}: ${it[key].join(', ')}`);
    }
    if (it.securityDefiner && !it.searchPathPinned) console.log('  !! SECURITY DEFINER without SET search_path');
  }
  console.log(`\nWrote ${outPath}`);
}
