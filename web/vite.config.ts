import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  envDir: '..',
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  build: {
    // three.js, maplibre and deck.gl are large single-purpose vendor bundles.
    chunkSizeWarningLimit: 2200,
  },
})
