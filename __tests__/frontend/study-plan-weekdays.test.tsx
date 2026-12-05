import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { StudyPlanScreen } from '@/features/learning/ui/StudyPlanScreen';
import { getStudyPlan, setStudyPlanDay } from '@/features/learning/data/studyPlanRepository';
import { setLanguage } from '@/localization/languageStore';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

jest.mock('@/features/learning/data/studyPlanRepository', () => ({
  getStudyPlan: jest.fn(),
  setStudyPlanDay: jest.fn(),
}));

const mockedGetStudyPlan = getStudyPlan as jest.MockedFunction<typeof getStudyPlan>;
const mockedSetStudyPlanDay = setStudyPlanDay as jest.MockedFunction<typeof setStudyPlanDay>;

async function renderPlan() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 320, height: 640 },
        insets: { top: 24, left: 0, right: 0, bottom: 16 },
      }}
    >
      <ThemeProvider initialPreference="light">
        <AuthGateProvider
          initialStatus="authenticated"
          initialSession={{
            user: { id: 'user-1', email: 'ogrenci@beun.edu.tr', emailConfirmedAt: null },
            expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
            isOfflineCached: false,
          }}
        >
          <StudyPlanScreen />
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe('Study plan weekdays', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGetStudyPlan.mockResolvedValue([
      { dayOfWeek: 1, targetMinutes: 30 },
      { dayOfWeek: 7, targetMinutes: 15 },
    ]);
    mockedSetStudyPlanDay.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await act(async () => setLanguage('tr'));
  });

  it('uses distinct Turkish weekday labels and persists the selected ISO day', async () => {
    await renderPlan();
    await waitFor(() => expect(screen.getByTestId('study-plan-day-1')).toBeTruthy());

    expect(screen.getByTestId('study-plan-day-1').props.accessibilityLabel ?? screen.getByText(/Pzt\. · 30 dk/)).toBeTruthy();
    expect(screen.getByText(/Paz\. · 15 dk/)).toBeTruthy();
    expect(screen.getByText(/Cum\. · Kapalı/)).toBeTruthy();
    expect(screen.getByText(/Cmt\. · Kapalı/)).toBeTruthy();
    expect(screen.getByText(/Çar\. · Kapalı/)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('study-plan-day-5'));
    await waitFor(() => expect(screen.getByText('Cuma')).toBeTruthy());
    await fireEvent.press(screen.getAllByText('45 dk')[0]!);
    await waitFor(() => {
      expect(mockedSetStudyPlanDay).toHaveBeenCalledWith('user-1', 5, 45);
    });
  });

  it('switches abbreviations and full names when the app language is English', async () => {
    await renderPlan();
    await waitFor(() => expect(screen.getByTestId('study-plan-day-1')).toBeTruthy());
    await act(async () => setLanguage('en'));

    expect(screen.getByText(/Mon · 30 min/)).toBeTruthy();
    expect(screen.getByText(/Sun · 15 min/)).toBeTruthy();
    expect(screen.getByText(/Fri · (Kapalı|Off)/)).toBeTruthy();
    expect(screen.queryByText(/Pzt\./)).toBeNull();
    expect(screen.queryByText(/Paz\./)).toBeNull();
  });
});
