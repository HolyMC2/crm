// «Cómo me avisan»: the test says how late this phone showed it, now or locked,
// and the page shows only what the business has.
import { createApp } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { answers, call, toast, pushState } = vi.hoisted(() => ({
  answers: {},
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  pushState: { value: 'on' },
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call,
    toast,
    Button: {
      props: ['label'],
      setup: (props) => () => h('button', props.label),
    },
  }
})
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const box = {
    setup:
      (_, { slots }) =>
      () =>
        h('div', slots.default?.()),
  }
  const named = {
    props: ['label', 'title'],
    setup: (props) => () => h('button', props.label || props.title),
  }
  return {
    AppBar: named,
    BottomSheet: box,
    EmptyState: named,
    Fab: named,
    ListGroup: box,
    StatusChip: named,
    Switch: named,
  }
})
vi.mock('@/components/asistente/ChipRow.vue', () => ({
  default: { props: ['options'], template: '<i />' },
}))
vi.mock('@/components/assistant/useAssistant', () => ({
  openAssistant: vi.fn(),
}))
vi.mock('@/composables/breakpoint', async () => ({
  isMobile: (await import('vue')).ref(true),
}))
vi.mock('@/composables/shellInstall', async () => ({
  installApp: vi.fn(),
  installAvailable: (await import('vue')).ref(false),
  watchInstallPrompt: vi.fn(),
}))
vi.mock('@/composables/push', async () => {
  const { ref } = await import('vue')
  return {
    disablePush: vi.fn(),
    enablePush: vi.fn(),
    freshSubscription: async () => ({ endpoint: 'https://push/this' }),
    pushBusy: ref(false),
    pushState: ref(pushState.value),
    refreshPushState: vi.fn(),
  }
})

import ComoMeAvisan from '@/pages/ComoMeAvisan.vue'
import { refreshPushState } from '@/composables/push'

const PAGE = {
  disponible: true,
  canales: { Push: true, WhatsApp: true, Telegram: false, Email: false },
  hay: { Push: true, WhatsApp: true },
  canal: 'WhatsApp',
  siguiente: 'WhatsApp',
  origen: 'negocio',
  ligado: { WhatsApp: true },
  espera_minutos: 10,
  silencio: 'sin',
  recientes: [],
}

function answer(method, value) {
  answers[method] = value
}

let app = null
let root = null

// the promises already under way, without moving the clock
const settle = () => vi.advanceTimersByTimeAsync(0)

async function open() {
  root = document.createElement('div')
  app = createApp(ComoMeAvisan)
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  await settle()
}

const find = (selector) => root.querySelector(selector)
const verdict = () => find('[data-como-prueba]')
const steps = () => root.querySelectorAll('[data-como-prueba-pasos] li')
const press = (key) => {
  find(`[data-como-${key}]`).click()
  return settle()
}
const asked = (method) => call.mock.calls.filter(([m]) => m.endsWith(method))

beforeEach(() => {
  vi.useFakeTimers()
  for (const key of Object.keys(answers)) delete answers[key]
  answer('mi_pagina', PAGE)
  answer('probar', { ok: true, prueba: 'n1' })
  call.mockReset().mockImplementation(async (method) => {
    const found = answers[method.split('.').pop()]
    return typeof found === 'function' ? found() : found
  })
  toast.success.mockReset()
  toast.error.mockReset()
  refreshPushState.mockClear()
})
afterEach(() => {
  app.unmount()
  vi.useRealTimers()
})

