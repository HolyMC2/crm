// «Hoy llegó» on Hoy (doco assistant/ronda/entradas.hoy_llego): the morning
// brief's «what came in» block and the same cards. The view keeps /crm links
// inside the app, the card hides where there is nothing of the person's, and a
// tap runs the round's own «Hacerlo» / «Mañana» and reads the card again.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toast: vi.fn(),
  error: vi.fn(),
  apps: new Set(['doco']),
  load: () => Promise.resolve(),
}))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    toast: {
      success: (...args) => state.toast(...args),
      error: (...args) => state.error(...args),
    },
    Button: {
      props: ['label', 'loading'],
      setup:
        (p, { attrs }) =>
        () =>
          h('button', { ...attrs }, p.label),
    },
  }
})
vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  return {
    RouterLink: {
      props: ['to'],
      setup:
        (p, { slots, attrs }) =>
        () =>
          h('a', { ...attrs, 'data-to': p.to }, slots.default?.()),
    },
  }
})
vi.mock('@/utils/crmCapabilities', () => ({
  hasApp: (name) => state.apps.has(name),
  loadCapabilities: () => state.load(),
}))
vi.mock('@/components/hoy/HoySection.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['title', 'count', 'skeleton'],
      setup:
        (p, { slots, attrs }) =>
        () =>
          h('section', { ...attrs }, [
            h('h2', p.title),
            h('span', { 'data-count': '' }, p.count),
            slots.default?.(),
          ]),
    },
  }
})

import HoyLlego from '@/components/hoy/HoyLlego.vue'
import { HOY_LLEGO_METHOD, hoyLlegoView } from '@/utils/hoyLlego'

globalThis.__ ??= (text, args = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, index) => args[index] ?? '')

const ANSWER = {
  available: true,
  lineas: [
    {
      clave: 'correo',
      icono: '📬',
      texto: 'Correo: 3 por atender, 2 de dinero',
      url: '/crm/correo?cubeta=action',
    },
    {
      clave: 'cfdi',
      icono: '🧾',
      texto: 'CFDI: 4 descargados del SAT · 2 esperan su lugar en los libros',
      url: '/crm/archivos?view=huecos_fiscales&kind=sin_compra',
    },
  ],
  tarjetas: [
    {
      name: 'HLZ-1',
      title:
        'CFDI de Papelería Sol por $1,160.00 espera su lugar en los libros',
      detail: 'Del 2026-12-04 · Es Purchase Invoice PINV-1',
      url: '/crm/archivos?view=huecos_fiscales&kind=sin_compra',
      action_label: 'Ligarlo',
      card: true,
      nivel: 'hoy',
    },
    {
      name: 'HLZ-2',
      title: 'No ha llegado el estado de cuenta de BBVA de noviembre',
      detail: '',
      url: '/crm/bancos/cuenta/BBVA',
      action_label: 'Ya lo vi',
      card: false,
      nivel: 'urgente',
    },
  ],
  hacer: 'doco.docoutils.assistant.ronda.api.hoy_hacer',
  manana: 'doco.docoutils.assistant.ronda.api.hoy_manana',
}

let app
let host
const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
async function mount() {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(HoyLlego) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  await flush()
}
const $ = (sel) => host.querySelector(sel)
const $$ = (sel) => [...host.querySelectorAll(sel)]

afterEach(() => {
  app?.unmount()
  host?.parentNode?.removeChild(host)
  state.call.mockReset()
  state.toast.mockReset()
  state.error.mockReset()
  state.apps = new Set(['doco'])
  state.load = () => Promise.resolve()
})

describe('hoyLlegoView', () => {
  it('keeps /crm links inside the app with the return to Hoy', () => {
    const view = hoyLlegoView(ANSWER)
    expect(view.lines[0].to).toBe(
      '/correo?cubeta=action&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
    )
    expect(view.lines[0].icon).toBe('lucide-mail')
    expect(view.cards.map((c) => [c.name, c.acts, c.urgent])).toEqual([
      ['HLZ-1', true, false],
      ['HLZ-2', false, true],
    ])
  })

  it('is nothing when the person has nothing here', () => {
    expect(hoyLlegoView({ available: false })).toBeNull()
    expect(
      hoyLlegoView({ available: true, lineas: [], tarjetas: [] }),
    ).toBeNull()
    expect(hoyLlegoView(null)).toBeNull()
  })
})

describe('the Hoy card', () => {
  it('shows the same lines and cards as the brief', async () => {
    state.call.mockResolvedValueOnce(ANSWER)
    await mount()
    expect(state.call).toHaveBeenCalledWith(HOY_LLEGO_METHOD)
    expect($('[data-hoy-llego-linea="correo"]').textContent).toContain(
      '3 por atender',
    )
    expect($('[data-hoy-llego-linea="cfdi"]').getAttribute('data-to')).toBe(
      '/archivos?view=huecos_fiscales&kind=sin_compra&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
    )
    expect($$('[data-hoy-llego-tarjeta]').length).toBe(2)
    expect($('[data-count]').textContent).toBe('2')
  })

  it('«Hacerlo» runs the card and reads it again', async () => {
    state.call.mockResolvedValueOnce(ANSWER)
    await mount()
    state.call.mockResolvedValueOnce({ ok: true, message: 'Quedó ligado' })
    state.call.mockResolvedValueOnce({
      ...ANSWER,
      tarjetas: ANSWER.tarjetas.slice(1),
    })
    $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-hacer]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(ANSWER.hacer, { name: 'HLZ-1' })
    expect(state.toast).toHaveBeenCalledWith('Quedó ligado')
    expect($$('[data-hoy-llego-tarjeta]').length).toBe(1)
  })

  it('«Mañana» puts it off; a refusal says why', async () => {
    state.call.mockResolvedValueOnce(ANSWER)
    await mount()
    state.call.mockResolvedValueOnce({ ok: false, message: 'Ya no es tuyo' })
    state.call.mockResolvedValueOnce(ANSWER)
    $('[data-hoy-llego-tarjeta="HLZ-2"] [data-hoy-llego-manana]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(ANSWER.manana, { name: 'HLZ-2' })
    expect(state.error).toHaveBeenCalledWith('Ya no es tuyo')
  })

  it('a fresh load waits for the list of apps before it asks', async () => {
    // Hoy mounts before the shell knows which apps the site runs
    state.apps = new Set()
    state.load = () =>
      new Promise((resolve) =>
        setTimeout(() => {
          state.apps = new Set(['doco'])
          resolve()
        }, 0),
      )
    state.call.mockResolvedValueOnce(ANSWER)
    await mount()
    expect(state.call).toHaveBeenCalledWith(HOY_LLEGO_METHOD)
    expect($('[data-hoy-llego-linea="correo"]')).not.toBeNull()
  })

  it('stays away on a site without doco, and when there is nothing', async () => {
    state.apps = new Set()
    await mount()
    expect(state.call).not.toHaveBeenCalled()
    expect($('[data-hoy-llego]')).toBeNull()
    app.unmount()
    host.remove()
    state.apps = new Set(['doco'])
    state.call.mockResolvedValueOnce({ available: false })
    await mount()
    expect($('[data-hoy-llego]')).toBeNull()
  })
})
