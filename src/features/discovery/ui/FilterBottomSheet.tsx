import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { CourseDifficulty, CourseSortOption } from '@/contracts/models';
import type { PublicCatalogCategory } from '@/features/courses/data/publicCatalogRepository';
import { BottomSheet, Button, Chip, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { TR_STRINGS } from '@/localization';
import { DIFFICULTY_LABELS } from './catalogUiHelpers';

export interface CatalogFilterState {
  readonly category?: string;
  readonly difficulty?: CourseDifficulty;
  readonly sort: CourseSortOption;
}

export interface FilterBottomSheetProps {
  visible: boolean;
  value: CatalogFilterState;
  categories?: readonly PublicCatalogCategory[];
  onApply: (next: CatalogFilterState) => void;
  onClear: () => void;
  onClose: () => void;
  testID?: string;
  onReturnFocus?: () => boolean;
}

const DIFFICULTY_OPTIONS: readonly CourseDifficulty[] = ['beginner', 'intermediate', 'advanced'];

function FilterSheetContent({
  value,
  categories,
  onApply,
  onClear,
  onClose,
}: Omit<FilterBottomSheetProps, 'visible' | 'testID'>) {
  const [draftCategory, setDraftCategory] = useState<string | undefined>(value.category);
  const [draftDifficulty, setDraftDifficulty] = useState<CourseDifficulty | undefined>(
    value.difficulty,
  );
  const [draftSort] = useState<CourseSortOption>(value.sort);

  const handleApply = () => {
    onApply({ category: draftCategory, difficulty: draftDifficulty, sort: draftSort });
    onClose();
  };

  const handleClear = () => {
    setDraftCategory(undefined);
    setDraftDifficulty(undefined);
    onClear();
    onClose();
  };

  return (
    <>
      {categories && categories.length > 0 ? (
        <View style={styles.section}>
          <Text variant="label" tone="secondary">
            Kategori
          </Text>
          <View style={styles.chipRow}>
            <Chip
              label="Tümü"
              selected={draftCategory === undefined}
              onPress={() => setDraftCategory(undefined)}
              testID="filter-category-all"
            />
            {categories.map((category) => (
              <Chip
                key={category.slug}
                label={category.name}
                selected={draftCategory === category.slug}
                onPress={() => setDraftCategory(category.slug)}
                testID={`filter-category-${category.slug}`}
              />
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.section}>
        <Text variant="label" tone="secondary">
          Zorluk Seviyesi
        </Text>
        <View style={styles.chipRow}>
          <Chip
            label="Tümü"
            selected={draftDifficulty === undefined}
            onPress={() => setDraftDifficulty(undefined)}
            testID="filter-difficulty-all"
          />
          {DIFFICULTY_OPTIONS.map((diff) => (
            <Chip
              key={diff}
              label={DIFFICULTY_LABELS[diff]}
              selected={draftDifficulty === diff}
              onPress={() => setDraftDifficulty(diff)}
              testID={`filter-difficulty-${diff}`}
            />
          ))}
        </View>
      </View>

      <View style={styles.actions}>
        <Button
          label={TR_STRINGS.common.clear}
          variant="secondary"
          size="md"
          onPress={handleClear}
          testID="filter-clear-button"
          style={styles.actionButton}
        />
        <Button
          label="Uygula"
          variant="primary"
          size="md"
          onPress={handleApply}
          testID="filter-apply-button"
          style={styles.actionButton}
        />
      </View>
    </>
  );
}

/**
 * Filter bottom sheet preserving applied state until user taps Uygula or Temizle.
 */
export function FilterBottomSheet({
  visible,
  value,
  categories,
  onApply,
  onClear,
  onClose,
  testID,
  onReturnFocus,
}: FilterBottomSheetProps) {
  return (
    <BottomSheet
      visible={visible}
      title="Filtrele"
      onClose={onClose}
      testID={testID}
      onReturnFocus={onReturnFocus}
    >
      {visible ? (
        <FilterSheetContent
          value={value}
          categories={categories}
          onApply={onApply}
          onClear={onClear}
          onClose={onClose}
        />
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: SPACING.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  actions: {
    flexDirection: 'row',
    gap: SPACING.md,
    marginTop: SPACING.sm,
  },
  actionButton: {
    flex: 1,
  },
});
