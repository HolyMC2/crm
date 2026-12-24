// How a post went out (composer/PublishStatusPanel.vue) and the branch's switch for
// sold-out posts (Settings/SocialStockHold.vue). The server (doco_marketing
// api/social_retry) is a table of answers; the clock is faked for the polls.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

const state = vi.hoisted(() => ({ calls: [], answers: {}, ok: vi.fn() }))
vi.mock('frappe-ui', () => ({
  call: async (url, args) => {
    const method = url.split('.').pop()
    state.calls.push([method, args])
    const answer = state.answers[method]
    const out = typeof answer === 'function' ? answer(args) : answer
    if (out instanceof Error) throw out
    return out
  },
  toast: { success: (...args) => state.ok(...args), error: vi.fn() },
}))

import PublishStatusPanel from '@/components/doco/social/composer/PublishStatusPanel.vue'
import SocialStockHold from '@/components/Settings/SocialStockHold.vue'
import { activeSettingsPage, showSettings } from '@/composables/settings'

const LIVE = {
  channel: 'FB Feed',
  status: 'Published',
  state: 'live',
  permalink: 'https://www.facebook.example/1',
  caption: 'Hola',
}
const DEAD = {
  channel: 'IG Feed',
  status: 'Failed',
  state: 'failed',
  caption: 'Hola',
  why: 'La conexión con Instagram venció.',
  next: 'Renueva la clave de acceso en Ajustes › Social (redes) y toca Reintentar.',
  can_retry: true,
  fix_settings: true,
}
const SENDING = { ...DEAD, status: 'Pending', state: 'sending' }
const OUT = {
  ...LIVE,
  channel: 'IG Feed',
  permalink: 'https://www.instagram.example/1',
}
const server = (...channels) => ({
  status: 'Partially Published',
  can_publish: true,
  can_set_up: true,
  channels,
  held: null,
})
const refusal = (text) =>
  Object.assign(new Error('x'), { messages: [text], exc_type: 'E' })

let app
let host
let post
let heard

async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve()
  await nextTick()
}

async function mount(component, props = {}) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  await flush()
}

async function open(form) {
  post = reactive({
    name: 'SP-1',
    status: 'Partially Published',
    held: false,
    channelStates: [LIVE, DEAD].map(({ channel, status, permalink }) => ({
      channel,
      status,
      permalink,
    })),
    ...form,
  })
  heard = { settled: vi.fn(), replaced: vi.fn(), leave: vi.fn() }
  await mount(PublishStatusPanel, {
    post,
    onSettled: heard.settled,
    onReplaced: heard.replaced,
    onLeave: heard.leave,
  })
}

const find = (id) => host.querySelector(`[data-testid="${id}"]`)
const row = (channel) => host.querySelector(`[data-red="${channel}"]`)
const made = (method) => state.calls.filter(([name]) => name === method)
async function tap(el) {
  el.click()
  await flush()
}
async function later(ms) {
  await vi.advanceTimersByTimeAsync(ms)
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers()
  state.calls = []
  state.answers = {}
  state.ok.mockReset()
  showSettings.value = false
})
afterEach(() => {
  app?.unmount()
  host?.remove()
  vi.useRealTimers()
})

