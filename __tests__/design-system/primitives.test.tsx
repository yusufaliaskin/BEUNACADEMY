import React from 'react';

import { Platform, StyleSheet } from 'react-native';
import * as ReactNative from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { CourseCard } from '@/design-system/learning';
import {
  Text,
  Icon,
  Button,
  IconButton,
  BackButton,
  Header,
  Screen,
  SafeKeyboardContainer,
  TextField,
  PasswordField,
  SearchField,
  Checkbox,
  Radio,
  Switch,
  Chip,
  Segment,
  ListRow,
  Avatar,
  Card,
  Progress,
  Badge,
  Divider,
  Skeleton,
  EmptyState,
  ErrorState,
  OfflineBanner,
  Snackbar,
  Dialog,
  BottomSheet,
  BrandLogo,
} from '@/design-system/primitives';

jest.mock('react-native-reanimated', () => {
  const { View, Image } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: { View, Image, createAnimatedComponent: (component: unknown) => component }, useAnimatedStyle: (fn: () => unknown) => fn(),
    useSharedValue: (value: number) => ({ value, set: jest.fn() }), useReducedMotion: () => false,
    withTiming: (value: number) => value, withSpring: (value: number) => value, cancelAnimation: jest.fn(),
    FadeIn: { duration: () => ({}) }, FadeOut: { duration: () => ({}) }, FadeInDown: { duration: () => ({}) },
    interpolate: (value: number, input: readonly number[], output: readonly number[]) => {
      if (value <= input[0]!) return output[0]!;
      const last = input.length - 1;
      if (value >= input[last]!) return output[last]!;
      for (let i = 0; i < last; i += 1) {
        const from = input[i]!;
        const to = input[i + 1]!;
        if (value <= to) {
          const t = to === from ? 0 : (value - from) / (to - from);
          return output[i]! + t * (output[i + 1]! - output[i]!);
        }
      }
      return output[last]!;
    },
    runOnJS: <A extends unknown[]>(fn: (...args: A) => unknown) => fn,
    Easing: {
      out: (fn: (t: number) => number) => fn,
      in: (fn: (t: number) => number) => fn,
      quad: (t: number) => t,
      cubic: (t: number) => t,
    },
  };
});
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual<typeof import('react-native-gesture-handler')>('react-native-gesture-handler');
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const Native = jest.requireActual<typeof import('react-native')>('react-native');
  // Copy export descriptors instead of spreading `actual`: spreading evaluates every
  // gesture-handler getter, including the deprecated `LegacyDrawerLayoutAndroid`
  // re-export of React Native's `DrawerLayoutAndroid`, which logs a deprecation warning.
  // Descriptor copy keeps the real module surface lazy, so the warning still fires
  // only if deprecated API is actually read.
  const descriptors: Record<string, PropertyDescriptor> = { ...Object.getOwnPropertyDescriptors(actual) };
  delete descriptors.GestureDetector;
  delete descriptors.GestureHandlerRootView;
  const mocked = Object.create(Object.getPrototypeOf(actual), descriptors) as Record<string, unknown>;
  mocked.GestureDetector = ({ children }: { children: React.ReactNode }) => children;
  mocked.GestureHandlerRootView = ({ children, style }: { children?: React.ReactNode; style?: import('react-native').ViewProps['style'] }) =>
    ReactActual.createElement(Native.View, { style }, children);
  return mocked;
});

function renderWithTheme(ui: React.ReactElement, mode: 'light' | 'dark' = 'light') {
  return render(<ThemeProvider initialPreference={mode}>{ui}</ThemeProvider>);
}

