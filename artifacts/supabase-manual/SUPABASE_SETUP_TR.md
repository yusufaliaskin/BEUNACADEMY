# BEÜN Academy — Supabase kurulum rehberi (manuel, tek seferde)

> Bu belge, `BEUN_SUPABASE_COMPLETE.sql` dosyasını Dashboard üzerinden uygulama adımlarını Türkçe anlatır.
> SQL uygulaması Google/Apple/Auth Dashboard ayarlarını KAPSAMAZ; onlar ayrı adımlardır (bölüm 6).

Proje: `uyallpcykygkdcezpgym` — `https://uyallpcykygkdcezpgym.supabase.co`
SQL Editor: https://supabase.com/dashboard/project/uyallpcykygkdcezpgym/sql/new

## 1. Dosyayı panoya al (tek komut)

PowerShell (yönetici gerekmez):

```powershell
Set-Clipboard -Value (Get-Content -Raw -Encoding UTF8 'C:\Users\yusuf\Desktop\BEUN Academy\artifacts\supabase-manual\BEUN_SUPABASE_COMPLETE.sql')
```

Kontrol: `Get-Clipboard | Select-Object -First 3` → ilk satırlar `-- BEÜN ACADEMY — COMPLETE SUPABASE INSTALLATION` olmalı.

## 2. Uygula

1. SQL Editor sayfasını aç, editöre yapıştır (Ctrl+V).
2. Run (Ctrl+Enter). Tamamlanması ~10–30 sn.
3. Beklenen: `Success. No rows returned`.
4. Hata alırsan: **hiçbir değişiklik kalıcı olmaz** (tek transaction). Hata metnini olduğu gibi sakla.

Olası bilinçli durdurmalar:
- `kurulum ZATEN uygulanmis` → daha önce kurulmuş; `VERIFY_COMPLETE.sql` çalıştır.
- `YARIM/UYUMSUZ kurulum tespit edildi` → mevcut nesneleri incele; hiçbir değişiklik yapılmadı.
- `Supabase ortami degil` → yanlış proje/ortam.

## 3. Doğrula

`VERIFY_COMPLETE.sql` panoya al ve çalıştır:

```powershell
Set-Clipboard -Value (Get-Content -Raw -Encoding UTF8 'C:\Users\yusuf\Desktop\BEUN Academy\artifacts\supabase-manual\VERIFY_COMPLETE.sql')
```

Beklenen: bölüm 1 `tables>=25, functions>=40, policies>=30, buckets=3`; bölüm 2–3 tümü `true`; bölüm 4 anon EXECUTE `false`; bölüm 5 `true`; bölüm 6 RLS `true`.

Data API 404 sürerse: `notify pgrst, 'reload schema';` (VERIFY dosyasının sonunda var) veya Dashboard → Integrations → Data API → schema görünürlüğünü kontrol et.

## 4. Migration history

Manuel uygulama `schema_migrations`'a yazmaz. Repair çalıştırma. Prosedür: `MIGRATION_HISTORY_GUIDE.md`.

## 5. İlk admin

1. Uygulamadan bir kullanıcı kaydet (veya Dashboard → Authentication → Add user).
2. SQL Editor:
   ```sql
   begin;
   set local session_replication_role = replica;  -- tek seferlik bootstrap: role guard'ı devre dışı bırakır
   update public.profiles set role = 'admin'
     where id = (select id from auth.users where email = 'admin@admin.com');
   commit;
   select id, role from public.profiles where role = 'admin';
   ```
   `profiles.role` trigger'ı (`prevent_profile_role_escalation`) normal oturumlarda yükseltmeyi bloklar; bootstrap için yukarıdaki güvenli yöntemi kullan, sonra `session_replication_role` otomatik sıfırlanır.
3. Uygulamada admin girişini doğrula (`/studio`).

## 6. Dashboard adımları (SQL değil)

### 6.1 Auth URL Configuration
Dashboard → Authentication → URL Configuration:
- Site URL: web üretim adresi (web sahibi belirler).
- Redirect URLs:
  - `beunacademy://auth/callback`
  - `beunacademy://reset-password`
  - Web callback adresleri (web sahibi).
`app.config.ts` scheme: `beunacademy`.

