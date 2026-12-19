// Builds the connector as a Vercel function (Build Output API): .vercel/output/functions/mcp.func/index.js
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  publicDir: false,
  build: {
    ssr: true,
    target: 'node22',
    outDir: here('../.vercel/output/functions/mcp.func'),
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      input: { index: here('./vercel.ts') },
      // CommonJS: the classic format every Vercel Node.js function supports
      output: { format: 'cjs', exports: 'default', entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' },
    },
  },
  ssr: { noExternal: true, target: 'node' },
});
