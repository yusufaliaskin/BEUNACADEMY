import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { CourseId, UserId, UserRole } from '@/contracts/models';
import type { StudioCategory } from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';
import {
  useManagedCourses,
  useSaveStudioDraft,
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
  Divider,
  EmptyState,
  ErrorState,
  Header,
  ListRow,
  SafeKeyboardContainer,
  Screen,
  Skeleton,
  Text,
  TextField,
} from '@/design-system/primitives';
import {
  COURSE_REVIEW_LABELS,
  getCourseReviewStatus,
  StudioSectionHeader,
  StudioStatusBanner,
} from '@/features/studio/ui/StudioPrimitives';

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
  const { isMediumOrLarger } = useWindowSizeClass();
  const { session } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);
  const isAuthorized = canAccessStudio(role);
  const isAdmin = role === 'admin';
  const workspaceTitle = isAdmin ? 'Eğitim Yönetimi' : 'Eğitimlerim';
  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => studioRepo ?? appServices?.studio ?? new SupabaseStudioRepository(),
    [studioRepo, appServices],
  );
  const supportsCategories = typeof repo?.listCategories === 'function';

  const coursesQuery = useManagedCourses(repo, isAuthorized ? accountId : null);
  const saveDraftMutation = useSaveStudioDraft(repo, accountId);
  const submitReviewMutation = useSubmitCourseForReview(repo, accountId);

  const [draftSheetVisible, setDraftSheetVisible] = useState(false);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const saveDraftLock = useRef(false);
  const submitReviewLock = useRef(false);
  const slugIsValid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug.trim().toLowerCase());

  const queryClient = useQueryClient();
  const categoriesQuery = useQuery<readonly StudioCategory[], AppError>({
    queryKey: ['account', accountId, 'studio', 'categories'],
    enabled: Boolean(accountId && isAdmin && supportsCategories),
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
  const handleCreateCategory = async () => {
    if (!isAdmin || categoryBusy || categoryLock.current) return;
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
      await queryClient.invalidateQueries({ queryKey: ['account', accountId, 'studio', 'categories'] });
    } finally {
      setCategoryBusy(false);
      categoryLock.current = false;
    }
  };

  if (!isAuthorized) {
    return (
      <Screen contentStyle={styles.container} testID="studio-forbidden-screen">
        <Header title={workspaceTitle} showBack onBack={() => safeBack(router, '/studio')} />
        <ErrorState
          title="Erişim Reddedildi (FORBIDDEN)"
          message="Bu alan yalnızca yetkili eğitmen, moderatör ve yöneticilere açıktır."
        />
        <Button label="Geri Dön" variant="primary" size="lg" onPress={() => safeBack(router, '/studio')} />
      </Screen>
    );
  }

  const handleCreateDraft = async () => {
    if (
      !title.trim()
      || !slugIsValid
      || saveDraftMutation.isPending
      || saveDraftLock.current
    ) return;
    saveDraftLock.current = true;
    try {
      const draft = await saveDraftMutation.mutateAsync({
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
      router.push({ pathname: '/studio/[courseId]', params: { courseId: draft.id } });
    } catch {
      // React Query exposes the safe mutation error inline; keep the draft open for retry.
    } finally {
      saveDraftLock.current = false;
    }
  };

  const handleSubmitForReview = async (courseId: CourseId) => {
    if (submitReviewLock.current) return;
    submitReviewLock.current = true;
    try {
      await submitReviewMutation.mutateAsync(courseId);
    } catch {
      // The mutation exposes the recoverable error below.
    } finally {
      submitReviewLock.current = false;
    }
  };

  const courses = coursesQuery.data ?? [];

  return (
    <SafeKeyboardContainer>
      <Screen scroll contentStyle={styles.container} testID="studio-screen">
        <Header title={workspaceTitle} showBack onBack={() => router.replace('/studio')} />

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
        </View>

      {coursesQuery.isLoading && !coursesQuery.data ? (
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
          {submitReviewMutation.error ? (
            <ErrorState
              title="Eğitim incelemeye gönderilemedi"
              message={submitReviewMutation.error.safeMessage}
              testID="studio-review-submit-error"
              onRetry={() => {
                if (submitReviewMutation.variables) void handleSubmitForReview(submitReviewMutation.variables);
              }}
            />
          ) : null}
          {courses.map((course, index) => {
            const reviewStatus = getCourseReviewStatus(course);
            const details = [
              COURSE_REVIEW_LABELS[reviewStatus],
              course.moduleCount == null ? null : `${course.moduleCount} modül`,
              course.lessonCount == null ? null : `${course.lessonCount} ders`,
            ].filter(Boolean).join(' · ');
            return (
              <View key={course.id} style={styles.courseItem}>
                {index > 0 ? <Divider /> : null}
                <View style={styles.courseRow}>
                  <Text variant="cardTitle">{course.title}</Text>
                  <Text variant="bodySmall" tone="secondary">{details}</Text>
                  <Button label="Eğitimi aç" accessibilityLabel={`${course.title}, ${details}`} variant="secondary" size="sm"
                    onPress={() => router.push({ pathname: '/studio/[courseId]', params: { courseId: course.id } })} />
                  {!isAdmin && repo.submitCourseForReview && !course.published &&
                  (reviewStatus === 'draft' || reviewStatus === 'changes_requested') ? (
                    <Button
                      label="İncelemeye gönder"
                      size="sm"
                      variant="secondary"
                      leadingIcon="paper-plane-outline"
                      accessibilityLabel={`${course.title} eğitimini incelemeye gönder`}
                      disabled={submitReviewMutation.isPending}
                      onPress={() => void handleSubmitForReview(course.id)}
                      testID={`studio-submit-review-${course.id}`}
                    />
                  ) : null}
                </View>
              </View>
            );
          })}
        </Card>
      )}

      {isAdmin && supportsCategories ? (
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
                      </View>
                    }
                  />
                </View>
              ))}
            </View>
          ) : categoriesQuery.isLoading && !categoriesQuery.data ? (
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
            error={slug.trim() && !slugIsValid ? 'Harf, rakam ve ayırıcı olarak kısa çizgi kullanın.' : undefined}
            reserveMessageSpace
          />
          <Button
            label="Taslak Oluştur"
            variant="primary"
            size="lg"
            fullWidth
            loading={saveDraftMutation.isPending}
            disabled={saveDraftMutation.isPending || !title.trim() || !slugIsValid}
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
  flexAction: {
    flex: 1,
    minWidth: 0,
  },
  card: {
    gap: SPACING.md,
  },
  courseItem: {
    gap: SPACING.xs,
  },
  courseRow: {
    alignItems: 'flex-start',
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