describe('«Mándame una prueba»', () => {
  it('says how long this phone took, by its own receipt', async () => {
    let asks = 0
    answer('arrivals', () => [
      { este: false, ms: 300 },
      { este: true, ms: (asks += 1) > 1 ? 1100 : null },
    ])
    await open()
    await press('probar')
    expect(verdict().dataset.paso).toBe('sending')
    await vi.advanceTimersByTimeAsync(800)
    expect(verdict().textContent).toContain('It arrived in 1 s')
    expect(asked('arrivals')[0][1]).toEqual({
      notice: 'n1',
      endpoint: 'https://push/this',
    })
    expect(toast.success).not.toHaveBeenCalled()
    expect(steps()).toHaveLength(0)
  })

  it('says this phone has not shown it, and what to do', async () => {
    answer('arrivals', [{ este: true, ms: null }])
    await open()
    await press('probar')
    await vi.advanceTimersByTimeAsync(21000)
    expect(verdict().textContent).toContain('This phone has not shown it')
    expect(steps().length).toBeGreaterThan(0)
  })

  it('locked: waits for it to leave, and says how late the phone was', async () => {
    let waits = 3
    answer('arrivals', [{ este: true, ms: 900 }])
    answer('prueba_bloqueado', () =>
      (waits -= 1) > 0 ? { espera: 60 } : { ok: true, prueba: 'n2' },
    )
    await open()
    await press('probar')
    await vi.advanceTimersByTimeAsync(100)
    answer('arrivals', [{ este: true, ms: 156000 }])
    await press('prueba-bloqueado')
    expect(asked('probar').at(-1)[1]).toEqual({ bloqueado: 1 })
    expect(verdict().dataset.paso).toBe('lock')
    await vi.advanceTimersByTimeAsync(6000)
    expect(asked('arrivals').at(-1)[1].notice).toBe('n2')
    expect(verdict().textContent).toContain('It arrived 2 min 36 s late')
    expect(steps().length).toBeGreaterThan(0)
  })

  it('only the ntfy app took it: says it was sent, claims nothing', async () => {
    answer('probar', { ok: true, prueba: null })
    await open()
    await press('probar')
    expect(verdict()).toBeNull()
    expect(toast.success).toHaveBeenCalledTimes(1)
  })
})

describe('a business without phone notifications or WhatsApp', () => {
  it('shows no switch for what it does not have and names no channel of it', async () => {
    answer('mi_pagina', {
      ...PAGE,
      canales: { Push: false, WhatsApp: false, Telegram: false, Email: false },
      hay: { Push: false, WhatsApp: false },
      siguiente: 'None',
      ligado: { WhatsApp: false },
      whatsapp: null,
    })
    await open()
    expect(find('[data-como-push]')).toBeNull()
    expect(refreshPushState).not.toHaveBeenCalled()
    expect(find('[data-como-whatsapp]')).toBeNull()
    expect(find('[data-como-sin-ligar]')).toBeNull()
    expect(find('[data-como-linea]').textContent.trim()).toBe(
      'When you do not see a notice, it waits for you in Muelle.',
    )
  })
})

describe('a phone that held the test', () => {
  const customers = {
    encendido: true,
    activo: true,
    canal: 'WhatsApp',
    espera_minutos: 10,
    horas: '',
    turno: false,
  }
  const held = async (page) => {
    answer('mi_pagina', { ...PAGE, whatsapp: { numero: true }, ...page })
    answer('arrivals', [{ este: true, ms: 168000 }])
    await open()
    await press('probar')
    await vi.advanceTimersByTimeAsync(800)
  }
  const offer = () => find('[data-como-prueba-oferta]')

  it('says its steps may not be enough, and that the customers’ messages come by WhatsApp', async () => {
    await held({ clientes: customers })
    expect(find('[data-como-prueba-alcance]')).not.toBeNull()
    expect(offer().textContent).toContain('reach you by WhatsApp')
    expect(offer().querySelector('button')).toBeNull()
  })

  it('turns it on, or links the number, right there', async () => {
    await held({ clientes: { ...customers, activo: false } })
    answer('guardar_clientes', { ...PAGE, clientes: customers })
    offer().querySelector('button').click()
    await settle()
    expect(asked('guardar_clientes')[0][1]).toEqual({ activo: 1 })
    expect(offer().textContent).toContain('reach you by WhatsApp')
    app.unmount()
    await held({ clientes: { ...customers, canal: '' } })
    answer('whatsapp_enlace', { url: '#wa', minutos: 30 })
    offer().querySelector('button').click()
    await settle()
    expect(asked('whatsapp_enlace')).toHaveLength(1)
  })

  it('shows no switch while the business has it off, and says who turns it on', async () => {
    await held({ clientes: { encendido: false } })
    expect(find('[data-como-clientes]')).toBeNull()
    expect(offer().textContent).toContain('Whoever runs the business')
  })
})
