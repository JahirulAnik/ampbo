// Every board on the Workbench: true size, working displays, parts apart, and no wire across a display.
import { describe, expect, it } from 'vitest';
import { PART_3D, boardZone, boxesTouch, partBox, spreadParts } from '../src/circuit/arrange';
import { autoWirePart } from '../src/circuit/autowire';
import { StudioEngine } from '../src/circuit/engine';
import { EXAMPLES } from '../src/circuit/examples';
import { PX_PER_MM, bodyBox, pinSide, pinXY } from '../src/circuit/layout';
import { compDef, defaultProps } from '../src/circuit/library';
import { autoBreadboard } from '../src/circuit/autoBreadboard';
import { plugs } from '../src/circuit/breadboard';
import { newProject, readProject, type StudioProject } from '../src/circuit/project';
import { switchBoard } from '../src/circuit/switchBoard';
import { frame, make, part } from '../src/circuit/templates';
import { cableLine, routeWires, wirePaths } from '../src/circuit/wireRoute';
import { boards } from '../src/data';
import type { Board } from '../src/engine';
import { ESP32, MEGA, PICO, UNO, loadBoard } from './helpers';

const SKETCH = `#include <Adafruit_SSD1306.h>
#include <LiquidCrystal_I2C.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup() {
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
  display.print("OLED works");
  display.display();
  lcd.init();
  lcd.print("LCD works");
}
void loop() {}`;

/** An OLED, an LCD and a sensor beside the board, wired by "Wire it". */
function displays(b: Board): StudioProject {
  const { x0, y0 } = frame(b);
  let p = make(b, 'Displays', '', [part('OLED1', 'oled', x0 + 40, y0 + 32), part('LCD1', 'lcd1602', x0 + 190, y0 + 30), part('DHT1', 'dht22', x0 + 330, y0 + 30)], [], SKETCH);
  for (const id of ['OLED1', 'LCD1', 'DHT1']) p = autoWirePart(p, b, id).project;
  return p;
}

/** Points along an SVG path made of M, C, L and Q. */
function points(d: string): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  let at = { x: 0, y: 0 };
  for (const m of d.matchAll(/([MCLQ])([^MCLQ]*)/g)) {
    const n = m[2].trim().split(/\s+/).map(Number);
    const c = [at];
    for (let i = 0; i < n.length; i += 2) c.push({ x: n[i], y: n[i + 1] });
    if (m[1] !== 'M')
      for (let i = 0; i <= 40; i++) {
        let level = c;
        while (level.length > 1) level = level.slice(1).map((q, k) => ({ x: level[k].x + ((q.x - level[k].x) * i) / 40, y: level[k].y + ((q.y - level[k].y) * i) / 40 }));
        out.push(level[0]);
      }
    at = c[c.length - 1];
  }
  return out;
}

const face = (p: StudioProject, id: string, scale: number) => {
  const q = p.parts.find((x) => x.id === id)!;
  const d = compDef(q.type);
  return { x0: q.x - (d.w / 2) * scale, x1: q.x + (d.w / 2) * scale, y0: q.y - (d.h / 2) * scale, y1: q.y + (d.h / 2) * scale };
};
const on = (q: { x: number; y: number }, f: ReturnType<typeof face>, m = 0) => q.x > f.x0 + m && q.x < f.x1 - m && q.y > f.y0 + m && q.y < f.y1 - m;

