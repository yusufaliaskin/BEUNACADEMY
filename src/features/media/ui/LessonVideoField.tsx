import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  deleteCourseVideo,
  isStorageMediaUri,
  pickCourseVideo,
  resolveStorageMediaUri,
  uploadCourseVideo,
  type PickedVideo,
  type VideoUploadHandle,
} from '@/features/media/services/courseMedia';
import { LessonVideoPlayer } from '@/features/media/ui/LessonVideoPlayer';
import { Button, Progress, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export interface LessonVideoFieldProps {
  readonly courseId: string;
  readonly lessonId: string;
  readonly value: string;
  readonly caption?: string | null;
  readonly onUriChange: (uri: string) => void;
  readonly onNotice?: (message: string | null) => void;
}

export function LessonVideoField({
  courseId,
  lessonId,
  value,
  caption,
  onUriChange,
  onNotice,
}: LessonVideoFieldProps) {
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ uri: string; url: string } | null>(null);
  const [lastPicked, setLastPicked] = useState<PickedVideo | null>(null);
  const handleRef = useRef<VideoUploadHandle | null>(null);

  useEffect(() => {
    let active = true;
    if (!isStorageMediaUri(value)) return () => { active = false; };
    void resolveStorageMediaUri(value).then((result) => {
      if (active && result.ok && result.data) setPreview({ uri: value, url: result.data });
    });
    return () => {
      active = false;
    };
  }, [value]);

  const start = async (video: PickedVideo) => {
    setError(null);
    setProgress(0);
    setUploading(true);
    onNotice?.(null);
    const handle = uploadCourseVideo({ courseId, lessonId, video }, setProgress);
    handleRef.current = handle;
    const result = await handle.promise;
    if (handleRef.current === handle) handleRef.current = null;
    setUploading(false);
    if (!result.ok) {
      setError(result.error.safeMessage);
      return;
    }
    onUriChange(result.data.storageUri);
    onNotice?.('Video yüklendi. Kaydet düğmesiyle dersi yayınla.');
  };

  const pickAndUpload = async () => {
    const picked = await pickCourseVideo();
    if (!picked.ok) {
      setError(picked.error.safeMessage);
      return;
    }
    if (!picked.data) return;
    setLastPicked(picked.data);
    await start(picked.data);
  };

  const remove = async () => {
    setError(null);
    if (isStorageMediaUri(value)) {
      const result = await deleteCourseVideo(value);
      if (!result.ok) {
        setError(result.error.safeMessage);
        return;
      }
    }
    onUriChange('');
    setPreview(null);
    onNotice?.('Video kaldırıldı.');
  };

  return (
    <View style={styles.container} testID="lesson-video-field">
      {value ? (
        <Text variant="caption" tone={isStorageMediaUri(value) ? 'success' : 'secondary'} numberOfLines={1}>
          {isStorageMediaUri(value) ? 'Yüklenmiş video' : value}
        </Text>
      ) : (
        <Text variant="caption" tone="muted">Henüz video eklenmedi.</Text>
      )}

      {preview && preview.uri === value ? (
        <LessonVideoPlayer lessonId={lessonId} uri={preview.url} caption={caption} testID="lesson-video-preview" />
      ) : null}

      {uploading || progress > 0 ? (
        <View style={styles.progressRow}>
          <Progress value={progress} label="Video yükleme ilerlemesi" />
          <Text variant="caption" tone="secondary">{progress}%</Text>
        </View>
      ) : null}

      {error ? <Text variant="caption" tone="danger">{error}</Text> : null}

      <View style={styles.actions}>
        <Button
          label={uploading ? 'Yükleniyor…' : value ? 'Videoyu Değiştir' : 'Video Yükle'}
          variant="secondary"
          size="sm"
          disabled={uploading}
          onPress={() => void pickAndUpload()}
          testID="lesson-video-upload"
        />
        {uploading ? (
          <Button
            label="İptal"
            variant="ghost"
            size="sm"
            onPress={() => {
              handleRef.current?.cancel();
              handleRef.current = null;
              setUploading(false);
              setProgress(0);
              setError('Yükleme iptal edildi.');
            }}
          />
        ) : null}
        {!uploading && lastPicked && error ? (
          <Button label="Tekrar dene" variant="ghost" size="sm" onPress={() => void start(lastPicked)} />
        ) : null}
        {value && !uploading ? (
          <Button label="Kaldır" variant="ghost" size="sm" onPress={() => void remove()} testID="lesson-video-remove" />
        ) : null}
      </View>
      <Text variant="caption" tone="muted">
        MP4, WebM veya MOV · en fazla 50 MB · yükleme sonrası dersi kaydedin.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.sm },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
