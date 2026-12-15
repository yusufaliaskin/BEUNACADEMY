import React from 'react';
import * as ReactNative from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ok } from '@/contracts/errors';
import type { Category, CourseSummary, PaginatedResult } from '@/contracts/models';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { ExploreScreen } from '@/features/discovery/ui/ExploreScreen';
import { SearchScreen } from '@/features/search/ui/SearchScreen';
import { CategoriesScreen } from '@/features/courses/ui/CategoriesScreen';
import {
  getDistinctCategoryLabel,
  isGridSpacerCell,
  padGridItems,
} from '@/features/discovery/ui/catalogUiHelpers';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockSetParams = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    back: mockBack,
    setParams: mockSetParams,
  }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('react-native-reanimated', () => {
  const actualView = jest.requireActual<typeof import('react-native')>('react-native').View;
  return {
    __esModule: true,
    default: {
      View: actualView,
      createAnimatedComponent: (Comp: React.ComponentType<unknown>) => Comp,
    },
    useSharedValue: (initial: number) => ({
      value: initial,
      set(next: number) {
        this.value = next;
      },
    }),
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => false,
    withSpring: (v: number) => v,
    withTiming: (v: number) => v,
    cancelAnimation: jest.fn(),
    runOnJS: <A extends unknown[]>(fn: (...args: A) => unknown) => fn,
    FadeIn: { duration: () => ({}) },
    FadeOut: { duration: () => ({}) },
    LinearTransition: { duration: () => ({}) },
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
  mocked.GestureHandlerRootView = ({ children, style }: ReactNative.ViewProps) =>
    ReactActual.createElement(Native.View, { style }, children);
  return mocked;
});

const THREE_CATEGORIES: readonly Category[] = [
  { id: 'cat-linux', slug: 'linux', name: 'Linux ve Sistem Yönetimi', description: null, accent: '#0032A0', artworkKey: null, position: 1 },
  { id: 'cat-net', slug: 'network', name: 'Bilgisayar Ağları', description: null, accent: '#0047BB', artworkKey: null, position: 2 },
  { id: 'cat-sec', slug: 'security', name: 'Siber Güvenlik', description: null, accent: '#E30A17', artworkKey: null, position: 3 },
];

const THREE_COURSES: readonly CourseSummary[] = [
  {
    id: 'c-1',
    slug: 'linux',
    categoryId: 'cat-linux',
    category: { id: 'cat-linux', slug: 'linux', name: 'Linux ve Sistem Yönetimi', accent: '#0032A0' },
    title: 'Linux ve Sistem Yönetimi',
    subtitle: null,
    description: null,
    coverKey: null,
    coverUrl: null,
    difficulty: 'beginner',
    language: 'tr',
    estimatedMinutes: 320,
    skills: [],
    published: true,
    contentVersion: 1,
    moduleCount: 5,
    lessonCount: 15,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'c-2',
    slug: 'network',
    categoryId: 'cat-net',
    category: { id: 'cat-net', slug: 'network', name: 'Bilgisayar Ağları', accent: '#0047BB' },
    title: 'Bilgisayar Ağları ve Ağ Yönetimi',
    subtitle: null,
    description: null,
    coverKey: null,
    coverUrl: null,
    difficulty: 'beginner',
    language: 'tr',
    estimatedMinutes: 330,
    skills: [],
    published: true,
    contentVersion: 1,
    moduleCount: 5,
    lessonCount: 15,
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  },
  {
    id: 'c-3',
    slug: 'security',
    categoryId: 'cat-sec',
    category: { id: 'cat-sec', slug: 'security', name: 'Siber Güvenlik', accent: '#E30A17' },
    title: 'Siber Güvenliğe Giriş',
    subtitle: null,
    description: null,
    coverKey: null,
    coverUrl: null,
    difficulty: 'beginner',
    language: 'tr',
    estimatedMinutes: 330,
    skills: [],
    published: true,
    contentVersion: 1,
    moduleCount: 5,
    lessonCount: 15,
    createdAt: '2026-01-03T00:00:00Z',
    updatedAt: '2026-01-03T00:00:00Z',
  },
];

const activeRenderResources: { queryClient: QueryClient; unmount: () => void }[] = [];

async function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  const rendered = await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 768, height: 1024 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ThemeProvider initialPreference="light">
        <AuthGateProvider initialStatus="authenticated">
          <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  activeRenderResources.push({ queryClient, unmount: rendered.unmount });
  return rendered;
}

