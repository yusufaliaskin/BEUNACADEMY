import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { Dialog } from '@/design-system/primitives/Dialog';

describe('Dialog primitive (A01-NEW-01)', () => {
  it('blocks duplicate confirm presses and exposes busy/disabled state while confirmLoading is true', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();

    await render(
      <ThemeProvider initialPreference="light" initialReduceMotion>
        <Dialog
          visible
          title="Onayla"
          message="İşlem sürdürülsün mü?"
          confirmLabel="Gönder"
          confirmLoading
          confirmDisabled
          onConfirm={onConfirm}
          onCancel={onCancel}
          testID="test-dialog"
        />
      </ThemeProvider>,
    );

    const confirmBtn = screen.getByTestId('test-dialog-confirm');
    expect(confirmBtn.props.accessibilityState).toEqual({ disabled: true, busy: true });

    await fireEvent.press(confirmBtn);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('renders an accessible alert errorMessage when provided', async () => {
    await render(
      <ThemeProvider initialPreference="light" initialReduceMotion>
        <Dialog
          visible
          title="Onayla"
          message="İşlem sürdürülsün mü?"
          errorMessage="Sunucu hatası oluştu."
          onConfirm={jest.fn()}
          onCancel={jest.fn()}
          testID="test-dialog"
        />
      </ThemeProvider>,
    );

    const errNode = screen.getByText('Sunucu hatası oluştu.');
    expect(errNode.props.accessibilityRole).toBe('alert');
  });
});
