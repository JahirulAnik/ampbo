// One search over everything in the app: parts, boards, example projects, missions, lessons and pages.
// Understands everyday words ("light", "temperature", "robot") through each item's keywords
// and a few synonyms, and forgives small typos.
import { boards } from './data';
import { LIBRARY } from './circuit/library';
import { EXAMPLES } from './circuit/examples';
import { MISSIONS } from './circuit/missions';
import { lessons } from './learn/lessons';

export type Kind = 'part' | 'board' | 'example' | 'mission' | 'lesson' | 'page';

export interface Item {
  kind: Kind;
  id: string;
  title: string;
  subtitle: string;
  href: string;
  icon: string;
  /** Lower-case text the search looks at, title first. */
  words: string;
}

/** Words people use for the same thing. */
const SYNONYMS: Record<string, string[]> = {
  light: ['led', 'lamp'],
  lamp: ['led', 'light'],
  colour: ['color', 'rgb'],
  color: ['colour', 'rgb'],
  screen: ['display', 'lcd', 'oled'],
  display: ['screen', 'lcd', 'oled'],
  temperature: ['temp', 'thermometer', 'heat'],
  thermometer: ['temperature'],
  distance: ['ultrasonic', 'range', 'sonar'],
  sound: ['buzzer', 'audio', 'microphone', 'beep'],
  speaker: ['buzzer', 'sound'],
  music: ['buzzer', 'tone'],
  motor: ['servo', 'driver', 'spin'],
  robot: ['motor', 'servo', 'obstacle', 'ultrasonic', 'driver'],
  move: ['motion', 'motor', 'servo'],
  switch: ['button', 'relay', 'toggle'],
  knob: ['potentiometer', 'dial'],
  wifi: ['esp32', 'esp8266', 'wireless', 'bluetooth'],
  bluetooth: ['esp32', 'wireless', 'ble'],
  water: ['soil', 'moisture', 'wet'],
  plant: ['soil', 'moisture'],
  fire: ['flame', 'smoke', 'gas'],
  smoke: ['gas', 'fire'],
  weather: ['temperature', 'humidity', 'pressure', 'dht22', 'bme280'],
  power: ['battery', 'regulator', 'supply'],
  game: ['joystick', 'button', 'reaction'],
  number: ['7-segment', 'digit', 'display'],
  clock: ['rtc', 'ds3231', 'time', 'tm1637'],
  time: ['clock', 'rtc'],
  weight: ['scale', 'load', 'hx711'],
  scale: ['weight', 'hx711'],
  tilt: ['mpu6050', 'accelerometer', 'gyroscope'],
  gyro: ['mpu6050', 'gyroscope', 'accelerometer'],
  password: ['keypad'],
  lock: ['keypad', 'servo', 'relay'],
  matrix: ['max7219', 'led'],
  stepper: ['28byj-48', 'uln2003'],
  pump: ['water', 'relay'],
  stm32: ['nucleo', 'blue pill'],
  nucleo: ['stm32'],
  pico: ['rp2040', 'rp2350'],
};

let INDEX: Item[] | null = null;

export function index(): Item[] {
  if (INDEX) return INDEX;
  const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;
  const items: Item[] = [];
  for (const d of LIBRARY) {
    items.push({ kind: 'part', id: d.type, title: d.name, subtitle: d.category, href: `#/parts/${d.type}`, icon: '🧩', words: `${d.name} ${d.keywords ?? ''} ${d.category} ${d.description}`.toLowerCase() });
  }
  for (const b of boards) {
    items.push({ kind: 'board', id: b.id, title: b.name, subtitle: `${b.logicVoltage} V · ${b.specs.wireless.startsWith('None') ? 'no wireless' : b.specs.wireless}`, href: `#/boards/${b.id}`, icon: '🟦', words: `${b.name} ${b.mcu} ${b.specs.processor} ${b.specs.wireless} ${b.specs.bestFor} board microcontroller`.toLowerCase() });
  }
  for (const e of EXAMPLES) {
    const parts = e.build(uno).parts.map((p) => LIBRARY.find((d) => d.type === p.type)?.name ?? '').join(' ');
    items.push({ kind: 'example', id: e.id, title: e.title, subtitle: `Example project · ${e.difficulty}`, href: `#/projects/ex-${e.id}`, icon: e.icon, words: `${e.title} ${e.category} ${e.summary} ${parts} project example`.toLowerCase() });
  }
  for (const m of MISSIONS) {
    items.push({ kind: 'mission', id: m.id, title: m.title, subtitle: `Mission · ${m.level}`, href: `#/workbench/m-${m.id}`, icon: '🎯', words: `${m.title} ${m.summary} ${m.needs.join(' ')} mission`.toLowerCase() });
  }
  for (const l of lessons) {
    items.push({ kind: 'lesson', id: l.id, title: l.title, subtitle: 'Lesson', href: `#/learn/${l.id}`, icon: '📘', words: `${l.title} lesson learn`.toLowerCase() });
  }
  const pages: [string, string, string][] = [
    ['Workbench', '#/workbench', 'build wire code run simulate circuit new project'],
    ['Example projects', '#/projects', 'projects examples gallery ideas'],
    ['My projects', '#/projects/mine', 'my projects saved own'],
    ['All parts', '#/parts', 'parts components library'],
    ['Compare boards', '#/compare', 'compare boards choose which'],
    ['About, privacy and legal notice', '#/about', 'about privacy legal imprint impressum terms'],
  ];
  for (const [title, href, words] of pages) items.push({ kind: 'page', id: href, title, subtitle: 'Page', href, icon: '📄', words: `${title} ${words}`.toLowerCase() });
  INDEX = items;
  return items;
}

/** Edit distance of at most 1 (one letter added, missing or wrong). */
function close(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a.length < 4) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** How well one query word matches an item (0 = not at all). */
function wordScore(item: Item, q: string): number {
  const title = item.title.toLowerCase();
  const tokens = item.words.split(/[^a-z0-9.+-]+/);
  if (title.startsWith(q)) return 10;
  if (title.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 8;
  if (tokens.some((w) => w.startsWith(q))) return 4;
  if (item.words.includes(q) && q.length >= 3) return 3;
  if (tokens.some((w) => close(w, q))) return 2;
  return 0;
}

export function search(query: string, kinds?: Kind[], limit = 30): Item[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { item: Item; score: number }[] = [];
  for (const item of index()) {
    if (kinds && !kinds.includes(item.kind)) continue;
    let total = 0;
    let ok = true;
    for (const w of words) {
      // a word, a shorter form of it ("lights" → "light"), or one of its synonyms
      const forms = [w, w.replace(/(es|s)$/, ''), ...(SYNONYMS[w] ?? SYNONYMS[w.replace(/s$/, '')] ?? [])];
      const best = Math.max(...forms.map((f, i) => wordScore(item, f) * (i < 2 ? 1 : 0.95)));
      if (!best) {
        ok = false;
        break;
      }
      total += best;
    }
    if (ok) scored.push({ item, score: total + (item.kind === 'part' ? 0.5 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.item);
}
