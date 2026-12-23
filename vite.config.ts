import { defineConfig } from 'vite';

export default defineConfig({
  clearScreen: false,
  // Tauri expects the dev server on a fixed port.
  server: { port: 1430, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  // Never inline assets as data: URIs, the app's CSP does not allow them for fonts.
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0 },
});
