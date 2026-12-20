// Parts for bigger projects: keypad, rotary encoder, motion sensor, clock, stepper motor, digit and
// matrix displays, shift register, weight and temperature probes, level shifter and power helpers.
// Each has an electrical model in solver.ts, a drawing in ui/studio/PartGraphics.tsx and, where a
// library drives it, a simulated library in sim/devices.ts.
import type { CompDef } from './library';

const live = true;
const row = (ids: [string, string][], x0: number, y: number) => ids.map(([id, label], i) => ({ id, label, x: x0 + i * 12, y }));

export const ADVANCED_PARTS: CompDef[] = [
  // ---------------- Inputs
  {
    type: 'keypad', name: 'Keypad 4×4', category: 'Switches & inputs', prefix: 'KEY', w: 96, h: 124,
    description: '16 keys in 4 rows and 4 columns on just 8 wires. A key joins its row wire to its column wire. The Keypad library finds which key it is: keypad.getKey() gives you \'5\', \'#\' or \'A\'.',
    tip: 'Wire R1–R4 and C1–C4 to eight digital pins and list them in the same order in your code. While the code runs, click the keys on the canvas or in 3D.',
    keywords: 'keypad keyboard matrix 4x4 membrane password code door lock pin entry number buttons',
    terminals: row([['r1', 'R1 (row 1)'], ['r2', 'R2 (row 2)'], ['r3', 'R3 (row 3)'], ['r4', 'R4 (row 4)'], ['c1', 'C1 (column 1)'], ['c2', 'C2 (column 2)'], ['c3', 'C3 (column 3)'], ['c4', 'C4 (column 4)']], -42, 74),
    props: [],
  },
  {
    type: 'encoder', name: 'Rotary encoder (KY-040)', category: 'Switches & inputs', prefix: 'ENC', w: 56, h: 52,
    description: 'A knob that turns round and round in clicks. With each click CLK and DT pulse one after the other; which one comes first tells the direction. Press the knob and SW goes LOW, like a button.',
    tip: 'Move the "Turned" slider to turn it while the code runs, and click the part to press the knob. Read SW with INPUT_PULLUP.',
    keywords: 'rotary encoder knob dial turn endless menu volume ky-040 ec11 quadrature clicks',
    terminals: row([['clk', 'CLK (A)'], ['dt', 'DT (B)'], ['sw', 'SW (push)'], ['vcc', '+ (VCC)'], ['gnd', 'GND']], -24, 38),
    props: [{ key: 'pos', label: 'Turned (clicks)', kind: 'slider', value: 0, min: -30, max: 30, step: 1, live }],
  },
  // ---------------- Sensors
  {
    type: 'mpu6050', name: 'Motion sensor (MPU6050)', category: 'Sensors', prefix: 'IMU', w: 100, h: 72,
    description: 'An accelerometer and a gyroscope on one I2C board (GY-521). The accelerometer feels which way gravity pulls, so it knows how the board is tilted; the gyroscope measures how fast it turns. Used in self-balancing robots, drones and gesture controls.',
    tip: 'Power it from 3V3 or 5V. Its address is 0x68, or 0x69 when AD0 is connected to VCC. Use the Adafruit_MPU6050 or MPU6050_light library, or read its registers with Wire. Move the tilt sliders while the code runs.',
    keywords: 'mpu6050 mpu-6050 gy-521 accelerometer gyroscope gyro imu tilt angle motion orientation balance drone i2c',
    terminals: row([['vcc', 'VCC'], ['gnd', 'GND'], ['scl', 'SCL'], ['sda', 'SDA'], ['xda', 'XDA (extra I2C, unused)'], ['xcl', 'XCL (extra I2C, unused)'], ['ad0', 'AD0 (address: GND = 0x68, VCC = 0x69)'], ['int', 'INT (interrupt out)']], -42, 46),
    props: [
      { key: 'roll', label: 'Tilt left/right (X)', kind: 'slider', value: 0, min: -90, max: 90, step: 1, unit: '°', live },
      { key: 'pitch', label: 'Tilt forward/back (Y)', kind: 'slider', value: 0, min: -90, max: 90, step: 1, unit: '°', live },
      { key: 'spin', label: 'Turning speed (Z)', kind: 'slider', value: 0, min: -250, max: 250, step: 5, unit: '°/s', live },
      { key: 'temp', label: 'Temperature', kind: 'slider', value: 24, min: -10, max: 50, step: 0.5, unit: '°C', live },
    ],
  },
  {
    type: 'hx711', name: 'Load cell + HX711 (weight)', category: 'Sensors', prefix: 'SCALE', w: 132, h: 56,
    description: 'A load cell is a metal bar that bends a tiny bit under weight; the HX711 board amplifies that tiny signal and turns it into a number. Together they make a kitchen scale for up to 5 kg.',
    tip: 'Use the HX711 library: scale.begin(DT, SCK), scale.tare() with the scale empty, then scale.set_scale(420) to get grams from scale.get_units(). Each reading takes about 0.1 s.',
    keywords: 'load cell hx711 weight scale kitchen gram kilogram force strain gauge weigh',
    terminals: row([['gnd', 'GND'], ['dt', 'DT (data)'], ['sck', 'SCK (clock)'], ['vcc', 'VCC']], 18, 36),
    props: [{ key: 'grams', label: 'Weight on the scale', kind: 'slider', value: 500, min: 0, max: 5000, step: 10, unit: 'g', live }],
  },
  {
    type: 'ds18b20', name: 'Waterproof temperature probe (DS18B20)', category: 'Sensors', prefix: 'PROBE', w: 110, h: 40,
    description: 'A temperature sensor sealed in a steel tube on a long cable: put it in water, soil or a fridge. It sends the temperature as a number on one data wire (1-Wire), from −55 to 125 °C. Its little adapter board has the 4.7 kΩ pull-up resistor the data line needs.',
    tip: 'Use the OneWire and DallasTemperature libraries: sensors.requestTemperatures() (takes about 0.75 s), then sensors.getTempCByIndex(0).',
    keywords: 'ds18b20 temperature probe waterproof water thermometer onewire 1-wire dallas pool aquarium',
    terminals: row([['gnd', 'GND'], ['vcc', 'VCC'], ['dq', 'DQ (data)']], 18, 28),
    props: [{ key: 'temp', label: 'Temperature', kind: 'slider', value: 20, min: -55, max: 125, step: 0.5, unit: '°C', live }],
  },
  {
    type: 'hall', name: 'Hall magnet sensor', category: 'Sensors', prefix: 'HALL', w: 44, h: 34,
    description: 'Senses a magnet: OUT goes LOW when a magnet comes close, and its little LED lights. Used for door and window alarms, counting wheel turns and switches you never touch.',
    tip: 'Click it while the code runs to bring the magnet close or take it away.',
    keywords: 'hall effect magnet magnetic sensor ky-003 a3144 door window alarm rpm counter',
    terminals: row([['vcc', 'VCC'], ['gnd', 'GND'], ['out', 'OUT']], -12, 26),
    props: [{ key: 'magnet', label: 'Magnet', kind: 'choice', value: 'no', choices: [{ value: 'no', label: 'No magnet' }, { value: 'yes', label: 'Magnet close' }], live }],
  },
  {
    type: 'water', name: 'Water level sensor', category: 'Sensors', prefix: 'WATER', w: 40, h: 92,
    description: 'Copper tracks side by side: the deeper they sit in water, the higher the voltage on S. Read it with analogRead() to see how full a tank or cup is, or to notice rain or a leak.',
    tip: 'Real sensors corrode when powered all the time: power it from a digital pin and switch it on only to read.',
    keywords: 'water level sensor depth tank leak rain flood liquid cup',
    terminals: row([['ao', 'S (analog)'], ['vcc', '+ (VCC)'], ['gnd', '− (GND)']], -12, -52),
    props: [{ key: 'level', label: 'Depth in water', kind: 'slider', value: 0.3, min: 0, max: 1, step: 0.01, live }],
  },
  {
    type: 'acs712', name: 'Current sensor (ACS712, 5 A)', category: 'Sensors', prefix: 'CUR', w: 64, h: 44,
    description: 'Measures the current flowing through its two screw terminals, up to ±5 A, and turns it into a voltage on OUT: half the supply (2.5 V) at 0 A, plus 0.185 V for every amp. Put it in the wire to a motor or lamp and read OUT with analogRead().',
    tip: 'Powered from 5V: amps = (volts on OUT − 2.5) ÷ 0.185. Current from IP+ to IP− counts as positive.',
    keywords: 'current sensor acs712 amps ammeter power consumption measure meter',
    terminals: [
      { id: 'ipp', label: 'IP+ (current in)', x: -38, y: -6 },
      { id: 'ipn', label: 'IP− (current out)', x: -38, y: 6 },
      { id: 'vcc', label: 'VCC (5 V)', x: 38, y: -12 },
      { id: 'out', label: 'OUT (analog)', x: 38, y: 0 },
      { id: 'gnd', label: 'GND', x: 38, y: 12 },
    ],
    props: [],
  },
  // ---------------- Displays
  {
    type: 'tm1637', name: '4-digit display (TM1637)', category: 'Displays', prefix: 'DISP', w: 104, h: 46,
    description: 'Four 7-segment digits with a colon, run by a TM1637 chip over just two wires (CLK and DIO). Great for clocks, timers, counters and scores. Use the TM1637Display library: display.showNumberDec(1234).',
    tip: 'Call display.setBrightness(7) first: it starts dark. display.showNumberDecEx(1230, 0b01000000) lights the colon.',
    keywords: 'tm1637 4 digit seven segment display clock timer counter score number led',
    terminals: row([['clk', 'CLK'], ['dio', 'DIO'], ['vcc', 'VCC'], ['gnd', 'GND']], -18, 32),
    props: [],
  },
  {
    type: 'max7219', name: '8×8 LED matrix (MAX7219)', category: 'Displays', prefix: 'MTX', w: 100, h: 112,
    description: '64 red LEDs in 8 rows and 8 columns, run by a MAX7219 chip over three wires. Draw symbols, smileys, scrolling text and little games. Use the LedControl library: lc.setLed(0, row, column, true).',
    tip: 'The MAX7219 starts switched off: call lc.shutdown(0, false) first, then lc.setIntensity(0, 8). Power it from 5V.',
    keywords: 'max7219 led matrix 8x8 dot display scrolling text smiley heart ledcontrol',
    terminals: row([['vcc', 'VCC'], ['gnd', 'GND'], ['din', 'DIN (data)'], ['cs', 'CS (load)'], ['clk', 'CLK']], -24, 64),
    props: [],
  },
  // ---------------- Chips & modules
  {
    type: 'hc595', name: 'Shift register (74HC595)', category: 'Chips & modules', prefix: 'U', w: 100, h: 34,
    description: 'Turns 3 pins into 8 outputs. Send 8 bits one after another into DS with pulses on SH_CP (the clock), then pulse ST_CP (the latch) and all 8 appear on Q0–Q7 together. Chain more chips through Q7\' for 16, 24 or more outputs.',
    tip: 'Plug it across the middle gap of a breadboard. Tie MR to VCC and OE to GND. In code: digitalWrite(latch, LOW); shiftOut(data, clock, MSBFIRST, value); digitalWrite(latch, HIGH);. Give every LED its own resistor.',
    keywords: '74hc595 595 shift register more outputs pins expander serial parallel led chip ic dip',
    terminals: [
      // pins 1–8 along the bottom, left to right; pins 9–16 along the top, right to left (seen from above, notch left)
      ...row([['q1', 'Q1 (pin 1)'], ['q2', 'Q2 (pin 2)'], ['q3', 'Q3 (pin 3)'], ['q4', 'Q4 (pin 4)'], ['q5', 'Q5 (pin 5)'], ['q6', 'Q6 (pin 6)'], ['q7', 'Q7 (pin 7)'], ['gnd', 'GND (pin 8)']], -42, 12),
      ...row([['vcc', 'VCC (pin 16)'], ['q0', 'Q0 (pin 15)'], ['ds', 'DS, data in (pin 14)'], ['oe', 'OE, output enable, active LOW (pin 13)'], ['stcp', 'ST_CP, latch (pin 12)'], ['shcp', 'SH_CP, shift clock (pin 11)'], ['mr', 'MR, reset, active LOW (pin 10)'], ['q7s', 'Q7\', serial out (pin 9)']], -42, -12),
    ],
    props: [],
  },
  {
    type: 'levelshift', name: 'Logic level shifter (4 channels)', category: 'Chips & modules', prefix: 'LS', w: 80, h: 60,
    description: 'Lets a 3.3 V board talk safely with 5 V modules, in both directions. Connect LV to 3V3, HV to 5V and GND to GND; then each LV pin on the board side follows its HV pin on the module side, and the other way round.',
    tip: 'Each channel is a small MOSFET with a 10 kΩ pull-up on each side, so it suits I2C, buttons and other slow signals.',
    keywords: 'level shifter logic converter 3.3v 5v bidirectional bss138 translator voltage i2c',
    terminals: [
      ...row([['hv1', 'HV1 (5 V side, channel 1)'], ['hv2', 'HV2'], ['hv', 'HV (5 V in)'], ['gnd', 'GND'], ['hv3', 'HV3'], ['hv4', 'HV4']], -30, -30),
      ...row([['lv1', 'LV1 (3.3 V side, channel 1)'], ['lv2', 'LV2'], ['lv', 'LV (3.3 V in)'], ['gnd2', 'GND'], ['lv3', 'LV3'], ['lv4', 'LV4']], -30, 30),
    ],
    props: [],
  },
  {
    type: 'ds3231', name: 'Real-time clock (DS3231)', category: 'Chips & modules', prefix: 'RTC', w: 84, h: 58,
    description: 'A very accurate clock chip with a coin-cell battery, so it keeps the date and time even while the board is off. It talks I2C at address 0x68. Use the RTClib library: rtc.now() gives the year, month, day, hour, minute and second.',
    tip: 'In the simulator it starts at your computer\'s time. rtc.adjust(DateTime(F(__DATE__), F(__TIME__))) sets it to the moment you pressed Run. An MPU6050 also uses 0x68: move it to 0x69 if you need both.',
    keywords: 'rtc clock real time ds3231 ds1307 date time calendar alarm timer i2c zs-042 battery',
    terminals: row([['k32', '32K (32 kHz out, unused)'], ['sqw', 'SQW (alarm / square wave out)'], ['scl', 'SCL'], ['sda', 'SDA'], ['vcc', 'VCC'], ['gnd', 'GND']], -30, 38),
    props: [{ key: 'temp', label: 'Chip temperature', kind: 'slider', value: 23, min: -10, max: 50, step: 0.25, unit: '°C', live }],
  },
  // ---------------- Motion
  {
    type: 'stepper', name: 'Stepper motor (28BYJ-48 + ULN2003)', category: 'Motion & sound', prefix: 'STEP', w: 116, h: 84,
    description: 'A small geared motor that turns in exact steps, 2048 for one full turn, so it can point to any angle and stay there. The ULN2003 board switches its four coils from four pins; its LEDs show which coils are on. Use the Stepper library, or switch IN1–IN4 in turn yourself.',
    tip: 'Power the driver from 5V (about 240 mA). In code: Stepper motor(2048, IN1, IN3, IN2, IN4); — the two middle pins are swapped on purpose. It turns at most about 15 rpm.',
    keywords: 'stepper motor 28byj-48 uln2003 step angle position clock hand gauge pointer robot',
    terminals: [...row([['in1', 'IN1'], ['in2', 'IN2'], ['in3', 'IN3'], ['in4', 'IN4']], -42, 48), { id: 'gnd', label: '− (GND)', x: 18, y: 48 }, { id: 'vcc', label: '+ (5–12 V)', x: 30, y: 48 }],
    props: [],
  },
  {
    type: 'pump', name: 'Mini water pump (3–6 V)', category: 'Motion & sound', prefix: 'PUMP', w: 50, h: 62,
    description: 'A small pump for plant watering and fountains: put it in water and it pushes water out of its pipe when it gets 3 to 6 V. It needs about 180 mA, so switch it with a relay module or a transistor, never straight from a pin.',
    tip: 'Like any motor, put a diode across it when a transistor switches it.',
    keywords: 'pump water plant watering irrigation fountain submersible aquarium dc motor',
    terminals: [{ id: 'a', label: '+ (red wire)', x: -6, y: 42 }, { id: 'b', label: '− (black wire)', x: 6, y: 42 }],
    props: [],
  },
  // ---------------- Power
  {
    type: 'ams1117', name: '3.3 V regulator (AMS1117)', category: 'Power', prefix: 'U', w: 40, h: 54,
    description: 'Turns 4.5–12 V into a steady 3.3 V (up to about 0.8 A) for 3.3 V boards and sensors. Pins from left to right: GND, OUT, IN.',
    tip: 'It needs at least about 4.5 V in: it loses about 1.1 V.',
    keywords: 'regulator ams1117 3.3v 3v3 ldo power supply voltage',
    terminals: row([['gnd', 'GND'], ['out', 'OUT (3.3 V)'], ['in', 'IN']], -12, 38),
    props: [],
  },
  {
    type: 'buck', name: 'Step-down converter (LM2596)', category: 'Power', prefix: 'PSU', w: 96, h: 52,
    description: 'Turns a higher voltage (up to 35 V) into a lower one very efficiently, for example 12 V from a battery pack into 5 V for a board and servos. Set the output with the little screw.',
    tip: 'The input must be at least 1.5 V above the output. IN− and OUT− are joined inside.',
    keywords: 'buck converter step down lm2596 power supply regulator dc-dc 12v 5v battery',
    terminals: [
      { id: 'inp', label: 'IN+', x: -50, y: -12 },
      { id: 'inn', label: 'IN−', x: -50, y: 12 },
      { id: 'outp', label: 'OUT+', x: 50, y: -12 },
      { id: 'outn', label: 'OUT−', x: 50, y: 12 },
    ],
    props: [{ key: 'vout', label: 'Output voltage', kind: 'choice', value: 5, choices: [3.3, 5, 6, 9, 12].map((v) => ({ value: v, label: `${v} V` })) }],
  },
];
