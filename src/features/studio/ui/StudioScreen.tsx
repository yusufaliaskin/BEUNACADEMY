import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { CourseSummary, UserId, UserRole } from '@/contracts/models';
import type {
  StudioAnalytics,
  StudioCategory,
} from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';
import {
  useManagedCourses,
  useSaveStudioDraft,
  useSetCoursePublished,
  useSubmitCourseForReview,
} from '@/features/studio/hooks/useStudio';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout';
import { canAccessStudio } from '@/features/auth/domain/permissions';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  IconButton,
  ListRow,
  Progress,
  SafeKeyboardContainer,
  Screen,
  Skeleton,
  Text,
  TextField,
  type IconName,
} from '@/design-system/primitives';
import { AdminAnalyticsSkeleton } from '@/design-system/skeletons/ScreenSkeletons';
import {
  StudioKpiTile,
  StudioSectionHeader,
  StudioStatusBanner,
  type StudioKpiTone,
} from '@/features/studio/ui/StudioPrimitives';

interface KpiItem {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly icon: IconName;
  readonly tone: StudioKpiTone;
}

interface KpiGroup {
  readonly title: string;
  readonly items: readonly [KpiItem, KpiItem, KpiItem, KpiItem];
}

function buildKpiGroups(data: StudioAnalytics): readonly KpiGroup[] {
  return [
    {
      title: 'İçerik',
      items: [
        { key: 'modules', label: 'Modül', value: String(data.modules), icon: 'layers-outline', tone: 'brand' },
        { key: 'lessons', label: 'Ders', value: String(data.lessons), icon: 'book-outline', tone: 'brand' },
        { key: 'quizzes', label: 'Quiz', value: String(data.quizzes), icon: 'help-circle-outline', tone: 'info' },
        { key: 'questions', label: 'Soru', value: String(data.questions), icon: 'list-outline', tone: 'info' },
      ],
    },
    {
      title: 'Öğrenim ve Değerlendirme',
      items: [
        { key: 'enrollments', label: 'Kayıt', value: String(data.enrollments), icon: 'people-outline', tone: 'success' },
        { key: 'completedLessons', label: 'Tamamlanan ders', value: String(data.completedLessons), icon: 'checkmark-done-outline', tone: 'success' },
        { key: 'quizAttempts', label: 'Quiz denemesi', value: String(data.quizAttempts), icon: 'clipboard-outline', tone: 'info' },
        { key: 'finalAttempts', label: 'Final denemesi', value: String(data.finalAttempts), icon: 'ribbon-outline', tone: 'info' },
      ],
    },
    {
      title: 'Etkileşim ve Destek',
      items: [
        { key: 'supportRequests', label: 'Destek talebi', value: String(data.supportRequests), icon: 'chatbubbles-outline', tone: 'warning' },
        { key: 'courseLikes', label: 'Kurs beğenisi', value: String(data.courseLikes), icon: 'heart-outline', tone: 'brand' },
        { key: 'bookmarks', label: 'Kaydedilen', value: String(data.bookmarks), icon: 'bookmark-outline', tone: 'neutral' },
        { key: 'unreadNotifications', label: 'Bildirim', value: String(data.unreadNotifications), icon: 'notifications-outline', tone: 'neutral' },
      ],
    },
  ];
}

export interface StudioScreenProps {
  readonly studioRepo?: StudioAdminRepository;
  readonly accountId?: UserId | null;
  readonly role?: UserRole | null;
}

