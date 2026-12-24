// D118 (sc-std-components, sc-std-component): components.json's ui folder read into components, each with its cva variants and
// sizes and the places the app picks them, the tokens its classes read and the values they write that no token holds
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-std-components-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const { standardOf } = await import('../server/standard.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const button = `import { cva } from "class-variance-authority";
const buttonVariants = cva(
  "inline-flex rounded-md shadow-xs",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary/90",
        outline: "border bg-background",
        secondary: "bg-secondary",
        link: "text-primary"
      },
      size: {
        default: "h-9 px-4",
        sm: "h-8 px-3",
        icon: "size-9"
      }
    },
    defaultVariants: {
      variant: "default",
      size: "default"
    }
  }
);
export function Button() { return null }
`

test('a component counts its places by variant and size, and its tokens and code-only values', () => {
  const path = join(root, 'app')
  for (const dir of ['components/ui', 'app/(site)', 'node_modules/tailwindcss']) mkdirSync(join(path, dir), { recursive: true })
  writeFileSync(join(path, 'components.json'), JSON.stringify({ aliases: { ui: '@/components/ui' }, tailwind: { css: 'app/globals.css' } }))
  writeFileSync(join(path, 'node_modules/tailwindcss/theme.css'), '@theme default {\n  --shadow-xs: 0 1px 2px 0 rgb(0 0 0 / 0.05);\n  --spacing: 0.25rem;\n}\n')
  writeFileSync(join(path, 'app/globals.css'), '@theme inline {\n  --color-primary: var(--primary);\n  --color-primary-foreground: var(--primary-foreground);\n  --color-background: var(--background);\n  --color-secondary: var(--secondary);\n  --radius-md: 6px;\n}\n')
  writeFileSync(join(path, 'components/ui/button.tsx'), button)
  writeFileSync(join(path, 'app/(site)/page.tsx'), `import { Button } from "@/components/ui/button";
export default () => <>
  <Button>Go</Button>
  <Button variant="outline" size="sm">Back</Button>
  <Button
    variant={on ? 'secondary' : 'outline'}
  >Tab</Button>
</>`)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const button_ = standardOf({ id: 'x', path, name: 'app' } as never).components.find(c => c.name === 'Button')!
  assert.deepEqual([button_.uses, button_.usedIn, button_.importedIn], [3, 1, 1])
  assert.deepEqual(button_.variantList, [{ name: 'default', places: 1, isDefault: true }, { name: 'outline', places: 2 }, { name: 'secondary', places: 1, byCondition: true }, { name: 'link', places: 0 }])
  assert.deepEqual(button_.sizeList, [{ name: 'default', cls: 'h-9', places: 2, isDefault: true }, { name: 'sm', cls: 'h-8', places: 1 }, { name: 'icon', cls: 'size-9', places: 0 }])
  assert.deepEqual(button_.tokens, ['radius-md', 'primary', 'primary-foreground', 'background', 'secondary'])
  assert.ok(button_.codeOnly!.includes('shadow-xs'))
})

test('a variant counts however its word is quoted', () => {
  const path = join(root, 'quoted')
  for (const dir of ['components/ui', 'app']) mkdirSync(join(path, dir), { recursive: true })
  writeFileSync(join(path, 'components.json'), JSON.stringify({ aliases: { ui: '@/components/ui' }, tailwind: { css: 'app/globals.css' } }))
  writeFileSync(join(path, 'app/globals.css'), '@theme inline {\n  --color-primary: var(--primary);\n}\n')
  writeFileSync(join(path, 'components/ui/button.tsx'), button)
  // Prettier's jsxSingleQuote, and a word in braces
  writeFileSync(join(path, 'app/page.tsx'), `import { Button } from '@/components/ui/button'
export default () => <><Button variant='outline' size='sm'>A</Button><Button variant={'secondary'}>B</Button><Button data-variant="link" onClick={() => { go() }}>C</Button></>`)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const found = standardOf({ id: 'q', path, name: 'app' } as never).components.find(c => c.name === 'Button')!
  assert.deepEqual(found.variantList!.map(v => [v.name, v.places, !!v.byCondition]), [['default', 1, false], ['outline', 1, false], ['secondary', 1, false], ['link', 0, false]])
  assert.deepEqual(found.sizeList!.map(v => [v.name, v.places]), [['default', 2], ['sm', 1], ['icon', 0]])
})

test('an app whose parts are each used once lists what it draws from its components folder', () => {
  const path = join(root, 'once')
  for (const dir of ['src/components', 'src/pages']) mkdirSync(join(path, dir), { recursive: true })
  writeFileSync(join(path, 'src/components/SideNav.tsx'), 'const SideNav = () => <nav>Menu</nav>\nexport default SideNav\n')
  writeFileSync(join(path, 'src/components/ThemeProvider.tsx'), 'export function ThemeProvider({ children }) { return children }\n')
  writeFileSync(join(path, 'src/components/Unused.tsx'), 'export function Unused() { return <p>Old</p> }\n')
  writeFileSync(join(path, 'src/pages/Home.tsx'), 'export default function Home() { return <main>Hi</main> }\n')
  writeFileSync(join(path, 'src/App.tsx'), `import SideNav from './components/SideNav'
import { ThemeProvider } from './components/ThemeProvider'
import Home from './pages/Home'
export default function App() { return <ThemeProvider><SideNav /><Home /></ThemeProvider> }
`)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  assert.deepEqual(standardOf({ id: 'o', path, name: 'app' } as never).components.map(c => [c.name, c.importedIn]), [['SideNav', 1]])
})
