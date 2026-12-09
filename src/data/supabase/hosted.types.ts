export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      announcements: {
        Row: {
          audience: string
          audience_user_id: string | null
          body: string
          created_at: string
          created_by: string | null
          href: string | null
          id: string
          publish_at: string
          published: boolean
          title: string
        }
        ComputedFields: never
        Insert: {
          audience?: string
          audience_user_id?: string | null
          body: string
          created_at?: string
          created_by?: string | null
          href?: string | null
          id?: string
          publish_at?: string
          published?: boolean
          title: string
        }
        Update: {
          audience?: string
          audience_user_id?: string | null
          body?: string
          created_at?: string
          created_by?: string | null
          href?: string | null
          id?: string
          publish_at?: string
          published?: boolean
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      answer_options: {
        Row: {
          created_at: string
          id: string
          is_correct: boolean
          label: string
          match_key: string | null
          position: number
          question_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          is_correct?: boolean
          label: string
          match_key?: string | null
          position?: number
          question_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_correct?: boolean
          label?: string
          match_key?: string | null
          position?: number
          question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "answer_options_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
        ]
      }
      app_meta: {
        Row: {
          key: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          meta_json: NonNullable<Json>
          result: string
          target_id: string | null
          target_type: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          meta_json?: NonNullable<Json>
          result?: string
          target_id?: string | null
          target_type: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          meta_json?: NonNullable<Json>
          result?: string
          target_id?: string | null
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          accent: string | null
          artwork_key: string | null
          created_at: string
          description: string | null
          id: string
          name: string
          position: number
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accent?: string | null
          artwork_key?: string | null
          created_at?: string
          description?: string | null
          id: string
          name: string
          position?: number
          slug: string
          updated_at?: string
        }
        Update: {
          accent?: string | null
          artwork_key?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          position?: number
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      content_reports: {
        Row: {
          category: string
          course_id: string | null
          created_at: string
          id: string
          lesson_id: string | null
          message: string
          profile_id: string
          quiz_id: string | null
          resolution_note: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category: string
          course_id?: string | null
          created_at?: string
          id?: string
          lesson_id?: string | null
          message: string
          profile_id: string
          quiz_id?: string | null
          resolution_note?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          category?: string
          course_id?: string | null
          created_at?: string
          id?: string
          lesson_id?: string | null
          message?: string
          profile_id?: string
          quiz_id?: string | null
          resolution_note?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_reports_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reports_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reports_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reports_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reports_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      course_bookmarks: {
        Row: {
          course_id: string
          created_at: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          profile_id: string
        }
        Update: {
          course_id?: string
          created_at?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_bookmarks_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_bookmarks_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_bookmarks_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      course_finals: {
        Row: {
          course_id: string
          created_at: string
          description: string | null
          id: string
          pass_percent: number
          published: boolean
          time_limit_seconds: number | null
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          description?: string | null
          id: string
          pass_percent?: number
          published?: boolean
          time_limit_seconds?: number | null
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          course_id?: string
          created_at?: string
          description?: string | null
          id?: string
          pass_percent?: number
          published?: boolean
          time_limit_seconds?: number | null
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_finals_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: true
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_finals_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: true
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
        ]
      }
      course_likes: {
        Row: {
          course_id: string
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          user_id: string
        }
        Update: {
          course_id?: string
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_likes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_likes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
        ]
      }
      course_modules: {
        Row: {
          completion_requirement: string
          course_id: string
          created_at: string
          description: string | null
          id: string
          name: string
          position: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completion_requirement?: string
          course_id: string
          created_at?: string
          description?: string | null
          id: string
          name: string
          position?: number
          updated_at?: string
        }
        Update: {
          completion_requirement?: string
          course_id?: string
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_modules_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_modules_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
        ]
      }
      course_progress: {
        Row: {
          completed_at: string | null
          completed_lessons: number
          completed_modules: number
          course_id: string
          id: string
          last_activity_at: string | null
          last_lesson_id: string | null
          percent: number
          profile_id: string
          total_lessons: number
          total_modules: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          completed_lessons?: number
          completed_modules?: number
          course_id: string
          id?: string
          last_activity_at?: string | null
          last_lesson_id?: string | null
          percent?: number
          profile_id: string
          total_lessons?: number
          total_modules?: number
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          completed_lessons?: number
          completed_modules?: number
          course_id?: string
          id?: string
          last_activity_at?: string | null
          last_lesson_id?: string | null
          percent?: number
          profile_id?: string
          total_lessons?: number
          total_modules?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_progress_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_progress_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_progress_last_lesson_id_fkey"
            columns: ["last_lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_progress_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      course_revisions: {
        Row: {
          course_id: string
          created_at: string
          created_by: string | null
          id: string
          revision: number
          snapshot_json: NonNullable<Json>
          status: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          revision: number
          snapshot_json: NonNullable<Json>
          status?: string
        }
        Update: {
          course_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          revision?: number
          snapshot_json?: NonNullable<Json>
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_revisions_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_revisions_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_revisions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          category_id: string | null
          content_version: number
          cover_key: string | null
          created_at: string
          description: string | null
          difficulty: string
          estimated_minutes: number | null
          id: string
          instructor_name: string | null
          instructor_title: string | null
          language: string
          min_quiz_percent: number
          outcomes_json: NonNullable<Json>
          owner_id: string | null
          prerequisites_json: NonNullable<Json>
          published: boolean
          published_at: string | null
          requires_final: boolean
          requires_projects: boolean
          review_note: string | null
          review_status: string
          search_vector: unknown
          skills_json: NonNullable<Json>
          slug: string
          subtitle: string | null
          target_audience: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          content_version?: number
          cover_key?: string | null
          created_at?: string
          description?: string | null
          difficulty?: string
          estimated_minutes?: number | null
          id: string
          instructor_name?: string | null
          instructor_title?: string | null
          language?: string
          min_quiz_percent?: number
          outcomes_json?: NonNullable<Json>
          owner_id?: string | null
          prerequisites_json?: NonNullable<Json>
          published?: boolean
          published_at?: string | null
          requires_final?: boolean
          requires_projects?: boolean
          review_note?: string | null
          review_status?: string
          search_vector?: unknown
          skills_json?: NonNullable<Json>
          slug: string
          subtitle?: string | null
          target_audience?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          content_version?: number
          cover_key?: string | null
          created_at?: string
          description?: string | null
          difficulty?: string
          estimated_minutes?: number | null
          id?: string
          instructor_name?: string | null
          instructor_title?: string | null
          language?: string
          min_quiz_percent?: number
          outcomes_json?: NonNullable<Json>
          owner_id?: string | null
          prerequisites_json?: NonNullable<Json>
          published?: boolean
          published_at?: string | null
          requires_final?: boolean
          requires_projects?: boolean
          review_note?: string | null
          review_status?: string
          search_vector?: unknown
          skills_json?: NonNullable<Json>
          slug?: string
          subtitle?: string | null
          target_audience?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courses_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      enrollments: {
        Row: {
          completed_at: string | null
          course_id: string
          enrolled_at: string
          id: string
          operation_id: string | null
          profile_id: string
          revision: number
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          course_id: string
          enrolled_at?: string
          id?: string
          operation_id?: string | null
          profile_id: string
          revision?: number
        }
        Update: {
          completed_at?: string | null
          course_id?: string
          enrolled_at?: string
          id?: string
          operation_id?: string | null
          profile_id?: string
          revision?: number
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      final_answer_options: {
        Row: {
          id: string
          is_correct: boolean
          label: string
          match_key: string | null
          position: number
          question_id: string
        }
        ComputedFields: never
        Insert: {
          id: string
          is_correct?: boolean
          label: string
          match_key?: string | null
          position: number
          question_id: string
        }
        Update: {
          id?: string
          is_correct?: boolean
          label?: string
          match_key?: string | null
          position?: number
          question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "final_answer_options_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "final_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      final_answers: {
        Row: {
          attempt_id: string
          is_correct: boolean
          points_awarded: number
          question_id: string
          response_json: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          attempt_id: string
          is_correct?: boolean
          points_awarded?: number
          question_id: string
          response_json?: NonNullable<Json>
        }
        Update: {
          attempt_id?: string
          is_correct?: boolean
          points_awarded?: number
          question_id?: string
          response_json?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "final_answers_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "final_attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "final_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "final_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      final_attempts: {
        Row: {
          client_attempt_id: string
          completed_at: string | null
          course_id: string
          final_id: string
          final_version: number
          id: string
          max_score: number
          passed: boolean
          percent: number
          profile_id: string
          score: number
          started_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          client_attempt_id: string
          completed_at?: string | null
          course_id: string
          final_id: string
          final_version?: number
          id?: string
          max_score?: number
          passed?: boolean
          percent?: number
          profile_id: string
          score?: number
          started_at?: string
          status?: string
        }
        Update: {
          client_attempt_id?: string
          completed_at?: string | null
          course_id?: string
          final_id?: string
          final_version?: number
          id?: string
          max_score?: number
          passed?: boolean
          percent?: number
          profile_id?: string
          score?: number
          started_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "final_attempts_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "final_attempts_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "final_attempts_final_id_fkey"
            columns: ["final_id"]
            isOneToOne: false
            referencedRelation: "course_finals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "final_attempts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      final_questions: {
        Row: {
          explanation: string | null
          final_id: string
          id: string
          payload_json: NonNullable<Json>
          points: number
          position: number
          prompt: string
          type: string
        }
        ComputedFields: never
        Insert: {
          explanation?: string | null
          final_id: string
          id: string
          payload_json?: NonNullable<Json>
          points?: number
          position: number
          prompt: string
          type: string
        }
        Update: {
          explanation?: string | null
          final_id?: string
          id?: string
          payload_json?: NonNullable<Json>
          points?: number
          position?: number
          prompt?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "final_questions_final_id_fkey"
            columns: ["final_id"]
            isOneToOne: false
            referencedRelation: "course_finals"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_activity: {
        Row: {
          course_id: string | null
          id: string
          kind: string
          lesson_id: string | null
          occurred_at: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          course_id?: string | null
          id?: string
          kind: string
          lesson_id?: string | null
          occurred_at?: string
          profile_id: string
        }
        Update: {
          course_id?: string | null
          id?: string
          kind?: string
          lesson_id?: string | null
          occurred_at?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "learning_activity_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_activity_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_activity_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_activity_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_notes: {
        Row: {
          body: string
          course_id: string
          created_at: string
          deleted_at: string | null
          id: string
          lesson_id: string
          profile_id: string
          revision: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          course_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          lesson_id: string
          profile_id: string
          revision?: number
          updated_at?: string
        }
        Update: {
          body?: string
          course_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          lesson_id?: string
          profile_id?: string
          revision?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "learning_notes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_notes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_notes_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_notes_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_path_courses: {
        Row: {
          course_id: string
          path_id: string
          position: number
        }
        ComputedFields: never
        Insert: {
          course_id: string
          path_id: string
          position?: number
        }
        Update: {
          course_id?: string
          path_id?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "learning_path_courses_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_path_courses_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_path_courses_path_id_fkey"
            columns: ["path_id"]
            isOneToOne: false
            referencedRelation: "learning_paths"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_paths: {
        Row: {
          audience: string | null
          created_at: string
          description: string
          estimated_minutes: number
          id: string
          level: string
          next_steps: string | null
          position: number
          prerequisites_json: NonNullable<Json>
          published: boolean
          purpose: string | null
          skills_json: NonNullable<Json>
          slug: string
          subtitle: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audience?: string | null
          created_at?: string
          description?: string
          estimated_minutes?: number
          id: string
          level?: string
          next_steps?: string | null
          position?: number
          prerequisites_json?: NonNullable<Json>
          published?: boolean
          purpose?: string | null
          skills_json?: NonNullable<Json>
          slug: string
          subtitle?: string
          title: string
          updated_at?: string
        }
        Update: {
          audience?: string | null
          created_at?: string
          description?: string
          estimated_minutes?: number
          id?: string
          level?: string
          next_steps?: string | null
          position?: number
          prerequisites_json?: NonNullable<Json>
          published?: boolean
          purpose?: string | null
          skills_json?: NonNullable<Json>
          slug?: string
          subtitle?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      legal_documents: {
        Row: {
          content: string
          content_hash: string
          created_at: string
          document_type: string
          effective_at: string | null
          id: string
          locale: string
          published_at: string | null
          status: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          content: string
          content_hash: string
          created_at?: string
          document_type: string
          effective_at?: string | null
          id: string
          locale?: string
          published_at?: string | null
          status?: string
          title: string
          updated_at?: string
          version: number
        }
        Update: {
          content?: string
          content_hash?: string
          created_at?: string
          document_type?: string
          effective_at?: string | null
          id?: string
          locale?: string
          published_at?: string | null
          status?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      lesson_assets: {
        Row: {
          bytes: number | null
          checksum: string | null
          id: string
          kind: string
          lesson_id: string
          uri: string
          version: number
        }
        ComputedFields: never
        Insert: {
          bytes?: number | null
          checksum?: string | null
          id?: string
          kind: string
          lesson_id: string
          uri: string
          version?: number
        }
        Update: {
          bytes?: number | null
          checksum?: string | null
          id?: string
          kind?: string
          lesson_id?: string
          uri?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "lesson_assets_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_blocks: {
        Row: {
          created_at: string
          id: string
          lesson_id: string
          payload_json: NonNullable<Json>
          position: number
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          lesson_id: string
          payload_json?: NonNullable<Json>
          position?: number
          type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          lesson_id?: string
          payload_json?: NonNullable<Json>
          position?: number
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_blocks_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_bookmarks: {
        Row: {
          course_id: string
          created_at: string
          lesson_id: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          lesson_id: string
          profile_id: string
        }
        Update: {
          course_id?: string
          created_at?: string
          lesson_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_bookmarks_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_bookmarks_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_bookmarks_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_bookmarks_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_highlights: {
        Row: {
          block_id: string
          created_at: string
          id: string
          lesson_id: string
          profile_id: string
          snippet: string
        }
        ComputedFields: never
        Insert: {
          block_id: string
          created_at?: string
          id?: string
          lesson_id: string
          profile_id: string
          snippet: string
        }
        Update: {
          block_id?: string
          created_at?: string
          id?: string
          lesson_id?: string
          profile_id?: string
          snippet?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_highlights_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_highlights_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_progress: {
        Row: {
          completed_at: string | null
          course_id: string
          id: string
          lesson_id: string
          position_seconds: number
          profile_id: string
          progress_percent: number
          revision: number
          started_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          course_id: string
          id?: string
          lesson_id: string
          position_seconds?: number
          profile_id: string
          progress_percent?: number
          revision?: number
          started_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          course_id?: string
          id?: string
          lesson_id?: string
          position_seconds?: number
          profile_id?: string
          progress_percent?: number
          revision?: number
          started_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_progress_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_progress_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_progress_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_progress_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lessons: {
        Row: {
          blocks_version: number
          completion_rule: string
          created_at: string
          estimated_minutes: number | null
          id: string
          module_id: string
          objective: string | null
          position: number
          preview: boolean
          title: string
          type: string
          updated_at: string
          xp_reward: number
        }
        ComputedFields: never
        Insert: {
          blocks_version?: number
          completion_rule?: string
          created_at?: string
          estimated_minutes?: number | null
          id: string
          module_id: string
          objective?: string | null
          position?: number
          preview?: boolean
          title: string
          type?: string
          updated_at?: string
          xp_reward?: number
        }
        Update: {
          blocks_version?: number
          completion_rule?: string
          created_at?: string
          estimated_minutes?: number | null
          id?: string
          module_id?: string
          objective?: string | null
          position?: number
          preview?: boolean
          title?: string
          type?: string
          updated_at?: string
          xp_reward?: number
        }
        Relationships: [
          {
            foreignKeyName: "lessons_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "course_modules"
            referencedColumns: ["id"]
          },
        ]
      }
      media_assets: {
        Row: {
          bytes: number
          created_at: string
          created_by: string | null
          id: string
          mime: string
          path: string
        }
        ComputedFields: never
        Insert: {
          bytes: number
          created_at?: string
          created_by?: string | null
          id?: string
          mime: string
          path: string
        }
        Update: {
          bytes?: number
          created_at?: string
          created_by?: string | null
          id?: string
          mime?: string
          path?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_assets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      mini_project_progress: {
        Row: {
          checked_indexes: number[]
          completed_at: string | null
          profile_id: string
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          checked_indexes?: number[]
          completed_at?: string | null
          profile_id: string
          project_id: string
          updated_at?: string
        }
        Update: {
          checked_indexes?: number[]
          completed_at?: string | null
          profile_id?: string
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mini_project_progress_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mini_project_progress_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "mini_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      mini_projects: {
        Row: {
          checklist_json: NonNullable<Json>
          course_id: string
          created_at: string
          description: string
          estimated_minutes: number
          expected_output: string
          goals_json: NonNullable<Json>
          hints_json: NonNullable<Json>
          id: string
          level: string
          published: boolean
          requirements_json: NonNullable<Json>
          slug: string
          solution_code: string
          solution_language: string
          starter_code: string
          starter_language: string
          steps_json: NonNullable<Json>
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          checklist_json?: NonNullable<Json>
          course_id: string
          created_at?: string
          description?: string
          estimated_minutes?: number
          expected_output?: string
          goals_json?: NonNullable<Json>
          hints_json?: NonNullable<Json>
          id: string
          level?: string
          published?: boolean
          requirements_json?: NonNullable<Json>
          slug: string
          solution_code?: string
          solution_language?: string
          starter_code?: string
          starter_language?: string
          steps_json?: NonNullable<Json>
          title: string
          updated_at?: string
        }
        Update: {
          checklist_json?: NonNullable<Json>
          course_id?: string
          created_at?: string
          description?: string
          estimated_minutes?: number
          expected_output?: string
          goals_json?: NonNullable<Json>
          hints_json?: NonNullable<Json>
          id?: string
          level?: string
          published?: boolean
          requirements_json?: NonNullable<Json>
          slug?: string
          solution_code?: string
          solution_language?: string
          starter_code?: string
          starter_language?: string
          steps_json?: NonNullable<Json>
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mini_projects_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mini_projects_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_reads: {
        Row: {
          notification_id: string
          profile_id: string
          read_at: string
        }
        ComputedFields: never
        Insert: {
          notification_id: string
          profile_id: string
          read_at?: string
        }
        Update: {
          notification_id?: string
          profile_id?: string
          read_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_reads_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          audience: string
          body: string | null
          created_at: string
          href: string | null
          id: string
          title: string
          type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          body?: string | null
          created_at?: string
          href?: string | null
          id?: string
          title: string
          type?: string
          user_id?: string | null
        }
        Update: {
          audience?: string
          body?: string | null
          created_at?: string
          href?: string | null
          id?: string
          title?: string
          type?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      operation_idempotency: {
        Row: {
          created_at: string
          operation_id: string
          profile_id: string
          request_hash: string
          result_json: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          operation_id: string
          profile_id: string
          request_hash: string
          result_json?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          operation_id?: string
          profile_id?: string
          request_hash?: string
          result_json?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "operation_idempotency_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_answers: {
        Row: {
          attempt_id: string
          is_correct: boolean
          points_awarded: number
          question_id: string
          response_json: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          attempt_id: string
          is_correct?: boolean
          points_awarded?: number
          question_id: string
          response_json?: NonNullable<Json>
        }
        Update: {
          attempt_id?: string
          is_correct?: boolean
          points_awarded?: number
          question_id?: string
          response_json?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "practice_answers_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "practice_attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_attempts: {
        Row: {
          client_attempt_id: string
          completed_at: string | null
          id: string
          max_score: number
          percent: number
          profile_id: string
          quiz_id: string
          score: number
          source_attempt_id: string | null
          started_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          client_attempt_id: string
          completed_at?: string | null
          id?: string
          max_score?: number
          percent?: number
          profile_id: string
          quiz_id: string
          score?: number
          source_attempt_id?: string | null
          started_at?: string
          status?: string
        }
        Update: {
          client_attempt_id?: string
          completed_at?: string | null
          id?: string
          max_score?: number
          percent?: number
          profile_id?: string
          quiz_id?: string
          score?: number
          source_attempt_id?: string | null
          started_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "practice_attempts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_attempts_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_attempts_source_attempt_id_fkey"
            columns: ["source_attempt_id"]
            isOneToOne: false
            referencedRelation: "quiz_attempts"
            referencedColumns: ["id"]
          },
        ]
      }
      privacy_requests: {
        Row: {
          created_at: string
          details: string
          id: string
          request_type: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: string
          id?: string
          request_type: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          details?: string
          id?: string
          request_type?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          account_status: string
          avatar_url: string | null
          bio: string | null
          created_at: string
          display_name: string | null
          expertise: string | null
          first_name: string | null
          id: string
          instructor_title: string | null
          last_name: string | null
          onboarding_completed: boolean
          revision: number
          role: string
          updated_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          account_status?: string
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          expertise?: string | null
          first_name?: string | null
          id: string
          instructor_title?: string | null
          last_name?: string | null
          onboarding_completed?: boolean
          revision?: number
          role?: string
          updated_at?: string
          username?: string | null
        }
        Update: {
          account_status?: string
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          expertise?: string | null
          first_name?: string | null
          id?: string
          instructor_title?: string | null
          last_name?: string | null
          onboarding_completed?: boolean
          revision?: number
          role?: string
          updated_at?: string
          username?: string | null
        }
        Relationships: []
      }
      publication_receipts: {
        Row: {
          course_id: string
          id: string
          published_at: string
          published_by: string | null
          revision: number
        }
        ComputedFields: never
        Insert: {
          course_id: string
          id?: string
          published_at?: string
          published_by?: string | null
          revision: number
        }
        Update: {
          course_id?: string
          id?: string
          published_at?: string
          published_by?: string | null
          revision?: number
        }
        Relationships: [
          {
            foreignKeyName: "publication_receipts_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "publication_receipts_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "publication_receipts_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      questions: {
        Row: {
          created_at: string
          explanation: string | null
          id: string
          payload_json: NonNullable<Json>
          points: number
          position: number
          prompt: string
          quiz_id: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          explanation?: string | null
          id: string
          payload_json?: NonNullable<Json>
          points?: number
          position?: number
          prompt: string
          quiz_id: string
          type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          explanation?: string | null
          id?: string
          payload_json?: NonNullable<Json>
          points?: number
          position?: number
          prompt?: string
          quiz_id?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "questions_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_answers: {
        Row: {
          attempt_id: string
          is_correct: boolean
          points_awarded: number
          question_id: string
          response_json: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          attempt_id: string
          is_correct?: boolean
          points_awarded?: number
          question_id: string
          response_json?: NonNullable<Json>
        }
        Update: {
          attempt_id?: string
          is_correct?: boolean
          points_awarded?: number
          question_id?: string
          response_json?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "quiz_answers_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "quiz_attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_attempts: {
        Row: {
          client_attempt_id: string | null
          completed_at: string | null
          id: string
          lesson_id: string | null
          max_score: number
          passed: boolean
          percent: number
          profile_id: string
          quiz_id: string
          quiz_version: number
          request_hash: string | null
          score: number
          started_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          client_attempt_id?: string | null
          completed_at?: string | null
          id?: string
          lesson_id?: string | null
          max_score?: number
          passed?: boolean
          percent?: number
          profile_id: string
          quiz_id: string
          quiz_version?: number
          request_hash?: string | null
          score?: number
          started_at?: string
          status?: string
        }
        Update: {
          client_attempt_id?: string | null
          completed_at?: string | null
          id?: string
          lesson_id?: string | null
          max_score?: number
          passed?: boolean
          percent?: number
          profile_id?: string
          quiz_id?: string
          quiz_version?: number
          request_hash?: string | null
          score?: number
          started_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_attempts_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_attempts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_attempts_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_receipts: {
        Row: {
          attempt_id: string
          id: string
          max_score: number
          pass_percent: number
          passed: boolean
          percent: number
          profile_id: string
          quiz_id: string
          quiz_version: number
          score: number
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          attempt_id: string
          id?: string
          max_score: number
          pass_percent: number
          passed: boolean
          percent: number
          profile_id: string
          quiz_id: string
          quiz_version: number
          score: number
          verified_at?: string
        }
        Update: {
          attempt_id?: string
          id?: string
          max_score?: number
          pass_percent?: number
          passed?: boolean
          percent?: number
          profile_id?: string
          quiz_id?: string
          quiz_version?: number
          score?: number
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_receipts_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: true
            referencedRelation: "quiz_attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_receipts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_receipts_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      quizzes: {
        Row: {
          course_id: string
          created_at: string
          description: string | null
          id: string
          lesson_id: string | null
          pass_percent: number
          position: number
          question_count: number
          quiz_version: number
          time_limit_seconds: number | null
          title: string
          updated_at: string
          xp_reward: number
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          description?: string | null
          id: string
          lesson_id?: string | null
          pass_percent?: number
          position?: number
          question_count?: number
          quiz_version?: number
          time_limit_seconds?: number | null
          title: string
          updated_at?: string
          xp_reward?: number
        }
        Update: {
          course_id?: string
          created_at?: string
          description?: string | null
          id?: string
          lesson_id?: string | null
          pass_percent?: number
          position?: number
          question_count?: number
          quiz_version?: number
          time_limit_seconds?: number | null
          title?: string
          updated_at?: string
          xp_reward?: number
        }
        Relationships: [
          {
            foreignKeyName: "quizzes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quizzes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "v_course_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quizzes_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      search_history: {
        Row: {
          created_at: string
          id: string
          profile_id: string
          query: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          profile_id: string
          query: string
        }
        Update: {
          created_at?: string
          id?: string
          profile_id?: string
          query?: string
        }
        Relationships: [
          {
            foreignKeyName: "search_history_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      study_plans: {
        Row: {
          day_of_week: number
          profile_id: string
          target_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          day_of_week: number
          profile_id: string
          target_minutes?: number
          updated_at?: string
        }
        Update: {
          day_of_week?: number
          profile_id?: string
          target_minutes?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "study_plans_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      study_sessions: {
        Row: {
          id: string
          lesson_id: string | null
          minutes: number
          occurred_at: string
          operation_id: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          lesson_id?: string | null
          minutes: number
          occurred_at?: string
          operation_id: string
          profile_id: string
        }
        Update: {
          id?: string
          lesson_id?: string | null
          minutes?: number
          occurred_at?: string
          operation_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "study_sessions_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "study_sessions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_requests: {
        Row: {
          admin_response: string | null
          category: string
          created_at: string
          description: string
          id: string
          status: string
          subject: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_response?: string | null
          category: string
          created_at?: string
          description: string
          id?: string
          status?: string
          subject: string
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_response?: string | null
          category?: string
          created_at?: string
          description?: string
          id?: string
          status?: string
          subject?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_legal_acceptances: {
        Row: {
          accepted_at: string
          document_id: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          document_id: string
          id?: string
          user_id: string
        }
        Update: {
          accepted_at?: string
          document_id?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_legal_acceptances_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "legal_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      user_privacy_preferences: {
        Row: {
          analytics_opt_in: boolean
          marketing_opt_in: boolean
          profile_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          analytics_opt_in?: boolean
          marketing_opt_in?: boolean
          profile_id: string
          updated_at?: string
        }
        Update: {
          analytics_opt_in?: boolean
          marketing_opt_in?: boolean
          profile_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_privacy_preferences_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_settings: {
        Row: {
          auto_next_lesson: boolean
          created_at: string
          daily_goal_minutes: number
          default_video_speed: number
          font_scale: number
          haptics_enabled: boolean
          high_contrast: boolean
          language: string
          liquid_glass_mode: string
          notify_announcements: boolean
          notify_course_updates: boolean
          notify_new_courses: boolean
          notify_reminders: boolean
          profile_id: string
          profile_visibility: string
          reading_theme: string
          reduce_motion: boolean
          reduce_transparency: boolean
          reminder_days: string
          reminder_time: string | null
          revision: number
          theme_preference: string
          timezone: string
          updated_at: string
          weekly_goal_minutes: number
        }
        ComputedFields: never
        Insert: {
          auto_next_lesson?: boolean
          created_at?: string
          daily_goal_minutes?: number
          default_video_speed?: number
          font_scale?: number
          haptics_enabled?: boolean
          high_contrast?: boolean
          language?: string
          liquid_glass_mode?: string
          notify_announcements?: boolean
          notify_course_updates?: boolean
          notify_new_courses?: boolean
          notify_reminders?: boolean
          profile_id: string
          profile_visibility?: string
          reading_theme?: string
          reduce_motion?: boolean
          reduce_transparency?: boolean
          reminder_days?: string
          reminder_time?: string | null
          revision?: number
          theme_preference?: string
          timezone?: string
          updated_at?: string
          weekly_goal_minutes?: number
        }
        Update: {
          auto_next_lesson?: boolean
          created_at?: string
          daily_goal_minutes?: number
          default_video_speed?: number
          font_scale?: number
          haptics_enabled?: boolean
          high_contrast?: boolean
          language?: string
          liquid_glass_mode?: string
          notify_announcements?: boolean
          notify_course_updates?: boolean
          notify_new_courses?: boolean
          notify_reminders?: boolean
          profile_id?: string
          profile_visibility?: string
          reading_theme?: string
          reduce_motion?: boolean
          reduce_transparency?: boolean
          reminder_days?: string
          reminder_time?: string | null
          revision?: number
          theme_preference?: string
          timezone?: string
          updated_at?: string
          weekly_goal_minutes?: number
        }
        Relationships: [
          {
            foreignKeyName: "user_settings_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      course_like_counts: {
        Row: {
          course_id: string | null
          like_count: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "course_likes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      v_course_catalog: {
        Row: {
          category_accent: string | null
          category_id: string | null
          category_name: string | null
          category_slug: string | null
          content_version: number | null
          cover_key: string | null
          created_at: string | null
          description: string | null
          difficulty: string | null
          enrollments_count: number | null
          estimated_minutes: number | null
          id: string | null
          instructor_name: string | null
          instructor_title: string | null
          language: string | null
          lesson_count: number | null
          like_count: number | null
          module_count: number | null
          outcomes_json: Json | null
          prerequisites_json: Json | null
          published: boolean | null
          published_at: string | null
          search_vector: unknown
          skills_json: Json | null
          slug: string | null
          subtitle: string | null
          target_audience: string | null
          title: string | null
          total_minutes: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "courses_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      api_set_course_like: {
        Args: { p_course_id: string; p_liked: boolean }
        Returns: Json
      }
      api_course_completion: { Args: { p_course: string }; Returns: Json }
      api_empty_answer: { Args: { p: Json }; Returns: boolean }
      api_final_detail: { Args: { p_course: string }; Returns: Json }
      api_final_intro: { Args: { p_course: string }; Returns: Json }
      api_final_receipt_by_client: {
        Args: { p_client_attempt: string; p_course: string }
        Returns: Json
      }
      api_final_result: { Args: { p_attempt: string }; Returns: Json }
      api_final_start: {
        Args: { p_client_attempt: string; p_course: string }
        Returns: Json
      }
      api_final_submit: {
        Args: { p_answers?: Json; p_attempt: string }
        Returns: Json
      }
      api_practice_start: {
        Args: {
          p_client_attempt: string
          p_quiz: string
          p_source_attempt: string
        }
        Returns: Json
      }
      api_practice_submit: {
        Args: { p_answers?: Json; p_attempt: string }
        Returns: Json
      }
      api_project_progress: {
        Args: { p_checked: number[]; p_project: string }
        Returns: Json
      }
      api_publish_course: { Args: { p_course: string }; Returns: Json }
      api_quiz_attempt_json: { Args: { p_attempt: string }; Returns: Json }
      api_quiz_detail: { Args: { p_quiz: string }; Returns: Json }
      api_quiz_intro: { Args: { p_quiz: string }; Returns: Json }
      api_quiz_receipt_by_client: {
        Args: { p_client_attempt: string }
        Returns: Json
      }
      api_quiz_result: { Args: { p_attempt: string }; Returns: Json }
      api_quiz_save: {
        Args: { p_attempt: string; p_question: string; p_response: Json }
        Returns: undefined
      }
      api_quiz_start: {
        Args: { p_client_attempt?: string; p_quiz: string }
        Returns: Json
      }
      api_quiz_state: { Args: { p_attempt: string }; Returns: Json }
      api_quiz_submit: {
        Args: { p_answers?: Json; p_attempt: string }
        Returns: Json
      }
      api_restore_course: {
        Args: { p_course: string; p_revision: number }
        Returns: Json
      }
      api_save_quiz_questions: {
        Args: { p_questions: Json; p_quiz: string }
        Returns: Json
      }
      api_save_video_position: {
        Args: {
          p_lesson: string
          p_position_seconds: number
          p_revision?: number
        }
        Returns: Json
      }
      api_score_question: {
        Args: {
          p_options: Json
          p_points: number
          p_response: Json
          p_type: string
        }
        Returns: Json
      }
      api_studio_analytics: { Args: Record<PropertyKey, never>; Returns: Json }
      api_studio_missing_domains: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      api_studio_quiz_detail: { Args: { p_quiz_id: string }; Returns: Json }
      api_studio_students: { Args: Record<PropertyKey, never>; Returns: Json }
      api_studio_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      api_sync_course_completion: {
        Args: { p_course: string }
        Returns: boolean
      }
      complete_lesson: {
        Args: { p_lesson: string; p_profile: string }
        Returns: Json
      }
      complete_lesson_self: { Args: { p_lesson: string }; Returns: Json }
      course_enrollment_count: {
        Args: { p_course_id: string }
        Returns: number
      }
      enroll_course: {
        Args: { p_course: string; p_profile: string }
        Returns: Json
      }
      enroll_course_self: { Args: { p_course: string }; Returns: Json }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_enrolled: { Args: { p_course: string }; Returns: boolean }
      recompute_course_progress: {
        Args: { p_course: string; p_profile: string }
        Returns: undefined
      }
      record_study_session: {
        Args: {
          p_lesson_id?: string
          p_minutes: number
          p_operation_id: string
        }
        Returns: Json
      }
      tr_normalize_text: { Args: { p_text: string }; Returns: string }
      tr_sort_key: { Args: { p_text: string }; Returns: string }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const

export type HostedDatabase = Database;
