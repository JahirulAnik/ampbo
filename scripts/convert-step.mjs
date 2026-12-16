// Converts a vendor STEP model into a compact GLB for the 3D view.
//
//   node scripts/convert-step.mjs <board-id> <path/to/model.step>
//
// The output, assets/models/<board-id>.glb, uses the app's board frame (millimetres):
//   x = along the board from the left edge, y = up from the bottom of the PCB, z = toward the viewer.
// Each STEP solid becomes one named node. data/boards/<board-id>.json maps node names to board parts
// (model3d.components[].meshes), so taps on the real geometry select the right part.
// The PCB node gets planar UVs, so the app can print the silkscreen texture on it.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Document, NodeIO } from '@gltf-transform/core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

/**
 * Per-board transform from the STEP frame into the board frame, and the PCB size used for UVs.
 * Raspberry Pi Pico STEP: x = across the board (0..21), y = thickness (-0.5..0.5), z = along it (USB end at -51).
 */
const BOARDS = {
  'raspberry-pi-pico': {
    width: 51,
    depth: 21,
    pcbNode: 'PICO_REF_BOARD',
    map: ([x, y, z]) => [51 + z, y + 0.5, 21 - x],
    mapNormal: ([x, y, z]) => [z, y, -x],
  },
};

const [boardId, stepPath] = process.argv.slice(2);
const cfg = BOARDS[boardId];
if (!cfg || !stepPath) {
  console.error(`usage: node scripts/convert-step.mjs <${Object.keys(BOARDS).join('|')}> <model.step>`);
  process.exit(1);
}

const occt = await require('occt-import-js')();
const result = occt.ReadStepFile(new Uint8Array(readFileSync(stepPath)), { linearUnit: 'millimeter', linearDeflection: 0.04, angularDeflection: 0.5 });
if (!result.success) {
  console.error('could not read the STEP file');
  process.exit(1);
}

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene(boardId);
const material = doc.createMaterial('default').setBaseColorFactor([0.6, 0.6, 0.6, 1]);
let unnamed = 0;

for (const m of result.meshes) {
  // Names without dots or spaces: three.js strips those when it loads the GLB.
  const name = (m.name || `PART_${++unnamed}`).replace(/\.step$/i, '').replace(/[^A-Za-z0-9_-]/g, '_');
  const src = m.attributes.position.array;
  const nrm = m.attributes.normal?.array;
  const pos = new Float32Array(src.length);
  const nor = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    const p = cfg.map([src[i], src[i + 1], src[i + 2]]);
    pos.set(p, i);
    if (nrm) nor.set(cfg.mapNormal([nrm[i], nrm[i + 1], nrm[i + 2]]), i);
  }
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.index.array)).setBuffer(buffer))
    .setMaterial(material);
  if (nrm) prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor).setBuffer(buffer));
  if (name === cfg.pcbNode) {
    // Planar UVs over the top face: u along x, v across z (v = 1 at the far edge, like the canvas texture).
    const uv = new Float32Array((pos.length / 3) * 2);
    for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
      uv[j] = pos[i] / cfg.width;
      uv[j + 1] = 1 - pos[i + 2] / cfg.depth;
    }
    prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(buffer));
  }
  const mesh = doc.createMesh(name).addPrimitive(prim);
  scene.addChild(doc.createNode(name).setMesh(mesh));
  console.log(`${name.padEnd(32)} ${String(m.index.array.length / 3).padStart(6)} triangles`);
}

mkdirSync(join(root, 'assets/models'), { recursive: true });
const out = join(root, 'assets/models', `${boardId}.glb`);
writeFileSync(out, await new NodeIO().writeBinary(doc));
console.log(`wrote ${out}`);
