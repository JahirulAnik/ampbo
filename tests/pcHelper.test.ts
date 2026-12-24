// "Link my PC": the Windows helper tells the board what the PC knows (the song that plays, the time, its load).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { StudioEngine } from '../src/circuit/engine';
import { newProject, type StudioProject } from '../src/circuit/project';
import { helperFile, HELPER_NAME } from '../src/pc-link/helperFile';
import { infoLines, plainText, readHelper, readsPcLines, readWants, timeNow } from '../src/sim/pcInfo';
import { attachBoard, detachBoard, disconnectPc, fromHelper, getPcLink, linkMyPc, linkWith, setWants, startHelper, type Transport } from '../src/sim/pcLink';
import { removeItem, setItem } from '../src/storage';
import { SONG_SKETCH } from '../src/ui/bench/PcLink';
import { loadBoard, UNO } from './helpers';

const song = (title: string, artist = 'Nobody', playing = true) => JSON.stringify({ song: { title, artist, playing } });

describe('what the PC knows, as lines for the board', () => {
  it('text becomes plain letters, because displays know no others', () => {
    expect(plainText('Café – “Déjà Vu”')).toBe('Cafe - "Deja Vu"');
    expect(plainText('Müller & Straße…')).toBe('Muller & Strasse...');
    expect(plainText('  one\n two\tthree ')).toBe('one two three');
    expect(plainText('আমার সোনার বাংলা (Live)')).toBe('? (Live)');
    expect(plainText('Party 🎉🎉 time')).toBe('Party ? time');
    expect(plainText('x'.repeat(500))).toHaveLength(120);
  });

  it('only what changed is told, and only what is wanted', () => {
    const a = { song: { title: 'A', artist: 'X', playing: true }, time: '17:05', load: 20 };
    expect(infoLines({}, a, ['song', 'time', 'load'])).toEqual(['ARTIST=X', 'SONG=A', 'PLAYING=1', 'TIME=17:05', 'LOAD=20']);
    expect(infoLines({}, a, ['time'])).toEqual(['TIME=17:05']);
    expect(infoLines(a, { ...a, song: { ...a.song, playing: false } }, ['song', 'time'])).toEqual(['PLAYING=0']);
    expect(infoLines(a, a, ['song', 'time', 'load'])).toEqual([]);
  });

  it('strange messages of the helper do no harm', () => {
    for (const bad of ['', 'x', 'null', '1', '[]', '{}', '{"hello":1}', '{"song":5}', '{"load":"9"}']) expect(readHelper(bad)).toBeNull();
    expect(readHelper('{"song":{"title":5}}')).toEqual({ song: { title: '5', artist: '', playing: false } });
    expect(readHelper('{"load":250.4}')).toEqual({ load: 100 });
  });

  it('notices code that does not read the lines', () => {
    expect(readsPcLines(SONG_SKETCH)).toBe(true);
    expect(readsPcLines('if (key == "TIME") show(value);')).toBe(true);
    // made for a program of the user's own, with other messages
    expect(readsPcLines('if (line.startsWith("SONG|")) show(line.substring(5));')).toBe(false);
    expect(readsPcLines('void setup() {} void loop() {} // SONG=')).toBe(false);
  });

  it('remembers what was ticked', () => {
    expect(readWants(null)).toEqual(['song', 'time']);
    expect(readWants('broken')).toEqual(['song', 'time']);
    expect(readWants('["load","files","song"]')).toEqual(['song', 'load']);
    expect(readWants('[]')).toEqual([]);
    expect(timeNow(new Date(2026, 0, 1, 7, 5))).toBe('07:05');
  });
});

