-- dev_seed.sql
-- DEV/TEST ONLY: Deterministic curriculum seed for isolated PGlite / local dev.
-- Never place in supabase/migrations/ and never apply with fake user XP to production.

BEGIN;

-- 1. Categories (3)
INSERT INTO public.categories (id, slug, name, description, accent, artwork_key, position)
VALUES
  ('cat-ai', 'yapay-zeka', 'Yapay Zeka ve Veri', 'Temel yapay zeka, makine öğrenmesi ve istem mühendisliği', '#0093A4', 'cat-ai', 1),
  ('cat-mobile', 'mobil-gelistirme', 'Mobil Geliştirme', 'React Native, Expo ve modern mobil mimari', '#E30613', 'cat-mobile', 2),
  ('cat-security', 'siber-guvenlik', 'Siber Güvenlik', 'Uygulama güvenliği, veri koruma ve kimlik doğrulama', '#1D4ED8', 'cat-security', 3)
ON CONFLICT (id) DO UPDATE SET
  slug = EXCLUDED.slug,
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  accent = EXCLUDED.accent,
  artwork_key = EXCLUDED.artwork_key,
  position = EXCLUDED.position;

-- 2. Courses (2 published, 1 unpublished draft)
INSERT INTO public.courses (
  id, slug, category_id, title, subtitle, description, cover_key, difficulty,
  language, estimated_minutes, outcomes_json, prerequisites_json, skills_json,
  target_audience, instructor_name, instructor_title, published, content_version
)
VALUES
  (
    'course-ai-101',
    'yapay-zeka-temelleri',
    'cat-ai',
    'Yapay Zeka Temelleri',
    'Üniversite öğrencileri için uygulamalı giriş',
    'Temel yapay zeka kavramları, vektör temsilleri ve güvenli kullanım ilkeleri.',
    'course-ai-101/cover.webp',
    'beginner',
    'tr',
    45,
    '["Yapay zeka temel terimlerini tanımak", "İstem tasarımını uygulamak"]'::jsonb,
    '[]'::jsonb,
    '["Yapay Zeka", "Prompt Mühendisliği", "Veri Okuryazarlığı"]'::jsonb,
    'Lisans ve önlisans öğrencileri',
    'Beün Academy İçerik Ekibi',
    NULL,
    true,
    1
  ),
  (
    'course-rn-201',
    'mobil-mimari-expo',
    'cat-mobile',
    'Expo ile Modern Mobil Mimari',
    'Çevrimdışı öncelikli veri katmanı',
    'Expo Router, yerel SQLite senkronizasyonu ve güvenli oturum yönetimi.',
    'course-rn-201/cover.webp',
    'intermediate',
    'tr',
    60,
    '["Çevrimdışı outbox mimarisi kurmak", "Tip güvenli API istemcisi yazmak"]'::jsonb,
    '["Temel TypeScript bilgisi"]'::jsonb,
    '["React Native", "Expo", "SQLite"]'::jsonb,
    'Mobil geliştiriciler',
    'Beün Academy İçerik Ekibi',
    NULL,
    true,
    1
  ),
  (
    'course-draft-301',
    'taslak-guvenlik-301',
    'cat-security',
    'Taslak İleri Siber Güvenlik',
    'Henüz yayında olmayan hazırlık kursu',
    'Sadece yöneticiler ve içerik üreticileri tarafından görülebilir.',
    NULL,
    'advanced',
    'tr',
    90,
    '[]'::jsonb,
    '[]'::jsonb,
    '["RLS", "Tehdit Modelleme"]'::jsonb,
    NULL,
    NULL,
    NULL,
    false,
    1
  )
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  instructor_name = EXCLUDED.instructor_name,
  instructor_title = EXCLUDED.instructor_title,
  published = EXCLUDED.published,
  content_version = EXCLUDED.content_version;

-- 3. Modules
INSERT INTO public.course_modules (id, course_id, name, description, position)
VALUES
  ('mod-ai-1', 'course-ai-101', 'Giriş ve Temeller', 'Kavramsal çerçeve', 1),
  ('mod-rn-1', 'course-rn-201', 'Yerel Depolama', 'SQLite ve önbellek', 1),
  ('mod-draft-1', 'course-draft-301', 'Taslak Modül', 'Yayın öncesi modül', 1)
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;

