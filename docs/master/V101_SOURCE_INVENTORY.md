# V10.1 kaynak envanteri ve uygulama sırası

- Expo SDK 58, RN 0.88, React 19, Expo Router, TanStack Query, Zod ve Supabase JS 2. Giriş `expo-router/entry`. Yapılandırma `app.config.ts`, Metro/Babel, TS/ESLint/Jest, `.env.example`, npm manifest ve lock dosyasında.
- `src/app` altında 49 route, `src/features` altında 20 ürün alanı, `src/design-system` altında 74 kaynak ve `__tests__` altında 69 dosya listelendi. Ekran, hook ve repository bağlantıları aşağıda. Görsel kanıtın önceki kapsamı [ekran envanterinde](../design-audit/SCREEN_INVENTORY.md).
- `RootProviders` tema, hareket, sorgu ve oturumu kurar. `AuthSceneBoundary` route erişimini, `AppServicesProvider` oturum ve hesap geçişini, `appServices.ts` repository seçimini yönetir. Yerel Web yolu Metro → aynı-origin `/api` → loopback SQLite. Native mevcut seçiminde `nativeAuthorityClient` → `authorityCore` → in-process SQLite. Diğer Web yolu Supabase. Native seçimi production'a da uzanıyor ve cutover gerektiriyor.
- `src/storage/authority` yerel ürün otoritesi ve migration 13. `storage/sqlite`, `storage/beun`, `storage/cache` ve `sync` taslak, outbox, cache ve legacy paket davranışı. `src/services/supabase` typed client, PKCE oturum depolama ve hata eşleme. `supabase/migrations/0001–0013` mobil legacy SQL zinciri. Ortak zincirin sahibi web deposu.
- Native Android projesi yerelde var ve Git tarafından yok sayılıyor. Liquid Glass Expo modülü `modules/beun-liquid-glass` içinde Android Kotlin/RuntimeShader, iOS Swift/SwiftUI ve platform TS wrapper'ları var. Modülün `android/build/` çıktıları Git'e izleniyor. V10.4/V10.5 temiz clone ve ignore etkisini kapsıyor. `assets` ve `content` marka ve kurs kaynakları. Binary, generated, vendor, cache ve gizli değer içerikleri envanter dışında.
- Jest alanları backend, config, design-system, frontend, media, services, storage ve smoke. PGlite mobil legacy SQL zincirini sınar. `scripts/e2e/v101-flow.cjs` gerçek yerel Web akışı, `v101-probe-quiz.cjs` önceki tanı aracı.
- Başlangıç dirty tree beş değişik dosya içeriyordu. MatchingQuestion, quiz UI testi, BrandIntro, ESLint ve E2E scripti korunarak devralındı. Kök master ve quiz probe takip edilmiyordu.

## Route, işlem, port, veri ve yetki

Yerel HTTP sözleşmesi `scripts/local-authority-server.ts` ve `src/features/local-authority/authorityCore.ts` içindedir. `local_*` SQLite. Supabase tarafındaki eski mobil adapter ve ortak sözleşme farkları [backend açıklarında](../shared-backend/BACKEND_GAPS.md). Aşağıdaki statik eşlemelerin runtime kabulü checkpoint'tedir.

