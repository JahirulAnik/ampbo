// Everything a sketch can use without making it: libraries, constants and functions.
import { EDGES } from './interrupts';
import { BOOL, BYTE, CHAR, FLOAT, INT, type CT } from './types';

export const SUPPORTED_INCLUDES = new Set([
  'Arduino.h', 'Servo.h', 'ESP32Servo.h', 'Wire.h', 'DHT.h', 'DHT_U.h', 'Adafruit_Sensor.h', 'Adafruit_BME280.h', 'Adafruit_SSD1306.h', 'Adafruit_GFX.h', 'LiquidCrystal_I2C.h', 'Adafruit_NeoPixel.h', 'SPI.h',
  'Keypad.h', 'Stepper.h', 'TM1637Display.h', 'LedControl.h', 'RTClib.h', 'HX711.h', 'OneWire.h', 'DallasTemperature.h', 'Adafruit_MPU6050.h', 'MPU6050_light.h', 'EEPROM.h',
  'math.h', 'stdint.h', 'stdlib.h', 'stddef.h', 'stdbool.h', 'inttypes.h', 'limits.h', 'string.h', 'stdio.h', 'ctype.h', 'avr/pgmspace.h', 'avr/interrupt.h', 'pgmspace.h', 'avr/dtostrf.h', 'WString.h', 'cmath', 'cstdint', 'cstdlib', 'cstdio', 'cstring',
]);
export const LIBRARY_NAMES = 'Servo, Wire (I2C), DHT, Adafruit BME280, Adafruit SSD1306, LiquidCrystal_I2C, Adafruit NeoPixel, Keypad, Stepper, TM1637Display, LedControl, RTClib (DS3231), HX711, OneWire + DallasTemperature, Adafruit MPU6050, MPU6050_light and EEPROM';

export const OBJ_CLASSES = new Set([
  'Servo', 'DHT', 'Adafruit_BME280', 'Adafruit_SSD1306', 'LiquidCrystal_I2C', 'Adafruit_NeoPixel',
  'Keypad', 'Stepper', 'TM1637Display', 'LedControl', 'RTC_DS3231', 'DateTime', 'HX711', 'OneWire', 'DallasTemperature', 'Adafruit_MPU6050', 'sensors_event_t', 'sensors_vec_t', 'MPU6050',
]);

/** Library calls that take time on a real board (a stepper moving, a sensor measuring): they let the clock run. */
export const BLOCKING: Record<string, string[]> = {
  Stepper: ['step'],
  Keypad: ['waitForKey'],
  DallasTemperature: ['requestTemperatures', 'requestTemperaturesByIndex'],
  HX711: ['read', 'read_average', 'get_value', 'get_units', 'tare', 'wait_ready'],
  MPU6050: ['calcOffsets', 'calcGyroOffsets', 'calcAccOffsets'],
};

/** Fields of library structs (sensors_event_t from Adafruit_MPU6050). */
export const FIELDS: Record<string, Record<string, CT>> = {
  sensors_event_t: { acceleration: { k: 'obj', cls: 'sensors_vec_t' }, gyro: { k: 'obj', cls: 'sensors_vec_t' }, temperature: FLOAT },
  sensors_vec_t: { x: FLOAT, y: FLOAT, z: FLOAT },
};