### 6.2 E-posta doğrulama / OTP
- Authentication → Providers → Email: **Confirm email** açık/kapalı kararı ürün kararıdır. Kapalıysa kayıt sonrası oturum doğrudan açılır; açıksa `/verify-email` akışı kullanılır (uygulamada mevcut).
- OTP şablonu ve kod uzunluğu Dashboard → Authentication → Email Templates.

### 6.3 Google provider (şu an KAPALI)
1. Google Cloud Console → OAuth 2.0 Client (Web) oluştur.
2. Authorized redirect URI: `https://uyallpcykygkdcezpgym.supabase.co/auth/v1/callback`
3. Client ID/Secret → Supabase Dashboard → Authentication → Providers → Google → Enable.
4. Redirect allowlist'e `beunacademy://auth/callback` ekle.
5. Doğrulama: uygulamada "Google ile devam et" → gerçek tarayıcı akışı. Provider açılmadan bu akış **BLOCKED**.

### 6.4 Apple provider (şu an KAPALI)
1. Apple Developer → Services ID + Sign in with Apple key (.p8).
2. Services ID redirect: `https://uyallpcykygkdcezpgym.supabase.co/auth/v1/callback`
3. Key ID, Team ID, .p8 içeriği → Supabase → Providers → Apple → Enable.
4. `beunacademy://auth/callback` allowlist.
5. Provider açılmadan **BLOCKED**; sahte başarı gösterilmez.

### 6.5 Storage
Kurulum `course-covers`, `lesson-images`, `avatars` bucket'larını oluşturur (public read, admin write). Dashboard → Storage'da 3 bucket görünmeli. Private materyaller ileride signed URL ile.

### 6.6 Data API
Integrations → Data API: `public` schema açık olmalı. Kapalıysa REST 404/PGRST205 alınır.

## 7. Mobil env

`.env.local` (git'e girmez):
```
EXPO_PUBLIC_SUPABASE_URL=https://uyallpcykygkdcezpgym.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_1q1QxTpW1xaT-nlCa7CdFA_kHoL4uSr
```
Service role / DB password / OAuth secret **mobilde yok**.

## 8. Kurulum sonrası bana iletilecekler

- `VERIFY_COMPLETE.sql` tam çıktısı
- `select id, name, public from storage.buckets;` çıktısı
- `select version, name from supabase_migrations.schema_migrations;` çıktısı
- Provider durumları (Google/Apple açık/kapalı)

Bunlarla TASK 06 hosted doğrulaması yapılır. SQL uygulanmadan V10.2 PASS sayılmaz.


## 9. Güvenlik ayarları (Dashboard)

1. **Authentication → Policies / Password**: *Leaked password protection* **AÇ** (HaveIBeenPwned). Advisor WARN bunu bekliyor.
2. **Authentication → Providers**: Google/Apple kapalı kalır; açmadan OAuth akışı BLOCKED.
3. **Database → Advisors**: Security advisor'da kalan `SECURITY DEFINER executable` uyarıları API katmanı için bilinçli; `auth_rls_initplan` ve `multiple_permissive_policies` WARN'ları davranış değiştirmeden planlanacak.
4. `write_rate_events` (app_private): RLS açık, policy yok = varsayılan DENY; dışarıya kapalı.

## 10. Dashboard işlemleri — tek liste (2026-12-03 durumu)

Bunlar SQL ile yapılamaz; Supabase Dashboard'da kullanıcı tarafından yapılmalıdır:

1. **Authentication → Password**: *Leaked password protection* **AÇ** (şu an KAPALI; advisor WARN).
2. **Authentication → Providers → Google**: Google Cloud OAuth client + Supabase provider enable (şu an KAPALI).
3. **Authentication → Providers → Apple**: Services ID + .p8 key + Supabase provider enable (şu an KAPALI).
4. **Authentication → Providers → Email**: mevcut (açık) — SMTP/rate limit ayarları kullanıcıda.
5. **Database → Advisors**: kalan `rls_enabled_no_policy` (app_private.write_rate_events, bilinçli deny), anon `is_admin`/`course_enrollment_count` (policy/view için bilinçli) ve authenticated `api_*` SECURITY DEFINER uyarıları kabul edilir; `auth_rls_initplan` / `multiple_permissive_policies` WARN'ları davranış değiştirmeden izlenecek.
6. **Project Settings → API**: service-role anahtarı mobil pakete girmez; yalnız publishable key `.env.local`'de.

Doğrulama: `/auth/v1/settings` yanıtında `google`, `apple` false; email true.
