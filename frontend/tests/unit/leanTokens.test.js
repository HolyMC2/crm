// @vitest-environment node
// The global stylesheet's frappe-ui variables: only the ones something reads
// (tailwind/leanTokens.js), and the build check that catches one it missed.
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cssVariables } from 'frappe-ui/tailwind/tokens'
import postcss from 'postcss'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  GUEST_TOKENS,
  leanTokens,
  tokensIn,
  withoutFallbacks,
} from '../../tailwind/leanTokens.js'
import { missingTokens } from '../../scripts/verify-bundle-budget.mjs'
import { stageInk, stageSurface } from '@/utils/stagePartition'

const src = join(import.meta.dirname, '../../src')
const block = (selector, vars) =>
  `${selector}{${Object.entries(vars)
    .map(([name, value]) => `${name}:${value}`)
    .join(';')}}`
const declared = (css) =>
  new Set([...css.matchAll(/(--[\w-]+):/g)].map(([, name]) => name))

describe('the names a text reads', () => {
  it('takes a name as written, wherever it is', () => {
    expect([
      ...tokensIn('color:var(--ink-gray-5)'),
      ...tokensIn('class="bg-[--surface-red-2]"'),
      ...tokensIn("getPropertyValue('--teal-300')"),
      ...tokensIn('var(--muelle-accent) --not-a-token'),
    ]).toEqual(['--ink-gray-5', '--surface-red-2', '--teal-300'])
  })

  it('keeps every variable a composed name can make', () => {
    const step = tokensIn('`var(--ink-${hue(raw)}-7)`')
    expect(step).toContain('--ink-violet-7')
    expect(step).toContain('--ink-gray-7')
    expect(step).not.toContain('--ink-violet-6')
    expect(tokensIn("'--focus-outline-' + tone")).toContain(
      '--focus-outline-violet',
    )
  })

  it('does not take a family named in a comment for a reader', () => {
    expect(tokensIn('// every colour is an `--ink-*` token').size).toBe(0)
  })
})

describe('the lean sheet', () => {
  let dir
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lean-tokens-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const lean = (css, options) =>
    postcss([leanTokens({ sources: [dir], guests: [], ...options })]).process(
      css,
      { from: undefined },
    ).css

  it('drops, in both themes, what nothing reads', () => {
    writeFileSync(join(dir, 'a.vue'), '<i style="color: var(--ink-red-7)" />')
    const css = lean(
      ':root{--ink-red-7:red;--ink-pink-7:pink}[data-theme="dark"]{--ink-red-7:tomato;--ink-pink-7:plum}',
    )
    expect(css).toBe(
      ':root{--ink-red-7:red}[data-theme="dark"]{--ink-red-7:tomato}',
    )
  })

  it('keeps the variables a kept one is made of', () => {
    writeFileSync(join(dir, 'a.js'), "const x = 'var(--ink-red-7)'")
    const css = lean(
      ':root{--ink-red-7:var(--red-700);--red-700:var(--red-600);--red-600:red;--red-500:pink}',
    )
    expect([...declared(css)]).toEqual([
      '--ink-red-7',
      '--red-700',
      '--red-600',
    ])
  })

  it('keeps what the sheet itself reads, without the fallback it never reaches', () => {
    expect(
      lean(
        ':root{--ink-red-7:red}.a{color:color-mix(in srgb,var(--ink-red-7, oklch(.5 0 0)) calc(var(--tw-x, 1) * 100%),transparent)}',
      ),
    ).toBe(
      ':root{--ink-red-7:red}.a{color:color-mix(in srgb,var(--ink-red-7) calc(var(--tw-x, 1) * 100%),transparent)}',
    )
    expect(
      withoutFallbacks('var(--dark-red-200, red)', new Set(['--ink-red-7'])),
    ).toBe('var(--dark-red-200, red)')
  })

  it('leaves alone a sheet that does not declare the palette', () => {
    const css = '.a{--ink-pink-7:pink;color:var(--ink-pink-7, red)}'
    expect(lean(css)).toBe(css)
  })
})

describe("the app's own sheet", () => {
  const css = postcss([leanTokens()]).process(
    block(':root', cssVariables.light) +
      block('[data-theme="dark"]', cssVariables.dark),
    { from: undefined },
  ).css
  const kept = declared(css)

  it("paints every stage colour a shop can choose, and other apps' scripts", () => {
    for (const hue of [
      ...['amber', 'blue', 'cyan', 'gray', 'green', 'orange', 'pink'],
      ...['purple', 'red', 'teal', 'violet', 'yellow'],
    ])
      for (const value of [
        ...[6, 7, 8].map((step) => stageInk(hue, step)),
        ...[1, 2, 3].map((step) => stageSurface(hue, step)),
      ])
        expect(kept).toContain(value.slice(4, -1))
    for (const token of GUEST_TOKENS) expect(kept).toContain(token)
  })

  it('carries well under the whole palette', () => {
    const all = Object.keys({ ...cssVariables.light, ...cssVariables.dark })
    expect(kept.size).toBeLessThan(all.length / 2)
  })

  it('no source composes a variable name whole, which nothing could see', () => {
    const whole = readdirSync(src, { recursive: true })
      .filter((file) => /\.(vue|js|ts|jsx)$/.test(file))
      .filter((file) =>
        /(?<![\w-])--\$\{|['"`]--['"`]\s*\+/.test(
          readFileSync(join(src, file), 'utf8'),
        ),
      )
    expect(whole).toEqual([])
  })
})

describe('the build check', () => {
  const guests = block(
    ':root',
    Object.fromEntries(GUEST_TOKENS.map((name) => [name, 'red'])),
  )

  it('names a variable a built file reads and the sheet dropped', () => {
    expect(missingTokens(guests, 'color:var(--ink-pink-7)')).toEqual([
      '--ink-pink-7',
    ])
    expect(missingTokens(`${guests}:root{--ink-pink-7:red}`)).toEqual([])
    expect(missingTokens('')).toEqual(GUEST_TOKENS)
  })
})
