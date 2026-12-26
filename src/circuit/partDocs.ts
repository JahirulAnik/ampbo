// How to wire each part and a short example sketch, for the Parts page.
// Pins in the examples are for an Arduino Uno; the Workbench adapts to other boards.
import { compDef } from './library';

/** Where a terminal usually goes, from its name. */
export function wireHint(type: string, term: string): string {
  const t = term.toLowerCase();
  const special = SPECIAL_HINTS[type]?.[t];
  if (special) return special;
  if (type === 'keypad') return 'a digital pin';
  if (type === 'battery') return t === 'p' ? 'the + of what it powers' : 'GND (shared with the board)';
  if (['gnd', 'gnd2', 'n', 'k', 'com'].includes(t) && type !== 'relay' && type !== 'relaymod' && type !== 'switch') return 'GND';
  if (['vcc', 'vs', 'p'].includes(t)) return type === 'bme280' ? '3V3 (3.3 V only!)' : ['pir', 'gas', 'hcsr04', 'servo', 'relaymod', 'max7219', 'stepper', 'acs712'].includes(type) ? '5V' : '5V, or 3V3 on a 3.3 V board';
  if (['sda', 'scl'].includes(t)) return `the board's ${t.toUpperCase()} pin (I2C)`;
  if (['ao', 'vrx', 'vry', 'vout', 'w'].includes(t) || (t === 'out' && type === 'knobmod')) return 'an analog pin (A0 to A5)';
  if (['ena', 'enb'].includes(t)) return 'a PWM pin (~) for speed, or leave open for full speed';
  if (t.startsWith('out') && type === 'l298n') return 'a motor wire';
  if (t === 'v5') return 'can power the board from the motor battery (when 7 V or more)';
  if (type === 'l298n' && t.startsWith('in')) return 'a digital pin';
  if (['sig', 'out', 'in', 'din', 'data', 'trig', 'echo', 'sw', 'do', 'clk', 'dt', 'dio', 'cs', 'sck', 'dq', 'ds', 'shcp', 'stcp'].includes(t) || /^[a-g]$|^dp$|^in\d$/.test(t)) return ['sig', 'din'].includes(t) && ['ledmod', 'buzzmod', 'servo'].includes(type) ? 'a PWM pin (~) or any digital pin' : 'a digital pin';
  return '';
}

/** Terminals whose right place is not a board pin, or not obvious from their name. */
const VCC = '5V, or 3V3 on a 3.3 V board';
/** The contacts of a relay: a switch in another circuit. */
const CONTACTS = { com: 'the + of the supply it switches', no: 'the motor or lamp (on while the relay is on)', nc: 'the motor or lamp, if it should be on while the relay is off' };
const SPECIAL_HINTS: Record<string, Record<string, string>> = {
  led: { a: 'a digital pin, through a resistor (220 Ω)' },
  rgbled: { r: 'a PWM pin (~), through a resistor', g: 'a PWM pin (~), through a resistor', b: 'a PWM pin (~), through a resistor' },
  rgbmod: { r: 'a PWM pin (~)', g: 'a PWM pin (~)', b: 'a PWM pin (~)' },
  resistor: { a: 'a digital pin', b: 'the LED, or the base of the transistor' },
  diode: { a: 'the transistor side of the motor or relay coil', k: 'the + side of the motor or relay coil' },
  button: { a: 'a digital pin (read it with INPUT_PULLUP)', b: 'GND' },
  tilt: { a: 'a digital pin (read it with INPUT_PULLUP)', b: 'GND' },
  switch: { a: 'GND', com: 'a digital pin (read it with INPUT_PULLUP)', b: 'leave open' },
  pot: { a: VCC, b: 'GND' },
  ldr: { a: VCC, b: 'an analog pin (A0 to A5), and GND through a 10 kΩ resistor' },
  ntc: { a: VCC, b: 'an analog pin (A0 to A5), and GND through a 10 kΩ resistor' },
  npn: { e: 'GND', b: 'a digital pin, through a 1 kΩ resistor', c: 'the − side of the motor, relay or lamp' },
  pnp: { e: 'the + of the supply', b: 'a digital pin, through a 1 kΩ resistor', c: 'the + side of the motor, relay or lamp' },
  nmos: { g: 'a digital pin, and GND through a 10 kΩ resistor', d: 'the − side of the motor or lamp', s: 'GND' },
  motor: { a: 'the + of its supply', b: 'a transistor (its collector or drain), never straight to a pin' },
  relaymod: { gnd: 'GND', ...CONTACTS },
  relay: { c1: '5V', c2: 'a transistor (its collector), never straight to a pin', ...CONTACTS },
  l298n: { vs: 'the + of the motor battery' },
  reg7805: { in: 'a 7–25 V supply', out: 'the 5 V parts or board' },
  mpu6050: { xda: 'leave unconnected', xcl: 'leave unconnected', ad0: 'leave open (address 0x68), or VCC for 0x69', int: 'leave unconnected (or an interrupt pin)' },
  ds3231: { k32: 'leave unconnected', sqw: 'leave unconnected (or a pin, for alarms)' },
  hc595: { mr: '5V (VCC), so it never resets', oe: 'GND, so the outputs are on', q7s: 'DS of the next 74HC595, or nothing', ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((k) => [`q${k}`, 'an LED (with its resistor) or another part'])) },
  levelshift: { lv: '3V3', hv: '5V', ...Object.fromEntries([1, 2, 3, 4].flatMap((k) => [[`lv${k}`, 'a pin of the 3.3 V board'], [`hv${k}`, `the 5 V module pin that LV${k} should reach`]])) },
  acs712: { ipp: 'the + of the supply (the current goes in here)', ipn: 'the load (motor, lamp...)', out: 'an analog pin (A0 to A5)' },
  stepper: { vcc: '5V (or a 5 V supply)' },
  pump: { a: '+ of a 3–6 V supply, through a relay or transistor', b: 'the − of that supply' },
  ams1117: { in: 'a 4.5–12 V supply', out: 'the 3.3 V parts or board' },
  buck: { inp: 'the + of the battery', inn: 'the − of the battery', outp: 'the + of what it powers', outn: 'the GND of what it powers' },
  encoder: { sw: 'a digital pin (read it with INPUT_PULLUP)' },
};

