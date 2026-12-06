import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path, { dirname, join } from 'node:path'
import {
  lucideMaskSvg,
  svgDataUri,
  withLeanLucide,
} from '../../tailwind/lucideIcons.js'
import { LUCIDE_ALIASES } from '@/utils/lucideNames'
import {
  collectIconNames,
  lucideSubset,
  namesIn,
  SPRITE,
  subsetSprite,
  toSpriteIds,
  VIRTUAL,
} from '../../scripts/lucide-subset.mjs'

describe('lucideIcons', () => {
  const require = createRequire(import.meta.url)

  const icons = join(
    dirname(require.resolve('lucide-static/package.json')),
    'icons',
  )

  const source = (name) => readFileSync(join(icons, `${name}.svg`), 'utf8')

  describe('lean lucide mask icons', () => {
    it('keeps the shapes, the 24×24 viewBox and frappe-ui’s 1.5 stroke; drops the rest', () => {
      const svg = lucideMaskSvg(source('search'))
      expect(svg).toContain('viewBox="0 0 24 24"')
      expect(svg).toContain('stroke-width="1.5"')
      expect(svg).toContain('stroke-linecap="round"')
      expect(svg).toContain('<path d="m21 21-4.34-4.34" />')
      expect(svg).toContain('<circle cx="11" cy="11" r="8" />')
      expect(svg).not.toMatch(/license|class=/)
    })

    it('is a short data URI that a CSS url("…") can hold', () => {
      const uri = svgDataUri(lucideMaskSvg(source('search')))
      expect(uri.startsWith('data:image/svg+xml,%3Csvg ')).toBe(true)
      expect(uri).not.toMatch(/["#<>\n]/)
      expect(uri.length).toBeLessThan(320)
      // A browser reads it back to the same SVG.
      expect(decodeURIComponent(uri.slice('data:image/svg+xml,'.length))).toBe(
        "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'><path d='m21 21-4.34-4.34'/><circle cx='11' cy='11' r='8'/></svg>",
      )
    })

    it('replaces exactly the one lucide plugin of the preset', () => {
      const other = { handler: ({ addBase }) => addBase({}) }
      const lucide = { handler: ({ matchComponents }) => matchComponents({}) }
      const lean = withLeanLucide({ plugins: [other, lucide], theme: { a: 1 } })
      expect(lean.theme).toEqual({ a: 1 })
      expect(lean.plugins).toHaveLength(2)
      expect(lean.plugins[0]).toBe(other)
      expect(lean.plugins[1]).not.toBe(lucide)
      expect(() => withLeanLucide({ plugins: [other] })).toThrow(
        /preset changed/,
      )
    })
  })
})

// Icons draw from one sprite element. The subset the source names comes first;
// the whole sprite replaces it once for a name outside it or for a picker.
describe('lucideSprite', () => {
  const SUBSET = '<svg><defs><symbol id="inbox" /></defs></svg>'

  const FULL =
    '<svg><defs><symbol id="inbox" /><symbol id="rocket" /></defs></svg>'

  const loaders = ({ subset = SUBSET, full = FULL } = {}) => ({
    subset: vi.fn(async () => ({ default: subset })),
    full: vi.fn(async () => ({ default: full })),
  })

  const symbols = () =>
    [...document.querySelectorAll('#lucide-sprite symbol')].map((s) => s.id)

  let ensureLucideSprite

  beforeEach(async () => {
    // The loader remembers what it fetched: a fresh module per case.
    vi.resetModules()
    ;({ ensureLucideSprite } = await import('@/utils/lucideSprite'))
  })

  afterEach(() => document.getElementById('lucide-sprite')?.remove())

  describe('lucide sprite loader', () => {
    it('a name the subset carries loads the subset only, once', async () => {
      const load = loaders()
      await ensureLucideSprite('inbox', load)
      expect(load.subset).toHaveBeenCalledTimes(1)
      expect(load.full).not.toHaveBeenCalled()
      expect(symbols()).toEqual(['inbox'])
      await ensureLucideSprite('inbox', load)
      expect(load.subset).toHaveBeenCalledTimes(1)
    })

    it('a name outside the subset brings the whole sprite in its place', async () => {
      const load = loaders()
      await ensureLucideSprite('rocket', load)
      expect(load.subset).toHaveBeenCalledTimes(1)
      expect(load.full).toHaveBeenCalledTimes(1)
      expect(symbols()).toEqual(['inbox', 'rocket'])
      // Complete: no name asks for anything more.
      await ensureLucideSprite('ship', load)
      await ensureLucideSprite(undefined, load)
      expect(load.full).toHaveBeenCalledTimes(1)
      expect(load.subset).toHaveBeenCalledTimes(1)
    })

    it('no name asks for the whole sprite: the picker, the desktop warm-up', async () => {
      const load = loaders()
      await ensureLucideSprite(undefined, load)
      expect(load.subset).not.toHaveBeenCalled()
      expect(load.full).toHaveBeenCalledTimes(1)
      expect(symbols()).toEqual(['inbox', 'rocket'])
    })

    it('a name no sprite can draw fetches nothing', async () => {
      const load = loaders()
      await ensureLucideSprite('Hola mundo', load)
      expect(load.subset).not.toHaveBeenCalled()
      expect(load.full).not.toHaveBeenCalled()
    })

    // Offline (or mid-deploy) the lazy sprite chunk can fail to load. That must
    // not surface as an unhandled page error, nor leave the tab without icons.
    it('a failed chunk load resolves quietly and the next call retries', async () => {
      const failing = loaders()
      failing.full = vi.fn(() =>
        Promise.reject(
          new TypeError('Failed to fetch dynamically imported module'),
        ),
      )
      await expect(
        ensureLucideSprite(undefined, failing),
      ).resolves.toBeUndefined()
      const working = loaders()
      await ensureLucideSprite(undefined, working)
      expect(working.full).toHaveBeenCalledTimes(1)
      expect(symbols()).toContain('inbox')
      // Already in the document: the module is not fetched again.
      await ensureLucideSprite(undefined, working)
      expect(working.full).toHaveBeenCalledTimes(1)
    })
  })
})

// The build cuts the icons the source names out of the lucide sprite.
describe('lucideSubset', () => {
  const MINI =
    '<svg xmlns="http://www.w3.org/2000/svg" version="1.1">\n  <defs>\n' +
    '    <symbol id="a" viewBox="0 0 24 24">\n      <path d="M1" />\n    </symbol>\n' +
    '    <symbol id="b" viewBox="0 0 24 24">\n      <path d="M2" />\n    </symbol>\n' +
    '  </defs>\n</svg>'

  describe('lucide subset', () => {
    it('finds the names a source gives an icon', () => {
      const names = collectIconNames(
        `<Icon icon="inbox" /> <Button icon="lucide-plus" />
       const entries = [{ icon: 'wrench', label: 'Taller' }]
       <Icon :icon="open ? 'chevron-up' : 'chevron-down'" />
       <Icon :icon="entry.icon" />`,
      )
      expect([...names].sort()).toEqual([
        'chevron-down',
        'chevron-up',
        'inbox',
        'lucide-plus',
        'plus',
        'wrench',
      ])
    })

    it('maps the names to sprite ids: prefix stripped, feather-era aliases resolved', () => {
      expect(toSpriteIds(new Set(['lucide-plus', 'filter', 'inbox']))).toEqual(
        new Set(['plus', 'funnel', 'inbox']),
      )
    })

    it('keeps the named symbols whole and names the misses', () => {
      const { svg, kept, missing } = subsetSprite(MINI, new Set(['zzz', 'b']))
      expect(svg).toBe(
        '<svg xmlns="http://www.w3.org/2000/svg"><defs>' +
          '<symbol id="b" viewBox="0 0 24 24">\n      <path d="M2" />\n    </symbol>' +
          '</defs></svg>',
      )
      expect(kept).toBe(1)
      expect(missing).toEqual(['zzz'])
    })

    // A `lucide-x` string is an icon name for sure; one the sprite does not
    // carry under that id (or its alias) draws nothing in Icon.vue.
    it('every lucide-… name the source gives an icon is a symbol of the sprite', () => {
      const sprite = readFileSync(SPRITE, 'utf8')
      const ids = new Set(
        [...sprite.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]),
      )
      for (const target of Object.values(LUCIDE_ALIASES))
        expect(ids.has(target), `alias target ${target}`).toBe(true)
      const explicit = [
        ...namesIn(path.resolve(__dirname, '../../src')),
      ].filter((name) => name.startsWith('lucide-'))
      expect(explicit.length).toBeGreaterThan(20)
      const missing = [...toSpriteIds(explicit)].filter((id) => !ids.has(id))
      expect(missing).toEqual([])
    })

    it("the build's subset draws the shell's icons at a fraction of the sprite", () => {
      const plugin = lucideSubset()
      plugin.configResolved({ root: path.resolve(__dirname, '../..') })
      const id = plugin.resolveId(VIRTUAL)
      expect(plugin.resolveId('other')).toBeUndefined()
      const code = plugin.load(id)
      const svg = JSON.parse(code.replace(/^export default /, ''))
      // The picker's `lucide-plus` button; the `filter` and `more-horizontal`
      // aliases, which no source names.
      for (const name of ['plus', 'funnel', 'ellipsis'])
        expect(svg).toContain(`<symbol id="${name}"`)
      expect(svg.length).toBeLessThan(readFileSync(SPRITE, 'utf8').length / 5)
    })
  })
})
