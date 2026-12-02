# UI/UX FINDINGS — BEÜN Academy Mobile

Runtime: Expo Web 390×844 + isolated local authority. Zero console errors across all audited routes before and after this pass.

Status values: FIXED / OPEN / BLOCKED / BY DESIGN.

---

## FIXED in this pass

### UI-NAV-001 — Selected lens hugged the capsule edge and showed a hard focus ring
- Route: all tab screens (`/home`, `/explore`, `/my-learning`, `/saved`, `/search`)
- Component: `FloatingCapsuleTabBar` ([src/design-system/navigation/FloatingCapsuleTabBar.tsx](../../src/design-system/navigation/FloatingCapsuleTabBar.tsx))
- Before: lens inset was 4 dp inside a 64 dp pill capsule, so the active pill visually touched the capsule's rounded outline; the "Arama" pill (last tab) collided with the right corner. Web mouse focus painted a 2 px accent border around the *already selected* tab, reading as a permanent red outline.
- Fix: lens inset raised to 8 dp horizontally and vertically; unused lens `borderColor` removed; capsule border switched from brand-red `glass.edge` to neutral `border.subtle`; keyboard focus ring is now drawn only for non-selected tabs (selected state is already conveyed by lens + color).
- Impact: all five primary surfaces.

### UI-PROFILE-001 — Menu rows had no affordance and initials were clipped
- Route: `/profile`
- Components: `ListRow`, `Avatar`, `ProfileScreen`
- Before: rows were plain text with no chevron or icon; avatar initials rendered at fixed 14 pt so "DÖ" overlapped the "D" with the umlaut.
- Fix: `ListRow` now appends an 18 dp muted chevron whenever `onPress` is set (value badges keep their slot beside the chevron); profile rows gained evenly weighted 20 dp leading icons; `Avatar` scales its initials to `size * 0.36` with tighter line height and a 1.2 font-scale cap.
- Impact: also improves every list built on `ListRow` (settings, learning paths, studio lists).

### UI-MYL-001 — My Learning shortcuts mixed three different button languages
- Route: `/my-learning`
- Component: `LocalMyLearningScreen`
- Before: two outlined buttons that wrapped to two lines, plus a bare ghost text link ("Mini Projelerim") with no container.
- Fix: replaced with three equal quick-link tiles (icon + short label, 68 dp min height, surface-muted background, pressed opacity). Full names remain on `accessibilityLabel`; `testID`s unchanged.
- Impact: `/my-learning`.

