// Guided missions for the Workbench. Each mission can set its circuit up for you, gives starter code,
// and checks itself from what the running simulation shows (LEDs blinking, buttons pressed, ...).
import type { Board, Pin } from '../engine';
import type { SolveResult } from './solver';
import { simProfile } from '../sim/profile';
import type { StudioProject } from './project';
import { BLACK, P, RED, SIG, T, adcMax, adcPin, frame, gnd, make, part, pwmPins, rail5, railLogic, wire } from './templates';

export type Level = 'First steps' | 'Beginner' | 'Next level';

/** What the Workbench saw while the sketch ran. */
export interface Observation {
  toggles: Record<string, number>;
  levels: Record<string, Set<number>>;
  presses: Record<string, number>;
  /** Presses during which an LED or buzzer switched on. */
  followed: number;
  servoMin: Record<string, number>;
  servoMax: Record<string, number>;
  beeps: Record<string, number>;
  motorMax: number;
  serialLines: number;
  numberLines: number;
  oledText: string;
}

export const emptyObservation = (): Observation => ({ toggles: {}, levels: {}, presses: {}, followed: 0, servoMin: {}, servoMax: {}, beeps: {}, motorMax: 0, serialLines: 0, numberLines: 0, oledText: '' });

export interface Mission {
  id: string;
  title: string;
  level: Level;
  minutes: number;
  /** What you learn, in one sentence. */
  summary: string;
  /** Part types this mission needs (repeat a type for several). */
  needs: string[];
  /** What to do and watch once it runs. */
  goal: string;
  /** A short lesson shown with the steps. */
  learn: string[];
  /** The finished circuit and starter code. */
  build: (board: Board) => StudioProject;
  /** Boards this mission works on (default: all Arduino-style boards). */
  available?: (b: Board) => boolean;
  /** True once the running sketch has shown the goal. */
  done: (o: Observation, p: StudioProject) => boolean;
  /** What to try next once done. */
  extra: string;
}

/** How much a pin's other jobs get in the way (lower is a better free pin). */
const cost = (p: Pin) =>
  (p.boot ? 10 : 0) + (p.functions.some((f) => /^uart/.test(f)) ? 4 : 0) + (p.functions.some((f) => /^spi/.test(f)) ? 2 : 0) + (p.functions.some((f) => /^i2c/.test(f)) ? 1 : 0) + (p.functions.includes('pwm') ? 0.5 : 0);
/** Digital pins, best free ones first, skipping the ones given. */
export const digitalPins = (b: Board, skip: string[] = []) =>
  b.pins.filter((p) => p.functions.includes('digital') && !skip.includes(p.id)).sort((x, y) => cost(x) - cost(y));
export const i2cPins = (b: Board) => ({
  sda: b.pins.find((p) => p.functions.includes('i2c0-sda')) ?? b.pins.find((p) => p.functions.some((f) => /^i2c\d?-sda$/.test(f)))!,
  scl: b.pins.find((p) => p.functions.includes('i2c0-scl')) ?? b.pins.find((p) => p.functions.some((f) => /^i2c\d?-scl$/.test(f)))!,
});
const ofType = (p: StudioProject, type: string) => p.parts.filter((x) => x.type === type).map((x) => x.id);
const n = (r: Record<string, number>, k: string) => r[k] ?? 0;
const servoHeader = (b: Board) => b.arduino?.servoHeader ?? 'Servo.h';

