# Beün Academy — Five Starter Courses Content & Data Contract (V5)

**Contract Version:** `v1.0.0`  
**Owner:** `@data-audit` (`P00-DataAudit-V5`)  
**Binding Spec:** `10_BES_KURS_SUPABASE.md` (V5) & `06_DATABASE.md`  
**Schema Baseline:** [`0001_core_identity_and_catalog.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0001_core_identity_and_catalog.sql), [`0002_learning_quiz_and_gamification.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0002_learning_quiz_and_gamification.sql), [`0004_rls_grants_views_and_triggers.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0004_rls_grants_views_and_triggers.sql), [`0006_quiz_receipts_and_atomic_rpcs.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0006_quiz_receipts_and_atomic_rpcs.sql)  
**Consumers:** `@content-catalog` (`B1`/`D1`), `@postgres-rls` (`D1`), `@transaction-quiz` (`D2`), `@course-service` (`B1`), `F3`–`F5`, `@independent-verifier`

---

## 1. Governance, Existing-Content Guard & Zero-Fabrication Rules

1. **Connected Supabase Existing-Content Guard (`10_BES_KURS_SUPABASE.md`):**
   - Before importing the 5 starter courses into any connected Supabase target (`dev` or `staging`), perform a read-only inspection of `public.courses`.
   - If the connected project already holds **5 user-authored published courses**, preserve them and **do not** silently overwrite their titles/contents with this starter curriculum.
   - If sharing a database with `AXON Academy Web` (`course-axon-ai-101` / `yapay-zekaya-giris`, `course-axon-data-101` / `sql-ile-veri-sorgulama`), **never delete existing Web courses** to force total rows to 5; insert/upsert the 5 Beün starter courses additively via their distinct `beun-*` IDs and non-colliding V5 slugs.
2. **Prohibited Fake Metadata & Academic Names:**
   - **Zero fabricated instructor names:** `courses.instructor_name` MUST be `NULL` or the institutional attribution `'Beün Academy İçerik Ekibi'`. `courses.instructor_title` MUST be `NULL` or `'İçerik Ekibi'`. Names such as `'Dr. Zeynep Kaya'` or `'Prof. Dr. Ahmet Yılmaz'` are strictly forbidden.
   - **Zero fabricated ratings, reviews, prices, purchase buttons, or certificates:** No fake star scores, learner counts, discount badges, or certificate claims in DB or UI.
   - **Zero fake video players or broken URLs:** All 5 starter courses deliver real Turkish reading, code, interactive, and practice lessons (`type IN ('reading', 'practice', 'quiz')`). Do not emit `type: 'video'` lessons without approved, accessible media.
   - **Honest `estimated_minutes` & `course_stats`:** `lessons.estimated_minutes` reflects real 3–6 minute reading/practice estimates (`NULL` if not estimated); `courses.estimated_minutes` equals the deterministic sum of its lessons' `estimated_minutes` (or `NULL`). `public.course_stats` computes `module_count`, `lesson_count`, and `lesson_minutes` directly from persisted rows (`0` means `0`).
   - **Assets & Copyright:** Course covers (`course-covers/<course_id>/cover.webp`) and quiz diagram images (`lesson-media/<course_id>/<lesson_id>/<file>`) must be original or explicitly licensed assets with Turkish `alt` text. UI falls back to a clean branded placeholder if no cover image is present.

---

## 2. Deterministic Categories & Five Starter Courses Table

### 2.1. Categories (`public.categories`)

| Deterministic `id` | `slug` (UNIQUE) | `name` | `accent` | `artwork_key` | `position` | `AXON Web` Parity Note |
|---|---|---|---|---|---|---|
| `cat-python` | `python-programlama` | `Python Programlama` | `#0093A4` | `cat-python` | `1` | New Beün category |
| `cat-web` | `web-gelistirme` | `Web Geliştirme` | `#E30613` | `cat-web` | `2` | New Beün category |
| `cat-data` | `veri-bilimi` | `Veri ve SQL` | `#0093A4` | `cat-data` | `3` | Aligns with `AXON Web` `cat-data` (`veri-bilimi`) |
| `cat-security` | `siber-guvenlik` | `Siber Güvenlik` | `#E30613` | `cat-security` | `4` | Aligns with `dev_seed.sql` `cat-security` |
| `cat-ai` | `yapay-zeka` | `Yapay Zekâ` | `#0093A4` | `cat-ai` | `5` | Aligns with `AXON Web` `cat-ai` (`yapay-zeka`) |

