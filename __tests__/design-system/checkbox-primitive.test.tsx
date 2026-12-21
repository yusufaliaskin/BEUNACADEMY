import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { Checkbox } from '@/design-system/primitives';
import { DARK_COLORS, LIGHT_COLORS } from '@/design-system/tokens';

function flattenStyle(node: { props: { style?: unknown } }): Record<string, unknown> {
  return StyleSheet.flatten(node.props.style as never) as unknown as Record<string, unknown>;
}

function renderCheckbox(props: Partial<React.ComponentProps<typeof Checkbox>> = {}) {
  return render(
    <ThemeProvider initialPreference="light">
      <Checkbox
        label="Kullanım koşullarını kabul ediyorum"
        checked={false}
        onChange={jest.fn()}
        testID="consent-checkbox"
        {...props}
      />
    </ThemeProvider>,
  );
}

describe('Checkbox primitive', () => {
  it('exposes the checkbox role and checked state to assistive technology', async () => {
    await renderCheckbox({ checked: false });
    const checkbox = screen.getByRole('checkbox');
    expect(checkbox.props.accessibilityLabel).toBe('Kullanım koşullarını kabul ediyorum');
    expect(checkbox.props.accessibilityState).toEqual({ checked: false, disabled: false });
  });

  it('keeps the touch target at or above 44dp', async () => {
    await renderCheckbox();
    const style = flattenStyle(screen.getByTestId('consent-checkbox'));
    expect(Number(style.minHeight)).toBeGreaterThanOrEqual(44);
  });

  it('draws a themed focus ring when the row receives focus and clears it on blur', async () => {
    await renderCheckbox();
    await act(async () => {
      screen.getByTestId('consent-checkbox').props.onFocus();
    });
    const focusedStyle = flattenStyle(screen.getByTestId('consent-checkbox'));
    expect(focusedStyle.borderColor).toBe(LIGHT_COLORS.focus);
    expect(focusedStyle.borderWidth).toBe(2);

    await act(async () => {
      screen.getByTestId('consent-checkbox').props.onBlur();
    });
    const blurredStyle = flattenStyle(screen.getByTestId('consent-checkbox'));
    expect(blurredStyle.borderColor).not.toBe(LIGHT_COLORS.focus);
  });

  it('keeps the focus ring geometry stable so focusing does not shift the row', async () => {
    await renderCheckbox();
    const before = flattenStyle(screen.getByTestId('consent-checkbox'));
    await act(async () => {
      screen.getByTestId('consent-checkbox').props.onFocus();
    });
    const after = flattenStyle(screen.getByTestId('consent-checkbox'));
    expect(after.borderWidth).toBe(before.borderWidth);
  });

  it('uses the dark palette tokens for the checked box in dark mode', async () => {
    const view = await render(
      <ThemeProvider initialPreference="dark">
        <Checkbox label="Onay" checked onChange={jest.fn()} testID="dark-checkbox" />
      </ThemeProvider>,
    );
    const tree = JSON.stringify(view.toJSON()).toUpperCase();
    expect(tree).toContain(DARK_COLORS.accent.primary.toUpperCase());
    expect(tree).not.toContain(LIGHT_COLORS.accent.primary.toUpperCase());
  });

  it('accepts a layout style override so screens never fork the visual structure', async () => {
    await renderCheckbox({ style: { marginTop: 12 } });
    const style = flattenStyle(screen.getByTestId('consent-checkbox'));
    expect(style.marginTop).toBe(12);
  });

  it('toggles the checked state on press', async () => {
    const onChange = jest.fn();
    await renderCheckbox({ onChange });
    fireEvent.press(screen.getByTestId('consent-checkbox'));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('keeps a disabled row inert', async () => {
    const onChange = jest.fn();
    await renderCheckbox({ disabled: true, onChange });
    fireEvent.press(screen.getByTestId('consent-checkbox'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