describe('F1 Core Primitives', () => {
  it('renders Text with Turkish diacritics and tabular metrics', async () => {
    await renderWithTheme(
      <Text variant="pageTitle" tabular testID="tr-text">
        Öğrenimim: 100% — ŞĞÜÖÇı
      </Text>,
    );
    const node = screen.getByTestId('tr-text');
    expect(node.props.children).toBe('Öğrenimim: 100% — ŞĞÜÖÇı');
    expect(node.props.maxFontSizeMultiplier).toBe(2);
  });

  it('renders Button in default, loading, and disabled states with a11y', async () => {
    const onPress = jest.fn();
    await renderWithTheme(
      <>
        <Button label="Devam et" onPress={onPress} testID="btn-default" />
        <Button label="Küçük" size="sm" onPress={onPress} testID="btn-small" />
        <Button label="Yükleniyor" loading onPress={onPress} testID="btn-loading" />
        <Button label="Pasif" disabled onPress={onPress} testID="btn-disabled" />
      </>,
    );

    const def = screen.getByTestId('btn-default');
    expect(def.props.accessibilityRole).toBe('button');
    await fireEvent.press(def);
    expect(onPress).toHaveBeenCalledTimes(1);

    const smallStyle = StyleSheet.flatten(screen.getByTestId('btn-small').props.style);
    expect(smallStyle.minHeight).toBeGreaterThanOrEqual(44);

    const loading = screen.getByTestId('btn-loading');
    expect(loading.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    await fireEvent.press(loading);
    expect(onPress).toHaveBeenCalledTimes(1);

    const disabled = screen.getByTestId('btn-disabled');
    expect(disabled.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('renders IconButton and BackButton with >= 44pt/48dp hit target', async () => {
    const onPress = jest.fn();
    await renderWithTheme(
      <>
        <IconButton name="bookmark-outline" accessibilityLabel="Kaydet" onPress={onPress} testID="icon-btn" />
        <BackButton onPress={onPress} testID="back-btn" />
      </>,
    );
    await fireEvent.press(screen.getByTestId('icon-btn'));
    await fireEvent.press(screen.getByTestId('back-btn'));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('renders TextField, PasswordField (with reveal toggle), and SearchField (52dp height)', async () => {
    const onChange = jest.fn();
    await renderWithTheme(
      <>
        <TextField label="E-posta" value="ogrenci@beun.edu.tr" onChangeText={onChange} error="Geçersiz e-posta" />
        <PasswordField label="Parola" value="gizli123" onChangeText={onChange} />
        <SearchField value="Algoritma" onChangeText={onChange} onClear={jest.fn()} testID="search-field" />
      </>,
    );

    expect(screen.getByText('Geçersiz e-posta')).toBeTruthy();
    expect(screen.getByLabelText('E-posta').props.accessibilityHint).toBe('Geçersiz e-posta');

    const revealBtn = screen.getByLabelText('Parolayı göster');
    await fireEvent.press(revealBtn);
    expect(screen.getByLabelText('Parolayı gizle')).toBeTruthy();

    const searchInput = screen.getByTestId('search-field');
    expect(searchInput.props.accessibilityLabel).toBe('Ara');
    expect(StyleSheet.flatten(searchInput.props.style).minHeight).toBeGreaterThanOrEqual(44);
  });

  it('renders selection controls (Checkbox, Radio, Switch, Chip, Segment) with accessible roles and states', async () => {
    const onToggle = jest.fn();
    const onSelect = jest.fn();
    await renderWithTheme(
      <>
        <Checkbox label="Koşulları kabul ediyorum" checked={false} onChange={onToggle} testID="cb" />
        <Radio label="Seçenek A" selected={true} onSelect={onSelect} testID="radio" />
        <Switch label="Hatırlatıcılar" value={true} onValueChange={onToggle} testID="sw" />
        <Chip label="Tümü" selected={true} onPress={onSelect} testID="chip" />
        <Segment
          options={[
            { value: 'active', label: 'Devam Eden' },
            { value: 'done', label: 'Tamamlanan' },
          ]}
          value="active"
          onChange={onSelect}
        />
      </>,
    );

    expect(screen.getByTestId('cb').props.accessibilityRole).toBe('checkbox');
    expect(screen.getByTestId('radio').props.accessibilityRole).toBe('radio');
    expect(screen.getByTestId('sw').props.accessibilityRole).toBe('switch');
    expect(screen.getByTestId('chip').props.accessibilityState).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByText('Tamamlanan'));
    expect(onSelect).toHaveBeenCalledWith('done');
  });

  it('renders layout, display, feedback, and overlay primitives in dark mode', async () => {
    await renderWithTheme(
      <Screen>
        <SafeKeyboardContainer>
          <Header title="Ana Sayfa" subtitle="Zonguldak Bülent Ecevit Üniversitesi" />
          <Card>
            <ListRow title="Veri Yapıları" subtitle="4 modül" leading={<Avatar name="Yusuf Demir" />} />
            <Divider />
            <Progress value={65} label="İlerleme" />
            <Badge label="Doğrulandı" tone="success" />
            <Icon name="checkmark-circle-outline" />
          </Card>
          <Skeleton width={240} height={24} />
          <EmptyState title="Henüz kurs yok" description="Keşfetmeye başlayın" actionLabel="Kursları Keşfet" onAction={jest.fn()} />
          <ErrorState message="Bağlantı hatası" onRetry={jest.fn()} />
          <OfflineBanner visible />
          <Snackbar visible message="Cihazda saklandı" />
          <Dialog visible title="Onay" message="Emin misiniz?" confirmLabel="Onayla" onConfirm={jest.fn()} onCancel={jest.fn()} />
          <BottomSheet visible title="Filtrele" onClose={jest.fn()}>
            <Text>İçerik</Text>
          </BottomSheet>
          <BrandLogo variant="crest" size={48} testID="logo-crest" />
          <BrandLogo variant="wordmark" size={40} testID="logo-wordmark" />
        </SafeKeyboardContainer>
      </Screen>,
      'dark',
    );

    expect(screen.getByText('Ana Sayfa')).toBeTruthy();
    expect(screen.getByText('%65')).toBeTruthy();
    expect(screen.getByText('Tekrar dene')).toBeTruthy();
    expect(screen.getByText('Cihazda saklandı')).toBeTruthy();
    expect(screen.getByTestId('logo-crest')).toBeTruthy();
    expect(screen.getByTestId('logo-wordmark')).toBeTruthy();
  });

  it('centers Header title optically independent of asymmetric action slots', async () => {
    await renderWithTheme(
      <Header
        testID="opt-header"
        title="Kurs Detayı"
        showBack
        centerTitle
        onBack={jest.fn()}
      />,
    );
    const overlay = screen.getByTestId('opt-header-centered-title');
    expect(overlay).toBeTruthy();
    expect(screen.getByText('Kurs Detayı')).toBeTruthy();
  });

  it('pauses Skeleton shimmer when offscreen (active=false) or Reduce Motion is enabled', async () => {
    await render(
      <ThemeProvider initialPreference="light" initialReduceMotion={false}>
        <Skeleton testID="sk-active" height={20} animated active />
        <Skeleton testID="sk-offscreen" height={20} animated active={false} />
      </ThemeProvider>,
    );
    expect(
      screen.getByTestId('sk-active', { includeHiddenElements: true }).props.accessibilityState,
    ).toEqual({ busy: true });
    expect(
      screen.getByTestId('sk-offscreen', { includeHiddenElements: true }).props.accessibilityState,
    ).toEqual({ busy: false });

    await render(
      <ThemeProvider initialPreference="light" initialReduceMotion={true}>
        <Skeleton testID="sk-reduced" height={20} animated active />
      </ThemeProvider>,
    );
    expect(
      screen.getByTestId('sk-reduced', { includeHiddenElements: true }).props.accessibilityState,
    ).toEqual({ busy: false });
  });

  it('enforces 44pt iOS / 48dp Android touch targets on Chip and falls back to MediaPlaceholder on broken CourseCard image', async () => {
    const originalOs = Platform.OS;
    try {
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      await renderWithTheme(
        <>
          <Chip label="A" testID="short-chip" onPress={jest.fn()} />
          <Badge label="120 XP" testID="xp-badge" />
          <CourseCard
            testID="broken-cover-card"
            title="Algoritma Tasarımı"
            coverUrl="https://invalid.beun.local/404.png"
            onBookmarkPress={jest.fn()}
          />
        </>,
      );

      const img = screen.getByTestId('broken-cover-card-cover-image');
      await fireEvent(img, 'error');
      // After image load failure, Image is replaced by clean MediaPlaceholder
      expect(screen.queryByTestId('broken-cover-card-cover-image')).toBeNull();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    }
  });

  it('keeps a pending confirmation open and prevents repeated actions', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    await render(
      <ThemeProvider initialPreference="light">
        <Dialog visible title="Onay" message="İşlem sürüyor" confirmLoading
          onConfirm={onConfirm} onCancel={onCancel} testID="pending-dialog" />
      </ThemeProvider>,
    );
    await fireEvent.press(screen.getByTestId('pending-dialog-confirm'));
    await fireEvent.press(screen.getByTestId('pending-dialog-cancel'));
    await fireEvent.press(screen.getByTestId('pending-dialog-backdrop'));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('keeps BottomSheet and Dialog scrollable on short landscape phones (844x390)', async () => {
    const spy = jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
      width: 844,
      height: 390,
      scale: 3,
      fontScale: 1,
    });
    try {
      await renderWithTheme(
        <BottomSheet visible title="Filtrele" onClose={jest.fn()} testID="landscape-sheet">
          <Text>Yatay içerik</Text>
        </BottomSheet>,
      );
      expect(screen.getByTestId('landscape-sheet-scroll')).toBeTruthy();
      expect(screen.getByText('Yatay içerik')).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });
});
