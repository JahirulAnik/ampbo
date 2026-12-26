import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    // The oldest browsers that can open the website. Newer Vite versions would leave some of them out.
    target: ['es2020', 'chrome87', 'edge88', 'firefox78', 'safari14'],
    // The 3D view (three.js) is a separate chunk of about 1 MB (285 kB gzipped). It loads when a page shows something in 3D.
    chunkSizeWarningLimit: 1100,
  },
  // A test may take longer than the usual 5 seconds: all files run at the same time, which is slow on a busy PC.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20_000 },
});
