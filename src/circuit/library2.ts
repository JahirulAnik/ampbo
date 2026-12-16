// More parts: displays, LED strips, inputs, sensors, a motor driver and a voltage regulator.
// Each has an electrical model in solver.ts and a drawing in ui/studio/PartGraphics.tsx.
import type { CompDef } from './library';

const live = true;

export const MORE_PARTS: CompDef[] = [
  // ---------------- Lights
  {
    type: 'neopixel', name: 'NeoPixel ring (RGB LEDs)', category: 'Lights', prefix: 'PIX', w: 70, h: 70,
    description: 'A ring of colour LEDs (WS2812B) that you control one by one through a single data wire. Use the Adafruit_NeoPixel library.',
    tip: 'Each LED can draw up to 60 mA at full white: power big rings from their own 5 V supply.',
    keywords: 'ws2812 ws2812b led strip addressable rgb rainbow colour color light ring pixel',
    terminals: [{ id: 'vcc', label: '5V', x: -12, y: 46 }, { id: 'din', label: 'DIN (data in)', x: 0, y: 46 }, { id: 'gnd', label: 'GND', x: 12, y: 46 }],
    props: [{ key: 'count', label: 'Number of LEDs', kind: 'choice', value: 8, choices: [8, 12, 16].map((v) => ({ value: v, label: `${v} LEDs` })) }],
  },
  {
    type: 'seg7', name: '7-segment display', category: 'Displays', prefix: 'SEG', w: 50, h: 70,
    description: 'Shows one digit with 7 LED segments (a to g) and a dot. This one has a resistor for every segment built in and a common cathode (GND).',
    tip: 'Light segments b and c for "1"; a, b, g, e, d for "2".',
    keywords: 'seven segment digit number display counter clock led',
    terminals: [
      ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].map((id, i) => ({ id, label: id === 'dp' ? 'DP (dot)' : `Segment ${id.toUpperCase()}`, x: -21 + i * 6, y: 46 })),
      { id: 'gnd', label: 'GND (common)', x: 27, y: 46 },
    ],
    props: [],
  },
  // ---------------- Displays
  {
    type: 'lcd1602', name: 'LCD 16×2 (I2C)', category: 'Displays', prefix: 'LCD', w: 120, h: 50,
    description: 'A text screen with 2 lines of 16 characters and a backlight. The I2C backpack needs only 4 wires. Use the LiquidCrystal_I2C library.',
    tip: 'On a 5 V board power it from 5V. On a 3.3 V board use a 3.3 V LCD on 3V3 (a 5 V LCD there needs a level shifter, or its pull-ups put 5 V on the I2C pins). If nothing shows, try address 0x3F.',
    keywords: 'lcd screen display text character 1602 hd44780 liquid crystal i2c',
    terminals: [{ id: 'gnd', label: 'GND', x: -66, y: -18 }, { id: 'vcc', label: 'VCC (5 V)', x: -66, y: -6 }, { id: 'sda', label: 'SDA', x: -66, y: 6 }, { id: 'scl', label: 'SCL', x: -66, y: 18 }],
    props: [{ key: 'address', label: 'I2C address', kind: 'choice', value: 39, choices: [{ value: 39, label: '0x27' }, { value: 63, label: '0x3F' }] }],
  },
  // ---------------- Inputs
  {
    type: 'joystick', name: 'Joystick module', category: 'Switches & inputs', prefix: 'JOY', w: 60, h: 60,
    description: 'A thumb stick like on a game controller: two knobs (X and Y) read with analogRead(), plus a button when you press it down (SW, reads LOW).',
    tip: 'Use INPUT_PULLUP for SW. In the middle, X and Y read about half the range.',
    keywords: 'joystick thumbstick controller gamepad analog xy direction game',
    terminals: [{ id: 'gnd', label: 'GND', x: -24, y: 40 }, { id: 'vcc', label: '+5V', x: -12, y: 40 }, { id: 'vrx', label: 'VRx', x: 0, y: 40 }, { id: 'vry', label: 'VRy', x: 12, y: 40 }, { id: 'sw', label: 'SW (button)', x: 24, y: 40 }],
    props: [
      { key: 'x', label: 'Stick X', kind: 'slider', value: 0.5, min: 0, max: 1, step: 0.01, live },
      { key: 'y', label: 'Stick Y', kind: 'slider', value: 0.5, min: 0, max: 1, step: 0.01, live },
    ],
  },
  {
    type: 'touch', name: 'Touch sensor (TTP223)', category: 'Switches & inputs', prefix: 'TOUCH', w: 40, h: 40,
    description: 'A button with no moving parts: touch the pad and OUT goes HIGH.',
    tip: 'Click and hold it on the canvas (👆 Use mode) to touch it.',
    keywords: 'touch capacitive button pad finger ttp223',
    terminals: [{ id: 'vcc', label: 'VCC', x: -12, y: 30 }, { id: 'out', label: 'OUT', x: 0, y: 30 }, { id: 'gnd', label: 'GND', x: 12, y: 30 }],
    props: [],
  },
  {
    type: 'tilt', name: 'Tilt switch', category: 'Switches & inputs', prefix: 'TILT', w: 30, h: 44,
    description: 'A little ball inside closes the switch when the part is upright and opens it when tilted. Read it like a button (INPUT_PULLUP).',
    keywords: 'tilt ball switch shake orientation angle',
    terminals: [{ id: 'a', label: 'Leg 1', x: -6, y: 32 }, { id: 'b', label: 'Leg 2', x: 6, y: 32 }],
    props: [{ key: 'tilted', label: 'Position', kind: 'choice', value: 'upright', choices: [{ value: 'upright', label: 'Upright (closed)' }, { value: 'tilted', label: 'Tilted (open)' }], live }],
  },
  // ---------------- Sensors
  {
    type: 'pir', name: 'Motion sensor (PIR)', category: 'Sensors', prefix: 'PIR', w: 50, h: 50,
    description: 'Detects people and animals moving nearby by their body heat. OUT goes HIGH (3.3 V) for a few seconds when it sees motion.',
    tip: 'Power it from 5 V. Its output is 3.3 V, safe for every board.',
    keywords: 'pir motion movement presence people body infrared hc-sr501 alarm security',
    terminals: [{ id: 'vcc', label: 'VCC (5 V)', x: -12, y: 36 }, { id: 'out', label: 'OUT', x: 0, y: 36 }, { id: 'gnd', label: 'GND', x: 12, y: 36 }],
    props: [{ key: 'motion', label: 'Motion', kind: 'choice', value: 'no', choices: [{ value: 'no', label: 'Nobody moving' }, { value: 'yes', label: 'Someone moving' }], live }],
  },
  {
    type: 'irobstacle', name: 'IR obstacle sensor', category: 'Sensors', prefix: 'IR', w: 60, h: 34,
    description: 'Shines infrared light and sees its reflection: OUT goes LOW when something is close in front (a few cm). Used for line-following and obstacle-avoiding robots.',
    keywords: 'infrared ir obstacle proximity line follower tracker robot reflect',
    terminals: [{ id: 'vcc', label: 'VCC', x: -12, y: 26 }, { id: 'gnd', label: 'GND', x: 0, y: 26 }, { id: 'out', label: 'OUT', x: 12, y: 26 }],
    props: [{ key: 'near', label: 'Object in front', kind: 'choice', value: 'no', choices: [{ value: 'no', label: 'Nothing' }, { value: 'yes', label: 'Object close' }], live }],
  },
  {
    type: 'soil', name: 'Soil moisture sensor', category: 'Sensors', prefix: 'SOIL', w: 40, h: 76,
    description: 'Push it into a plant pot: AO gives a voltage that drops as the soil gets wetter. Read it with analogRead().',
    keywords: 'soil moisture plant water garden humidity wet dry',
    terminals: [{ id: 'vcc', label: 'VCC', x: -12, y: -46 }, { id: 'gnd', label: 'GND', x: 0, y: -46 }, { id: 'ao', label: 'AO (analog)', x: 12, y: -46 }],
    props: [{ key: 'level', label: 'Soil wetness', kind: 'slider', value: 0.4, min: 0, max: 1, step: 0.01, live }],
  },
  {
    type: 'sound', name: 'Sound sensor', category: 'Sensors', prefix: 'MIC', w: 50, h: 34,
    description: 'A microphone module: AO rises with how loud it is around it. Good for clap switches and noise meters.',
    keywords: 'sound microphone mic noise clap loud audio volume',
    terminals: [{ id: 'vcc', label: 'VCC', x: -12, y: 26 }, { id: 'gnd', label: 'GND', x: 0, y: 26 }, { id: 'ao', label: 'AO (analog)', x: 12, y: 26 }],
    props: [{ key: 'level', label: 'Loudness', kind: 'slider', value: 0.2, min: 0, max: 1, step: 0.01, live }],
  },
  {
    type: 'gas', name: 'Gas sensor (MQ-2)', category: 'Sensors', prefix: 'GAS', w: 50, h: 50,
    description: 'Detects smoke and flammable gas. AO rises when there is more gas. Its heater needs 5 V and about 150 mA, and a minute to warm up.',
    keywords: 'gas smoke mq2 mq-2 air quality fire alarm lpg',
    terminals: [{ id: 'vcc', label: 'VCC (5 V)', x: -12, y: 36 }, { id: 'gnd', label: 'GND', x: 0, y: 36 }, { id: 'ao', label: 'AO (analog)', x: 12, y: 36 }],
    props: [{ key: 'level', label: 'Gas or smoke', kind: 'slider', value: 0.1, min: 0, max: 1, step: 0.01, live }],
  },
  {
    type: 'flame', name: 'Flame sensor', category: 'Sensors', prefix: 'FIRE', w: 50, h: 34,
    description: 'Sees the infrared light of a flame. AO drops as the flame gets closer; DO goes LOW when a flame is detected.',
    keywords: 'flame fire infrared heat alarm',
    terminals: [{ id: 'vcc', label: 'VCC', x: -18, y: 26 }, { id: 'gnd', label: 'GND', x: -6, y: 26 }, { id: 'do', label: 'DO (digital)', x: 6, y: 26 }, { id: 'ao', label: 'AO (analog)', x: 18, y: 26 }],
    props: [{ key: 'level', label: 'Flame', kind: 'slider', value: 0, min: 0, max: 1, step: 0.01, live }],
  },
  {
    type: 'tmp36', name: 'Temperature sensor (TMP36)', category: 'Sensors', prefix: 'TEMP', w: 40, h: 50,
    description: 'A tiny analog thermometer: VOUT = 0.5 V + 10 mV per °C. Read it with analogRead() and convert: °C = (volts − 0.5) × 100.',
    keywords: 'temperature thermometer heat cold tmp36 lm35 analog',
    terminals: [{ id: 'vs', label: '+VS', x: -12, y: 35 }, { id: 'vout', label: 'VOUT', x: 0, y: 35 }, { id: 'gnd', label: 'GND', x: 12, y: 35 }],
    props: [{ key: 'temp', label: 'Temperature', kind: 'slider', value: 22, min: -40, max: 125, step: 0.5, unit: '°C', live }],
  },
  {
    type: 'ntc', name: 'Thermistor (NTC 10 kΩ)', category: 'Sensors', prefix: 'NTC', w: 30, h: 40,
    description: 'A resistor that changes with temperature: 10 kΩ at 25 °C, less when warmer. Use it with a 10 kΩ resistor as a voltage divider.',
    keywords: 'thermistor ntc temperature resistor heat',
    terminals: [{ id: 'a', label: 'Leg 1', x: -6, y: 30 }, { id: 'b', label: 'Leg 2', x: 6, y: 30 }],
    props: [{ key: 'temp', label: 'Temperature', kind: 'slider', value: 25, min: -20, max: 100, step: 0.5, unit: '°C', live }],
  },
  // ---------------- Motion
  {
    type: 'l298n', name: 'Motor driver (L298N)', category: 'Motion & sound', prefix: 'DRV', w: 90, h: 90,
    description: 'Drives two DC motors forwards and backwards from their own battery. IN1/IN2 set the direction of motor A, IN3/IN4 of motor B; ENA and ENB set the speed with PWM (leave them unconnected for full speed).',
    tip: 'Connect the battery to 12V and GND, and join that GND to the board\'s GND. The diodes are built in.',
    keywords: 'motor driver l298n l293d h-bridge robot car wheels dc motor speed direction',
    terminals: [
      { id: 'out1', label: 'OUT1 (motor A)', x: -55, y: -20 },
      { id: 'out2', label: 'OUT2 (motor A)', x: -55, y: -8 },
      { id: 'out3', label: 'OUT3 (motor B)', x: 55, y: -20 },
      { id: 'out4', label: 'OUT4 (motor B)', x: 55, y: -8 },
      { id: 'vs', label: '12V (motor power in)', x: -30, y: 55 },
      { id: 'gnd', label: 'GND', x: -18, y: 55 },
      { id: 'v5', label: '5V (out)', x: -6, y: 55 },
      { id: 'ena', label: 'ENA (speed A)', x: 6, y: 55 },
      { id: 'in1', label: 'IN1', x: 14, y: 55 },
      { id: 'in2', label: 'IN2', x: 22, y: 55 },
      { id: 'in3', label: 'IN3', x: 30, y: 55 },
      { id: 'in4', label: 'IN4', x: 38, y: 55 },
      { id: 'enb', label: 'ENB (speed B)', x: 46, y: 55 },
    ],
    props: [],
  },
  // ---------------- Power
  {
    type: 'reg7805', name: '5 V regulator (7805)', category: 'Power', prefix: 'U', w: 40, h: 54,
    description: 'Turns 7–25 V into a steady 5 V (up to about 1 A). IN, GND, OUT from left to right.',
    tip: 'It needs at least 7 V in. The difference is turned into heat.',
    keywords: 'regulator 7805 lm7805 5v power supply voltage',
    terminals: [{ id: 'in', label: 'IN', x: -12, y: 38 }, { id: 'gnd', label: 'GND', x: 0, y: 38 }, { id: 'out', label: 'OUT (5 V)', x: 12, y: 38 }],
    props: [],
  },
];
