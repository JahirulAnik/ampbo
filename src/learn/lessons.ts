// Short lessons for beginners. Text that depends on the board is computed from the board data,
// so every lesson speaks about the board the reader picked.
import type { Board, Pin } from '../engine';
import { isSignal, pinsWith, sclPins, sdaPins } from './boardStats';

export type PinGroup = 'digital' | 'pwm' | 'adc' | 'sda' | 'scl' | 'power' | 'gnd' | 'careful' | 'input-only';

export type Block =
  | { kind: 'p'; text: string | ((b: Board) => string) }
  | { kind: 'tip'; text: string | ((b: Board) => string) }
  | { kind: 'warn'; text: string | ((b: Board) => string) }
  | { kind: 'pins'; title: string; group: PinGroup }
  | { kind: 'code'; title: string; code: (b: Board) => string }
  | { kind: 'parts'; title: string; kinds: string[] }
  | { kind: 'build'; label: string; parts: string[] };

export interface Lesson {
  id: string;
  title: string;
  minutes: number;
  summary: string;
  blocks: Block[];
}

const byName = (a: Pin, b: Pin) => a.id.localeCompare(b.id, undefined, { numeric: true });

export function pinGroup(board: Board, group: PinGroup): Pin[] {
  return pinGroupRaw(board, group).sort(byName);
}

function pinGroupRaw(board: Board, group: PinGroup): Pin[] {
  switch (group) {
    case 'digital':
      return pinsWith(board, 'digital').filter((p) => !p.boot);
    case 'pwm':
      return pinsWith(board, 'pwm');
    case 'adc':
      return pinsWith(board, 'adc');
    case 'sda':
      return sdaPins(board);
    case 'scl':
      return sclPins(board);
    case 'power':
      return pinsWith(board, 'power');
    case 'gnd':
      return pinsWith(board, 'gnd');
    case 'careful':
      return board.pins.filter((p) => p.boot);
    case 'input-only':
      return board.pins.filter((p) => isSignal(p) && !p.functions.includes('digital'));
  }
}

/** A pin that is safe for a first LED: PWM-capable, no boot or serial role. */
export function friendlyPin(board: Board): Pin {
  // Fewest other jobs wins: serial pins are worst, then SPI, then I2C.
  const cost = (p: Pin) =>
    (p.functions.some((f) => f.startsWith('uart')) ? 4 : 0) + (p.functions.some((f) => f.startsWith('spi')) ? 2 : 0) + (p.functions.some((f) => f.startsWith('i2c')) ? 1 : 0);
  const ok = pinsWith(board, 'pwm').filter((p) => !p.boot);
  return [...ok].sort((a, b) => cost(a) - cost(b))[0] ?? pinsWith(board, 'digital')[0];
}

const E12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
/** Next standard resistor value at or above `ohms`. */
export function standardResistor(ohms: number): number {
  for (let decade = 1; decade <= 10000; decade *= 10) {
    for (const v of E12) if (v * decade >= ohms) return v * decade;
  }
  return Math.round(ohms);
}

const ledOhms = (b: Board) => standardResistor((b.logicVoltage - 2) / 0.012);
const fiveVolt = (b: Board) => b.pins.find((p) => p.functions.includes('power-5v'));

