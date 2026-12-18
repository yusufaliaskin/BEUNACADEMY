import { renderHook, act } from '@testing-library/react-native';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

describe('useDelayedLoading', () => {
  let consoleErrorSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    consoleErrorSpy = jest.spyOn(console, 'error');
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    const actWarnings = consoleErrorSpy.mock.calls
      .map((args: unknown[]) => args.map(String).join(' '))
      .filter((msg: string) => msg.includes('act('));
    consoleErrorSpy.mockRestore();
    expect(actWarnings).toEqual([]);
  });

  async function advanceAndSettle(ms: number) {
    await act(async () => {
      jest.advanceTimersByTime(ms);
      await Promise.resolve();
    });
  }

  it('returns false initially when not loading', async () => {
    const { result } = await renderHook(() => useDelayedLoading(false));
    expect(result.current).toBe(false);
  });

  it('does not show loading for fast loads (under default 250ms)', async () => {
    const { result, rerender } = await renderHook(
      ({ loading }: { loading: boolean }) => useDelayedLoading(loading),
      { initialProps: { loading: true } },
    );

    expect(result.current).toBe(false);

    await advanceAndSettle(200);
    expect(result.current).toBe(false);

    await rerender({ loading: false });
    expect(result.current).toBe(false);
  });

  it('shows loading after delay when load takes longer than 250ms', async () => {
    const { result } = await renderHook(
      ({ loading }: { loading: boolean }) => useDelayedLoading(loading),
      { initialProps: { loading: true } },
    );

    expect(result.current).toBe(false);

    await advanceAndSettle(250);
    expect(result.current).toBe(true);
  });

  it('hides loading immediately when loading completes before delay', async () => {
    const { result, rerender } = await renderHook(
      ({ loading }: { loading: boolean }) => useDelayedLoading(loading),
      { initialProps: { loading: true } },
    );

    await advanceAndSettle(100);
    expect(result.current).toBe(false);

    await rerender({ loading: false });
    expect(result.current).toBe(false);
  });

  it('hides loading immediately when loading completes after delay was shown', async () => {
    const { result, rerender } = await renderHook(
      ({ loading }: { loading: boolean }) => useDelayedLoading(loading),
      { initialProps: { loading: true } },
    );

    await advanceAndSettle(300);
    expect(result.current).toBe(true);

    await rerender({ loading: false });
    expect(result.current).toBe(false);
  });

  it('respects custom delayMs parameter', async () => {
    const { result } = await renderHook(
      ({ loading }: { loading: boolean }) => useDelayedLoading(loading, 500),
      { initialProps: { loading: true } },
    );

    await advanceAndSettle(499);
    expect(result.current).toBe(false);

    await advanceAndSettle(1);
    expect(result.current).toBe(true);
  });

  it('clears pending timer when loading stops before delay fires', async () => {
    const { result, rerender } = await renderHook(
      ({ loading }: { loading: boolean }) => useDelayedLoading(loading),
      { initialProps: { loading: true } },
    );

    await advanceAndSettle(100);
    expect(result.current).toBe(false);

    await rerender({ loading: false });

    await advanceAndSettle(500);
    expect(result.current).toBe(false);
  });

  it('restarts delay when loading toggles back to true', async () => {
    const { result, rerender } = await renderHook(
      ({ loading }: { loading: boolean }) => useDelayedLoading(loading),
      { initialProps: { loading: true } },
    );

    await advanceAndSettle(300);
    expect(result.current).toBe(true);

    await rerender({ loading: false });
    expect(result.current).toBe(false);

    await rerender({ loading: true });
    expect(result.current).toBe(false);

    await advanceAndSettle(249);
    expect(result.current).toBe(false);

    await advanceAndSettle(1);
    expect(result.current).toBe(true);
  });

  it('cleans up timer on unmount', async () => {
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');
    const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');

    try {
      const { unmount } = await renderHook(
        ({ loading }: { loading: boolean }) => useDelayedLoading(loading),
        { initialProps: { loading: true } },
      );

      // The hook schedules exactly one 250ms delay timer while loading.
      const delayIndex = setTimeoutSpy.mock.calls.findIndex((call) => call[1] === 250);
      expect(delayIndex).toBeGreaterThanOrEqual(0);
      const timerId = setTimeoutSpy.mock.results[delayIndex]!.value;

      await unmount();

      // Unmount must clear that pending timer instead of leaving it to fire.
      expect(clearTimeoutSpy).toHaveBeenCalledWith(timerId);

      await advanceAndSettle(500);
    } finally {
      setTimeoutSpy.mockRestore();
      clearTimeoutSpy.mockRestore();
    }
  });
});
