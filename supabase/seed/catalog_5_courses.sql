-- catalog_5_courses.sql
-- GENERATED DETERMINISTICALLY by content/build-catalog-sql.ts — DO NOT HAND-EDIT.
-- Beun Academy V5: 5 Starter Turkish Courses, 15 Modules, 30 Lessons, 15 Mini Quizzes.
-- Single transaction; existing compatible categories are preserved.
-- Never executes TRUNCATE/DELETE and never touches AXON Web or learner rows.

BEGIN;

-- 1. Categories (5)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.categories c JOIN (VALUES
      ('cat-python', 'python-programlama'),
      ('cat-web', 'web-gelistirme'),
      ('cat-data', 'veri-bilimi'),
      ('cat-security', 'siber-guvenlik'),
      ('cat-ai', 'yapay-zeka')
    ) AS expected(id, slug) ON (c.id = expected.id OR c.slug = expected.slug)
    WHERE c.id <> expected.id OR c.slug <> expected.slug
  ) THEN RAISE EXCEPTION 'catalog_category_identity_collision'; END IF;
END $$;
INSERT INTO public.categories (id, slug, name, description, accent, artwork_key, position)
VALUES
  ('cat-python', 'python-programlama', 'Python Programlama', 'Temel programlama mantığı, algoritmik düşünme ve Python 3 ile pratik uygulama geliştirme.', '#0032A0', 'cat-python', 1),
  ('cat-web', 'web-gelistirme', 'Web Geliştirme', 'Semantik HTML5, modern responsive CSS, erişilebilirlik ve tarayıcı içi JavaScript DOM etkileşimi.', '#E30613', 'cat-web', 2),
  ('cat-data', 'veri-bilimi', 'Veri ve SQL', 'İlişkisel veritabanı tasarımı, SQL sorgulama, veri bütünlüğü ve güvenli işlem (transaction) yönetimi.', '#0032A0', 'cat-data', 3),
  ('cat-security', 'siber-guvenlik', 'Siber Güvenlik', 'Savunma odaklı dijital güvenlik, güçlü kimlik doğrulama, oltalama farkındalığı, gizlilik ve yedekleme alışkanlıkları.', '#E30613', 'cat-security', 4),
  ('cat-ai', 'yapay-zeka', 'Yapay Zekâ', 'Yapay zekâ ve makine öğrenmesi temelleri, veri kalitesi, model değerlendirme ve üretken yapay zekâda doğrulama ile etik.', '#0032A0', 'cat-ai', 5)
ON CONFLICT (id) DO NOTHING;

-- 2. Courses (5 published Beun Academy starter courses)
INSERT INTO public.courses (
  id, slug, category_id, title, subtitle, description, cover_key, difficulty,
  language, estimated_minutes, outcomes_json, prerequisites_json, skills_json,
  target_audience, instructor_name, instructor_title, published, content_version
)
VALUES
  (
    'course-beun-python-101', 'python-temelleri', 'cat-python', 'Python Programlamaya Giriş',
    'Sıfırdan temiz, okunabilir ve çalıştırılabilir Python kodu yazma temelleri', 'Bu başlangıç kursu; Python 3 çalışma ortamının kurulumundan başlayarak değişkenler, karar yapıları, döngüler, fonksiyonlar ve koleksiyonlar üzerinden gerçek bir harcama ve not hesaplayıcısı yazmanıza rehberlik eder.', 'course-beun-python-101/cover.webp', 'beginner',
    'tr', 32, '["Python 3 yorumlayıcısının kaynak kodu nasıl çalıştırdığını açıklamak ve temel betikler yürütmek","Değişken, veri tipi, koşul ve döngü yapılarını kullanarak karar veren programlar yazmak","Liste, sözlük ve fonksiyonlarla modüler bir not veya harcama hesaplayıcısı oluşturmak"]'::jsonb, '["Temel bilgisayar ve dosya yönetimi kullanımı"]'::jsonb, '["Python 3","Algoritmik Düşünme","Koşullar ve Döngüler","Fonksiyonlar","Veri Yapıları"]'::jsonb,
    'Programlamaya yeni başlayan üniversite öğrencileri ve teknik okuryazarlığını geliştirmek isteyenler', 'Beün Academy İçerik Ekibi', NULL, true, 1
  ),
  (
    'course-beun-web-101', 'web-gelistirme', 'cat-web', 'Web Geliştirmeye Giriş',
    'Standartlara uygun HTML5, erişilebilir CSS ve güvenli JavaScript DOM temelleri', 'Modern web sayfalarının üç temel katmanını uygulamalı olarak öğrenin: semantik HTML5 iskeleti, Flexbox/Grid ile responsive ve erişilebilir CSS tasarımı ve vanilya JavaScript ile olay tabanlı DOM etkileşimi.', 'course-beun-web-101/cover.webp', 'beginner',
    'tr', 31, '["Ekran okuyucular ve arama motorları için doğru semantik HTML5 belge yapısı kurmak","CSS Kutu Modeli, Flexbox ve medya sorgularıyla mobil uyumlu ve yüksek kontrastlı arayüzler tasarlamak","JavaScript olay dinleyicileriyle güvenli biçimde DOM güncellemek ve responsive kişisel sayfa oluşturmak"]'::jsonb, '["Temel metin düzenleyici ve web tarayıcısı kullanımı"]'::jsonb, '["HTML5 Semantik Yapı","CSS3 & Responsive Tasarım","Web Erişilebilirliği","JavaScript DOM"]'::jsonb,
    'Web teknolojilerine sıfırdan başlamak ve kendi portfolyo sayfasını oluşturmak isteyen öğrenciler', 'Beün Academy İçerik Ekibi', NULL, true, 1
  ),
  (
    'course-beun-sql-101', 'sql-veritabani', 'cat-data', 'SQL ve Veritabanı Temelleri',
    'İlişkisel tablolar, JOIN sorguları, toplulaştırma ve ACID transaction güvenliği', 'İlişkisel veritabanlarının mantığını gerçek bir kütüphane şeması üzerinden öğrenin: birincil/yabancı anahtarlar, SELECT/WHERE/JOIN/GROUP BY sorguları ve veriyi koruyan atomik transaction işlemleri.', 'course-beun-sql-101/cover.webp', 'beginner',
    'tr', 32, '["Birincil (PK) ve yabancı (FK) anahtarlarla veri bütünlüğü sağlayan ilişkisel tablolar tanımlamak","WHERE, JOIN, GROUP BY ve HAVING kullanarak çok tablolu analiz sorguları yazmak","BEGIN/COMMIT/ROLLBACK ve parametreli sorgularla güvenli veri işlemleri gerçekleştirmek"]'::jsonb, '["Temel tablo ve veri kavramlarına aşinalık"]'::jsonb, '["SQL","İlişkisel Veri Modelleme","JOIN ve Aggregate","Transaction (ACID)"]'::jsonb,
    'Veri tabanlarıyla güvenli ve tutarlı biçimde çalışmak isteyen yazılım ve veri öğrencileri', 'Beün Academy İçerik Ekibi', NULL, true, 1
  ),
  (
    'course-beun-sec-101', 'siber-guvenlik', 'cat-security', 'Siber Güvenlik ve Dijital Güvenlik',
    'Bireysel ve kurumsal hesapları korumak için savunma odaklı temel güvenlik alışkanlıkları', 'Tamamen savunma ve güvenli dijital davranış odağıyla hazırlanan bu kursta; güçlü parola ve çok faktörlü kimlik doğrulama (MFA), oltalama (phishing) tespiti, güvenli ağ kullanımı, veri gizliliği ve 3-2-1 yedekleme stratejisini uygulamalı olarak öğrenirsiniz.', 'course-beun-sec-101/cover.webp', 'beginner',
    'tr', 31, '["Parola yöneticisi, uzun parola cümleleri ve kimlik avına dayanıklı MFA yöntemleriyle hesapları güvenceye almak","URL anatomisini okuyarak oltalama (phishing) girişimlerini ve ortak Wi-Fi risklerini ayırt etmek","En az yetki ilkesi, düzenli güvenlik güncellemeleri ve 3-2-1 yedekleme kontrol listesini uygulamak"]'::jsonb, '["Günlük internet, e-posta ve mobil cihaz kullanımı"]'::jsonb, '["Kimlik ve MFA Güvenliği","Phishing Tespiti","Dijital Gizlilik","Yedekleme ve Güncelleme"]'::jsonb,
    'Dijital hesaplarını, cihazlarını ve kişisel verilerini bilinçli biçimde korumak isteyen tüm öğrenciler', 'Beün Academy İçerik Ekibi', NULL, true, 1
  ),
  (
    'course-beun-ai-101', 'yapay-zeka-temelleri', 'cat-ai', 'Yapay Zekâya Giriş',
    'Makine öğrenmesi mantığı, model değerlendirme ve üretken yapay zekâda kaynak doğrulama ile etik', 'Yapay zekânın temel kavramlarını abartıdan uzak, bilimsel ve eleştirel bir çerçevede öğrenin: kural tabanlı sistemlerle makine öğrenmesi farkı, eğitim/test ayrımı, aşırı öğrenme (overfitting), halüsinasyon kontrolü ve etik kullanım ilkeleri.', 'course-beun-ai-101/cover.webp', 'beginner',
    'tr', 31, '["Yapay zekâ, makine öğrenmesi ve büyük dil modelleri arasındaki ilişkiyi doğru terimlerle açıklamak","Eğitim/test veri ayrımı, aşırı öğrenme ve veri yanlılığının model sonuçlarına etkisini değerlendirmek","Üretken yapay zekâ çıktılarını kaynak doğrulama, halüsinasyon denetimi ve akademik dürüstlük ilkeleriyle kullanmak"]'::jsonb, '["Temel dijital okuryazarlık ve eleştirel okuma becerisi"]'::jsonb, '["Yapay Zekâ Okuryazarlığı","Makine Öğrenmesi Temelleri","Model Değerlendirme","Kaynak Doğrulama ve Etik"]'::jsonb,
    'Yapay zekâ araçlarını bilinçli, doğrulanabilir ve etik biçimde kullanmak isteyen üniversite öğrencileri', 'Beün Academy İçerik Ekibi', NULL, true, 1
  )
ON CONFLICT (id) DO UPDATE SET
  slug = EXCLUDED.slug,
  category_id = EXCLUDED.category_id,
  title = EXCLUDED.title,
  subtitle = EXCLUDED.subtitle,
  description = EXCLUDED.description,
  cover_key = EXCLUDED.cover_key,
  difficulty = EXCLUDED.difficulty,
  language = EXCLUDED.language,
  estimated_minutes = EXCLUDED.estimated_minutes,
  outcomes_json = EXCLUDED.outcomes_json,
  prerequisites_json = EXCLUDED.prerequisites_json,
  skills_json = EXCLUDED.skills_json,
  target_audience = EXCLUDED.target_audience,
  instructor_name = EXCLUDED.instructor_name,
  instructor_title = EXCLUDED.instructor_title,
  published = EXCLUDED.published,
  content_version = EXCLUDED.content_version;

-- 3. Course Modules (15)
INSERT INTO public.course_modules (id, course_id, name, description, position, completion_requirement)
VALUES
  ('mod-beun-python-1', 'course-beun-python-101', 'Kurulum ve çalışma mantığı', 'Python 3 kurulumu, etkileşimli kabuk (REPL), betik çalıştırma ve temel girdi-çıktı akışı.', 1, 'all_lessons'),
  ('mod-beun-python-2', 'course-beun-python-101', 'Değişkenler, koşullar ve döngüler', 'Temel veri tipleri, if/elif/else karar dalları ve for/while ile tekrarlayan işlemler.', 2, 'all_lessons'),
  ('mod-beun-python-3', 'course-beun-python-101', 'Fonksiyonlar ve koleksiyonlar', 'Tekrar kullanılabilir fonksiyonlar, liste ve sözlüklerle veri modelleme ve final not/harcama hesaplayıcısı.', 3, 'all_lessons'),
  ('mod-beun-web-1', 'course-beun-web-101', 'HTML ve semantik yapı', 'HTML5 belge iskeleti, anlamlı etiketler, başlık hiyerarşisi ve erişilebilir formlar.', 1, 'all_lessons'),
  ('mod-beun-web-2', 'course-beun-web-101', 'CSS, responsive ve erişilebilirlik', 'Kutu modeli, Flexbox/Grid yerleşimi, medya sorguları, renk kontrastı ve odak halkaları.', 2, 'all_lessons'),
  ('mod-beun-web-3', 'course-beun-web-101', 'JavaScript olayları ve DOM', 'DOM seçicileri, güvenli metin güncelleme, olay dinleyicileri ve responsive kişisel sayfa final projesi.', 3, 'all_lessons'),
  ('mod-beun-sql-1', 'course-beun-sql-101', 'Tablolar, anahtarlar ve SELECT', 'İlişkisel tablo şeması, birincil ve yabancı anahtar kısıtları, temel SELECT ve ORDER BY sorguları.', 1, 'all_lessons'),
  ('mod-beun-sql-2', 'course-beun-sql-101', 'Filtreleme, JOIN, aggregate', 'WHERE koşulları, INNER/LEFT JOIN ile tablo birleştirme ve GROUP BY/HAVING ile özet raporlama.', 2, 'all_lessons'),
  ('mod-beun-sql-3', 'course-beun-sql-101', 'Transaction ve güvenli veri işlemleri', 'ACID ilkeleri, BEGIN/COMMIT/ROLLBACK, SQL enjeksiyonundan korunma ve küçük kütüphane final uygulaması.', 3, 'all_lessons'),
  ('mod-beun-sec-1', 'course-beun-sec-101', 'Kimlik, parola, MFA', 'Güçlü ve benzersiz parola stratejisi, parola yöneticileri ve çok faktörlü kimlik doğrulama (MFA).', 1, 'all_lessons'),
  ('mod-beun-sec-2', 'course-beun-sec-101', 'Phishing, ağ güvenliği ve güvenli davranış', 'Oltalama (phishing) göstergeleri, URL analizi, HTTPS''in gerçek anlamı ve halka açık ağlarda güvenli davranış.', 2, 'all_lessons'),
  ('mod-beun-sec-3', 'course-beun-sec-101', 'Gizlilik, güncelleme, yedek', 'En az yetki ve veri gizliliği, güvenlik yamaları, 3-2-1 yedekleme stratejisi ve savunma odaklı kontrol listesi.', 3, 'all_lessons'),
  ('mod-beun-ai-1', 'course-beun-ai-101', 'AI/ML temel kavramlar', 'Yapay zekâ, makine öğrenmesi ve derin öğrenme ilişkisi; denetimli ve denetimsiz öğrenme görevleri.', 1, 'all_lessons'),
  ('mod-beun-ai-2', 'course-beun-ai-101', 'Veri, model, değerlendirme', 'Veri kalitesi, eğitim/test ayrımı, aşırı öğrenme (overfitting), veri yanlılığı ve değerlendirme metrikleri.', 2, 'all_lessons'),
  ('mod-beun-ai-3', 'course-beun-ai-101', 'Üretken AI, doğrulama, etik', 'Üretken yapay zekâda halüsinasyon riski, kaynak doğrulama, gizlilik ve akademik dürüstlük.', 3, 'all_lessons')
ON CONFLICT (id) DO UPDATE SET
  course_id = EXCLUDED.course_id,
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  position = EXCLUDED.position,
  completion_requirement = EXCLUDED.completion_requirement;

-- 4. Lessons (30)
INSERT INTO public.lessons (
  id, module_id, title, type, estimated_minutes, objective,
  blocks_version, completion_rule, preview, position, xp_reward
)
VALUES
  ('lesson-beun-python-m1-l1', 'mod-beun-python-1', 'Python Nasıl Çalışır ve İlk Betik', 'reading', 5, 'Python kaynak kodunun yorumlayıcı ve sanal makine aracılığıyla nasıl yürütüldüğünü açıklamak ve ilk .py dosyasını çalıştırmak.', 1, 'view', true, 1, 15),
  ('lesson-beun-python-m1-l2', 'mod-beun-python-1', 'Uygulama: Terminal Girdisi ve Hata Okuma', 'practice', 5, 'Kullanıcıdan metin ve sayısal girdi alıp tip dönüşümü yaparak güvenli bir özet çıktısı üretmek.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-python-m2-l1', 'mod-beun-python-2', 'Değişkenler, Veri Tipleri ve Koşullu Dallanma', 'reading', 5, 'Python''daki temel veri tiplerini ayırt etmek ve if/elif/else yapısıyla çok durumlu karar mantığı kurmak.', 1, 'view', false, 1, 15),
  ('lesson-beun-python-m2-l2', 'mod-beun-python-2', 'Uygulama: for ve while Döngüleriyle Tekrar Kontrolü', 'practice', 6, 'for/range ve while döngülerini uygun senaryolarda seçerek toplam ve filtreleme hesabı yapmak.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-python-m3-l1', 'mod-beun-python-3', 'Fonksiyon Tasarımı, Liste ve Sözlükler', 'reading', 5, 'Parametre alan ve return ile değer döndüren fonksiyonlar yazmak, liste ve sözlükleri uygun durumlarda seçmek.', 1, 'view', false, 1, 15),
  ('lesson-beun-python-m3-l2', 'mod-beun-python-3', 'Final Uygulaması: Basit Not ve Harcama Hesaplayıcısı', 'practice', 6, 'Fonksiyonlar, sözlükler ve listeler kullanarak kategori bazlı harcama ve ağırlıklı not hesaplayan modüler bir betik tamamlamak.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-web-m1-l1', 'mod-beun-web-1', 'Semantik HTML5 İskeleti ve Belge Hiyerarşisi', 'reading', 5, 'header, nav, main, section ve footer gibi semantik HTML5 etiketlerini doğru hiyerarşiyle kullanmak.', 1, 'view', true, 1, 15),
  ('lesson-beun-web-m1-l2', 'mod-beun-web-1', 'Uygulama: Erişilebilir Görseller, Bağlantılar ve Formlar', 'practice', 5, 'Her görsele anlamlı alt metni eklemek ve label-input ilişkilendirmesiyle erişilebilir bir iletişim formu kurmak.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-web-m2-l1', 'mod-beun-web-2', 'CSS Kutu Modeli, Flexbox ve Responsive Kırılımlar', 'reading', 5, 'box-sizing: border-box kuralını uygulamak ve Flexbox ile mobil öncelikli (mobile-first) yerleşim kurmak.', 1, 'view', false, 1, 15),
  ('lesson-beun-web-m2-l2', 'mod-beun-web-2', 'Uygulama: Kontrast, Klavye Odağı ve Hareket Tercihi', 'practice', 5, 'WCAG AA kontrast oranına uyan renkler seçmek, :focus-visible halkasını korumak ve prefers-reduced-motion desteği eklemek.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-web-m3-l1', 'mod-beun-web-3', 'DOM Seçimi, Olay Dinleyicileri ve Güvenli Metin Güncelleme', 'reading', 5, 'querySelector ve addEventListener kullanarak kullanıcı etkileşimlerine yanıt vermek ve innerHTML yerine textContent ile XSS riskinden kaçınmak.', 1, 'view', false, 1, 15),
  ('lesson-beun-web-m3-l2', 'mod-beun-web-3', 'Final Uygulaması: Responsive Kişisel Sayfa', 'practice', 6, 'Semantik HTML5, responsive CSS ve güvenli DOM form doğrulamasını birleştiren kişisel sayfa tamamlamak.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-sql-m1-l1', 'mod-beun-sql-1', 'İlişkisel Tablolar, Birincil ve Yabancı Anahtarlar', 'reading', 5, 'Birincil anahtar (PRIMARY KEY) ile yabancı anahtar (FOREIGN KEY) arasındaki ilişkiyi açıklamak ve kütüphane tablolarını tanımlamak.', 1, 'view', true, 1, 15),
  ('lesson-beun-sql-m1-l2', 'mod-beun-sql-1', 'Uygulama: SELECT, Sıralama ve Sütun Seçimi', 'practice', 5, 'SELECT * yerine açık sütun listesi kullanarak ORDER BY ve LIMIT ile okunaklı sorgular yazmak.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-sql-m2-l1', 'mod-beun-sql-2', 'INNER JOIN ve LEFT JOIN ile Tabloları Birleştirme', 'reading', 5, 'INNER JOIN ile LEFT JOIN arasındaki farkı ayırt etmek ve hiç ödünç alınmamış kitapları listeleyen sorguyu yazmak.', 1, 'view', false, 1, 15),
  ('lesson-beun-sql-m2-l2', 'mod-beun-sql-2', 'Uygulama: GROUP BY, HAVING ve Aggregate Fonksiyonları', 'practice', 6, 'COUNT, SUM ve AVG fonksiyonlarını GROUP BY ve HAVING ile birlikte kullanarak özet istatistikler üretmek.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-sql-m3-l1', 'mod-beun-sql-3', 'ACID Transaction ve Parametreli Güvenli Sorgular', 'reading', 5, 'Atomik transaction bloklarının yarım kalan veri değişikliklerini nasıl önlediğini açıklamak ve parametreli sorgularla SQL enjeksiyonunu engellemek.', 1, 'view', false, 1, 15),
  ('lesson-beun-sql-m3-l2', 'mod-beun-sql-3', 'Final Uygulaması: Küçük Kütüphane Sorgu Paketi', 'practice', 6, 'Kütüphane şemasında idempotent veri yükleme, ödünç analizi ve rollback korumalı işlem senaryosunu tek pakette tamamlamak.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-sec-m1-l1', 'mod-beun-sec-1', 'Güçlü Parola Cümleleri ve Parola Yöneticileri', 'reading', 5, 'Parola tekrarının neden büyük risk oluşturduğunu açıklamak ve her hesap için benzersiz parola stratejisi oluşturmak.', 1, 'view', true, 1, 15),
  ('lesson-beun-sec-m1-l2', 'mod-beun-sec-1', 'Uygulama: Çok Faktörlü Kimlik Doğrulama (MFA) Katmanları', 'practice', 5, 'SMS, doğrulama uygulaması (TOTP) ve geçiş anahtarı (Passkey/FIDO2) yöntemlerini güvenlik düzeylerine göre karşılaştırmak.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-sec-m2-l1', 'mod-beun-sec-2', 'Phishing Belirtileri ve URL Anatomisini Okuma', 'reading', 5, 'Bir bağlantının alt alan adı ile gerçek kayıtlı alan adını ayırt etmek ve sosyal mühendislik aciliyet tuzaklarını tanımak.', 1, 'view', false, 1, 15),
  ('lesson-beun-sec-m2-l2', 'mod-beun-sec-2', 'Uygulama: Halka Açık Wi-Fi ve Güvenli Ağ Davranışı', 'practice', 5, 'Halka açık ağlarda riskleri azaltacak savunma adımlarını ve şüpheli bildirim doğrulama akışını uygulamak.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-sec-m3-l1', 'mod-beun-sec-3', 'Veri Gizliliği, En Az Yetki ve Güvenlik Güncellemeleri', 'reading', 5, 'Uygulama izinlerini en az yetki ilkesiyle sınırlandırmak ve işletim sistemi/tarayıcı güncellemelerinin bilinen açıkları nasıl kapattığını açıklamak.', 1, 'view', false, 1, 15),
  ('lesson-beun-sec-m3-l2', 'mod-beun-sec-3', 'Final Uygulaması: 3-2-1 Yedekleme ve Savunma Kontrol Listesi', 'practice', 6, '3-2-1 yedekleme kuralını uygulayarak cihaz kaybı veya fidye yazılımına karşı kişisel savunma odaklı güvenlik kontrol listesi hazırlamak.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-ai-m1-l1', 'mod-beun-ai-1', 'Yapay Zekâ, Makine Öğrenmesi ve Kural Tabanlı Sistemler', 'reading', 5, 'Kural tabanlı yazılımlar ile veriden örüntü öğrenen makine öğrenmesi modellerini birbirinden ayırt etmek.', 1, 'view', true, 1, 15),
  ('lesson-beun-ai-m1-l2', 'mod-beun-ai-1', 'Uygulama: Doğru Problem Türünü Seçme (Sınıflandırma, Regresyon, Kümeleme)', 'practice', 5, 'Gerçek hayat senaryolarını sınıflandırma, regresyon, kümeleme veya klasik kural tabanlı çözüm olarak doğru eşleştirmek.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-ai-m2-l1', 'mod-beun-ai-2', 'Eğitim/Test Ayrımı, Aşırı Öğrenme ve Veri Yanlılığı', 'reading', 5, 'Aşırı öğrenmeyi (overfitting) tanımlamak ve modelin gerçek başarısını ölçmek için ayrılmış test kümesinin neden şart olduğunu açıklamak.', 1, 'view', false, 1, 15),
  ('lesson-beun-ai-m2-l2', 'mod-beun-ai-2', 'Uygulama: Hata Matrisi ve Metrik Yorumlama', 'practice', 5, 'Küçük bir sınıflandırma çıktısından doğruluk, precision ve recall değerlerini hesaplayıp yanlış pozitif/negatif maliyetini yorumlamak.', 1, 'quiz_pass', false, 2, 20),
  ('lesson-beun-ai-m3-l1', 'mod-beun-ai-3', 'Üretken Yapay Zekâ, Halüsinasyonlar ve Kaynak Doğrulama', 'reading', 5, 'Büyük dil modellerinin neden ikna edici ama yanlış bilgi (halüsinasyon) üretebildiğini açıklamak ve birincil kaynak doğrulama adımlarını uygulamak.', 1, 'view', false, 1, 15),
  ('lesson-beun-ai-m3-l2', 'mod-beun-ai-3', 'Final Uygulaması: Kaynak Doğrulamalı Öğrenme Akışı', 'practice', 6, 'Bir teknik konuda üretken AI taslağını birincil dokümantasyonla karşılaştırarak hataları ayıklayan doğrulama raporu hazırlamak.', 1, 'quiz_pass', false, 2, 20)
ON CONFLICT (id) DO UPDATE SET
  module_id = EXCLUDED.module_id,
  title = EXCLUDED.title,
  type = EXCLUDED.type,
  estimated_minutes = EXCLUDED.estimated_minutes,
  objective = EXCLUDED.objective,
  blocks_version = EXCLUDED.blocks_version,
  completion_rule = EXCLUDED.completion_rule,
  preview = EXCLUDED.preview,
  position = EXCLUDED.position,
  xp_reward = EXCLUDED.xp_reward;