/** What library methods give back, where it differs from the shared list below. */
const RETURNS: Record<string, Record<string, CT>> = {
  Keypad: { getKey: CHAR, waitForKey: CHAR, isPressed: BOOL, getState: INT(16), keyStateChanged: BOOL, numKeys: BYTE },
  Stepper: { version: INT(16) },
  TM1637Display: { encodeDigit: BYTE },
  LedControl: { getDeviceCount: INT(16) },
  RTC_DS3231: { begin: BOOL, now: { k: 'obj', cls: 'DateTime' }, lostPower: BOOL, getTemperature: FLOAT },
  DateTime: { year: INT(16, false), month: BYTE, day: BYTE, hour: BYTE, minute: BYTE, second: BYTE, dayOfTheWeek: BYTE, unixtime: INT(32, false), secondstime: INT(32, false), twelveHour: BYTE, isPM: BYTE },
  HX711: { read: INT(32), read_average: INT(32), get_value: FLOAT, get_units: FLOAT, is_ready: BOOL, get_scale: FLOAT, get_offset: INT(32), get_gain: BYTE },
  DallasTemperature: { getTempCByIndex: FLOAT, getTempFByIndex: FLOAT, getDeviceCount: BYTE, isConversionComplete: BOOL, getResolution: BYTE },
  Adafruit_MPU6050: { begin: BOOL, getEvent: BOOL, getAccelerometerRange: BYTE, getGyroRange: BYTE },
  MPU6050: { begin: BYTE, getAngleX: FLOAT, getAngleY: FLOAT, getAngleZ: FLOAT, getAccX: FLOAT, getAccY: FLOAT, getAccZ: FLOAT, getGyroX: FLOAT, getGyroY: FLOAT, getGyroZ: FLOAT, getTemp: FLOAT, getAccAngleX: FLOAT, getAccAngleY: FLOAT },
};
const SHARED: Record<string, CT> = {
  read: INT(16), attached: BOOL, attach: BYTE, begin: BOOL, readTemperature: FLOAT, readHumidity: FLOAT, readPressure: FLOAT, readAltitude: FLOAT, computeHeatIndex: FLOAT, width: INT(16), height: INT(16),
  Color: INT(32, false), ColorHSV: INT(32, false), getPixelColor: INT(32, false), numPixels: INT(16, false),
};
const own = (table: object, name: string) => Object.prototype.hasOwnProperty.call(table, name);
/** What a library method gives back; nothing (void) for the rest. */
export function methodReturns(cls: string, method: string): CT {
  if (cls === 'DHT' && method === 'begin') return { k: 'void' };
  if (own(RETURNS, cls) && own(RETURNS[cls], method)) return RETURNS[cls][method];
  return own(SHARED, method) ? SHARED[method] : { k: 'void' };
}

const small = (values: Record<string, number>): Record<string, [number, CT]> => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, [v, INT(16)]]));

/** Constants every board has. The names of its pins come from the board. */
export const CONSTS: Record<string, [number, CT]> = {
  ...small({
    HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2, INPUT_PULLDOWN: 3,
    DEC: 10, HEX: 16, BIN: 2, OCT: 8, MSBFIRST: 1, LSBFIRST: 0,
    CHANGE: EDGES.CHANGE, FALLING: EDGES.FALLING, RISING: EDGES.RISING, NOT_AN_INTERRUPT: -1,
    DHT11: 11, DHT22: 22, SSD1306_SWITCHCAPVCC: 2, SSD1306_WHITE: 1, SSD1306_BLACK: 0, SSD1306_INVERSE: 2, WHITE: 1, BLACK: 0,
    NEO_GRB: 82, NEO_RGB: 6, NEO_GRBW: 210, NEO_KHZ800: 0, NEO_KHZ400: 256,
    SEG_A: 1, SEG_B: 2, SEG_C: 4, SEG_D: 8, SEG_E: 16, SEG_F: 32, SEG_G: 64, SEG_DP: 128,
    MPU6050_RANGE_2_G: 0, MPU6050_RANGE_4_G: 1, MPU6050_RANGE_8_G: 2, MPU6050_RANGE_16_G: 3, MPU6050_RANGE_250_DEG: 0, MPU6050_RANGE_500_DEG: 1, MPU6050_RANGE_1000_DEG: 2, MPU6050_RANGE_2000_DEG: 3,
    MPU6050_BAND_260_HZ: 0, MPU6050_BAND_184_HZ: 1, MPU6050_BAND_94_HZ: 2, MPU6050_BAND_44_HZ: 3, MPU6050_BAND_21_HZ: 4, MPU6050_BAND_10_HZ: 5, MPU6050_BAND_5_HZ: 6,
    DEVICE_DISCONNECTED_C: -127, RELEASED: 3, PRESSED: 1, HOLD: 2, IDLE: 0,
    CHAR_BIT: 8, SCHAR_MAX: 127, SCHAR_MIN: -128, INT8_MAX: 127, INT8_MIN: -128, INT16_MAX: 32767, INT16_MIN: -32768, SHRT_MAX: 32767, SHRT_MIN: -32768,
  }),
  UCHAR_MAX: [255, INT(16)],
  UINT8_MAX: [255, INT(16)],
  UINT16_MAX: [65535, INT(16, false)],
  USHRT_MAX: [65535, INT(16, false)],
  INT32_MAX: [2147483647, INT(32)],
  INT32_MIN: [-2147483648, INT(32)],
  LONG_MAX: [2147483647, INT(32)],
  LONG_MIN: [-2147483648, INT(32)],
  UINT32_MAX: [4294967295, INT(32, false)],
  ULONG_MAX: [4294967295, INT(32, false)],
  NO_KEY: [0, CHAR],
  PI: [Math.PI, FLOAT],
  HALF_PI: [Math.PI / 2, FLOAT],
  TWO_PI: [Math.PI * 2, FLOAT],
  DEG_TO_RAD: [Math.PI / 180, FLOAT],
  RAD_TO_DEG: [180 / Math.PI, FLOAT],
  M_PI: [Math.PI, FLOAT],
  EULER: [Math.E, FLOAT],
};

