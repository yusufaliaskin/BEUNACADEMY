import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { CourseSummary, UserId } from '@/contracts/models';
import { useWindowSizeClass } from '@/design-system/layout';
import {
  Badge, Button, Card, Divider, EmptyState, ErrorState, Header, Icon, ListRow, Screen,
  Skeleton, Text, type IconName,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';
import type { StudioAnalytics } from '@/features/studio/data/studioTypes';
import { useManagedCourses, useReviewQueue } from '@/features/studio/hooks/useStudio';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import {
  COURSE_REVIEW_LABELS, getCourseReviewStatus, StudioKpiTile, StudioStatusBanner,
} from './StudioPrimitives';

interface WorkspaceProps {
  readonly accountId: UserId | null;
  readonly studioRepo?: StudioAdminRepository;
}

interface WorkspaceLink {
  readonly title: string;
  readonly icon: IconName;
  readonly href: Href;
  readonly testID?: string;
}

interface WorkspaceMetric {
  readonly label: string;
  readonly value: string | number;
  readonly icon: IconName;
}

const instructorLinks: readonly WorkspaceLink[] = [
  { title: 'Eğitimlerim', icon: 'school-outline', href: '/studio/courses' as Href },
  { title: 'İçerik', icon: 'document-text-outline', href: '/studio/content' as Href },
  { title: 'İstatistikler', icon: 'stats-chart-outline', href: '/studio/statistics' as Href },
  { title: 'Bildirimler', icon: 'notifications-outline', href: '/notifications', testID: 'studio-open-notifications' },
  { title: 'Profil', icon: 'person-circle-outline', href: '/profile', testID: 'studio-open-profile' },
];

const adminLinks: readonly WorkspaceLink[] = [
  { title: 'Kullanıcılar', icon: 'people-outline', href: '/studio/users', testID: 'studio-open-users' },
  { title: 'Eğitmenler', icon: 'people-circle-outline', href: '/studio/instructors', testID: 'studio-open-instructors' },
  { title: 'Eğitimler', icon: 'school-outline', href: '/studio/courses' as Href },
  { title: 'Platform Yönetimi', icon: 'settings-outline', href: '/studio/manage', testID: 'studio-open-manage' },
  { title: 'İçerik İncelemesi', icon: 'shield-checkmark-outline', href: '/studio/review', testID: 'studio-open-review' },
  { title: 'Destek Talepleri', icon: 'chatbubbles-outline', href: '/studio/support', testID: 'studio-open-support' },
  { title: 'Bildirimler', icon: 'notifications-outline', href: '/notifications', testID: 'studio-open-notifications' },
  { title: 'Profil', icon: 'person-circle-outline', href: '/profile', testID: 'studio-open-profile' },
];

function useStudioRepository(studioRepo?: StudioAdminRepository) {
  const services = useOptionalAppServices();
  const [fallback] = useState(() => new SupabaseStudioRepository());
  return studioRepo ?? services?.studio ?? fallback;
}

function WorkspaceLinks({ links }: { readonly links: readonly WorkspaceLink[] }) {
  const router = useRouter();
  return (
    <Card>
      <Text variant="sectionTitle" accessibilityRole="header">Çalışma Alanları</Text>
      {links.map(({ title, icon, href, testID }, index) => (
        <React.Fragment key={title}>
          {index > 0 ? <Divider /> : null}
          <ListRow
            title={title}
            accessibilityLabel={title}
            leading={<Icon name={icon} size={20} tone="primary" />}
            onPress={() => router.push(href)}
            testID={testID}
          />
        </React.Fragment>
      ))}
    </Card>
  );
}

function WorkspaceMetrics({ items }: { readonly items: readonly WorkspaceMetric[] }) {
  return (
    <View style={styles.metrics}>
      {items.map(({ label, value, icon }) => (
        <StudioKpiTile key={label} label={label} value={String(value)} icon={icon} tone="brand" style={styles.metric} />
      ))}
    </View>
  );
}

function CourseReviewRows({ courses }: { readonly courses: readonly CourseSummary[] }) {
  const router = useRouter();
  return courses.map((course, index) => {
    const label = COURSE_REVIEW_LABELS[getCourseReviewStatus(course)];
    return (
      <View key={course.id} style={styles.course}>
        {index > 0 ? <Divider /> : null}
        <Text variant="cardTitle">{course.title}</Text>
        <Text variant="bodySmall" tone="secondary">{label}</Text>
        <Button label="Eğitimi aç" accessibilityLabel={`${course.title}, ${label}`} variant="secondary" size="sm"
          onPress={() => router.push({ pathname: '/studio/[courseId]', params: { courseId: course.id } })} />
        {course.reviewNote ? <StudioStatusBanner message={course.reviewNote} /> : null}
      </View>
    );
  });
}

export function InstructorWorkspaceScreen({ accountId, studioRepo }: WorkspaceProps) {
  const repo = useStudioRepository(studioRepo);
  const courses = useManagedCourses(repo, accountId);
  const { isMediumOrLarger } = useWindowSizeClass();
  const items = useMemo(() => courses.data ?? [], [courses.data]);
  const instructorMetrics = useMemo(() => [
    { label: 'Eğitimlerim', value: items.length, icon: 'school-outline' as const },
    { label: 'Taslak', value: items.filter((course) => getCourseReviewStatus(course) === 'draft').length, icon: 'document-text-outline' as const },
    { label: 'İnceleme bekliyor', value: items.filter((course) => getCourseReviewStatus(course) === 'submitted').length, icon: 'time-outline' as const },
    { label: 'Düzeltme istendi', value: items.filter((course) => getCourseReviewStatus(course) === 'changes_requested').length, icon: 'create-outline' as const },
    { label: 'Onaylandı', value: items.filter((course) => getCourseReviewStatus(course) === 'approved').length, icon: 'checkmark-done-outline' as const },
    { label: 'Yayında', value: items.filter((course) => course.published).length, icon: 'checkmark-circle-outline' as const },
  ], [items]);

  return (
    <Screen scroll contentStyle={styles.screen} testID="instructor-workspace-screen">
      <Header title="Eğitmen Paneli" />
      <View style={[styles.workspace, isMediumOrLarger && styles.workspaceWide]}>
        <View style={isMediumOrLarger && styles.navigation}>
          <WorkspaceLinks links={instructorLinks} />
        </View>
        <View style={styles.main}>
          <Card style={styles.section}>
            <Text variant="sectionTitle" accessibilityRole="header">Eğitim Durumu</Text>
            {courses.isLoading && !courses.data ? <Skeleton height={88} /> : courses.error ? (
              <ErrorState message={courses.error.safeMessage} onRetry={() => void courses.refetch()} />
            ) : courses.data ? (
              <WorkspaceMetrics items={instructorMetrics} />
            ) : null}
          </Card>
          {courses.data ? (
            <Card style={styles.section}>
              <Text variant="sectionTitle" accessibilityRole="header">Son Güncellenen Eğitimler</Text>
              {items.length ? <CourseReviewRows courses={items.slice(0, 4)} /> : (
                <Text tone="secondary">Henüz yönetebileceğiniz eğitim yok.</Text>
              )}
            </Card>
          ) : null}
        </View>
      </View>
    </Screen>
  );
}

export function AdminWorkspaceScreen({ accountId, studioRepo }: WorkspaceProps) {
  const repo = useStudioRepository(studioRepo);
  const { isMediumOrLarger } = useWindowSizeClass();
  const analytics = useQuery<StudioAnalytics, AppError>({
    queryKey: ['account', accountId, 'studio', 'admin-overview'],
    enabled: Boolean(accountId),
    queryFn: async () => {
      const result = await repo.getAnalytics();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const reviewQueue = useReviewQueue(repo, accountId);
  const totals = analytics.data;
  const reviewQueueCounts = useMemo(() => {
    const data = reviewQueue.data;
    if (!data) return { submitted: undefined as number | undefined, approved: undefined as number | undefined };
    return {
      submitted: data.filter((item) => item.reviewStatus === 'submitted').length,
      approved: data.filter((item) => item.reviewStatus === 'approved').length,
    };
  }, [reviewQueue.data]);
  const { submitted, approved } = reviewQueueCounts;

  return (
    <Screen scroll contentStyle={styles.screen} testID="admin-workspace-screen">
      <Header title="Yönetim Paneli" />
      <View style={[styles.workspace, isMediumOrLarger && styles.workspaceWide]}>
        <View style={isMediumOrLarger && styles.navigation}>
          <WorkspaceLinks links={adminLinks} />
        </View>
        <View style={styles.main}>
          <Card style={styles.section}>
            <Text variant="sectionTitle" accessibilityRole="header">Platform Özeti</Text>
            {analytics.isLoading && !analytics.data ? <Skeleton height={88} /> : analytics.error ? (
              <ErrorState message={analytics.error.safeMessage} onRetry={() => void analytics.refetch()} />
            ) : totals ? (
              <WorkspaceMetrics items={[
                { label: 'Toplam eğitim', value: totals.courses, icon: 'school-outline' },
                { label: 'Yayınlanan eğitim', value: totals.publishedCourses, icon: 'checkmark-circle-outline' },
                { label: 'Eğitim kaydı', value: totals.enrollments, icon: 'people-outline' },
                { label: 'Destek talebi', value: totals.supportRequests, icon: 'chatbubbles-outline' },
              ]} />
            ) : null}
          </Card>
          {repo.listReviewQueue ? (
            <Card style={styles.section}>
              <Text variant="sectionTitle" accessibilityRole="header">Yayın İş Akışı</Text>
              {reviewQueue.isLoading && !reviewQueue.data ? <Skeleton height={52} /> : reviewQueue.error ? (
                <ErrorState message={reviewQueue.error.safeMessage} onRetry={() => void reviewQueue.refetch()} />
              ) : submitted != null && approved != null ? (
                <WorkspaceMetrics items={[
                  { label: 'İnceleme bekliyor', value: submitted, icon: 'time-outline' },
                  { label: 'Yayın bekliyor', value: approved, icon: 'checkmark-done-outline' },
                ]} />
              ) : null}
            </Card>
          ) : null}
          {totals ? (
            <>
              <Card style={styles.section}>
                <Text variant="sectionTitle" accessibilityRole="header">İçerik</Text>
                <WorkspaceMetrics items={[
                  { label: 'Modül', value: totals.modules, icon: 'layers-outline' },
                  { label: 'Ders', value: totals.lessons, icon: 'book-outline' },
                  { label: 'Quiz', value: totals.quizzes, icon: 'help-circle-outline' },
                  { label: 'Soru', value: totals.questions, icon: 'list-outline' },
                ]} />
              </Card>
              <Card style={styles.section}>
                <Text variant="sectionTitle" accessibilityRole="header">Öğrenim ve Değerlendirme</Text>
                <WorkspaceMetrics items={[
                  { label: 'Tamamlanan ders', value: totals.completedLessons, icon: 'checkmark-done-outline' },
                  { label: 'Quiz denemesi', value: totals.quizAttempts, icon: 'clipboard-outline' },
                  { label: 'Final denemesi', value: totals.finalAttempts, icon: 'ribbon-outline' },
                ]} />
              </Card>
              <Card style={styles.section}>
                <Text variant="sectionTitle" accessibilityRole="header">Etkileşim</Text>
                <WorkspaceMetrics items={[
                  { label: 'Kurs beğenisi', value: totals.courseLikes, icon: 'heart-outline' },
                  { label: 'Kaydedilen', value: totals.bookmarks, icon: 'bookmark-outline' },
                  { label: 'Bildirim', value: totals.unreadNotifications, icon: 'notifications-outline' },
                ]} />
              </Card>
            </>
          ) : null}
        </View>
      </View>
    </Screen>
  );
}

export function InstructorContentScreen({ accountId, studioRepo }: WorkspaceProps) {
  const router = useRouter();
  const repo = useStudioRepository(studioRepo);
  const courses = useManagedCourses(repo, accountId);
  return (
    <Screen scroll contentStyle={styles.screen} testID="instructor-content-screen">
      <Header title="İçerik" showBack onBack={() => router.replace('/studio')} />
      {courses.isLoading && !courses.data ? <Skeleton height={120} /> : courses.error ? (
        <ErrorState message={courses.error.safeMessage} onRetry={() => void courses.refetch()} />
      ) : courses.data?.length ? (
        <Card style={styles.section}>
          <Text variant="sectionTitle" accessibilityRole="header">İçerik Durumu ve Geri Bildirim</Text>
          <CourseReviewRows courses={courses.data} />
        </Card>
      ) : (
        <EmptyState title="Henüz eğitim yok" description="Eğitim oluşturduğunuzda içerik durumu burada görünür." icon="document-text-outline" />
      )}
    </Screen>
  );
}

export function InstructorStatisticsScreen({ accountId, studioRepo }: WorkspaceProps) {
  const router = useRouter();
  const repo = useStudioRepository(studioRepo);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const courses = useManagedCourses(repo, accountId);
  const selected = courses.data?.find((course) => course.id === selectedId) ?? courses.data?.[0];
  const getCourseStats = repo.getCourseStats?.bind(repo);
  const stats = useQuery({
    queryKey: ['account', accountId, 'studio', 'course-statistics', selected?.id ?? null],
    enabled: Boolean(accountId && selected && getCourseStats),
    queryFn: async () => {
      if (!selected || !getCourseStats) return null;
      const result = await getCourseStats(selected.id);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const data = stats.data;
  return (
    <Screen scroll contentStyle={styles.screen} testID="instructor-statistics-screen">
      <Header title="İstatistikler" showBack onBack={() => router.replace('/studio')} />
      {courses.isLoading && !courses.data ? <Skeleton height={120} /> : courses.error ? (
        <ErrorState message={courses.error.safeMessage} onRetry={() => void courses.refetch()} />
      ) : selected ? (
        <>
          <Card style={styles.section}>
            <Text variant="sectionTitle" accessibilityRole="header">Eğitim Seç</Text>
            {courses.data?.map((course) => {
              const current = selected.id === course.id;
              return (
                <ListRow
                  key={course.id}
                  title={course.title}
                  accessibilityLabel={current ? `${course.title}, seçili` : course.title}
                  trailing={current ? <Badge label="Seçili" tone="info" /> : undefined}
                  onPress={() => setSelectedId(course.id)}
                />
              );
            })}
          </Card>
          <Card style={styles.section}>
            <Text variant="sectionTitle" accessibilityRole="header">{selected.title}</Text>
            {!getCourseStats ? <Text tone="secondary">Eğitim istatistikleri kullanılamıyor.</Text> :
              stats.isLoading && !stats.data ? <Skeleton height={120} /> : stats.error ? (
                <ErrorState message={(stats.error as AppError).safeMessage} onRetry={() => void stats.refetch()} />
              ) : data ? (
                <WorkspaceMetrics items={[
                  { label: 'Katılımcı', value: data.enrollments, icon: 'people-outline' },
                  { label: 'Tamamlayan', value: data.completedEnrollments, icon: 'checkmark-circle-outline' },
                  { label: 'Tamamlanma oranı', value: data.enrollments > 0 ? `%${Math.round(data.completedEnrollments / data.enrollments * 100)}` : '—', icon: 'ribbon-outline' },
                  { label: 'Ortalama ilerleme', value: data.enrollments > 0 ? `%${Math.round(data.avgProgressPercent)}` : '—', icon: 'stats-chart-outline' },
                  { label: 'Quiz denemesi', value: data.quizAttempts, icon: 'clipboard-outline' },
                ]} />
              ) : null}
          </Card>
        </>
      ) : (
        <EmptyState title="Henüz eğitim yok" description="Yönettiğiniz eğitimlerin istatistikleri burada görünür." icon="stats-chart-outline" />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { gap: SPACING.xl },
  workspace: { gap: SPACING.xl },
  workspaceWide: { flexDirection: 'row', alignItems: 'flex-start' },
  navigation: { flexBasis: 240, flexShrink: 0 },
  main: { flex: 1, minWidth: 0, gap: SPACING.xl },
  section: { gap: SPACING.md },
  course: { gap: SPACING.sm, alignItems: 'flex-start' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  metric: { flexBasis: 112, flexGrow: 1 },
});
