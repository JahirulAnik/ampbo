// Builds CircuitNest for Vercel (Build Output API v3): the website as static files, and the Claude connector
// as a function at /mcp. Vercel runs this (see vercel.json); you can also run it yourself: npm run build:vercel
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });
const out = '.vercel/output';

rmSync(out, { recursive: true, force: true });
run('npm run build');
run('npx vite build --config connector/vite.vercel.config.ts');

mkdirSync(`${out}/static`, { recursive: true });
cpSync('dist', `${out}/static`, { recursive: true });

writeFileSync(
  `${out}/functions/mcp.func/.vc-config.json`,
  JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.js', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 30 }, null, 2),
);
// the function's files are CommonJS (this project's own package.json says "module")
writeFileSync(`${out}/functions/mcp.func/package.json`, JSON.stringify({ type: 'commonjs' }) + '\n');
writeFileSync(
  `${out}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '/assets/(.*)', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
        { src: '/mcp/?', dest: '/mcp' },
        { handle: 'filesystem' },
      ],
    },
    null,
    2,
  ),
);
console.log(`\nVercel output ready in ${out}: the site, and the Claude connector at /mcp`);
