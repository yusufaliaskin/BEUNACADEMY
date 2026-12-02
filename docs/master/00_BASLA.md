# BEÜN ACADEMY — TEK BAŞLANGIÇ BELGESİ (V10.1 / altı faz)

**Bu klasör tek güncel ürün ve yürütme şartnamesidir.** Bağlayıcı direktif: `C:\Users\yusuf\Downloads\BEUN_Academy_Qoder_DeepSeek_6_Faz_MASTER (1).md` (**V10.1 → V10.2 → V10.3 → V10.4 → V10.5 → V11.0**). Bu belge o direktifin yerel okuma haritasıdır; çelişki halinde indirilen direktif üstündür. Önceki 125 görev kartlı / 10 fazlı yönetim yürürlükten kaldırılmıştır; yeni master üretilmez.

Proje: `C:\Users\yusuf\Desktop\BEUN Academy` · Web (salt okunur sözleşme kaynağı): `C:\Users\yusuf\Desktop\BEUN Academy Web` · Devam kaydı: `.argon/CONTINUATION_STATE.md`

## Değişmez kararlar (V10.1 altı faz)

- **Tek ajan.** Alt ajan/swarm/worker/dispatch yok. Tek ana ajan planlar, araştırır, tasarlar, kodlar, denetler ve doğrular. A1–A7 yalnız uzmanlık şapkalarıdır.
- **Faz sırası.** V10.1 teknik stabilizasyon; V10.2 tam Supabase geçişi; V10.3 tasarım/UI/motion; V10.4 mimari/güvenlik/temizlik/performans; V10.5 nihai QA ve gerçek Android; V11.0 production APK/AAB ve GitHub teslimi. Sonraki faz kullanıcı talimatıyla başlar.
- **V10.1 gerçeği.** Local SQLite authority geliştirme runtime'ı olarak kalır; kapsamlı SQLite retirement V10.4'te, hosted Supabase geçişi V10.2'de. Bu fazda canlı demo verisi silinmez, GitHub push yapılmaz.
- **Supabase Only hedefi.** Tek Supabase projesi, tek PostgreSQL, tek Auth, tek Storage. Hosted migration sahibi web projesidir; mobil bağımsız hosted migration yapmaz.
- **Ürün:** ücretsiz eğitim; 5 kurs/15 modül/30 ders, 7 soru tipi, quiz/final/practice, 15 mini proje, öğrenim yolları, Admin Studio, resmi YouTube player. XP/rozet/streak/ödeme/indirme/offline paket/mobil not/sosyal/mesajlaşma yok.
- **Tasarım:** white-first; BEÜN kırmızı/lacivert/beyaz; turkuaz/lime yasak; Apple motion + native Liquid Glass; floating 5 sekmeli navbar; tablet rail; light/dark; a11y; 320–768 responsive.
- **Kanıt:** gerçek komut + exit code + browser/native kanıt. Mock testi hosted PASS değildir; web motion native PASS değildir. BLOCKED/NOT RUN ayrı raporlanır.

## Bu belgenin geçersiz kıldığı eski kararlar

| Eski | Neden geçersiz |
|---|---|
| Tek ajan / alt ajan yasak (V8) | Kullanıcı V10 multi-agent kararı |
| SQLite development authority korunur (V9 §19) | Supabase Only Override |
| Production'da SQLite cache | Supabase Only Override |
| Offline eğitim paketi / local fallback | Supabase Only Override |
| Sol/Terra/Luna, `/swarm`, `/goal` akışı (`02_ORKESTRASYON.md`, `16_GOAL.md`) | V10 orchestration |
| `09_DATABASE.md`, `12_CACHE_OFFLINE.md` | Supabase Only |
| `15_FAZLAR.md` F00–F09 | V10 P00–P27 + S0–S8 |

Çelişen belgeler yalnız çalışma/mimari yürütme bakımından geçersizdir; içlerindeki çelişmeyen ürün/tasarım gereksinimleri V10 ile birlikte okunabilir.

## Okuma haritası

| Belge | İçerik |
|---|---|
| `00_MASTER_DIREKTIF_V10.md` | **Bağlayıcı master**: orchestration, ajan kadrosu, Supabase Only, S0–S8, fazlar, QA, yasaklar |
| `03_SKILL_KATALOGU.md` | Gerçek skill envanteri ve görev eşlemesi |
| `04_URUN_MARKA_FIGMA.md` | Ürün, marka, Figma tarayıcı protokolü |
| `05_FRONTEND.md` | Ekran/component tasarım gereksinimleri |
| `06_MOTION_NATIVE_ADAPTIVE.md` | Apple motion, native cam, responsive |
| `07_AUTH_MISAFIR.md` | Auth/misafır gereksinimleri (çalışma modeli V10) |
| `08_BACKEND.md` | Repository/öğrenme sözleşmeleri |
| `10_YOUTUBE_KURSLAR.md` | Resmi YouTube player ve içerik |
| `11_ADMIN_STUDIO.md` | Admin Studio yüzeyleri |
| `13_QA_RELEASE.md` | QA, kanıt, release standardı |
| `14_DURUM_SABLONU.md` | Devam kaydı şablonu |
| `17_TASARIM_REFERANSLARI.md` | 17 referans görselin ekran uyarlaması |
| `01_PLAN_DENETIM.md` | Tarihsel denetim yöntemi (yürütme modeli V10) |
| `02_ORKESTRASYON.md`, `09_DATABASE.md`, `12_CACHE_OFFLINE.md`, `15_FAZLAR.md`, `16_GOAL.md` | **Yürürlükten kaldırıldı** (V10) |

## İlk yürütme kuyruğu

1. **K0 — Baseline (A7):** `tsc --noEmit`, tam Jest, ESLint, 49 route envanteri, preview port durumu.
2. **K1 — S0 envanter/yedek (A6):** SQLite/local authority envanteri, DB yedekleri, migration head.
3. **K2 — S1 sözleşme (A1):** web `docs/shared-backend/` gerçekliği, schema mapping, BACKEND_GAPS.
4. **K3 — P02 UI bulguları (A3/A2):** UI-ONB-002, UI-EXPLORE-001, UI-HOME-001, UI-SEARCH-001, UI-LESSON-002, UI-TABLE-002, UI-COVER-001, UI-CTA-001 doğrulama.
5. **K4 — Motion envanteri (A3).**
6. **K5 — Supabase foundation (A1+A4):** S2.

Kullanıcı onayı gereken işler: canlı schema/migration, gerçek veri aktarımı, ücretli servis, mağaza yayını, veri kaybı riski. Bunlar dışında kesintisiz ilerle; "devam edeyim mi" diye sorma; her dilimde checkpoint güncelle ve sıradaki bağımsız karta geç.
