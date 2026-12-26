import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  base: './',
  // The browser demo reads the Library's files from its own bundle; the local app reads them from its server, so it ships no second copy
  plugins: mode === 'demo' ? [] : [{ name: 'library-once', generateBundle(_, bundle) { for (const file of Object.keys(bundle)) if (file.endsWith('.gz')) delete bundle[file] } }],
  build: {
    outDir: mode === 'demo' ? 'dist' : 'dist-local',
    // From this file's folder, so `declar open --dev` works from any folder
    rollupOptions: { input: { workspace: fileURLToPath(new URL('index.html', import.meta.url)) } }
  }
}))
