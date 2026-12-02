import type { SqliteDriver, SqliteExecutor } from '../sqlite/driver';

export interface AuthorityMigration {
  readonly version: number;
  readonly name: string;
  readonly checksum: string;
  up(tx: SqliteExecutor): Promise<void>;
}

const CORE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS local_accounts (
    id TEXT PRIMARY KEY,
    normalized_email TEXT NOT NULL UNIQUE,
    verifier TEXT,
    verifier_salt TEXT,
    verifier_version INTEGER,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS local_profiles (
    id TEXT PRIMARY KEY REFERENCES local_accounts(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    locale TEXT NOT NULL DEFAULT 'tr',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS local_roles (
    profile_id TEXT NOT NULL REFERENCES local_profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('student', 'admin')),
    PRIMARY KEY (profile_id, role)
  );
  CREATE TABLE IF NOT EXISTS local_sessions (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES local_profiles(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    generation INTEGER NOT NULL DEFAULT 1 CHECK (generation > 0),
    revoked_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS local_categories (
    id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    description TEXT NOT NULL, accent TEXT NOT NULL, artwork_key TEXT NOT NULL,
    position INTEGER NOT NULL UNIQUE, revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS local_courses (
    id TEXT PRIMARY KEY, category_id TEXT NOT NULL REFERENCES local_categories(id),
    slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, subtitle TEXT NOT NULL,
    description TEXT NOT NULL, cover_key TEXT, difficulty TEXT NOT NULL,
    language TEXT NOT NULL, estimated_minutes INTEGER NOT NULL CHECK (estimated_minutes > 0),
    outcomes_json TEXT NOT NULL, prerequisites_json TEXT NOT NULL, skills_json TEXT NOT NULL,
    target_audience TEXT NOT NULL, instructor_name TEXT NOT NULL, instructor_title TEXT,
    published INTEGER NOT NULL CHECK (published IN (0, 1)),
    content_version INTEGER NOT NULL CHECK (content_version > 0), revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS local_modules (
    id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES local_courses(id),
    name TEXT NOT NULL, description TEXT NOT NULL, position INTEGER NOT NULL,
    UNIQUE (course_id, position)
  );
  CREATE TABLE IF NOT EXISTS local_lessons (
    id TEXT PRIMARY KEY, module_id TEXT NOT NULL REFERENCES local_modules(id),
    title TEXT NOT NULL, type TEXT NOT NULL, estimated_minutes INTEGER NOT NULL,
    objective TEXT NOT NULL, completion_rule TEXT NOT NULL, preview INTEGER NOT NULL,
    position INTEGER NOT NULL, xp_reward INTEGER NOT NULL,
    UNIQUE (module_id, position)
  );
  CREATE TABLE IF NOT EXISTS local_lesson_blocks (
    id TEXT PRIMARY KEY, lesson_id TEXT NOT NULL REFERENCES local_lessons(id),
    type TEXT NOT NULL, position INTEGER NOT NULL, payload_json TEXT NOT NULL,
    UNIQUE (lesson_id, position)
  );
  CREATE TABLE IF NOT EXISTS local_lesson_assets (
    id TEXT PRIMARY KEY, lesson_id TEXT NOT NULL REFERENCES local_lessons(id),
    kind TEXT NOT NULL, uri TEXT NOT NULL, bytes INTEGER, checksum TEXT, version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS local_quizzes (
    id TEXT PRIMARY KEY, lesson_id TEXT NOT NULL UNIQUE REFERENCES local_lessons(id),
    course_id TEXT NOT NULL REFERENCES local_courses(id), title TEXT NOT NULL,
    description TEXT, quiz_version INTEGER NOT NULL, pass_percent INTEGER NOT NULL,
    xp_reward INTEGER NOT NULL, position INTEGER NOT NULL, time_limit_seconds INTEGER
  );
  CREATE TABLE IF NOT EXISTS local_questions (
    id TEXT PRIMARY KEY, quiz_id TEXT NOT NULL REFERENCES local_quizzes(id),
    type TEXT NOT NULL CHECK (type IN ('single','multiple','boolean','fill','ordering','matching','image')),
    prompt TEXT NOT NULL, payload_json TEXT NOT NULL,
    points INTEGER NOT NULL CHECK (points > 0), position INTEGER NOT NULL,
    UNIQUE (quiz_id, position)
  );
  CREATE TABLE IF NOT EXISTS local_private_question_details (
    question_id TEXT PRIMARY KEY REFERENCES local_questions(id), explanation TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS local_private_answers (
    id TEXT PRIMARY KEY, question_id TEXT NOT NULL REFERENCES local_questions(id),
    label TEXT NOT NULL, is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
    match_key TEXT, position INTEGER NOT NULL, UNIQUE (question_id, position)
  );
  CREATE TABLE IF NOT EXISTS local_enrollments (
    profile_id TEXT NOT NULL REFERENCES local_profiles(id),
    course_id TEXT NOT NULL REFERENCES local_courses(id),
    enrolled_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active'
      CHECK (status IN ('active','completed','withdrawn')),
    revision INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (profile_id, course_id)
  );
  CREATE TABLE IF NOT EXISTS local_lesson_progress (
    profile_id TEXT NOT NULL REFERENCES local_profiles(id),
    course_id TEXT NOT NULL REFERENCES local_courses(id),
    lesson_id TEXT NOT NULL REFERENCES local_lessons(id),
    completed_percent INTEGER NOT NULL CHECK (completed_percent BETWEEN 0 AND 100),
    completed INTEGER NOT NULL CHECK (completed IN (0,1)),
    revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL,
    PRIMARY KEY (profile_id, lesson_id), CHECK (completed = 0 OR completed_percent = 100)
  );
  CREATE TABLE IF NOT EXISTS local_operations (
    profile_id TEXT NOT NULL REFERENCES local_profiles(id), operation_id TEXT NOT NULL,
    kind TEXT NOT NULL, request_payload TEXT NOT NULL, response_json TEXT NOT NULL, entity_id TEXT NOT NULL,
    created_at TEXT NOT NULL, PRIMARY KEY (profile_id, operation_id)
  );
  CREATE INDEX IF NOT EXISTS idx_local_courses_published_category
    ON local_courses (published, category_id, id);
  CREATE INDEX IF NOT EXISTS idx_local_modules_course_position
    ON local_modules (course_id, position);
  CREATE INDEX IF NOT EXISTS idx_local_lessons_module_position
    ON local_lessons (module_id, position);
  CREATE INDEX IF NOT EXISTS idx_local_enrollments_profile
    ON local_enrollments (profile_id, enrolled_at DESC);
`;

function schemaChecksum(value: string): string {
  let checksum = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    checksum = Math.imul(checksum ^ value.charCodeAt(index), 0x01000193);
  }
  return `fnv1a32:${(checksum >>> 0).toString(16).padStart(8, '0')}`;
}

export const AUTHORITY_MIGRATIONS: readonly AuthorityMigration[] = [
  {
    version: 1,
    name: 'authority_identity_content_learning_core',
    checksum: schemaChecksum(CORE_SCHEMA),
    async up(tx) {
      await tx.exec(CORE_SCHEMA);
    },
  },
  {
    version: 2,
    name: 'authority_dto_timestamps_and_enrollment_identity',
    checksum: 'authority-v2-course-and-learning-timestamps-enrollment-id',
    async up(tx) {
      // Existing rows retain NULL timestamps where their real historical time is unknown.
      await tx.exec(`
        ALTER TABLE local_courses ADD COLUMN created_at TEXT;
        ALTER TABLE local_courses ADD COLUMN updated_at TEXT;
        ALTER TABLE local_enrollments ADD COLUMN id TEXT;
        ALTER TABLE local_enrollments ADD COLUMN completed_at TEXT;
        ALTER TABLE local_lesson_progress ADD COLUMN started_at TEXT;
        ALTER TABLE local_lesson_progress ADD COLUMN completed_at TEXT;
        UPDATE local_enrollments
        SET id = 'local-enrollment:' || profile_id || ':' || course_id
        WHERE id IS NULL;
        CREATE UNIQUE INDEX idx_local_enrollments_id ON local_enrollments (id);
      `);
    },
  },
  {
    version: 3,
    name: 'authority_quiz_attempts',
    checksum: 'authority-v3-quiz-attempts-v1',
    async up(tx) {
      await tx.exec(`CREATE TABLE local_quiz_attempts (
        profile_id TEXT NOT NULL REFERENCES local_profiles(id),
        operation_id TEXT NOT NULL,
        quiz_id TEXT NOT NULL REFERENCES local_quizzes(id),
        quiz_version INTEGER NOT NULL CHECK (quiz_version > 0),
        answers_json TEXT NOT NULL,
        result_json TEXT NOT NULL,
        submitted_at TEXT NOT NULL,
        PRIMARY KEY (profile_id, operation_id)
      )`);
    },
  },
  {
    version: 4,
    name: 'authority_learner_notes_bookmarks_notifications_preferences',
    checksum: 'authority-v4-learner-personal-data',
    async up(tx) {
      // Purely additive learner-owned tables. Every row is scoped by profile_id
      // so local reads/writes can never cross profiles.
      await tx.exec(`
        CREATE TABLE IF NOT EXISTS local_lesson_notes (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL REFERENCES local_profiles(id) ON DELETE CASCADE,
          lesson_id TEXT NOT NULL REFERENCES local_lessons(id),
          body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 20000),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (profile_id, lesson_id)
        );
        CREATE INDEX IF NOT EXISTS idx_local_lesson_notes_lesson
          ON local_lesson_notes (lesson_id);
        CREATE INDEX IF NOT EXISTS idx_local_lesson_notes_profile_created
          ON local_lesson_notes (profile_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS local_course_bookmarks (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL REFERENCES local_profiles(id) ON DELETE CASCADE,
          course_id TEXT NOT NULL REFERENCES local_courses(id),
          created_at TEXT NOT NULL,
          UNIQUE (profile_id, course_id)
        );
        CREATE INDEX IF NOT EXISTS idx_local_course_bookmarks_profile_created
          ON local_course_bookmarks (profile_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS local_notifications (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL REFERENCES local_profiles(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (length(trim(kind)) BETWEEN 1 AND 40),
          title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
          body TEXT CHECK (body IS NULL OR length(body) <= 2000),
          screen_route TEXT CHECK (screen_route IS NULL OR length(screen_route) <= 200),
          read_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_local_notifications_profile_created
          ON local_notifications (profile_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_local_notifications_profile_read
          ON local_notifications (profile_id, read_at);

        CREATE TABLE IF NOT EXISTS local_profile_preferences (
          profile_id TEXT PRIMARY KEY REFERENCES local_profiles(id) ON DELETE CASCADE,
          locale TEXT NOT NULL DEFAULT 'tr' CHECK (length(locale) BETWEEN 2 AND 16),
          theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
          timezone TEXT NOT NULL DEFAULT 'Europe/Istanbul',
          daily_goal_minutes INTEGER NOT NULL DEFAULT 15 CHECK (daily_goal_minutes BETWEEN 5 AND 480),
          notifications_enabled INTEGER NOT NULL DEFAULT 1 CHECK (notifications_enabled IN (0, 1)),
          reminders_enabled INTEGER NOT NULL DEFAULT 0 CHECK (reminders_enabled IN (0, 1)),
          reminder_time TEXT,
          notify_course_updates INTEGER NOT NULL DEFAULT 1 CHECK (notify_course_updates IN (0, 1)),
          notify_achievements INTEGER NOT NULL DEFAULT 1 CHECK (notify_achievements IN (0, 1)),
          notify_missions INTEGER NOT NULL DEFAULT 1 CHECK (notify_missions IN (0, 1)),
          notify_weekly_summary INTEGER NOT NULL DEFAULT 1 CHECK (notify_weekly_summary IN (0, 1)),
          video_autoplay INTEGER NOT NULL DEFAULT 0 CHECK (video_autoplay IN (0, 1)),
          wifi_only_downloads INTEGER NOT NULL DEFAULT 0 CHECK (wifi_only_downloads IN (0, 1)),
          reduce_motion INTEGER NOT NULL DEFAULT 0 CHECK (reduce_motion IN (0, 1)),
          font_scale REAL NOT NULL DEFAULT 1 CHECK (font_scale BETWEEN 0.8 AND 2),
          high_contrast INTEGER NOT NULL DEFAULT 0 CHECK (high_contrast IN (0, 1)),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 5,
    name: 'authority_password_recovery',
    checksum: 'authority-v5-password-recovery-v1',
    async up(tx) {
      // Single-use, short-lived recovery codes. Only a salted KDF verifier is stored;
      // the plaintext code never reaches the database.
      await tx.exec(`
        CREATE TABLE IF NOT EXISTS local_password_recovery (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL REFERENCES local_profiles(id) ON DELETE CASCADE,
          verifier TEXT NOT NULL,
          verifier_salt TEXT NOT NULL,
          verifier_version INTEGER NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
          expires_at TEXT NOT NULL,
          used_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_local_password_recovery_profile
          ON local_password_recovery (profile_id, created_at DESC);
      `);
    },
  },
  {
    version: 6,
    name: 'authority_studio_versions_audit_announcements',
    checksum: 'authority-v6-studio-governance-v1',
    async up(tx) {
      // Studio governance: immutable publish snapshots, an append-only audit trail and
      // platform announcements. Restores and announcements are transactional in the handlers.
      await tx.exec(`
        CREATE TABLE IF NOT EXISTS local_course_versions (
          id TEXT PRIMARY KEY,
          course_id TEXT NOT NULL REFERENCES local_courses(id) ON DELETE CASCADE,
          version INTEGER NOT NULL CHECK (version > 0),
          snapshot_json TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL,
          UNIQUE (course_id, version)
        );
        CREATE INDEX IF NOT EXISTS idx_local_course_versions_course
          ON local_course_versions (course_id, version DESC);

        CREATE TABLE IF NOT EXISTS local_audit_log (
          id TEXT PRIMARY KEY,
          actor_profile_id TEXT,
          action TEXT NOT NULL CHECK (length(trim(action)) BETWEEN 1 AND 80),
          target_type TEXT NOT NULL CHECK (length(trim(target_type)) BETWEEN 1 AND 40),
          target_id TEXT,
          detail_json TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_local_audit_log_created
          ON local_audit_log (created_at DESC);

        CREATE TABLE IF NOT EXISTS local_announcements (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
          body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 4000),
          created_by TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_local_announcements_created
          ON local_announcements (created_at DESC);
      `);
    },
  },
  {
    version: 7,
    name: 'authority_learning_paths',
    checksum: 'authority-v7-learning-paths-v1',
    async up(tx) {
      await tx.exec(`
        CREATE TABLE IF NOT EXISTS local_learning_paths (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          subtitle TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          level TEXT NOT NULL DEFAULT 'beginner' CHECK (level IN ('beginner', 'intermediate', 'advanced')),
          estimated_minutes INTEGER NOT NULL DEFAULT 0,
          published INTEGER NOT NULL DEFAULT 0 CONSTRAINT lp_published_bool CHECK (published IN (0, 1)),
          position INTEGER NOT NULL DEFAULT 0,
          revision INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_local_learning_paths_published
          ON local_learning_paths (published, position);

        CREATE TABLE IF NOT EXISTS local_learning_path_courses (
          path_id TEXT NOT NULL REFERENCES local_learning_paths(id) ON DELETE CASCADE,
          course_id TEXT NOT NULL REFERENCES local_courses(id),
          position INTEGER NOT NULL,
          PRIMARY KEY (path_id, course_id)
        );

        CREATE TABLE IF NOT EXISTS local_learning_path_enrollments (
          profile_id TEXT NOT NULL REFERENCES local_profiles(id) ON DELETE CASCADE,
          path_id TEXT NOT NULL REFERENCES local_learning_paths(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'active' CONSTRAINT lpe_status CHECK (status IN ('active', 'completed')),
          enrolled_at TEXT NOT NULL,
          completed_at TEXT,
          PRIMARY KEY (profile_id, path_id)
        );
      `);
    },
  },
  {
    version: 8,
    name: 'authority_path_metadata_content_reports',
    checksum: 'authority-v8-path-metadata-reports-v1',
    async up(tx) {
      await tx.exec(`
        ALTER TABLE local_learning_paths ADD COLUMN purpose TEXT NOT NULL DEFAULT '';
        ALTER TABLE local_learning_paths ADD COLUMN audience TEXT NOT NULL DEFAULT '';
        ALTER TABLE local_learning_paths ADD COLUMN prerequisites_json TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE local_learning_paths ADD COLUMN skills_json TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE local_learning_paths ADD COLUMN next_steps TEXT NOT NULL DEFAULT '';

        CREATE TABLE IF NOT EXISTS local_content_reports (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL REFERENCES local_profiles(id) ON DELETE CASCADE,
          course_id TEXT,
          lesson_id TEXT,
          quiz_id TEXT,
          block_id TEXT,
          category TEXT NOT NULL CHECK (category IN ('wrong_info', 'typo', 'video', 'code', 'quiz', 'media', 'other')),
          message TEXT NOT NULL CHECK (length(trim(message)) BETWEEN 5 AND 2000),
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
          resolution_note TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_local_content_reports_status
          ON local_content_reports (status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_local_content_reports_profile
          ON local_content_reports (profile_id, created_at DESC);
      `);
    },
  },
  {
    version: 9,
    name: 'authority_quiz_practice_mode',
    checksum: 'authority-v9-quiz-practice-v1',
    async up(tx) {
      // Practice attempts reuse the attempt ledger but never award completion or XP.
      await tx.exec(`
        ALTER TABLE local_quiz_attempts ADD COLUMN mode TEXT NOT NULL DEFAULT 'graded'
          CONSTRAINT quiz_attempt_mode CHECK (mode IN ('graded', 'practice'));
      `);
    },
  },
  {
    version: 10,
    name: 'authority_mini_projects',
    checksum: 'authority-v10-mini-projects-v1',
    async up(tx) {
      await tx.exec(`
        CREATE TABLE IF NOT EXISTS local_mini_projects (
          id TEXT PRIMARY KEY,
          course_id TEXT NOT NULL REFERENCES local_courses(id) ON DELETE CASCADE,
          slug TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 200),
          description TEXT NOT NULL DEFAULT '',
          level TEXT NOT NULL DEFAULT 'beginner' CONSTRAINT project_level CHECK (level IN ('beginner', 'intermediate', 'advanced')),
          estimated_minutes INTEGER NOT NULL DEFAULT 60 CONSTRAINT project_minutes CHECK (estimated_minutes BETWEEN 5 AND 2400),
          goals_json TEXT NOT NULL DEFAULT '[]',
          requirements_json TEXT NOT NULL DEFAULT '[]',
          steps_json TEXT NOT NULL DEFAULT '[]',
          starter_code TEXT NOT NULL DEFAULT '',
          starter_language TEXT NOT NULL DEFAULT 'text',
          hints_json TEXT NOT NULL DEFAULT '[]',
          expected_output TEXT NOT NULL DEFAULT '',
          solution_code TEXT NOT NULL DEFAULT '',
          solution_language TEXT NOT NULL DEFAULT 'text',
          checklist_json TEXT NOT NULL DEFAULT '[]',
          published INTEGER NOT NULL DEFAULT 1 CONSTRAINT project_published CHECK (published IN (0, 1)),
          position INTEGER NOT NULL DEFAULT 0,
          revision INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_local_mini_projects_course
          ON local_mini_projects (course_id, published, position);

        CREATE TABLE IF NOT EXISTS local_mini_project_progress (
          profile_id TEXT NOT NULL REFERENCES local_profiles(id) ON DELETE CASCADE,
          project_id TEXT NOT NULL REFERENCES local_mini_projects(id) ON DELETE CASCADE,
          checklist_state_json TEXT NOT NULL DEFAULT '[]',
          completed INTEGER NOT NULL DEFAULT 0 CONSTRAINT project_progress_completed CHECK (completed IN (0, 1)),
          completed_at TEXT,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (profile_id, project_id)
        );
      `);
    },
  },
  {
    version: 11,
    name: 'authority_course_completion_policy',
    checksum: 'authority-v11-completion-policy-v1',
    async up(tx) {
      await tx.exec(`
        ALTER TABLE local_courses ADD COLUMN requires_projects INTEGER NOT NULL DEFAULT 0
          CONSTRAINT course_requires_projects CHECK (requires_projects IN (0, 1));
        ALTER TABLE local_courses ADD COLUMN min_quiz_percent INTEGER NOT NULL DEFAULT 70
          CONSTRAINT course_min_quiz CHECK (min_quiz_percent BETWEEN 0 AND 100);
      `);
    },
  },
  {
    version: 12,
    name: 'authority_course_final_assessment',
    checksum: 'authority-v12-final-assessment-v1',
    async up(tx) {
      await tx.exec(`
        ALTER TABLE local_courses ADD COLUMN requires_final INTEGER NOT NULL DEFAULT 0
          CONSTRAINT course_requires_final CHECK (requires_final IN (0, 1));

        CREATE TABLE IF NOT EXISTS local_course_finals (
          id TEXT PRIMARY KEY,
          course_id TEXT NOT NULL UNIQUE REFERENCES local_courses(id) ON DELETE CASCADE,
          title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 200),
          description TEXT,
          final_version INTEGER NOT NULL DEFAULT 1 CHECK (final_version > 0),
          pass_percent INTEGER NOT NULL DEFAULT 70 CHECK (pass_percent BETWEEN 0 AND 100),
          time_limit_seconds INTEGER CHECK (time_limit_seconds IS NULL OR time_limit_seconds BETWEEN 60 AND 28800),
          published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS local_final_questions (
          id TEXT PRIMARY KEY,
          final_id TEXT NOT NULL REFERENCES local_course_finals(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN ('single','multiple','boolean','fill','ordering','matching','image')),
          prompt TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          points INTEGER NOT NULL CHECK (points > 0),
          position INTEGER NOT NULL,
          UNIQUE (final_id, position)
        );
        CREATE TABLE IF NOT EXISTS local_private_final_answers (
          id TEXT PRIMARY KEY,
          question_id TEXT NOT NULL REFERENCES local_final_questions(id) ON DELETE CASCADE,
          label TEXT NOT NULL,
          is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
          match_key TEXT,
          position INTEGER NOT NULL,
          UNIQUE (question_id, position)
        );
        CREATE TABLE IF NOT EXISTS local_private_final_details (
          question_id TEXT PRIMARY KEY REFERENCES local_final_questions(id) ON DELETE CASCADE,
          explanation TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS local_final_attempts (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL REFERENCES local_profiles(id) ON DELETE CASCADE,
          final_id TEXT NOT NULL REFERENCES local_course_finals(id) ON DELETE CASCADE,
          final_version INTEGER NOT NULL,
          operation_id TEXT NOT NULL,
          answers_json TEXT NOT NULL,
          result_json TEXT NOT NULL,
          submitted_at TEXT NOT NULL,
          UNIQUE (profile_id, operation_id)
        );
        CREATE INDEX IF NOT EXISTS idx_local_final_attempts_profile
          ON local_final_attempts (profile_id, final_id, submitted_at DESC);
        CREATE INDEX IF NOT EXISTS idx_local_final_questions_final
          ON local_final_questions (final_id, position);
      `);
    },
  },
  {
    version: 13,
    name: 'authority_brand_accent_normalization',
    checksum: 'authority-v13-brand-accent-v1',
    async up(tx) {
      // The seed once shipped a teal category accent; BEÜN brand is navy/red only.
      // Only the exact untouched seed value is rewritten, so admin choices stay intact.
      await tx.run("UPDATE local_categories SET accent = '#0032A0' WHERE accent = '#0093A4'");
    },
  },
];

export async function migrateAuthority(driver: SqliteDriver): Promise<void> {
  await driver.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS local_schema_migrations (
      version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL
    );
  `);
  const applied = await driver.all<{ version: number; name: string; checksum: string }>(
    'SELECT version, name, checksum FROM local_schema_migrations ORDER BY version',
  );
  const currentVersion = applied.at(-1)?.version ?? 0;
  const latest = AUTHORITY_MIGRATIONS.at(-1)?.version ?? 0;
  if (currentVersion > latest) throw new Error(`Authority database schema ${currentVersion} is newer than supported schema ${latest}`);
  if (currentVersion === 0) {
    const existingAuthorityTable = await driver.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'local_accounts'",
    );
    if (existingAuthorityTable) throw new Error('Authority migration ledger is missing; it must contain a contiguous sequence');
  }
  if (applied.length !== currentVersion || applied.some((row, index) => row.version !== index + 1)) {
    throw new Error('Authority migration ledger must contain a contiguous sequence starting at version 1');
  }
  for (const row of applied) {
    const known = AUTHORITY_MIGRATIONS.find((migration) => migration.version === row.version);
    if (!known || known.name !== row.name || known.checksum !== row.checksum) {
      throw new Error(`Authority migration ${row.version} metadata does not match this application`);
    }
  }

  for (const migration of AUTHORITY_MIGRATIONS) {
    if (migration.version <= currentVersion) continue;
    await driver.withTransaction(async (tx) => {
      await migration.up(tx);
      await tx.run(
        'INSERT INTO local_schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
        [migration.version, migration.name, migration.checksum, new Date().toISOString()],
      );
    });
  }

  const integrity = await driver.get<{ integrity_check: string }>('PRAGMA integrity_check');
  if (integrity?.integrity_check?.toLowerCase() !== 'ok') throw new Error('Authority SQLite integrity check failed');
  const foreignKeyViolations = await driver.all('PRAGMA foreign_key_check');
  if (foreignKeyViolations.length > 0) throw new Error(`Authority SQLite has ${foreignKeyViolations.length} foreign key violation(s)`);
}
