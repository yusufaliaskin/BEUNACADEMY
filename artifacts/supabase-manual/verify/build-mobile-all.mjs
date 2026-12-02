import fs from 'node:fs';

const header = `-- ══════════════════════════════════════════════════════════════════════════
-- BEÜN Academy Mobile — MOBILE_ALL_IN_ONE.sql
-- Supabase Dashboard → SQL Editor'a TEK SEFERDE yapıştırılıp çalıştırılabilir.
--
-- Kapsam: yalnız mobil sahipli nesneler (0014 + 0015).
-- Dört ortak web migration'ı (01–04) DAHİL DEĞİLDİR ve web sahibince uygulanmış olmalıdır.
-- Ön koşullar eksikse dosya HİÇBİR değişiklik yapmadan anlaşılır bir hata üretir.
--
-- Güvenlik: BEGIN/COMMIT tek transaction; idempotent (IF NOT EXISTS / OR REPLACE /
-- DROP POLICY IF EXISTS); mevcut verileri silmez; RLS'i devre dışı bırakmaz.
-- ══════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  missing text[];
BEGIN
  SELECT array_agg(name) INTO missing FROM (
    SELECT 'public.profiles' AS name WHERE to_regclass('public.profiles') IS NULL
    UNION ALL SELECT 'public.user_settings' WHERE to_regclass('public.user_settings') IS NULL
    UNION ALL SELECT 'public.categories' WHERE to_regclass('public.categories') IS NULL
    UNION ALL SELECT 'public.courses' WHERE to_regclass('public.courses') IS NULL
    UNION ALL SELECT 'public.course_modules' WHERE to_regclass('public.course_modules') IS NULL
    UNION ALL SELECT 'public.lessons' WHERE to_regclass('public.lessons') IS NULL
    UNION ALL SELECT 'public.lesson_blocks' WHERE to_regclass('public.lesson_blocks') IS NULL
    UNION ALL SELECT 'public.quizzes' WHERE to_regclass('public.quizzes') IS NULL
    UNION ALL SELECT 'public.questions' WHERE to_regclass('public.questions') IS NULL
    UNION ALL SELECT 'public.answer_options' WHERE to_regclass('public.answer_options') IS NULL
    UNION ALL SELECT 'public.enrollments' WHERE to_regclass('public.enrollments') IS NULL
    UNION ALL SELECT 'public.lesson_progress' WHERE to_regclass('public.lesson_progress') IS NULL
    UNION ALL SELECT 'public.course_progress' WHERE to_regclass('public.course_progress') IS NULL
    UNION ALL SELECT 'public.quiz_attempts' WHERE to_regclass('public.quiz_attempts') IS NULL
    UNION ALL SELECT 'public.quiz_answers' WHERE to_regclass('public.quiz_answers') IS NULL
    UNION ALL SELECT 'public.quiz_receipts' WHERE to_regclass('public.quiz_receipts') IS NULL
    UNION ALL SELECT 'public.notifications' WHERE to_regclass('public.notifications') IS NULL
    UNION ALL SELECT 'public.audit_logs' WHERE to_regclass('public.audit_logs') IS NULL
    UNION ALL SELECT 'public.course_revisions' WHERE to_regclass('public.course_revisions') IS NULL
    UNION ALL SELECT 'public.api_score_question(text,int,jsonb,jsonb)' WHERE to_regprocedure('public.api_score_question(text,int,jsonb,jsonb)') IS NULL
    UNION ALL SELECT 'public.is_admin()' WHERE to_regprocedure('public.is_admin()') IS NULL
    UNION ALL SELECT 'public.handle_new_user()' WHERE to_regprocedure('public.handle_new_user()') IS NULL
  ) s;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'BEUN mobile SQL: ortak web semasi eksik. Once web sahibinin 01-04 migration paketi uygulanmali. Eksik: %', array_to_string(missing, ', ');
  END IF;
END;
$$;

BEGIN;

`;

const footer = `

COMMIT;

-- ══════════════════════════════════════════════════════════════════════════
-- Uygulama sonrası doğrulama için aynı klasördeki VERIFY.sql dosyasını çalıştır.
-- Migration history: bu dosya SQL Editor'den uygulandığında
-- supabase_migrations.schema_migrations'a KAYDOLMAZ. README "Manuel uygulama ↔
-- CLI migration geçmişi farkı" bölümündeki repair'siz prosedürü izle.
-- ══════════════════════════════════════════════════════════════════════════
`;

const bridges = fs.readFileSync('supabase/migrations/0014_quiz_mobile_bridges.sql', 'utf8');
const domains = fs.readFileSync('supabase/migrations/0015_mobile_missing_domains.sql', 'utf8');
const body = `${header}-- ── FILE: 0014_quiz_mobile_bridges.sql ─────────────────────────────────\n${bridges}\n\n-- ── FILE: 0015_mobile_missing_domains.sql ──────────────────────────────\n${domains}${footer}`;
fs.writeFileSync('artifacts/supabase-manual/MOBILE_ALL_IN_ONE.sql', body);
console.log('written', body.length, 'bytes');
