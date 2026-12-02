# YouTube lesson source inventory

Research snapshot: 2026-11-29. Scope: the 15 module practice lessons (L2) whose video IDs are bound in the shipped course manifests, plus exploratory candidates for the 15 theoretical lessons (L1) that have no bound video. Source URLs are canonical YouTube watch URLs. This file records no secrets, tokens, or private values.

Status definition: `VERIFIED` means the public video ID returned HTTP 200 from the YouTube oEmbed endpoint on 2026-11-29 and the oEmbed title/author matched the values below. It does not prove `status.embeddable` (iframe permission) or on-device playback; those remain separate acceptance checks. `CANDIDATE` means research-only and not bound to any manifest.

## Verified app-bound sources (15/15, oEmbed HTTP 200 on 2026-11-29)

| Lesson ID | Lesson | Video ID | Title returned by oEmbed | Channel (oEmbed `author_name`) | Status |
|---|---|---|---|---|---|
| lesson-beun-python-m1-l2 | Uygulama: Terminal Girdisi ve Hata Okuma | `8DvywoWv6fI` | Python for Everybody - Full University Python Course | freeCodeCamp.org | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-python-m2-l2 | Uygulama: for ve while Döngüleriyle Tekrar Kontrolü | `193FHDiyU7o` | Python'da For Döngüleri (Bilgisayar Proglamlama / Python Dilinde Programlama) | KhanAcademyTurkce | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-python-m3-l2 | Final Uygulaması: Basit Not ve Harcama Hesaplayıcısı | `zZnahp1th0g` | Fibonacci Fonksiyonu ile Alıştırma (Bilgisayar Proglamlama / Python Dilinde Programlama) | KhanAcademyTurkce | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-web-m1-l2 | Uygulama: Erişilebilir Görseller, Bağlantılar ve Formlar | `pQN-pnXPaVg` | HTML Full Course - Build a Website Tutorial | freeCodeCamp.org | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-web-m2-l2 | Uygulama: Kontrast, Klavye Odağı ve Hareket Tercihi | `xuFkgC8K-zQ` | CSS Kutu Modeli (Bilgisayar Programlama) | KhanAcademyTurkce | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-web-m3-l2 | Final Uygulaması: Responsive Kişisel Sayfa | `5fb2aPlgoys` | JavaScript DOM Manipulation – Full Course for Beginners | freeCodeCamp.org | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-sql-m1-l2 | Uygulama: SELECT, Sıralama ve Sütun Seçimi | `HXV3zeQKqGY` | SQL Tutorial - Full Database Course for Beginners | freeCodeCamp.org | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-sql-m2-l2 | Uygulama: GROUP BY, HAVING ve Aggregate Fonksiyonları | `7S_tz1z_5bA` | SQL Course for Beginners [Full Course] | Programming with Mosh | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-sql-m3-l2 | Final Uygulaması: Küçük Kütüphane Sorgu Paketi | `AcqtAEzuoj0` | Database Transactions (ACID) | Computer Science Lessons | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-sec-m1-l2 | Uygulama: Çok Faktörlü Kimlik Doğrulama (MFA) Katmanları | `XXrbut5xRbE` | How to Make Strong Passwords! (We Can Secure Our World) | CISA | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-sec-m2-l2 | Uygulama: Halka Açık Wi-Fi ve Güvenli Ağ Davranışı | `sg0kQYvTlnc` | How to Avoid Phishing! (We Can Secure Our World) | CISA | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-sec-m3-l2 | Final Uygulaması: 3-2-1 Yedekleme ve Savunma Kontrol Listesi | `WJzsX32qMJY` | 3‑2‑1 Backup Rule Explained: Protect Your Data from Disaster | IBM Technology | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-ai-m1-l2 | Uygulama: Doğru Problem Türünü Seçme (Sınıflandırma, Regresyon, Kümeleme) | `4RixMPF4xis` | AI vs Machine Learning | IBM Technology | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-ai-m2-l2 | Uygulama: Hata Matrisi ve Metrik Yorumlama | `0RT2Q0qwXSA` | Overfitting, Underfitting, and Bad Data Are Ruining Your Predictive Models | IBM Technology | VERIFIED — oEmbed HTTP 200 |
| lesson-beun-ai-m3-l2 | Final Uygulaması: Kaynak Doğrulamalı Öğrenme Akışı | `ZFKvTIADp0k` | Tuning Your AI Model to Reduce Hallucinations | IBM Technology | VERIFIED — oEmbed HTTP 200 |

Manifest parity: `content/courses/*.json` binds exactly these 15 IDs, one YouTube block on block position 7 of each L2 practice lesson; `__tests__/storage/local-authority-content.test.ts` re-asserts the IDs and titles against the seeded SQLite rows.

Scope caveat: oEmbed verification asserts public metadata, not curriculum fit. Some bindings are partial-topic matches (for example sec-m1-l2 binds a strong-passwords video and web-m3-l2 binds a DOM-manipulation video); content-fit review stays with the course-content owners.