describe('Link my PC', () => {
  let asked: string[];
  const helper = (): Transport => ({ send: (x) => void asked.push(x), close: () => undefined });
  /** What the running board got. */
  function startBoard(code: string, more: Partial<StudioProject> = {}) {
    const eng = new StudioEngine({ ...newProject(UNO), ...more }, loadBoard(UNO));
    expect(eng.start(code)).toBeNull();
    attachBoard(eng.sim!.rt);
    return eng;
  }
  const runFor = (eng: StudioEngine, ms: number) => {
    for (let t = 0; t < ms; t += 20) eng.step(20);
    expect(eng.sim!.error).toBeNull();
  };
  const ECHO = `void setup() { Serial.begin(9600); } void loop() { if (Serial.available()) { Serial.println(Serial.readStringUntil('\\n')); } }`;
  const got = (eng: StudioEngine) => eng.sim!.rt.serialOut.trim().split(/\r?\n/).filter(Boolean);

  beforeEach(() => {
    asked = [];
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 17, 5, 58) });
    setWants(['song', 'time']);
  });
  afterEach(() => {
    detachBoard();
    disconnectPc();
    vi.useRealTimers();
  });

  it('a board that starts gets everything, a running one only the news', () => {
    linkWith(helper(), 'helper');
    expect(asked).toEqual(['{"want":["song"]}']);
    fromHelper('{"hello":1}');
    fromHelper(song('First'));
    expect(getPcLink().dropped).toBe(0);
    const eng = startBoard(ECHO);
    runFor(eng, 200);
    expect(got(eng)).toEqual(['ARTIST=Nobody', 'SONG=First', 'PLAYING=1', 'TIME=17:05']);
    fromHelper(song('Second'));
    fromHelper(song('Second', 'Nobody', false));
    vi.advanceTimersByTime(3000);
    runFor(eng, 200);
    expect(got(eng).slice(4)).toEqual(['SONG=Second', 'PLAYING=0', 'TIME=17:06']);
  });

  it('what is not ticked is not asked and not told', () => {
    setWants(['load']);
    linkWith(helper(), 'helper');
    const eng = startBoard(ECHO);
    fromHelper(song('Secret'));
    fromHelper('{"load":12}');
    setWants(['time', 'load']);
    vi.advanceTimersByTime(1000);
    runFor(eng, 200);
    expect(asked).toEqual(['{"want":["load"]}', '{"want":["load"]}']);
    expect(got(eng)).toEqual(['LOAD=12', 'TIME=17:05']);
    expect(JSON.stringify(getPcLink().info)).not.toContain('Secret');
  });

  it('what the board prints is not sent to the helper, and nothing comes after the link is closed', () => {
    linkWith(helper(), 'helper');
    const eng = startBoard(ECHO);
    fromHelper(song('A'));
    runFor(eng, 200);
    vi.advanceTimersByTime(500);
    expect(asked).toHaveLength(1);
    disconnectPc();
    const before = got(eng).length;
    vi.advanceTimersByTime(120_000);
    runFor(eng, 200);
    expect(got(eng)).toHaveLength(before);
    expect(getPcLink()).toMatchObject({ status: 'off', info: {} });
  });

  it('the example code shows the song on an LCD', () => {
    linkWith(helper(), 'helper');
    const w = (pin: string, term: string, i: number) => ({ id: `w${i}`, a: { pin }, b: { part: 'LCD1', term }, color: '#000' });
    const eng = startBoard(SONG_SKETCH, {
      parts: [{ id: 'LCD1', type: 'lcd1602', x: 0, y: 0, rot: 0, props: { address: 39 } }],
      wires: [w('5V', 'vcc', 1), w('GND1', 'gnd', 2), w('A4', 'sda', 3), w('A5', 'scl', 4)],
    });
    const screen = () => eng.lcdScreen('LCD1')!.rows.join('|');
    runFor(eng, 200);
    expect(screen()).toContain('Waiting for PC');
    fromHelper(song('A Very Long Song Name', 'Beyoncé'));
    runFor(eng, 200);
    expect(screen()).toContain('A Very Long Song');
    expect(screen()).toContain('Beyonce ');
    fromHelper(song('Hey', 'Beyoncé'));
    runFor(eng, 200);
    expect(screen()).toContain('Hey             ');
  });
});

describe('the helper answers by its name', () => {
  /** A pretend browser on Windows: remembers what is opened. */
  class Socket {
    static readonly OPEN = 1;
    static last: Socket;
    readyState = 1;
    protocol = '';
    onopen?: () => void;
    constructor(
      readonly url: string,
      readonly names: string[],
    ) {
      Socket.last = this;
    }
    send() {}
    close() {}
    answer(name: string) {
      this.protocol = name;
      this.onopen?.();
    }
  }
  afterEach(() => {
    disconnectPc();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('one from before the app was renamed keeps working, until a new one takes its place', () => {
    vi.useFakeTimers();
    const KEY = 'board-explorer:pc-link-helper';
    const opened: string[] = [];
    vi.stubGlobal('WebSocket', Socket);
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
    vi.stubGlobal('document', { createElement: () => ({ remove: () => undefined }), body: { append: (frame: { src: string }) => void opened.push(frame.src) } });
    const link = (answer: string) => {
      linkMyPc();
      expect(Socket.last.names).toEqual(['ampbo-link', 'diodebench-link']);
      Socket.last.answer(answer);
      expect(getPcLink()).toMatchObject({ status: 'on', setup: false });
      startHelper();
      return opened.at(-1);
    };

    removeItem(KEY);
    linkMyPc();
    expect(getPcLink().setup).toBe(true); // this browser knows no helper yet
    setItem(KEY, '1'); // linked by a version with the old name
    linkMyPc();
    expect(getPcLink().setup).toBe(false);
    expect(link('diodebench-link')).toBe('diodebench-link:start');
    expect(link('ampbo-link')).toBe('ampbo-link:start');
    linkMyPc();
    expect(getPcLink().setup).toBe(false);
  });
});

describe('the helper file', () => {
  const script = readFileSync('src/pc-link/helper.ps1', 'utf8');

  it('is one file for Windows, made for one web page', () => {
    const file = helperFile(script, 'https://ampbo.example');
    expect(HELPER_NAME).toMatch(/\.cmd$/);
    expect(file.startsWith('<# :')).toBe(true); // cmd skips this line, PowerShell skips up to #>
    expect(file.indexOf('#>')).toBeLessThan(file.indexOf('$Site ='));
    expect(file).toContain("$Site = 'https://ampbo.example'");
    expect(file.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(file).toMatch(/^[\x20-\x7e\r\n]+$/); // every Windows reads plain letters the same
  });

  it('refuses an address that could smuggle in other commands', () => {
    for (const bad of ["https://a.b'; calc", 'file:///C:/x', 'null', 'https://a.b/c', 'https://a.b\nx']) expect(() => helperFile(script, bad)).toThrow(/does not work/);
  });
});
