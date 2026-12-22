// How a board looks to a running sketch: pin numbers, int size, ADC range and the built-in LED.
import type { Board } from '../engine';

export interface SimProfile {
  board: Board;
  /** AVR boards (Uno, Nano, Mega) have 16-bit int and 32-bit double. */
  avr: boolean;
  intBits: 16 | 32;
  adcMax: number;
  /** Named constants a sketch can use: A0, D4, PC13, LED_BUILTIN, ... */
  constants: Record<string, number>;
  /** Arduino pin number -> board pin id. */
  pinByNum: Map<number, string>;
  /** Board pin id -> Arduino pin number. */
  numByPin: Map<string, number>;
  /** Pins that read analog values. */
  adcPins: Set<string>;
  /** On-board LED: the pin number that drives it, and the 3D part that lights up. */
  builtin: { num: number; component: string; activeLow: boolean } | null;
}

/** Pin number of the on-board LED and the 3D part that shows it. Pico's GP25 is not on a header. */
const BUILTIN: Record<string, { code: string; component: string; activeLow?: boolean }> = {
  'arduino-uno-r3': { code: '13', component: 'led-l' },
  'arduino-nano': { code: '13', component: 'led-l' },
  'arduino-mega-2560': { code: '13', component: 'led-l' },
  'esp32-devkit-v1': { code: '2', component: 'led-blue' },
  'nodemcu-esp8266': { code: 'D4', component: 'led-d4', activeLow: true },
  'raspberry-pi-pico': { code: '25', component: 'led' },
  'raspberry-pi-pico-w': { code: '25', component: 'led' },
  'arduino-uno-r4-wifi': { code: '13', component: 'led-l' },
  'arduino-leonardo': { code: '13', component: 'led-l' },
  'wemos-d1-mini': { code: 'D4', component: 'led-d4', activeLow: true },
  'stm32-blue-pill': { code: 'PC13', component: 'led-pc13', activeLow: true },
  'esp32-s3-devkitc-1': { code: '48', component: 'rgb' },
  'stm32-nucleo-f401re': { code: 'D13', component: 'ld2' },
  'raspberry-pi-pico-2': { code: '25', component: 'led' },
};

const NODEMCU: Record<string, number> = { D0: 16, D1: 5, D2: 4, D3: 0, D4: 2, D5: 14, D6: 12, D7: 13, D8: 15, RX: 3, TX: 1, A0: 17 };

/** Arduino's number for a pin code. */
function numberFor(board: Board, code: string, analogBase: number): number | null {
  if (/^\d+$/.test(code)) return parseInt(code, 10);
  if (/ESP8266/.test(board.mcu) && code in NODEMCU) return NODEMCU[code];
  // Nucleo boards name their Arduino pins D0, D1 ... like the silkscreen
  const d = /^D(\d+)$/.exec(code);
  if (d) return parseInt(d[1], 10);
  const a = /^A(\d+)$/.exec(code);
  if (a) return analogBase + parseInt(a[1], 10);
  const st = /^P([A-H])(\d+)$/.exec(code);
  // STM32 port pins. Boards that also have D0, D1 ... count them from 200 so the two never clash.
  if (st) return (hasDPins(board) ? 200 : 0) + (st[1].charCodeAt(0) - 65) * 16 + parseInt(st[2], 10);
  return null;
}

const hasDPins = (board: Board) => !/ESP8266/.test(board.mcu) && board.pins.some((p) => /^D\d+$/.test(p.code ?? ''));

export function simProfile(board: Board): SimProfile {
  const avr = /^ATmega/i.test(board.mcu);
  const digital = board.pins.filter((p) => /^D\d+$/.test(p.id)).length;
  const analogBase = avr ? digital : 100;
  const constants: Record<string, number> = {};
  const pinByNum = new Map<number, string>();
  const numByPin = new Map<string, number>();
  const adcPins = new Set<string>();
  for (const p of board.pins) {
    if (!p.code) continue;
    const n = numberFor(board, p.code, analogBase);
    if (n === null) continue;
    pinByNum.set(n, p.id);
    numByPin.set(p.id, n);
    if (!/^\d+$/.test(p.code)) constants[p.code] = n;
    if (p.alias) constants[p.alias] = n;
    if (p.functions.includes('adc')) adcPins.add(p.id);
  }
  if (/ESP8266/.test(board.mcu)) Object.assign(constants, NODEMCU);
  const b = BUILTIN[board.id];
  let builtin: SimProfile['builtin'] = null;
  if (b) {
    const num = numberFor(board, b.code, analogBase)!;
    builtin = { num, component: b.component, activeLow: Boolean(b.activeLow) };
    constants.LED_BUILTIN = num;
  }
  const adcBits = /^ESP32/.test(board.mcu) ? 12 : 10;
  return { board, avr, intBits: avr ? 16 : 32, adcMax: 2 ** adcBits - 1, constants, pinByNum, numByPin, adcPins, builtin };
}