-- 5. Lesson Blocks
INSERT INTO public.lesson_blocks (id, lesson_id, type, position, payload_json)
VALUES
  ('blk-beun-python-m1-l1-1', 'lesson-beun-python-m1-l1', 'heading', 1, '{"level":1,"text":"Python Nasıl Çalışır ve İlk Betik"}'::jsonb),
  ('blk-beun-python-m1-l1-2', 'lesson-beun-python-m1-l1', 'paragraph', 2, '{"text":"Python, okunabilirliği yüksek ve genel amaçlı bir programlama dilidir. Bir Python dosyası (.py) çalıştırıldığında standart CPython yorumlayıcısı önce dosyanın sözdizimini denetler, ardından kodu ara bir temsil olan bytecode biçimine dönüştürür. Bu ara kod Python Sanal Makinesi (PVM) tarafından satır satır yürütülür ve sonuç standart çıktıya (stdout) veya dosyalara aktarılır."}'::jsonb),
  ('blk-beun-python-m1-l1-3', 'lesson-beun-python-m1-l1', 'bullets', 3, '{"points":["Etkileşimli kabuk (REPL): Terminalde python3 veya py yazarak tek tek ifadeleri anında deneyebilirsiniz.","Betik dosyası (.py): Birden fazla satırdan oluşan programları kaydedip tekrar çalıştırmak için kullanılır.","Girintileme (indentation): Python''da kod blokları süslü parantez yerine 4 boşlukluk girinti ile tanımlanır.","Hata iletileri (Traceback): Program durduğunda hangi satırda ve hangi türde hata oluştuğunu açıkça gösterir."]}'::jsonb),
  ('blk-beun-python-m1-l1-4', 'lesson-beun-python-m1-l1', 'code', 4, '{"language":"python","filename":"merhaba.py","code":"ders_adi = \"Python Programlamaya Giriş\"\nhafta = 1\n\nprint(f\"Hoş geldiniz: {ders_adi} (Hafta {hafta})\")\nprint(\"İki sayının toplamı:\", 12 + 8)"}'::jsonb),
  ('blk-beun-python-m1-l1-5', 'lesson-beun-python-m1-l1', 'paragraph', 5, '{"text":"Yukarıdaki örnekte f-string (biçimlendirilmiş metin) kullanılarak değişken değerleri doğrudan metnin içine yerleştirilmiştir. Bu yöntem hem daha okunaklıdır hem de metin birleştirme sırasında tip dönüşümü hatalarını azaltır."}'::jsonb),
  ('blk-beun-python-m1-l1-6', 'lesson-beun-python-m1-l1', 'callout', 6, '{"title":"Özet","text":"Python betikleri .py uzantısıyla saklanır, yorumlayıcı tarafından bytecode''a çevrilerek yürütülür ve print() ile f-string ifadeleri kullanılarak anlaşılır çıktı üretilir."}'::jsonb),
  ('blk-beun-python-m1-l1-7', 'lesson-beun-python-m1-l1', 'callout', 7, '{"title":"Kaynaklar","text":"Python Resmi Eğitimi: https://docs.python.org/3/tutorial/interpreter.html | PEP 8 Stil Rehberi: https://peps.python.org/pep-0008/"}'::jsonb),
  ('blk-beun-python-m1-l1-8', 'lesson-beun-python-m1-l1', 'heading', 8, '{"level":2,"text":"Pekiştirme: Yorumlayıcıyı ve Hata Okumayı Pekiştir"}'::jsonb),
  ('blk-beun-python-m1-l1-9', 'lesson-beun-python-m1-l1', 'term', 9, '{"term":"Yorumlayıcı (Interpreter)","definition":"Kaynak kodu satır satır (veya bytecode üzerinden) çalıştıran ve programı ayrı bir derleme adımı olmadan yürüten program. CPython, Python’un resmî ve en yaygın yorumlayıcısıdır."}'::jsonb),
  ('blk-beun-python-m1-l1-10', 'lesson-beun-python-m1-l1', 'term', 10, '{"term":"Bytecode","definition":"Kaynak kodun taşınabilir ara temsili. CPython önce .py dosyasını bytecode’a çevirir, sonra Python Sanal Makinesi bu bytecode’u yürütür."}'::jsonb),
  ('blk-beun-python-m1-l1-11', 'lesson-beun-python-m1-l1', 'table', 11, '{"headers":["Kavram","Ne işe yarar","Örnek"],"rows":[["REPL","Tek tek ifadeleri anında denemek","python3 yazıp >>> isteminde çalışmak"],["Betik dosyası","Çok satırlı programı saklamak","python merhaba.py"],["Traceback","Hatanın satırını ve türünü göstermek","ValueError: invalid literal"]],"caption":"Çalışma biçimleri ve hata çıktısı karşılaştırması"}'::jsonb),
  ('blk-beun-python-m1-l1-12', 'lesson-beun-python-m1-l1', 'knowledge_check', 12, '{"question":"CPython bir .py dosyasını çalıştırırken hangi sıra izlenir?","options":[{"label":"Önce bytecode üretilir, sonra sanal makine yürütür","correct":true},{"label":"Kod doğrudan makine diline derlenip işlemciye gönderilir","correct":false},{"label":"Tarayıcı JavaScript motorunda çalıştırılır","correct":false}],"explanation":"CPython kaynak kodu önce bytecode’a çevirir; Python Sanal Makinesi bu ara kodu yürütür."}'::jsonb),
  ('blk-beun-python-m1-l1-13', 'lesson-beun-python-m1-l1', 'predict', 13, '{"code":"print(2 ** 3, 10 // 3, 10 % 3)","language":"python","expectedOutput":"8 3 1","explanation":"** üs alır (2³=8), // tam sayı bölmesidir (10//3=3), % ise kalanı verir (10%3=1)."}'::jsonb),
  ('blk-beun-python-m1-l1-14', 'lesson-beun-python-m1-l1', 'warning', 14, '{"title":"Girintide sekme ve boşluk karıştırmak","text":"Aynı blokta sekme ile 4 boşluğu karıştırmak IndentationError veya TabError üretir. Editörünüzü yalnızca boşluk kullanacak şekilde ayarlayın; PEP 8 her girinti düzeyinde 4 boşluk önerir."}'::jsonb),
  ('blk-beun-python-m1-l1-15', 'lesson-beun-python-m1-l1', 'expandable', 15, '{"title":"Sanal ortam neden gerekli?","text":"Projeler farklı sürümlerdeki paketlere ihtiyaç duyabilir. python3 -m venv .venv ile proje başına izole bir ortam oluşturup kaynak .venv/bin/activate (Windows’ta .venv\\Scripts\\activate) ile etkinleştirirsiniz. Böylece sistemdeki Python kurulumunu bozmadan bağımlılıkları yönetirsiniz."}'::jsonb),
  ('blk-beun-python-m1-l1-16', 'lesson-beun-python-m1-l1', 'summary', 16, '{"points":["Python kaynak kodu yorumlayıcı tarafından bytecode’a çevrilerek çalıştırılır.","print() ve f-string ile okunaklı çıktı üretilir.","Girinti sözdiziminin parçasıdır; tutarlı 4 boşluk kullanılır.","Traceback, hatanın yerini ve türünü gösteren en önemli ipucudur."]}'::jsonb),
  ('blk-beun-python-m1-l1-17', 'lesson-beun-python-m1-l1', 'references', 17, '{"items":[{"title":"Python Resmî Eğitimi — Yorumlayıcı","url":"https://docs.python.org/3/tutorial/interpreter.html"},{"title":"PEP 8 — Stil Rehberi","url":"https://peps.python.org/pep-0008/"}]}'::jsonb),
  ('blk-beun-python-m1-l2-1', 'lesson-beun-python-m1-l2', 'heading', 1, '{"level":1,"text":"Uygulama: Terminal Girdisi ve Hata Okuma"}'::jsonb),
  ('blk-beun-python-m1-l2-2', 'lesson-beun-python-m1-l2', 'paragraph', 2, '{"text":"Python''da input() fonksiyonu kullanıcıdan gelen her veriyi metin (str) olarak döndürür. Bu nedenle matematiksel işlem yapmadan önce değeri int() veya float() ile sayıya çevirmek gerekir. Sayıya dönüştürülemeyen bir metin girildiğinde ValueError oluşur; hata mesajını dikkatle okumak hatanın nedenini saniyeler içinde bulmanızı sağlar."}'::jsonb),
  ('blk-beun-python-m1-l2-3', 'lesson-beun-python-m1-l2', 'code', 3, '{"language":"python","filename":"sure_hesapla.py","code":"def haftalik_dakika(gunluk_dakika: int, gun_sayisi: int) -> int:\n    return gunluk_dakika * gun_sayisi\n\ngunluk = int(\"25\")\nhaftalik = haftalik_dakika(gunluk, 5)\nprint(f\"Haftalık toplam çalışma süresi: {haftalik} dakika\")"}'::jsonb),
  ('blk-beun-python-m1-l2-4', 'lesson-beun-python-m1-l2', 'practice', 4, '{"objective":"Günlük çalışma süresini ve hedef gün sayısını alarak haftalık toplam süreyi saat ve dakika cinsinden yazdıran bir betik oluşturmak.","requirements":["En az iki sayısal girdi alın ve int() ile tip dönüşümü yapın.","Toplam dakikayı // (tam bölme) ve % (kalan) operatörleriyle saat ve dakikaya ayırın.","Sonucu f-string kullanarak okunaklı tek bir satırda yazdırın."],"deliverables":["Çalışır durumda calisma_plani.py dosyası ve örnek terminal çıktısı"]}'::jsonb),
  ('blk-beun-python-m1-l2-5', 'lesson-beun-python-m1-l2', 'callout', 5, '{"title":"Özet","text":"input() her zaman str döndürür; aritmetik işlem öncesi int() veya float() dönüşümü yapılmalıdır. Hata çıktısındaki satır numarası ve hata türü (ör. SyntaxError, ValueError) ilk kontrol noktasıdır."}'::jsonb),
  ('blk-beun-python-m1-l2-6', 'lesson-beun-python-m1-l2', 'callout', 6, '{"title":"Kaynaklar","text":"Python Girdi/Çıktı Dokümantasyonu: https://docs.python.org/3/tutorial/inputoutput.html | Yerleşik Fonksiyonlar: https://docs.python.org/3/library/functions.html"}'::jsonb),
  ('blk-beun-python-m1-l2-7', 'lesson-beun-python-m1-l2', 'youtube', 7, '{"videoId":"8DvywoWv6fI","title":"Python for Everybody - Full University Python Course"}'::jsonb),
  ('blk-beun-python-m1-l2-8', 'lesson-beun-python-m1-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Girdi, Tip Dönüşümü ve Hata Yönetimi"}'::jsonb),
  ('blk-beun-python-m1-l2-9', 'lesson-beun-python-m1-l2', 'term', 9, '{"term":"stdout / stderr","definition":"Standart çıktı ve standart hata akışları. print() stdout’a yazar; hata iletileri stderr’e gider, bu yüzden ikisi ayrı yönlendirilebilir."}'::jsonb),
  ('blk-beun-python-m1-l2-10', 'lesson-beun-python-m1-l2', 'term', 10, '{"term":"ValueError","definition":"Doğru tipte ama geçersiz değer verildiğinde oluşan hata. int(\"7.5\") veya float(\"abc\") ValueError fırlatır."}'::jsonb),
  ('blk-beun-python-m1-l2-11', 'lesson-beun-python-m1-l2', 'table', 11, '{"headers":["İfade","Dönen değer","Dikkat"],"rows":[["input(\"Ad: \")","Her zaman str","Sayı için int()/float() ile dönüştürün"],["int(\"42\")","42","Yalnızca tam sayı metni kabul eder"],["float(\"3.14\")","3.14","Ondalık ayırıcı nokta olmalı"]],"caption":"Girdi ve tip dönüşümü davranışları"}'::jsonb),
  ('blk-beun-python-m1-l2-12', 'lesson-beun-python-m1-l2', 'knowledge_check', 12, '{"question":"input() fonksiyonu kullanıcıdan aldığı değeri hangi tipte döndürür?","options":[{"label":"Her zaman str","correct":true},{"label":"Girilen değere göre otomatik int veya float","correct":false},{"label":"Her zaman float","correct":false}],"explanation":"input() daima metin (str) döndürür; sayısal işlem için açıkça dönüştürmek gerekir."}'::jsonb),
  ('blk-beun-python-m1-l2-13', 'lesson-beun-python-m1-l2', 'predict', 13, '{"code":"yas = input(\"Yaş: \")\nprint(yas + 1)","language":"python","expectedOutput":"TypeError: can only concatenate str (not \"int\") to str","explanation":"input() str döndürür; str + int işlemi TypeError üretir. Doğrusu int(yas) + 1 olur."}'::jsonb),
  ('blk-beun-python-m1-l2-14', 'lesson-beun-python-m1-l2', 'warning', 14, '{"title":"Dönüşümü try/except olmadan yapmak","text":"Kullanıcı sayı yerine harf girerse float() ValueError fırlatır ve program çöker. Üretimde try/except ValueError ile anlaşılır mesaj verin ve yeniden sorun."}'::jsonb),
  ('blk-beun-python-m1-l2-15', 'lesson-beun-python-m1-l2', 'expandable', 15, '{"title":"Güvenli sayı okuma kalıbı","text":"while True: try: deger = float(input(\"Sayı: \")); break; except ValueError: print(\"Geçerli bir sayı girin.\") Bu döngü, geçerli girdi gelene kadar kullanıcıyı yönlendirir."}'::jsonb),
  ('blk-beun-python-m1-l2-16', 'lesson-beun-python-m1-l2', 'summary', 16, '{"points":["input() her zaman metin döndürür; sayısal işlem için dönüştürün.","Geçersiz dönüşüm ValueError üretir; yakalanmazsa program durur.","try/except ile kullanıcı dostu hata mesajı verin.","stdout ve stderr farklı akışlardır; hata ayıklamada ayrı okunur."]}'::jsonb),
  ('blk-beun-python-m1-l2-17', 'lesson-beun-python-m1-l2', 'references', 17, '{"items":[{"title":"Python — Yerleşik Fonksiyonlar (input, int, float)","url":"https://docs.python.org/3/library/functions.html"},{"title":"Python — Hatalar ve İstisnalar","url":"https://docs.python.org/3/tutorial/errors.html"}]}'::jsonb),
  ('blk-beun-python-m2-l1-1', 'lesson-beun-python-m2-l1', 'heading', 1, '{"level":1,"text":"Değişkenler, Veri Tipleri ve Koşullu Dallanma"}'::jsonb),
  ('blk-beun-python-m2-l1-2', 'lesson-beun-python-m2-l1', 'paragraph', 2, '{"text":"Değişkenler verileri anlamlı adlarla bellekte referanslamamızı sağlar. Python dinamik tipli bir dildir; ancak okunabilirlik için değişken adlarını küçük harf ve alt çizgi (snake_case) biçiminde yazmak standarttır. Karar mekanizmalarında if, elif ve else dalları yukarıdan aşağıya doğru değerlendirilir ve koşulu sağlayan ilk dal çalışır."}'::jsonb),
  ('blk-beun-python-m2-l1-3', 'lesson-beun-python-m2-l1', 'code', 3, '{"language":"python","filename":"not_harfi.py","code":"puan = 84\n\nif puan >= 90:\n    harf = \"AA\"\nelif puan >= 80:\n    harf = \"BA\"\nelif puan >= 70:\n    harf = \"BB\"\nelse:\n    harf = \"Geliştirilmeli\"\n\nprint(f\"Puan: {puan} -> Durum: {harf}\")"}'::jsonb),
  ('blk-beun-python-m2-l1-4', 'lesson-beun-python-m2-l1', 'bullets', 4, '{"points":["== eşitlik kontrolü yapar; = ise değer atama operatörüdür.","and, or ve not mantıksal operatörleri birden fazla koşulu birleştirir.","Eşik değerlerini büyükten küçüğe sıralamak elif zincirlerinde mantık hatalarını önler."]}'::jsonb),
  ('blk-beun-python-m2-l1-5', 'lesson-beun-python-m2-l1', 'callout', 5, '{"title":"Özet","text":"Anlamlı snake_case değişken adları ve doğru sıralanmış if/elif/else koşulları, programın farklı girdilere tutarlı yanıt vermesini sağlar."}'::jsonb),
  ('blk-beun-python-m2-l1-6', 'lesson-beun-python-m2-l1', 'callout', 6, '{"title":"Kaynaklar","text":"Python Kontrol Akışı Araçları: https://docs.python.org/3/tutorial/controlflow.html"}'::jsonb),
  ('blk-beun-python-m2-l1-7', 'lesson-beun-python-m2-l1', 'heading', 7, '{"level":2,"text":"Pekiştirme: Tipler ve Karar Mantığı"}'::jsonb),
  ('blk-beun-python-m2-l1-8', 'lesson-beun-python-m2-l1', 'term', 8, '{"term":"Dinamik tipleme","definition":"Değişkenin tipinin önceden bildirilmediği; değere göre çalışma zamanında belirlendiği model. type(x) ile anlık tipi görebilirsiniz."}'::jsonb),
  ('blk-beun-python-m2-l1-9', 'lesson-beun-python-m2-l1', 'term', 9, '{"term":"Truthiness","definition":"Koşullarda değerin doğru/yanlış sayılması. 0, 0.0, \"\", [], {} ve None yanlış; diğer çoğu değer doğrudur."}'::jsonb),
  ('blk-beun-python-m2-l1-10', 'lesson-beun-python-m2-l1', 'table', 10, '{"headers":["Tip","Örnek","Not"],"rows":[["int","42","Tam sayı; sınırsız büyüklük"],["float","3.14","Ondalık; ikili kesirlilik hatası olabilir"],["str","\"Beün\"","Değiştirilemez metin dizisi"],["bool","True / False","int’in alt sınıfıdır"]],"caption":"Python’un temel veri tipleri"}'::jsonb),
  ('blk-beun-python-m2-l1-11', 'lesson-beun-python-m2-l1', 'knowledge_check', 11, '{"question":"0.1 + 0.2 == 0.3 ifadesi Python’da neden False döner?","options":[{"label":"Kayan noktalı sayılar ikili sistemde tam temsil edilemez","correct":true},{"label":"Python ondalık toplamayı desteklemez","correct":false},{"label":"== operatörü yalnızca tam sayılarda çalışır","correct":false}],"explanation":"0.1 ve 0.2 ikili sistemde tam temsil edilemediği için toplam 0.30000000000000004 çıkar. Para gibi hassas değerlerde Decimal kullanılır."}'::jsonb),
  ('blk-beun-python-m2-l1-12', 'lesson-beun-python-m2-l1', 'predict', 12, '{"code":"puan = 72\nif puan >= 85:\n    harf = \"AA\"\nelif puan >= 70:\n    harf = \"BB\"\nelse:\n    harf = \"FF\"\nprint(harf)","language":"python","expectedOutput":"BB","explanation":"72, 85 eşiğini geçmez ama 70 eşiğini geçer; elif dalı çalışır ve BB yazdırılır."}'::jsonb),
  ('blk-beun-python-m2-l1-13', 'lesson-beun-python-m2-l1', 'warning', 13, '{"title":"Atama (=) ile karşılaştırmayı (==) karıştırmak","text":"if x = 5 yazmak SyntaxError üretir; karşılaştırma için if x == 5 kullanılmalıdır. Ayrıca \"5\" + 5 gibi farklı tipleri toplamak TypeError üretir; açıkça dönüştürün."}'::jsonb),
  ('blk-beun-python-m2-l1-14', 'lesson-beun-python-m2-l1', 'expandable', 14, '{"title":"Koşul zincirlerinde erken çıkış","text":"Derin iç içe if’ler yerine erken return veya elif zinciri kullanmak okunabilirliği artırır. Her koşulun tek bir sorumluluğu olmalı; aksi halde test etmek zorlaşır."}'::jsonb),
  ('blk-beun-python-m2-l1-15', 'lesson-beun-python-m2-l1', 'summary', 15, '{"points":["int, float, str ve bool temel tiplerdir; dinamik tipleme çalışma zamanında uygulanır.","Kayan noktalı karşılaştırmalarda epsilon veya Decimal tercih edin.","if/elif/else ilk doğru dalda durur; sıralama önemlidir.","= atama, == karşılaştırmadır."]}'::jsonb),
  ('blk-beun-python-m2-l1-16', 'lesson-beun-python-m2-l1', 'references', 16, '{"items":[{"title":"Python — Yerleşik Tipler","url":"https://docs.python.org/3/library/stdtypes.html"},{"title":"Python — Decimal Modülü","url":"https://docs.python.org/3/library/decimal.html"}]}'::jsonb),
  ('blk-beun-python-m2-l2-1', 'lesson-beun-python-m2-l2', 'heading', 1, '{"level":1,"text":"Uygulama: for ve while Döngüleriyle Tekrar Kontrolü"}'::jsonb),
  ('blk-beun-python-m2-l2-2', 'lesson-beun-python-m2-l2', 'paragraph', 2, '{"text":"Bir koleksiyonun her öğesi üzerinde gezinmek veya belirli sayıda tekrar yapmak için for döngüsü en güvenli tercihtir. Tekrar sayısı baştan bilinmiyorsa ve bir koşul bozulana dek devam etmek gerekiyorsa while kullanılır; ancak while döngüsünde koşulu sonlandıracak güncelleme unutulursa sonsuz döngü oluşur."}'::jsonb),
  ('blk-beun-python-m2-l2-3', 'lesson-beun-python-m2-l2', 'code', 3, '{"language":"python","filename":"harcama_toplam.py","code":"harcamalar = [120, 45, 310, 80, 195]\ntoplam = 0\nyuz_ustu = 0\n\nfor tutar in harcamalar:\n    toplam += tutar\n    if tutar >= 100:\n        yuz_ustu += 1\n\nprint(f\"Toplam: {toplam} TL, 100 TL ve üzeri işlem sayısı: {yuz_ustu}\")"}'::jsonb),
  ('blk-beun-python-m2-l2-4', 'lesson-beun-python-m2-l2', 'practice', 4, '{"objective":"Verilen bir puan listesinde 70 ve üzeri notların sayısını ve ortalamasını for döngüsüyle hesaplamak.","requirements":["En az 5 sınav puanı içeren bir liste tanımlayın.","for döngüsü içinde 70 ve üzeri puanları sayın ve toplamı biriktirin.","Bölme işleminden önce liste uzunluğunun 0 olmadığını if ile doğrulayın."],"deliverables":["Çalışır durumda puan_analizi.py betiği"]}'::jsonb),
  ('blk-beun-python-m2-l2-5', 'lesson-beun-python-m2-l2', 'callout', 5, '{"title":"Özet","text":"for döngüsü bilinen koleksiyon ve aralıklar için idealdir; while döngüsünde ise bitiş koşulunun mutlaka güncellendiğinden emin olunmalıdır."}'::jsonb),
  ('blk-beun-python-m2-l2-6', 'lesson-beun-python-m2-l2', 'callout', 6, '{"title":"Kaynaklar","text":"Python for ve range(): https://docs.python.org/3/tutorial/controlflow.html#for-statements"}'::jsonb),
  ('blk-beun-python-m2-l2-7', 'lesson-beun-python-m2-l2', 'youtube', 7, '{"videoId":"193FHDiyU7o","title":"Python''da For Döngüleri (Bilgisayar Proglamlama / Python Dilinde Programlama)"}'::jsonb),
  ('blk-beun-python-m2-l2-8', 'lesson-beun-python-m2-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Döngü Seçimi ve Sınırlar"}'::jsonb),
  ('blk-beun-python-m2-l2-9', 'lesson-beun-python-m2-l2', 'term', 9, '{"term":"İterasyon","definition":"Bir işlemin koleksiyon veya aralık üzerinde tekrar tekrar yürütülmesi. for, üzerinde gezilebilir (iterable) nesneleri dolaşır."}'::jsonb),
  ('blk-beun-python-m2-l2-10', 'lesson-beun-python-m2-l2', 'term', 10, '{"term":"Sonsuz döngü","definition":"Koşulu hiç yanlış olmayan while döngüsü. break ile çıkılmazsa program takılır."}'::jsonb),
  ('blk-beun-python-m2-l2-11', 'lesson-beun-python-m2-l2', 'table', 11, '{"headers":["Döngü","Ne zaman kullanılır","Tipik kalıp"],"rows":[["for","Bilinen koleksiyon/aralık","for i in range(n):"],["while","Koşula bağlı tekrar","while devam: ..."],["break/continue","Erken çıkış / adım atlama","if kosul: break"]],"caption":"for ve while seçim rehberi"}'::jsonb),
  ('blk-beun-python-m2-l2-12', 'lesson-beun-python-m2-l2', 'knowledge_check', 12, '{"question":"range(3) hangi sayıları üretir?","options":[{"label":"0, 1, 2","correct":true},{"label":"1, 2, 3","correct":false},{"label":"0, 1, 2, 3","correct":false}],"explanation":"range başlangıç 0, bitiş hariç çalışır; bu yüzden range(3) 0,1,2 üretir."}'::jsonb),
  ('blk-beun-python-m2-l2-13', 'lesson-beun-python-m2-l2', 'predict', 13, '{"code":"toplam = 0\nfor sayi in range(1, 5):\n    toplam += sayi\nprint(toplam)","language":"python","expectedOutput":"10","explanation":"1+2+3+4 = 10. range(1,5) 5’i içermez."}'::jsonb),
  ('blk-beun-python-m2-l2-14', 'lesson-beun-python-m2-l2', 'warning', 14, '{"title":"Döngü içinde listeyi değiştirmek","text":"for döngüsüyle gezdiğiniz listeye eleman ekleyip silmek, elemanların atlanmasına yol açar. Bunun yerine yeni bir liste oluşturun veya kopya üzerinde gezinin."}'::jsonb),
  ('blk-beun-python-m2-l2-15', 'lesson-beun-python-m2-l2', 'expandable', 15, '{"title":"enumerate ve zip ile okunabilir döngüler","text":"for i, ad in enumerate(isimler): indeks ve değeri birlikte verir. for ad, not_ in zip(isimler, notlar): iki koleksiyonu paralel dolaşır. Manuel sayaç tutmayı azaltır."}'::jsonb),
  ('blk-beun-python-m2-l2-16', 'lesson-beun-python-m2-l2', 'summary', 16, '{"points":["for bilinen koleksiyonlar, while koşula bağlı tekrarlar için uygundur.","range(başlangıç, bitiş, adım) bitişi içermez.","break ve continue akışı kontrol eder.","Gezinirken koleksiyonu değiştirmekten kaçının."]}'::jsonb),
  ('blk-beun-python-m2-l2-17', 'lesson-beun-python-m2-l2', 'references', 17, '{"items":[{"title":"Python — for Deyimi","url":"https://docs.python.org/3/tutorial/controlflow.html#for-statements"},{"title":"Python — range Fonksiyonu","url":"https://docs.python.org/3/library/stdtypes.html#range"}]}'::jsonb),
  ('blk-beun-python-m3-l1-1', 'lesson-beun-python-m3-l1', 'heading', 1, '{"level":1,"text":"Fonksiyon Tasarımı, Liste ve Sözlükler"}'::jsonb),
  ('blk-beun-python-m3-l1-2', 'lesson-beun-python-m3-l1', 'paragraph', 2, '{"text":"Fonksiyonlar bir işi tek bir sorumluluk altında toplayarak kod tekrarını azaltır ve test edilebilirliği artırır. Bir fonksiyon sonucu ekrana yazdırmak (print) yerine return ile döndürdüğünde, bu değer başka hesaplamalarda güvenle kullanılabilir. Koleksiyon tarafında sıralı öğeler için list, anahtar-değer eşleştirmeleri için dict ve benzersiz öğeler için set kullanılır."}'::jsonb),
  ('blk-beun-python-m3-l1-3', 'lesson-beun-python-m3-l1', 'code', 3, '{"language":"python","filename":"ortalama_fonksiyon.py","code":"def ortalama_hesapla(notlar: list[float]) -> float:\n    if not notlar:\n        return 0.0\n    return round(sum(notlar) / len(notlar), 2)\n\nders_notlari = {\"Algoritma\": [80, 90], \"Veri\": [75, 85]}\nfor ders, puanlar in ders_notlari.items():\n    print(f\"{ders}: {ortalama_hesapla(puanlar)}\")"}'::jsonb),
  ('blk-beun-python-m3-l1-4', 'lesson-beun-python-m3-l1', 'callout', 4, '{"title":"Özet","text":"return kullanan küçük fonksiyonlar ve doğru seçilmiş koleksiyonlar (list, dict, tuple, set) okunaklı ve hatasız Python programlarının temelidir."}'::jsonb),
  ('blk-beun-python-m3-l1-5', 'lesson-beun-python-m3-l1', 'callout', 5, '{"title":"Kaynaklar","text":"Python Veri Yapıları: https://docs.python.org/3/tutorial/datastructures.html | Fonksiyon Tanımlama: https://docs.python.org/3/tutorial/controlflow.html#defining-functions"}'::jsonb),
  ('blk-beun-python-m3-l1-6', 'lesson-beun-python-m3-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: Fonksiyon Sözleşmesi ve Koleksiyonlar"}'::jsonb),
  ('blk-beun-python-m3-l1-7', 'lesson-beun-python-m3-l1', 'term', 7, '{"term":"Parametre / argüman","definition":"Fonksiyon tanımındaki değişken parametre, çağrı sırasında gönderilen değer argümandır."}'::jsonb),
  ('blk-beun-python-m3-l1-8', 'lesson-beun-python-m3-l1', 'term', 8, '{"term":"Saf fonksiyon","definition":"Aynı girdiye her zaman aynı çıktıyı veren ve dış durumu değiştirmeyen fonksiyon. Test edilmesi ve akıl yürütülmesi kolaydır."}'::jsonb),
  ('blk-beun-python-m3-l1-9', 'lesson-beun-python-m3-l1', 'table', 9, '{"headers":["Koleksiyon","Özellik","Tipik kullanım"],"rows":[["list","Sıralı, değiştirilebilir","Sıra önemli kayıtlar"],["dict","Anahtar-değer, hızlı arama","Ad→not eşlemesi"],["tuple","Sıralı, değiştirilemez","Sabit kayıtlar, döndürülen çoklu değer"]],"caption":"Liste, sözlük ve tuple seçimi"}'::jsonb),
  ('blk-beun-python-m3-l1-10', 'lesson-beun-python-m3-l1', 'knowledge_check', 10, '{"question":"Bir fonksiyonun “saf” (pure) sayılması için hangisi doğrudur?","options":[{"label":"Aynı girdi için aynı çıktıyı verir ve dış durumu değiştirmez","correct":true},{"label":"Mutlaka print() ile çıktı yazar","correct":false},{"label":"Global değişken kullanır","correct":false}],"explanation":"Saf fonksiyon yan etkisizdir; aynı girdi aynı çıktıyı üretir."}'::jsonb),
  ('blk-beun-python-m3-l1-11', 'lesson-beun-python-m3-l1', 'predict', 11, '{"code":"notlar = {}\nnotlar[\"Ada\"] = 90\nprint(notlar.get(\"Ada\"), notlar.get(\"Ece\", 0))","language":"python","expectedOutput":"90 0","explanation":"get() var olan anahtarın değerini, yoksa verilen varsayılanı (0) döndürür; KeyError oluşmaz."}'::jsonb),
  ('blk-beun-python-m3-l1-12', 'lesson-beun-python-m3-l1', 'warning', 12, '{"title":"Değiştirilebilir varsayılan argüman","text":"def ekle(x, liste=[]) tanımındaki liste tüm çağrılar arasında paylaşılır. Bunun yerine liste=None alıp içeride liste = liste or [] oluşturun."}'::jsonb),
  ('blk-beun-python-m3-l1-13', 'lesson-beun-python-m3-l1', 'expandable', 13, '{"title":"Tip ipuçları (type hints)","text":"def ortalama(notlar: list[float]) -> float: imzası, okuyucuya ve editöre girdi ve çıktı tiplerini açıklar. Python çalışma zamanında zorlamaz; static kontrol araçları (mypy, pyright) hataları erken yakalar."}'::jsonb),
  ('blk-beun-python-m3-l1-14', 'lesson-beun-python-m3-l1', 'summary', 14, '{"points":["Fonksiyonlar parametre alır, return ile değer döndürür.","Saf fonksiyonlar test edilebilir ve öngörülebilirdir.","dict anahtar-değer eşlemesinde hızlı arama sağlar.","Değiştirilebilir varsayılan argümanlardan kaçının."]}'::jsonb),
  ('blk-beun-python-m3-l1-15', 'lesson-beun-python-m3-l1', 'references', 15, '{"items":[{"title":"Python — Fonksiyon Tanımlama","url":"https://docs.python.org/3/tutorial/controlflow.html#defining-functions"},{"title":"Python — Veri Yapıları","url":"https://docs.python.org/3/tutorial/datastructures.html"}]}'::jsonb),
  ('blk-beun-python-m3-l2-1', 'lesson-beun-python-m3-l2', 'heading', 1, '{"level":1,"text":"Final Uygulaması: Basit Not ve Harcama Hesaplayıcısı"}'::jsonb),
  ('blk-beun-python-m3-l2-2', 'lesson-beun-python-m3-l2', 'paragraph', 2, '{"text":"Bu final uygulamasında ilk üç modülde öğrendiğimiz tüm yapı taşlarını birleştiriyoruz. Aşağıdaki örnek, öğrencinin haftalık harcamalarını kategorilere göre gruplar ve toplam bütçe kullanımını hesaplar. Aynı mimariyi ders kredisi ve sınav ağırlığı hesaplamak için de genişletebilirsiniz."}'::jsonb),
  ('blk-beun-python-m3-l2-3', 'lesson-beun-python-m3-l2', 'code', 3, '{"language":"python","filename":"butce_hesaplayici.py","code":"def kategori_ozeti(kayitlar: list[dict]) -> dict[str, float]:\n    ozet: dict[str, float] = {}\n    for kayit in kayitlar:\n        kat = kayit[\"kategori\"]\n        ozet[kat] = ozet.get(kat, 0.0) + float(kayit[\"tutar\"])\n    return ozet\n\nornek_kayitlar = [\n    {\"kategori\": \"Ulaşım\", \"tutar\": 45.0},\n    {\"kategori\": \"Yemek\", \"tutar\": 135.5},\n    {\"kategori\": \"Ulaşım\", \"tutar\": 30.0},\n    {\"kategori\": \"Kitap\", \"tutar\": 210.0}\n]\n\nrapor = kategori_ozeti(ornek_kayitlar)\ntoplam = sum(rapor.values())\nfor kat, tutar in rapor.items():\n    print(f\"{kat}: {tutar:.2f} TL\")\nprint(f\"Genel Toplam: {toplam:.2f} TL\")"}'::jsonb),
  ('blk-beun-python-m3-l2-4', 'lesson-beun-python-m3-l2', 'practice', 4, '{"objective":"Kategori bazlı harcama veya ağırlıklı ders notu hesaplayan, boş girdi durumunda güvenli dönen bir Python betiği geliştirmek.","requirements":["En az iki ayrı fonksiyon tanımlayın (hesaplama ve biçimlendirilmiş özet üretimi).","Sözlüklerde eksik anahtar hatasını (KeyError) önlemek için .get() metodunu kullanın.","Bütçe sınırı aşılırsa veya not 60 altındaysa açıklayıcı bir uyarı mesajı üretin."],"deliverables":["Test edilmiş butce_ve_not.py dosyası ve en az iki farklı veri setiyle doğrulanmış çıktı"]}'::jsonb),
  ('blk-beun-python-m3-l2-5', 'lesson-beun-python-m3-l2', 'callout', 5, '{"title":"Özet","text":"Hesaplama mantığını fonksiyonlara ayırmak ve dict.get() gibi güvenli yöntemler kullanmak, gerçek hayattaki küçük araçları kolayca bakım yapılabilir kılar."}'::jsonb),
  ('blk-beun-python-m3-l2-6', 'lesson-beun-python-m3-l2', 'callout', 6, '{"title":"Kaynaklar","text":"Python Sözlük Metodları: https://docs.python.org/3/library/stdtypes.html#mapping-types-dict"}'::jsonb),
  ('blk-beun-python-m3-l2-7', 'lesson-beun-python-m3-l2', 'youtube', 7, '{"videoId":"zZnahp1th0g","title":"Fibonacci Fonksiyonu ile Alıştırma (Bilgisayar Proglamlama / Python Dilinde Programlama)"}'::jsonb),
  ('blk-beun-python-m3-l2-8', 'lesson-beun-python-m3-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Para ve Not Hesaplarında Doğruluk"}'::jsonb),
  ('blk-beun-python-m3-l2-9', 'lesson-beun-python-m3-l2', 'term', 9, '{"term":"Modülerlik","definition":"Bir programı tek sorumluluklu küçük fonksiyonlara ayırma. Hesaplama, biçimlendirme ve girdi okuma ayrı fonksiyonlara taşınır."}'::jsonb),
  ('blk-beun-python-m3-l2-10', 'lesson-beun-python-m3-l2', 'term', 10, '{"term":"Yuvarlama hatası","definition":"Kayan noktalı sayılarla para hesaplarında biriken küçük sapma. round() veya Decimal ile kontrol altına alınır."}'::jsonb),
  ('blk-beun-python-m3-l2-11', 'lesson-beun-python-m3-l2', 'table', 11, '{"headers":["Parça","Sorumluluk","Örnek fonksiyon"],"rows":[["Girdi","Ham veriyi okuma ve doğrulama","oku_harcama()"],["Hesaplama","Toplam ve ortalama üretme","toplam(harcamalar)"],["Çıktı","Biçimlendirme ve yazdırma","raporla(sonuc)"]],"caption":"Hesaplayıcıyı üç sorumluluğa ayırma"}'::jsonb),
  ('blk-beun-python-m3-l2-12', 'lesson-beun-python-m3-l2', 'knowledge_check', 12, '{"question":"Para toplamını iki ondalıkla güvenilir göstermek için hangisi en uygundur?","options":[{"label":"Decimal ile hesaplayıp yalnızca gösterirken biçimlendirmek","correct":true},{"label":"Her adımda int() ile kesmek","correct":false},{"label":"float toplamı hiç yuvarlamadan yazdırmak","correct":false}],"explanation":"Decimal ondalık hatayı önler; biçimlendirme yalnızca sunumda yapılır."}'::jsonb),
  ('blk-beun-python-m3-l2-13', 'lesson-beun-python-m3-l2', 'predict', 13, '{"code":"from decimal import Decimal\nprint(Decimal(\"0.1\") + Decimal(\"0.2\"))","language":"python","expectedOutput":"0.3","explanation":"Decimal ondalık değerleri tam temsil eder; float’taki 0.30000000000000004 sorunu oluşmaz."}'::jsonb),
  ('blk-beun-python-m3-l2-14', 'lesson-beun-python-m3-l2', 'warning', 14, '{"title":"Hesaplama ile biçimlendirmeyi karıştırmak","text":"Ara toplamlarda yuvarlamak, sonucu saptırabilir. Hesaplamayı tam hassasiyetle yapın; yalnızca nihai çıktıda f\"{tutar:.2f}\" ile biçimlendirin."}'::jsonb),
  ('blk-beun-python-m3-l2-15', 'lesson-beun-python-m3-l2', 'expandable', 15, '{"title":"dataclass ile temiz kayıt modeli","text":"from dataclasses import dataclass ile @dataclass class Harcama: ad: str; tutar: Decimal tanımlamak, sözlükle yönetilen dağınık kayıtları tip güvenli ve okunaklı nesnelere dönüştürür."}'::jsonb),
  ('blk-beun-python-m3-l2-16', 'lesson-beun-python-m3-l2', 'summary', 16, '{"points":["Hesaplama, girdi ve sunum sorumluluklarını ayırın.","Para için Decimal veya kontrollü yuvarlama kullanın.","dict.get varsayılan değerle eksik anahtarları güvenle işler.","Modüler fonksiyonlar test edilebilir ve yeniden kullanılabilir."]}'::jsonb),
  ('blk-beun-python-m3-l2-17', 'lesson-beun-python-m3-l2', 'references', 17, '{"items":[{"title":"Python — Decimal Modülü","url":"https://docs.python.org/3/library/decimal.html"},{"title":"Python — dataclasses","url":"https://docs.python.org/3/library/dataclasses.html"}]}'::jsonb),
  ('blk-beun-web-m1-l1-1', 'lesson-beun-web-m1-l1', 'heading', 1, '{"level":1,"text":"Semantik HTML5 İskeleti ve Belge Hiyerarşisi"}'::jsonb),
  ('blk-beun-web-m1-l1-2', 'lesson-beun-web-m1-l1', 'paragraph', 2, '{"text":"HTML bir web sayfasının içeriğini ve anlamını tanımlar. Her bölümü sıradan div etiketleriyle sarmak yerine header, nav, main, article ve footer gibi semantik etiketler kullanmak; ekran okuyucu kullanan bireylerin sayfada hızla gezinmesini ve tarayıcıların içerik yapısını doğru yorumlamasını sağlar."}'::jsonb),
  ('blk-beun-web-m1-l1-3', 'lesson-beun-web-m1-l1', 'code', 3, '{"language":"html","filename":"index.html","code":"<!DOCTYPE html>\n<html lang=\"tr\">\n<head>\n  <meta charset=\"UTF-8\" />\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />\n  <title>Kişisel Çalışma Sayfası</title>\n</head>\n<body>\n  <header>\n    <h1>Deniz Kaya — Öğrenci Portfolyosu</h1>\n    <nav aria-label=\"Ana gezinme\">\n      <a href=\"#projeler\">Projeler</a>\n      <a href=\"#iletisim\">İletişim</a>\n    </nav>\n  </header>\n  <main>\n    <section id=\"projeler\">\n      <h2>Öne Çıkan Çalışmalar</h2>\n      <p>Semantik HTML ve temiz CSS ile hazırlanmış projeler.</p>\n    </section>\n  </main>\n  <footer>\n    <p>Zonguldak — Açık Eğitim Örneği</p>\n  </footer>\n</body>\n</html>"}'::jsonb),
  ('blk-beun-web-m1-l1-4', 'lesson-beun-web-m1-l1', 'callout', 4, '{"title":"Özet","text":"lang=\"tr\" niteliği, viewport meta etiketi, mantıklı h1-h6 başlık sırası ve semantik bölge etiketleri sağlam bir HTML5 belgesinin vazgeçilmezleridir."}'::jsonb),
  ('blk-beun-web-m1-l1-5', 'lesson-beun-web-m1-l1', 'callout', 5, '{"title":"Kaynaklar","text":"MDN HTML Öğeleri Referansı: https://developer.mozilla.org/en-US/docs/Web/HTML/Element"}'::jsonb),
  ('blk-beun-web-m1-l1-6', 'lesson-beun-web-m1-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: Semantik Yapıyı Doğrulama"}'::jsonb),
  ('blk-beun-web-m1-l1-7', 'lesson-beun-web-m1-l1', 'term', 7, '{"term":"Landmark (işaret bölgesi)","definition":"header, nav, main, aside, footer gibi, ekran okuyucuların sayfada hızla atlamasına yarayan anlamsal bölgeler."}'::jsonb),
  ('blk-beun-web-m1-l1-8', 'lesson-beun-web-m1-l1', 'term', 8, '{"term":"Belge dışanahattı (outline)","definition":"h1–h6 başlık sırasının oluşturduğu yapı. Atlanan başlık düzeyleri gezinmeyi zorlaştırır."}'::jsonb),
  ('blk-beun-web-m1-l1-9', 'lesson-beun-web-m1-l1', 'table', 9, '{"headers":["Etiket","Anlamı","Ne zaman"],"rows":[["main","Sayfanın ana içeriği","Sayfada bir kez"],["section","Temalı bölüm","Başlığı olan gruplar"],["article","Bağımsız içerik","Haber, kart, yorum"],["nav","Gezinme bağlantıları","Menüler, içindekiler"]],"caption":"Semantik etiketlerin görevleri"}'::jsonb),
  ('blk-beun-web-m1-l1-10', 'lesson-beun-web-m1-l1', 'knowledge_check', 10, '{"question":"Bir sayfadaki ana içerik hangi etiketle işaretlenmelidir?","options":[{"label":"main","correct":true},{"label":"div class=\"content\"","correct":false},{"label":"section her zaman","correct":false}],"explanation":"main, ana içeriği işaretler ve sayfada genellikle bir kez kullanılır."}'::jsonb),
  ('blk-beun-web-m1-l1-11', 'lesson-beun-web-m1-l1', 'warning', 11, '{"title":"Başlık seviyelerini atlamak ve div yığını kullanmak","text":"Görsel boyut için h4 kullanıp h2 atlamak belge dışanahattını bozar. Her bölüm mantıksal olarak bir alt seviye başlıkla başlamalı; süsleme için CSS kullanılmalı."}'::jsonb),
  ('blk-beun-web-m1-l1-12', 'lesson-beun-web-m1-l1', 'expandable', 12, '{"title":"ARIA rolüne gerek var mı?","text":"Yerel semantik etiketler (nav, main, button) zaten doğru rolü taşır. role=\"navigation\" gibi gereksiz ARIA eklemek gürültü yaratır; ARIA yalnızca yerel etiketin anlamı yetmediğinde kullanılır."}'::jsonb),
  ('blk-beun-web-m1-l1-13', 'lesson-beun-web-m1-l1', 'summary', 13, '{"points":["Semantik etiketler içeriğin anlamını ve gezinme yapısını taşır.","Ana içerik main ile, bağımsız içerik article ile işaretlenir.","Başlık hiyerarşisi atlanmadan ilerlemelidir.","Gereksiz ARIA yerine doğru yerel etiketi seçin."]}'::jsonb),
  ('blk-beun-web-m1-l1-14', 'lesson-beun-web-m1-l1', 'references', 14, '{"items":[{"title":"MDN — HTML Bölümleme ve Başlıklar","url":"https://developer.mozilla.org/en-US/docs/Web/HTML/Element/main"},{"title":"HTML Standard — Sections","url":"https://html.spec.whatwg.org/multipage/sections.html"}]}'::jsonb),
  ('blk-beun-web-m1-l2-1', 'lesson-beun-web-m1-l2', 'heading', 1, '{"level":1,"text":"Uygulama: Erişilebilir Görseller, Bağlantılar ve Formlar"}'::jsonb),
  ('blk-beun-web-m1-l2-2', 'lesson-beun-web-m1-l2', 'paragraph', 2, '{"text":"Form alanlarında yalnızca placeholder kullanmak yeterli değildir; kullanıcı yazmaya başladığında yer tutucu kaybolur ve ekran okuyucular alanın amacını net biçimde aktaramaz. Her input öğesi for ve id nitelikleriyle bir label etiketine bağlanmalıdır. Benzer şekilde her bilgilendirici img etiketi açıklayıcı bir alt niteliği taşımalıdır."}'::jsonb),
  ('blk-beun-web-m1-l2-3', 'lesson-beun-web-m1-l2', 'code', 3, '{"language":"html","filename":"iletisim-formu.html","code":"<form id=\"iletisim\">\n  <label for=\"eposta\">E-posta adresiniz</label>\n  <input id=\"eposta\" name=\"eposta\" type=\"email\" required autocomplete=\"email\" />\n\n  <label for=\"mesaj\">Mesajınız</label>\n  <textarea id=\"mesaj\" name=\"mesaj\" rows=\"4\" required></textarea>\n\n  <button type=\"submit\">Gönder</button>\n</form>"}'::jsonb),
  ('blk-beun-web-m1-l2-4', 'lesson-beun-web-m1-l2', 'practice', 4, '{"objective":"Kişisel tanıtım bölümü ve erişilebilir iletişim formu içeren tek dosyalık bir HTML5 sayfası hazırlamak.","requirements":["Sayfada tam bir adet h1 ve en az iki alt bölüm (h2) kullanın.","En az bir görsele açıklayıcı alt metni ekleyin.","Formdaki her alan için eşleşen label[for] ve input[id] tanımlayın."],"deliverables":["Tarayıcıda yerel olarak açılıp klavye (Tab tuşu) ile gezilebilen profil.html dosyası"]}'::jsonb),
  ('blk-beun-web-m1-l2-5', 'lesson-beun-web-m1-l2', 'callout', 5, '{"title":"Özet","text":"Doğru label-input eşleştirmesi, anlamlı alt metinleri ve yerel HTML5 doğrulama nitelikleri (required, type=\"email\") hem kullanılabilirliği hem erişilebilirliği yükseltir."}'::jsonb),
  ('blk-beun-web-m1-l2-6', 'lesson-beun-web-m1-l2', 'callout', 6, '{"title":"Kaynaklar","text":"MDN Erişilebilir Formlar: https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Forms"}'::jsonb),
  ('blk-beun-web-m1-l2-7', 'lesson-beun-web-m1-l2', 'youtube', 7, '{"videoId":"pQN-pnXPaVg","title":"HTML Full Course - Build a Website Tutorial"}'::jsonb),
  ('blk-beun-web-m1-l2-8', 'lesson-beun-web-m1-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Erişilebilir Görsel ve Form Kalıpları"}'::jsonb),
  ('blk-beun-web-m1-l2-9', 'lesson-beun-web-m1-l2', 'term', 9, '{"term":"alt metni","definition":"Görselin anlamını metne çeviren alternatif açıklama. Ekran okuyucular ve görsel yüklenemediğinde devreye girer."}'::jsonb),
  ('blk-beun-web-m1-l2-10', 'lesson-beun-web-m1-l2', 'term', 10, '{"term":"label ilişkilendirmesi","definition":"label for=\"id\" ile input id eşleşmesi; tıklama ve ekran okuyucu okumasını doğru hedefe bağlar."}'::jsonb),
  ('blk-beun-web-m1-l2-11', 'lesson-beun-web-m1-l2', 'table', 11, '{"headers":["Görsel türü","alt metni","Örnek"],"rows":[["Bilgi taşıyan","İçeriği anlatan kısa metin","alt=\"Kurum binasının giriş kapısı\""],["Süsleme","Boş bırakılır","alt=\"\""],["Buton/ikon","Eylemi anlatır","alt=\"Aramayı başlat\""]],"caption":"Görsel türüne göre alt metni"}'::jsonb),
  ('blk-beun-web-m1-l2-12', 'lesson-beun-web-m1-l2', 'knowledge_check', 12, '{"question":"Yalnızca süsleme amaçlı bir görsel için alt metni nasıl olmalıdır?","options":[{"label":"alt=\"\" olarak boş bırakılmalı","correct":true},{"label":"alt=\"resim\" yazılmalı","correct":false},{"label":"Dosya adı yazılmalı","correct":false}],"explanation":"Süsleme görselleri ekran okuyucudan saklamak için boş alt metni kullanılır."}'::jsonb),
  ('blk-beun-web-m1-l2-13', 'lesson-beun-web-m1-l2', 'warning', 13, '{"title":"“Buraya tıkla” bağlantı metni","text":"Bağlantı metni tek başına anlamlı olmalı. “İletişim formunu aç” gibi açıklayıcı metin kullanın; “buraya tıkla” ekran okuyucuda bağlamdan kopar."}'::jsonb),
  ('blk-beun-web-m1-l2-14', 'lesson-beun-web-m1-l2', 'expandable', 14, '{"title":"aria-describedby ile ek açıklama","text":"Hata mesajını input ile aria-describedby=\"hata-eposta\" üzerinden bağlamak, ekran okuyucunun alan odaklandığında hatayı okumasını sağlar. Görsel ipucu tek başına yeterli değildir."}'::jsonb),
  ('blk-beun-web-m1-l2-15', 'lesson-beun-web-m1-l2', 'summary', 15, '{"points":["Her görselin rolüne uygun alt metni olmalı; süsleme için alt=\"\" kullanılır.","Form alanları label ile ilişkilendirilmelidir.","Bağlantı metni tek başına anlamlı olmalıdır.","Hata mesajları aria-describedby ile alana bağlanır."]}'::jsonb),
  ('blk-beun-web-m1-l2-16', 'lesson-beun-web-m1-l2', 'references', 16, '{"items":[{"title":"MDN — img ve alt","url":"https://developer.mozilla.org/en-US/docs/Web/HTML/Element/img"},{"title":"MDN — label","url":"https://developer.mozilla.org/en-US/docs/Web/HTML/Element/label"}]}'::jsonb),
  ('blk-beun-web-m2-l1-1', 'lesson-beun-web-m2-l1', 'heading', 1, '{"level":1,"text":"CSS Kutu Modeli, Flexbox ve Responsive Kırılımlar"}'::jsonb),
  ('blk-beun-web-m2-l1-2', 'lesson-beun-web-m2-l1', 'paragraph', 2, '{"text":"Tarayıcıdaki her öğe içten dışa Content (içerik), Padding (iç boşluk), Border (kenarlık) ve Margin (dış boşluk) katmanlarından oluşan bir kutudur. box-sizing: border-box tanımlandığında padding ve border değerleri öğenin genişliğine dahil edilir; böylece kartlar ve ızgaralar taşma yapmadan hizalanır."}'::jsonb),
  ('blk-beun-web-m2-l1-3', 'lesson-beun-web-m2-l1', 'code', 3, '{"language":"css","filename":"stil.css","code":"* { box-sizing: border-box; }\n\n.kart-listesi {\n  display: grid;\n  grid-template-columns: 1fr;\n  gap: 1rem;\n}\n\n@media (min-width: 768px) {\n  .kart-listesi {\n    grid-template-columns: repeat(2, 1fr);\n  }\n}"}'::jsonb),
  ('blk-beun-web-m2-l1-4', 'lesson-beun-web-m2-l1', 'callout', 4, '{"title":"Özet","text":"Mobil öncelikli CSS yaklaşımında varsayılan tek sütun düzeni yazılır, geniş ekranlar için @media (min-width: ...) ile sütun sayısı artırılır."}'::jsonb),
  ('blk-beun-web-m2-l1-5', 'lesson-beun-web-m2-l1', 'callout', 5, '{"title":"Kaynaklar","text":"MDN CSS Kutu Modeli: https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Styling_basics/Box_model"}'::jsonb),
  ('blk-beun-web-m2-l1-6', 'lesson-beun-web-m2-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: Box Model ve Akışkan Yerleşim"}'::jsonb),
  ('blk-beun-web-m2-l1-7', 'lesson-beun-web-m2-l1', 'term', 7, '{"term":"box-sizing: border-box","definition":"Genişlik ve yüksekliğe padding ve border’ı dahil eder; boyut hesaplarını öngörülebilir kılar."}'::jsonb),
  ('blk-beun-web-m2-l1-8', 'lesson-beun-web-m2-l1', 'term', 8, '{"term":"Flex konteyner","definition":"display:flex verilen öğe; alt öğeleri tek eksende hizalar ve boşlukları paylaştırır."}'::jsonb),
  ('blk-beun-web-m2-l1-9', 'lesson-beun-web-m2-l1', 'table', 9, '{"headers":["Özellik","Etkisi","Not"],"rows":[["box-sizing: border-box","padding border içeride","Genelde önerilen varsayılan"],["gap","Alt öğeler arası boşluk","margin hilesinden temiz"],["flex-wrap: wrap","Sığmayanları alta alır","Kart ızgaralarında kullanışlı"]],"caption":"Flexbox’ta sık kullanılan ayarlar"}'::jsonb),
  ('blk-beun-web-m2-l1-10', 'lesson-beun-web-m2-l1', 'knowledge_check', 10, '{"question":"box-sizing: border-box etkinleştirildiğinde width: 300px nasıl yorumlanır?","options":[{"label":"Padding ve border genişliğe dahil edilir","correct":true},{"label":"Padding ve border genişliğe eklenir","correct":false},{"label":"Width yok sayılır","correct":false}],"explanation":"border-box, content + padding + border toplamını verilen genişliğe sığdırır."}'::jsonb),
  ('blk-beun-web-m2-l1-11', 'lesson-beun-web-m2-l1', 'warning', 11, '{"title":"min-width: 100% ile padding birleşimi","text":"min-width:100% ve yatay padding birlikte kullanıldığında öğe kapsayıcıdan taşar. box-sizing: border-box veya width:100% + padding yerine iç boşluğu kapsayıcıya taşıyın."}'::jsonb),
  ('blk-beun-web-m2-l1-12', 'lesson-beun-web-m2-l1', 'expandable', 12, '{"title":"Mobile-first kırılım yaklaşımı","text":"Önce tek kolon düzen yazın, sonra @media (min-width: 640px) ile çok kolona geçin. Bu yaklaşım küçük ekranda gereksiz ezme kurallarını azaltır ve içerik öncelikli düşünmeyi zorunlu kılar."}'::jsonb),
  ('blk-beun-web-m2-l1-13', 'lesson-beun-web-m2-l1', 'summary', 13, '{"points":["box-sizing: border-box boyut hesaplarını basitleştirir.","Flexbox tek eksende hizalama ve boşluk dağıtımı sağlar.","gap, margin hilelerine temiz bir alternatiftir.","Mobile-first yazıp min-width sorgularıyla büyütün."]}'::jsonb),
  ('blk-beun-web-m2-l1-14', 'lesson-beun-web-m2-l1', 'references', 14, '{"items":[{"title":"MDN — CSS Box Model","url":"https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_box_model"},{"title":"MDN — Flexbox Temelleri","url":"https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_flexible_box_layout/Basic_concepts_of_flexbox"}]}'::jsonb),
  ('blk-beun-web-m2-l2-1', 'lesson-beun-web-m2-l2', 'heading', 1, '{"level":1,"text":"Uygulama: Kontrast, Klavye Odağı ve Hareket Tercihi"}'::jsonb),
  ('blk-beun-web-m2-l2-2', 'lesson-beun-web-m2-l2', 'paragraph', 2, '{"text":"Erişilebilir bir CSS tasarımında normal boyutlu metinlerin arka planla en az 4.5:1 kontrast oranına sahip olması gerekir. Klavye kullanıcılarının hangi düğmede olduğunu görebilmesi için outline: none ile odak göstergesi asla körü körüne silinmemeli, bunun yerine belirgin bir :focus-visible stili tanımlanmalıdır."}'::jsonb),
  ('blk-beun-web-m2-l2-3', 'lesson-beun-web-m2-l2', 'code', 3, '{"language":"css","filename":"erisilebilirlik.css","code":":root {\n  --metin: #0F172A;\n  --zemin: #FFFFFF;\n  --vurgu: #0032A0;\n}\n\nbutton:focus-visible,\na:focus-visible {\n  outline: 3px solid var(--vurgu);\n  outline-offset: 2px;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  * {\n    transition-duration: 0.01ms !important;\n    animation-duration: 0.01ms !important;\n  }\n}"}'::jsonb),
  ('blk-beun-web-m2-l2-4', 'lesson-beun-web-m2-l2', 'practice', 4, '{"objective":"Önceki modülde hazırlanan HTML5 sayfasına mobil uyumlu ve erişilebilir bir stil dosyası bağlamak.","requirements":["CSS değişkenleriyle yüksek kontrastlı açık tema renkleri tanımlayın.","768px kırılımında proje kartlarını iki sütuna geçiren bir grid kuralı ekleyin.","Bağlantı ve düğmeler için görünür :focus-visible çerçevesi yazın."],"deliverables":["Dar (390px) ve geniş (1024px) ekranlarda taşma yapmayan stil.css dosyası"]}'::jsonb),
  ('blk-beun-web-m2-l2-5', 'lesson-beun-web-m2-l2', 'callout', 5, '{"title":"Özet","text":"Yüksek kontrast, görünür :focus-visible odağı ve prefers-reduced-motion kuralı herkes için rahat kullanılan web arayüzleri oluşturur."}'::jsonb),
  ('blk-beun-web-m2-l2-6', 'lesson-beun-web-m2-l2', 'callout', 6, '{"title":"Kaynaklar","text":"W3C WCAG 2.1 Kontrast Rehberi: https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html"}'::jsonb),
  ('blk-beun-web-m2-l2-7', 'lesson-beun-web-m2-l2', 'youtube', 7, '{"videoId":"xuFkgC8K-zQ","title":"CSS Kutu Modeli (Bilgisayar Programlama)"}'::jsonb),
  ('blk-beun-web-m2-l2-8', 'lesson-beun-web-m2-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Kontrast ve Klavye Erişimi"}'::jsonb),
  ('blk-beun-web-m2-l2-9', 'lesson-beun-web-m2-l2', 'term', 9, '{"term":"WCAG AA","definition":"Erişilebilirlik yönergelerinin orta düzeyi; normal metin için 4.5:1, büyük metin için 3:1 kontrast ister."}'::jsonb),
  ('blk-beun-web-m2-l2-10', 'lesson-beun-web-m2-l2', 'term', 10, '{"term":":focus-visible","definition":"Klavye ile odaklanma durumunu fare tıklamasından ayıran sözde sınıf; odak halkasını yalnızca gerektiğinde gösterir."}'::jsonb),
  ('blk-beun-web-m2-l2-11', 'lesson-beun-web-m2-l2', 'table', 11, '{"headers":["İçerik","AA kontrast","Not"],"rows":[["Normal metin","4.5:1","14pt altı"],["Büyük metin","3:1","18pt veya 14pt kalın"],["Arayüz bileşeni","3:1","Kenarlık, ikon"]],"caption":"WCAG AA kontrast eşikleri"}'::jsonb),
  ('blk-beun-web-m2-l2-12', 'lesson-beun-web-m2-l2', 'knowledge_check', 12, '{"question":"WCAG AA’ya göre normal gövde metni için gereken en düşük kontrast oranı nedir?","options":[{"label":"4.5:1","correct":true},{"label":"2:1","correct":false},{"label":"7:1","correct":false}],"explanation":"Normal metin için 4.5:1, büyük metin için 3:1 gerekir."}'::jsonb),
  ('blk-beun-web-m2-l2-13', 'lesson-beun-web-m2-l2', 'warning', 13, '{"title":"outline: none ile odak halkasını tamamen kaldırmak","text":"Klavye kullanıcısı hangi öğede olduğunu kaybeder. :focus-visible ile görünür ama estetik bir halka bırakın; hiç kaldırmayın."}'::jsonb),
  ('blk-beun-web-m2-l2-14', 'lesson-beun-web-m2-l2', 'expandable', 14, '{"title":"prefers-reduced-motion desteği","text":"@media (prefers-reduced-motion: reduce) { * { animation-duration: .01ms !important; transition-duration: .01ms !important; } } hareket hassasiyeti olan kullanıcılar için animasyonları sadeleştirir."}'::jsonb),
  ('blk-beun-web-m2-l2-15', 'lesson-beun-web-m2-l2', 'summary', 15, '{"points":["AA normal metin için 4.5:1, büyük metin için 3:1 ister.","Odak halkasını kaldırmak yerine :focus-visible ile şekillendirin.","prefers-reduced-motion hareket hassasiyetini destekler.","Kontrastı tasarım aşamasında ölçün, sonradan düzeltmeyin."]}'::jsonb),
  ('blk-beun-web-m2-l2-16', 'lesson-beun-web-m2-l2', 'references', 16, '{"items":[{"title":"W3C — WCAG Minimum Kontrast","url":"https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html"},{"title":"MDN — :focus-visible","url":"https://developer.mozilla.org/en-US/docs/Web/CSS/:focus-visible"}]}'::jsonb),
  ('blk-beun-web-m3-l1-1', 'lesson-beun-web-m3-l1', 'heading', 1, '{"level":1,"text":"DOM Seçimi, Olay Dinleyicileri ve Güvenli Metin Güncelleme"}'::jsonb),
  ('blk-beun-web-m3-l1-2', 'lesson-beun-web-m3-l1', 'paragraph', 2, '{"text":"Belge Nesne Modeli (DOM), tarayıcının HTML belgesini JavaScript ile erişilebilen bir ağaç olarak temsil etmesidir. Kullanıcı girdisini ekrana yazarken innerHTML yerine textContent kullanmak, kötü amaçlı HTML/betik enjeksiyonu (XSS) riskini önleyen en temel güvenlik alışkanlığıdır."}'::jsonb),
  ('blk-beun-web-m3-l1-3', 'lesson-beun-web-m3-l1', 'code', 3, '{"language":"javascript","filename":"etkilesim.js","code":"function kategoriFiltrele(kartlar, secilenKategori) {\n  return kartlar.filter((kart) => {\n    return secilenKategori === ''tumu'' || kart.kategori === secilenKategori;\n  });\n}\n\nconst ornekKartlar = [\n  { baslik: ''Not Uygulaması'', kategori: ''web'' },\n  { baslik: ''Bütçe Hesaplayıcı'', kategori: ''python'' }\n];\n\nconst sonuc = kategoriFiltrele(ornekKartlar, ''web'');\nconsole.log(''Filtrelenen proje sayısı:'', sonuc.length);"}'::jsonb),
  ('blk-beun-web-m3-l1-4', 'lesson-beun-web-m3-l1', 'callout', 4, '{"title":"Özet","text":"addEventListener HTML ile JavaScript''i temiz biçimde ayırır; kullanıcı girdisini DOM''a yazarken her zaman textContent tercih edilmelidir."}'::jsonb),
  ('blk-beun-web-m3-l1-5', 'lesson-beun-web-m3-l1', 'callout', 5, '{"title":"Kaynaklar","text":"MDN DOM''a Giriş: https://developer.mozilla.org/en-US/docs/Web/API/Document_Object_Model/Introduction"}'::jsonb),
  ('blk-beun-web-m3-l1-6', 'lesson-beun-web-m3-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: Güvenli DOM Güncelleme"}'::jsonb),
  ('blk-beun-web-m3-l1-7', 'lesson-beun-web-m3-l1', 'term', 7, '{"term":"DOM","definition":"Tarayıcının sayfayı temsil ettiği ağaç model. JavaScript bu ağacı okuyup günceller."}'::jsonb),
  ('blk-beun-web-m3-l1-8', 'lesson-beun-web-m3-l1', 'term', 8, '{"term":"XSS","definition":"Kullanıcı girdisinin güvenilmeyen HTML olarak sayfaya enjekte edilmesiyle çalışan siteler arası betik çalıştırma açığı."}'::jsonb),
  ('blk-beun-web-m3-l1-9', 'lesson-beun-web-m3-l1', 'table', 9, '{"headers":["Yöntem","Davranış","Güvenlik"],"rows":[["textContent","Düz metin yazar","Güvenli (HTML yorumlanmaz)"],["innerHTML","HTML ayrıştırır","Girdi güvenilmezse XSS riski"],["createElement + append","Düğüm oluşturur","Güvenli, açık yapı"]],"caption":"Metin güncelleme yöntemlerinin karşılaştırması"}'::jsonb),
  ('blk-beun-web-m3-l1-10', 'lesson-beun-web-m3-l1', 'knowledge_check', 10, '{"question":"Kullanıcıdan gelen bir metni sayfaya yazarken hangisi XSS riskini önler?","options":[{"label":"textContent kullanmak","correct":true},{"label":"innerHTML ile doğrudan yazmak","correct":false},{"label":"eval() ile çalıştırmak","correct":false}],"explanation":"textContent metni HTML olarak ayrıştırmaz; bu yüzden betik çalışmaz."}'::jsonb),
  ('blk-beun-web-m3-l1-11', 'lesson-beun-web-m3-l1', 'predict', 11, '{"code":"const kutu = document.querySelector(\"#kutu\");\nkutu.textContent = \"<b>Kalın</b>\";\nconsole.log(kutu.textContent);","language":"javascript","expectedOutput":"<b>Kalın</b>","explanation":"textContent etiketi yorumlamaz; metin olduğu gibi saklanır."}'::jsonb),
  ('blk-beun-web-m3-l1-12', 'lesson-beun-web-m3-l1', 'warning', 12, '{"title":"Kullanıcı girdisini innerHTML’e vermek","text":"Arama kutusu veya yorum alanından gelen değeri innerHTML’e yazmak, <img onerror=...> gibi yüklerle kod çalıştırılmasına yol açar. Metin için textContent, yapı için createElement kullanın."}'::jsonb),
  ('blk-beun-web-m3-l1-13', 'lesson-beun-web-m3-l1', 'expandable', 13, '{"title":"Olay delegasyonu","text":"Liste öğelerine tek tek dinleyici eklemek yerine üst kapsayıcıya bir dinleyici ekleyip event.target üzerinden hedefi bulmak, dinamik listelerde performans ve bellek tasarrufu sağlar."}'::jsonb),
  ('blk-beun-web-m3-l1-14', 'lesson-beun-web-m3-l1', 'summary', 14, '{"points":["DOM, sayfanın JavaScript tarafından güncellenen ağaç modelidir.","textContent güvenli metin, innerHTML riskli HTML yazımıdır.","addEventListener ile olayları dinleyin; satır içi onclick’ten kaçının.","Olay delegasyonu dinamik listelerde verimlidir."]}'::jsonb),
  ('blk-beun-web-m3-l1-15', 'lesson-beun-web-m3-l1', 'references', 15, '{"items":[{"title":"MDN — Node.textContent","url":"https://developer.mozilla.org/en-US/docs/Web/API/Node/textContent"},{"title":"MDN — addEventListener","url":"https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener"}]}'::jsonb),
  ('blk-beun-web-m3-l2-1', 'lesson-beun-web-m3-l2', 'heading', 1, '{"level":1,"text":"Final Uygulaması: Responsive Kişisel Sayfa"}'::jsonb),
  ('blk-beun-web-m3-l2-2', 'lesson-beun-web-m3-l2', 'paragraph', 2, '{"text":"Final projenizde ilk iki modülde oluşturduğunuz semantik kişisel sayfaya gerçek kullanıcı etkileşimi ekliyoruz: form gönderildiğinde sayfanın yenilenmesini event.preventDefault() ile durdurup girdileri kontrol edecek ve durum mesajını erişilebilir bir aria-live alanına textContent ile yazacaksınız."}'::jsonb),
  ('blk-beun-web-m3-l2-3', 'lesson-beun-web-m3-l2', 'code', 3, '{"language":"javascript","filename":"form-dogrula.js","code":"function formGirdisiniDogrula(eposta, mesaj) {\n  const temizEposta = eposta.trim();\n  const temizMesaj = mesaj.trim();\n  if (!temizEposta.includes(''@'')) {\n    return { gecerli: false, uyari: ''Lütfen geçerli bir e-posta adresi girin.'' };\n  }\n  if (temizMesaj.length < 10) {\n    return { gecerli: false, uyari: ''Mesajınız en az 10 karakter olmalıdır.'' };\n  }\n  return { gecerli: true, uyari: ''Mesajınız doğrulandı.'' };\n}\n\nconsole.log(formGirdisiniDogrula(''ogrenci@ornek.edu.tr'', ''Merhaba, projeleriniz hakkında bilgi almak istiyorum.''));"}'::jsonb),
  ('blk-beun-web-m3-l2-4', 'lesson-beun-web-m3-l2', 'practice', 4, '{"objective":"Mobil ve masaüstünde düzgün çalışan, form doğrulamalı responsive kişisel web sayfası oluşturmak.","requirements":["HTML5 semantik bölümlerini (<header>, <main>, <section>, <footer>) eksiksiz kurun.","CSS Grid ile mobil tek sütun, geniş ekranda çok sütunlu proje kartları tasarlayın.","Form gönderiminde event.preventDefault() kullanın ve sonucu textContent ile gösterin."],"deliverables":["Yerel tarayıcıda çalışan index.html, stil.css ve app.js dosyaları"]}'::jsonb),
  ('blk-beun-web-m3-l2-5', 'lesson-beun-web-m3-l2', 'callout', 5, '{"title":"Özet","text":"Semantik HTML, erişilebilir CSS ve güvenli JavaScript DOM etkileşimi bir araya geldiğinde her cihazda sorunsuz çalışan modern web sayfaları elde edilir."}'::jsonb),
  ('blk-beun-web-m3-l2-6', 'lesson-beun-web-m3-l2', 'callout', 6, '{"title":"Kaynaklar","text":"MDN EventTarget.addEventListener(): https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener"}'::jsonb),
  ('blk-beun-web-m3-l2-7', 'lesson-beun-web-m3-l2', 'youtube', 7, '{"videoId":"5fb2aPlgoys","title":"JavaScript DOM Manipulation – Full Course for Beginners"}'::jsonb),
  ('blk-beun-web-m3-l2-8', 'lesson-beun-web-m3-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Katmanları Ayırarak Sayfa Kurmak"}'::jsonb),
  ('blk-beun-web-m3-l2-9', 'lesson-beun-web-m3-l2', 'term', 9, '{"term":"Aşamalı geliştirme (progressive enhancement)","definition":"Temel içerik ve işlevin JavaScript olmadan da çalışması; gelişmiş etkileşimin katman olarak eklenmesi."}'::jsonb),
  ('blk-beun-web-m3-l2-10', 'lesson-beun-web-m3-l2', 'term', 10, '{"term":"Semantik form","definition":"label, input ve button’un yerel davranışlarıyla çalışan, JavaScript yalnızca iyileştirme yapan form."}'::jsonb),
  ('blk-beun-web-m3-l2-11', 'lesson-beun-web-m3-l2', 'table', 11, '{"headers":["Katman","Sorumluluk","Araç"],"rows":[["Yapı","İçerik ve anlam","HTML"],["Sunum","Düzen ve görünüm","CSS"],["Davranış","Etkileşim ve doğrulama","JavaScript"]],"caption":"HTML, CSS ve JavaScript sorumlulukları"}'::jsonb),
  ('blk-beun-web-m3-l2-12', 'lesson-beun-web-m3-l2', 'knowledge_check', 12, '{"question":"Bir formdaki zorunlu alanı JavaScript olmadan da işaretlemenin doğru yolu hangisidir?","options":[{"label":"input required özniteliği","correct":true},{"label":"Yalnızca kırmızı kenarlık","correct":false},{"label":"Gizli bir div içine uyarı yazmak","correct":false}],"explanation":"required yerel HTML doğrulaması sağlar; JavaScript yalnızca deneyimi iyileştirir."}'::jsonb),
  ('blk-beun-web-m3-l2-13', 'lesson-beun-web-m3-l2', 'warning', 13, '{"title":"Satır içi onclick ve stil karışımı","text":"HTML içine onclick=\"...\" ve style=\"...\" gömmek bakımı zorlaştırır ve CSP’yi zayıflatır. Davranışı addEventListener ile, görünümü CSS sınıflarıyla ayırın."}'::jsonb),
  ('blk-beun-web-m3-l2-14', 'lesson-beun-web-m3-l2', 'expandable', 14, '{"title":"Gerçek dünya kontrol listesi","text":"Klavye ile tüm etkileşimleri deneyin, 320px genişlikte yatay kaydırma olmadığını doğrulayın, görsellerin alt metnini kontrol edin ve formu JavaScript kapalıyken gönderin."}'::jsonb),
  ('blk-beun-web-m3-l2-15', 'lesson-beun-web-m3-l2', 'summary', 15, '{"points":["HTML yapı, CSS sunum, JavaScript davranış katmanıdır.","Temel işlev JavaScript olmadan da çalışmalıdır.","Yerel doğrulama (required) ile başlayın.","Satır içi olay ve stil kullanımından kaçının."]}'::jsonb),
  ('blk-beun-web-m3-l2-16', 'lesson-beun-web-m3-l2', 'references', 16, '{"items":[{"title":"MDN — Form Doğrulama","url":"https://developer.mozilla.org/en-US/docs/Learn/Forms/Form_validation"},{"title":"MDN — Progressive Enhancement","url":"https://developer.mozilla.org/en-US/docs/Glossary/Progressive_Enhancement"}]}'::jsonb),
  ('blk-beun-sql-m1-l1-1', 'lesson-beun-sql-m1-l1', 'heading', 1, '{"level":1,"text":"İlişkisel Tablolar, Birincil ve Yabancı Anahtarlar"}'::jsonb),
  ('blk-beun-sql-m1-l1-2', 'lesson-beun-sql-m1-l1', 'paragraph', 2, '{"text":"İlişkisel veritabanları veriyi tekrar etmeden düzenli tablolarda saklar. Her tablodaki satırı benzersiz kılan sütuna Birincil Anahtar (Primary Key — PK) denir; boş (NULL) olamaz ve tekrar edemez. Bir tablonun başka bir tablonun birincil anahtarına referans veren sütunu ise Yabancı Anahtar (Foreign Key — FK) olarak tanımlanır ve geçersiz referansların (yetim kayıtların) oluşmasını engeller."}'::jsonb),
  ('blk-beun-sql-m1-l1-3', 'lesson-beun-sql-m1-l1', 'code', 3, '{"language":"sql","filename":"kutuphane_sema.sql","code":"CREATE TABLE kitaplar (\n  kitap_id INTEGER PRIMARY KEY,\n  baslik TEXT NOT NULL,\n  yazar TEXT NOT NULL,\n  yayin_yili INTEGER CHECK (yayin_yili >= 1450)\n);\n\nCREATE TABLE uyeler (\n  uye_id INTEGER PRIMARY KEY,\n  ad_soyad TEXT NOT NULL,\n  eposta TEXT NOT NULL UNIQUE\n);\n\nCREATE TABLE odunc_islemleri (\n  islem_id INTEGER PRIMARY KEY,\n  kitap_id INTEGER NOT NULL REFERENCES kitaplar(kitap_id),\n  uye_id INTEGER NOT NULL REFERENCES uyeler(uye_id),\n  odunc_tarihi DATE NOT NULL\n);"}'::jsonb),
  ('blk-beun-sql-m1-l1-4', 'lesson-beun-sql-m1-l1', 'callout', 4, '{"title":"Özet","text":"PRIMARY KEY satır benzersizliğini, FOREIGN KEY tablolar arası referans bütünlüğünü, NOT NULL ve CHECK kısıtları ise veri kalitesini veritabanı düzeyinde güvence altına alır."}'::jsonb),
  ('blk-beun-sql-m1-l1-5', 'lesson-beun-sql-m1-l1', 'callout', 5, '{"title":"Kaynaklar","text":"PostgreSQL Kısıtlar Dokümantasyonu: https://www.postgresql.org/docs/current/ddl-constraints.html"}'::jsonb),
  ('blk-beun-sql-m1-l1-6', 'lesson-beun-sql-m1-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: Anahtar ve Kısıt Mantığı"}'::jsonb),
  ('blk-beun-sql-m1-l1-7', 'lesson-beun-sql-m1-l1', 'term', 7, '{"term":"Birincil anahtar (PRIMARY KEY)","definition":"Tablodaki her satırı benzersiz tanımlayan sütun veya sütun grubu; NULL olamaz ve tekrar edemez."}'::jsonb),
  ('blk-beun-sql-m1-l1-8', 'lesson-beun-sql-m1-l1', 'term', 8, '{"term":"Yabancı anahtar (FOREIGN KEY)","definition":"Bir sütunun başka tablodaki birincil anahtara başvurmasını zorunlu kılan kısıt; ilişkisel bütünlüğü korur."}'::jsonb),
  ('blk-beun-sql-m1-l1-9', 'lesson-beun-sql-m1-l1', 'table', 9, '{"headers":["Kısıt","Ne garanti eder","Örnek"],"rows":[["PRIMARY KEY","Benzersiz ve NULL olmayan kimlik","ogrenci(id)"],["FOREIGN KEY","Başvurulan kaydın varlığı","ogrenci(bolum_id) → bolum(id)"],["NOT NULL","Boş bırakılamaz","ogrenci(ad)"]],"caption":"Temel bütünlük kısıtları"}'::jsonb),
  ('blk-beun-sql-m1-l1-10', 'lesson-beun-sql-m1-l1', 'knowledge_check', 10, '{"question":"Bir FOREIGN KEY kısıtının temel amacı nedir?","options":[{"label":"Başvurulan satırın var olmasını ve ilişkinin tutarlı kalmasını sağlamak","correct":true},{"label":"Sorguları hızlandırmak için otomatik indeks oluşturmak","correct":false},{"label":"Sütundaki değerleri şifrelemek","correct":false}],"explanation":"Yabancı anahtar, ilişkili kaydın varlığını zorunlu kılarak yetim satırları engeller."}'::jsonb),
  ('blk-beun-sql-m1-l1-11', 'lesson-beun-sql-m1-l1', 'predict', 11, '{"code":"CREATE TABLE bolum (id INTEGER PRIMARY KEY, ad TEXT NOT NULL);\nINSERT INTO bolum (ad) VALUES (''Yazılım'');\nSELECT COUNT(*) FROM bolum;","language":"sql","expectedOutput":"1","explanation":"Tek satır eklendi; COUNT(*) 1 döndürür."}'::jsonb),
  ('blk-beun-sql-m1-l1-12', 'lesson-beun-sql-m1-l1', 'warning', 12, '{"title":"Yabancı anahtarı tanımlayıp zorlamamak","text":"Bazı veritabanlarında (ör. SQLite) yabancı anahtar zorlaması bağlantı başına etkinleştirilmelidir: PRAGMA foreign_keys = ON;. Aksi halde geçersiz bolum_id kabul edilir."}'::jsonb),
  ('blk-beun-sql-m1-l1-13', 'lesson-beun-sql-m1-l1', 'expandable', 13, '{"title":"Bileşik ve vekil anahtar","text":"İki sütunun birlikte PRIMARY KEY (ogrenci_id, ders_id) olması bileşik anahtardır; ilişki tablolarında doğaldır. Tek sütunluk yapay kimlik (id) vekil anahtar olarak okunabilirlik ve indeksleme kolaylığı sağlar."}'::jsonb),
  ('blk-beun-sql-m1-l1-14', 'lesson-beun-sql-m1-l1', 'summary', 14, '{"points":["PRIMARY KEY satırı benzersiz ve NULL’suz tanımlar.","FOREIGN KEY ilişkili kaydın varlığını zorunlu kılar.","SQLite’ta foreign_keys pragması açık olmalıdır.","Kısıtlar veriyi giriş anında korur."]}'::jsonb),
  ('blk-beun-sql-m1-l1-15', 'lesson-beun-sql-m1-l1', 'references', 15, '{"items":[{"title":"PostgreSQL — Kısıtlar","url":"https://www.postgresql.org/docs/current/ddl-constraints.html"},{"title":"SQLite — Foreign Key Support","url":"https://www.sqlite.org/foreignkeys.html"}]}'::jsonb),
  ('blk-beun-sql-m1-l2-1', 'lesson-beun-sql-m1-l2', 'heading', 1, '{"level":1,"text":"Uygulama: SELECT, Sıralama ve Sütun Seçimi"}'::jsonb),
  ('blk-beun-sql-m1-l2-2', 'lesson-beun-sql-m1-l2', 'paragraph', 2, '{"text":"Üretim uygulamalarında SELECT * yazmak gereksiz sütunların (hatta hassas alanların) taşınmasına neden olur. Bunun yerine yalnızca ihtiyacınız olan sütunları açıkça belirtmek, ORDER BY ile deterministik sıralama yapmak ve LIMIT ile sonuç sayısını sınırlamak performans ve güvenlik açısından standart yaklaşımdır."}'::jsonb),
  ('blk-beun-sql-m1-l2-3', 'lesson-beun-sql-m1-l2', 'code', 3, '{"language":"sql","filename":"temel_select.sql","code":"SELECT kitap_id, baslik, yazar, yayin_yili\nFROM kitaplar\nWHERE yayin_yili >= 2020\nORDER BY yayin_yili DESC, baslik ASC\nLIMIT 10;"}'::jsonb),
  ('blk-beun-sql-m1-l2-4', 'lesson-beun-sql-m1-l2', 'practice', 4, '{"objective":"Yerel SQLite veya PostgreSQL ortamında kütüphane tablolarını oluşturup örnek kitapları yayın yılına göre sıralamak.","requirements":["kitaplar tablosuna en az 4 farklı kitap ekleyin.","Yalnızca baslik ve yayin_yili sütunlarını seçerek yeniden eskiye sıralayın.","Aynı PRIMARY KEY değeriyle ikinci bir kayıt eklemeyi deneyip kısıt hatasını gözlemleyin."],"deliverables":["Çalıştırılmış DDL ve SELECT sorgu dosyası"]}'::jsonb),
  ('blk-beun-sql-m1-l2-5', 'lesson-beun-sql-m1-l2', 'callout', 5, '{"title":"Özet","text":"Açık sütun listesi, deterministik ORDER BY ve LIMIT kullanımı temiz ve öngörülebilir SQL sorgularının ilk adımıdır."}'::jsonb),
  ('blk-beun-sql-m1-l2-6', 'lesson-beun-sql-m1-l2', 'callout', 6, '{"title":"Kaynaklar","text":"PostgreSQL SELECT Kılavuzu: https://www.postgresql.org/docs/current/queries-select-lists.html"}'::jsonb),
  ('blk-beun-sql-m1-l2-7', 'lesson-beun-sql-m1-l2', 'youtube', 7, '{"videoId":"HXV3zeQKqGY","title":"SQL Tutorial - Full Database Course for Beginners"}'::jsonb),
  ('blk-beun-sql-m1-l2-8', 'lesson-beun-sql-m1-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Okunaklı ve Kararlı Sorgular"}'::jsonb),
  ('blk-beun-sql-m1-l2-9', 'lesson-beun-sql-m1-l2', 'term', 9, '{"term":"Projeksiyon","definition":"SELECT listesinde hangi sütunların döneceğini seçmek. Açık sütun listesi, şema değişimine karşı daha dayanıklıdır."}'::jsonb),
  ('blk-beun-sql-m1-l2-10', 'lesson-beun-sql-m1-l2', 'term', 10, '{"term":"Kararlı sıralama","definition":"ORDER BY belirtmeden satır sırasına güvenmemek; LIMIT ile birlikte daima ORDER BY kullanmak."}'::jsonb),
  ('blk-beun-sql-m1-l2-11', 'lesson-beun-sql-m1-l2', 'table', 11, '{"headers":["Cümle","Görev","Çalışma sırası"],"rows":[["SELECT","Sütun seçimi","3"],["WHERE","Satır filtresi","2"],["ORDER BY","Sıralama","4"],["LIMIT","Satır sayısı","5"]],"caption":"Sorgu cümlelerinin mantıksal sırası"}'::jsonb),
  ('blk-beun-sql-m1-l2-12', 'lesson-beun-sql-m1-l2', 'knowledge_check', 12, '{"question":"LIMIT 10 kullanırken neden ORDER BY eklemek önerilir?","options":[{"label":"Aksi halde hangi 10 satırın döneceği garanti değildir","correct":true},{"label":"LIMIT yalnızca ORDER BY ile sözdizimsel olarak geçerlidir","correct":false},{"label":"ORDER BY olmadan LIMIT çalışmaz","correct":false}],"explanation":"Sıralama belirtilmezse veritabanı herhangi bir sırayla satır döndürebilir."}'::jsonb),
  ('blk-beun-sql-m1-l2-13', 'lesson-beun-sql-m1-l2', 'predict', 13, '{"code":"SELECT ad FROM ogrenci\nWHERE puan >= 70\nORDER BY puan DESC\nLIMIT 2;","language":"sql","expectedOutput":"Puanı en yüksek iki öğrencinin adları, yüksekten alta","explanation":"WHERE 70 ve üzerini seçer, ORDER BY DESC azalan sıralar, LIMIT 2 ilk iki satırı verir."}'::jsonb),
  ('blk-beun-sql-m1-l2-14', 'lesson-beun-sql-m1-l2', 'warning', 14, '{"title":"SELECT * kullanmak","text":"Üretimde SELECT * gereksiz sütunları taşır ve şema değişince uygulamayı bozabilir. İhtiyaç duyduğunuz sütunları açıkça listeleyin."}'::jsonb),
  ('blk-beun-sql-m1-l2-15', 'lesson-beun-sql-m1-l2', 'expandable', 15, '{"title":"NULL değerlerin sıralanması","text":"PostgreSQL varsayılan olarak NULL’ları büyük sayar (DESC’te başa gelir); SQLite farklı davranır. Taşınabilirlik için ORDER BY puan DESC NULLS LAST gibi açık davranış belirtin."}'::jsonb),
  ('blk-beun-sql-m1-l2-16', 'lesson-beun-sql-m1-l2', 'summary', 16, '{"points":["Açık sütun listesi şema değişimine dayanıklıdır.","LIMIT ile birlikte mutlaka ORDER BY kullanın.","WHERE gruplamadan önce, ORDER BY en sona yakın çalışır.","NULL sıralaması veritabanına göre değişebilir."]}'::jsonb),
  ('blk-beun-sql-m1-l2-17', 'lesson-beun-sql-m1-l2', 'references', 17, '{"items":[{"title":"PostgreSQL — SELECT","url":"https://www.postgresql.org/docs/current/sql-select.html"},{"title":"SQLite — SELECT","url":"https://www.sqlite.org/lang_select.html"}]}'::jsonb),
  ('blk-beun-sql-m2-l1-1', 'lesson-beun-sql-m2-l1', 'heading', 1, '{"level":1,"text":"INNER JOIN ve LEFT JOIN ile Tabloları Birleştirme"}'::jsonb),
  ('blk-beun-sql-m2-l1-2', 'lesson-beun-sql-m2-l1', 'paragraph', 2, '{"text":"İlişkisel veritabanlarında anlamlı raporlar üretmek için tabloları ortak anahtarlar üzerinden birleştiririz. INNER JOIN yalnızca her iki tabloda da eşleşmesi olan satırları döndürür. LEFT JOIN ise sol tablodaki tüm satırları korur; sağ tabloda eşleşme yoksa o sütunları NULL olarak getirir. Bu özellik ''hiç ödünç alınmamış kitaplar'' gibi soruları yanıtlamak için idealdir."}'::jsonb),
  ('blk-beun-sql-m2-l1-3', 'lesson-beun-sql-m2-l1', 'code', 3, '{"language":"sql","filename":"join_ornekleri.sql","code":"SELECT k.baslik, u.ad_soyad, o.odunc_tarihi\nFROM odunc_islemleri o\nINNER JOIN kitaplar k ON k.kitap_id = o.kitap_id\nINNER JOIN uyeler u ON u.uye_id = o.uye_id\nORDER BY o.odunc_tarihi DESC;"}'::jsonb),
  ('blk-beun-sql-m2-l1-4', 'lesson-beun-sql-m2-l1', 'callout', 4, '{"title":"Özet","text":"Yalnızca eşleşen kayıtlar için INNER JOIN, sol tablodaki eşleşmeyen kayıtları da görmek için LEFT JOIN kullanılır."}'::jsonb),
  ('blk-beun-sql-m2-l1-5', 'lesson-beun-sql-m2-l1', 'callout', 5, '{"title":"Kaynaklar","text":"PostgreSQL JOIN İfadeleri: https://www.postgresql.org/docs/current/queries-table-expressions.html#QUERIES-JOIN"}'::jsonb),
  ('blk-beun-sql-m2-l1-6', 'lesson-beun-sql-m2-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: JOIN Türleri ve Tuzaklar"}'::jsonb),
  ('blk-beun-sql-m2-l1-7', 'lesson-beun-sql-m2-l1', 'term', 7, '{"term":"Birleştirme anahtarı","definition":"İki tabloyu ilişkilendiren sütun çifti (ör. ogrenci.bolum_id = bolum.id)."}'::jsonb),
  ('blk-beun-sql-m2-l1-8', 'lesson-beun-sql-m2-l1', 'term', 8, '{"term":"Anti-join","definition":"Bir tabloda olup diğerinde eşleşmesi olmayan satırları bulma; LEFT JOIN + WHERE ... IS NULL kalıbı."}'::jsonb),
  ('blk-beun-sql-m2-l1-9', 'lesson-beun-sql-m2-l1', 'table', 9, '{"headers":["Kavram","Anlam","Örnek"],"rows":[["INNER JOIN","Yalnızca eşleşen satırlar","ogrenci + bolum eşleşen"],["LEFT JOIN","Sol tablonun tümü + eşleşme","Tüm bölümler + öğrenci sayısı"],["Join anahtarı","İki tabloyu bağlayan sütun","o.bolum_id = b.id"]],"caption":"JOIN türleri hızlı başvuru"}'::jsonb),
  ('blk-beun-sql-m2-l1-10', 'lesson-beun-sql-m2-l1', 'comparison', 10, '{"leftTitle":"INNER JOIN","rightTitle":"LEFT JOIN","rows":[{"label":"Eşleşme yoksa","left":"Satır düşer","right":"Sol satır korunur, sağ sütunlar NULL"},{"label":"Tipik kullanım","left":"İlişkisi olan kayıtlar","right":"Tüm ana kayıtlar + varsa ilişki"},{"label":"Sayım örneği","left":"COUNT(o.id)","right":"COUNT(o.id) NULL’ları saymaz"}]}'::jsonb),
  ('blk-beun-sql-m2-l1-11', 'lesson-beun-sql-m2-l1', 'knowledge_check', 11, '{"question":"LEFT JOIN kullanıldığında eşleşmeyen sol satırlar için sağ tablo sütunlarına ne olur?","options":[{"label":"NULL olarak doldurulur ve satır korunur","correct":true},{"label":"Satır tamamen silinir","correct":false},{"label":"Sağ tablodan rastgele bir satır eklenir","correct":false}],"explanation":"LEFT JOIN sol tabloyu tam tutar; eşleşme yoksa sağ sütunlar NULL olur."}'::jsonb),
  ('blk-beun-sql-m2-l1-12', 'lesson-beun-sql-m2-l1', 'predict', 12, '{"code":"SELECT b.ad, COUNT(o.id) AS n\nFROM bolum b LEFT JOIN ogrenci o ON o.bolum_id = b.id\nGROUP BY b.ad\nORDER BY b.ad;","language":"sql","expectedOutput":"Her bölüm için ad ve öğrenci sayısı; öğrencisi olmayan bölüm 0 gösterir","explanation":"COUNT(o.id) yalnızca NULL olmayan satırları saydığı için boş bölüm 0 döner."}'::jsonb),
  ('blk-beun-sql-m2-l1-13', 'lesson-beun-sql-m2-l1', 'warning', 13, '{"title":"JOIN sonrası satır çoğalması","text":"Birçok satırla eşleşen JOIN, toplamları şişirir. Çoklu ilişkide önce DISTINCT veya alt sorgu ile tekilleştirip sonra toplam alın."}'::jsonb),
  ('blk-beun-sql-m2-l1-14', 'lesson-beun-sql-m2-l1', 'expandable', 14, '{"title":"USING ve doğal birleştirme","text":"Aynı ada sahip anahtarlarda ON a.id = b.id yerine USING (id) kısa yazılır. Okunabilirlik artar; ancak sütun adlarını açıkça belirtmek bakım açısından daha güvenlidir."}'::jsonb),
  ('blk-beun-sql-m2-l1-15', 'lesson-beun-sql-m2-l1', 'summary', 15, '{"points":["INNER JOIN yalnızca eşleşen satırları, LEFT JOIN tüm sol satırları getirir.","COUNT(o.id) NULL satırları saymaz; boş grup 0 verir.","Anti-join LEFT JOIN + IS NULL ile yazılır.","Çoklu eşleşme toplamları şişirebilir."]}'::jsonb),
  ('blk-beun-sql-m2-l1-16', 'lesson-beun-sql-m2-l1', 'references', 16, '{"items":[{"title":"PostgreSQL — Tablo İfadeleri ve JOIN","url":"https://www.postgresql.org/docs/current/queries-table-expressions.html"},{"title":"SQLite — JOIN","url":"https://www.sqlite.org/lang_select.html#fromclause"}]}'::jsonb),
  ('blk-beun-sql-m2-l2-1', 'lesson-beun-sql-m2-l2', 'heading', 1, '{"level":1,"text":"Uygulama: GROUP BY, HAVING ve Aggregate Fonksiyonları"}'::jsonb),
  ('blk-beun-sql-m2-l2-2', 'lesson-beun-sql-m2-l2', 'paragraph', 2, '{"text":"Toplulaştırma (aggregate) fonksiyonları birden fazla satırdan tek bir özet değer üretir. WHERE koşulu gruplamadan önce tekil satırları filtreler; HAVING ise GROUP BY ile oluşturulan grupları toplulaştırma sonucuna göre (örneğin 2''den fazla kitap ödünç alan üyeler) filtreler."}'::jsonb),
  ('blk-beun-sql-m2-l2-3', 'lesson-beun-sql-m2-l2', 'code', 3, '{"language":"sql","filename":"aggregate_rapor.sql","code":"SELECT u.ad_soyad, COUNT(o.islem_id) AS odunc_sayisi\nFROM uyeler u\nLEFT JOIN odunc_islemleri o ON o.uye_id = u.uye_id\nGROUP BY u.uye_id, u.ad_soyad\nHAVING COUNT(o.islem_id) >= 1\nORDER BY odunc_sayisi DESC;"}'::jsonb),
  ('blk-beun-sql-m2-l2-4', 'lesson-beun-sql-m2-l2', 'practice', 4, '{"objective":"Kütüphane tablolarında yazar başına kitap sayısını ve en çok ödünç alınan kitapları hesaplayan iki sorgu yazmak.","requirements":["LEFT JOIN ile hiç ödünç alınmamış kitapların sayısını 0 olarak gösterin.","GROUP BY ve HAVING kullanarak birden fazla kitabı olan yazarları listeleyin.","NULL kontrollerinde = NULL yerine IS NULL kullanın."],"deliverables":["Doğrulanmış iki raporlama sorgusu ve beklenen sonuç satırları"]}'::jsonb),
  ('blk-beun-sql-m2-l2-5', 'lesson-beun-sql-m2-l2', 'callout', 5, '{"title":"Özet","text":"Satır bazlı filtreleme için WHERE, grup bazlı aggregate filtreleme için HAVING kullanılır; NULL değerleri yalnızca IS NULL / IS NOT NULL ile kontrol edilir."}'::jsonb),
  ('blk-beun-sql-m2-l2-6', 'lesson-beun-sql-m2-l2', 'callout', 6, '{"title":"Kaynaklar","text":"PostgreSQL GROUP BY ve HAVING: https://www.postgresql.org/docs/current/queries-table-expressions.html#QUERIES-GROUP"}'::jsonb),
  ('blk-beun-sql-m2-l2-7', 'lesson-beun-sql-m2-l2', 'youtube', 7, '{"videoId":"7S_tz1z_5bA","title":"SQL Course for Beginners [Full Course]"}'::jsonb),
  ('blk-beun-sql-m2-l2-8', 'lesson-beun-sql-m2-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Gruplama ve Aggregate Doğruluğu"}'::jsonb),
  ('blk-beun-sql-m2-l2-9', 'lesson-beun-sql-m2-l2', 'term', 9, '{"term":"Aggregate fonksiyonu","definition":"Birden çok satırı tek değere indirger: COUNT, SUM, AVG, MIN, MAX."}'::jsonb),
  ('blk-beun-sql-m2-l2-10', 'lesson-beun-sql-m2-l2', 'term', 10, '{"term":"HAVING","definition":"Gruplama sonrası grupları filtreler; WHERE satırları, HAVING grupları süzer."}'::jsonb),
  ('blk-beun-sql-m2-l2-11', 'lesson-beun-sql-m2-l2', 'table', 11, '{"headers":["Cümle","Ne zaman çalışır","Filtrelediği"],"rows":[["WHERE","Gruplamadan önce","Satırlar"],["GROUP BY","Gruplama","Satırları gruplara böler"],["HAVING","Gruplamadan sonra","Gruplar"]],"caption":"WHERE ve HAVING ayrımı"}'::jsonb),
  ('blk-beun-sql-m2-l2-12', 'lesson-beun-sql-m2-l2', 'knowledge_check', 12, '{"question":"“Toplam harcaması 1000’i aşan müşteriler” filtresi hangi cümle ile yazılır?","options":[{"label":"HAVING SUM(tutar) > 1000","correct":true},{"label":"WHERE tutar > 1000","correct":false},{"label":"ORDER BY tutar > 1000","correct":false}],"explanation":"Toplam bir aggregate olduğu için grup sonrası HAVING ile filtrelenir."}'::jsonb),
  ('blk-beun-sql-m2-l2-13', 'lesson-beun-sql-m2-l2', 'predict', 13, '{"code":"SELECT musteri, SUM(tutar) AS toplam\nFROM siparis\nGROUP BY musteri\nORDER BY toplam DESC;","language":"sql","expectedOutput":"Müşteri başına toplam tutar, en yüksekten alta sıralı","explanation":"GROUP BY müşteri satırları gruplar, SUM her grubu toplar, ORDER BY azalan sıralar."}'::jsonb),
  ('blk-beun-sql-m2-l2-14', 'lesson-beun-sql-m2-l2', 'warning', 14, '{"title":"GROUP BY dışında kalan sütun","text":"SELECT musteri, tarih, SUM(tutar) ... GROUP BY musteri yazmak, standartlara aykırı ve belirsiz sonuç üretebilir. Gruplanmayan her sütun aggregate içinde olmalı ya da GROUP BY’a eklenmelidir."}'::jsonb),
  ('blk-beun-sql-m2-l2-15', 'lesson-beun-sql-m2-l2', 'expandable', 15, '{"title":"FILTER ve koşullu aggregate","text":"SUM(tutar) FILTER (WHERE durum = ''odendi'') yalnızca ödenen siparişleri toplar. PostgreSQL 9.4+ destekler; SQLite’ta SUM(CASE WHEN durum=''odendi'' THEN tutar ELSE 0 END) eşdeğerdir."}'::jsonb),
  ('blk-beun-sql-m2-l2-16', 'lesson-beun-sql-m2-l2', 'summary', 16, '{"points":["Aggregate fonksiyonları çok satırı tek değere indirger.","WHERE satırları, HAVING grupları filtreler.","GROUP BY dışındaki sütunlar aggregate olmalıdır.","Koşullu toplam için FILTER veya CASE kullanın."]}'::jsonb),
  ('blk-beun-sql-m2-l2-17', 'lesson-beun-sql-m2-l2', 'references', 17, '{"items":[{"title":"PostgreSQL — Aggregate Fonksiyonlar","url":"https://www.postgresql.org/docs/current/functions-aggregate.html"},{"title":"SQLite — Aggregate Fonksiyonlar","url":"https://www.sqlite.org/lang_aggfunc.html"}]}'::jsonb),
  ('blk-beun-sql-m3-l1-1', 'lesson-beun-sql-m3-l1', 'heading', 1, '{"level":1,"text":"ACID Transaction ve Parametreli Güvenli Sorgular"}'::jsonb),
  ('blk-beun-sql-m3-l1-2', 'lesson-beun-sql-m3-l1', 'paragraph', 2, '{"text":"Bir kitap ödünç verildiğinde hem ödünç kaydı eklenmeli hem de kitabın stok durumu güncellenmelidir. Bu iki adımın biri başarılı olup diğeri hata verirse veri tutarsızlaşır. Transaction (BEGIN ... COMMIT) tüm adımları tek bir atomik birim olarak yürütür; hata oluştuğunda ROLLBACK ile tüm değişiklikler geri alınır. Ayrıca kullanıcı girdileri asla metin birleştirmeyle SQL içine yazılmamalı, her zaman parametreli sorgu ($1, ?) kullanılmalıdır."}'::jsonb),
  ('blk-beun-sql-m3-l1-3', 'lesson-beun-sql-m3-l1', 'code', 3, '{"language":"sql","filename":"odunc_transaction.sql","code":"BEGIN;\n\nINSERT INTO odunc_islemleri (islem_id, kitap_id, uye_id, odunc_tarihi)\nVALUES (101, 1, 10, CURRENT_DATE);\n\nCOMMIT;"}'::jsonb),
  ('blk-beun-sql-m3-l1-4', 'lesson-beun-sql-m3-l1', 'callout', 4, '{"title":"Özet","text":"Atomik transaction''lar yarım kalan güncellemeleri önler; parametreli sorgular ise SQL komutunu kullanıcı verisinden ayırarak SQL enjeksiyonuna karşı kesin koruma sağlar."}'::jsonb),
  ('blk-beun-sql-m3-l1-5', 'lesson-beun-sql-m3-l1', 'callout', 5, '{"title":"Kaynaklar","text":"PostgreSQL Transaction Yönetimi: https://www.postgresql.org/docs/current/tutorial-transactions.html | OWASP SQL Injection Prevention: https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html"}'::jsonb),
  ('blk-beun-sql-m3-l1-6', 'lesson-beun-sql-m3-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: İşlem Güvenliği ve Parametreler"}'::jsonb),
  ('blk-beun-sql-m3-l1-7', 'lesson-beun-sql-m3-l1', 'term', 7, '{"term":"Transaction","definition":"BEGIN ile başlayıp COMMIT veya ROLLBACK ile biten atomik iş birimi. Hata durumunda tümü geri alınır."}'::jsonb),
  ('blk-beun-sql-m3-l1-8', 'lesson-beun-sql-m3-l1', 'term', 8, '{"term":"SQL enjeksiyonu","definition":"Kullanıcı girdisinin sorgu metnine kod olarak karışması. Parametreli sorgular girdiyi veri olarak bağlar, kod olarak yorumlatmaz."}'::jsonb),
  ('blk-beun-sql-m3-l1-9', 'lesson-beun-sql-m3-l1', 'table', 9, '{"headers":["ACID","Anlamı","Sağladığı"],"rows":[["Atomicity","Ya hep ya hiç","Yarım güncelleme olmaz"],["Consistency","Kurallara uyum","Kısıtlar korunur"],["Isolation","Eşzamanlılık ayrımı","Çakışan işlemler yalıtılır"],["Durability","Kalıcılık","Commit sonrası kayıt korunur"]],"caption":"ACID ilkeleri"}'::jsonb),
  ('blk-beun-sql-m3-l1-10', 'lesson-beun-sql-m3-l1', 'knowledge_check', 10, '{"question":"Bir transaction içinde hata oluştuğunda ROLLBACK ne yapar?","options":[{"label":"İşlem başladığından beri yapılan değişiklikleri geri alır","correct":true},{"label":"Yalnızca son INSERT’i siler","correct":false},{"label":"Tabloyu tamamen boşaltır","correct":false}],"explanation":"ROLLBACK tüm işlem değişikliklerini başlangıç durumuna döndürür."}'::jsonb),
  ('blk-beun-sql-m3-l1-11', 'lesson-beun-sql-m3-l1', 'predict', 11, '{"code":"BEGIN;\nINSERT INTO notlar (ad) VALUES (''Deneme'');\nROLLBACK;\nSELECT COUNT(*) FROM notlar;","language":"sql","expectedOutput":"0 (eklenen satır yok)","explanation":"ROLLBACK eklenen satırı iptal eder; tablo işlem öncesi durumuna döner."}'::jsonb),
  ('blk-beun-sql-m3-l1-12', 'lesson-beun-sql-m3-l1', 'warning', 12, '{"title":"Sorguya string birleştirme ile değer gömmek","text":"\"SELECT * FROM k WHERE ad = ''\" + ad + \"''\" kalıbı enjeksiyona açıktır. WHERE ad = ? parametresi veya sürücünün named parameter API’si kullanılmalıdır."}'::jsonb),
  ('blk-beun-sql-m3-l1-13', 'lesson-beun-sql-m3-l1', 'expandable', 13, '{"title":"İzolasyon düzeyleri","text":"READ COMMITTED (PostgreSQL varsayılanı) her ifadede güncel commit’li veriyi görür; REPEATABLE READ işlem boyunca tutarlı anlık görüntü verir; SERIALIZABLE en güçlü yalıtımı sağlar, çakışmalarda yeniden deneme gerekebilir."}'::jsonb),
  ('blk-beun-sql-m3-l1-14', 'lesson-beun-sql-m3-l1', 'summary', 14, '{"points":["Transaction ya hep ya hiç çalışır; ROLLBACK geri alır.","ACID güvenilir veri işleminin temelidir.","Parametreli sorgular SQL enjeksiyonunu engeller.","İzolasyon düzeyi eşzamanlı davranışı belirler."]}'::jsonb),
  ('blk-beun-sql-m3-l1-15', 'lesson-beun-sql-m3-l1', 'references', 15, '{"items":[{"title":"PostgreSQL — Transactions","url":"https://www.postgresql.org/docs/current/tutorial-transactions.html"},{"title":"OWASP — SQL Injection","url":"https://owasp.org/www-community/attacks/SQL_Injection"}]}'::jsonb),
  ('blk-beun-sql-m3-l2-1', 'lesson-beun-sql-m3-l2', 'heading', 1, '{"level":1,"text":"Final Uygulaması: Küçük Kütüphane Sorgu Paketi"}'::jsonb),
  ('blk-beun-sql-m3-l2-2', 'lesson-beun-sql-m3-l2', 'paragraph', 2, '{"text":"Final çalışmasında bir kütüphane uygulamasının en kritik üç veri işlemini bir araya getiriyoruz: ON CONFLICT ile tekrar çalıştırılabilir (idempotent) kayıt ekleme, LEFT JOIN + GROUP BY ile kitap popülerliği raporu ve ROLLBACK ile güvenli hata geri alma doğrulaması."}'::jsonb),
  ('blk-beun-sql-m3-l2-3', 'lesson-beun-sql-m3-l2', 'code', 3, '{"language":"sql","filename":"kutuphane_final.sql","code":"BEGIN;\n\nINSERT INTO kitaplar (kitap_id, baslik, yazar, yayin_yili)\nVALUES (1, ''Veri Yapıları Temelleri'', ''B. Kaya'', 2023)\nON CONFLICT (kitap_id) DO UPDATE SET baslik = EXCLUDED.baslik;\n\nSELECT k.baslik, COUNT(o.islem_id) AS toplam_odunc\nFROM kitaplar k\nLEFT JOIN odunc_islemleri o ON o.kitap_id = k.kitap_id\nGROUP BY k.kitap_id, k.baslik\nORDER BY toplam_odunc DESC, k.baslik ASC;\n\nCOMMIT;"}'::jsonb),
  ('blk-beun-sql-m3-l2-4', 'lesson-beun-sql-m3-l2', 'practice', 4, '{"objective":"Küçük kütüphane veritabanında tek transaction içinde idempotent veri ekleme ve 3 rapor sorgusu çalıştırmak.","requirements":["ON CONFLICT kullanarak aynı seed sorgusunu iki kez hatasız çalıştırın.","En az bir LEFT JOIN ve bir GROUP BY/HAVING raporu ekleyin.","Bilinçli bir ROLLBACK denemesiyle tablo satır sayısının değişmediğini doğrulayın."],"deliverables":["İki kez ardışık çalıştırıldığında duplicate üretmeyen kutuphane_final.sql dosyası"]}'::jsonb),
  ('blk-beun-sql-m3-l2-5', 'lesson-beun-sql-m3-l2', 'callout', 5, '{"title":"Özet","text":"İdempotent upsert (ON CONFLICT), açık transaction sınırları ve parametreli sorgular, üretim kalitesinde güvenli veritabanı işlemlerinin temelidir."}'::jsonb),
  ('blk-beun-sql-m3-l2-6', 'lesson-beun-sql-m3-l2', 'callout', 6, '{"title":"Kaynaklar","text":"PostgreSQL INSERT ON CONFLICT: https://www.postgresql.org/docs/current/sql-insert.html"}'::jsonb),
  ('blk-beun-sql-m3-l2-7', 'lesson-beun-sql-m3-l2', 'youtube', 7, '{"videoId":"AcqtAEzuoj0","title":"Database Transactions (ACID)"}'::jsonb),
  ('blk-beun-sql-m3-l2-8', 'lesson-beun-sql-m3-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Idempotent Yükleme ve Geri Alma"}'::jsonb),
  ('blk-beun-sql-m3-l2-9', 'lesson-beun-sql-m3-l2', 'term', 9, '{"term":"Idempotent","definition":"Aynı işlemin birden çok kez çalıştırılmasının sonucu değiştirmemesi. INSERT ... ON CONFLICT bu davranışı sağlar."}'::jsonb),
  ('blk-beun-sql-m3-l2-10', 'lesson-beun-sql-m3-l2', 'term', 10, '{"term":"UPSERT","definition":"Kayıt varsa güncelle, yoksa ekle. PostgreSQL ON CONFLICT, SQLite ON CONFLICT ile yazılır."}'::jsonb),
  ('blk-beun-sql-m3-l2-11', 'lesson-beun-sql-m3-l2', 'table', 11, '{"headers":["İhtiyaç","Sorgu kalıbı","Garanti"],"rows":[["Tekrar yükleme","INSERT ... ON CONFLICT(id) DO NOTHING","Çift kayıt oluşmaz"],["Güncelle-veya-ekle","INSERT ... ON CONFLICT(id) DO UPDATE","Tek satır tutarlı"],["Güvenli işlem","BEGIN ... COMMIT / ROLLBACK","Yarım veri kalmaz"]],"caption":"Idempotent veri yükleme kalıpları"}'::jsonb),
  ('blk-beun-sql-m3-l2-12', 'lesson-beun-sql-m3-l2', 'knowledge_check', 12, '{"question":"Bir seed betiğini iki kez çalıştırdığınızda verinin çoğalmaması hangi özelliktir?","options":[{"label":"Idempotentlik","correct":true},{"label":"Normalizasyon","correct":false},{"label":"İzolasyon","correct":false}],"explanation":"Idempotent işlem tekrarlandığında aynı sonucu verir; çift kayıt oluşturmaz."}'::jsonb),
  ('blk-beun-sql-m3-l2-13', 'lesson-beun-sql-m3-l2', 'warning', 13, '{"title":"WHERE içermeyen UPDATE","text":"UPDATE notlar SET puan = 100; tüm satırları değiştirir. Hedefi WHERE ile sınırlayın ve önce SELECT ile doğrulayın; üretimde transaction içinde deneyin."}'::jsonb),
  ('blk-beun-sql-m3-l2-14', 'lesson-beun-sql-m3-l2', 'expandable', 14, '{"title":"Yedek ve geri dönüş planı","text":"Büyük veri yüklemesinden önce şemanın ve kritik tabloların yedeğini alın. Migration’ları sürüm numarasıyla ileri yönlü uygulayın; geri dönüş için yıkıcı DELETE yerine yeni düzeltici migration yazmayı tercih edin."}'::jsonb),
  ('blk-beun-sql-m3-l2-15', 'lesson-beun-sql-m3-l2', 'summary', 15, '{"points":["Idempotent yükleme tekrar çalıştırmada çoğaltmaz.","ON CONFLICT / UPSERT ekle-veya-güncelle sağlar.","WHERE’siz UPDATE tüm tabloyu değiştirir; dikkat edin.","Migration öncesi yedek ve geri dönüş planı şarttır."]}'::jsonb),
  ('blk-beun-sql-m3-l2-16', 'lesson-beun-sql-m3-l2', 'references', 16, '{"items":[{"title":"SQLite — UPSERT","url":"https://www.sqlite.org/lang_upsert.html"},{"title":"PostgreSQL — INSERT ON CONFLICT","url":"https://www.postgresql.org/docs/current/sql-insert.html"}]}'::jsonb),
  ('blk-beun-sec-m1-l1-1', 'lesson-beun-sec-m1-l1', 'heading', 1, '{"level":1,"text":"Güçlü Parola Cümleleri ve Parola Yöneticileri"}'::jsonb),
  ('blk-beun-sec-m1-l1-2', 'lesson-beun-sec-m1-l1', 'paragraph', 2, '{"text":"En yaygın hesap ele geçirme yöntemlerinden biri, bir siteden sızan e-posta ve parola çiftlerinin başka sitelerde otomatik olarak denenmesidir (credential stuffing). Bu riski ortadan kaldırmanın en etkili yolu, her hizmet için tamamen benzersiz ve uzun (en az 14-16 karakter) parolalar kullanmak ve bunları güvenilir bir parola yöneticisinde saklamaktır."}'::jsonb),
  ('blk-beun-sec-m1-l1-3', 'lesson-beun-sec-m1-l1', 'bullets', 3, '{"points":["Uzunluk, karmaşık ama kısa parolalardan daha güçlüdür: rastgele 4-5 kelimelik parola cümleleri (passphrase) hem akılda kalıcı hem dayanıklıdır.","Aynı parolayı asla e-posta, okul hesabı ve bankacılık arasında paylaşmayın.","Parola yöneticisi yalnızca gerçek alan adına otomatik doldurma yaparak oltalama sitelerine karşı ek bir koruma sağlar."]}'::jsonb),
  ('blk-beun-sec-m1-l1-4', 'lesson-beun-sec-m1-l1', 'callout', 4, '{"title":"Özet","text":"Her hesap için benzersiz ve uzun parola kullanmak, parola yöneticisiyle bunları güvenle saklamak kimlik güvenliğinin ilk katmanıdır."}'::jsonb),
  ('blk-beun-sec-m1-l1-5', 'lesson-beun-sec-m1-l1', 'callout', 5, '{"title":"Kaynaklar","text":"NIST Dijital Kimlik Rehberi: https://pages.nist.gov/800-63-3/ | NCSC Parola Rehberi: https://www.ncsc.gov.uk/collection/passwords"}'::jsonb),
  ('blk-beun-sec-m1-l1-6', 'lesson-beun-sec-m1-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: Parola Gücünü Ölçmek"}'::jsonb),
  ('blk-beun-sec-m1-l1-7', 'lesson-beun-sec-m1-l1', 'term', 7, '{"term":"Entropy (entropi)","definition":"Parolanın tahmin edilmesi için gereken belirsizliğin ölçüsü. Uzunluk ve karakter çeşitliliği arttıkça artar."}'::jsonb),
  ('blk-beun-sec-m1-l1-8', 'lesson-beun-sec-m1-l1', 'term', 8, '{"term":"Credential stuffing","definition":"Sızmış kullanıcı/parola çiftlerini başka sitelerde deneyen otomatik saldırı. Parola tekrarı bu saldırıyı mümkün kılar."}'::jsonb),
  ('blk-beun-sec-m1-l1-9', 'lesson-beun-sec-m1-l1', 'table', 9, '{"headers":["Yöntem","Güç","Not"],"rows":[["Kısa karma parola","Düşük","Tahmin ve kaba kuvvete açık"],["Uzun parola cümlesi","Yüksek","4-6 kelime, ezberlenebilir"],["Parola yöneticisi","Çok yüksek","Her hesap için benzersiz"]],"caption":"Parola yaklaşımlarının karşılaştırması"}'::jsonb),
  ('blk-beun-sec-m1-l1-10', 'lesson-beun-sec-m1-l1', 'knowledge_check', 10, '{"question":"Aynı parolayı birden çok hesapta kullanmak neden risklidir?","options":[{"label":"Bir sitedeki sızıntı tüm hesapları ele geçirmeye imkân verir","correct":true},{"label":"Parolayı daha zor ezberlenir hale getirir","correct":false},{"label":"Şifreleme algoritmasını zayıflatır","correct":false}],"explanation":"Credential stuffing, sızan tek parolayla diğer hesapları dener."}'::jsonb),
  ('blk-beun-sec-m1-l1-11', 'lesson-beun-sec-m1-l1', 'warning', 11, '{"title":"Tahmin edilebilir kalıplar ve kişisel bilgi","text":"Doğum tarihi, isim + yıl veya “Parola123!” gibi kalıplar sözlük saldırılarında ilk denenir. Kişisel bilgi içermeyen uzun ve benzersiz parola cümleleri kullanın."}'::jsonb),
  ('blk-beun-sec-m1-l1-12', 'lesson-beun-sec-m1-l1', 'expandable', 12, '{"title":"Diceware benzeri parola cümlesi","text":"Rastgele seçilmiş 5-6 kelimeden oluşan parola cümlesi yüksek entropi ve ezberlenebilirlik sunar. Parolayı yalnızca güvenilir bir parola yöneticisinde saklayın; tarayıcı senkronizasyonunun cihaz güvenliğine bağlı olduğunu unutmayın."}'::jsonb),
  ('blk-beun-sec-m1-l1-13', 'lesson-beun-sec-m1-l1', 'summary', 13, '{"points":["Parola tekrarı bir sızıntıyı tüm hesaplara yayar.","Uzunluk ve benzersizlik gücün temelidir.","Parola yöneticisi her hesap için rastgele parola üretir.","Kişisel bilgi ve yaygın kalıplardan kaçının."]}'::jsonb),
  ('blk-beun-sec-m1-l1-14', 'lesson-beun-sec-m1-l1', 'references', 14, '{"items":[{"title":"NIST SP 800-63B — Dijital Kimlik Doğrulama","url":"https://pages.nist.gov/800-63-3/sp800-63b.html"},{"title":"OWASP — Kimlik Bilgisi Doldurma","url":"https://owasp.org/www-community/attacks/Credential_stuffing"}]}'::jsonb),
  ('blk-beun-sec-m1-l2-1', 'lesson-beun-sec-m1-l2', 'heading', 1, '{"level":1,"text":"Uygulama: Çok Faktörlü Kimlik Doğrulama (MFA) Katmanları"}'::jsonb),
  ('blk-beun-sec-m1-l2-2', 'lesson-beun-sec-m1-l2', 'paragraph', 2, '{"text":"Çok faktörlü kimlik doğrulama (MFA), parolanız bir şekilde öğrenilse bile hesabınıza izinsiz giriş yapılmasını engeller. Kimlik doğrulama faktörleri üç sınıfa ayrılır: bildiğiniz bir şey (parola), sahip olduğunuz bir şey (telefon/güvenlik anahtarı) ve siz olan bir özellik (biyometri). Mümkün olan her yerde SMS yerine zaman tabanlı doğrulama uygulaması (TOTP) veya oltalama dirençli Passkey/FIDO2 tercih edilmelidir."}'::jsonb),
  ('blk-beun-sec-m1-l2-3', 'lesson-beun-sec-m1-l2', 'steps', 3, '{"steps":[{"title":"1. Öncelikli Hesapları Belirle","description":"Ana e-posta, üniversite hesabı, bulut depolama ve finans hesaplarını listele."},{"title":"2. TOTP veya Passkey Etkinleştir","description":"SMS yerine doğrulama uygulaması veya cihaz tabanlı geçiş anahtarı kur."},{"title":"3. Kurtarma Kodlarını Çevrimdışı Sakla","description":"Telefon kaybına karşı tek kullanımlık kurtarma kodlarını güvenli fiziksel/şifreli ortamda sakla."}]}'::jsonb),
  ('blk-beun-sec-m1-l2-4', 'lesson-beun-sec-m1-l2', 'practice', 4, '{"objective":"Kişisel en kritik 3 hesabınız için MFA ve kurtarma kodu denetimi planlamak.","requirements":["En kritik üç hesabınızda hangi MFA yönteminin desteklendiğini kontrol edin.","Yalnızca SMS aktifse doğrulama uygulaması veya Passkey geçiş planı oluşturun.","Kurtarma e-postası ve kurtarma kodlarının güncel olduğunu doğrulayın."],"deliverables":["Kişisel MFA ve kurtarma denetim özeti (parola/kod içermeden)"]}'::jsonb),
  ('blk-beun-sec-m1-l2-5', 'lesson-beun-sec-m1-l2', 'callout', 5, '{"title":"Özet","text":"MFA hesabınızı tek nokta arızasından korur; Passkey/FIDO2 ve TOTP uygulamaları SMS''e kıyasla çok daha yüksek güvenlik sunar."}'::jsonb),
  ('blk-beun-sec-m1-l2-6', 'lesson-beun-sec-m1-l2', 'callout', 6, '{"title":"Kaynaklar","text":"OWASP Çok Faktörlü Doğrulama Rehberi: https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html"}'::jsonb),
  ('blk-beun-sec-m1-l2-7', 'lesson-beun-sec-m1-l2', 'youtube', 7, '{"videoId":"XXrbut5xRbE","title":"How to Make Strong Passwords! (We Can Secure Our World)"}'::jsonb),
  ('blk-beun-sec-m1-l2-8', 'lesson-beun-sec-m1-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: MFA Yöntemlerini Katmanlamak"}'::jsonb),
  ('blk-beun-sec-m1-l2-9', 'lesson-beun-sec-m1-l2', 'term', 9, '{"term":"TOTP","definition":"Zamana bağlı tek kullanımlık kod; kimlik doğrulama uygulaması ile sunucu arasında paylaşılan anahtardan üretilir."}'::jsonb),
  ('blk-beun-sec-m1-l2-10', 'lesson-beun-sec-m1-l2', 'term', 10, '{"term":"Passkey / FIDO2","definition":"Cihaza bağlı, oltalama dirençli açık anahtarlı kimlik doğrulama. Sunucuda parola benzeri sır saklanmaz."}'::jsonb),
  ('blk-beun-sec-m1-l2-11', 'lesson-beun-sec-m1-l2', 'table', 11, '{"headers":["Yöntem","Oltalamaya direnç","Kullanım kolaylığı"],"rows":[["SMS kodu","Düşük","SIM takas riski"],["TOTP uygulaması","Orta","Kod elle girilir"],["Passkey / FIDO2","Yüksek","Biyometri/cihaz kilidi"]],"caption":"MFA yöntemlerinin karşılaştırması"}'::jsonb),
  ('blk-beun-sec-m1-l2-12', 'lesson-beun-sec-m1-l2', 'knowledge_check', 12, '{"question":"Hangi çok faktörlü yöntem oltalama (phishing) saldırılarına karşı en dirençlidir?","options":[{"label":"Passkey / FIDO2","correct":true},{"label":"SMS ile gelen kod","correct":false},{"label":"Güvenlik sorusu","correct":false}],"explanation":"Passkey, alan adına bağlı açık anahtar kullandığı için sahte sitede çalışmaz."}'::jsonb),
  ('blk-beun-sec-m1-l2-13', 'lesson-beun-sec-m1-l2', 'warning', 13, '{"title":"Beklenmeyen MFA isteğini onaylamak","text":"Hesabınıza ait olmayan bir giriş onayı istendiğinde reddedin ve parolayı değiştirin. Onay yorgunluğu (MFA fatigue) saldırılarının hedefi budur."}'::jsonb),
  ('blk-beun-sec-m1-l2-14', 'lesson-beun-sec-m1-l2', 'expandable', 14, '{"title":"Numara eşleştirme ve bağlam","text":"Modern uygulamalar, giriş ekranındaki sayıyı onay ekranında göstermenizi ister. Bu, yanlışlıkla onaylamayı ve kör onay saldırılarını azaltır. Mümkünse yedek anahtarı güvenli bir yerde saklayın."}'::jsonb),
  ('blk-beun-sec-m1-l2-15', 'lesson-beun-sec-m1-l2', 'summary', 15, '{"points":["MFA ikinci bir faktörle hesabı korur.","Passkey oltalama dirençli en güçlü yaygın yöntemdir.","Beklenmeyen onay isteklerini reddedin.","Yedek MFA yöntemini güvenli saklayın."]}'::jsonb),
  ('blk-beun-sec-m1-l2-16', 'lesson-beun-sec-m1-l2', 'references', 16, '{"items":[{"title":"CISA — Çok Faktörlü Kimlik Doğrulama","url":"https://www.cisa.gov/secure-our-world/use-multifactor-authentication"},{"title":"FIDO Alliance — Passkeys","url":"https://fidoalliance.org/passkeys/"}]}'::jsonb),
  ('blk-beun-sec-m2-l1-1', 'lesson-beun-sec-m2-l1', 'heading', 1, '{"level":1,"text":"Phishing Belirtileri ve URL Anatomisini Okuma"}'::jsonb),
  ('blk-beun-sec-m2-l1-2', 'lesson-beun-sec-m2-l1', 'paragraph', 2, '{"text":"Oltalama (phishing) iletileri genellikle ''hesabınız 2 saat içinde kapatılacak'' gibi yapay aciliyet hissi yaratarak kullanıcıyı düşünmeden tıklamaya yönlendirir. Bir URL''yi incelerken ilk `/` işaretinden hemen önceki ana alan adına (kayıtlı alan adı) bakmak gerekir. Örneğin `https://beun-giris.sahte-alan.example/oturum` adresinde gerçek hedef `sahte-alan.example` sunucusudur; başındaki `beun-giris.` yalnızca aldatıcı bir alt alan adıdır."}'::jsonb),
  ('blk-beun-sec-m2-l1-3', 'lesson-beun-sec-m2-l1', 'bullets', 3, '{"points":["HTTPS kilit simgesi yalnızca bağlantının şifreli olduğunu gösterir; sitenin resmi kurum olduğunu garanti etmez.","Şüpheli bir e-postadaki bağlantıya tıklamak yerine tarayıcıya kurumun bildiğiniz resmi adresini kendiniz yazın.","Beklenmeyen dosya eklerini (.zip, makro içeren ofis belgeleri) doğrulanmadan açmayın."]}'::jsonb),
  ('blk-beun-sec-m2-l1-4', 'lesson-beun-sec-m2-l1', 'callout', 4, '{"title":"Özet","text":"Aciliyet baskısı, tutarsız gönderici adresi ve aldatıcı alt alan adları phishing''in başlıca işaretleridir; her zaman gerçek kayıtlı alan adını doğrulayın."}'::jsonb),
  ('blk-beun-sec-m2-l1-5', 'lesson-beun-sec-m2-l1', 'callout', 5, '{"title":"Kaynaklar","text":"NCSC Phishing Farkındalık Rehberi: https://www.ncsc.gov.uk/guidance/phishing"}'::jsonb),
  ('blk-beun-sec-m2-l1-6', 'lesson-beun-sec-m2-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: Alan Adını Okumak"}'::jsonb),
  ('blk-beun-sec-m2-l1-7', 'lesson-beun-sec-m2-l1', 'term', 7, '{"term":"Kayıtlı alan adı (registered domain)","definition":"Bağlantının gerçek sahibini belirleyen kök alan adı (ör. ornek.com). Alt alan adları (guvenli.ornek.com) sahibi değiştirmez."}'::jsonb),
  ('blk-beun-sec-m2-l1-8', 'lesson-beun-sec-m2-l1', 'term', 8, '{"term":"Typosquatting","definition":"Tanınmış alan adına benzer yazımla (ornek.com → ornek.co) kandırma taktiği."}'::jsonb),
  ('blk-beun-sec-m2-l1-9', 'lesson-beun-sec-m2-l1', 'table', 9, '{"headers":["URL parçası","Örnek","Dikkat"],"rows":[["Alt alan adı","beun.secure-login.com","Sahibi secure-login.com"],["Kayıtlı alan","secure-login.com","Gerçek sahip bu"],["Yol","/ogrenci/giris","Sahip hakkında bilgi vermez"]],"caption":"URL anatomisi"}'::jsonb),
  ('blk-beun-sec-m2-l1-10', 'lesson-beun-sec-m2-l1', 'knowledge_check', 10, '{"question":"https://beun.ogrenci-giris.com/adres adresinde kayıtlı alan adı hangisidir?","options":[{"label":"ogrenci-giris.com","correct":true},{"label":"beun.ogrenci-giris.com","correct":false},{"label":"adres","correct":false}],"explanation":"Kayıtlı alan adı en sağdaki iki etikettir; burada ogrenci-giris.com."}'::jsonb),
  ('blk-beun-sec-m2-l1-11', 'lesson-beun-sec-m2-l1', 'warning', 11, '{"title":"Aciliyet ve tehdit dili","text":"“Hesabınız 24 saat içinde kapatılacak” gibi aciliyet baskısı, düşünmeden tıklamayı hedefler. Bağlantıya tıklamadan alan adını inceleyin ve resmî uygulamadan giriş yapın."}'::jsonb),
  ('blk-beun-sec-m2-l1-12', 'lesson-beun-sec-m2-l1', 'expandable', 12, '{"title":"Uluslararası alan adı benzerleri (IDN)","text":"Kiril veya benzer görünümlü karakterlerle yazılan alan adları, Latin harflerle karıştırılabilir. Tarayıcının adres çubuğunda gösterdiği kodlanmış biçime dikkat edin."}'::jsonb),
  ('blk-beun-sec-m2-l1-13', 'lesson-beun-sec-m2-l1', 'summary', 13, '{"points":["Gerçek sahip kayıtlı alan adıdır; alt alan adı değildir.","Typosquatting küçük yazım farklarıyla kandırır.","Aciliyet dili phishing’in güçlü işaretidir.","Bağlantıya tıklamadan adresi doğrulayın."]}'::jsonb),
  ('blk-beun-sec-m2-l1-14', 'lesson-beun-sec-m2-l1', 'references', 14, '{"items":[{"title":"CISA — Oltalama Saldırılarını Tanıma","url":"https://www.cisa.gov/secure-our-world/recognize-and-report-phishing"},{"title":"OWASP — Phishing","url":"https://owasp.org/www-community/attacks/Phishing"}]}'::jsonb),
  ('blk-beun-sec-m2-l2-1', 'lesson-beun-sec-m2-l2', 'heading', 1, '{"level":1,"text":"Uygulama: Halka Açık Wi-Fi ve Güvenli Ağ Davranışı"}'::jsonb),
  ('blk-beun-sec-m2-l2-2', 'lesson-beun-sec-m2-l2', 'paragraph', 2, '{"text":"Kafe, havalimanı veya ortak alanlardaki açık Wi-Fi ağlarında ağ trafiği diğer katılımcılarca izlenebilir veya aynı adda sahte erişim noktaları açılabilir. Hassas işlemler için mobil hücresel veri veya güvenilir kurumsal VPN kullanmak, cihazda otomatik Wi-Fi bağlanma özelliğini kapatmak ve tarayıcı sertifika uyarılarını asla geçersiz kılmamak temel korunma önlemleridir."}'::jsonb),
  ('blk-beun-sec-m2-l2-3', 'lesson-beun-sec-m2-l2', 'steps', 3, '{"steps":[{"title":"1. Bağlantıyı Doğrula","description":"Ortak ağın resmi adını görevliden teyit et, açık ağlarda otomatik bağlanmayı kapat."},{"title":"2. Şifreli Kanal Kullan","description":"Yalnızca HTTPS kullanan sayfalarda oturum aç; tarayıcı sertifika hatası verirse işlemi durdur."},{"title":"3. İkinci Kanaldan Teyit Et","description":"Parola veya para/bilgi isteyen mesajları telefon veya resmi portal üzerinden ayrı kanaldan doğrula."}]}'::jsonb),
  ('blk-beun-sec-m2-l2-4', 'lesson-beun-sec-m2-l2', 'practice', 4, '{"objective":"Üç örnek e-posta/bağlantı senaryosunu phishing göstergelerine göre inceleyip güvenli eylem adımlarını yazmak.","requirements":["Her örnekte kayıtlı alan adını, gönderici tutarlılığını ve aciliyet dilini değerlendirin.","Tarayıcı sertifika uyarısı alındığında neden ''Yine de devam et'' seçilmemesi gerektiğini açıklayın.","Şüpheli iletinin kurumsal bilgi işlem birimine nasıl bildirileceğini not edin."],"deliverables":["Kişisel phishing ve ortak ağ doğrulama rehberi"]}'::jsonb),
  ('blk-beun-sec-m2-l2-5', 'lesson-beun-sec-m2-l2', 'callout', 5, '{"title":"Özet","text":"Ortak ağlarda hassas oturum açmaktan kaçınmak, HTTPS sertifika uyarılarına uymak ve şüpheli talepleri ayrı kanaldan teyit etmek dijital güvenliği güçlendirir."}'::jsonb),
  ('blk-beun-sec-m2-l2-6', 'lesson-beun-sec-m2-l2', 'callout', 6, '{"title":"Kaynaklar","text":"CISA Güvenli İnternet Alışkanlıkları: https://www.cisa.gov/secure-our-world"}'::jsonb),
  ('blk-beun-sec-m2-l2-7', 'lesson-beun-sec-m2-l2', 'youtube', 7, '{"videoId":"sg0kQYvTlnc","title":"How to Avoid Phishing! (We Can Secure Our World)"}'::jsonb),
  ('blk-beun-sec-m2-l2-8', 'lesson-beun-sec-m2-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Halka Açık Ağlarda Savunma"}'::jsonb),
  ('blk-beun-sec-m2-l2-9', 'lesson-beun-sec-m2-l2', 'term', 9, '{"term":"MITM (aradaki adam)","definition":"Saldırganın iki taraf arasındaki trafiği dinlediği veya değiştirdiği saldırı."}'::jsonb),
  ('blk-beun-sec-m2-l2-10', 'lesson-beun-sec-m2-l2', 'term', 10, '{"term":"VPN","definition":"Trafiği şifreli bir tünelden geçirerek yerel ağ dinleyicilerine karşı gizleyen çözüm."}'::jsonb),
  ('blk-beun-sec-m2-l2-11', 'lesson-beun-sec-m2-l2', 'table', 11, '{"headers":["Risk","Azaltma","Not"],"rows":[["Açık ağda dinleme","HTTPS + VPN","HTTP asla kullanılmamalı"],["Sahte erişim noktası","Ağ adını doğrulama","Otomatik bağlanmayı kapat"],["Paylaşım açık kalması","Dosya paylaşımını kapat","Görünür cihazları azalt"]],"caption":"Halka açık ağ riskleri ve önlemleri"}'::jsonb),
  ('blk-beun-sec-m2-l2-12', 'lesson-beun-sec-m2-l2', 'knowledge_check', 12, '{"question":"Halka açık Wi-Fi’de HTTPS kullanmak neyi garanti etmez?","options":[{"label":"Bağlandığınız sitenin güvenilir olduğunu","correct":true},{"label":"Trafiğin şifreli taşındığını","correct":false},{"label":"Aradaki dinleyicinin içeriği okuyamamasını","correct":false}],"explanation":"HTTPS kanalı korur; sahte site yine sertifika alabilir. Alan adı ve site güvenilirliği ayrıca doğrulanmalı."}'::jsonb),
  ('blk-beun-sec-m2-l2-13', 'lesson-beun-sec-m2-l2', 'warning', 13, '{"title":"“Ücretsiz Wi-Fi” için sahte erişim noktaları","text":"Havalimanı veya kafe adıyla birebir aynı görünen sahte ağlar parola toplar. Görevliye ağ adını sorun, otomatik bağlanmayı kapatın."}'::jsonb),
  ('blk-beun-sec-m2-l2-14', 'lesson-beun-sec-m2-l2', 'expandable', 14, '{"title":"Captive portal tuzakları","text":"Giriş sayfası isteyen portallar parola veya kart bilgisi isteyebilir. Gerçek portal genellikle yalnızca kabul onayı ister; hassas bilgi girmeyin."}'::jsonb),
  ('blk-beun-sec-m2-l2-15', 'lesson-beun-sec-m2-l2', 'summary', 15, '{"points":["Halka açık ağlarda trafik dinlenebilir.","HTTPS ve VPN koruma sağlar; HTTP’den kaçının.","Sahte erişim noktalarına karşı ağ adını doğrulayın.","Dosya paylaşımını kapatın."]}'::jsonb),
  ('blk-beun-sec-m2-l2-16', 'lesson-beun-sec-m2-l2', 'references', 16, '{"items":[{"title":"CISA — Halka Açık Wi-Fi Güvenliği","url":"https://www.cisa.gov/secure-our-world/public-wifi"},{"title":"OWASP — Transport Layer Protection","url":"https://owasp.org/www-project-top-ten/"}]}'::jsonb),
  ('blk-beun-sec-m3-l1-1', 'lesson-beun-sec-m3-l1', 'heading', 1, '{"level":1,"text":"Veri Gizliliği, En Az Yetki ve Güvenlik Güncellemeleri"}'::jsonb),
  ('blk-beun-sec-m3-l1-2', 'lesson-beun-sec-m3-l1', 'paragraph', 2, '{"text":"En az yetki (least privilege) ilkesi, her kullanıcıya veya uygulamaya yalnızca görevini yapması için kesinlikle gereken erişimin verilmesini öngörür. Bir hesap makinesi uygulamasının rehber veya konum iznine ihtiyacı yoktur. Benzer şekilde işletim sistemi, tarayıcı ve uygulama güncellemelerini geciktirmeden yüklemek, kamuya açıklanmış güvenlik açıklarının istismar edilmesini önler."}'::jsonb),
  ('blk-beun-sec-m3-l1-3', 'lesson-beun-sec-m3-l1', 'bullets', 3, '{"points":["Mobil uygulamalarda kamera, mikrofon ve konum izinlerini ''Yalnızca uygulamayı kullanırken'' olarak sınırlandırın.","İşletim sistemi ve tarayıcı için otomatik güvenlik güncellemelerini açık tutun.","Kişisel verilerin (T.C. kimlik, adres, finans bilgisi) yalnızca gerekli ve güvenilir platformlarla paylaşılmasına dikkat edin."]}'::jsonb),
  ('blk-beun-sec-m3-l1-4', 'lesson-beun-sec-m3-l1', 'callout', 4, '{"title":"Özet","text":"Gereksiz uygulama izinlerini kaldırmak ve güvenlik yamalarını zamanında uygulamak, saldırı yüzeyini en pratik biçimde daraltır."}'::jsonb),
  ('blk-beun-sec-m3-l1-5', 'lesson-beun-sec-m3-l1', 'callout', 5, '{"title":"Kaynaklar","text":"KVKK Kişisel Verileri Koruma Rehberleri: https://www.kvkk.gov.tr/ | OWASP Mobil Güvenlik Temelleri: https://mas.owasp.org/"}'::jsonb),
  ('blk-beun-sec-m3-l1-6', 'lesson-beun-sec-m3-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: En Az Yetki ve Güncelleme Disiplini"}'::jsonb),
  ('blk-beun-sec-m3-l1-7', 'lesson-beun-sec-m3-l1', 'term', 7, '{"term":"En az yetki ilkesi","definition":"Her kullanıcı ve uygulamanın yalnızca görevini yapmak için gereken en dar izinlere sahip olması."}'::jsonb),
  ('blk-beun-sec-m3-l1-8', 'lesson-beun-sec-m3-l1', 'term', 8, '{"term":"CVE","definition":"Kamuya açık güvenlik açığı kaydı. Güncellemeler bu kayıtlı açıkları kapatır."}'::jsonb),
  ('blk-beun-sec-m3-l1-9', 'lesson-beun-sec-m3-l1', 'table', 9, '{"headers":["İzin","Neden dar tutulur","Örnek"],"rows":[["Konum","Gereksiz takip riski","Yalnızca kullanım anında"],["Kamera/Mikrofon","Gizli kayıt riski","Uygulama içinde sor"],["Kişiler","Veri sızıntısı","Gerekmiyorsa reddet"]],"caption":"Mobil izinlerin daraltılması"}'::jsonb),
  ('blk-beun-sec-m3-l1-10', 'lesson-beun-sec-m3-l1', 'knowledge_check', 10, '{"question":"Bir uygulama yalnızca hesapları düzenlemek için kullanılıyorsa hangi ilke geçerlidir?","options":[{"label":"En az yetki: yalnızca gerekli izinler verilmeli","correct":true},{"label":"Tüm izinler verilmeli ki sorun çıkmasın","correct":false},{"label":"İzinler önemsizdir","correct":false}],"explanation":"En az yetki ilkesi, gereksiz izinlerin saldırı yüzeyini artırmasını engeller."}'::jsonb),
  ('blk-beun-sec-m3-l1-11', 'lesson-beun-sec-m3-l1', 'warning', 11, '{"title":"Kaynağı bilinmeyen uygulama yüklemek","text":"Resmî mağaza dışından yüklenen uygulamalar güncelleme almaz ve kötü amaçlı olabilir. Yalnızca güvenilir kaynaklardan yükleyin."}'::jsonb),
  ('blk-beun-sec-m3-l1-12', 'lesson-beun-sec-m3-l1', 'expandable', 12, '{"title":"Otomatik güncelleme dengesi","text":"İşletim sistemi ve tarayıcı otomatik güncellemesi açık olmalıdır. Kurumsal ortamda test edilmiş sürüm halkası kullanılır; kişisel cihazda en kısa sürede yamayı uygulamak riski azaltır."}'::jsonb),
  ('blk-beun-sec-m3-l1-13', 'lesson-beun-sec-m3-l1', 'summary', 13, '{"points":["En az yetki ilkesi saldırı yüzeyini küçültür.","Güncellemeler bilinen açıkları kapatır.","Bilinmeyen kaynaklardan uygulama yüklemeyin.","Otomatik güncellemeyi açık tutun."]}'::jsonb),
  ('blk-beun-sec-m3-l1-14', 'lesson-beun-sec-m3-l1', 'references', 14, '{"items":[{"title":"CISA — Yazılımınızı Güncelleyin","url":"https://www.cisa.gov/secure-our-world/update-your-software"},{"title":"OWASP Top 10 — Güvenlik Yapılandırma Hataları","url":"https://owasp.org/www-project-top-ten/"}]}'::jsonb),
  ('blk-beun-sec-m3-l2-1', 'lesson-beun-sec-m3-l2', 'heading', 1, '{"level":1,"text":"Final Uygulaması: 3-2-1 Yedekleme ve Savunma Kontrol Listesi"}'::jsonb),
  ('blk-beun-sec-m3-l2-2', 'lesson-beun-sec-m3-l2', 'paragraph', 2, '{"text":"Donanım arızası, cihaz kaybı veya fidye yazılımı (ransomware) durumunda tez, proje ve önemli belgelerinizi kaybetmemenin altın kuralı 3-2-1 yedekleme stratejisidir: verinizin toplam 3 kopyası olmalı, bunlar en az 2 farklı depolama ortamında tutulmalı ve 1 kopya cihazdan bağımsız (çevrimdışı veya sürüm geçmişli bulut) ortamda saklanmalıdır. Ayrıca yedeklerin gerçekten geri yüklenebildiği düzenli test edilmelidir."}'::jsonb),
  ('blk-beun-sec-m3-l2-3', 'lesson-beun-sec-m3-l2', 'steps', 3, '{"steps":[{"title":"Kimlik Denetimi","description":"Benzersiz parolalar, parola yöneticisi ve tüm ana hesaplarda MFA aktif."},{"title":"Cihaz & Yazılım","description":"Ekran kilidi, tam disk şifreleme ve otomatik güvenlik güncellemeleri açık."},{"title":"Gizlilik & İzinler","description":"Kullanılmayan uygulamalar kaldırıldı, konum/kamera izinleri kısıtlandı."},{"title":"3-2-1 Yedekleme","description":"Kritik belgeler için 3 kopya, 2 ortam, 1 dış/çevrimdışı kopya ve geri yükleme testi."}]}'::jsonb),
  ('blk-beun-sec-m3-l2-4', 'lesson-beun-sec-m3-l2', 'practice', 4, '{"objective":"Kişisel bilgisayar ve telefonunuz için 4 başlıklı savunma odaklı güvenlik kontrol listesi oluşturup uygulamak.","requirements":["Kimlik/MFA, güncelleme, gizlilik izinleri ve 3-2-1 yedekleme başlıklarını kapsayın.","Her madde için ''Tamamlandı'' veya ''Planlandı'' durumu ve periyodik gözden geçirme tarihi ekleyin.","Yedeklediğiniz örnek bir test dosyasını geri yükleyerek yedeğin çalıştığını doğrulayın."],"deliverables":["Uygulanmış kişisel savunma odaklı güvenlik kontrol listesi"]}'::jsonb),
  ('blk-beun-sec-m3-l2-5', 'lesson-beun-sec-m3-l2', 'callout', 5, '{"title":"Özet","text":"Savunma derinliği tek bir araca değil; kimlik güvenliği, güncel yazılım, en az yetki ve test edilmiş 3-2-1 yedekleme alışkanlıklarının bütününe dayanır."}'::jsonb),
  ('blk-beun-sec-m3-l2-6', 'lesson-beun-sec-m3-l2', 'callout', 6, '{"title":"Kaynaklar","text":"CISA Yedekleme ve Fidye Yazılımı Savunma Rehberi: https://www.cisa.gov/stopransomware"}'::jsonb),
  ('blk-beun-sec-m3-l2-7', 'lesson-beun-sec-m3-l2', 'youtube', 7, '{"videoId":"WJzsX32qMJY","title":"3‑2‑1 Backup Rule Explained: Protect Your Data from Disaster"}'::jsonb),
  ('blk-beun-sec-m3-l2-8', 'lesson-beun-sec-m3-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: 3-2-1 Kuralını Uygulamak"}'::jsonb),
  ('blk-beun-sec-m3-l2-9', 'lesson-beun-sec-m3-l2', 'term', 9, '{"term":"3-2-1 kuralı","definition":"En az 3 kopya, 2 farklı ortam, 1 kopya çevrimdışı/başka konumda."}'::jsonb),
  ('blk-beun-sec-m3-l2-10', 'lesson-beun-sec-m3-l2', 'term', 10, '{"term":"Değiştirilemez yedek","definition":"Belirli süre silinemeyen/üzerine yazılamayan yedek kopya; fidye yazılımına karşı direnç sağlar."}'::jsonb),
  ('blk-beun-sec-m3-l2-11', 'lesson-beun-sec-m3-l2', 'table', 11, '{"headers":["Kopya","Ortam","Amaç"],"rows":[["1","Cihaz","Günlük çalışma"],["2","Yerel harici disk/NAS","Hızlı geri dönüş"],["3","Çevrimdışı/bulut","Cihaz kaybı ve fidye yazılımı"]],"caption":"3-2-1 yedekleme yerleşimi"}'::jsonb),
  ('blk-beun-sec-m3-l2-12', 'lesson-beun-sec-m3-l2', 'knowledge_check', 12, '{"question":"3-2-1 kuralındaki “1” neyi ifade eder?","options":[{"label":"En az bir kopyanın çevrimdışı veya ayrı konumda olması","correct":true},{"label":"Yedeklerin yılda bir kez alınması","correct":false},{"label":"Yalnızca tek cihaz kullanılması","correct":false}],"explanation":"Bir kopya çevrimdışı olmalı ki fidye yazılımı ona ulaşamasın."}'::jsonb),
  ('blk-beun-sec-m3-l2-13', 'lesson-beun-sec-m3-l2', 'warning', 13, '{"title":"Geri dönüşü test edilmeyen yedek","text":"Yedeğin var olması yeterli değildir; düzenli geri dönüş testi olmayan yedek güvenilir değildir. Ayda bir küçük dosya geri yükleme denemesi yapın."}'::jsonb),
  ('blk-beun-sec-m3-l2-14', 'lesson-beun-sec-m3-l2', 'expandable', 14, '{"title":"Fidye yazılımına dirençli saklama","text":"Yedek diski normalde bağlı değilse sadece yedekleme anında bağlanmalı. Bulut tarafında sürümleme ve nesne kilidi (object lock) aktif edilerek silme/şifreleme engellenir."}'::jsonb),
  ('blk-beun-sec-m3-l2-15', 'lesson-beun-sec-m3-l2', 'summary', 15, '{"points":["3-2-1 üç kopya, iki ortam ve bir çevrimdışı kopya ister.","Değiştirilemez yedek fidye yazılımına direnir.","Yedek ancak geri dönüş testiyle güvenilirdir.","Kritik veriyi otomatik ve düzenli yedekleyin."]}'::jsonb),
  ('blk-beun-sec-m3-l2-16', 'lesson-beun-sec-m3-l2', 'references', 16, '{"items":[{"title":"CISA — Verilerinizi Yedekleyin","url":"https://www.cisa.gov/secure-our-world/back-up-your-data"},{"title":"CISA — Fidye Yazılımı Rehberi","url":"https://www.cisa.gov/stopransomware"}]}'::jsonb),
  ('blk-beun-ai-m1-l1-1', 'lesson-beun-ai-m1-l1', 'heading', 1, '{"level":1,"text":"Yapay Zekâ, Makine Öğrenmesi ve Kural Tabanlı Sistemler"}'::jsonb),
  ('blk-beun-ai-m1-l1-2', 'lesson-beun-ai-m1-l1', 'paragraph', 2, '{"text":"Geleneksel kural tabanlı programlarda geliştirici tüm karar koşullarını (if/else) açıkça yazar. Makine öğrenmesinde (ML) ise sisteme çok sayıda örnek veri verilir ve algoritma bu verilerdeki istatistiksel örüntüleri öğrenerek yeni girdiler için tahmin üretir. Derin öğrenme (Deep Learning), çok katmanlı yapay sinir ağlarını kullanan bir makine öğrenmesi alt dalıdır; büyük dil modelleri (LLM) ise bu yaklaşımla metin dizilerini olasılıksal olarak modeller."}'::jsonb),
  ('blk-beun-ai-m1-l1-3', 'lesson-beun-ai-m1-l1', 'bullets', 3, '{"points":["Denetimli öğrenme (Supervised): Etiketli örneklerle öğrenir (ör. spam sınıflandırma, ev fiyatı tahmini).","Denetimsiz öğrenme (Unsupervised): Etiketsiz veride doğal grupları veya örüntüleri bulur (ör. kümeleme).","Her problem yapay zekâ gerektirmez: kesin ve değişmez kurallı işlerde (ör. vergi hesaplama) klasik kod daha doğru ve şeffaftır."]}'::jsonb),
  ('blk-beun-ai-m1-l1-4', 'lesson-beun-ai-m1-l1', 'callout', 4, '{"title":"Özet","text":"Makine öğrenmesi kesin kurallar yerine veriden olasılıksal örüntüler öğrenir; bu nedenle çıktıları her zaman belirli bir hata payı taşır."}'::jsonb),
  ('blk-beun-ai-m1-l1-5', 'lesson-beun-ai-m1-l1', 'callout', 5, '{"title":"Kaynaklar","text":"Google Machine Learning Crash Course: https://developers.google.com/machine-learning/crash-course"}'::jsonb),
  ('blk-beun-ai-m1-l1-6', 'lesson-beun-ai-m1-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: Yaklaşımları Ayırt Etmek"}'::jsonb),
  ('blk-beun-ai-m1-l1-7', 'lesson-beun-ai-m1-l1', 'term', 7, '{"term":"Model","definition":"Veriden örüntü öğrenen ve girdiye çıktı üreten matematiksel yapı."}'::jsonb),
  ('blk-beun-ai-m1-l1-8', 'lesson-beun-ai-m1-l1', 'term', 8, '{"term":"Özellik (feature) / etiket (label)","definition":"Modelin girdisi olarak kullanılan ölçülebilir değişkenler ve tahmin edilmek istenen hedef değer."}'::jsonb),
  ('blk-beun-ai-m1-l1-9', 'lesson-beun-ai-m1-l1', 'table', 9, '{"headers":["Yaklaşım","Veri ihtiyacı","Örnek"],"rows":[["Kural tabanlı","Az","Vergi dilimi hesaplama"],["Makine öğrenmesi","Örnek veri","Spam sınıflandırma"],["Derin öğrenme","Büyük veri","Görüntü tanıma"]],"caption":"Probleme göre çözüm yaklaşımı"}'::jsonb),
  ('blk-beun-ai-m1-l1-10', 'lesson-beun-ai-m1-l1', 'knowledge_check', 10, '{"question":"Kuralları açıkça bilinen bir hesaplama için hangi yaklaşım genellikle daha uygundur?","options":[{"label":"Kural tabanlı yazılım","correct":true},{"label":"Derin öğrenme modeli","correct":false},{"label":"Kümeleme","correct":false}],"explanation":"Kurallar nettir ve veri azsa deterministik kural tabanlı çözüm daha güvenilirdir."}'::jsonb),
  ('blk-beun-ai-m1-l1-11', 'lesson-beun-ai-m1-l1', 'warning', 11, '{"title":"Her otomasyonu “yapay zekâ” saymak","text":"Sabit kurallarla çalışan otomasyon makine öğrenmesi değildir. Terimleri doğru kullanmak, beklentileri ve risk değerlendirmesini doğru kurmayı sağlar."}'::jsonb),
  ('blk-beun-ai-m1-l1-12', 'lesson-beun-ai-m1-l1', 'expandable', 12, '{"title":"Gözetimli ve gözetimsiz öğrenme","text":"Etiketli veriyle eğitim gözetimli öğrenmedir (sınıflandırma, regresyon). Etiketsiz veride yapı arayan yaklaşım gözetimsizdir (kümeleme). Pekiştirmeli öğrenme ise ödül sinyaliyle deneme yanılma yapar."}'::jsonb),
  ('blk-beun-ai-m1-l1-13', 'lesson-beun-ai-m1-l1', 'summary', 13, '{"points":["Kural tabanlı sistemler açık mantıkla çalışır, veri gerektirmez.","Makine öğrenmesi örneklerden örüntü öğrenir.","Derin öğrenme büyük veri ve karmaşık örüntüler için uygundur.","Terimleri doğru kullanmak risk değerlendirmesini doğru kurar."]}'::jsonb),
  ('blk-beun-ai-m1-l1-14', 'lesson-beun-ai-m1-l1', 'references', 14, '{"items":[{"title":"Google — Machine Learning Crash Course","url":"https://developers.google.com/machine-learning/crash-course"},{"title":"scikit-learn — Kullanıcı Rehberi","url":"https://scikit-learn.org/stable/user_guide.html"}]}'::jsonb),
  ('blk-beun-ai-m1-l2-1', 'lesson-beun-ai-m1-l2', 'heading', 1, '{"level":1,"text":"Uygulama: Doğru Problem Türünü Seçme"}'::jsonb),
  ('blk-beun-ai-m1-l2-2', 'lesson-beun-ai-m1-l2', 'paragraph', 2, '{"text":"Makine öğrenmesinde başarı, algoritmayı seçmeden önce problemin çıktısını doğru tanımlamakla başlar. Çıktı belirli kategorilerden biri ise sınıflandırma (classification), sürekli bir sayısal değer ise regresyon (regression), elimizde hiç etiket yoksa ve benzer kayıtları gruplamak istiyorsak kümeleme (clustering) problemi söz konusudur."}'::jsonb),
  ('blk-beun-ai-m1-l2-3', 'lesson-beun-ai-m1-l2', 'code', 3, '{"language":"python","filename":"basit_esik_siniflandirici.py","code":"def risk_siniflandir(devamsizlik_orani: float) -> str:\n    # Basit kural tabanlı başlangıç (baseline) karşılaştırması\n    if devamsizlik_orani >= 0.30:\n        return \"Yüksek Risk\"\n    return \"Normal\"\n\nfor oran in [0.10, 0.32, 0.25]:\n    print(f\"Oran {oran:.0%} -> {risk_siniflandir(oran)}\")"}'::jsonb),
  ('blk-beun-ai-m1-l2-4', 'lesson-beun-ai-m1-l2', 'practice', 4, '{"objective":"Dört farklı kampüs senaryosu için uygun öğrenme türünü ve gerekli etiketli/etiketsiz veriyi belirlemek.","requirements":["Yemekhane günlük porsiyon tahmini (regresyon) ve e-posta spam tespiti (sınıflandırma) için girdi özelliklerini yazın.","Etiketsiz öğrenci kulübü ilgi alanı gruplaması için neden kümeleme seçildiğini açıklayın.","Klasik kural tabanlı kodun ML''den daha uygun olduğu bir örnek (ör. mezuniyet kredi kontrolü) ekleyin."],"deliverables":["4 senaryoluk problem eşleştirme tablosu"]}'::jsonb),
  ('blk-beun-ai-m1-l2-5', 'lesson-beun-ai-m1-l2', 'callout', 5, '{"title":"Özet","text":"Kategori tahmini sınıflandırma, sayısal değer tahmini regresyon, etiketsiz gruplama ise kümelemedir; kesin kuralı olan işler için gereksiz yere ML kullanılmaz."}'::jsonb),
  ('blk-beun-ai-m1-l2-6', 'lesson-beun-ai-m1-l2', 'callout', 6, '{"title":"Kaynaklar","text":"Scikit-learn Algoritma Seçim Rehberi: https://scikit-learn.org/stable/machine_learning_map.html"}'::jsonb),
  ('blk-beun-ai-m1-l2-7', 'lesson-beun-ai-m1-l2', 'youtube', 7, '{"videoId":"4RixMPF4xis","title":"AI vs Machine Learning"}'::jsonb),
  ('blk-beun-ai-m1-l2-8', 'lesson-beun-ai-m1-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Problem Türünü Doğru Seçmek"}'::jsonb),
  ('blk-beun-ai-m1-l2-9', 'lesson-beun-ai-m1-l2', 'term', 9, '{"term":"Sınıflandırma","definition":"Girdiyi önceden tanımlı kategorilerden birine atama (ör. spam/değil)."}'::jsonb),
  ('blk-beun-ai-m1-l2-10', 'lesson-beun-ai-m1-l2', 'term', 10, '{"term":"Regresyon","definition":"Sürekli sayısal bir değer tahmini (ör. fiyat, sıcaklık)."}'::jsonb),
  ('blk-beun-ai-m1-l2-11', 'lesson-beun-ai-m1-l2', 'table', 11, '{"headers":["Senaryo","Problem türü","Hedef"],"rows":[["E-posta spam mı","Sınıflandırma","Kategori"],["Ev fiyatı tahmini","Regresyon","Sürekli sayı"],["Müşteri segmentleri","Kümeleme","Grup"]],"caption":"Senaryo → problem türü eşlemesi"}'::jsonb),
  ('blk-beun-ai-m1-l2-12', 'lesson-beun-ai-m1-l2', 'knowledge_check', 12, '{"question":"“Yarın hava sıcaklığını derece olarak tahmin et” hangi problem türüdür?","options":[{"label":"Regresyon","correct":true},{"label":"Sınıflandırma","correct":false},{"label":"Kümeleme","correct":false}],"explanation":"Sürekli sayısal çıktı tahmini regresyondur."}'::jsonb),
  ('blk-beun-ai-m1-l2-13', 'lesson-beun-ai-m1-l2', 'warning', 13, '{"title":"Sürekli hedefi sınıflandırma sanmak","text":"Fiyat gibi sürekli bir değeri kategorilere bölmek bilgi kaybına yol açar. Hedef değişkenin sürekli mi kategorik mi olduğunu önce netleştirin."}'::jsonb),
  ('blk-beun-ai-m1-l2-14', 'lesson-beun-ai-m1-l2', 'expandable', 14, '{"title":"Zaman serisi ve özel yapılar","text":"Zaman sıralı veride komşu gözlemler bağımlıdır; rastgele eğitim/test ayrımı yerine kronolojik ayrım gerekir. Aksi halde geçmişten geleceği “sızdırırsınız”."}'::jsonb),
  ('blk-beun-ai-m1-l2-15', 'lesson-beun-ai-m1-l2', 'summary', 15, '{"points":["Sınıflandırma kategorik, regresyon sayısal hedef tahmin eder.","Kümeleme etiketsiz veride grup arar.","Hedef değişkenin türü yaklaşımı belirler.","Zaman serisinde kronolojik ayrım şarttır."]}'::jsonb),
  ('blk-beun-ai-m1-l2-16', 'lesson-beun-ai-m1-l2', 'references', 16, '{"items":[{"title":"scikit-learn — Öğrenme Yöntemleri","url":"https://scikit-learn.org/stable/supervised_learning.html"},{"title":"scikit-learn — Kümeleme","url":"https://scikit-learn.org/stable/modules/clustering.html"}]}'::jsonb),
  ('blk-beun-ai-m2-l1-1', 'lesson-beun-ai-m2-l1', 'heading', 1, '{"level":1,"text":"Eğitim/Test Ayrımı, Aşırı Öğrenme ve Veri Yanlılığı"}'::jsonb),
  ('blk-beun-ai-m2-l1-2', 'lesson-beun-ai-m2-l1', 'paragraph', 2, '{"text":"Bir model eğitim verisindeki tüm örnekleri ezberlerse eğitim puanı çok yüksek çıkar ama yeni, görülmemiş verilerde başarısız olur; buna aşırı öğrenme (overfitting) denir. Bunu tespit etmek için veri kümesi baştan eğitim (train) ve ayrılmış test (test) kümelerine bölünür. Ayrıca eğitim verisi belirli grupları eksik veya taraflı temsil ediyorsa model de bu veri yanlılığını (bias) öğrenip kararlarına yansıtır."}'::jsonb),
  ('blk-beun-ai-m2-l1-3', 'lesson-beun-ai-m2-l1', 'bullets', 3, '{"points":["Veri sızıntısı (data leakage): Test kümesindeki bilginin eğitim aşamasına karışması ölçümü geçersiz kılar.","Dengesiz veri kümelerinde (ör. %99 normal, %1 dolandırıcılık) yalnızca doğruluk (accuracy) yanıltıcıdır; keskinlik (precision) ve duyarlılık (recall) birlikte incelenmelidir.","Veri kalitesi, model mimarisinden çoğu zaman daha belirleyicidir."]}'::jsonb),
  ('blk-beun-ai-m2-l1-4', 'lesson-beun-ai-m2-l1', 'callout', 4, '{"title":"Özet","text":"Gerçek genelleme başarısı yalnızca eğitimde hiç görülmemiş ayrılmış test kümesinde ölçülür; dengesiz verilerde accuracy tek başına yeterli değildir."}'::jsonb),
  ('blk-beun-ai-m2-l1-5', 'lesson-beun-ai-m2-l1', 'callout', 5, '{"title":"Kaynaklar","text":"Scikit-learn Model Değerlendirme: https://scikit-learn.org/stable/modules/model_evaluation.html"}'::jsonb),
  ('blk-beun-ai-m2-l1-6', 'lesson-beun-ai-m2-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: Genelleme ve Sızıntı"}'::jsonb),
  ('blk-beun-ai-m2-l1-7', 'lesson-beun-ai-m2-l1', 'term', 7, '{"term":"Aşırı öğrenme (overfitting)","definition":"Modelin eğitim verisini ezberleyip yeni veride başarısız olması."}'::jsonb),
  ('blk-beun-ai-m2-l1-8', 'lesson-beun-ai-m2-l1', 'term', 8, '{"term":"Veri sızıntısı (leakage)","definition":"Test bilgisinin eğitim sürecine karışması; metrikleri gerçekçi olmayan biçimde yükseltir."}'::jsonb),
  ('blk-beun-ai-m2-l1-9', 'lesson-beun-ai-m2-l1', 'table', 9, '{"headers":["Belirti","Olası neden","Çözüm"],"rows":[["Eğitim doğruluğu yüksek, test düşük","Aşırı öğrenme","Basitleştirme, düzenlileştirme"],["Test doğruluğu şüpheli yüksek","Veri sızıntısı","Ayrımı baştan düzgün kur"],["Her iki metrik de düşük","Yetersiz öğrenme","Daha iyi özellik/model"]],"caption":"Model performansı teşhis tablosu"}'::jsonb),
  ('blk-beun-ai-m2-l1-10', 'lesson-beun-ai-m2-l1', 'knowledge_check', 10, '{"question":"Ayrı test kümesi kullanmanın temel amacı nedir?","options":[{"label":"Modelin görmediği veride genellemesini ölçmek","correct":true},{"label":"Eğitimi hızlandırmak","correct":false},{"label":"Veri boyutunu artırmak","correct":false}],"explanation":"Test kümesi, modelin ezberleyip ezberlemediğini görünmeyen veride ölçer."}'::jsonb),
  ('blk-beun-ai-m2-l1-11', 'lesson-beun-ai-m2-l1', 'warning', 11, '{"title":"Bölmeden önce tüm veri üzerinde ön işleme yapmak","text":"Ölçekleme veya eksik değer doldurmayı tüm veri üzerinde yapıp sonra bölmek sızıntı yaratır. Ön işleme yalnızca eğitim kümesinde öğrenilmeli, teste uygulanmalıdır."}'::jsonb),
  ('blk-beun-ai-m2-l1-12', 'lesson-beun-ai-m2-l1', 'expandable', 12, '{"title":"Çapraz doğrulama","text":"Veri azsa k-katlı çapraz doğrulama her katı sırayla test ederek daha güvenilir performans tahmini verir. Sonuç, tek bir bölmeye bağlı şansı azaltır."}'::jsonb),
  ('blk-beun-ai-m2-l1-13', 'lesson-beun-ai-m2-l1', 'summary', 13, '{"points":["Test kümesi genellemeyi ölçer.","Aşırı öğrenme eğitimde iyi, testte kötü sonuçtur.","Ön işleme eğitim kümesinde öğrenilmeli.","Çapraz doğrulama güvenilir tahmin sağlar."]}'::jsonb),
  ('blk-beun-ai-m2-l1-14', 'lesson-beun-ai-m2-l1', 'references', 14, '{"items":[{"title":"scikit-learn — Model Seçimi ve Değerlendirme","url":"https://scikit-learn.org/stable/model_selection.html"},{"title":"Google — Overfitting ve Regularization","url":"https://developers.google.com/machine-learning/crash-course/regularization-for-simplicity"}]}'::jsonb),
  ('blk-beun-ai-m2-l2-1', 'lesson-beun-ai-m2-l2', 'heading', 1, '{"level":1,"text":"Uygulama: Hata Matrisi ve Metrik Yorumlama"}'::jsonb),
  ('blk-beun-ai-m2-l2-2', 'lesson-beun-ai-m2-l2', 'paragraph', 2, '{"text":"Tıbbi tarama veya güvenlik alarmı gibi alanlarda gerçek bir riski kaçırmak (Yanlış Negatif — FN) çok maliyetliyken, spam filtresinde önemli bir e-postayı yanlışlıkla spam saymak (Yanlış Pozitif — FP) kullanıcıyı mağdur eder. Bu nedenle hata matrisini (confusion matrix) okuyup alana uygun metriği seçmek şarttır."}'::jsonb),
  ('blk-beun-ai-m2-l2-3', 'lesson-beun-ai-m2-l2', 'code', 3, '{"language":"python","filename":"metrik_hesapla.py","code":"tp, fp, fn, tn = 18, 2, 5, 75\n\naccuracy = (tp + tn) / (tp + fp + fn + tn)\nprecision = tp / (tp + fp)\nrecall = tp / (tp + fn)\n\nprint(f\"Accuracy: {accuracy:.2f} | Precision: {precision:.2f} | Recall: {recall:.2f}\")"}'::jsonb),
  ('blk-beun-ai-m2-l2-4', 'lesson-beun-ai-m2-l2', 'practice', 4, '{"objective":"Verilen bir hata matrisinde precision ve recall değerlerini hesaplayıp hangi hatanın daha kritik olduğunu gerekçelendirmek.","requirements":["Yukarıdaki Python örneğinde FN değerini 5''ten 15''e çıkarıp recall değişimini gözlemleyin.","Eğitim puanı %99, test puanı %62 olan bir modelde hangi sorunun yaşandığını açıklayın.","Veri yanlılığına yol açabilecek bir örnekleme hatasını 2 cümleyle özetleyin."],"deliverables":["Hesaplanmış metrik sonuçları ve kısa yorum notu"]}'::jsonb),
  ('blk-beun-ai-m2-l2-5', 'lesson-beun-ai-m2-l2', 'callout', 5, '{"title":"Özet","text":"Precision yanlış alarmları, recall ise kaçırılan pozitif vakaları ölçer; değerlendirme metriği her zaman uygulamanın gerçek risk profiline göre seçilmelidir."}'::jsonb),
  ('blk-beun-ai-m2-l2-6', 'lesson-beun-ai-m2-l2', 'callout', 6, '{"title":"Kaynaklar","text":"Google ML — Sınıflandırma Metrikleri: https://developers.google.com/machine-learning/crash-course/classification/accuracy-precision-recall"}'::jsonb),
  ('blk-beun-ai-m2-l2-7', 'lesson-beun-ai-m2-l2', 'youtube', 7, '{"videoId":"0RT2Q0qwXSA","title":"Overfitting, Underfitting, and Bad Data Are Ruining Your Predictive Models"}'::jsonb),
  ('blk-beun-ai-m2-l2-8', 'lesson-beun-ai-m2-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Metrikleri Doğru Okumak"}'::jsonb),
  ('blk-beun-ai-m2-l2-9', 'lesson-beun-ai-m2-l2', 'term', 9, '{"term":"Precision","definition":"Pozitif diye işaretlenenlerin ne kadarının gerçekten pozitif olduğu."}'::jsonb),
  ('blk-beun-ai-m2-l2-10', 'lesson-beun-ai-m2-l2', 'term', 10, '{"term":"Recall (duyarlılık)","definition":"Gerçek pozitiflerin ne kadarının yakalandığı."}'::jsonb),
  ('blk-beun-ai-m2-l2-11', 'lesson-beun-ai-m2-l2', 'table', 11, '{"headers":["Metrik","Formül","Ne zaman öncelikli"],"rows":[["Precision","TP / (TP + FP)","Yanlış alarm maliyetliyse"],["Recall","TP / (TP + FN)","Kaçırma maliyetliyse"],["F1","2PR / (P + R)","Denge gerektiğinde"]],"caption":"Precision, recall ve F1"}'::jsonb),
  ('blk-beun-ai-m2-l2-12', 'lesson-beun-ai-m2-l2', 'knowledge_check', 12, '{"question":"Bir hastalık taramasında hasta kişilerin kaçırılmaması kritikse hangi metrik önceliklidir?","options":[{"label":"Recall","correct":true},{"label":"Precision","correct":false},{"label":"Doğruluk (accuracy)","correct":false}],"explanation":"Kaçırma maliyeti yüksekse recall (duyarlılık) önceliklidir."}'::jsonb),
  ('blk-beun-ai-m2-l2-13', 'lesson-beun-ai-m2-l2', 'warning', 13, '{"title":"Dengesiz veride yalnızca doğruluk (accuracy) kullanmak","text":"%95 negatif sınıftan oluşan veride her şeye “negatif” diyen model %95 doğruluk gösterir ama işe yaramaz. Precision, recall ve F1 birlikte okunmalıdır."}'::jsonb),
  ('blk-beun-ai-m2-l2-14', 'lesson-beun-ai-m2-l2', 'expandable', 14, '{"title":"ROC-AUC ve PR-AUC","text":"Sınıf dengesi bozukken precision-recall eğrisi (PR-AUC) ROC-AUC’tan daha bilgilendirici olabilir çünkü negatiflerin baskınlığından daha az etkilenir."}'::jsonb),
  ('blk-beun-ai-m2-l2-15', 'lesson-beun-ai-m2-l2', 'summary', 15, '{"points":["Precision yanlış alarmı, recall kaçırmayı ölçer.","Hata maliyetine göre metrik seçin.","Dengesiz veride accuracy tek başına yanıltır.","F1 iki metriği dengeler."]}'::jsonb),
  ('blk-beun-ai-m2-l2-16', 'lesson-beun-ai-m2-l2', 'references', 16, '{"items":[{"title":"scikit-learn — Model Değerlendirme Metrikleri","url":"https://scikit-learn.org/stable/modules/model_evaluation.html"},{"title":"Google — Classification Metrikleri","url":"https://developers.google.com/machine-learning/crash-course/classification/true-false-positive-negative"}]}'::jsonb),
  ('blk-beun-ai-m3-l1-1', 'lesson-beun-ai-m3-l1', 'heading', 1, '{"level":1,"text":"Üretken Yapay Zekâ, Halüsinasyonlar ve Kaynak Doğrulama"}'::jsonb),
  ('blk-beun-ai-m3-l1-2', 'lesson-beun-ai-m3-l1', 'paragraph', 2, '{"text":"Üretken yapay zekâ modelleri bir bilgi tabanından kesin gerçekleri aramak yerine bağlama göre olasılıksal olarak en akıcı sonraki token''ı üretir. Bu nedenle gerçekte var olmayan akademik makaleler, uydurma kanun maddeleri veya hatalı tarih/sayılar üretebilirler (halüsinasyon). Dilin akıcı ve kendinden emin olması, bilginin doğru olduğu anlamına gelmez."}'::jsonb),
  ('blk-beun-ai-m3-l1-3', 'lesson-beun-ai-m3-l1', 'bullets', 3, '{"points":["Modelin verdiği her istatistik, alıntı, yasa veya makale adını birincil resmi kaynaktan bizzat kontrol edin.","Kişisel verileri, parolaları, gizli kurumsal belgeleri veya başka kişilerin özel bilgilerini kamusal sohbet modellerine yapıştırmayın.","Akademik ödev ve raporlarda yapay zekâyı kavramı anlamak ve eleştirel soru sormak için kullanın; doğrulamadığınız çıktıyı kendi çalışmanız gibi sunmayın."]}'::jsonb),
  ('blk-beun-ai-m3-l1-4', 'lesson-beun-ai-m3-l1', 'callout', 4, '{"title":"Özet","text":"Üretken AI akıcı metin üretir ancak doğruluk garantisi vermez; nihai doğrulama ve etik sorumluluk her zaman insana aittir."}'::jsonb),
  ('blk-beun-ai-m3-l1-5', 'lesson-beun-ai-m3-l1', 'callout', 5, '{"title":"Kaynaklar","text":"OECD Yapay Zekâ İlkeleri: https://oecd.ai/en/ai-principles | NIST AI Risk Management Framework: https://www.nist.gov/itl/ai-risk-management-framework"}'::jsonb),
  ('blk-beun-ai-m3-l1-6', 'lesson-beun-ai-m3-l1', 'heading', 6, '{"level":2,"text":"Pekiştirme: Halüsinasyonu Yakalamak"}'::jsonb),
  ('blk-beun-ai-m3-l1-7', 'lesson-beun-ai-m3-l1', 'term', 7, '{"term":"Halüsinasyon","definition":"Modelin emin bir dille yanlış veya uydurma bilgi üretmesi."}'::jsonb),
  ('blk-beun-ai-m3-l1-8', 'lesson-beun-ai-m3-l1', 'term', 8, '{"term":"Grounding (dayandırma)","definition":"Yanıtı güvenilir kaynaklara bağlayarak doğrulama; retrieval-augmented generation (RAG) bu ilkeyi uygular."}'::jsonb),
  ('blk-beun-ai-m3-l1-9', 'lesson-beun-ai-m3-l1', 'table', 9, '{"headers":["İddia türü","Doğrulama adımı","Kaynak"],"rows":[["Sürüm/tarih","Resmî dokümantasyon","Ürünün kendi sitesi"],["Sayısal veri","Birincil rapor","Kurum yayını"],["Alıntı","Kaynağın tam metni","Orijinal makale"]],"caption":"İddia türüne göre doğrulama"}'::jsonb),
  ('blk-beun-ai-m3-l1-10', 'lesson-beun-ai-m3-l1', 'knowledge_check', 10, '{"question":"Bir dil modelinin ürettiği teknik bilgiyi doğrulamanın en güvenilir yolu nedir?","options":[{"label":"Resmî birincil dokümantasyonla karşılaştırmak","correct":true},{"label":"Modelden tekrar onay istemek","correct":false},{"label":"Aynı soruyu ikinci bir modele sormak","correct":false}],"explanation":"İkinci model de yanılabilir; birincil resmî kaynak esas alınmalıdır."}'::jsonb),
  ('blk-beun-ai-m3-l1-11', 'lesson-beun-ai-m3-l1', 'warning', 11, '{"title":"Akıcı ve emin üsluba güvenmek","text":"Dil modelleri yanlış bilgiyi de akıcı ve kendinden emin biçimde yazar. Üslup doğruluk kanıtı değildir; iddiaları bağımsız kaynaktan teyit edin."}'::jsonb),
  ('blk-beun-ai-m3-l1-12', 'lesson-beun-ai-m3-l1', 'expandable', 12, '{"title":"Sıcaklık (temperature) ve yaratıcılık","text":"Düşük sıcaklık daha tutarlı ve tekrarlanabilir çıktı verir; yüksek sıcaklık çeşitlilik artırır ama olgusal sapma riskini büyütebilir. Olgusal görevlerde düşük sıcaklık tercih edilir."}'::jsonb),
  ('blk-beun-ai-m3-l1-13', 'lesson-beun-ai-m3-l1', 'summary', 13, '{"points":["Halüsinasyon, emin dille sunulan yanlış bilgidir.","İddiaları birincil resmî kaynakla doğrulayın.","Akıcı üslup doğruluk kanıtı değildir.","Olgusal görevlerde düşük sıcaklık ve dayandırma kullanın."]}'::jsonb),
  ('blk-beun-ai-m3-l1-14', 'lesson-beun-ai-m3-l1', 'references', 14, '{"items":[{"title":"NIST — AI Risk Management Framework","url":"https://www.nist.gov/itl/ai-risk-management-framework"},{"title":"UNESCO — Eğitimde Üretken Yapay Zekâ Rehberi","url":"https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research"}]}'::jsonb),
  ('blk-beun-ai-m3-l2-1', 'lesson-beun-ai-m3-l2', 'heading', 1, '{"level":1,"text":"Final Uygulaması: Kaynak Doğrulamalı Öğrenme Akışı"}'::jsonb),
  ('blk-beun-ai-m3-l2-2', 'lesson-beun-ai-m3-l2', 'paragraph', 2, '{"text":"Final uygulamasında yapay zekâyı pasif bir kopyalama aracı değil, disiplinli bir öğrenme yardımcısı olarak kullanmayı pekiştiriyoruz. Herhangi bir ders konusunu özetletirken modelden açık belirsizliklerini belirtmesini isteyecek, tüm teknik iddiaları resmi dokümantasyonla (ör. Python docs, MDN, PostgreSQL docs) karşılaştıracak ve kendi cümlelerinizle doğrulanmış kısa bir çalışma notu üreteceksiniz."}'::jsonb),
  ('blk-beun-ai-m3-l2-3', 'lesson-beun-ai-m3-l2', 'steps', 3, '{"steps":[{"title":"1. Kapsamlı ve Gizlilik Güvenli İstem","description":"Kişisel veri paylaşmadan konuyu, düzeyini ve bilmediği noktada ''emin değilim'' demesini iste."},{"title":"2. İddia Listesi Çıkar","description":"Çıktıdaki tüm somut teknik iddiaları, kodları ve referansları tek tek işaretle."},{"title":"3. Birincil Kaynakla Doğrula","description":"Her iddiayı resmi dokümantasyondan teyit et; kod varsa yerel ortamda çalıştır."},{"title":"4. Kendi Notunu ve Kaynakçanı Yaz","description":"Yalnızca doğrulanmış bilgileri kendi ifadelerinle derle ve gerçek kaynak URL''lerini ekle."}]}'::jsonb),
  ('blk-beun-ai-m3-l2-4', 'lesson-beun-ai-m3-l2', 'practice', 4, '{"objective":"Seçtiğiniz bir teknik kavram için 3 iddiayı birincil resmi kaynaklarla karşılaştırarak doğrulanmış çalışma notu oluşturmak.","requirements":["En az 3 teknik iddiayı (doğru veya yanlış) resmi dokümantasyon URL''siyle eşleştirin.","Varsa tespit ettiğiniz eksik/hatalı bir ayrıntıyı ''Düzeltme Notu'' başlığında açıklayın.","Kişisel veri içermeyen ve akademik etik kurallarına uygun bir özet sunun."],"deliverables":["Birincil kaynak bağlantılı, doğrulanmış 1 sayfalık öğrenme notu"]}'::jsonb),
  ('blk-beun-ai-m3-l2-5', 'lesson-beun-ai-m3-l2', 'callout', 5, '{"title":"Özet","text":"Kaynak doğrulama, gizlilik bilinci ve eleştirel değerlendirme ile üretken yapay zekâ güvenli ve verimli bir öğrenme desteğine dönüşür."}'::jsonb),
  ('blk-beun-ai-m3-l2-6', 'lesson-beun-ai-m3-l2', 'callout', 6, '{"title":"Kaynaklar","text":"UNESCO Eğitimde Üretken Yapay Zekâ Rehberi: https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research"}'::jsonb),
  ('blk-beun-ai-m3-l2-7', 'lesson-beun-ai-m3-l2', 'youtube', 7, '{"videoId":"ZFKvTIADp0k","title":"Tuning Your AI Model to Reduce Hallucinations"}'::jsonb),
  ('blk-beun-ai-m3-l2-8', 'lesson-beun-ai-m3-l2', 'heading', 8, '{"level":2,"text":"Pekiştirme: Doğrulama Raporunu Standartlaştırmak"}'::jsonb),
  ('blk-beun-ai-m3-l2-9', 'lesson-beun-ai-m3-l2', 'term', 9, '{"term":"Birincil kaynak","definition":"Bilginin ilk ve asıl yayımlandığı kaynak (resmî dokümantasyon, standart, orijinal rapor)."}'::jsonb),
  ('blk-beun-ai-m3-l2-10', 'lesson-beun-ai-m3-l2', 'term', 10, '{"term":"Yeniden üretilebilirlik","definition":"Aynı adımların aynı sonucu verecek biçimde kayıt altına alınması."}'::jsonb),
  ('blk-beun-ai-m3-l2-11', 'lesson-beun-ai-m3-l2', 'table', 11, '{"headers":["Adım","Çıktı","Kanıt"],"rows":[["İddia listesi","Doğrulanacak maddeler","Numaralı liste"],["Kaynak eşleme","Her iddiaya URL","Birincil bağlantı"],["Değerlendirme","Doğru/Yanlış/Eksik","Kısa gerekçe"],["Düzeltme","Düzeltilmiş metin","Değişiklik notu"]],"caption":"Doğrulama raporunun dört adımı"}'::jsonb),
  ('blk-beun-ai-m3-l2-12', 'lesson-beun-ai-m3-l2', 'knowledge_check', 12, '{"question":"Doğrulama raporunda her iddia için hangisi mutlaka kayıtlı olmalıdır?","options":[{"label":"Birincil kaynak bağlantısı ve gerekçe","correct":true},{"label":"Modelin ürettiği ilk metin","correct":false},{"label":"Sohbet oturumunun süresi","correct":false}],"explanation":"İzlenebilirlik için iddia → kaynak → değerlendirme zinciri kayıtlı olmalıdır."}'::jsonb),
  ('blk-beun-ai-m3-l2-13', 'lesson-beun-ai-m3-l2', 'warning', 13, '{"title":"Kaynak uydurmak veya bağlantıyı kontrol etmemek","text":"Modelin verdiği bağlantılar 404 veya alakasız olabilir. Her bağlantıyı açıp içeriğin iddiayı gerçekten desteklediğini doğrulayın."}'::jsonb),
  ('blk-beun-ai-m3-l2-14', 'lesson-beun-ai-m3-l2', 'expandable', 14, '{"title":"Prompt günlüğü tutmak","text":"Kullanılan prompt, model sürümü, tarih ve üretilen taslak; doğrulama adımlarıyla birlikte saklandığında süreç yeniden üretilebilir ve akademik dürüstlüğe uygun olur."}'::jsonb),
  ('blk-beun-ai-m3-l2-15', 'lesson-beun-ai-m3-l2', 'summary', 15, '{"points":["İddiaları numaralayıp birincil kaynakla eşleyin.","Her değerlendirme gerekçeli olmalıdır.","Bağlantıları açıp içeriği kontrol edin.","Prompt ve sürüm bilgisini kaydedin."]}'::jsonb),
  ('blk-beun-ai-m3-l2-16', 'lesson-beun-ai-m3-l2', 'references', 16, '{"items":[{"title":"NIST — AI Risk Management Framework","url":"https://www.nist.gov/itl/ai-risk-management-framework"},{"title":"OpenAI — Prompt Mühendisliği Rehberi","url":"https://platform.openai.com/docs/guides/prompt-engineering"}]}'::jsonb)
