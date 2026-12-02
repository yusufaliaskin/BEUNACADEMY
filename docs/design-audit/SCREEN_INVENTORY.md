# SCREEN INVENTORY — BEÜN Academy Mobile (UI/UX audit)

Evidence date: 2026-12-01. Runtime: Expo Web `http://localhost:18081` + isolated loopback SQLite authority `127.0.0.1:18782` (disposable DB). Browser: installed Google Chrome via Python Playwright (`channel="chrome"`), viewport 390×844 @2x, light + dark.

Route files enumerated from `src/app`: **49 route files** (tabs, auth, course, lesson, quiz, profile, settings, studio, dev). This inventory lists the audited set and the remaining queue.

## Audited in this pass (screenshots in `artifacts/design-audit/{before,after}`)

| # | Route | Guest | Auth | States captured | Notes |
|---|-------|-------|------|-----------------|-------|
| 1 | `/onboarding` | ✓ | – | step 1 | 3-step pager, dots |
| 2 | `/login` | ✓ | – | default, disabled CTA | local mode hides recovery + OAuth |
| 3 | `/register` | ✓ | – | empty, filled, success | success surface renders |
| 4 | `/` → redirect | ✓ | – | – | redirects to onboarding |
| 5 | `/home` | ✓ | ✓ | guest hero, auth hero, dark | header, search, rails, navbar |
| 6 | `/explore` | ✓ | – | list, chips | duplicate test courses in disposable DB |
| 7 | `/search` | ✓ | – | empty | no recent-search section |
| 8 | `/categories` | ✓ | – | grid | 5 categories, odd count |
| 9 | `/my-learning` | gate | ✓ | empty, quick links | |
| 10 | `/saved` | gate | ✓ | empty | |
| 11 | `/profile` | gate | ✓ | identity, stats, menu | |
| 12 | `/settings` | gate | ✓ | light, dark | theme, toggles, reading size |
| 13 | `/notifications` | gate | ✓ | empty | |
| 14 | `/quiz-history` | gate | ✓ | empty | |
| 15 | `/projects` | gate | ✓ | empty | |
| 16 | `/learning-paths` | gate | ✓ | list | |
| 17 | `/studio` | gate | ✓ | 403 for student | role gate works |
| 18 | `/course/[id]` | ✓ | ✓ | guest, joined | CTA switches to "Başla" |
| 19 | `/course/[id]/curriculum` | gate | ✓ | modules + lessons | |
| 20 | `/lesson/[id]?courseId=` | gate | ✓ | top, mid (table, knowledge check, code) | |
| 21 | `/quiz/[id]` | gate | ✓ | start card | |
| 22 | BrandIntro (overlay) | ✓ | ✓ | t≈350 / 850 / 1250 ms | cold-start only |

## Queue (not yet visually audited this pass)

- `/course/[id]/completed`, `/course/[id]/projects`, `/course-preview/[id]`
- `/lesson` video variant, `/quiz/[id]/practice`, `/quiz/[id]/result`
- `/final/[courseId]`, `/projects/[id]`, `/learning-paths/[id]`
- `/quiz-history/[attemptId]`, `/notifications` populated
- `/profile/edit`, `/settings/{password,language,legal,about}`
- `/studio`, `/studio/manage`, `/studio/[courseId]` (admin session)
- `/calendar`, `/session-expired`, `/+not-found`
- `/dev/{gallery,glass-lab}` (development only)
- 320 dp / 412 dp / 768 dp widths and 200% font scale for every route above
- Native acceptance: BLOCKED (no Android emulator/device, no iOS/Mac in this environment)

## Reproduce

```bash
# authority (already running in this session on 18782)
LOCALAPPDATA="$TEMP/BEUN-Academy-preview" BEUN_LOCAL_AUTHORITY_PORT=18782 \
  BEUN_LOCAL_AUTHORITY_WEB_ORIGIN=http://localhost:18081 npx tsx scripts/run-local-authority-server.ts

# web
EXPO_NO_DOTENV=1 BEUN_LOCAL_AUTHORITY_PROXY=1 EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY=1 \
  BEUN_LOCAL_AUTHORITY_PORT=18782 BEUN_LOCAL_AUTHORITY_WEB_ORIGIN=http://localhost:18081 \
  npx expo start --web --localhost --port 18081

python artifacts/design-audit/recon.py
python artifacts/design-audit/auth_audit.py
python artifacts/design-audit/after_lesson.py
```
