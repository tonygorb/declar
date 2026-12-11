import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    outDir: mode === 'demo' ? 'dist' : 'dist-local',
    rollupOptions: { input: { workspace: resolve('index.html'), sample: resolve('sample.html') } }
  }
}))
