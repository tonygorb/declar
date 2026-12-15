import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    outDir: mode === 'demo' ? 'dist' : 'dist-local',
    // From this file's folder, so `declar open --dev` works from any folder
    rollupOptions: { input: { workspace: fileURLToPath(new URL('index.html', import.meta.url)), sample: fileURLToPath(new URL('sample.html', import.meta.url)) } }
  }
}))