export const MISSIONS: Mission[] = [
  {
    id: 'blink-builtin',
    title: 'Hello, LED',
    level: 'First steps',
    minutes: 2,
    summary: 'Make the LED that is already on the board blink. No parts, no wires: just your first code.',
    needs: [],
    available: (b) => simProfile(b).builtin !== null,
    goal: 'Press ▶ Run and watch the small "L" LED on the board blink.',
    learn: [
      'Every Arduino program has setup(), which runs once, and loop(), which repeats forever.',
      'pinMode(LED_BUILTIN, OUTPUT) makes the LED pin an output. digitalWrite(..., HIGH) puts out voltage: the LED turns on.',
      'delay(500) waits half a second.',
    ],
    build: (b) =>
      make(b, 'Hello, LED', 'The LED on the board blinks.', [], [], `// Blink the LED on the board.
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);   // the LED pin is an output
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);  // LED on
  delay(500);                       // wait half a second
  digitalWrite(LED_BUILTIN, LOW);   // LED off
  delay(500);
}
`),
    done: (o) => n(o.toggles, '@builtin') >= 4,
    extra: 'Change both 500s to 100: the LED blinks five times faster.',
  },
  {
    id: 'first-led',
    title: 'Your first circuit',
    level: 'First steps',
    minutes: 3,
    summary: 'Plug an LED module into a pin and make it blink.',
    needs: ['ledmod'],
    goal: 'The LED module on your bench should blink.',
    learn: [
      'A module is a small board with the extra parts already on it. The LED module has its resistor built in, so it is safe on any pin.',
      'Wire SIG to a pin and GND to a GND pin. The pin number in your code must match the pin you wired.',
    ],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const pin = pwmPins(b)[0];
      return make(b, 'Your first circuit', 'An LED module blinks.', [part('LED1', 'ledmod', x0, y0)], [wire(P(pin.id), T('LED1', 'sig'), SIG[0]), wire(T('LED1', 'gnd'), P(gnd(b)), BLACK)], `const int LED_PIN = ${pin.code};   // the pin SIG is wired to

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(1000);
  digitalWrite(LED_PIN, LOW);
  delay(1000);
}
`);
    },
    done: (o, p) => ofType(p, 'ledmod').some((id) => n(o.toggles, id) >= 4),
    extra: 'Make it blink SOS: three short, three long, three short flashes.',
  },
  {
    id: 'button-led',
    title: 'Push the button',
    level: 'Beginner',
    minutes: 4,
    summary: 'Read a button module and light an LED while it is pressed.',
    needs: ['btnmod', 'ledmod'],
    goal: 'Press ▶ Run, then press and hold the button on the bench a few times: the LED should follow it.',
    learn: ['digitalRead(pin) tells you if a pin is HIGH or LOW. The button module gives HIGH while pressed.', 'if (...) { } else { } lets your code decide what to do.'],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const led = pwmPins(b)[0];
      const btn = digitalPins(b, [led.id])[0];
      return make(
        b,
        'Push the button',
        'The LED lights while the button is held.',
        [part('BTN1', 'btnmod', x0, y0 + 120), part('LED1', 'ledmod', x0 + 20, y0)],
        [wire(P(rail5(b)), T('BTN1', 'vcc'), RED), wire(P(btn.id), T('BTN1', 'out'), SIG[2]), wire(T('BTN1', 'gnd'), P(gnd(b, 1)), BLACK), wire(P(led.id), T('LED1', 'sig'), SIG[0]), wire(T('LED1', 'gnd'), P(gnd(b)), BLACK)],
        `const int BUTTON_PIN = ${btn.code};
const int LED_PIN = ${led.code};

void setup() {
  pinMode(BUTTON_PIN, INPUT);
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  if (digitalRead(BUTTON_PIN) == HIGH) {   // pressed
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(LED_PIN, LOW);
  }
}
`,
      );
    },
    done: (o, p) => ofType(p, 'btnmod').some((id) => n(o.presses, id) >= 2) && o.followed >= 2,
    extra: 'Make each press switch the LED: on, then off on the next press.',
  },
  {
    id: 'dimmer',
    title: 'Dimmer knob',
    level: 'Beginner',
    minutes: 5,
    summary: 'Read a knob with analogRead() and dim an LED with analogWrite().',
    needs: ['knobmod', 'ledmod'],
    goal: 'Run it, then click the knob and move its slider in the Part panel: the LED should get brighter and dimmer.',
    learn: [
      'analogRead() turns a voltage into a number (0 to 1023 on most boards).',
      'analogWrite() on a PWM pin (marked ~) switches it on and off very fast: the LED looks dimmer or brighter.',
      'map() converts the knob range into the LED range.',
    ],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const a = adcPin(b);
      const led = pwmPins(b).find((p) => p.id !== a.id)!;
      return make(
        b,
        'Dimmer knob',
        'Turn the knob to dim the LED.',
        [part('KNOB1', 'knobmod', x0, y0 + 120), part('LED1', 'ledmod', x0 + 20, y0)],
        [wire(P(railLogic(b)), T('KNOB1', 'vcc'), RED), wire(P(a.id), T('KNOB1', 'out'), SIG[3]), wire(T('KNOB1', 'gnd'), P(gnd(b, 1)), BLACK), wire(P(led.id), T('LED1', 'sig'), SIG[0]), wire(T('LED1', 'gnd'), P(gnd(b)), BLACK)],
        `const int KNOB_PIN = ${a.code};
const int LED_PIN = ${led.code};   // a PWM pin

void setup() {
  Serial.begin(9600);
}

void loop() {
  int knob = analogRead(KNOB_PIN);                 // 0 to ${adcMax(b)}
  int brightness = map(knob, 0, ${adcMax(b)}, 0, 255);
  analogWrite(LED_PIN, brightness);
  Serial.println(brightness);
  delay(50);
}
`,
      );
    },
    done: (o, p) => ofType(p, 'ledmod').some((id) => (o.levels[id]?.size ?? 0) >= 5),
    extra: 'Make the LED switch off completely when the knob is below a quarter turn.',
  },
  {
    id: 'alarm',
    title: 'Doorbell',
    level: 'Beginner',
    minutes: 4,
    summary: 'A button that plays a tone on a buzzer.',
    needs: ['btnmod', 'buzzmod'],
    goal: 'Run it and press the button a few times: you hear a ding (turn your sound on).',
    learn: ['tone(pin, frequency) plays a note: 440 is the note A. noTone() stops it.'],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const buz = pwmPins(b)[0];
      const btn = digitalPins(b, [buz.id])[0];
      return make(
        b,
        'Doorbell',
        'Press the button to ring.',
        [part('BTN1', 'btnmod', x0, y0 + 120), part('BUZ1', 'buzzmod', x0 + 20, y0)],
        [wire(P(rail5(b)), T('BTN1', 'vcc'), RED), wire(P(btn.id), T('BTN1', 'out'), SIG[2]), wire(T('BTN1', 'gnd'), P(gnd(b, 1)), BLACK), wire(P(rail5(b)), T('BUZ1', 'vcc'), RED), wire(P(buz.id), T('BUZ1', 'sig'), SIG[0]), wire(T('BUZ1', 'gnd'), P(gnd(b)), BLACK)],
        `const int BUTTON_PIN = ${btn.code};
const int BUZZER_PIN = ${buz.code};

void setup() {
  pinMode(BUTTON_PIN, INPUT);
  pinMode(BUZZER_PIN, OUTPUT);
}

void loop() {
  if (digitalRead(BUTTON_PIN) == HIGH) {
    tone(BUZZER_PIN, 880);   // ding
    delay(200);
    tone(BUZZER_PIN, 660);   // dong
    delay(300);
    noTone(BUZZER_PIN);
  }
}
`,
      );
    },
    done: (o, p) => ofType(p, 'btnmod').some((id) => n(o.presses, id) >= 2) && ofType(p, 'buzzmod').some((id) => n(o.beeps, id) >= 2),
    extra: 'Play a short melody: a list of notes in an array and a for loop.',
  },
  {
    id: 'servo-sweep',
    title: 'Servo sweep',
    level: 'Beginner',
    minutes: 4,
    summary: 'Move a servo arm from 0° to 180° and back, the first step to a robot arm.',
    needs: ['servo'],
    goal: 'The servo arm should sweep all the way from 0° to 180°.',
    learn: ['The Servo library makes the pulses a servo needs. write(angle) turns it to that angle.', 'A for loop counts: for (int a = 0; a <= 180; a += 2) { ... }'],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const pin = pwmPins(b)[0];
      return make(b, 'Servo sweep', 'A servo sweeps back and forth.', [part('SERVO1', 'servo', x0 + 20, y0)], [wire(P(rail5(b)), T('SERVO1', 'vcc'), RED), wire(T('SERVO1', 'gnd'), P(gnd(b)), BLACK), wire(P(pin.id), T('SERVO1', 'sig'), SIG[0])], `#include <${servoHeader(b)}>

Servo arm;

void setup() {
  arm.attach(${pin.code});
}

void loop() {
  for (int angle = 0; angle <= 180; angle += 2) {
    arm.write(angle);
    delay(15);
  }
  for (int angle = 180; angle >= 0; angle -= 2) {
    arm.write(angle);
    delay(15);
  }
}
`);
    },
    done: (o, p) => ofType(p, 'servo').some((id) => (o.servoMin[id] ?? 999) <= 10 && (o.servoMax[id] ?? -1) >= 170),
    extra: 'Add a knob module and make the servo follow it.',
  },
  {
    id: 'distance',
    title: 'Measure distance',
    level: 'Next level',
    minutes: 6,
    summary: 'Use an ultrasonic sensor to measure how far away something is, like a bat.',
    needs: ['hcsr04'],
    goal: 'The Serial Monitor (Code tab) shows the distance. Click the sensor and move its distance slider.',
    learn: [
      'The HC-SR04 sends a click of sound when TRIG gets a 10 µs pulse, then holds ECHO HIGH until the echo comes back.',
      'pulseIn(ECHO, HIGH) measures that time in microseconds. Sound needs 58 µs per centimetre there and back.',
    ],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const [trig, echo] = digitalPins(b);
      return make(
        b,
        'Measure distance',
        'An ultrasonic sensor measures distance.',
        [part('SONAR1', 'hcsr04', x0 + 40, y0)],
        [wire(P(rail5(b)), T('SONAR1', 'vcc'), RED), wire(P(trig.id), T('SONAR1', 'trig'), SIG[1]), wire(P(echo.id), T('SONAR1', 'echo'), SIG[2]), wire(T('SONAR1', 'gnd'), P(gnd(b)), BLACK)],
        `const int TRIG_PIN = ${trig.code};
const int ECHO_PIN = ${echo.code};

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
}

void loop() {
  digitalWrite(TRIG_PIN, HIGH);        // a 10 µs pulse starts a measurement
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long us = pulseIn(ECHO_PIN, HIGH);   // how long the echo took
  long cm = us / 58;
  Serial.print("Distance: ");
  Serial.print(cm);
  Serial.println(" cm");
  delay(300);
}
`,
      );
    },
    done: (o) => o.numberLines >= 3,
    extra: 'Light an LED module when something is closer than 20 cm.',
  },
  {
    id: 'oled',
    title: 'Hello, screen',
    level: 'Next level',
    minutes: 6,
    summary: 'Show text and a counter on a small OLED display.',
    needs: ['oled'],
    goal: 'The OLED on your bench should show "Hello!" and a counter.',
    learn: ['The display talks over I2C: two wires, SDA (data) and SCL (clock), shared by many devices.', 'Draw first (print, drawRect...), then call display.display() to show it.'],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const { sda, scl } = i2cPins(b);
      const vcc = railLogic(b);
      return make(
        b,
        'Hello, screen',
        'Text on an OLED display.',
        [part('OLED1', 'oled', x0 + 40, y0 + 60)],
        [wire(T('OLED1', 'gnd'), P(gnd(b)), BLACK), wire(P(vcc), T('OLED1', 'vcc'), RED), wire(P(scl.id), T('OLED1', 'scl'), SIG[2]), wire(P(sda.id), T('OLED1', 'sda'), SIG[1])],
        `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
int count = 0;

void setup() {
  ${b.arduino?.i2cInit[0]?.includes('{sda}') ? `Wire.begin(${sda.code}, ${scl.code});` : 'Wire.begin();'}
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
}

void loop() {
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(2);
  display.setCursor(0, 0);
  display.println("Hello!");
  display.setTextSize(1);
  display.setCursor(0, 30);
  display.print("Count: ");
  display.println(count);
  display.drawRect(0, 50, 128, 12, SSD1306_WHITE);
  display.fillRect(2, 52, count % 124, 8, SSD1306_WHITE);
  display.display();
  count++;
  delay(100);
}
`,
      );
    },
    done: (o) => /Hello/.test(o.oledText),
    extra: 'Show the distance from the ultrasonic sensor on the screen.',
  },
  {
    id: 'traffic',
    title: 'Traffic light',
    level: 'Next level',
    minutes: 6,
    summary: 'Control three LEDs with timing to build a traffic light.',
    needs: ['ledmod', 'ledmod', 'ledmod'],
    goal: 'The green, yellow and red LEDs should light in turn.',
    learn: ['Your own function, light(pin, ms), saves writing the same lines three times.'],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const [g, y, r] = pwmPins(b);
      return make(
        b,
        'Traffic light',
        'Green, yellow, red.',
        [part('LED1', 'ledmod', x0, y0, { color: 'green' }), part('LED2', 'ledmod', x0 + 70, y0, { color: 'yellow' }), part('LED3', 'ledmod', x0 + 140, y0, { color: 'red' })],
        [wire(P(g.id), T('LED1', 'sig'), SIG[1]), wire(P(y.id), T('LED2', 'sig'), SIG[0]), wire(P(r.id), T('LED3', 'sig'), RED), wire(T('LED1', 'gnd'), P(gnd(b)), BLACK), wire(T('LED2', 'gnd'), P(gnd(b)), BLACK), wire(T('LED3', 'gnd'), P(gnd(b, 1)), BLACK)],
        `const int GREEN = ${g.code};
const int YELLOW = ${y.code};
const int RED = ${r.code};

void light(int pin, int ms) {
  digitalWrite(GREEN, LOW);
  digitalWrite(YELLOW, LOW);
  digitalWrite(RED, LOW);
  digitalWrite(pin, HIGH);
  delay(ms);
}

void setup() {
  pinMode(GREEN, OUTPUT);
  pinMode(YELLOW, OUTPUT);
  pinMode(RED, OUTPUT);
}

void loop() {
  light(GREEN, 2000);
  light(YELLOW, 700);
  light(RED, 2000);
}
`,
      );
    },
    done: (o, p) => {
      const leds = ofType(p, 'ledmod');
      // every light has been on, and the lights have changed a few times
      return leds.length >= 3 && leds.every((id) => [...(o.levels[id] ?? [])].some((l) => l >= 10)) && leds.reduce((sum, id) => sum + n(o.toggles, id), 0) >= 3;
    },
    extra: 'Add a button for pedestrians: pressing it turns the light red sooner.',
  },
];