### 2.2. Five Starter Courses (`public.courses`)

All 5 courses carry `difficulty = 'beginner'`, `language = 'tr'`, `published = true`, `content_version = 1`, `instructor_name = 'Beün Academy İçerik Ekibi'`, `instructor_title = NULL`.

| # | Deterministic `id` | Fixed `slug` | `category_id` | `title` | Modül 1 | Modül 2 | Modül 3 | Final Uygulama Odağı (Modül 3 Ders 2) |
|---|---|---|---|---|---|---|---|---|
| 1 | `course-beun-python-101` | `python-temelleri` | `cat-python` | `Python Programlamaya Giriş` | `Kurulum ve çalışma mantığı` | `Değişkenler, koşullar ve döngüler` | `Fonksiyonlar ve koleksiyonlar` | Basit not/harcama hesaplayıcısı |
| 2 | `course-beun-web-101` | `web-gelistirme` | `cat-web` | `Web Geliştirmeye Giriş` | `HTML ve semantik yapı` | `CSS, responsive ve erişilebilirlik` | `JavaScript olayları ve DOM` | Responsive kişisel sayfa |
| 3 | `course-beun-sql-101` | `sql-veritabani` | `cat-data` | `SQL ve Veritabanı Temelleri` | `Tablolar, anahtarlar ve SELECT` | `Filtreleme, JOIN, aggregate` | `Transaction ve güvenli veri işlemleri` | Küçük kütüphane sorguları |
| 4 | `course-beun-sec-101` | `siber-guvenlik` | `cat-security` | `Siber Güvenlik ve Dijital Güvenlik` | `Kimlik, parola, MFA` | `Phishing, ağ güvenliği ve güvenli davranış` | `Gizlilik, güncelleme, yedek` | Savunma odaklı güvenlik kontrol listesi |
| 5 | `course-beun-ai-101` | `yapay-zeka-temelleri` | `cat-ai` | `Yapay Zekâya Giriş` | `AI/ML temel kavramlar` | `Veri, model, değerlendirme` | `Üretken AI, doğrulama, etik` | Kaynak doğrulamalı öğrenme uygulaması |

> **Slug Collision Warning (`dev_seed.sql`):** `supabase/seed/dev_seed.sql` currently assigns `slug = 'yapay-zeka-temelleri'` to test fixture `course-ai-101`. `dev_seed.sql` is **strictly test-only** (never combined with `catalog_5_courses.sql` in the same DB) and its test fixture slug MUST be renamed (e.g. `dev-ai-temelleri`) so `courses_slug_key` never collides during PGlite/staging runs.

---

## 3. Deterministic ID Scheme & Topology (5 × 3 × 2 = 30 Lessons + 15 Mini Quizzes)

Let `<key>` ∈ `{ python, web, sql, sec, ai }`, `<m>` ∈ `{ 1, 2, 3 }`, `<l>` ∈ `{ 1, 2 }`.

| Entity | Table | Deterministic `id` Pattern | Count | Key Constraints & Rules |
|---|---|---|---|---|
| **Module** | `public.course_modules` | `mod-beun-<key>-<m>` | `15` (`3/course`) | `position = <m>`, `UNIQUE (course_id, position)`, `completion_requirement = 'all_lessons'` |
| **Lesson 1 (Reading)** | `public.lessons` | `lesson-beun-<key>-m<m>-l1` | `15` | `position = 1`, `type = 'reading'`, `completion_rule = 'view'`, `preview = (<m> = 1)`, `estimated_minutes` `3..6`, `xp_reward = 15` |
| **Lesson 2 (Practice + Quiz Gate)** | `public.lessons` | `lesson-beun-<key>-m<m>-l2` | `15` | `position = 2`, `type = 'practice'`, `completion_rule = 'quiz_pass'`, `preview = false`, `estimated_minutes` `4..6`, `xp_reward = 20` |
| **Lesson Blocks** | `public.lesson_blocks` | `blk-beun-<key>-m<m>-l<l>-<pos>` | `>= 150` | `position = 1..N`, `UNIQUE (lesson_id, position)`. Allowed `type`: `heading`, `paragraph`, `markdown`, `callout`, `bullets`, `steps`, `flashcards`, `code`, `image`, `practice`. |
| **Module-End Mini Quiz** | `public.quizzes` | `quiz-beun-<key>-m<m>` | `15` (`1/module`) | `lesson_id = 'lesson-beun-<key>-m<m>-l2'`, `course_id = 'course-beun-<key>-101'`, `quiz_version = 1`, `pass_percent = 70`, `xp_reward = 25` (`m1`/`m2`) or `35` (`m3`), `question_count = count(questions)` |
| **Question** | `public.questions` | `q-beun-<key>-m<m>-<qpos>` | `45`–`75` (`3..5/quiz`) | `position = 1..N`, `UNIQUE (quiz_id, position)`, `points > 0` |
| **Answer Option** | `public.answer_options` | `ao-beun-<key>-m<m>-q<qpos>-<opos>` | All options/keys | `position = 1..N`, `UNIQUE (question_id, position)` |