export const PART_CODE: Record<string, string> = {
  ledmod: `void setup() {
  pinMode(9, OUTPUT);        // SIG on pin 9
}
void loop() {
  digitalWrite(9, HIGH);     // on
  delay(500);
  digitalWrite(9, LOW);      // off
  delay(500);
}`,
  rgbmod: `void setup() {}
void loop() {
  analogWrite(9, 255);   // R
  analogWrite(10, 0);    // G
  analogWrite(11, 128);  // B: purple
}`,
  btnmod: `void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT);         // OUT on pin 2
}
void loop() {
  if (digitalRead(2) == HIGH) Serial.println("pressed");
  delay(100);
}`,
  button: `void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT_PULLUP);  // other leg to GND
}
void loop() {
  if (digitalRead(2) == LOW) Serial.println("pressed");
  delay(100);
}`,
  knobmod: `void setup() { Serial.begin(9600); }
void loop() {
  Serial.println(analogRead(A0));   // 0 to 1023
  delay(100);
}`,
  pot: `void setup() { Serial.begin(9600); }
void loop() {
  Serial.println(analogRead(A0));   // wiper on A0
  delay(100);
}`,
  buzzmod: `void setup() {}
void loop() {
  tone(8, 440, 200);   // note A for 200 ms
  delay(1000);
}`,
  relaymod: `void setup() { pinMode(7, OUTPUT); }
void loop() {
  digitalWrite(7, HIGH);   // relay on: COM joins NO
  delay(2000);
  digitalWrite(7, LOW);
  delay(2000);
}`,
  servo: `#include <Servo.h>
Servo arm;
void setup() { arm.attach(9); }
void loop() {
  arm.write(0);   delay(1000);
  arm.write(180); delay(1000);
}`,
  hcsr04: `void setup() {
  Serial.begin(9600);
  pinMode(9, OUTPUT);   // TRIG
  pinMode(10, INPUT);   // ECHO
}
void loop() {
  digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW);
  long cm = pulseIn(10, HIGH) / 58;
  Serial.println(cm);
  delay(200);
}`,
  oled: `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);
void setup() {
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.clearDisplay();
  display.setTextSize(2);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("Hello!");
  display.display();
}
void loop() {}`,
  lcd1602: `#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Hello, world!");
}
void loop() {
  lcd.setCursor(0, 1);
  lcd.print(millis() / 1000);
  lcd.print(" s");
  delay(200);
}`,
  neopixel: `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel ring(8, 6, NEO_GRB + NEO_KHZ800);   // 8 LEDs on pin 6
void setup() { ring.begin(); ring.setBrightness(80); }
void loop() {
  for (int i = 0; i < 8; i++) {
    ring.clear();
    ring.setPixelColor(i, ring.Color(0, 150, 255));
    ring.show();
    delay(100);
  }
}`,
  seg7: `// The pins of segments a, b, c, d, e, f, g
const int SEG_PINS[7] = {2, 3, 4, 5, 6, 7, 8};
const byte DIGITS[10] = {0x3F,0x06,0x5B,0x4F,0x66,0x6D,0x7D,0x07,0x7F,0x6F};
void show(int n) {
  for (int s = 0; s < 7; s++) digitalWrite(SEG_PINS[s], bitRead(DIGITS[n], s));
}
void setup() { for (int s = 0; s < 7; s++) pinMode(SEG_PINS[s], OUTPUT); }
void loop() {
  for (int n = 0; n < 10; n++) { show(n); delay(700); }
}`,
  joystick: `void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT_PULLUP);    // SW
}
void loop() {
  Serial.print(analogRead(A0));   // X
  Serial.print(", ");
  Serial.print(analogRead(A1));   // Y
  Serial.println(digitalRead(2) == LOW ? "  pressed" : "");
  delay(100);
}`,
  touch: `void setup() { Serial.begin(9600); pinMode(2, INPUT); }
void loop() {
  if (digitalRead(2) == HIGH) Serial.println("touched");
  delay(100);
}`,
  pir: `void setup() { Serial.begin(9600); pinMode(2, INPUT); }
void loop() {
  if (digitalRead(2) == HIGH) Serial.println("Motion!");
  else Serial.println("quiet");
  delay(500);
}`,
  irobstacle: `void setup() { Serial.begin(9600); pinMode(2, INPUT); }
void loop() {
  if (digitalRead(2) == LOW) Serial.println("Obstacle!");
  delay(100);
}`,
  soil: `void setup() { Serial.begin(9600); }
void loop() {
  int v = analogRead(A0);          // lower = wetter
  Serial.println(v < 500 ? "wet" : "dry - water me!");
  delay(1000);
}`,
  tmp36: `void setup() { Serial.begin(9600); }
void loop() {
  float volts = analogRead(A0) * 5.0 / 1023;
  float celsius = (volts - 0.5) * 100;
  Serial.println(celsius);
  delay(1000);
}`,
  dht22: `#include <DHT.h>
DHT dht(4, DHT22);
void setup() { Serial.begin(9600); dht.begin(); }
void loop() {
  Serial.print(dht.readTemperature());
  Serial.print(" C  ");
  Serial.print(dht.readHumidity());
  Serial.println(" %");
  delay(2000);
}`,
  l298n: `// Motor A: IN1 = 4, IN2 = 5
void setup() { pinMode(4, OUTPUT); pinMode(5, OUTPUT); }
void loop() {
  digitalWrite(4, HIGH); digitalWrite(5, LOW);   // forwards
  delay(2000);
  digitalWrite(4, LOW);  digitalWrite(5, HIGH);  // backwards
  delay(2000);
  digitalWrite(4, LOW);  digitalWrite(5, LOW);   // stop
  delay(1000);
}`,
  keypad: `#include <Keypad.h>
// The keys, row by row, as printed on the keypad
char keys[4][4] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
byte rowPins[4] = {9, 8, 7, 6};   // R1, R2, R3, R4
byte colPins[4] = {5, 4, 3, 2};   // C1, C2, C3, C4
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);

void setup() {
  Serial.begin(9600);
}
void loop() {
  char key = keypad.getKey();      // 0 when no new key
  if (key) {
    Serial.print("Key: ");
    Serial.println(key);
  }
}`,
  encoder: `#define CLK 2
#define DT 3
#define SW 4
int position = 0;
int lastClk;

void setup() {
  Serial.begin(9600);
  pinMode(CLK, INPUT);
  pinMode(DT, INPUT);
  pinMode(SW, INPUT_PULLUP);
  lastClk = digitalRead(CLK);
}
void loop() {
  int clk = digitalRead(CLK);
  if (clk != lastClk && clk == LOW) {     // a click starts
    if (digitalRead(DT) != clk) position++;  // turned right
    else position--;                         // turned left
    Serial.println(position);
  }
  lastClk = clk;
  if (digitalRead(SW) == LOW) {
    position = 0;                            // press the knob: back to 0
    Serial.println("reset");
    delay(300);
  }
}`,
  mpu6050: `#include <Wire.h>
#include <MPU6050_light.h>
MPU6050 mpu(Wire);

void setup() {
  Serial.begin(9600);
  Wire.begin();
  byte status = mpu.begin();       // 0 means found
  Serial.println(status == 0 ? "MPU6050 ready" : "MPU6050 not found");
}
void loop() {
  mpu.update();
  Serial.print("Tilt X: ");
  Serial.print(mpu.getAngleX());
  Serial.print("  Tilt Y: ");
  Serial.println(mpu.getAngleY());
  delay(200);
}`,
  ds3231: `#include <RTClib.h>
RTC_DS3231 rtc;
char days[7][12] = {"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};

void setup() {
  Serial.begin(9600);
  if (!rtc.begin()) Serial.println("No clock found");
}
void loop() {
  DateTime now = rtc.now();
  Serial.print(days[now.dayOfTheWeek()]);
  Serial.print(" ");
  Serial.print(now.hour());
  Serial.print(":");
  if (now.minute() < 10) Serial.print("0");
  Serial.print(now.minute());
  Serial.print(":");
  if (now.second() < 10) Serial.print("0");
  Serial.println(now.second());
  delay(1000);
}`,
  stepper: `#include <Stepper.h>
#define IN1 8
#define IN2 9
#define IN3 10
#define IN4 11
// 2048 steps make one turn; the library needs the pins in the order IN1, IN3, IN2, IN4
Stepper motor(2048, IN1, IN3, IN2, IN4);

void setup() {
  motor.setSpeed(10);   // turns per minute (15 at most)
}
void loop() {
  motor.step(512);      // a quarter turn one way
  delay(500);
  motor.step(-512);     // and back
  delay(500);
}`,
  tm1637: `#include <TM1637Display.h>
#define CLK 2
#define DIO 3
TM1637Display display(CLK, DIO);
int count = 0;

void setup() {
  display.setBrightness(5);    // 0 to 7: it starts dark
}
void loop() {
  display.showNumberDec(count);
  count++;
  delay(1000);
}`,
  max7219: `#include <LedControl.h>
#define DIN 12
#define CS 10
#define CLK 11
LedControl lc = LedControl(DIN, CLK, CS, 1);
byte smile[8] = {B00111100, B01000010, B10100101, B10000001, B10100101, B10011001, B01000010, B00111100};

void setup() {
  lc.shutdown(0, false);       // wake it up
  lc.setIntensity(0, 8);       // brightness 0 to 15
  lc.clearDisplay(0);
}
void loop() {
  for (int row = 0; row < 8; row++) lc.setRow(0, row, smile[row]);
  delay(1000);
  lc.clearDisplay(0);
  delay(300);
}`,
  hc595: `const int dataPin = 11;    // DS
const int clockPin = 12;   // SH_CP
const int latchPin = 8;    // ST_CP

void setup() {
  pinMode(dataPin, OUTPUT);
  pinMode(clockPin, OUTPUT);
  pinMode(latchPin, OUTPUT);
}
void loop() {
  for (int value = 0; value < 256; value++) {   // count in binary on Q0-Q7
    digitalWrite(latchPin, LOW);
    shiftOut(dataPin, clockPin, MSBFIRST, value);
    digitalWrite(latchPin, HIGH);
    delay(200);
  }
}`,
  hx711: `#include <HX711.h>
#define DT_PIN 3
#define SCK_PIN 2
HX711 scale;

void setup() {
  Serial.begin(9600);
  scale.begin(DT_PIN, SCK_PIN);
  scale.tare();            // the scale is empty now: that is zero
  scale.set_scale(420);    // calibration factor: counts per gram
}
void loop() {
  Serial.print("Weight: ");
  Serial.print(scale.get_units(5), 0);
  Serial.println(" g");
  delay(500);
}`,
  ds18b20: `#include <OneWire.h>
#include <DallasTemperature.h>
#define ONE_WIRE_BUS 2
OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature sensors(&oneWire);

void setup() {
  Serial.begin(9600);
  sensors.begin();
}
void loop() {
  sensors.requestTemperatures();          // measure (takes 0.75 s)
  float c = sensors.getTempCByIndex(0);
  Serial.print(c);
  Serial.println(" C");
  delay(1000);
}`,
  hall: `const int HALL_PIN = 2;
void setup() {
  Serial.begin(9600);
  pinMode(HALL_PIN, INPUT);
}
void loop() {
  if (digitalRead(HALL_PIN) == LOW) Serial.println("Magnet!");
  delay(200);
}`,
  water: `void setup() { Serial.begin(9600); }
void loop() {
  int level = analogRead(A0);   // 0 = dry, higher = deeper
  Serial.println(level);
  delay(500);
}`,
  acs712: `void setup() { Serial.begin(9600); }
void loop() {
  float volts = analogRead(A0) * 5.0 / 1023;
  float amps = (volts - 2.5) / 0.185;     // 185 mV per amp, 2.5 V at 0 A
  Serial.print(amps);
  Serial.println(" A");
  delay(500);
}`,
};

