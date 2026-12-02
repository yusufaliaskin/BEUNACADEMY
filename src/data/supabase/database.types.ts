/**
 * LEGACY SNAPSHOT — do not regenerate here.
 *
 * This file was captured from an earlier schema and does NOT match the hosted
 * contract snapshot from S1 (`docs/shared-backend/S1_CONTRACT_INTAKE.md`).
 * It still declares 36 tables / 18 RPCs, while 12 repositories call RPCs that do
 * not exist in the hosted chain.
 *
 * Planned fix: regenerate from the shared hosted project in S3 (single owner),
 * then delete this notice. Type-level comment only — no schema change implied.
 */

/**
 * Typed Supabase PostgreSQL Database Contract for Beün Academy (D1 Schema Freeze v1.0.0).
 * Strictly synchronized with supabase/migrations/0001..0005.
 * Pure TypeScript types for @supabase/supabase-js v2.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: '12';
  };
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          display_name: string | null;
          username: string | null;
          avatar_id: string | null;
          avatar_url: string | null;
          bio: string | null;
          role: 'user' | 'creator' | 'moderator' | 'admin';
          onboarding_completed: boolean;
          onboarding_step: number;
          revision: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          display_name?: string | null;
          username?: string | null;
          avatar_id?: string | null;
          avatar_url?: string | null;
          bio?: string | null;
          role?: 'user' | 'creator' | 'moderator' | 'admin';
          onboarding_completed?: boolean;
          onboarding_step?: number;
          revision?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          display_name?: string | null;
          username?: string | null;
          avatar_id?: string | null;
          avatar_url?: string | null;
          bio?: string | null;
          role?: 'user' | 'creator' | 'moderator' | 'admin';
          onboarding_completed?: boolean;
          onboarding_step?: number;
          revision?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_preferences: {
        Row: {
          profile_id: string;
          theme_preference: 'system' | 'light' | 'dark';
          language: string;
          tz: string;
          daily_goal_minutes: number;
          level: string | null;
          interests_json: Json;
          reminder_time: string | null;
          reminders_enabled: boolean;
          notify_course_updates: boolean;
          notify_achievements: boolean;
          notify_missions: boolean;
          notify_weekly_summary: boolean;
          reduce_motion: boolean;
          font_scale: number;
          high_contrast: boolean;
          revision: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          profile_id: string;
          theme_preference?: 'system' | 'light' | 'dark';
          language?: string;
          tz?: string;
          daily_goal_minutes?: number;
          level?: string | null;
          interests_json?: Json;
          reminder_time?: string | null;
          reminders_enabled?: boolean;
          notify_course_updates?: boolean;
          notify_achievements?: boolean;
          notify_missions?: boolean;
          notify_weekly_summary?: boolean;
          reduce_motion?: boolean;
          font_scale?: number;
          high_contrast?: boolean;
          revision?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          profile_id?: string;
          theme_preference?: 'system' | 'light' | 'dark';
          language?: string;
          tz?: string;
          daily_goal_minutes?: number;
          level?: string | null;
          interests_json?: Json;
          reminder_time?: string | null;
          reminders_enabled?: boolean;
          notify_course_updates?: boolean;
          notify_achievements?: boolean;
          notify_missions?: boolean;
          notify_weekly_summary?: boolean;
          reduce_motion?: boolean;
          font_scale?: number;
          high_contrast?: boolean;
          revision?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'user_preferences_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      categories: {
        Row: {
          id: string;
          slug: string;
          name: string;
          description: string | null;
          accent: string | null;
          artwork_key: string | null;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          slug: string;
          name: string;
          description?: string | null;
          accent?: string | null;
          artwork_key?: string | null;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          name?: string;
          description?: string | null;
          accent?: string | null;
          artwork_key?: string | null;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      courses: {
        Row: {
          id: string;
          slug: string;
          category_id: string | null;
          title: string;
          subtitle: string | null;
          description: string | null;
          cover_key: string | null;
          difficulty: 'beginner' | 'intermediate' | 'advanced';
          language: string;
          estimated_minutes: number | null;
          outcomes_json: Json;
          prerequisites_json: Json;
          skills_json: Json;
          target_audience: string | null;
          instructor_name: string | null;
          instructor_title: string | null;
          published: boolean;
          content_version: number;
          search_vector: unknown;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          slug: string;
          category_id?: string | null;
          title: string;
          subtitle?: string | null;
          description?: string | null;
          cover_key?: string | null;
          difficulty?: 'beginner' | 'intermediate' | 'advanced';
          language?: string;
          estimated_minutes?: number | null;
          outcomes_json?: Json;
          prerequisites_json?: Json;
          skills_json?: Json;
          target_audience?: string | null;
          instructor_name?: string | null;
          instructor_title?: string | null;
          published?: boolean;
          content_version?: number;
          search_vector?: unknown;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          category_id?: string | null;
          title?: string;
          subtitle?: string | null;
          description?: string | null;
          cover_key?: string | null;
          difficulty?: 'beginner' | 'intermediate' | 'advanced';
          language?: string;
          estimated_minutes?: number | null;
          outcomes_json?: Json;
          prerequisites_json?: Json;
          skills_json?: Json;
          target_audience?: string | null;
          instructor_name?: string | null;
          instructor_title?: string | null;
          published?: boolean;
          content_version?: number;
          search_vector?: unknown;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'courses_category_id_fkey';
            columns: ['category_id'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ];
      };
      learning_paths: {
        Row: {
          id: string;
          slug: string;
          title: string;
          description: string | null;
          objectives_json: Json;
          completion_json: Json;
          published: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          slug: string;
          title: string;
          description?: string | null;
          objectives_json?: Json;
          completion_json?: Json;
          published?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          title?: string;
          description?: string | null;
          objectives_json?: Json;
          completion_json?: Json;
          published?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      learning_path_courses: {
        Row: {
          learning_path_id: string;
          course_id: string;
          position: number;
        };
        Insert: {
          learning_path_id: string;
          course_id: string;
          position?: number;
        };
        Update: {
          learning_path_id?: string;
          course_id?: string;
          position?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'learning_path_courses_learning_path_id_fkey';
            columns: ['learning_path_id'];
            isOneToOne: false;
            referencedRelation: 'learning_paths';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'learning_path_courses_course_id_fkey';
            columns: ['course_id'];
            isOneToOne: false;
            referencedRelation: 'courses';
            referencedColumns: ['id'];
          },
        ];
      };
      course_modules: {
        Row: {
          id: string;
          course_id: string;
          name: string;
          description: string | null;
          position: number;
          completion_requirement: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          course_id: string;
          name: string;
          description?: string | null;
          position?: number;
          completion_requirement?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          course_id?: string;
          name?: string;
          description?: string | null;
          position?: number;
          completion_requirement?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'course_modules_course_id_fkey';
            columns: ['course_id'];
            isOneToOne: false;
            referencedRelation: 'courses';
            referencedColumns: ['id'];
          },
        ];
      };
      lessons: {
        Row: {
          id: string;
          module_id: string;
          title: string;
          type: 'reading' | 'video' | 'quiz' | 'practice';
          estimated_minutes: number | null;
          objective: string | null;
          blocks_version: number;
          completion_rule: 'view' | 'quiz_pass';
          preview: boolean;
          position: number;
          xp_reward: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          module_id: string;
          title: string;
          type?: 'reading' | 'video' | 'quiz' | 'practice';
          estimated_minutes?: number | null;
          objective?: string | null;
          blocks_version?: number;
          completion_rule?: 'view' | 'quiz_pass';
          preview?: boolean;
          position?: number;
          xp_reward?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          module_id?: string;
          title?: string;
          type?: 'reading' | 'video' | 'quiz' | 'practice';
          estimated_minutes?: number | null;
          objective?: string | null;
          blocks_version?: number;
          completion_rule?: 'view' | 'quiz_pass';
          preview?: boolean;
          position?: number;
          xp_reward?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'lessons_module_id_fkey';
            columns: ['module_id'];
            isOneToOne: false;
            referencedRelation: 'course_modules';
            referencedColumns: ['id'];
          },
        ];
      };
      lesson_blocks: {
        Row: {
          id: string;
          lesson_id: string;
          type: string;
          position: number;
          payload_json: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          lesson_id: string;
          type: string;
          position?: number;
          payload_json?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          lesson_id?: string;
          type?: string;
          position?: number;
          payload_json?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'lesson_blocks_lesson_id_fkey';
            columns: ['lesson_id'];
            isOneToOne: false;
            referencedRelation: 'lessons';
            referencedColumns: ['id'];
          },
        ];
      };
      lesson_assets: {
        Row: {
          id: string;
          lesson_id: string;
          kind: string;
          uri: string;
          bytes: number | null;
          checksum: string | null;
          version: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          lesson_id: string;
          kind: string;
          uri: string;
          bytes?: number | null;
          checksum?: string | null;
          version?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          lesson_id?: string;
          kind?: string;
          uri?: string;
          bytes?: number | null;
          checksum?: string | null;
          version?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'lesson_assets_lesson_id_fkey';
            columns: ['lesson_id'];
            isOneToOne: false;
            referencedRelation: 'lessons';
            referencedColumns: ['id'];
          },
        ];
      };
      quizzes: {
        Row: {
          id: string;
          lesson_id: string | null;
          course_id: string;
          title: string;
          description: string | null;
          quiz_version: number;
          question_count: number;
          time_limit_seconds: number | null;
          pass_percent: number;
          xp_reward: number;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          lesson_id?: string | null;
          course_id: string;
          title: string;
          description?: string | null;
          quiz_version?: number;
          question_count?: number;
          time_limit_seconds?: number | null;
          pass_percent?: number;
          xp_reward?: number;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          lesson_id?: string | null;
          course_id?: string;
          title?: string;
          description?: string | null;
          quiz_version?: number;
          question_count?: number;
          time_limit_seconds?: number | null;
          pass_percent?: number;
          xp_reward?: number;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'quizzes_course_id_fkey';
            columns: ['course_id'];
            isOneToOne: false;
            referencedRelation: 'courses';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'quizzes_lesson_id_fkey';
            columns: ['lesson_id'];
            isOneToOne: false;
            referencedRelation: 'lessons';
            referencedColumns: ['id'];
          },
        ];
      };
      questions: {
        Row: {
          id: string;
          quiz_id: string;
          type:
            | 'single'
            | 'multiple'
            | 'boolean'
            | 'fill'
            | 'ordering'
            | 'matching'
            | 'image'
            | 'multi'
            | 'truefalse';
          prompt: string;
          payload_json: Json;
          explanation: string | null;
          points: number;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          quiz_id: string;
          type:
            | 'single'
            | 'multiple'
            | 'boolean'
            | 'fill'
            | 'ordering'
            | 'matching'
            | 'image'
            | 'multi'
            | 'truefalse';
          prompt: string;
          payload_json?: Json;
          explanation?: string | null;
          points?: number;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          quiz_id?: string;
          type?:
            | 'single'
            | 'multiple'
            | 'boolean'
            | 'fill'
            | 'ordering'
            | 'matching'
            | 'image'
            | 'multi'
            | 'truefalse';
          prompt?: string;
          payload_json?: Json;
          explanation?: string | null;
          points?: number;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'questions_quiz_id_fkey';
            columns: ['quiz_id'];
            isOneToOne: false;
            referencedRelation: 'quizzes';
            referencedColumns: ['id'];
          },
        ];
      };
      answer_options: {
        Row: {
          id: string;
          question_id: string;
          label: string;
          is_correct: boolean;
          match_key: string | null;
          position: number;
          created_at: string;
        };
        Insert: {
          id: string;
          question_id: string;
          label: string;
          is_correct?: boolean;
          match_key?: string | null;
          position?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          question_id?: string;
          label?: string;
          is_correct?: boolean;
          match_key?: string | null;
          position?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'answer_options_question_id_fkey';
            columns: ['question_id'];
            isOneToOne: false;
            referencedRelation: 'questions';
            referencedColumns: ['id'];
          },
        ];
      };
      quiz_attempts: {
        Row: {
          id: string;
          profile_id: string;
          quiz_id: string;
          lesson_id: string | null;
          quiz_version: number;
          client_attempt_id: string | null;
          request_hash: string | null;
          status: 'in_progress' | 'completed' | 'abandoned';
          score: number;
          max_score: number;
          percent: number;
          passed: boolean;
          started_at: string;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          profile_id: string;
          quiz_id: string;
          lesson_id?: string | null;
          quiz_version?: number;
          client_attempt_id?: string | null;
          request_hash?: string | null;
          status?: 'in_progress' | 'completed' | 'abandoned';
          score?: number;
          max_score?: number;
          percent?: number;
          passed?: boolean;
          started_at?: string;
          completed_at?: string | null;
        };
        Update: {
          id?: string;
          profile_id?: string;
          quiz_id?: string;
          lesson_id?: string | null;
          quiz_version?: number;
          client_attempt_id?: string | null;
          request_hash?: string | null;
          status?: 'in_progress' | 'completed' | 'abandoned';
          score?: number;
          max_score?: number;
          percent?: number;
          passed?: boolean;
          started_at?: string;
          completed_at?: string | null;
        };
        Relationships: [];
      };
      quiz_answers: {
        Row: {
          attempt_id: string;
          question_id: string;
          response_json: Json;
          is_correct: boolean;
          points_awarded: number;
          created_at: string;
        };
        Insert: {
          attempt_id: string;
          question_id: string;
          response_json?: Json;
          is_correct?: boolean;
          points_awarded?: number;
          created_at?: string;
        };
        Update: {
          attempt_id?: string;
          question_id?: string;
          response_json?: Json;
          is_correct?: boolean;
          points_awarded?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      quiz_receipts: {
        Row: {
          id: string;
          attempt_id: string;
          profile_id: string;
          quiz_id: string;
          quiz_version: number;
          client_attempt_id: string;
          request_hash: string;
          score: number;
          max_score: number;
          percent: number;
          pass_percent: number;
          passed: boolean;
          xp_awarded: number;
          lesson_completed: boolean;
          outcomes_json: Json;
          verified_at: string;
        };
        Insert: {
          id?: string;
          attempt_id: string;
          profile_id: string;
          quiz_id: string;
          quiz_version: number;
          client_attempt_id: string;
          request_hash: string;
          score: number;
          max_score: number;
          percent: number;
          pass_percent: number;
          passed: boolean;
          xp_awarded?: number;
          lesson_completed?: boolean;
          outcomes_json?: Json;
          verified_at?: string;
        };
        Update: {
          id?: string;
          attempt_id?: string;
          profile_id?: string;
          quiz_id?: string;
          quiz_version?: number;
          client_attempt_id?: string;
          request_hash?: string;
          score?: number;
          max_score?: number;
          percent?: number;
          pass_percent?: number;
          passed?: boolean;
          xp_awarded?: number;
          lesson_completed?: boolean;
          outcomes_json?: Json;
          verified_at?: string;
        };
        Relationships: [];
      };
      enrollments: {
        Row: {
          id: string;
          profile_id: string;
          course_id: string;
          operation_id: string | null;
          revision: number;
          enrolled_at: string;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          profile_id: string;
          course_id: string;
          operation_id?: string | null;
          revision?: number;
          enrolled_at?: string;
          completed_at?: string | null;
        };
        Update: {
          id?: string;
          profile_id?: string;
          course_id?: string;
          operation_id?: string | null;
          revision?: number;
          enrolled_at?: string;
          completed_at?: string | null;
        };
        Relationships: [];
      };
      lesson_progress: {
        Row: {
          id: string;
          profile_id: string;
          lesson_id: string;
          course_id: string;
          status: 'not_started' | 'in_progress' | 'completed';
          progress_percent: number;
          position_seconds: number;
          revision: number;
          operation_id: string | null;
          started_at: string | null;
          completed_at: string | null;
          last_position_json: Json | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          lesson_id: string;
          course_id: string;
          status?: 'not_started' | 'in_progress' | 'completed';
          progress_percent?: number;
          position_seconds?: number;
          revision?: number;
          operation_id?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          last_position_json?: Json | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          lesson_id?: string;
          course_id?: string;
          status?: 'not_started' | 'in_progress' | 'completed';
          progress_percent?: number;
          position_seconds?: number;
          revision?: number;
          operation_id?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          last_position_json?: Json | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      course_progress: {
        Row: {
          id: string;
          profile_id: string;
          course_id: string;
          percent: number;
          completed_lessons: number;
          total_lessons: number;
          completed_modules: number;
          total_modules: number;
          last_lesson_id: string | null;
          last_activity_at: string | null;
          completed_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          course_id: string;
          percent?: number;
          completed_lessons?: number;
          total_lessons?: number;
          completed_modules?: number;
          total_modules?: number;
          last_lesson_id?: string | null;
          last_activity_at?: string | null;
          completed_at?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          course_id?: string;
          percent?: number;
          completed_lessons?: number;
          total_lessons?: number;
          completed_modules?: number;
          total_modules?: number;
          last_lesson_id?: string | null;
          last_activity_at?: string | null;
          completed_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      xp_transactions: {
        Row: {
          id: string;
          profile_id: string;
          event_key: string;
          amount: number;
          reason: string | null;
          course_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          event_key: string;
          amount: number;
          reason?: string | null;
          course_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          event_key?: string;
          amount?: number;
          reason?: string | null;
          course_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      user_levels: {
        Row: {
          profile_id: string;
          level: number;
          total_xp: number;
          title: string;
          updated_at: string;
        };
        Insert: {
          profile_id: string;
          level?: number;
          total_xp?: number;
          title?: string;
          updated_at?: string;
        };
        Update: {
          profile_id?: string;
          level?: number;
          total_xp?: number;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      missions: {
        Row: {
          id: string;
          key: string;
          title: string;
          description: string | null;
          type: string;
          target: number;
          xp_reward: number;
          icon: string | null;
          active: boolean;
          period: 'daily' | 'weekly';
          created_at: string;
        };
        Insert: {
          id: string;
          key: string;
          title: string;
          description?: string | null;
          type: string;
          target: number;
          xp_reward?: number;
          icon?: string | null;
          active?: boolean;
          period?: 'daily' | 'weekly';
          created_at?: string;
        };
        Update: {
          id?: string;
          key?: string;
          title?: string;
          description?: string | null;
          type?: string;
          target?: number;
          xp_reward?: number;
          icon?: string | null;
          active?: boolean;
          period?: 'daily' | 'weekly';
          created_at?: string;
        };
        Relationships: [];
      };
      mission_progress: {
        Row: {
          id: string;
          profile_id: string;
          mission_id: string;
          progress: number;
          completed: boolean;
          completed_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          mission_id: string;
          progress?: number;
          completed?: boolean;
          completed_at?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          mission_id?: string;
          progress?: number;
          completed?: boolean;
          completed_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      achievements: {
        Row: {
          id: string;
          key: string;
          title: string;
          description: string | null;
          icon: string | null;
          condition_type: string;
          condition_target: number;
          xp_reward: number;
          tier: string;
          created_at: string;
        };
        Insert: {
          id: string;
          key: string;
          title: string;
          description?: string | null;
          icon?: string | null;
          condition_type: string;
          condition_target: number;
          xp_reward?: number;
          tier?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          key?: string;
          title?: string;
          description?: string | null;
          icon?: string | null;
          condition_type?: string;
          condition_target?: number;
          xp_reward?: number;
          tier?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      user_achievements: {
        Row: {
          id: string;
          profile_id: string;
          achievement_id: string;
          unlocked_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          achievement_id: string;
          unlocked_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          achievement_id?: string;
          unlocked_at?: string;
        };
        Relationships: [];
      };
      streak_days: {
        Row: {
          id: string;
          profile_id: string;
          day: string;
          minutes: number;
          lessons_completed: number;
          xp_earned: number;
          goal_met: boolean;
          tz: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          day: string;
          minutes?: number;
          lessons_completed?: number;
          xp_earned?: number;
          goal_met?: boolean;
          tz?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          day?: string;
          minutes?: number;
          lessons_completed?: number;
          xp_earned?: number;
          goal_met?: boolean;
          tz?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      learning_activity: {
        Row: {
          id: string;
          profile_id: string;
          course_id: string | null;
          lesson_id: string | null;
          type: string;
          minutes: number;
          xp: number;
          day: string;
          tz: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          course_id?: string | null;
          lesson_id?: string | null;
          type: string;
          minutes?: number;
          xp?: number;
          day: string;
          tz?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          course_id?: string | null;
          lesson_id?: string | null;
          type?: string;
          minutes?: number;
          xp?: number;
          day?: string;
          tz?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      saved_items: {
        Row: {
          id: string;
          profile_id: string;
          item_type: 'course' | 'lesson';
          item_id: string;
          bookmarked: boolean;
          revision: number;
          operation_id: string | null;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          item_type: 'course' | 'lesson';
          item_id: string;
          bookmarked?: boolean;
          revision?: number;
          operation_id?: string | null;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          item_type?: 'course' | 'lesson';
          item_id?: string;
          bookmarked?: boolean;
          revision?: number;
          operation_id?: string | null;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      learning_notes: {
        Row: {
          id: string;
          profile_id: string;
          lesson_id: string;
          body: string;
          revision: number;
          operation_id: string | null;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          lesson_id: string;
          body: string;
          revision?: number;
          operation_id?: string | null;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          lesson_id?: string;
          body?: string;
          revision?: number;
          operation_id?: string | null;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      learning_events: {
        Row: {
          id: string;
          profile_id: string;
          title: string;
          notes: string | null;
          course_id: string | null;
          lesson_id: string | null;
          starts_at: string;
          duration_minutes: number;
          tz: string;
          status: 'planned' | 'completed' | 'cancelled';
          revision: number;
          operation_id: string | null;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          title: string;
          notes?: string | null;
          course_id?: string | null;
          lesson_id?: string | null;
          starts_at: string;
          duration_minutes: number;
          tz?: string;
          status?: 'planned' | 'completed' | 'cancelled';
          revision?: number;
          operation_id?: string | null;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          title?: string;
          notes?: string | null;
          course_id?: string | null;
          lesson_id?: string | null;
          starts_at?: string;
          duration_minutes?: number;
          tz?: string;
          status?: 'planned' | 'completed' | 'cancelled';
          revision?: number;
          operation_id?: string | null;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string;
          profile_id: string;
          title: string;
          body: string | null;
          kind: string;
          screen_route: string | null;
          read: boolean;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          title: string;
          body?: string | null;
          kind?: string;
          screen_route?: string | null;
          read?: boolean;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          title?: string;
          body?: string | null;
          kind?: string;
          screen_route?: string | null;
          read?: boolean;
          read_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      search_history: {
        Row: {
          id: string;
          profile_id: string;
          query: string;
          result_count: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          query: string;
          result_count?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          query?: string;
          result_count?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      contact_messages: {
        Row: {
          id: string;
          name: string;
          email: string;
          subject: string;
          message: string;
          profile_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          email: string;
          subject: string;
          message: string;
          profile_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          email?: string;
          subject?: string;
          message?: string;
          profile_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      user_devices: {
        Row: {
          id: string;
          profile_id: string;
          push_token: string;
          platform: 'ios' | 'android';
          active: boolean;
          last_seen_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          push_token: string;
          platform: 'ios' | 'android';
          active?: boolean;
          last_seen_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          push_token?: string;
          platform?: 'ios' | 'android';
          active?: boolean;
          last_seen_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      content_downloads: {
        Row: {
          id: string;
          profile_id: string;
          course_id: string;
          lesson_id: string;
          asset_id: string;
          content_version: number;
          checksum: string | null;
          bytes: number | null;
          status: 'entitled' | 'downloaded' | 'stale' | 'revoked';
          downloaded_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          course_id: string;
          lesson_id: string;
          asset_id: string;
          content_version?: number;
          checksum?: string | null;
          bytes?: number | null;
          status?: 'entitled' | 'downloaded' | 'stale' | 'revoked';
          downloaded_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          course_id?: string;
          lesson_id?: string;
          asset_id?: string;
          content_version?: number;
          checksum?: string | null;
          bytes?: number | null;
          status?: 'entitled' | 'downloaded' | 'stale' | 'revoked';
          downloaded_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      operation_idempotency: {
        Row: {
          id: string;
          profile_id: string;
          operation_id: string;
          operation_kind: string;
          request_hash: string;
          status: 'in_progress' | 'completed' | 'failed';
          response_json: Json | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          operation_id: string;
          operation_kind: string;
          request_hash: string;
          status?: 'in_progress' | 'completed' | 'failed';
          response_json?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          operation_id?: string;
          operation_kind?: string;
          request_hash?: string;
          status?: 'in_progress' | 'completed' | 'failed';
          response_json?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      answer_options_view: {
        Row: {
          id: string;
          question_id: string;
          label: string;
          position: number;
        };
        Relationships: [];
      };
      course_stats: {
        Row: {
          course_id: string;
          module_count: number;
          lesson_count: number;
          lesson_minutes: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      get_course_text_download_manifest: {
        Args: { p_course_id: string; p_scope: string; p_scope_id: string };
        Returns: Json;
      };
      record_study_minutes_v2: {
        Args: { p_minutes: number; p_operation_id: string };
        Returns: Json;
      };
      tr_normalize_text: {
        Args: { p_text: string };
        Returns: string;
      };
      is_admin: {
        Args: { p_uid?: string };
        Returns: boolean;
      };
      is_content_manager: {
        Args: { p_uid?: string };
        Returns: boolean;
      };
      is_course_published: {
        Args: { p_course_id: string };
        Returns: boolean;
      };
      enroll_in_course: {
        Args: { p_course_id: string };
        Returns: Database['public']['Tables']['enrollments']['Row'];
      };
      mark_lesson_started: {
        Args: { p_lesson_id: string };
        Returns: Database['public']['Tables']['lesson_progress']['Row'];
      };
      save_video_position: {
        Args: {
          p_lesson_id: string;
          p_position: number;
          p_last?: Json | null;
        };
        Returns: Database['public']['Tables']['lesson_progress']['Row'];
      };
      current_streak: {
        Args: { p_profile?: string };
        Returns: number;
      };
      longest_streak: {
        Args: { p_profile?: string };
        Returns: number;
      };
      normalize_tr_answer: {
        Args: { p_text: string; p_case_sensitive?: boolean };
        Returns: string;
      };
      submit_quiz_verified: {
        Args: {
          p_quiz_id: string;
          p_quiz_version: number;
          p_client_attempt_id: string;
          p_request_hash: string;
          p_answers: Json;
        };
        Returns: Json;
      };
      read_verified_receipt: {
        Args: { p_client_attempt_id: string };
        Returns: Json | null;
      };
      enroll_in_course_v2: {
        Args: { p_course_id: string; p_operation_id: string };
        Returns: Database['public']['Tables']['enrollments']['Row'];
      };
      complete_lesson_v2: {
        Args: { p_lesson_id: string; p_operation_id: string };
        Returns: Json;
      };
      complete_lesson: {
        Args: { p_lesson_id: string };
        Returns: Json;
      };
      mark_lesson_started_v2: {
        Args: { p_lesson_id: string; p_operation_id: string };
        Returns: Database['public']['Tables']['lesson_progress']['Row'];
      };
      save_video_position_v2: {
        Args: {
          p_lesson_id: string;
          p_position_seconds: number;
          p_revision: number;
          p_last_position_json?: Json | null;
        };
        Returns: Database['public']['Tables']['lesson_progress']['Row'];
      };
      set_bookmark_v2: {
        Args: {
          p_item_type: 'course' | 'lesson';
          p_item_id: string;
          p_desired_state: boolean;
          p_expected_revision: number;
          p_operation_id: string;
        };
        Returns: Database['public']['Tables']['saved_items']['Row'];
      };
    };
  };
};

export type Tables<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Row'];
export type TablesInsert<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Insert'];
export type TablesUpdate<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Update'];
export type Views<T extends keyof Database['public']['Views']> =
  Database['public']['Views'][T]['Row'];
