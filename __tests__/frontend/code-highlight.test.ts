import { highlightCode } from '@/features/learning/domain/codeHighlight';

function joined(code: string, language: string): string {
  return highlightCode(code, language).map((token) => token.text).join('');
}

describe('lesson code highlighting', () => {
  it('preserves the exact source text for every supported language', () => {
    const samples: [string, string][] = [
      ['def topla(a, b):\n    return a + b  # yorum\nprint(topla(2, 3))', 'python'],
      ['const x = `değer ${1}`;\n// yorum\nfunction f() { return "metin"; }', 'javascript'],
      ["SELECT name FROM users WHERE id = 'x' -- yorum\nLIMIT 10;", 'sql'],
      ['<main class="kart">\n  <h1>Başlık</h1>\n</main>', 'html'],
      ['.kart { color: #ff0000; padding: 12px; }', 'css'],
      ['{"ad": "Beün", "sayi": 12, "ok": true}', 'json'],
      ['bilinmeyen < > & dil', 'cobol'],
    ];
    for (const [code, language] of samples) {
      expect(joined(code, language)).toBe(code);
    }
  });

  it('classifies python keywords, strings and comments', () => {
    const tokens = highlightCode('def x():\n    return "a"  # not', 'python');
    const kinds = tokens.map((token) => `${token.kind}:${token.text.trim()}`).filter((entry) => !entry.endsWith(':'));
    expect(kinds).toContain('keyword:def');
    expect(kinds).toContain('keyword:return');
    expect(kinds).toContain('string:"a"');
    expect(kinds).toContain('comment:# not');
  });

  it('treats SQL keywords case-insensitively', () => {
    const tokens = highlightCode('SeLeCt 1', 'sql');
    expect(tokens.some((token) => token.kind === 'keyword' && token.text === 'SeLeCt')).toBe(true);
  });

  it('never treats a keyword inside a string as a keyword', () => {
    const tokens = highlightCode('print("def class return")', 'python');
    expect(tokens.some((token) => token.kind === 'string' && token.text === '"def class return"')).toBe(true);
  });
});
