// @vitest-environment node
// What follows the text size of the person's phone (kit textScale.js) and the guard that keeps it so (textSizeGuard.js).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import { rem, textInRem, textScale } from '@/components/ui/textScale.js'
import { pxSizes } from '@/components/ui/textSizeGuard.js'
import config from '../../tailwind.config.js'

const px = (value, root) =>
  [...value.matchAll(/([\d.]+)(px|rem)/g)].reduce(
    (sum, [, n, unit]) => sum + n * (unit === 'rem' ? root : 1),
    0,
  )

describe('the text scale', () => {
  it('is asked for by the page, and by the frame a mail is read in', () => {
    const tag = /<meta name="text-scale" content="scale" ?\/?>/g
    for (const file of ['index.html', 'src/pages/CorreoMensaje.vue'])
      expect(readFileSync(file, 'utf8').match(tag), file).toHaveLength(1)
  })
  it('is Tailwind’s own at the usual size, to the pixel', () => {
    for (const [key, steps] of Object.entries(textScale))
      for (const [n, value] of Object.entries(steps))
        expect(px(value, 16), `${key} ${n}`).toBe(n * 4)
  })
  it('grows a box by half and leaves a gap as it is', () => {
    expect(px(textScale.height[8], 32)).toBe(48)
    expect(px(textScale.spacing[4], 32)).toBe(16)
    expect(px(textScale.spacing[20], 32)).toBe(120)
  })
  it('sizes every step of the shell’s type in rem', () => {
    for (const [size] of Object.values(config.theme.extend.fontSize))
      expect(size).toMatch(/rem$/)
  })
  it('lets a cut line wrap only where the text is larger', async () => {
    const { css } = await postcss([
      tailwindcss({ ...config, content: [{ raw: 'truncate' }] }),
    ]).process('@tailwind base; @tailwind utilities;', { from: undefined })
    const large = css.slice(css.indexOf('@media (min-width: 340px)'))
    expect(large).toContain('(max-width: 21rem)')
    expect(large.slice(0, 900)).toContain('-webkit-line-clamp: 5')
    // 21rem at the usual size is narrower than the 340 px it asks for.
    expect(21 * 16).toBeLessThan(340)
  })
  it('writes a package’s px sizes in rem, except a map’s', async () => {
    const write = (from, except) =>
      postcss([textInRem({ except })]).process(
        'a{font-size:14px;height:14px}b{font:700 12px/18px Arial}',
        { from },
      )
    expect((await write('toast.css')).css).toBe(
      'a{font-size:0.875rem;height:14px}b{font:700 0.75rem/1.125rem Arial}',
    )
    expect((await write('leaflet.css', /leaflet/)).css).toContain('14px')
  })
  it('wraps a line an app cuts in its own CSS, when it asks for it', async () => {
    const cut =
      '.name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    const write = (wrap) =>
      postcss([textInRem({ wrap })]).process(cut, { from: undefined })
    expect((await write(false)).css).toBe(cut)
    const { css } = await write(true)
    expect(css.startsWith(cut)).toBe(true)
    expect(css).toMatch(
      /max-width: 21rem\)[^{]*\{\s*\.name\s*\{[^}]*white-space: ?normal/,
    )
  })
})

describe('the guard against text in px', () => {
  const at = (text) => pxSizes(text).map((one) => one.write)
  it('refuses a size in px and says what to write', () => {
    expect(at('<p class="sm:text-[12.5px]">')).toEqual(['text-[0.78125rem]'])
    expect(at('  font-size: 13px;')).toEqual(['font-size: 0.8125rem'])
    expect(at("  fontSize: '16px',")).toEqual(["fontSize: '1rem'"])
    expect(rem(13)).toBe('0.8125rem')
  })
  it('lets rem, a cap and a box in px through', () => {
    expect(
      at('text-[0.75rem] text-[min(0.6875rem,3.6vw)] h-[44px] leading-[0]'),
    ).toEqual([])
  })
  it('lets paper, a barcode, a canvas and an e-mail say what they are', () => {
    expect(at('/* text-size: px (paper) */\n.ticket{font-size:12px}')).toEqual(
      [],
    )
    expect(
      at('// text-size: px in this file (canvas)\n\n\nfont-size: 9px'),
    ).toEqual([])
    expect(at('/* text-size: px (because) */ font-size: 9px')).toHaveLength(1)
  })
})
