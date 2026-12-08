#!/usr/bin/env node
'use strict';

// Rebuilds graphify-out artifacts for the CURRENT repository snapshot.
// The external `graphify` CLI is not installed in this environment, so this uses the
// TypeScript Compiler API for AST extraction (imports / exports / re-exports) and emits
// NetworkX-compatible node-link JSON. Metrics are produced by scripts/graphify/analyze_graph.py.

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'graphify-out');
const EXTS = ['.ts', '.tsx', '.js', '.jsx'];

function walk(dir, acc) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) acc.push(full);
  }
  return acc;
}

const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');

function resolveSpecifier(fromAbs, spec) {
  let base;
  if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromAbs), spec);
  else return null; // external package

  const candidates = [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => path.join(base, 'index' + e))];
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch (_) {
      /* keep trying */
    }
  }
  return null;
}

function classify(abs) {
  const r = rel(abs);
  const parts = r.split('/'); // src, ...
  const seg = parts.slice(1);
  if (seg[0] === 'app') return { group: 'app', layer: 'route' };
  if (seg[0] === 'design-system') {
    const sub = seg.length > 2 ? seg[1] : 'root';
    return { group: `design-system:${sub}`, layer: 'design-system' };
  }
  if (seg[0] === 'features') return { group: `feature:${seg[1] ?? 'root'}`, layer: 'feature' };
  if (seg[0] === 'components') return { group: 'components', layer: 'shared-component' };
  if (seg[0] === 'providers') return { group: 'providers', layer: 'provider' };
  if (seg[0] === 'services') return { group: 'services', layer: 'service' };
  return { group: seg[0], layer: 'core' };
}

function hasModifier(node, kind) {
  return Boolean(node.modifiers && node.modifiers.some((m) => m.kind === kind));
}

function collectExports(sf) {
  const names = new Set();
  for (const stmt of sf.statements) {
    if (ts.isExportDeclaration(stmt)) {
      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) names.add(el.name.text);
      } else if (!stmt.exportClause) {
        names.add('*');
      }
      continue;
    }
    if (!hasModifier(stmt, ts.SyntaxKind.ExportKeyword)) continue;
    if (hasModifier(stmt, ts.SyntaxKind.DefaultKeyword)) {
      names.add('default');
      continue;
    }
    if (stmt.name && (ts.isIdentifier(stmt.name) || ts.isStringLiteral(stmt.name))) {
      names.add(stmt.name.text);
    }
  }
  return [...names];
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

function collectEdgeSpecs(sf) {
  const specs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      specs.push({ spec: stmt.moduleSpecifier.text, kind: 'import', symbols: importedSymbols(stmt.importClause) });
    } else if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const syms =
        stmt.exportClause && ts.isNamedExports(stmt.exportClause)
          ? stmt.exportClause.elements.map((el) => (el.propertyName || el.name).text)
          : ['*'];
      specs.push({ spec: stmt.moduleSpecifier.text, kind: 're-export', symbols: syms });
    }
  }
  return specs;
}

function countLines(text) {
  let n = 1;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

function main() {
  const files = walk(SRC, []).sort();
  const byAbs = new Map();
  const nodes = [];
  const edgeMap = new Map();

  for (const abs of files) {
    const text = fs.readFileSync(abs, 'utf8');
    const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, abs.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const exportsList = collectExports(sf);
    const { group, layer } = classify(abs);
    byAbs.set(abs, { exports: exportsList });
    nodes.push({
      id: rel(abs),
      label: path.basename(abs),
      group,
      layer,
      lineCount: countLines(text),
      exportCount: exportsList.length,
    });
    for (const e of collectEdgeSpecs(sf)) {
      const targetAbs = resolveSpecifier(abs, e.spec);
      if (!targetAbs) continue;
      const key = `${rel(abs)}\u0000${rel(targetAbs)}\u0000${e.kind}`;
      const existing = edgeMap.get(key);
      if (existing) {
        for (const s of e.symbols) if (!existing.symbols.includes(s)) existing.symbols.push(s);
      } else {
        edgeMap.set(key, { source: rel(abs), target: rel(targetAbs), kind: e.kind, symbols: [...e.symbols] });
      }
    }
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    n.inDegree = 0;
    n.outDegree = 0;
  }
  const links = [...edgeMap.values()].sort((a, b) => (a.source + a.target).localeCompare(b.source + b.target));
  for (const l of links) {
    if (nodeById.has(l.source)) nodeById.get(l.source).outDegree++;
    if (nodeById.has(l.target)) nodeById.get(l.target).inDegree++;
  }

  let gitHead = 'unknown';
  try {
    gitHead = execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch (_) {
    /* no git available */
  }

  const appFiles = nodes.filter((n) => n.layer === 'route');
  const dsFiles = nodes.filter((n) => n.layer === 'design-system');
  const featureModules = new Set(nodes.filter((n) => n.layer === 'feature').map((n) => n.group));

  const graph = {
    directed: true,
    multigraph: false,
    graph: {
      tool_status: 'AST_EQUIVALENT_GRAPH_GENERATED',
      graphify_cli_installed: false,
      generator: `TypeScript ${ts.version} Compiler AST + NetworkX`,
      generated_at: new Date().toISOString(),
      git_head: gitHead,
      total_src_files: nodes.length,
      total_app_files: appFiles.length,
      total_design_system_files: dsFiles.length,
      total_feature_modules: featureModules.size,
    },
    nodes,
    links,
  };

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'graph.json'), JSON.stringify(graph));

  writeRouteTree(files, nodeById);
  writeDesignSystemInventory(nodes, links);
  writeStyleAudit(files, nodeById);

  console.log(`graph.json: ${nodes.length} nodes, ${links.length} edges, HEAD ${gitHead}`);
}

