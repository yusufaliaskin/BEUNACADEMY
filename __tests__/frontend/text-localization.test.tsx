import React from 'react';
import { act, render } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { Text } from '@/design-system/primitives/Text';
import { setLanguage } from '@/localization/languageStore';

async function renderLabel(label: string) {
  return render(
    <ThemeProvider>
      <Text>{label}</Text>
    </ThemeProvider>,
  );
}

describe('Text localization', () => {
  afterEach(async () => {
    await act(async () => { await setLanguage('tr'); });
  });

  it('renders Turkish by default and English after the language switch', async () => {
    const view = await renderLabel('Kursları Keşfet');
    expect(view.getByText('Kursları Keşfet')).toBeTruthy();

    await act(async () => { await setLanguage('en'); });
    expect(await view.findByText('Explore Courses')).toBeTruthy();
  });

  it('translates dynamic counter children', async () => {
    await act(async () => { await setLanguage('en'); });
    const view = await renderLabel('3 ders');
    expect(await view.findByText('3 lessons')).toBeTruthy();
  });
});
