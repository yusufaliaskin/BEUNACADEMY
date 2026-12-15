# 09 — Antigravity Skills, Toolchain Inventory & Optimization Plan

- **Audit Date:** 2026-12-14
- **Role:** A06 — Antigravity Toolchain, Skills, Efficiency & Project Knowledge Map Analyst (V18 Phase 01, Discovery & Planning ONLY)
- **Host Environment:** Windows 11 Pro `10.0.22631` · 12th Gen Intel Core i7-1265U (10 cores / 12 logical) · **15.65 GB RAM total / 4.23 GB free** at measurement time · PowerShell 5.1
- **Constraint:** Strictly read-only discovery — zero tools installed, zero configs mutated, zero secrets printed, zero fabricated token/credit savings.

---

## 1. Actual Installed Inventory on This Machine (Verified 2026-12-14)

### 1.1 Skill Directories Across Platforms

| Scope / Directory | Status | Count | Verified Contents |
|---|---|---:|---|
| Workspace `.agents/skills/` | **Missing** | 0 | None (clean project root) |
| Workspace `.agent/skills/` | **Missing** | 0 | None |
| Global `~/.gemini/config/skills/` (Antigravity IDE + CLI) | Exists | 2 | `codex-cli-orchestrator`, `universal-engineering-toolchain` (SHA-256 `27f9d962...`) |
| Built-in `~/.gemini/antigravity/builtin/skills/` | Exists | 18 | `agy-customizations`, `antigravity_guide`, `automation`, `conversations`, `generative_ui`, `mcp-app-development`, `migrate-agent-settings`, `migrate-workflows`, `native_swarm`, `native_swarm_coordination`, `native_swarm_sizing`, `permissioned-github`, `plugin`, `run-workflow`, `swarm_monitor`, `swarm_narrator`, `swarm_pane`, `ui-plugin-navigation` |
| Shared `~/.agents/skills/` (Codex / cross-agent) | Exists | 2 | `reverse-engineer-anything`, `universal-engineering-toolchain` |
| Shared `~/.ai-toolchain/skills/` (Local staging & sync) | Exists | 4 | `expo-project-structure`, `supabase`, `supabase-postgres-best-practices`, `universal-engineering-toolchain` (plus `staging/expo-skills`, `staging/supabase-agent-skills`, `tools/audit/{fastsh-v1.4.3,rtk-v1.3.0}`) |
| Codex `~/.codex/skills/` | Exists | 6 | `.system`, `karpathy-clean-code`, `subagent-splitter`, `superpowers`, `token-efficiency`, `token-saver` |
| Qoder `~/.qoder/skills/` | Exists | 68 | Extensive local library already on disk: **17 `expo-*` skills** (`expo-animation`, `expo-data-fetching`, `expo-design-system`, `expo-dev-client`, `expo-module`, `expo-native-ui`, `expo-project-structure`, `expo-router`, `expo-ui`, `expo-upgrade`, etc.), `react-native-best-practices`, `vercel-react-native-skills`, `supabase`, `supabase-postgres-best-practices`, `mobile-app-debugging`, `mobile-ui-standards`, `Mobile-Testing-Frameworks`, `security-review`, `code-review`, `webapp-testing`, etc. |
| `~/.claude/skills/` | **Missing** | 0 | None |

### 1.2 Installed Antigravity Plugins (`~/.gemini/config/plugins/` — 35 Total)

All 35 plugins are present under `~/.gemini/config/plugins/` (`config.json` shows `swarm: enabled=True`, `n8n-skills: enabled=False`, remaining 33 configured). **Directly relevant to BEÜN Academy:**

| Plugin | Skills Included | MCP Config | Hooks | Relevance to BEÜN Academy |
|---|---|---:|---:|---|
| **`superpowers`** | 15 (`brainstorming`, `systematic-debugging`, `test-driven-development`, `verification-before-completion`, `writing-plans`, `executing-plans`, `requesting-code-review`, `receiving-code-review`, `finishing-a-development-branch`, etc.) | No | No | **HIGH** — TDD, debugging, verification discipline |
| **`supabase`** | 2 (`supabase`, `supabase-postgres-best-practices`) | Yes | No | **HIGH** — Postgres RLS/RPC, migrations, query tuning |
| **`android-cli-plugin`** | 3 (`compose-preview`, `device-hub`, `references`) | No | No | **HIGH** — Android build/device diagnostics |
| **`chrome-devtools-plugin`** | 6 (`a11y-debugging`, `chrome-devtools`, `cookie-debugging`, `debug-optimize-lcp`, `memory-leak-debugging`, `troubleshooting`) | No | No | **MEDIUM-HIGH** — Expo Web visual/a11y/perf QA |
| **`cloudflare`** | 24 (`wrangler`, `workers-best-practices`, `cloudflare`, `web-perf`, etc.) | Yes | No | **MEDIUM** — Promo/landing web & Free-tier constraints |
| **`context7`** | 1 (`context7-mcp`) | Yes | No | **MEDIUM** — Version-pinned Expo 58 / RN 0.88 / Supabase docs |
| **`figma`**, **`firebase`**, **`coderabbit`** | Yes | Yes (except firebase) | No | **LOW-MEDIUM** — Firebase only when FCM push is approved |

