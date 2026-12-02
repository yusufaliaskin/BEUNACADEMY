# Beün Academy — Profesyonel Admin Studio

**Faz / sorumluluk:** 15_FAZLAR.md içindeki ilgili paket; Terra lead ve atanmış Luna owner.

**Aktif profil:** Gerçek yerel SQLite. Aşağıdaki sunucu, remote receipt, Storage, RPC, RLS ve Realtime ifadeleri gelecekteki Supabase profilinin sözleşmesini korur; mevcut işte yerel eşdeğerleri ve ayrı receipt/capability durumları zorunludur. Uzak servis çalıştırmak mevcut fazın çıkış koşulu değildir. 09_DATABASE.md ve bu belgenin sonundaki yerel profil bölümü önceliklidir.
## ST-01 — Yönetici hesabı

Aynı APK ve normal login; yönetici e-postası kullanıcı tarafından daha sonra verilir. Yerel SQLite hesap UUID ve repository rolü; gelecekte Supabase Auth UUID ve güvenli sunucu rolü; frontend e-posta karşılaştırması yetki değildir. Öğrenci rol yükseltemez, rol iptali etkili olur, uygun MFA ve hassas işlem yeniden doğrulaması. Her yerel yazma/yayında repository rolü yeniden kontrol; gelecekte her RPC sunucuda doğrulanır.

## ST-02 — Studio tasarımı

Öğrenciyle ortak premium iOS 27 estetik hedefi. Telefon için doğal mobil yönetim navigasyonu, tablet için sidebar/liste/detay paneli. Dashboard, Kurslar, Medya, Öğrenciler, Ayarlar mantıksal düzeni; güvenli öğrenci görünümüne dönüş. Kart, form, blok editörü, sheet, modal, drag/drop, autosave ve yayın feedback; amatör desktop dashboard'u telefona sıkıştırma.

## ST-03 — Dashboard ve kurs yönetimi

Gerçek kurs/yayında/taslak/modül/ders/YouTube kaynak/quiz/öğrenci/depolama sayıları, son düzenlemeler ve Yeni Kurs Oluştur. Kurs listesinde arama, kategori/durum filtreleri, sıralama, düzenle, önizle, çoğalt, yayınla, arşivle; güvenli destructive action. Kurs formu: ad, kısa/uzun açıklama, kapak, kategori, seviye, dil, etiket, hedef, ön koşul, hedef kitle, izinli YouTube tanıtım referansı, müfredat, materyal, offline ve yayın seçenekleri. Taslak ve yayınlanan sürüm ayrı. Kategori CRUD, görünürlük, sıralama, güvenli taşıma/arşiv.

## ST-04 — Modül ve ders yönetimi

Modül ekle/düzenle/sırala/çoğalt/taşı/arşivle, ders ekle/düzenle/sırala/taşı/çoğalt/arşivle/önizle. Ders adı, açıklama, tür, hedef, YouTube bağlantısı, özgün anlatım, örnek, quiz, materyal ve yayınlanabilirlik. Erişilebilir drag/drop. Kalıcı kimlik ve öğrenci geçmişi korunur; destructive işlemler güvenli.

## ST-05 — YouTube video ekleme ve kütüphane

Başlık Video Dersi Ekle, URL input, Bağlantıyı Doğrula, resmî player önizlemesi, editör metadata'sı, kanal/başlık/süre doğrulanabildiği ölçüde, kurs/modül/ders, açıklama, hedef, Taslak Kaydet ve yayın akışı. Video dosyası upload yok. Kütüphane: referans, thumbnail uygun politikayla, ilişkilendirilen dersler, doğrulama durumu/tarihi, arama/filtre, önizleme, güvenli kaynak değiştirme. Geçersiz kaynak açık durum; değişiklikte yeniden doğrulama.

## ST-06 — Blok editörü

Başlık/alt başlık/paragraf/liste/görsel/YouTube referansı/kod/tablo/matematik/bilgi/uyarı/alıntı/bağlantı/PDF/izinli materyal. Ekle/düzenle/sırala/çoğalt/sil, uygun undo/redo değerlendir. Autosave gerçek backend, kaydediliyor/kaydedildi/hata ayrımı, taslak korunur, yinelenen gönderim engellenir. Öğrenci önizlemesi ortak renderer. Güvenli içerik doğrulama ve enjeksiyon koruması.

## ST-07 — Quiz editörü ve materyal yönetimi

Yedi soru tipi için ayrı editor: soru metni, seçenekler, doğru cevap, açıklama, puan, görsel, sıra, geçme ve deneme kuralları; gerçek önizleme, eksik cevap ve geçersiz soru yayınlanamaz. İzinli kapak/avatar/görsel/PDF/belge/materyal Storage'a gerçek upload, boyut/tür doğrulama, progress, önizleme, cancel/retry, ilişkili kullanım ve güvenli silme. YouTube video upload yok.

## ST-08 — Taslak, yayın, sürüm ve invalidation (gelecekte Realtime)

