import { AppState, Platform } from 'react-native';
import { QueryClient } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseConfigured } from '@/config/env';
import { AppError, ok } from '@/contracts/errors';
import { createExpoSqliteAdapter } from '@/lib/offline';
import {
  createLazyOfflineSyncRuntime,
  type OfflineSyncRuntime,
} from '@/features/offline/data/offlineSyncService';
import { bumpSupabaseTransportEpoch, getSupabaseClient } from '@/services/supabase/client';
import type {
  AuthSession,
  DeviceTokenRegistration,
  SignInInput,
  UserId,
} from '@/contracts/models';
import type { AuthRepository, AssessmentRepository } from '@/contracts/repositories';
import type { Database } from '@/data/supabase/database.types';
import { SupabaseAssessmentExtrasRepository } from '@/features/assessment/data/supabaseAssessmentExtrasRepository';
import { SupabaseQuizHistoryRepository } from '@/features/assessment/data/supabaseQuizHistoryRepository';
import {
  createPersistentQuizDraftPort,
  SupabaseAssessmentRepository,
  type QuizDraftPort,
} from '@/features/assessment/data/supabaseAssessmentRepository';
import {
  SupabaseAuthRepository,
  type ExtendedAccessPolicyMode,
} from '@/features/auth/data/supabaseAuthRepository';
import { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { clearLessonCourseContextCache, SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { SharedPublicCatalogRepository } from '@/features/courses/data/sharedPublicCatalogRepository';
import { SupabaseLearningRepository } from '@/features/learning/data/supabaseLearningRepository';
import { SupabaseContentReportsRepository, SupabaseLearningPathsRepository, SupabaseMiniProjectRepository } from '@/features/learning/data/supabaseStudentExtras';
import { SupabaseNotificationRepository } from '@/features/notifications/data/supabaseNotificationRepository';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { generateCorrelationId, mapSupabaseError } from '@/services/supabase/errorMapper';

export interface StructuredLogEntry {
  readonly timestamp: string;
  readonly level: 'debug' | 'info' | 'warn' | 'error';
  readonly event: string;
  readonly message: string;
  readonly correlationId: string;
  readonly context?: Readonly<Record<string, unknown>>;
}

export interface StructuredLogger {
  debug(event: string, message: string, context?: Readonly<Record<string, unknown>>): void;
  info(event: string, message: string, context?: Readonly<Record<string, unknown>>): void;
  warn(event: string, message: string, context?: Readonly<Record<string, unknown>>): void;
  error(event: string, error: unknown, context?: Readonly<Record<string, unknown>>): void;
}

const SECRET_KEYS = new Set([
  'email',
  'useremail',
  'password',
  'rawpassword',
  'newpassword',
  'reauthpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'oauthtoken',
  'idtoken',
  'pushtoken',
  'jwt',
  'authorization',
  'apikey',
  'servicerole',
  'supabaseservicerolekey',
  'secret',
  'clientsecret',
  'iscorrect',
  'correctanswers',
]);

function sanitizeContext(context: Readonly<Record<string, unknown>> | undefined): Record<string, unknown> | undefined {
  if (!context) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (SECRET_KEYS.has(key.toLowerCase())) {
      out[key] = '[redacted]';
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = sanitizeContext(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function createStructuredLogger(
  sink: (entry: StructuredLogEntry) => void = () => {},
): StructuredLogger {
  const emit = (
    level: StructuredLogEntry['level'],
    event: string,
    message: string,
    context?: Readonly<Record<string, unknown>>,
  ) => {
    const entry: StructuredLogEntry = {
      level,
      event,
      message,
      timestamp: new Date().toISOString(),
      correlationId: generateCorrelationId(),
      context: sanitizeContext(context),
    };
    if (level === 'error') console.error(`[${event}] ${message}`);
    sink(entry);
  };
  return {
    debug: (event, message, context) => emit('debug', event, message, context),
    info: (event, message, context) => emit('info', event, message, context),
    warn: (event, message, context) => emit('warn', event, message, context),
    error: (event, error, context) => {
      const mapped = mapSupabaseError(error);
      emit('error', event, mapped.safeMessage, {
        ...context,
        code: mapped.code,
        causeCode: mapped.causeCode,
      });
    },
  };
}

export interface CreateAppServicesOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
  readonly queryClient?: QueryClient;
  readonly accessPolicyMode?: ExtendedAccessPolicyMode;
  readonly allowedUniversityDomains?: readonly string[];
  readonly pushEnabled?: boolean;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly onTelemetry?: (entry: StructuredLogEntry) => void;
  readonly now?: () => Date;
}

export interface AppServices {
  readonly accountScope: AccountScopeManager;
  readonly queryClient: QueryClient;
  readonly logger: StructuredLogger;

  readonly auth: AuthRepository;
  readonly catalog: SupabaseCatalogRepository;
  readonly publicCatalog: PublicCatalogRepository | null;
  readonly learning: SupabaseLearningRepository;
  readonly learningPaths: SupabaseLearningPathsRepository;
  readonly miniProjects: SupabaseMiniProjectRepository;
  readonly contentReports: SupabaseContentReportsRepository;
  readonly quizHistory: SupabaseQuizHistoryRepository;
  readonly assessment: AssessmentRepository;
  readonly assessmentExtras: SupabaseAssessmentExtrasRepository;
  readonly bookmarks: SupabaseBookmarkRepository;
  readonly notifications: SupabaseNotificationRepository;
  readonly profile: SupabaseProfileRepository;
  readonly studio: StudioAdminRepository;
  readonly draftPort: QuizDraftPort;
  readonly getOfflineRuntime: () => Promise<OfflineSyncRuntime>;

  transitionAccount(nextAccountId: UserId | null): Promise<void>;
  signInWithPassword(input: SignInInput): Promise<{ readonly ok: true; readonly data: AuthSession } | { readonly ok: false; readonly error: unknown }>;
  registerPushToken(registration: DeviceTokenRegistration): Promise<void>;
  dispose(): Promise<void>;
}

/**
 * Supabase-only runtime container. Every durable product read and write goes through
 * the hosted project; there is no local database, local authority or offline backend.
 */
export function createAppServices(options: CreateAppServicesOptions = {}): AppServices {
  const logger = createStructuredLogger(options.onTelemetry);
  const accountScope = options.accountScope ?? new AccountScopeManager();
  const queryClient =
    options.queryClient ??
    new QueryClient({
      defaultOptions: {
        queries: {
          retry: (failureCount, error) => {
            if (failureCount >= 1) return false;
            if (error instanceof AppError && !error.retryable) return false;
            return true;
          },
          staleTime: 30_000,
          gcTime: 5 * 60_000,
        },
      },
    });

  const auth = new SupabaseAuthRepository({
    client: options.client,
    accountScope,
    queryClient,
    accessPolicyMode: options.accessPolicyMode,
    allowedUniversityDomains: options.allowedUniversityDomains,
  });

  const catalog = new SupabaseCatalogRepository({
    client: options.client,
    accountScope,
  });

  const publicCatalog = isSupabaseConfigured() ? new SharedPublicCatalogRepository() : null;

  const learning = new SupabaseLearningRepository({
    client: options.client,
    accountScope,
    now: options.now ? () => options.now!().toISOString() : undefined,
  });

  const learningPaths = new SupabaseLearningPathsRepository({ client: options.client, accountScope });
  const miniProjects = new SupabaseMiniProjectRepository({ client: options.client, accountScope });
  const contentReports = new SupabaseContentReportsRepository({ client: options.client });
  const quizHistory = new SupabaseQuizHistoryRepository({ client: options.client, accountScope });

  const lazyOffline = createLazyOfflineSyncRuntime({
    adapterFactory: () => createExpoSqliteAdapter(),
    getClient: () => (options.client ? ok(options.client) : getSupabaseClient()),
    getActiveAccountId: () => accountScope.getAccountId(),
  });
  const draftPort: QuizDraftPort = createPersistentQuizDraftPort(
    Platform.OS === 'web'
      ? undefined
      : { getDraftStore: async () => (await lazyOffline.getRuntime()).draftStore },
  );
  const assessment = new SupabaseAssessmentRepository({
    client: options.client,
    accountScope,
    draftPort,
  });
  const assessmentExtras = new SupabaseAssessmentExtrasRepository({ client: options.client, accountScope });

  const bookmarks = new SupabaseBookmarkRepository({ client: options.client, accountScope });
  const notifications = new SupabaseNotificationRepository({
    client: options.client,
    accountScope,
    pushEnabled: options.pushEnabled ?? Boolean(process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim()),
  });
  const profile = new SupabaseProfileRepository({ client: options.client, accountScope, queryClient });
  const studio = new SupabaseStudioRepository({ client: options.client, accountScope });

  const evictPrivateNonAccountQueries = (targetClient: QueryClient) => {
    bumpSupabaseTransportEpoch();
    clearLessonCourseContextCache();
    // Evict private/role-scoped non-['account', ...] queries so account switches
    // and logouts never replay User A's studio, quiz, or progress state to User B.
    const isPrivateNonAccountQuery = (query: { queryKey: readonly unknown[] }) => {
      const [root, second] = query.queryKey;
      if (
        root === 'studio' ||
        root === 'quiz-history' ||
        root === 'quiz-practice' ||
        root === 'learning-paths' ||
        root === 'mini-projects' ||
        root === 'announcements'
      ) {
        return true;
      }
      return root === 'catalog-browse' && second === 'supabase';
    };
    void targetClient.cancelQueries({ predicate: isPrivateNonAccountQuery });
    targetClient.removeQueries({ predicate: isPrivateNonAccountQuery });
  };

  // Register on AccountScopeManager so direct transitions from SupabaseAuthRepository
  // atomically bump the transport epoch and evict private non-account queries too.
  const unsubscribeTransition = accountScope.onTransition((nextAccountId, targetClient) => {
    evictPrivateNonAccountQueries(targetClient ?? queryClient);
    if (nextAccountId && Platform.OS !== 'web') {
      void lazyOffline.getRuntime().then((rt) => rt.syncRunner.drainOnce('enqueue')).catch(() => undefined);
    }
  });

  // Event-driven foreground drain only — zero permanent polling timers or wake locks.
  const appStateSubscription = Platform.OS === 'web' || typeof AppState?.addEventListener !== 'function'
    ? null
    : AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && accountScope.getAccountId()) {
        void lazyOffline.getRuntime().then((rt) => rt.syncRunner.drainOnce('foreground')).catch(() => undefined);
      }
    });

  return {
    accountScope,
    queryClient,
    logger,
    auth,
    catalog,
    publicCatalog,
    learning,
    learningPaths,
    miniProjects,
    contentReports,
    quizHistory,
    assessment,
    assessmentExtras,
    bookmarks,
    notifications,
    profile,
    studio,
    draftPort,
    getOfflineRuntime: lazyOffline.getRuntime,
    async transitionAccount(nextAccountId) {
      accountScope.transitionAccount(nextAccountId, queryClient);
      clearLessonCourseContextCache();
    },
    async signInWithPassword(input) {
      return auth.signInWithPassword(input);
    },
    async registerPushToken(registration) {
      await notifications.registerDeviceToken(registration);
    },
    async dispose() {
      appStateSubscription?.remove();
      unsubscribeTransition();
      await lazyOffline.close();
      void queryClient.cancelQueries();
      queryClient.clear();
      clearLessonCourseContextCache();
      bumpSupabaseTransportEpoch();
    },
  };
}