describe('V15 Discovery & Catalog UI remediation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(async () => {
    while (activeRenderResources.length > 0) {
      const resource = activeRenderResources.pop();
      await resource?.unmount();
      resource?.queryClient.clear();
    }
    jest.restoreAllMocks();
  });

  it('pads multi-column grid rows with spacer cells and never stretches orphans', () => {
    const padded2 = padGridItems(['a', 'b', 'c'], 2);
    expect(padded2).toHaveLength(4);
    expect(isGridSpacerCell(padded2[3]!)).toBe(true);

    const padded3 = padGridItems(['a', 'b', 'c', 'd'], 3);
    expect(padded3).toHaveLength(6);
    expect(isGridSpacerCell(padded3[4]!)).toBe(true);
    expect(isGridSpacerCell(padded3[5]!)).toBe(true);

    expect(padGridItems(['a', 'b', 'c'], 3)).toHaveLength(3);
    expect(padGridItems(['a', 'b', 'c'], 1)).toHaveLength(3);
    expect(padGridItems([], 2)).toHaveLength(0);
  });

  it('suppresses duplicate category eyebrow when identical to course title', () => {
    expect(getDistinctCategoryLabel('Linux ve Sistem Yönetimi', 'Linux ve Sistem Yönetimi')).toBeUndefined();
    expect(getDistinctCategoryLabel(' linux ve sistem yönetimi ', 'Linux ve Sistem Yönetimi')).toBeUndefined();
    expect(getDistinctCategoryLabel('Bilgisayar Ağları', 'Bilgisayar Ağları ve Ağ Yönetimi')).toBe('Bilgisayar Ağları');
    expect(getDistinctCategoryLabel(null, 'Kurs')).toBeUndefined();
  });

  it('renders ExploreScreen on 768dp tablet with padded 2-col grid and liked sort sheet option', async () => {
    jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
      width: 768,
      height: 1024,
      scale: 2,
      fontScale: 1,
    });
    const listCourses = jest.fn().mockResolvedValue(
      ok<PaginatedResult<CourseSummary>>({ items: THREE_COURSES, nextCursor: null, hasMore: false }),
    );
    const catalogRepo = {
      listCategories: jest.fn().mockResolvedValue(ok(THREE_CATEGORIES)),
      listCourses,
    } as unknown as SupabaseCatalogRepository;
    const bookmarkRepo = {
      listBookmarks: jest.fn().mockResolvedValue(ok([])),
      setBookmark: jest.fn(),
    } as unknown as SupabaseBookmarkRepository;

    await renderWithProviders(
      <ExploreScreen catalogRepo={catalogRepo} bookmarkRepo={bookmarkRepo} accountIdOverride="user-1" />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('explore-course-c-1')).toBeTruthy();
      expect(screen.getByTestId('explore-course-c-3')).toBeTruthy();
    });

    // Sub-toolbar view toggle + result count present
    expect(screen.getByTestId('explore-view-toggle')).toBeTruthy();
    expect(screen.getByText('3 kurs')).toBeTruthy();

    // Open sort sheet and select most-liked
    await fireEvent.press(screen.getByTestId('explore-sort-button'));
    await fireEvent.press(screen.getByTestId('explore-sort-liked'));
    await waitFor(() => {
      expect(listCourses).toHaveBeenCalledWith(expect.objectContaining({ sort: 'liked' }));
    });
  }, 15_000);

  it('renders SearchScreen without duplicate Popular Categories block and allows resetting filters', async () => {
    const publicCatalogRepo: PublicCatalogRepository = {
      listCategories: jest.fn().mockResolvedValue(
        ok(THREE_CATEGORIES.map((c) => ({ slug: c.slug, name: c.name }))),
      ),
      listCourses: jest.fn().mockResolvedValue(ok({ items: [], nextCursor: null, hasMore: false })),
      getCourse: jest.fn(),
    };

    await renderWithProviders(
      <SearchScreen publicCatalogRepo={publicCatalogRepo} accountIdOverride={null} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('search-filter-category-linux')).toBeTruthy();
    });

    // Duplicate popular categories section removed
    expect(screen.queryByTestId('search-categories')).toBeNull();
    expect(screen.queryByText('Popüler kategoriler')).toBeNull();

    // Applying a filter reveals reset control
    await fireEvent.press(screen.getByTestId('search-filter-category-linux'));
    expect(screen.getByTestId('search-reset-filters')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('search-reset-filters'));
    expect(screen.queryByTestId('search-reset-filters')).toBeNull();
  });

  it('renders CategoriesScreen cleanly with odd category count in multi-column grid', async () => {
    jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
      width: 768,
      height: 1024,
      scale: 2,
      fontScale: 1,
    });
    const publicCatalogRepo: PublicCatalogRepository = {
      listCategories: jest.fn().mockResolvedValue(
        ok(THREE_CATEGORIES.map((c) => ({ slug: c.slug, name: c.name }))),
      ),
      listCourses: jest.fn().mockResolvedValue(ok({ items: [], nextCursor: null, hasMore: false })),
      getCourse: jest.fn(),
    };

    await renderWithProviders(
      <CategoriesScreen publicCatalogRepo={publicCatalogRepo} accountIdOverride={null} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('categories-item-linux')).toBeTruthy();
      expect(screen.getByTestId('categories-item-security')).toBeTruthy();
    });
  });
});
