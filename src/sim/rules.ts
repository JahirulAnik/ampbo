import { LIBRARY_NAMES } from './builtins';

/** What a sketch may use in the simulator, for the AI assistants that write one. */
export const CODE_RULES = `The simulator runs these libraries: ${LIBRARY_NAMES}. The sketch can use normal Arduino C++: struct, enum, simple classes, references, char arrays with sprintf(), String, attachInterrupt() and EEPROM. It cannot use WiFi, Bluetooth, other libraries, templates, inheritance, lambdas, new, or chip registers like PORTB.`;