## Exploratory candidates for theoretical lessons (not bound in manifests)

Turkish sources are preferred; English videos from recognized educational publishers and public agencies are used where stronger Turkish matches were not found. Candidate entries are research history and are not approved for in-app playback.

| Lesson ID | Lesson | Video candidate | Channel / match rationale | Status |
|---|---|---|---|---|
| lesson-beun-python-m1-l1 | Python Nasıl Çalışır ve İlk Betik | [Python for Everybody](https://www.youtube.com/watch?v=8DvywoWv6fI) | freeCodeCamp.org; installation and Python-as-a-language chapters (00:24:24–00:44:17). Exact interpreter internals not covered. Partial. Same ID is app-bound to m1-l2. | CANDIDATE — partial; not bound |
| lesson-beun-python-m2-l1 | Değişkenler, Veri Tipleri ve Koşullu Dallanma | [Python for Everybody](https://www.youtube.com/watch?v=8DvywoWv6fI) | freeCodeCamp.org; variables/expressions chapter (00:56:55), conditional execution (01:26:00). | CANDIDATE — topic chapters unbound |
| lesson-beun-python-m3-l1 | Fonksiyon Tasarımı, Liste ve Sözlükler | [Fibonacci Fonksiyonu](https://www.youtube.com/watch?v=zZnahp1th0g); [Python for Everybody](https://www.youtube.com/watch?v=8DvywoWv6fI) | Khan Academy Türkçe function exercise; freeCodeCamp lists functions (01:52:48), lists (03:48:42), dictionaries (04:28:44). | CANDIDATE — unbound |
| lesson-beun-sec-m1-l1 | Güçlü Parola Cümleleri ve Parola Yöneticileri | [How to Make Strong Passwords!](https://www.youtube.com/watch?v=XXrbut5xRbE) | CISA; description mentions strong passwords and password managers. Same ID is app-bound to sec-m1-l2. | CANDIDATE — unbound |
| lesson-beun-sec-m2-l1 | Phishing Belirtileri ve URL Anatomisini Okuma | [How to Avoid Phishing!](https://www.youtube.com/watch?v=sg0kQYvTlnc) | CISA; defensive phishing-recognition guidance. URL anatomy detail not established. Partial. | CANDIDATE — partial; unbound |
| lesson-beun-sec-m3-l1 | Veri Gizliliği, En Az Yetki ve Güvenlik Güncellemeleri | [How to Update Software!](https://www.youtube.com/watch?v=zCcX6aSXcLI) | CISA Secure Our World; direct software-update match, privacy and least privilege not covered by title evidence. Partial. | CANDIDATE — partial; unbound |
| lesson-beun-sql-m1-l1 | İlişkisel Tablolar, Birincil ve Yabancı Anahtarlar | [SQL Tutorial](https://www.youtube.com/watch?v=HXV3zeQKqGY) | freeCodeCamp.org; listing confirms tables, keys and ER design chapters. Same ID is app-bound to sql-m1-l2. | CANDIDATE — unbound |
| lesson-beun-sql-m2-l1 | INNER JOIN ve LEFT JOIN ile Tabloları Birleştirme | [SQL Tutorial](https://www.youtube.com/watch?v=HXV3zeQKqGY) | freeCodeCamp.org; joins chapter confirmed, specific INNER vs LEFT distinction not in retrieved listing. Partial. | CANDIDATE — partial; unbound |
| lesson-beun-sql-m3-l1 | ACID Transaction ve Parametreli Güvenli Sorgular | [Database Transactions (ACID)](https://www.youtube.com/watch?v=AcqtAEzuoj0) | Computer Science Lessons; ACID and `BEGIN`/`COMMIT`/`ROLLBACK`. Parameterized queries and SQL injection prevention not covered. Partial. | CANDIDATE — partial; unbound |
| lesson-beun-web-m1-l1 | Semantik HTML5 İskeleti ve Belge Hiyerarşisi | [HTML Full Course](https://www.youtube.com/watch?v=pQN-pnXPaVg) | freeCodeCamp.org; beginner HTML course, semantic elements not confirmed by retrieved chapter evidence. Partial. | CANDIDATE — partial; unbound |
| lesson-beun-web-m2-l1 | CSS Kutu Modeli, Flexbox ve Responsive Kırılımlar | [CSS Kutu Modeli](https://www.youtube.com/watch?v=xuFkgC8K-zQ); [HTML Full Course](https://www.youtube.com/watch?v=pQN-pnXPaVg) | Khan Academy Türkçe direct box-model match; flexbox/responsive coverage not verified. Partial. | CANDIDATE — partial; unbound |
| lesson-beun-web-m3-l1 | DOM Seçimi, Olay Dinleyicileri ve Güvenli Metin Güncelleme | [JavaScript DOM Manipulation](https://www.youtube.com/watch?v=5fb2aPlgoys) | freeCodeCamp.org; selection, event listeners, text modification. Safe text API detail not confirmed. Partial. | CANDIDATE — partial; unbound |
| lesson-beun-ai-m1-l1 | Yapay Zekâ, Makine Öğrenmesi ve Kural Tabanlı Sistemler | [AI vs Machine Learning](https://www.youtube.com/watch?v=4RixMPF4xis); [AI, ML, DL and Generative AI Explained](https://www.youtube.com/watch?v=qYNweeDHiyU) | IBM Technology; direct AI/ML distinction; rule-based systems not confirmed. Partial. | CANDIDATE — partial; unbound |
| lesson-beun-ai-m2-l1 | Eğitim/Test Ayrımı, Aşırı Öğrenme ve Veri Yanlılığı | [Overfitting, Underfitting, and Bad Data](https://www.youtube.com/watch?v=0RT2Q0qwXSA) | IBM Technology; direct overfitting/underfitting and bad-data match; explicit train/test split not confirmed. Partial. | CANDIDATE — partial; unbound |
| lesson-beun-ai-m3-l1 | Üretken Yapay Zekâ, Halüsinasyonlar ve Kaynak Doğrulama | [Tuning Your AI Model to Reduce Hallucinations](https://www.youtube.com/watch?v=ZFKvTIADp0k) | IBM Technology; explains hallucinations and grounding/prompt techniques; citation verification not covered. Partial. | CANDIDATE — partial; unbound |

## Evidence and remaining checks

- Verification method: canonical `https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D{videoId}&format=json` requests on 2026-11-29. All 15 app-bound IDs returned HTTP 200 and the response title/`author_name` matched the values above.
- Channels observed for the verified set: freeCodeCamp.org, KhanAcademyTurkce, Programming with Mosh, Computer Science Lessons, CISA, and IBM Technology.
- oEmbed success establishes public metadata only. It does not expose `status.embeddable`, region restrictions, or playback behavior.
- Remaining checks for each verified ID: official IFrame Player preview, supported web/native playback in Beün Academy, and any region/embed restriction. Until those pass, do not infer embeddability or in-app playback.
- The theoretical-lesson candidates remain unbound research; no manifest references them and no playback claim is made.
- BTK Akademi catalog pages describe Python and database courses but do not establish specific public YouTube watch URLs, so they are not counted as video matches.
- Cybersecurity entries are defensive awareness guidance from CISA or IBM Technology. No offensive security demonstration is proposed.

## Search references

- [Khan Academy Türkçe — Python'da For Döngüleri](https://www.youtube.com/watch?v=193FHDiyU7o)
- [Khan Academy Türkçe — Fibonacci Fonksiyonu ile Alıştırma](https://www.youtube.com/watch?v=zZnahp1th0g)
- [Khan Academy Türkçe — CSS Kutu Modeli](https://www.youtube.com/watch?v=xuFkgC8K-zQ)
- [CISA — How to Make Strong Passwords!](https://www.youtube.com/watch?v=XXrbut5xRbE)
- [CISA — How to Avoid Phishing!](https://www.youtube.com/watch?v=sg0kQYvTlnc)
- [CISA — How to Update Software!](https://www.youtube.com/watch?v=zCcX6aSXcLI)
- [freeCodeCamp.org — SQL Tutorial](https://www.youtube.com/watch?v=HXV3zeQKqGY)
- [Programming with Mosh — SQL Course for Beginners](https://www.youtube.com/watch?v=7S_tz1z_5bA)
- [freeCodeCamp.org — HTML Full Course](https://www.youtube.com/watch?v=pQN-pnXPaVg)
- [freeCodeCamp.org — JavaScript DOM Manipulation](https://www.youtube.com/watch?v=5fb2aPlgoys)
- [IBM Technology — AI vs Machine Learning](https://www.youtube.com/watch?v=4RixMPF4xis)
- [IBM Technology — Overfitting and Bad Data](https://www.youtube.com/watch?v=0RT2Q0qwXSA)
- [IBM Technology — 3-2-1 Backup Rule](https://www.youtube.com/watch?v=WJzsX32qMJY)
- [IBM Technology — Hallucination tuning](https://www.youtube.com/watch?v=ZFKvTIADp0k)
- [Computer Science Lessons — Database Transactions (ACID)](https://www.youtube.com/watch?v=AcqtAEzuoj0)
- [freeCodeCamp.org — Python for Everybody](https://www.youtube.com/watch?v=8DvywoWv6fI)
- [BTK Akademi — Python ile Programlamaya Giriş catalog](https://www.btkakademi.gov.tr/portal/tr/course/55951)
- [BTK Akademi — Veritabanına Giriş catalog](https://www.btkakademi.gov.tr/portal/en/course/veri-tabanina-giris-30686)