import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import {
  ErrorState,
  Header,
  SafeKeyboardContainer,
  Screen,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import {
  StudioHorizontalTabs,
  type StudioHorizontalTabOption,
} from '@/features/studio/ui/StudioPrimitives';
import { StudioManageAnnouncements } from '@/features/studio/ui/StudioManageAnnouncements';
import { StudioManagePaths } from '@/features/studio/ui/StudioManagePaths';
import { StudioManageProjects } from '@/features/studio/ui/StudioManageProjects';
import { StudioManageReports } from '@/features/studio/ui/StudioManageReports';
import { StudioManageAudit } from '@/features/studio/ui/StudioManageAudit';

type ManageTab = 'announcements' | 'paths' | 'projects' | 'reports' | 'audit';

const TABS: readonly StudioHorizontalTabOption<ManageTab>[] = [
  { value: 'announcements', label: 'Duyurular', icon: 'megaphone-outline', testID: 'studio-tab-announcements' },
  { value: 'paths', label: 'Yollar', icon: 'map-outline', testID: 'studio-tab-paths' },
  { value: 'projects', label: 'Projeler', icon: 'hammer-outline', testID: 'studio-tab-projects' },
  { value: 'reports', label: 'Bildirimler', icon: 'flag-outline', testID: 'studio-tab-reports' },
  { value: 'audit', label: 'Denetim', icon: 'document-text-outline', testID: 'studio-tab-audit' },
];

export function StudioManageScreen() {
  const router = useRouter();
  const services = useOptionalAppServices();
  const repo = services?.studio ?? null;
  const [tab, setTab] = useState<ManageTab>('announcements');

  const header = <Header title="Platform Yönetimi" showBack onBack={() => safeBack(router, '/studio')} />;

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

  return (
    <SafeKeyboardContainer>
      <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="studio-manage-screen">
      {header}

      <StudioHorizontalTabs
        options={TABS}
        value={tab}
        onChange={setTab}
        accessibilityLabel="Platform yönetimi sekmeleri"
        testID="studio-manage-tabs"
      />

      {tab === 'announcements' ? <StudioManageAnnouncements repo={repo} /> : null}
      {tab === 'paths' ? <StudioManagePaths repo={repo} /> : null}
      {tab === 'projects' ? <StudioManageProjects repo={repo} /> : null}
      {tab === 'reports' ? <StudioManageReports repo={repo} /> : null}
      {tab === 'audit' ? <StudioManageAudit repo={repo} /> : null}
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
});
