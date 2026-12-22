// Sketches the way tutorials write them, with their circuits: they must do what they do on a real board.
import { describe, expect, it } from 'vitest';
import { StudioEngine } from '../src/circuit/engine';
import { defaultProps } from '../src/circuit/library';
import { newProject, type StudioPart, type StudioProject, type StudioWire, type TermRef } from '../src/circuit/project';
import { ESP32, loadBoard, UNO } from './helpers';

const part = (id: string, type: string, props: Record<string, number | string> = {}): StudioPart => ({ id, type, x: 0, y: 0, rot: 0, props: { ...defaultProps(type), ...props } });
/** "D2" is a pin of the board, "SW1.a" a terminal of a part. */
const ref = (s: string): TermRef => (s.includes('.') ? { part: s.split('.')[0], term: s.split('.')[1] } : { pin: s });

class Bench {
  eng: StudioEngine;
  constructor(code: string, wiring: string[] = [], parts: StudioPart[] = [], board = UNO) {
    const wires: StudioWire[] = wiring.map((w, i) => ({ id: `w${i}`, a: ref(w.split(' ')[0]), b: ref(w.split(' ')[1]), color: '#000' }));
    const project: StudioProject = { ...newProject(board), parts, wires, code };
    this.eng = new StudioEngine(project, loadBoard(board));
    this.start();
  }
  /** Switches the board on (again). */
  start() {
    expect(this.eng.start(this.eng.project.code)).toBeNull();
    return this;
  }
  run(ms: number) {
    for (let t = 0; t < ms; t += 10) this.eng.step(10);
    expect(this.eng.sim!.error).toBeNull();
    return this;
  }
  click(id: string, ms = 100) {
    this.eng.press(id);
    this.run(ms);
    this.eng.release(id);
    return this.run(ms);
  }
  type(text: string) {
    for (const c of text) this.eng.sim!.rt.serialIn.push(c.charCodeAt(0));
    return this.run(100);
  }
  get out() {
    return this.eng.sim!.rt.serialOut;
  }
  get notes() {
    return this.eng.sim!.rt.notes.map((n) => n.message);
  }
  pin(id: string) {
    return this.eng.sim!.rt.state(id).value;
  }
  lit(id: string) {
    return (this.eng.result.parts[id].brightness ?? 0) > 0.2;
  }
}
const BUTTON = part('SW1', 'button');
const BUTTON_D2 = ['D2 SW1.a', 'SW1.b GND1'];
const led = (n: number, pin: string) => ({ parts: [part(`R${n}`, 'resistor', { ohms: 220 }), part(`LED${n}`, 'led')], wires: [`${pin} R${n}.a`, `R${n}.b LED${n}.a`, `LED${n}.k GND1`] });

