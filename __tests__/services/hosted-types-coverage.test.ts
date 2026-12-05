import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const TYPES = fs.readFileSync(path.join(ROOT, 'src/data/supabase/hosted.types.ts'), 'utf8');

function namesIn(section: 'Tables' | 'Functions'): string[] {
  const start = TYPES.indexOf(`    ${section}: {`);
  const end = TYPES.indexOf(`    ${section === 'Tables' ? 'Views' : 'Enums'}: {`);
  if (start < 0 || end < 0) throw new Error(`${section} section missing`);
  const body = TYPES.slice(start, end);
  return [...body.matchAll(/^ {6}([a-z_0-9]+): \{/gm)].map((m) => m[1]!).sort();
}

const REQUIRED_TABLES = [
  'announcements', 'answer_options', 'audit_logs', 'categories', 'content_reports',
  'course_bookmarks', 'course_finals', 'course_likes', 'course_modules', 'course_progress', 'course_revisions',
  'courses', 'enrollments', 'final_answer_options', 'final_attempts', 'final_questions',
  'learning_notes', 'learning_path_courses', 'learning_paths', 'lesson_assets', 'lesson_blocks',
  'lesson_progress', 'lessons', 'mini_project_progress', 'mini_projects', 'notification_reads',
  'notifications', 'practice_attempts', 'profiles', 'questions', 'quiz_attempts', 'quiz_receipts',
  'quizzes', 'user_settings',
] as const;

const REQUIRED_RPCS = [
  'api_course_completion', 'api_final_detail', 'api_final_intro', 'api_final_receipt_by_client',
  'api_final_result', 'api_final_start', 'api_final_submit', 'api_practice_start',
  'api_practice_submit', 'api_project_progress', 'api_quiz_detail', 'api_quiz_receipt_by_client',
  'api_quiz_start', 'api_quiz_submit', 'api_save_video_position', 'api_set_course_like', 'enroll_course_self', 'complete_lesson_self',
] as const;

describe('hosted.types.ts coverage', () => {
  it('covers every mobile table', () => {
    const tables = new Set(namesIn('Tables'));
    expect(REQUIRED_TABLES.filter((t) => !tables.has(t))).toEqual([]);
  });

  it('covers every mobile RPC', () => {
    const fns = new Set(namesIn('Functions'));
    expect(REQUIRED_RPCS.filter((f) => !fns.has(f))).toEqual([]);
  });
});
