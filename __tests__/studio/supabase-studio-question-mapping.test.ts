import { AppError } from '@/contracts/errors';
import { mapQuizQuestion } from '@/features/studio/data/supabaseStudioRepository';

describe('supabase studio question mapping', () => {
  it('maps single/boolean answers into private options', () => {
    const single = mapQuizQuestion({
      type: 'single',
      prompt: 'Hangisi doğru?',
      options: ['A', 'B'],
      correctIndexes: [1],
    }, 0);
    expect(single).toMatchObject({ type: 'single', prompt: 'Hangisi doğru?', payload: {} });
    expect(single.options).toEqual([
      { label: 'A', isCorrect: false, matchKey: null, position: 1 },
      { label: 'B', isCorrect: true, matchKey: null, position: 2 },
    ]);

    const boolean = mapQuizQuestion({
      type: 'boolean',
      prompt: 'Gökyüzü mavidir.',
      options: ['Doğru', 'Yanlış'],
      correctIndexes: [0],
    }, 1);
    expect(boolean.options[0]).toMatchObject({ label: 'Doğru', isCorrect: true });
  });

  it('rejects missing or ambiguous correct answers', () => {
    expect(() => mapQuizQuestion({ type: 'single', prompt: 'Soru', options: ['A', 'B'], correctIndexes: [] }, 0))
      .toThrow(AppError);
    expect(() => mapQuizQuestion({ type: 'single', prompt: 'Soru', options: ['A', 'B'], correctIndexes: [0, 1] }, 0))
      .toThrow(AppError);
    expect(() => mapQuizQuestion({ type: 'fill', prompt: 'Soru', accepted: [] }, 0)).toThrow(AppError);
  });

  it('maps fill, ordering, matching and image payloads for the shared RPC', () => {
    const fill = mapQuizQuestion({
      type: 'fill',
      prompt: 'Anahtar sözcük?',
      accepted: ['elif', 'ELIF'],
      caseSensitive: false,
    }, 0);
    expect(fill.payload).toMatchObject({ maxLength: 500, caseSensitive: false });
    expect(fill.options.map((option) => option.label)).toEqual(['elif', 'ELIF']);

    const ordering = mapQuizQuestion({
      type: 'ordering',
      prompt: 'Sırala',
      options: ['Bir', 'İki', 'Üç'],
    }, 1);
    expect(ordering.options.map((option) => option.matchKey)).toEqual(['1', '2', '3']);

    const matching = mapQuizQuestion({
      type: 'matching',
      prompt: 'Eşleştir',
      pairs: [
        { left: 'list', right: 'Sıralı liste' },
        { left: 'dict', right: 'Anahtar-değer' },
      ],
    }, 2);
    expect(matching.payload).toEqual({ matchOptions: ['Sıralı liste', 'Anahtar-değer'] });
    expect(matching.options[0]).toMatchObject({ label: 'list', matchKey: 'Sıralı liste' });

    const image = mapQuizQuestion({
      type: 'image',
      prompt: 'Bölge seç',
      imageUrl: 'https://example.test/a.png',
      imageAlt: 'Diyagram',
      regions: [
        { regionId: 'r1', label: 'Doğru', shape: 'rect', xNorm: 0.1, yNorm: 0.1, widthNorm: 0.2, heightNorm: 0.2, isCorrect: true },
        { regionId: 'r2', label: 'Yanlış', shape: 'rect', xNorm: 0.5, yNorm: 0.5, widthNorm: 0.2, heightNorm: 0.2, isCorrect: false },
      ],
    }, 3);
    expect(image.payload).toMatchObject({ imageUrl: 'https://example.test/a.png', selectionMode: 'region' });
    expect(image.options.map((option) => [option.label, option.isCorrect, option.matchKey])).toEqual([
      ['Doğru', true, 'r1'],
      ['Yanlış', false, 'r2'],
    ]);
    expect((image.payload as { regions: unknown[] }).regions).toHaveLength(2);
    expect((image.payload as { regions: { isCorrect?: boolean }[] }).regions[0]?.isCorrect).toBeUndefined();
  });
});
