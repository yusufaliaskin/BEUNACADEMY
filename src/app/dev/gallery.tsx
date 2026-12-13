import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { TR_STRINGS } from '@/localization';
import { useTheme } from '@/providers/ThemeProvider';
import { SPACING } from '@/design-system/tokens';
import {
  Avatar,
  Badge,
  BrandLogo,
  Button,
  Card,
  Checkbox,
  Chip,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  OfflineBanner,
  PasswordField,
  Progress,
  Radio,
  Screen,
  SearchField,
  Segment,
  Skeleton,
  Switch,
  Text,
  TextField,
} from '@/design-system/primitives';
import {
  CategoryCard,
  ContinueCard,
  CourseCard,
  LessonRow,
  MediaPlaceholder,
  ModuleHeader,
  QuizOption,
} from '@/design-system/learning';

export default function DevGalleryScreen() {
  const router = useRouter();
  const { themePreference, highContrast, setThemePreference, setHighContrast } = useTheme();
  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState<'active' | 'done'>('active');
  const [checked, setChecked] = useState(true);
  const [expanded, setExpanded] = useState(true);

  if (!__DEV__) {
    return (
      <Screen contentStyle={styles.blocked}>
        <EmptyState title={TR_STRINGS.shell.notFoundTitle} />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Header
        title={TR_STRINGS.shell.devGalleryTitle}
        showBack
        onBack={() => safeBack(router, '/')}
      />

      <Card style={styles.section}>
        <Text variant="sectionTitle">Marka & Tema</Text>
        <View style={styles.row}>
          <BrandLogo variant="crest" size={48} />
          <BrandLogo variant="wordmark" size={36} />
        </View>
        <Segment
          options={[
            { value: 'light', label: 'Açık' },
            { value: 'dark', label: 'Koyu' },
            { value: 'system', label: 'Sistem' },
          ]}
          value={themePreference}
          onChange={setThemePreference}
        />
        <Switch label="Yüksek Kontrast" value={highContrast} onValueChange={setHighContrast} />
      </Card>

      <Card style={styles.section}>
        <Text variant="sectionTitle">Form & Seçim Kontrolleri</Text>
        <SearchField value={search} onChangeText={setSearch} onClear={() => setSearch('')} />
        <TextField label="E-posta" value="ogrenci@beun.edu.tr" editable />
        <PasswordField label="Parola" value="123456" />
        <Checkbox label="Onaylıyorum" checked={checked} onChange={setChecked} />
        <Radio label="Tekli Seçenek" selected={checked} onSelect={() => setChecked(true)} />
        <View style={styles.row}>
          <Chip label="Tümü" selected />
          <Chip label="Mühendislik" />
        </View>
        <Segment
          options={[
            { value: 'active', label: 'Devam Eden' },
            { value: 'done', label: 'Tamamlanan' },
          ]}
          value={segment}
          onChange={setSegment}
        />
        <Button label={TR_STRINGS.common.continue} />
      </Card>

      <Card style={styles.section}>
        <Text variant="sectionTitle">Öğrenme Bileşenleri</Text>
        <ContinueCard
          courseTitle="Veri Yapıları ve Algoritmalar"
          lessonTitle="Ağaçlar ve İkili Arama"
          categoryName="Bilgisayar Mühendisliği"
          progressPercent={65}
          onContinue={() => {}}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          <CourseCard
            variant="rail"
            title="Algoritma Analizi"
            categoryName="Mühendislik"
            lessonCount={10}
            estimatedMinutes={120}
            bookmarked={false}
            onPress={() => {}}
            onBookmarkPress={() => {}}
          />
          <CourseCard
            variant="rail"
            title="Lineer Cebir"
            categoryName="Matematik"
            lessonCount={8}
            estimatedMinutes={90}
            bookmarked
            onPress={() => {}}
            onBookmarkPress={() => {}}
          />
        </ScrollView>
        <CategoryCard title="Mühendislik" courseCount={12} onPress={() => {}} />
        <ModuleHeader
          index={1}
          title="Temel Veri Yapıları"
          lessonCount={4}
          expanded={expanded}
          onToggle={() => setExpanded((prev) => !prev)}
        />
        <LessonRow index={1} title="Diziler ve Bağlı Listeler" status="completed" onPress={() => {}} />
        <LessonRow index={2} title="Yığın ve Kuyruk" status="active" onPress={() => {}} />
        <QuizOption label="O(log n)" mode="single" selected state="correct" onPress={() => {}} />
        <MediaPlaceholder label="Ders Medyası" />
      </Card>

      <Card style={styles.section}>
        <Text variant="sectionTitle">Durum & Geri Bildirim</Text>
        <View style={styles.row}>
          <Avatar name="Zeynep Kaya" />
          <Badge label="Doğrulandı" tone="success" />
          <Badge label={TR_STRINGS.common.syncPending} tone="warning" />
        </View>
        <Progress value={80} label="İlerleme" />
        <Divider />
        <Skeleton height={24} />
        <OfflineBanner visible />
        <ErrorState message="Örnek hata durumu" onRetry={() => {}} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  blocked: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    gap: SPACING.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    flexWrap: 'wrap',
  },
});