### 1.3 MCP Servers & Hooks (`~/.gemini/config/`)

- **`~/.gemini/config/mcp_config.json`:** Empty (`mcpServers` not configured globally; MCP servers are supplied per-plugin where enabled).
- **`~/.gemini/config/hooks.json`:** Contains `coucou` key only.
- **Note on `list_plugin_accounts`:** Calling `list_plugin_accounts` timed out waiting for interactive permission approval (60s); per rules, no circumvention was attempted. Auth status of individual plugin MCPs must be verified interactively by the user in the Plugins Manager if a hosted MCP action is later requested.

### 1.4 Installed CLI Tools (Verified via PowerShell 5.1)

| Tool | Status | Exact Path | Verified Version |
|---|---|---|---|
| `graphify` | **FOUND** (not on PATH) | `C:\Users\yusuf\.local\bin\graphify.exe` | `graphify 0.9.129` |
| `rtk` | **FOUND** (not on PATH) | `C:\Users\yusuf\.local\bin\rtk.exe` | `rtk 1.3.0` |
| `fd` | **FOUND** (PATH) | `...\WinGet\Packages\sharkdp.fd_...\fd.exe` | `fd 10.5.2` |
| `jq` | **FOUND** (PATH) | `...\WinGet\Packages\jqlang.jq_...\jq.exe` | `jq-1.8.2` |
| `ast-grep` (`sg`) | **FOUND** (PATH) | `C:\Users\yusuf\AppData\Roaming\npm\ast-grep.ps1` | `ast-grep 0.51.4` |
| `uv` | **FOUND** (PATH) | `...\WinGet\Links\uv.exe` | `uv 0.13.13` |
| `adb` (Android SDK) | **FOUND** | `C:\Users\yusuf\AppData\Local\Android\Sdk\platform-tools\adb.exe` | `1.0.41` |
| `adb` (PATH via scrcpy) | **FOUND** (PATH) | `...\WinGet\Packages\Genymobile.scrcpy_...\adb.exe` | `1.0.41` |
| `pg_dump` (portable) | **FOUND** (repo-local) | `artifacts\tools\postgresql-17.12-portable\verified-17.12-4\pgsql\bin\pg_dump.exe` | `PostgreSQL 17.12` |
| `node` / `npm` / `python` | **FOUND** (PATH) | Standard system paths | `v26.13.1` / `11.20.0` / `3.12.10` |
| `rg` (ripgrep) | **MISSING** | — | Not on PATH (note: Graphify cross-checks with `rg` when available) |
| `fastsh` | **MISSING** (binary) | Source audited at `~/.ai-toolchain/tools/audit/fastsh-v1.4.3` | Not compiled/installed |
| `serena` | **MISSING** | — | Not installed |
| `gh` (GitHub CLI) | **MISSING** | — | Not installed |
| `supabase` CLI | **MISSING** (PATH) | — | Not on PATH (previously used via `npx` / CLI 3.6.0) |

---

## 2. Measured Baseline Diagnostics (Actual Host Measurements)

All measurements were executed read-only on this Windows 11 host (`i7-1265U`, `4.23 GB` free RAM) on 2026-12-14 against the BEÜN Academy repository (`bb68eb3`). **Zero token/credit savings are fabricated.**

