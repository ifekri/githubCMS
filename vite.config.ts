import { defineConfig } from 'vite';

function normalizeBase(raw: string): string {
  let value = (raw || '/').trim();
  if (!value.startsWith('/')) value = `/${value}`;
  return value.endsWith('/') ? value : `${value}/`;
}

// BASE_PATH lets the same build target a GitHub Pages project site (e.g. /githubCMS/) or a domain root (/).
const base = normalizeBase(process.env.BASE_PATH ?? '/');

export default defineConfig({
  base,
  define: {
    __BASE_PATH__: JSON.stringify(base),
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  server: {
    port: 5173,
  },
});
