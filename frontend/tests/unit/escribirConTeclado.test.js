// Writing on a phone with the keyboard up: what a decision's «Editar» shows
// (the message a card sends, with the words being written in their place), and
// the room the kit's sheet leaves for a text on a short screen. The px are
// measured in a browser (`lane screens` at 360 x 378 and 360 x 314).
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import DecisionSheet from '@/components/decidir/DecisionSheet.vue'
import { cardView } from '@/vendor/muelle-shell/contracts'
import { isLongText, messageWith } from '@/utils/decidir'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['Button', 'call']),
)

const field = (key, value, label = key) => ({ key, label, type: 'text', value })
const card = (lines, editable, effect = 'send') =>
  cardView({
    id: 'mensajes:X:1',
    kind: 'mensajes',
    title: 'WhatsApp a Alfonso Maya',
    act: true,
    card: {
      kind: 'mensaje',
      lines: lines.map((label) => ({ label })),
      options: [{ key: 'enviar', label: 'Enviar', effect, recommended: true }],
      editable,
    },
  })
const LINES = [
  '¡Buenas noticias, Alfonso!',
  'Tu Redmi 10A ya está listo. El total es de $1,850.00.',
]
const FIELDS = [field('v1', 'Alfonso'), field('v2', '$1,850.00')]
const words = (parts) => parts?.map((part) => part.text).join('')

describe('the message with the words being written', () => {
  it('puts each word where the customer will read it', () => {
    const view = card(LINES, FIELDS)
    const parts = messageWith(view, { v1: 'Poncho', v2: '$1,700.00' })
    expect(words(parts)).toBe(
      '¡Buenas noticias, Poncho!\nTu Redmi 10A ya está listo. El total es de $1,700.00.',
    )
    expect(parts.filter((part) => part.key).map((part) => part.key)).toEqual([
      'v1',
      'v2',
    ])
  })

  it('finds a folio, a price or a link whatever signs they carry', () => {
    for (const value of [
      'RO-00391',
      '$1,850.00 (MXN)',
      'https://a.mx/r?x=1&y=[2]',
      'a\\b',
      '5 % + IVA',
    ])
      expect(
        words(
          messageWith(card([`Va: ${value}.`], [field('v1', value)]), {
            v1: 'otro',
          }),
        ),
        value,
      ).toBe('Va: otro.')
  })

  it('never guesses: a changed word with no one place in it shows no message', () => {
    const twice = card(['Alfonso, gracias. Alfonso, vuelve.'], [FIELDS[0]])
    expect(words(messageWith(twice, { v1: 'Alfonso' }))).toMatch(/^Alfonso/)
    expect(messageWith(twice, { v1: 'Poncho' })).toBeNull()
    const inside = card(['Alfonsoina ya está.'], [FIELDS[0]])
    expect(messageWith(inside, { v1: 'Poncho' })).toBeNull()
  })

  it('is only for a card that sends, and not when a field holds all of it', () => {
    expect(messageWith(card(LINES, FIELDS, 'write'), {})).toBeNull()
    const whole = card(['Hola'], [field('texto', 'Hola')])
    expect(messageWith(whole, { texto: 'Hola' })).toBeNull()
  })

  it('knows a text that needs room from a word', () => {
    expect(isLongText(field('texto', ''))).toBe(true)
    expect(isLongText(field('valor', 'a\nb'))).toBe(true)
    expect(isLongText(field('valor', 'x'.repeat(60)))).toBe(true)
    expect(isLongText(field('v1', 'Alfonso'))).toBe(false)
    expect(isLongText({ ...field('n', 'x'.repeat(60)), type: 'number' })).toBe(
      false,
    )
  })
})

let app
async function open(view) {
  const props = reactive({ mode: 'edit', view })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { render: () => null } }],
  })
  app = createApp({ render: () => h(DecisionSheet, props) })
  app.use(router)
  app.config.globalProperties.__ = window.__
  app.mount(document.body.appendChild(document.createElement('div')))
  await nextTick()
  await nextTick()
  return document.querySelector('[data-ui-sheet]')
}
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
})
async function write(el, value) {
  el.value = value
  el.dispatchEvent(new Event('input'))
  await nextTick()
}

describe('«Editar» of a decision', () => {
  it('shows the message over its blanks, and what is written goes into it', async () => {
    const sheet = await open(card(LINES, FIELDS))
    const message = sheet.querySelector('[data-decidir-mensaje]')
    expect(message.textContent).toContain('¡Buenas noticias, Alfonso!')
    const input = sheet.querySelector('[data-sheet="edit"] input')
    await write(input, 'Poncho')
    expect(message.textContent).toContain('¡Buenas noticias, Poncho!')
    expect(message.querySelector('[data-dato="v1"]').textContent).toBe('Poncho')
  })

  it('writes a whole message in a text area, not on one line', async () => {
    const sheet = await open(card(['Hola'], [field('texto', 'Hola')]))
    expect(sheet.querySelector('[data-sheet="edit"] textarea').value).toBe(
      'Hola',
    )
    expect(sheet.querySelector('[data-decidir-mensaje]')).toBeNull()
  })
})

describe('the kit’s sheet on a short screen', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const read = (path) =>
    readFileSync(resolve(here, '../../src', path), 'utf8').replace(/\s+/g, ' ')
  it('takes the room the keyboard leaves, its buttons in one row', () => {
    const css = read('components/ui/BottomSheet.vue').split(
      '@media (max-height: 600px)',
    )[1]
    expect(css).toMatch(
      /\.ui-sheet:not\(\[data-fullscreen\]\) \{ max-height: calc\(100dvh - 0\.5rem\)/,
    )
    expect(css).toMatch(/> \[data-ui-sheet-actions\] \{ display: flex/)
  })
  it('a text grows with its words, in the kit’s sheet and in a dialog', () => {
    for (const [path, holder] of [
      ['components/ui/BottomSheet.vue', '[data-ui-sheet-body] textarea'],
      ['index.css', '.dialog-content textarea'],
    ])
      expect(read(path)).toContain(`${holder} { field-sizing: content;`)
  })
})