Yayındaki sürüm ve taslak ayrı. Yayın öncesi kurs/modül/ders/YouTube kaynak/quiz/materyal doğrulaması. Açık yayın aksiyonu, atomik transaction, idempotency ve server receipt; hata taslağı kaybettirmez, yerel atomik commit/receipt (uzak profilde sunucu onayı) olmadan yayınlandı etiketi yok. Realtime ilgili katalog/arama/keşfet/detay/öğrenci cache'ini invalidate eder; yeniden sorgulama ve reconnect catch-up; taslaklar öğrenciye açılmaz. Sürüm geçmişi, arşiv, rollback ve audit log; öğrenci sonucu ve geçerli offline paket korunur. İçerik için APK güncellemesi gerekmez.

## ST-09 — Öğrenci yönetimi ve analitik

Yetkili öğrenci liste/arama/filtre/detay, kayıt, özgün öğrenme ilerlemesi, quiz sonucu, başarımlar ve uygun hesap yönetimi. Analitik kurs kayıtları, ders/quiz/özgün etkinlikler ve gerçek öğrenme verileri; sahte grafik ve izinsiz YouTube türevi analitik yok. Duyuru başlık/açıklama/hedef kitle/yayın durumu; izinler ve kullanıcı tercihleri. Parola/token gösterme. Audit log: aktör, işlem, zaman ve içerik kimliği.

## Ekran aileleri ve ayrı tasarım kabulü
| Route ailesi (gerçek path denetimde bulunur) | Hedef tasarım ve işlev |
|---|---|
| Dashboard | Beyaz premium header, gerçek ölçüm kartları, son taslaklar ve Yeni Kurs. |
| Kurs listesi | Search/filter, status chip, kapak/metadata, edit/preview/duplicate/archive. |
| Kurs create/edit | Mantıksal adımlar, form state, kapak, hedef, kategori, müfredat, kaydetme ve yayın bilgisi. |
| Kategori | Liste, create/edit, icon/cover, order, archive ve ilişkili kurs güvenliği. |
| Modüller | Sıralı kartlar, ders sayısı, drag handle ve accessible reorder, create/edit/duplicate/move. |
| Dersler | Tür ikonu, başlık, source status, create/edit/move/duplicate/archive/preview. |
| Blok editör | Açık blok hiyerarşisi, add-block sheet, inline form, drag, autosave, discard guard, öğrenci renderer. |
| YouTube ekle | URL, doğrula, resmi preview, kaynak bilgisi, ilişki seçimi, hata/retry, taslak. Upload alanı yok. |
| Video kaynak kütüphanesi | Liste/grid, kanal, revizyon, son doğrulama, kullanıldığı dersler, source replace/preview. |
| Materyal kütüphanesi | İzinli PDF/görsel/belge, size/type, upload progress, preview, usage, güvenli silme. |
| Quiz listesi/editörü | Quiz kuralları, soru listesi, 7 ayrı editor, validation, reorder ve gerçek preview. |
| Yayınlama | Checklist, eksikler, taslak/published ayrımı, server receipt, retry ve gerçek Realtime. |
| Sürüm geçmişi | Version/timestamp/actor, preview, rollback/restore, archive, mevcut öğrenci geçmişi. |
| Öğrenci liste/detay | Search/filter, gerçek enrollment, progress, sonuç ve yetkili account state; private secret yok. |
| Analitik | Gerçek Beün etkinliği/quiz, kurs filtreleri ve tarih; empty state; YouTube türevi izleme yok. |
| Duyuru | Başlık, açıklama, hedef grup, preview, yayın ve gerçek server status. |
| Depolama/güvenlik/audit | Gerçek usage, ilişkili medya, rol/MFA, audit actor/time/entity; doğrulanmış yetki. |

Her ekran açılış/kapanış, native sheet, IME, focus, drag settle, autosave state, publish feedback ve erişilebilirlik. Telefon tek panel, tablet sidebar/list-detail; öğrenci ve admin ortak design system. Her write/publish RPC server role ve revision doğrular. Stale taslak conflict; çift publish idempotency ve transaction; kaynak değişiminde preview yeniden. Yeni yayın → Realtime signal → invalidate → requery; reconnect catch-up; taslak sızıntısı yok. Öğrenci preview gerçek renderer ancak private admin context öğrenciye açılmaz. Yönetici e-postası henüz verilmedi; gerçek UUID rol provision ayrı onay. Normal login ile yetkili Studio, öğrenci yetkisine yükseltme yok.

## ST-10 — Yerel yayın ve gelecekte uzak yayın ayrımı
Yukarıdaki RPC, server receipt, Storage, Realtime, MFA ve uzaktan öğrenci yönetimi nihai uzak profil kontratıdır. Şimdi local repository, gerçek SQLite transaction, dosya adapter, local receipt ve aynı otoritedeki commit invalidation kullan. Admin dashboard yalnız yerel kayıtları gösterir. Local draft/preview/publish/rollback audit ve role-check gerçek; farklı cihazlara dağıtım, uzak push ve MFA hizmeti yok, sahte başarı gösterme. Local profil test dışında public dağıtılmayacak. Kaynak video yükleme yok; yalnız izinli dosya materyali. Yeni kursun aynı SQLite kurulumunda öğrenci/guest hesabına görünmesini restart dahil kanıtla.
