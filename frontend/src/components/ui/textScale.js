// Vendored from muelle/workspace/packages/ui@0.9.0 (79217bbcadd2). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory.
// What grows when a person makes the text of their phone (or browser) larger. For an app's Tailwind config:
//   import { textScale } from './src/vendor/muelle-ui/textScale.js'
//   theme: { extend: { ...textScale, fontSize: { sm: [rem(13), …], … } } }
// With <meta name="text-scale" content="scale"> in the page, 1rem is 16 px times the size they chose.
//   Text grows by all of it: every font size and line height is in rem.
//   A box (a button, an icon, a field, where something hangs) grows by half: at twice the size a line of text
//   still fits its button, and four icons still fit a phone's bar.
//   A gap does not grow: on a narrow phone that room is the words'. From 32 px a gap is the room something else
//   takes (the bar under a list, the disc before a name) and grows as a box does.
// At the usual size every step is what Tailwind's own is, to the pixel.
export const rem = (px) => `${px / 16}rem`
const steps = [
  ...Array.from({ length: 20 }, (_, i) => i + 0.5),
  ...Array.from({ length: 128 }, (_, i) => i + 1),
]
const box = (n) => `calc(${n * 2}px + ${n * 0.125}rem)`
const boxes = Object.fromEntries(steps.map((n) => [n, box(n)]))

export const textScale = {
  spacing: Object.fromEntries(steps.map((n) => [n, n < 8 ? `${n * 4}px` : box(n)])),
  ...Object.fromEntries(
    [
      'height', 'minHeight', 'maxHeight', 'width', 'minWidth', 'maxWidth', 'size', 'flexBasis',
      'inset', 'translate',
    ].map((key) => [key, boxes]),
  ),
}

// A phone whose text is larger than usual, without a script: at the usual size 21rem is 336 px, so a page of 340 px or
// more is under it only when 1rem has grown. Each pair is one width of phone; together they go from 340 to 640 px.
const pairs = [[340, 21], [390, 24.3], [430, 26.8], [500, 31.2], [570, 35.6]]
const LARGE = `@media ${pairs.map(([px, rems], i) => `(min-width: ${px}px)${pairs[i + 1] ? '' : ' and (max-width: 640px)'} and (max-width: ${rems}rem)`).join(', ')}`
const named = (...classes) => classes.map((name) => `[class~='${name}']`).join(', ') // not `.name`: Tailwind would write the rule again for sm:name
const wrapped = { display: '-webkit-box', '-webkit-box-orient': 'vertical', '-webkit-line-clamp': '5', 'white-space': 'normal', 'overflow-wrap': 'break-word' }
// plugins: [largeText]
//   There, what is one line with «…» at the usual size takes the lines it needs, five at most.
//   A field's hint keeps its line: `truncate whitespace-nowrap`.
//   `large-text:` is the variant for what a page must move itself: `grid-cols-4 large-text:grid-cols-2`. In an app's
//   own CSS the same is `@media (--large-text) { … }` (textInRem writes it out).
export function largeText({ addBase, addVariant }) {
  addVariant('large-text', LARGE)
  addBase({
    [LARGE]: {
      [`:root :is(${named('truncate', 'line-clamp-1')}):not(${named('whitespace-nowrap', 'hidden', 'flex', 'inline-flex', 'grid', 'absolute')}, [class*='px]:hidden'])`]: wrapped,
      [`:root :is(${named('line-clamp-2', 'line-clamp-3')})`]: { '-webkit-line-clamp': '5', 'overflow-wrap': 'break-word' },
      // What holds such a line at a fixed height, a button or a pill, grows with it.
      ...Object.fromEntries([5, 6, 7, 8, 9, 10, 11, 12].map((n) => [`:root ${named(`h-${n}`)}:has(> ${named('truncate')})`, { height: 'auto', 'min-height': box(n) }])),
      ':root [data-kit-button]': { 'max-width': '100%' },
      // In a row that may wrap, the words keep room for a word: what stands beside them goes under.
      [`:root ${named('flex-wrap')} > ${named('min-w-0')}${named('flex-1')}`]: { 'min-width': 'min(6rem, 100%)' },
    },
  })
}

// postcss plugins, after Tailwind: textInRem(). The sizes a package writes in px (frappe-ui's text-sm-medium, a toast)
// go out in rem, so they grow with the rest. `except` is the path of a sheet that stays as it is, such as a map's.
// `wrap` is for an app that writes its own CSS (Mercado): there a rule that cuts its line with «…», or its text at two
// or three lines, gives up to five where the text is larger, as `truncate` does. Leave it off where a cut line sits in a box of a fixed height, as the Agenda's events do.
export const textInRem = ({ except, wrap = false } = {}) => ({
  postcssPlugin: 'text-in-rem',
  OnceExit(root, { AtRule, Declaration, Rule }) {
    if (except?.test(root.source?.input.file ?? '')) return
    root.walkDecls(/^(font|font-size|line-height)$/, (decl) => {
      decl.value = decl.value.replace(/(^|[\s/])(\d*\.?\d+)px\b/g, (_, before, px) => before + rem(px))
    })
    root.walkAtRules('media', (at) => {
      if (at.params === '(--large-text)') at.params = LARGE.replace('@media ', '')
    })
    if (!wrap) return
    const cut = []
    root.walkRules((rule) => {
      const says = Object.fromEntries(rule.nodes.filter((node) => node.type === 'decl').map((node) => [node.prop, node.value]))
      if (says['text-overflow'] === 'ellipsis' && says['white-space'] === 'nowrap' && !/flex|grid/.test(says.display ?? '') && !rule.selector.includes('truncate')) cut.push([rule, wrapped])
      if (Number(says['-webkit-line-clamp']) < 5 && !rule.selector.includes('line-clamp')) cut.push([rule, { '-webkit-line-clamp': '5' }])
    })
    for (const [rule, gives] of cut) {
      const large = new AtRule({ name: 'media', params: LARGE.replace('@media ', '') })
      large.append(new Rule({ selector: rule.selector, nodes: Object.entries(gives).map(([prop, value]) => new Declaration({ prop, value })) }))
      rule.after(large)
    }
  },
})
