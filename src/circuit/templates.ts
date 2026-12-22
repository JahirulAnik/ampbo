// Starter projects for the Studio, laid out next to whichever board is chosen.
import type { Board, Pin } from '../engine';
import { defaultProps } from './library';
import { spreadParts } from './arrange';
import { bodyBox } from './layout';
import { EMPTY_SKETCH, newProject, type StudioPart, type StudioProject, type StudioWire, type TermRef } from './project';

export interface Template {
  id: string;
  name: string;
  summary: string;
  build: (board: Board) => StudioProject;
}

export const PWM_OK = (p: Pin) => p.functions.includes('pwm') && p.functions.includes('digital') && !p.boot && !p.functions.some((f) => /^(uart|i2c|spi)/.test(f));
/** An LED resistor for this board: boards whose pins give little current (the Uno R4: 8 mA) need a bigger one. */
export const ledOhms = (b: Board) => (b.pins.some((p) => p.functions.includes('digital') && (p.maxCurrentMa ?? 20) < 12) ? 470 : 220);

export const pwmPins = (b: Board) => {
  const good = b.pins.filter(PWM_OK);
  return good.length >= 3 ? good : [...good, ...b.pins.filter((p) => p.functions.includes('pwm') && !p.boot && !good.includes(p))];
};
export const gnd = (b: Board, n = 0) => b.pins.filter((p) => p.functions.includes('gnd'))[n]?.id ?? b.pins.find((p) => p.functions.includes('gnd'))!.id;
export const rail5 = (b: Board) => (b.pins.find((p) => p.functions.includes('power-5v')) ?? b.pins.find((p) => p.functions.includes('power')))!.id;
export const railLogic = (b: Board) => (b.logicVoltage === 5 ? rail5(b) : (b.pins.find((p) => p.functions.includes('power-3v3')) ?? b.pins.find((p) => p.functions.includes('power')))!.id);
/** False on boards without analog inputs, like the Raspberry Pi 4. */
export const hasAnalog = (b: Board) => b.pins.some((p) => p.functions.includes('adc'));
export const adcPin = (b: Board) => (b.pins.find((p) => p.functions.includes('adc') && !p.adc2 && !p.boot) ?? b.pins.find((p) => p.functions.includes('adc')))!;
export const adcMax = (b: Board) => (/^ESP32/.test(b.mcu) ? 4095 : 1023);

export function frame(board: Board) {
  const body = bodyBox(board);
  return { x0: body.x + body.width + 90, y0: body.y + 40 };
}

export const part = (id: string, type: string, x: number, y: number, props: Record<string, number | string> = {}, rot: StudioPart['rot'] = 0): StudioPart => ({ id, type, x, y, rot, props: { ...defaultProps(type), ...props } });

let wc = 0;
export const wire = (a: TermRef, b: TermRef, color: string): StudioWire => ({ id: `t${wc++}`, a, b, color });
export const T = (part: string, term: string): TermRef => ({ part, term });
export const P = (pin: string): TermRef => ({ pin });
export const RED = '#e53935';
export const BLACK = '#212121';
export const SIG = ['#f59e0b', '#22c55e', '#3b82f6', '#a855f7'];

export const make = (board: Board, name: string, description: string, parts: StudioPart[], wires: StudioWire[], code: string): StudioProject => spreadParts({ ...newProject(board.id, name), description, parts, wires, code }, board);

