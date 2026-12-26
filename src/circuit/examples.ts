// The example project library: finished projects anyone can study, run, and copy to change.
// Each example has a board of its own, and can be built for every other board too.
import type { Board } from '../engine';
import { boards } from '../data';
import { MISSIONS, digitalPins, i2cPins } from './missions';
import type { StudioProject } from './project';
import { BLACK, P, RED, SIG, T, TEMPLATES, frame, gnd, make, part, pwmPins, rail5, railLogic, wire } from './templates';

export type Category = 'Lights' | 'Buttons & knobs' | 'Sound' | 'Motion' | 'Sensors' | 'Screens' | 'Electronics';
export type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced';

export interface Example {
  id: string;
  title: string;
  category: Category;
  difficulty: Difficulty;
  minutes: number;
  summary: string;
  /** The board it is shown with. Distance sensors (HC-SR04) answer with 5 V, so these examples have a 5 V board. */
  board: string;
  /** What you learn from it. */
  learn: string[];
  /** How it works, step by step, in plain words. */
  how: string[];
  /** What to try once it runs. */
  ideas: string[];
  build: (board: Board) => StudioProject;
}

const fromMission = (id: string) => (b: Board) => MISSIONS.find((m) => m.id === id)!.build(b);
const fromTemplate = (id: string) => (b: Board) => TEMPLATES.find((t) => t.id === id)!.build(b);
const wireBegin = (b: Board) => {
  const { sda, scl } = i2cPins(b);
  return b.arduino?.i2cInit[0]?.includes('{sda}') ? `Wire.begin(${sda.code}, ${scl.code});` : 'Wire.begin();';
};
const OLED_HEAD = `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
`;

/** An OLED wired to the board's I2C pins, at (x, y). */
function oledAt(b: Board, x: number, y: number) {
  const { sda, scl } = i2cPins(b);
  return {
    part: part('OLED1', 'oled', x, y),
    wires: [wire(T('OLED1', 'gnd'), P(gnd(b)), BLACK), wire(P(railLogic(b)), T('OLED1', 'vcc'), RED), wire(P(scl.id), T('OLED1', 'scl'), SIG[2]), wire(P(sda.id), T('OLED1', 'sda'), SIG[1])],
  };
}

/** An HC-SR04 on two free digital pins, at (x, y). */
function sonarAt(b: Board, x: number, y: number, skip: string[] = []) {
  const [trig, echo] = digitalPins(b, skip);
  return {
    trig,
    echo,
    part: part('SONAR1', 'hcsr04', x, y),
    wires: [wire(P(rail5(b)), T('SONAR1', 'vcc'), RED), wire(P(trig.id), T('SONAR1', 'trig'), SIG[1]), wire(P(echo.id), T('SONAR1', 'echo'), SIG[2]), wire(T('SONAR1', 'gnd'), P(gnd(b, 1)), BLACK)],
  };
}

const READ_CM = (trig: string, echo: string) => `long readCm() {
  digitalWrite(${trig}, HIGH);       // a 10 µs pulse starts a measurement
  delayMicroseconds(10);
  digitalWrite(${trig}, LOW);
  return pulseIn(${echo}, HIGH) / 58;   // echo time in µs ÷ 58 = centimetres
}`;

