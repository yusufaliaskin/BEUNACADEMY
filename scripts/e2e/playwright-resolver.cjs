#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * Attempt to load a Playwright package directory after verifying its manifest.
 * Returns null if the directory is missing, incomplete, or fails to load.
 */
function tryLoadPlaywrightDir(candidateDir) {
  if (!candidateDir) return null;
  const resolved = path.resolve(candidateDir);
  const pkgPath = path.join(resolved, 'package.json');
  if (!fs.existsSync(pkgPath)) return null;
  try {
    const mod = require(resolved);
    if (mod && typeof mod.chromium === 'object') {
      return mod;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Resolve Playwright from PW_PATH, standard node_modules, or validated npm _npx cache.
 */
function resolvePlaywright() {
  const errors = [];

  if (process.env.PW_PATH) {
    const fromEnv = tryLoadPlaywrightDir(process.env.PW_PATH);
    if (fromEnv) return fromEnv;
    errors.push(`PW_PATH (${process.env.PW_PATH}) missing package.json or failed to load`);
  }

  try {
    const direct = require('playwright');
    if (direct && typeof direct.chromium === 'object') {
      return direct;
    }
  } catch (err) {
    errors.push(`require('playwright'): ${err && err.code ? err.code : 'LOAD_FAILED'}`);
  }

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const npxDir = path.join(localAppData, 'npm-cache', '_npx');
  if (fs.existsSync(npxDir)) {
    const entries = fs.readdirSync(npxDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(npxDir, entry.name, 'node_modules', 'playwright');
      const loaded = tryLoadPlaywrightDir(candidate);
      if (loaded) return loaded;
    }
    errors.push(`no valid playwright package found under ${npxDir}`);
  } else {
    errors.push(`npx cache directory not found: ${npxDir}`);
  }

  throw new Error(
    `Playwright module not found. Set PW_PATH to a valid playwright package directory. (${errors.join('; ')})`,
  );
}

module.exports = { resolvePlaywright };
