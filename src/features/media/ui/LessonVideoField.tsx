import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  isStorageMediaUri,
  pickCourseVideo,
  uploadCourseVideo,
  type PickedVideo,
  type VideoUploadHandle,
} from '@/features/media/services/courseMedia';
import { LessonVideoPlayer } from '@/features/media/ui/LessonVideoPlayer';
import { YouTubePlayer } from '@/features/media/ui/YouTubePlayer';
import { resolveYouTubeVideoId, sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import { Button, Progress, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { getLanguage, localeTag } from '@/localization/languageStore';
import { defaultAccountScopeManager } from '@/services/auth/accountScope';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';

export interface LessonVideoFieldProps {
  readonly courseId: string;
  readonly lessonId: string;
  readonly value: string;
  readonly caption?: string | null;
  readonly onUriChange: (uri: string) => void;
  readonly onNotice?: (message: string | null) => void;
}

export function LessonVideoField(props: LessonVideoFieldProps) {
  return <LessonVideoFieldForLesson key={JSON.stringify([props.courseId, props.lessonId])} {...props} />;
}

function LessonVideoFieldForLesson({
  courseId,
  lessonId,
  value,
  caption,
  onUriChange,
  onNotice,
}: LessonVideoFieldProps) {
  const accountScope = useOptionalAppServices()?.accountScope ?? defaultAccountScopeManager;
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastPicked, setLastPicked] = useState<PickedVideo | null>(null);
  const handleRef = useRef<VideoUploadHandle | null>(null);
  const lifecycleRef = useRef(0);
  const pickingRef = useRef(false);

  useEffect(() => {
    const invalidate = () => {
      lifecycleRef.current += 1;
      pickingRef.current = false;
      handleRef.current?.cancel();
      handleRef.current = null;
    };
    const unsubscribe = accountScope.onTransition(() => {
      invalidate();
      setLastPicked(null);
      setUploading(false);
      setProgress(0);
      setError(null);
    });
    return () => {
      unsubscribe();
      invalidate();
    };
  }, [accountScope, courseId, lessonId]);

  const start = async (video: PickedVideo) => {
    if (handleRef.current) return;
    setError(null);
    setProgress(0);
    setUploading(true);
    onNotice?.(null);
    let handle: VideoUploadHandle;
    handle = uploadCourseVideo({ courseId, lessonId, video, accountScope }, (nextProgress) => {
      if (handleRef.current === handle) setProgress(nextProgress);
    });
    handleRef.current = handle;
    const result = await handle.promise;
    if (handleRef.current !== handle) return;
    handleRef.current = null;
    setUploading(false);
    if (!result.ok) {
      setError(result.error.safeMessage);
      return;
    }
    onUriChange(result.data.storageUri);
    onNotice?.('Video yüklendi. Değişikliği uygulamak için dersi kaydedin.');
  };

  const pickAndUpload = async () => {
    if (pickingRef.current || handleRef.current) return;
    pickingRef.current = true;
    const lifecycle = lifecycleRef.current;
    const picked = await pickCourseVideo();
    if (lifecycleRef.current !== lifecycle) return;
    pickingRef.current = false;
    if (!picked.ok) {
      setError(picked.error.safeMessage);
      return;
    }
    if (!picked.data) return;
    setLastPicked(picked.data);
    await start(picked.data);
  };

  const remove = () => {
    setError(null);
    // This field edits a draft; deleting storage here could break the saved lesson.
    onUriChange('');
    setProgress(0);
    setLastPicked(null);
    onNotice?.('Video taslaktan kaldırıldı. Değişikliği uygulamak için dersi kaydedin.');
  };

  const youtubeId = resolveYouTubeVideoId(value);
  const previewUri = isStorageMediaUri(value) ? value : sanitizeMediaUri(value);

  return (
    <View style={styles.container} testID="lesson-video-field">
      {value ? (
        <Text variant="caption" tone={isStorageMediaUri(value) ? 'success' : 'secondary'} numberOfLines={1}>
          {isStorageMediaUri(value) ? 'Yüklenmiş video' : value}
        </Text>
      ) : (
        <Text variant="caption" tone="muted">Henüz video eklenmedi.</Text>
      )}

      {youtubeId ? (
        <YouTubePlayer videoId={youtubeId} title={caption ?? 'Video önizleme'} testID="lesson-video-preview" />
      ) : previewUri ? (
        <LessonVideoPlayer lessonId={lessonId} uri={previewUri} caption={caption} trackProgress={false} testID="lesson-video-preview" />
      ) : null}

      {uploading || progress > 0 ? (
        <View style={styles.progressRow}>
          <Progress value={progress} label="Video yükleme ilerlemesi" />
          <Text variant="caption" tone="secondary">{progress}%</Text>
        </View>
      ) : null}

      {lastPicked ? (
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {lastPicked.name}{lastPicked.sizeBytes !== null ? ` · ${(lastPicked.sizeBytes / (1024 * 1024)).toLocaleString(localeTag(getLanguage()), { maximumFractionDigits: 1 })} MB` : ''}
        </Text>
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
          <Button label="Kaldır" variant="ghost" size="sm" onPress={remove} testID="lesson-video-remove" />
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