describe('buttons and interrupts', () => {
  it('counts the presses of a button with an interrupt', () => {
    const b = new Bench(
      `
const byte BUTTON_PIN = 2;
volatile unsigned int presses = 0;
volatile unsigned long lastPress = 0;
unsigned int shown = 0;

void onPress() {
  unsigned long now = millis();
  if (now - lastPress > 50) {   // the contacts bounce
    presses++;
    lastPress = now;
  }
}

void setup() {
  Serial.begin(9600);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(BUTTON_PIN), onPress, FALLING);
}

void loop() {
  noInterrupts();
  unsigned int copy = presses;
  interrupts();
  if (copy != shown) {
    shown = copy;
    Serial.print("Presses: ");
    Serial.println(shown);
  }
}`,
      BUTTON_D2,
      [BUTTON],
    );
    b.run(100).click('SW1').click('SW1').click('SW1');
    expect(b.out).toBe('Presses: 1\nPresses: 2\nPresses: 3\n');
    expect(b.notes).toEqual([]);
  });

  it('sees a press during a long delay()', () => {
    const b = new Bench(
      `
volatile bool pressed = false;
void onPress() { pressed = true; }
void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(2), onPress, FALLING);
}
void loop() {
  Serial.println(pressed ? "pressed" : "-");
  pressed = false;
  delay(1000);
}`,
      BUTTON_D2,
      [BUTTON],
    );
    b.run(200).click('SW1').run(1900);
    expect(b.out).toBe('-\npressed\n-\n');
  });

  it('turns a rotary encoder with an interrupt', () => {
    const b = new Bench(
      `
const int CLK = 2, DT = 3;
volatile int position = 0;
int last = 0;
void turned() {
  if (digitalRead(DT) != digitalRead(CLK)) position++;
  else position--;
}
void setup() {
  Serial.begin(9600);
  pinMode(CLK, INPUT_PULLUP);
  pinMode(DT, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(CLK), turned, CHANGE);
}
void loop() {
  if (position != last) { last = position; Serial.println(last); }
}`,
      ['D2 ENC1.clk', 'D3 ENC1.dt', '5V ENC1.vcc', 'GND1 ENC1.gnd'],
      [part('ENC1', 'encoder', { pos: 0 })],
    );
    b.run(100);
    b.eng.project.parts[0].props.pos = 2;
    b.run(200);
    const there = b.out.trim().split('\n').map(Number);
    expect(Math.abs(there[there.length - 1])).toBe(4); // two clicks, two edges of CLK each
    b.eng.project.parts[0].props.pos = 0;
    b.run(200);
    expect(b.out.trim().split('\n').pop()).toBe('0');
  });

  it('a Button class with debouncing, and a function to call', () => {
    const b = new Bench(
      `
class Button {
  private:
    const uint8_t pin;
    bool state = HIGH;
    bool lastReading = HIGH;
    unsigned long changedAt = 0;
    static const unsigned long DEBOUNCE = 30;
  public:
    typedef void (*Handler)();
    Handler onPress = nullptr;
    Button(uint8_t p) : pin(p) {}
    void begin() { pinMode(pin, INPUT_PULLUP); }
    bool isDown() const { return state == LOW; }
    void update();
};

void Button::update() {
  bool reading = digitalRead(pin);
  if (reading != lastReading) changedAt = millis();
  if (millis() - changedAt > DEBOUNCE && reading != state) {
    state = reading;
    if (isDown() && onPress) onPress();
  }
  lastReading = reading;
}

Button button(2);
int count = 0;
void pressed() { Serial.print("press "); Serial.println(++count); }

void setup() {
  Serial.begin(9600);
  button.begin();
  button.onPress = pressed;
}
void loop() { button.update(); }`,
      BUTTON_D2,
      [BUTTON],
    );
    b.run(100).click('SW1').click('SW1');
    expect(b.out).toBe('press 1\npress 2\n');
  });
});