| Operation | Exact Command | Latency (ms) | Output Size (bytes) | Observation / Tradeoff |
|---|---|---:|---:|---|
| Surface status check | `node scripts/graphify/surface-query.cjs status` | 1,062 | ~680 | Detects 5-commit / 10-file staleness immediately |
| Surface DB lookup | `node scripts/graphify/surface-query.cjs db courses` | 266 | 2,307 | Fast RLS/table/caller summary (bug: no-arg `db` crashes) |
| Surface gaps report | `node scripts/graphify/surface-query.cjs gaps` | 304 | 1,236 | Lists exact static-analysis blind spots |
| Graphify god-nodes | `graphify.exe god-nodes --top 10` | 4,261 | 292 | High cold-start (~4.3s), tiny context footprint |
| Graphify BFS query | `graphify.exe query "release manifest apk update verification" --budget 600 --depth 2` | 2,439 | 2,276 | Bounded output; flags truncation (15/187 nodes) explicitly |
| Graphify symbol def | `graphify.exe def parseReleaseManifest` | 736 | 122 | **96.6% fewer bytes** than full file read (122 B vs 3,578 B), +710 ms latency |
| Raw file read | `Get-Content src\features\updates\domain\releaseManifest.ts -Raw` | 26 | 3,578 | Fastest when you already know the exact file |
| Raw `git log --stat` | `git log -n 10 --stat` | 108 | 12,198 | Verbose diffstat |
| RTK `git log` | `rtk.exe git log -n 10` | 166 | 3,497 | **71.3% fewer bytes** on git log output, +58 ms latency |
| RTK CLI help | `rtk.exe --help` | 71 | 7,153 | Very low startup overhead (Rust native binary) |

**Key Memory Constraint:** With only **4.23 GB RAM free** on a 15.65 GB host (and Gradle/Metro/Chromium easily consuming 3–6 GB during builds/QA), **heavy background daemons and language-server MCPs (e.g., Serena, local LLM proxies, parallel indexers) must NOT be run concurrently with Gradle or Playwright**. Zero-daemon CLIs (`graphify`, `surface-query.cjs`, `rtk`, `fd`, `jq`, `ast-grep`) are strongly preferred.

---

## 3. Evaluation of Antigravity-Native Skills & Optimization Ecosystem (V18 §05.3 Criteria)

> **Source Transparency:** `search_web` timed out waiting for interactive user permission (60s). Per `universal-engineering-toolchain` and agent guidelines, no web-fetch workaround was used. Every repo license, description, and check date below comes from verified local first-party files (`~/.ai-toolchain/reports/core-repos.json` [checked 2026-12-13 UTC], `~/.ai-toolchain/reports/platforms.md` [checked 2026-12-13], `~/.gemini/antigravity/builtin/skills/{antigravity_guide,agy-customizations}`, and installed `~/.gemini/config/plugins/*`). Items without local metadata are explicitly marked **`[UNVERIFIED_LIVE_WEB]`**.

### 3.1 Taxonomy & V18 §05.3 Evaluation Matrix

Criteria: **Type** (Agent Skill / MCP / CLI / Framework / Reference Repo), **License & Maintenance**, **Windows Compat**, **Antigravity/Gemini/Swarm Compat**, **Security & Overhead**, **Free & Reversible**, **BEÜN Academy Verdict**.

