// Writes public/third-party-licenses.txt: the licence of every library that ships inside the app
// (production dependencies and everything they depend on), plus other third-party material.
// Open-source licences such as MIT require these notices to travel with the app.
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tree = JSON.parse(execSync('npm ls --omit=dev --all --json', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));

const found = new Map();
(function walk(deps, base) {
  for (const [name, info] of Object.entries(deps ?? {})) {
    if (found.has(name)) continue;
    // npm installs most packages flat; fall back to nested paths
    const dir = [join(base, 'node_modules', name), join(root, 'node_modules', name)].find((d) => existsSync(join(d, 'package.json')));
    if (!dir) continue;
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
    const text = file ? readFileSync(join(dir, file), 'utf8').trim() : '';
    const declared = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type;
    found.set(name, {
      name,
      version: pkg.version,
      license: declared ?? (/^MIT License/.test(text) ? 'MIT' : 'see text'),
      url: typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url,
      text,
    });
    walk(info.dependencies, dir);
  }
})(tree.dependencies, root);

const libs = [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
const out = [
  'CircuitNest uses the following third-party material. Each part remains under its own licence.',
  '',
  '=== Raspberry Pi Pico 3D model ===',
  'Raspberry Pi Pico 3D model by Raspberry Pi Ltd, from the official design files',
  '(https://www.raspberrypi.com/documentation/microcontrollers/pico-series.html).',
  'Raspberry Pi provides these files openly, with permission to use, copy, modify and distribute them for any purpose.',
  '',
  `=== Open-source libraries (${libs.length}) ===`,
  '',
  ...libs.flatMap((l) => [`--- ${l.name} ${l.version} (${l.license})${l.url ? ` ${l.url.replace(/^git\+/, '')}` : ''}`, '', l.text || `Licence: ${l.license}`, '']),
];
writeFileSync(join(root, 'public/third-party-licenses.txt'), out.join('\n'));
writeFileSync(join(root, 'src/thirdParty.json'), JSON.stringify(libs.map(({ name, version, license }) => ({ name, version, license })), null, 2) + '\n');
console.log(`Wrote notices for ${libs.length} libraries.`);