export const EXAMPLES: Example[] = [
  {
    id: 'blink',
    title: 'Blinking LED',
    category: 'Lights',
    difficulty: 'Beginner',
    minutes: 2,
    board: 'arduino-uno-r3',
    summary: 'An LED module that blinks once a second: the "hello world" of electronics.',
    learn: ['pinMode() and digitalWrite()', 'delay() for timing', 'How setup() and loop() work'],
    how: ['setup() makes the LED pin an output, once.', 'loop() switches the pin HIGH (LED on), waits a second, switches it LOW (off), waits again, forever.'],
    ideas: ['Blink faster or slower', 'Blink SOS in Morse code'],
    build: fromMission('first-led'),
  },
  {
    id: 'traffic',
    title: 'Traffic light',
    category: 'Lights',
    difficulty: 'Beginner',
    minutes: 5,
    board: 'raspberry-pi-pico',
    summary: 'Green, yellow and red LEDs that change like a real traffic light.',
    learn: ['Controlling several outputs', 'Writing your own function'],
    how: ['Three LED modules each have their own pin.', 'The light() function turns all three off, then the chosen one on, and waits.', 'loop() calls light() for green, yellow and red in turn.'],
    ideas: ['Add a pedestrian button', 'Blink yellow at night'],
    build: fromMission('traffic'),
  },
  {
    id: 'rgb',
    title: 'Colour mixer',
    category: 'Lights',
    difficulty: 'Intermediate',
    minutes: 6,
    board: 'stm32-blue-pill',
    summary: 'An RGB LED fades smoothly through every colour.',
    learn: ['PWM with analogWrite()', 'Mixing light: red + green = yellow', 'for loops'],
    how: ['Each colour of the RGB LED has its own resistor and PWM pin.', 'analogWrite() sets how bright each colour is, from 0 to 255.', 'Three for loops shift the brightness from one colour to the next.'],
    ideas: ['Set a colour with three knobs', 'Make a slow "breathing" light'],
    build: fromTemplate('rgb'),
  },
  {
    id: 'night',
    title: 'Night light',
    category: 'Sensors',
    difficulty: 'Intermediate',
    minutes: 6,
    board: 'wemos-d1-mini',
    summary: 'A light sensor makes an LED brighter as the room gets darker.',
    learn: ['Voltage dividers', 'analogRead() and map()', 'Light sensors (LDR)'],
    how: ['The light sensor and a 10 kΩ resistor make a voltage divider: the darker it is, the lower the voltage.', 'analogRead() measures that voltage.', 'map() turns "dark" into "bright LED", and analogWrite() sets the LED.'],
    ideas: ['Turn the LED fully off in daylight', 'Print the light level to the Serial Monitor'],
    build: fromTemplate('night'),
  },
  {
    id: 'button-led',
    title: 'Button and LED',
    category: 'Buttons & knobs',
    difficulty: 'Beginner',
    minutes: 4,
    board: 'stm32-nucleo-f401re',
    summary: 'The LED lights while you hold the button.',
    learn: ['digitalRead()', 'if / else decisions'],
    how: ['The button module gives HIGH on OUT while it is pressed.', 'loop() reads the button and copies it to the LED, many times a second.'],
    ideas: ['Make each press toggle the LED', 'Count the presses'],
    build: fromMission('button-led'),
  },
  {
    id: 'dimmer',
    title: 'Dimmer knob',
    category: 'Buttons & knobs',
    difficulty: 'Beginner',
    minutes: 5,
    board: 'xiao-esp32c3',
    summary: 'Turn a knob to set the brightness of an LED.',
    learn: ['analogRead()', 'analogWrite() and PWM', 'map()'],
    how: ['The knob gives a voltage between 0 V and VCC.', 'analogRead() turns it into a number, map() scales it to 0–255.', 'analogWrite() dims the LED by switching it on and off very fast.'],
    ideas: ['Control a servo with the knob instead', 'Show the value on an OLED'],
    build: fromMission('dimmer'),
  },
  {
    id: 'doorbell',
    title: 'Doorbell',
    category: 'Sound',
    difficulty: 'Beginner',
    minutes: 4,
    board: 'raspberry-pi-pico-2',
    summary: 'Press the button and the buzzer plays "ding-dong".',
    learn: ['tone() and noTone()', 'Musical notes are frequencies'],
    how: ['When the button is pressed, tone() plays 880 Hz, then 660 Hz.', 'noTone() stops the sound.'],
    ideas: ['Play a short melody from an array', 'Light an LED while it rings'],
    build: fromMission('alarm'),
  },
  {
    id: 'reaction',
    title: 'Reaction game',
    category: 'Buttons & knobs',
    difficulty: 'Intermediate',
    minutes: 8,
    board: 'esp32-s3-devkitc-1',
    summary: 'The LED lights at a random moment: press the button as fast as you can. Your time appears in the Serial Monitor.',
    learn: ['random()', 'Measuring time with millis()', 'while loops that wait for something'],
    how: [
      'After a random wait, the LED turns on and the time is noted with millis().',
      'A while loop waits until the button is pressed.',
      'The difference between the two times is your reaction time. Pressing too early is a false start.',
    ],
    ideas: ['Keep the best score', 'Make it a two-player game with two buttons'],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const led = pwmPins(b)[0];
      const [btn, buz] = digitalPins(b, [led.id]);
      return make(
        b,
        'Reaction game',
        'Press the button as soon as the LED lights.',
        [part('LED1', 'ledmod', x0 + 20, y0, { color: 'green' }), part('BTN1', 'btnmod', x0, y0 + 120), part('BUZ1', 'buzzmod', x0 + 110, y0 + 120)],
        [
          wire(P(led.id), T('LED1', 'sig'), SIG[0]),
          wire(T('LED1', 'gnd'), P(gnd(b)), BLACK),
          wire(P(rail5(b)), T('BTN1', 'vcc'), RED),
          wire(P(btn.id), T('BTN1', 'out'), SIG[2]),
          wire(T('BTN1', 'gnd'), P(gnd(b, 1)), BLACK),
          wire(P(rail5(b)), T('BUZ1', 'vcc'), RED),
          wire(P(buz.id), T('BUZ1', 'sig'), SIG[3]),
          wire(T('BUZ1', 'gnd'), P(gnd(b, 1)), BLACK),
        ],
        `// Reaction game: press the button as soon as the LED lights.
const int LED_PIN = ${led.code};
const int BUTTON_PIN = ${btn.code};
const int BUZZER_PIN = ${buz.code};

void setup() {
  Serial.begin(9600);
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  Serial.println("Get ready...");
}

void loop() {
  delay(random(1500, 4000));          // wait a random time
  if (digitalRead(BUTTON_PIN) == HIGH) {
    Serial.println("False start! Wait for the light.");
    tone(BUZZER_PIN, 200, 300);
    delay(1000);
    return;
  }
  digitalWrite(LED_PIN, HIGH);
  unsigned long start = millis();
  while (digitalRead(BUTTON_PIN) == LOW) {
    if (millis() - start > 3000) break;   // give up after 3 s
  }
  unsigned long reaction = millis() - start;
  digitalWrite(LED_PIN, LOW);
  tone(BUZZER_PIN, 1000, 100);
  Serial.print("Your time: ");
  Serial.print(reaction);
  Serial.println(" ms");
  delay(1500);
}
`,
      );
    },
  },
  {
    id: 'servo',
    title: 'Servo sweep',
    category: 'Motion',
    difficulty: 'Beginner',
    minutes: 4,
    board: 'arduino-uno-r3',
    summary: 'A servo arm sweeps from 0° to 180° and back, like a robot arm joint.',
    learn: ['The Servo library', 'for loops that count up and down'],
    how: ['attach() connects the Servo object to a PWM pin.', 'write(angle) turns the arm; small steps with short delays make a smooth sweep.'],
    ideas: ['Control it with a knob', 'Sweep only while a button is held'],
    build: fromMission('servo-sweep'),
  },
  {
    id: 'motor',
    title: 'Motor with a transistor',
    category: 'Motion',
    difficulty: 'Advanced',
    minutes: 10,
    board: 'arduino-mega-2560',
    summary: 'A button runs a 6 V motor through an NPN transistor, with a flyback diode, the way real robots switch motors.',
    learn: ['Why a pin cannot drive a motor', 'Transistors as switches', 'Flyback diodes', 'Separate power supplies with a shared GND'],
    how: [
      'A motor needs about 250 mA; a pin gives only 20 mA. So the pin drives the transistor\'s base through 1 kΩ.',
      'The transistor then lets the battery\'s current flow through the motor.',
      'The diode across the motor catches the voltage spike when it switches off.',
      'The battery\'s − is joined to the board\'s GND so the two circuits agree on "0 V".',
    ],
    ideas: ['Set the speed with PWM and a knob', 'Swap in the MOSFET for bigger motors'],
    build: fromTemplate('motor'),
  },
  {
    id: 'relay',
    title: 'Relay switch',
    category: 'Electronics',
    difficulty: 'Advanced',
    minutes: 8,
    board: 'nodemcu-esp8266',
    summary: 'The board switches a relay through a transistor; the relay switches a motor on its own battery.',
    learn: ['How relays work', 'Keeping high-power circuits separate'],
    how: ['The pin switches the transistor, which powers the relay coil.', 'The coil pulls the contact over: COM connects to NO and the motor runs from its own battery.'],
    ideas: ['Switch it from a light sensor (automatic lamp)', 'Use the relay module instead of loose parts'],
    build: fromTemplate('relay'),
  },
  {
    id: 'battery-light',
    title: 'Battery light (no code)',
    category: 'Electronics',
    difficulty: 'Beginner',
    minutes: 3,
    board: 'arduino-uno-r3',
    summary: 'A battery, a switch, a resistor and an LED: a complete circuit without any board.',
    learn: ['What a closed circuit is', 'Why an LED needs a resistor', "Ohm's law"],
    how: ['Current flows from the battery\'s +, through the switch, the resistor and the LED, back to −.', 'Press Run, then click the switch to open or close the loop.', '9 V − 2 V for the LED = 7 V across 470 Ω ≈ 15 mA: just right.'],
    ideas: ['Try a smaller resistor and watch the current (and the LED!)', 'Add a second LED in series'],
    build: fromTemplate('battery'),
  },
  {
    id: 'distance',
    title: 'Distance meter',
    category: 'Sensors',
    difficulty: 'Intermediate',
    minutes: 6,
    board: 'arduino-uno-r4-wifi',
    summary: 'An ultrasonic sensor measures how far away something is and prints it.',
    learn: ['Ultrasonic sensors', 'pulseIn()', 'Speed of sound maths'],
    how: ['A 10 µs pulse on TRIG sends a click of sound.', 'ECHO stays HIGH until the echo returns; pulseIn() measures that time.', 'Sound travels 1 cm and back in about 58 µs.'],
    ideas: ['Light an LED when something is close', 'Show it on an OLED (see "Distance on a screen")'],
    build: fromMission('distance'),
  },
  {
    id: 'parking',
    title: 'Parking sensor',
    category: 'Sensors',
    difficulty: 'Intermediate',
    minutes: 8,
    board: 'arduino-leonardo',
    summary: 'Beeps faster as you get closer, like a car\'s parking sensor. A red LED lights when you are too close.',
    learn: ['Using a measurement to control timing', 'if / else if / else'],
    how: ['readCm() measures the distance.', 'Closer means a shorter pause between beeps: the pause is the distance × 10 ms.', 'Below 10 cm the beep is continuous and the LED lights.'],
    ideas: ['Show the distance on an OLED', 'Add a green LED for "plenty of room"'],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const led = pwmPins(b)[0];
      const buz = digitalPins(b, [led.id])[0];
      const s = sonarAt(b, x0 + 50, y0 + 140, [led.id, buz.id]);
      return make(
        b,
        'Parking sensor',
        'Click the sensor and move its distance slider.',
        [part('LED1', 'ledmod', x0, y0, { color: 'red' }), part('BUZ1', 'buzzmod', x0 + 100, y0), s.part],
        [wire(P(led.id), T('LED1', 'sig'), SIG[0]), wire(T('LED1', 'gnd'), P(gnd(b)), BLACK), wire(P(rail5(b)), T('BUZ1', 'vcc'), RED), wire(P(buz.id), T('BUZ1', 'sig'), SIG[3]), wire(T('BUZ1', 'gnd'), P(gnd(b)), BLACK), ...s.wires],
        `// Parking sensor: the closer it gets, the faster it beeps.
const int TRIG = ${s.trig.code};
const int ECHO = ${s.echo.code};
const int LED_PIN = ${led.code};
const int BUZZER_PIN = ${buz.code};

${READ_CM('TRIG', 'ECHO')}

void setup() {
  Serial.begin(9600);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
}

void loop() {
  long cm = readCm();
  Serial.print(cm);
  Serial.println(" cm");
  if (cm < 10) {                 // too close: steady tone, red light
    digitalWrite(LED_PIN, HIGH);
    tone(BUZZER_PIN, 1500);
    delay(100);
  } else if (cm < 100) {         // beep faster as it gets closer
    digitalWrite(LED_PIN, LOW);
    tone(BUZZER_PIN, 1500, 60);
    delay(cm * 10);
  } else {                       // far away: quiet
    digitalWrite(LED_PIN, LOW);
    noTone(BUZZER_PIN);
    delay(200);
  }
}
`,
      );
    },
  },
  {
    id: 'oled-hello',
    title: 'Hello, screen',
    category: 'Screens',
    difficulty: 'Intermediate',
    minutes: 6,
    board: 'raspberry-pi-pico-w',
    summary: 'Text, a counter and a progress bar on a small OLED display.',
    learn: ['I2C (SDA and SCL)', 'Drawing text and shapes', 'Why you call display.display()'],
    how: ['The display is wired to the board\'s two I2C pins.', 'Every loop clears the picture, draws text and a bar, then display() shows it at once.'],
    ideas: ['Show a knob value as a bar', 'Draw a smiley with circles'],
    build: fromMission('oled'),
  },
  {
    id: 'distance-screen',
    title: 'Distance on a screen',
    category: 'Screens',
    difficulty: 'Advanced',
    minutes: 10,
    board: 'arduino-nano',
    summary: 'An ultrasonic sensor and an OLED make a pocket distance meter with a big number and a bar graph.',
    learn: ['Combining a sensor and a display', 'constrain() and map() for a bar graph'],
    how: ['readCm() measures the distance.', 'The number is printed large; map() turns 0–200 cm into a bar 0–128 pixels wide.'],
    ideas: ['Add a buzzer for a parking sensor with a screen', 'Show the closest distance seen'],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const o = oledAt(b, x0 + 40, y0 + 40);
      const s = sonarAt(b, x0 + 40, y0 + 170, [i2cPins(b).sda.id, i2cPins(b).scl.id]);
      return make(b, 'Distance on a screen', 'Move the sensor\'s distance slider.', [o.part, s.part], [...o.wires, ...s.wires], `${OLED_HEAD}
const int TRIG = ${s.trig.code};
const int ECHO = ${s.echo.code};

${READ_CM('TRIG', 'ECHO')}

void setup() {
  ${wireBegin(b)}
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
}

void loop() {
  long cm = readCm();
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("Distance");
  display.setTextSize(3);
  display.setCursor(0, 16);
  display.print(cm);
  display.setTextSize(1);
  display.println(" cm");
  int bar = map(constrain(cm, 0, 200), 0, 200, 0, 128);
  display.fillRect(0, 54, bar, 10, SSD1306_WHITE);
  display.display();
  delay(200);
}
`);
    },
  },
  {
    id: 'weather',
    title: 'Weather station',
    category: 'Screens',
    difficulty: 'Advanced',
    minutes: 10,
    board: 'esp32-devkit-v1',
    summary: 'A DHT22 sensor shows the temperature and humidity on an OLED display.',
    learn: ['The DHT library', 'Showing decimal numbers', 'Using two libraries together'],
    how: ['Every 2 seconds the DHT22 is read (it cannot be read faster).', 'The values are drawn on the OLED, with a warning above 30 °C.'],
    ideas: ['Add a buzzer alarm when it is too hot', 'Keep the lowest and highest temperature'],
    build: (b) => {
      const { x0, y0 } = frame(b);
      const o = oledAt(b, x0 + 40, y0 + 40);
      const d = digitalPins(b, [i2cPins(b).sda.id, i2cPins(b).scl.id])[0];
      return make(
        b,
        'Weather station',
        'Move the DHT22\'s temperature and humidity sliders.',
        [o.part, part('DHT1', 'dht22', x0 + 30, y0 + 170)],
        [...o.wires, wire(P(railLogic(b)), T('DHT1', 'vcc'), RED), wire(P(d.id), T('DHT1', 'data'), SIG[0]), wire(T('DHT1', 'gnd'), P(gnd(b, 1)), BLACK)],
        `${OLED_HEAD}#include <DHT.h>

DHT dht(${d.code}, DHT22);

void setup() {
  ${wireBegin(b)}
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  dht.begin();
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("Weather station");
  display.setTextSize(2);
  display.setCursor(0, 18);
  display.print(t, 1);
  display.println(" C");
  display.setCursor(0, 40);
  display.print(h, 0);
  display.println(" %");
  if (t > 30) {
    display.setTextSize(1);
    display.setCursor(80, 0);
    display.print("HOT!");
  }
  display.display();
  delay(2000);
}
`,
      );
    },
  },
];

export const CATEGORIES: Category[] = ['Lights', 'Buttons & knobs', 'Sound', 'Motion', 'Sensors', 'Screens', 'Electronics'];
export const DIFFICULTIES: Difficulty[] = ['Beginner', 'Intermediate', 'Advanced'];
/** The board an example is shown with. */
export const exampleBoard = (e: Example): Board => boards.find((b) => b.id === e.board)!;
export const exampleById = (id: string | undefined) => EXAMPLES.find((e) => e.id === id);
