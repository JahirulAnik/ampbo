import { MORE_PARTS } from './library2';
import { ADVANCED_PARTS } from './library3';
import { BB_H, BB_HOLES, BB_W } from './breadboardLayout';
// Parts for the Project Studio: what each one is, where its terminals are, its settings,
// and which electrical model the simulator uses. Drawings live in the UI (ui/studio/PartGraphics).

export type Category = 'Easy modules' | 'Basics' | 'Lights' | 'Displays' | 'Switches & inputs' | 'Transistors' | 'Motion & sound' | 'Power' | 'Sensors' | 'Chips & modules';

export interface PropDef {
  key: string;
  label: string;
  kind: 'number' | 'choice' | 'slider';
  /** Default value. */
  value: number | string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  choices?: { value: string | number; label: string }[];
  /** Changes while the circuit runs (knob, light level). */
  live?: boolean;
}

export interface Terminal {
  id: string;
  label: string;
  /** Position relative to the part centre, before rotation (canvas units). */
  x: number;
  y: number;
}

export interface CompDef {
  type: string;
  name: string;
  category: Category;
  /** Prefix for part names: R1, Q1, M1 ... */
  prefix: string;
  description: string;
  /** Tip shown in the inspector. */
  tip?: string;
  /** Body size for hit testing and the selection box. */
  w: number;
  h: number;
  terminals: Terminal[];
  props: PropDef[];
  /** Everyday words people might search for ("light", "temperature"). */
  keywords?: string;
}

const LED_COLORS = [
  { value: 'red', label: 'Red (≈1.9 V)' },
  { value: 'yellow', label: 'Yellow (≈2.0 V)' },
  { value: 'green', label: 'Green (≈2.1 V)' },
  { value: 'blue', label: 'Blue (≈3.0 V)' },
  { value: 'white', label: 'White (≈3.0 V)' },
];

export const LED_VF: Record<string, number> = { red: 1.9, yellow: 2.0, green: 2.1, blue: 3.0, white: 3.0 };
/** How bright a light looks (0..1), from its share of the full light. Eyes see on a curve: a quarter of the light looks half as bright. */
export const looks = (light: number) => Math.min(1, Math.sqrt(Math.max(0, light)));
export const LED_HEX: Record<string, string> = { red: '#ff3b30', yellow: '#ffd60a', green: '#30d158', blue: '#0a84ff', white: '#f5f5f7' };

const RESISTOR_VALUES = [10, 47, 100, 150, 220, 330, 470, 680, 1000, 2200, 4700, 10000, 22000, 47000, 100000, 1000000];
export const ohms = (v: number) => (v >= 1e6 ? `${v / 1e6} MΩ` : v >= 1000 ? `${v / 1000} kΩ` : `${v} Ω`);