export const LEVELS: Level[] = ['First steps', 'Beginner', 'Next level'];
export const missionById = (id: string | undefined) => MISSIONS.find((m) => m.id === id);

/** Turns one frame of the running simulation into observations. */
export class Observer {
  o = emptyObservation();
  private last: Record<string, boolean> = {};
  private serialLen = 0;
  private pressing = false;
  private pressLit = false;

  reset() {
    this.o = emptyObservation();
    this.last = {};
    this.serialLen = 0;
  }

  private edge(key: string, on: boolean, into: Record<string, number>) {
    if (this.last[key] !== undefined && this.last[key] !== on) into[key] = (into[key] ?? 0) + 1;
    this.last[key] = on;
  }

  frame(p: StudioProject, res: SolveResult, extra: { builtin: number | null; serial: string; angles: Record<string, number | undefined>; pressed: Set<string>; oledText: string }) {
    const o = this.o;
    let anyOn = false;
    for (const part of p.parts) {
      const r = res.parts[part.id];
      if (!r) continue;
      if (part.type === 'led' || part.type === 'ledmod') {
        const b = r.brightness ?? 0;
        this.edge(part.id, b > 0.5, o.toggles);
        (o.levels[part.id] ??= new Set()).add(Math.round(b * 20));
        if (b > 0.5) anyOn = true;
      }
      if (part.type === 'buzzer' || part.type === 'buzzmod') {
        this.edge(part.id, Boolean(r.on), o.beeps);
        if (r.on) anyOn = true;
      }
      if (part.type === 'motor') o.motorMax = Math.max(o.motorMax, Math.abs(r.speed ?? 0));
      const a = extra.angles[part.id];
      if (a !== undefined) {
        o.servoMin[part.id] = Math.min(o.servoMin[part.id] ?? 999, a);
        o.servoMax[part.id] = Math.max(o.servoMax[part.id] ?? -1, a);
      }
    }
    if (extra.builtin !== null) this.edge('@builtin', extra.builtin > 0.5, o.toggles);
    // presses, and whether something switched on during the press
    for (const id of extra.pressed) if (!this.last[`press:${id}`]) o.presses[id] = (o.presses[id] ?? 0) + 1;
    for (const part of p.parts) this.last[`press:${part.id}`] = extra.pressed.has(part.id);
    const pressing = extra.pressed.size > 0;
    if (pressing && anyOn) this.pressLit = true;
    if (this.pressing && !pressing) {
      if (this.pressLit) o.followed++;
      this.pressLit = false;
    }
    this.pressing = pressing;
    if (extra.serial.length !== this.serialLen) {
      const added = extra.serial.length > this.serialLen ? extra.serial.slice(this.serialLen) : '';
      const lines = added.split('\n').slice(0, -1);
      o.serialLines += lines.length;
      o.numberLines += lines.filter((l) => /\d/.test(l)).length;
      this.serialLen = extra.serial.length;
    }
    if (extra.oledText) o.oledText = extra.oledText;
  }
}
