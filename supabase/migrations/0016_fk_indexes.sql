-- 0016_fk_indexes.sql
-- Supabase performance advisor: unindexed foreign keys on shared+mobile tables.
-- Additive, idempotent. No policy/behaviour change.

create index if not exists idx_announcements_created_by on public.announcements (created_by);
create index if not exists idx_audit_logs_actor on public.audit_logs (actor_id);
create index if not exists idx_content_reports_profile on public.content_reports (profile_id);
create index if not exists idx_content_reports_course on public.content_reports (course_id);
create index if not exists idx_content_reports_lesson on public.content_reports (lesson_id);
create index if not exists idx_content_reports_quiz on public.content_reports (quiz_id);
create index if not exists idx_course_bookmarks_course on public.course_bookmarks (course_id);
create index if not exists idx_course_progress_course on public.course_progress (course_id);
create index if not exists idx_course_progress_last_lesson on public.course_progress (last_lesson_id);
create index if not exists idx_course_revisions_created_by on public.course_revisions (created_by);
create index if not exists idx_enrollments_course on public.enrollments (course_id);
create index if not exists idx_final_answers_question on public.final_answers (question_id);
create index if not exists idx_final_attempts_course on public.final_attempts (course_id);
create index if not exists idx_final_attempts_final on public.final_attempts (final_id);
create index if not exists idx_learning_activity_course on public.learning_activity (course_id);
create index if not exists idx_learning_activity_lesson on public.learning_activity (lesson_id);
create index if not exists idx_learning_notes_course on public.learning_notes (course_id);
create index if not exists idx_learning_notes_lesson on public.learning_notes (lesson_id);
create index if not exists idx_learning_path_courses_course on public.learning_path_courses (course_id);
create index if not exists idx_lesson_assets_lesson on public.lesson_assets (lesson_id);
create index if not exists idx_lesson_progress_course on public.lesson_progress (course_id);
create index if not exists idx_lesson_progress_lesson on public.lesson_progress (lesson_id);
create index if not exists idx_media_assets_created_by on public.media_assets (created_by);
create index if not exists idx_mini_project_progress_project on public.mini_project_progress (project_id);
create index if not exists idx_mini_projects_course on public.mini_projects (course_id);
create index if not exists idx_notification_reads_notification on public.notification_reads (notification_id);
create index if not exists idx_notifications_user on public.notifications (user_id);
create index if not exists idx_practice_answers_question on public.practice_answers (question_id);
create index if not exists idx_practice_attempts_quiz on public.practice_attempts (quiz_id);
create index if not exists idx_practice_attempts_source on public.practice_attempts (source_attempt_id);
create index if not exists idx_publication_receipts_course on public.publication_receipts (course_id);
create index if not exists idx_publication_receipts_published_by on public.publication_receipts (published_by);
create index if not exists idx_quiz_answers_question on public.quiz_answers (question_id);
create index if not exists idx_quiz_attempts_lesson on public.quiz_attempts (lesson_id);
create index if not exists idx_quiz_attempts_quiz on public.quiz_attempts (quiz_id);
create index if not exists idx_quiz_receipts_profile on public.quiz_receipts (profile_id);
create index if not exists idx_quiz_receipts_quiz on public.quiz_receipts (quiz_id);
create index if not exists idx_quizzes_course on public.quizzes (course_id);
create index if not exists idx_quizzes_lesson on public.quizzes (lesson_id);
create index if not exists idx_search_history_profile on public.search_history (profile_id);