ON CONFLICT (id) DO UPDATE SET
  lesson_id = EXCLUDED.lesson_id,
  type = EXCLUDED.type,
  position = EXCLUDED.position,
  payload_json = EXCLUDED.payload_json;

-- 7. Module-End Mini Quizzes (15)
INSERT INTO public.quizzes (
  id, lesson_id, course_id, title, description, quiz_version,
  question_count, time_limit_seconds, pass_percent, xp_reward, position
)
VALUES
  ('quiz-beun-python-m1', 'lesson-beun-python-m1-l2', 'course-beun-python-101', 'Modül 1 Mini Quiz: Kurulum ve Çalışma Mantığı', 'Python yorumlayıcı akışı, girdi-çıktı ve temel sözdizimi kurallarını ölçen 4 soruluk değerlendirme.', 1, 4, NULL, 70, 25, 1),
  ('quiz-beun-python-m2', 'lesson-beun-python-m2-l2', 'course-beun-python-101', 'Modül 2 Mini Quiz: Değişkenler, Koşullar ve Döngüler', 'Koşul değerlendirme, döngü anahtar sözcükleri ve temel veri tiplerini ölçen 4 soruluk değerlendirme.', 1, 4, NULL, 70, 25, 2),
  ('quiz-beun-python-m3', 'lesson-beun-python-m3-l2', 'course-beun-python-101', 'Modül 3 Mini Quiz: Fonksiyonlar ve Koleksiyonlar', 'Fonksiyon dönüş değerleri, veri yapısı seçimi ve sözlük güvenliğini ölçen 4 soruluk final değerlendirmesi.', 1, 4, NULL, 70, 35, 3),
  ('quiz-beun-web-m1', 'lesson-beun-web-m1-l2', 'course-beun-web-101', 'Modül 1 Mini Quiz: HTML ve Semantik Yapı', 'Semantik HTML5 etiketleri, erişilebilirlik nitelikleri ve form yapısını ölçen 4 soruluk değerlendirme.', 1, 4, NULL, 70, 25, 1),
  ('quiz-beun-web-m2', 'lesson-beun-web-m2-l2', 'course-beun-web-101', 'Modül 2 Mini Quiz: CSS, Responsive ve Erişilebilirlik', 'Kutu modeli, responsive medya sorguları ve erişilebilirlik ilkelerini ölçen 4 soruluk değerlendirme.', 1, 4, NULL, 70, 25, 2),
  ('quiz-beun-web-m3', 'lesson-beun-web-m3-l2', 'course-beun-web-101', 'Modül 3 Mini Quiz: JavaScript Olayları ve DOM', 'DOM güvenliği, olay akışı ve form doğrulamasını ölçen 4 soruluk final değerlendirmesi.', 1, 4, NULL, 70, 35, 3),
  ('quiz-beun-sql-m1', 'lesson-beun-sql-m1-l2', 'course-beun-sql-101', 'Modül 1 Mini Quiz: Tablolar, Anahtarlar ve SELECT', 'Birincil/yabancı anahtarlar, kısıtlar ve temel SELECT kurallarını ölçen 4 soruluk değerlendirme.', 1, 4, NULL, 70, 25, 1),
  ('quiz-beun-sql-m2', 'lesson-beun-sql-m2-l2', 'course-beun-sql-101', 'Modül 2 Mini Quiz: Filtreleme, JOIN ve Aggregate', 'JOIN türleri, WHERE/HAVING farkı ve SQL değerlendirme sırasını ölçen 4 soruluk değerlendirme.', 1, 4, NULL, 70, 25, 2),
  ('quiz-beun-sql-m3', 'lesson-beun-sql-m3-l2', 'course-beun-sql-101', 'Modül 3 Mini Quiz: Transaction ve Güvenli Veri İşlemleri', 'ACID atomikliği, ROLLBACK davranışı ve SQL enjeksiyonu savunmasını ölçen 4 soruluk final değerlendirmesi.', 1, 4, NULL, 70, 35, 3),
  ('quiz-beun-sec-m1', 'lesson-beun-sec-m1-l2', 'course-beun-sec-101', 'Modül 1 Mini Quiz: Kimlik, Parola ve MFA', 'Parola hijyeni, credential stuffing savunması ve MFA faktörlerini ölçen 4 soruluk değerlendirme.', 1, 4, NULL, 70, 25, 1),
  ('quiz-beun-sec-m2', 'lesson-beun-sec-m2-l2', 'course-beun-sec-101', 'Modül 2 Mini Quiz: Phishing ve Ağ Güvenliği', 'URL anatomisi, HTTPS sınırları ve güvenli ağ alışkanlıklarını ölçen 4 soruluk değerlendirme.', 1, 4, NULL, 70, 25, 2),
  ('quiz-beun-sec-m3', 'lesson-beun-sec-m3-l2', 'course-beun-sec-101', 'Modül 3 Mini Quiz: Gizlilik, Güncelleme ve Yedekleme', 'En az yetki, 3-2-1 yedekleme ve olay müdahale sıralamasını ölçen 4 soruluk final değerlendirmesi.', 1, 4, NULL, 70, 35, 3),
  ('quiz-beun-ai-m1', 'lesson-beun-ai-m1-l2', 'course-beun-ai-101', 'Modül 1 Mini Quiz: AI/ML Temel Kavramlar', 'Denetimli/denetimsiz öğrenme ayrımı ve temel yapay zekâ terminolojisini ölçen 4 soruluk değerlendirme.', 1, 4, NULL, 70, 25, 1),
  ('quiz-beun-ai-m2', 'lesson-beun-ai-m2-l2', 'course-beun-ai-101', 'Modül 2 Mini Quiz: Veri, Model ve Değerlendirme', 'Aşırı öğrenme, veri ayrımı ve model değerlendirme akışını ölçen 4 soruluk değerlendirme.', 1, 4, NULL, 70, 25, 2),
  ('quiz-beun-ai-m3', 'lesson-beun-ai-m3-l2', 'course-beun-ai-101', 'Modül 3 Mini Quiz: Üretken AI, Doğrulama ve Etik', 'Halüsinasyon tespiti, veri gizliliği ve sorumlu yapay zekâ kullanımını ölçen 4 soruluk final değerlendirmesi.', 1, 4, NULL, 70, 35, 3)
