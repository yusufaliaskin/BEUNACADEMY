import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import type { LearningNote, LessonId, UserId } from '@/contracts/models';
import type { LearningRepository } from '@/contracts/repositories';
import {
  useDeleteNote,
  useLessonNotes,
  useSaveNote,
} from '@/features/learning/hooks/useLearning';
import {
  createLearningOpId,
  getDefaultLearningRepo,
  isNetworkOrPendingError,
} from '@/features/learning/ui/learningUiHelpers';
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  Dialog,
  Divider,
  EmptyState,
  IconButton,
  OfflineBanner,
  SafeKeyboardContainer,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { TR_STRINGS } from '@/localization';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';

export interface LessonNotesSheetProps {
  visible: boolean;
  lessonId: LessonId;
  learningRepo?: LearningRepository;
  accountIdOverride?: UserId | null;
  isOffline?: boolean;
  onClose: () => void;
}

interface LocalPendingNote {
  readonly id: string;
  readonly body: string;
  readonly updatedAt: string;
}

const noteDraftStore = new Map<string, string>();

/**
 * Lesson notes drawer with Gboard-friendly input, persistent local draft,
 * unsaved back guard dialog, and honest offline queued status badge.
 */
export function LessonNotesSheet({
  visible,
  lessonId,
  learningRepo,
  accountIdOverride,
  isOffline = false,
  onClose,
}: LessonNotesSheetProps) {
  const { session } = useAuthGate();
  const accountId =
    accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);
  const appServices = useOptionalAppServices();
  const resolvedRepo = useMemo(
    () => learningRepo ?? appServices?.learning ?? getDefaultLearningRepo(),
    [learningRepo, appServices],
  );

  const notesQuery = useLessonNotes(resolvedRepo, accountId, lessonId);
  const saveMutation = useSaveNote(resolvedRepo, accountId);
  const deleteMutation = useDeleteNote(resolvedRepo, accountId, lessonId);

  const [editingNote, setEditingNote] = useState<LearningNote | null>(null);
  const draftKey = `${accountId ?? 'anon'}::${lessonId}::${editingNote?.id ?? 'new'}`;

  const [body, setBody] = useState<string>(() => noteDraftStore.get(draftKey) ?? '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [unsavedDialogVisible, setUnsavedDialogVisible] = useState(false);
  const [pendingNotes, setPendingNotes] = useState<readonly LocalPendingNote[]>([]);

  const selectNoteForEdit = useCallback(
    (note: LearningNote | null) => {
      const nextKey = `${accountId ?? 'anon'}::${lessonId}::${note?.id ?? 'new'}`;
      const stored = noteDraftStore.get(nextKey);
      setEditingNote(note);
      setBody(stored !== undefined ? stored : (note?.body ?? ''));
      setErrorMessage(null);
    },
    [accountId, lessonId],
  );

  const initialBody = editingNote ? editingNote.body : '';
  const isDirty = body.trim().length > 0 && body !== initialBody;

  const handleChangeText = useCallback(
    (text: string) => {
      setBody(text);
      setErrorMessage(null);
      if (text.length > 0) {
        noteDraftStore.set(draftKey, text);
      } else {
        noteDraftStore.delete(draftKey);
      }
    },
    [draftKey],
  );

  const handleAttemptClose = useCallback(() => {
    if (isDirty) {
      setUnsavedDialogVisible(true);
      return;
    }
    onClose();
  }, [isDirty, onClose]);

  const handleDiscardAndClose = useCallback(() => {
    noteDraftStore.delete(draftKey);
    setBody(initialBody);
    setEditingNote(null);
    setUnsavedDialogVisible(false);
    onClose();
  }, [draftKey, initialBody, onClose]);

  const handleSave = useCallback(() => {
    const trimmed = body.trim();
    if (!trimmed) {
      setErrorMessage('Not içeriği boş bırakılamaz.');
      return;
    }

    const opId = createLearningOpId('note-save');
    saveMutation.mutate(
      {
        noteId: editingNote?.id,
        lessonId,
        body: trimmed,
        expectedRevision: editingNote?.revision ?? 0,
        operationId: opId,
      },
      {
        onSuccess: () => {
          noteDraftStore.delete(draftKey);
          setEditingNote(null);
          setBody('');
          setErrorMessage(null);
        },
        onError: (err) => {
          if (isNetworkOrPendingError(err) || isOffline) {
            noteDraftStore.delete(draftKey);
            setPendingNotes((prev) => [
              {
                id: editingNote?.id ?? `local-${Date.now()}`,
                body: trimmed,
                updatedAt: new Date().toISOString(),
              },
              ...prev,
            ]);
            setEditingNote(null);
            setBody('');
            setErrorMessage(null);
            return;
          }
          setErrorMessage(err.safeMessage || TR_STRINGS.common.errorFallback);
        },
      },
    );
  }, [body, draftKey, editingNote, isOffline, lessonId, saveMutation]);

  const handleDelete = useCallback(
    (note: LearningNote) => {
      deleteMutation.mutate(
        {
          noteId: note.id,
          expectedRevision: note.revision,
          operationId: createLearningOpId('note-delete'),
        },
        {
          onError: (err) => {
            setErrorMessage(err.safeMessage || TR_STRINGS.common.errorFallback);
          },
        },
      );
    },
    [deleteMutation],
  );

  const notes = notesQuery.data ?? [];

  return (
    <BottomSheet
      visible={visible}
      title="Ders Notları"
      onClose={handleAttemptClose}
      testID="lesson-notes-sheet"
    >
      <SafeKeyboardContainer>
        <View style={styles.container}>
          <OfflineBanner visible={isOffline} />

          <View style={styles.topRow}>
            <Text variant="caption" tone="secondary">
              {editingNote ? 'Not düzenleniyor' : 'Yeni not ekle'}
            </Text>
            <Button
              testID="notes-close-guard-trigger"
              label={TR_STRINGS.common.close}
              variant="ghost"
              size="md"
              onPress={handleAttemptClose}
            />
          </View>

          <TextField
            testID="notes-editor-input"
            label="Notunuz"
            placeholder="Önemli noktaları buraya yazın..."
            value={body}
            onChangeText={handleChangeText}
            multiline
            numberOfLines={4}
            error={errorMessage}
            accessibilityLabel="Ders notu alanı"
          />

          <View style={styles.editorActions}>
            {editingNote ? (
              <Button
                label="Vazgeç"
                variant="secondary"
                size="md"
                onPress={() => {
                  noteDraftStore.delete(draftKey);
                  selectNoteForEdit(null);
                }}
              />
            ) : null}
            <Button
              testID="notes-save-btn"
              label={editingNote ? 'Güncelle' : 'Notu Kaydet'}
              size="md"
              loading={saveMutation.isPending}
              onPress={handleSave}
              style={styles.flex1}
            />
          </View>

          <Divider />

          {pendingNotes.map((pending) => (
            <Card key={pending.id} testID={`pending-note-${pending.id}`} style={styles.noteCard}>
              <Badge
                label={TR_STRINGS.common.storedSyncPending}
                tone="warning"
                icon="time-outline"
              />
              <Text variant="body">{pending.body}</Text>
            </Card>
          ))}

          {notes.length === 0 && pendingNotes.length === 0 ? (
            <EmptyState
              title="Henüz notunuz yok"
              description="Bu ders için aldığınız notlar burada saklanır."
              icon="document-text-outline"
            />
          ) : (
            <FlatList
              data={notes}
              keyExtractor={(item) => item.id}
              style={styles.list}
              contentContainerStyle={styles.listContent}
              renderItem={({ item }) => (
                <Card testID={`saved-note-${item.id}`} style={styles.noteCard}>
                  <Text variant="body">{item.body}</Text>
                  <View style={styles.noteFooter}>
                    <Text variant="caption" tone="muted">
                      Revizyon {item.revision}
                    </Text>
                    <View style={styles.noteIcons}>
                      <IconButton
                        testID={`note-edit-${item.id}`}
                        name="create-outline"
                        accessibilityLabel="Notu düzenle"
                        onPress={() => selectNoteForEdit(item)}
                      />
                      <IconButton
                        testID={`note-delete-${item.id}`}
                        name="trash-outline"
                        accessibilityLabel="Notu sil"
                        onPress={() => handleDelete(item)}
                      />
                    </View>
                  </View>
                </Card>
              )}
            />
          )}
        </View>
      </SafeKeyboardContainer>

      <Dialog
        testID="notes-unsaved-dialog"
        visible={unsavedDialogVisible}
        title="Kaydedilmemiş Değişiklikler"
        message="Notunuzda kaydedilmemiş değişiklikler var. Çıkmak istediğinize emin misiniz?"
        confirmLabel="Kaydetmeden Çık"
        cancelLabel="Düzenlemeye Dön"
        destructive
        onConfirm={handleDiscardAndClose}
        onCancel={() => setUnsavedDialogVisible(false)}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  editorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  flex1: {
    flex: 1,
  },
  list: {
    maxHeight: 260,
  },
  listContent: {
    gap: SPACING.sm,
  },
  noteCard: {
    gap: SPACING.sm,
  },
  noteFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  noteIcons: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
