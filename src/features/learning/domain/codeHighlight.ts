export type CodeTokenKind =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'number'
  | 'comment'
  | 'function'
  | 'tag'
  | 'attr'
  | 'operator';

export interface CodeToken {
  readonly text: string;
  readonly kind: CodeTokenKind;
}

type Language = 'python' | 'javascript' | 'sql' | 'html' | 'css' | 'json' | 'plain';

interface Rule {
  readonly kind: CodeTokenKind | 'ident';
  readonly re: RegExp;
}

const PY_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue',
  'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in',
  'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with',
  'yield', 'match', 'case',
]);

const JS_KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'do', 'break',
  'continue', 'class', 'extends', 'new', 'this', 'typeof', 'instanceof', 'true', 'false', 'null',
  'undefined', 'async', 'await', 'import', 'export', 'from', 'default', 'try', 'catch', 'finally',
  'throw', 'switch', 'case', 'yield', 'of', 'in', 'void', 'delete', 'static', 'interface', 'type',
]);

const SQL_KEYWORDS = new Set([
  'select', 'from', 'where', 'join', 'left', 'right', 'inner', 'outer', 'on', 'group', 'by',
  'having', 'order', 'limit', 'offset', 'insert', 'into', 'values', 'update', 'set', 'delete',
  'create', 'table', 'primary', 'key', 'foreign', 'references', 'not', 'null', 'unique', 'default',
  'and', 'or', 'as', 'distinct', 'count', 'sum', 'avg', 'min', 'max', 'begin', 'commit', 'rollback',
  'transaction', 'pragma', 'case', 'when', 'then', 'else', 'end', 'exists', 'with', 'conflict',
]);

function normalizeLanguage(language: string): Language {
  switch (language.trim().toLowerCase()) {
    case 'python':
    case 'py':
      return 'python';
    case 'js':
    case 'javascript':
    case 'ts':
    case 'typescript':
    case 'jsx':
    case 'tsx':
      return 'javascript';
    case 'sql':
    case 'postgresql':
    case 'sqlite':
      return 'sql';
    case 'html':
    case 'xml':
    case 'svg':
      return 'html';
    case 'css':
    case 'scss':
      return 'css';
    case 'json':
      return 'json';
    default:
      return 'plain';
  }
}

const WHITESPACE: Rule = { kind: 'plain', re: /\s+/y };
const NUMBER: Rule = { kind: 'number', re: /\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\b/y };
const IDENT_PY: Rule = { kind: 'ident', re: /[A-Za-z_][A-Za-z0-9_]*/y };

const RULES: Record<Language, readonly Rule[]> = {
  python: [
    { kind: 'comment', re: /#[^\n]*/y },
    {
      kind: 'string',
      re: /(?:[frb]|fr|rf)?("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/iy,
    },
    WHITESPACE,
    NUMBER,
    IDENT_PY,
  ],
  javascript: [
    { kind: 'comment', re: /\/\/[^\n]*/y },
    { kind: 'comment', re: /\/\*[\s\S]*?\*\//y },
    {
      kind: 'string',
      re: /`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/y,
    },
    WHITESPACE,
    NUMBER,
    IDENT_PY,
  ],
  sql: [
    { kind: 'comment', re: /--[^\n]*/y },
    { kind: 'comment', re: /\/\*[\s\S]*?\*\//y },
    { kind: 'string', re: /'(?:''|\\.|[^'\\])*'/y },
    WHITESPACE,
    NUMBER,
    IDENT_PY,
  ],
  html: [
    { kind: 'comment', re: /<!--[\s\S]*?-->/y },
    { kind: 'tag', re: /<\/?[A-Za-z][A-Za-z0-9-]*/y },
    { kind: 'attr', re: /[A-Za-z][A-Za-z0-9-]*(?=\s*=)/y },
    { kind: 'string', re: /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/y },
    WHITESPACE,
    { kind: 'ident', re: /[A-Za-z_][A-Za-z0-9_-]*/y },
    { kind: 'operator', re: /[=/<>]/y },
  ],
  css: [
    { kind: 'comment', re: /\/\*[\s\S]*?\*\//y },
    { kind: 'string', re: /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/y },
    { kind: 'attr', re: /[A-Za-z-]+(?=\s*:)/y },
    { kind: 'number', re: /#[0-9A-Fa-f]{3,8}\b/y },
    { kind: 'number', re: /\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms|fr)?\b/y },
    WHITESPACE,
    { kind: 'ident', re: /[A-Za-z_-][A-Za-z0-9_-]*/y },
    { kind: 'operator', re: /[{}:;(),.]/y },
  ],
  json: [
    { kind: 'string', re: /"(?:\\.|[^"\\])*"/y },
    WHITESPACE,
    { kind: 'number', re: /-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/y },
    { kind: 'keyword', re: /\b(?:true|false|null)\b/y },
    { kind: 'operator', re: /[{}[\],:]/y },
  ],
  plain: [WHITESPACE, IDENT_PY],
};

function keywordSet(language: Language): Set<string> | null {
  if (language === 'python') return PY_KEYWORDS;
  if (language === 'javascript') return JS_KEYWORDS;
  if (language === 'sql') return SQL_KEYWORDS;
  return null;
}

function classifyIdent(language: Language, text: string, next: string | undefined): CodeTokenKind {
  const keywords = keywordSet(language);
  if (keywords) {
    const probe = language === 'sql' ? text.toLowerCase() : text;
    if (keywords.has(probe)) return 'keyword';
  }
  if (next === '(') return 'function';
  return 'plain';
}

/** Dependency-free tokenizer used for lesson code blocks; output concatenates to the original source. */
export function highlightCode(code: string, language: string): readonly CodeToken[] {
  const lang = normalizeLanguage(language);
  const rules = RULES[lang];
  const tokens: CodeToken[] = [];
  let index = 0;

  while (index < code.length) {
    let matched = false;
    for (const rule of rules) {
      rule.re.lastIndex = index;
      const match = rule.re.exec(code);
      if (match && match.index === index && match[0].length > 0) {
        const text = match[0];
        const kind = rule.kind === 'ident'
          ? classifyIdent(lang, text, code[index + text.length])
          : rule.kind;
        tokens.push({ text, kind });
        index += text.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      tokens.push({ text: code[index]!, kind: 'plain' });
      index += 1;
    }
  }

  const merged: CodeToken[] = [];
  for (const token of tokens) {
    const last = merged[merged.length - 1];
    if (last && last.kind === token.kind) {
      merged[merged.length - 1] = { text: last.text + token.text, kind: last.kind };
    } else {
      merged.push(token);
    }
  }
  return merged;
}