| Tool / Source | Category | License / Evidence | Win | AGY/Swarm | Overhead / Security | Verdict for BEÜN Academy |
|---|---|---|---:|---:|---|---|
| **`antigravity.google/docs/skills`** & **`agy-customizations`** | Official Docs / Built-in Skill | First-party Google (bundled in `builtin/skills/`) | Yes | Native | Zero overhead; progressive disclosure (frontmatter only until activated) | **ADOPT (Mandatory)** — Canonical spec for `.agents/skills/` & `~/.gemini/config/skills/` |
| **`google/skills`**, **`agentskills.io`**, **`skills.sh`** | Reference Registry / Spec | `[UNVERIFIED_LIVE_WEB]` (open `SKILL.md` ecosystem) | Yes | High (`SKILL.md` standard) | Review every `SKILL.md` & script before adopting (prompt-injection risk) | **REFERENCE ONLY** — Vet individual skills; never bulk-install |
| **`obra/superpowers`** | Agent Skill Suite / Framework | Already installed as Antigravity plugin (`~/.gemini/config/plugins/superpowers`, 15 skills) | Yes | Native Plugin | Low (progressive disclosure); zero daemon | **ADOPT (Already Installed)** — Use `systematic-debugging`, `test-driven-development`, `verification-before-completion` |
| **`addyosmani/agent-skills`** | Agent Skill Reference Repo | `[UNVERIFIED_LIVE_WEB]` | Yes | High (`SKILL.md`) | Low if cherry-picked; audit before copy | **EVALUATE / CHERRY-PICK** — Useful for web perf/UX patterns, not required for Phase 01 |
| **`expo/skills`** | First-Party Agent Skills | Already staged in `~/.ai-toolchain/staging/expo-skills` & installed in `~/.qoder/skills/expo-*` (17 skills) | Yes | High (`SKILL.md` portable to `.agents/skills/`) | Zero daemon; high domain fit for Expo 58 / RN 0.88 | **ADOPT (Selective Reuse)** — Copy/sync vetted `expo-router`, `expo-module`, `expo-dev-client`, `expo-design-system` to Antigravity |
| **`supabase/agent-skills`** | First-Party Agent Skills | Already installed in Antigravity plugin `supabase` (`supabase`, `supabase-postgres-best-practices`) & `~/.ai-toolchain/skills/` | Yes | Native Plugin | Zero daemon for skills; MCP requires explicit auth | **ADOPT (Already Installed)** — Mandatory for A02 DB/RLS/RPC work |
| **`cloudflare/skills`** | First-Party Agent Skills | Apache-2.0 (`core-repos.json`, updated 2026-12-10); already installed in Antigravity plugin `cloudflare` (24 skills) | Yes | Native Plugin | Zero daemon for skills | **ADOPT (Already Installed)** — Use only for promo/web-surface constraints |
| **`Graphify`** (`Graphify-Labs/graphify`) | Local CLI Code Graph | Apache-2.0 (`core-repos.json`, 2026-12-12); installed `0.9.129` + `tree-sitter-sql` | Yes | High (CLI + `AGENTS.md`) | 0 API tokens in `--code-only`; 0 daemon; 0.7–4.3s/query | **ADOPT (Primary)** — Already wired; pair with `surface-query.cjs` |
| **`RTK`** (Rust Token Killer) | Local CLI Output Filter | Installed `1.3.0` (`C:\Users\yusuf\.local\bin\rtk.exe`), audited in `~/.ai-toolchain/tools/audit/rtk-v1.3.0` | Yes | High (explicit CLI invocation) | Tiny native binary (~71–166ms), 0 daemon; 71.3% measured reduction on `git log` | **ADOPT (Opt-in CLI)** — Use for verbose `git`/`ls`/`test` logs; never wrap security/verification gates where exact output is required |
| **`FastSH`** | Local Agent Shell CLI | Source audited at `~/.ai-toolchain/tools/audit/fastsh-v1.4.3`; binary **not** built/installed | Yes (Rust `runner_win.rs`) | Medium (replaces shell) | Adds another shell layer; overlaps PowerShell + `rtk` + `fd` | **DEFER / DO NOT INSTALL** — Avoid parallel shell/compression layers per `universal-engineering-toolchain` |
| **`Context Mode`** (`mksglu/context-mode`) | Plugin / Sandbox + FTS5 | `NOASSERTION` license (`core-repos.json`, 2026-12-13) | Verify | Medium (Gemini CLI listed; AGY IDE unverified) | License unclear; adds SQLite sandbox layer | **HOLD / DO NOT INSTALL** — Unclear license (`NOASSERTION`) + overlaps `rtk`/Graphify |
| **`Caveman`** (`JuliusBrussee/caveman`) | Skill + Local Proxy | Apache-2.0 (`core-repos.json`, 2026-12-08) | Verify | Medium | Local proxy adds complexity; terse output can degrade exact error/audit precision | **DO NOT ADOPT** — Unsuitable for evidence-strict verification & audit reports |
| **`Headroom`** (`headroomlabs-ai/headroom`) | Library / Proxy / MCP | Apache-2.0 (`core-repos.json`, 2026-12-13) | Verify | Medium (MCP/proxy) | Extra local proxy/MCP process on 4.23 GB free RAM host | **DEFER** — Avoid background compression proxies; use bounded Graphify + `rtk` first |
| **`Serena`** (`oraios/serena`) | Semantic LSP MCP Toolkit | `NOASSERTION` license (`core-repos.json`, 2026-12-11); not installed | Medium | Medium (MCP) | High RAM (spawns TS/Kotlin/Python LSPs) on 4.23 GB free RAM host | **DO NOT INSTALL** — Heavy RAM overhead + overlaps Graphify + unclear license |
| **`jCodeMunch`** (`jgravelle/jcodemunch-mcp`) | Symbol-Level MCP | `NOASSERTION` license (`core-repos.json`, 2026-12-13: free non-commercial only) | Verify | Medium (MCP) | Commercial license restriction; duplicates Graphify `def`/`outline` | **DO NOT INSTALL** — License restriction + redundant with Graphify |
| **`Context7`** (`upstash/context7`) | Remote Docs MCP + Skill | MIT (`platforms.md`, 2026-12-12); already installed as Antigravity plugin `context7` | Yes | Native Plugin | Sends query externally (public docs only — never send private code); rate-limited anonymously | **ADOPT (Conditional)** — Use only for public Expo 58 / RN 0.88 / Supabase API docs |
| **`DeepWiki`** (`AsyncFuncAI/deepwiki-open`) | Reference Repo / Remote MCP | MIT (`platforms.md`, 2026-11-26) | Verify | Low-Medium | Remote service sends repo/query externally; local mode needs LLM/API | **REFERENCE ONLY** — Never point at private code; unnecessary for local BEÜN repo |
| **`Playwright CLI`** (`@playwright/test` / Chromium) | Browser Automation CLI | Already used across `scripts/e2e/*.cjs` (`chromium` + `@axe-core/playwright`) | Yes | High (CLI) | Heavy RAM during Chromium runs — run serially, never alongside Gradle | **ADOPT (Existing)** — Keep existing `scripts/e2e/` harnesses + `chrome-devtools-plugin` skills |