| Route | Ekran ve işlem | Hook/port → API → veri ve erişim |
| --- | --- | --- |
| `/`, auth/tab/root layout, 404, `/session-expired` | Oturum geri yükleme, yönlendirme, sekme ve yeniden giriş | `AuthGateContext` / `AppServicesProvider` → oturum snapshot ve cihaz onboarding durumu |
| `/onboarding` | OnboardingScreen, ileri ve atla | `onboardingStorage` → cihaz, açık |
| `/login`, `/register` | LoginScreen/RegisterScreen, giriş ve kayıt | `useAuth` / `AuthRepository` → `/api/auth/*`, `local_accounts/profiles/roles/sessions` veya GoTrue + `profiles`. Açık giriş |
| `/callback`, `/verify-email`, `/reset-password` | AuthCallbackScreen, VerifyEmailScreen, ResetPasswordScreen. PKCE, doğrulama ve parola | Auth repository → GoTrue, yerel `/api/auth/recovery/*` ve `local_password_recovery`. Token/oturum. Hosted Google ve Apple kapalı |
| `/home` | HomeScreen, katalog, özet, bildirim ve kaydetme | `useCatalogBrowse` / profil, bildirim ve bookmark portları → `/api/public/catalog`, `/api/me/*`. Yayın açık, hesap verisi kişisel |
| `/explore`, `/search`, `/categories`, `/category/[id]` | ExploreScreen/SearchScreen/CategoriesScreen/CategoryDetailScreen, sorgu, filtre, sıra ve kaydet | `useCatalogBrowse/useCatalog/useBookmarks` → yerel katalog, `local_categories/courses/modules/lessons` veya Supabase `categories/courses/course_stats`. Yayın açık, kaydetme oturumlu |
| `/course/[id]`, `/course-preview/[id]`, `/course/[id]/curriculum` | CourseDetailScreen/CoursePreviewScreen/CurriculumScreen, önizle, kaydol, devam et | Katalog hooks + `LocalCurriculumService` → `/api/public/*`, `/api/courses/:id/{enroll,progress}`, `local_enrollments/lesson_progress`. Supabase `enroll_in_course_v2` → ortak `enroll_course_self`. Önizleme yayın ve preview izni, devam kayıt ister |
| `/my-learning` | LocalMyLearningScreen/MyLearningScreen, öğrenim listesi ve ilerleme | `useLearnerCourses/useProgressSummary` → `/api/me/enrollments`, `/api/courses/:id/progress` veya `enrollments/course_progress/lesson_progress`. Hesap sahibi |
| `/lesson/[id]` | LocalWrittenLessonScreen/LessonScreen, içerik, video, okuma ölçeği, ilerleme | `useLearning/useReadingScale` → `/api/courses/:id/lessons/:lesson[/progress]`, `local_lessons/lesson_blocks/lesson_assets/lesson_progress`. Legacy `complete_lesson_v2/save_video_position_v2`. Yayın ve kayıt |
| `/quiz/[id]`, `/quiz/[id]/result` | QuizScreen/QuizResultScreen, 7 renderer, taslak, gönder, tekrar | `useAssessment` → `/api/quizzes/:id[/attempts]`, `/api/quiz-attempts/:id`, `local_quizzes/questions/private_answers/quiz_attempts`. Legacy `submit_quiz_verified/read_verified_receipt` → ortak `api_quiz_*`. Kayıt, kişisel fiş ve sunucu puanı |
| `/quiz/[id]/practice`, `/quiz-history`, `/quiz-history/[attemptId]` | QuizPracticeScreen/QuizHistoryScreen/QuizHistoryDetailScreen, pratik ve fişler | Yerel assessment/quiz history portları → `/api/quizzes/:id/practice-attempts`, `/api/me/quiz-attempts`, `/api/quiz-attempts/:id`. Sahiplik ve graded/practice ayrımı. Hosted parity açığı |
| `/final/[courseId]`, `/course/[id]/completed` | FinalAssessmentScreen/CourseCompletionScreen, final, tekrar, gereksinimler | Yerel assessment/learning → `/api/courses/:id/{final,completion}`, `/api/finals/:id/attempts`, `/api/me/final-attempts`, `local_course_finals/final_questions/private_final_answers/final_attempts`. Kayıt ve sunucu politikası. Hosted port eksik |
| `/projects`, `/projects/[id]`, `/course/[id]/projects` | MyProjectsScreen/ProjectDetailScreen/ProjectListScreen, adım ve checklist | Yerel mini-project → `/api/public/{projects,courses/:id/projects}`, `/api/projects/:id/progress`, `/api/me/projects`, `local_mini_projects/mini_project_progress`. Yayın ve kişisel ilerleme. Hosted parity açığı |
| `/learning-paths`, `/learning-paths/[id]` | LearningPathsScreen/LearningPathDetailScreen, yol listesi ve katılım | Yerel learning-path → `/api/public/learning-paths[/id]`, `/api/learning-paths/:id/enroll`, `/api/me/learning-paths`, `local_learning_paths/learning_path_courses/learning_path_enrollments`. Yayın/oturum. Hosted parity açığı |
| `/saved` | SavedScreen, kaydı görüntüle/sil | `useBookmarks/useSetBookmark` → `/api/me/bookmarks`, `/api/courses/:id/bookmark`, `local_course_bookmarks`. Legacy `saved_items/set_bookmark_v2` → ortak `course_bookmarks`. Hesap ve yayın |
| `/profile`, `/profile/edit` | ProfileScreen/EditProfileScreen, profil, avatar ve çıkış | `useProfile` → `/api/me/profile`, `/api/auth/logout`, `local_profiles/local_sessions`. Supabase `profiles`, legacy `user-avatars` → ortak `avatars`. Hesap sahibi |
| `/settings`, `/settings/language`, `/settings/password`, `/settings/about`, `/settings/legal` | Ayar/dil/parola, tema, motion, bilgilendirme | `usePreferences/useUpdatePreferences` / auth / tema bridge → `/api/me/{preferences,password}`, `local_profile_preferences`. Legacy `user_preferences` → ortak `user_settings`. Parola ve ayar kişisel, bilgi/yasal statik |
| `/notifications`, `/calendar` | NotificationsScreen/CalendarScreen, okundu ve çalışma planı | `useNotifications/useCalendar` → `/api/me/notifications`, `local_notifications` veya `notifications/user_devices/learning_events`. Hesap sahibi. Takvim ortak şema eşdeğeri açık |
| `/studio`, `/studio/[courseId]`, `/studio/manage` | StudioScreen/LocalStudioCourseScreen/StudioManageScreen, taslak, düzenleme, yayın, sürüm, final, proje, yol, duyuru, rapor | `useStudio` / yerel Studio → `/api/admin/studio`, katalog ve `local_course_versions/audit_log/announcements/content_reports`. Sunucu admin gate. Hosted Studio mevcut adapter sınırlı |
| `/dev/gallery`, `/dev/glass-lab` | Primitives ve native glass tanı yüzeyi | Tasarım sistemi ve native modül. Geliştirme yüzeyi, DB işlemi yok |

