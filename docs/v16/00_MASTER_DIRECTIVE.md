# V16 — Native Mobile Product Engineering

Binding directive received 2026-12-07 (single agent, hosted Supabase, no subagents, no Swarm,
no Codex CLI, Graphify-first context, real device evidence required).

Primary sources:

- Directive attachment: `V16 — NATIVE MOBILE PRODUCT ENGINEERING & PRODUCTION QUALITY`.
- Project rules: `AGENTS.md`, `BEUN_CODEX_MASTER.md`.
- Continuing state: `.argon/CONTINUATION_STATE.md`, `docs/v16/01_CONTINUATION_STATE.md`.

Non-negotiables applied in this pass:

- Display name is `BEÜN Academy`; technical package identity is unchanged
  (`dev.beun.academy`, internal QA suffix `.qa`).
- Session must survive app close, process death, restart, foreground/background and APK update.
- The navy splash/intro layer must never outlive bootstrap or cover the authenticated UI.
- Bottom navigation must never disappear because of a missed keyboard event.
- Permissions are requested just-in-time and never re-prompted after a block.
- Push is Expo Push transport only; Firebase is transport, Supabase remains the sole data authority.
- Widgets are real Android AppWidgets backed by real cached account data, never fake counters.
- No production signing, paid service, public release or web-project change without approval.

Phase order: P0 auth/splash/navbar/identity → permissions/push → widgets/shortcuts →
performance/security → standalone APK → native QA report.
