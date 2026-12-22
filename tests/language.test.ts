// The C++ of Arduino sketches: what each feature prints on a real board.
import { describe, expect, it, vi } from 'vitest';
import { StudioEngine } from '../src/circuit/engine';
import { defaultProps } from '../src/circuit/library';
import { newProject } from '../src/circuit/project';
import { compileSketch } from '../src/sim/compile';
import { simProfile } from '../src/sim/profile';
import { BLUEPILL, ESP32, loadBoard, MEGA, NODEMCU, PICO, UNO } from './helpers';

// on a busy computer a long test can need more than the usual 5 seconds
vi.setConfig({ testTimeout: 20_000 });

const sketch = (setup: string, globals = '', loop = '') => `${globals}\nvoid setup() { Serial.begin(9600);\n${setup}\n}\nvoid loop() { ${loop} }`;

interface Ran {
  /** What the sketch printed, without the last new line; or "line 3: message" when it did not compile or stopped. */
  out: string;
  notes: string[];
  eng: StudioEngine;
}
function start(code: string, board = UNO, ms = 200): Ran {
  const eng = new StudioEngine(newProject(board), loadBoard(board));
  const err = eng.start(code);
  if (err) return { out: `line ${err.line}: ${err.message}`, notes: [], eng };
  for (let t = 0; t < ms && eng.running; t += 20) eng.step(20);
  const { error, rt } = eng.sim!;
  return { out: error ? `line ${error.line}: ${error.message}` : rt.serialOut.replace(/\n$/, ''), notes: rt.notes.map((n) => n.message), eng };
}
/** What setup() prints. */
const prints = (setup: string, globals = '', board = UNO) => start(sketch(setup, globals), board).out;
/** Prints every value, separated by spaces. */
const show = (...values: string[]) => values.map((v) => `Serial.print(${v}); Serial.print(' ');`).join(' ');
const values = (setup: string, list: string[], globals = '', board = UNO) => prints(`${setup}\n${show(...list)}`, globals, board).trim();

