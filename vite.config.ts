import { defineConfig } from 'vite';

// Relative base ('./') lets the same build work on GitHub Pages project sites (/<repo>/) and locally.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  server: {
    port: 5173,
  },
});
