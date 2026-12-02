> **Tarihsel arşiv.** Güncel bağlayıcı direktif [BEUN_CODEX_MASTER.md](../../BEUN_CODEX_MASTER.md). Aşağıdaki faz, Qoder/DeepSeek, alt ajan ve SQLite çalışma talimatları yürürlükte değildir.

# BEÜN ACADEMY MOBILE — QODER MASTER DEVELOPMENT DIRECTIVE V10.0

MULTI-AGENT ORCHESTRATION · SUPABASE ONLY · PROFESSIONAL UI/UX · APPLE MOTION · ANDROID RELEASE

**Yürürlük tarihi:** 2026-12-01
**Kapsam:** `C:\Users\yusuf\Desktop\BEUN Academy` (mobil). Web projesi `C:\Users\yusuf\Desktop\BEUN Academy Web` salt okunur sözleşme kaynağıdır.
**Ana devam kaydı:** `.argon/CONTINUATION_STATE.md`

---

## 0. YÜRÜRLÜK, ÜSTÜNLÜK VE ÇELİŞKİ ÇÖZÜMÜ

Bu belge aşağıdaki girdilerin birleşimidir:

1. V9.0 Master Development Directive (148 bölüm, P00–P27).
2. Continuous Professional Design Refinement direktifi (20 madde).
3. Supabase Only Architecture Override (bu belgenin en yeni mimari kararı).
4. Bu oturumdaki kullanıcı kararı: **kontrollü multi-agent orchestration**.
5. Mevcut checkpoint, gerçek kaynak kod ve test baseline.

### 0.1 Kesin üstünlük sırası

1. Bu V10 belgesi.
2. Kullanıcının güncel açık talimatı.
3. `.argon/CONTINUATION_STATE.md` doğrulanmış durum kaydı.
4. V9 ürün/tasarım gereksinimleri (bu belgeyle çelişmeyen kısımlar).
5. `docs/master/` altındaki diğer belgeler (çelişmeyen kısımlar).
6. `docs/contracts/`, `docs/design-audit/`, `docs/shared-backend/`.

### 0.2 Bu belgenin değiştirdiği kararlar

| Eski karar | Yeni karar (V10) |
|---|---|
| Tek ajan, direct coding | Kontrollü multi-agent orchestration; orchestrator kod yazmaz |
| Alt ajan / swarm yasak | Uzman alt ajanlar zorunlu; gerçek Qoder Agent tool ile |
| SQLite development authority korunur | SQLite/local authority nihai mimariden **tamamen kaldırılır** |
| Production'da SQLite cache kullanılabilir | SQLite cache dahi yasak; tek kalıcı kaynak Supabase |
| Offline eğitim paketi / local fallback | Offline'ta açık network-error/retry/reconnect; sessiz fallback yasak |
| Notlar mobilde kapsam dışı | Notlar mobilde **hâlâ kapsam dışı**; veri ailesi web'de kalır (bkz. §6.9) |
| V5 Sol/Terra/Luna, `/swarm`, `/goal` akışı | Geçersiz; V10 orchestration protokolü geçerli |
| `09_DATABASE.md`, `12_CACHE_OFFLINE.md` bağlayıcı | Yürürlükten kaldırıldı (Supabase Only) |

Çelişki bulunduğunda: uydurma çözüm yok; bu belge + checkpoint esastır; yeni çelişki doğarsa orchestrator bunu checkpoint'e "CONFLICT" olarak yazar ve kullanıcıya tek soruda sunar.

### 0.3 V10.1 AMENDMENT — SINGLE-AGENT (2026-12-01)

Kullanıcı kararı: **multi-agent orchestration sona ermiştir.** Bu belgenin §1 (çalışma modeli), §2.2–§2.4 (alt ajan tipleri, sınırlar, skill matrisi), §3 (ajan kadrosu/sahiplik), §4 (görev kartı protokolü) ve §9'daki ajan paralelliği **yürürlükten kaldırılmıştır**.

- Tek ana ajan bütün planlama, araştırma, tasarım, frontend, backend, database, güvenlik, animasyon, performans, test, entegrasyon ve doğrulamayı **doğrudan kendisi** yürütür.
- Alt ajan, agent dispatch, swarm, worker, named worker ve orchestrator rolü **yoktur**.
- A1–A7 isimleri artık ajan değil, tek ajanın üstlendiği **uzmanlık şapkalarıdır** (Supabase/Backend, RN/Expo, UI/UX+Motion, Auth/Security, Performance, Integration, QA).
- Kalan her şey aynen bağlayıcıdır: §5 Supabase Only, §6 S0–S8 geçişi, §7 ürün/tasarım/motion, §8 faz planı, §10 QA/kanıt, §11 checkpoint, §12 yasaklar, §13 DoD, §14 rapor.
- İş sırası: §9 kuyruğu tek ajan tarafından sıralı yürütülür; bağımsız işler arasında kullanıcı onayı istenmez, gerçek onay sınırları korunur.
- V10.1 belge üstünlüğü: bu ek, V10'un yalnız çalışma-modeli bölümlerini değiştirir; ürün ve mimari hükümler aynen geçerlidir.

### 0.4 SIX-PHASE SUPERSESSION (2026-12-02)

Bağlayıcı direktif artık `C:\Users\yusuf\Downloads\BEUN_Academy_Qoder_DeepSeek_6_Faz_MASTER (1).md` dosyasıdır ve faz modeli **V10.1 → V10.2 → V10.3 → V10.4 → V10.5 → V11.0** olarak değişmiştir.

- Bu belgenin P00–P27 / S0–S8 faz numaralandırması ve görev-kuyruğu yürütmesi yalnız tarihsel referanstır; aktif iş sırası indirilen altı faz direktifinden okunur.
- V10.1'de local SQLite authority geliştirme runtime'ı olarak kalır; kapsamlı SQLite retirement V10.4, hosted Supabase geçişi V10.2 fazına taşınmıştır.
- Bu belgedeki ürün, marka, motion, güvenlik ve kanıt ilkeleri çelişmediği sürece geçerlidir.
- `02_ORKESTRASYON.md`, `09_DATABASE.md`, `12_CACHE_OFFLINE.md`, `15_FAZLAR.md`, `16_GOAL.md` tarihseldir; yeni master üretilmez.

