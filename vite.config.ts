import { defineConfig } from 'vite';

// No framework plugins on purpose: the engine is plain TypeScript on canvas and
// the HUD is plain DOM. Swap in React later if the overlay gets complex.
export default defineConfig({
  base: './',
  server: { port: 5173, host: true },
  build: { target: 'es2022', outDir: 'dist', sourcemap: true },
});
