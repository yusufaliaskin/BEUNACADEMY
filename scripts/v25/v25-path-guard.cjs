'use strict';

// PHYSICAL containment guard for the artifacts evidence tree (A02 W8, closes A04 W7-1 P2).
//
// W7 confinement used a pure `path.relative` string test. A04 measured that an NTFS junction
// (`mklink /J`, no admin, no developer mode) placed AT a flag-supplied path defeats it in both
// directions: a `--stagedir`/`--v25` junction shipped an external tree at exit 0, and an `--out`
// junction wrote the review ZIP physically outside `artifacts/`. Windows resolves reparse points
// transparently for every existsSync/readFileSync/mkdirSync, so a textual answer is not a
// containment guarantee.
//
// This module is the SINGLE place that decides "is this path physically inside <repo>/artifacts",
// imported by the packager, the contact-sheet producer and the device-capture helper so the three
// cannot drift — the same lesson as the shared personal-screen matcher (W5-1).
//
// Three checks, all required:
//   (a) lexical:   path.win32.relative(<repo>/artifacts, target) stays inside;
//   (b) reparse:   NO existing component below the artifacts root may be a symlink/junction
//                  (Node reports an NTFS junction as lstat().isSymbolicLink() === true);
//   (c) realpath:  realpathSync of the deepest EXISTING ancestor must sit inside
//                  realpathSync(<repo>/artifacts), compared case-insensitively via path.win32.
//
// Returns { ok, kind, reason } and NEVER throws for a merely-absent path: a target that does not
// exist yet (e.g. --out before the ZIP is written) is judged on its deepest existing ancestor.

const fs = require('node:fs');
const path = require('node:path');

function artifactsRoot(repoRoot = process.cwd()) {
  return path.resolve(repoRoot, 'artifacts');
}

/** Every path component from `root` (exclusive) down to `abs` (inclusive). */
function chainBelow(root, abs) {
  const rel = path.win32.relative(root, abs);
  if (rel === '' || rel.startsWith('..') || path.win32.isAbsolute(rel)) return [];
  const out = [];
  let cur = root;
  for (const seg of rel.split(/[\\/]+/).filter(Boolean)) {
    cur = path.join(cur, seg);
    out.push(cur);
  }
  return out;
}

function lstatOrNull(p) {
  try { return fs.lstatSync(p); } catch { return null; }
}

function realPath(p) {
  try { return fs.realpathSync(p); } catch { return null; }
}

/**
 * @returns {{ok:true}|{ok:false,kind:'lexical'|'root'|'reparse'|'real',reason:string}}
 */
function physicalInsideArtifacts(absTarget, repoRoot = process.cwd()) {
  const artRoot = artifactsRoot(repoRoot);
  const lex = path.win32.relative(artRoot, absTarget);
  if (lex !== '' && (lex.startsWith('..') || path.win32.isAbsolute(lex))) {
    return { ok: false, kind: 'lexical', reason: `resolves outside the artifacts tree: ${absTarget}` };
  }
  const artSt = lstatOrNull(artRoot);
  if (!artSt) return { ok: false, kind: 'root', reason: `artifacts root does not exist: ${artRoot}` };
  if (artSt.isSymbolicLink()) {
    return { ok: false, kind: 'root', reason: `the artifacts root itself is a junction/symlink: ${artRoot}` };
  }
  for (const comp of chainBelow(artRoot, absTarget)) {
    const st = lstatOrNull(comp);
    if (!st) break; // nothing deeper can exist
    if (st.isSymbolicLink()) {
      return { ok: false, kind: 'reparse', reason: `path component is a junction/symlink: ${comp}` };
    }
  }
  let deepest = absTarget;
  while (deepest && !lstatOrNull(deepest)) {
    const up = path.dirname(deepest);
    if (up === deepest) return { ok: false, kind: 'real', reason: `no existing ancestor for ${absTarget}` };
    deepest = up;
  }
  const realTarget = realPath(deepest);
  const realRoot = realPath(artRoot);
  if (realTarget === null) return { ok: false, kind: 'real', reason: `cannot resolve the real path of ${deepest}` };
  if (realRoot === null) return { ok: false, kind: 'real', reason: `cannot resolve the real path of ${artRoot}` };
  const rel = path.win32.relative(realRoot, realTarget);
  if (rel !== '' && (rel.startsWith('..') || path.win32.isAbsolute(rel))) {
    return { ok: false, kind: 'real', reason: `real path escapes the artifacts tree: ${realTarget} is not under ${realRoot}` };
  }
  return { ok: true };
}

module.exports = { physicalInsideArtifacts, artifactsRoot, chainBelow };
