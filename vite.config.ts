import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))

// the screens; main and preload are bundled by esbuild (see package.json)
// set/index.html: On set, the list read only and full screen for a tablet, offline (web only: themadlions.com/roarlist/set/)
export default defineConfig({
  root: 'src/renderer',
  base: './',
  esbuild: { jsx: 'automatic' },
  build: {
    outDir: '../../dist/renderer', emptyOutDir: true, target: 'chrome130', assetsInlineLimit: 0,
    rollupOptions: { input: { main: at('src/renderer/index.html'), set: at('src/renderer/set/index.html') } },
  },
})
