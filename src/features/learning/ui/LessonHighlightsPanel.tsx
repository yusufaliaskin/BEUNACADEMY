import React from 'react';
import { View } from 'react-native';
import type { LessonHighlight } from '@/features/learning/data/lessonHighlightsRepository';
import {
  BottomSheet,
  Button,
  Card,
  Text,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export interface LessonHighlightsPanelProps {
  visible: boolean;
  onClose: () => void;
  highlights: readonly LessonHighlight[];
  onRemoveHighlight: (highlight: LessonHighlight) => void;
}

export function LessonHighlightsPanel({
  visible,
  onClose,
  highlights,
  onRemoveHighlight,
}: LessonHighlightsPanelProps) {
  return (
    <BottomSheet visible={visible} title="Vurgularım" onClose={onClose}>
      <View style={{ gap: SPACING.sm }}>
        <Text variant="caption" tone="secondary">Bir içerik bloğuna uzun basarak vurgu ekleyebilirsiniz.</Text>
        {highlights.length === 0 ? <Text variant="body" tone="secondary">Bu derste vurgu yok.</Text> : highlights.map((highlight) => (
          <Card key={highlight.id}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm }}>
              <Text variant="body" tone="secondary" style={{ flex: 1, minWidth: 0 }}>{highlight.snippet}</Text>
              <Button label="Sil" variant="ghost" size="md" onPress={() => void onRemoveHighlight(highlight)} />
            </View>
          </Card>
        ))}
      </View>
    </BottomSheet>
  );
}