---

## 4. Mandatory Domain-Specific Skill Routing Table (Swarm Roles A01–A06)

Every role MUST load `universal-engineering-toolchain` as baseline and apply Graphify-first discovery (`def` → `callers`/`callees` → `outline` → `importers` → `surface-query.cjs`) before broad file reads.

| Role | Domain Ownership | Primary Installed Antigravity Skills / Plugins | Recommended Local Reuse (Post-Discovery Phase) | Prohibited / Out-of-Scope Tools |
|---|---|---|---|---|
| **A01 — Frontend / UI / Design System** | `src/app/`, `src/features/*/ui`, `src/design-system/`, `src/localization/`, tablet & motion | `universal-engineering-toolchain`, `superpowers:test-driven-development`, `superpowers:verification-before-completion`, `chrome-devtools-plugin:a11y-debugging` | Vetted `expo-router`, `expo-design-system`, `expo-animation`, `react-native-best-practices` (from local `~/.qoder/skills/` / `~/.ai-toolchain/staging/expo-skills`) | Serena, Caveman, live DB mutations |
| **A02 — Backend / Supabase / Migrations** | `supabase/migrations/`, `supabase/functions/`, `scripts/db/`, RLS/RPC/grants | `universal-engineering-toolchain`, `supabase:supabase`, `supabase:supabase-postgres-best-practices`, `superpowers:systematic-debugging` | Existing PGlite + portable PG 17.12 harnesses (`replay-to-real-pg.cjs`, `test-restore-parity.cjs`) | Paid LLM indexing, unapproved hosted writes |
| **A03 — Android Native / Build / Updates** | `app.config.ts`, `plugins/`, `modules/beun-*`, `src/features/updates/`, APK verification | `universal-engineering-toolchain`, `android-cli-plugin:*`, `superpowers:verification-before-completion` | Vetted `expo-module`, `expo-dev-client`, `mobile-app-debugging` (from local `~/.qoder/skills/`) | Concurrent Gradle + Chromium/LSP daemons |
| **A04 — Security / QA / Adversarial Audit** | Security audits, E2E/a11y harnesses, contract guards, migration security | `universal-engineering-toolchain`, `superpowers:systematic-debugging`, `superpowers:requesting-code-review`, `chrome-devtools-plugin:a11y-debugging` | Vetted `security-review`, `code-review`, `Mobile-Testing-Frameworks` (from local `~/.qoder/skills/`) | RTK output-stripping on security gate evidence |
| **A05 — Release / Distribution / Docs** | `docs/`, `CHANGELOG.md`, `releaseManifest.ts`, GitHub Releases, Cloudflare promo constraints | `universal-engineering-toolchain`, `cloudflare:cloudflare`, `cloudflare:wrangler`, `superpowers:verification-before-completion` | `context7` (public GitHub Releases / Cloudflare docs only) | Unapproved publication or signing |
| **A06 — Toolchain / Efficiency / Knowledge Map** | Graphify, `surface-query.cjs`, skill governance, `.agents/skills/`, efficiency benchmarks | `universal-engineering-toolchain`, `antigravity-guide`, `agy-customizations`, `plugin` | `rtk` (opt-in verbose log compaction), `fd`, `jq`, `ast-grep` | Bulk unvetted skill installs, parallel compression proxies |

---

## 5. Safe, Reversible Installation & Reuse Recommendations (For Implementation Phase)

