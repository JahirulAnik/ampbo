// Validates every board and part file: JSON Schema, unique pin ids, matching SVG pins,
// and that sources are present. Exit code 1 on any problem (used by CI).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

export function validateAll() {
  const errors = [];
  const ajv = new Ajv({ allErrors: true });
  const boardSchema = ajv.compile(readJson(join(root, 'data/schema/board.schema.json')));
  const partSchema = ajv.compile(readJson(join(root, 'data/schema/part.schema.json')));

  const boardDir = join(root, 'data/boards');
  for (const f of readdirSync(boardDir).filter((f) => f.endsWith('.json'))) {
    const board = readJson(join(boardDir, f));
    const where = `data/boards/${f}`;
    if (!boardSchema(board)) {
      for (const e of boardSchema.errors) errors.push(`${where}: ${e.instancePath || '/'} ${e.message}`);
      continue;
    }
    if (f !== `${board.id}.json`) errors.push(`${where}: file name must be ${board.id}.json`);
    const ids = new Set();
    for (const pin of board.pins) {
      if (ids.has(pin.id)) errors.push(`${where}: duplicate pin id ${pin.id}`);
      ids.add(pin.id);
      const isPower = pin.functions.includes('power');
      if (isPower && typeof pin.voltage !== 'number') errors.push(`${where}: power pin ${pin.id} needs "voltage"`);
      if (!isPower && !pin.functions.includes('gnd') && !pin.code) errors.push(`${where}: GPIO ${pin.id} needs "code"`);
      if (pin.x < 0 || pin.y < 0 || pin.x > board.image.width || pin.y > board.image.height) errors.push(`${where}: pin ${pin.id} lies outside the image`);
    }
    if (board.language !== 'python' && !board.arduino) errors.push(`${where}: Arduino boards need an "arduino" section`);
    for (const bus of Object.keys(board.arduino?.i2cInit ?? {})) {
      if (!board.pins.some((p) => p.functions.includes(`i2c${bus}-sda`))) errors.push(`${where}: i2cInit names bus ${bus} but no pin has i2c${bus}-sda`);
    }
    // 3D model: every pin sits in exactly one header slot, component ids are unique.
    const compIds = new Set();
    const placed = new Map();
    for (const c of board.model3d.components) {
      if (compIds.has(c.id)) errors.push(`${where}: duplicate component id ${c.id}`);
      compIds.add(c.id);
      const isHeader = c.kind.startsWith('header-');
      if (isHeader && !c.slots) errors.push(`${where}: header ${c.id} needs "slots"`);
      if (!isHeader && (c.w === undefined || c.d === undefined)) errors.push(`${where}: component ${c.id} needs "w" and "d"`);
      for (const s of c.slots ?? []) {
        if (s.startsWith('~')) {
          if (!board.otherPins?.[s.slice(1)]) errors.push(`${where}: header ${c.id} hole ${s} needs a description in otherPins`);
          continue;
        }
        if (!ids.has(s)) errors.push(`${where}: header ${c.id} lists unknown pin ${s}`);
        placed.set(s, (placed.get(s) ?? 0) + 1);
      }
    }
    for (const id of ids) {
      const n = placed.get(id) ?? 0;
      if (n !== 1) errors.push(`${where}: pin ${id} appears in ${n} header slots of model3d (needs exactly 1)`);
    }
    const partIds = new Set(readdirSync(join(root, 'data/parts')).map((f) => f.replace(/\.json$/, '')));
    for (const pr of board.guide?.projects ?? []) for (const id of pr.parts) if (!partIds.has(id)) errors.push(`${where}: project "${pr.title}" uses unknown part ${id}`);
    const svgPath = join(root, 'assets/boards', `${board.id}.svg`);
    if (!existsSync(svgPath)) {
      errors.push(`${where}: missing assets/boards/${board.id}.svg (run npm run svgs)`);
    } else {
      const svg = readFileSync(svgPath, 'utf8');
      const svgPins = new Set([...svg.matchAll(/data-pin="([^"]+)"/g)].map((m) => m[1]));
      for (const id of ids) if (!svgPins.has(id)) errors.push(`${where}: pin ${id} is not in the SVG`);
      for (const id of svgPins) if (!ids.has(id)) errors.push(`assets/boards/${board.id}.svg: pin ${id} is not in the JSON`);
    }
  }

  const partDir = join(root, 'data/parts');
  for (const f of readdirSync(partDir).filter((f) => f.endsWith('.json'))) {
    const part = readJson(join(partDir, f));
    const where = `data/parts/${f}`;
    if (!partSchema(part)) {
      for (const e of partSchema.errors) errors.push(`${where}: ${e.instancePath || '/'} ${e.message}`);
      continue;
    }
    if (f !== `${part.id}.json`) errors.push(`${where}: file name must be ${part.id}.json`);
    const hasVcc = part.pins.some((p) => p.role === 'vcc');
    if (hasVcc && !part.supply) errors.push(`${where}: a part with a vcc pin needs "supply"`);
    if (part.pins.some((p) => p.role.startsWith('bus-')) && !part.i2c) errors.push(`${where}: I2C parts need "i2c.addresses"`);
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = validateAll();
  if (errors.length) {
    console.error(errors.join('\n'));
    console.error(`\n${errors.length} problem(s) found.`);
    process.exit(1);
  }
  console.log('All board and part files are valid.');
}
