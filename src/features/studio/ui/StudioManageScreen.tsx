import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { getLanguage, localeTag } from '@/localization/languageStore';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type {
  StudioAnnouncement,
  StudioAuditEntry,
  StudioContentReport,
  StudioMiniProject,
  StudioLearningPath,
  StudioStudent,
} from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useWindowSizeClass } from '@/design-system/layout';
import {
  Badge,
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  ListRow,
  SafeKeyboardContainer,
  Screen,
  SearchField,
  Segment,
  Skeleton,
  Switch,
  Text,
  TextField,
  type BadgeTone,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import {
  STUDIO_MULTILINE_WRAPPER,
  StudioHorizontalTabs,
  StudioSectionHeader,
  StudioStatusBanner,
  type StudioHorizontalTabOption,
} from '@/features/studio/ui/StudioPrimitives';

type ManageTab = 'students' | 'announcements' | 'paths' | 'projects' | 'reports' | 'audit';

const TABS: readonly StudioHorizontalTabOption<ManageTab>[] = [
  { value: 'students', label: 'Kullanıcılar', icon: 'people-outline', testID: 'studio-tab-students' },
  { value: 'announcements', label: 'Duyurular', icon: 'megaphone-outline', testID: 'studio-tab-announcements' },
  { value: 'paths', label: 'Yollar', icon: 'map-outline', testID: 'studio-tab-paths' },
  { value: 'projects', label: 'Projeler', icon: 'hammer-outline', testID: 'studio-tab-projects' },
  { value: 'reports', label: 'Bildirimler', icon: 'flag-outline', testID: 'studio-tab-reports' },
  { value: 'audit', label: 'Denetim', icon: 'document-text-outline', testID: 'studio-tab-audit' },
];

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(localeTag(getLanguage()));
}

function audienceLabel(audience: StudioAnnouncement['audience']): string {
  if (audience === 'students') return 'Kullanıcılar';
  if (audience === 'admins') return 'Yöneticiler';
  return 'Tümü';
}