describe('PublishStatusPanel', () => {
  it('says why a network failed and what to do, never the technical text', async () => {
    state.answers.state = server(LIVE, DEAD)
    await open({
      channelStates: [
        { channel: 'IG Feed', status: 'Failed', error: 'Traceback (most…' },
      ],
    })
    const text = row('IG Feed').textContent
    expect(text).toContain('Instagram: no salió')
    expect(text).toContain('La conexión con Instagram venció.')
    expect(text).toContain('Renueva la clave')
    expect(host.textContent).not.toContain('Traceback')
    expect(host.querySelector('a').href).toBe(LIVE.permalink)
  })

  it('«Reintentar» sends that network only, follows it and hands back the new state', async () => {
    state.answers.state = server(LIVE, DEAD)
    state.answers.retry = server(LIVE, SENDING)
    await open()
    const button = find('retry-IG Feed')
    button.click()
    button.click()
    await flush()
    expect(made('retry')).toEqual([
      ['retry', { name: 'SP-1', channel: 'IG Feed' }],
    ])
    expect(row('IG Feed').dataset.estado).toBe('enviando')
    expect(find('retry-IG Feed')).toBe(null)
    expect(heard.settled).not.toHaveBeenCalled()

    state.answers.state = { ...server(LIVE, OUT), status: 'Published' }
    await later(3000)
    expect(host.querySelectorAll('a')).toHaveLength(2)
    expect(heard.settled).toHaveBeenCalledTimes(1)
    expect(heard.settled.mock.calls[0][0]).toMatchObject({
      status: 'Published',
      captions: {},
    })
    const asked = state.calls.length
    await later(60000)
    expect(state.calls).toHaveLength(asked)
  })

  it('a refused retry puts the row back with the reason', async () => {
    state.answers.state = server(LIVE, DEAD)
    state.answers.retry = refusal('No autorizado para esta sucursal.')
    await open()
    await tap(find('retry-IG Feed'))
    expect(row('IG Feed').dataset.estado).toBe('fallo')
    expect(
      row('IG Feed').querySelector('[role="alert"]').textContent,
    ).toContain('No autorizado para esta sucursal.')
    expect(find('retry-IG Feed')).not.toBe(null)
  })

  it('a text that was too long is corrected in the row before it goes', async () => {
    const long = {
      ...DEAD,
      caption: 'x'.repeat(2300),
      why: 'El texto es muy largo para Instagram.',
      fix_text: true,
      fix_settings: false,
    }
    state.answers.state = server(LIVE, long)
    state.answers.retry = server(LIVE, SENDING)
    await open()
    expect(find('retry-IG Feed').disabled).toBe(true)
    const field = find('text-IG Feed')
    field.value = 'Corto'
    field.dispatchEvent(new Event('input'))
    await flush()
    await tap(find('retry-IG Feed'))
    expect(made('retry')[0][1]).toEqual({
      name: 'SP-1',
      channel: 'IG Feed',
      caption: 'Corto',
    })
    state.answers.state = server(LIVE, OUT)
    await later(3000)
    expect(heard.settled.mock.calls[0][0].captions).toEqual({
      'IG Feed': 'Corto',
    })
  })

  it('someone who may not publish reads the reason and who to ask', async () => {
    state.answers.state = {
      ...server(LIVE, { ...DEAD, can_retry: false }),
      can_publish: false,
      can_set_up: false,
    }
    await open()
    expect(row('IG Feed').textContent).toContain('Pídele a un gestor de Redes')
    expect(row('IG Feed').querySelector('button')).toBe(null)
  })

  it('an expired key opens the settings and leaves the composer', async () => {
    state.answers.state = server(LIVE, DEAD)
    await open()
    await tap(find('open-settings'))
    expect(heard.leave).toHaveBeenCalled()
    expect(showSettings.value).toBe(true)
    expect(activeSettingsPage.value).toBe('Social (redes)')
  })

  it('a post that is out asks the server nothing', async () => {
    await open({ status: 'Published', channelStates: [LIVE] })
    expect(state.calls).toEqual([])
    expect(host.querySelector('a').textContent).toContain('Ver en Facebook')
  })

  it('stops asking once the composer closes', async () => {
    state.answers.state = server(LIVE, SENDING)
    await open()
    app.unmount()
    app = null
    const asked = state.calls.length
    await later(60000)
    expect(state.calls).toHaveLength(asked)
  })
})