---

## 1. KESİN ÇALIŞMA MODELİ — KONTROLLÜ MULTI-AGENT

### 1.1 Orchestrator (ana ajan) sorumluluğu

Orchestrator **uygulama kodu yazmaz**. Görevleri:

- Checkpoint okumak, gerçek proje durumunu doğrulamak.
- İşleri bağımsız, doğrulanabilir görev kartlarına bölmek.
- Alt ajan seçmek, dosya sahipliği vermek, bağımlılık sıralamak.
- Sözleşmeleri ve acceptance criteria'yı görev kartına taşımak.
- Kod denetimi, sonuç doğrulama, QA kararını kabul/reddetmek.
- Checkpoint, faz durumu ve nihai raporu yazmak.
- Yalnız entegrasyon çakışmalarını çözmek ve küçük yönlendirme düzeltmelerini (ör. tek satır import) koordine etmek — bu bile tercihen ilgili uzmana görev kartı olarak gider.

İstisna: orchestrator yalnız `docs/master/**`, `AGENTS.md`, `.argon/**`, `docs/design-audit/**` gibi yönetim belgelerini doğrudan yazabilir.

### 1.2 Uzman alt ajanlar (implementasyon)

Bütün implementasyon işleri uzman alt ajanlara dağıtılır:

1. **A1 — Supabase & Backend Integration Engineer**
2. **A2 — React Native & Expo Frontend Engineer**
3. **A3 — UI/UX & Motion Design Engineer**
4. **A4 — Authentication & Security Engineer**
5. **A5 — Mobile Performance Engineer**
6. **A6 — Integration Engineer**
7. **A7 — Independent QA & Verification Engineer**

Rol tanımları §3'tedir. Her ajan kendi uzmanlık alanına giren dosyalarda yazar; alan dışına çıkmaz.

### 1.3 Eşzamanlılık

- Başlangıçta en fazla **2–3 implementasyon ajanı** eşzamanlı.
- QA ajanı implementasyonla aynı anda yalnız bağımsız kapsamda çalışır; aynı dosya setini doğrulamaz.
- Paralellik dinamik yönetilir: bağımlılık, çakışan dosya, kota ve model kapasitesi.
- Bağımsız olmayan işler sıralı yürütülür.
- Aynı anda 3'ten fazla ajan yalnız kullanıcı açıkça onaylarsa.

### 1.4 Tek yazıcı ilkesi (kesin)

- Bir dosyayı aynı anda yalnız bir ajan yazar.
- Orchestrator her görev kartında **sahip dosya glob'larını** yazar ve checkpoint'te kiralama defteri tutar.
- Aynı dosya iki kartta geçecekse kartlar sıralanır veya tek sahipte birleştirilir.
- A3 (design-system) ile A2 (ekranlar) ortak bileşen değişikliğinde: bileşen değişikliğini A3 yapar, A2 yalnız tüketir; QA çapraz etkiyi doğrular.

### 1.5 Ajan bağlamı (context) disiplini

Her alt ajana **tüm konuşma geçmişi gönderilmez**. Görev istemi şunları içerir:

