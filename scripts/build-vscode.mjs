// Builds the Diodebench extension for VS Code (release/diodebench.vsix). People install it with
// "Extensions: Install from VSIX..." in VS Code, or: code --install-extension release/diodebench.vsix
// Run: npm run build:vscode
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { zipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { build } from 'vite';

const out = resolve('release/vscode');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/** A program for the VS Code side: one file with everything inside. */
const program = (name) =>
  build({
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    build: {
      ssr: true,
      target: 'node20',
      outDir: out,
      emptyOutDir: false,
      minify: 'esbuild',
      rollupOptions: { input: resolve(`vscode/${name}.ts`), external: ['vscode', /^node:/, ...builtinModules], output: { format: 'cjs', entryFileNames: name === 'check' ? 'check.cjs' : `${name}.js`, inlineDynamicImports: true } },
    },
    ssr: { noExternal: true, target: 'node' },
  });
/** The Workbench page. */
const page = () =>
  build({
    configFile: false,
    base: './',
    publicDir: false,
    logLevel: 'warn',
    plugins: [react()],
    build: {
      target: 'chrome120',
      outDir: join(out, 'page'),
      emptyOutDir: true,
      cssCodeSplit: false,
      modulePreload: false,
      chunkSizeWarningLimit: 1500,
      rollupOptions: { input: { main: resolve('vscode/page/main.tsx') }, output: { entryFileNames: 'main.js', assetFileNames: (a) => (a.names?.[0]?.endsWith('.css') || a.name?.endsWith('.css') ? 'main.css' : 'assets/[name]-[hash][extname]') } },
    },
  });
await Promise.all([program('extension'), program('check'), page()]);

for (const f of ['package.json', 'language.json', 'grammar.json', 'README.md']) cpSync(`vscode/${f}`, join(out, f));
cpSync('public/logo-128.png', join(out, 'logo.png'));
cpSync('public/favicon.svg', join(out, 'file.svg'));
cpSync('LICENSE', join(out, 'LICENSE.txt'));
cpSync('public/third-party-licenses.txt', join(out, 'third-party-licenses.txt'));

// a .vsix is a zip file with the extension and two small lists
const pkg = JSON.parse(readFileSync('vscode/package.json', 'utf8'));
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${pkg.name}" Version="${pkg.version}" Publisher="${pkg.publisher}" />
    <DisplayName>${xml(pkg.displayName)}</DisplayName>
    <Description xml:space="preserve">${xml(pkg.description)}</Description>
    <Tags>${xml(pkg.keywords.join(','))}</Tags>
    <Categories>${xml(pkg.categories.join(','))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(pkg.engines.vscode)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/logo.png</Icon>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/logo.png" Addressable="true" />
  </Assets>
</PackageManifest>
`;
const files = {};
const add = (dir, at) => {
  for (const f of readdirSync(dir)) {
    if (statSync(join(dir, f)).isDirectory()) add(join(dir, f), `${at}${f}/`);
    else files[at + f] = new Uint8Array(readFileSync(join(dir, f)));
  }
};
add(out, 'extension/');
const kinds = [...new Set(Object.keys(files).map((f) => f.slice(f.lastIndexOf('.') + 1)))];
const mime = { json: 'application/json', js: 'application/javascript', cjs: 'application/node', css: 'text/css', md: 'text/markdown', svg: 'image/svg+xml', png: 'image/png', txt: 'text/plain', glb: 'model/gltf-binary' };
const text = (s) => new TextEncoder().encode(s);
writeFileSync(
  'release/diodebench.vsix',
  zipSync({
    'extension.vsixmanifest': text(manifest),
    '[Content_Types].xml': text(`<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${[...kinds, 'vsixmanifest'].map((k) => `<Default Extension=".${k}" ContentType="${mime[k] ?? (k === 'vsixmanifest' ? 'text/xml' : 'application/octet-stream')}"/>`).join('')}</Types>\n`),
    ...files,
  }),
);
console.log(`Ready: release/diodebench.vsix (${(statSync('release/diodebench.vsix').size / 1e6).toFixed(1)} MB, ${Object.keys(files).length} files)`);