### UI-SET-001 — Reading size used outlined chips while theme used a segmented control
- Routes: `/settings`, written lesson reader
- Components: `SettingsScreen`, `LessonScreen`, `LocalWrittenLessonScreen`, new `ReadingScaleControl`
- Before: two single-choice controls on the same screen with different selection metaphors (outlined red chip vs. white-on-grey segment).
- Fix: new shared `ReadingScaleControl` renders a `Segment` with nearest-option normalisation; used by settings and both lesson readers. Keeps `settings-reading-size` / `lesson-reading-size` testIDs.
- Also fixed: dark-mode `Segment` selected thumb used `surface` (#131A26) which is *darker* than the `surfaceMuted` track — the selection read as a hole. Selected thumb now uses `surfaceElevated` (#1C2536) in dark.

### UI-LESSON-001 — Comparison tables clipped columns on phones
- Route: `/lesson/[id]?courseId=...` (table content block)
- Component: `LessonBlockRenderer` → `TableBlock`
- Before: cells had `minWidth: 120` inside an unconstrained horizontal ScrollView; on 390 dp the third column was cut mid-glyph by the card edge with no visible scroll affordance.
- Fix: table is now a full-width grid (`width: 100%`, cells `flex: 1, minWidth: 0`), so text wraps and all columns stay visible. Tables with ≥4 dense columns will need a dedicated scroll treatment (OPEN).
- Verified in `artifacts/design-audit/after/lesson-mid.png`.

### UI-HEADER-001 — Long content titles truncated with an ellipsis
- Route: `/quiz/[id]` (header title "Modül 1 Mini Quiz: Kurulum ve Çalışma Mantığı")
- Component: `Header`
- Fix: titles longer than 34 characters render with `sectionTitle` (20/28) instead of `pageTitle` (26/34), so two lines fit instead of truncating. Short titles keep the page-title hierarchy.

### UI-AUTH-001 — Password placeholder looked like a filled value
- Route: `/login`
- Before: placeholder was `••••••••`, visually indistinguishable from an entered password.
- Fix: placeholder is now "Parolanızı girin".

### UI-AUTH-002 — Login screen was top-heavy with ~40% dead space
- Route: `/login`
- Fix: added a flex spacer between the form and the footer so "Hesap oluştur" and "Misafir olarak devam et" anchor to the bottom on tall screens and collapse on short ones.

### UI-ONB-001 — Redundant secondary navigation on onboarding
- Route: `/onboarding`
- Before: a page-dot indicator and a separate row of three labelled step pills ("Keşfet / İlerle / Doğrula") duplicated navigation, and the pills were the only 44 dp targets.
- Fix: removed the step-pill row; the dots are now the tappable navigation with 44 dp hit areas, `accessibilityRole="button"` and selected state, plus `hitSlop`.

### UI-BRAND-001 — Dark-mode navigation rail used the forbidden turquoise
- Route: tablet/landscape layouts using `AdaptiveNavigationRail` (≥600 dp)
- Before: active item background was hardcoded `rgba(0,196,224,0.16)` in dark mode — the legacy teal the directive explicitly forbids reintroducing.
- Fix: both modes now use `colors.accent.subtle` from the token set. Verified at 768 px.

### UI-NAV-002 — Tab labels and segmented labels truncated at 320 dp
- Routes: all tab screens at 320 dp
- Components: `FloatingCapsuleTabBar`, `Segment`
- Before: at 320 dp "Öğrenimim" rendered as "Öğrenim…" and the My Learning segment showed "Tamamlananl…".
- Fix: below 360 dp the tab bar uses short labels (Ana / Keşif / Öğren / Kayıt / Ara; full names stay as `accessibilityLabel`); `Segment` option padding reduced from 12 to 8 dp so two-word Turkish labels fit. Verified at 320×568 with no horizontal overflow (`scrollWidth == clientWidth == 320`).
- Test update: `f2-nav-glass-motion` 320 dp expectation changed from "Kayıtlı" to "Kayıt".

### UI-SPLASH-001 — Brand intro glow rendered as two hard-edged discs
- Component: `BrandIntro`
- Before: blue (360 dp) and red (200 dp) solid circles at 18–22% opacity on navy read as flat geometric discs with visible circular edges, not a light bloom.
- Fix: replaced with `react-native-svg` radial gradients (blue 280 r / red 150 r, 3-stop falloff) inside the same animated wrapper. Confirmed opaque overlay and correctly matched native splash `#0B1530`. No new dependency.

---

## OPEN (known, not yet fixed)

| ID | Route | Severity | Issue | Proposed |
|----|-------|----------|-------|----------|
| UI-SEARCH-001 | `/search` | P2 | No recent searches / clear-history surface. | BLOCKED on backend preferences parity (BE-G10): recent queries are per-account data and must persist via the hosted preferences contract, not a second local store. Implement after S3 preferences cutover. |

## FIXED — V10.1 single-agent pass (2026-12-01)

| ID | Area | Resolution | Evidence |
|----|------|------------|----------|
| UI-CTA-001 | course detail, auth, settings | Already consistent: `Button` uses `RADIUS.pill`; DOM computed radius 9999 px on login, register, onboarding, course enroll and settings logout. No code change. | K3a report + screenshots |
| UI-ONB-002 | `/onboarding` | Flexible pager; card fills space (min 380, 4:5 cap only at normal text scale), dots/CTA dock stable. Card→dots gap 390: 88→59 dp, 768: 178→105 dp, 320: 16 dp; no clipping at 150% text. | `artifacts/design-audit/after/K3a-onb-*` |
| UI-EXPLORE-001 | course curriculum | Tonal module header + indented lesson rail in `CourseDetailScreen`; chevron/pressed feedback; a11y labels kept. | f3 25/25 + K3a explore captures |
| UI-HOME-001 | `/home` rails | Horizontal rails use `paddingRight: getHorizontalPadding(viewportWidth)`; last card clears the edge. | source + K3a home captures |
| UI-LESSON-002 | lesson reader | `omitLeadingHeadingRepeatingTitle` suppresses only a first heading that matches the lesson title; used by both `LessonScreen` and `LocalWrittenLessonScreen`. | f4/written suites 38/38 |
| UI-TABLE-002 | content tables | 2–3 columns keep the fluid grid; ≥4 columns scroll inside the table only, columns sized 132–240 dp from content, header/body widths aligned. | `table-block-columns.test.tsx` 3/3 |
| UI-COVER-001 | course cards/detail | Motif moved into a safe area (`translate(13 0) scale(0.9)`), watermark reduced to 0.06 corner tint so it no longer competes with the icon bubble. | `artifacts/design-audit/after/K3a-*` |

## BY DESIGN / NOT A DEFECT

- "Şifremi unuttum" is hidden in local SQLite mode (`!isLocalMode`) because no mail transport exists locally; it renders in Supabase mode. Intentional, not a missing control.
- Turkish percent formatting renders as `%70` (prefix) — correct Turkish convention.
- Duplicate "Görsel Başarı Kursu" cards in `/explore` come from prior admin-smoke rows in the disposable preview DB, not from catalog code.
- The black ⚡ button over the navbar is the Expo dev-client overlay (development only).
- Native-only behaviours (Liquid Glass refraction, haptics, predictive back, real keyboard insets) cannot be validated on Expo Web: BLOCKED, kept separate.
