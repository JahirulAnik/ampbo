// Reads sketch text as tokens (words, numbers, texts and signs). preprocess.ts handles the # lines on top of this.

export type TokKind = 'num' | 'str' | 'char' | 'id' | 'op' | 'eof';

export interface Token {
  kind: TokKind;
  /** As written; for texts and characters without the quotes, with \n and friends already turned into one character. */
  text: string;
  /** Numeric value for num and char tokens. */
  value?: number;
  /** num tokens: written with a decimal point, exponent or f suffix. */
  float?: boolean;
  /** num tokens: the u and l letters written after the number, in small letters. */
  suffix?: string;
  /** num tokens: written as 0x..., 0b... or 0...: C++ may also make these unsigned. */
  based?: boolean;
  line: number;
  /** A space or a new line comes before it (only # in macros needs to know). */
  sp?: boolean;
  /** The #define it came out of, for error messages. */
  from?: string;
  /** Macros that are not used again on this token, so a macro never repeats itself forever. */
  hide?: ReadonlySet<string>;
}

/** A line that starts with #, without its comments and joined over lines that end with a backslash. */
export interface Directive {
  directive: string;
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

const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', e: '\x1b' };

export class Scanner {
  private i = 0;
  private lineStart = true;

  /** `macro`: reads the right side of a #define, where # and ## are signs. */
  constructor(
    private src: string,
    public line = 1,
    private macro = false,
  ) {}

  /** The next token or # line, or null at the end. */
  next(): Token | Directive | null {
    const { src } = this;
    let sp = false;
    for (;;) {
      const c = src[this.i];
      if (c === undefined) return null;
      if (c === '\n') {
        this.line++;
        this.i++;
        this.lineStart = true;
        sp = true;
      } else if (c === ' ' || c === '\t' || c === '\r' || (c === '\\' && /^\\\r?\n/.test(src.slice(this.i, this.i + 3)))) {
        this.i++;
        sp = true;
      } else if (c === '/' && src[this.i + 1] === '/') {
        while (this.i < src.length && src[this.i] !== '\n') this.i++;
      } else if (c === '/' && src[this.i + 1] === '*') {
        this.blockComment();
        sp = true;
      } else break;
    }
    const c = src[this.i];
    if (c === '#' && !this.macro && this.lineStart) return this.readDirective();
    this.lineStart = false;
    const t = this.token(c);
    if (sp) t.sp = true;
    return t;
  }

  /** Goes to the next # line without reading what is in between: code that #if switches off. */
  skipToDirective(): Directive | null {
    const { src } = this;
    this.lineStart = true;
    while (this.i < src.length) {
      const c = src[this.i];
      if (c === '\n') {
        this.line++;
        this.i++;
        this.lineStart = true;
      } else if (c === ' ' || c === '\t' || c === '\r') this.i++;
      else if (c === '/' && src[this.i + 1] === '/') while (this.i < src.length && src[this.i] !== '\n') this.i++;
      else if (c === '/' && src[this.i + 1] === '*') this.blockComment();
      else if (c === '#' && this.lineStart) return this.readDirective();
      else {
        this.lineStart = false;
        // a quoted text may hold // or /*
        const quoted = c === '"' || c === "'" ? /^(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])')/.exec(src.slice(this.i, this.i + 2000)) : null;
        this.i += quoted ? quoted[0].length : 1;
      }
    }
    return null;
  }

  private blockComment() {
    const { src } = this;
    const start = this.line;
    const end = src.indexOf('*/', this.i + 2);
    if (end < 0) throw new SimError('A comment that starts with /* is never closed with */.', start);
    for (let k = this.i; k < end; k++) if (src[k] === '\n') this.line++;
    this.i = end + 2;
  }