/** Constants that depend on the size of int: [value with 16 bits, value with 32 bits, unsigned] */
export const INT_LIMITS: Record<string, [number, number, boolean]> = {
  INT_MAX: [32767, 2147483647, false],
  INT_MIN: [-32768, -2147483648, false],
  UINT_MAX: [65535, 4294967295, true],
};

/**
 * The C text functions: what they take and what they give back.
 * n a number, p text to read, b a char array to write to (B: or nothing), e where a pointer to the rest goes.
 * i int, l long, L unsigned long, z a size, f a decimal number, b a char pointer.
 */
export const C_TEXT: Record<string, [args: string, gives: string]> = {
  strlen: ['p', 'z'], strnlen: ['pn', 'z'], strcmp: ['pp', 'i'], strncmp: ['ppn', 'i'], strcasecmp: ['pp', 'i'], strncasecmp: ['ppn', 'i'],
  strcpy: ['bp', 'b'], strncpy: ['bpn', 'b'], strlcpy: ['bpn', 'z'], strcat: ['bp', 'b'], strncat: ['bpn', 'b'], strlcat: ['bpn', 'z'],
  strchr: ['pn', 'b'], strrchr: ['pn', 'b'], strstr: ['pp', 'b'], strtok: ['Bp', 'b'],
  atoi: ['p', 'i'], atol: ['p', 'l'], atof: ['p', 'f'], strtol: ['pen', 'l'], strtoul: ['pen', 'L'], strtod: ['pe', 'f'],
  itoa: ['nbn', 'b'], utoa: ['nbn', 'b'], ltoa: ['nbn', 'b'], ultoa: ['nbn', 'b'], dtostrf: ['nnnb', 'b'],
  toupper: ['n', 'i'], tolower: ['n', 'i'],
};

/** isDigit(c) and friends, also with their C names: the kind of character each one looks for. */
export const CHAR_TESTS: Record<string, string> = {
  isDigit: 'digit', isdigit: 'digit', isAlpha: 'alpha', isalpha: 'alpha', isAlphaNumeric: 'alnum', isalnum: 'alnum', isSpace: 'space', isspace: 'space', isWhitespace: 'blank', isUpperCase: 'upper', isupper: 'upper',
  isLowerCase: 'lower', islower: 'lower', isPunct: 'punct', ispunct: 'punct', isHexadecimalDigit: 'xdigit', isxdigit: 'xdigit', isControl: 'cntrl', iscntrl: 'cntrl', isGraph: 'graph', isgraph: 'graph', isPrintable: 'print', isprint: 'print', isAscii: 'ascii',
};

/** Functions and macros of the Arduino software. A sketch cannot use these names for its own functions. */
export const BUILTIN_NAMES = new Set([
  'pinMode', 'digitalWrite', 'digitalRead', 'analogRead', 'analogWrite', 'delay', 'delayMicroseconds', 'millis', 'micros', 'map', 'constrain', 'min', 'max', 'abs', 'sq', 'sqrt', 'pow',
  'sin', 'cos', 'tan', 'random', 'randomSeed', 'tone', 'noTone', 'isnan', 'round', 'floor', 'ceil', 'String', 'bitRead', 'Serial', 'F', 'makeKeymap', 'shiftOut',
  'bitSet', 'bitClear', 'bitWrite', 'bitToggle', 'bit', 'lowByte', 'highByte', 'attachInterrupt', 'detachInterrupt', 'digitalPinToInterrupt', 'interrupts', 'noInterrupts', 'pulseIn', 'radians', 'degrees', 'sprintf', 'snprintf',
]);

