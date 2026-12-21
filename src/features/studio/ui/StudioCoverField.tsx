import React, { useEffect, useRef, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { isAppError } from '@/contracts/errors';
import { Button, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { useTheme } from '@/providers/ThemeProvider';
import { cleanupAbandonedCourseCover, uploadCourseCover } from '../data/courseCoverService';

export interface StudioCoverFieldProps {
  readonly courseId: string;
  readonly coverKey: string | null;
  readonly savedCoverKey?: string | null;
  readonly disabled?: boolean;
  readonly onUploaded: (coverKey: string, publicUrl: string) => void;
}

/** Course cover picker shared by Studio course editing surfaces. */
export function StudioCoverField({ courseId, coverKey, savedCoverKey, disabled = false, onUploaded }: StudioCoverFieldProps) {
  const { colors } = useTheme();
  const [preview, setPreview] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pendingCoverKeyRef = useRef<string | null>(null);
  const savedCoverKeyRef = useRef<string | null | undefined>(savedCoverKey);

  useEffect(() => {
    savedCoverKeyRef.current = savedCoverKey;
    if (savedCoverKey && pendingCoverKeyRef.current === savedCoverKey) {
      pendingCoverKeyRef.current = null;
    }
  }, [savedCoverKey]);

  useEffect(() => {
    return () => {
      const pendingKey = pendingCoverKeyRef.current;
      if (pendingKey && pendingKey !== savedCoverKeyRef.current) {
        void cleanupAbandonedCourseCover(pendingKey);
      }
    };
  }, []);

  const pickCover = async () => {
    if (pending || disabled) return;
    setError(null);
    setPending(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          setError('Kapak seçmek için galeri erişim izni gerekiyor.');
          return;
        }
      }
      const selection = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.85,
      });
      if (selection.canceled || !selection.assets[0]) return;
      const asset = selection.assets[0];
      setPreview(asset.uri);
      const uploaded = await uploadCourseCover({
        courseId, uri: asset.uri, mimeType: asset.mimeType, byteSize: asset.fileSize, signal: controller.signal,
      });
      const previousPending = pendingCoverKeyRef.current;
      if (previousPending && previousPending !== uploaded.coverKey) {
        void cleanupAbandonedCourseCover(previousPending);
      }
      pendingCoverKeyRef.current = uploaded.coverKey;
      setResolvedUrl(uploaded.publicUrl);
      onUploaded(uploaded.coverKey, uploaded.publicUrl);
    } catch (cause) {
      setError(isAppError(cause) ? cause.safeMessage : cause instanceof Error ? cause.message : 'Kapak yüklenemedi.');
    } finally {
      abortControllerRef.current = null;
      setPending(false);
      setPreview(null);
    }
  };

  const imageUrl = preview ?? resolvedUrl ?? (coverKey ? getCourseCoverUrl(coverKey) : null);
  const showImage = Boolean(imageUrl && failedImageUrl !== imageUrl);
  return (
    <View style={styles.root}>
      <Text variant="cardTitle">Kurs kapağı</Text>
      <Text variant="caption" tone="secondary">16:9 · JPEG, PNG veya WebP · En fazla 5 MB</Text>
      <View style={[styles.preview, { backgroundColor: colors.surfaceElevated, borderColor: colors.border.subtle }]}>
        {showImage && imageUrl ? (
          <Image
            accessibilityLabel="Kurs kapak önizlemesi"
            source={{ uri: imageUrl }}
            style={styles.image}
            resizeMode="cover"
            onError={() => setFailedImageUrl(imageUrl)}
          />
        ) : (
          <Text variant="body" tone="secondary">Henüz kapak seçilmedi</Text>
        )}
      </View>
      {coverKey !== (savedCoverKey ?? null) && coverKey ? (
        <Text variant="bodySmall" tone="secondary" accessibilityLiveRegion="polite">Yeni kapak kurs bilgileri kaydedildiğinde uygulanır.</Text>
      ) : null}
      <Button label={coverKey ? 'Kapağı değiştir' : 'Kapak seç'} leadingIcon="image" onPress={() => void pickCover()} disabled={disabled || pending} loading={pending} testID="studio-course-cover-pick" />
      {pending ? (
        <Button label="İptal Et" variant="ghost" size="sm" onPress={() => abortControllerRef.current?.abort()} testID="studio-course-cover-cancel" />
      ) : null}
      {error ? <Text variant="caption" tone="danger" accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}

function getCourseCoverUrl(coverKey: string): string | null {
  if (!/^[A-Za-z0-9_./-]+$/.test(coverKey) || coverKey.includes('..')) return null;
  // This matches the existing public course-covers URL convention used by catalog cards.
  const base = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  return base ? `${base}/storage/v1/object/public/course-covers/${coverKey}` : null;
}

const styles = StyleSheet.create({
  root: { gap: SPACING.sm },
  preview: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: { width: '100%', height: '100%' },
});