export const TEMPLATES: Template[] = [
  {
    id: 'blank',
    name: 'Blank project',
    summary: 'Just the board. Add any parts and wire them your way.',
    build: (b) => make(b, 'My project', '', [], [], EMPTY_SKETCH),
  },
  {
    id: 'led',
    name: 'LED with a resistor',
    summary: 'The classic first circuit: a pin, a resistor and an LED, blinking.',
    build: (b) => {
      const { x0, y0 } = frame(b);
      const pin = pwmPins(b)[0];
      return make(
        b,
        'Blinking LED',
        'A pin drives an LED through a resistor that limits the current to about 12 mA.',
        [part('R1', 'resistor', x0, y0, { ohms: ledOhms(b) }), part('LED1', 'led', x0 + 110, y0 - 20, { color: 'red' })],
        [wire(P(pin.id), T('R1', 'a'), SIG[0]), wire(T('R1', 'b'), T('LED1', 'a'), SIG[0]), wire(T('LED1', 'k'), P(gnd(b)), BLACK)],
        `const int LED_PIN = ${pin.code};\n\nvoid setup() {\n  pinMode(LED_PIN, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(LED_PIN, HIGH);\n  delay(500);\n  digitalWrite(LED_PIN, LOW);\n  delay(500);\n}\n`,
      );
    },
  },
  {
    id: 'button',
    name: 'Button turns on an LED',
    summary: 'Read a push button with INPUT_PULLUP and light an LED while it is pressed.',
    build: (b) => {
      const { x0, y0 } = frame(b);
      const [ledPin, btnPin] = pwmPins(b);
      return make(
        b,
        'Button and LED',
        'Press ▶ Run, then hold the button: the LED lights up. The pin uses its built-in pull-up resistor: it reads HIGH until the button connects it to GND, so pressed reads LOW.',
        [part('SW1', 'button', x0, y0 + 130), part('R1', 'resistor', x0, y0, { ohms: ledOhms(b) }), part('LED1', 'led', x0 + 110, y0 - 20, { color: 'green' })],
        [
          wire(P(ledPin.id), T('R1', 'a'), SIG[0]),
          wire(T('R1', 'b'), T('LED1', 'a'), SIG[0]),
          wire(T('LED1', 'k'), P(gnd(b, 0)), BLACK),
          wire(P(btnPin.id), T('SW1', 'a'), SIG[2]),
          wire(T('SW1', 'b'), P(gnd(b, 1)), BLACK),
        ],
        `// The LED lights while the button is held down.
const int BUTTON_PIN = ${btnPin.code};
const int LED_PIN = ${ledPin.code};

void setup() {
  pinMode(BUTTON_PIN, INPUT_PULLUP);  // HIGH until the button connects it to GND
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  if (digitalRead(BUTTON_PIN) == LOW) {   // pressed
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(LED_PIN, LOW);
  }
}
`,
      );
    },
  },
  {
    id: 'motor',
    name: 'Transistor drives a motor',
    summary: 'A pin switches a 6 V motor through an NPN transistor, with a flyback diode and a button.',
    build: (b) => {
      const { x0, y0 } = frame(b);
      const [mPin, bPin] = pwmPins(b);
      return make(
        b,
        'Motor with a transistor',
        'The pin gives only a few mA into the transistor base; the transistor switches the 250 mA the motor needs from the battery. The diode protects the transistor. Hold the button to run the motor.',
        [
          part('SW1', 'button', x0, y0 - 10),
          part('R1', 'resistor', x0, y0 + 90, { ohms: 1000 }),
          part('Q1', 'npn', x0 + 110, y0 + 110),
          part('M1', 'motor', x0 + 230, y0 + 10, { volts: 6 }),
          part('D1', 'diode', x0 + 230, y0 - 70, {}, 180),
          part('B1', 'battery', x0 + 340, y0 + 150, { volts: 6 }),
        ],
        [
          wire(P(bPin.id), T('SW1', 'a'), SIG[1]),
          wire(T('SW1', 'b'), P(gnd(b, 0)), BLACK),
          wire(P(mPin.id), T('R1', 'a'), SIG[0]),
          wire(T('R1', 'b'), T('Q1', 'b'), SIG[0]),
          wire(T('Q1', 'e'), P(gnd(b, 1)), BLACK),
          wire(T('Q1', 'c'), T('M1', 'b'), SIG[2]),
          wire(T('B1', 'p'), T('M1', 'a'), RED),
          wire(T('B1', 'n'), P(gnd(b, 1)), BLACK),
          wire(T('D1', 'k'), T('M1', 'a'), RED),
          wire(T('D1', 'a'), T('M1', 'b'), SIG[2]),
        ],
        `// Hold the button to run the motor.\nconst int BUTTON_PIN = ${bPin.code};\nconst int MOTOR_PIN = ${mPin.code};   // goes to the transistor base through 1 kΩ\n\nvoid setup() {\n  pinMode(BUTTON_PIN, INPUT_PULLUP);\n  pinMode(MOTOR_PIN, OUTPUT);\n}\n\nvoid loop() {\n  bool pressed = digitalRead(BUTTON_PIN) == LOW;\n  digitalWrite(MOTOR_PIN, pressed ? HIGH : LOW);\n}\n`,
      );
    },
  },
  {
    id: 'battery',
    name: 'Battery, switch and LED (no code)',
    summary: 'A circuit without the board: a 9 V battery, a switch, a resistor and an LED. Flip the switch.',
    build: (b) => {
      const { x0, y0 } = frame(b);
      return make(
        b,
        'Battery light',
        'No microcontroller needed: the switch closes the loop and current flows from the battery through the resistor and LED. 9 V − 2 V = 7 V across 470 Ω ≈ 15 mA.',
        [part('B1', 'battery', x0, y0 + 80, { volts: 9 }), part('S1', 'switch', x0 + 110, y0 - 20), part('R1', 'resistor', x0 + 230, y0, { ohms: 470 }), part('LED1', 'led', x0 + 330, y0 + 50, { color: 'green' })],
        [wire(T('B1', 'p'), T('S1', 'com'), RED), wire(T('S1', 'b'), T('R1', 'a'), RED), wire(T('R1', 'b'), T('LED1', 'a'), SIG[1]), wire(T('LED1', 'k'), T('B1', 'n'), BLACK)],
        EMPTY_SKETCH,
      );
    },
  },
  {
    id: 'night',
    name: 'Night light (light sensor)',
    summary: 'A light sensor and a 10 kΩ resistor make a voltage divider; the LED gets brighter as it gets darker.',
    build: (b) => {
      const { x0, y0 } = frame(b);
      const a = adcPin(b);
      const pin = pwmPins(b).find((p) => p.id !== a.id)!;
      return make(
        b,
        'Night light',
        'Press ▶ Run, then click the LDR and move its light slider: in the dark its resistance rises, the voltage on the analog pin drops, and the code makes the LED brighter.',
        [part('LDR1', 'ldr', x0, y0), part('R1', 'resistor', x0 + 20, y0 + 110, { ohms: 10000 }, 90), part('R2', 'resistor', x0 + 160, y0 + 40, { ohms: ledOhms(b) }), part('LED1', 'led', x0 + 260, y0 + 20, { color: 'yellow' })],
        [
          wire(P(railLogic(b)), T('LDR1', 'a'), RED),
          wire(T('LDR1', 'b'), P(a.id), SIG[3]),
          wire(T('LDR1', 'b'), T('R1', 'a'), SIG[3]),
          wire(T('R1', 'b'), P(gnd(b)), BLACK),
          wire(P(pin.id), T('R2', 'a'), SIG[0]),
          wire(T('R2', 'b'), T('LED1', 'a'), SIG[0]),
          wire(T('LED1', 'k'), P(gnd(b, 1)), BLACK),
        ],
        `// The darker it is, the brighter the LED.\nconst int SENSOR_PIN = ${a.code};\nconst int LED_PIN = ${pin.code};\n\nvoid setup() {\n  Serial.begin(9600);\n}\n\nvoid loop() {\n  int light = analogRead(SENSOR_PIN);          // high = bright\n  int brightness = map(light, 0, ${adcMax(b)}, 255, 0);\n  analogWrite(LED_PIN, constrain(brightness, 0, 255));\n  Serial.println(light);\n  delay(100);\n}\n`,
      );
    },
  },
  {
    id: 'relay',
    name: 'Relay switches a motor',
    summary: 'A transistor drives a relay coil (with its flyback diode); the relay switches a battery-powered motor.',
    build: (b) => {
      const { x0, y0 } = frame(b);
      const pin = pwmPins(b)[0];
      return make(
        b,
        'Relay',
        'The board never touches the motor circuit: it switches the relay coil through a transistor, and the relay contact (COM to NO) switches the motor on its own battery.',
        [
          part('R1', 'resistor', x0, y0 + 100, { ohms: 1000 }),
          part('Q1', 'npn', x0 + 110, y0 + 120),
          part('K1', 'relay', x0 + 200, y0),
          part('D1', 'diode', x0 + 110, y0 - 10, {}, 90),
          part('B1', 'battery', x0 + 330, y0 + 140, { volts: 6 }),
          part('M1', 'motor', x0 + 330, y0 - 40, { volts: 6 }),
        ],
        [
          wire(P(pin.id), T('R1', 'a'), SIG[0]),
          wire(T('R1', 'b'), T('Q1', 'b'), SIG[0]),
          wire(T('Q1', 'e'), P(gnd(b)), BLACK),
          wire(P(rail5(b)), T('K1', 'c1'), RED),
          wire(T('K1', 'c2'), T('Q1', 'c'), SIG[2]),
          wire(T('D1', 'k'), T('K1', 'c1'), RED),
          wire(T('D1', 'a'), T('K1', 'c2'), SIG[2]),
          wire(T('B1', 'p'), T('K1', 'com'), RED),
          wire(T('K1', 'no'), T('M1', 'a'), SIG[1]),
          wire(T('M1', 'b'), T('B1', 'n'), BLACK),
        ],
        `// Switch the relay on and off every 2 seconds.\nconst int RELAY_PIN = ${pin.code};\n\nvoid setup() {\n  pinMode(RELAY_PIN, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(RELAY_PIN, HIGH);\n  delay(2000);\n  digitalWrite(RELAY_PIN, LOW);\n  delay(2000);\n}\n`,
      );
    },
  },
  {
    id: 'rgb',
    name: 'RGB colour mixer',
    summary: 'Three PWM pins and three resistors fade an RGB LED through the colours.',
    build: (b) => {
      const { x0, y0 } = frame(b);
      const [pr, pg, pb] = pwmPins(b);
      const ohms = ledOhms(b);
      return make(
        b,
        'RGB colours',
        'Each colour of the RGB LED has its own pin and resistor. PWM sets how bright each colour is, which mixes new colours.',
        [part('R1', 'resistor', x0, y0, { ohms }), part('R2', 'resistor', x0, y0 + 50, { ohms }), part('R3', 'resistor', x0, y0 + 100, { ohms }), part('RGB1', 'rgbled', x0 + 150, y0 + 20)],
        [
          wire(P(pr.id), T('R1', 'a'), '#e53935'),
          wire(P(pg.id), T('R2', 'a'), '#22c55e'),
          wire(P(pb.id), T('R3', 'a'), '#3b82f6'),
          wire(T('R1', 'b'), T('RGB1', 'r'), '#e53935'),
          wire(T('R2', 'b'), T('RGB1', 'g'), '#22c55e'),
          wire(T('R3', 'b'), T('RGB1', 'b'), '#3b82f6'),
          wire(T('RGB1', 'k'), P(gnd(b)), BLACK),
        ],
        `const int RED_PIN = ${pr.code};\nconst int GREEN_PIN = ${pg.code};\nconst int BLUE_PIN = ${pb.code};\n\nvoid color(int r, int g, int b) {\n  analogWrite(RED_PIN, r);\n  analogWrite(GREEN_PIN, g);\n  analogWrite(BLUE_PIN, b);\n}\n\nvoid setup() {}\n\nvoid loop() {\n  for (int i = 0; i < 256; i += 5) { color(255 - i, i, 0); delay(30); }\n  for (int i = 0; i < 256; i += 5) { color(0, 255 - i, i); delay(30); }\n  for (int i = 0; i < 256; i += 5) { color(i, 0, 255 - i); delay(30); }\n}\n`,
      );
    },
  },
];
