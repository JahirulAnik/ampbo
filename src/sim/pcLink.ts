import { useSyncExternalStore } from 'react';
import { getItem, setItem } from '../storage';
import { infoLines, readHelper, readWants, timeNow, WANTS, type PcInfo, type Want } from './pcInfo';
// The PC link: the board in Ampbo talks to the learner's real PC, like a board on a USB cable.
// Everything the sketch prints with Serial.print() goes to the PC; what the PC sends arrives in Serial.read().
// Three ways to connect:
//  - helper: "Link my PC". A small Windows program (src/pc-link) tells what the PC knows: the song that plays and its load.
//    The board gets it as lines like SONG=... and TIME=..., see pcInfo.ts.
//  - socket: a program on the PC runs a small WebSocket server (ws://localhost:8765); Ampbo connects to it.
//    One message per line from the board; every message from the program arrives as bytes (UTF-8, like a real port).
//  - serial: a COM port through Web Serial (Chrome, Edge): a USB-serial adapter or a virtual COM port pair,
//    so programs like the Arduino IDE Serial Monitor see the board as a COM port.

export type LinkKind = 'helper' | 'socket' | 'serial';
export interface LinkState {
  /** off; connecting; waiting: no program answers yet, trying again; on: connected. */
  status: 'off' | 'connecting' | 'waiting' | 'on';
  kind: LinkKind;
  url: string;
  baud: number;
  /** What the COM port is, if one is in use. */
  port?: string;
  error?: string;
  /** Lines (socket) or characters (COM port) sent to the PC since connecting. */
  toPc: number;
  /** Messages (socket) or byte chunks (COM port) received from the PC. */
  fromPc: number;
  lastFromPc?: string;
  /** Messages from the PC that arrived while the board was off (lost, as on a real board). */
  dropped: number;
  /** Link my PC: what the board wants to know, and what the PC said last. */
  wants: Want[];
  info: PcInfo;
  /** Link my PC: the helper must be downloaded and opened first. */
  setup: boolean;
}

/** The parts of a running sketch the link uses (the simulator's Runtime has them). */
export interface LinkedBoard {
  serialIn: number[];
  usbTap: ((text: string) => void) | null;
}

/** A connection to the PC. */
export interface Transport {
  send(text: string): void;
  close(): void;
}

export const DEFAULT_URL = 'ws://localhost:8765';
const URL_KEY = 'board-explorer:pc-link-url';
const HELPER_URL = 'ws://localhost:28765';
const HELPER_PROTOCOL = 'ampbo-link';
/** The name of helpers from before the app was renamed: they keep working. */
const OLD_PROTOCOL = 'diodebench-link';
/** Which helper this browser was linked with: 1 is one with the old name. */
const HELPER_KEY = 'board-explorer:pc-link-helper';
const WANTS_KEY = 'board-explorer:pc-link-wants';
/** The helper is for Windows only. */
export const helperSupported = () => typeof navigator !== 'undefined' && /Windows NT/.test(navigator.userAgent);
/** The helper was linked before in this browser: a click is enough. */
export const helperReady = () => helperSupported() && ['1', '2'].includes(getItem(HELPER_KEY) ?? '');
const encoder = new TextEncoder();
const decoder = new TextDecoder();

let state: LinkState = {
  status: 'off',
  kind: helperSupported() ? 'helper' : 'socket',
  url: getItem(URL_KEY) || DEFAULT_URL,
  baud: 9600,
  toPc: 0,
  fromPc: 0,
  dropped: 0,
  wants: readWants(getItem(WANTS_KEY)),
  info: {},
  setup: false,
};
const listeners = new Set<() => void>();
function set(patch: Partial<LinkState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
export const getPcLink = () => state;
export function usePcLink(): LinkState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getPcLink,
  );
}

