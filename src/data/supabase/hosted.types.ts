// Generated from hosted Supabase information_schema (public) on 2026-12-02.
// Temporary separate generated types; legacy database.types.ts is removed in V10.4.
export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];
export interface HostedDatabase {
  public: {
    Tables: {
      answer_options: {
        Row: {
          readonly id: string;
          readonly question_id: string;
          readonly label: string;
          readonly is_correct: boolean;
          readonly match_key: string | null;
          readonly position: number;
          readonly created_at: string;
        };
      };
      categories: {
        Row: {
          readonly id: string;
          readonly slug: string;
          readonly name: string;
          readonly description: string | null;
          readonly accent: string | null;
          readonly artwork_key: string | null;
          readonly position: number;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      content_reports: {
        Row: {
          readonly id: string;
          readonly profile_id: string;
          readonly category: string;
          readonly message: string;
          readonly status: string;
          readonly resolution_note: string | null;
          readonly course_id: string | null;
          readonly lesson_id: string | null;
          readonly quiz_id: string | null;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      course_finals: {
        Row: {
          readonly id: string;
          readonly course_id: string;
          readonly title: string;
          readonly description: string | null;
          readonly version: number;
          readonly pass_percent: number;
          readonly time_limit_seconds: number | null;
          readonly published: boolean;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      course_modules: {
        Row: {
          readonly id: string;
          readonly course_id: string;
          readonly name: string;
          readonly description: string | null;
          readonly position: number;
          readonly completion_requirement: string;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      course_progress: {
        Row: {
          readonly id: string;
          readonly profile_id: string;
          readonly course_id: string;
          readonly percent: number;
          readonly completed_lessons: number;
          readonly total_lessons: number;
          readonly completed_modules: number;
          readonly total_modules: number;
          readonly last_lesson_id: string | null;
          readonly last_activity_at: string | null;
          readonly completed_at: string | null;
          readonly updated_at: string;
        };
      };
      courses: {
        Row: {
          readonly id: string;
          readonly slug: string;
          readonly category_id: string | null;
          readonly title: string;
          readonly subtitle: string | null;
          readonly description: string | null;
          readonly cover_key: string | null;
          readonly difficulty: string;
          readonly language: string;
          readonly estimated_minutes: number | null;
          readonly outcomes_json: Json;
          readonly prerequisites_json: Json;
          readonly skills_json: Json;
          readonly target_audience: string | null;
          readonly instructor_name: string | null;
          readonly instructor_title: string | null;
          readonly published: boolean;
          readonly published_at: string | null;
          readonly content_version: number;
          readonly created_at: string;
          readonly updated_at: string;
          readonly requires_projects: boolean;
          readonly requires_final: boolean;
          readonly min_quiz_percent: number;
        };
      };
      enrollments: {
        Row: {
          readonly id: string;
          readonly profile_id: string;
          readonly course_id: string;
          readonly revision: number;
          readonly enrolled_at: string;
          readonly completed_at: string | null;
          readonly operation_id: string | null;
        };
      };
      final_attempts: {
        Row: {
          readonly id: string;
          readonly profile_id: string;
          readonly course_id: string;
          readonly final_id: string;
          readonly final_version: number;
          readonly client_attempt_id: string;
          readonly status: string;
          readonly score: number;
          readonly max_score: number;
          readonly percent: number;
          readonly passed: boolean;
          readonly started_at: string;
          readonly completed_at: string | null;
        };
      };
      final_questions: {
        Row: {
          readonly id: string;
          readonly final_id: string;
          readonly type: string;
          readonly prompt: string;
          readonly payload_json: Json;
          readonly explanation: string | null;
          readonly points: number;
          readonly position: number;
        };
      };
      learning_path_courses: {
        Row: {
          readonly path_id: string;
          readonly course_id: string;
          readonly position: number;
        };
      };
      learning_paths: {
        Row: {
          readonly id: string;
          readonly slug: string;
          readonly title: string;
          readonly subtitle: string;
          readonly description: string;
          readonly level: string;
          readonly published: boolean;
          readonly position: number;
          readonly estimated_minutes: number;
          readonly purpose: string | null;
          readonly audience: string | null;
          readonly prerequisites_json: Json;
          readonly skills_json: Json;
          readonly next_steps: string | null;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      lesson_blocks: {
        Row: {
          readonly id: string;
          readonly lesson_id: string;
          readonly type: string;
          readonly position: number;
          readonly payload_json: Json;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      lesson_progress: {
        Row: {
          readonly id: string;
          readonly profile_id: string;
          readonly lesson_id: string;
          readonly course_id: string;
          readonly status: string;
          readonly progress_percent: number;
          readonly started_at: string | null;
          readonly completed_at: string | null;
          readonly revision: number;
          readonly updated_at: string;
          readonly position_seconds: number;
        };
      };
      lessons: {
        Row: {
          readonly id: string;
          readonly module_id: string;
          readonly title: string;
          readonly type: string;
          readonly estimated_minutes: number | null;
          readonly objective: string | null;
          readonly blocks_version: number;
          readonly completion_rule: string;
          readonly preview: boolean;
          readonly position: number;
          readonly xp_reward: number;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      mini_project_progress: {
        Row: {
          readonly profile_id: string;
          readonly project_id: string;
          readonly checked_indexes: number[];
          readonly completed_at: string | null;
          readonly updated_at: string;
        };
      };
      mini_projects: {
        Row: {
          readonly id: string;
          readonly course_id: string;
          readonly slug: string;
          readonly title: string;
          readonly description: string;
          readonly level: string;
          readonly estimated_minutes: number;
          readonly goals_json: Json;
          readonly requirements_json: Json;
          readonly steps_json: Json;
          readonly starter_code: string;
          readonly starter_language: string;
          readonly hints_json: Json;
          readonly expected_output: string;
          readonly solution_code: string;
          readonly solution_language: string;
          readonly checklist_json: Json;
          readonly published: boolean;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      practice_attempts: {
        Row: {
          readonly id: string;
          readonly profile_id: string;
          readonly quiz_id: string;
          readonly source_attempt_id: string | null;
          readonly client_attempt_id: string;
          readonly status: string;
          readonly score: number;
          readonly max_score: number;
          readonly percent: number;
          readonly started_at: string;
          readonly completed_at: string | null;
        };
      };
      profiles: {
        Row: {
          readonly id: string;
          readonly display_name: string | null;
          readonly username: string | null;
          readonly avatar_url: string | null;
          readonly bio: string | null;
          readonly role: string;
          readonly onboarding_completed: boolean;
          readonly revision: number;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      questions: {
        Row: {
          readonly id: string;
          readonly quiz_id: string;
          readonly type: string;
          readonly prompt: string;
          readonly payload_json: Json;
          readonly explanation: string | null;
          readonly points: number;
          readonly position: number;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      quiz_attempts: {
        Row: {
          readonly id: string;
          readonly profile_id: string;
          readonly quiz_id: string;
          readonly lesson_id: string | null;
          readonly quiz_version: number;
          readonly client_attempt_id: string | null;
          readonly status: string;
          readonly score: number;
          readonly max_score: number;
          readonly percent: number;
          readonly passed: boolean;
          readonly started_at: string;
          readonly completed_at: string | null;
          readonly request_hash: string | null;
        };
      };
      quiz_receipts: {
        Row: {
          readonly id: string;
          readonly attempt_id: string;
          readonly profile_id: string;
          readonly quiz_id: string;
          readonly quiz_version: number;
          readonly score: number;
          readonly max_score: number;
          readonly percent: number;
          readonly pass_percent: number;
          readonly passed: boolean;
          readonly verified_at: string;
        };
      };
      quizzes: {
        Row: {
          readonly id: string;
          readonly lesson_id: string | null;
          readonly course_id: string;
          readonly title: string;
          readonly description: string | null;
          readonly quiz_version: number;
          readonly question_count: number;
          readonly time_limit_seconds: number | null;
          readonly pass_percent: number;
          readonly xp_reward: number;
          readonly position: number;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
      user_settings: {
        Row: {
          readonly profile_id: string;
          readonly theme_preference: string;
          readonly language: string;
          readonly timezone: string;
          readonly daily_goal_minutes: number;
          readonly notify_course_updates: boolean;
          readonly notify_reminders: boolean;
          readonly notify_announcements: boolean;
          readonly reduce_motion: boolean;
          readonly high_contrast: boolean;
          readonly profile_visibility: string;
          readonly revision: number;
          readonly created_at: string;
          readonly updated_at: string;
        };
      };
    };
  };
}
