# Beün Academy | Neon / Swarm başlangıç sözleşmesi
**V1.0 · 26 Kasım 2026 · Greenfield mobil uygulama**

## Kullanım (kullanıcı için)
ZIP'i aç. İçindeki `BEUN_ACADEMY_MASTER` klasörünü yeni Beün Academy çalışma alanında `docs/master/` olarak sakla. Henüz proje yoksa klasörü çalışma alanının dışında tutup Neon'a tam yolunu ver; P00 iş paketi onu yeni repo içine alacak. Antigravity'de erişilebiliyorsa Gemini 4 Neon / High seç. Aşağıdaki tek komutu gönder. Her dosyayı ayrı sohbet mesajına yapıştırma; dosya yolu vererek bağlamı ekonomik tut.

```text
/swarm Beün Academy GREENFIELD geliştirmesini başlat. Ana orkestratör Gemini 4 Neon High; kendin uygulama kodu yazma. Önce docs/master/00_BASLA.md ve 01_ORKESTRASYON.md dosyalarını oku, 02_URUN_MARKA_FIGMA.md ile 03_SKILL_KATALOGU.md'yi kullanarak P00'ı başlat. Sonra 04_FRONTEND.md, 05_BACKEND.md, 06_DATABASE.md ve 07_QA_RELEASE.md içindeki bağımlılık sırasına göre büyük iş paketleri halinde ilerle. Her pakete ayrı uzman persona/model/yazma alanı ata, gerçek SKILL.md dosyalarını okut; en fazla 2–3 aktif kodlayıcı ve ihtiyaç halinde bir bağımsız verifier kullan. Mikro görevlere veya tekrarlanan planlara bölme. Eski AXON'u doğrulanmış arşiv dışında taşıma; production Supabase'i silme. Beün kurumsal renkleri ve yeni Figma ana referans, iOS native Liquid Glass, Android gerçek refraksiyon. 08_DURUM_SABLONU.md üzerinden tek devam kaydı tut. P00 sonunda çalışan temiz proje iskeleti ve doğrulanmış kontrat teslim et; engel olmayan işlere devam et, yalnız yıkıcı/ücretli/production/kimlik işlemlerinde gerekli onayı iste. Gerçek kod, gerçek görsel ve gerçek standalone APK hedefle.
```

## Belge haritası
| Dosya | Okuyucu | Amaç |
|---|---|---|
| 00_BASLA.md | Neon | Başlatma ve sıra |
| 01_ORKESTRASYON.md | Neon + lead'ler | Swarm, model, sahiplik, P00, çalışma kuralları |
| 02_URUN_MARKA_FIGMA.md | Ürün/Design Lead | Beün kimliği, Figma analizi, ekran sözleşmesi |
| 03_SKILL_KATALOGU.md | Neon ve tüm ajanlar (ilgili satır) | Kaynakları doğrulanmış skill yönlendirmesi |
| 04_FRONTEND.md | F Lead | Tasarım, navigasyon, cam, bütün mobil ekranlar |
| 05_BACKEND.md | B Lead | Auth, katalog, öğrenme, quiz, kişisel servisler |
| 06_DATABASE.md | D Lead | Supabase, RLS, SQLite, offline sync |
| 07_QA_RELEASE.md | QA ve build ajanı | Entegrasyon, performans, gerçek cihaz, APK/iOS |
| 08_DURUM_SABLONU.md | Neon | Tek devam kaydı ve kabul kanıtları |
| AGENTS.md | Proje ajanları | Repo'ya alınacak kısa kalıcı kurallar |