## Bağımlılıklar ve kabul

| Faz | Uygulama sırası |
| --- | --- |
| V10.1 | 01 kaynak ve dirty-tree envanteri → 02 izole Web, quiz/ordering/practice/final, yeniden oturum ve regresyon |
| V10.2 | 03 ortak SQL/hosted durum → 04 typed istemci ve portlar → 05 Auth/rol → 06 Studio ve 07 öğrenim/değerlendirme. Hosted uygulama web sahibinin onaylı zincirini gerektirir |
| V10.3 | 08 ekran bağlantıları 04–07'ye bağlı. 09 iki istemci senkronu ortak UUID/RLS/Realtime ister. 10 tasarım ve motion denetimi bağımsız başlayabilir, native kanıt cihaz ister |
| V10.4 | 11 legacy emekliliği için 03–09 hosted parity ve yedek. 12 RLS/RPC/Storage kabulü kanonik hedefte. 13 ölçüm önce/sonra |
| V10.5 | 14 hosted E2E için şema ve test rolleri. 15 Android teşhisi bağımsız, standalone kabulü cutover'a bağlı. 16 clean clone ve CI, build düzenine bağlı |
| V11.0 | 17 doğrulanmış aday, yetkili repo, görünürlük, sürüm ve signing kararı. Yayın ve push ayrı onay |

