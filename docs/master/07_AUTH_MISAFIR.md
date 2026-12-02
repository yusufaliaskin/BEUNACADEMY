# BEÜN ACADEMY — Auth, misafir, öğrenci, yönetici

## AUTH-01 — Yerel erişim modeli
Gerçek SQLite local auth, misafir hesabı yok. Guest yalnız public projection; öğrenci kendi verisi ve enrollment kapsamı; admin yönetim kapsamı. Kimlik/rol UI'dan gelen id veya e-posta karşılaştırmasıyla verilmez; repository servis katmanından çözülür. Yerel rol, parola doğrulaması ve quiz anahtarı cihaz sahibi tarafından değiştirilebilir; production güvenliği değildir. Gelecekte Supabase Auth ve server RLS ayrı kabul. Test admin bootstrap yalnız geliştirme profili, public build'de dev credential/seed yok; normal kayıt admin oluşturamaz.

## AUTH-02 — Açılış ve giriş
Native splash → restore/hydrate → onboarding (ilk açılış) → login veya önceki geçerli guest/student/admin hedefi. Eski kullanıcı içeriği ilk paint'te sızmaz. Login: Figma'nın oval formu, e-posta, parola, göster/gizle, şifremi unuttum, giriş, ücretsiz kayıt, belirgin misafir butonu. Klavye, validation, disabled/pending/error, native focus ve tek gönderim. Gerçek yerel kayıt, normalize e-posta unique, güvenli parola türetme ve random salt, constant-time verifier; düz metin yok. Native secure session saklama ve web adapter kararı 09_DATABASE.md. Yerel parola değiştirme mevcut doğrulamaya bağlı. Gerçek e-posta doğrulama, reset e-postası, OTP, SMS, Google/Facebook, uzaktan revoke/MFA ancak gerçek provider sonrası; yerelde açık capability error, sahte gönderim yok. Görsel referanslara uygun doğrulama ve başarı sheet tasarımları hazırlanır. Kayıt başarısı yalnız gerçek commit.

## AUTH-03 — Erişim matrisi
| İşlev | Guest | Student | Admin |
|---|---|---|---|
| Yayınlanmış kurs özetleri, kategori, arama, filtre, modül/ders başlığı | Evet | Evet | Evet |
| Korumalı metin, YouTube ID, materyal, quiz soruları | Hayır | Enrollment | Yetkili preview/öğrenci erişimi |
| Not, favori, ilerleme, XP, offline paket, bildirim, profil | Hayır | Kendi hesabı | Kendi hesabı / sınırlı yönetim |
| Taslak/cevap anahtarı/rol yönetimi/audit | Hayır | Hayır | Yetkili Studio işlemi |
Guest home: gerçek katalog, Eğitimleri Keşfet, giriş CTA; sahte istatistik yok. Keşfet/arama açık, Öğrenimim/Kaydedilenler sekmeleri profesyonel giriş çağrısı. Kurs detayında açıklama ve başlıklar okunur, sade kilit. Video veya kaydetme CTA authentication sheet: Giriş Yap / Hesap Oluştur / Keşfetmeye Devam Et. Bağlama uygun açıklama, gesture, focus restore, IME. Başarılı login sonrası yalnız allowlist route + parametre + güncel entitlement ile ilgili hedefe bir kez dön; enrollment gerekiyorsa ayrı açık aksiyon. Uygulama dışı açık YouTube kaynağını koruduğumuzu iddia etme.

## AUTH-04 — Account scope ve session lifecycle
Guest public DB, öğrenci/account DB, admin scope ayrımı. Session generation/epoch ile geç kalan SQLite açılışı, query, callback, player, outbox ack ve deep link dönüşü iptal. Cold/warm start, restore hatası/retry, süresi dolmuş oturum, role revoke, logout, A→B, admin→guest. Logout özel ekranı hemen kapatır, kişisel cache/active player/draft/outbox başka hesaba taşınmaz; kalıcı paketler erişime kapatılır, bekleyen iş kaybı konusunda uyar. Cache temizleme ve hesap silme ayrı; silme onaylı, sahiplik ve retention kuralları. Local session gerçek uygulama profiline bağlı; production token ve yerel parola verifier export edilmez.

## AUTH-05 — Kabul
Guest doğrudan repo/deep-link çağrısında özel alan alamaz, enrollment olmayan öğrenci ders/quiz açamaz, A B verisini okuyamaz, student admin olamaz, revoked admin yazamaz. Yeni kayıt, parola hatası, tekrar gönderim, restore/restart, logout ve yeniden giriş gerçek SQLite. Yerel admin bootstrap ve test hesapları izole. Gelecekte direct REST, RLS/grant/column/view/RPC/Storage, auth.uid(), gerçek PKCE, signed URL, two-user ve role revoke negatif testleri ayrı; frontend gizleme yeterli değil. Yerel test production güvenlik kanıtı değildir.
