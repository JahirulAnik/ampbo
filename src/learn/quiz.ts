// Quiz questions, generated from the board data so every board gets its own quiz.
import type { Board, Pin } from '../engine';
import { isSignal, pinsWith, sdaPins } from './boardStats';

export interface Question {
  id: string;
  prompt: string;
  options: string[];
  answer: number;
  explain: string;
  /** Pin or board part to show on the 3D board after answering. */
  show?: { kind: 'pin' | 'component'; id: string };
}

/** Small seeded random generator, so a quiz can be repeated with the same seed. */
export function rng(seed: number) {
  let s = Math.abs(Math.floor(seed)) % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function shuffle<T>(list: T[], rand: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const pick = <T>(list: T[], rand: () => number): T => list[Math.floor(rand() * list.length)];

/** Builds a question from one right answer and some wrong ones; returns null if there are not enough wrong ones. */
function choice(
  id: string,
  prompt: string,
  right: string,
  wrong: string[],
  explain: string,
  rand: () => number,
  show?: Question['show'],
): Question | null {
  const others = shuffle([...new Set(wrong.filter((w) => w !== right))], rand).slice(0, 3);
  if (others.length < 2) return null;
  const options = shuffle([right, ...others], rand);
  return { id, prompt, options, answer: options.indexOf(right), explain, show };
}

const name = (p: Pin) => (p.label && p.label !== p.id ? `${p.id} (${p.label})` : p.id);

type Gen = (b: Board, r: () => number) => Question | null;

const GENERATORS: Gen[] = [
  // PWM
  (b, r) => {
    const yes = pinsWith(b, 'pwm');
    const no = b.pins.filter((p) => !p.functions.includes('pwm') && (isSignal(p) || p.functions.includes('power')));
    if (!yes.length) return null;
    const p = pick(yes, r);
    return choice(
      'pwm',
      `You want to dim an LED smoothly on the ${b.name}. Which pin can do that (PWM)?`,
      name(p),
      no.map(name),
      `${p.id} can make PWM: it switches on and off very fast, and the LED looks dimmer or brighter depending on how long it stays on.`,
      r,
      { kind: 'pin', id: p.id },
    );
  },
  // Analog input
  (b, r) => {
    const yes = pinsWith(b, 'adc');
    const no = b.pins.filter((p) => !p.functions.includes('adc') && (isSignal(p) || p.functions.includes('gnd')));
    if (!yes.length) return null;
    const p = pick(yes, r);
    return choice(
      'adc',
      `Which ${b.name} pin can read the position of a knob (an analog value)?`,
      name(p),
      no.map(name),
      `${p.id} is connected to the analog-to-digital converter, so it reads a voltage as a number instead of just on or off.`,
      r,
      { kind: 'pin', id: p.id },
    );
  },
  // Logic voltage
  (b, r) =>
    choice(
      'logic',
      `What voltage do the signal pins of the ${b.name} work at?`,
      `${b.logicVoltage} V`,
      ['5 V', '3.3 V', '12 V', '1.8 V'],
      `The ${b.name} uses ${b.logicVoltage} V logic: a pin set HIGH gives about ${b.logicVoltage} V, and inputs must stay below ${b.maxInputV} V.`,
      r,
    ),
  // 5 V signals into a 3.3 V board
  (b, r) => {
    const safe = b.maxInputV >= 5;
    return choice(
      'five-volt',
      `A sensor sends 5 V signals. Can you connect its signal wire straight to a ${b.name} pin?`,
      safe ? 'Yes, the pins handle 5 V' : 'No, it needs a level shifter or a voltage divider',
      safe
        ? ['No, it needs a level shifter or a voltage divider', 'Only through a capacitor', 'Only on the GND pin']
        : ['Yes, the pins handle 5 V', 'Yes, if you add a delay in the code', 'Only on the GND pin'],
      safe
        ? `The ${b.name} is a 5 V board, so 5 V signals are fine.`
        : `The ${b.name} is a 3.3 V board. Its pins can be damaged above about ${b.maxInputV} V, so bring the 5 V signal down first.`,
      r,
    );
  },
  // Pin current
  (b, r) => {
    const ma = Math.max(...b.pins.filter(isSignal).map((p) => p.maxCurrentMa ?? 0));
    if (!ma) return null;
    return choice(
      'current',
      `About how much current should one ${b.name} signal pin give at most?`,
      `${ma} mA`,
      ['500 mA', '1 A', '2 mA', '200 mA'].filter((x) => x !== `${ma} mA`),
      `Keep each pin at ${ma} mA or less. That is enough for an LED with a resistor, but not for a motor, a relay coil or a long LED strip: those need a transistor or a driver.`,
      r,
    );
  },
  // I2C data pin
  (b, r) => {
    const yes = sdaPins(b);
    const yesIds = new Set(yes.map((p) => p.id));
    const no = b.pins.filter((p) => !yesIds.has(p.id) && (isSignal(p) || p.functions.includes('power')));
    if (!yes.length) return null;
    const p = pick(yes, r);
    return choice(
      'i2c',
      `Which ${b.name} pin can be the I2C data line (SDA) for a sensor?`,
      name(p),
      no.map(name),
      `${p.id} can carry I2C data. I2C needs just two wires, SDA (data) and SCL (clock), and many sensors can share them.`,
      r,
      { kind: 'pin', id: p.id },
    );
  },
  // Risky pins
  (b, r) => {
    const risky = b.pins.filter((p) => p.boot);
    const fine = b.pins.filter((p) => isSignal(p) && !p.boot && p.functions.includes('digital'));
    if (!risky.length) return null;
    const p = pick(risky, r);
    return choice(
      'boot',
      `Which ${b.name} pin is best left free, because using it can stop uploads or start-up?`,
      p.id,
      fine.map((x) => x.id),
      p.boot!.message,
      r,
      { kind: 'pin', id: p.id },
    );
  },
  // Input-only pins
  (b, r) => {
    const only = b.pins.filter((p) => p.functions.includes('input') && !p.functions.includes('digital'));
    const out = pinsWith(b, 'digital').filter((p) => !p.boot);
    if (!only.length) return null;
    const p = pick(only, r);
    return choice(
      'input-only',
      `Which ${b.name} pin can read a button but can NOT switch an LED on?`,
      p.id,
      out.map((x) => x.id),
      `${p.id} is input-only: it has no output driver. It also has no internal pull-up, so a button on it needs an external resistor.`,
      r,
      { kind: 'pin', id: p.id },
    );
  },
  // What does this board part do?
  (b, r) => {
    const parts = b.model3d.components.filter((c) => c.description && !c.slots);
    if (parts.length < 3) return null;
    const c = pick(parts, r);
    const first = c.description!.split(/(?<=\.)\s/)[0];
    return choice(
      `part-${c.id}`,
      `Which part of the ${b.name} is this? "${first}"`,
      c.name,
      parts.map((x) => x.name),
      c.tip ?? c.description!,
      r,
      { kind: 'component', id: c.id },
    );
  },
  // Servo power
  (b, r) => {
    const fiveV = b.pins.find((p) => p.functions.includes('power-5v'));
    if (!fiveV) return null;
    return choice(
      'servo-power',
      `Where should the red (power) wire of a small servo go on the ${b.name}?`,
      `${fiveV.id} (${fiveV.voltage} V)`,
      ['3V3 (3.3 V)', 'Any PWM pin', 'GND', 'The reset button'],
      `Small servos want about 5 V and can pull several hundred mA when they move. ${fiveV.id} gives 5 V straight from USB; only the servo's signal wire goes to a PWM pin. Big servos need their own supply, with GND shared.`,
      r,
      { kind: 'pin', id: fiveV.id },
    );
  },
];

/** General questions that apply to every board. */
interface Concept {
  id: string;
  prompt: string;
  right: string;
  wrong: string[];
  explain: string;
}

const CONCEPTS: Concept[] = [
  {
    id: 'led-resistor',
    prompt: 'Why does an LED need a resistor in series?',
    right: 'To limit the current so the LED and the pin are not damaged',
    wrong: ['To make the LED blink', 'To store energy for later', 'To change the LED colour'],
    explain: 'An LED does not limit its own current. The resistor sets it, for example (5 V − 2 V) / 220 Ω ≈ 14 mA.',
  },
  {
    id: 'common-gnd',
    prompt: 'A sensor has its own power supply. What must you still connect to the board?',
    right: 'Its GND, so both share the same 0 V',
    wrong: ['Nothing else', 'Its power wire to the 3V3 pin', 'Its GND to a PWM pin'],
    explain: 'Signals are measured against GND. Without a shared ground, the board cannot read the sensor reliably.',
  },
  {
    id: 'pullup',
    prompt: 'A button pin reads random values when the button is not pressed. What fixes it?',
    right: 'A pull-up resistor, for example INPUT_PULLUP in the code',
    wrong: ['A longer wire', 'A faster loop()', 'Connecting the pin to 5 V directly'],
    explain: 'An unconnected input "floats". A pull-up holds it HIGH until the button pulls it to GND, so pressed reads LOW.',
  },
  {
    id: 'motor',
    prompt: 'Can a pin drive a small DC motor directly?',
    right: 'No, use a transistor or a motor driver',
    wrong: ['Yes, any pin can', 'Yes, but only PWM pins', 'Yes, if the motor is small enough to fit'],
    explain: 'Motors need far more current than a pin can give, and they send voltage spikes back. A driver handles both.',
  },
];

export function makeQuiz(board: Board, seed: number, count = 8): Question[] {
  const r = rng(seed);
  const fromBoard = shuffle(GENERATORS, r)
    .map((g) => g(board, r))
    .filter((q): q is Question => q !== null);
  const concepts = shuffle(CONCEPTS, r)
    .slice(0, 2)
    .map((c) => choice(c.id, c.prompt, c.right, c.wrong, c.explain, r))
    .filter((q): q is Question => q !== null);
  const boardCount = Math.max(0, count - concepts.length);
  return shuffle([...fromBoard.slice(0, boardCount), ...concepts], r);
}
