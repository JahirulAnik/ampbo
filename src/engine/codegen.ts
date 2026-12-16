import { i2cBus, makeContext, type Context } from './context';
import type { Board, Connection, PlacedPart } from './types';

interface Snippet {
  includes?: string[];
  libraries?: string[];
  globals?: string[];
  setup?: string[];
  loop?: string[];
}

type Template = (p: { uid: string; v: string; P: string; part: PlacedPart; ctx: Context }) => Snippet;

const every = (v: string, ms: number, body: string[]): string[] => [
  `if (now - ${v}Last >= ${ms}) {`,
  `  ${v}Last = now;`,
  ...body.map((l) => `  ${l}`),
  `}`,
];

/** One template per part id. A new part adds an entry here. */
const templates: Record<string, Template> = {
  led: ({ P }) => ({ setup: [`pinMode(${P}, OUTPUT);`], loop: [`digitalWrite(${P}, (now / 500) % 2 ? HIGH : LOW);  // blink`] }),
  button: ({ uid, v, P }) => ({
    globals: [`bool ${v}Last = HIGH;`],
    setup: [`pinMode(${P}, INPUT_PULLUP);  // pressed = LOW`],
    loop: [
      `bool ${v}Now = digitalRead(${P});`,
      `if (${v}Last == HIGH && ${v}Now == LOW) Serial.println("${uid} pressed");`,
      `${v}Last = ${v}Now;`,
    ],
  }),
  buzzer: ({ P }) => ({ setup: [`pinMode(${P}, OUTPUT);`], loop: [`digitalWrite(${P}, (now % 2000) < 100 ? HIGH : LOW);  // short beep every 2 s`] }),
  servo: ({ v, P, ctx }) => ({
    includes: [ctx.board.arduino!.servoHeader],
    libraries: ctx.board.arduino!.servoHeader === 'ESP32Servo.h' ? ['ESP32Servo'] : [],
    globals: [`Servo ${v};`],
    setup: [`${v}.attach(${P});`],
    loop: [`int ${v}Step = (now / 15) % 360;  // sweep 0 -> 180 -> 0`, `${v}.write(${v}Step < 180 ? ${v}Step : 359 - ${v}Step);`],
  }),
  potentiometer: ({ uid, v, P }) => ({
    globals: [`unsigned long ${v}Last = 0;`],
    loop: every(v, 500, [`Serial.print("${uid}: ");`, `Serial.println(analogRead(${P}));`]),
  }),
  dht22: ({ uid, v, P }) => ({
    includes: ['DHT.h'],
    libraries: ['DHT sensor library', 'Adafruit Unified Sensor'],
    globals: [`DHT ${v}(${P}, DHT22);`, `unsigned long ${v}Last = 0;`],
    setup: [`${v}.begin();`],
    loop: every(v, 2000, [
      `float t = ${v}.readTemperature();`,
      `float h = ${v}.readHumidity();`,
      `if (isnan(t) || isnan(h)) Serial.println("${uid}: read failed");`,
      `else { Serial.print("${uid}: "); Serial.print(t); Serial.print(" C, "); Serial.print(h); Serial.println(" %"); }`,
    ]),
  }),
  bme280: ({ uid, v, part, ctx }) => {
    const sdaPP = part.def.pins.find((p) => p.role === 'bus-sda')!;
    const bus = i2cBus(ctx.wiredTo(uid, sdaPP.id)!, 'sda') ?? 0;
    const W = ctx.board.arduino!.wireObjects?.[bus] ?? 'Wire';
    const addr = `0x${(part.props.i2cAddress ?? part.def.i2c!.addresses[0]).toString(16)}`;
    return {
      includes: ['Wire.h'],
      globals: [`unsigned long ${v}Last = 0;  // for real readings install the "Adafruit BME280 Library"`],
      loop: every(v, 2000, [`${W}.beginTransmission(${addr});`, `Serial.println(${W}.endTransmission() == 0 ? "${uid} found at ${addr}" : "${uid} not responding at ${addr}");`]),
    };
  },
  relay: ({ P }) => ({ setup: [`pinMode(${P}, OUTPUT);`], loop: [`digitalWrite(${P}, (now / 5000) % 2 ? HIGH : LOW);  // toggle every 5 s; many modules switch on at LOW`] }),
};