-- 4. Lessons
INSERT INTO public.lessons (
  id, module_id, title, type, estimated_minutes, objective,
  blocks_version, completion_rule, preview, position, xp_reward
)
VALUES
  ('lesson-ai-intro', 'mod-ai-1', 'Yapay Zeka Nedir?', 'video', 15, 'Temel tanımları öğrenmek', 1, 'view', true, 1, 15),
  ('lesson-ai-quiz', 'mod-ai-1', 'Değerlendirme Sınavı', 'quiz', 20, '7 soru tipini doğrulamak', 1, 'quiz_pass', false, 2, 30),
  ('lesson-rn-intro', 'mod-rn-1', 'SQLite Outbox Tasarımı', 'reading', 25, 'Dayanıklı kuyruk yapısı', 1, 'view', true, 1, 20),
  ('lesson-draft-1', 'mod-draft-1', 'Gizli Taslak Dersi', 'reading', 30, 'Taslak', 1, 'view', false, 1, 10)
ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, completion_rule = EXCLUDED.completion_rule;

-- 5. Lesson Blocks & Assets
INSERT INTO public.lesson_blocks (id, lesson_id, type, position, payload_json)
VALUES
  ('blk-ai-1', 'lesson-ai-intro', 'heading', 1, '{"level":1,"text":"Yapay Zekaya Giriş"}'::jsonb),
  ('blk-ai-2', 'lesson-ai-intro', 'paragraph', 2, '{"text":"Bu derste temel kavramlar ele alınır."}'::jsonb),
  ('blk-draft-1', 'lesson-draft-1', 'paragraph', 1, '{"text":"Yayınlanmamış taslak içerik."}'::jsonb)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.lesson_assets (id, lesson_id, kind, uri, bytes, checksum, version)
VALUES
  ('77777777-7777-4777-8777-777777777701', 'lesson-ai-intro', 'pdf', 'lesson-media/course-ai-101/lesson-ai-intro/guide.pdf', 524288, 'sha256:seed-guide-1', 1),
  ('77777777-7777-4777-8777-777777777702', 'lesson-rn-intro', 'pdf', 'lesson-media/course-rn-201/lesson-rn-intro/slides.pdf', 524288, 'sha256:seed-slides-1', 1)
ON CONFLICT (id) DO NOTHING;

-- 6. Quizzes (published 7-type quiz + unpublished draft quiz)
INSERT INTO public.quizzes (id, lesson_id, course_id, title, description, quiz_version, question_count, time_limit_seconds, pass_percent, xp_reward, position)
VALUES
  ('quiz-ai-basics', 'lesson-ai-quiz', 'course-ai-101', 'Yapay Zeka Temelleri Sınavı', '7 soru tipini kapsayan değerlendirme', 1, 7, 600, 70, 50, 1),
  ('quiz-draft-301', 'lesson-draft-1', 'course-draft-301', 'Taslak Sınavı', 'Yayınlanmamış sınav', 1, 1, 300, 70, 25, 1)
ON CONFLICT (id) DO UPDATE SET question_count = EXCLUDED.question_count;

-- 7. Questions (all 7 canonical types in quiz-ai-basics + 1 in quiz-draft-301)
INSERT INTO public.questions (id, quiz_id, type, prompt, payload_json, explanation, points, position)
VALUES
  ('q-single', 'quiz-ai-basics', 'single', 'Büyük dil modellerinde metin parçalarına ne ad verilir?', '{}'::jsonb, 'Metinler token birimlerine ayrılır.', 10, 1),
  ('q-multiple', 'quiz-ai-basics', 'multiple', 'Hangileri denetimli öğrenme görevleridir?', '{"minSelections":2,"maxSelections":3}'::jsonb, 'Sınıflandırma ve regresyon denetimli öğrenmedir.', 15, 2),
  ('q-boolean', 'quiz-ai-basics', 'boolean', 'Vektör gömmeleri anlamsal benzerliği sayısal olarak temsil eder.', '{}'::jsonb, 'Doğru: gömmeler anlamsal yakınlığı korur.', 10, 3),
  ('q-fill', 'quiz-ai-basics', 'fill', 'Türkiye''nin başkenti olan şehir ile aynı baş harfe sahip "İstanbul" kelimesini küçük harfle yazın.', '{"placeholder":"Cevabınız","maxLength":80,"caseSensitive":false,"normalizationPolicyVersion":"tr-nfc-v1"}'::jsonb, 'tr-TR kuralıyla "istanbul" olarak normalize edilir.', 10, 4),
  ('q-ordering', 'quiz-ai-basics', 'ordering', 'Makine öğrenmesi akışını baştan sona sıralayın.', '{}'::jsonb, 'Veri toplama -> Eğitim -> Değerlendirme.', 15, 5),
  ('q-matching', 'quiz-ai-basics', 'matching', 'Kavramları açıklamalarıyla eşleştirin.', '{"matchOptions":["Sayısal dizi temsili","Metin alt birimi","Bağlam penceresi"]}'::jsonb, 'Her kavram ilgili tanıma eşlenir.', 15, 6),
  ('q-image', 'quiz-ai-basics', 'image', 'Diyagramda gizli katmanı seçin.', '{"imageUrl":"lesson-media/course-ai-101/lesson-ai-quiz/diagram.png","imageAlt":"Yapay sinir ağı katman diyagramı","aspectRatio":1.77,"selectionMode":"region","regions":[{"regionId":"reg-input","label":"Girdi Katmanı","shape":"rect","xNorm":0.1,"yNorm":0.2,"widthNorm":0.2,"heightNorm":0.6},{"regionId":"reg-hidden","label":"Gizli Katman","shape":"rect","xNorm":0.4,"yNorm":0.2,"widthNorm":0.2,"heightNorm":0.6}]}'::jsonb, 'Ortadaki katman gizli katmandır.', 15, 7),
  ('q-draft-1', 'quiz-draft-301', 'single', 'Taslak gizli sorusu', '{}'::jsonb, 'Taslak açıklama', 10, 1)
