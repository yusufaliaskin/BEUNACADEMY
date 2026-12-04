import { latestPublishedRows } from '@/features/legal/data/legalRepository';

describe('latestPublishedRows', () => {
  it('keeps only the newest version per document type and locale', () => {
    const rows = [
      { document_type: 'terms', locale: 'tr', version: 1 },
      { document_type: 'terms', locale: 'tr', version: 3 },
      { document_type: 'privacy', locale: 'tr', version: 2 },
      { document_type: 'terms', locale: 'en', version: 2 },
    ];
    expect(latestPublishedRows(rows).map((row) => `${row.document_type}:${row.locale}:${row.version}`).sort()).toEqual([
      'privacy:tr:2',
      'terms:en:2',
      'terms:tr:3',
    ]);
  });
});