describe.each(boards.map((b) => [b.id, b] as const))('%s on the Workbench', (_id, b) => {
  it('has its name printed where no component hides it', () => {
    const { pcb, components } = b.model3d;
    const { text, x, y, size } = pcb.title!;
    const [w, h] = [text.length * size * 0.62, size * 0.8];
    const on = (c: { x: number; y: number; w: number; d: number }) => x - w / 2 < c.x + c.w && x + w / 2 > c.x && y - h / 2 < c.y + c.d && y + h / 2 > c.y;
    const row = (n: number) => (n - 1) * 2.54 + 2.5;
    for (const c of components.filter((c) => !c.bottom))
      expect(on(c.slots ? { x: c.x - 1.25, y: c.y - 1.25, w: c.vertical ? 2.5 : row(c.slots.length), d: c.vertical ? row(c.slots.length) : 2.5 } : { x: c.x, y: c.y, w: c.w ?? 0, d: c.d ?? 0 }), c.id).toBe(false);
  });
  it('has its true size, with every pin on the board and pins 2.54 mm apart or more', () => {
    const box = bodyBox(b);
    expect(box.width).toBeCloseTo(b.model3d.pcb.width * PX_PER_MM);
    expect(box.height).toBeCloseTo(b.model3d.pcb.depth * PX_PER_MM);
    const at = b.pins.map((p) => ({ ...pinXY(b, p), id: p.id, side: pinSide(b, p) }));
    for (const p of at) {
      expect(p.x > box.x - 1 && p.x < box.x + box.width + 1 && p.y > box.y - 1 && p.y < box.y + box.height + 1, p.id).toBe(true);
      expect(['top', 'bottom', 'left', 'right']).toContain(p.side);
      for (const q of at) if (q !== p) expect(Math.hypot(p.x - q.x, p.y - q.y), `${p.id} and ${q.id}`).toBeGreaterThan(9);
    }
  });

  it('shows text on an OLED and an LCD wired by "Wire it"', () => {
    if (b.language === 'python') return;
    const p = displays(b);
    const eng = new StudioEngine(p, b);
    expect(eng.start(SKETCH)).toBeNull();
    for (let i = 0; i < 20; i++) eng.step(20);
    expect(eng.oledScreen('OLED1')?.map((o) => (o.k === 'text' ? o.text : '')).join('')).toBe('OLED works');
    expect(eng.lcdScreen('LCD1')?.rows.join(' ')).toContain('LCD works');
  });

  it('keeps parts apart in 3D and off the USB plug', () => {
    const p = displays(b);
    const boxes = p.parts.map((x) => partBox(x, PART_3D));
    boxes.forEach((x, i) => {
      for (const y of boxes.slice(i + 1)) expect(boxesTouch(x, y)).toBe(false);
      for (const z of boardZone(b)) expect(boxesTouch(x, z)).toBe(false);
    });
    // nothing left to do the second time
    expect(spreadParts(p, b)).toBe(p);
  });

  it('draws no wire across a display, flat and in 3D', () => {
    const p = displays(b);
    const paths = wirePaths(p, b);
    expect(paths.size).toBe(p.wires.length);
    const bad: string[] = [];
    for (const id of ['OLED1', 'LCD1']) {
      for (const [w, d] of paths) if (points(d).some((q) => on(q, face(p, id, 1), 1))) bad.push(`flat: ${w} over ${id}`);
      for (const [w, r] of routeWires(p, b, PART_3D)) {
        const line = cableLine(r.points, 8, 8, 0, () => -Infinity);
        if (line.some(([x, , y]) => on({ x, y }, face(p, id, PART_3D), 1))) bad.push(`3D: ${w} over ${id}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('draws no wire across a display when the parts stand close together', () => {
    const p0 = displays(b);
    const bad: string[] = [];
    for (const [scale, gap] of [[1, 6], [1, 14], [1, 24], [PART_3D, 6], [PART_3D, 14], [PART_3D, 24]]) {
      const oled = partBox(p0.parts[0], scale);
      const lcd = partBox(p0.parts[1], scale);
      const p = { ...p0, parts: p0.parts.map((x) => (x.id === 'LCD1' ? { ...x, x: x.x + oled.x1 + gap - lcd.x0, y: p0.parts[0].y } : x)) };
      for (const [w, r] of routeWires(p, b, scale)) {
        const line = cableLine(r.points, 8, 8, 0, () => -Infinity);
        for (const id of ['OLED1', 'LCD1']) if (line.some(([x, , y]) => on({ x, y }, face(p, id, scale), 1))) bad.push(`${scale}/${gap}: ${w} over ${id}`);
      }
    }
    expect(bad).toEqual([]);
  });

  // the examples are Arduino projects, so a Python board has none
  it.skipIf(b.language === 'python')('opens every example with its parts apart', () => {
    for (const e of EXAMPLES) {
      const p = e.build(b);
      expect(spreadParts(p, b), e.id).toBe(p);
    }
  });
});

describe('projects saved before boards had their real height', () => {
  const old = (b: Board, y: number): StudioProject => {
    const p = autoBreadboard(EXAMPLES.find((e) => e.id === 'button-led')!.build(b), b).project;
    const bb = p.parts.find((x) => x.type === 'breadboard')!;
    const dy = y - bb.y;
    return { ...p, layout: 3, parts: p.parts.map((x) => ({ ...x, y: x.y + dy })) };
  };
  it.each([PICO, UNO, ESP32])('puts the breadboard back next to the %s', (id) => {
    const b = loadBoard(id);
    const box = bodyBox(b);
    const oldEnd = box.y + b.image.body.height * (box.width / b.image.body.width);
    const saved = old(b, oldEnd + 208);
    const legs = plugs(saved).length;
    const { project } = readProject(saved);
    const bb = project!.parts.find((x) => x.type === 'breadboard')!;
    const gap = partBox(bb).y0 - (box.y + box.height);
    expect(gap).toBeGreaterThan(20);
    expect(gap).toBeLessThan(180);
    expect(plugs(project!).length).toBe(legs);
    // the second time nothing changes
    expect(readProject(project).project).toEqual(project);
  });
  it('gives wires that share an id their own ids', () => {
    const p = displays(loadBoard(UNO));
    const twice = { ...p, wires: p.wires.map((w, i) => ({ ...w, id: `aw${i % 4}` })) };
    const { project } = readProject(twice);
    expect(new Set(project!.wires.map((w) => w.id)).size).toBe(p.wires.length);
    expect(project!.wires.map((w) => [w.a, w.b])).toEqual(p.wires.map((w) => [w.a, w.b]));
  });
});

describe('changing the board', () => {
  const uno = loadBoard(UNO);
  it.each(boards.filter((b) => b.language !== 'python').map((b) => [b.id, b] as const))('keeps displays working on the %s', (_id, b) => {
    const { project } = switchBoard(displays(uno), uno, b);
    const eng = new StudioEngine(project, b);
    expect(eng.start(project.code)).toBeNull();
    for (let i = 0; i < 20; i++) eng.step(20);
    expect(eng.oledScreen('OLED1')?.map((o) => (o.k === 'text' ? o.text : '')).join('')).toBe('OLED works');
    expect(eng.lcdScreen('LCD1')?.rows.join(' ')).toContain('LCD works');
  });

  it('still keeps A4 for a knob on the Mega', () => {
    const p = make(uno, 'Knob', '', [part('K1', 'knobmod', 900, 100)], [{ id: 'w1', a: { pin: 'A4' }, b: { part: 'K1', term: 'out' }, color: '' }], 'void setup(){} void loop(){analogRead(A4);}');
    expect(switchBoard(p, uno, loadBoard(MEGA)).project.wires[0].a).toEqual({ pin: 'A4' });
  });
});

describe('parts on the desk', () => {
  const uno = loadBoard(UNO);
  it('moves only the parts that are too close, and a breadboard with everything on it', () => {
    const p: StudioProject = {
      ...newProject(UNO),
      parts: [
        { id: 'A', type: 'oled', x: 700, y: 100, rot: 0, props: defaultProps('oled') },
        { id: 'B', type: 'lcd1602', x: 760, y: 100, rot: 0, props: defaultProps('lcd1602') },
        { id: 'C', type: 'dht22', x: 700, y: 600, rot: 0, props: defaultProps('dht22') },
      ],
    };
    const q = spreadParts(p, uno);
    expect(q.parts.filter((x, i) => x !== p.parts[i]).map((x) => x.id)).toEqual(['B']);
    expect(boxesTouch(partBox(q.parts[0], PART_3D), partBox(q.parts[1], PART_3D))).toBe(false);
  });
});
