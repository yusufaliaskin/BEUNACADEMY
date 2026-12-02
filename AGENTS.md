# BEÜN Academy — ajan kuralları

- Bağlayıcı ürün ve yürütme kapsamı kökteki `BEUN_CODEX_MASTER.md` belgesidir. V10.1 → V10.2 → V10.3 → V10.4 → V10.5 → V11.0 sırasını ve 17 görevin kabul ölçütlerini uygula. Eski Qoder/DeepSeek, Neon ve zorunlu alt ajan direktifleri tarihseldir.
- Başlangıçta master, `.argon/CONTINUATION_STATE.md` ve ilgili konu belgelerini oku. Uygun kurulu becerilerin talimatlarını incele. Ana ajan planlama, uygulama, entegrasyon ve kabulden sorumludur. Yalnız gerçekten bağımsız işler için mevcut oturum izin veriyorsa sınırlı delegasyon kullan. Dosya başına tek yazıcı.
- Expo/React Native uygulamasını, beş gerçek kursu, resmî BEÜN logosunu ve kırmızı/lacivert/beyaz marka dilini, beş sekmeyi, tablet yerleşimini, motion ve native Liquid Glass uygulamasını koru. Figma dosyası `IBYpmUm8p1VmhgPjAzp5J6`, Community ID `1494034173995050916`. Ölçüm veya native kabulü doğrudan kanıtla.
- Ürün verisinin kalıcı otoritesi ortak Supabase projesi `uyallpcykygkdcezpgym` olmalıdır. Web deposu salt okunur sözleşme kaynağı ve hosted migration sahibidir. Eksikleri `docs/shared-backend/BACKEND_GAPS.md` içinde takip et. Hosted uyumluluk ve güvenli yedek doğrulandıktan sonra SQLite/local authority ve legacy provider temizliğine geç. V10.1 kabulünde izole dev SQLite kullanılabilir.
- Kullanıcı değişikliklerini, yedekleri ve gerçek veriyi koru. Onaysız canlı migration, veri aktarımı/silme, ücretli servis, production signing, push veya yayın yapma. Gizli değerleri okuma çıktısına, dokümana veya bundle’a taşıma.
- Başlangıç envanterinde generated/vendor/cache/binary içeriğini dışarıda tut. Geliştirmede odaklı regresyon, entegrasyon ve finalde kapsamlı QA çalıştır. Gerçek komut, exit code ve ortamı checkpoint’e yaz. Mock, Expo Web, hosted ve Android cihaz kanıtlarını ayrı değerlendir.
- Uygulanabilir işlerde fazlar arasında otomatik ilerle. Dış engel varsa bağımsız işleri sürdür ve kesin devam noktasını `.argon/CONTINUATION_STATE.md` içinde tut.

## Bağlayıcı yürütme kuralı — kesintisiz otonom döngü (2026-12-02)

Tek ajan, tek oturum: fazları sırayla (V10.2 → V10.3 → V10.4 → V10.5 → V11.0) tamamla.
Döngü: checkpoint oku → sıradaki bitmemiş task → uygula → hedefli doğrula → hata varsa kök nedeni düzelt → commit → checkpoint → faz kabulü → sonraki faz.

- Commit, checkpoint, test PASS veya batch bitişi oturum sonu DEĞİLDİR; sıradaki uygulanabilir işe otomatik geç.
- Durma izni yalnız: tüm fazlar bitti; kota/oturum sınırı; kullanıcı credential/signing yetkisi eksik; onay gerektiren geri döndürülemez veri riski; çözülemeyen haricî engel ve başka iş yok.
- Bloke işte bağımsız işlere devam et; kota biterse kesin devam noktasını checkpoint'e yaz.
- Sıradan kodlama/test/temizlik/commit için onay isteme. Alt ajan yok. Yeni plan dosyası yok.