describe('several things at once', () => {
  const leds = [led(1, 'D8'), led(2, 'D9'), led(3, 'D10')];
  const wires = leds.flatMap((l) => l.wires);
  const parts = leds.flatMap((l) => l.parts);

  it('an array of structs blinks three LEDs, each in its own time', () => {
    const b = new Bench(
      `
struct Led {
  byte pin;
  unsigned long interval;
  unsigned long last;
  bool on;
};

Led leds[] = {
  {8, 100, 0, false},
  {9, 250, 0, false},
  {10, 1000, 0, false},
};
const int LEDS = sizeof(leds) / sizeof(leds[0]);

void update(Led &led) {
  if (millis() - led.last >= led.interval) {
    led.last += led.interval;
    led.on = !led.on;
    digitalWrite(led.pin, led.on);
  }
}

void setup() {
  for (Led &led : leds) pinMode(led.pin, OUTPUT);
}
void loop() {
  for (int i = 0; i < LEDS; i++) update(leds[i]);
}`,
      wires,
      parts,
    );
    const seen = [0, 0, 0];
    const was = [false, false, false];
    for (let t = 0; t < 2050; t += 10) {
      b.run(10);
      ['LED1', 'LED2', 'LED3'].forEach((id, i) => {
        if (b.lit(id) !== was[i]) seen[i]++;
        was[i] = b.lit(id);
      });
    }
    expect(seen).toEqual([20, 8, 2]);
  });

  it('a class that blinks without delay()', () => {
    const b = new Bench(
      `
class Flasher {
  int ledPin;
  long onTime, offTime;
  int ledState;
  unsigned long previousMillis;
public:
  Flasher(int pin, long on, long off) {
    ledPin = pin;
    pinMode(ledPin, OUTPUT);
    onTime = on;
    offTime = off;
    ledState = LOW;
    previousMillis = 0;
  }
  void update() {
    unsigned long currentMillis = millis();
    if ((ledState == HIGH) && (currentMillis - previousMillis >= onTime)) {
      ledState = LOW;
      previousMillis = currentMillis;
      digitalWrite(ledPin, ledState);
    } else if ((ledState == LOW) && (currentMillis - previousMillis >= offTime)) {
      ledState = HIGH;
      previousMillis = currentMillis;
      digitalWrite(ledPin, ledState);
    }
  }
};
Flasher led1(8, 100, 400);
Flasher led2(9, 350, 350);
void setup() { }
void loop() { led1.update(); led2.update(); }`,
      wires,
      parts,
    );
    b.run(450);
    expect([b.lit('LED1'), b.lit('LED2')]).toEqual([true, true]);
    b.run(150);
    expect([b.lit('LED1'), b.lit('LED2')]).toEqual([false, true]);
    b.run(200);
    expect(b.lit('LED2')).toBe(false);
  });

  it('a traffic light as a state machine with an enum', () => {
    const b = new Bench(
      `
enum class Light { Red, RedYellow, Green, Yellow };
Light state = Light::Red;
unsigned long since = 0;

const char *name(Light l) {
  switch (l) {
    case Light::Red: return "red";
    case Light::RedYellow: return "red+yellow";
    case Light::Green: return "green";
    case Light::Yellow: return "yellow";
  }
  return "?";
}

void go(Light next) {
  state = next;
  since = millis();
  digitalWrite(8, next == Light::Red || next == Light::RedYellow);
  digitalWrite(9, next == Light::RedYellow || next == Light::Yellow);
  digitalWrite(10, next == Light::Green);
  Serial.println(name(next));
}

void setup() {
  Serial.begin(9600);
  for (int pin = 8; pin <= 10; pin++) pinMode(pin, OUTPUT);
  go(Light::Red);
}

void loop() {
  unsigned long t = millis() - since;
  switch (state) {
    case Light::Red:       if (t >= 300) go(Light::RedYellow); break;
    case Light::RedYellow: if (t >= 100) go(Light::Green); break;
    case Light::Green:     if (t >= 300) go(Light::Yellow); break;
    case Light::Yellow:    if (t >= 100) go(Light::Red); break;
  }
}`,
      wires,
      parts,
    );
    b.run(200);
    expect([b.lit('LED1'), b.lit('LED2'), b.lit('LED3')]).toEqual([true, false, false]);
    b.run(150);
    expect([b.lit('LED1'), b.lit('LED2'), b.lit('LED3')]).toEqual([true, true, false]);
    b.run(200);
    expect([b.lit('LED1'), b.lit('LED2'), b.lit('LED3')]).toEqual([false, false, true]);
    b.run(500);
    expect(b.out).toBe('red\nred+yellow\ngreen\nyellow\nred\n');
  });

  it('a table of tasks with functions', () => {
    const b = new Bench(`
typedef struct {
  const char *name;
  void (*run)();
  unsigned int every;
  unsigned long next;
} Task;

int fast = 0, slow = 0;
void countFast() { fast++; }
void countSlow() { slow++; }

Task tasks[] = {
  { "fast", countFast, 50, 0 },
  { "slow", &countSlow, 200, 0 },
};

void setup() { Serial.begin(9600); }

void loop() {
  unsigned long now = millis();
  for (auto &t : tasks) {
    if (now >= t.next) {
      t.next += t.every;
      t.run();
    }
  }
  if (now >= 1000) {
    Serial.print(tasks[0].name); Serial.print('='); Serial.println(fast);
    Serial.print(tasks[1].name); Serial.print('='); Serial.println(slow);
    while (true) delay(1);
  }
}`);
    b.run(1200);
    expect(b.out).toBe('fast=21\nslow=6\n');
  });
});