describe('PublishStatusPanel on a post whose products ran out', () => {
  const HELD = {
    status: 'Scheduled',
    can_publish: true,
    channels: [{ channel: 'FB Feed', status: 'Pending', state: '' }],
    held: { why: 'Se agotó Funda azul.', back: false },
  }
  const form = {
    status: 'Scheduled',
    held: true,
    channelStates: [{ channel: 'FB Feed', status: 'Pending' }],
  }

  it('«Publicar igual» sends it', async () => {
    state.answers.state = HELD
    state.answers.publish_anyway = {
      ...HELD,
      held: null,
      channels: [{ channel: 'FB Feed', status: 'Pending', state: 'sending' }],
    }
    await open(form)
    expect(find('stock-hold').textContent).toContain('Se agotó Funda azul.')
    await tap(find('publish-anyway'))
    expect(made('publish_anyway')).toEqual([
      ['publish_anyway', { name: 'SP-1' }],
    ])
    expect(find('stock-hold')).toBe(null)
    expect(row('FB Feed').dataset.estado).toBe('enviando')
  })

  it('«Cambiar producto» searches as it types and changes on the second tap', async () => {
    state.answers.state = HELD
    state.answers.products = ({ query }) =>
      query
        ? [{ item: 'I-2', item_name: 'Funda roja', image: '/files/r.jpg' }]
        : [{ item: 'I-3', item_name: 'Mica', image: '' }]
    state.answers.change_product = { rewritten: false }
    await open(form)
    await tap(find('change-product'))
    expect(find('product-list').textContent).toContain('Mica')
    const field = find('product-search')
    field.value = 'roja'
    field.dispatchEvent(new Event('input'))
    await later(250)
    expect(made('products').at(-1)[1]).toEqual({ name: 'SP-1', query: 'roja' })
    expect(find('use-product').disabled).toBe(true)
    await tap(find('product-list').querySelector('button'))
    expect(made('change_product')).toEqual([])
    await tap(find('use-product'))
    expect(made('change_product')).toEqual([
      ['change_product', { name: 'SP-1', item: 'I-2' }],
    ])
    expect(heard.replaced).toHaveBeenCalled()
    expect(state.ok.mock.calls[0][0]).toContain('corrígelo')
  })

  it('an employee can change the product and reads who may publish it', async () => {
    state.answers.state = { ...HELD, can_publish: false }
    await open(form)
    expect(find('publish-anyway')).toBe(null)
    expect(find('change-product')).not.toBe(null)
    expect(find('stock-hold').textContent).toContain('Un gestor de Redes')
  })
})

describe('SocialStockHold', () => {
  const shops = [
    { name: 'Centro', shop_name: 'Centro', on: 0 },
    { name: 'Playa', shop_name: 'Playa', on: 1 },
  ]
  const control = (name) =>
    find(`stock-hold-${name}`).matches('[role="switch"]')
      ? find(`stock-hold-${name}`)
      : find(`stock-hold-${name}`).querySelector('[role="switch"]')

  it('turns one branch on the tap, and back when the server refuses', async () => {
    state.answers.stock_settings = {
      can_edit: true,
      shops: structuredClone(shops),
    }
    state.answers.set_stock_hold = { on: 1 }
    await mount(SocialStockHold)
    expect(control('Centro').getAttribute('aria-checked')).toBe('false')
    await tap(control('Centro'))
    expect(made('set_stock_hold')).toEqual([
      ['set_stock_hold', { shop: 'Centro', on: 1 }],
    ])
    expect(control('Centro').getAttribute('aria-checked')).toBe('true')
    state.answers.set_stock_hold = refusal('Solo un gestor de Redes puede.')
    await tap(control('Playa'))
    expect(control('Playa').getAttribute('aria-checked')).toBe('true')
    expect(host.textContent).toContain('Solo un gestor de Redes puede.')
  })

  it('stays out of the way on a server without the switch', async () => {
    state.answers.stock_settings = refusal('no existe')
    await mount(SocialStockHold)
    expect(find('social-stock-hold')).toBe(null)
  })
})