  private readDirective(): Directive {
    const { src } = this;
    const line = this.line;
    let out = '';
    while (this.i < src.length && src[this.i] !== '\n') {
      const c = src[this.i];
      const joined = c === '\\' ? /^\\\r?\n/.exec(src.slice(this.i, this.i + 3)) : null;
      if (joined) {
        this.i += joined[0].length;
        this.line++;
        out += ' ';
      } else if (c === '/' && src[this.i + 1] === '/') {
        while (this.i < src.length && src[this.i] !== '\n') this.i++;
      } else if (c === '/' && src[this.i + 1] === '*') {
        this.blockComment();
        out += ' ';
      } else {
        const quoted = c === '"' ? /^"(?:\\.|[^"\\\n])*"/.exec(src.slice(this.i, this.i + 2000)) : null;
        const piece = quoted ? quoted[0] : c;
        out += piece;
        this.i += piece.length;
      }
    }
    return { directive: out.trim(), line };
  }

  private token(c: string): Token {
    const { src, line } = this;
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[this.i + 1] ?? ''))) return this.number();
    // names (also Arduino binary constants like B1010, and raw texts R"(...)")
    if (/[A-Za-z_]/.test(c)) {
      const text = /^\w+/.exec(src.slice(this.i, this.i + 1000))![0];
      if (text === 'R' && src[this.i + 1] === '"') return this.rawText();
      this.i += text.length;
      if (/^B[01]{1,8}$/.test(text)) return { kind: 'num', text, value: parseInt(text.slice(1), 2), line };
      return { kind: 'id', text, line };
    }
    if (c === '"') return this.text();
    if (c === "'") return this.character();
    if (this.macro && c === '#') {
      const text = src[this.i + 1] === '#' ? '##' : '#';
      this.i += text.length;
      return { kind: 'op', text, line };
    }
    const op = OPS.find((o) => src.startsWith(o, this.i));
    if (op) {
      this.i += op.length;
      return { kind: 'op', text: op, line };
    }
    if (/[“”„‟«»]/.test(c)) throw new SimError(`${c} is a curly quote, copied from a web page or a document. Type a straight " instead.`, line);
    if (/[‘’‚‛´`]/.test(c)) throw new SimError(`${c} is a curly quote, copied from a web page or a document. Type a straight ' instead.`, line);
    if (/[\u00a0\u2000-\u200f\u2028\u2029\u202f\u3000\ufeff]/.test(c)) throw new SimError('There is an invisible character here, copied from a web page or a document. Delete the space and type it again.', line);
    throw new SimError(`Unexpected character "${c}"`, line);
  }

  private number(): Token {
    const { src, line } = this;
    const rest = src.slice(this.i, this.i + 400);
    const based = /^0(?:[xX][0-9a-fA-F']+|[bB][01']+)/.exec(rest);
    const m = based ?? /^(?:\d[\d']*\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(rest)!;
    let body = m[0].replace(/'+$/, '');
    const float = !based && /[.eE]/.test(body);
    const after = /^\w*/.exec(rest.slice(body.length))![0];
    const written = body + after;
    const digits = body.replace(/'/g, '');
    let value: number;
    let octal = false;
    if (based) value = parseInt(digits.slice(2), /^0x/i.test(digits) ? 16 : 2);
    else if (!float && /^0\d/.test(digits) && !/f/i.test(after)) {
      // a number that starts with 0 is in base 8, a trap for times and dates like 08
      if (/[89]/.test(digits)) throw new SimError(`${digits} starts with 0, so C++ reads it in base 8, where ${/9/.test(digits) ? '9' : '8'} is not a digit. Write ${Number(digits)}.`, line);
      value = parseInt(digits, 8);
      octal = true;
    } else value = parseFloat(digits);
    if (!/^(?:[uUlL]{0,3}|[fFlL])$/.test(after) || (based && /f/i.test(after))) throw new SimError(`"${written}" is not a number, and a name cannot start with a digit.`, line);
    if (/f/i.test(after)) {
      if (!float) throw new SimError(`A whole number cannot have an f behind it: write ${digits}.0f instead of ${written}.`, line);
    }
    body = written;
    this.i += written.length;
    const suffix = after.toLowerCase();
    return { kind: 'num', text: written, value, ...(float ? { float } : {}), ...(suffix ? { suffix } : {}), ...(based || octal ? { based: true } : {}), line };
  }

  /** One character of a text, with \n, \x41 and \101 worked out. */
  private escaped(): string {
    const { src } = this;
    if (src[this.i] !== '\\') return src[this.i++];
    const rest = src.slice(this.i + 1, this.i + 8);
    const hex = /^x([0-9a-fA-F]{1,2})/.exec(rest);
    const oct = /^[0-7]{1,3}/.exec(rest);
    const nl = /^\r?\n/.exec(rest);
    if (hex || oct || nl) {
      this.i += 1 + (hex ?? oct ?? nl)![0].length;
      if (nl) {
        this.line++;
        return '';
      }
      return String.fromCharCode((hex ? parseInt(hex[1], 16) : parseInt(oct![0], 8)) & 255);
    }
    this.i += 2;
    return ESC[rest[0]] ?? rest[0] ?? '';
  }

  private text(): Token {
    const { src, line } = this;
    this.i++;
    let s = '';
    while (src[this.i] !== '"') {
      if (this.i >= src.length || src[this.i] === '\n') throw new SimError('A text in "quotes" is missing its closing quote.', line);
      s += this.escaped();
    }
    this.i++;
    return { kind: 'str', text: s, line };
  }

  private rawText(): Token {
    const { src, line } = this;
    const open = /^R"([^()\\\s]{0,16})\(/.exec(src.slice(this.i, this.i + 20));
    const start = open ? this.i + open[0].length : 0;
    const end = open ? src.indexOf(`)${open[1]}"`, start) : -1;
    if (!open || end < 0) throw new SimError('A raw text looks like R"(the text)": its end is missing.', line);
    const s = src.slice(start, end).replace(/\r\n/g, '\n');
    for (const ch of s) if (ch === '\n') this.line++;
    this.i = end + open[1].length + 2;
    return { kind: 'str', text: s, line };
  }

  private character(): Token {
    const { src, line } = this;
    this.i++;
    const ch = src[this.i] === "'" || src[this.i] === undefined || src[this.i] === '\n' ? '' : this.escaped();
    if (!ch || src[this.i] !== "'") throw new SimError("A character in 'single quotes' must be exactly one character.", line);
    this.i++;
    return { kind: 'char', text: ch, value: ch.charCodeAt(0), line };
  }
}