// counters change with every line: the UI hears about them at most a few times a second
const counts = { toPc: 0, fromPc: 0, dropped: 0, last: undefined as string | undefined };
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
function notifySoon() {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    set({ toPc: counts.toPc, fromPc: counts.fromPc, dropped: counts.dropped, lastFromPc: counts.last });
  }, 200);
}
function resetCounts() {
  if (notifyTimer) clearTimeout(notifyTimer);
  notifyTimer = null;
  counts.toPc = counts.fromPc = counts.dropped = 0;
  counts.last = undefined;
  set({ toPc: 0, fromPc: 0, dropped: 0, lastFromPc: undefined });
}

// ---------- the board ----------

let board: LinkedBoard | null = null;
let transport: Transport | null = null;
let line = '';
let lineTimer: ReturnType<typeof setTimeout> | null = null;
let chunk = '';
let chunkTimer: ReturnType<typeof setTimeout> | null = null;

/** From the board to the PC: whole lines over a socket, the plain stream over a COM port. */
function fromBoard(text: string) {
  const t = transport;
  // the helper only tells, it does not listen to the board
  if (!t || state.status !== 'on' || state.kind === 'helper') return;
  if (state.kind === 'serial') {
    chunk += text;
    counts.toPc += text.length;
    chunkTimer ??= setTimeout(() => {
      chunkTimer = null;
      if (chunk && transport) transport.send(chunk);
      chunk = '';
    }, 10);
  } else {
    line += text;
    for (let i = line.indexOf('\n'); i >= 0; i = line.indexOf('\n')) {
      t.send(line.slice(0, i + 1));
      line = line.slice(i + 1);
      counts.toPc++;
    }
    if (lineTimer) clearTimeout(lineTimer);
    lineTimer = null;
    // a line without its end: send it anyway after a moment
    if (line)
      lineTimer = setTimeout(() => {
        lineTimer = null;
        if (line && transport) {
          transport.send(line);
          counts.toPc++;
          notifySoon();
        }
        line = '';
      }, 250);
  }
  notifySoon();
}

/** From the PC to the board: the bytes arrive in Serial.read(). Text from a socket is sent as UTF-8, like a real port. */
export function deliver(bytes: Uint8Array, preview: string) {
  if (!board) {
    counts.dropped++;
    notifySoon();
    return;
  }
  for (const b of bytes) board.serialIn.push(b);
  counts.fromPc++;
  const p = preview.replace(/\s+$/, '');
  counts.last = p.length > 60 ? `${p.slice(0, 57)}…` : p;
  notifySoon();
}

/** Called when the sketch starts running. */
export function attachBoard(b: LinkedBoard) {
  board = b;
  line = '';
  chunk = '';
  b.usbTap = fromBoard;
  // a board that starts gets everything the PC knows
  if (state.kind === 'helper' && state.status === 'on') tellBoard(infoLines({}, state.info, state.wants));
}
/** Called when the sketch stops. */
export function detachBoard() {
  if (board) board.usbTap = null;
  board = null;
  if (lineTimer) clearTimeout(lineTimer);
  lineTimer = null;
  // the last unfinished line still goes out
  if (line && transport && state.status === 'on') transport.send(line);
  line = '';
}

// ---------- connecting ----------

let wanted: LinkKind | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let helperTimers: ReturnType<typeof setTimeout>[] = [];
let clockTimer: ReturnType<typeof setInterval> | null = null;

function closeTransport() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  for (const timer of helperTimers) clearTimeout(timer);
  helperTimers = [];
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = null;
  const t = transport;
  transport = null;
  t?.close();
}

/** For tests: use any transport (a socket or port that is already open). */
export function linkWith(t: Transport, kind: LinkKind = 'socket') {
  closeTransport();
  transport = t;
  wanted = kind;
  resetCounts();
  set({ kind, status: 'on', error: undefined });
  if (kind === 'helper') helperOn();
}

// ---------- Link my PC ----------