### Why Lesson 2 Carries `completion_rule = 'quiz_pass'` + Linked `quizzes.lesson_id`
1. `SupabaseCatalogRepository.getLesson` queries `quizzes` via `.eq('lesson_id', lessonId).maybeSingle()`. Linking `quiz-beun-<key>-m<m>` directly to `lesson-beun-<key>-m<m>-l2` exposes `LessonDetail.quiz` automatically with zero schema modifications and zero orphan quizzes.
2. `submit_quiz_verified` (`0006`) checks `v_quiz.lesson_id IS NOT NULL` when `v_passed = true` and atomically executes `internal_complete_lesson(v_uid, v_quiz.lesson_id, true)`, completing Lesson 2 and updating `course_progress` inside the same database transaction.
3. This keeps the exact V5 structural footprint: **5 courses × 3 modules × 2 lessons = 30 lessons** and **15 module-end mini quizzes**.

### Mandatory Lesson Structure (Every Lesson of the 30)
Each lesson MUST contain real, domain-accurate Turkish instructional blocks (`lesson_blocks`):
1. `heading` (`level: 1`) + `lessons.objective` (measurable learning objective).
2. `paragraph` / `markdown` / `bullets` / `steps`: 3–6 minute readable original Turkish explanation.
3. **Domain-Specific Runnable / Verifiable Example (`code` or `steps`):**
   - Python: valid Python 3.11+ snippets (executed and verified during B1/content authoring).
   - Web: valid semantic HTML5 / CSS / vanilla DOM JS snippets (safe local examples, no external trackers/scripts).
   - SQL: valid SQLite / PostgreSQL DDL & queries (executed against PGlite or Node SQLite).
   - Siber Güvenlik: strictly defense-oriented guidance (MFA, password managers, phishing checks, backups, least privilege — zero exploit/attack payloads).
   - Yapay Zekâ: verification, hallucination/bias detection, source citation workflows.
4. `practice` block (mandatory in `l2`, optional quick exercise in `l1`) with `objective`, `requirements`, `deliverables`.
5. `callout` summary (`title: "Özet"`) + `callout` or `bullets` (`title: "Kaynaklar"`) listing verified official documentation URLs (Python docs, MDN, PostgreSQL/SQLite docs, OWASP/NCSC/KVKK, OECD AI Principles).

---

## 4. Seven Question Types, Distribution & Security Boundary

### 4.1. Required Coverage Across the 15 Mini Quizzes
Every canonical question type in `QUESTION_TYPES` (`src/contracts/models.ts`) MUST appear across the 15 quizzes (`>= 2` occurrences per type across the catalog; `>= 3` questions per quiz, recommended `4` questions per quiz = `60` total questions):

