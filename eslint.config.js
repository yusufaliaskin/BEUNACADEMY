const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const globals = require('globals');

module.exports = defineConfig([
  expoConfig,
  {
    // Build output plus agent-generated QA evidence (`.argon/**`, `artifacts/**`)
    // is not app source. Excluding the paths keeps that noise out of the gate
    // without weakening a rule for any linted file.
    ignores: ['dist/*', '.expo/*', 'node_modules/*', 'coverage/*', '.argon/**', 'artifacts/**'],
  },
  {
    // Jest harness/config files execute in Node (CommonJS), not in the app runtime:
    // declare the Node environment so `require`/`module`/`__dirname`/`process` are
    // known globals here instead of relaxing `no-undef`.
    files: ['jest.config.js', 'jest.resolver.js', 'scripts/*.cjs', 'scripts/e2e/*.cjs'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.jest,
      },
    },
  },
  {
    // `jest.setup.js` also runs in Node, but declares its Jest global with its own
    // `/* global jest */` directive; adding `globals.jest` here would duplicate it
    // and raise `no-redeclare`.
    files: ['jest.setup.js'],
    languageOptions: {
      globals: globals.node,
    },
  },
]);