- 5–10 satırlık güncel durum özeti (checkpoint'ten).
- Görev kartı: hedef, kapsam, sahip dosyalar, okunacak dosyalar.
- İlgili sözleşme bölümleri (tam dosya değil, ilgili başlıklar).
- Acceptance criteria ve doğrulama komutları.
- Yasaklar ve yazma sınırları.
- Çıktı formatı: değişen dosyalar, komutlar + exit kodları, kanıt, açık riskler.

Ajan kendi başına repo taramasını genişletmemeli; gerekiyorsa orchestrator önce Explore/Investigator ile konumu daraltır.

### 1.6 Düzeltme döngüsü

- QA FAIL → aynı sahip ajana en fazla **2 düzeltme turu**.
- 2 turda çözülmezse: BLOCKED, kök neden, denenen yollar, öneri checkpoint'e yazılır; bağımsız işlere devam edilir.
- Aynı başarısız komut tekrarlanmaz.
- "Sonsuz test/plan döngüsü" yasak; hedefli doğrulama esastır.

### 1.7 Kaynak tükenmesi, 429, timeout, context limit

- Yeni görev dağıtımı durdurulur.
- Checkpoint'e şunlar yazılır: tamamlanan kartlar, yarım kartın son doğrulanmış adımı, değişen dosyalar, çalışan komutlar, açık blocker, sıradaki adım.
- Tamamlanmış iş **tekrar yapılmaz**.
- Devam ederken taze/uygun ajan seçilir ve derlenmiş özet verilir.
- "Sınırsız çalıştım" iddiası yasak.

### 1.8 Görev takibi

- Orchestrator Qoder `TaskCreate/TaskUpdate/TaskList` ile kart durumunu izler.
- Kart durumları: `pending → in_progress → (QA) → completed | blocked`.
- Kart kapanmadan "bitti" denmez.

---

## 2. GERÇEK QODER YETENEKLERİ (DOĞRULANMIŞ)

Bu bölüm bu oturumda **gerçekten mevcut** araçlara dayanır. Olmayan özellik uydurulmaz.

### 2.1 Mevcut ve kullanılabilir

| Yetenek | Durum | Kullanım |
|---|---|---|
| `Agent` tool — alt ajan çalıştırma | VAR | Uzman ajan dispatch'i |
| Paralel ajan çağrısı (tek mesajda çoklu Agent) | VAR | Bağımsız işlerde 2–3 paralel |
| Arka plan ajanı + tamamlanma bildirimi | VAR | Uzun analiz/test işleri |
| `isolation: "worktree"` | VAR | Riskli/izole denemeler |
| `mode` (default / acceptEdits / auto / dontAsk / plan / yolo) | VAR | Görev tipine göre |
| Ajan listesi | VAR | Aşağıdaki tipler |
| `Skill` tool | VAR | Uzmanlık skill'leri |
| `SearchWorkspace`, `Grep`, `Glob`, `Read` | VAR | Kod keşfi |
| `Bash` (Git Bash) | VAR | Test/build/script |
| MCP: figma, context7, rea, office, node-repl, qmind, sites, qoder-settings, builtin | VAR | Gerçek entegrasyonlar |
| Task araçları | VAR | Kart takibi |
| Playwright QA harness (`.argon/qa-local/*.cjs`) | VAR | Chrome ile görsel/fonksiyonel kanıt |
| Yerel skill'ler (`.agents/skills/`) | VAR | expo-*, api-and-interface-design |
| Plugin skill'leri | VAR | superpowers, ui-ux-pro-max, frontend-design, caveman, design-review, product-design, expo-*, supabase, mobile-* |
| `.agent-browser` / `webapp-testing` skill'i | VAR | Tarayıcı otomasyonu |

### 2.2 Doğrulanmış alt ajan tipleri

| `subagent_type` | Rol | Not |
|---|---|---|
| `Explore` | Yalnız kod konumu/keşif | Kod yazmaz |
| `Plan` | Mimari/uygulama planı | Kod yazmaz |
| `general-purpose` | Çok adımlı araştırma/uygulama | Geniş görev |
| `feature-dev:code-explorer` | Derin feature izleme | Read-only analiz |
| `feature-dev:code-architect` | Feature mimari blueprint | Tasarım |
| `feature-dev:code-reviewer` | Bağımsız kod incelemesi | A7 ile birlikte |
| `context7:docs-researcher` | Kütüphane dokümanı | Sürüm uyumu |
| `caveman:cavecrew-builder` | 1–2 dosya cerrahi düzenleme | Küçük fix |
| `caveman:cavecrew-investigator` | Konum tespiti | Read-only |
| `caveman:cavecrew-reviewer` | Diff review | A7 destek |

### 2.3 Sınırlar (uydurulmayacak)

- **Quest Mode / Experts Mode / named worker registry / `/swarm` komutu bu oturumda yok.** Kullanılmaz, varmış gibi raporlanmaz.
- Alt ajan **resume edilemez**; her dispatch taze ajan + kendi kendine yeterli brief ister.
- Alt ajana özel model ID seçimi garanti değildir; oturum modeli miras alınır.
- Alt ajan nested subagent açmaz (bu projede yasak).
- "Everything Claude Code" adlı kurulu skill yok; eşdeğerleri: `superpowers:*`, `andrej-karpathy-skills:karpathy-guidelines`, `code-review`, `verification-before-completion`.
- Kurulmamış skill "kullanıldı" diye raporlanmaz. Gerçek dosya/oturum kanıtı yoksa NOT RUN.

### 2.4 Skill dağıtım matrisi

| Ajan | Birincil skill'ler |
|---|---|
| Orchestrator | `superpowers:writing-plans`, `superpowers:dispatching-parallel-agents`, `superpowers:verification-before-completion`, `andrej-karpathy-skills:karpathy-guidelines` |
| A1 Supabase | `supabase`, `supabase-postgres-best-practices`, `expo-data-fetching`, `.agents/skills/api-and-interface-design`, `security-review` |
| A2 RN/Expo | `expo-router`, `expo-native-ui`, `expo-ui`, `expo-project-structure`, `react-native-best-practices`, `vercel-react-native-skills`, `mobile-ui-standards`, `mobile-responsive`, `design-review:accessibility-review` |
| A3 UI/UX+Motion | `ui-ux-pro-max`, `ui-ux-pro-max-skill:design-system`, `ui-ux-pro-max-skill:ui-styling`, `frontend-design`, `apple-design`, `gestures`, `animate`, `animation-performance`, `.agents/skills/expo-animation`, `find-animation-opportunities`, `improve-animations`, `choreograph`, `design-review:design-qa` |
| A4 Auth/Security | `security-review`, `supabase` (Auth bölümü), `mobile-sign-up-testing`, `mobile-app-debugging`, context7 ile resmi doküman |
| A5 Performance | `animation-performance`, `.agents/skills/expo-animation`, `react-native-best-practices`, `vercel-react-native-skills` |
| A6 Integration | `.agents/skills/expo-data-fetching`, `.agents/skills/api-and-interface-design`, `superpowers:test-driven-development`, `superpowers:systematic-debugging` |
| A7 QA | `superpowers:verification-before-completion`, `superpowers:requesting-code-review`, `code-review`, `design-review:design-qa`, `design-review:visual-regression-review`, `webapp-testing`, `agent-browser` |

Kural: her paket başında ilgili SKILL.md gerçekten okunur; skill adı listelemek kanıt değildir.

---

## 3. AJAN KADROSU, DOSYA SAHİPLİĞİ VE DEVRİ

### 3.1 Sahiplik matrisi (tek yazıcı)

| Ajan | Sahip olduğu alanlar (glob) | Yazamaz |
|---|---|---|
| Orchestrator | `docs/master/**`, `AGENTS.md`, `.argon/**`, `docs/design-audit/**` | `src/**`, `__tests__/**`, `scripts/**` |
| A1 Supabase | `src/data/supabase/**`, `src/services/supabase/**`, `src/services/integration/supabase*`, `src/config/env.ts`, `src/contracts/**`, `docs/shared-backend/**`, `supabase/types/**`, `supabase/migrations/**` (yalnız test/fixture; hosted migration yok) | UI, design-system |
| A2 RN/Expo | `src/app/**` (auth route dosyaları hariç), `src/features/**/ui/**` (design-system ve onboarding illustration hariç), `src/features/**/hooks/**`, `src/features/**/domain/**` | `src/design-system/**`, `src/data/supabase/**` |
| A3 UI/UX+Motion | `src/design-system/**`, `src/features/onboarding/ui/OnboardingIllustration.tsx`, `src/features/onboarding/ui/OnboardingScreen.tsx`, motion presetleri, theme token'ları | Ekran iş akışları, backend |
| A4 Auth/Security | `src/features/auth/**`, `src/services/auth/**`, `src/app/(auth)/**`, `src/providers/AuthGateContext*`, `src/providers/RootProviders.tsx` (auth bölümü), `app.config.ts` (scheme/plugin), deep-link auth callback, secure storage adapter | Genel UI, catalog |
| A5 Performance | Profil/benchmark scriptleri + orchestrator'ın kiraladığı hedef dosyalar | Sahipsiz dosya |
| A6 Integration | `src/sync/**`, `src/storage/**` (kaldırma işleri), `src/features/local-authority/**`, `scripts/local-authority-*`, `__tests__/backend/**`, `__tests__/services/**`, `__tests__/storage/**` | UI, design-system |
| A7 QA | `docs/design-audit/**`, `artifacts/**`, test çalıştırma | `src/**`, `app.config.ts`, `package.json` |

### 3.2 Rol tanımları

**A1 — Supabase & Backend Integration Engineer (tek Supabase sorumlusu)**
- Supabase client singleton, typed repository/provider katmanı, RPC/RLS tüketimi, Storage entegrasyonu, error mapping, retry/idempotency, cache invalidation, env doğrulama.
- Ortak backend sözleşmelerini salt okunur okur; tahmini tablo adıyla kod yazmaz.
- Hosted migration push etmez; canlı veride izinsiz mutation yapmaz.
- `docs/shared-backend/BACKEND_GAPS.md` sahibi.

**A2 — React Native & Expo Frontend Engineer**
- Route'lar, ekranlar, feature hook/domain bağlantıları, loading/empty/error/success durumları, klavye/back/safe-area davranışı.
- Provider'ı değiştirmeden çalışan ekranları korur; veri erişimini typed repository üzerinden tüketir.

**A3 — UI/UX & Motion Design Engineer**
- Design token'ları, ortak bileşenler, optik simetri, tipografi, light/dark, Apple motion presetleri, gesture mikro etkileşimleri, floating navbar/rail, glass yüzeyler.
- Ortak sorunu merkezi bileşende çözer; her ekranda ayrı patch yapmaz.

**A4 — Authentication & Security Engineer**
- Supabase Auth akışları, SecureStore session, refresh rotation, deep link/PKCE, OTP/verification/recovery yüzeyleri, hesap silme akışı, secret taraması, session lifecycle.
- Auth istemci yapılandırması A1 ile sözleşme üzerinden koordine edilir; dosya sahipliği ayrıdır.

**A5 — Mobile Performance Engineer**
- Cold/warm start, JS/UI thread, frame time, list virtualization, image decoding, query deduplication, bundle boyutu.
- Ölçüm olmadan FPS iddiası yok; gerçek cihaz yoksa BLOCKED.

**A6 — Integration Engineer**
- Cross-platform senaryolar, SQLite/local authority sökümü, provider cutover, test harness, E2E, veri eşleme/backup/dry-run.
- Supabase veri erişimini A1'in provider'ları üzerinden kullanır.

**A7 — Independent QA & Verification Engineer**
- Kaynak yazmaz. Bağımsız kod review, test/exit code doğrulama, Chrome/Playwright görsel-fonksiyonel kanıt, responsive/a11y/motion ölçümü, PASS/FAIL/BLOCKED/NOT RUN kararı.
- FAIL raporu: dosya:satır, kök neden, beklenen/gerçek, yeniden üretim adımı.

---

## 4. GÖREV KARTI PROTOKOLÜ

Her kart şu alanları taşır:

```
Görev ID:        P02-ONB-001
Faz:             P02
Başlık:          Onboarding dikey ritmi
Sahip:           A3
Sahip dosyalar:  src/features/onboarding/ui/OnboardingScreen.tsx
Okunacak:        docs/design-audit/UI_UX_FINDINGS.md#UI-ONB-002, src/design-system/tokens/*
Bağımlılık:      yok
Hedef:           ...
Yapılmayacak:    ...
Acceptance:      ...
Doğrulama:       npx tsc --noEmit; hedefli jest; Chrome 320/390/844 screenshot
Kanıt yolu:      artifacts/design-audit/after/<id>.png
Rollback:        tek dosya geri alınabilir
```

Kurallar:

- Kart olmadan implementasyon yok.
- Kart sahibi olmayan ajan dosyaya dokunmaz.
- Kart kapanışı QA kararı olmadan `completed` olamaz.
- Bağımsız kartlar paralel; bağımlı kartlar sıralı.
- Kart başına token/çağrı bütçesi: gereksiz repo taraması yok; hedefli okuma.

---

## 5. SUPABASE ONLY MİMARİSİ (BAĞLAYICI)

### 5.1 Tek proje

- URL: `https://uyallpcykygkdcezpgym.supabase.co`
- Ref: `uyallpcykygkdcezpgym`
- Publishable key: `sb_publishable_1q1QxTpW1xaT-nlCa7CdFA_kHoL4uSr`
- Mobil env:
  ```
  EXPO_PUBLIC_SUPABASE_URL=https://uyallpcykygkdcezpgym.supabase.co
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_1q1QxTpW1xaT-nlCa7CdFA_kHoL4uSr
  ```
- İkinci Supabase projesi, ikinci production database, bağımsız mobil backend **yasak**.
- Eski project reference kalıntıları tespit edilir; yanlış projeye bağlantı engellenir.
- Publishable key client bundle'da okunabilir; güvenlik key gizlemeye dayanmaz.

### 5.2 Kalıcı veri aileleri (tamamı Supabase'de)

Hesaplar, profiller, roller, ayarlar (tema/dil/bildirim), eğitimler, kategoriler, hedefler, ön koşullar, modüller, dersler, yazılı içerik ve content block'lar, video kaynakları, materyaller, öğrenim yolları, mini projeler, quiz tanımları/sorular/seçenekler/private answer key'ler, attempt'ler, cevaplar, sonuçlar, yanlış cevap practice geçmişi, kayıtlar, ders/modül/kurs tamamlama, video ilerlemesi, son erişilen ders, bookmark'lar, öğrenme istatistikleri, bildirimler, duyurular, içerik hata raporları, Admin Studio kayıtları, revision/publish/rollback/audit logları.

Gerçek tablo/kolon/RPC/enum/ilişki adları **yalnız** web projesi `docs/shared-backend/` sözleşmelerinden alınır.

### 5.3 Cihazda kalabilecek geçici veriler

- Güvenli Auth session/token (SecureStore).
- RAM query cache, geçici form state, navigation state, animation state.
- OS yönetimli geçici medya cache'i, minimum platform bilgisi.

Bunlar bağımsız database veya ikinci otorite değildir.

### 5.4 Auth

- Tek Supabase Auth; tek ortak UUID; web↔mobil aynı hesap.
- Session cihazda güvenli; merkezi otorite Supabase.
- Access/refresh token log/analytics/crash'e yazılmaz.
- OAuth PKCE, allowlist dar, callback tek kez işlenir.
- CAPTCHA/Turnstile gerçek contract'a göre; sahte token/bypass yasak; secret mobilde yok.

### 5.5 Storage

- Ortak bucket/object path sözleşmesi.
- Course cover, kategori/ders/quiz görseli, proje kapağı, avatar, materyal.
- Private içerik signed URL; expiry/refresh doğru.
- Başka kullanıcının private medyası cache üzerinden gösterilmez.
- YouTube videoları kopyalanıp Storage'a yüklenmez; resmi player.

### 5.6 Admin Studio

- Web Admin Studio merkezi; mobil yetkili Admin Studio korunur.
- Aynı kayıtlar iki yüzeyde görünür.
- Draft/publish/revision/rollback merkezi backend'de.
- Admin yetkisi e-posta karşılaştırmasıyla verilmez; RLS/RPC ile korunur.
- Desteklenen içerik türleri APK/frontend güncellemesi gerektirmeden yayınlanabilir.

### 5.7 Güvenlik

- Service role, secret key, DB password, management token, SMTP/OAuth/Turnstile secret, admin credential, signing key password **mobil bundle'a girmez**.
- Yetkilendirme RLS/RPC/grants/trusted backend ile.
- Quiz answer key client'a gönderilmez; scoring backend'de.
- Kullanıcı yalnız kendi özel verisine erişir; başka UUID göndererek erişim yasak.
- RLS hatası service role/client bypass ile çözülmez.
- Hesap silme yetkili backend işlemiyle; mobile service role ile değil.

### 5.8 Senkronizasyon

- Supabase tek source of truth.
- Web enrollment ↔ mobil My Learning; web/mobil ders tamamlama; video pozisyonu; quiz sonuçları; proje ilerlemesi; bookmark; profil; admin yayın → iki katalog.
- Query invalidation, refetch, app resume, gerektiğinde Realtime; sürekli polling yasak.
- Idempotency: duplicate enrollment/bookmark/submit/completion yok; timeout ≠ kesin başarısız.
- Conflict durumunda kullanıcıya anlaşılır yenileme/çözüm.

### 5.9 Notlar çelişkisinin çözümü

- V9: mobilde yeni Notes provider/UI oluşturma.
- Supabase Override: öğrenci notları merkezi veri ailesinde ve web↔mobil not örneği.
- **Çözüm:** Notlar veri ailesi web tarafında kalır; mobilde Notes UI/provider **oluşturulmaz**. Bu, Supabase-only mimarisini bozmaz; mobil kapsam dışı kalır. Kullanıcı ileride açıkça isterse ayrı görev kartı açılır.

### 5.10 Kapsam dışı (kesin)

XP, rozet, streak, liderlik tablosu, oyunlaştırma, reklam, ödeme, abonelik, ücretli kurs, kurs indirme, offline eğitim paketi, mobil not sistemi, sosyal medya, mesajlaşma, ikinci Supabase projesi, ikinci production DB, gereksiz yeni özellik.

---

## 6. SQLITE / LOCAL AUTHORITY'DEN GÜVENLİ ÇIKIŞ PLANI (S0–S8)

Bu plan, Supabase Only kararının uygulanışıdır. V9 §19 (SQLite koruma) **yürürlükten kaldırılmıştır**; yalnız veri kaybını önleyen arşiv adımları geçerlidir.

### S0 — Envanter ve yedek (A6, A1 gözlemci)
- `src/storage/**`, `src/features/local-authority/**`, `scripts/local-authority-*`, `src/sync/**`, `src/services/integration/**`, `app.config.ts`, `package.json` bağımlılıkları envanteri.
- SQLite DB dosyaları ve migration geçmişi listelenir; **silinmez**.
- Yedek: mevcut DB dosyaları + migration head + seed manifest hash'i `artifacts/backend-migration-backup/` altına kopyalanır (kullanıcı verisi içeriyorsa erişim kısıtlı, secret yok).
- Baseline: `tsc`, hedefli testler, mevcut route inventory.
- Çıkış: envanter tablosu + yedek kanıtı + migration head.

### S1 — Sözleşme alımı (A1)
- Web `docs/shared-backend/` 16 dosyası salt okunur okunur (gerçekten varsa; yoksa mevcut web migration/SQL kaynakları).
- Contract version, web commit/snapshot, migration status, generated types sürümü kaydedilir.
- SQLite ilişkileri ↔ hosted schema mapping tablosu.
- Gap listesi `docs/shared-backend/BACKEND_GAPS.md` güncellenir (SUPPORTED/PARTIAL/MISSING/PROVISIONAL/NOT DEPLOYED/BLOCKED/VERIFIED).
- Çıkış: mapping + gap + bilinmeyenler açıkça listeli.

### S2 — Supabase temeli (A1 + A4)
- Singleton client, SecureStore session adapter, env doğrulama, typed error mapping.
- Typed repository iskeleti; **local fallback yok**.
- Contract testleri: şema/mapper düzeyinde, hosted doğrulama iddiası yok.
- Çıkış: `tsc` 0, contract testleri yeşil, secret taraması temiz.

### S3 — Domain cutover (A1 lead; A2/A4/A6 destek)
Sıra (her adım ayrı kart ve ayrı acceptance):
1. Auth (A4+A1)
2. Catalog/Category/Search
3. Course/Curriculum/Lesson
4. Enrollment/Progress/Video progress
5. Quiz/Practice/History
6. Final/Completion policy
7. Mini projects/Checklists
8. Learning paths
9. Bookmarks/Profile/Settings/Preferences
10. Notifications/Content reports/Feedback
11. Admin Studio
12. Statistics/Media/Storage

Her adım: ekran davranışı korunur, provider değişir, loading/empty/error/retry, idempotency, ownership/RLS hataları doğru eşlenir.

### S4 — Local runtime emekliliği (A6)
- Native in-process authority, loopback server, Metro proxy uygulama yolundan çıkarılır.
- Uygulama Supabase yokken **sessizce local'e düşmez**; network error + retry + reconnect gösterir.
- Testler izole fixture/mock kullanır; mock production'a girmez.
- Çıkış: runtime'da SQLite erişimi yok; offline davranışı doğru.

### S5 — Veri aktarımı (yalnız gerekliyse; A1+A6)
- Gerçek kişisel veri **açık onay olmadan** aktarılmaz.
- Backup → dry run → stable ID mapping → duplicate detection → FK validation → revision preservation → reconciliation → rollback planı.
- Local parola hash'lerinin Supabase Auth uyumlu olduğu varsayılmaz.
- Çıkış: dry-run raporu; onay varsa gerçek aktarım ve doğrulama; yoksa BLOCKED.

### S6 — Bağımlılık ve kod sökümü (A6)
- `expo-sqlite`, local authority scriptleri, PGlite (yalnız test fixture değilse), local env değişkenleri, ilgili tipler/testler kaldırılır.
- Migration geçmişi arşivde; silme öncesi son yedek.
- `rg` ile artık referans kalmadığı kanıtlanır.
- Çıkış: build/typecheck temiz; runtime'da SQLite yok; package.json temiz.

### S7 — Tam doğrulama (A7)
- Lokal tam regresyon, route matrisi, responsive/a11y, motion, cross-platform senaryolar (hosted hazırsa).
- Hosted hazır değilse: gerçek Supabase entegrasyon testleri **BLOCKED/NOT RUN**, mock PASS sayılmaz.

### S8 — Production hazırlık
- Android build/AAB, signing (secret yönetimi), store readiness. Canlı yayın ayrı onay.

---

## 7. KORUNAN ÜRÜN VE TASARIM GEREKSİNİMLERİ

Aşağıdakiler V9 ve Design Refinement'den aynen bağlayıcıdır; yalnız §0.2'deki çalışma/mimari maddeler değişmiştir.

### 7.1 Marka ve tasarım
- White-first; BEÜN kurumsal kırmızı, lacivert, beyaz, nötr griler. Turkuaz/lime aktif marka rengi değil.
- Orijinal logo korunur; yeniden çizilmez.
- Semantic success/warning/error/info marka renginden ayrı.
- Design token'ları: color, surface, typography, spacing, radius, border, shadow, elevation, opacity, icon, stroke, glass, motion, spring, safe area, breakpoints.
- 4/8 tabanlı spacing; gerekçeli optik istisna.
- Light/dark ayrı tasarım; 4.5:1 / 3:1 kontrast; tema geçişinde flash yok.
- Optik simetri: gutter, header, kart, baseline, ikon/logo merkezi, avatar, form, CTA, navbar, grid gap, safe area, sheet padding, modal.
- Tipografi rolleri: display, large title, page title, section title, card title, body, caption, label, button, metadata, monospace. Türkçe karakter ve gerçek genişlik/font-scale testi.

### 7.2 Motion
- Merkezi motion presetleri: press, focus, selection, toggle, reveal, dismiss, route push/pop, shared element, sheet, modal, accordion, lens, progress, success, error, theme, keyboard.
- Süre hedefleri V9 §42 tablosu (ör. button 100–160 ms, route push 350–500 ms, sheet open 450–600 ms).
- Spring stiffness/damping/mass/velocity doğru; yalnız duration artırmak yasak.
- Kesilebilir/reversible; rapid tap güvenli; erken unmount yok; sheet tekrar açılışta sıçrama yok.
- Reduced Motion destekli.
- Motion kabulü statik screenshot ile verilmez; web ve native ayrı kaydedilir.

### 7.3 Native yüzeyler
- `modules/beun-liquid-glass` korunur; iOS native materyal, Android AGSL/RenderNode gerçek cihaz doğrulaması; doğrulanmamış refraksiyon zorla açılmaz; opak fallback.
- Expo Blur/BlurView ile sahte glass yasak.
- FloatingCapsuleTabBar 5 sekme; lens 8 dp inset; 320 dp kısa etiket + tam accessibility label; focus göstergesi seçili seçenekte kaybolmaz.
- Tablet navigation rail optik merkez; içerik overlap yok.

### 7.4 Ekranlar (tam envanter)
Public/auth: onboarding, login, register, verify-email, reset-password, callback, session-expired, guest.
Tabs: home, explore, my-learning, saved, search.
Keşif: categories, category detail, course detail, course preview, curriculum.
Öğrenme: written lesson, video lesson, materials, reading scale, content blocks.
Değerlendirme: quiz start, 7 soru tipi, submit, result, review, history, practice, final, completion.
Projeler/yollar: project list/detail/steps/checklist/completion, learning path list/detail/progress.
Kişisel: profile, edit profile, statistics, settings (account, email, password, appearance, language, reading, a11y, notifications, privacy, terms, help, feedback, about, licenses, delete, logout), notifications, content report.
Admin: dashboard, courses, categories, modules, lessons, block editor, video, quiz, final, projects, materials, media, paths, students, announcements, reports, drafts, publish gate, revision, audit.
Dev-only: gallery, glass-lab (production'da erişilemez).

### 7.5 Değerlendirme motoru
- 7 soru tipi; server-side scoring; answer key client'a gitmez.
- Practice ayrı attempt; resmi sonucu/completion'ı/unlock'u değiştirmez.
- Final ayrı assessment; modül quizleriyle aynı motor; completion policy'ye bağlı.
- Revision değişince eski sonuç/soru snapshot'ı korunur.
- Duplicate submit koruması; sonuç animasyonu gerçek backend sonucundan sonra.

### 7.6 İçerik kalitesi
- 5 gerçek kurs, 15 modül, 30 ders; her derste hedef, açıklama, gerçek örnek, kod/çıktı, tablo, diyagram, terim, sık hata, uygulama, bilgi kontrolü, özet, güvenilir kaynak.
- Kod blokları: syntax highlight, dil etiketi, copy, yatay scroll, monospace, erişilebilir geri bildirim.
- Tablolar: 2–5+ sütun, uzun Türkçe metin, kod, kesintisiz değer, 320 dp, büyük font, dark. Eşit grid her tabloya uygun değilse minimum okunabilir genişlik + tabloya özel yatay scroll; sayfa yatay taşmaz; sütun kaybolmaz.
- Bilinmeyen block türü uygulamayı çökertmez; güvenilmeyen HTML/JS çalıştırılmaz.
- Dinamik katalog; desteklenen içerik için APK güncellemesi gerekmez.

### 7.7 Responsive, a11y, performans
- 320/360/390/412/768; light/dark/system; uzun Türkçe; büyük font scale; klavye açık/kapalı; navbar/sheet açık/kapalı; guest/student/admin.
- Yatay taşma yokluğu tek başına kabul değil; clipping, truncation, touch target (44/48), vertical overflow, overlap.
- TalkBack/VoiceOver etiketleri, rol/durum, focus sırası, kontrast, text scaling, reduced motion/transparency, hata duyurusu, gesture alternatifi.
- Performance: cold/warm start, Hermes, JS/UI thread, frame time, jank, list virtualization, image decoding, re-render, memory, network, battery. Cihaz ölçümü yoksa FPS iddiası yok.

### 7.8 Native davranışlar ve release
- Android back/predictive back, safe area, edge-to-edge, status/nav bar, gesture, keyboard avoidance, autofill, OTP autofill, rotation, foreground/background, process death, deep link, network recovery, permission.
- Android build ortamı ayrı doğrulanır (JDK/SDK/Gradle/ADB/emulator/USB). Mac yokluğu Android'i tek başına engellemez.
- APK/AAB, signing secret repo'ya yazılmaz; production localhost'a bağlı olmaz.
- Google Play readiness ayrı onay; BEÜN marka kullanım yetkisi doğrulanır.

---

## 8. FAZ PLANI VE AJAN EŞLEMESİ

V9 P00–P27 fazları geçerlidir; Supabase Only geçişi S0–S8 olarak entegre edilir. Özet eşleme:

| Faz | İçerik | Sahip | Not |
|---|---|---|---|
| P00 | Recovery, baseline, AGENTS/direktif hizası | Orchestrator + A7 | Bu belge ile kapandı |
| P01 | Shared contract audit | A1 | S1 ile birleşir |
| P02 | Açık P2/P3 UI bulguları | A3/A2 | §9 kuyruğu |
| P03 | Design system | A3 | |
| P04 | Motion system | A3 | |
| P05 | Native glass + navigation | A3 | Cihaz doğrulaması ayrı |
| P06 | Splash + onboarding | A3 | |
| P07 | Auth UI + session | A4 | |
| P08 | Discovery ekranları | A2 | |
| P09 | Course/lesson deneyimi | A2 | |
| P10 | Eğitim içeriği kalitesi | A2 + içerik kartları | |
| P11 | Assessment engine | A1 + A2 | |
| P12 | Paths + projects | A2 | |
| P13 | Kişisel deneyim | A2 | |
| P14 | Admin Studio | A2 + A1 | |
| P15 | Local full-stack acceptance | A6 + A7 | S4/S7 |
| P16 | Native + a11y | A2 + A5 + A7 | Cihaz BLOCKED olabilir |
| P17 | Supabase provider preparation | A1 | S2 |
| P18 | Hosted Auth integration | A4 + A1 | Hosted bağımlı |
| P19 | Hosted catalog/learning | A1 | Hosted bağımlı |
| P20 | Hosted Admin Studio | A1 | Hosted bağımlı |
| P21 | Storage | A1 | |
| P22 | Cross-platform sync | A6 + A1 | |
| P23 | Security + performance | A4 + A5 | |
| P24 | Final visual review | A7 | |
| P25 | Production final regression | A7 | Hosted bağımlı |
| P26 | Android release | A5 (build) + A7 | Cihaz ayrı |
| P27 | Device + store readiness | A7 | Onay sınırı |

S0–S8 ile P fazları çakışırsa S fazı mimari önceliklidir; ancak hosted bağımlı S adımları beklerken bağımsız UI/motion/içerik işleri devam eder.

---

## 9. İLK YÜRÜTME KUYRUĞU (bu belge onaylandığında)

1. **K0 — Baseline doğrulama (A7, read-only):** `npx tsc --noEmit`, tam Jest regresyonu, ESLint, route sayımı (49 route), mevcut preview port durumu. Kanıt: exit code + test sayısı.
2. **K1 — S0 envanter/yedek (A6):** SQLite/local authority envanteri + backup + migration head.
3. **K2 — S1 sözleşme alımı (A1):** web `docs/shared-backend/` gerçekliği + mapping + gap.
4. **K3 — P02 UI bulguları (A3/A2, paralel 2 ajan):** UI-ONB-002, UI-EXPLORE-001, UI-HOME-001, UI-SEARCH-001 (Supabase preferences), UI-LESSON-002, UI-TABLE-002, UI-COVER-001, UI-CTA-001 doğrulama.
5. **K4 — Motion envanteri (A3):** presetler + eksik animasyonlar + Reduced Motion denetimi.
6. **K5 — Supabase foundation (A1+A4):** S2; hosted bağımsız kısımlar.

Paralellik örneği: K0 (A7) + K1 (A6) + K2 (A1) aynı anda 3 ajan; K3 ayrı dalga.

---

## 10. QA VE KANIT STANDARDI

- Durumlar: **PASS / FAIL / BLOCKED / NOT RUN**. PARTIAL yalnız açıkça katman belirtilerek.
- PASS için: gerçek komut + exit code + güncel source snapshot + (UI için) gerçek browser screenshot/console kaydı.
- Mock/contract testi PASS, hosted entegrasyon PASS değildir.
- Web motion PASS, native motion PASS değildir.
- Expo Web, gerçek web ürünü değildir; native cihaz kanıtı ayrı.
- Sahte sayı, puan, screenshot, test sonucu yasak.
- Görsel kanıt yolu: `artifacts/design-audit/before|after/`, `artifacts/motion/`, `.argon/qa-local/screens/`.
- Kişisel veri/secret içeren ekran görüntüsü paylaşılmaz.

### QA FAIL geri gönderimi
```
FAIL <kart-id>
Dosya: src/...:satır
Beklenen: ...
Gerçek: ...
Yeniden üretim: ...
Kök neden: ...
Öneri: ...
```
Aynı sahip ajana döner; 2 tur sonrası BLOCKED.

---

## 11. CHECKPOINT STANDARDI

`.argon/CONTINUATION_STATE.md` tek canonical durumdur. Her dilimde güncelle:

- Current phase / current task / owner.
- Completed features (kanıtlı).
- Remaining features.
- Changed files + dosya sahibi.
- Local DB version / shared contract version / web snapshot.
- Backend gaps.
- Design findings (ID + durum).
- Motion findings.
- Test sonuçları (komut + exit code).
- Visual evidence yolları.
- Running services / ports.
- Blockers (BLOCKED / NOT RUN ayrımı).
- Next independent task.

Tüm geçmişi tekrar yazma; kısa, güncel, doğrulanmış özet. Checkpoint yazmak durmak için gerekçe değildir.

---

## 12. KESİN YASAKLAR

- Olmayan tool/agent/skill/komut çağırma veya raporlama.
- Aynı dosyada eşzamanlı iki yazar.
- Tüm konuşma geçmişini alt ajana gönderme.
- Hosted migration push, destructive reset, kontrolsüz reseed.
- Gerçek kullanıcı verisine onaysız müdahale.
- Secret'ı bundle/log/dokümana yazma.
- Sahte başarı UI, sahte test, sahte PASS.
- Test silme/skip etme.
- SQLite/local fallback'i S4 sonrası çalışır bırakma.
- Kapsam dışı özellik ekleme (XP, ödeme, indirme, notlar vb.).
- Sonsuz planlama/test döngüsü; gereksiz full regresyon.
- Kullanıcı onayı gereken işlerde (canlı schema, ücret, yayın, veri kaybı) onaysız ilerleme.

---

## 13. DEFINITION OF DONE

Her ekran/özellik için uygun katmanlar:

UI, tipografi, layout, simetri, motion, gesture, a11y, responsive, loading/empty/error, fonksiyonel etkileşim, repository, backend, database, auth, authorization, persistence, synchronization, verification.

- Kodlandı ≠ tamam.
- Test geçti ≠ görsel kalite tamam.
- Provider kodlandı ≠ hosted entegrasyon tamam.
- APK üretildi ≠ cihaz kabulü tamam.

Durumlar: COMPLETE / PARTIAL / MISSING / BLOCKED / NEEDS VERIFICATION.

---

## 14. NİHAİ TESLİM RAPORU

Gerçek route sayısı, incelenen component/interaktif kontrol/animasyon sayısı, düzeltilen ve açık UI/UX sorunları, design system, simetri, motion, glass, splash, onboarding, auth, eğitim kalitesi, Admin Studio, local DB durumu, shared backend uyumu, hosted auth/storage/RPC/RLS, sync, security, a11y, performance, test sonuçları, APK/AAB, cihaz kabulü, store readiness, blocker'lar.

Her madde PASS/FAIL/BLOCKED/NOT RUN. Sahte sayı/puan/kanıt yasak.

---

## 15. ORCHESTRATOR İLK MESAJ ŞABLONU (alt ajana)

```
ROL: <A1..A7>
PROJE: C:\Users\yusuf\Desktop\BEUN Academy
BAĞLAYICI: docs/master/00_MASTER_DIREKTIF_V10.md (ilgili bölümler aşağıda)
DURUM ÖZETİ: <5-10 satır checkpoint>
GÖREV: <tek cümle hedef>
SAHİP DOSYALAR: <glob listesi — bunun dışına yazma>
OKU: <dosya/bölüm listesi>
SÖZLEŞME: <ilgili contract bölümü kopyası>
ACCEPTANCE: <ölçülebilir maddeler>
DOĞRULAMA: <komutlar>
YASAK: <görev özelinde>
ÇIKTI: değişen dosyalar; komut+exit code; kanıt yolları; riskler; BLOCKED varsa neden
```

---

**SON SÖZ:** Bu belge, V9 ürün gereksinimlerini ve Supabase Only kararını koruyarak çalışma modelini kontrollü multi-agent orchestration'a çevirir. Uygulama kodu yalnız uzman alt ajanlar tarafından, tek yazıcı ve QA kapısı altında yazılır. Hosted bağımlı işler beklerken bağımsız UI/UX, motion, içerik, provider hazırlığı ve güvenlik işleri durmaz.