| Canonical `type` | Minimum Catalog Count | `questions.payload_json` Shape (Public) | `public.answer_options` Representation (Private) | Server Grading Rule (`0006`) |
|---|---|---|---|---|
| `single` | `>= 15` | `{}` | 3–4 rows, exactly 1 with `is_correct = true` | `selectedOptionId` matches single `is_correct = true` row |
| `multiple` | `>= 8` | `{"minSelections":2,"maxSelections":3}` | 4 rows, `>= 2` with `is_correct = true` | Exact set equality of `selectedOptionIds` vs `is_correct = true` rows |
| `boolean` | `>= 10` | `{}` | 2 rows (`Doğru`, `Yanlış`), 1 `is_correct = true` | `selectedOptionId` matches `is_correct = true` row |
| `fill` | `>= 8` | `{"placeholder":"...","maxLength":80,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}` | 1+ rows holding accepted `label` with `is_correct = true` | `normalize_tr_answer(text, caseSensitive)` matches any `is_correct = true` row (`İ->i`, `I->ı`, NFC, collapsed spaces) |
| `ordering` | `>= 6` | `{}` | 3–4 rows, `is_correct = true`, `match_key = '1'..'N'` | `orderedOptionIds` equals `ORDER BY match_key::int` (client shuffles via `seededShuffle`) |
| `matching` | `>= 6` | `{"matchOptions":["Hedef A","Hedef B","Hedef C"]}` | 3 rows (`label = prompt`, `match_key = "Hedef X"`, `is_correct = true`) | Every prompt `optionId` mapped in `pairs` to exact `match_key` |
| `image` | `>= 5` (1 per course) | `{"imageUrl":"lesson-media/course-beun-.../diagram.svg","imageAlt":"...","aspectRatio":1.77,"selectionMode":"region","regions":[...]}` (or `"point"`) | 1 row with `is_correct = true`, `match_key = "reg-..."` (or JSON `{"xNorm":0.5,"yNorm":0.5,"radiusNorm":0.08}`) | `regionId` matches `match_key` or Euclidean distance `<= radiusNorm` |

### 4.2. Pedagogical Explanations & Zero Pre-Submit Leakage
- `10_BES_KURS_SUPABASE.md` requires every quiz question to provide **both** a clear justification for the correct answer **and** pedagogical explanations for why wrong distractors are incorrect.
- **Authoring Manifest (`content/`):** Each question defines:
  - `correctExplanation: string`
  - `distractorRationales: Record<string, string>` (keyed by option ID or choice label, empty `{}` for `fill` unless common misconception notes are summarized)
  - `compiledExplanation: string` (synthesizes correct explanation + each distractor rationale into clear Turkish text).
- **Database & DTO Security Boundary:**
  1. `questions.payload_json` MUST NEVER contain `correctExplanation`, `distractorRationales`, `is_correct`, `match_key`, `fill` targets, or `image` solution rects.
  2. `questions.explanation` stores `compiledExplanation`.
  3. **`SupabaseAssessmentRepository.getQuiz` MUST explicitly project only `(id, quiz_id, type, prompt, payload_json, points, position)`** — NEVER `SELECT *` on `questions` — so `explanation` is withheld prior to submission.
  4. `questions.explanation` is returned exclusively inside `VerifiedQuizReceipt.outcomes[i].explanation` by `submit_quiz_verified` and `read_verified_receipt`.
  5. Option choices come exclusively from `public.answer_options_view` (`id, question_id, label, position`), which filters `c.published = true` and `q.type NOT IN ('fill', 'image')` and strips `is_correct` and `match_key`. `public.answer_options` remains revoked from `anon` and gated to `is_content_manager(auth.uid())` for `authenticated`.

---

## 5. `content/` Manifest Schema & Idempotent Import Rules

### 5.1. Repository Layout (`@content-catalog` Write Scope)
```text
content/
  catalog.schema.ts          # Zod / TS schema validator + referential integrity & asset checks
  courses/
    python-temelleri.json
    web-gelistirme.json
    sql-veritabani.json
    siber-guvenlik.json
    yapay-zeka-temelleri.json
  validate-catalog.ts        # CLI validation: 5 slugs, 3x2 lessons, 15 quizzes, 7 types, zero fake authors
  build-catalog-sql.ts       # Deterministic generator -> supabase/seed/catalog_5_courses.sql
supabase/seed/
  dev_seed.sql               # Test-only PGlite/local fixture (NEVER prod; guarded NODE_ENV !== 'production')
  catalog_5_courses.sql      # Production-safe, idempotent 5-course catalog import (zero fake user/XP rows)
```