const BAND = ['#111', '#7b3f00', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#9e9e9e', '#fafafa'];
/** Colour bands of a resistor value: two digits, multiplier, gold tolerance. */
export function resistorBands(ohmsValue: number): string[] {
  const exp = Math.floor(Math.log10(ohmsValue)) - 1;
  const digits = Math.round(ohmsValue / 10 ** exp);
  const d1 = Math.floor(digits / 10) % 10;
  const d2 = digits % 10;
  return [BAND[d1], BAND[d2], BAND[Math.max(0, exp)] ?? '#111', '#c9a227'];
}

const BASE_PARTS: CompDef[] = [
  // ---------------- Easy modules: plug-and-play boards with the resistor and parts built in
  {
    type: 'ledmod', keywords: 'led light lamp blink indicator easy', name: 'LED module', category: 'Easy modules', prefix: 'LED', w: 44, h: 40,
    description: 'An LED with its resistor already on the little board. Connect SIG to a pin and GND to GND: HIGH turns it on. No resistor maths needed.',
    tip: 'Use a PWM pin and analogWrite() to dim it.',
    terminals: [{ id: 'sig', label: 'SIG (signal)', x: -6, y: 30 }, { id: 'gnd', label: 'GND', x: 6, y: 30 }],
    props: [{ key: 'color', label: 'Colour', kind: 'choice', value: 'red', choices: LED_COLORS }],
  },
  {
    type: 'rgbmod', keywords: 'rgb colour color light led mix', name: 'RGB LED module', category: 'Easy modules', prefix: 'RGB', w: 54, h: 40,
    description: 'Red, green and blue LEDs in one, each with its own resistor. Three pins set the three colours; with PWM you can mix any colour.',
    terminals: [{ id: 'r', label: 'R (red)', x: -18, y: 30 }, { id: 'g', label: 'G (green)', x: -6, y: 30 }, { id: 'b', label: 'B (blue)', x: 6, y: 30 }, { id: 'gnd', label: 'GND', x: 18, y: 30 }],
    props: [],
  },
  {
    type: 'btnmod', keywords: 'button push press click input switch', name: 'Button module', category: 'Easy modules', prefix: 'BTN', w: 44, h: 40,
    description: 'A push button with its resistor built in. Press it and OUT goes HIGH; let go and it goes LOW. Read it with digitalRead().',
    tip: 'Press Run, then click and hold the button to press it.',
    terminals: [{ id: 'vcc', label: 'VCC (+)', x: -12, y: 30 }, { id: 'out', label: 'OUT', x: 0, y: 30 }, { id: 'gnd', label: 'GND', x: 12, y: 30 }],
    props: [],
  },
  {
    type: 'knobmod', keywords: 'knob potentiometer dial turn analog volume', name: 'Knob module', category: 'Easy modules', prefix: 'KNOB', w: 44, h: 44,
    description: 'A 10 kΩ knob (potentiometer) on a small board. OUT gives a voltage from 0 V to VCC as you turn it. Read it with analogRead() on an analog pin.',
    terminals: [{ id: 'vcc', label: 'VCC (+)', x: -12, y: 32 }, { id: 'out', label: 'OUT', x: 0, y: 32 }, { id: 'gnd', label: 'GND', x: 12, y: 32 }],
    props: [{ key: 'pos', label: 'Knob position', kind: 'slider', value: 0.5, min: 0, max: 1, step: 0.01, live: true }],
  },
  {
    type: 'buzzmod', keywords: 'buzzer sound beep tone alarm speaker music', name: 'Buzzer module', category: 'Easy modules', prefix: 'BUZ', w: 44, h: 40,
    description: 'A buzzer with a driver transistor built in. SIG HIGH makes it beep; tone(pin, frequency) plays notes and melodies.',
    terminals: [{ id: 'vcc', label: 'VCC (+)', x: -12, y: 30 }, { id: 'sig', label: 'SIG', x: 0, y: 30 }, { id: 'gnd', label: 'GND', x: 12, y: 30 }],
    props: [],
  },
  {
    type: 'relaymod', keywords: 'relay switch lamp mains high power', name: 'Relay module', category: 'Easy modules', prefix: 'K', w: 64, h: 50,
    description: 'A relay with its transistor and protection diode built in. IN HIGH switches it on: COM connects to NO. Use it to switch lamps, pumps or motors on their own supply.',
    terminals: [
      { id: 'vcc', label: 'VCC (5 V)', x: -40, y: -14 },
      { id: 'in', label: 'IN', x: -40, y: 0 },
      { id: 'gnd', label: 'GND', x: -40, y: 14 },
      { id: 'no', label: 'NO (normally open)', x: 40, y: -14 },
      { id: 'com', label: 'COM', x: 40, y: 0 },
      { id: 'nc', label: 'NC (normally closed)', x: 40, y: 14 },
    ],
    props: [],
  },
  {
    type: 'oled', keywords: 'oled screen display text graphics ssd1306 i2c', name: 'OLED display 0.96"', category: 'Easy modules', prefix: 'OLED', w: 80, h: 64,
    description: 'A small 128 × 64 pixel screen on I2C (address 0x3C). Show text, numbers and drawings with the Adafruit_SSD1306 library.',
    tip: 'Wire SDA and SCL to the board\'s I2C pins (A4 and A5 on the Uno). It works on 3.3 V and 5 V.',
    terminals: [{ id: 'gnd', label: 'GND', x: -18, y: -42 }, { id: 'vcc', label: 'VCC', x: -6, y: -42 }, { id: 'scl', label: 'SCL', x: 6, y: -42 }, { id: 'sda', label: 'SDA', x: 18, y: -42 }],
    props: [{ key: 'address', label: 'I2C address', kind: 'choice', value: 60, choices: [{ value: 60, label: '0x3C' }, { value: 61, label: '0x3D' }] }],
  },
  {
    type: 'hcsr04', keywords: 'distance ultrasonic sonar range parking robot obstacle hc-sr04', name: 'Distance sensor (HC-SR04)', category: 'Easy modules', prefix: 'SONAR', w: 84, h: 40,
    description: 'Measures distance with ultrasound, 2 to 400 cm, like a bat. Send a 10 µs pulse on TRIG, then pulseIn(ECHO, HIGH) ÷ 58 gives centimetres.',
    tip: 'It needs 5 V. On a 3.3 V board, put a voltage divider on ECHO.',
    terminals: [{ id: 'vcc', label: 'VCC (5 V)', x: -18, y: 30 }, { id: 'trig', label: 'TRIG', x: -6, y: 30 }, { id: 'echo', label: 'ECHO', x: 6, y: 30 }, { id: 'gnd', label: 'GND', x: 18, y: 30 }],
    props: [{ key: 'cm', label: 'Distance to the object', kind: 'slider', value: 50, min: 2, max: 400, step: 1, unit: 'cm', live: true }],
  },

  // ---------------- Basics
  {
    type: 'breadboard', keywords: 'breadboard prototype board solderless holes rail strip protoboard', name: 'Breadboard', category: 'Basics', prefix: 'BB', w: BB_W, h: BB_H,
    description: 'A solderless board for building circuits without a wire for every leg. The five holes of each column half (a to e, and f to j) are joined inside, and the long rails along the edges are joined end to end, usually for power (+) and ground (−).',
    tip: 'Drag a part so its legs sit on the holes: it clicks into place and is connected. The middle gap separates the two halves, so a chip or module can straddle it. Use wires from the board to the rails or to any hole.',
    terminals: BB_HOLES.map((h) => ({ id: h.id, label: h.label, x: h.x, y: h.y })),
    props: [],
  },
  {
    type: 'resistor', keywords: 'resistor ohm limit current', name: 'Resistor', category: 'Basics', prefix: 'R', w: 80, h: 20,
    description: 'Limits current. Use one in series with every LED, and between a pin and a transistor base.',
    tip: 'Current = voltage across it ÷ resistance (Ohm\'s law). The coloured bands show the value.',
    terminals: [{ id: 'a', label: 'End 1', x: -36, y: 0 }, { id: 'b', label: 'End 2', x: 36, y: 0 }],
    props: [{ key: 'ohms', label: 'Resistance', kind: 'choice', value: 220, choices: RESISTOR_VALUES.map((v) => ({ value: v, label: ohms(v) })) }],
  },
  {
    type: 'diode', keywords: 'diode 1n4007 flyback protection rectifier', name: 'Diode (1N4007)', category: 'Basics', prefix: 'D', w: 70, h: 20,
    description: 'Lets current flow one way only (from anode to cathode, the side with the stripe). Put one across a motor or relay coil to protect the transistor.',
    tip: 'Across a motor or relay: stripe (cathode) to +, other end to the transistor. This is a "flyback" diode.',
    terminals: [{ id: 'a', label: 'Anode (+)', x: -36, y: 0 }, { id: 'k', label: 'Cathode (stripe)', x: 36, y: 0 }],
    props: [],
  },
  {
    type: 'capacitor', keywords: 'capacitor electrolytic smooth filter', name: 'Capacitor', category: 'Basics', prefix: 'C', w: 30, h: 50,
    description: 'Stores a little charge and smooths the supply. In this simulator it blocks steady (DC) current.',
    tip: 'Electrolytic capacitors have a + leg: never connect them backwards.',
    terminals: [{ id: 'p', label: '+ (long leg)', x: -6, y: 30 }, { id: 'n', label: '− (stripe)', x: 6, y: 30 }],
    props: [{ key: 'uf', label: 'Capacitance', kind: 'choice', value: 100, choices: [0.1, 1, 10, 47, 100, 470, 1000].map((v) => ({ value: v, label: v < 1 ? '100 nF (0.1 µF, ceramic)' : `${v} µF` })) }],
  },
  // ---------------- Lights
  {
    type: 'led', keywords: 'led light lamp blink diode', name: 'LED', category: 'Lights', prefix: 'LED', w: 30, h: 50,
    description: 'Lights up when current flows from the long leg (anode, +) to the short leg (cathode, −). Always needs a resistor.',
    tip: 'Around 10–20 mA is bright. More than about 30 mA burns it out.',
    terminals: [{ id: 'a', label: 'Anode (+, long leg)', x: -6, y: 35 }, { id: 'k', label: 'Cathode (−, short leg)', x: 6, y: 35 }],
    props: [{ key: 'color', label: 'Colour', kind: 'choice', value: 'red', choices: LED_COLORS }],
  },
  {
    type: 'rgbled', keywords: 'rgb colour color led light', name: 'RGB LED', category: 'Lights', prefix: 'RGB', w: 40, h: 50,
    description: 'Three LEDs in one (red, green, blue) with a shared cathode. Each colour needs its own resistor and pin; mix them with PWM.',
    terminals: [{ id: 'r', label: 'Red (+)', x: -18, y: 35 }, { id: 'k', label: 'Common cathode (−)', x: -6, y: 35 }, { id: 'g', label: 'Green (+)', x: 6, y: 35 }, { id: 'b', label: 'Blue (+)', x: 18, y: 35 }],
    props: [],
  },
  // ---------------- Switches & inputs
  {
    type: 'button', keywords: 'button push press tactile switch click', name: 'Push button', category: 'Switches & inputs', prefix: 'SW', w: 40, h: 40,
    description: 'Connects its two legs while you hold it down. Read it with INPUT_PULLUP: pressed reads LOW.',
    tip: 'Click and hold it on the canvas while the circuit runs.',
    terminals: [{ id: 'a', label: 'Leg 1', x: -30, y: 0 }, { id: 'b', label: 'Leg 2', x: 30, y: 0 }],
    props: [],
  },
  {
    type: 'switch', keywords: 'switch slide toggle on off', name: 'Slide switch', category: 'Switches & inputs', prefix: 'S', w: 50, h: 30,
    description: 'Connects the middle leg (COM) to one side or the other, and stays there. Good for on/off.',
    tip: 'Click it while the circuit runs to flip it.',
    terminals: [{ id: 'a', label: 'Side A', x: -24, y: 25 }, { id: 'com', label: 'Middle (COM)', x: 0, y: 25 }, { id: 'b', label: 'Side B', x: 24, y: 25 }],
    props: [{ key: 'pos', label: 'Position', kind: 'choice', value: 'a', choices: [{ value: 'a', label: 'COM to A' }, { value: 'b', label: 'COM to B' }], live: true }],
  },
  {
    type: 'pot', keywords: 'potentiometer knob dial variable resistor turn', name: 'Potentiometer', category: 'Switches & inputs', prefix: 'POT', w: 50, h: 50,
    description: 'A knob. Connect the outer legs to 5V (or 3V3) and GND; the middle leg (wiper) gives a voltage between them.',
    tip: 'Read the wiper with analogRead().',
    terminals: [{ id: 'a', label: 'Outer leg 1', x: -24, y: 35 }, { id: 'w', label: 'Wiper (middle)', x: 0, y: 35 }, { id: 'b', label: 'Outer leg 2', x: 24, y: 35 }],
    props: [
      { key: 'ohms', label: 'Resistance', kind: 'choice', value: 10000, choices: [1000, 10000, 100000].map((v) => ({ value: v, label: ohms(v) })) },
      { key: 'pos', label: 'Knob position', kind: 'slider', value: 0.5, min: 0, max: 1, step: 0.01, live: true },
    ],
  },
  {
    type: 'ldr', keywords: 'light sensor ldr photoresistor brightness dark day night', name: 'Light sensor (LDR)', category: 'Sensors', prefix: 'LDR', w: 30, h: 40,
    description: 'A resistor whose value drops in light: about 1 MΩ in the dark, about 1 kΩ in bright light. Use it with a fixed resistor as a voltage divider.',
    tip: 'Pair it with a 10 kΩ resistor and read the middle point with analogRead().',
    terminals: [{ id: 'a', label: 'Leg 1', x: -6, y: 30 }, { id: 'b', label: 'Leg 2', x: 6, y: 30 }],
    props: [{ key: 'light', label: 'Light level', kind: 'slider', value: 0.5, min: 0, max: 1, step: 0.01, live: true }],
  },
  // ---------------- Transistors
  {
    type: 'npn', keywords: 'transistor npn switch amplifier 2n2222', name: 'NPN transistor (2N2222)', category: 'Transistors', prefix: 'Q', w: 40, h: 50,
    description: 'A current-controlled switch. A small current into the base (B) lets a much bigger current flow from collector (C) to emitter (E). Emitter goes to GND.',
    tip: 'Typical use: a pin through 1 kΩ to the base, the load (motor, relay, LED strip) between + and the collector, the emitter to GND.',
    terminals: [{ id: 'e', label: 'Emitter (E)', x: -12, y: 35 }, { id: 'b', label: 'Base (B)', x: 0, y: 35 }, { id: 'c', label: 'Collector (C)', x: 12, y: 35 }],
    props: [{ key: 'beta', label: 'Gain (β)', kind: 'number', value: 150, min: 20, max: 500, step: 10 }],
  },
  {
    type: 'pnp', keywords: 'transistor pnp switch 2n2907', name: 'PNP transistor (2N2907)', category: 'Transistors', prefix: 'Q', w: 40, h: 50,
    description: 'The mirror of the NPN: the emitter goes to +, and pulling the base LOW (through a resistor) turns it on.',
    terminals: [{ id: 'e', label: 'Emitter (E)', x: -12, y: 35 }, { id: 'b', label: 'Base (B)', x: 0, y: 35 }, { id: 'c', label: 'Collector (C)', x: 12, y: 35 }],
    props: [{ key: 'beta', label: 'Gain (β)', kind: 'number', value: 150, min: 20, max: 500, step: 10 }],
  },
  {
    type: 'nmos', keywords: 'mosfet transistor switch power irlz44n', name: 'N-MOSFET (IRLZ44N)', category: 'Transistors', prefix: 'Q', w: 50, h: 60,
    description: 'A voltage-controlled switch for big loads. The gate (G) needs almost no current; when it is HIGH, current flows from drain (D) to source (S). Source goes to GND.',
    tip: 'Add a 10 kΩ resistor from gate to GND so it stays off while the board starts.',
    terminals: [{ id: 'g', label: 'Gate (G)', x: -12, y: 40 }, { id: 'd', label: 'Drain (D)', x: 0, y: 40 }, { id: 's', label: 'Source (S)', x: 12, y: 40 }],
    props: [],
  },
  // ---------------- Motion & sound
  {
    type: 'motor', keywords: 'motor dc spin fan wheel robot', name: 'DC motor', category: 'Motion & sound', prefix: 'M', w: 60, h: 50,
    description: 'Spins when current flows; reverse the wires to reverse it. A small hobby motor draws about 250 mA, far more than a pin can give: drive it with a transistor.',
    tip: 'Put a diode across it (stripe to +) to protect the transistor from voltage spikes.',
    terminals: [{ id: 'a', label: 'Terminal +', x: -15, y: 35 }, { id: 'b', label: 'Terminal −', x: 15, y: 35 }],
    props: [{ key: 'volts', label: 'Rated voltage', kind: 'choice', value: 6, choices: [3, 6, 12].map((v) => ({ value: v, label: `${v} V` })) }],
  },
  {
    type: 'buzzer', keywords: 'buzzer sound beep alarm', name: 'Active buzzer', category: 'Motion & sound', prefix: 'BZ', w: 40, h: 40,
    description: 'Beeps by itself when it gets power (about 30 mA). Many pins can drive a small one directly.',
    terminals: [{ id: 'p', label: '+ (long leg)', x: -12, y: 30 }, { id: 'n', label: '−', x: 12, y: 30 }],
    props: [],
  },
  {
    type: 'servo', keywords: 'servo motor angle arm robot sg90 rotate', name: 'Servo (SG90)', category: 'Motion & sound', prefix: 'SERVO', w: 60, h: 40,
    description: 'Turns to an angle from 0° to 180° set by a pulse signal. Signal to a PWM pin, power from 5V, and share GND.',
    terminals: [{ id: 'gnd', label: 'GND (brown)', x: -15, y: 30 }, { id: 'vcc', label: 'Power + (red)', x: 0, y: 30 }, { id: 'sig', label: 'Signal (orange)', x: 15, y: 30 }],
    props: [],
  },
  {
    type: 'relay', keywords: 'relay coil switch', name: 'Relay (5 V)', category: 'Motion & sound', prefix: 'K', w: 60, h: 60,
    description: 'An electric switch: current through the coil (about 70 mA) pulls a contact that switches a separate circuit (COM to NO). Drive the coil with a transistor and a flyback diode.',
    tip: 'COM connects to NC when off and to NO when on.',
    terminals: [
      { id: 'c1', label: 'Coil +', x: -30, y: -20 },
      { id: 'c2', label: 'Coil −', x: -30, y: 20 },
      { id: 'com', label: 'COM', x: 30, y: 0 },
      { id: 'no', label: 'NO (normally open)', x: 30, y: -20 },
      { id: 'nc', label: 'NC (normally closed)', x: 30, y: 20 },
    ],
    props: [],
  },
  // ---------------- Power
  {
    type: 'battery', keywords: 'battery power aa 9v supply cell', name: 'Battery', category: 'Power', prefix: 'BAT', w: 40, h: 70,
    description: 'A separate power source. Connect its − to the board\'s GND when it powers parts that the board controls.',
    tip: 'A 9 V battery cannot give much current: use AA packs for motors.',
    terminals: [{ id: 'p', label: '+', x: -10, y: -45 }, { id: 'n', label: '−', x: 10, y: -45 }],
    props: [{ key: 'volts', label: 'Battery', kind: 'choice', value: 6, choices: [{ value: 3, label: '3 V (2 × AA)' }, { value: 4.5, label: '4.5 V (3 × AA)' }, { value: 6, label: '6 V (4 × AA)' }, { value: 9, label: '9 V block' }, { value: 12, label: '12 V pack' }, { value: 3.7, label: '3.7 V Li-ion (18650)' }, { value: 7.4, label: '7.4 V Li-ion (2 × 18650)' }] }],
  },
  // ---------------- Sensors
  {
    type: 'dht22', keywords: 'temperature humidity weather dht22 dht11 thermometer', name: 'DHT22 sensor', category: 'Sensors', prefix: 'DHT', w: 40, h: 50,
    description: 'Temperature and humidity on one data wire. Power 3.3–5.5 V. Read it with the DHT library.',
    terminals: [{ id: 'vcc', label: 'VCC (+)', x: -12, y: 35 }, { id: 'data', label: 'Data', x: 0, y: 35 }, { id: 'gnd', label: 'GND', x: 12, y: 35 }],
    props: [
      { key: 'temp', label: 'Temperature', kind: 'slider', value: 22.5, min: -10, max: 50, step: 0.5, unit: '°C', live: true },
      { key: 'hum', label: 'Humidity', kind: 'slider', value: 45, min: 0, max: 100, step: 1, unit: '%', live: true },
    ],
  },
  {
    type: 'bme280', keywords: 'temperature humidity pressure weather altitude barometer bme280 i2c', name: 'BME280 sensor (I2C)', category: 'Sensors', prefix: 'BME', w: 50, h: 40,
    description: 'Temperature, humidity and air pressure over I2C (SDA, SCL). Power it from 3.3 V only.',
    terminals: [{ id: 'vcc', label: 'VCC (3.3 V)', x: -18, y: 30 }, { id: 'gnd', label: 'GND', x: -6, y: 30 }, { id: 'scl', label: 'SCL', x: 6, y: 30 }, { id: 'sda', label: 'SDA', x: 18, y: 30 }],
    props: [
      { key: 'address', label: 'I2C address', kind: 'choice', value: 118, choices: [{ value: 118, label: '0x76' }, { value: 119, label: '0x77' }] },
      { key: 'temp', label: 'Temperature', kind: 'slider', value: 21.8, min: -10, max: 50, step: 0.5, unit: '°C', live: true },
      { key: 'hum', label: 'Humidity', kind: 'slider', value: 48, min: 0, max: 100, step: 1, unit: '%', live: true },
      { key: 'pressure', label: 'Pressure', kind: 'slider', value: 1013, min: 950, max: 1050, step: 1, unit: 'hPa', live: true },
    ],
  },
];

export const LIBRARY: CompDef[] = [...BASE_PARTS, ...MORE_PARTS, ...ADVANCED_PARTS];

export const CATEGORIES: Category[] = ['Easy modules', 'Basics', 'Lights', 'Displays', 'Switches & inputs', 'Sensors', 'Motion & sound', 'Transistors', 'Chips & modules', 'Power'];

export const compDef = (type: string): CompDef => {
  const d = LIBRARY.find((x) => x.type === type);
  if (!d) throw new Error(`Unknown part type ${type}`);
  return d;
};

/** Default settings for a new part. */
export const defaultProps = (type: string): Record<string, number | string> => Object.fromEntries(compDef(type).props.map((p) => [p.key, p.value]));