/** Other names worth suggesting for a misspelled one. */
export const OTHER_NAMES = [...Object.keys(C_TEXT), ...Object.keys(CHAR_TESTS), ...Object.keys(CONSTS), 'setup', 'loop', 'EEPROM', 'Wire', 'memset', 'memcpy', 'sizeof', 'true', 'false', 'while', 'return', 'switch', 'String', 'boolean', 'const', 'unsigned'];

/** Methods of String that look at the text: [most values, what they give back] */
export const STRING_READS: Record<string, [min: number, max: number, gives: string]> = {
  length: [0, 0, 'z'], isEmpty: [0, 0, 'o'], toInt: [0, 0, 'l'], toFloat: [0, 0, 'f'], toDouble: [0, 0, 'f'], indexOf: [1, 2, 'i'], lastIndexOf: [1, 2, 'i'], substring: [1, 2, 's'], charAt: [1, 1, 'c'],
  equals: [1, 1, 'o'], equalsIgnoreCase: [1, 1, 'o'], compareTo: [1, 1, 'i'], startsWith: [1, 2, 'o'], endsWith: [1, 1, 'o'],
};
/** Methods of String that change the text itself and give nothing back: [fewest, most values] */
export const STRING_CHANGES: Record<string, [min: number, max: number]> = { toUpperCase: [0, 0], toLowerCase: [0, 0], trim: [0, 0], replace: [2, 2], remove: [1, 2], setCharAt: [2, 2], clear: [0, 0] };
/** Methods that take text or one character, by the place of that value. */
export const STRING_TEXT_ARGS: Record<string, number> = { indexOf: 1, lastIndexOf: 1, equals: 1, equalsIgnoreCase: 1, compareTo: 1, startsWith: 1, endsWith: 1, replace: 2 };

/** Registers of the AVR chips that tutorials use, for a helpful message. */
export const REGISTER = /^(?:PORT|DDR|PIN)[A-L]$|^(?:TCCR|OCR|ICR|TIMSK|TIFR|TCNT)\d[A-C]?$|^(?:ADMUX|ADCSRA|ADCSRB|ADCL|ADCH|ADC|SREG|EIMSK|EICRA|EICRB|PCICR|PCMSK[0-2]|MCUSR|WDTCSR|SMCR|SPDR|SPCR|SPSR|UDR0|UCSR0[A-C]|UBRR0[HL]?)$/;

/** Well-known names the simulator does not have, with what to use instead. */
const NOT_HERE: [name: RegExp, instead: string][] = [
  [/^(?:malloc|calloc|realloc|free)$/, 'Use a normal array: on small boards that is safer too.'],
  [/^(?:sscanf|scanf)$/, 'Use strtok() and atoi() to take a text apart.'],
  [/^(?:exit|abort)$/, 'To stop for good, write while (true) { }'],
  [/^ledc[A-Z]\w*$/, 'Use analogWrite(pin, value) with a value from 0 to 255.'],
  [/^(?:[xv]Task[A-Z]\w*|[xv]Queue[A-Z]\w*|[xv]Semaphore[A-Z]\w*|TaskHandle_t|QueueHandle_t|SemaphoreHandle_t)$/, 'Use millis() in loop() to do several things at the same time.'],
  [/^(?:hw_timer_t|timer(?:Begin|Alarm|AlarmWrite|AlarmEnable|AttachInterrupt))$/, 'Use millis() to do something every few milliseconds.'],
  [/^(?:portMUX_TYPE|port(?:ENTER|EXIT)_CRITICAL(?:_ISR)?)$/, 'Use noInterrupts() and interrupts().'],
  [/^LiquidCrystal$/, 'Use LiquidCrystal_I2C and an LCD with four wires.'],
  [/^(?:WiFi\w*|ESP8266\w+|HTTPClient|WebServer|BluetoothSerial|BLE(?:Device|Server|Client|Scan|Advertising)|SoftwareSerial|SD|SPIFFS|LittleFS|MFRC522|IRrecv|IRsend|IrReceiver|IrSender)$/, ''],
  [/^(?:shiftIn|SPI|touchRead|hallRead|dacWrite|analogReadMilliVolts|esp_\w+)$/, ''],
];
/** The message for a well-known name the simulator does not have, or nothing. */
export function notHere(name: string, say = name): string | undefined {
  const hit = NOT_HERE.find(([names]) => names.test(name));
  return hit && `${say} is not supported in the simulator yet.${hit[1] && ` ${hit[1]}`}`;
}
