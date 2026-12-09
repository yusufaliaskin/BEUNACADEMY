import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('transactional curriculum reorder contract', () => {
  const migration = read('supabase/migrations/0042_transactional_curriculum_reorder.sql');
  const repository = read('src/features/studio/data/supabaseStudioRepository.ts');
  const screen = read('src/features/studio/ui/StudioCourseScreen.tsx');

  it('exposes secured draft-only RPCs for the full module and lesson sequences', () => {
    expect(migration).toContain('api_reorder_course_modules(p_course_id text, p_module_ids jsonb)');
    expect(migration).toContain('api_reorder_module_lessons(p_module_id text, p_lesson_ids jsonb)');
    expect(migration.match(/FOR UPDATE NOWAIT/g)).toHaveLength(2);
    expect(migration.match(/v_course\.published OR v_course\.review_status NOT IN/g)).toHaveLength(2);
    expect(migration.match(/GROUP BY id HAVING count\(\*\) > 1/g)).toHaveLength(2);
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION public.api_reorder_course_modules');
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION public.api_reorder_module_lessons');
  });

  it('forwards complete ordered IDs through the repository and offers bounded move controls', () => {
    expect(repository).toContain("rpc('api_reorder_course_modules'");
    expect(repository).toContain('p_module_ids: [...moduleIds]');
    expect(repository).toContain("rpc('api_reorder_module_lessons'");
    expect(repository).toContain('p_lesson_ids: [...lessonIds]');
    expect(screen).toContain('repo.reorderModules(courseId');
    expect(screen).toContain('repo.reorderLessons(module.id');
    expect(screen).toContain('moduleIndex === 0');
    expect(screen).toContain('lessonIndex === module.lessons.length - 1');
  });

});
