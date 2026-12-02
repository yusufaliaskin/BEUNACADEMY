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

## Isolated local Expo Web preview

Use two PowerShell terminals from the project directory. The first creates a disposable SQLite database under the temporary directory and runs the loopback authority:

```powershell
$env:LOCALAPPDATA = Join-Path $env:TEMP 'BEUN-Academy-preview'
$env:BEUN_LOCAL_AUTHORITY_PORT = '18782'
$env:BEUN_LOCAL_AUTHORITY_WEB_ORIGIN = 'http://localhost:18081'
npx tsx scripts/run-local-authority-server.ts
```

If `tsx` fails with `uv_os_get_passwd returned ENOMEM` on this Windows environment, the same runner can be started in that terminal with Node's TypeScript transpiler hook instead:

```powershell
node -e "const ts=require('typescript'),fs=require('node:fs'),path=require('node:path'),{registerHooks}=require('node:module'); registerHooks({resolve(specifier,context,nextResolve){return nextResolve(specifier.startsWith('@/')?path.resolve('src',specifier.slice(2)):specifier,context)}}); require.extensions['.ts']=(m,p)=>m._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},fileName:p}).outputText,p); require('./scripts/run-local-authority-server.ts')"
```

In the second terminal, enable the development-only same-origin proxy and disable Expo's dotenv loading:

```powershell
$env:EXPO_NO_DOTENV = '1'
Remove-Item Env:EXPO_PUBLIC_SUPABASE_URL, Env:EXPO_PUBLIC_SUPABASE_ANON_KEY -ErrorAction SilentlyContinue
$env:BEUN_LOCAL_AUTHORITY_PROXY = '1'
$env:EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY = '1'
$env:BEUN_LOCAL_AUTHORITY_PORT = '18782'
$env:BEUN_LOCAL_AUTHORITY_WEB_ORIGIN = 'http://localhost:18081'
npx expo start --web --localhost --port 18081
```

Open `http://localhost:18081`. This development setup uses the isolated local authority; it does not require live Supabase credentials. Stop both terminals when finished. Accounts created here belong only to this disposable preview database.

## Architecture & Contracts
- Master docs: `docs/master/`
- Architecture & toolchain decisions: `docs/contracts/p00-architecture.md`
- Skills inventory: `docs/contracts/skills-inventory.md`
- Legacy archive manifest: `docs/contracts/archive-manifest.md`
- Continuation state: `.argon/CONTINUATION_STATE.md`