### 5.2. Manifest JSON Shape (Per Course File)
```jsonc
{
  "schemaVersion": 1,
  "category": {
    "id": "cat-python",
    "slug": "python-programlama",
    "name": "Python Programlama",
    "description": "...",
    "accent": "#0093A4",
    "artworkKey": "cat-python",
    "position": 1
  },
  "course": {
    "id": "course-beun-python-101",
    "slug": "python-temelleri",
    "title": "Python Programlamaya Giriş",
    "subtitle": "...",
    "description": "...",
    "coverKey": "course-beun-python-101/cover.webp",
    "difficulty": "beginner",
    "language": "tr",
    "outcomes": ["..."],
    "prerequisites": ["..."],
    "skills": ["..."],
    "targetAudience": "...",
    "instructorName": "Beün Academy İçerik Ekibi",
    "instructorTitle": null,
    "published": true,
    "contentVersion": 1
  },
  "modules": [
    {
      "id": "mod-beun-python-1",
      "name": "Kurulum ve çalışma mantığı",
      "description": "...",
      "position": 1,
      "lessons": [
        {
          "id": "lesson-beun-python-m1-l1",
          "title": "...",
          "type": "reading",
          "estimatedMinutes": 5,
          "objective": "...",
          "completionRule": "view",
          "preview": true,
          "position": 1,
          "xpReward": 15,
          "blocks": [
            { "id": "blk-beun-python-m1-l1-1", "type": "heading", "position": 1, "payload": { "level": 1, "text": "..." } }
          ],
          "assets": []
        },
        {
          "id": "lesson-beun-python-m1-l2",
          "title": "...",
          "type": "practice",
          "estimatedMinutes": 5,
          "objective": "...",
          "completionRule": "quiz_pass",
          "preview": false,
          "position": 2,
          "xpReward": 20,
          "blocks": [ "..." ],
          "assets": [],
          "quiz": {
            "id": "quiz-beun-python-m1",
            "title": "...",
            "description": "...",
            "quizVersion": 1,
            "timeLimitSeconds": null,
            "passPercent": 70,
            "xpReward": 25,
            "position": 1,
            "questions": [
              {
                "id": "q-beun-python-m1-1",
                "type": "single",
                "prompt": "...",
                "payload": {},
                "points": 10,
                "position": 1,
                "correctExplanation": "...",
                "distractorRationales": { "ao-beun-python-m1-q1-2": "..." },
                "options": [
                  { "id": "ao-beun-python-m1-q1-1", "label": "...", "isCorrect": true, "matchKey": null, "position": 1 }
                ]
              }
            ]
          }
        }
      ]
    }
  ]
}
```

### 5.3. Idempotent SQL Import Rules (`supabase/seed/catalog_5_courses.sql`)
1. **Single Transaction:** Wrap the entire script in `BEGIN; ... COMMIT;` so a partial validation/FK error rolls back cleanly with zero half-published courses.
2. **Owned-Row `ON CONFLICT (id) DO UPDATE` Only:**
   - Upsert `categories`, `courses`, `course_modules`, `lessons`, `lesson_blocks`, `lesson_assets`, `quizzes`, `questions`, `answer_options` **exclusively** for the deterministic `beun-*` / `cat-*` IDs defined in §2–§3.
   - **Never** execute `TRUNCATE`, `DELETE FROM courses`, or wildcard updates across existing non-Beün rows (such as `course-axon-ai-101` / `course-axon-data-101` or existing user enrollments/attempts).
3. **Preserve Historical Learner Records on Version Bumps:**
   - Never delete `lessons`, `quizzes`, or `questions` that already hold `quiz_attempts` / `quiz_receipts` / `lesson_progress` FKs; if a future content revision changes scoring semantics, bump `courses.content_version` and `quizzes.quiz_version` (`1 -> 2`) rather than mutating historical attempts.
4. **Dry-Run & Acceptance Verification (`D1` / `@independent-verifier`):**
   - Run `catalog_5_courses.sql` **twice** in isolated PGlite (and permitted staging): verify exact counts (`5` courses, `15` modules, `30` lessons, `15` quizzes), `0` duplicates on run #2, `0` orphan FKs, `0` rows returned from `answer_options` for `anon`/`student-a`, `0` fabricated academic names, and E2E `auth -> listCourses -> getCourse -> getLesson -> getQuiz -> submit_quiz_verified -> read_verified_receipt` across all 5 courses.
