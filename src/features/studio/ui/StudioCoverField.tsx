import React, { useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Button, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { useTheme } from '@/providers/ThemeProvider';
import { uploadCourseCover } from '../data/courseCoverService';

export interface StudioCoverFieldProps {
  readonly courseId: string;
  readonly coverKey: string | null;
  readonly disabled?: boolean;
  readonly onUploaded: (coverKey: string, publicUrl: string) => void;
}

/** Course cover picker shared by Studio course editing surfaces. */
export function StudioCoverField({ courseId, coverKey, disabled = false, onUploaded }: StudioCoverFieldProps) {
  const { colors } = useTheme();
  const [preview, setPreview] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);

  const pickCover = async () => {
    if (pending || disabled) return;
    setError(null);
    setPending(true);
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
        courseId, uri: asset.uri, mimeType: asset.mimeType, byteSize: asset.fileSize,
      });
      setResolvedUrl(uploaded.publicUrl);
      onUploaded(uploaded.coverKey, uploaded.publicUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Kapak yüklenemedi.');
    } finally {
      setPending(false);
      setPreview(null);
    }
  };

  const imageUrl = preview ?? resolvedUrl ?? (coverKey ? getCourseCoverUrl(coverKey) : null);
  return (
    <View style={styles.root}>
      <Text variant="cardTitle">Kurs kapağı</Text>
      <Text variant="caption" tone="secondary">16:9 · JPEG, PNG veya WebP · En fazla 5 MB</Text>
      <View style={[styles.preview, { backgroundColor: colors.surfaceElevated, borderColor: colors.border.subtle }]}>
        {imageUrl ? <Image accessibilityLabel="Kurs kapak önizlemesi" source={{ uri: imageUrl }} style={styles.image} resizeMode="cover" /> : (
          <Text variant="body" tone="secondary">Henüz kapak seçilmedi</Text>
        )}
      </View>
      <Button label={coverKey ? 'Kapağı değiştir' : 'Kapak seç'} leadingIcon="image" onPress={() => void pickCover()} disabled={disabled || pending} loading={pending} testID="studio-course-cover-pick" />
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
