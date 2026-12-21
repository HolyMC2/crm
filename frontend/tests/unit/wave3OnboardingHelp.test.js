import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { _resetSheetHistory } from '@/components/ui/sheetHistory'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  frappeRequest: vi.fn(),
  hoyAnswer: null,
  openAssistant: vi.fn(),
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    frappeRequest: (...args) => state.frappeRequest(...args),
    toast: { success: vi.fn(), error: vi.fn() },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              'data-variant': props.variant || 'subtle',
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
  }
})

vi.mock('@/composables/useHoy', async (importOriginal) => ({
  ...(await importOriginal()),
  loadHoy: async () => state.hoyAnswer,
}))

vi.mock('@/components/assistant/assistantDoor', async () => {
  const { ref } = await import('vue')
  return {
    assistantOn: ref(true),
    loadAssistant: async () => ({ openAssistant: state.openAssistant }),
  }
})

for (const name of [
  'NegocioSheet',
  'ProductoSheet',
  'InvitarSheet',
  'PrimerosPasosSheet',
])
  vi.doMock(`@/components/primeros/${name}.vue`, async () => {
    const { h } = await import('vue')
    return {
      __esModule: true,
      default: {
        props: ['open'],
        setup: (props) => () =>
          props.open ? h('section', { 'data-hoja': name }) : null,
      },
    }
  })

import { onboardingHero } from '@/composables/useHoy'
import OnboardingHero from '@/components/primeros/OnboardingHero.vue'
import MuelleHelpSheet from '@/components/shell/MuelleHelpSheet.vue'
import {
  closeHelpSheet,
  helpSheet,
  openHelpSheet,
  resetHelpSheetForTests,
} from '@/components/shell/helpDoor'

const SOURCE = {
  key: 'abordo.primeros_pasos',
  label: 'Primeros pasos',
  detail: '2 de 5 listos',
  count: 3,
  url: '/crm/hoy?paso=todos',
  rows: [
    {
      name: 'negocio',
      title: 'Completa los datos de tu negocio',
      detail: 'Falta: logo.',
      url: '/crm/hoy?paso=negocio',
    },
    {
      name: 'precios',
      title: 'Ponle precio a lo que vendes',
      detail: '3 artículos sin precio.',
      url: '/crm/productos/precios?vista=sin-precio',
    },
  ],
  action: { label: 'Ocultar', method: 'abordo.primeros_pasos.hoy.hide' },
}

let app, root, router

const translate = (text, values) =>
  String(text).replace(/{(\d+)}/g, (match, index) => values?.[index] ?? match)

async function flush(times = 6) {
  for (let i = 0; i < times; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

async function until(check, tries = 100) {
  for (let i = 0; i < tries && !check(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    await nextTick()
  }
  return check()
}

async function mountComponent(component, props = {}, path = '/hoy') {
  const page = { render: () => h('p', 'page') }
  router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      { path: '/hoy', name: 'Hoy', component: page },
      { path: '/empezar', name: 'Empezar', component: page },
      { path: '/productos/precios', name: 'Precios', component: page },
      { path: '/:rest(.*)*', component: page },
    ],
  })
  await router.push(path)
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  const emitted = []
  app = createApp({
    render: () =>
      h(component, {
        ...props,
        onHoja: (key) => emitted.push(['hoja', key]),
        onAll: () => emitted.push(['all']),
      }),
  })
  app.use(router)
  app.config.globalProperties.__ = translate
  window.__ = translate
  app.mount(root)
  await flush()
  return { emitted }
}

async function mountHoy(answer) {
  state.hoyAnswer = answer
  const { default: Hoy } = await import('@/pages/Hoy.vue')
  const page = { render: () => h('p', 'page') }
  router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      { path: '/hoy', name: 'Hoy', component: Hoy },
      { path: '/empezar', name: 'Empezar', component: page },
      { path: '/pendientes/:source/:name', name: 'Pendiente', component: page },
      { path: '/:rest(.*)*', component: page },
    ],
  })
  await router.push('/hoy')
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ render: () => h(RouterView) })
  app.use(router)
  app.config.globalProperties.__ = translate
  window.__ = translate
  app.mount(root)
  await flush(10)
}

beforeEach(() => {
  state.call.mockReset()
  state.call.mockResolvedValue({})
  state.frappeRequest.mockReset()
  state.frappeRequest.mockResolvedValue({})
  state.openAssistant.mockReset()
  state.hoyAnswer = null
  resetHelpSheetForTests()
  delete window.docoSupport
  window.__ = translate
})