ON CONFLICT (id) DO UPDATE SET
  lesson_id = EXCLUDED.lesson_id,
  course_id = EXCLUDED.course_id,
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  quiz_version = EXCLUDED.quiz_version,
  question_count = EXCLUDED.question_count,
  time_limit_seconds = EXCLUDED.time_limit_seconds,
  pass_percent = EXCLUDED.pass_percent,
  xp_reward = EXCLUDED.xp_reward,
  position = EXCLUDED.position;

-- 8. Questions (60 across 7 canonical types)
INSERT INTO public.questions (id, quiz_id, type, prompt, payload_json, explanation, points, position)
VALUES
  ('q-beun-python-m1-1', 'quiz-beun-python-m1', 'single', 'Python''da input() fonksiyonu kullanıcı 42 yazdığında hangi veri tipini döndürür?', '{}'::jsonb, 'Doğru yanıt: input() fonksiyonu klavyeden alınan her girdiyi her zaman metin (str) tipinde döndürür; sayısal işlem için int() veya float() dönüşümü gerekir.

Diğer seçenekler / yaygın hatalar:
• int (tam sayı): Sayılar otomatik olarak int''e çevrilmez; dönüşümü geliştirici açıkça yapar.
• float (ondalıklı sayı): Ondalıklı sayı (float) dönüşümü de otomatik gerçekleşmez.
• bool (mantıksal): Mantıksal (bool) değer yalnızca koşul veya bool() dönüşümü ile üretilir.', 10, 1),
  ('q-beun-python-m1-2', 'quiz-beun-python-m1', 'boolean', 'Python''da kod bloklarını belirlemek için süslü parantez ({ }) yerine tutarlı girintileme (indentation) kullanılır.', '{}'::jsonb, 'Doğru yanıt: Python sözdiziminde blok sınırları girinti seviyesi ile belirlenir; tutarsız girinti IndentationError hatasına yol açar.

Diğer seçenekler / yaygın hatalar:
• Yanlış: Süslü parantezler Python''da kod bloğu değil sözlük (dict) veya küme (set) tanımlamak için kullanılır.', 10, 2),
  ('q-beun-python-m1-3', 'quiz-beun-python-m1', 'ordering', 'Bir Python betiğinin çalıştırılma adımlarını doğru sıraya dizin.', '{}'::jsonb, 'Doğru yanıt: Önce .py kaynak kodu okunur ve sözdizimi denetlenir, ardından bytecode üretilir ve son olarak Python Sanal Makinesi tarafından yürütülüp çıktı verilir.

Diğer seçenekler / yaygın hatalar:
• sıralama: Bytecode üretilmeden sanal makine yürütmesi başlayamaz; çıktı ise yürütme sonrasında oluşur.', 15, 3),
  ('q-beun-python-m1-4', 'quiz-beun-python-m1', 'image', 'Python çalışma akışı diyagramında sözdizimi denetimi ve bytecode yürütmesinin gerçekleştiği aşamayı seçin.', '{"imageUrl":"lesson-media/course-beun-python-101/lesson-beun-python-m1-l2/python-execution-flow.svg","imageAlt":"Python kaynak kodunun yorumlayıcı ve bytecode üzerinden çıktıya dönüşüm akışı","aspectRatio":1.77,"selectionMode":"region","regions":[{"regionId":"reg-source","label":"1. Kaynak Kod (.py)","shape":"rect","xNorm":0.05,"yNorm":0.31,"widthNorm":0.25,"heightNorm":0.38},{"regionId":"reg-interpreter","label":"2. Yorumlayıcı & VM","shape":"rect","xNorm":0.375,"yNorm":0.31,"widthNorm":0.25,"heightNorm":0.38},{"regionId":"reg-output","label":"3. Çalışma Çıktısı","shape":"rect","xNorm":0.7,"yNorm":0.31,"widthNorm":0.25,"heightNorm":0.38}]}'::jsonb, 'Doğru yanıt: Ortadaki ''Yorumlayıcı & VM'' aşaması kaynak kodu denetleyip bytecode biçiminde yürütür.

Diğer seçenekler / yaygın hatalar:
• reg-source: Kaynak kod yalnızca metin olarak yazılan .py dosyasıdır; yürütme burada yapılmaz.
• reg-output: Çalışma çıktısı, yürütme sonucunda oluşan terminal çıktısı veya veridir.', 15, 4),
  ('q-beun-python-m2-1', 'quiz-beun-python-m2', 'single', 'Python''da bir if/elif/else zincirinde iki koşul birden doğruysa hangisi çalışır?', '{}'::jsonb, 'Doğru yanıt: if/elif/else yapısında koşullar yukarıdan aşağıya kontrol edilir ve doğru olan ilk blok çalıştırıldıktan sonra zincirden çıkılır.

Diğer seçenekler / yaygın hatalar:
• Doğru olan tüm dallar sırayla: Zincirde yalnızca ilk eşleşen dal yürütülür; tüm doğru dallar çalışmaz.
• Yalnızca else dalı: else bloğu yalnızca üstteki hiçbir koşul sağlanmadığında çalışır.
• Hiçbiri, Python hata verir: İki koşulun doğru olması sözdizimi hatası değildir; sıralama önemlidir.', 10, 1),
  ('q-beun-python-m2-2', 'quiz-beun-python-m2', 'multiple', 'Aşağıdakilerden hangileri Python''da döngü akışını doğrudan kontrol eden anahtar sözcüklerdir?', '{"minSelections":2,"maxSelections":3}'::jsonb, 'Doğru yanıt: break döngüyü tamamen sonlandırır, continue ise mevcut adımı atlayıp bir sonraki yinelemeye geçer.

Diğer seçenekler / yaygın hatalar:
• def: def fonksiyon tanımlamak için kullanılır, döngü kontrol anahtar sözcüğü değildir.
• import: import dış modülleri programa dahil eder.', 15, 2),
  ('q-beun-python-m2-3', 'quiz-beun-python-m2', 'fill', 'Python''da bir if koşulundan sonra ek bir alternatif koşul yazmak için kullanılan anahtar sözcük nedir?', '{"placeholder":"Anahtar sözcüğü yazın","maxLength":20,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}'::jsonb, 'Doğru yanıt: Python''da ''else if'' ifadesinin kısa ve geçerli yazımı elif anahtar sözcüğüdür.

Diğer seçenekler / yaygın hatalar:
• else if: C/JavaScript''te kullanılan ''else if'' Python''da sözdizimi hatası verir; doğru yazım elif''tir.', 10, 3),
  ('q-beun-python-m2-4', 'quiz-beun-python-m2', 'boolean', 'range(5) ifadesi 0, 1, 2, 3 ve 4 tam sayılarını üretir (5 dahil değildir).', '{}'::jsonb, 'Doğru yanıt: Python''da range(n) sıfırdan başlar ve üst sınır olan n değerini dahil etmeden toplam n adet sayı üretir.

Diğer seçenekler / yaygın hatalar:
• Yanlış: range(5) 5''i içermez; 1''den 5''e kadar saymak için range(1, 6) yazılmalıdır.', 10, 4),
  ('q-beun-python-m3-1', 'quiz-beun-python-m3', 'single', 'Bir Python fonksiyonunda return ifadesi yazılmazsa fonksiyon çağrıldığında ne döndürür?', '{}'::jsonb, 'Doğru yanıt: return içermeyen bir Python fonksiyonu çalışmasını tamamladığında varsayılan olarak None nesnesini döndürür.

Diğer seçenekler / yaygın hatalar:
• 0: 0 sayısal bir değerdir ve açıkça return 0 yazılmadıkça döndürülmez.
• False: False mantıksal değerdir; boş dönüş anlamına gelmez.
• SyntaxError hatası fırlatır: return yazmamak Python''da sözdizimi hatası değildir.', 10, 1),
  ('q-beun-python-m3-2', 'quiz-beun-python-m3', 'multiple', 'Aşağıdakilerden hangileri Python''da oluşturulduktan sonra içeriği değiştirilebilen (mutable) koleksiyon tipleridir?', '{"minSelections":2,"maxSelections":3}'::jsonb, 'Doğru yanıt: list ve dict oluşturulduktan sonra öğe ekleme, silme ve güncellemeye izin veren değiştirilebilir (mutable) yapılardır.

Diğer seçenekler / yaygın hatalar:
• tuple: tuple (demet) değiştirilemez (immutable) bir koleksiyondur.
• str: str (metin) karakter düzeyinde yerinde değiştirilemez.', 15, 2),
  ('q-beun-python-m3-3', 'quiz-beun-python-m3', 'matching', 'Python koleksiyon tiplerini en uygun kullanım amaçlarıyla eşleştirin.', '{"matchOptions":["Anahtar-değer eşleştirmesi","Sıralı ve değiştirilebilir liste","Benzersiz öğeler kümesi"]}'::jsonb, 'Doğru yanıt: dict anahtar-değer çiftlerini, list sıralı değiştirilebilir dizileri, set ise tekrar etmeyen benzersiz öğeleri tutar.

Diğer seçenekler / yaygın hatalar:
• eşleştirme: Anahtar ile hızlı erişim için dict, tekrarları otomatik elemek için set seçilmelidir.', 15, 3),
  ('q-beun-python-m3-4', 'quiz-beun-python-m3', 'fill', 'Bir fonksiyonun sonucunu çağırıldığı yere geri göndermek için hangi Python anahtar sözcüğü kullanılır?', '{"placeholder":"Anahtar sözcük","maxLength":20,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}'::jsonb, 'Doğru yanıt: return anahtar sözcüğü fonksiyonun çalışmasını bitirir ve belirtilen değeri çağırana iletir.

Diğer seçenekler / yaygın hatalar:
• print: print() yalnızca ekrana metin yazar; çağıran koda değer döndürmez.', 10, 4),
  ('q-beun-web-m1-1', 'quiz-beun-web-m1', 'single', 'Bir web sayfasının ana ve benzersiz içeriğini sarmalamak için hangi semantik HTML5 etiketi kullanılmalıdır?', '{}'::jsonb, 'Doğru yanıt: <main> etiketi sayfanın tekrar etmeyen birincil içeriğini belirtir ve ekran okuyucuların doğrudan içeriğe atlamasına yardımcı olur.

Diğer seçenekler / yaygın hatalar:
• <div>: <div> anlamsal bilgi taşımayan genel bir kapsayıcıdır.
• <aside>: <aside> ana içerikle dolaylı ilgili yan bilgileri sarmalar.
• <footer>: <footer> sayfa veya bölüm alt bilgisini temsil eder.', 10, 1),
  ('q-beun-web-m1-2', 'quiz-beun-web-m1', 'boolean', 'Form giriş alanlarında placeholder niteliği kullanmak, <label> etiketine olan ihtiyacı tamamen ortadan kaldırır.', '{}'::jsonb, 'Doğru yanıt: Yanlıştır; placeholder yazı yazıldığında kaybolur ve erişilebilirlik açısından <label> yerine geçmez.

Diğer seçenekler / yaygın hatalar:
• Doğru: Yalnızca placeholder kullanmak hem görme engelli kullanıcılar hem de klavye odaklanması için ciddi erişilebilirlik sorunu yaratır.', 10, 2),
  ('q-beun-web-m1-3', 'quiz-beun-web-m1', 'matching', 'HTML5 semantik etiketlerini temel görevleriyle eşleştirin.', '{"matchOptions":["Gezinme bağlantıları bloğu","Üst başlık ve tanıtım alanı","Bağımsız makale veya kart içeriği"]}'::jsonb, 'Doğru yanıt: <nav> gezinme menülerini, <header> üst başlık alanını, <article> ise kendi başına anlamlı bağımsız içeriği temsil eder.

Diğer seçenekler / yaygın hatalar:
• eşleştirme: Her semantik etiket yardımcı teknolojilere farklı bir bölge rolü (landmark) bildirir.', 15, 3),
  ('q-beun-web-m1-4', 'quiz-beun-web-m1', 'fill', 'Bir <img> etiketinde görsel yüklenemediğinde veya ekran okuyucu tarafından seslendirildiğinde kullanılan nitelik adı nedir?', '{"placeholder":"HTML nitelik adı","maxLength":20,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}'::jsonb, 'Doğru yanıt: alt niteliği görselin metinsel karşılığını sağlar ve erişilebilir web tasarımının zorunlu parçasıdır.

Diğer seçenekler / yaygın hatalar:
• title: title yalnızca fare üzerine gelindiğinde ipucu gösterir; ekran okuyucular için alt yerine geçmez.', 10, 4),
  ('q-beun-web-m2-1', 'quiz-beun-web-m2', 'single', 'box-sizing: border-box kuralı bir öğenin toplam genişlik hesabını nasıl etkiler?', '{}'::jsonb, 'Doğru yanıt: border-box kullanıldığında padding ve border değerleri belirtilen width içine dahil edilir; kutu beklenmedik biçimde genişlemez.

Diğer seçenekler / yaygın hatalar:
• Margin değerini de width içine dahil eder: margin hiçbir zaman öğenin kendi kutu genişliğine dahil edilmez.
• Öğenin kenarlığını görünmez yapar: border-box kenarlığı gizlemez; yalnızca ölçü hesabını değiştirir.
• Yalnızca img etiketlerinde çalışır: Kural tüm blok ve satır içi blok kutularda geçerlidir, yalnızca görsellerde değil.', 10, 1),
  ('q-beun-web-m2-2', 'quiz-beun-web-m2', 'multiple', 'Erişilebilir bir CSS tasarımı için aşağıdakilerden hangileri iyi uygulamalardır?', '{"minSelections":2,"maxSelections":3}'::jsonb, 'Doğru yanıt: :focus-visible ile klavye odağını görünür kılmak ve prefers-reduced-motion medya sorgusuna saygı göstermek erişilebilirlik standartlarının temelidir.

Diğer seçenekler / yaygın hatalar:
• Tüm bağlantılarda outline: none ile odağı tamamen kapatmak: Tüm odak halkalarını kaldırmak klavye kullanıcılarının sayfada nerede olduğunu görmesini engeller.
• Metin kontrastını görmezden gelip açık gri üzerine beyaz kullanmak: Sabit piksel yerine görece birimler (rem) kullanıcı yazı boyutu tercihine uyum sağlar.', 15, 2),
  ('q-beun-web-m2-3', 'quiz-beun-web-m2', 'image', 'CSS Kutu Modeli diyagramında içerik ile kenarlık (border) arasındaki iç boşluğu temsil eden katmanı seçin.', '{"imageUrl":"lesson-media/course-beun-web-101/lesson-beun-web-m2-l2/css-box-model.svg","imageAlt":"CSS Kutu Modeli: dıştan içe Margin, Border, Padding ve Content katmanları","aspectRatio":1.77,"selectionMode":"region","regions":[{"regionId":"reg-margin","label":"Margin (Dış Boşluk)","shape":"rect","xNorm":0.1,"yNorm":0.1,"widthNorm":0.8,"heightNorm":0.13},{"regionId":"reg-border","label":"Border (Kenarlık)","shape":"rect","xNorm":0.175,"yNorm":0.255,"widthNorm":0.65,"heightNorm":0.12},{"regionId":"reg-padding","label":"Padding (İç Boşluk)","shape":"rect","xNorm":0.25,"yNorm":0.4,"widthNorm":0.5,"heightNorm":0.13},{"regionId":"reg-content","label":"Content (İçerik)","shape":"rect","xNorm":0.325,"yNorm":0.555,"widthNorm":0.35,"heightNorm":0.265}]}'::jsonb, 'Doğru yanıt: Padding, içerik (content) ile kenarlık (border) arasında yer alan iç boşluk katmanıdır.

Diğer seçenekler / yaygın hatalar:
• reg-margin: Margin kenarlığın dışındaki komşu öğelerle olan boşluktur.
• reg-border: Border kutunun görünür çerçevesidir.
• reg-content: Content metin ve görselin yer aldığı en iç alandır.', 15, 3),
  ('q-beun-web-m2-4', 'quiz-beun-web-m2', 'boolean', 'Mobil öncelikli (mobile-first) CSS yazarken küçük ekran kuralları varsayılan olarak tanımlanır ve büyük ekranlar @media (min-width: ...) ile eklenir.', '{}'::jsonb, 'Doğru yanıt: Doğrudur; mobile-first yaklaşımı küçük ekranı temel alır ve ekran genişledikçe min-width medya sorgularıyla yerleşimi zenginleştirir.

Diğer seçenekler / yaygın hatalar:
• Yanlış: max-width ile masaüstünden küçültmek desktop-first yaklaşımıdır, mobile-first değildir.', 10, 4),
  ('q-beun-web-m3-1', 'quiz-beun-web-m3', 'single', 'Kullanıcıdan gelen düz bir metni DOM öğesine güvenli biçimde (HTML olarak yorumlamadan) yazmak için hangisi tercih edilmelidir?', '{}'::jsonb, 'Doğru yanıt: textContent verilen değeri yalnızca düz metin olarak yerleştirir ve tarayıcının içindeki HTML/script etiketlerini çalıştırmasını engeller.

Diğer seçenekler / yaygın hatalar:
• element.innerHTML: innerHTML metni HTML olarak ayrıştırır; doğrulanmamış girdide XSS güvenlik açığına yol açar.
• document.write(): document.write() modern web geliştirmede kullanılmaz ve belge akışını bozar.
• element.outerHTML: outerHTML tüm öğeyi HTML olarak değiştirir ve yine XSS riski taşır.', 10, 1),
  ('q-beun-web-m3-2', 'quiz-beun-web-m3', 'ordering', 'Bir HTML formunu JavaScript ile güvenli biçimde işleme adımlarını sıraya koyun.', '{}'::jsonb, 'Doğru yanıt: Önce form seçilip submit olayı dinlenir, varsayılan sayfa yenilemesi preventDefault() ile engellenir, sonra girdiler doğrulanır ve sonuç textContent ile gösterilir.

Diğer seçenekler / yaygın hatalar:
• sıralama: preventDefault() çağrılmazsa tarayıcı sayfayı yeniler ve doğrulama sonucu ekranda kalmaz.', 15, 2),
  ('q-beun-web-m3-3', 'quiz-beun-web-m3', 'fill', 'Bir formun submit olayında tarayıcının sayfayı yenilemesini engellemek için olay nesnesi üzerinde çağrılan metodun adı nedir? (parantezsiz yazın)', '{"placeholder":"Metot adı","maxLength":40,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}'::jsonb, 'Doğru yanıt: preventDefault metodu, form gönderimi veya bağlantı tıklaması gibi varsayılan tarayıcı davranışını iptal eder.

Diğer seçenekler / yaygın hatalar:
• stopPropagation: stopPropagation yalnızca olayın üst öğelere kabarcıklanmasını durdurur; form yenilemesini engellemez.', 10, 3),
  ('q-beun-web-m3-4', 'quiz-beun-web-m3', 'multiple', 'DOM üzerinde öğe seçmek için kullanılan geçerli document metotları hangileridir?', '{"minSelections":2,"maxSelections":3}'::jsonb, 'Doğru yanıt: querySelector CSS seçicisiyle ilk eşleşen öğeyi, getElementById ise benzersiz id değerine sahip öğeyi döndürür.

Diğer seçenekler / yaygın hatalar:
• document.selectCss(): selectCss standard DOM API''sinde bulunan bir metot değildir.
• document.findHtmlNode(): findHtmlNode geçerli bir tarayıcı DOM metodu değildir.', 15, 4),
  ('q-beun-sql-m1-1', 'quiz-beun-sql-m1', 'single', 'Bir tabloda her satırı benzersiz biçimde tanımlayan ve NULL değer alamayan anahtar hangisidir?', '{}'::jsonb, 'Doğru yanıt: PRIMARY KEY (Birincil Anahtar) hem benzersizlik (UNIQUE) hem de boş olmama (NOT NULL) kurallarını birlikte zorunlu kılar.

Diğer seçenekler / yaygın hatalar:
• FOREIGN KEY (Yabancı Anahtar): FOREIGN KEY başka bir tabloya referans verir; aynı değer birden çok satırda tekrar edebilir.
• CHECK Kısıtı: CHECK kısıtı sütun değer aralığını denetler, satır kimliği tanımlamaz.
• Sıradan INDEX: INDEX sorguları hızlandırır ancak tek başına birincil anahtar değildir.', 10, 1),
  ('q-beun-sql-m1-2', 'quiz-beun-sql-m1', 'boolean', 'FOREIGN KEY kısıtı, ana tabloda karşılığı bulunmayan geçersiz bir kimlik değerinin alt tabloya eklenmesini engeller.', '{}'::jsonb, 'Doğru yanıt: Doğrudur; yabancı anahtar referans bütünlüğünü koruyarak yetim kayıtların oluşmasını veritabanı katmanında önler.

Diğer seçenekler / yaygın hatalar:
• Yanlış: Yabancı anahtar kısıtı aktifken ana tabloda olmayan bir ID eklenmeye çalışıldığında veritabanı hata döndürür.', 10, 2),
  ('q-beun-sql-m1-3', 'quiz-beun-sql-m1', 'image', 'Kütüphane ilişkisel şema diyagramında hem kitaplar hem uyeler tablolarına yabancı anahtar (FK) ile bağlanan köprü tabloyu seçin.', '{"imageUrl":"lesson-media/course-beun-sql-101/lesson-beun-sql-m1-l2/sql-erd-keys.svg","imageAlt":"Kütüphane veritabanında kitaplar, ödünç işlemleri ve üyeler tabloları arasındaki birincil ve yabancı anahtar ilişkisi","aspectRatio":1.77,"selectionMode":"region","regions":[{"regionId":"reg-pk-kitap","label":"kitaplar (PK: kitap_id)","shape":"rect","xNorm":0.05,"yNorm":0.265,"widthNorm":0.26,"heightNorm":0.49},{"regionId":"reg-fk-odunc","label":"odunc_islemleri (FK: kitap_id, uye_id)","shape":"rect","xNorm":0.37,"yNorm":0.265,"widthNorm":0.26,"heightNorm":0.49},{"regionId":"reg-pk-uye","label":"uyeler (PK: uye_id)","shape":"rect","xNorm":0.69,"yNorm":0.265,"widthNorm":0.26,"heightNorm":0.49}]}'::jsonb, 'Doğru yanıt: Ortadaki odunc_islemleri tablosu kitap_id ve uye_id yabancı anahtarlarıyla iki ana tabloyu birbirine bağlar.

Diğer seçenekler / yaygın hatalar:
• reg-pk-kitap: kitaplar yalnızca kitap bilgilerini tutan ana tablodur.
• reg-pk-uye: uyeler yalnızca üye bilgilerini tutan ana tablodur.', 15, 3),
  ('q-beun-sql-m1-4', 'quiz-beun-sql-m1', 'fill', 'Bir SELECT sorgusunun döndüreceği maksimum satır sayısını sınırlamak için kullanılan SQL anahtar sözcüğü nedir?', '{"placeholder":"SQL anahtar sözcüğü","maxLength":20,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}'::jsonb, 'Doğru yanıt: LIMIT anahtar sözcüğü sonuç kümesinden en fazla kaç satır döndürüleceğini belirler.

Diğer seçenekler / yaygın hatalar:
• COUNT: COUNT() satır sayısını hesaplayan bir toplulaştırma fonksiyonudur, satır sayısını kesmez.', 10, 4),
  ('q-beun-sql-m2-1', 'quiz-beun-sql-m2', 'single', 'GROUP BY ile gruplanmış sonuçlar üzerinde COUNT(*) > 3 koşulunu uygulamak için hangi ifade kullanılmalıdır?', '{}'::jsonb, 'Doğru yanıt: HAVING ifadesi GROUP BY sonrası oluşan grupları aggregate sonuçlarına göre filtrelemek için kullanılır.

Diğer seçenekler / yaygın hatalar:
• WHERE: WHERE gruplamadan önce tekil satırları filtreler ve içinde aggregate fonksiyon kullanılamaz.
• ORDER BY: ORDER BY yalnızca sonuçları sıralar, filtreleme yapmaz.
• DISTINCT: DISTINCT tekrar eden satırları eler, koşul uygulamaz.', 10, 1),
  ('q-beun-sql-m2-2', 'quiz-beun-sql-m2', 'multiple', 'Aşağıdakilerden hangileri standart SQL toplulaştırma (aggregate) fonksiyonlarıdır?', '{"minSelections":2,"maxSelections":3}'::jsonb, 'Doğru yanıt: COUNT() satır sayısını, AVG() ise sayısal değerlerin ortalamasını hesaplayan toplulaştırma fonksiyonlarıdır.

Diğer seçenekler / yaygın hatalar:
• LOWER(): LOWER() tek bir metin hücresini küçük harfe çeviren skaler fonksiyondur.
• COALESCE(): COALESCE() boş olmayan ilk değeri döndüren skaler ifadedir.', 15, 2),
  ('q-beun-sql-m2-3', 'quiz-beun-sql-m2', 'matching', 'SQL ifadelerini temel işlevleriyle eşleştirin.', '{"matchOptions":["Her iki tabloda eşleşen satırları getirir","Sol tablodaki tüm satırları korur","Boş (NULL) değer kontrolü yapar"]}'::jsonb, 'Doğru yanıt: INNER JOIN kesişimi, LEFT JOIN sol tablonun tamamını, IS NULL ise boş değer kontrolünü gerçekleştirir.

Diğer seçenekler / yaygın hatalar:
• eşleştirme: SQL''de NULL ile eşitlik (=) her zaman bilinmeyen sonuç verir; mutlaka IS NULL kullanılmalıdır.', 15, 3),
  ('q-beun-sql-m2-4', 'quiz-beun-sql-m2', 'ordering', 'Bir SQL SELECT sorgusunun mantıksal değerlendirilme sırasını baştan sona dizin.', '{}'::jsonb, 'Doğru yanıt: Veritabanı motoru önce FROM/JOIN ile kaynak tabloları belirler, WHERE ile satırları eler, GROUP BY ile gruplar ve son olarak ORDER BY ile sıralar.

Diğer seçenekler / yaygın hatalar:
• sıralama: WHERE gruplamadan önce, ORDER BY ise gruplama ve sütun seçiminden sonra çalışır.', 15, 4),
  ('q-beun-sql-m3-1', 'quiz-beun-sql-m3', 'single', 'SQL enjeksiyonu (SQL Injection) saldırısını önlemek için en güvenilir ve standart yöntem hangisidir?', '{}'::jsonb, 'Doğru yanıt: Parametreli sorgular (prepared statements) SQL yapısını kullanıcı girdisinden tamamen ayırır; girdi asla çalıştırılabilir komut olarak yorumlanmaz.

Diğer seçenekler / yaygın hatalar:
• Metin birleştirip yalnızca tek tırnak karakterini silmek: Sadece tek tırnak temizlemek farklı kodlama ve sayısal enjeksiyon teknikleriyle kolayca atlatılabilir.
• Tablo adlarını kısaltarak gizlemek: Tablo adlarını gizlemek güvenlik sağlamaz (security through obscurity).
• Yalnızca mobil uygulamada karakter sınırı koymak: Yalnızca istemci tarafında uzunluk kontrolü yapmak sunucuya doğrudan gönderilen istekleri engellemez.', 10, 1),
  ('q-beun-sql-m3-2', 'quiz-beun-sql-m3', 'boolean', 'Bir transaction içinde WHERE koşulu unutularak çalıştırılan UPDATE işlemi, COMMIT edilmeden önce ROLLBACK yapılırsa geri alınabilir.', '{}'::jsonb, 'Doğru yanıt: Doğrudur; COMMIT gerçekleşmeden önce ROLLBACK çağrıldığında transaction başlangıcından beri yapılan tüm değişiklikler iptal edilir.

Diğer seçenekler / yaygın hatalar:
• Yanlış: Transaction''ın temel amacı COMMIT edilmemiş değişiklikleri atomik olarak geri alabilmektir.', 10, 2),
  ('q-beun-sql-m3-3', 'quiz-beun-sql-m3', 'ordering', 'Atomik bir veritabanı güncelleme işleminin doğru yaşam döngüsünü sıralayın.', '{}'::jsonb, 'Doğru yanıt: Önce BEGIN ile transaction başlatılır, ardından ilişkili SQL değişiklikleri yürütülür ve tümü başarılıysa COMMIT ile kalıcı hale getirilir.

Diğer seçenekler / yaygın hatalar:
• sıralama: COMMIT, değişiklikler tamamlandıktan sonra en son aşamada çağrılır.', 15, 3),
  ('q-beun-sql-m3-4', 'quiz-beun-sql-m3', 'fill', 'Bir transaction sırasında hata oluştuğunda yapılan tüm değişiklikleri geri almak için kullanılan SQL komutu nedir?', '{"placeholder":"SQL komutu","maxLength":20,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}'::jsonb, 'Doğru yanıt: ROLLBACK komutu aktif transaction içindeki tüm bekleyen değişiklikleri iptal eder ve veritabanını işlem öncesi tutarlı duruma döndürür.

Diğer seçenekler / yaygın hatalar:
• DELETE: DELETE tablo satırlarını siler, transaction''ı geri almaz.', 10, 4),
  ('q-beun-sec-m1-1', 'quiz-beun-sec-m1', 'single', 'Aşağıdaki kimlik doğrulama yöntemlerinden hangisi oltalama (phishing) sitelerine karşı en yüksek dayanıklılığı sunar?', '{}'::jsonb, 'Doğru yanıt: Passkey / FIDO2 güvenlik anahtarları kriptografik olarak gerçek alan adına (origin) bağlıdır; sahte bir oltalama sitesinde çalışmaz.

Diğer seçenekler / yaygın hatalar:
• Yalnızca SMS ile tek kullanımlık kod: SMS kodları SIM değişimi veya sahte giriş ekranlarıyla ele geçirilebilir.
• İlkokul öğretmeninin adı gibi güvenlik sorusu: Güvenlik soruları kolay tahmin edilebilir veya sosyal medyadan bulunabilir.
• Yalnızca 8 karakterli parola: Yalnızca parola tek faktördür ve sızıntı/oltalama durumunda koruma sağlamaz.', 10, 1),
  ('q-beun-sec-m1-2', 'quiz-beun-sec-m1', 'boolean', 'Aynı parolayı birden fazla sitede kullanmak, sitelerden birinde veri sızıntısı olduğunda diğer hesaplarınızı da doğrudan riske atar.', '{}'::jsonb, 'Doğru yanıt: Doğrudur; saldırganlar sızan e-posta/parola çiftlerini otomatik araçlarla diğer platformlarda dener (credential stuffing).

Diğer seçenekler / yaygın hatalar:
• Yanlış: Siteler birbirinden bağımsız olsa da aynı parola tekrar kullanıldığı için bir sızıntı tüm hesapları etkiler.', 10, 2),
  ('q-beun-sec-m1-3', 'quiz-beun-sec-m1', 'multiple', 'Güçlü bir parola ve hesap güvenliği pratiği için hangileri doğrudur?', '{"minSelections":2,"maxSelections":3}'::jsonb, 'Doğru yanıt: Her hesap için benzersiz uzun parola kullanmak ve kurtarma kodlarını güvenli biçimde saklamak temel savunma adımlarıdır.

Diğer seçenekler / yaygın hatalar:
• Tüm parolaları e-posta taslaklarında düz metin olarak tutmak: Parolaları şifresiz düz metin dosyasında veya sohbet mesajında saklamak ciddi sızıntı riskidir.
• Siz başlatmadığınız MFA bildirimlerini alışkanlıkla onaylamak: Beklenmeyen MFA onay bildirimini kabul etmek saldırgana doğrudan erişim verir.', 15, 3),
  ('q-beun-sec-m1-4', 'quiz-beun-sec-m1', 'matching', 'Kimlik doğrulama faktörlerini doğru kategorileriyle eşleştirin.', '{"matchOptions":["Bildiğiniz bir şey","Sahip olduğunuz bir şey","Siz olan bir özellik"]}'::jsonb, 'Doğru yanıt: Parola bilgi faktörü, güvenlik anahtarı sahiplik faktörü, parmak izi ise biyometrik faktördür.

Diğer seçenekler / yaygın hatalar:
• eşleştirme: Gerçek MFA en az iki farklı kategoriden faktörün birleşimini gerektirir.', 15, 4),
  ('q-beun-sec-m2-1', 'quiz-beun-sec-m2', 'single', 'Bankanızdan veya üniversitenizden gelmiş gibi görünen ve ''Hesabınız 1 saat içinde kapatılacak, hemen tıklayın'' diyen bir e-posta aldığınızda en güvenli davranış hangisidir?', '{}'::jsonb, 'Doğru yanıt: E-postadaki bağlantıya tıklamadan, kurumun bildiğiniz resmi adresini tarayıcıya kendiniz yazıp veya resmi uygulamasından hesabınızı kontrol etmek en güvenli yoldur.

Diğer seçenekler / yaygın hatalar:
• Hızlıca bağlantıya tıklayıp parolayı güncellemek: Bağlantıya tıklayıp giriş yapmak parolanızı ve MFA kodunuzu saldırgana teslim etme riski taşır.
• E-postayı yanıtlayıp öğrenci numarası ve parola göndermek: E-postayı yanıtlayarak kimlik bilgisi paylaşmak sosyal mühendislik tuzağıdır.
• İletideki ekli arşivi indirip çalıştırmak: Dosya ekini açmak zararlı yazılım bulaşmasına neden olabilir.', 10, 1),
  ('q-beun-sec-m2-2', 'quiz-beun-sec-m2', 'image', 'Şüpheli URL anatomisi diyagramında tarayıcının gerçekten bağlanacağı kayıtlı alan adını gösteren bölgeyi seçin.', '{"imageUrl":"lesson-media/course-beun-sec-101/lesson-beun-sec-m2-l2/phishing-url-anatomy.svg","imageAlt":"Şüpheli bir bağlantıda protokol, alt alan adı, gerçek kayıtlı alan adı ve yol bileşenlerinin anatomisi","aspectRatio":1.77,"selectionMode":"region","regions":[{"regionId":"reg-protocol","label":"Protokol (https://)","shape":"rect","xNorm":0.05,"yNorm":0.365,"widthNorm":0.16,"heightNorm":0.265},{"regionId":"reg-subdomain","label":"Alt Alan Adı (beun-giris.)","shape":"rect","xNorm":0.23,"yNorm":0.365,"widthNorm":0.22,"heightNorm":0.265},{"regionId":"reg-domain","label":"Kayıtlı Alan Adı (sahte-alan.example)","shape":"rect","xNorm":0.47,"yNorm":0.365,"widthNorm":0.305,"heightNorm":0.265},{"regionId":"reg-path","label":"Sayfa Yolu (/oturum)","shape":"rect","xNorm":0.795,"yNorm":0.365,"widthNorm":0.155,"heightNorm":0.265}]}'::jsonb, 'Doğru yanıt: Tarayıcı gerçekte ''sahte-alan.example'' kayıtlı alan adına bağlanır; başındaki ''beun-giris.'' saldırganın oluşturduğu alt alan adıdır.

Diğer seçenekler / yaygın hatalar:
• reg-protocol: https:// yalnızca aktarım protokolünü belirtir.
• reg-subdomain: beun-giris. alt alan adıdır ve kayıtlı alan adının sahibi tarafından istenen adla açılabilir.
• reg-path: /oturum hedef sunucudaki sayfa yoludur.', 15, 2),
  ('q-beun-sec-m2-3', 'quiz-beun-sec-m2', 'boolean', 'Bir web adresinin https:// ile başlaması ve kilit simgesi göstermesi, o sitenin kesinlikle güvenilir bir resmi kurum olduğunu kanıtlar.', '{}'::jsonb, 'Doğru yanıt: Yanlıştır; HTTPS yalnızca tarayıcı ile sunucu arasındaki trafiği şifreler. Sahte oltalama siteleri de ücretsiz TLS sertifikası alarak https:// kullanabilir.

Diğer seçenekler / yaygın hatalar:
• Doğru: TLS sertifikası şifreleme sağlar ancak sitenin kötü niyetli olmadığını garanti etmez; alan adını mutlaka kontrol etmek gerekir.', 10, 3),
  ('q-beun-sec-m2-4', 'quiz-beun-sec-m2', 'fill', 'Web trafiğini tarayıcı ile sunucu arasında TLS ile şifreleyerek taşıyan güvenli protokolün kısa adı nedir?', '{"placeholder":"Protokol kısa adı","maxLength":15,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}'::jsonb, 'Doğru yanıt: HTTPS (Hypertext Transfer Protocol Secure), HTTP trafiğini TLS şifrelemesiyle korur.

Diğer seçenekler / yaygın hatalar:
• HTTP: Düz HTTP veriyi şifrelemeden açık metin olarak iletir.', 10, 4),
  ('q-beun-sec-m3-1', 'quiz-beun-sec-m3', 'single', '3-2-1 yedekleme kuralındaki ''1'' sayısı neyi ifade eder?', '{}'::jsonb, 'Doğru yanıt: 3-2-1 kuralında en az 1 kopyanın ana cihazdan farklı, çevrimdışı veya fiziksel olarak ayrı (offsite) bir ortamda saklanması gerekir.

Diğer seçenekler / yaygın hatalar:
• Yılda yalnızca 1 kez yedek alınması: Yılda yalnızca bir kez yedek almak veri kaybı penceresini tehlikeli biçimde büyütür.
• Tüm kopyaların aynı diskteki 1 klasörde tutulması: Tek bir klasörde kopya tutmak disk arızasında tüm verinin kaybolmasına yol açar.
• Tüm cihazlarda 1 ortak parola kullanılması: Yalnızca tek bir parolayla tüm hesapları korumak kuralın değil kötü pratiğin örneğidir.', 10, 1),
  ('q-beun-sec-m3-2', 'quiz-beun-sec-m3', 'multiple', 'En az yetki (least privilege) ve gizlilik ilkesine uygun davranışlar hangileridir?', '{"minSelections":2,"maxSelections":3}'::jsonb, 'Doğru yanıt: Kullanılmayan uygulamaları kaldırmak ve konum/kamera izinlerini yalnızca gerekli uygulamalarla sınırlamak saldırı yüzeyini ve veri sızıntısı riskini azaltır.

Diğer seçenekler / yaygın hatalar:
• Kurulum hızlansın diye her uygulamaya tüm cihaz izinlerini onaylamak: Her yeni uygulamaya tüm izinleri vermek gereksiz veri toplanmasına yol açar.
• İşletim sistemi güvenlik yamalarını sürekli ertelemek: Güvenlik güncellemelerini aylarca ertelemek bilinen açıkları korumasız bırakır.', 15, 2),
  ('q-beun-sec-m3-3', 'quiz-beun-sec-m3', 'ordering', 'Bir hesabınızın parolasının sızdığından şüphelendiğinizde izlemeniz gereken savunma adımlarını doğru sıraya koyun.', '{}'::jsonb, 'Doğru yanıt: Önce güvenli bir cihazdan parola benzersiz bir parolayla değiştirilir, ardından aktif tüm eski oturumlar sonlandırılıp MFA kontrol edilir ve aynı parolanın kullanıldığı başka hesaplar varsa güncellenir.

Diğer seçenekler / yaygın hatalar:
• sıralama: Önce erişim kilidini (parola + oturum sonlandırma) güvenceye almak yetkisiz erişimi hemen keser.', 15, 3),
  ('q-beun-sec-m3-4', 'quiz-beun-sec-m3', 'matching', 'Savunma önlemlerini korudukları temel riskle eşleştirin.', '{"matchOptions":["Bilinen yazılım açıklarının kapatılması","Fidye yazılımı veya disk arızasında veri kurtarma","Gereksiz veri erişiminin sınırlandırılması"]}'::jsonb, 'Doğru yanıt: Güvenlik güncellemeleri bilinen açıkları kapatır, 3-2-1 yedekleme veri kaybından kurtarır, en az yetki ise gereksiz erişimi sınırlar.

Diğer seçenekler / yaygın hatalar:
• eşleştirme: Her önlem savunma derinliğinde farklı bir tehdit sınıfını hedefler.', 15, 4),
  ('q-beun-ai-m1-1', 'quiz-beun-ai-m1', 'single', 'Geçmiş verilere bakarak bir evin satış fiyatını (sürekli sayısal değer) tahmin etmek hangi makine öğrenmesi görevidir?', '{}'::jsonb, 'Doğru yanıt: Sürekli sayısal değer tahmini denetimli öğrenme altındaki regresyon (regression) görevidir.

Diğer seçenekler / yaygın hatalar:
• Sınıflandırma: Sınıflandırma sürekli sayı değil ayrık kategori etiketi tahmin eder.
• Kümeleme: Kümeleme etiketsiz veride benzer kayıtları gruplar.
• Boyut İndirgeme: Boyut indirgeme özellik sayısını azaltır, fiyat tahmini yapmaz.', 10, 1),
  ('q-beun-ai-m1-2', 'quiz-beun-ai-m1', 'boolean', 'Kesin ve değişmez kurallara sahip her hesaplama problemi (örneğin ders kredisi toplamı) mutlaka makine öğrenmesi ile çözülmelidir.', '{}'::jsonb, 'Doğru yanıt: Yanlıştır; kesin kurallı işlemlerde deterministik klasik yazılım hem %100 doğru hem de daha hızlı ve denetlenebilirdir.

Diğer seçenekler / yaygın hatalar:
• Doğru: Makine öğrenmesi olasılıksaldır; kesin aritmetik veya mevzuat kurallarında gereksiz hata riski ekler.', 10, 2),
  ('q-beun-ai-m1-3', 'quiz-beun-ai-m1', 'matching', 'Makine öğrenmesi görevlerini uygun örneklerle eşleştirin.', '{"matchOptions":["E-postayı spam / normal diye ayırma","Günlük elektrik tüketimini kWh olarak tahmin etme","Etiketsiz müşteri davranışlarını gruplama"]}'::jsonb, 'Doğru yanıt: Spam tespiti sınıflandırma, tüketim miktarı regresyon, etiketsiz gruplama ise kümelemedir.

Diğer seçenekler / yaygın hatalar:
• eşleştirme: Çıktı tipi (etiket, sayı veya etiketsiz grup) görev türünü belirler.', 15, 3),
  ('q-beun-ai-m1-4', 'quiz-beun-ai-m1', 'fill', 'Büyük dil modellerinde metinlerin işlenmek üzere bölündüğü alt birimlere ne ad verilir?', '{"placeholder":"Terimi yazın","maxLength":20,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}'::jsonb, 'Doğru yanıt: Büyük dil modelleri metinleri token adı verilen kelime veya alt-kelime parçalarına bölerek işler.

Diğer seçenekler / yaygın hatalar:
• piksel: Piksel görüntü birimidir; metin alt birimi token''dır.', 10, 4),
  ('q-beun-ai-m2-1', 'quiz-beun-ai-m2', 'single', 'Bir model eğitim verisinde %99 başarı gösterip hiç görmediği test verisinde %60 başarıya düşüyorsa bu durum ne olarak adlandırılır?', '{}'::jsonb, 'Doğru yanıt: Aşırı öğrenme (overfitting), modelin eğitim verisindeki gürültüyü bile ezberleyip yeni verilere genelleme yapamamasıdır.

Diğer seçenekler / yaygın hatalar:
• Eksik öğrenme (Underfitting): Eksik öğrenmede (underfitting) model eğitim verisinde bile düşük performans gösterir.
• Veri normalizasyonu: Normalizasyon veri ölçekleme işlemidir, performans düşüşü değildir.
• Tokenizasyon: Tokenizasyon metin parçalama adımıdır.', 10, 1),
  ('q-beun-ai-m2-2', 'quiz-beun-ai-m2', 'multiple', 'Sınıf dengesizliği yüksek bir veri kümesinde model başarısını değerlendirmek için hangileri yararlı metriklerdir?', '{"minSelections":2,"maxSelections":3}'::jsonb, 'Doğru yanıt: Precision (keskinlik) ve Recall (duyarlılık), azınlık sınıfındaki yanlış pozitif ve yanlış negatifleri görünür kılar.

Diğer seçenekler / yaygın hatalar:
• Veri dosyasının bayt boyutu: Dosya boyutu modelin tahmin kalitesini ölçmez.
• Yalnızca eğitim verisi üzerindeki doğruluk: Yalnızca eğitim seti başarısı genelleme performansını göstermez.', 15, 2),
  ('q-beun-ai-m2-3', 'quiz-beun-ai-m2', 'image', 'Makine öğrenmesi yaşam döngüsü diyagramında modelin hiç görmediği veride tarafsız biçimde ölçüldüğü aşamayı seçin.', '{"imageUrl":"lesson-media/course-beun-ai-101/lesson-beun-ai-m2-l2/ml-pipeline-diagram.svg","imageAlt":"Makine öğrenmesi akışı: veri hazırlama, eğitim kümesi, ayrılmış test kümesi ve izleme adımları","aspectRatio":1.77,"selectionMode":"region","regions":[{"regionId":"reg-data","label":"1. Veri Hazırlama","shape":"rect","xNorm":0.0375,"yNorm":0.345,"widthNorm":0.205,"heightNorm":0.33},{"regionId":"reg-train","label":"2. Eğitim Kümesi","shape":"rect","xNorm":0.275,"yNorm":0.345,"widthNorm":0.205,"heightNorm":0.33},{"regionId":"reg-eval","label":"3. Ayrılmış Test","shape":"rect","xNorm":0.5125,"yNorm":0.345,"widthNorm":0.205,"heightNorm":0.33},{"regionId":"reg-monitor","label":"4. İzleme & Etik","shape":"rect","xNorm":0.75,"yNorm":0.345,"widthNorm":0.2125,"heightNorm":0.33}]}'::jsonb, 'Doğru yanıt: 3. aşama olan ''Ayrılmış Test'' kümesi eğitimden ayrı tutulduğu için modelin genelleme başarısını tarafsız ölçer.

Diğer seçenekler / yaygın hatalar:
• reg-data: Veri hazırlama temizleme ve bölme adımıdır, değerlendirme değildir.
• reg-train: Eğitim kümesi modelin öğrendiği veridir; aynı veriyle ölçüm ezberlemeyi gizler.
• reg-monitor: İzleme, model devreye alındıktan sonraki sürekli denetim aşamasıdır.', 15, 3),
  ('q-beun-ai-m2-4', 'quiz-beun-ai-m2', 'ordering', 'Sağlıklı bir makine öğrenmesi geliştirme akışını doğru sıraya dizin.', '{}'::jsonb, 'Doğru yanıt: Önce veri temizlenip eğitim/test olarak ayrılır, model yalnızca eğitim verisiyle eğitilir, ayrılmış test kümesiyle ölçülür ve ardından izleme/etik denetimi yapılır.

Diğer seçenekler / yaygın hatalar:
• sıralama: Veri bölünmeden eğitim yapılırsa test verisi eğitime sızar ve ölçüm güvenilirliğini yitirir.', 15, 4),
  ('q-beun-ai-m3-1', 'quiz-beun-ai-m3', 'single', 'Bir üretken yapay zekâ modelinin akademik bir rapor için önerdiği makale kaynakçasını kullanmadan önce ne yapılmalıdır?', '{}'::jsonb, 'Doğru yanıt: Dil modelleri gerçekçi görünen ancak var olmayan makale adları ve yazarlar uydurabilir; her kaynak birincil veritabanlarından (DOI, dergi, resmi site) bizzat doğrulanmalıdır.

Diğer seçenekler / yaygın hatalar:
• APA biçimi düzgünse kontrol etmeden doğrudan eklemek: Metnin akıcı ve biçimsel olarak düzgün olması kaynağın var olduğunu kanıtlamaz.
• Aynı sohbet penceresinde modele ''doğru mu?'' diye sorup onayını yeterli görmek: Aynı modele tekrar ''emin misin?'' diye sormak halüsinasyonu ortadan kaldırmaz.
• Yayın yılını değiştirip kullanmak: Yalnızca yılı güncellemek sahte bir kaynağı gerçek hale getirmez.', 10, 1),
  ('q-beun-ai-m3-2', 'quiz-beun-ai-m3', 'boolean', 'Üretken yapay zekâ çıktısındaki hatalı bir bilgi veya gizlilik ihlali durumunda sorumluluk tamamen yapay zekâ aracına aittir, kullanıcı sorumlu değildir.', '{}'::jsonb, 'Doğru yanıt: Yanlıştır; çıktıyı doğrulamak, gizli veri paylaşmamak ve yayımladığı içeriğin doğruluğunu üstlenmek kullanıcının sorumluluğundadır.

Diğer seçenekler / yaygın hatalar:
• Doğru: Yapay zekâ hukuki veya akademik sorumluluk taşıyan bir kişi değildir; insan gözetimi esastır.', 10, 2),
  ('q-beun-ai-m3-3', 'quiz-beun-ai-m3', 'multiple', 'Kamusal bir üretken yapay zekâ sohbet aracına ASLA yapıştırılmaması gereken bilgiler hangileridir?', '{"minSelections":2,"maxSelections":3}'::jsonb, 'Doğru yanıt: Parolalar/API anahtarları ve başkalarına ait kişisel kimlik/sağlık verileri kamusal yapay zekâ araçlarıyla paylaşılmamalıdır.

Diğer seçenekler / yaygın hatalar:
• SQL JOIN kavramının ne anlama geldiğine dair genel bir soru: Genel bir algoritma kavramını sormak kişisel veya gizli veri içermez.
• Kişisel veri içermeyen basit bir Python döngü örneği: Anonimleştirilmiş, kendi yazdığınız basit örnek bir döngüyü inceletmek gizlilik ihlali oluşturmaz.', 15, 3),
  ('q-beun-ai-m3-4', 'quiz-beun-ai-m3', 'fill', 'Üretken yapay zekâ modelinin gerçekte olmayan ancak akıcı ve ikna edici görünen yanlış bilgi üretmesine ne ad verilir?', '{"placeholder":"Kavramı yazın","maxLength":30,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}'::jsonb, 'Doğru yanıt: Modelin gerçekte var olmayan bilgi, kaynak veya olay üretmesi halüsinasyon (hallucination) olarak adlandırılır.

Diğer seçenekler / yaygın hatalar:
• regresyon: Regresyon sayısal tahmin görevidir; yanlış bilgi üretimi halüsinasyondur.', 10, 4)
ON CONFLICT (id) DO UPDATE SET
  quiz_id = EXCLUDED.quiz_id,
  type = EXCLUDED.type,
  prompt = EXCLUDED.prompt,
  payload_json = EXCLUDED.payload_json,
  explanation = EXCLUDED.explanation,
  points = EXCLUDED.points,
  position = EXCLUDED.position;

-- 9. Private Answer Options (revoked from anon, admin/manager-only RLS)
INSERT INTO public.answer_options (id, question_id, label, is_correct, match_key, position)
VALUES
  ('ao-beun-python-m1-q1-1', 'q-beun-python-m1-1', 'str (metin)', true, NULL, 1),
  ('ao-beun-python-m1-q1-2', 'q-beun-python-m1-1', 'int (tam sayı)', false, NULL, 2),
  ('ao-beun-python-m1-q1-3', 'q-beun-python-m1-1', 'float (ondalıklı sayı)', false, NULL, 3),
  ('ao-beun-python-m1-q1-4', 'q-beun-python-m1-1', 'bool (mantıksal)', false, NULL, 4),
  ('ao-beun-python-m1-q2-1', 'q-beun-python-m1-2', 'Doğru', true, NULL, 1),
  ('ao-beun-python-m1-q2-2', 'q-beun-python-m1-2', 'Yanlış', false, NULL, 2),
  ('ao-beun-python-m1-q3-1', 'q-beun-python-m1-3', 'Kaynak kod (.py) okunur ve sözdizimi denetlenir', true, '1', 1),
  ('ao-beun-python-m1-q3-2', 'q-beun-python-m1-3', 'Yorumlayıcı ara kodu (bytecode) oluşturur', true, '2', 2),
  ('ao-beun-python-m1-q3-3', 'q-beun-python-m1-3', 'Sanal makine komutları yürütüp çıktıyı üretir', true, '3', 3),
  ('ao-beun-python-m1-q4-1', 'q-beun-python-m1-4', 'target-region', true, 'reg-interpreter', 1),
  ('ao-beun-python-m2-q1-1', 'q-beun-python-m2-1', 'Yukarıdan aşağıya ilk doğru olan dal', true, NULL, 1),
  ('ao-beun-python-m2-q1-2', 'q-beun-python-m2-1', 'Doğru olan tüm dallar sırayla', false, NULL, 2),
  ('ao-beun-python-m2-q1-3', 'q-beun-python-m2-1', 'Yalnızca else dalı', false, NULL, 3),
  ('ao-beun-python-m2-q1-4', 'q-beun-python-m2-1', 'Hiçbiri, Python hata verir', false, NULL, 4),
  ('ao-beun-python-m2-q2-1', 'q-beun-python-m2-2', 'break', true, NULL, 1),
  ('ao-beun-python-m2-q2-2', 'q-beun-python-m2-2', 'continue', true, NULL, 2),
  ('ao-beun-python-m2-q2-3', 'q-beun-python-m2-2', 'def', false, NULL, 3),
  ('ao-beun-python-m2-q2-4', 'q-beun-python-m2-2', 'import', false, NULL, 4),
  ('ao-beun-python-m2-q3-1', 'q-beun-python-m2-3', 'elif', true, NULL, 1),
  ('ao-beun-python-m2-q4-1', 'q-beun-python-m2-4', 'Doğru', true, NULL, 1),
  ('ao-beun-python-m2-q4-2', 'q-beun-python-m2-4', 'Yanlış', false, NULL, 2),
  ('ao-beun-python-m3-q1-1', 'q-beun-python-m3-1', 'None', true, NULL, 1),
  ('ao-beun-python-m3-q1-2', 'q-beun-python-m3-1', '0', false, NULL, 2),
  ('ao-beun-python-m3-q1-3', 'q-beun-python-m3-1', 'False', false, NULL, 3),
  ('ao-beun-python-m3-q1-4', 'q-beun-python-m3-1', 'SyntaxError hatası fırlatır', false, NULL, 4),
  ('ao-beun-python-m3-q2-1', 'q-beun-python-m3-2', 'list', true, NULL, 1),
  ('ao-beun-python-m3-q2-2', 'q-beun-python-m3-2', 'dict', true, NULL, 2),
  ('ao-beun-python-m3-q2-3', 'q-beun-python-m3-2', 'tuple', false, NULL, 3),
  ('ao-beun-python-m3-q2-4', 'q-beun-python-m3-2', 'str', false, NULL, 4),
  ('ao-beun-python-m3-q3-1', 'q-beun-python-m3-3', 'dict', true, 'Anahtar-değer eşleştirmesi', 1),
  ('ao-beun-python-m3-q3-2', 'q-beun-python-m3-3', 'list', true, 'Sıralı ve değiştirilebilir liste', 2),
  ('ao-beun-python-m3-q3-3', 'q-beun-python-m3-3', 'set', true, 'Benzersiz öğeler kümesi', 3),
  ('ao-beun-python-m3-q4-1', 'q-beun-python-m3-4', 'return', true, NULL, 1),
  ('ao-beun-web-m1-q1-1', 'q-beun-web-m1-1', '<main>', true, NULL, 1),
  ('ao-beun-web-m1-q1-2', 'q-beun-web-m1-1', '<div>', false, NULL, 2),
  ('ao-beun-web-m1-q1-3', 'q-beun-web-m1-1', '<aside>', false, NULL, 3),
  ('ao-beun-web-m1-q1-4', 'q-beun-web-m1-1', '<footer>', false, NULL, 4),
  ('ao-beun-web-m1-q2-1', 'q-beun-web-m1-2', 'Doğru', false, NULL, 1),
  ('ao-beun-web-m1-q2-2', 'q-beun-web-m1-2', 'Yanlış', true, NULL, 2),
  ('ao-beun-web-m1-q3-1', 'q-beun-web-m1-3', '<nav>', true, 'Gezinme bağlantıları bloğu', 1),
  ('ao-beun-web-m1-q3-2', 'q-beun-web-m1-3', '<header>', true, 'Üst başlık ve tanıtım alanı', 2),
  ('ao-beun-web-m1-q3-3', 'q-beun-web-m1-3', '<article>', true, 'Bağımsız makale veya kart içeriği', 3),
  ('ao-beun-web-m1-q4-1', 'q-beun-web-m1-4', 'alt', true, NULL, 1),
  ('ao-beun-web-m2-q1-1', 'q-beun-web-m2-1', 'Padding ve border değerlerini belirtilen width içine dahil eder', true, NULL, 1),
  ('ao-beun-web-m2-q1-2', 'q-beun-web-m2-1', 'Margin değerini de width içine dahil eder', false, NULL, 2),
  ('ao-beun-web-m2-q1-3', 'q-beun-web-m2-1', 'Öğenin kenarlığını görünmez yapar', false, NULL, 3),
  ('ao-beun-web-m2-q1-4', 'q-beun-web-m2-1', 'Yalnızca img etiketlerinde çalışır', false, NULL, 4),
  ('ao-beun-web-m2-q2-1', 'q-beun-web-m2-2', 'Etkileşimli öğelere görünür :focus-visible stili vermek', true, NULL, 1),
  ('ao-beun-web-m2-q2-2', 'q-beun-web-m2-2', 'prefers-reduced-motion: reduce kuralıyla hareketi azaltmak', true, NULL, 2),
  ('ao-beun-web-m2-q2-3', 'q-beun-web-m2-2', 'Tüm bağlantılarda outline: none ile odağı tamamen kapatmak', false, NULL, 3),
  ('ao-beun-web-m2-q2-4', 'q-beun-web-m2-2', 'Metin kontrastını görmezden gelip açık gri üzerine beyaz kullanmak', false, NULL, 4),
  ('ao-beun-web-m2-q3-1', 'q-beun-web-m2-3', 'target-region', true, 'reg-padding', 1),
  ('ao-beun-web-m2-q4-1', 'q-beun-web-m2-4', 'Doğru', true, NULL, 1),
  ('ao-beun-web-m2-q4-2', 'q-beun-web-m2-4', 'Yanlış', false, NULL, 2),
  ('ao-beun-web-m3-q1-1', 'q-beun-web-m3-1', 'element.textContent', true, NULL, 1),
  ('ao-beun-web-m3-q1-2', 'q-beun-web-m3-1', 'element.innerHTML', false, NULL, 2),
  ('ao-beun-web-m3-q1-3', 'q-beun-web-m3-1', 'document.write()', false, NULL, 3),
  ('ao-beun-web-m3-q1-4', 'q-beun-web-m3-1', 'element.outerHTML', false, NULL, 4),
  ('ao-beun-web-m3-q2-1', 'q-beun-web-m3-2', 'Formu seç ve submit olay dinleyicisi ekle', true, '1', 1),
  ('ao-beun-web-m3-q2-2', 'q-beun-web-m3-2', 'event.preventDefault() ile varsayılan yenilemeyi durdur', true, '2', 2),
  ('ao-beun-web-m3-q2-3', 'q-beun-web-m3-2', 'Girdileri doğrula ve sonucu textContent ile bildir', true, '3', 3),
  ('ao-beun-web-m3-q3-1', 'q-beun-web-m3-3', 'preventDefault', true, NULL, 1),
  ('ao-beun-web-m3-q4-1', 'q-beun-web-m3-4', 'document.querySelector()', true, NULL, 1),
  ('ao-beun-web-m3-q4-2', 'q-beun-web-m3-4', 'document.getElementById()', true, NULL, 2),
  ('ao-beun-web-m3-q4-3', 'q-beun-web-m3-4', 'document.selectCss()', false, NULL, 3),
  ('ao-beun-web-m3-q4-4', 'q-beun-web-m3-4', 'document.findHtmlNode()', false, NULL, 4),
  ('ao-beun-sql-m1-q1-1', 'q-beun-sql-m1-1', 'PRIMARY KEY (Birincil Anahtar)', true, NULL, 1),
  ('ao-beun-sql-m1-q1-2', 'q-beun-sql-m1-1', 'FOREIGN KEY (Yabancı Anahtar)', false, NULL, 2),
  ('ao-beun-sql-m1-q1-3', 'q-beun-sql-m1-1', 'CHECK Kısıtı', false, NULL, 3),
  ('ao-beun-sql-m1-q1-4', 'q-beun-sql-m1-1', 'Sıradan INDEX', false, NULL, 4),
  ('ao-beun-sql-m1-q2-1', 'q-beun-sql-m1-2', 'Doğru', true, NULL, 1),
  ('ao-beun-sql-m1-q2-2', 'q-beun-sql-m1-2', 'Yanlış', false, NULL, 2),
  ('ao-beun-sql-m1-q3-1', 'q-beun-sql-m1-3', 'target-region', true, 'reg-fk-odunc', 1),
  ('ao-beun-sql-m1-q4-1', 'q-beun-sql-m1-4', 'LIMIT', true, NULL, 1),
  ('ao-beun-sql-m2-q1-1', 'q-beun-sql-m2-1', 'HAVING', true, NULL, 1),
  ('ao-beun-sql-m2-q1-2', 'q-beun-sql-m2-1', 'WHERE', false, NULL, 2),
  ('ao-beun-sql-m2-q1-3', 'q-beun-sql-m2-1', 'ORDER BY', false, NULL, 3),
  ('ao-beun-sql-m2-q1-4', 'q-beun-sql-m2-1', 'DISTINCT', false, NULL, 4),
  ('ao-beun-sql-m2-q2-1', 'q-beun-sql-m2-2', 'COUNT()', true, NULL, 1),
  ('ao-beun-sql-m2-q2-2', 'q-beun-sql-m2-2', 'AVG()', true, NULL, 2),
  ('ao-beun-sql-m2-q2-3', 'q-beun-sql-m2-2', 'LOWER()', false, NULL, 3),
  ('ao-beun-sql-m2-q2-4', 'q-beun-sql-m2-2', 'COALESCE()', false, NULL, 4),
  ('ao-beun-sql-m2-q3-1', 'q-beun-sql-m2-3', 'INNER JOIN', true, 'Her iki tabloda eşleşen satırları getirir', 1),
  ('ao-beun-sql-m2-q3-2', 'q-beun-sql-m2-3', 'LEFT JOIN', true, 'Sol tablodaki tüm satırları korur', 2),
  ('ao-beun-sql-m2-q3-3', 'q-beun-sql-m2-3', 'IS NULL', true, 'Boş (NULL) değer kontrolü yapar', 3),
  ('ao-beun-sql-m2-q4-1', 'q-beun-sql-m2-4', 'FROM / JOIN', true, '1', 1),
  ('ao-beun-sql-m2-q4-2', 'q-beun-sql-m2-4', 'WHERE', true, '2', 2),
  ('ao-beun-sql-m2-q4-3', 'q-beun-sql-m2-4', 'GROUP BY', true, '3', 3),
  ('ao-beun-sql-m2-q4-4', 'q-beun-sql-m2-4', 'ORDER BY', true, '4', 4),
  ('ao-beun-sql-m3-q1-1', 'q-beun-sql-m3-1', 'Parametreli sorgular (prepared statements) kullanmak', true, NULL, 1),
  ('ao-beun-sql-m3-q1-2', 'q-beun-sql-m3-1', 'Metin birleştirip yalnızca tek tırnak karakterini silmek', false, NULL, 2),
  ('ao-beun-sql-m3-q1-3', 'q-beun-sql-m3-1', 'Tablo adlarını kısaltarak gizlemek', false, NULL, 3),
  ('ao-beun-sql-m3-q1-4', 'q-beun-sql-m3-1', 'Yalnızca mobil uygulamada karakter sınırı koymak', false, NULL, 4),
  ('ao-beun-sql-m3-q2-1', 'q-beun-sql-m3-2', 'Doğru', true, NULL, 1),
  ('ao-beun-sql-m3-q2-2', 'q-beun-sql-m3-2', 'Yanlış', false, NULL, 2),
  ('ao-beun-sql-m3-q3-1', 'q-beun-sql-m3-3', 'BEGIN ile transaction başlat', true, '1', 1),
  ('ao-beun-sql-m3-q3-2', 'q-beun-sql-m3-3', 'İlişkili INSERT/UPDATE sorgularını çalıştır', true, '2', 2),
  ('ao-beun-sql-m3-q3-3', 'q-beun-sql-m3-3', 'Hata yoksa COMMIT ile işlemi kalıcı kıl', true, '3', 3),
  ('ao-beun-sql-m3-q4-1', 'q-beun-sql-m3-4', 'ROLLBACK', true, NULL, 1),
  ('ao-beun-sec-m1-q1-1', 'q-beun-sec-m1-1', 'Passkey / FIDO2 donanım veya cihaz geçiş anahtarı', true, NULL, 1),
  ('ao-beun-sec-m1-q1-2', 'q-beun-sec-m1-1', 'Yalnızca SMS ile tek kullanımlık kod', false, NULL, 2),
  ('ao-beun-sec-m1-q1-3', 'q-beun-sec-m1-1', 'İlkokul öğretmeninin adı gibi güvenlik sorusu', false, NULL, 3),
  ('ao-beun-sec-m1-q1-4', 'q-beun-sec-m1-1', 'Yalnızca 8 karakterli parola', false, NULL, 4),
  ('ao-beun-sec-m1-q2-1', 'q-beun-sec-m1-2', 'Doğru', true, NULL, 1),
  ('ao-beun-sec-m1-q2-2', 'q-beun-sec-m1-2', 'Yanlış', false, NULL, 2),
  ('ao-beun-sec-m1-q3-1', 'q-beun-sec-m1-3', 'Her hesap için benzersiz ve uzun parola cümlesi kullanmak', true, NULL, 1),
  ('ao-beun-sec-m1-q3-2', 'q-beun-sec-m1-3', 'MFA kurtarma kodlarını güvenli ve çevrimdışı biçimde saklamak', true, NULL, 2),
  ('ao-beun-sec-m1-q3-3', 'q-beun-sec-m1-3', 'Tüm parolaları e-posta taslaklarında düz metin olarak tutmak', false, NULL, 3),
  ('ao-beun-sec-m1-q3-4', 'q-beun-sec-m1-3', 'Siz başlatmadığınız MFA bildirimlerini alışkanlıkla onaylamak', false, NULL, 4),
  ('ao-beun-sec-m1-q4-1', 'q-beun-sec-m1-4', 'Parola cümlesi', true, 'Bildiğiniz bir şey', 1),
  ('ao-beun-sec-m1-q4-2', 'q-beun-sec-m1-4', 'FIDO2 güvenlik anahtarı', true, 'Sahip olduğunuz bir şey', 2),
  ('ao-beun-sec-m1-q4-3', 'q-beun-sec-m1-4', 'Parmak izi / Yüz doğrulama', true, 'Siz olan bir özellik', 3),
  ('ao-beun-sec-m2-q1-1', 'q-beun-sec-m2-1', 'Bağlantıya tıklamadan kurumun resmi adresini tarayıcıya kendiniz yazarak kontrol etmek', true, NULL, 1),
  ('ao-beun-sec-m2-q1-2', 'q-beun-sec-m2-1', 'Hızlıca bağlantıya tıklayıp parolayı güncellemek', false, NULL, 2),
  ('ao-beun-sec-m2-q1-3', 'q-beun-sec-m2-1', 'E-postayı yanıtlayıp öğrenci numarası ve parola göndermek', false, NULL, 3),
  ('ao-beun-sec-m2-q1-4', 'q-beun-sec-m2-1', 'İletideki ekli arşivi indirip çalıştırmak', false, NULL, 4),
  ('ao-beun-sec-m2-q2-1', 'q-beun-sec-m2-2', 'target-region', true, 'reg-domain', 1),
  ('ao-beun-sec-m2-q3-1', 'q-beun-sec-m2-3', 'Doğru', false, NULL, 1),
  ('ao-beun-sec-m2-q3-2', 'q-beun-sec-m2-3', 'Yanlış', true, NULL, 2),
  ('ao-beun-sec-m2-q4-1', 'q-beun-sec-m2-4', 'HTTPS', true, NULL, 1),
  ('ao-beun-sec-m3-q1-1', 'q-beun-sec-m3-1', 'En az 1 kopyanın cihazdan bağımsız / farklı konumda (offsite) saklanması', true, NULL, 1),
  ('ao-beun-sec-m3-q1-2', 'q-beun-sec-m3-1', 'Yılda yalnızca 1 kez yedek alınması', false, NULL, 2),
  ('ao-beun-sec-m3-q1-3', 'q-beun-sec-m3-1', 'Tüm kopyaların aynı diskteki 1 klasörde tutulması', false, NULL, 3),
  ('ao-beun-sec-m3-q1-4', 'q-beun-sec-m3-1', 'Tüm cihazlarda 1 ortak parola kullanılması', false, NULL, 4),
  ('ao-beun-sec-m3-q2-1', 'q-beun-sec-m3-2', 'Konum ve mikrofon izinlerini yalnızca gerçekten ihtiyaç duyan uygulamalara vermek', true, NULL, 1),
  ('ao-beun-sec-m3-q2-2', 'q-beun-sec-m3-2', 'Artık kullanılmayan uygulamaları ve eski hesap oturumlarını temizlemek', true, NULL, 2),
  ('ao-beun-sec-m3-q2-3', 'q-beun-sec-m3-2', 'Kurulum hızlansın diye her uygulamaya tüm cihaz izinlerini onaylamak', false, NULL, 3),
  ('ao-beun-sec-m3-q2-4', 'q-beun-sec-m3-2', 'İşletim sistemi güvenlik yamalarını sürekli ertelemek', false, NULL, 4),
  ('ao-beun-sec-m3-q3-1', 'q-beun-sec-m3-3', 'Güvenli bir cihazdan parolayı yeni ve benzersiz bir parolayla değiştir', true, '1', 1),
  ('ao-beun-sec-m3-q3-2', 'q-beun-sec-m3-3', 'Tüm aktif oturumları kapat ve MFA ayarlarını doğrula', true, '2', 2),
  ('ao-beun-sec-m3-q3-3', 'q-beun-sec-m3-3', 'Aynı parolanın kullanıldığı başka hesaplar varsa onları da güncelle', true, '3', 3),
  ('ao-beun-sec-m3-q4-1', 'q-beun-sec-m3-4', 'Düzenli güvenlik güncellemeleri', true, 'Bilinen yazılım açıklarının kapatılması', 1),
  ('ao-beun-sec-m3-q4-2', 'q-beun-sec-m3-4', '3-2-1 yedekleme stratejisi', true, 'Fidye yazılımı veya disk arızasında veri kurtarma', 2),
  ('ao-beun-sec-m3-q4-3', 'q-beun-sec-m3-4', 'En az yetki (Least Privilege)', true, 'Gereksiz veri erişiminin sınırlandırılması', 3),
  ('ao-beun-ai-m1-q1-1', 'q-beun-ai-m1-1', 'Regresyon', true, NULL, 1),
  ('ao-beun-ai-m1-q1-2', 'q-beun-ai-m1-1', 'Sınıflandırma', false, NULL, 2),
  ('ao-beun-ai-m1-q1-3', 'q-beun-ai-m1-1', 'Kümeleme', false, NULL, 3),
  ('ao-beun-ai-m1-q1-4', 'q-beun-ai-m1-1', 'Boyut İndirgeme', false, NULL, 4),
  ('ao-beun-ai-m1-q2-1', 'q-beun-ai-m1-2', 'Doğru', false, NULL, 1),
  ('ao-beun-ai-m1-q2-2', 'q-beun-ai-m1-2', 'Yanlış', true, NULL, 2),
  ('ao-beun-ai-m1-q3-1', 'q-beun-ai-m1-3', 'Sınıflandırma', true, 'E-postayı spam / normal diye ayırma', 1),
  ('ao-beun-ai-m1-q3-2', 'q-beun-ai-m1-3', 'Regresyon', true, 'Günlük elektrik tüketimini kWh olarak tahmin etme', 2),
  ('ao-beun-ai-m1-q3-3', 'q-beun-ai-m1-3', 'Kümeleme', true, 'Etiketsiz müşteri davranışlarını gruplama', 3),
  ('ao-beun-ai-m1-q4-1', 'q-beun-ai-m1-4', 'token', true, NULL, 1),
  ('ao-beun-ai-m2-q1-1', 'q-beun-ai-m2-1', 'Aşırı öğrenme (Overfitting)', true, NULL, 1),
  ('ao-beun-ai-m2-q1-2', 'q-beun-ai-m2-1', 'Eksik öğrenme (Underfitting)', false, NULL, 2),
  ('ao-beun-ai-m2-q1-3', 'q-beun-ai-m2-1', 'Veri normalizasyonu', false, NULL, 3),
  ('ao-beun-ai-m2-q1-4', 'q-beun-ai-m2-1', 'Tokenizasyon', false, NULL, 4),
  ('ao-beun-ai-m2-q2-1', 'q-beun-ai-m2-2', 'Precision (Keskinlik)', true, NULL, 1),
  ('ao-beun-ai-m2-q2-2', 'q-beun-ai-m2-2', 'Recall (Duyarlılık)', true, NULL, 2),
  ('ao-beun-ai-m2-q2-3', 'q-beun-ai-m2-2', 'Veri dosyasının bayt boyutu', false, NULL, 3),
  ('ao-beun-ai-m2-q2-4', 'q-beun-ai-m2-2', 'Yalnızca eğitim verisi üzerindeki doğruluk', false, NULL, 4),
  ('ao-beun-ai-m2-q3-1', 'q-beun-ai-m2-3', 'target-region', true, 'reg-eval', 1),
  ('ao-beun-ai-m2-q4-1', 'q-beun-ai-m2-4', 'Veriyi temizle ve eğitim/test olarak ayır', true, '1', 1),
  ('ao-beun-ai-m2-q4-2', 'q-beun-ai-m2-4', 'Modeli yalnızca eğitim kümesiyle eğit', true, '2', 2),
  ('ao-beun-ai-m2-q4-3', 'q-beun-ai-m2-4', 'Ayrılmış test kümesiyle performansı ölç', true, '3', 3),
  ('ao-beun-ai-m2-q4-4', 'q-beun-ai-m2-4', 'Canlı kullanımda hata ve yanlılığı izle', true, '4', 4),
  ('ao-beun-ai-m3-q1-1', 'q-beun-ai-m3-1', 'Her kaynağın varlığını ve içeriğini birincil resmi dizinlerden bizzat doğrulamak', true, NULL, 1),
  ('ao-beun-ai-m3-q1-2', 'q-beun-ai-m3-1', 'APA biçimi düzgünse kontrol etmeden doğrudan eklemek', false, NULL, 2),
  ('ao-beun-ai-m3-q1-3', 'q-beun-ai-m3-1', 'Aynı sohbet penceresinde modele ''doğru mu?'' diye sorup onayını yeterli görmek', false, NULL, 3),
  ('ao-beun-ai-m3-q1-4', 'q-beun-ai-m3-1', 'Yayın yılını değiştirip kullanmak', false, NULL, 4),
  ('ao-beun-ai-m3-q2-1', 'q-beun-ai-m3-2', 'Doğru', false, NULL, 1),
  ('ao-beun-ai-m3-q2-2', 'q-beun-ai-m3-2', 'Yanlış', true, NULL, 2),
  ('ao-beun-ai-m3-q3-1', 'q-beun-ai-m3-3', 'Hesap parolaları, gizli API anahtarları ve erişim jetonları', true, NULL, 1),
  ('ao-beun-ai-m3-q3-2', 'q-beun-ai-m3-3', 'Kişilerin T.C. kimlik numarası, sağlık veya özel finans kayıtları', true, NULL, 2),
  ('ao-beun-ai-m3-q3-3', 'q-beun-ai-m3-3', 'SQL JOIN kavramının ne anlama geldiğine dair genel bir soru', false, NULL, 3),
  ('ao-beun-ai-m3-q3-4', 'q-beun-ai-m3-3', 'Kişisel veri içermeyen basit bir Python döngü örneği', false, NULL, 4),
  ('ao-beun-ai-m3-q4-1', 'q-beun-ai-m3-4', 'halüsinasyon', true, NULL, 1),
  ('ao-beun-ai-m3-q4-2', 'q-beun-ai-m3-4', 'hallucination', true, NULL, 2)
ON CONFLICT (id) DO UPDATE SET
  question_id = EXCLUDED.question_id,
  label = EXCLUDED.label,
  is_correct = EXCLUDED.is_correct,
  match_key = EXCLUDED.match_key,
  position = EXCLUDED.position;

COMMIT;
