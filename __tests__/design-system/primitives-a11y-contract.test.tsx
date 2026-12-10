import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { BottomSheet, Button, Dialog, IconButton, PasswordField, SearchField, TextField } from '@/design-system/primitives';

async function renderWithProviders(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, right: 0, bottom: 0, left: 0 },
      }}
    >
      <ThemeProvider initialPreference="light">{ui}</ThemeProvider>
    </SafeAreaProvider>,
  );
}

const minimumTouchTarget = Platform.OS === 'ios' ? 44 : 48;

describe('design system primitive accessibility contracts', () => {
  it('exposes Button semantics and blocks presses while disabled', async () => {
    const onPress = jest.fn();
    const view = await renderWithProviders(
      <>
        <Button label="Devam et" testID="button-labeled" />
        <Button label="Devre dışı" disabled onPress={onPress} testID="button-disabled" />
      </>,
    );

    const button = view.getByTestId('button-labeled');
    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityLabel).toBe('Devam et');

    const disabled = view.getByTestId('button-disabled');
    expect(disabled.props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true }),
    );
    await fireEvent.press(disabled);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('forwards IconButton accessibilityLabel and keeps a minimum touch target', async () => {
    const view = await renderWithProviders(
      <IconButton name="close" accessibilityLabel="Kapat" testID="icon-button" />,
    );
    const button = view.getByTestId('icon-button');
    expect(button.props.accessibilityLabel).toBe('Kapat');
    expect(button.props.accessibilityRole).toBe('button');

    const style = StyleSheet.flatten(button.props.style);
    expect(style.minWidth).toBeGreaterThanOrEqual(minimumTouchTarget);
    expect(style.minHeight).toBeGreaterThanOrEqual(minimumTouchTarget);
  });

  it('labels the TextField input and exposes its error with alert role', async () => {
    const view = await renderWithProviders(
      <TextField label="E-posta" error="Geçerli bir e-posta girin" />,
    );
    expect(view.getByLabelText('E-posta')).toBeTruthy();
    const error = view.getByText('Geçerli bir e-posta girin');
    expect(error.props.accessibilityRole).toBe('alert');
  });

  it('toggles PasswordField secureTextEntry using its password visibility control', async () => {
    const view = await renderWithProviders(<PasswordField label="Parola" />);
    const input = view.getByLabelText('Parola');
    expect(input.props.secureTextEntry).toBe(true);

    await fireEvent.press(view.getByLabelText('Parolayı göster'));
    expect(view.getByLabelText('Parola').props.secureTextEntry).toBe(false);
    expect(view.getByLabelText('Parolayı gizle')).toBeTruthy();
  });

  it('clears SearchField text through its clear control', async () => {
    const onChangeText = jest.fn();
    const onClear = jest.fn();
    const view = await renderWithProviders(
      <SearchField
        value="biyoloji"
        placeholder="Ara"
        onChangeText={onChangeText}
        onClear={onClear}
      />,
    );
    await fireEvent.press(view.getByLabelText('Temizle'));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onChangeText).not.toHaveBeenCalled();
  });

  it('keeps Dialog and BottomSheet accessible and closes the sheet immediately with reduced motion', async () => {
    const onSheetClose = jest.fn();
    await render(
      <SafeAreaProvider initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, right: 0, bottom: 0, left: 0 },
      }}>
        <ThemeProvider initialPreference="light" initialReduceMotion>
          <Dialog visible title="Confirm action" message="Continue?" testID="a11y-dialog"
            onConfirm={jest.fn()} onCancel={jest.fn()} />
          <BottomSheet visible title="Filters" testID="a11y-sheet" onClose={onSheetClose}>
            <Button label="Apply filters" />
          </BottomSheet>
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    for (const id of ['a11y-dialog', 'a11y-sheet']) {
      const modalContent = await screen.findByTestId(id);
      expect(modalContent.props.accessibilityViewIsModal).toBe(true);
      if (id === 'a11y-dialog') expect(modalContent.props.focusable).toBe(false);
      const backdrop = await screen.findByTestId(`${id}-backdrop`);
      expect(backdrop.props.accessible).toBe(false);
      expect(backdrop.props.focusable).toBe(false);
    }
    expect(screen.getByText('Continue?')).toBeTruthy();
    expect(screen.getByText('Apply filters')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Kapat'));
    expect(onSheetClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId('a11y-sheet')).toBeNull());
  });
});
