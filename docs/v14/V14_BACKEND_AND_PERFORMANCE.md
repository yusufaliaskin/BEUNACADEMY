# V14 Backend and Performance Notes

## Database

- Supabase remains the only persistent authority; RAM React Query cache is a performance layer only.
- Migration `v14_secure_catalog_views.sql` makes `v_course_catalog` caller-rights and keeps public like totals via the published-only `course_like_counts` aggregate.
- Index coverage reviewed: enrollments `(profile_id, enrolled_at DESC)`, course_progress `(profile_id, course_id)`, quiz/final attempts `(profile_id, client_attempt_id)` + course/quiz, notifications audience/user, support user/status, modules/lessons position. No missing hot-path index found for current queries.
- No production data was deleted, reseeded or reset.

## Cache and requests

- V13F lessons: 28 REST GET / 4 duplicates → **23 / 0 duplicates** after per-user study-settings and preferences memos.
- Home initial cover payload: **3× `cover-320.webp` = 23,438 B** vs 5,033,510 B originals (**99.53%** reduction); no 960 prefetch on Home.
- Compact ContinueCourseCard requests only the 320 px derivative and is a single press target.
- Skeleton shimmer uses one shared driver; hidden/background/reduced-motion states stop it.

## Pending measurements

- Native cold/warm startup, FPS, GPU and memory: `NOT_RUN_DEVICE` (no ADB device in this session).
- Expo Web timings are web measurements only and are not reported as native.
