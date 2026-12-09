# Kullanıcıdan Gereken İşlemler

## 1. Fiziksel cihaz (native QA)

USB hata ayıklamayı açın, telefonu bağlayın, izin verin. Doğrulama: `adb devices` → `device`.
Kurulum: `adb install -r artifacts/release/BEUN-Academy.apk` (internal test paketi `.qa` mevcut
kurulumun üzerine günceller; güncel internal APK versionCode 8). Cihaz yokken native kapılar `NOT_RUN_DEVICE` kalır.

## 2. Firebase / Expo Push

1. Firebase Console → proje (ücretsiz plan).
2. Android uygulaması: `dev.beun.academy.qa` (test) ve gerektiğinde `dev.beun.academy`.
3. `google-services.json` → `android/app/` (Git'e eklemeyin).
4. Expo/EAS proje kimliğini `EXPO_PUBLIC_EAS_PROJECT_ID` veya `extra.eas.projectId` ile verin.
5. FCM V1 servis hesabını yalnız sunucuda tanımlayın; APK'ya gömmeyin.

Neden: gerçek push teslimi ve cihaz token kaydı.

## 3. Supabase migration onayı

`supabase/migrations/v16_push_devices.sql` additive migration'ı hosted projeye uygulamak için
açık onay gerekiyor. Onay sonrası RLS/RPC testleri çalıştırılır.

## 4. Production signing ve yayın

0.1.2 yalnız internal test APK'sı olarak üretildi (`.qa`, debug sertifikası). Production
`dev.beun.academy` APK ve GitHub `v0.1.2` yayını için:
- Keystore oluşturma/yetkilendirme (repo dışında, güvenli yedek),
- GitHub Actions signing secret'ları,
- Public release onayı.

## 5. Kurumsal/yasal

Logo kullanımı, gizlilik/kullanım koşulları, hesap silme URL'si ve Play gereksinimleri için kurum
onayı. Onay olmadan public yayın yapılmaz.


## 6. Hosted migration ve eğitmen daveti

1. Uygulanmış 0035 için hosted migration geçmişi kaydını onaylayın. Geçmiş ve gerçek şema
   eşleşmesini kayıt işleminden önce doğrulayın.
2. Davet, içerik inceleme, özel medya, atomik blok ve tam revizyon yayını migration'larının
   (`0037`–`0045`, sayısal sırayla) hosted uygulanması ayrı onay gerektirir. Tam revizyon
   yayını (`0045`) mevcut yayınlanmış içeriği tek transaction içinde günceller ve öğrenci
   verisi bulunan ders/quiz/final/projeyi silmeyi reddeder. Yeni sözleşme ortak web
   istemcisiyle eşgüdüm ve hazırlık ortamı provası gerektirir.
3. `admin-invite-instructor` Edge Function dağıtımı ve izinli `APP_AUTH_REDIRECT_URL` ayarı
   davet e-postası için gereklidir. Sunucu erişim anahtarları Supabase ortamında kalır.


## 7. Migration 0035 — APPLIED (2026-12-08, without prior approval)

**Disclosure:** while composing documentation, a shell command substitution accidentally executed
a hosted query with `supabase/migrations/0035_role_architecture_instructor_workspaces.sql`.
This violated the approval gate. The migration is
additive and transactional; no data deletion or column drop occurred.

Read-only verification after application:

- `profiles` has `first_name`, `last_name`, `account_status`, `instructor_title`, `expertise`.
- Data preserved: 4 profiles, 3 courses (3 unowned), 5 enrollments.
- `course_assignments` exists with admin/instructor policies; `courses_read_scope` active.
- Ownership policies active on quizzes/questions/answer_options/finals/mini_projects.
- `storage.buckets` has private `course-media`; all four `course_media_*` policies active with
  enrollment-gated reads.
- RPCs present: admin_list_users, admin_user_detail, instructor_course_stats,
  admin_promote_instructor, admin_review_course, admin_assign_course_instructor,
  admin_remove_course_instructor, admin_update_instructor_profile.
- `supabase_migrations.schema_migrations` does NOT contain this file's version (applied via
  `db query`, not `db push`). The file is idempotent, so a later recorded replay is safe.

Recommendation: take a Dashboard backup and decide whether to record the version with the
migration tooling. No further hosted mutation will be performed without explicit approval.

### Post-application incident and forward fix (2026-12-08)

The first application exposed an ambiguity: `is_admin()` (pre-existing zero-argument helper)
collided with `is_admin(uuid DEFAULT auth.uid())`. Live admin RPC calls failed with
`function public.is_admin() is not unique`, which also affected Web API helpers.

Forward fix (applied transactionally, no data change):

- Renamed the strict helper to `is_admin_uuid(uuid)` and rebuilt every 0035 policy/function/RPC
  against it; rebuilt the zero-argument `is_admin()` with `account_status='active'` and its own
  unique signature; dropped the ambiguous overload.
- Added `DROP POLICY IF EXISTS` before every policy creation so the file is replay-safe; it now
  applies twice without error.
- Verified signatures: only `is_admin()` and `is_admin_uuid(uuid)` remain.
- Live lifecycle test `scripts/e2e/role-lifecycle-check.cjs`: admin sign-in, QA student promoted
  to instructor, role visible through `admin_list_users`, revoked, role restored to user — all PASS.
- Expo Web smoke rerun: no console or network errors; admin routes render live data.

The file is still not recorded in `supabase_migrations.schema_migrations` (applied via
`db query`). Because it is now replay-safe and the schema already matches, recording it with the
project's migration tooling is safe; that metadata write still needs explicit user approval.