/** What each board's Arduino software defines, for #ifdef and #if. The first name is the board's own. */
const DEFINES: Record<string, string[]> = {
  'arduino-uno-r3': ['ARDUINO_AVR_UNO', 'ARDUINO_ARCH_AVR', '__AVR__', '__AVR_ATmega328P__'],
  'arduino-nano': ['ARDUINO_AVR_NANO', 'ARDUINO_ARCH_AVR', '__AVR__', '__AVR_ATmega328P__'],
  'arduino-mega-2560': ['ARDUINO_AVR_MEGA2560', 'ARDUINO_ARCH_AVR', '__AVR__', '__AVR_ATmega2560__'],
  'arduino-leonardo': ['ARDUINO_AVR_LEONARDO', 'ARDUINO_ARCH_AVR', '__AVR__', '__AVR_ATmega32U4__', 'USBCON'],
  'arduino-uno-r4-wifi': ['ARDUINO_UNOR4_WIFI', 'ARDUINO_UNOWIFIR4', 'ARDUINO_ARCH_RENESAS', 'ARDUINO_ARCH_RENESAS_UNO'],
  'esp32-devkit-v1': ['ARDUINO_ESP32_DEV', 'ESP32', 'ARDUINO_ARCH_ESP32', 'ESP_PLATFORM', 'CONFIG_IDF_TARGET_ESP32'],
  'esp32-s3-devkitc-1': ['ARDUINO_ESP32S3_DEV', 'ESP32', 'ARDUINO_ARCH_ESP32', 'ESP_PLATFORM', 'CONFIG_IDF_TARGET_ESP32S3'],
  'xiao-esp32c3': ['ARDUINO_XIAO_ESP32C3', 'ESP32', 'ARDUINO_ARCH_ESP32', 'ESP_PLATFORM', 'CONFIG_IDF_TARGET_ESP32C3'],
  'nodemcu-esp8266': ['ARDUINO_ESP8266_NODEMCU_ESP12E', 'ESP8266', 'ARDUINO_ARCH_ESP8266'],
  'wemos-d1-mini': ['ARDUINO_ESP8266_WEMOS_D1MINI', 'ESP8266', 'ARDUINO_ARCH_ESP8266'],
  'raspberry-pi-pico': ['ARDUINO_RASPBERRY_PI_PICO', 'ARDUINO_ARCH_RP2040', 'PICO_RP2040'],
  'raspberry-pi-pico-w': ['ARDUINO_RASPBERRY_PI_PICO_W', 'ARDUINO_ARCH_RP2040', 'PICO_RP2040'],
  'raspberry-pi-pico-2': ['ARDUINO_RASPBERRY_PI_PICO_2', 'ARDUINO_ARCH_RP2040', 'PICO_RP2350'],
  'stm32-blue-pill': ['ARDUINO_BLUEPILL_F103C8', 'ARDUINO_ARCH_STM32', 'STM32F1xx', 'STM32F103xB'],
  'stm32-nucleo-f401re': ['ARDUINO_NUCLEO_F401RE', 'ARDUINO_ARCH_STM32', 'STM32F4xx', 'STM32F401xE'],
};

/** Names a sketch finds already defined on this board, with their value. */
export function boardDefines(p: SimProfile): Record<string, string> {
  const out: Record<string, string> = {
    ARDUINO: '10607',
    F_CPU: `${p.board.specs.clockMHz}000000L`,
    // the Uno, Nano, Mega and Leonardo are compiled as C++11, the others as C++17
    __cplusplus: p.avr ? '201103L' : '201703L',
    __FlashStringHelper: 'char',
    PGM_P: 'const char *',
    ICACHE_FLASH_ATTR: '',
    RTC_DATA_ATTR: '',
  };
  for (const name of DEFINES[p.board.id] ?? []) out[name] = '1';
  return out;
}