export const lessons: Lesson[] = [
  {
    id: 'meet',
    title: 'Meet your board',
    minutes: 3,
    summary: 'What a microcontroller board is, and the parts you will see on every one.',
    blocks: [
      { kind: 'p', text: (b) => `A microcontroller is a tiny computer on one chip. It runs one program, over and over, and talks to the world through its pins. The ${b.name} puts that chip (${b.mcu}) on a board with everything it needs to run: power, a clock and a USB connection.` },
      { kind: 'parts', title: 'Find these on the board', kinds: ['ic', 'ic-dip', 'module', 'usb-b', 'usb-micro', 'regulator', 'crystal', 'button'] },
      { kind: 'p', text: 'The USB port does two jobs: it powers the board from your computer, and it is how your program gets uploaded. The voltage regulator turns the incoming power into the steady voltage the chip needs. The crystal is the clock that keeps the chip in time.' },
      { kind: 'tip', text: 'Tap a part name above and the 3D board shows you where it is. You can also tap any numbered marker on the board.' },
    ],
  },
  {
    id: 'digital',
    title: 'Digital pins: on and off',
    minutes: 4,
    summary: 'HIGH and LOW, outputs and inputs, and how much a pin can drive.',
    blocks: [
      { kind: 'p', text: (b) => `A digital pin has two states. As an output, HIGH puts about ${b.logicVoltage} V on the pin and LOW puts 0 V. As an input, the pin tells your program whether the voltage on it is high or low, for example whether a button is pressed.` },
      { kind: 'pins', title: 'Good general-purpose pins on this board', group: 'digital' },
      { kind: 'code', title: 'Blink an LED', code: (b) => { const p = friendlyPin(b); if (b.language === 'python') return `from gpiozero import LED\nfrom time import sleep\n\nled = LED(${p.code})\n\nwhile True:\n    led.on()   # LED on\n    sleep(0.5)\n    led.off()  # LED off\n    sleep(0.5)`; return `void setup() {\n  pinMode(${p.code}, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(${p.code}, HIGH); // LED on\n  delay(500);\n  digitalWrite(${p.code}, LOW);  // LED off\n  delay(500);\n}`; } },
      { kind: 'warn', text: (b) => { const ma = Math.max(...b.pins.filter(isSignal).map((p) => p.maxCurrentMa ?? 0)); return `A pin is a signal, not a power supply. Keep each pin at ${ma} mA or less: enough for an LED with a resistor, but never a motor or a relay coil.`; } },
      { kind: 'build', label: 'Try it: build an LED circuit', parts: ['led'] },
    ],
  },
  {
    id: 'led',
    title: 'Why an LED needs a resistor',
    minutes: 3,
    summary: 'Work out the resistor for an LED with one line of maths.',
    blocks: [
      { kind: 'p', text: 'An LED does not limit its own current. Connected straight to a pin, it pulls as much as it can, and the LED or the pin can be damaged. A resistor in series sets the current to a safe value.' },
      { kind: 'p', text: (b) => `The rule: resistor = (pin voltage − LED voltage) ÷ current. For a red LED (about 2 V) at 12 mA on the ${b.name}: (${b.logicVoltage} − 2) ÷ 0.012 ≈ ${Math.round((b.logicVoltage - 2) / 0.012)} Ω. The next standard value is ${ledOhms(b)} Ω.` },
      { kind: 'tip', text: 'Bigger resistor = dimmer LED, and always safe. 220 Ω to 1 kΩ works for most LEDs on 3.3 V and 5 V boards.' },
      { kind: 'p', text: 'Direction matters: the long leg (anode, +) goes toward the pin through the resistor, and the short leg (cathode, flat side) goes to GND.' },
      { kind: 'build', label: 'Try it: add an LED and check it', parts: ['led'] },
    ],
  },
  {
    id: 'analog',
    title: 'Analog input: reading a knob',
    minutes: 4,
    summary: 'Turn a voltage into a number with analogRead().',
    blocks: [
      { kind: 'p', text: (b) => `Some pins have an analog-to-digital converter. Instead of just HIGH or LOW, they measure the voltage between 0 V and ${b.logicVoltage} V and give your program a number. On the Uno and on the Pico in Arduino, the number runs from 0 to 1023; on the ESP32 from 0 to 4095.` },
      { kind: 'pins', title: 'Analog input pins on this board', group: 'adc' },
      { kind: 'code', title: 'Read a knob (potentiometer)', code: (b) => { if (b.language === 'python') return `# The Raspberry Pi has no analog inputs.\n# Connect the knob to an MCP3008 ADC chip (SPI) and read it with gpiozero:\nfrom gpiozero import MCP3008\nfrom time import sleep\n\nknob = MCP3008(channel=0)\nwhile True:\n    print(knob.value)  # 0.0 to 1.0\n    sleep(0.1)`; const p = pinGroup(b, 'adc').find((x) => !x.adc2) ?? pinGroup(b, 'adc')[0]; return `void setup() {\n  Serial.begin(115200);\n}\n\nvoid loop() {\n  int value = analogRead(${p?.code ?? 'A0'});\n  Serial.println(value);\n  delay(100);\n}`; } },
      { kind: 'p', text: 'A potentiometer has three legs: the outer two go to power and GND, and the middle one (the wiper) goes to the analog pin. Turning the knob moves the wiper voltage smoothly from 0 V to full.' },
      { kind: 'build', label: 'Try it: connect a knob', parts: ['potentiometer'] },
    ],
  },
  {
    id: 'pwm',
    title: 'PWM: dimming and servos',
    minutes: 4,
    summary: 'Fake an in-between voltage by switching very fast.',
    blocks: [
      { kind: 'p', text: 'A digital pin can only be on or off. PWM (pulse-width modulation) switches it on and off hundreds of times a second. If the pin is on 25% of the time, an LED gives a quarter of its light, which looks about half as bright to your eyes. Servos read the length of each pulse as a position.' },
      { kind: 'pins', title: 'PWM pins on this board', group: 'pwm' },
      { kind: 'code', title: 'Fade an LED', code: (b) => { const p = friendlyPin(b); if (b.language === 'python') return `from gpiozero import PWMLED\nfrom time import sleep\n\nled = PWMLED(${p.code})\n\nwhile True:\n    for level in range(101):\n        led.value = level / 100  # 0 = off, 1 = fully on\n        sleep(0.01)`; return `void setup() {\n  pinMode(${p.code}, OUTPUT);\n}\n\nvoid loop() {\n  for (int level = 0; level <= 255; level++) {\n    analogWrite(${p.code}, level); // 0 = off, 255 = fully on\n    delay(5);\n  }\n}`; } },
      { kind: 'tip', text: (b) => { const v = fiveVolt(b); return `A servo has three wires: brown/black to GND, red to ${v ? `${v.id} (5 V)` : 'a 5 V supply'}, and orange/yellow (signal) to a PWM pin. Only the signal wire goes to the pin.`; } },
      { kind: 'build', label: 'Try it: add a servo', parts: ['servo'] },
    ],
  },
  {
    id: 'voltage',
    title: '5 V and 3.3 V boards',
    minutes: 3,
    summary: 'The most common way beginners damage a board, and how to avoid it.',
    blocks: [
      { kind: 'p', text: (b) => `Every board has a logic voltage. The ${b.name} uses ${b.logicVoltage} V: its outputs go up to ${b.logicVoltage} V, and its inputs must stay below ${b.maxInputV} V.` },
      { kind: 'warn', text: (b) => (b.logicVoltage === 5 ? 'This is a 5 V board, so 5 V sensors are fine. A 3.3 V-only part (such as many small sensor chips) can be damaged by its 5 V outputs: check the part before you connect it.' : 'This is a 3.3 V board. A 5 V signal on one of its pins can damage the chip. Use a level shifter, or a voltage divider (two resistors), to bring 5 V signals down.') },
      { kind: 'pins', title: 'Power pins on this board', group: 'power' },
      { kind: 'p', text: 'Power pins and signal pins are different things. A part can be powered from 5 V and still have to send only 3.3 V signals. The wiring checker in Build tells you when a part and a pin do not match.' },
    ],
  },
  {
    id: 'buttons',
    title: 'Buttons and pull-ups',
    minutes: 3,
    summary: 'Why a button input needs a resistor, and the one-word fix.',
    blocks: [
      { kind: 'p', text: 'An input pin with nothing connected "floats": it picks up noise and reads random HIGH and LOW. A pull-up resistor gently holds the pin HIGH; the button connects the pin to GND when pressed, so pressed reads LOW.' },
      { kind: 'code', title: 'Read a button with the built-in pull-up', code: (b) => { const p = friendlyPin(b); if (b.language === 'python') return `from gpiozero import Button\nfrom signal import pause\n\nbutton = Button(${p.code})  # pull-up is on by default\nbutton.when_pressed = lambda: print("pressed")\nbutton.when_released = lambda: print("released")\npause()`; return `void setup() {\n  pinMode(${p.code}, INPUT_PULLUP);\n  Serial.begin(115200);\n}\n\nvoid loop() {\n  bool pressed = digitalRead(${p.code}) == LOW;\n  Serial.println(pressed ? "pressed" : "released");\n  delay(100);\n}`; } },
      { kind: 'pins', title: 'Input-only pins (no pull-up inside)', group: 'input-only' },
      { kind: 'tip', text: 'If the list above is empty, every input on this board has a built-in pull-up, and INPUT_PULLUP is all you need.' },
      { kind: 'build', label: 'Try it: add a button', parts: ['button'] },
    ],
  },
  {
    id: 'i2c',
    title: 'I2C: two wires, many sensors',
    minutes: 4,
    summary: 'Connect several sensors to the same two pins.',
    blocks: [
      { kind: 'p', text: 'I2C is a way for chips to talk over two shared wires: SDA carries the data and SCL carries the clock. Each sensor has an address, so many sensors can share the same two wires, as long as their addresses differ.' },
      { kind: 'pins', title: 'SDA (data) pins', group: 'sda' },
      { kind: 'pins', title: 'SCL (clock) pins', group: 'scl' },
      { kind: 'tip', text: 'Most sensor modules already have the pull-up resistors I2C needs. Connect VCC, GND, SDA and SCL, and the sensor library does the rest.' },
      { kind: 'build', label: 'Try it: add a BME280 sensor', parts: ['bme280'] },
    ],
  },
  {
    id: 'careful',
    title: 'Pins to be careful with',
    minutes: 3,
    summary: 'Pins that are already busy with uploading or starting the board.',
    blocks: [
      { kind: 'p', text: 'Some pins have a second job. The serial pins carry the USB upload, so anything connected to them can stop uploads. On the ESP32, some "strapping" pins are read at power-on to decide how the chip starts.' },
      { kind: 'pins', title: 'Pins with a second job on this board', group: 'careful' },
      { kind: 'tip', text: 'Tap a pin above to read exactly what can go wrong. The wiring checker warns you when one of your parts uses one of these pins.' },
    ],
  },
];