describe('text', () => {
  it('a clock with sprintf', () => {
    const b = new Bench(`
unsigned long seconds = 3598;
char text[9];
void setup() { Serial.begin(9600); }
void loop() {
  int h = seconds / 3600;
  int m = (seconds / 60) % 60;
  int s = seconds % 60;
  sprintf(text, "%02d:%02d:%02d", h, m, s);
  Serial.println(text);
  seconds++;
  delay(1000);
}`);
    b.run(3500);
    expect(b.out).toBe('00:59:58\n00:59:59\n01:00:00\n01:00:01\n');
  });

  it('temperature on an LCD with dtostrf and sprintf', () => {
    const b = new Bench(
      `
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup() {
  lcd.init();
  lcd.backlight();
  float t = 21.57;
  int h = 48;
  char num[6], line[17];
  dtostrf(t, 5, 1, num);
  sprintf(line, "T:%s C  H:%2d%%", num, h);
  lcd.setCursor(0, 0);
  lcd.print(line);
  snprintf(line, sizeof(line), "%-8s|%7lu", "up", millis() + 100000UL);
  lcd.setCursor(0, 1);
  lcd.print(line);
}
void loop() { }`,
      ['5V LCD1.vcc', 'GND1 LCD1.gnd', 'A4 LCD1.sda', 'A5 LCD1.scl'],
      [part('LCD1', 'lcd1602')],
    );
    b.run(200);
    const rows = b.eng.lcdScreen('LCD1')!.rows;
    expect(rows[0]).toBe('T: 21.6 C  H:48%');
    expect(rows[1].trimEnd()).toMatch(/^up {6}\| 100\d\d\d$/);
  });

  it('commands in a char array: strcmp, strncmp and atoi', () => {
    const l = led(1, 'D9');
    const b = new Bench(
      `
char line[24];
byte length = 0;

void handle(const char *cmd) {
  if (strcmp(cmd, "on") == 0) digitalWrite(9, HIGH);
  else if (strcmp(cmd, "off") == 0) digitalWrite(9, LOW);
  else if (strncmp(cmd, "pwm ", 4) == 0) {
    int value = constrain(atoi(cmd + 4), 0, 255);
    analogWrite(9, value);
    Serial.print("pwm=");
    Serial.println(value);
  } else {
    Serial.print("unknown: ");
    Serial.println(cmd);
  }
}

void setup() { Serial.begin(9600); pinMode(9, OUTPUT); }

void loop() {
  while (Serial.available() > 0) {
    char c = Serial.read();
    if (c == '\\n') {
      line[length] = '\\0';
      handle(line);
      length = 0;
    } else if (length < sizeof(line) - 1) {
      line[length++] = c;
    }
  }
}`,
      l.wires,
      l.parts,
    );
    b.run(50).type('on\n');
    expect(b.lit('LED1')).toBe(true);
    b.type('off\n');
    expect(b.lit('LED1')).toBe(false);
    b.type('pwm 300\npwm 7\nhello\n');
    expect(b.out).toBe('pwm=255\npwm=7\nunknown: hello\n');
  });

  it('colours as "255,80,0" with strtok', () => {
    const b = new Bench(`
char buffer[32];
int rgb[3];
void setup() { Serial.begin(9600); Serial.setTimeout(20); }
void loop() {
  if (Serial.available()) {
    int n = Serial.readBytesUntil('\\n', buffer, sizeof(buffer) - 1);
    buffer[n] = 0;
    int i = 0;
    for (char *p = strtok(buffer, ","); p != NULL && i < 3; p = strtok(NULL, ",")) rgb[i++] = atoi(p);
    for (int v : rgb) { Serial.print(v, HEX); Serial.print(' '); }
    Serial.println(i);
  }
}`);
    b.run(50).type('255,80,0\n').type('1,2\n');
    expect(b.out).toBe('FF 50 0 3\n1 2 0 2\n');
  });

  it('commands with String: trim, toUpperCase, indexOf, substring, toInt', () => {
    const b = new Bench(`
void setup() { Serial.begin(9600); Serial.setTimeout(20); }
void loop() {
  if (Serial.available()) {
    String cmd = Serial.readStringUntil('\\n');
    cmd.trim();
    cmd.toUpperCase();
    cmd.replace("  ", " ");
    int space = cmd.indexOf(' ');
    String word = space < 0 ? cmd : cmd.substring(0, space);
    long number = space < 0 ? 0 : cmd.substring(space + 1).toInt();
    if (word == "SET") Serial.println("set to " + String(number));
    else if (word.equalsIgnoreCase("get")) Serial.println(number);
    else Serial.println("? " + word);
  }
}`);
    b.run(50).type('  set  42 \r\n').type('get\n').type('Hello\n');
    expect(b.out).toBe('set to 42\n0\n? HELLO\n');
  });

  it('Morse code from a table of texts', () => {
    const b = new Bench(`
const char *const LETTERS[] = {
  ".-", "-...", "-.-.", "-..", ".", "..-.", "--.", "....", "..", ".---", "-.-", ".-..", "--",
  "-.", "---", ".--.", "--.-", ".-.", "...", "-", "..-", "...-", ".--", "-..-", "-.--", "--.."
};
const int DOT = 10;

void send(const char *text) {
  for (; *text; text++) {
    char c = toupper(*text);
    if (!isAlpha(c)) { Serial.print("/ "); continue; }
    for (const char *p = LETTERS[c - 'A']; *p != '\\0'; ++p) {
      digitalWrite(LED_BUILTIN, HIGH);
      delay(*p == '.' ? DOT : DOT * 3);
      digitalWrite(LED_BUILTIN, LOW);
      delay(DOT);
      Serial.print(*p);
    }
    Serial.print(' ');
  }
  Serial.println();
}
void setup() { Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); send("SOS ok"); Serial.println(millis() / 10); }
void loop() { }`);
    b.run(1000);
    // dots and dashes: 2 and 4 units each
    expect(b.out).toBe('... --- ... / --- -.- \n46\n');
  });
});

