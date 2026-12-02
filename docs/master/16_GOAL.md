> **TARİHSEL — V10.1 ALTI FAZ (2026-12-02):** Bu belge yürürlükten kaldırılmıştır. Bağlayıcı direktif `BEUN_Academy_Qoder_DeepSeek_6_Faz_MASTER (1).md` (V10.1→V11.0). Yalnız tarihsel ürün/iş envanteri olarak okunur; yeni master üretilmez.

> **YÜRÜRLÜKTEN KALDIRILDI (V10, 2026-12-01):** `/goal` ve Sol/Terra/Luna akışı geçersizdir. Bağlayıcı yürütme: `00_MASTER_DIREKTIF_V10.md` §1, §4, §9. Bu belge yalnız tarihseldir.

# BEÜN ACADEMY — /goal ile gerçek yürütme

OpenAI'nin resmi kullanım rehberi: https://developers.openai.com/cookbook/examples/codex/using_goals_in_codex . Goals destekleyen Codex build gerekir. Goal thread içinde kalıcı hedef ve durma koşuludur; izin/kota/budget sınırlarını kaldırmaz. Plan mode yol, Goal sonuç. Araçta slash command varlığını doğrula; yoksa aynı hedefi normal talimat olarak uygula, komut başarısı uydurma.

## 1. Önce tek plan
Plan Modu açıkken `00_BASLA.md` talimatını gönder. Üç Terra F00 denetimini yapar, farkları ve gerçek iş kartlarını çıkarır. Plan sunulduğunda kullanıcı kabul ederse Plan Modu'ndan çık. Önceki localhost görüntüsü görülmüşse tekrar onay isteme. Eğer görülmemişse mevcut görünümü göster; ayrı plan oluşturma. Başlangıç baseline ve gerçek local implementation ilk Goal işidir.

## 2. Kullanıcının tek komutu (onaydan sonra)
```text
/goal Beün Academy'nin mevcut kaynak kodunu koruyarak docs/master/00_BASLA.md ile başlayan tek şartname paketinin F00–F09 yerel hedefini onaylı plan üzerinden tamamla. Sol High genel orkestrasyon/review, üç Terra lead (Frontend, Backend, Database), gerçek Luna mikro görevleri ve bağımsız QA. Önce mevcut kaynakları ve önceki kanıtları anla; gap matrisindeki en erken hazır işi gerçekten uygula, hedefli test/review ile doğrula, continuation kaydını güncelle ve sıradaki hazır işe geç. Figma + yerel PNG kompozisyonunu BEÜN renkleri ve kendi içeriğimizle uygula; Apple motion/native, misafir/öğrenci/admin, gerçek SQLite kalıcılığı, 30 YouTube kaynağı, tüm ekran/CTA/quiz/Studio/offline işlevleri, canlı Expo Web ve gerçek PNG/motion kanıtları zorunlu. Başarı: 15_FAZLAR.md F09 ve 13_QA_RELEASE.md LOCAL_ACCEPTANCE kanıtları, güncel regresyon ve açık kritik/yüksek yerel hata olmaması. Canlı Supabase, sistem/ücret/kurulum, signing/public yayın ve ayrı web sitesi kapsam dışı; gerekli ayrı onayları aşma. Yeni plan/sürüm döngüsü yok. Bir engel varsa bağımsız hazır işi sürdür; tüm kalan yollar gerçekten engelliyse kanıt, kesin çözüm gereksinimi ve resume adımını raporla, tamamlandı deme. Geçmiş işi tekrarlama; rapor yerine çalışan kod ve test üret.
```

## 3. İterasyon ve bitiş kuralları
- Goal aktifken her tur: current ledger → hazır paket → owner lease → relevant skill read → hedefli fail/repro → implement → test → independent review → visual/native where applicable → ledger → next. Yeni kapsamlı plan yalnız gerçek mimari değişiklik zorunluysa, mevcut plan içinde küçük ADR; sırf iş uzadı diye durma.
- 3 Terra yönetim katmanı; Luna'lara görevlendir. Kullanıcı onaylı local kapsam içinde her küçük işlemi tekrar onaylatma. Araç onay politikaları, repo güvenliği, user modifications ve izinler korunur.
- Figma exact measurements, iOS/Mac, Android physical, external source unavailable ise açık blocker; bağımsız işler devam. Eksik gerçek kanıtı kapatmak için sahte render, auth bypass, mock data, fake receipts, disabled tests, forced success yok.
- Goal tamamlanmış sayılmaz yalnız plan veya rapor üretildi diye. Yerel hedefe ait zorunlu kanıt gerçekten tamamlandıysa COMPLETE. Tüm kalan iş gerçek izin/cihaz/erişim/budget engeline bağlıysa BLOCKED/PARTIAL ve net sonraki adım. F10 distant scope DEFERRED, current Goal bitişini gereksiz tutmaz.
- Gerçek komut yüzeyi destekliyorsa kullanıcı `/goal pause`, `/goal resume`, `/goal clear` ile yönetir. Pause/resume aynı thread ve ledger; clear yalnız kullanıcı isterse. Kota bitince kaydet, tekrar tekrar çağırma. Yeni thread açılırsa Goal otomatik taşınmaz; aynı paket + continuation ile yeniden hedef oluşturulur. User approval boundary hiç değişmez.