function tellBoard(lines: string[]) {
  if (!board) return; // it gets everything when it starts
  for (const l of lines) deliver(encoder.encode(`${l}\n`), l);
}
/** The PC knows something new: the board gets the lines that changed. */
function news(info: PcInfo) {
  const before = state.info;
  const next = { ...before, ...info };
  const lines = infoLines(before, next, state.wants);
  if (!lines.length) return;
  set({ info: next });
  tellBoard(lines);
}
/** A message of the helper. */
export function fromHelper(text: string) {
  const info = readHelper(text);
  if (info) news(info);
}
function askHelper() {
  // the time needs no helper: this page has a clock too
  transport?.send(JSON.stringify({ want: state.wants.filter((w) => w !== 'time') }));
}
function helperOn(protocol = HELPER_PROTOCOL) {
  for (const timer of helperTimers) clearTimeout(timer);
  helperTimers = [];
  setItem(HELPER_KEY, protocol === OLD_PROTOCOL ? '1' : '2');
  set({ status: 'on', setup: false, error: undefined, info: {} });
  askHelper();
  news({ time: timeNow() });
  clockTimer ??= setInterval(() => news({ time: timeNow() }), 1000);
}

/** Chooses what the PC tells the board. */
export function setWants(wants: Want[]) {
  const sorted = WANTS.filter((w) => wants.includes(w));
  const added = sorted.filter((w) => !state.wants.includes(w));
  setItem(WANTS_KEY, JSON.stringify(sorted));
  set({ wants: sorted });
  if (state.kind !== 'helper' || state.status !== 'on') return;
  askHelper();
  // what is known already is told at once
  tellBoard(infoLines({}, state.info, added));
}

/** Starts the helper through its own kind of link. The browser asks the user first. */
export function startHelper() {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.src = `${getItem(HELPER_KEY) === '1' ? OLD_PROTOCOL : HELPER_PROTOCOL}:start`;
  document.body.append(frame);
  setTimeout(() => frame.remove(), 5000);
}

/** "Link my PC": connects to the helper, starts it if needed, or shows how to set it up. Must run from a click. */
export function linkMyPc() {
  closeTransport();
  wanted = 'helper';
  resetCounts();
  const ready = helperReady();
  set({ kind: 'helper', status: 'connecting', setup: !ready, error: undefined, port: undefined, info: {} });
  openHelper();
  if (!ready) return;
  // a helper that runs already answers at once
  helperTimers.push(setTimeout(startHelper, 700));
  helperTimers.push(
    setTimeout(() => set({ setup: true, error: 'The helper did not start. If your browser asked to open it, allow it. Or set it up again:' }), 15_000),
  );
}

function openHelper() {
  const ws = new WebSocket(HELPER_URL, [HELPER_PROTOCOL, OLD_PROTOCOL]);
  let wasOpen = false;
  const t: Transport = {
    send: (text) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(text);
    },
    close: () => {
      ws.onclose = null;
      ws.onmessage = null;
      ws.close();
    },
  };
  transport = t;
  ws.onopen = () => {
    if (transport !== t) return;
    wasOpen = true;
    helperOn(ws.protocol);
  };
  ws.onmessage = (e: MessageEvent) => {
    if (transport === t && typeof e.data === 'string') fromHelper(e.data);
  };
  ws.onclose = () => {
    if (transport !== t) return;
    transport = null; // the timers go on: the helper may still be starting
    if (wanted !== 'helper') return;
    if (wasOpen) {
      wanted = null;
      closeTransport();
      set({ status: 'off', info: {}, error: 'The link was closed on your PC. Press Link my PC to start it again.' });
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (wanted === 'helper' && !transport) openHelper();
    }, 1000);
  };
}

/** Connects to a program on the PC that runs a WebSocket server. Keeps trying while the program is not running yet. */
export function connectSocket(url = state.url) {
  const u = url.trim();
  if (!/^wss?:\/\/[^\s/]+/i.test(u)) {
    set({ error: 'The address starts with ws:// (or wss://), for example ws://localhost:8765.' });
    return;
  }
  closeTransport();
  wanted = 'socket';
  setItem(URL_KEY, u);
  resetCounts();
  set({ kind: 'socket', url: u, status: 'connecting', error: undefined, port: undefined });
  openSocket(u);
}