describe('#define and #if', () => {
  it('names inside names, and values that are calculations', () => {
    expect(values('', ['C', 'B * 2'], '#define A 2\n#define B (A + 3)\n#define C B * A')).toBe('10 10');
  });

  it('with parameters: brackets stay together, and new lines with a backslash', () => {
    const macros = '#define SQUARE(x) ((x) * (x))\n#define MAX3(a, b, c) max(a, \\\n  max(b, c))\n#define BAD(x) x * 2';
    expect(values('', ['SQUARE(3 + 1)', 'MAX3(4, SQUARE(3), min(8, 9))', 'BAD(1 + 2)'], macros)).toBe('16 9 5');
  });

  it('# and ## join texts and names', () => {
    expect(prints('int led1 = 5; NAME(led, 1)++; SHOW(led1);', '#define SHOW(x) Serial.print(#x "="); Serial.print(x)\n#define NAME(a, b) a ## b')).toBe('led1=6');
  });

  it('macros of several statements, also with do { } while (0)', () => {
    expect(prints('int a = 1, b = 2; if (a < b) SWAP(a, b); else a = 9; Serial.print(a); Serial.print(b);', '#define SWAP(x, y) do { int t = x; x = y; y = t; } while (0)')).toBe('21');
  });

  it('#ifdef, #ifndef, #else and #undef', () => {
    const code = '#define DEBUG\n#ifdef DEBUG\n#define LOG(x) Serial.print(x)\n#else\n#define LOG(x)\n#endif\n#ifndef PIN\n#define PIN 7\n#endif\n#undef DEBUG\n#ifdef DEBUG\n this is not read\n#endif';
    expect(prints('LOG("a"); LOG(PIN);', code)).toBe('a7');
    expect(prints('LOG("a"); Serial.print("b");', code.replace('#define DEBUG', ''))).toBe('b');
  });

  it('#if with defined(), &&, ||, ! and comparisons; names that do not exist are 0', () => {
    const cond = (c: string) => prints('Serial.print(R);', `#define V 3\n#define ON 1\n#if ${c}\n#define R 1\n#else\n#define R 0\n#endif`);
    expect(['V == 3', 'V >= 4 || defined(ON)', 'defined ON && !defined(OFF)', 'NOTHING', '(V + 1) * 2 == 8', 'V > 2 && V < 3', '!V'].map(cond)).toEqual(['1', '1', '1', '0', '1', '0', '0']);
  });

  it('#elif takes the first one that is true, and blocks can be inside each other', () => {
    const code = (mode: number) => `#define MODE ${mode}\n#if MODE == 1\n#define T "one"\n#elif MODE == 2\n#ifdef X\n#define T "x"\n#else\n#define T "two"\n#endif\n#else\n#define T "other"\n#endif`;
    expect([1, 2, 3].map((m) => prints('Serial.print(T);', code(m)))).toEqual(['one', 'two', 'other']);
  });

  it('knows the board', () => {
    const code = `#if defined(ESP32)\n#define B "esp32"\n#elif defined(ESP8266)\n#define B "esp8266"\n#elif defined(__AVR_ATmega328P__)\n#define B "328"\n#elif defined(__AVR_ATmega2560__)\n#define B "2560"\n#elif defined(ARDUINO_ARCH_RP2040)\n#define B "rp2040"\n#elif defined(ARDUINO_ARCH_STM32)\n#define B "stm32"\n#endif\n#if ARDUINO >= 100\n#define A 1\n#endif`;
    expect([UNO, MEGA, ESP32, NODEMCU, PICO, BLUEPILL].map((b) => prints('Serial.print(B); Serial.print(A);', code, b))).toEqual(['3281', '25601', 'esp321', 'esp82661', 'rp20401', 'stm321']);
  });

  it('explains what is wrong', () => {
    expect(prints('digitalWrite(LED, HIGH);', '#define LED 13;')).toMatch(/^line 3: .*Remove the ";" at the end of #define LED/);
    expect(prints('int x = LED;', '#define LED = 13')).toMatch(/Write #define LED without "="/);
    expect(prints('', '#ifdef X\nint a;')).toMatch(/^line 1: This #ifdef is never closed: an #endif is missing/);
    expect(prints('', 'int a;\n#endif')).toMatch(/^line 2: .*#endif/);
    expect(prints('', '#ifdef ESP32\n#else\n#error "Use an ESP32"\n#endif')).toMatch(/^line 3: #error: Use an ESP32/);
    expect(prints('SQ(1, 2);', '#define SQ(x) x')).toMatch(/SQ/);
    expect(prints('', '#include "config.h"')).toMatch(/"config\.h".*copy its text/);
    // text in a part that is left out does not matter
    expect(prints("Serial.print(1);", "#if 0\nWhat's this? \"\n#endif")).toBe('1');
  });
});

describe('enum', () => {
  it('counts on from the last value', () => {
    expect(values('', ['A', 'B', 'C', 'D', 'E'], 'enum { A, B, C = 10, D, E = A - 1 };')).toBe('0 1 10 11 -1');
  });

  it('is a type for variables, parameters, switch and arrays', () => {
    const g = 'enum Color { RED, GREEN, BLUE, COLORS };\nconst char *names[COLORS] = {"red", "green", "blue"};\nColor next(Color c) { return (Color)((c + 1) % COLORS); }';
    expect(prints('Color c = BLUE; c = next(c); Serial.print(names[c]); switch (next(c)) { case RED: Serial.print("?"); break; case GREEN: Serial.print("!"); break; default: break; }', g)).toBe('red!');
  });

  it('enum class needs its name, and does not mix with numbers', () => {
    const g = 'enum class State : uint8_t { Idle, Run = 5 };\nState s = State::Run;';
    expect(prints('if (s == State::Run) Serial.print((int)s); s = static_cast<State>(0); Serial.print(s == State::Idle); Serial.print(sizeof(State));', g)).toBe('511');
    expect(prints('s = Run;', g)).toMatch(/"Run" is not declared/);
    expect(prints('s = 5;', g)).toMatch(/State::Idle/);
    expect(prints('Serial.print(s);', g)).toMatch(/\(int\)s/);
  });

  it('typedef and using', () => {
    expect(values('Mode m = ON; Number n = 70000; Bytes b = 255; b++;', ['m', 'n', 'b'], 'typedef enum { OFF, ON } Mode;\ntypedef unsigned long Number;\nusing Bytes = uint8_t;')).toBe('1 70000 0');
  });

  it('explains what is wrong', () => {
    expect(prints('Color c = RED; c++;', 'enum Color { RED, GREEN };')).toMatch(/\(Color\)\(c \+ 1\)/);
    expect(prints('Color c = GREN;', 'enum Color { RED, GREEN };')).toMatch(/"GREN" is not declared.*Did you mean "GREEN"/);
    expect(prints('', 'enum Color { RED, GREEN }\nint x;')).toMatch(/^line 1: A ";" is missing after the }/);
  });
});

describe('struct', () => {
  const LED = 'struct Led { byte pin; int level; bool on; };\n';

  it('keeps its parts together and is copied as a whole', () => {
    expect(values('Led a = {13, 5}; Led b = a; b.level += 2; a.on = true; Led c; c = b; c.pin--;', ['a.pin', 'a.level', 'a.on', 'b.level', 'b.on', 'c.pin', 'c.level'], LED)).toBe('13 5 1 7 0 12 7');
  });

  it('arrays of structs, structs in structs and arrays in structs', () => {
    const g = 'struct Point { int x, y; };\nstruct Shape { Point at; int size[3]; const char *name; };\nShape shapes[2] = { { {1, 2}, {3, 4, 5}, "box" }, { {6, 7}, {8}, "dot" } };';
    expect(values('shapes[1].at.x += shapes[0].size[2]; Shape s = shapes[1]; s.size[1] = 9;', ['shapes[1].at.x', 's.name', 's.size[1]', 'shapes[1].size[1]', 'sizeof(shapes) / sizeof(shapes[0])'], g)).toBe('11 dot 9 0 2');
  });

  it('a parameter is a copy, Led & is the variable itself, Led * points at it', () => {
    const g = `${LED}void copy(Led l) { l.level = 100; }\nvoid change(Led &l) { l.level++; }\nvoid point(Led *l) { l->level += 10; (*l).pin = 3; }\nint read(const Led &l) { return l.level; }\nLed make(byte pin) { Led l = {pin, 1, true}; return l; }`;
    expect(values('Led a = make(8); copy(a); change(a); point(&a);', ['a.level', 'a.pin', 'read(a)', 'make(4).pin'], g)).toBe('12 3 12 4');
  });

  it('start values in the struct, and values left out are 0', () => {
    const g = 'struct S { int n = 7; float f = 1.5; int t[2] = {1, 2}; };\nstruct T { int a, b; };\nT t = {3};';
    expect(values('S a; static S d; T u = {};', ['a.n', 'a.f', 'a.t[1]', 'd.n', 't.a', 't.b', 'u.a'], g)).toBe('7 1.50 2 7 3 0 0');
    // the ESP32 software knows a newer C++ than the one for the Uno
    expect(values('S b = {4};', ['b.n', 'b.t[1]'], g, ESP32)).toBe('4 2');
    expect(prints('S b = {4};', g)).toMatch(/S has starting values inside the struct, so on the Arduino Uno R3 it cannot be filled with { }/);
  });

  it('typedef struct, and a variable made together with it', () => {
    expect(values('Pair p = {1, 2}; one.b = 5;', ['p.a + p.b', 'one.b', 'two[1].a'], 'typedef struct { int a; int b; } Pair;\nstruct Thing { int a, b; } one, two[2] = {{1, 2}, {3, 4}};')).toBe('3 5 3');
  });

  it('takes the room it takes on the board', () => {
    const g = 'struct S { byte a; int b; long c; char d[3]; };';
    expect(values('', ['sizeof(S)', 'sizeof(int)', 'sizeof(double)', 'sizeof(char *)'], g)).toBe('10 2 4 2');
    expect(values('', ['sizeof(S)', 'sizeof(int)', 'sizeof(double)', 'sizeof(char *)'], g, ESP32)).toBe('16 4 8 4');
  });

  it('a list where each one points to the next', () => {
    const g = 'struct Node { int v; Node *next; };\nNode c = {3, nullptr}, b = {2, &c}, a = {1, &b};';
    expect(prints('b.next->v = 30; for (Node *n = &a; n; n = n->next) { Serial.print(n->v); Serial.print(n->next ? "," : "."); }', g)).toBe('1,2,30.');
  });

  it('explains what is wrong', () => {
    expect(prints('Led a; a.pim = 1;', LED)).toMatch(/Led has no part "pim"\. Did you mean "pin"\?/);
    expect(prints('Led a; Led *p = &a; p.pin = 1;', LED)).toMatch(/p->pin/);
    expect(prints('Led a; a->pin = 1;', LED)).toMatch(/a\.pin/);
    expect(prints('Led a; Serial.print(a);', LED)).toMatch(/a\.pin/);
    expect(prints('Led a, b; if (a == b) return;', LED)).toMatch(/a\.pin == b\.pin/);
    expect(prints('Led a = {1, 2, true, 4};', LED)).toMatch(/Too many values: Led has 3 parts/);
    expect(prints('Led l[2]; int i = 2; l[i].pin = 1;', LED)).toMatch(/^line 4: Array index 2 is out of range/);
    expect(prints('Led *p = nullptr; p->pin = 1;', LED)).toMatch(/points to nothing/);
    expect(prints('', 'struct Led { int a; }\nint x;')).toMatch(/^line 1: A ";" is missing after the }/);
    expect(prints('', 'struct A { A a; };')).toMatch(/A \*next/);
    expect(prints('led x;', LED)).toMatch(/does not know the type "led"\. Did you mean "Led"\?/);
  });
});

describe('class', () => {
  const COUNTER = 'class Counter {\n  int n = 0;\npublic:\n  Counter(int start = 0) : n(start) {}\n  void add(int by = 1) { n += by; }\n  int get() const { return n; }\n};\n';

  it('constructor, functions and default values', () => {
    expect(values('Counter a, b(5); a.add(); a.add(10); b.add(b.get());', ['a.get()', 'b.get()', 'Counter(3).get()'], COUNTER)).toBe('11 10 3');
  });

  it('functions written below the class, this->, static parts and arrays of objects', () => {
    const g = 'class Led {\n  byte pin;\n  static int made;\npublic:\n  static const int MAX = 4;\n  Led(byte pin);\n  Led &next();\n  byte number() { return this->pin; }\n  static int count();\n};\nint Led::made = 0;\nLed::Led(byte pin) { this->pin = pin; made++; }\nint Led::count() { return made; }\nLed &Led::next() { pin++; return *this; }\nLed leds[] = { Led(4), Led(5), 6 };';
    expect(values('', ['leds[2].number()', 'Led::count()', 'Led::MAX', 'leds[0].next().next().number()', 'leds[0].number()'], g)).toBe('6 3 4 6 6');
  });

  it('setup() can change the parts of a global object, and loop() sees it', () => {
    expect(start(`${COUNTER}Counter c(1);\nvoid setup() { Serial.begin(9600); c.add(2); }\nvoid loop() { c.add(); Serial.print(c.get()); while (true) delay(10); }`).out).toBe('4');
  });

  it('private parts stay private', () => {
    expect(prints('Counter c; c.n = 5;', COUNTER)).toMatch(/"n" is private/);
    expect(prints('Counter c; c.ad();', COUNTER)).toMatch(/Counter has no function ad\(\)/);
    expect(prints('Counter c; c.get;', COUNTER)).toMatch(/needs brackets/);
  });

  it('explains what is wrong', () => {
    expect(prints('', 'class A { public: A(int x) {} };\nA a;')).toMatch(/A needs its starting values: A name\(x\)/);
    expect(prints('A a; a.f();', 'class A { public: void f(); };')).toMatch(/A::f\(\) is announced, but its code is missing/);
    expect(prints('', 'class A { public: void f(int x); };\nvoid A::f() { }')).toMatch(/does not match line 1/);
    expect(prints('', 'class A { public: int f(); };\nvoid A::f() { }')).toMatch(/gives back void here, but int in line 1/);
    expect(prints('', 'class A { };\nclass B : public A { };')).toMatch(/inheritance/);
    expect(prints('A a();', 'class A { public: int x; };')).toMatch(/without the brackets/);
  });
});

describe('references, pointers and arrays', () => {
  it('int & changes the variable that was given', () => {
    const g = 'void swap(int &a, int &b) { int t = a; a = b; b = t; }\nvoid grow(String &s, float &f) { s += "!"; f *= 2; }';
    expect(values('int x = 1, y = 2, l[2] = {3, 4}; swap(x, y); swap(l[0], l[1]); String s = "hi"; float f = 1.5; grow(s, f); int &r = x; r = 9;', ['x', 'y', 'l[0]', 's', 'f'], g)).toBe('9 1 4 hi! 3.00');
  });

  it('arrays are given as int a[] or int *a, and stay the same array', () => {
    const g = 'void fill(int a[], int n, int v) { for (int i = 0; i < n; i++) a[i] = v; }\nint sum(const int *a, size_t n) { int s = 0; while (n--) s += *a++; return s; }\nvoid cell(int m[][3], int r) { m[r][2] = 7; }';
    expect(values('int a[4]; fill(a, 4, 5); fill(a + 2, 1, 1); int m[2][3] = {{1, 2, 3}, {4, 5, 6}}; cell(m, 1);', ['sum(a, 4)', 'm[1][2]', 'm[0][2]'], g)).toBe('16 7 3');
  });

  it('pointers count in elements', () => {
    expect(values('int a[] = {10, 20, 30, 40}; int *p = &a[1]; p++; *p += 5; int *e = a + 3;', ['*p', 'p[1]', 'p[-1]', 'e - p', '*(a + 1)', 'p < e'])).toBe('35 40 20 1 20 1');
  });

  it('functions as values', () => {
    const g = 'int twice(int x) { return x * 2; }\nint half(int x) { return x / 2; }\nint (*table[])(int) = {twice, half};\ntypedef int (*Op)(int);\nint apply(Op f, int x) { return f(x); }';
    expect(values('Op f = &half;', ['apply(twice, 8)', 'apply(f, 8)', 'table[1](10)', 'f == half'], g)).toBe('16 4 5 1');
  });

  it('default values, and functions with the same name', () => {
    const g = 'int area(int w, int h = 2);\nint area(int w, int h) { return w * h; }\nvoid show(int x) { Serial.print("int "); }\nvoid show(float x) { Serial.print("float "); }\nvoid show(const char *x) { Serial.print("text "); }\nvoid show(bool x) { Serial.print("bool "); }';
    expect(prints('Serial.print(area(4)); Serial.print(area(4, 5)); show(1); show(1.5f); show("a"); show(1 < 2);', g)).toBe('820int float text bool ');
  });

  it('memset, memcpy and sizeof', () => {
    expect(values('int a[3] = {1, 2, 3}, b[3]; memcpy(b, a, sizeof(a)); memset(a, 0, sizeof(a)); byte c[4]; memset(c, 0xAB, sizeof c);', ['b[2]', 'a[2]', 'c[3]', 'sizeof(a) / sizeof(a[0])'])).toBe('3 0 171 3');
  });

  it('explains what is wrong', () => {
    expect(prints('f(5);', 'void f(int &x) { x++; }')).toMatch(/it needs a variable here/);
    expect(prints('long y = 1; f(y);', 'void f(int &x) { x++; }')).toMatch(/Both must have the same type/);
    expect(prints('int y = 1; f(y);', 'void f(int *x) { }')).toMatch(/&y/);
    expect(prints('int a[3]; int *p = a + 3; *p = 1;')).toMatch(/^line 3: This pointer is outside its array/);
    expect(prints('int *p; Serial.print(*p);', '')).toMatch(/points to nothing/);
    expect(prints('const int a = 1; f(a);', 'void f(int &x) { x++; }')).toMatch(/"a" is const/);
    expect(prints('f(1);', 'void f(int a, int b) { }')).toMatch(/f\(\) takes 2 values, but got 1/);
  });
});

describe('loops and constants', () => {
  it('for (x : list)', () => {
    expect(prints('int a[] = {3, 1, 2}; for (int v : a) Serial.print(v); for (int &v : a) v *= 2; for (auto v : a) Serial.print(v); for (const auto &v : a) Serial.print(v); for (char c : String("ab")) { Serial.print(c); Serial.print("-"); }')).toBe('312624624a-b-');
  });

  it('two variables in for, and the comma', () => {
    expect(prints('for (int i = 0, j = 9; i < j; i += 2, j--) { Serial.print(i); Serial.print(j); Serial.print(" "); }')).toBe('09 28 47 ');
  });

  it('constexpr and const sizes, static variables and ternaries', () => {
    const g = 'constexpr int N = 2 + 3;\nconst byte ROWS = N - 1;\nint grid[ROWS][N];\nint calls() { static int n = 0; return ++n; }';
    expect(values('calls(); calls();', ['sizeof(grid)', 'calls()', 'N > 4 ? "big" : "small"'], g)).toBe('40 3 big');
  });

  it('while (!Serial), a variable in if ( ), goto-less exits', () => {
    expect(prints('while (!Serial) { } if (int n = 5) Serial.print(n); int i = 0; do { if (i == 2) continue; Serial.print(i); } while (++i < 4); switch (i) { case 1 ... 5: Serial.print("in"); }')).toBe('5013in');
  });

  it('a variable may be called word or byte', () => {
    expect(prints('String word = "on"; word += "!"; if (word == "on!") Serial.print(word.length()); for (byte byte : {1, 2}) Serial.print(byte); byte b = 3; Serial.print(b);')).toBe('3123');
  });
});

describe('text in char arrays', () => {
  it('a char array holds the letters and a closing 0', () => {
    expect(values('char a[] = "Hello"; char b[10] = "Hi"; a[0] = \'J\'; b[2] = \'!\';', ['a', 'b', 'sizeof(a)', 'strlen(a)', 'sizeof(b)', 'strlen(b)', 'a[5] == 0', "a[1] - 'a'"])).toBe('Jello Hi! 6 5 10 3 1 4');
  });

  it('strcpy, strcat, strcmp, strchr, strstr and their friends', () => {
    const set = 'char a[20]; strcpy(a, "one"); strcat(a, "+two"); char b[4]; strncpy(b, a, 3); b[3] = 0;';
    expect(values(set, ['a', 'b', 'strcmp(a, "one+two")', 'strcmp("a", "b") < 0', 'strncmp(a, "one!", 3)', "strchr(a, 'w') - a", 'strstr(a, "two")', 'strcasecmp("ON", "on")'])).toBe('one+two one 0 1 0 5 two 0');
  });

  it('numbers to text and back', () => {
    expect(values('char t[20], h[9], f[10]; itoa(-42, t, 10); itoa(255, h, 16); dtostrf(3.14159, 7, 2, f);', ['t', 'h', 'f', 'atoi("12ab") + 1', 'atol("100000")', 'atof("2.5") * 2', 'atoi("x")'])).toBe('-42 ff    3.14 13 100000 5.00 0');
    expect(values('char t[40]; itoa(-5, t, 2);', ['t'])).toBe('1111111111111011');
  });

  it('strtok cuts a text at its commas', () => {
    expect(prints('char t[] = "a,bc,,d"; for (char *p = strtok(t, ","); p; p = strtok(NULL, ",")) { Serial.print(p); Serial.print("|"); }')).toBe('a|bc|d|');
  });

  it('sprintf on an Uno: %f is a question mark, and a long needs %ld', () => {
    const f = (format: string, ...v: string[]) => {
      const r = start(sketch(`char t[60]; int n = sprintf(t, ${JSON.stringify(format)}${v.map((x) => `, ${x}`).join('')}); Serial.print(t); Serial.print(" "); Serial.print(n);`));
      return [r.out, r.notes.join(' ')];
    };
    expect(f('%d|%5d|%-5d|%05d|%+d', '42', '42', '42', '42', '42')).toEqual(['42|   42|42   |00042|+42 24', '']);
    expect(f('%u %x %X %o %c %s %%', '65535u', '255', '255', '8', "'A'", '"txt"')).toEqual(['65535 ff FF 10 A txt % 22', '']);
    expect(f('%ld %lu %lx', '-100000L', '4000000000UL', '65536L')).toEqual(['-100000 4000000000 10000 24', '']);
    expect(f('%02d:%02d', '7', '5')[0]).toBe('07:05 5');
    expect(f('%.2f|%6.1f', '2.5', '1.5')[0]).toBe('?|     ? 8');
    expect(f('%.2f', '2.5')[1]).toMatch(/dtostrf/);
    expect(f('%d', '100000L')[0]).toBe('-31072 6');
    expect(f('%d', '100000L')[1]).toMatch(/%ld/);
    // the other half of the long is what the next % gets
    expect(f('%d %d', '100000L', '7')[0]).toBe('-31072 1 8');
    expect(f('%x', '-1')[0]).toBe('ffff 4');
  });

  it('sprintf on an ESP32 can write decimals', () => {
    expect(values('char t[40]; sprintf(t, "%.2f|%7.3f|%d|%x", 2.555, 3.14159, 100000, -1);', ['t'], '', ESP32)).toBe('2.56|  3.142|100000|ffffffff');
  });

  it('snprintf stops where the array ends', () => {
    expect(values('char t[6]; int n = snprintf(t, sizeof(t), "%s", "Hello World");', ['t', 'n'])).toBe('Hello 11');
  });

  it('Serial.printf where the board has it', () => {
    expect([ESP32, NODEMCU, PICO, BLUEPILL].map((b) => prints('Serial.printf("%d-%s", 5, "x");', '', b))).toEqual(['5-x', '5-x', '5-x', '5-x']);
    expect(prints('Serial.printf("%d", 5);')).toMatch(/does not exist on the Arduino Uno R3\. Use sprintf\(\)/);
  });

  it('a char array that is too small stops the sketch with a message', () => {
    expect(prints('char t[4]; strcpy(t, "Hello");')).toMatch(/^line 3: strcpy\(\): this text needs 6 places .* has room for 4/);
    expect(prints('char t[4] = "abc"; strcat(t, "d");')).toMatch(/^line 3: strcat\(\)/);
    expect(prints('char t[4]; sprintf(t, "%d", 12345);')).toMatch(/^line 3: sprintf\(\)/);
    expect(prints('char t[4] = "Hello";')).toMatch(/needs 6 places/);
    expect(prints('char t[4]; int i = 4; t[i] = 0;')).toMatch(/Array index 4 is out of range/);
  });

  it('explains what is wrong', () => {
    expect(prints('char t[6] = "a"; t = "b";')).toMatch(/strcpy\(t, "new text"\)/);
    expect(prints('char t[6] = "a"; if (t == "a") return;')).toMatch(/strcmp\(t, "a"\) == 0/);
    expect(prints('char c = "a";')).toMatch(/single quotes/);
    expect(prints('String s = "a"; char t[9]; sprintf(t, "%s", s);')).toMatch(/s\.c_str\(\)/);
    expect(prints('char t[9]; t.length();')).toMatch(/strlen\(t\)/);
    expect(prints('char *t = "fixed"; t[0] = \'F\';')).toMatch(/part of the program, so it cannot be changed/);
    expect(prints('Serial.print("a" + 1);')).toMatch(/String\("a"\)/);
  });
});

describe('String', () => {
  it('functions that change the variable itself', () => {
    const v = (setup: string) => values(`String s = "  Hello World  "; ${setup}`, ['"[" + s + "]"']);
    expect(v('s.trim();')).toBe('[Hello World]');
    expect(v('s.trim(); s.toUpperCase();')).toBe('[HELLO WORLD]');
    expect(v('s.trim(); s.toLowerCase(); s.replace("o", "0"); s.replace("ll", "L");')).toBe('[heL0 w0rld]');
    expect(v("s.trim(); s.replace('l', 'L'); s.remove(5); s.setCharAt(0, 'h');")).toBe('[heLLo]');
    expect(v('s.trim(); s.remove(0, 6); s.concat(" "); s.concat(42); s += 1.5; s += \'c\';')).toBe('[World 421.50c]');
  });

  it('functions that look at it', () => {
    expect(values('String s = "led=on;led=off";', ['s.indexOf("led", 1)', "s.lastIndexOf('=')", "s.indexOf('x')", 's.startsWith("led")', 's.endsWith("on")', 's.substring(4, 6)', 's.substring(11)', "s.charAt(3)", 's[0]', 's.length()', 's.compareTo("a") > 0', 's.equalsIgnoreCase("LED=ON;LED=OFF")'])).toBe('7 10 -1 1 0 on off = l 14 1 1');
  });

  it('to and from char arrays and numbers', () => {
    expect(values('String s = "123.75"; char t[5]; s.toCharArray(t, 5); const char *p = s.c_str();', ['t', 'strlen(p)', 's.toInt()', 's.toFloat() * 2', 'String(255, HEX)', 'String(-1, HEX)', 'String(5, BIN)', 'String(3.14159, 3)', 'String(5) + String(true)', "String('x')", 'String(t) == "123."'])).toBe('123. 6 123 247.50 ff ffff 101 3.142 51 x 1');
  });

  it('explains what is wrong', () => {
    expect(prints('String s = "a"; String t = s.toUpperCase();')).toMatch(/gives nothing back/);
    expect(prints('String s = "a"; if (s == \'a\') return;')).toMatch(/Compare text with text/);
    expect(prints('String s = "a"; s.push_back(1);')).toMatch(/String has no push_back\(\)/);
  });
});

describe('bits and characters', () => {
  it('bitSet, bitClear, bitToggle and bitWrite change the variable itself', () => {
    expect(values('byte b = 0; bitSet(b, 0); bitSet(b, 7); byte c = 0xFF; bitClear(c, 4); byte d = 5; bitToggle(d, 0); int e = 0; bitWrite(e, 3, 1); bitWrite(e, 3, 0); bitWrite(e, 9, HIGH); byte a[2] = {0, 0}; bitSet(a[1], 1);', ['b', 'c', 'd', 'e', 'a[1]', 'bitRead(b, 7)', 'bit(5)', 'lowByte(0x1234)', 'highByte(0x1234)'])).toBe('129 239 4 512 2 1 32 52 18');
  });

  it('isDigit, isAlpha, toupper and tolower', () => {
    expect(values('', ["isDigit('5')", "isDigit('a')", "isAlpha('a')", "isAlphaNumeric('_')", "isSpace(' ')", "isUpperCase('A')", "isPunct('!')", "isHexadecimalDigit('f')", "(char)toupper('q')", "char(tolower('Q'))", "toupper('a')"])).toBe('1 0 1 0 1 1 1 1 Q q 65');
    // the C names only promise "not 0"
    expect(prints("if (isdigit('5') && !isdigit('a') && isalpha('a') && isspace(' ')) Serial.print(1);")).toBe('1');
  });

  it('a char on an Uno goes from -128 to 127, on an ESP32 from 0 to 255', () => {
    expect(values('char c = 200; byte b = 200;', ['(int)c', 'b'])).toBe('-56 200');
    expect(values('char c = 200; byte b = 200;', ['(int)c', 'b'], '', ESP32)).toBe('200 200');
  });

  it('PROGMEM and F( ) are read like normal memory', () => {
    expect(values('', ['F("flash")', 'pgm_read_byte(&T[1])', 'pgm_read_word(W + 1)'], 'const byte T[] PROGMEM = {1, 2, 3};\nconst uint16_t W[] PROGMEM = {500, 60000};')).toBe('flash 2 60000');
  });
});

describe('attachInterrupt', () => {
  const COUNT = 'volatile int n = 0;\nvoid edge() { n++; }\n';
  /** Runs a sketch with a button from a pin to GND, and presses it. */
  function pressed(setup: string, loop: string, globals = COUNT, { board = UNO, pin = 'D2', times = 2, frame = 20, quick = false } = {}) {
    const project = { ...newProject(board), parts: [{ id: 'SW1', type: 'button', x: 0, y: 0, rot: 0 as const, props: defaultProps('button') }], wires: [{ id: 'w1', a: { pin }, b: { part: 'SW1', term: 'a' }, color: '#000' }, { id: 'w2', a: { part: 'SW1', term: 'b' }, b: { pin: 'GND1' }, color: '#000' }] };
    const eng = new StudioEngine(project, loadBoard(board));
    const err = eng.start(sketch(setup, globals, loop));
    if (err) return { out: `line ${err.line}: ${err.message}`, notes: [] as string[] };
    const run = (ms: number) => {
      for (let t = 0; t < ms; t += frame) eng.step(frame);
    };
    run(100);
    for (let i = 0; i < times; i++) {
      eng.press('SW1');
      if (!quick) run(100);
      eng.release('SW1');
      run(quick ? 400 : 100);
    }
    const { error, rt } = eng.sim!;
    return { out: error ? `line ${error.line}: ${error.message}` : rt.serialOut, notes: rt.notes.map((x) => x.message) };
  }
  const LATE = 'if (millis() > 450) { Serial.print(n); while (true) delay(10); }';

  it('FALLING, RISING and CHANGE', () => {
    const of = (mode: string) => pressed(`pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), edge, ${mode});`, LATE);
    expect(of('FALLING')).toEqual({ out: '2', notes: [] });
    expect(of('RISING').out).toBe('2');
    expect(of('CHANGE').out).toBe('4');
  });

  // a frame of the page is one step: 16 ms, 64 ms at 4× speed, 100 ms on a slow computer
  it.each([4, 16, 64, 100, 200])('sees every quick click when a step takes %i ms', (frame) => {
    const quick = { times: 3, frame, quick: true };
    const interrupt = 'pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), edge, FALLING); Serial.print(n);';
    expect(pressed(interrupt, 'static int seen = 0; if (n != seen) { seen = n; Serial.print(n); } delay(1);', COUNT, quick).out).toBe('0123');
    // reading the pin in loop() sees them too
    const read = 'static bool was = false; bool is = digitalRead(2) == LOW; if (is && !was) Serial.print(++n); was = is; delay(5);';
    expect(pressed('pinMode(2, INPUT_PULLUP);', read, COUNT, quick).out).toBe('123');
  });

  it('runs again and again while the pin is LOW', () => {
    expect(Number(pressed('pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), edge, LOW);', LATE).out)).toBeGreaterThan(4);
  });

  it('interrupts delay(), and detachInterrupt() stops it', () => {
    expect(pressed('pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), edge, FALLING); delay(450); Serial.print(n);', '').out).toBe('2');
    expect(pressed('pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), edge, FALLING); delay(250); detachInterrupt(digitalPinToInterrupt(2)); delay(200); Serial.print(n);', '').out).toBe('1');
  });

  it('noInterrupts() makes it wait, and only one is remembered', () => {
    expect(pressed('pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), edge, FALLING); noInterrupts();', 'if (millis() > 450) { Serial.print(n); interrupts(); delay(1); Serial.print(n); while (true) delay(10); }').out).toBe('01');
  });

  it('works on every pin of an ESP32, with IRAM_ATTR', () => {
    expect(pressed('pinMode(13, INPUT_PULLUP); attachInterrupt(13, edge, FALLING);', LATE, COUNT.replace('void edge', 'void IRAM_ATTR edge'), { board: ESP32, pin: 'GPIO13' })).toEqual({ out: '2', notes: [] });
  });

  it('a sketch can cause it with its own output', () => {
    expect(prints('pinMode(3, OUTPUT); attachInterrupt(digitalPinToInterrupt(3), edge, RISING); for (int i = 0; i < 5; i++) { digitalWrite(3, HIGH); digitalWrite(3, LOW); } delay(1); Serial.print(n);', COUNT)).toBe('5');
  });

  it('explains what is wrong', () => {
    const notes = (setup: string, globals = COUNT, board = UNO) => {
      const r = start(sketch(setup, globals), board);
      return `${r.out} ${r.notes.join(' ')}`;
    };
    expect(notes('attachInterrupt(digitalPinToInterrupt(4), edge, RISING);')).toMatch(/D4 cannot make an interrupt on the Arduino Uno R3.*Use pin 2 and 3/);
    expect(notes('attachInterrupt(2, edge, RISING);')).toMatch(/digitalPinToInterrupt\(2\)/);
    expect(notes('attachInterrupt(digitalPinToInterrupt(2), edge(), RISING);')).toMatch(/without \( \): edge/);
    expect(notes('attachInterrupt(digitalPinToInterrupt(2), edge, RISING);', 'void edge(int x) { }')).toMatch(/cannot take values/);
    expect(notes('pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), edge, RISING); if (n) return;', COUNT.replace('volatile ', ''))).toMatch(/volatile int n/);
    expect(notes('attachInterrupt(digitalPinToInterrupt(5), edge, RISING);', COUNT, NODEMCU)).toMatch(/IRAM_ATTR/);
    expect(pressed('pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), edge, FALLING);', '', 'void edge() { delay(100); }').notes.join()).toMatch(/delay\(\) does not work in edge\(\)/);
    expect(pressed('pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), edge, FALLING);', '', 'void edge() { while (true) { } }').out).toMatch(/edge\(\) never ends/);
  });

  it('pinMode() works at once: the sketch can read the pin in the next line', () => {
    expect(pressed('pinMode(2, INPUT_PULLUP); Serial.print(digitalRead(2)); pinMode(3, INPUT_PULLUP); Serial.print(digitalRead(3));', '')).toEqual({ out: '11', notes: [] });
  });
});

describe('EEPROM', () => {
  const again = (code: string, board = UNO, times = 3) => {
    const eng = new StudioEngine(newProject(board), loadBoard(board));
    return Array.from({ length: times }, () => {
      expect(eng.start(code)).toBeNull();
      for (let t = 0; t < 200; t += 20) eng.step(20);
      return eng.sim!.error?.message ?? eng.sim!.rt.serialOut.trim();
    });
  };
  const INC = '#include <EEPROM.h>\n';

  it('keeps bytes until the next start; an empty one is 255', () => {
    expect(again(sketch('Serial.print(EEPROM.read(7)); EEPROM.write(7, EEPROM.read(7) + 2);', INC))).toEqual(['255', '1', '3']);
    expect(again(sketch('byte v = EEPROM[7]; Serial.print(v); EEPROM[7] = 40; EEPROM[7] += 2; EEPROM.update(8, 1);', INC), UNO, 2)).toEqual(['255', '42']);
  });

  it('get and put keep numbers and structs of any size', () => {
    const g = `${INC}struct Save { long score; float best; char name[6]; };\n`;
    expect(again(sketch('Save s; EEPROM.get(20, s); if (s.score == -1) s = {100000, 1.5, "Ann"}; else { s.score++; s.best *= 2; } EEPROM.put(20, s); Serial.print(s.score); Serial.print(" "); Serial.print(s.best); Serial.print(s.name); Serial.print(EEPROM.read(20));', g))).toEqual(['100000 1.50Ann160', '100001 3.00Ann161', '100002 6.00Ann162']);
  });

  it('has the size of the board', () => {
    expect([UNO, MEGA].map((b) => prints('Serial.print(EEPROM.length());', INC, b))).toEqual(['1024', '4096']);
    expect(prints('EEPROM.begin(64); Serial.print(EEPROM.length());', INC, ESP32)).toBe('64');
  });

  it('ESP32, ESP8266 and Pico need begin() and commit()', () => {
    const code = (commit: string) => sketch(`EEPROM.begin(16); byte v = EEPROM.read(0); Serial.print(v); EEPROM.write(0, v + 1); ${commit}`, INC);
    for (const board of [ESP32, NODEMCU, PICO]) {
      expect(again(code('EEPROM.commit();'), board)).toEqual(['255', '0', '1']);
      expect(again(code(''), board)).toEqual(['255', '255', '255']);
    }
    expect(start(code(''), ESP32, 6000).notes.join()).toMatch(/EEPROM\.commit\(\)/);
    expect(start(sketch('EEPROM.write(0, 1);', INC), ESP32).notes.join()).toMatch(/EEPROM\.begin\(512\)/);
  });

  it('writing takes 3.3 ms on an Uno', () => {
    expect(prints('unsigned long t = millis(); for (int i = 0; i < 10; i++) EEPROM.write(i, i); Serial.print(millis() - t);', INC)).toBe('33');
  });

  it('explains what is wrong', () => {
    const notes = (setup: string, globals = INC) => {
      const r = start(sketch(setup, globals));
      return `${r.out} ${r.notes.join(' ')}`;
    };
    expect(notes('EEPROM.write(0, 1);', '')).toMatch(/#include <EEPROM\.h>/);
    expect(notes('EEPROM.write(0, 1000);')).toMatch(/one byte \(0 to 255\).*EEPROM\.put\(\)/);
    expect(notes('EEPROM.write(2000, 1);')).toMatch(/address 2000 does not exist/);
    expect(notes('EEPROM.begin(100);')).toMatch(/only for ESP32, ESP8266 and Pico/);
    expect(notes('EEPROM.commit();')).toMatch(/only for ESP32, ESP8266 and Pico/);
    expect(notes('String s = "a"; EEPROM.put(0, s);')).toMatch(/Use a char array/);
  });
});

describe('what the simulator does not have says so', () => {
  it.each([
    ['WiFi', '#include <WiFi.h>', '', /<WiFi\.h> is not available in the simulator/],
    ['WiFi without its #include', '', 'WiFi.begin("home", "secret");', /WiFi is not supported/],
    ['a library in quotes', '#include "BluetoothSerial.h"', '', /does not have "BluetoothSerial\.h".*Is it a library\? The simulator can run Servo/],
    ['a second file', '#include "pitches.h"', '', /does not have "pitches\.h"\. Is it a file of your own\? Then copy its text to the top/],
    ['analogReference', '', 'analogReference(INTERNAL);', /analogReference\(INTERNAL\) is not supported.*from 0 to 5 V/],
    ['templates', 'template <typename T> T twice(T x) { return x * 2; }', '', /"template" is not supported/],
    ['functions without a name', '', 'auto f = [](int x) { return x; };', /Write a normal function/],
    ['new', '', 'int *p = new int[4];', /"new" is not supported/],
    ['malloc', '', 'char *p = (char *)malloc(10);', /malloc\(\) is not supported.*normal array/],
    ['exit', '', 'exit(0);', /exit\(\) is not supported.*while \(true\)/],
    ['ledc functions of the ESP32', '', 'ledcWrite(0, 128);', /ledcWrite\(\) is not supported.*analogWrite\(pin, value\)/],
    ['tasks', 'TaskHandle_t task;', '', /TaskHandle_t is not supported.*millis\(\)/],
    ['ESP32 timers', 'hw_timer_t *timer = NULL;', '', /hw_timer_t is not supported.*millis\(\)/],
    ['std::', '', 'std::string s = "a";', /Use String for text/],
    ['unknown types', 'vector<int> list;', '', /does not know the type "vector"/],
    ['registers', '', 'PORTB |= 1;', /register of the chip/],
    ['timer interrupts', 'ISR(TIMER1_COMPA_vect) { }', '', /ISR\( \)/],
    ['inheritance', 'class A { };\nclass B : public A { };', '', /inheritance/],
    ['virtual', 'class A { virtual void f() { } };', '', /"virtual"/],
    ['operators', 'struct P { int x; };\nP operator+(P a, P b) { return a; }', '', /operator/],
    ['union', 'union U { int a; byte b[2]; };', '', /"union" is not supported/],
    ['goto', '', 'goto end; end: ;', /goto is not supported.*Use while, for or a function/],
    ['a place for goto', '', 'again: goto again;', /goto is not supported/],
  ])('%s', (_, globals, setup, message) => expect(prints(setup, globals)).toMatch(message));

  it.each([
    ['dealy(5);', 'delay'],
    ['Serial.pirntln(5);', 'println'],
    ['digitalwrite(13, HIGH);', 'digitalWrite'],
    ['digitalWrite(13, HIHG);', 'HIGH'],
    ['pinMode(13, OUTPT);', 'OUTPUT'],
    ['flaot x = 1;', 'float'],
    ['bool x = ture;', 'true'],
  ])('a hint for a misspelled word: %s', (setup, word) => expect(prints(setup)).toMatch(new RegExp(`Did you mean "${word}"\\?`)));

  it('no hint when nothing is really close, and analogReference(DEFAULT) changes nothing', () => {
    expect(prints('x = 5;', 'int i, on;')).toMatch(/"x" is not declared\.$/);
    expect(prints('of = 5;', 'int i, on;')).toMatch(/"of" is not declared\.$/);
    expect(prints('analogReference(DEFAULT); Serial.print(1);')).toBe('1');
  });

  it('a sketch can still use these names for its own things', () => {
    expect(prints('int SPI = 5; Serial.print(SPI + shiftIn(2)); exit(1);', 'int shiftIn(int x) { return x; }\nvoid exit(int code) { Serial.print(code); }')).toBe('71');
  });
});

describe('the new syntax cannot freeze or crash the page', () => {
  const compile = (code: string, board = UNO) => compileSketch(code, simProfile(loadBoard(board)));
  /** Compiles (or refuses) at once, and only with a message for people. 5 seconds: the slowest one needs 0.2, but a busy computer can be ten times slower. */
  const quick = (code: string, board = UNO) => {
    const t0 = performance.now();
    let message = '';
    try {
      compile(code, board);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(message).not.toMatch(/undefined|is not a function|Cannot read|call stack/);
    return message;
  };
  it('someone is still typing: code that stops anywhere gets its message at once', () => {
    const code = `#if defined(X) && (B > 2)
#define JOIN(a, b) a ## b #a
#elif 1
using namespace std;
#endif
typedef struct { int a, b[2]; } Pair;
using Number = int;
enum Mode : byte { OFF, ON = 2 };
enum class Dir { Left };
class Led { public: Led(int p) : pin(p) { } int pin; static int made; void on() const; };
void Led::on() const { }
int Led::made = 0;
const char text[] PROGMEM = R"(raw)";
int add(int &a, int b = 2, const char *t = "x") { return a += b; }
void (*job)() = nullptr;
Pair ps[] = { {1, {2, 3}}, {4} };
void setup() {
  switch (ps[0].a) { case 1 ... 3: break; default: ; }
  do { } while (0);
  for (int x : {1, 2}) if (x) ; else ;
  char c = '\\x41'; int z = 0b101, w = sizeof(Pair); float f = 1.5e3f;
  z = (int)f ? ~z : -w; Led(3).on(); if (job) job();
}
void loop() { }`;
    expect(quick(code)).toBe('');
    for (let i = 0; i < code.length; i++) quick(code.slice(0, i));
  });

  const doubling = (n: number, line: (i: number) => string) => Array.from({ length: n }, (_, i) => line(i)).join('\n');

  it.each([
    ['#defines that double 40 times', `#define A0x 1\n${doubling(40, (i) => `#define A${i + 1}x A${i}x + A${i}x`)}\n${sketch('long x = A40x;')}`],
    ['macros with parameters that double', `#define F0(x) x\n${doubling(40, (i) => `#define F${i + 1}(x) F${i}(x) + F${i}(x)`)}\n${sketch('long x = F40(1);')}`],
    ['a macro that calls itself', `#define A(x) A(x) + B(x)\n#define B(x) A(x)\n${sketch('int x = A(1);')}`],
    ['thousands of #ifs inside each other', `${'#if 1\n'.repeat(5000)}${'#endif\n'.repeat(5000)}${sketch('')}`],
    ['a very long #if', `#if ${'('.repeat(5000)}1${')'.repeat(5000)}\n#endif\n${sketch('')}`],
    ['structs inside structs', `${'struct { '.repeat(3000)}int x;${' } a;'.repeat(3000)}\n${sketch('')}`],
    ['arrays of structs that grow 10 times at each step', `struct S0 { int a[10]; };\n${doubling(12, (i) => `struct S${i + 1} { S${i} a[10]; };`)}\nS12 big;\n${sketch('')}`],
    ['structs that double 60 times and stay unused', `struct S0 { int a; };\n${doubling(60, (i) => `struct S${i + 1} { S${i} a, b; };`)}\n${sketch('')}`],
    ['lists inside lists', `int a[] = ${'{'.repeat(3000)}1${'}'.repeat(3000)};\n${sketch('')}`],
    ['thousands of stars', sketch(`int ${'*'.repeat(5000)}p;`)],
    ['pointers to pointers read thousands of times', sketch(`int *p; int x = ${'*'.repeat(5000)}p;`)],
    ['ten thousand enum names', `enum { ${doubling(10000, (i) => `N${i},`)} LAST };\n${sketch('Serial.print(LAST);')}`],
    ['functions given to functions', `typedef void (*F)(${'void (*)('.repeat(3000)}int${')'.repeat(3000)});\n${sketch('')}`],
    ['thousands of functions with one name', `${doubling(3000, (i) => `void f(${'int a' + i}) { }`)}\n${sketch('f(1);')}`],
    ['default values that call each other', `int f(int x = f()) { return x; }\n${sketch('f();')}`],
  ])('%s', (_, code) => void quick(code));

  it('a struct has to fit into the memory of the board', () => {
    expect(quick(`struct Big { long a[1000]; };\nBig b;\n${sketch('')}`)).toMatch(/Not enough memory/);
    expect(quick(`struct Big { char a[300]; };\nBig b[7];\n${sketch('')}`)).toMatch(/Not enough memory/);
    expect(quick(`struct Big { char a[300]; };\nBig b[7];\n${sketch('')}`, ESP32)).toBe('');
  });

  it('objects made in every turn of a loop, and recursion, end with a message', () => {
    expect(start(sketch('f(1);', 'struct S { int a[20]; };\nint f(int n) { S s; s.a[0] = n; return f(n + 1) + s.a[0]; }')).out).toMatch(/ran out of memory/);
    expect(prints('for (long i = 0; i < 20000; i++) { S s = {{1}}; n += s.a[0]; } Serial.print(n);', 'struct S { int a[20]; };\nlong n = 0;')).toBe('20000');
  });

  it('a sketch cannot reach the page', () => {
    const names = ['window', 'document', 'fetch', 'globalThis', 'rt', 'self', 'eval', 'Function', 'constructor', '__proto__', 'prototype', 'arguments', 'yield', 'process', 'require'];
    for (const n of names) {
      expect(prints(`Serial.print(${n});`), n).toMatch(/^line 3: .*(not declared|Unexpected)/);
      // as their own names they are only names
      expect(prints(`s.${n} = 4; int ${n} = 3; Serial.print(${n} + s.${n}); f(${n});`, `struct S { int ${n}; } s;\nvoid f(int ${n}) { Serial.print(${n}); }`), n).toBe('73');
    }
    expect(prints('Serial.print(s.constructor);', 'struct S { int a; } s;')).toMatch(/S has no part "constructor"/);
    expect(prints('Serial.print(S::__proto__);', 'struct S { int a; } s;')).toMatch(/S has no "__proto__"/);
    expect(prints('toString();')).toMatch(/not declared/);
  });
});
