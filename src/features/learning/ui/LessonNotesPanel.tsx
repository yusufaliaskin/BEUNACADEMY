import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { AccountScopeManager } from '@/services/auth/accountScope';
import { deleteLessonNote, getLessonNote, saveLessonNote, type LessonNote } from '@/features/learning/data/learningNotesRepository';
import type { CourseId, LessonId, UserId } from '@/contracts/models';
import {
  BottomSheet,
  Button,
  Dialog,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export interface LessonNotesPanelProps {
  visible: boolean;
  onClose: () => void;
  accountId: UserId | null;
  lessonId: LessonId;
  courseId: CourseId;
  accountScope: AccountScopeManager | undefined;
  onStatusMessage: (message: string) => void;
}

export function LessonNotesPanel({
  visible,
  onClose,
  accountId,
  lessonId,
  courseId,
  accountScope,
  onStatusMessage,
}: LessonNotesPanelProps) {
  const [deleteNoteOpen, setDeleteNoteOpen] = useState(false);
  const [note, setNote] = useState<LessonNote | null>(null);
  const [noteBody, setNoteBody] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteStatus, setNoteStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!accountId || !lessonId) return;
    let active = true;
    void getLessonNote(accountId, lessonId, accountScope)
      .then((existing) => {
        if (!active) return;
        setNote(existing);
        setNoteBody(existing?.body ?? '');
      })
      .catch(() => {
        if (active && visible) setNoteStatus('Not yüklenemedi.');
      });
    return () => { active = false; };
  }, [visible, accountId, lessonId, accountScope]);

  const saveNote = async () => {
    if (!accountId || !noteBody.trim()) return;
    setNoteBusy(true);
    setNoteStatus(null);
    try {
      const saved = await saveLessonNote({
        userId: accountId,
        courseId,
        lessonId,
        body: noteBody.trim(),
        existing: note,
      }, accountScope);
      setNote(saved);
      setNoteStatus('Not kaydedildi.');
    } catch {
      setNoteStatus('Not kaydedilemedi.');
    } finally {
      setNoteBusy(false);
    }
  };

  const removeNote = async () => {
    if (!accountId || !note) return;
    setNoteBusy(true);
    try {
      await deleteLessonNote(accountId, note.id, accountScope);
      setNote(null);
      setNoteBody('');
      onStatusMessage('Not silindi.');
      onClose();
    } catch {
      setNoteStatus('Not silinemedi.');
    } finally {
      setNoteBusy(false);
    }
  };

  return (
    <>
      <BottomSheet visible={visible} title="Ders Notlarım" onClose={onClose}>
        <View style={{ gap: SPACING.sm }}>
          <Text variant="bodySmall" tone="secondary">Bu not yalnızca size görünür ve dersle ilişkilendirilir.</Text>
          <TextField
            label="Not"
            value={noteBody}
            onChangeText={setNoteBody}
            multiline
            numberOfLines={6}
            maxLength={4000}
            placeholder="Bu dersle ilgili notunuzu yazın…"
          />
          {noteStatus ? <Text variant="bodySmall" accessibilityLiveRegion="polite" tone={noteStatus.includes('kaydedildi') || noteStatus.includes('silindi') ? 'success' : 'danger'}>{noteStatus}</Text> : null}
          <Button label="Notu Kaydet" variant="primary" size="lg" fullWidth loading={noteBusy} disabled={noteBusy || !noteBody.trim()} onPress={() => void saveNote()} />
          {note ? <Button label="Notu Sil" variant="ghost" size="md" fullWidth loading={noteBusy} onPress={() => setDeleteNoteOpen(true)} /> : null}
        </View>
      </BottomSheet>

      <Dialog
        visible={deleteNoteOpen}
        title="Notu sil"
        message="Bu ders notu kalıcı olarak silinecek. Emin misiniz?"
        confirmLabel="Notu Sil"
        cancelLabel="Vazgeç"
        onConfirm={() => { setDeleteNoteOpen(false); void removeNote(); }}
        onCancel={() => setDeleteNoteOpen(false)}
      />
    </>
  );
}
