> **TARİHSEL — V10.1 ALTI FAZ (2026-12-02):** Bu belge yürürlükten kaldırılmıştır. Bağlayıcı direktif `BEUN_Academy_Qoder_DeepSeek_6_Faz_MASTER (1).md` (V10.1→V11.0). Yalnız tarihsel ürün/iş envanteri olarak okunur; yeni master üretilmez.

# Beün Academy — Derin proje denetimi ve nihai yürütme planı

**Faz / sorumluluk:** F00 | üç Terra departmanı; Luna araştırma uzmanları; salt okunur plan ve kullanıcı onayı.

## AUD-01 — Salt okunur inceleme
Plan Modu'nda mevcut kaynak ağacını değiştirme; yeni doküman yazımı da yürütme onayına kadar bekler. İnceleme çıktısı sohbet üzerinden sunulur. İlgili Luna uzmanları gerçek repo, git çalışma ağacı, kaydedilmemiş değişiklikler, AGENTS.md, docs/contracts/, .argon/CONTINUATION_STATE.md, package.json, Expo/RN/TS config, lockfile, route/layout, feature/UI, design-system, motion, Kotlin/Swift/native modüller, backend/hook/repository, SQL/migrations/seed/RLS/RPC/Storage/Realtime, Auth, Studio, YouTube/legacy player, içerik, quiz/XP, cache/SQLite/FileSystem/.beun/outbox, test/config, mevcut deliverables ve release belgelerini inceleyecek. node_modules/build gibi tekrar üretilebilir hacimleri gereksiz tarama. Gizli değerleri loglama. Gerçek mevcut dosya ve önerilen yeni dosyayı ayır.

## AUD-02 — Geçerli checkpoint ve bulgular
## HIST-01 — Son bilinen checkpoint

Kullanıcıya sunulan geçmiş rapor: 28 Jest paketi, 210 test, 33 yerel DB testi, 20 Expo Doctor kontrolü, TypeScript ve lint başarılı, Jest normal kapanış; MCP doğrulandı; design research ve backend güncellemeleri; video kaynak callback izolasyonu, Admin Studio taslak koruması ve geciken SQLite açılışı düzeltmeleri. Daha yeni doğrulanmış kayıt önceliklidir. Geçmiş sonuç bugünkü kabul değildir. Çalışan düzeltmeleri koru.

Son raporda anonim katalog izinlerinin hedef misafir kapsamından geniş, ders oynatıcısının Expo Video, Studio'nun taslak/yayın düzeyinde olduğu bildirilmiştir. Bunları güncel kaynakta yeniden doğrula; kullanıcı tarafından aktarılan bulgular, bağımsız doğrulama değildir. Son kullanıcı raporunda Chrome Figma açıldı, localhost:8081 üzerinde auth ekranları görüldü, korumalı ekranlar backend eksikliğiyle açılmadı. Web SQLite sürücüsü açık hata veriyor; SQLite cache v1–v4 ve iki .beun okuyucu var; 5 manifest/30 yazılı ders/15 quiz/60 soru sayıldı, YouTube eşleşmesi yok. Bunları güncel kaynakla kontrol et, çalıştırılmış gibi gösterme. Docker/CLI yerel hedefin bağımlılığı değildir. Geçerli tamamlanmış araştırmayı tekrar etme.

## AUD-03 — Gap ve izlenebilirlik
Bu klasördeki tüm gereksinim kimliklerini (ve numarasız ayrıntılı alt maddeleri) matrise al. Durum: COMPLETE (güncel geçerli kanıt), PARTIAL, MISSING, BROKEN, DESIGN GAP, MOTION GAP, BACKEND GAP, SECURITY GAP, UNVERIFIED, BLOCKED. Her satır: gereksinim ID | gerçek dosya/satır veya kanıt | mevcut davranış | hedef | fark | somut çözüm | owner | bağımlılık | risk/öncelik | test | görsel/cihaz kanıtı | kabul. Kanıtsız gözlem uydurma; erişilemeyen alanı ayrı bırak. Aynı sorun için tekrar ayrı faz oluşturma.

