# V13 — Devam Et native cihaz testi (APK oluşturmadan)

> Bu senaryo mevcut Development Client üzerinde çalıştırılır. Yeni APK/AAB/Gradle/EAS build üretilmez.
> ADB cihazı yoksa sonuç `NOT_RUN_DEVICE` olarak raporlanır; web kanıtı cihaz kanıtı sayılmaz.

## Ön koşullar

- Mevcut Development Client kurulu Android cihaz, aynı LAN (`10.57.116.34`) üzerinde Expo 18081 sunucusuna bağlı.
- QA öğrenci hesabıyla giriş; gerçek kişisel hesap kullanılmaz.
- Cihaz saati ve ağ bağlantısı açık; uçak modu testi ayrı yapılır.

## Kontrol

```bash
"$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe" devices
"$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe" shell pm list packages | grep -i beun
```

2026-12-06 kontrolü: `List of devices attached` boş → cihaz yok. Testi çalıştırma; `NOT_RUN_DEVICE` yaz.

## Senaryo A — Yeni öğrenci (0%)

1. Hesabın ilerlemesinin 0 olduğunu doğrula (Ana Sayfa ve Öğrenimim).
2. İlk dersin okuyucusunu aç. "Başla" denetimini gör ve dokun.
3. Okuyucudan geri dön; Ana Sayfa kartı `Devam Et` ve doğru yüzdeyi göstermeli.
4. Öğrenimim sekmesinde aynı kursun yüzdesi ve son ders eşleşmeli.
5. Uygulamayı tamamen kapat/aç; aynı durum korunmalı.

## Senaryo B — Aktif öğrenci

1. Bir dersi tamamla; ilerleme artmalı.
2. Ana Sayfa → `Devam Et` doğru derse gitmeli (ilk ders değil).
3. Ders okuyucuda `Sonraki Ders` → yeni ders açılmalı; geri dönüşte Ana Sayfa yüzdesi güncel olmalı.
4. Ders okuyucuda `Devam et` denetimi ders başladıktan sonra kaybolmalı.
5. Uygulamayı arka plana al/geri getir; ilerleme kaybolmamalı.

## Senaryo C — Tamamlanmış kurs

1. Tüm dersleri tamamlanmış kursta kart `İncele` göstermeli, `Devam Et` göstermemeli.
2. Kurs detayında `Kursu Tekrar İncele` eylemi açılmalı.
3. Son ders tamamlandığında otomatik sonraki ders yalnız ayar açıksa çalışmalı.
4. Ana Sayfa tamamlanan kurs sayısını gerçek veriyle göstermeli.

## Regresyon notları

- Ders başlatma/tamamlama `account/<id>/learner-courses` sorgusunu geçersiz kılmalı; yalnız ders detayı değil.
- Çevrimdışıyken tamamlanan ders yerel kuyrukta kalıyorsa bağlantı dönüşünde tekrar gönderilmemeli (çift ilerleme yok).
- Hızlı çift dokunuşta tek başlatma/tamamlama isteği gitmeli.
- Hesap değişiminde önceki hesabın ilerlemesi görünmemeli.

## Sonuç kaydı

| Senaryo | Sonuç | Kanıt | Not |
|---|---|---|---|
| A | NOT_RUN_DEVICE | — | ADB cihazı yok |
| B | NOT_RUN_DEVICE | — | ADB cihazı yok |
| C | NOT_RUN_DEVICE | — | ADB cihazı yok |

Web/Playwright kanıtı: `artifacts/frontend-visual-review/v13f/` ve V13 P0 kaydı.
