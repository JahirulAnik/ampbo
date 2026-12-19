// Builds the connector into two stand-alone Node files (connector/dist/http.js and stdio.js) with everything
// inside them, so a server needs only Node 22 and these files.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  publicDir: false,
  build: {
    ssr: true,
    target: 'node22',
    outDir: here('./dist'),
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      input: { http: here('./http.ts'), stdio: here('./stdio.ts') },
      output: { format: 'es', entryFileNames: '[name].js' },
    },
  },
  ssr: { noExternal: true, target: 'node' },
});