## AUD-04 — Figma ve Apple denetimi
04_URUN_MARKA_FIGMA.md ve 06_MOTION_NATIVE_ADAPTIVE.md üzerinden tek ortak reference-map oluşturulmasını planla. 17_TASARIM_REFERANSLARI.md içindeki PNG ve kullanıcı klasöründeki her frame ile gerçek Figma tarayıcı kanıtını route ile eşle. Figma MCP kullanma. Ölçü, variant, prototype yalnız görülebildiği kadar; raster tahmini olarak etiketle. Mevcut görüntü yoksa koddan yapılan layout çıkarımını görsel gözlem diye sunma. Apple HIG ve Android resmî belgelerinden kullanılan kural, kaynak URL, tarih, mevcut SDK/OS desteği ve uygulama kararı. Rakip araştırması bir kez; gerçek gözlem ve çıkarımı ayrı yaz. Skill envanterini 03_SKILL_KATALOGU.md ile eşle.

## AUD-05 — Ekran ve component matrisi
Her gerçek ve eksik route için ayrı kayıt: ad, path, erişim (PUBLIC/GUEST/STUDENT/ADMIN/SHARED/AUTH), mevcut dosya, Figma node/kanıt, mevcut tasarım ve problem, hedef yerleşim (telefon/tablet/yatay), hiyerarşi, renk/tipografi/spacing/radius/ikon, componentler, her CTA ve backend servisi, loading/empty/error/offline/diğer durumlar, açılış/kapanış/mikro hareket, gesture/back/IME, erişilebilirlik, performans, güvenlik, owner, değişecek/yeni dosya, test ve PNG/motion kabulü. Route sayısını gerçek envanterden çıkar. Ortak component için variant/state, token, hit target, motion, platform ve kullanım route'ları. Her ekranın nasıl yapılacağı somut olmalı; yalnız isim listesi yetmez.

## AUD-06 — Motion matrisi
Her animasyon: gerçek dosya, tetikleyici, başlangıç/hedef, timing veya spring, easing, gesture threshold, interrupt/cancel/reverse, thread, Reduce Motion, haptic, native fallback, ölçüm ve kabul kaydı. 06_MOTION_NATIVE_ADAPTIVE.md kapsamını tam eşle. Figma prototipi yoksa öneriyi tasarım kararı olarak işaretle.

## AUD-07 — Teknik plan
Backend servisleri, DTO/request/response/error, SQLite otoritesi, yerel auth, gelecekteki RLS/RPC/Storage, public/private ayrımı, source revision, quiz/XP receipt, Studio publish transaction, yerel commit invalidation (gelecekte Realtime), .beun/SQLite outbox, auth account scope, backward compatibility, veri kurtarma ve gerçek test ortamı. Her ekranın veri sözleşmesini bağla. Dosya değişiklik planı: mevcut/yeni/korunacak/kaldırılması önerilen dosyalar, tek yazıcı, migration sırası ve ortak sözleşme. Sistem kurulumunu ayrı onaya bağla; canlı yazma yok.

## AUD-08 — Nihai planın zorunlu bölümleri
1. Yönetici özeti: gerçek durum, tamamlanan işler, kritik farklar, engeller.
2. Requirement traceability + gap tablosu; kapsamda atlanan madde yok.
3. Figma/marka/Apple/Android araştırma raporu ve gerçek kaynaklar.
4. Ekran ekran tasarım, component ve motion matrisleri.
5. Backend/data/auth/YouTube/Studio/offline mimarisi.
6. Skill matrisi (gerçek SKILL.md yolu, erişim, işe etkisi).
7. Terra departman kartları ve Luna görev kartları, dosya sahipliği, bağımlılık grafiği ve kritik yol.
8. Fazlar ve sıralı onay kapıları; paralel işler, blocker alternatifleri.
9. TDD, negatif güvenlik, responsive, QA, PNG/motion ve cihaz kabul planı.
10. Teslimler, production ve release sınırı.

## AUD-09 — Tek plan çıkışı
Sol sonuçları birleştirir. Plan her fazın dosya/owner/test/çıkışını içerir; tüm ekranların ayrıntılı sözleşmesi ilgili paket başlangıcında tamamlanır. Plan Modu bitmeden repo değişikliği yok. Önceki P01 canlı görünüm kanıtı varsa tekrar isteme; geçerli plan onayından sonra 16_GOAL.md ile doğrudan uygulamaya geç. Figma ölçüm engeli bağımsız işler için durdurucu değildir. Her paket sonunda yeni plan isteme.