/** Generates starter code for the current wiring: an Arduino C++ sketch, or a Python script for Raspberry Pi boards. */
export function generateSketch(board: Board, parts: PlacedPart[], wiring: Connection[]): string {
  if (board.language === 'python') return generatePython(board, parts, wiring);
  const ctx = makeContext(board, parts, wiring);
  const includes = new Set<string>();
  const libraries = new Set<string>();
  const consts: string[] = [];
  const globals: string[] = [];
  const setup: string[] = ['Serial.begin(115200);'];
  const loop: string[] = [];
  const skipped: string[] = [];
  const i2cBuses = new Map<number, { sda: string; scl: string }>();

  for (const part of parts) {
    const t = templates[part.def.id];
    if (!t) { skipped.push(`${part.uid}: no code template for ${part.def.name} yet`); continue; }
    const signals = part.def.pins.filter((pp) => pp.role !== 'vcc' && pp.role !== 'gnd');
    const pins = signals.map((pp) => ctx.wiredTo(part.uid, pp.id));
    if (pins.some((p) => !p || !p.code)) { skipped.push(`${part.uid}: connect all its pins to generate code`); continue; }
    const v = part.uid.toLowerCase();
    const P = `${part.uid}_PIN`;
    if (part.def.i2c) {
      const sda = ctx.wiredTo(part.uid, signals.find((s) => s.role === 'bus-sda')!.id)!;
      const scl = ctx.wiredTo(part.uid, signals.find((s) => s.role === 'bus-scl')!.id)!;
      const bus = i2cBus(sda, 'sda') ?? 0;
      if (!i2cBuses.has(bus)) i2cBuses.set(bus, { sda: sda.code!, scl: scl.code! });
    } else {
      consts.push(`const int ${P} = ${pins[0]!.code};  // ${part.def.name}: ${signals[0].label}`);
    }
    const s = t({ uid: part.uid, v, P, part, ctx });
    s.includes?.forEach((i) => includes.add(i));
    s.libraries?.forEach((l) => libraries.add(l));
    globals.push(...(s.globals ?? []));
    setup.push(...(s.setup ?? []));
    if (s.loop?.length) loop.push(`// ${part.uid}`, ...s.loop);
  }
  for (const [bus, { sda, scl }] of i2cBuses) {
    const init = board.arduino!.i2cInit[bus];
    setup.splice(1, 0, init ? init.replace('{sda}', sda).replace('{scl}', scl) : `// I2C${bus}: no init line for this board yet`);
  }

  const lines: string[] = [];
  lines.push(`// Starter code for ${board.name}, generated by CircuitNest.`);
  lines.push(`// Board package / FQBN: ${board.arduino!.fqbn}`);
  if (libraries.size) lines.push(`// Install these libraries first: ${[...libraries].join(', ')}`);
  for (const s of skipped) lines.push(`// Skipped ${s}`);
  lines.push('');
  for (const i of includes) lines.push(`#include <${i}>`);
  if (includes.size) lines.push('');
  if (consts.length) lines.push(...consts, '');
  if (globals.length) lines.push(...globals, '');
  lines.push('void setup() {', ...setup.map((l) => `  ${l}`), '}', '');
  lines.push('void loop() {');
  if (loop.length) lines.push('  unsigned long now = millis();', ...loop.map((l) => `  ${l}`));
  lines.push('}');
  return lines.join('\n') + '\n';
}

interface PySnippet {
  imports?: string[];
  packages?: string[];
  setup?: string[];
  loop?: string[];
}

type PyTemplate = (p: { uid: string; v: string; P: string; code: string; part: PlacedPart }) => PySnippet;

const pyEvery = (v: string, s: number, body: string[]): string[] => [`if now - ${v}_last >= ${s}:`, `    ${v}_last = now`, ...body.map((l) => `    ${l}`)];

