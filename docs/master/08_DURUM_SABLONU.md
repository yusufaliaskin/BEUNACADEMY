# 08 | Tek devam hafızası, görev ledger ve kanıt şablonu

Neon P00 sonunda aşağıdaki formatı `.argon/CONTINUATION_STATE.md` olarak oluşturur. Ayrı onlarca rapor dosyası üretme; kanıtlar `docs/contracts/` ve gerçek test/build log yollarında, burada kısa pointer. Bu belge şablondur; henüz test geçmedi ve kod yazılmadı. Her paket sonunda sadece ilgili satırı ve sonraki iş paketini güncelle. Durumları kendin uydurma.

```markdown
# Beün Academy — current state
Updated: [actual ISO timestamp]
Repo root: [verified path]
Source revision / snapshot: [commit/hash or actual state]
Orchestrator: [actual model]
Active worker count / quota: [actual evidence if exposed]

## Gate ledger
| Package | Owner/model | State | Contract/paths | Test/review evidence | Blocker |
| P00 | — | PLANNED | — | — | — |
| F1 Design foundation | — | PLANNED | — | — | — |
| F2 Native nav/glass/motion | — | PLANNED | — | — | — |
| F3 Discover/course | — | PLANNED | — | — | — |
| F4 Learning/quiz UI | — | PLANNED | — | — | — |
| F5 Personal/auth UI | — | PLANNED | — | — | — |
| B1 Auth/catalog | — | PLANNED | — | — | — |
| B2 Learning/quiz engine | — | PLANNED | — | — | — |
| B3 Personal services | — | PLANNED | — | — | — |
| B4 Backend integration | — | PLANNED | — | — | — |
| D1 Schema/RLS | — | PLANNED | — | — | — |
| D2 Transactions | — | PLANNED | — | — | — |
| D3 SQLite sync | — | PLANNED | — | — | — |
| D4 Compatibility/security | — | PLANNED | — | — | — |
| QA / standalone release | — | PLANNED | — | — | — |

## Shared ownership
[one owner per shared file/prefix; lease ends on handoff]

## External evidence
Brand source/HEX/license: [BRAND_SOURCE_PENDING or actual]
Figma screenshot/measurements: [VISUAL_REFERENCE_PENDING or actual]
Mascot source: [PENDING / NOT_IN_SCOPE / actual]
Native Android refraction: [code / compile / device separate]
iOS material/build: [code / compile / device separate]
Supabase environment/migration: [local/staging/prod actual]
Android standalone APK: [none or actual path/bytes/hash/signature/Metro test]
Device: [actual]

## Last completed package
Worker/model + actually read SKILL.md paths:
Changes + tests (command/exit/count):
Independent review and unresolved issues:
Handoff contract:

## Next action
[ONE or at most 2–3 independent meaningful packages; dependencies and ownership]
```

**Route inventory template:** actual route | family | Figma node/evidence | layout design | data adapter | all actions | loading/empty/error/offline | motion family | accessibility | back/IME | render evidence | test | status. Route files and layout/helper distinctions. Don't fill fixed 88 from old app.

**Motion inventory template:** motion ID | route/component | trigger | from→to | spring/easing/duration | interrupt/reverse | reduced motion | haptic | automated evidence | device video/status. Group related components; no separate agent for each ID. If old AXON AN-001–088 spec available, map as coverage reference only.

**Status rules:** PLANNED, READY, ASSIGNED, IMPLEMENTED, TESTED, REVIEWED, VERIFIED, PARTIAL, BLOCKED, FAIL, NOT_RUN. Never infer device acceptance from code/test or visual acceptance from compile. At quota 429 record last changed files, incomplete operations, exact resume command and pending package. No repeat calls to same exhausted pool. Do not put credentials, user content, secrets, access/refresh tokens or signing keys in state.

**Board delivery (short):** `@worker done [package]: files [paths], model [actual], skills [paths], tests [command/result], acceptance [evidence], blockers [none/list], handoff [contract].` QA separate `@verifier review [package] [pass/fail and proof]`. Neon records ledger, routes next package. Avoid full plan re-posts and unnecessary monitor agents.
