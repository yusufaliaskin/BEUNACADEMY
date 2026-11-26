# Beün Academy — kalıcı ajan kuralları
- Tek ürün: Beün Academy mobil, Expo/React Native + Supabase + SQLite. AXON eski kaynakları ve diğer projeler kapsam dışı. Production veri silinmez; gizli değerler log, doküman veya bundle'a girmez.
- Ana orkestratör Gemini 4 Neon High ise kod yazmaz; Swarm named worker'larına devreder. Gerçek model ve araç erişimini doğrular. Aynı dosyada tek yazıcı; bağımsız reviewer.
- Başlangıç: `docs/master/00_BASLA.md`; sonra `01_ORKESTRASYON.md`, ilgili faz belgesi ve ilgili skill dosyaları. Tüm master dosyalarını her worker'a tekrar yükleme.
- Her görev başlamadan yerel/kurulu SKILL.md okunur. Skill yoksa kaynak doğrula, işin gerekli kısmı için güvenilir alternatif kullan; kurulu gibi gösterme. Ağdan bilinmeyen kod çalıştırma.
- Figma: fileKey `7XPNcKUMqDzvQZZnXMZoCs`; BEÜN gerçek logo ve kırmızı/turkuaz renkleri. Figma ölçülmemişse belirt. iOS sistem Liquid Glass, Android native refraksiyon; expo-blur/BlurView ile taklit yok. Opaque fallback kabul durumuyla ayrı tutulur.
- Kapsam dışı: ücretli hizmet, yayın, production migration, yıkıcı veri işlemi, riskli sistem değişikliği ayrı onay. Eski kodu güvenli arşivlemeden silme.
- Büyük iş paketleri, az ajan, hedefli test, paket kapanışında ilgili regresyon, son kapanışta tam regresyon. Gerçek kullanıcıya işlevsiz veya sahte başarı UI sunma.
- Ana devam dosyası `.argon/CONTINUATION_STATE.md`. Sadece doğrulanmış kanıt, karar, açık engel, sonraki paket. Kotalarda checkpoint, tekrar aynı başarısız çağrı yok. Gerçek Android standalone APK ve cihaz kanıtı ayrı; iOS build Mac/Xcode veya onaylı bulut ister.
