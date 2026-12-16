// How to wire each part and a short example sketch, for the Parts page.
// Pins in the examples are for an Arduino Uno; the Workbench adapts to other boards.
import { compDef } from './library';

/** Where a terminal usually goes, from its name. */
export function wireHint(type: string, term: string): string {
  const t = term.toLowerCase();
  if (type === 'battery') return t === 'p' ? 'the + of what it powers' : 'GND (shared with the board)';
  if (['gnd', 'n', 'k', 'com'].includes(t) && type !== 'relay' && type !== 'relaymod' && type !== 'switch') return 'GND';
  if (['vcc', 'vs', 'p'].includes(t)) return type === 'bme280' ? '3V3 (3.3 V only!)' : ['pir', 'gas', 'hcsr04', 'servo', 'relaymod'].includes(type) ? '5V' : '5V, or 3V3 on a 3.3 V board';
  if (['sda', 'scl'].includes(t)) return `the board's ${t.toUpperCase()} pin (I2C)`;
  if (['ao', 'vrx', 'vry', 'vout', 'w'].includes(t) || (t === 'out' && type === 'knobmod')) return 'an analog pin (A0 to A5)';
  if (['ena', 'enb'].includes(t)) return 'a PWM pin (~) for speed, or leave open for full speed';
  if (t.startsWith('out') && type === 'l298n') return 'a motor wire';
  if (t === 'v5') return 'can power the board from the motor battery (when 7 V or more)';
  if (type === 'l298n' && t.startsWith('in')) return 'a digital pin';
  if (['sig', 'out', 'in', 'din', 'data', 'trig', 'echo', 'sw', 'do'].includes(t) || /^[a-g]$|^dp$/.test(t)) return ['sig', 'din'].includes(t) && ['ledmod', 'buzzmod', 'servo'].includes(type) ? 'a PWM pin (~) or any digital pin' : 'a digital pin';
  return '';
}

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
  digitalWrite(7, HIGH);   // relay on: COM ↔ NO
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
};