## Kesin ürün kararları
- Görünen ürün adı **Beün Academy**. Eski AXON UI ve mor/lavanta marka kimliği taşınmaz. Kurumsal BEÜN kırmızı ve turkuaz, nötr açık/koyu zeminler; doğru logo kaynak varlığından gelir. Marka izni doğrulanana dek resmi üniversite ürünü olarak yayınlanmaz.
- Mobil, React Native + Expo + TypeScript + Expo Router. Android ve iOS; Expo Web yalnız hızlı görsel kontrol. Supabase Auth/Postgres/Storage + SQLite offline. Sürüm ve bağımlılıkları P00 güncel uyumluluk matrisinden seçer.
- Üç ana faz **Frontend (F), Backend (B), Database (D)**. P00 ortak hazırlık kapısı, QA ortak kapanış kapısı; bunlar dördüncü/beşinci ana ürün fazı değildir.
- Sıfırdan kaynak kod: eski AXON'u yalnız şartname, güvenlik dersleri, doğrulanmış marka varlıkları ve veri uyumluluğu için salt okunur incele. Yeni repo bağımsızdır. OpenAtlas, AXON Web, Beün AI ve diğer projelere yazma.
- Gerçek öğrenme: keşif → kursa başla → ders → quiz → doğrulanmış ilerleme/XP → devam. Ücretsiz eğitim varsayımı; Figma'daki varsa checkout/ücretli alanları kopyalama. Erişim politikası (herkese açık kayıt mı, üniversiteyle sınırlı mı) henüz kesin değil; P00'da karar kaydı, staging'de güvenli varsayılan, prod açılışında onay.
- Ana beş sekme önceki ürün tercihiyle Ana Sayfa, Keşfet, Öğrenimim, Kaydedilenler, Arama. Yeni Figma farklı nav gösteriyorsa bilgi mimarisi farkını raporla, ürün onayı olmadan sekmeleri sessizce değiştirme. Profil/ayarlar ikincil.

## Yürütme sırası (az sayıda büyük paket)
| Sıra | Paket | Önkoşul / bitiş kapısı |
|---|---|---|
| 0 | P00: temiz kurulum + referans/kontrat hazırlığı | Arşiv, marka ve Figma erişim durumu; çalışan iskelet; env ve API kontratı |
| 1 | F1: design system + shell; D1: Supabase şema/RLS | P00; ortak türler/semantik tokenlar kilitli; staging schema ve RLS testleri |
| 2 | F2: native navigation/glass; B1: Auth/katalog | F1 shell; D1 schema; gerçek auth/katalog akışı, cam prototipi ve fallback |
| 3 | F3: keşif/kurs ekranları; B2: öğrenme/quiz/XP; D2: transaction/receipt | B1 ve D1; B2/D2 önce ortak receipt kontratı, sonra çakışmasız implementasyon |
| 4 | F4: ders/quiz ekranları; D3: SQLite/outbox; B3: kişisel servisler | B2 kontratı; D3 bağımsız yerel test + entegrasyon; gerçek ders/quiz akışı |
| 5 | F5: auth/kişisel ekranlar + motion/a11y; B4: entegrasyon/güvenlik; D4: veri uyumu | Önceki paketlerin sözleşme ve kanıtları; bütün route'lar ve platformlar denetlenir |
| 6 | Ortak QA/release | Tam regresyon, taze bağımsız APK, iOS imkanları, açık blocker listesi |

Bu sıra kesin bir bağımlılık çerçevesidir, takvim vaadi değildir. Bağımsız işlere erken geçilebilir; aynı anda en fazla 2–3 aktif kodlayıcı, kritik kapıda 1 verifier. Her satırda tek büyük teslim; alt kontrol maddeleri ayrı Swarm görevi değildir. Faz belgelerindeki iş paketlerini sırf bitiş sayısı artsın diye mikro görevlere bölme.

## Sonucun dürüstlüğü
`IMPLEMENTED` kaynak kod; `TESTED` güncel otomatik test; `REVIEWED` bağımsız inceleme; `VERIFIED` o özelliğin bütün gerekli kabul kanıtları; `BLOCKED` dış engel; `PARTIAL` eksik koşul. Figma erişimi yoksa VISUAL_REFERENCE_PENDING; marka RGB/izin yoksa BRAND_SOURCE_PENDING; fiziksel cihaz yoksa DEVICE_PENDING; canlı migration yoksa PRODUCTION_PENDING. Gerçek kodlama engellenmeyen kapsamda sürer. Bir `.hbc` JS bundle veya Metro'ya bağlı dev APK nihai standalone APK değildir.
