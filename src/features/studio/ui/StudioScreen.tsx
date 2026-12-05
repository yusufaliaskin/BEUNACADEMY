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
} from '@/features/studio/hooks/useStudio';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Header,
  IconButton,
  ListRow,
  Screen,
  Skeleton,
  Text,
  TextField,
} from '@/design-system/primitives';

const STUDIO_ALLOWED_ROLES: readonly UserRole[] = ['admin', 'creator', 'moderator'];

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
  const { session } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);
  const isAuthorized = Boolean(role && STUDIO_ALLOWED_ROLES.includes(role));

  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => studioRepo ?? appServices?.studio ?? new SupabaseStudioRepository(),
    [studioRepo, appServices],
  );
  const coursesQuery = useManagedCourses(repo, isAuthorized ? accountId : null);
  const saveDraftMutation = useSaveStudioDraft(repo, accountId);
  const publishMutation = useSetCoursePublished(repo, accountId);

  const [draftSheetVisible, setDraftSheetVisible] = useState(false);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const saveDraftLock = useRef(false);
  const publishLock = useRef(false);

  const queryClient = useQueryClient();
  const analyticsQuery = useQuery<StudioAnalytics, AppError>({
    queryKey: ['studio', 'analytics'],
    enabled: Boolean(repo && isAuthorized),
    queryFn: async () => {
      const result = await repo.getAnalytics();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const categoriesQuery = useQuery<readonly StudioCategory[], AppError>({
    queryKey: ['studio', 'categories'],
    enabled: Boolean(repo && isAuthorized),
    queryFn: async () => {
      const result = await repo.listCategories();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const [categoryName, setCategoryName] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [categoryMessage, setCategoryMessage] = useState<string | null>(null);
  const [categoryBusy, setCategoryBusy] = useState(false);
  const categoryLock = useRef(false);
  // Declared before the authorization early-return below so the hook order stays stable
  // when `isAuthorized` flips from false to true after the session/profile resolves.
  const [confirmUnpublish, setConfirmUnpublish] = useState<CourseSummary | null>(null);

  const handleCreateCategory = async () => {
    if (!repo || categoryBusy || categoryLock.current) return;
    if (!categoryName.trim() || !/^[a-z0-9-]{2,80}$/.test(categorySlug.trim().toLowerCase())) {
      setCategoryMessage('Kategori adı ve geçerli bir kısa ad girin.');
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
        return;
      }
      setCategoryName('');
      setCategorySlug('');
      setCategoryMessage('Kategori eklendi.');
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
        <Header title="İçerik Stüdyosu" showBack onBack={() => router.back()} />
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
      !title.trim() ||
      !slug.trim() ||
      saveDraftMutation.isPending ||
      saveDraftLock.current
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

  return (
    <Screen scroll contentStyle={styles.container} testID="studio-screen">
      <Header title="İçerik Stüdyosu" showBack onBack={() => router.back()} />
      <Button
        label="Yeni Taslak"
        variant="primary"
        leadingIcon="add"
        fullWidth
        onPress={() => setDraftSheetVisible(true)}
        testID="studio-new-draft"
      />

      {repo ? (
        <Card style={styles.card} testID="studio-analytics-card">
          <Text variant="cardTitle">Analitik</Text>
          {analyticsQuery.isLoading ? (
            <View style={styles.statGrid}>
              {Array.from({ length: 8 }).map((_, index) => (
                <View key={index} style={styles.statItem}>
                  <Skeleton height={12} width="60%" />
                  <Skeleton height={24} width="40%" />
                </View>
              ))}
            </View>
          ) : analyticsQuery.isError ? (
            <ErrorState message={analyticsQuery.error.safeMessage} onRetry={() => void analyticsQuery.refetch()} />
          ) : analyticsQuery.data ? (
            <View style={styles.statGrid}>
              {[
                ['Kurs', `${analyticsQuery.data.publishedCourses}/${analyticsQuery.data.courses} yayında`],
                ['Modül', String(analyticsQuery.data.modules)],
                ['Ders', String(analyticsQuery.data.lessons)],
                ['Quiz', String(analyticsQuery.data.quizzes)],
                ['Soru', String(analyticsQuery.data.questions)],
                ['Kayıt', String(analyticsQuery.data.enrollments)],
                ['Tamamlanan ders', String(analyticsQuery.data.completedLessons)],
                ['Quiz denemesi (toplam)', String(analyticsQuery.data.quizAttempts)],
                ['Final denemesi (toplam)', String(analyticsQuery.data.finalAttempts)],
                ['Destek talebi', String(analyticsQuery.data.supportRequests)],
                ['Kurs beğenisi', String(analyticsQuery.data.courseLikes)],
                ['Kaydedilen', String(analyticsQuery.data.bookmarks)],
                ['Bildirim (toplam)', String(analyticsQuery.data.unreadNotifications)],
              ].map(([label, value]) => (
                <View key={label} style={styles.statItem}>
                  <Text variant="caption" tone="secondary">{label}</Text>
                  <Text variant="cardTitle">{value}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </Card>
      ) : null}

      {repo ? (
        <Card style={styles.card} testID="studio-governance-card">
          <Text variant="cardTitle">Yönetim</Text>
          <Text variant="caption" tone="secondary">
            Öğrenci listesi, duyurular ve denetim kayıtları.
          </Text>
          <Button
            label="Stüdyo Yönetimi"
            variant="secondary"
            size="md"
            leadingIcon="people-outline"
            onPress={() => router.push('/studio/manage' as never)}
            testID="studio-open-manage"
          />
          <Button
            label="Destek Talepleri"
            variant="secondary"
            size="md"
            leadingIcon="chatbubbles-outline"
            onPress={() => router.push('/studio/support' as never)}
            testID="studio-open-support"
          />
        </Card>
      ) : null}

      {repo ? (
        <Card style={styles.card} testID="studio-categories-card">
          <Text variant="cardTitle">Kategoriler</Text>
          {categoriesQuery.isError ? (
            <ErrorState message={categoriesQuery.error.safeMessage} onRetry={() => void categoriesQuery.refetch()} />
          ) : categoriesQuery.data?.length ? (
            categoriesQuery.data.map((category) => (
              <ListRow
                key={category.id}
                title={category.name}
                subtitle={`/${category.slug} · sıra ${category.position}`}
                trailing={<Badge label={category.accent} />}
              />
            ))
          ) : categoriesQuery.isLoading ? <Skeleton height={40} /> : (
            <Text variant="caption" tone="secondary">Henüz kategori yok.</Text>
          )}
          <TextField label="Kategori adı" value={categoryName} onChangeText={setCategoryName} testID="studio-category-name" />
          <TextField label="Kategori kısa adı" value={categorySlug} onChangeText={setCategorySlug} autoCapitalize="none" testID="studio-category-slug" />
          {categoryMessage ? <Text variant="caption" tone="secondary">{categoryMessage}</Text> : null}
          <Button
            label="Kategori Ekle"
            variant="secondary"
            loading={categoryBusy}
            disabled={categoryBusy || !categoryName.trim() || !categorySlug.trim()}
            onPress={() => void handleCreateCategory()}
            testID="studio-create-category"
          />
        </Card>
      ) : null}

      {coursesQuery.isLoading ? (
        <Card style={styles.card}>
          <Skeleton height={24} width="70%" />
          <Skeleton height={24} width="50%" />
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
        <Card style={styles.card}>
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
          {courses.map((course) => (
            <View key={course.id} style={styles.courseItem}>
              <View style={styles.courseRow}>
                <View style={styles.flex1}>
                  <ListRow
                    title={course.title}
                    subtitle={`/${course.slug} · v${course.contentVersion}`}
                    onPress={() => router.push(`/studio/${course.id}` as never)}
                    trailing={
                      <Badge
                        label={course.published ? 'Yayında' : 'Taslak'}
                        tone={course.published ? 'success' : 'warning'}
                      />
                    }
                  />
                </View>
                <IconButton
                  name={course.published ? 'eye-off-outline' : 'eye-outline'}
                  accessibilityLabel={course.published ? `${course.title} kursunu yayından kaldır` : `${course.title} kursunu yayınla`}
                  variant="surface"
                  disabled={publishMutation.isPending}
                  onPress={() => handleTogglePublish(course)}
                  testID={`studio-publish-toggle-${course.id}`}
                />
              </View>
            </View>
          ))}
        </Card>
      )}

      <Dialog
        visible={confirmUnpublish !== null}
        title="Yayından Kaldır"
        message={confirmUnpublish ? `"${confirmUnpublish.title}" öğrenci kataloğundan gizlenir ve yeni katılım kabul etmez. Mevcut öğrenci ilerlemesi korunur.` : ''}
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
          />
          <TextField
            label="Kısa Ad (Slug)"
            accessibilityLabel="Kısa Ad (Slug)"
            value={slug}
            onChangeText={setSlug}
            autoCapitalize="none"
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
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.lg,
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
  flex1: {
    flex: 1,
  },
  sheetForm: {
    gap: SPACING.md,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
  },
  statItem: {
    flexBasis: '45%',
    flexGrow: 1,
    gap: SPACING.xs,
  },
});
