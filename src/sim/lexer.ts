// Tokenizer for the Arduino C++ subset the simulator runs.

export type TokKind = 'num' | 'str' | 'char' | 'id' | 'op' | 'eof';

export interface Token {
  kind: TokKind;
  text: string;
  /** Numeric value for num and char tokens. */
  value?: number;
  /** num tokens: written with a decimal point, exponent or f suffix. */
  float?: boolean;
  line: number;
}

export class SimError extends Error {
  constructor(
    message: string,
    public line: number,
  ) {
    super(message);
  }
}

const OPS = [
  '<<=', '>>=', '...',
  '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '->', '::',
  '+', '-', '*', '/', '%', '=', '<', '>', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}',
];

/** Far more than any real sketch needs; stops #defines that multiply each other. */
const MAX_TOKENS = 200_000;

const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', "'": "'", '"': '"' };

export interface Lexed {
  tokens: Token[];
  includes: { name: string; line: number }[];
}

/** Turns source text into tokens. #include lines are collected; #define NAME value is expanded. */
export function lex(src: string): Lexed {
  const tokens: Token[] = [];
  const includes: { name: string; line: number }[] = [];
  const defines = new Map<string, Token[]>();
  let i = 0;
  let line = 1;
  const n = src.length;
  let lineStart = true;

  const push = (t: Token) => {
    if (tokens.length > MAX_TOKENS) throw new SimError('This sketch is too big for the simulator.', t.line);
    if (t.kind === 'id' && defines.has(t.text)) {
      for (const d of defines.get(t.text)!) tokens.push({ ...d, line: t.line });
    } else tokens.push(t);
  };

  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      lineStart = true;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    if (c === '#' && lineStart) {
      let end = i;
      while (end < n && src[end] !== '\n') end++;
      const directive = src.slice(i, end).trim();
      const inc = /^#\s*include\s*[<"]([^>"]+)[>"]/.exec(directive);
      const def = /^#\s*define\s+([A-Za-z_]\w*)\s*(.*)$/.exec(directive);
      if (inc) includes.push({ name: inc[1], line });
      else if (def) {
        if (def[2].startsWith('(')) throw new SimError(`#define with parameters (macros) is not supported: use a function instead.`, line);
        const body = def[2].replace(/\/\/.*$/, '').trim();
        defines.set(def[1], body ? lex(body).tokens.filter((t) => t.kind !== 'eof') : []);
      } else if (!/^#\s*(pragma|ifdef|ifndef|endif|if|else|undef)\b/.test(directive)) {
        throw new SimError(`Unknown preprocessor line: ${directive}`, line);
      }
      i = end;
      continue;
    }
    lineStart = false;

    // numbers
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let j = i;
      let value: number;
      let float = false;
      if (c === '0' && /[xX]/.test(src[i + 1] ?? '')) {
        j = i + 2;
        while (/[0-9a-fA-F]/.test(src[j] ?? '')) j++;
        value = parseInt(src.slice(i + 2, j), 16);
      } else if (c === '0' && /[bB]/.test(src[i + 1] ?? '')) {
        j = i + 2;
        while (/[01]/.test(src[j] ?? '')) j++;
        value = parseInt(src.slice(i + 2, j), 2);
      } else {
        while (/[0-9]/.test(src[j] ?? '')) j++;
        if (src[j] === '.') {
          float = true;
          j++;
          while (/[0-9]/.test(src[j] ?? '')) j++;
        }
        if (/[eE]/.test(src[j] ?? '') && /[-+0-9]/.test(src[j + 1] ?? '')) {
          float = true;
          j += 2;
          while (/[0-9]/.test(src[j] ?? '')) j++;
        }
        value = parseFloat(src.slice(i, j));
      }
      while (/[uUlLfF]/.test(src[j] ?? '')) {
        if (/[fF]/.test(src[j])) float = true;
        j++;
      }
      push({ kind: 'num', text: src.slice(i, j), value, float, line });
      i = j;
      continue;
    }
    // identifiers (also Arduino binary constants like B1010)
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (/\w/.test(src[j] ?? '')) j++;
      const text = src.slice(i, j);
      if (/^B[01]{1,8}$/.test(text)) push({ kind: 'num', text, value: parseInt(text.slice(1), 2), line });
      else push({ kind: 'id', text, line });
      i = j;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let s = '';
      while (j < n && src[j] !== '"') {
        if (src[j] === '\n') throw new SimError('A text in "quotes" is missing its closing quote.', line);
        if (src[j] === '\\') {
          s += ESC[src[j + 1]] ?? src[j + 1];
          j += 2;
        } else s += src[j++];
      }
      if (j >= n) throw new SimError('A text in "quotes" is missing its closing quote.', line);
      // Adjacent string literals join, as in C.
      const prev = tokens[tokens.length - 1];
      if (prev?.kind === 'str') prev.text += s;
      else push({ kind: 'str', text: s, line });
      i = j + 1;
      continue;
    }
    if (c === "'") {
      let j = i + 1;
      let ch = src[j];
      if (ch === '\\') {
        ch = ESC[src[j + 1]] ?? src[j + 1];
        j += 2;
      } else j++;
      if (src[j] !== "'") throw new SimError("A character in 'single quotes' must be exactly one character.", line);
      push({ kind: 'char', text: ch, value: ch.charCodeAt(0), line });
      i = j + 1;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new SimError(`Unexpected character "${c}"`, line);
    push({ kind: 'op', text: op, line });
    i += op.length;
  }
  tokens.push({ kind: 'eof', text: '', line });
  return { tokens, includes };
}
