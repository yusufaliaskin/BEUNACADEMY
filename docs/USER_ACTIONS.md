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


## 6. Rol mimarisi migration ve davet görevi (onay bekliyor)

1. Hosted Supabase'e `supabase/migrations/0035_role_architecture_instructor_workspaces.sql`
   uygulanması (additive; mevcut veriyi silmez). Uygulanmadan Eğitmenler ekranı veri
   sorgularında 404 alır ve eğitmen sahipliği RLS'i etkinleşmez.
2. `admin-invite-instructor` Edge Function deploy'u ve şu secret'lar:
   `SUPABASE_SERVICE_ROLE_KEY`, `APP_AUTH_REDIRECT_URL` (URL ve anahtar sohbete yazılmaz).
3. Mevcut eğitmen adaylarının yönetici tarafından Eğitmenler ekranından yetkilendirilmesi.
4. `.env` içindeki QA hesapları yalnız yerel test içindir; APK'ya gömülmez.
