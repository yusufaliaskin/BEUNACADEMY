# Migration history rehberi — manuel SQL Editor uygulaması

Bu rehber, `BEUN_SUPABASE_COMPLETE.sql` dosyasının Dashboard → SQL Editor üzerinden uygulanması durumunda `supabase_migrations.schema_migrations` tablosu ile oluşacak farkın güvenli yönetimini anlatır.

## Temel gerçek

- SQL Editor, migration dosyası kavramı bilmez; çalıştırdığın SQL'i `schema_migrations` tablosuna **yazmaz**.
- `supabase db push`, remote history'de görünmeyen dosyaları "uygulanmamış" sayar ve yeniden çalıştırmak ister.
- Bu paket **yeniden çalıştırılamaz** (ön koşul bloğu "ZATEN uygulanmis" diyerek durur). Yani yanlışlıkla `db push` çalışırsa kısmen çalışıp hata verir; transaction sayesinde kalıcı değişiklik olmaz.

## Onaylı prosedür (repair YOK)

1. **Kanıt topla:** `VERIFY_COMPLETE.sql` çalıştır. Bölüm 1–7 beklenen değerlerde mi?
2. **History fotoğrafı:** Dashboard → SQL Editor:
   ```sql
   select version, name from supabase_migrations.schema_migrations order by version;
   ```
   Çıktıyı sakla (kurulum öncesi/sonrası).
3. **Sahiplik kaydı:** Web sahibine bilgi ver: `01–04` SQL Editor'den uygulandı, history'ye yazılmadı.
4. **Kayıt (opsiyonel, YALNIZ koordinasyonla):** `schema_migrations`'a satır eklemek de bir history yazımıdır. Repair komutu çalıştırma. Ekleme yapılacaksa:
   ```sql
   -- SADECE web sahibi onayıyla; version değerleri dosya adlarındaki tarihlerle birebir olmalı.
   insert into supabase_migrations.schema_migrations (version, name, statements)
   values ('202611300001', 'web_core', '{}'),
          ('202611300002', 'web_storage', '{}'),
          ('202612010001', 'web_api', '{}'),
          ('202612010002', 'web_hardening_and_parity', '{}'),
          ('202612010003', 'mobile_quiz_bridges', '{}'),
          ('202612010004', 'mobile_missing_domains', '{}')
   on conflict (version) do nothing;
   ```
   > Dikkat: `version` biçimi CLI'nin beklediğiyle eşleşmezse `db push` yine tekrar deneyebilir. Bu yüzden önerilen yol **değil**; tercih edilen: ileride boş bir ortamda `supabase db push` ile history'yi doğal yoldan oluşturmak.
5. **CI/push öncesi kontrol:** `supabase migration list --linked` → yerel dosyalar "local" görünür; remote boşsa push planlanır. `db push --dry-run --remote` çıktısında beklenmeyen dosya varsa **çalıştırma**; önce bu rehberdeki kayda bak.
6. **Asla:** `supabase migration repair --status reverted` vb. komutları doğrulama olmadan çalıştırma.

## Önerilen uzun vadeli düzen

- Web sahibi dört web dosyasını commit edip `supabase db push` ile uygularsa history doğal olarak dolar.
- Mobil dosyalar (`0014`, `0015`) ileride mobil repo `supabase/` kökünden `supabase db push --linked` ile uygulanabilir; her ikisi de idempotenttir.
- O zamana kadar bu rehberdeki "manual applied" kaydı esas alınır; checkpoint'e tarih + VERIFY çıktısı yazılır.