No changes were made during discovery. In the implementation phase, apply only these minimal, reversible steps:

1. **Refresh Existing Indexes First (0 installs, 0 API cost):**
   - Run `C:\Users\yusuf\.local\bin\graphify.exe update .` and `npm run graphify:surfaces` to close the 5-commit / 10-file staleness gap (`8379da3` → `bb68eb3`).
   - Fix the 1-line no-arg guard in `scripts/graphify/surface-query.cjs:137` (`if (!name) { usage(); process.exit(1); }`).
2. **Zero-Download Reuse of Already-Audited Local Skills:**
   - Reuse the already-installed Antigravity plugins (`superpowers`, `supabase`, `android-cli-plugin`, `chrome-devtools-plugin`, `cloudflare`, `context7`) immediately — zero install required.
   - For Expo/React Native domain coverage in Antigravity, cherry-pick **only 4–5 vetted skills** (`expo-router`, `expo-module`, `expo-design-system`, `expo-dev-client`, `react-native-best-practices`) from `~/.ai-toolchain/staging/expo-skills` or `~/.qoder/skills/` into `~/.gemini/config/skills/` (or project `.agents/skills/`) via `~/.ai-toolchain/adapters/sync-shared-skill.py` after inspecting each `SKILL.md` for prompt-injection/telemetry. **Rollback:** delete the copied skill folders.
3. **Optional Single CLI Addition (`rg` / ripgrep):**
   - `rg` (`BurntSushi/ripgrep`, Unlicense) is the only missing lightweight CLI that Graphify actively invokes for its `callers` cross-check. Installing via WinGet (`winget install BurntSushi.ripgrep.MSVC`) is free, zero-daemon, and reversible (`winget uninstall`).
4. **Explicitly Do NOT Install:** `Serena`, `jCodeMunch`, `Headroom`, `Context Mode`, `Caveman`, `FastSH` — all either duplicate existing zero-daemon tools (`graphify`, `surface-query.cjs`, `rtk`, `fd`, `ast-grep`), carry unclear/restrictive licenses, or add daemon RAM overhead on a host with only 4.23 GB free RAM.

---

## 6. Skills Actually Used (V18 §06.8 Evidence Table)

| Skill Name | Source Path | Compatibility | Task Applied To | Specific Instructions Applied | Measured Benefit | Limitations Observed |
|---|---|---|---|---|---|---|
| `universal-engineering-toolchain` | `C:\Users\yusuf\.gemini\config\skills\universal-engineering-toolchain\SKILL.md` | Cross-platform (Antigravity, Codex, Qoder) | Both `01_PROJECT_KNOWLEDGE_MAP.md` & `09_ANTIGRAVITY_SKILLS_AND_OPTIMIZATION.md` | Graphify-first discovery before broad reads; verify claims in source; cite direct sources & checked dates; tie performance claims to real host measurements; reject parallel daemons/compression layers; zero secrets printed | Prevented unverified token-savings claims; surfaced `surface-query.cjs` staleness and GoTrue version nuance; kept discovery strictly read-only | Does not provide domain-specific Expo/Supabase patterns on its own (must pair with domain skills) |
| `antigravity-guide` | `C:\Users\yusuf\.gemini\antigravity\builtin\skills\antigravity_guide\SKILL.md` | Antigravity Built-in (IDE, CLI, App 2.0, SDK) | `09_ANTIGRAVITY_SKILLS_AND_OPTIMIZATION.md` | Verified official Antigravity surfaces (`agy`, IDE, App 2.0, SDK) and canonical live `.md` documentation sitemap (`antigravity.google/docs/skills.md`, etc.) | Grounded Antigravity-native taxonomy accurately without guessing paths or surfaces | Live `.md` doc fetches require interactive `search_web`/network permission; offline `SKILL.md` acts mainly as a sitemap |
| `agy-customizations` | `C:\Users\yusuf\.gemini\antigravity\builtin\skills\agy-customizations\SKILL.md` (+ `docs/skills.md`) | Antigravity Built-in | `09_ANTIGRAVITY_SKILLS_AND_OPTIMIZATION.md` | Applied exact discovery hierarchy (`.agents/` → `AGENTS.md`/`GEMINI.md` → `~/.gemini/config/` → built-ins), progressive-disclosure rules, `SKILL.md` frontmatter contract, and deduplication behavior | Guided exact machine inventory paths and safe, reversible skill-reuse recommendations | Covers Antigravity customization mechanics only; does not audit third-party skill security |