describe('memory', () => {
  it('counts how often the board was switched on', () => {
    const b = new Bench(`
#include <EEPROM.h>
const int ADDRESS = 0;
void setup() {
  Serial.begin(9600);
  unsigned int starts;
  EEPROM.get(ADDRESS, starts);
  if (starts == 0xFFFF) starts = 0;   // never written
  starts++;
  EEPROM.put(ADDRESS, starts);
  Serial.print("Start number ");
  Serial.println(starts);
}
void loop() { }`);
    const texts = [1, 2, 3].map(() => b.start().run(50).out);
    expect(texts).toEqual(['Start number 1\n', 'Start number 2\n', 'Start number 3\n']);
  });

  it('keeps settings in a struct, on an ESP32 with begin() and commit()', () => {
    const code = `
#include <EEPROM.h>
#define MAGIC 0xA5

struct Settings {
  uint8_t magic;
  float target;
  char name[10];
  bool enabled;
} settings;

void load() {
  EEPROM.get(0, settings);
  if (settings.magic != MAGIC) {
    settings = { MAGIC, 20.5, "kitchen", true };
    Serial.println("defaults");
  }
}
void save() {
  EEPROM.put(0, settings);
#if defined(ESP32) || defined(ESP8266)
  EEPROM.commit();
#endif
}

void setup() {
  Serial.begin(9600);
#ifdef ESP32
  EEPROM.begin(sizeof(Settings));
#endif
  load();
  Serial.print(settings.name); Serial.print(' '); Serial.print(settings.target, 1); Serial.println(settings.enabled ? " on" : " off");
  settings.target += 0.5;
  strcpy(settings.name, "bath");
  save();
}
void loop() { }`;
    for (const board of [UNO, ESP32]) {
      const b = new Bench(code, [], [], board);
      expect(b.run(100).out).toBe('defaults\nkitchen 20.5 on\n');
      expect(b.start().run(100).out).toBe('bath 21.0 on\n');
      expect(b.start().run(100).out).toBe('bath 21.5 on\n');
    }
  });
});