ON CONFLICT (id) DO UPDATE SET prompt = EXCLUDED.prompt, payload_json = EXCLUDED.payload_json;

-- 8. Private answer_options (hidden from anon/student)
INSERT INTO public.answer_options (id, question_id, label, is_correct, match_key, position)
VALUES
  -- single
  ('ao-single-1', 'q-single', 'Token', true, NULL, 1),
  ('ao-single-2', 'q-single', 'Piksel', false, NULL, 2),
  ('ao-single-3', 'q-single', 'Soket', false, NULL, 3),
  -- multiple
  ('ao-mult-1', 'q-multiple', 'Sınıflandırma', true, NULL, 1),
  ('ao-mult-2', 'q-multiple', 'Regresyon', true, NULL, 2),
  ('ao-mult-3', 'q-multiple', 'Kümeleme', false, NULL, 3),
  -- boolean
  ('ao-bool-1', 'q-boolean', 'Doğru', true, NULL, 1),
  ('ao-bool-2', 'q-boolean', 'Yanlış', false, NULL, 2),
  -- fill (hidden by answer_options_view)
  ('ao-fill-1', 'q-fill', 'istanbul', true, NULL, 1),
  -- ordering
  ('ao-ord-1', 'q-ordering', 'Veri Toplama', true, '1', 1),
  ('ao-ord-2', 'q-ordering', 'Model Eğitimi', true, '2', 2),
  ('ao-ord-3', 'q-ordering', 'Değerlendirme', true, '3', 3),
  -- matching (match_key hidden by answer_options_view)
  ('ao-match-1', 'q-matching', 'Embedding', true, 'Sayısal dizi temsili', 1),
  ('ao-match-2', 'q-matching', 'Token', true, 'Metin alt birimi', 2),
  ('ao-match-3', 'q-matching', 'Context Window', true, 'Bağlam penceresi', 3),
  -- image target (hidden by answer_options_view)
  ('ao-img-1', 'q-image', 'target-region', true, 'reg-hidden', 1),
  -- draft
  ('ao-draft-1', 'q-draft-1', 'Taslak Seçenek', true, NULL, 1)
ON CONFLICT (id) DO NOTHING;

-- 9. Missions & Achievements catalog (zero fake user XP/progress)
INSERT INTO public.missions (id, key, title, description, type, target, xp_reward, icon, active, period)
VALUES
  ('mission-daily-1', 'daily_lesson_1', 'Günün İlk Dersi', 'Bugün 1 ders tamamla', 'lessons_completed', 1, 20, 'book', true, 'daily'),
  ('mission-weekly-1', 'weekly_minutes_60', 'Haftalık Çalışma', 'Bu hafta 60 dakika çalış', 'study_minutes', 60, 50, 'clock', true, 'weekly')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.achievements (id, key, title, description, icon, condition_type, condition_target, xp_reward, tier)
VALUES
  ('ach-first-lesson', 'first_lesson', 'İlk Adım', 'İlk dersini başarıyla tamamladın', 'award', 'lessons_completed', 1, 25, 'bronze'),
  ('ach-quiz-master', 'first_quiz_pass', 'Sınav Başarısı', 'İlk sınavını geçtin', 'trophy', 'quizzes_passed', 1, 40, 'silver')
ON CONFLICT (id) DO NOTHING;

COMMIT;
