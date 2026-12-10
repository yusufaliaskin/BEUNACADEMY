import React, { useState } from 'react';
import { View } from 'react-native';
import type { ContentReportCategory } from '@/features/learning/domain/studentExtrasTypes';
import { CONTENT_REPORT_CATEGORIES } from '@/features/learning/domain/studentExtrasTypes';
import type { CourseId, LessonId, UserId } from '@/contracts/models';
import type { AppServices } from '@/services/integration';
import {
  BottomSheet,
  Button,
  Chip,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export interface LessonReportPanelProps {
  visible: boolean;
  onClose: () => void;
  accountId: UserId | null;
  courseId: CourseId;
  lessonId: LessonId;
  appServices: AppServices | null | undefined;
}

export function LessonReportPanel({
  visible,
  onClose,
  accountId,
  courseId,
  lessonId,
  appServices,
}: LessonReportPanelProps) {
  const [reportCategory, setReportCategory] = useState<ContentReportCategory>('typo');
  const [reportMessage, setReportMessage] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportStatus, setReportStatus] = useState<string | null>(null);

  const submitReport = async () => {
    const reportRepo = appServices?.contentReports;
    if (!reportRepo || reportBusy) return;
    setReportBusy(true);
    setReportStatus(null);
    try {
      const result = await reportRepo.submit({ category: reportCategory, message: reportMessage, courseId, lessonId });
      if (!result.ok) { setReportStatus(result.error.safeMessage); return; }
      setReportMessage('');
      setReportStatus('Bildiriminiz alındı. Teşekkürler.');
    } finally {
      setReportBusy(false);
    }
  };

  return (
    <BottomSheet visible={visible} title="İçerik Hatası Bildir" onClose={onClose}>
      <View style={{ gap: SPACING.sm }}>
        <Text variant="caption" tone="secondary">Bildiriminiz bu ders ve içerik sürümüyle ilişkilendirilir.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs }}>
          {CONTENT_REPORT_CATEGORIES.map((category) => (
            <Chip
              key={category}
              label={{
                wrong_info: 'Yanlış bilgi', typo: 'Yazım hatası', video: 'Video', code: 'Kod örneği',
                quiz: 'Sınav sorusu', media: 'Görsel/materyal', other: 'Diğer',
              }[category]}
              selected={reportCategory === category}
              onPress={() => setReportCategory(category)}
            />
          ))}
        </View>
        <TextField
          label="Açıklama"
          value={reportMessage}
          onChangeText={setReportMessage}
          multiline
          maxLength={2000}
          placeholder="Hatayı kısaca açıklayın"
        />
        {reportStatus ? <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">{reportStatus}</Text> : null}
        <Button
          label="Bildirimi Gönder"
          variant="primary"
          size="lg"
          fullWidth
          loading={reportBusy}
          disabled={reportBusy || reportMessage.trim().length < 5 || !accountId}
          onPress={() => void submitReport()}
          testID="lesson-report-submit"
        />
      </View>
    </BottomSheet>
  );
}