describe('numbers and tables', () => {
  it('a melody from an array of structs', () => {
    const b = new Bench(`
struct Note { int pitch; int beats; };
const Note song[] PROGMEM = { {262, 1}, {294, 1}, {330, 2}, {0, 1}, {262, 4} };
void setup() {
  Serial.begin(9600);
  for (const Note &n : song) {
    if (n.pitch) tone(8, n.pitch, n.beats * 50);
    Serial.print(n.pitch); Serial.print(' ');
    delay(n.beats * 50 + 10);
  }
  noTone(8);
  Serial.print(millis());
}
void loop() { }`);
    b.run(1000);
    expect(b.out).toBe('262 294 330 0 262 500');
  });

  it('a 7-segment digit from a table of bits', () => {
    const b = new Bench(`
const byte SEGMENTS[7] = {2, 3, 4, 5, 6, 7, 8};
const uint8_t DIGITS[10] PROGMEM = {
  0b0111111, 0b0000110, 0b1011011, 0b1001111, 0b1100110,
  0b1101101, 0b1111101, 0b0000111, 0b1111111, 0b1101111
};
void show(int digit) {
  byte bits = pgm_read_byte(&DIGITS[digit]);
  for (int i = 0; i < 7; i++) digitalWrite(SEGMENTS[i], bitRead(bits, i));
}
void setup() {
  for (byte pin : SEGMENTS) pinMode(pin, OUTPUT);
  show(5);
}
void loop() { }`);
    b.run(50);
    expect(['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8'].map((id) => b.pin(id))).toEqual([1, 0, 1, 1, 0, 1, 1]);
  });

  it('an average over the last readings, and results through references', () => {
    const b = new Bench(
      `
#define SAMPLES 4
#define ARRAY_LENGTH(a) (sizeof(a) / sizeof((a)[0]))
int samples[SAMPLES];
int where = 0;

int average(const int *list, size_t n) {
  long sum = 0;
  for (size_t i = 0; i < n; i++) sum += list[i];
  return sum / n;
}
bool range(const int values[], int n, int &low, int &high) {
  if (n < 1) return false;
  low = high = values[0];
  for (int i = 1; i < n; ++i) { low = min(low, values[i]); high = max(high, values[i]); }
  return true;
}
void setup() {
  Serial.begin(9600);
  for (int v : {10, 20, 60, 30, 50, 40}) {
    samples[where] = v;
    where = (where + 1) % SAMPLES;
  }
  int lo, hi;
  if (range(samples, ARRAY_LENGTH(samples), lo, hi)) {
    Serial.print(lo); Serial.print("-"); Serial.print(hi);
    Serial.print(" avg "); Serial.println(average(samples, SAMPLES));
  }
}
void loop() { }`,
    );
    b.run(50);
    expect(b.out).toBe('30-60 avg 45\n');
  });

  it('settings per board and debug output with macros', () => {
    const code = `
#define DEBUG
#ifdef DEBUG
  #define DEBUG_PRINT(x)  Serial.print(x)
  #define DEBUG_PRINTLN(x) Serial.println(x)
#else
  #define DEBUG_PRINT(x)
  #define DEBUG_PRINTLN(x)
#endif

#if defined(ESP32)
  const int SENSOR = 34;
  const int STEPS = 4095;
#elif defined(__AVR__)
  const int SENSOR = A0;
  const int STEPS = 1023;
#else
  #error "Choose the pins for your board"
#endif
#define MILLIVOLTS(raw, top) ((raw) * (long)(top) / STEPS)

void setup() {
  Serial.begin(9600);
  DEBUG_PRINT("steps: ");
  DEBUG_PRINTLN(STEPS);
  Serial.println(MILLIVOLTS(STEPS / 2 + 1, 3300));
}
void loop() { }`;
    expect(new Bench(code).run(50).out).toBe('steps: 1023\n1651\n');
    expect(new Bench(code, [], [], ESP32).run(50).out).toBe('steps: 4095\n1650\n');
  });

  it('a ring buffer class and a stack of undo steps', () => {
    const b = new Bench(`
const int SIZE = 5;
class Queue {
  int items[SIZE];
  int head = 0, count = 0;
public:
  bool push(int v) {
    if (count == SIZE) return false;
    items[(head + count++) % SIZE] = v;
    return true;
  }
  bool pop(int &v) {
    if (!count) return false;
    v = items[head];
    head = (head + 1) % SIZE;
    count--;
    return true;
  }
  int size() const { return count; }
};
Queue q;
void setup() {
  Serial.begin(9600);
  for (int i = 1; i <= 7; i++) if (!q.push(i * i)) { Serial.print("full at "); Serial.println(i); }
  int v;
  q.pop(v); q.pop(v);
  q.push(100);
  while (q.pop(v)) { Serial.print(v); Serial.print(q.size() ? "," : "\\n"); }
}
void loop() { }`);
    b.run(50);
    expect(b.out).toBe('full at 6\nfull at 7\n9,16,25,100\n');
  });
});

describe('a keypad lock', () => {
  it('compares the code with a char array', () => {
    const b = new Bench(
      `
#include <Keypad.h>
const byte ROWS = 4, COLS = 4;
char keys[ROWS][COLS] = {
  {'1','2','3','A'},
  {'4','5','6','B'},
  {'7','8','9','C'},
  {'*','0','#','D'}
};
byte rowPins[ROWS] = {9, 8, 7, 6};
byte colPins[COLS] = {5, 4, 3, 2};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);

const char SECRET[] = "25";
char entered[sizeof(SECRET)];
byte n = 0;

void setup() { Serial.begin(9600); }
void loop() {
  char key = keypad.getKey();
  if (!key) return;
  if (key == '#') {
    entered[n] = '\\0';
    Serial.println(strcmp(entered, SECRET) == 0 ? "open" : "wrong");
    n = 0;
    memset(entered, 0, sizeof(entered));
  } else if (n < sizeof(entered) - 1) entered[n++] = key;
}`,
      ['D9 KEY1.r1', 'D8 KEY1.r2', 'D7 KEY1.r3', 'D6 KEY1.r4', 'D5 KEY1.c1', 'D4 KEY1.c2', 'D3 KEY1.c3', 'D2 KEY1.c4'],
      [part('KEY1', 'keypad')],
    );
    b.run(50);
    for (const key of ['01', '02', '32', '01', '11', '32']) b.click(`KEY1:${key}`);
    expect(b.out).toBe('wrong\nopen\n');
  });
});