/** Python (gpiozero) templates for Raspberry Pi boards. */
const pyTemplates: Record<string, PyTemplate> = {
  led: ({ v, P }) => ({ imports: ['from gpiozero import LED'], setup: [`${v} = LED(${P})`, `${v}.blink(on_time=0.5, off_time=0.5)`] }),
  button: ({ uid, v, P }) => ({ imports: ['from gpiozero import Button'], setup: [`${v} = Button(${P})  # uses the internal pull-up; pressed = connected to GND`, `${v}.when_pressed = lambda: print("${uid} pressed")`] }),
  buzzer: ({ v, P }) => ({ imports: ['from gpiozero import Buzzer'], setup: [`${v} = Buzzer(${P})`, `${v}.beep(on_time=0.1, off_time=1.9)`] }),
  servo: ({ v, P }) => ({
    imports: ['from gpiozero import AngularServo'],
    setup: [`${v} = AngularServo(${P}, min_angle=0, max_angle=180)  # for less jitter, use the pigpio pin factory`, `${v}_last = 0`, `${v}_angle = 0`],
    loop: pyEvery(v, 0.02, [`${v}_angle = (${v}_angle + 2) % 360`, `${v}.angle = ${v}_angle if ${v}_angle <= 180 else 360 - ${v}_angle`]),
  }),
  potentiometer: ({ uid }) => ({ setup: [`# ${uid}: the Raspberry Pi has no analog inputs. Read the knob through an ADC chip such as the MCP3008 (gpiozero.MCP3008).`] }),
  dht22: ({ uid, v, code }) => ({
    imports: ['import adafruit_dht', 'import board'],
    packages: ['adafruit-circuitpython-dht'],
    setup: [`${v} = adafruit_dht.DHT22(board.D${code})`, `${v}_last = 0`],
    loop: pyEvery(v, 2, [
      'try:',
      `    print(f"${uid}: {${v}.temperature} C, {${v}.humidity} %")`,
      'except RuntimeError:',
      `    print("${uid}: read failed, trying again")`,
    ]),
  }),
  bme280: ({ uid, v, part }) => {
    const addr = `0x${(part.props.i2cAddress ?? part.def.i2c!.addresses[0]).toString(16)}`;
    return {
      imports: ['from smbus2 import SMBus'],
      packages: ['smbus2'],
      setup: [`${v}_last = 0  # for real readings install "adafruit-circuitpython-bme280"`],
      loop: pyEvery(v, 2, [
        'try:',
        '    with SMBus(1) as bus:',
        `        bus.read_byte(${addr})`,
        `    print("${uid} found at ${addr}")`,
        'except OSError:',
        `    print("${uid} not responding at ${addr}")`,
      ]),
    };
  },
  relay: ({ v, P }) => ({
    imports: ['from gpiozero import OutputDevice'],
    setup: [`${v} = OutputDevice(${P}, active_high=False)  # many relay modules switch on at LOW`, `${v}_last = 0`],
    loop: pyEvery(v, 5, [`${v}.toggle()`]),
  }),
};

function generatePython(board: Board, parts: PlacedPart[], wiring: Connection[]): string {
  const ctx = makeContext(board, parts, wiring);
  const imports = new Set<string>(['import time']);
  const packages = new Set<string>(['gpiozero']);
  const consts: string[] = [];
  const setup: string[] = [];
  const loop: string[] = [];
  const skipped: string[] = [];
  for (const part of parts) {
    const t = pyTemplates[part.def.id];
    if (!t) { skipped.push(`${part.uid}: no code template for ${part.def.name} yet`); continue; }
    const signals = part.def.pins.filter((pp) => pp.role !== 'vcc' && pp.role !== 'gnd');
    const pins = signals.map((pp) => ctx.wiredTo(part.uid, pp.id));
    if (pins.some((p) => !p || !p.code)) { skipped.push(`${part.uid}: connect all its pins to generate code`); continue; }
    const v = part.uid.toLowerCase();
    const P = `${part.uid}_PIN`;
    if (!part.def.i2c) consts.push(`${P} = ${pins[0]!.code}  # ${part.def.name}: ${signals[0].label} (GPIO number)`);
    const s = t({ uid: part.uid, v, P, code: pins[0]!.code!, part });
    s.imports?.forEach((i) => imports.add(i));
    s.packages?.forEach((p) => packages.add(p));
    if (s.setup?.length) setup.push(`# ${part.uid}`, ...s.setup);
    if (s.loop?.length) loop.push(`# ${part.uid}`, ...s.loop);
  }
  const lines: string[] = [];
  lines.push(`# Starter code for ${board.name}, generated by CircuitNest.`);
  lines.push('# Save as main.py on the Pi and run: python3 main.py');
  lines.push(`# Install first: pip install ${[...packages].join(' ')}`);
  for (const s of skipped) lines.push(`# Skipped ${s}`);
  lines.push('');
  lines.push(...[...imports].sort((a, b) => (a.startsWith('import') === b.startsWith('import') ? a.localeCompare(b) : a.startsWith('import') ? -1 : 1)));
  lines.push('');
  if (consts.length) lines.push(...consts, '');
  if (setup.length) lines.push(...setup, '');
  lines.push('print("Running. Press Ctrl+C to stop.")');
  lines.push('while True:');
  if (loop.length) lines.push('    now = time.monotonic()', ...loop.map((l) => `    ${l}`));
  lines.push('    time.sleep(0.02)');
  return lines.join('\n') + '\n';
}

/** A plain-text wiring list, one line per wire. */
export function wiringList(board: Board, parts: PlacedPart[], wiring: Connection[]): string {
  const ctx = makeContext(board, parts, wiring);
  const lines = [`Wiring for ${board.name}`, ''];
  for (const part of parts) {
    lines.push(`${part.uid} - ${part.def.name}${part.def.resistor ? ` (${part.props.resistorOhms ?? part.def.resistor.default} ohm series resistor)` : ''}`);
    for (const pp of part.def.pins) {
      const pin = ctx.wiredTo(part.uid, pp.id);
      lines.push(`  ${pp.label.padEnd(34)} -> ${pin ? `${pin.id} (${pin.label})` : 'not connected'}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
