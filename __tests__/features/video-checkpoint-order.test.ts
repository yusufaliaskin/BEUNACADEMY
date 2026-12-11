import React from 'react';
import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ok, type Result } from '@/contracts/errors';
import type { LearningRepository } from '@/contracts/repositories';
import type { VideoCheckpoint } from '@/contracts/models';
import { useVideoCheckpoint } from '@/features/learning/hooks/useLearning';

function deferredSave() {
  const resolvers: ((value: Result<VideoCheckpoint>) => void)[] = [];
  const saveVideoPosition = jest.fn(
    ({ lessonId, positionSeconds, revision }: { lessonId: string; positionSeconds: number; revision: number }) =>
      new Promise<Result<VideoCheckpoint>>((resolve) => {
        resolvers.push((result) => resolve(result));
        void lessonId;
        void positionSeconds;
        void revision;
      }),
  );
  return { saveVideoPosition, resolvers };
}

describe('useVideoCheckpoint flush ordering', () => {
  it('serializes overlapping flushes so an older position cannot overwrite a newer one', async () => {
    const { saveVideoPosition, resolvers } = deferredSave();
    const repo = { saveVideoPosition } as unknown as LearningRepository;

    let hookApi!: ReturnType<typeof useVideoCheckpoint>;
    function Probe() {
      hookApi = useVideoCheckpoint(repo, 'lesson-1', { initialRevision: 5, debounceMs: 5000 });
      return React.createElement(Text, null, 'probe');
    }
    const view = await render(React.createElement(Probe));

    let first!: Promise<Result<VideoCheckpoint> | null>;
    let second!: Promise<Result<VideoCheckpoint> | null>;
    await act(async () => {
      first = hookApi.flushNow(10);
      second = hookApi.flushNow(20);
    });

    // Only the first save may be in flight; the second waits for it.
    expect(saveVideoPosition).toHaveBeenCalledTimes(1);
    expect(saveVideoPosition).toHaveBeenCalledWith({ lessonId: 'lesson-1', positionSeconds: 10, revision: 6 });

    resolvers[0]!(ok({ lessonId: 'lesson-1', positionSeconds: 10, revision: 6, updatedAt: '2026-12-11T00:00:00Z' }));
    await first;
    await act(async () => { await Promise.resolve(); });

    expect(saveVideoPosition).toHaveBeenCalledTimes(2);
    expect(saveVideoPosition).toHaveBeenNthCalledWith(2, { lessonId: 'lesson-1', positionSeconds: 20, revision: 7 });

    resolvers[1]!(ok({ lessonId: 'lesson-1', positionSeconds: 20, revision: 7, updatedAt: '2026-12-11T00:00:00Z' }));
    await second;

    await view.unmount();
  });

  it('consumes the pending position at call time even when a queued save is delayed', async () => {
    const { saveVideoPosition, resolvers } = deferredSave();
    const repo = { saveVideoPosition } as unknown as LearningRepository;

    let hookApi!: ReturnType<typeof useVideoCheckpoint>;
    function Probe() {
      hookApi = useVideoCheckpoint(repo, 'lesson-2', { initialRevision: 0, debounceMs: 5000 });
      return React.createElement(Text, null, 'probe');
    }
    const view = await render(React.createElement(Probe));

    let first!: Promise<Result<VideoCheckpoint> | null>;
    let second!: Promise<Result<VideoCheckpoint> | null>;
    await act(async () => {
      hookApi.reportProgress(30);
      first = hookApi.flushNow();
      hookApi.reportProgress(31);
      second = hookApi.flushNow();
    });

    expect(saveVideoPosition).toHaveBeenCalledTimes(1);
    expect(saveVideoPosition).toHaveBeenNthCalledWith(1, { lessonId: 'lesson-2', positionSeconds: 30, revision: 1 });

    resolvers[0]!(ok({ lessonId: 'lesson-2', positionSeconds: 30, revision: 1, updatedAt: '2026-12-11T00:00:00Z' }));
    await first;
    await act(async () => { await Promise.resolve(); });

    expect(saveVideoPosition).toHaveBeenNthCalledWith(2, { lessonId: 'lesson-2', positionSeconds: 31, revision: 2 });
    resolvers[1]!(ok({ lessonId: 'lesson-2', positionSeconds: 31, revision: 2, updatedAt: '2026-12-11T00:00:00Z' }));
    await second;

    await view.unmount();
  });
});