function writeRouteTree(files, nodeById) {
  const appFiles = files.filter((abs) => rel(abs).startsWith('src/app/')).sort();
  const entries = appFiles.map((abs) => {
    const r = rel(abs);
    const text = fs.readFileSync(abs, 'utf8');
    const seg = r.split('/').slice(2);
    const fileName = seg[seg.length - 1];
    const base = fileName.replace(/\.(tsx|ts)$/, '');
    const groups = seg.filter((s) => s.startsWith('(') && s.endsWith(')'));
    const staticSeg = seg.filter((s) => !s.startsWith('(') && !s.startsWith('+') && !s.startsWith('_') && !/\.(tsx|ts)$/.test(s));
    const isLayout = base === '_layout';
    const isSpecial = base.startsWith('+');
    const isDynamic = staticSeg.some((s) => s.startsWith('['));
    const kind = isLayout ? 'layout' : isSpecial ? 'special' : isDynamic ? 'dynamic' : 'screen';
    const urlSegs = staticSeg.map((s) => (s === 'index' ? '' : s.replace(/^\[\.\.\.(\w+)\]$/, '*$1').replace(/^\[(\w+)\]$/, ':$1'))).filter(Boolean);
    const urlPath = '/' + urlSegs.join('/');
    const signals = {
      usesScreen: /<Screen\b|from ['"][^'"]*Screen['"]/.test(text),
      usesHeader: /ScreenHeader|<H[12]\b/.test(text),
      usesBackButton: /BackButton|router\.back/.test(text),
      usesRefreshControl: /RefreshControl/.test(text),
      usesSkeleton: /Skeleton/.test(text),
      usesEmptyState: /EmptyState/.test(text),
      usesErrorState: /ErrorState/.test(text),
      usesOfflineBanner: /OfflineBanner/.test(text),
      usesModal: /<Modal\b/.test(text),
    };
    return {
      file: r,
      url: `${isLayout ? '[layout] ' : isSpecial ? '[special] ' : ''}${groups.length ? '/' + groups.join('/') : ''}${urlPath}`,
      kind,
      routeGroup: groups[0] ?? null,
      lineCount: countLines(text),
      signals,
    };
  });
  fs.writeFileSync(path.join(OUT, 'route-tree.json'), JSON.stringify(entries, null, 0));
}

function writeDesignSystemInventory(nodes, links) {
  const ds = nodes.filter((n) => n.layer === 'design-system');
  const byTarget = new Map();
  for (const l of links) {
    if (!byTarget.has(l.target)) byTarget.set(l.target, []);
    byTarget.get(l.target).push(l.source);
  }
  const entries = ds.map((n) => ({
    file: n.id,
    subGroup: n.group,
    lineCount: n.lineCount,
    exportCount: n.exportCount,
    directConsumerCount: (byTarget.get(n.id) || []).length,
    directConsumers: (byTarget.get(n.id) || []).slice(0, 20),
  }));
  fs.writeFileSync(path.join(OUT, 'design-system-inventory.json'), JSON.stringify(entries, null, 0));
}

const PLATFORM_VARIANTS = /\.(android|ios|web|native)\.(tsx|ts)$/;

function writeStyleAudit(files, nodeById) {
  const exportOwners = new Map();
  const rawModal = [];
  const hardcodedShadows = [];
  const hardcodedColors = [];
  const screensWithoutScreen = [];
  const screensWithoutHeader = [];

  for (const abs of files) {
    const r = rel(abs);
    const text = fs.readFileSync(abs, 'utf8');
    const info = nodeById.get(r);
    if (!info) continue;

    // duplicate exports: ignore legit platform variants (.android/.ios/.web)
    if (!PLATFORM_VARIANTS.test(r)) {
      const re = /export\s+(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z0-9_]+)/g;
      let m;
      while ((m = re.exec(text))) {
        if (!exportOwners.has(m[1])) exportOwners.set(m[1], []);
        if (!exportOwners.get(m[1]).includes(r)) exportOwners.get(m[1]).push(r);
      }
    }

    if (/<Modal\b/.test(text)) rawModal.push(r);
    if (/shadow(?:Color|Offset|Radius|Opacity)\s*[:=]/.test(text) && /#[0-9a-fA-F]{3,8}/.test(text)) hardcodedShadows.push(r);
    const colorHits = (text.match(/#[0-9a-fA-F]{6}\b/g) || []).filter((c) => !/^#(?:ffffff|000000)$/i.test(c));
    if (colorHits.length) hardcodedColors.push({ file: r, count: colorHits.length, sample: [...new Set(colorHits)].slice(0, 5) });

    if (info.layer === 'route' && !/_layout|\+/.test(r)) {
      if (!/ScreenContainer|from ['"][^'"]*primitives['"]/.test(text) && !/<Screen\b/.test(text)) screensWithoutScreen.push(r);
      if (!/ScreenHeader/.test(text)) screensWithoutHeader.push(r);
    }
  }

  const exactDuplicateExportNames = [...exportOwners.entries()]
    .filter(([, owners]) => owners.length > 1)
    .map(([name, owners]) => ({ name, files: owners }));

  const audit = {
    exactDuplicateExportNames,
    filesWithRawModal: rawModal,
    filesWithHardcodedShadows: hardcodedShadows,
    filesWithHardcodedColorsCount: hardcodedColors.length,
    hardcodedColors,
    screensWithoutScreenPrimitive: screensWithoutScreen,
    screensWithoutHeaderPrimitive: screensWithoutHeader,
  };
  fs.writeFileSync(path.join(OUT, 'duplicate-and-style-audit.json'), JSON.stringify(audit, null, 0));
}

main();
