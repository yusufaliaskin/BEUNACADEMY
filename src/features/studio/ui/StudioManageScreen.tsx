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
import { Badge, Button, Card, Chip, EmptyState, ErrorState, Header, ListRow, Screen, Segment, Skeleton, Switch, Text, TextField } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

type ManageTab = 'students' | 'announcements' | 'paths' | 'projects' | 'reports' | 'audit';

const TABS: readonly { value: ManageTab; label: string }[] = [
  { value: 'students', label: 'Öğrenciler' },
  { value: 'announcements', label: 'Duyurular' },
  { value: 'paths', label: 'Yollar' },
  { value: 'projects', label: 'Projeler' },
  { value: 'reports', label: 'Bildirimler' },
  { value: 'audit', label: 'Denetim' },
];

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(localeTag(getLanguage()));
}

export function StudioManageScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const services = useOptionalAppServices();
  const [studentQuery, setStudentQuery] = useState('');
  const [studentPage, setStudentPage] = useState(1);
  const repo: StudioAdminRepository | null = services?.studio ?? null;
  const [tab, setTab] = useState<ManageTab>('students');
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [announcementAudience, setAnnouncementAudience] = useState<'all' | 'students' | 'admins'>('all');
  const [announcementPublished, setAnnouncementPublished] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    enabled: Boolean(repo) && tab === 'paths',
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

  const savePath = async () => {
    if (pathBusy) return;
    if (!pathTitle.trim() || !/^[a-z0-9-]{2,80}$/.test(pathSlug.trim().toLowerCase()) || pathCourseIds.length === 0) {
      setPathMessage('Başlık, geçerli kısa ad ve en az bir kurs girin.');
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
        return;
      }
      setPathMessage('Öğrenme yolu kaydedildi.');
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

  const saveProject = async () => {
    if (projectBusy) return;
    const checklist = projectChecklist.split('\n').map((line) => line.trim()).filter(Boolean);
    if (!projectCourseId || !projectTitle.trim() || !/^[a-z0-9-]{2,80}$/.test(projectSlug.trim().toLowerCase()) || checklist.length === 0) {
      setProjectMessage('Kurs, başlık, geçerli kısa ad ve en az bir kontrol maddesi girin.');
      return;
    }
    setProjectBusy(true);
    setProjectMessage(null);
    try {
      const result = await repo!.saveProject({
        ...(editingProjectId ? { projectId: editingProjectId } : {}),
        courseId: projectCourseId,
        title: projectTitle.trim(),
        slug: projectSlug.trim().toLowerCase(),
        description: projectDescription.trim(),
        level: 'beginner',
        estimatedMinutes: Math.max(5, Math.min(2400, Number.parseInt(projectMinutes, 10) || 60)),
        goals: projectGoals.split('\n').map((line) => line.trim()).filter(Boolean),
        checklist,
        starterCode: projectStarter,
        starterLanguage: 'text',
        published: projectPublished,
      });
      if (!result.ok) {
        setProjectMessage(result.error.safeMessage);
        return;
      }
      setProjectMessage(editingProjectId ? 'Mini proje güncellendi.' : 'Mini proje kaydedildi.');
      setEditingProjectId(null);
      setProjectTitle('');
      setProjectSlug('');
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
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'projects'] }),
        queryClient.invalidateQueries({ queryKey: ['mini-projects'] }),
      ]);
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
  const resolveReport = async (reportId: string, status: 'resolved' | 'dismissed') => {
    if (reportBusyId) return;
    setReportBusyId(reportId);
    try {
      const result = await repo!.updateReport(reportId, status);
      if (!result.ok) {
        setMessage(result.error.safeMessage);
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
        <ErrorState title="Yönetim kullanılamıyor" message="Stüdyo bağlantısı hazır değil. Sayfayı yenileyip tekrar deneyin." />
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
        return;
      }
      setMessage(item.published ? 'Duyuru yayından kaldırıldı' : 'Duyuru yayınlandı');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'announcements'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'audit'] }),
      ]);
    } finally {
      setBusy(false);
    }
  };

  const publishAnnouncement = async () => {
    if (busy) return;
    if (!announcementTitle.trim() || !announcementBody.trim()) {
      setMessage('Duyuru başlığı ve metni zorunludur.');
      return;
    }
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
        return;
      }
      setAnnouncementTitle('');
      setAnnouncementBody('');
      setMessage(`${announcementPublished ? 'Duyuru yayınlandı' : 'Duyuru taslağı kaydedildi'} · ${result.data.title}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'announcements'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'audit'] }),
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll contentStyle={styles.container} testID="studio-manage-screen">
      {header}
      <View style={styles.tabGrid} testID="studio-manage-tabs">
        {TABS.map((item) => (
          <Button
            key={item.value}
            label={item.label}
            variant={tab === item.value ? 'primary' : 'secondary'}
            size="md"
            onPress={() => setTab(item.value)}
            style={styles.tabButton}
            testID={`studio-tab-${item.value}`}
          />
        ))}
      </View>

      {tab === 'students' ? (
        students.isLoading ? <Skeleton height={120} /> : students.error ? (
          <ErrorState message={students.error.safeMessage} onRetry={() => void students.refetch()} />
        ) : students.data && students.data.length > 0 ? (
          <>
          <TextField
            label="Öğrenci ara"
            placeholder="Ad veya e-posta"
            value={studentQuery}
            onChangeText={(value) => { setStudentQuery(value); setStudentPage(1); }}
            testID="studio-student-search"
          />
          <Card>
            {(() => {
              const needle = studentQuery.trim().toLocaleLowerCase('tr-TR');
              const filtered = students.data.filter((student) => !needle
                || student.displayName.toLocaleLowerCase('tr-TR').includes(needle)
                || student.email.toLocaleLowerCase('tr-TR').includes(needle));
              const visible = filtered.slice(0, studentPage * 20);
              return (
                <>
            {visible.map((student) => (
              <ListRow
                key={student.id}
                testID={`studio-student-row-${student.id}`}
                title={student.displayName}
                titleTestID={`studio-student-name-${student.id}`}
                subtitleTestID={`studio-student-email-${student.id}`}
                subtitle={`${student.email} · ${student.enrollments} kurs · ${student.completedLessons} tamamlanan ders`}
                trailing={
                  <Badge
                    label={student.role === 'admin' ? 'Yönetici' : 'Öğrenci'}
                    tone={student.role === 'admin' ? 'info' : 'neutral'}
                  />
                }
                accessibilityLabel={`${student.displayName}, ${student.role}`}
              />
            ))}
            {filtered.length > visible.length ? (
              <Button label="Daha fazla öğrenci" variant="secondary" size="md" fullWidth onPress={() => setStudentPage((page) => page + 1)} testID="studio-students-more" />
            ) : null}
                </>
              );
            })()}
          </Card>
          </>
        ) : (
          <EmptyState title="Öğrenci yok" description="Kayıtlı öğrenci bulunmuyor." icon="people-outline" />
        )
      ) : null}

      {tab === 'announcements' ? (
        <View style={styles.section}>
          <Card>
            <View style={styles.form}>
              <TextField label="Başlık" value={announcementTitle} onChangeText={setAnnouncementTitle} maxLength={200} />
              <TextField label="Duyuru metni" value={announcementBody} onChangeText={setAnnouncementBody} multiline maxLength={4000} />
              <Text variant="caption" tone="secondary">Hedef kitle</Text>
              <Segment
                options={[
                  { value: 'all', label: 'Tümü' },
                  { value: 'students', label: 'Öğrenciler' },
                  { value: 'admins', label: 'Yöneticiler' },
                ]}
                value={announcementAudience}
                onChange={(value) => setAnnouncementAudience(value as 'all' | 'students' | 'admins')}
              />
              <Switch
                label="Yayında"
                description="Kapalıysa duyuru öğrencilere gösterilmez; yönetici listesinde taslak olarak kalır."
                value={announcementPublished}
                onValueChange={setAnnouncementPublished}
              />
              {message ? <Text variant="caption" tone="secondary">{message}</Text> : null}
              <Button
                label={announcementPublished ? 'Duyuru yayınla' : 'Taslak kaydet'}
                variant="primary"
                size="lg"
                loading={busy}
                disabled={busy}
                onPress={() => void publishAnnouncement()}
                testID="studio-announcement-publish"
              />
            </View>
          </Card>
          {announcements.isLoading ? <Skeleton height={96} /> : announcements.error ? (
            <ErrorState message={announcements.error.safeMessage} onRetry={() => void announcements.refetch()} />
          ) : announcements.data && announcements.data.length > 0 ? (
            <Card>
              {announcements.data.map((item) => (
                <ListRow
                  key={item.id}
                  title={item.title}
                  subtitle={`${item.body} · ${item.audience === 'all' ? 'Tümü' : item.audience === 'students' ? 'Öğrenciler' : 'Yöneticiler'}`}
                  trailing={<View style={styles.announcementTrailing}>
                    <Badge label={item.published ? 'Yayında' : 'Taslak'} tone={item.published ? 'success' : 'neutral'} />
                    <Text variant="caption" tone="muted">{formatDate(item.publishAt ?? item.createdAt)}</Text>
                    <Button
                      label={item.published ? 'Yayından Kaldır' : 'Yayınla'}
                      variant={item.published ? 'ghost' : 'secondary'}
                      size="md"
                      loading={busy}
                      onPress={() => void toggleAnnouncement(item)}
                    />
                  </View>}
                />
              ))}
            </Card>
          ) : (
            <EmptyState title="Duyuru yok" description="Henüz yayınlanmış duyuru bulunmuyor." icon="megaphone-outline" />
          )}
        </View>
      ) : null}

      {tab === 'paths' ? (
        <View style={styles.section}>
          <Card>
            <View style={styles.form}>
              <Text variant="cardTitle">Yeni / düzenlenen yol</Text>
              <TextField label="Yol başlığı" value={pathTitle} onChangeText={setPathTitle} maxLength={200} />
              <TextField label="Kısa ad (slug)" value={pathSlug} onChangeText={setPathSlug} autoCapitalize="none" maxLength={80} />
              <Segment
                options={[
                  { value: 'beginner', label: 'Başlangıç' },
                  { value: 'intermediate', label: 'Orta' },
                  { value: 'advanced', label: 'İleri seviye' },
                ]}
                value={pathLevel}
                onChange={setPathLevel}
              />
              <Text variant="caption" tone="secondary">Kurslar (yayınlanmış kurslar sırayla eklenir)</Text>
              <View style={styles.chipRow}>
                {(courses.data ?? []).map((course) => {
                  const selected = pathCourseIds.includes(course.id);
                  return (
                    <Chip
                      key={course.id}
                      label={course.title}
                      selected={selected}
                      onPress={() => setPathCourseIds((previous) => (
                        selected
                          ? previous.filter((id) => id !== course.id)
                          : [...previous, course.id]
                      ))}
                    />
                  );
                })}
              </View>
              <TextField label="Amaç" value={pathPurpose} onChangeText={setPathPurpose} multiline maxLength={500} />
              <TextField label="Kimler için" value={pathAudience} onChangeText={setPathAudience} maxLength={500} />
              <TextField label="Ön koşullar (virgülle)" value={pathPrerequisites} onChangeText={setPathPrerequisites} />
              <TextField label="Kazanılacak beceriler (virgülle)" value={pathSkills} onChangeText={setPathSkills} />
              <TextField label="Sonraki adım" value={pathNextSteps} onChangeText={setPathNextSteps} multiline maxLength={500} />
              <Switch label="Yayında" value={pathPublished} onValueChange={setPathPublished} />
              {pathMessage ? <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">{pathMessage}</Text> : null}
              <Button
                label="Yolu Kaydet"
                variant="primary"
                size="lg"
                loading={pathBusy}
                disabled={pathBusy}
                onPress={() => void savePath()}
                testID="studio-save-path"
              />
            </View>
          </Card>

          {paths.isLoading ? <Skeleton height={120} /> : paths.error ? (
            <ErrorState message={paths.error.safeMessage} onRetry={() => void paths.refetch()} />
          ) : paths.data && paths.data.length > 0 ? (
            <Card>
              {paths.data.map((path) => (
                <ListRow
                  key={path.id}
                  title={path.title}
                  subtitle={`/${path.slug} · ${path.courses.length} kurs · ~${Math.round(path.estimatedMinutes / 60)} saat`}
                  trailing={<Badge label={path.published ? 'Yayında' : 'Taslak'} tone={path.published ? 'success' : 'warning'} />}
                />
              ))}
            </Card>
          ) : (
            <EmptyState title="Yol yok" description="İlk öğrenme yolunu yukarıdan oluşturun." icon="map-outline" />
          )}
        </View>
      ) : null}

      {tab === 'projects' ? (
        <View style={styles.section}>
          <Card>
            <View style={styles.form}>
              <Text variant="cardTitle">{editingProjectId ? 'Mini projeyi düzenle' : 'Yeni mini proje'}</Text>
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
              <TextField label="Proje başlığı" value={projectTitle} onChangeText={setProjectTitle} maxLength={200} />
              <TextField label="Kısa ad (slug)" value={projectSlug} onChangeText={setProjectSlug} autoCapitalize="none" maxLength={80} />
              <TextField label="Tahmini süre (dk)" value={projectMinutes} onChangeText={setProjectMinutes} keyboardType="number-pad" maxLength={4} />
              <TextField label="Açıklama" value={projectDescription} onChangeText={setProjectDescription} multiline maxLength={2000} />
              <TextField label="Öğrenme hedefleri (her satır bir hedef)" value={projectGoals} onChangeText={setProjectGoals} multiline />
              <TextField label="Gereksinimler (her satır bir madde)" value={projectRequirements} onChangeText={setProjectRequirements} multiline />
              <TextField label="Adımlar (Başlık | Açıklama)" value={projectSteps} onChangeText={setProjectSteps} multiline />
              <TextField label="İpuçları (her satır bir ipucu)" value={projectHints} onChangeText={setProjectHints} multiline />
              <TextField label="Beklenen çıktı" value={projectExpected} onChangeText={setProjectExpected} multiline />
              <TextField label="Örnek çözüm kodu" value={projectSolution} onChangeText={setProjectSolution} multiline />
              <TextField label="Tamamlanma kontrol listesi (her satır bir madde)" value={projectChecklist} onChangeText={setProjectChecklist} multiline />
              <TextField label="Başlangıç kodu" value={projectStarter} onChangeText={setProjectStarter} multiline />
              <Switch label="Yayında" value={projectPublished} onValueChange={setProjectPublished} />
              {projectMessage ? <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">{projectMessage}</Text> : null}
              <Button label={editingProjectId ? 'Değişiklikleri Kaydet' : 'Projeyi Kaydet'} variant="primary" size="lg" loading={projectBusy} disabled={projectBusy} onPress={() => void saveProject()} testID="studio-save-project" />
              {editingProjectId ? (
                <Button label="Düzenlemeyi bırak" variant="ghost" size="md" onPress={() => setEditingProjectId(null)} />
              ) : null}
            </View>
          </Card>
          {projects.isLoading ? <Skeleton height={120} /> : projects.error ? (
            <ErrorState message={projects.error.safeMessage} onRetry={() => void projects.refetch()} />
          ) : projects.data && projects.data.length > 0 ? (
            <Card>
              {projects.data.map((project) => (
                <View key={project.id}>
                  <ListRow
                    title={project.title}
                    subtitle={`${project.courseTitle} · ${project.checklist.length} kontrol · ~${project.estimatedMinutes} dk`}
                    trailing={<Badge label={project.published ? 'Yayında' : 'Taslak'} tone={project.published ? 'success' : 'warning'} />}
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
                  />
                  <Button
                    label={project.published ? 'Arşivle' : 'Yayınla'}
                    variant="ghost"
                    size="md"
                    loading={projectBusy}
                    onPress={() => {
                      void (async () => {
                        const result = await repo!.setProjectPublished(project.id, !project.published);
                        if (!result.ok) {
                          setProjectMessage(result.error.safeMessage);
                          return;
                        }
                        await queryClient.invalidateQueries({ queryKey: ['studio', 'projects'] });
                      })();
                    }}
                  />
                </View>
              ))}
            </Card>
          ) : (
            <EmptyState title="Proje yok" description="İlk mini projeyi yukarıdan oluşturun." icon="hammer-outline" />
          )}
        </View>
      ) : null}

      {tab === 'reports' ? (
        reports.isLoading ? <Skeleton height={140} /> : reports.error ? (
          <ErrorState message={reports.error.safeMessage} onRetry={() => void reports.refetch()} />
        ) : reports.data && reports.data.length > 0 ? (
          <Card>
            {reports.data.map((report) => (
              <View key={report.id} style={styles.reportRow}>
                <View style={styles.flex1}>
                  <Text variant="label">{report.category} · {report.status}</Text>
                  <Text variant="caption" tone="secondary">{report.message}</Text>
                  <Text variant="caption" tone="muted">{report.reporterName ?? 'Öğrenci'} · {formatDate(report.createdAt)}</Text>
                </View>
                {report.status === 'open' || report.status === 'reviewing' ? (
                  <View style={styles.reportActions}>
                    <Button label="Çözüldü" variant="secondary" size="md" loading={reportBusyId === report.id} disabled={reportBusyId !== null} onPress={() => void resolveReport(report.id, 'resolved')} />
                    <Button label="Yok say" variant="ghost" size="md" disabled={reportBusyId !== null} onPress={() => void resolveReport(report.id, 'dismissed')} />
                  </View>
                ) : null}
              </View>
            ))}
          </Card>
        ) : (
          <EmptyState title="Bildirim yok" description="Öğrencilerden gelen içerik hataları burada listelenir." icon="flag-outline" />
        )
      ) : null}

      {tab === 'audit' ? (
        audit.isLoading ? <Skeleton height={160} /> : audit.error ? (
          <ErrorState message={audit.error.safeMessage} onRetry={() => void audit.refetch()} />
        ) : audit.data && audit.data.length > 0 ? (
          <Card>
            {audit.data.map((entry) => (
              <ListRow
                key={entry.id}
                title={entry.action}
                subtitle={`${entry.targetType}${entry.targetId ? ` · ${entry.targetId}` : ''} · ${entry.actorName ?? 'Sistem'}`}
                trailing={<Text variant="caption" tone="muted">{formatDate(entry.createdAt)}</Text>}
              />
            ))}
          </Card>
        ) : (
          <EmptyState title="Kayıt yok" description="Denetim kaydı henüz oluşmadı." icon="document-text-outline" />
        )
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  section: { gap: SPACING.md },
  reportRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm, paddingVertical: SPACING.sm },
  reportActions: { gap: SPACING.xs },
  flex1: { flex: 1 },
  form: { gap: SPACING.md },
  announcementTrailing: { alignItems: 'flex-end', gap: SPACING.xs },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  tabGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  tabButton: { flexGrow: 1, flexBasis: '30%' },
});
