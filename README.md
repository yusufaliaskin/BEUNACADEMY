# Beün Academy

Greenfield Expo / React Native / TypeScript / Expo Router mobile application.

## Prerequisites
- Node.js (verified v26.13.1) & npm (single package manager, `package-lock.json`)
- JDK 17 (`C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot`)
- Android SDK (`%LOCALAPPDATA%\Android\Sdk`)

## Setup
```bash
npm install
cp .env.example .env.local
```

## Scripts
- `npm run typecheck` — TypeScript check (`tsc --noEmit`)
- `npm run lint` — ESLint check
- `npm test` — Jest + React Native Testing Library
- `npm start` — Start Expo dev server
- `npm run android` — Build and run Android dev client

## Architecture & Contracts
- Master docs: `docs/master/`
- Architecture & toolchain decisions: `docs/contracts/p00-architecture.md`
- Skills inventory: `docs/contracts/skills-inventory.md`
- Legacy archive manifest: `docs/contracts/archive-manifest.md`
- Continuation state: `.argon/CONTINUATION_STATE.md`
