import { useSyncExternalStore } from 'react';
// The PC link: the board in CircuitNest talks to the learner's real PC, like a board on a USB cable.
// Everything the sketch prints with Serial.print() goes to the PC; what the PC sends arrives in Serial.read().
// Two ways to connect:
//  - socket: a program on the PC runs a small WebSocket server (ws://localhost:8765); CircuitNest connects to it.
//    One message per line from the board; every message from the program arrives as bytes (UTF-8, like a real port).
//  - serial: a COM port through Web Serial (Chrome, Edge): a USB-serial adapter or a virtual COM port pair,
//    so programs like the Arduino IDE Serial Monitor see the board as a COM port.

export type LinkKind = 'socket' | 'serial';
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
const store = typeof localStorage === 'undefined' ? null : localStorage;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

let state: LinkState = { status: 'off', kind: 'socket', url: store?.getItem(URL_KEY) || DEFAULT_URL, baud: 9600, toPc: 0, fromPc: 0, dropped: 0 };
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
  if (!t || state.status !== 'on') return;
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

function closeTransport() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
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
  store?.setItem(URL_KEY, u);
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
        ? 'Your PC program closed the connection. CircuitNest connects again when it is back.'
        : 'No program answers at this address yet. Start your PC program: CircuitNest keeps trying.',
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
  set({ status: 'off', error: undefined });
}