function reportStatusBadge(status: StudioContentReport['status']): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'open':
      return { label: 'Açık', tone: 'warning' };
    case 'reviewing':
      return { label: 'İncelemede', tone: 'info' };
    case 'resolved':
      return { label: 'Çözüldü', tone: 'success' };
    case 'dismissed':
      return { label: 'Yok sayıldı', tone: 'neutral' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

export function StudioManageScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const services = useOptionalAppServices();
  const { isMediumOrLarger, isNarrow } = useWindowSizeClass();

  const [studentQuery, setStudentQuery] = useState('');
  const [studentPage, setStudentPage] = useState(1);
  const repo: StudioAdminRepository | null = services?.studio ?? null;
  const [tab, setTab] = useState<ManageTab>('students');

  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [announcementAudience, setAnnouncementAudience] = useState<'all' | 'students' | 'admins'>('all');
  const [announcementPublished, setAnnouncementPublished] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<'info' | 'success' | 'danger'>('info');
  const [busy, setBusy] = useState(false);

  const [confirmAnnouncementPublish, setConfirmAnnouncementPublish] = useState(false);
  const [confirmAnnouncementToggle, setConfirmAnnouncementToggle] = useState<StudioAnnouncement | null>(null);
  const [confirmProjectToggle, setConfirmProjectToggle] = useState<StudioMiniProject | null>(null);
  const [confirmReportDismiss, setConfirmReportDismiss] = useState<StudioContentReport | null>(null);

  const students = useQuery<readonly StudioStudent[], AppError>({
    queryKey: ['studio', 'students'],
    enabled: Boolean(repo) && tab === 'students',
    queryFn: async () => {
      const result = await repo!.listStudents();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const announcements = useQuery<readonly StudioAnnouncement[], AppError>({
    queryKey: ['studio', 'announcements'],
    enabled: Boolean(repo) && tab === 'announcements',
    queryFn: async () => {
      const result = await repo!.listAnnouncements();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const paths = useQuery<readonly StudioLearningPath[], AppError>({
    queryKey: ['studio', 'paths'],
    enabled: Boolean(repo) && tab === 'paths',
    queryFn: async () => {
      const result = await repo!.listPaths();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const courses = useQuery<readonly { id: string; title: string }[], AppError>({
    queryKey: ['studio', 'managed-courses-compact'],
    enabled: Boolean(repo) && (tab === 'paths' || tab === 'projects'),
    queryFn: async () => {
      const result = await repo!.listManagedCourses();
      if (!result.ok) throw result.error;
      return result.data.map((course) => ({ id: course.id, title: course.title }));
    },
  });

  const [pathTitle, setPathTitle] = useState('');
  const [pathSlug, setPathSlug] = useState('');
  const [pathPurpose, setPathPurpose] = useState('');
  const [pathAudience, setPathAudience] = useState('');
  const [pathPrerequisites, setPathPrerequisites] = useState('');
  const [pathSkills, setPathSkills] = useState('');
  const [pathNextSteps, setPathNextSteps] = useState('');
  const [pathLevel, setPathLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('beginner');
  const [pathPublished, setPathPublished] = useState(false);
  const [pathCourseIds, setPathCourseIds] = useState<readonly string[]>([]);
  const [pathBusy, setPathBusy] = useState(false);
  const [pathMessage, setPathMessage] = useState<string | null>(null);
  const [pathMessageTone, setPathMessageTone] = useState<'info' | 'success' | 'danger'>('info');

  const savePath = async () => {
    if (pathBusy) return;
    if (!pathTitle.trim() || !/^[a-z0-9-]{2,80}$/.test(pathSlug.trim().toLowerCase()) || pathCourseIds.length === 0) {
      setPathMessage('Başlık, geçerli kısa ad ve en az bir kurs girin.');
      setPathMessageTone('danger');
      return;
    }
    setPathBusy(true);
    setPathMessage(null);
    try {
      const result = await repo!.savePath({
        title: pathTitle.trim(),
        slug: pathSlug.trim().toLowerCase(),
        level: pathLevel,
        published: pathPublished,
        courseIds: pathCourseIds,
        purpose: pathPurpose.trim(),
        audience: pathAudience.trim(),
        prerequisites: pathPrerequisites.split(',').map((item) => item.trim()).filter(Boolean),
        skills: pathSkills.split(',').map((item) => item.trim()).filter(Boolean),
        nextSteps: pathNextSteps.trim(),
      });
      if (!result.ok) {
        setPathMessage(result.error.safeMessage);
        setPathMessageTone('danger');
        return;
      }
      setPathMessage('Öğrenme yolu kaydedildi.');
      setPathMessageTone('success');
      setPathTitle('');
      setPathSlug('');
      setPathCourseIds([]);
      setPathPublished(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'paths'] }),
        queryClient.invalidateQueries({ queryKey: ['learning-paths'] }),
      ]);
    } finally {
      setPathBusy(false);
    }
  };

  const projects = useQuery<readonly StudioMiniProject[], AppError>({
    queryKey: ['studio', 'projects'],
    enabled: Boolean(repo) && tab === 'projects',
    queryFn: async () => {
      const result = await repo!.listProjects();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [projectCourseId, setProjectCourseId] = useState<string | null>(null);
  const [projectTitle, setProjectTitle] = useState('');
  const [projectSlug, setProjectSlug] = useState('');
  const [projectMinutes, setProjectMinutes] = useState('60');
  const [projectDescription, setProjectDescription] = useState('');
  const [projectGoals, setProjectGoals] = useState('');
  const [projectRequirements, setProjectRequirements] = useState('');
  const [projectSteps, setProjectSteps] = useState('');
  const [projectHints, setProjectHints] = useState('');
  const [projectExpected, setProjectExpected] = useState('');
  const [projectSolution, setProjectSolution] = useState('');
  const [projectChecklist, setProjectChecklist] = useState('');
  const [projectStarter, setProjectStarter] = useState('');
  const [projectPublished, setProjectPublished] = useState(false);
  const [projectBusy, setProjectBusy] = useState(false);
  const [projectMessage, setProjectMessage] = useState<string | null>(null);
  const [projectMessageTone, setProjectMessageTone] = useState<'info' | 'success' | 'danger'>('info');

  const resetProjectForm = () => {
    setEditingProjectId(null);
    setProjectTitle('');
    setProjectSlug('');
    setProjectMinutes('60');
    setProjectDescription('');
    setProjectGoals('');
    setProjectRequirements('');
    setProjectSteps('');
    setProjectHints('');
    setProjectExpected('');
    setProjectSolution('');
    setProjectChecklist('');
    setProjectStarter('');
    setProjectPublished(false);
  };

  const saveProject = async () => {
    if (projectBusy) return;
    const checklist = projectChecklist.split('\n').map((line) => line.trim()).filter(Boolean);
    if (!projectCourseId || !projectTitle.trim() || !/^[a-z0-9-]{2,80}$/.test(projectSlug.trim().toLowerCase()) || checklist.length === 0) {
      setProjectMessage('Kurs, başlık, geçerli kısa ad ve en az bir kontrol maddesi girin.');
      setProjectMessageTone('danger');
      return;
    }
    setProjectBusy(true);
    setProjectMessage(null);
    try {
      const steps = projectSteps
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [stepTitle = '', stepDesc = ''] = line.split('|').map((part) => part.trim());
          return { title: stepTitle, description: stepDesc };
        })
        .filter((step) => step.title || step.description);
      const result = await repo!.saveProject({
        ...(editingProjectId ? { projectId: editingProjectId } : {}),
        courseId: projectCourseId,
        title: projectTitle.trim(),
        slug: projectSlug.trim().toLowerCase(),
        description: projectDescription.trim(),
        level: 'beginner',
        estimatedMinutes: Math.max(5, Math.min(2400, Number.parseInt(projectMinutes, 10) || 60)),
        goals: projectGoals.split('\n').map((line) => line.trim()).filter(Boolean),
        requirements: projectRequirements.split('\n').map((line) => line.trim()).filter(Boolean),
        steps,
        hints: projectHints.split('\n').map((line) => line.trim()).filter(Boolean),
        expectedOutput: projectExpected.trim(),
        solutionCode: projectSolution,
        checklist,
        starterCode: projectStarter,
        starterLanguage: 'text',
        published: projectPublished,
      });
      if (!result.ok) {
        setProjectMessage(result.error.safeMessage);
        setProjectMessageTone('danger');
        return;
      }
      setProjectMessage(editingProjectId ? 'Mini proje güncellendi.' : 'Mini proje kaydedildi.');
      setProjectMessageTone('success');
      resetProjectForm();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'projects'] }),
        queryClient.invalidateQueries({ queryKey: ['mini-projects'] }),
      ]);
    } finally {
      setProjectBusy(false);
    }
  };

  const toggleProjectPublished = async (project: StudioMiniProject) => {
    if (projectBusy) return;
    setProjectBusy(true);
    setProjectMessage(null);
    try {
      const result = await repo!.setProjectPublished(project.id, !project.published);
      if (!result.ok) {
        setProjectMessage(result.error.safeMessage);
        setProjectMessageTone('danger');
        return;
      }
      setProjectMessage(project.published ? 'Mini proje arşivlendi.' : 'Mini proje yayınlandı.');
      setProjectMessageTone('success');
      await queryClient.invalidateQueries({ queryKey: ['studio', 'projects'] });
    } finally {
      setProjectBusy(false);
    }
  };

  const reports = useQuery<readonly StudioContentReport[], AppError>({
    queryKey: ['studio', 'reports'],
    enabled: Boolean(repo) && tab === 'reports',
    queryFn: async () => {
      const result = await repo!.listReports();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const [reportBusyId, setReportBusyId] = useState<string | null>(null);
  const [reportMessage, setReportMessage] = useState<string | null>(null);
  const [reportMessageTone, setReportMessageTone] = useState<'info' | 'success' | 'danger'>('info');
  const resolveReport = async (reportId: string, status: 'resolved' | 'dismissed') => {
    if (reportBusyId) return;
    setReportBusyId(reportId);
    setReportMessage(null);
    try {
      const result = await repo!.updateReport(reportId, status);
      if (!result.ok) {
        setReportMessage(result.error.safeMessage);
        setReportMessageTone('danger');
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'reports'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'audit'] }),
      ]);
    } finally {
      setReportBusyId(null);
    }
  };
  const audit = useQuery<readonly StudioAuditEntry[], AppError>({
    queryKey: ['studio', 'audit'],
    enabled: Boolean(repo) && tab === 'audit',
    queryFn: async () => {
      const result = await repo!.listAudit();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const header = <Header title="Stüdyo Yönetimi" showBack onBack={() => router.back()} />;

  if (!repo) {
    return (
      <Screen contentStyle={styles.container}>
        {header}
        <ErrorState
          title="Yönetim kullanılamıyor"
          message="Stüdyo bağlantısı hazır değil. Sayfayı yenileyip tekrar deneyin."
        />
      </Screen>
    );
  }

  const toggleAnnouncement = async (item: StudioAnnouncement) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await repo.updateAnnouncement(item.id, { published: !item.published });
      if (!result.ok) {
        setMessage(result.error.safeMessage);
        setMessageTone('danger');
        return;
      }
      setMessage(item.published ? 'Duyuru yayından kaldırıldı.' : 'Duyuru yayınlandı.');
      setMessageTone('success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'announcements'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'audit'] }),
      ]);
    } finally {
      setBusy(false);
    }
  };

  const executePublishAnnouncement = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await repo.createAnnouncement({
        title: announcementTitle.trim(),
        body: announcementBody.trim(),
        audience: announcementAudience,
        published: announcementPublished,
      });
      if (!result.ok) {
        setMessage(result.error.safeMessage);
        setMessageTone('danger');
        return;
      }
      setAnnouncementTitle('');
      setAnnouncementBody('');
      setMessage(`${announcementPublished ? 'Duyuru yayınlandı' : 'Duyuru taslağı kaydedildi'} · ${result.data.title}`);
      setMessageTone('success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'announcements'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'audit'] }),
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestPublishAnnouncement = () => {
    if (busy) return;
    if (!announcementTitle.trim() || !announcementBody.trim()) {
      setMessage('Duyuru başlığı ve metni zorunludur.');
      setMessageTone('danger');
      return;
    }
    if (announcementPublished) {
      setConfirmAnnouncementPublish(true);
      return;
    }
    void executePublishAnnouncement();
  };

  return (
    <SafeKeyboardContainer>
      <Screen scroll contentStyle={styles.container} testID="studio-manage-screen">
      {header}

      {/* Compact single-row scrollable pill tab bar (replaces 2x3 giant Button wall) */}
      <StudioHorizontalTabs
        options={TABS}
        value={tab}
        onChange={setTab}
        accessibilityLabel="Stüdyo yönetim sekmeleri"
        testID="studio-manage-tabs"
      />

      {tab === 'students' ? (
        students.isLoading ? (
          <Card style={styles.card}>
            <Skeleton height={48} />
            <Skeleton height={56} />
            <Skeleton height={56} />
          </Card>
        ) : students.error ? (
          <ErrorState message={students.error.safeMessage} onRetry={() => void students.refetch()} />
        ) : students.data && students.data.length > 0 ? (
          <View style={styles.section}>
            <SearchField
              placeholder="Ad veya e-posta ara"
              accessibilityLabel="Kullanıcı ara"
              value={studentQuery}
              onChangeText={(value) => {
                setStudentQuery(value);
                setStudentPage(1);
              }}
              onClear={() => {
                setStudentQuery('');
                setStudentPage(1);
              }}
              testID="studio-student-search"
            />
            {(() => {
              const needle = studentQuery.trim().toLocaleLowerCase('tr-TR');
              const filtered = students.data.filter(
                (student) =>
                  !needle
                  || student.displayName.toLocaleLowerCase('tr-TR').includes(needle)
                  || student.email.toLocaleLowerCase('tr-TR').includes(needle),
              );
              const visible = filtered.slice(0, studentPage * 20);

              if (filtered.length === 0) {
                return (
                  <EmptyState
                    icon="search-outline"
                    title="Eşleşen öğrenci yok"
                    description="Arama ifadesini değiştirip tekrar deneyin."
                    actionLabel="Aramayı Temizle"
                    onAction={() => setStudentQuery('')}
                  />
                );
              }

              return (
                <Card style={styles.card}>
                  <StudioSectionHeader
                    title="Kayıtlı Kullanıcılar"
                    trailing={<Badge label={`${filtered.length} kişi`} tone="neutral" />}
                  />
                  {visible.map((student, index) => (
                    <View key={student.id}>
                      {index > 0 ? <Divider /> : null}
                      <ListRow
                        testID={`studio-student-row-${student.id}`}
                        title={student.displayName}
                        titleTestID={`studio-student-name-${student.id}`}
                        subtitleTestID={`studio-student-email-${student.id}`}
                        subtitle={`${student.email} · ${student.enrollments} kurs · ${student.completedLessons} tamamlanan ders`}
                        trailing={
                          <Badge
                            label={student.role === 'admin' ? 'Yönetici' : student.role === 'instructor' ? 'Eğitmen' : 'Kullanıcı'}
                            tone={student.role === 'admin' ? 'info' : 'neutral'}
                          />
                        }
                        accessibilityLabel={`${student.displayName}, ${student.role}`}
                      />
                    </View>
                  ))}
                  {filtered.length > visible.length ? (
                    <Button
                      label={`Daha fazla öğrenci (${filtered.length - visible.length} kaldı)`}
                      variant="secondary"
                      size="md"
                      fullWidth
                      onPress={() => setStudentPage((page) => page + 1)}
                      testID="studio-students-more"
                    />
                  ) : null}
                </Card>
              );
            })()}
          </View>
        ) : (
          <EmptyState title="Kullanıcı yok" description="Kayıtlı kullanıcı bulunmuyor." icon="people-outline" />
        )
      ) : null}

      {tab === 'announcements' ? (
        <View style={styles.section}>
          <Card style={styles.card}>
            <StudioSectionHeader
              title="Yeni Duyuru"
              subtitle="Kullanıcılara veya yöneticilere duyuru yayınlayın."
            />
            <View style={styles.form}>
              <TextField
                label="Başlık"
                value={announcementTitle}
                onChangeText={setAnnouncementTitle}
                maxLength={200}
                reserveMessageSpace
              />
              <TextField
                label="Duyuru metni"
                value={announcementBody}
                onChangeText={setAnnouncementBody}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
                maxLength={4000}
                reserveMessageSpace
              />
              <View style={styles.fieldGroup}>
                <Text variant="label">Hedef kitle</Text>
                <Segment
                  options={[
                    { value: 'all', label: 'Tümü' },
                    { value: 'students', label: 'Kullanıcılar' },
                    { value: 'admins', label: 'Yöneticiler' },
                  ]}
                  value={announcementAudience}
                  onChange={(value) => setAnnouncementAudience(value as 'all' | 'students' | 'admins')}
                />
              </View>
              <Switch
                label="Yayında"
                description="Kapalıysa duyuru öğrencilere gösterilmez; yönetici listesinde taslak olarak kalır."
                value={announcementPublished}
                onValueChange={setAnnouncementPublished}
              />
              {message ? <StudioStatusBanner message={message} tone={messageTone} /> : null}
              <Button
                label={announcementPublished ? 'Duyuru Yayınla' : 'Taslak Kaydet'}
                variant="primary"
                size="lg"
                fullWidth
                loading={busy}
                disabled={busy}
                onPress={handleRequestPublishAnnouncement}
                testID="studio-announcement-publish"
              />
            </View>
          </Card>

          {announcements.isLoading ? (
            <Card style={styles.card}>
              <Skeleton height={80} />
              <Skeleton height={80} />
            </Card>
          ) : announcements.error ? (
            <ErrorState message={announcements.error.safeMessage} onRetry={() => void announcements.refetch()} />
          ) : announcements.data && announcements.data.length > 0 ? (
            <View style={styles.listStack}>
              {announcements.data.map((item) => (
                <Card key={item.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text variant="cardTitle" style={styles.flex1}>
                      {item.title}
                    </Text>
                    <Badge
                      label={item.published ? 'Yayında' : 'Taslak'}
                      tone={item.published ? 'success' : 'neutral'}
                    />
                  </View>
                  <Text variant="bodySmall" tone="secondary">
                    {item.body}
                  </Text>
                  <View style={styles.metaFooter}>
                    <Text variant="caption" tone="muted" style={styles.flex1}>
                      {audienceLabel(item.audience)} · {formatDate(item.publishAt ?? item.createdAt)}
                    </Text>
                    <Button
                      label={item.published ? 'Yayından Kaldır' : 'Yayınla'}
                      variant={item.published ? 'ghost' : 'secondary'}
                      size="md"
                      loading={busy}
                      onPress={() => setConfirmAnnouncementToggle(item)}
                    />
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState title="Duyuru yok" description="Henüz yayınlanmış duyuru bulunmuyor." icon="megaphone-outline" />
          )}
        </View>
      ) : null}

      {tab === 'paths' ? (
        <View style={styles.section}>
          <Card style={styles.card}>
            <StudioSectionHeader
              title="Öğrenme Yolu Oluştur"
              subtitle="Seçilen kurslar sırayla öğrenme yoluna eklenir."
            />
            <View style={styles.form}>
              <View style={isMediumOrLarger ? styles.twoColRow : styles.form}>
                <TextField
                  label="Yol başlığı"
                  value={pathTitle}
                  onChangeText={setPathTitle}
                  maxLength={200}
                  containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
                />
                <TextField
                  label="Kısa ad (slug)"
                  value={pathSlug}
                  onChangeText={setPathSlug}
                  autoCapitalize="none"
                  maxLength={80}
                  containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
                />
              </View>
              <View style={styles.fieldGroup}>
                <Text variant="label">Seviye</Text>
                <Segment
                  options={[
                    { value: 'beginner', label: 'Başlangıç' },
                    { value: 'intermediate', label: 'Orta' },
                    { value: 'advanced', label: 'İleri seviye' },
                  ]}
                  value={pathLevel}
                  onChange={setPathLevel}
                />
              </View>
              <View style={styles.fieldGroup}>
                <Text variant="label">
                  Kurslar ({pathCourseIds.length} seçili)
                </Text>
                <View style={styles.chipRow}>
                  {(courses.data ?? []).map((course) => {
                    const selected = pathCourseIds.includes(course.id);
                    return (
                      <Chip
                        key={course.id}
                        label={course.title}
                        selected={selected}
                        onPress={() =>
                          setPathCourseIds((previous) =>
                            selected
                              ? previous.filter((id) => id !== course.id)
                              : [...previous, course.id],
                          )
                        }
                      />
                    );
                  })}
                </View>
              </View>
              <TextField
                label="Amaç"
                value={pathPurpose}
                onChangeText={setPathPurpose}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
                maxLength={500}
              />
              <TextField label="Kimler için" value={pathAudience} onChangeText={setPathAudience} maxLength={500} />
              <TextField label="Ön koşullar (virgülle)" value={pathPrerequisites} onChangeText={setPathPrerequisites} />
              <TextField label="Kazanılacak beceriler (virgülle)" value={pathSkills} onChangeText={setPathSkills} />
              <TextField
                label="Sonraki adım"
                value={pathNextSteps}
                onChangeText={setPathNextSteps}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
                maxLength={500}
              />
              <Switch label="Yayında" value={pathPublished} onValueChange={setPathPublished} />
              {pathMessage ? <StudioStatusBanner message={pathMessage} tone={pathMessageTone} /> : null}
              <Button
                label="Yolu Kaydet"
                variant="primary"
                size="lg"
                fullWidth
                loading={pathBusy}
                disabled={pathBusy}
                onPress={() => void savePath()}
                testID="studio-save-path"
              />
            </View>
          </Card>

          {paths.isLoading ? (
            <Card style={styles.card}>
              <Skeleton height={56} />
              <Skeleton height={56} />
            </Card>
          ) : paths.error ? (
            <ErrorState message={paths.error.safeMessage} onRetry={() => void paths.refetch()} />
          ) : paths.data && paths.data.length > 0 ? (
            <Card style={styles.card}>
              <StudioSectionHeader
                title="Mevcut Öğrenme Yolları"
                trailing={<Badge label={`${paths.data.length} yol`} tone="neutral" />}
              />
              {paths.data.map((path, index) => (
                <View key={path.id}>
                  {index > 0 ? <Divider /> : null}
                  <ListRow
                    title={path.title}
                    subtitle={`/${path.slug} · ${path.courses.length} kurs · ~${Math.round(path.estimatedMinutes / 60)} saat`}
                    trailing={
                      <Badge
                        label={path.published ? 'Yayında' : 'Taslak'}
                        tone={path.published ? 'success' : 'warning'}
                      />
                    }
                  />
                </View>
              ))}
            </Card>
          ) : (
            <EmptyState title="Yol yok" description="İlk öğrenme yolunu yukarıdan oluşturun." icon="map-outline" />
          )}
        </View>
      ) : null}

      {tab === 'projects' ? (
        <View style={styles.section}>
          <Card style={styles.card}>
            <StudioSectionHeader
              title={editingProjectId ? 'Mini Projeyi Düzenle' : 'Yeni Mini Proje'}
              subtitle="Bağlı kursu seçip kontrol listesini satır satır tanımlayın."
            />
            <View style={styles.form}>
              <View style={styles.fieldGroup}>
                <Text variant="label">Bağlı kurs</Text>
                <View style={styles.chipRow}>
                  {(courses.data ?? []).map((course) => (
                    <Chip
                      key={course.id}
                      label={course.title}
                      selected={projectCourseId === course.id}
                      onPress={() => setProjectCourseId(course.id)}
                    />
                  ))}
                </View>
              </View>
              <View style={isMediumOrLarger ? styles.twoColRow : styles.form}>
                <TextField
                  label="Proje başlığı"
                  value={projectTitle}
                  onChangeText={setProjectTitle}
                  maxLength={200}
                  containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
                />
                <TextField
                  label="Kısa ad (slug)"
                  value={projectSlug}
                  onChangeText={setProjectSlug}
                  autoCapitalize="none"
                  maxLength={80}
                  containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
                />
              </View>
              <TextField
                label="Tahmini süre (dk)"
                value={projectMinutes}
                onChangeText={setProjectMinutes}
                keyboardType="number-pad"
                maxLength={4}
              />
              <TextField
                label="Açıklama"
                value={projectDescription}
                onChangeText={setProjectDescription}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
                maxLength={2000}
              />
              <TextField
                label="Öğrenme hedefleri (her satır bir hedef)"
                value={projectGoals}
                onChangeText={setProjectGoals}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
              <TextField
                label="Gereksinimler (her satır bir madde)"
                value={projectRequirements}
                onChangeText={setProjectRequirements}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
              <TextField
                label="Adımlar (Başlık | Açıklama)"
                value={projectSteps}
                onChangeText={setProjectSteps}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
              <TextField
                label="İpuçları (her satır bir ipucu)"
                value={projectHints}
                onChangeText={setProjectHints}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
              <TextField
                label="Beklenen çıktı"
                value={projectExpected}
                onChangeText={setProjectExpected}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
              <TextField
                label="Örnek çözüm kodu"
                value={projectSolution}
                onChangeText={setProjectSolution}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
              />
              <TextField
                label="Tamamlanma kontrol listesi (her satır bir madde)"
                value={projectChecklist}
                onChangeText={setProjectChecklist}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
              />
              <TextField
                label="Başlangıç kodu"
                value={projectStarter}
                onChangeText={setProjectStarter}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
              />
              <Switch label="Yayında" value={projectPublished} onValueChange={setProjectPublished} />
              {projectMessage ? <StudioStatusBanner message={projectMessage} tone={projectMessageTone} /> : null}
              <Button
                label={editingProjectId ? 'Değişiklikleri Kaydet' : 'Projeyi Kaydet'}
                variant="primary"
                size="lg"
                fullWidth
                loading={projectBusy}
                disabled={projectBusy}
                onPress={() => void saveProject()}
                testID="studio-save-project"
              />
              {editingProjectId ? (
                <Button
                  label="Düzenlemeyi Bırak"
                  variant="ghost"
                  size="md"
                  fullWidth
                  onPress={resetProjectForm}
                />
              ) : null}
            </View>
          </Card>

          {projects.isLoading ? (
            <Card style={styles.card}>
              <Skeleton height={64} />
              <Skeleton height={64} />
            </Card>
          ) : projects.error ? (
            <ErrorState message={projects.error.safeMessage} onRetry={() => void projects.refetch()} />
          ) : projects.data && projects.data.length > 0 ? (
            <View style={styles.listStack}>
              {projects.data.map((project) => (
                <Card key={project.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <View style={styles.flex1}>
                      <Text variant="cardTitle">{project.title}</Text>
                      <Text variant="caption" tone="secondary">
                        {project.courseTitle} · {project.checklist.length} kontrol · ~{project.estimatedMinutes} dk
                      </Text>
                    </View>
                    <Badge
                      label={project.published ? 'Yayında' : 'Taslak'}
                      tone={project.published ? 'success' : 'warning'}
                    />
                  </View>
                  <View style={[styles.actionRow, isNarrow ? styles.actionColumn : null]}>
                    <Button
                      label="Düzenle"
                      variant="secondary"
                      size="md"
                      accessibilityLabel={`${project.title} düzenle`}
                      onPress={() => {
                        setEditingProjectId(project.id);
                        setProjectCourseId(project.courseId);
                        setProjectTitle(project.title);
                        setProjectSlug(project.slug);
                        setProjectMinutes(String(project.estimatedMinutes));
                        setProjectDescription(project.description);
                        setProjectGoals(project.goals.join('\n'));
                        setProjectRequirements(project.requirements.join('\n'));
                        setProjectSteps(project.steps.map((step) => `${step.title} | ${step.description}`).join('\n'));
                        setProjectHints(project.hints.join('\n'));
                        setProjectExpected(project.expectedOutput);
                        setProjectSolution(project.solutionCode);
                        setProjectChecklist(project.checklist.join('\n'));
                        setProjectStarter(project.starterCode);
                        setProjectPublished(project.published);
                      }}
                      style={styles.flexAction}
                    />
                    <Button
                      label={project.published ? 'Arşivle' : 'Yayınla'}
                      variant={project.published ? 'ghost' : 'secondary'}
                      size="md"
                      loading={projectBusy}
                      onPress={() => setConfirmProjectToggle(project)}
                      style={styles.flexAction}
                    />
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState title="Proje yok" description="İlk mini projeyi yukarıdan oluşturun." icon="hammer-outline" />
          )}
        </View>
      ) : null}

      {tab === 'reports' ? (
        reports.isLoading ? (
          <Card style={styles.card}>
            <Skeleton height={84} />
            <Skeleton height={84} />
          </Card>
        ) : reports.error ? (
          <ErrorState message={reports.error.safeMessage} onRetry={() => void reports.refetch()} />
        ) : reports.data && reports.data.length > 0 ? (
          <View style={styles.listStack}>
            {reportMessage ? (
              <StudioStatusBanner message={reportMessage} tone={reportMessageTone} />
            ) : null}
            {reports.data.map((report) => {
              const badge = reportStatusBadge(report.status);
              const isActionable = report.status === 'open' || report.status === 'reviewing';
              return (
                <Card key={report.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text variant="cardTitle" style={styles.flex1}>
                      {report.category}
                    </Text>
                    <Badge label={badge.label} tone={badge.tone} />
                  </View>
                  <Text variant="bodySmall" tone="secondary">
                    {report.message}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {report.reporterName ?? 'Öğrenci'} · {formatDate(report.createdAt)}
                  </Text>
                  {isActionable ? (
                    <View style={[styles.actionRow, isNarrow ? styles.actionColumn : null]}>
                      <Button
                        label="Çözüldü"
                        variant="secondary"
                        size="md"
                        loading={reportBusyId === report.id}
                        disabled={reportBusyId !== null}
                        onPress={() => void resolveReport(report.id, 'resolved')}
                        style={styles.flexAction}
                      />
                      <Button
                        label="Yok Say"
                        variant="ghost"
                        size="md"
                        disabled={reportBusyId !== null}
                        onPress={() => setConfirmReportDismiss(report)}
                        style={styles.flexAction}
                      />
                    </View>
                  ) : null}
                </Card>
              );
            })}
          </View>
        ) : (
          <EmptyState
            title="Bildirim yok"
            description="Öğrencilerden gelen içerik hataları burada listelenir."
            icon="flag-outline"
          />
        )
      ) : null}

      {tab === 'audit' ? (
        audit.isLoading ? (
          <Card style={styles.card}>
            <Skeleton height={56} />
            <Skeleton height={56} />
            <Skeleton height={56} />
          </Card>
        ) : audit.error ? (
          <ErrorState message={audit.error.safeMessage} onRetry={() => void audit.refetch()} />
        ) : audit.data && audit.data.length > 0 ? (
          <Card style={styles.card}>
            <StudioSectionHeader
              title="Denetim Kayıtları"
              trailing={<Badge label={`${audit.data.length} kayıt`} tone="neutral" />}
            />
            {audit.data.map((entry, index) => (
              <View key={entry.id}>
                {index > 0 ? <Divider /> : null}
                <View style={styles.auditRow}>
                  <View style={styles.flex1}>
                    <Text variant="label">{entry.action}</Text>
                    <Text variant="caption" tone="secondary">
                      {entry.targetType}
                      {entry.targetId ? ` · ${entry.targetId}` : ''} · {entry.actorName ?? 'Sistem'}
                    </Text>
                  </View>
                  <Text variant="caption" tone="muted" tabular>
                    {formatDate(entry.createdAt)}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        ) : (
          <EmptyState
            title="Kayıt yok"
            description="Denetim kaydı henüz oluşmadı."
            icon="document-text-outline"
          />
        )
      ) : null}

      <Dialog
        visible={confirmAnnouncementPublish}
        title="Duyuruyu Yayınla"
        message={`"${announcementTitle.trim()}" duyurusu "${audienceLabel(announcementAudience)}" hedef kitlesi için hemen yayınlanacak. Devam edilsin mi?`}
        confirmLabel="Yayınla"
        onConfirm={() => {
          setConfirmAnnouncementPublish(false);
          void executePublishAnnouncement();
        }}
        onCancel={() => setConfirmAnnouncementPublish(false)}
      />

      <Dialog
        visible={confirmAnnouncementToggle !== null}
        title={confirmAnnouncementToggle?.published ? 'Duyuruyu Yayından Kaldır' : 'Duyuruyu Yayınla'}
        message={
          confirmAnnouncementToggle
            ? confirmAnnouncementToggle.published
              ? `"${confirmAnnouncementToggle.title}" öğrencilerden gizlenecek ve taslak durumuna alınacak.`
              : `"${confirmAnnouncementToggle.title}" hedef kitleye görünür hale gelecek.`
            : ''
        }
        confirmLabel={confirmAnnouncementToggle?.published ? 'Yayından Kaldır' : 'Yayınla'}
        destructive={Boolean(confirmAnnouncementToggle?.published)}
        onConfirm={() => {
          const target = confirmAnnouncementToggle;
          setConfirmAnnouncementToggle(null);
          if (target) void toggleAnnouncement(target);
        }}
        onCancel={() => setConfirmAnnouncementToggle(null)}
      />

      <Dialog
        visible={confirmProjectToggle !== null}
        title={confirmProjectToggle?.published ? 'Mini Projeyi Arşivle' : 'Mini Projeyi Yayınla'}
        message={
          confirmProjectToggle
            ? confirmProjectToggle.published
              ? `"${confirmProjectToggle.title}" öğrenci listesinden kaldırılacak. Mevcut ilerlemeler korunur.`
              : `"${confirmProjectToggle.title}" öğrencilere görünür hale gelecek.`
            : ''
        }
        confirmLabel={confirmProjectToggle?.published ? 'Arşivle' : 'Yayınla'}
        destructive={Boolean(confirmProjectToggle?.published)}
        onConfirm={() => {
          const target = confirmProjectToggle;
          setConfirmProjectToggle(null);
          if (target) void toggleProjectPublished(target);
        }}
        onCancel={() => setConfirmProjectToggle(null)}
      />

      <Dialog
        visible={confirmReportDismiss !== null}
        title="Bildirimi Yok Say"
        message="Bu içerik bildirimi kapatılarak yok sayıldı olarak işaretlenecek. Devam edilsin mi?"
        confirmLabel="Yok Say"
        destructive
        onConfirm={() => {
          const target = confirmReportDismiss;
          setConfirmReportDismiss(null);
          if (target) void resolveReport(target.id, 'dismissed');
        }}
        onCancel={() => setConfirmReportDismiss(null)}
      />
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  section: {
    gap: SPACING.md,
  },
  listStack: {
    gap: SPACING.md,
  },
  card: {
    gap: SPACING.md,
  },
  form: {
    gap: SPACING.md,
  },
  fieldGroup: {
    gap: SPACING.xs,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  metaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  actionRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  actionColumn: {
    flexDirection: 'column',
  },
  flexAction: {
    flex: 1,
  },
  flex1: {
    flex: 1,
    minWidth: 0,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  auditRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
});
