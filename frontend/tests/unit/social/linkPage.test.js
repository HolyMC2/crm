// The page of links in Redes: what is arranged is kept at once and drawn again,
// a refusal puts the screen back, and its numbers sit in the results.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h as render, nextTick, reactive } from 'vue'

const h = vi.hoisted(() => ({
  call: vi.fn(),
  error: vi.fn(),
  copy: vi.fn(),
}))
vi.mock('frappe-ui', async () => {
  const real = await (
    await import('../helpers/frappeUi.js')
  ).frappeUi([
    'call',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getConfig',
    'setConfig',
    'toast',
  ])
  return {
    ...real,
    call: h.call,
    toast: Object.assign(() => {}, { success: vi.fn(), error: h.error }),
  }
})
vi.mock('@/utils', async (original) => ({
  ...(await original()),
  copyToClipboard: h.copy,
}))

import LinkPageDoor from '@/components/doco/social/LinkPageDoor.vue'
import LinkPageResults from '@/components/doco/social/LinkPageResults.vue'
import LinkPageSheet from '@/components/doco/social/LinkPageSheet.vue'
import { webAddress } from '@/utils/webAddress'

const LINKS = [
  { key: 'whatsapp', label: 'WhatsApp', note: '669 123 4567', fact: null },
  {
    key: 'products',
    label: 'Lo más reciente',
    note: '',
    empty: true,
    fact: null,
  },
  { key: 'call', label: 'Llamar', note: '', empty: true, fact: '' },
  {
    key: 'abcd1234',
    label: 'Menú',
    note: 'https://example.com',
    url: 'https://example.com',
    custom: true,
  },
].map((link) => ({ hidden: 0, custom: false, url: '', empty: false, ...link }))
const server = (over = {}) => ({
  shop: '',
  enabled: false,
  url: 'https://mitienda.mx/enlaces',
  links: LINKS,
  room: 16,
  html: '<p>Mercería</p>',
  ...over,
})
let pages, page, refuse

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((done) => setTimeout(done))
  await nextTick()
}
const mounted = []
function put(component, given = {}) {
  const props = reactive({ ...given })
  const el = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => render(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(el)
  mounted.push(() => (app.unmount(), el.remove()))
  return { el, props }
}
const tid = (id) => document.querySelector(`[data-testid="${id}"]`)
const tap = async (node) => (node.click(), await flush())
const row = (key) => document.querySelector(`[data-layout-row="${key}"]`)
const rows = () =>
  [...document.querySelectorAll('[data-layout-row]')].map(
    (li) => li.dataset.layoutRow,
  )
const saves = () =>
  h.call.mock.calls
    .filter(([method]) => method.endsWith('save_page'))
    .map(([, args]) => ({ ...args, links: JSON.parse(args.links) }))
async function write(id, value) {
  const input = tid(id).matches('input')
    ? tid(id)
    : tid(id).querySelector('input')
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
}
async function show() {
  put(LinkPageSheet, { open: true, shop: '' })
  await flush()
}

beforeEach(() => {
  pages = [{ shop: '', label: 'Negocio', on: false }]
  page = server()
  refuse = null
  h.error.mockReset()
  h.copy.mockReset()
  h.call.mockReset().mockImplementation(async (method, args = {}) => {
    const name = method.split('.').at(-1)
    if (name === 'get_pages') return pages
    if (name === 'get_qr') return '<svg />'
    if (name === 'save_page') {
      if (refuse) throw Object.assign(new Error('x'), { messages: [refuse] })
      const sent = JSON.parse(args.links)
      page = server({
        enabled: !!args.enabled,
        links: sent.map((link) => ({
          ...LINKS.find((known) => known.key === link.key),
          note: link.url || '',
          ...link,
        })),
      })
    }
    return { ...page, shop: args.shop || '' }
  })
})
afterEach(() => {
  while (mounted.length) mounted.pop()()
})

describe('the page is arranged in place', () => {
  it('opens from the toolbar and reads nothing until then', async () => {
    put(LinkPageDoor, { shop: '' })
    await flush()
    expect(h.call).not.toHaveBeenCalled()
    await tap(tid('open-link-page'))
    await vi.waitFor(() => expect(rows()).toHaveLength(4))
    expect(tid('link-pages')).toBeNull()
  })

  it('draws what the server answers, in a frame that runs nothing', async () => {
    await show()
    const frame = tid('link-preview').querySelector('iframe')
    expect(frame.getAttribute('srcdoc')).toBe('<p>Mercería</p>')
    expect(frame.getAttribute('sandbox')).toBe('')
  })

  it('turns on with one tap, off until then', async () => {
    await show()
    const button =
      tid('link-page-on').closest('[role="switch"]') ||
      tid('link-page-on').querySelector('[role="switch"]')
    expect(button.getAttribute('aria-checked')).toBe('false')
    await tap(button)
    expect(saves().at(-1).enabled).toBe(1)
    expect(button.getAttribute('aria-checked')).toBe('true')
  })

  it('moves and hides a link and sends the whole order', async () => {
    await show()
    row('call')
      .querySelector('[data-drag-handle]')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
    await flush()
    expect(
      saves()
        .at(-1)
        .links.map((l) => l.key),
    ).toEqual(['whatsapp', 'call', 'products', 'abcd1234'])
    await tap(row('whatsapp').querySelector('[data-action="hide"]'))
    expect(saves().at(-1).links[0]).toEqual({ key: 'whatsapp', hidden: 1 })
    expect(row('whatsapp').hasAttribute('data-hidden')).toBe(true)
  })

  it('adds a link only when it opens a web page', async () => {
    await show()
    await tap(tid('link-add'))
    await write('link-label', 'Mapa')
    await write('link-url', 'javascript:alert(1)')
    await tap(tid('link-save'))
    expect(saves()).toHaveLength(0)
    expect(document.body.textContent).toContain('No abre una página')
    await write('link-url', 'example.com/mapa')
    await tap(tid('link-save'))
    const added = saves().at(-1).links.at(-1)
    expect(added).toMatchObject({
      label: 'Mapa',
      url: 'https://example.com/mapa',
      custom: true,
    })
    expect(added.key).toMatch(/^[a-z0-9]{8}$/)
  })

  it('asks for what no record says and sends it as a fact', async () => {
    await show()
    expect(row('call').textContent).toContain('Falta el teléfono')
    expect(row('whatsapp').querySelector('[data-action="edit"]')).toBeNull()
    await tap(row('call').querySelector('[data-action="edit"]'))
    await write('link-fact', '669 777 8899')
    await tap(tid('link-save'))
    expect(JSON.parse(saves().at(-1).facts)).toEqual({ call: '669 777 8899' })
  })

  const place = {
    key: 'location',
    name: 'Mercería',
    where: 'Juárez 12, Mazatlán',
    href: 'https://www.google.com/maps/search/?api=1&query=Ju%C3%A1rez%2012',
  }
  const located = (over = {}) =>
    server({
      places: [place],
      links: [
        ...LINKS,
        {
          ...LINKS[0],
          key: 'location',
          label: 'Cómo llegar',
          note: place.where,
          fact: 'Juárez 12',
          map: '',
          city: 'Mazatlán',
          ...over,
        },
      ],
    })
  const turnOn = () =>
    tap(
      tid('link-page-on').closest('[role="switch"]') ||
        tid('link-page-on').querySelector('[role="switch"]'),
    )

  it('shows where the map goes before the page is public', async () => {
    page = located()
    await show()
    await turnOn()
    expect(saves()).toHaveLength(0)
    expect(tid('link-places').textContent).toContain('Juárez 12, Mazatlán')
    expect(tid('link-places').querySelector('a').href).toBe(place.href)
    await tap(tid('link-places-on'))
    expect(saves().at(-1).enabled).toBe(1)
  })

  it('asks nothing about a map the page does not show', async () => {
    page = located({ hidden: 1 })
    await show()
    await turnOn()
    expect(saves().at(-1).enabled).toBe(1)
  })

  it('takes a map link of the shop and lets it be tried first', async () => {
    page = located()
    await show()
    await tap(row('location').querySelector('[data-action="edit"]'))
    expect(tid('link-goes').href).toBe(place.href)
    await write('link-fact', 'Olas Altas 5')
    expect(decodeURIComponent(tid('link-goes').href)).toContain(
      'query=Olas Altas 5, Mazatlán',
    )
    await write('link-map', 'no es un enlace')
    await tap(tid('link-save'))
    expect(saves()).toHaveLength(0)
    await write('link-map', 'maps.app.goo.gl/abc')
    expect(tid('link-goes').href).toBe('https://maps.app.goo.gl/abc')
    await tap(tid('link-save'))
    expect(JSON.parse(saves().at(-1).facts)).toEqual({
      location: 'Olas Altas 5',
      map: 'https://maps.app.goo.gl/abc',
    })
  })

  it('takes a link off in two taps', async () => {
    await show()
    await tap(row('abcd1234').querySelector('[data-action="edit"]'))
    await tap(tid('link-remove'))
    expect(saves()).toHaveLength(0)
    await tap(tid('link-remove'))
    expect(rows()).not.toContain('abcd1234')
  })

  it('puts the screen back when the server refuses, and says why', async () => {
    await show()
    refuse = 'Solo quien administra puede cambiarla.'
    await tap(row('whatsapp').querySelector('[data-action="hide"]'))
    expect(h.error).toHaveBeenCalledWith(refuse)
    expect(row('whatsapp').hasAttribute('data-hidden')).toBe(false)
  })

  it('keeps two quick changes in their order, one request at a time', async () => {
    await show()
    const answers = []
    h.call.mockImplementation((method, args) =>
      method.endsWith('save_page')
        ? new Promise((done) =>
            answers.push(() =>
              done(
                server({
                  links: JSON.parse(args.links).map((link) => ({
                    ...LINKS.find((known) => known.key === link.key),
                    ...link,
                  })),
                }),
              ),
            ),
          )
        : page,
    )
    await tap(row('whatsapp').querySelector('[data-action="hide"]'))
    await tap(row('call').querySelector('[data-action="hide"]'))
    expect(saves()).toHaveLength(1)
    answers.shift()()
    await flush()
    expect(row('call').hasAttribute('data-hidden')).toBe(true)
    expect(saves()).toHaveLength(2)
    answers.shift()()
    await flush()
    expect(
      saves()
        .at(-1)
        .links.map((l) => l.hidden),
    ).toEqual([1, 0, 1, 0])
    expect(row('whatsapp').hasAttribute('data-hidden')).toBe(true)
  })

  it('has one page per branch when there are several', async () => {
    pages.push({ shop: 'S1', label: 'Centro', on: true })
    await show()
    await tap(document.querySelector('[data-chip="S1"]'))
    expect(h.call).toHaveBeenCalledWith(
      'doco_marketing.api.link_page.get_page',
      { shop: 'S1' },
    )
  })

  it('copies the address the server gives', async () => {
    await show()
    await tap(tid('link-page-copy'))
    expect(h.copy).toHaveBeenCalledWith('https://mitienda.mx/enlaces')
  })
})

describe('an address a person types', () => {
  it('is a web page or nothing', () => {
    expect(webAddress(' tienda.mx/a ')).toBe('https://tienda.mx/a')
    expect(webAddress('http://tienda.mx')).toBe('http://tienda.mx')
    for (const bad of [
      '',
      'hola',
      'mailto:a@b.mx',
      'javascript:alert(1)//a.mx',
      'https://banco.mx@malo.mx',
      'a b.mx',
    ])
      expect(webAddress(bad), bad).toBe('')
  })
})

describe('its numbers in the results', () => {
  const numbers = (over = {}) => ({
    page: 'BIO-A',
    label: 'Negocio',
    on: true,
    visits: 1340,
    taps: 3,
    wrote: 1,
    orders: 0,
    links: [
      { label: 'WhatsApp', taps: 2 },
      { label: 'Llamar', taps: 1 },
    ],
    ...over,
  })
  const query = { shop: '', start: '2026-12-01', end: '2026-12-24', days: 30 }
  async function results(answer) {
    h.call.mockResolvedValue(answer)
    put(LinkPageResults, { query })
    await flush()
  }

  it('says them in one line and each link under it', async () => {
    await results([numbers()])
    expect(tid('link-results').textContent).toContain(
      '1,340 visitas, 3 toques, 1 escribió',
    )
    expect(tid('link-results').textContent).not.toContain('pedido')
    await tap(tid('link-results-BIO-A'))
    expect(tid('link-results').textContent).toContain('Llamar')
  })

  it('takes no room for a page nobody turned on', async () => {
    await results([numbers({ on: false, visits: 0, taps: 0, links: [] })])
    expect(tid('link-results')).toBeNull()
  })

  it('leaves quietly when it may not be read', async () => {
    h.call.mockRejectedValue(new Error('403'))
    put(LinkPageResults, { query })
    await flush()
    expect(tid('link-results')).toBeNull()
  })
})