function openSocket(url: string) {
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch (e) {
    wanted = null;
    set({ status: 'off', error: `This address does not work: ${(e as Error).message}` });
    return;
  }
  ws.binaryType = 'arraybuffer';
  let wasOpen = false;
  const t: Transport = {
    send: (text) => {
      // a sketch that prints without pause must not flood the PC
      if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 1_000_000) ws.send(text);
    },
    close: () => {
      ws.onclose = null;
      ws.onmessage = null;
      ws.close();
    },
  };
  transport = t;
  ws.onopen = () => {
    if (transport !== t) return;
    wasOpen = true;
    set({ status: 'on', error: undefined });
  };
  ws.onmessage = (e: MessageEvent) => {
    if (transport !== t) return;
    if (typeof e.data === 'string') deliver(encoder.encode(e.data), e.data);
    else {
      const bytes = new Uint8Array(e.data as ArrayBuffer);
      deliver(bytes, decoder.decode(bytes));
    }
  };
  ws.onclose = () => {
    if (transport !== t) return;
    transport = null;
    if (wanted !== 'socket') return;
    set({
      status: 'waiting',
      error: wasOpen
        ? 'Your PC program closed the connection. Ampbo connects again when it is back.'
        : 'No program answers at this address yet. Start your PC program: Ampbo keeps trying.',
    });
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (wanted === 'socket' && !transport) openSocket(url);
    }, 2000);
  };
}

interface SerialPortLike {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
}
export const comPortsSupported = () => typeof navigator !== 'undefined' && 'serial' in navigator;

/** Connects through a COM port (Chrome and Edge; must run from a click). */
export async function connectSerial(baud: number) {
  const serial = (navigator as unknown as { serial?: { requestPort(): Promise<SerialPortLike> } }).serial;
  if (!serial) {
    set({ error: 'This browser cannot use COM ports. Use Chrome or Edge on a computer.' });
    return;
  }
  let port: SerialPortLike;
  try {
    port = await serial.requestPort();
  } catch (e) {
    if ((e as Error).name !== 'NotFoundError') set({ error: `No COM port chosen: ${(e as Error).message}` });
    return;
  }
  closeTransport();
  wanted = 'serial';
  resetCounts();
  set({ kind: 'serial', baud, status: 'connecting', error: undefined });
  try {
    await port.open({ baudRate: baud });
  } catch (e) {
    wanted = null;
    set({ status: 'off', error: `The COM port could not be opened: ${(e as Error).message}. Is another program using it?` });
    return;
  }
  const info = port.getInfo?.() ?? {};
  const name = info.usbVendorId ? `USB device ${info.usbVendorId.toString(16).padStart(4, '0')}:${(info.usbProductId ?? 0).toString(16).padStart(4, '0')}` : 'COM port';
  const writer = port.writable!.getWriter();
  const reader = port.readable!.getReader();
  let open = true;
  const t: Transport = {
    send: (text) => {
      if (open) void writer.write(encoder.encode(text)).catch(() => undefined);
    },
    close: () => {
      open = false;
      void (async () => {
        await reader.cancel().catch(() => undefined);
        try {
          writer.releaseLock();
        } catch {
          // already released
        }
        await port.close().catch(() => undefined);
      })();
    },
  };
  transport = t;
  set({ status: 'on', port: name });
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && transport === t) deliver(value, decoder.decode(value));
      }
    } catch {
      // the port was unplugged
    }
    if (transport === t) {
      transport = null;
      wanted = null;
      set({ status: 'off', error: 'The COM port was closed or unplugged.' });
    }
  })();
}

/** Stops the link. */
export function disconnectPc() {
  wanted = null;
  closeTransport();
  set({ status: 'off', error: undefined, info: {}, setup: false });
}
