> **TARİHSEL — V10.1 ALTI FAZ (2026-12-02):** Bu belge yürürlükten kaldırılmıştır. Bağlayıcı direktif `BEUN_Academy_Qoder_DeepSeek_6_Faz_MASTER (1).md` (V10.1→V11.0). Yalnız tarihsel ürün/iş envanteri olarak okunur; yeni master üretilmez.

> **YÜRÜRLÜKTEN KALDIRILDI (V10, 2026-12-01):** Bu belgedeki Sol/Terra/Luna çalışma modeli geçersizdir. Bağlayıcı orchestration: `00_MASTER_DIREKTIF_V10.md` (kontrollü multi-agent A1–A7, tek yazıcı, QA kapısı). Çelişmeyen ürün gereksinimleri korunur.

# BEÜN ACADEMY — Sol, üç Terra ve Luna

## ORG-01 — Gerçek ajan hiyerarşisi
Ana oturum GPT-6.2 Sol High (kullanıcı seçer; araçta görünmüyorsa doğrulanmış sayma). Tam üç ana departman: `@frontend-lead`, `@backend-lead`, `@database-lead`. Terra; son raporda gerçek `gpt-6.1-terra` kabul edilmişti, mevcut ID'yi araçtan doğrula. Mikro görevler `gpt-6-luna` veya aracın açıkça doğruladığı Luna ID. Başka model kullanma; model yoksa ilgili işi BLOCKED. Sol yönetim/koordinasyon/review, doğrudan kod/terminal/DB/build yok. Terra araştırma, mimari, sözleşme, plan, görev ayrımı ve sonuç review; Luna somut implementasyon, test, dosya değişimi, araştırma, terminal ve build. Nested subagent yoksa Sol gerçek Luna'ları Terra görev kartıyla doğrudan başlatır; sonuçları Terra inceler. Ajan taklidi yok.

## ORG-02 — Departman kartları
| Terra | Sahiplik | Luna görev havuzu |
|---|---|---|
| Frontend | UI, Expo Router, Figma, token, native, adaptive, motion, a11y | @figma-research, @uiux-designer, @design-system, @guest-ui, @student-ui, @studio-ui, @motion, @adaptive-layout, @android-native, @ios-native, @accessibility, @visual-qa, @expo-web |
| Backend | Auth/catalog/domain, player, quiz/XP, Studio/publish, kişisel servisler | @auth, @catalog, @learning-engine, @youtube-engine, @quiz-engine, @gamification, @admin-studio, @publishing, @notifications, @backend-security, @content, @video-content, @media-storage |
| Database | SQLite otoritesi, migration, seed, query, cache, offline, gelecekteki Supabase | @sqlite, @schema, @migration, @cache, @offline, @data-integrity, @seed, @supabase-readiness |
| Bağımsız, Sol'a rapor | Implementer olmayan Luna reviewer | @qa, @performance, @android-device, @release, @github, @documentation |

Roller mantıksal; hepsini aynı anda başlatma. 3 Terra salt okunur inceleme yapabilir. İlk uygulama dalgası en fazla iki bağımsız Luna yazıcısıyla; gerçek ajan kapasitesi ve çakışmasız sahiplik izin verirse genişlet, maliyet ve kaliteyi dengele. Sol düşünme eforunu gerçek araç seçeneklerine göre, Terra görev riskiyle uyumlu seçer; olmayan efor alanı gönderme. Her ortak dosya (lockfile, app.config, route layout, token, native shared bridge, repository contract, appServices, migration numarası, generated types) tek lease. Farklı dallar otomatik çakışmaz varsayma; snapshot/hand-off explicit. Git reset/clean, kullanıcı değişikliğini overwrite ve gereksiz SDK upgrade yok.

## ORG-03 — İş paketi kartı
```text
ID / Faz / Gereksinimler:
Terra sorumlusu / Luna owner / gerçek model ve efor:
Önkoşul ve gerçek kaynak snapshot:
READ_SCOPE (gerçek dosya, ilgili skill):
WRITE_SCOPE (tek yazıcı lease):
Mevcut davranış + kanıt / hedef davranış:
En küçük anlamlı dikey dilim:
TDD: başarısız test/repro → implement → hedefli pass:
Görsel/motion/native/veri kabulü:
Bağımsız Luna review / Terra review / Sol kabul:
Teslim: diff, komut/exit code, kanıt, engel, sıradaki paket:
```

## ORG-04 — Tek çalışma döngüsü
Önce sözleşme, sonra kod; her dilim gerçek işleyen UI+service+DB ve test içersin (yalnız UI token veya migration gibi bağımsız altyapıda uygun kabul). İş kartı başına bir owner; her küçük buton için ayrı ajan açma. Terra işin diff'ini ve kanıtını inceler; Sol kritik kapılarda ve görsel kabulde denetler. Test/performans/QA bağımsız olmalı. Red → ilgili owner düzeltme → yeni kanıt. Tamamlanan paketler tekrar edilmez. Bir engel varsa bağımsız sonraki hazır paketi seç. Tek devam kaydı `14_DURUM_SABLONU.md`. Kota/araç kaybında durumu, yarım değişiklikleri ve sonraki komutu yaz; sonsuz retry yok. /goal yetki veya kota sınırını kaldırmaz. Kullanıcıya aynı planı tekrar tekrar onaylatma; gerçek yeni risk/izin haricinde onaylı kapsamı uygula.
