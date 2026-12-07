# V16 — Kullanıcıdan Gereken İşlemler

Her adım neden gerektiğiyle birlikte listelenmiştir. Secret değerleri sohbete yazmayın;
dosya/ortam değişkeni olarak sağlayın.

## 1. Fiziksel Android testi (P0 doğrulama)

Gerekli: USB hata ayıklama açık bir telefon.

1. Telefonda Geliştirici seçenekleri → USB hata ayıklama.
2. USB ile bağlayın, "Bu bilgisayara izin ver" onayını verin.
3. Bilgisayarda doğrulayın: `adb devices` → `device` durumu.
4. APK'yı mevcut QA kurulumunun üzerine kurun: `adb install -r artifacts/v16/apk/BEUN-Academy-V16-QA.apk`.

Neden: Oturum kalıcılığı, navbar, splash geçişi, izinler, widget ve bildirim davranışı yalnız
gerçek cihazda doğrulanabilir. Bu rapor cihaz bağlanana kadar `NOT_RUN_DEVICE` kalır.

## 2. Firebase / Expo Push (opsiyonel, push için zorunlu)

Mevcut durum: `BLOCKED_EXTERNAL`. Push olmadan uygulamanın diğer tüm özellikleri çalışır.

1. Firebase Console → yeni proje (ücretsiz Spark planı yeterli).
2. Android uygulaması ekle: paket adı `dev.beun.academy.qa` (QA) ve gerekirse `dev.beun.academy`.
3. `google-services.json` dosyasını `android/app/` altına koyun (Git'e eklemeyin).
4. Expo dashboard/EAS → proje oluşturup `extra.eas.projectId` değerini `app.config.ts` içine ekleyin
   veya `EXPO_PUBLIC_EAS_PROJECT_ID` ortam değişkeni verin.
5. FCM V1 için servis hesabı anahtarını Expo/FCM sunucu tarafında tanımlayın; APK içine koymayın.

Neden: Expo Push token alınabilmesi ve sunucudan bildirim gönderilebilmesi için.

## 3. Supabase push migration onayı

`supabase/migrations/v16_push_devices.sql` additive migration hazırdır; hosted projeye
uygulanması için açık onay gerekiyor (V16 kuralı). Onay sonrası uygulanacak ve RLS/RPC testleri
çalıştırılacaktır.

## 4. Push gönderim servisi

Migration sonrası Supabase Edge Function (veya güvenli sunucu) `push_devices` tablosundan
`enabled` tokenları okuyup Expo Push API'ye göndermelidir. Servis rolü anahtarı yalnız sunucuda
tutulur.

## 5. Production signing ve yayın

Bu sürüm debug sertifikasıyla imzalı internal QA kanalıdır. Production keystore oluşturma,
Play Console yüklemesi ve public release ayrı onay gerektirir.

## 6. Kurumsal/yasal onaylar

Logo kullanımı, gizlilik politikası, kullanım koşulları ve hesap silme URL'si için kurum onayı
tamamlanmadan public release yapılmayacaktır.
