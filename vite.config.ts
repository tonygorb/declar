import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

// What a shared demo link shows. Sites that draw the card need the picture's full address, so it can't be relative
const demo = 'https://tonygorb.github.io/declar/'
const about = "The home of your app's design system. See it, fix it with your own coding agent, and ship every change as a pull request."
const linkPreview = {
  name: 'link-preview',
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'social-preview.jpg', source: readFileSync(new URL('docs/release/social-preview.jpg', import.meta.url)) }) },
  transformIndexHtml: () => [
    ...Object.entries({ 'og:type': 'website', 'og:site_name': 'Declar', 'og:url': demo, 'og:title': 'Declar demo', 'og:description': about, 'og:image': `${demo}social-preview.jpg`, 'og:image:type': 'image/jpeg', 'og:image:width': '1280', 'og:image:height': '640', 'og:image:alt': "Declar. The design system your app never had. A big white key that says Apply change, among black tiles with the parts of an app." })
      .map(([property, content]) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' as const })),
    { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' as const }
  ]
} satisfies Plugin

export default defineConfig(({ mode }) => ({
  base: './',
  // The browser demo reads the Library's files from its own bundle; the local app reads them from its server, so it ships no second copy
  plugins: mode === 'demo' ? [linkPreview] : [{ name: 'library-once', generateBundle(_, bundle) { for (const file of Object.keys(bundle)) if (file.endsWith('.gz')) delete bundle[file] } }],
  build: {
    outDir: mode === 'demo' ? 'dist' : 'dist-local',
    // From this file's folder, so `declar open --dev` works from any folder
    rollupOptions: { input: { workspace: fileURLToPath(new URL('index.html', import.meta.url)) } }
  }
}))
