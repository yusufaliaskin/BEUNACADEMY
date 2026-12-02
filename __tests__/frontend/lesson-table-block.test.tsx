import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { RootProviders } from '@/providers/RootProviders';
import {
  LessonBlockRenderer,
  type ExtendedLessonBlock,
} from '@/features/learning/ui/LessonBlockRenderer';

function tableBlock(columnCount: number, rowCount = 2): ExtendedLessonBlock {
  const headers = Array.from({ length: columnCount }, (_, index) => `Sütun ${index + 1}`);
  const rows = Array.from({ length: rowCount }, (_, rowIndex) =>
    headers.map((_, colIndex) => `Değer ${rowIndex + 1}.${colIndex + 1}`),
  );
  return {
    id: `table-${columnCount}`,
    lessonId: 'lesson-1' as ExtendedLessonBlock['lessonId'],
    position: 0,
    type: 'table',
    headers,
    rows,
    caption: 'Karşılaştırma',
  };
}

async function renderTable(columnCount: number) {
  await render(
    <RootProviders>
      <LessonBlockRenderer block={tableBlock(columnCount)} />
    </RootProviders>,
  );
}

describe('Lesson table block', () => {
  it('renders a fluid grid with wrapping cells for two and three columns', async () => {
    for (const columns of [2, 3]) {
      await renderTable(columns);
      expect(screen.getByTestId(`lesson-block-table-table-${columns}`)).toBeTruthy();
      for (let column = 1; column <= columns; column += 1) {
        expect(screen.getByText(`Sütun ${column}`)).toBeTruthy();
        expect(screen.getByText(`Değer 1.${column}`)).toBeTruthy();
      }
      expect(screen.queryByTestId(`lesson-block-table-scroll-table-${columns}`)).toBeNull();
    }
  });

  it('keeps every column reachable in a horizontal scroller from four columns up', async () => {
    for (const columns of [4, 5, 6]) {
      await renderTable(columns);
      expect(screen.getByTestId(`lesson-block-table-table-${columns}`)).toBeTruthy();
      for (let column = 1; column <= columns; column += 1) {
        expect(screen.getByText(`Sütun ${column}`)).toBeTruthy();
      }
      const scroller = screen.getByTestId(`lesson-block-table-scroll-table-${columns}`);
      expect(scroller.props.horizontal).toBe(true);
      expect(scroller.props.showsHorizontalScrollIndicator).toBe(true);
    }
  });
});
