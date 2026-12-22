// "Link my PC": what the PC can tell the board, and the lines the board gets for it.

/** What the user can tick. */
export const WANTS = ['song', 'time', 'load'] as const;
export type Want = (typeof WANTS)[number];

export interface PcInfo {
  song?: { title: string; artist: string; playing: boolean };
  /** For example 17:05 */
  time?: string;
  /** How busy the PC is, 0 to 100 % */
  load?: number;
}

/** The saved choice. At first: the song and the time. */
export function readWants(saved: string | null): Want[] {
  try {
    const list: unknown = JSON.parse(saved ?? '');
    if (Array.isArray(list)) return WANTS.filter((w) => list.includes(w));
  } catch {
    // nothing saved yet
  }
  return ['song', 'time'];
}

const LETTERS: Record<string, string> = { ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i', '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '•': '*', '×': 'x' };
/** Displays know only plain letters: "Café" becomes "Cafe", and words in other alphabets become one "?". */
export function plainText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}|\u200b|\u200c|\u200d|\ufe0f/gu, '')
    .replace(/[^\x20-\x7e]/gu, (c) => LETTERS[c] ?? (/\s/.test(c) ? ' ' : '\u0000'))
    .replace(/\u0000+(?: +\u0000+)*/g, '?')
    .replace(/ +/g, ' ')
    .trim()
    .slice(0, 120);
}

/** What the board gets for one thing, in the order it arrives: the song's name comes after its artist. */
function linesFor(info: PcInfo, want: Want): string[] {
  if (want === 'song' && info.song) return [`ARTIST=${plainText(info.song.artist)}`, `SONG=${plainText(info.song.title)}`, `PLAYING=${info.song.playing ? 1 : 0}`];
  if (want === 'time' && info.time) return [`TIME=${info.time}`];
  if (want === 'load' && info.load !== undefined) return [`LOAD=${info.load}`];
  return [];
}
/** The lines that are new since `before`. */
export function infoLines(before: PcInfo, now: PcInfo, wants: readonly Want[]): string[] {
  return wants.flatMap((w) => {
    const old = linesFor(before, w);
    return linesFor(now, w).filter((l) => !old.includes(l));
  });
}

/** The sketch looks for one of these lines, as in line.startsWith("SONG=") or key == "SONG". */
export function readsPcLines(code: string): boolean {
  return /"(SONG|ARTIST|PLAYING|TIME|LOAD)(=|")/.test(code);
}

/** Reads a message of the helper: {"song":{"title":"","artist":"","playing":true}} or {"load":12}. */
export function readHelper(text: string): PcInfo | null {
  let m: { song?: { title?: unknown; artist?: unknown; playing?: unknown }; load?: unknown } | null;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  const info: PcInfo = {};
  if (m.song && typeof m.song === 'object') info.song = { title: String(m.song.title ?? ''), artist: String(m.song.artist ?? ''), playing: m.song.playing === true };
  if (typeof m.load === 'number') info.load = Math.max(0, Math.min(100, Math.round(m.load)));
  return Object.keys(info).length ? info : null;
}

export function timeNow(d = new Date()): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
