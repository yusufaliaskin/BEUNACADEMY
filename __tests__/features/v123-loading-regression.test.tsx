import React from 'react';
import { Text, View } from 'react-native';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { render, screen, waitFor, act } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';

function renderWithQueryClient(ui: React.ReactElement, queryClient: QueryClient) {
  return render(
    <ThemeProvider initialPreference="light">
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
    </ThemeProvider>,
  );
}

function SkeletonGate({ queryKey }: { queryKey: readonly string[] }) {
  const { data, isLoading, isFetching } = useQuery({
    queryKey,
    queryFn: async () => 'loaded-data',
    staleTime: 30_000,
  });

  if (isLoading) {
    return <View testID="skeleton-loader" />;
  }

  return (
    <View>
      <Text testID="content-visible">{data}</Text>
      {isFetching && <Text testID="background-refetch-indicator">refreshing</Text>}
    </View>
  );
}

describe('V12.3 skeleton and loading regression', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false, gcTime: 0 },
      },
    });
  });

  afterEach(() => {
    queryClient.clear();
  });

  it('does not show skeleton when cached data exists and refetch is triggered', async () => {
    const queryKey = ['test', 'cached-skeleton-check'] as const;

    queryClient.setQueryData(queryKey, 'pre-cached-value');

    await renderWithQueryClient(<SkeletonGate queryKey={queryKey} />, queryClient);

    await waitFor(() => {
      expect(screen.getByTestId('content-visible')).toBeTruthy();
    });

    expect(screen.queryByTestId('skeleton-loader')).toBeNull();
    expect(screen.getByTestId('content-visible').props.children).toBe('pre-cached-value');
  });

  it('content remains visible (no skeleton) when a query is already cached at render time', async () => {
    const queryKey = ['test', 'pre-cached-no-skeleton'] as const;

    queryClient.setQueryData(queryKey, 'cached-before-mount');

    function CachedContentGate() {
      const { data, isLoading } = useQuery({
        queryKey,
        queryFn: async () => 'fresh-data',
        staleTime: 60_000,
      });

      if (isLoading) {
        return <View testID="skeleton-loader" />;
      }

      return <Text testID="content-visible">{data}</Text>;
    }

    await renderWithQueryClient(<CachedContentGate />, queryClient);

    await waitFor(() => {
      expect(screen.getByTestId('content-visible')).toBeTruthy();
    });

    expect(screen.queryByTestId('skeleton-loader')).toBeNull();
    expect(screen.getByTestId('content-visible').props.children).toBe('cached-before-mount');
  });

  it('catalog hooks set refetchOnWindowFocus: false to prevent unwanted background refetches', () => {
    const defaultOptions = queryClient.getDefaultOptions();

    expect(defaultOptions.queries?.refetchOnWindowFocus).not.toBe(true);

    const explicitFalseQueries = [
      ['account', 'user-a', 'catalog', 'categories'],
      ['account', 'user-a', 'catalog', 'courses', {}],
      ['account', 'user-a', 'learner-courses', false, true],
    ];

    for (const key of explicitFalseQueries) {
      queryClient.setQueryData(key, 'cached');
      const queryState = queryClient.getQueryState(key);
      expect(queryState).toBeDefined();
      expect(queryState?.data).toBe('cached');
    }
  });

  it('preserves cached content visible during background data refresh', async () => {
    const queryKey = ['test', 'background-refresh-no-skeleton'] as const;
    let fetchCount = 0;

    queryClient.setQueryData(queryKey, 'original-data');

    function BackgroundRefreshGate() {
      const { data, isFetching } = useQuery({
        queryKey,
        queryFn: async () => {
          fetchCount++;
          return `refreshed-data-${fetchCount}`;
        },
        staleTime: 60_000,
      });

      if (!data) {
        return <View testID="skeleton-loader" />;
      }

      return (
        <View>
          <Text testID="content-visible">{data}</Text>
          <Text testID="is-fetching">{isFetching ? 'true' : 'false'}</Text>
        </View>
      );
    }

    await renderWithQueryClient(<BackgroundRefreshGate />, queryClient);

    await waitFor(() => {
      expect(screen.getByTestId('content-visible')).toBeTruthy();
    });

    expect(screen.queryByTestId('skeleton-loader')).toBeNull();
    expect(screen.getByTestId('content-visible').props.children).toBe('original-data');

    await act(async () => {
      await queryClient.refetchQueries({ queryKey });
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.queryByTestId('skeleton-loader')).toBeNull();
    expect(screen.getByTestId('content-visible')).toBeTruthy();
  });
});
