import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { RootProviders } from '@/providers/RootProviders';
import {
  LessonBlockRenderer,
  TABLE_COLUMN_MAX_WIDTH,
  TABLE_COLUMN_MIN_WIDTH,
  type ExtendedLessonBlock,
} from '@/features/learning/ui/LessonBlockRenderer';

const LONG_CELL = 'supercalifragilisticexpialidocious_deger_uzun_ve_kirilamaz';

function tableBlock(columnCount: number): ExtendedLessonBlock {
  const headers = Array.from({ length: columnCount }, (_, index) => `Sütun ${index + 1}`);
  const rows = [
    headers.map((_, column) =>
      column === 2 ? LONG_CELL : `Değer 1.${column + 1}`,
    ),
    headers.map((_, column) => `Değer 2.${column + 1}`),
  ];
  return {
    id: `t-${columnCount}`,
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

function styleWidth(testID: string): unknown {
  const node = screen.getByTestId(testID);
  return StyleSheet.flatten(node.props.style).width;
}

function columnWidths(columns: number, rowIndexes: readonly number[]): number[][] {
  return rowIndexes.map((rowIndex) =>
    Array.from({ length: columns }, (_, column) =>
      Number(styleWidth(`lesson-block-table-cell-t-${columns}-r-${rowIndex}-${column}`)),
    ),
  );
}

describe('Lesson table block column layout', () => {
  it('keeps two and three columns in the fluid full-width grid with no inner scroller', async () => {
    for (const columns of [2, 3]) {
      await renderTable(columns);
      expect(styleWidth(`lesson-block-table-grid-t-${columns}`)).toBe('100%');
      expect(screen.queryByTestId(`lesson-block-table-scroll-t-${columns}`)).toBeNull();
      const headerCell = screen.getByTestId(`lesson-block-table-cell-t-${columns}-h-0`);
      expect(StyleSheet.flatten(headerCell.props.style).flex).toBe(1);
    }
  });

  it('scrolls four or more columns inside the table with readable aligned widths', async () => {
    for (const columns of [4, 5, 6]) {
      await renderTable(columns);
      const scroller = screen.getByTestId(`lesson-block-table-scroll-t-${columns}`);
      expect(scroller.props.horizontal).toBe(true);

      const gridWidth = Number(styleWidth(`lesson-block-table-grid-t-${columns}`));
      expect(gridWidth).toBeGreaterThanOrEqual(columns * TABLE_COLUMN_MIN_WIDTH);

      const headerWidths = Array.from({ length: columns }, (_, column) =>
        Number(styleWidth(`lesson-block-table-cell-t-${columns}-h-${column}`)),
      );
      const [rowOne = [], rowTwo = []] = columnWidths(columns, [0, 1]);

      headerWidths.forEach((width, column) => {
        expect(width).toBeGreaterThanOrEqual(TABLE_COLUMN_MIN_WIDTH);
        expect(width).toBeLessThanOrEqual(TABLE_COLUMN_MAX_WIDTH);
        expect(rowOne[column]).toBe(width);
        expect(rowTwo[column]).toBe(width);
      });

      expect(headerWidths.reduce((sum, width) => sum + width, 0)).toBe(gridWidth);
    }
  });

  it('sizes columns from their content but caps long unbroken values', async () => {
    await renderTable(5);
    // Column 3 carries the long unbroken token, so it grows past the 132 dp floor.
    const longColumn = Number(styleWidth('lesson-block-table-cell-t-5-r-0-2'));
    const shortColumn = Number(styleWidth('lesson-block-table-cell-t-5-r-0-3'));
    expect(longColumn).toBeGreaterThan(TABLE_COLUMN_MIN_WIDTH);
    expect(longColumn).toBe(TABLE_COLUMN_MAX_WIDTH);
    expect(shortColumn).toBe(TABLE_COLUMN_MIN_WIDTH);
    // Five readable columns never fit 320 dp; the table must overflow inside its own scroller.
    const gridWidth = Number(styleWidth('lesson-block-table-grid-t-5'));
    expect(gridWidth).toBeGreaterThan(320);
  });
});