export function StudioScreen({
  studioRepo,
  accountId: accountIdProp,
  role = 'user',
}: StudioScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const { isMediumOrLarger, isNarrow } = useWindowSizeClass();
  const { session } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);
  const isAuthorized = canAccessStudio(role);
  const isAdmin = role === 'admin';
  const workspaceTitle = isAdmin ? 'Yönetim Paneli' : 'Eğitmen Paneli';
  const workspaceSubtitle = isAdmin
    ? 'Platform, kullanıcı, eğitmen ve içerik yönetimi'
    : 'Eğitimlerin, içeriklerin ve istatistiklerin';

  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => studioRepo ?? appServices?.studio ?? new SupabaseStudioRepository(),
    [studioRepo, appServices],
  );
  const supportsAnalytics = typeof repo?.getAnalytics === 'function';
  const supportsCategories = typeof repo?.listCategories === 'function';

  const coursesQuery = useManagedCourses(repo, isAuthorized ? accountId : null);
  const saveDraftMutation = useSaveStudioDraft(repo, accountId);
  const publishMutation = useSetCoursePublished(repo, accountId);
  const submitReviewMutation = useSubmitCourseForReview(repo, accountId);

  const [draftSheetVisible, setDraftSheetVisible] = useState(false);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const saveDraftLock = useRef(false);
  const publishLock = useRef(false);

  const queryClient = useQueryClient();
  const analyticsQuery = useQuery<StudioAnalytics, AppError>({
    queryKey: ['studio', 'analytics'],
    enabled: Boolean(repo && isAuthorized && supportsAnalytics),
    queryFn: async () => {
      const result = await repo.getAnalytics();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const categoriesQuery = useQuery<readonly StudioCategory[], AppError>({
    queryKey: ['studio', 'categories'],
    enabled: Boolean(repo && isAuthorized && supportsCategories),
    queryFn: async () => {
      const result = await repo.listCategories();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const [categoryName, setCategoryName] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [categoryMessage, setCategoryMessage] = useState<string | null>(null);
  const [categoryMessageTone, setCategoryMessageTone] = useState<'info' | 'success' | 'danger'>('info');
  const [categoryBusy, setCategoryBusy] = useState(false);
  const categoryLock = useRef(false);
  // Declared before the authorization early-return below so the hook order stays stable
  // when `isAuthorized` flips from false to true after the session/profile resolves.
  const [confirmUnpublish, setConfirmUnpublish] = useState<CourseSummary | null>(null);

  const handleCreateCategory = async () => {
    if (!repo || categoryBusy || categoryLock.current) return;
    if (!categoryName.trim() || !/^[a-z0-9-]{2,80}$/.test(categorySlug.trim().toLowerCase())) {
      setCategoryMessage('Kategori adı ve geçerli bir kısa ad girin.');
      setCategoryMessageTone('danger');
      return;
    }
    categoryLock.current = true;
    setCategoryBusy(true);
    setCategoryMessage(null);
    try {
      const result = await repo.createCategory({
        name: categoryName.trim(),
        slug: categorySlug.trim().toLowerCase(),
      });
      if (!result.ok) {
        setCategoryMessage(result.error.safeMessage);
        setCategoryMessageTone('danger');
        return;
      }
      setCategoryName('');
      setCategorySlug('');
      setCategoryMessage('Kategori eklendi.');
      setCategoryMessageTone('success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'categories'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'analytics'] }),
      ]);
    } finally {
      setCategoryBusy(false);
      categoryLock.current = false;
    }
  };

  if (!isAuthorized) {
    return (
      <Screen contentStyle={styles.container} testID="studio-forbidden-screen">
        <Header title={workspaceTitle} subtitle={workspaceSubtitle} showBack onBack={() => router.back()} />
        <ErrorState
          title="Erişim Reddedildi (FORBIDDEN)"
          message="Bu alan yalnızca yetkili eğitmen, moderatör ve yöneticilere açıktır."
        />
        <Button label="Geri Dön" variant="primary" size="lg" onPress={() => router.back()} />
      </Screen>
    );
  }

  const handleCreateDraft = async () => {
    if (
      !title.trim()
      || !slug.trim()
      || saveDraftMutation.isPending
      || saveDraftLock.current
    ) return;
    saveDraftLock.current = true;
    try {
      await saveDraftMutation.mutateAsync({
        title: title.trim(),
        slug: slug.trim().toLowerCase(),
        subtitle: null,
        description: null,
        categoryId: null,
        difficulty: 'beginner',
        published: false,
        contentVersion: 1,
      });
      setTitle('');
      setSlug('');
      setDraftSheetVisible(false);
    } catch {
      // React Query exposes the safe mutation error inline; keep the draft open for retry.
    } finally {
      saveDraftLock.current = false;
    }
  };

  const handleSetCoursePublished = async (change: {
    readonly courseId: CourseSummary['id'];
    readonly published: boolean;
  }) => {
    if (publishMutation.isPending || publishLock.current) return;
    publishLock.current = true;
    try {
      await publishMutation.mutateAsync(change);
    } catch {
      // React Query exposes the safe mutation error inline; server data remains authoritative.
    } finally {
      publishLock.current = false;
    }
  };

  const handleTogglePublish = (course: CourseSummary) => {
    if (course.published) {
      setConfirmUnpublish(course);
      return;
    }
    void handleSetCoursePublished({ courseId: course.id, published: true });
  };

  const courses = coursesQuery.data ?? [];
  const kpiGroups = analyticsQuery.data ? buildKpiGroups(analyticsQuery.data) : [];
  const publishRatio =
    analyticsQuery.data && analyticsQuery.data.courses > 0
      ? Math.round((analyticsQuery.data.publishedCourses / analyticsQuery.data.courses) * 100)
      : 0;

  return (
    <SafeKeyboardContainer>
      <Screen scroll contentStyle={styles.container} testID="studio-screen">
        <Header title={workspaceTitle} subtitle={workspaceSubtitle} showBack onBack={() => router.back()} />

        <View style={[styles.primaryActionRow, isMediumOrLarger ? styles.primaryActionRowWide : null]}>
          <Button
            label="Yeni Taslak"
            variant="primary"
            size="lg"
            leadingIcon="add"
            fullWidth={!isMediumOrLarger}
            onPress={() => setDraftSheetVisible(true)}
            testID="studio-new-draft"
            style={isMediumOrLarger ? styles.flexAction : undefined}
          />
          {repo ? (
            <View
              style={[
                styles.quickGovRow,
                isNarrow ? styles.quickGovColumn : null,
                isMediumOrLarger ? styles.quickGovWide : null,
              ]}
              testID="studio-governance-card"
            >
              {(
                [
                  isAdmin
                    ? {
                        testID: 'studio-open-manage',
                        label: 'Kullanıcı ve Platform Yönetimi',
                        icon: 'people-outline' as IconName,
                        route: '/studio/manage',
                      }
                    : null,
                  isAdmin
                    ? {
                        testID: 'studio-open-users',
                        label: 'Kullanıcı Yönetimi',
                        icon: 'people-outline' as IconName,
                        route: '/studio/users',
                      }
                    : null,
                  isAdmin
                    ? {
                        testID: 'studio-open-review',
                        label: 'İçerik İncelemesi',
                        icon: 'shield-checkmark-outline' as IconName,
                        route: '/studio/review',
                      }
                    : null,
                  isAdmin
                    ? {
                        testID: 'studio-open-instructors',
                        label: 'Eğitmen Yönetimi',
                        icon: 'people-circle-outline' as IconName,
                        route: '/studio/instructors',
                      }
                    : null,
                  {
                    testID: 'studio-open-support',
                    label: 'Destek Talepleri',
                    icon: 'chatbubbles-outline' as IconName,
                    route: '/studio/support',
                  },
                  {
                    testID: 'studio-open-notifications',
                    label: 'Bildirimler',
                    icon: 'notifications-outline' as IconName,
                    route: '/notifications',
                  },
                  {
                    testID: 'studio-open-profile',
                    label: 'Profil',
                    icon: 'person-circle-outline' as IconName,
                    route: '/profile',
                  },
                ].filter((item): item is NonNullable<typeof item> => item !== null)
              ).map((item) => (
                <Button
                  key={item.testID}
                  testID={item.testID}
                  label={item.label}
                  variant="secondary"
                  size="lg"
                  leadingIcon={item.icon}
                  fullWidth={isNarrow}
                  onPress={() => router.push(item.route as never)}
                  style={!isNarrow ? styles.flexAction : undefined}
                />
              ))}
            </View>
          ) : null}
        </View>

      {repo && supportsAnalytics ? (
        <View style={styles.analyticsSection} testID="studio-analytics-card">
          {analyticsQuery.isLoading ? (
            <Card style={styles.card}>
              <StudioSectionHeader title="Analitik" />
              <AdminAnalyticsSkeleton />
            </Card>
          ) : analyticsQuery.isError ? (
            <Card style={styles.card}>
              <StudioSectionHeader title="Analitik" />
              <ErrorState
                message={analyticsQuery.error?.safeMessage ?? 'Analitik yüklenemedi.'}
                onRetry={() => void analyticsQuery.refetch()}
              />
            </Card>
          ) : analyticsQuery.data ? (
            <>
              {/* Hero Course Publication KPI (13th metric lifted into structured hero banner -> 0 orphans) */}
              <Card style={styles.card}>
                <StudioSectionHeader
                  title="Yayın Özeti"
                  subtitle="Katalogdaki aktif ve taslak kurs oranı"
                  trailing={
                    <Badge
                      label={`${analyticsQuery.data.publishedCourses}/${analyticsQuery.data.courses} yayında`}
                      tone={publishRatio === 100 ? 'success' : 'info'}
                    />
                  }
                />
                <View style={styles.heroProgressRow}>
                  <Progress
                    value={publishRatio}
                    label="Aktif katalog oranı"
                  />
                </View>
              </Card>

              {/* 3 balanced 4-tile KPI Cards (2x2 on phone, 4x1 on tablet -> zero awkward single orphans) */}
              {kpiGroups.map((group) => (
                <Card key={group.title} style={styles.card}>
                  <StudioSectionHeader title={group.title} />
                  {isMediumOrLarger ? (
                    <View style={styles.kpiRow}>
                      {group.items.map((item) => (
                        <StudioKpiTile
                          key={item.key}
                          label={item.label}
                          value={item.value}
                          icon={item.icon}
                          tone={item.tone}
                          style={styles.kpiCell}
                        />
                      ))}
                    </View>
                  ) : (
                    <View style={styles.kpiStack}>
                      <View style={styles.kpiRow}>
                        {group.items.slice(0, 2).map((item) => (
                          <StudioKpiTile
                            key={item.key}
                            label={item.label}
                            value={item.value}
                            icon={item.icon}
                            tone={item.tone}
                            style={styles.kpiCell}
                          />
                        ))}
                      </View>
                      <View style={styles.kpiRow}>
                        {group.items.slice(2, 4).map((item) => (
                          <StudioKpiTile
                            key={item.key}
                            label={item.label}
                            value={item.value}
                            icon={item.icon}
                            tone={item.tone}
                            style={styles.kpiCell}
                          />
                        ))}
                      </View>
                    </View>
                  )}
                </Card>
              ))}
            </>
          ) : null}
        </View>
      ) : null}

      {coursesQuery.isLoading ? (
        <Card style={styles.card}>
          <StudioSectionHeader title="Kurslar" />
          <Skeleton height={44} />
          <Skeleton height={44} />
        </Card>
      ) : coursesQuery.isError ? (
        <ErrorState
          message={coursesQuery.error.safeMessage}
          onRetry={() => void coursesQuery.refetch()}
        />
      ) : courses.length === 0 ? (
        <EmptyState
          title="Yönetilen kurs yok"
          description="Yeni bir kurs taslağı oluşturabilirsiniz."
          actionLabel="Yeni Taslak"
          onAction={() => setDraftSheetVisible(true)}
        />
      ) : (
        <Card style={styles.card} testID="studio-courses-card">
          <StudioSectionHeader
            title="Kurslar"
            subtitle="Düzenlemek için bir kurs seçin"
            trailing={<Badge label={`${courses.length} kurs`} tone="neutral" />}
          />
          {publishMutation.isError ? (
            <ErrorState
              testID="studio-publish-error"
              title="Yayın durumu değişmedi"
              message={publishMutation.error.safeMessage}
              retryLabel="Tekrar dene"
              onRetry={() => {
                const failedChange = publishMutation.variables;
                if (failedChange) void handleSetCoursePublished(failedChange);
              }}
            />
          ) : null}
          {courses.map((course, index) => (
            <View key={course.id} style={styles.courseItem}>
              {index > 0 ? <Divider /> : null}
              <View style={styles.courseRow}>
                <View style={styles.flex1}>
                  <ListRow
                    title={course.title}
                    subtitle={`/${course.slug} · v${course.contentVersion} · ${course.moduleCount} modül · ${course.lessonCount} ders`}
                    onPress={() => router.push(`/studio/${course.id}` as never)}
                    trailing={
                      <Badge
                        label={course.published ? 'Yayında' : 'Taslak'}
                        tone={course.published ? 'success' : 'warning'}
                      />
                    }
                  />
                </View>
                {isAdmin ? (
                  <IconButton
                    name={course.published ? 'eye-off-outline' : 'eye-outline'}
                    accessibilityLabel={
                      course.published
                        ? `${course.title} kursunu yayından kaldır`
                        : `${course.title} kursunu yayınla`
                    }
                    variant="surface"
                    disabled={publishMutation.isPending}
                    onPress={() => handleTogglePublish(course)}
                    testID={`studio-publish-toggle-${course.id}`}
                  />
                ) : (
                  <IconButton
                    name="paper-plane-outline"
                    accessibilityLabel={`${course.title} kursunu incelemeye gönder`}
                    variant="surface"
                    disabled={course.published || submitReviewMutation.isPending}
                    onPress={() => submitReviewMutation.mutate(course.id)}
                    testID={`studio-submit-review-${course.id}`}
                  />
                )}
              </View>
            </View>
          ))}
        </Card>
      )}

      {repo && supportsCategories ? (
        <Card style={styles.card} testID="studio-categories-card">
          <StudioSectionHeader
            title="Kategoriler"
            subtitle="Katalog kategori sırası ve vurgu renkleri"
            trailing={
              categoriesQuery.data ? (
                <Badge label={`${categoriesQuery.data.length} kategori`} tone="neutral" />
              ) : undefined
            }
          />
          {categoriesQuery.isError ? (
            <ErrorState
              message={categoriesQuery.error?.safeMessage ?? 'Kategoriler yüklenemedi.'}
              onRetry={() => void categoriesQuery.refetch()}
            />
          ) : categoriesQuery.data?.length ? (
            <View style={styles.categoryList}>
              {categoriesQuery.data.map((category, index) => (
                <View key={category.id}>
                  {index > 0 ? <Divider /> : null}
                  <ListRow
                    title={category.name}
                    subtitle={`/${category.slug} · sıra ${category.position}`}
                    trailing={
                      <View style={styles.accentBadgeRow}>
                        <View
                          style={[
                            styles.accentSwatch,
                            {
                              backgroundColor: category.accent || colors.brand.primary,
                              borderColor: colors.border.subtle,
                            },
                          ]}
                        />
                        <Badge label={category.accent} />
                      </View>
                    }
                  />
                </View>
              ))}
            </View>
          ) : categoriesQuery.isLoading ? (
            <Skeleton height={44} />
          ) : (
            <Text variant="caption" tone="secondary">
              Henüz kategori yok.
            </Text>
          )}
          <Divider />
          <View style={isMediumOrLarger ? styles.twoColRow : styles.formStack}>
            <TextField
              label="Kategori adı"
              value={categoryName}
              onChangeText={setCategoryName}
              containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
              testID="studio-category-name"
            />
            <TextField
              label="Kategori kısa adı"
              value={categorySlug}
              onChangeText={setCategorySlug}
              autoCapitalize="none"
              containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
              testID="studio-category-slug"
            />
          </View>
          {categoryMessage ? (
            <StudioStatusBanner message={categoryMessage} tone={categoryMessageTone} />
          ) : null}
          <Button
            label="Kategori Ekle"
            variant="secondary"
            size="md"
            leadingIcon="add-outline"
            loading={categoryBusy}
            disabled={categoryBusy || !categoryName.trim() || !categorySlug.trim()}
            onPress={() => void handleCreateCategory()}
            testID="studio-create-category"
          />
        </Card>
      ) : null}

      <Dialog
        visible={confirmUnpublish !== null}
        title="Yayından Kaldır"
        message={
          confirmUnpublish
            ? `"${confirmUnpublish.title}" öğrenci kataloğundan gizlenir ve yeni katılım kabul etmez. Mevcut öğrenci ilerlemesi korunur.`
            : ''
        }
        confirmLabel="Yayından Kaldır"
        destructive
        onConfirm={() => {
          const course = confirmUnpublish;
          setConfirmUnpublish(null);
          if (course) void handleSetCoursePublished({ courseId: course.id, published: false });
        }}
        onCancel={() => setConfirmUnpublish(null)}
      />

      <BottomSheet
        visible={draftSheetVisible}
        title="Yeni Kurs Taslağı"
        onClose={() => setDraftSheetVisible(false)}
      >
        <View style={styles.sheetForm}>
          {saveDraftMutation.isError ? (
            <ErrorState
              testID="studio-draft-error"
              title="Taslak kaydedilemedi"
              message={saveDraftMutation.error.safeMessage}
              retryLabel="Tekrar dene"
              onRetry={() => void handleCreateDraft()}
            />
          ) : null}
          <TextField
            label="Kurs Başlığı"
            accessibilityLabel="Kurs Başlığı"
            value={title}
            onChangeText={setTitle}
            reserveMessageSpace
          />
          <TextField
            label="Kısa Ad (Slug)"
            accessibilityLabel="Kısa Ad (Slug)"
            value={slug}
            onChangeText={setSlug}
            autoCapitalize="none"
            reserveMessageSpace
          />
          <Button
            label="Taslak Oluştur"
            variant="primary"
            size="lg"
            fullWidth
            loading={saveDraftMutation.isPending}
            disabled={saveDraftMutation.isPending || !title.trim() || !slug.trim()}
            testID="studio-create-draft-button"
            onPress={() => void handleCreateDraft()}
          />
        </View>
      </BottomSheet>
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  primaryActionRow: {
    gap: SPACING.sm,
  },
  primaryActionRowWide: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  quickGovRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: SPACING.sm,
  },
  quickGovColumn: {
    flexDirection: 'column',
  },
  quickGovWide: {
    flex: 2,
  },
  flexAction: {
    flex: 1,
    minWidth: 0,
  },
  analyticsSection: {
    gap: SPACING.md,
  },
  heroProgressRow: {
    gap: SPACING.xs,
  },
  kpiStack: {
    gap: SPACING.sm,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  kpiCell: {
    flex: 1,
  },
  card: {
    gap: SPACING.md,
  },
  courseItem: {
    gap: SPACING.xs,
  },
  courseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  categoryList: {
    gap: SPACING.xs,
  },
  accentBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  accentSwatch: {
    width: 12,
    height: 12,
    borderRadius: RADIUS.pill,
    borderWidth: BORDER_WIDTH.hairline,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  formStack: {
    gap: SPACING.md,
  },
  flex1: {
    flex: 1,
    minWidth: 0,
  },
  sheetForm: {
    gap: SPACING.sm,
  },
});
