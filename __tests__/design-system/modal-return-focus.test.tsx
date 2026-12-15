import { AccessibilityInfo, Platform } from 'react-native';
import { renderHook } from '@testing-library/react-native';
import { useModalReturnFocus } from '@/design-system/primitives/useModalReturnFocus';

describe('useModalReturnFocus (A11Y-1)', () => {
  const originalOS = Platform.OS;
  const originalSend = AccessibilityInfo.sendAccessibilityEvent;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    AccessibilityInfo.sendAccessibilityEvent = originalSend;
    jest.restoreAllMocks();
  });

  it('restores native accessibility focus via sendAccessibilityEvent when nativeOpenerRef is provided', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    const sendMock = jest.fn();
    AccessibilityInfo.sendAccessibilityEvent = sendMock;

    const fakeHost = { _nativeTag: 42 };
    const nativeOpenerRef = { current: fakeHost };

    const { result, rerender } = await renderHook(
      ({ visible }: { visible: boolean }) => useModalReturnFocus(visible, undefined, nativeOpenerRef),
      { initialProps: { visible: true } },
    );

    await rerender({ visible: false });
    result.current();

    expect(sendMock).toHaveBeenCalledWith(fakeHost, 'focus');
  });
});