/** Example projects and missions that use a part type (filled by the Parts page). */
export const partName = (type: string) => compDef(type).name;

/** How "Try it" wires each part on an Uno, matching the pins in PART_CODE. */
export const PART_WIRING: Record<string, Record<string, string>> = {
  ledmod: { sig: 'D9', gnd: 'GND1' },
  rgbmod: { r: 'D9', g: 'D10', b: 'D11', gnd: 'GND1' },
  btnmod: { vcc: '5V', out: 'D2', gnd: 'GND1' },
  button: { a: 'D2', b: 'GND1' },
  knobmod: { vcc: '5V', out: 'A0', gnd: 'GND1' },
  pot: { a: '5V', w: 'A0', b: 'GND1' },
  buzzmod: { vcc: '5V', sig: 'D8', gnd: 'GND1' },
  relaymod: { vcc: '5V', in: 'D7', gnd: 'GND1' },
  servo: { vcc: '5V', sig: 'D9', gnd: 'GND1' },
  hcsr04: { vcc: '5V', trig: 'D9', echo: 'D10', gnd: 'GND1' },
  oled: { vcc: '5V', gnd: 'GND1', sda: 'A4', scl: 'A5' },
  lcd1602: { vcc: '5V', gnd: 'GND1', sda: 'A4', scl: 'A5' },
  neopixel: { vcc: '5V', din: 'D6', gnd: 'GND1' },
  seg7: { a: 'D2', b: 'D3', c: 'D4', d: 'D5', e: 'D6', f: 'D7', g: 'D8', gnd: 'GND1' },
  joystick: { vcc: '5V', gnd: 'GND1', vrx: 'A0', vry: 'A1', sw: 'D2' },
  touch: { vcc: '5V', out: 'D2', gnd: 'GND1' },
  pir: { vcc: '5V', out: 'D2', gnd: 'GND1' },
  irobstacle: { vcc: '5V', out: 'D2', gnd: 'GND1' },
  soil: { vcc: '5V', ao: 'A0', gnd: 'GND1' },
  tmp36: { vs: '5V', vout: 'A0', gnd: 'GND1' },
  dht22: { vcc: '5V', data: 'D4', gnd: 'GND1' },
  l298n: { in1: 'D4', in2: 'D5', gnd: 'GND1' },
  keypad: { r1: 'D9', r2: 'D8', r3: 'D7', r4: 'D6', c1: 'D5', c2: 'D4', c3: 'D3', c4: 'D2' },
  encoder: { clk: 'D2', dt: 'D3', sw: 'D4', vcc: '5V', gnd: 'GND1' },
  mpu6050: { vcc: '5V', gnd: 'GND1', scl: 'A5', sda: 'A4' },
  ds3231: { vcc: '5V', gnd: 'GND1', scl: 'A5', sda: 'A4' },
  stepper: { in1: 'D8', in2: 'D9', in3: 'D10', in4: 'D11', vcc: '5V', gnd: 'GND1' },
  tm1637: { clk: 'D2', dio: 'D3', vcc: '5V', gnd: 'GND1' },
  max7219: { vcc: '5V', gnd: 'GND1', din: 'D12', cs: 'D10', clk: 'D11' },
  hc595: { ds: 'D11', shcp: 'D12', stcp: 'D8', vcc: '5V', mr: '5V', oe: 'GND2', gnd: 'GND1' },
  hx711: { vcc: '5V', gnd: 'GND1', dt: 'D3', sck: 'D2' },
  ds18b20: { vcc: '5V', gnd: 'GND1', dq: 'D2' },
  hall: { vcc: '5V', gnd: 'GND1', out: 'D2' },
  water: { vcc: '5V', gnd: 'GND1', ao: 'A0' },
  acs712: { vcc: '5V', gnd: 'GND1', out: 'A0' },
};