afterEach(() => {
  vi.useRealTimers()
  app?.unmount()
  root?.remove()
  document.body.innerHTML = ''
  _resetSheetHistory()
  resetHelpSheetForTests()
  delete window.docoSupport
})

describe('Day-0 OnboardingHero on /crm/hoy', () => {
  it('computes progress and picks the first actionable open step', () => {
    const hero = onboardingHero({ available: true, sources: [SOURCE] })
    expect(hero).toMatchObject({
      openCount: 3,
      done: 2,
      total: 5,
      percent: 40,
      allHoja: 'todos',
      nextStep: {
        key: 'negocio',
        title: 'Completa los datos de tu negocio',
        hoja: 'negocio',
      },
    })
    expect(onboardingHero({ available: true, sources: [] })).toBeNull()
    expect(
      onboardingHero({
        available: true,
        sources: [{ ...SOURCE, count: 0 }],
      }),
    ).toBeNull()
  })

  it('renders progress bar, next-step CTA, View all steps and Quick setup link', async () => {
    const hero = onboardingHero({ available: true, sources: [SOURCE] })
    const { emitted } = await mountComponent(OnboardingHero, { hero })

    expect(
      root.querySelector('[data-testid="onboarding-hero-progress"]')
        .textContent,
    ).toContain('2 of 5 setup steps done')
    const bar = root.querySelector('[data-testid="onboarding-hero-bar"]')
    expect(bar.getAttribute('role')).toBe('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('2')
    expect(bar.getAttribute('aria-valuemax')).toBe('5')

    expect(
      root.querySelector('[data-testid="onboarding-hero-step-title"]')
        .textContent,
    ).toContain('Completa los datos de tu negocio')

    root.querySelector('[data-testid="onboarding-hero-cta"]').click()
    root.querySelector('[data-testid="onboarding-hero-all"]').click()
    expect(emitted).toEqual([['hoja', 'negocio'], ['all']])

    const quick = root.querySelector(
      '[data-testid="onboarding-hero-quick-setup"]',
    )
    expect(quick.tagName).toBe('A')
    expect(quick.getAttribute('href')).toContain('/empezar')
  })

  it('links directly to SPA route when next recommended step is a shell route', async () => {
    const hero = onboardingHero({
      available: true,
      sources: [{ ...SOURCE, rows: [SOURCE.rows[1]] }],
    })
    await mountComponent(OnboardingHero, { hero })
    const cta = root.querySelector('[data-testid="onboarding-hero-cta"]')
    expect(cta.tagName).toBe('A')
    expect(cta.getAttribute('href')).toContain(
      '/productos/precios?vista=sin-precio',
    )
  })

  it('suppresses "All clear" on Day 0 when setup steps are open and zero overdue items exist', async () => {
    await mountHoy({
      today: '2026-12-21',
      pendientes: {
        available: true,
        overdue: { count: { value: 0 }, rows: [] },
        today: { count: { value: 0 }, rows: [] },
      },
      agenda: { available: true, events: [] },
      continuar: { available: true, items: [], sources: [SOURCE] },
    })
    expect(
      await until(() =>
        root.querySelector('[data-testid="hoy-onboarding-hero"]'),
      ),
    ).toBeTruthy()
    expect(root.textContent).not.toContain('All clear:')

    root.querySelector('[data-testid="onboarding-hero-cta"]').click()
    expect(
      await until(() => root.querySelector('[data-hoja="NegocioSheet"]')),
    ).toBeTruthy()

    root.querySelector('[data-testid="onboarding-hero-all"]').click()
    expect(
      await until(() => root.querySelector('[data-hoja="PrimerosPasosSheet"]')),
    ).toBeTruthy()
  })

  it('hides OnboardingHero when there are urgent overdue items, and shows "All clear" once setup is done', async () => {
    await mountHoy({
      today: '2026-12-21',
      pendientes: {
        available: true,
        overdue: {
          count: { value: 2 },
          rows: [
            {
              doctype: 'ToDo',
              name: 'TD-1',
              title: 'Llamar cliente',
              due_date: '2026-12-19',
            },
          ],
        },
        today: { count: { value: 0 }, rows: [] },
      },
      agenda: { available: true, events: [] },
      continuar: { available: true, items: [], sources: [SOURCE] },
    })
    await flush(10)
    expect(root.querySelector('[data-testid="hoy-onboarding-hero"]')).toBeNull()

    app.unmount()
    root.remove()
    await mountHoy({
      today: '2026-12-21',
      pendientes: {
        available: true,
        overdue: { count: { value: 0 }, rows: [] },
        today: { count: { value: 0 }, rows: [] },
      },
      agenda: { available: true, events: [] },
      continuar: { available: true, items: [], sources: [] },
    })
    expect(await until(() => root.textContent.includes('All clear:'))).toBe(
      true,
    )
    expect(root.querySelector('[data-testid="hoy-onboarding-hero"]')).toBeNull()
  })
})

describe('Native MuelleHelpSheet', () => {
  it('loads screen_guide on open, debounces search_help, and displays trap cards & wiki guides', async () => {
    vi.useFakeTimers()
    state.frappeRequest.mockResolvedValue({
      url: 'https://docs.example.com/crm/hoy',
    })
    state.call.mockImplementation(async (method, args) => {
      if (method === 'doco.docoutils.support_traps.search_help') {
        if (args?.query === 'timbres') {
          return {
            traps: [
              {
                name: 'TRAP-1',
                trap_key: 'sin_timbres',
                symptom_es: 'No se puede timbrar factura',
                root_cause: 'Te quedaste sin timbres activos.',
                fix_steps_es: '1. Ve a Mi cuenta\n2. Compra un paquete',
                manual_url: 'https://docs.example.com/timbres',
              },
            ],
            wiki: [
              {
                title: 'Guía de timbres prepago',
                route: 'https://docs.example.com/manual/timbres',
              },
            ],
          }
        }
        return { traps: [], wiki: [] }
      }
      return {}
    })

    openHelpSheet()
    await mountComponent(MuelleHelpSheet, {}, '/hoy')
    await vi.runAllTimersAsync()
    await flush()

    expect(state.frappeRequest).toHaveBeenCalledWith({
      url: 'doco.docoutils.support_traps.screen_guide',
      method: 'GET',
      params: { context_type: 'SPA Route', context_key: '/crm/hoy' },
    })
    const guideLink = document.querySelector(
      '[data-testid="help-screen-guide-link"]',
    )
    expect(guideLink).not.toBeNull()
    expect(guideLink.getAttribute('href')).toBe(
      'https://docs.example.com/crm/hoy',
    )

    const input = document.querySelector('[data-testid="help-search-input"]')
    input.value = 'timbres'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    // Not called yet before debounce settles.
    expect(
      state.call.mock.calls.filter(
        ([m, a]) =>
          m === 'doco.docoutils.support_traps.search_help' &&
          a?.query === 'timbres',
      ),
    ).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(260)
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.support_traps.search_help',
      { query: 'timbres' },
    )
    const trap = document.querySelector('[data-testid="help-trap-card"]')
    expect(trap.textContent).toContain('No se puede timbrar factura')
    expect(trap.textContent).toContain('Te quedaste sin timbres activos.')
    const wikiLink = document.querySelector('[data-testid="help-wiki-link"]')
    expect(wikiLink.textContent).toContain('Guía de timbres prepago')
    expect(wikiLink.getAttribute('href')).toBe(
      'https://docs.example.com/manual/timbres',
    )
  })

  it('handles missing endpoints gracefully and runs Report, My reports, and Ask assistant actions', async () => {
    const openReport = vi.fn()
    const openReports = vi.fn()
    window.docoSupport = { openReport, openReports }
    state.frappeRequest.mockRejectedValue(new Error('404'))
    state.call.mockRejectedValue(new Error('endpoint unavailable'))

    openHelpSheet()
    await mountComponent(MuelleHelpSheet, {}, '/ventas')
    await flush(8)

    expect(
      document.querySelector('[data-testid="help-screen-guide"]'),
    ).toBeNull()
    expect(
      document.querySelector('[data-testid="help-search-unavailable"]'),
    ).not.toBeNull()

    document.querySelector('[data-testid="help-action-report"]').click()
    await flush()
    expect(helpSheet.open).toBe(false)
    expect(openReport).toHaveBeenCalledTimes(1)

    openHelpSheet()
    await flush()
    document.querySelector('[data-testid="help-action-reports"]').click()
    await flush()
    expect(helpSheet.open).toBe(false)
    expect(openReports).toHaveBeenCalledTimes(1)

    openHelpSheet()
    await flush()
    document.querySelector('[data-testid="help-action-assistant"]').click()
    await flush()
    expect(helpSheet.open).toBe(false)
    expect(state.openAssistant).toHaveBeenCalledTimes(1)
    closeHelpSheet()
  })
})
