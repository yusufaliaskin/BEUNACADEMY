import fs from 'node:fs';

const read = (name) => fs.readFileSync(`artifacts/supabase-manual/${name}`, 'utf8');
const stripTx = (sql) => sql
  .split('\n')
  .filter((line) => !/^\s*(BEGIN|COMMIT);\s*$/i.test(line))
  .join('\n');

const header = `-- ══════════════════════════════════════════════════════════════════════════════
-- BEÜN ACADEMY — COMPLETE SUPABASE INSTALLATION
-- BEUN_SUPABASE_COMPLETE.sql
--
-- TEK SEFERDE çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- İçerik: ortak web şeması (01–04) + mobil köprüler (05/06), değiştirilmeden.
-- Tüm kurulum TEK TRANSACTION içindedir; hata olursa hiçbir değişiklik kalıcı olmaz.
--
-- Ön koşullar (dosya başında otomatik kontrol edilir):
--   1) Supabase ortamı: auth.users, storage.buckets, storage.objects mevcut olmalı.
--   2) Şema TEMİZ olmalı: public.profiles/courses/quizzes/v_course_catalog yok.
--      Kısmen uygulanmış schema tespit edilirse hiçbir şey uygulanmaz ve açık hata verir.
-- Bu dosya yeniden çalıştırılamaz (mükerrer nesne koruması); doğrulama için VERIFY_COMPLETE.sql kullan.
-- ══════════════════════════════════════════════════════════════════════════════

BEGIN;

DO $$
DECLARE
  v_missing_env text[];
  v_existing text[];
  v_core int;
BEGIN
  -- 1) Supabase ortam kontrolü
  SELECT array_agg(name) INTO v_missing_env FROM (
    SELECT 'auth.users' AS name WHERE to_regclass('auth.users') IS NULL
    UNION ALL SELECT 'storage.buckets' WHERE to_regclass('storage.buckets') IS NULL
    UNION ALL SELECT 'storage.objects' WHERE to_regclass('storage.objects') IS NULL
  ) s;
  IF v_missing_env IS NOT NULL THEN
    RAISE EXCEPTION 'BEUN install: Supabase ortami degil. Eksik: %. Bu dosya yalniz Supabase SQL Editor icin hazirlanmistir.', array_to_string(v_missing_env, ', ');
  END IF;

  -- 2) Temiz kurulum kontrolü (kısmi/eski kurulum tespiti)
  SELECT array_agg(name) INTO v_existing FROM (
    SELECT 'public.profiles' AS name WHERE to_regclass('public.profiles') IS NOT NULL
    UNION ALL SELECT 'public.courses' WHERE to_regclass('public.courses') IS NOT NULL
    UNION ALL SELECT 'public.quizzes' WHERE to_regclass('public.quizzes') IS NOT NULL
    UNION ALL SELECT 'public.v_course_catalog' WHERE to_regclass('public.v_course_catalog') IS NOT NULL
    UNION ALL SELECT 'public.api_score_question' WHERE to_regprocedure('public.api_score_question(text,int,jsonb,jsonb)') IS NOT NULL
    UNION ALL SELECT 'public.is_admin()' WHERE to_regprocedure('public.is_admin()') IS NOT NULL
    UNION ALL SELECT 'public.course_finals' WHERE to_regclass('public.course_finals') IS NOT NULL
  ) s;
  SELECT count(*) INTO v_core FROM (
    SELECT 1 WHERE to_regclass('public.profiles') IS NOT NULL
    UNION ALL SELECT 1 WHERE to_regclass('public.courses') IS NOT NULL
    UNION ALL SELECT 1 WHERE to_regclass('public.quizzes') IS NOT NULL
    UNION ALL SELECT 1 WHERE to_regprocedure('public.is_admin()') IS NOT NULL
  ) c;
  IF v_existing IS NOT NULL THEN
    IF v_core >= 4 THEN
      RAISE EXCEPTION 'BEUN install: kurulum ZATEN uygulanmis (%). Hicbir degisiklik yapilmadi. Dogrulama icin VERIFY_COMPLETE.sql calistirin.', array_to_string(v_existing, ', ');
    END IF;
    RAISE EXCEPTION 'BEUN install: YARIM/UYUMSUZ kurulum tespit edildi (%). Guvenli devam icin once bu nesneleri inceleyin; hicbir degisiklik yapilmadi.', array_to_string(v_existing, ', ');
  END IF;
END;
$$;

`;

const footer = `
COMMIT;

-- ══════════════════════════════════════════════════════════════════════════════
-- Kurulum tamamlandi. Simdi VERIFY_COMPLETE.sql calistirin.
-- Migration history: SQL Editor uygulamasi schema_migrations'a yazmaz.
-- MIGRATION_HISTORY_GUIDE.md prosedurunu izleyin (repair YOK).
-- ══════════════════════════════════════════════════════════════════════════════
`;

const parts = [
  ['01_web_core.sql', read('01_web_core.sql')],
  ['02_web_storage.sql', read('02_web_storage.sql')],
  ['03_web_api.sql', read('03_web_api.sql')],
  ['04_web_hardening.sql', read('04_web_hardening.sql')],
  ['05_mobile_quiz_bridges.sql', read('05_mobile_quiz_bridges.sql')],
  ['06_mobile_missing_domains.sql', read('06_mobile_missing_domains.sql')],
].map(([name, sql]) => `-- ── FILE: ${name} ────────────────────────────────────────────────────────\n${stripTx(sql)}\n`);

const body = header + parts.join('\n') + footer;
fs.writeFileSync('artifacts/supabase-manual/BEUN_SUPABASE_COMPLETE.sql', body);
console.log('written', body.length, 'bytes');
