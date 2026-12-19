// Builds the CircuitNest Claude Desktop Extension (release/circuitnest.mcpb): the connector, its logo and a
// manifest with the developer's name. People install it by opening the file with Claude Desktop.
// Run: npm run build:mcpb   (uses Anthropic's official packer, @anthropic-ai/mcpb, through npx)
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

// no keyboard input: the packer would otherwise wait for an answer nobody sees
const run = (cmd) => execSync(cmd, { stdio: ['ignore', 'inherit', 'inherit'] });
const dir = 'release/mcpb';

run('npm run connector:build');
rmSync(dir, { recursive: true, force: true });
mkdirSync(`${dir}/server`, { recursive: true });
cpSync('connector/mcpb/manifest.json', `${dir}/manifest.json`);
cpSync('public/logo-512.png', `${dir}/icon.png`);
cpSync('public/logo-128.png', `${dir}/icon-128.png`);
// the connector is one self-contained module (plus its chunk), in modern JavaScript module form
cpSync('connector/dist/stdio.js', `${dir}/server/stdio.js`);
cpSync('connector/dist/assets', `${dir}/server/assets`, { recursive: true });
writeFileSync(`${dir}/server/package.json`, JSON.stringify({ type: 'module' }) + '\n');

run(`npx -y @anthropic-ai/mcpb@2 validate ${dir}/manifest.json`);
run(`npx -y @anthropic-ai/mcpb@2 pack ${dir} release/circuitnest.mcpb`);
console.log('\nReady: release/circuitnest.mcpb (open it with Claude Desktop to install)');
