# Security Policy

## Reporting

Güvenlik açığını herkese açık issue olarak açmayın. BEÜN BT ekibine özel kanaldan iletin; ilk yanıt hedefi 3 iş günüdür.

## Secrets

- Bu depoya keystore, service-role anahtarı, veritabanı parolası, OAuth client secret veya kişisel veri yüklenmez.
- Mobil istemci yalnız `EXPO_PUBLIC_*` public değerleri taşır.
- `.env.local`, `android/`, `*.jks`, `*.keystore` git dışındadır.

## Backend güvenliği

- Yazma işlemleri RLS + SECURITY DEFINER RPC'ler üzerinden yürür; anon rolü dahili fonksiyonlardan arındırılmıştır.
- Tüm SECURITY DEFINER fonksiyonları explicit `search_path` kullanır.
- Supabase Dashboard'da leaked password protection açılmalıdır (`artifacts/supabase-manual/SUPABASE_SETUP_TR.md` §9).
- Google/Apple OAuth yalnız Dashboard'da sağlayıcı açıldıktan sonra kullanılabilir.
