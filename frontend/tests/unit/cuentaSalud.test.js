import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  availabilityView,
  dayRows,
  daysSummary,
  durationWords,
  failureRows,
  findingRows,
  healthView,
  maintenanceText,
  percentText,
  quietFailuresText,
  shortDay,
  speedView,
  statusView,
  storageView,
  whenText,
} from '@/components/cuenta/salud'
import { createPagos } from '@/components/cuenta/pagos'
import CuentaResumen from '@/components/cuenta/CuentaResumen.vue'
import Cuenta from '@/pages/Cuenta.vue'
import { shellBoot } from '@/composables/muelleShell'
import {
  backupOwner,
  backupsOn,
  backupsView,
  holdText,
  keepHour,
  linkUntil,
  linkView,
  offsiteText,
  readyText,
  sizeText,
  staleText,
  withBackupCopy,
} from '@/components/cuenta/respaldos'
import CuentaTienda from '@/components/cuenta/CuentaTienda.vue'
import {
  ladderRows,
  stampsAction,
  stampsQuoteView,
  stampsRow,
  startingPackage,
} from '@/components/cuenta/timbres'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  read: vi.fn(),
  seam: vi.fn(),
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuentaSalud: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state.call(...args),
          toast: state.toast,
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled || props.loading,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      cuentaRespaldos: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(),
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme', 'href'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                props.href
                  ? h(
                      'a',
                      { href: props.href, 'data-testid': attrs['data-testid'] },
                      props.label,
                    )
                  : h(
                      'button',
                      {
                        disabled: props.disabled || props.loading,
                        'data-testid': attrs['data-testid'],
                        onClick: () => emit('click'),
                      },
                      props.label,
                    ),
          },
        }
      },
      cuentaTimbres: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(async () => ({})),
          toast: {
            success: (...args) => state3.toast(...args),
            error: vi.fn(),
          },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuentaSalud: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        h(
                          'p',
                          { 'data-testid': 'sheet-subtitle' },
                          props.subtitle,
                        ),
                        slots.default?.(),
                      ],
                    )
                  : null,
          },
        }
      },
      cuentaRespaldos: async (importOriginal) => {
        // renderSlot keys each branch of a conditional slot, as <slot> does.
        const { h, renderSlot } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            emits: ['update:open'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        renderSlot(slots, 'default'),
                        renderSlot(slots, 'actions'),
                      ],
                    )
                  : null,
          },
        }
      },
      cuentaTimbres: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        slots.default?.(),
                        slots.actions?.(),
                      ],
                    )
                  : null,
          },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/cuenta/api', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuentaSalud: async (importOriginal) => ({
        ...(await importOriginal()),
        read: (...args) => state.read(...args),
        seam: (...args) => state.seam(...args),
        exportStatus: async () => ({ export: null, can_request: true }),
      }),
      cuentaRespaldos: async (importOriginal) => ({
        ...(await importOriginal()),
        seam: (...args) => state2.seam(...args),
        mutate: (...args) => state2.mutate(...args),
        exportStatus: (...args) => state2.exportStatus(...args),
      }),
      cuentaTimbres: async (importOriginal) => ({
        ...(await importOriginal()),
        read: (...args) => state3.read(...args),
        mutate: (...args) => state3.mutate(...args),
        seam: (...args) => state3.seam(...args),
      }),
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({
  seam: vi.fn(),
  mutate: vi.fn(),
  exportStatus: vi.fn(),
}))

const state3 = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  seam: vi.fn(),
  toast: vi.fn(),
  // The sheet's scrolling box (null: nothing scrolls, as in happy-dom).
  box: null,
}))

vi.mock('@/utils/scrollWithin', async (importOriginal) => ({
  ...(await importOriginal()),
  scrollParent: () => state3.box,
}))

// Mi cuenta › Resumen's «Salud de tu sistema» (capability «health», Boat
// site_health through miplan.call): the status line, the 30-day availability
// («still measuring» with too few days), the speed range 95 of 100 pages open
// in, one bar per day, the failures in the site's clock with how long each
// lasted, storage, the next planned maintenance and the owner's findings, each
// with the button that opens its screen. Without the capability, or with Boat
// answering «disabled», nothing shows; a failed read is one quiet line with
// «Volver a intentar», never a toast. Nothing Boat may add reaches the screen.
describe('cuentaSalud', () => {
  beforeAll(() => useStubs('cuentaSalud'))

  // 2026-11-12 10:00 in a site at -05:00.
  const NOW = new Date('2026-11-12T15:00:00Z')

  const DAYS = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 9, 14 + i))
    return d.toISOString().slice(0, 10)
  })

  function answer(over = {}) {
    return {
      ok: true,
      window_days: 30,
      status: { state: 'ok', title: null, since: null },
      availability: { pct: 99.8, sampled_days: 30, measuring: false },
      speed: { under_ms: 1000, over_ms: null, samples: 6000, measuring: false },
      days: DAYS.map((day) => ({
        day,
        state:
          day === '2026-11-09' ? 'down' : day === '2026-11-03' ? 'slow' : 'ok',
      })),
      incidents: {
        tracked: true,
        items: [
          {
            id: 'f00d',
            kind: 'outage',
            title: 'Tu sistema no abre',
            status: 'resolved',
            started_at: '2026-11-09T10:00:00-05:00',
            resolved_at: '2026-11-09T10:45:00-05:00',
            minutes: 45,
            cell: 'cell-9',
            alertname: 'TenantSiteDown',
          },
        ],
      },
      storage: { used_gb: 5, allowance_gb: 6, pct: 83 },
      maintenance: null,
      findings: [
        { kind: 'storage_high', act: 'plans', pct: 83 },
        { kind: 'overdue_invoice', act: 'pay', count: 1, amount_mxn: 499 },
        {
          kind: 'card_expiring',
          act: 'card',
          when: 'next_month',
          last4: '4242',
        },
      ],
      host: 'cell-9.internal',
      ...over,
    }
  }

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function find(selector) {
    for (let i = 0; i < 400; i++) {
      const found = document.querySelector(selector)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return null
  }

  const button = (text, scope = document) =>
    [...scope.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  let app, root

  beforeEach(() => {
    state.read.mockReset()
    state.seam.mockReset()
    state.call.mockReset()
    for (const fn of Object.values(state.toast)) fn.mockReset()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    state.read.mockImplementation(async (fn) =>
      fn === 'payment_methods' ? { ok: true, cards: [] } : [],
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    shellBoot.value = null
  })

  describe('the words', () => {
    it('availability: Boat’s floored figure, or still measuring', () => {
      expect(percentText(99.9)).toBe('99.9\u00a0%')
      expect(percentText(100)).toBe('100\u00a0%')
      expect(
        availabilityView({ pct: 99.9, sampled_days: 30, measuring: false }),
      ).toEqual({
        measuring: false,
        text: 'Available 99.9\u00a0% in the last 30 days',
        sub: '',
      })
      expect(
        availabilityView({ pct: 97.5, sampled_days: 12, measuring: false }).sub,
      ).toBe('Counted on the 12 days we checked.')
      for (const a of [
        { pct: null, sampled_days: 2, measuring: true },
        { pct: 100, sampled_days: 2, measuring: true },
        null,
      ])
        expect(availabilityView(a).text).toBe(
          'We are still measuring your system',
        )
    })

    it('speed: the range bound in the owner’s words, never milliseconds', () => {
      expect(durationWords(50)).toBe('a tenth of a second')
      expect(durationWords(100)).toBe('a tenth of a second')
      expect(durationWords(250)).toBe('a quarter of a second')
      expect(durationWords(500)).toBe('half a second')
      expect(durationWords(1000)).toBe('1 second')
      expect(durationWords(2500)).toBe('2.5 seconds')
      expect(durationWords(5000)).toBe('5 seconds')
      expect(durationWords(null)).toBe('')
      const under = speedView({ under_ms: 1000, measuring: false })
      expect(under.text).toBe('Most pages open in under 1 second')
      expect(under.sub).toContain('95 of every 100 pages')
      expect(under.sub).toContain('measured in ranges')
      expect(speedView({ over_ms: 5000, measuring: false }).text).toBe(
        'Many pages take more than 5 seconds to open',
      )
      expect(speedView({ measuring: true, samples: 3 }).text).toBe(
        'Not enough visits yet to measure the speed',
      )
      expect(
        JSON.stringify(speedView({ under_ms: 250, measuring: false })),
      ).not.toMatch(/\bms\b|250/)
    })

    it('the strip: a bar per day, unknown states as no data, and its words', () => {
      const rows = dayRows([
        { day: '2026-11-09', state: 'down' },
        { day: '2026-11-10', state: 'weird' },
        { day: 'nope', state: 'ok' },
        { day: '2026-11-11', state: 'slow' },
        { day: '2026-11-12', state: 'ok' },
      ])
      expect(rows.map((r) => r.state)).toEqual(['down', 'none', 'slow', 'ok'])
      expect(rows[0].label).toBe('9 de noviembre: With a failure')
      expect(daysSummary(rows)).toBe(
        'Last 4 days: 1 day fine, 1 slow, 1 with a failure, 1 without data',
      )
      expect(shortDay('2026-10-14')).toMatch(/^14 oct/)
      expect(daysSummary([])).toBe('')
    })

    it('times in the site’s clock, whatever the browser’s', () => {
      expect(whenText('2026-11-09T10:00:00-05:00', NOW)).toBe(
        '9 de noviembre at 10:00',
      )
      expect(whenText('2026-11-12T09:20:00-05:00', NOW)).toBe('Today at 9:20')
      expect(whenText('2026-11-12T01:05:00-05:00', NOW)).toBe('Today at 1:05')
      // 03:00 UTC on the 12th is still the 11th at the site.
      const late = new Date('2026-11-12T03:00:00Z')
      expect(whenText('2026-11-11T21:00:00-05:00', late)).toBe('Today at 21:00')
      expect(whenText('', NOW)).toBe('')
    })

    it('the status line', () => {
      expect(statusView({ state: 'ok' }, NOW)).toEqual({
        state: 'ok',
        tone: 'ok',
        text: 'Working well',
        sub: '',
      })
      const down = statusView(
        {
          state: 'down',
          title: 'Tu sistema no abre',
          since: '2026-11-12T09:20:00-05:00',
        },
        NOW,
      )
      expect(down.text).toBe('Failing now')
      expect(down.sub).toBe('Tu sistema no abre. Since 9:20')
      expect(statusView({ state: 'down' }, NOW).sub).toBe(
        'Your system is not answering right now.',
      )
      expect(statusView({ state: 'slow' }, NOW)).toMatchObject({
        text: 'Slow today',
        tone: 'warn',
        sub: 'Some pages take longer than usual today.',
      })
      expect(statusView({ state: 'off' }, NOW)).toBeNull()
      expect(statusView(null, NOW)).toBeNull()
    })

    it('storage and the planned maintenance', () => {
      expect(storageView({ used_gb: 5, allowance_gb: 6, pct: 83 })).toEqual({
        text: '5 of 6 GB',
        pct: 83,
        warn: true,
      })
      expect(
        storageView({ used_gb: 12.4, allowance_gb: null, pct: null }),
      ).toEqual({ text: '12.4 GB, no limit', pct: null, warn: false })
      expect(
        storageView({ used_gb: 13.8, allowance_gb: 15, pct: 92 }).text,
      ).toBe('13.8 of 15 GB')
      expect(storageView(null)).toBeNull()
      expect(maintenanceText({ at: '2026-11-14T04:00:00-05:00' }, NOW)).toMatch(
        /^Scheduled maintenance: 14 de noviembre at 4:00\. /,
      )
      expect(maintenanceText(null, NOW)).toBe('')
    })

    it('findings: each with its sentence and step, the serious ones first', () => {
      const rows = findingRows(
        [
          { kind: 'storage_high', act: 'plans', pct: 83 },
          { kind: 'stamps_high', act: 'addons', used: 85, included: 100 },
          { kind: 'seats_full', act: 'seats', which: 'users', used: 3, cap: 3 },
          {
            kind: 'seats_full',
            act: 'seats',
            which: 'sucursales',
            used: 1,
            cap: 1,
          },
          {
            kind: 'card_expiring',
            act: 'card',
            when: 'this_month',
            last4: '004242',
          },
          {
            kind: 'wallet_short',
            act: 'topup',
            reason: 'stamps',
            balance_mxn: 2.5,
            need_mxn: 3.5,
          },
          {
            kind: 'wallet_short',
            act: 'topup',
            reason: 'airtime',
            balance_mxn: 80,
            days_left: 2,
          },
          { kind: 'overdue_invoice', act: 'pay', count: 2, amount_mxn: 998 },
          { kind: 'something_new', act: 'pay' },
        ],
        { capabilities: [] },
      )
      expect(rows.map((r) => [r.level, r.act, r.text])).toEqual([
        [
          'bad',
          'topup',
          'Your balance ($2.50) does not cover the next stamp beyond your package ($3.50).',
        ],
        [
          'bad',
          'topup',
          'At this pace your balance covers 2 more days of airtime.',
        ],
        ['bad', 'pay', '2 invoices are overdue, $998.00 in total.'],
        [
          'warn',
          'plans',
          'Your storage is at 83\u00a0% of what your plan includes.',
        ],
        [
          'warn',
          'addons',
          'You have used 85 of the 100 stamps in your package this month.',
        ],
        ['warn', 'plans', 'You use all 3 users of your plan.'],
        ['warn', 'plans', 'You use the one register of your plan.'],
        ['warn', 'card', 'Your card ending in 4242 expires this month.'],
      ])
      // With Boat's users and cajas on, the step lands on them.
      const seats = findingRows(
        [{ kind: 'seats_full', which: 'users', cap: 3 }],
        { capabilities: ['seats'] },
      )
      expect(seats[0]).toMatchObject({
        act: 'seats',
        cta: 'See users and registers',
      })
      expect(
        findingRows(
          [{ kind: 'card_expiring', when: 'expired', last4: '4242' }],
          {},
        )[0],
      ).toMatchObject({
        level: 'bad',
        text: 'Your card ending in 4242 has expired.',
      })
      expect(findingRows(null, {})).toEqual([])
    })

    it('the whole view reads nothing Boat may add', () => {
      const view = healthView(answer(), {}, NOW)
      expect(view.failures).toEqual([
        {
          id: 'f00d',
          open: false,
          tone: 'ok',
          title: 'Tu sistema no abre',
          when: '9 de noviembre at 10:00',
          lasted: 'It lasted about 45 minutes.',
        },
      ])
      expect(view.review).toBe('You have 3 things to review')
      expect(JSON.stringify(view)).not.toMatch(/cell-9|TenantSiteDown|internal/)
      expect(healthView({ ok: false, reason: 'disabled' }, {}, NOW)).toBeNull()
      expect(healthView(null, {}, NOW)).toBeNull()
    })

    it('an open failure reads like the status line: red failing, amber slow', () => {
      const open = (kind) => ({
        id: kind,
        kind,
        title: 'Aviso',
        status: 'open',
        started_at: '2026-11-12T09:05:00-05:00',
        resolved_at: null,
      })
      const rows = failureRows(
        { items: [open('outage'), open('degraded'), open('something_new')] },
        NOW,
      )
      expect(rows.map((r) => [r.open, r.tone, r.when, r.lasted])).toEqual([
        [true, 'bad', 'Today at 9:05', 'We are working on it.'],
        [true, 'warn', 'Today at 9:05', 'We are working on it.'],
        [true, 'bad', 'Today at 9:05', 'We are working on it.'],
      ])
    })

    it('red days no notice covered are said beside the failures', () => {
      expect(quietFailuresText(1)).toBe('Our checks found failures on 1 day.')
      expect(quietFailuresText(2)).toBe('Our checks found failures on 2 days.')
      expect(quietFailuresText(1, true)).toBe(
        'Our checks also found failures on 1 more day.',
      )
      expect(quietFailuresText(3, true)).toBe(
        'Our checks also found failures on 3 more days.',
      )
      for (const n of [0, -1, null, undefined, 'x', NaN])
        expect(quietFailuresText(n)).toBe('')
      const quiet = healthView(
        answer({
          incidents: { tracked: true, items: [], unannounced_down_days: 1 },
        }),
        {},
        NOW,
      )
      expect(quiet.failures).toEqual([])
      expect(quiet.quietFailures).toBe('Our checks found failures on 1 day.')
      expect(
        healthView(
          answer({
            incidents: { ...answer().incidents, unannounced_down_days: 2 },
          }),
          {},
          NOW,
        ).quietFailures,
      ).toBe('Our checks also found failures on 2 more days.')
      expect(healthView(answer(), {}, NOW).quietFailures).toBe('')
    })
  })

  function door(capabilities) {
    const pagos = createPagos({
      read: vi.fn(),
      mutate: vi.fn(),
      navigate: vi.fn(),
      openSupport: () => true,
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: { billing: { is_trial: false, monthly_price_mxn: 499 } },
      invoices: [],
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      ...(capabilities ? { capabilities } : {}),
    }
    pagos.loading.value = false
    pagos.resolvePaymentState(pagos.boot.value.payment_state)
    return pagos
  }

  function mount(props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const events = []
    app = createApp({
      render: () =>
        h(CuentaResumen, {
          actions: [
            'activate',
            'pay',
            'topup',
            'support',
            'plans',
            'seats',
            'addons',
            'card',
          ],
          ...props,
          onAct: (key) => events.push(key),
        }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    return events
  }

  const block = () => root.querySelector('[data-testid="cuenta-salud"]')

  const healthCalls = () =>
    state.seam.mock.calls.filter(([method]) => method === 'site_health').length

  describe('Resumen’s «Salud de tu sistema»', () => {
    it('hides without the capability and asks Boat nothing', async () => {
      state.seam.mockResolvedValue(answer())
      mount({ door: door() })
      await flush()
      expect(healthCalls()).toBe(0)
      expect(block()).toBeNull()
    })

    it('hides when Boat has it off', async () => {
      state.seam.mockResolvedValue({
        ok: false,
        reason: 'disabled',
        message: 'x',
      })
      mount({ door: door(['health']) })
      await flush()
      expect(healthCalls()).toBe(1)
      expect(block()).toBeNull()
    })

    it('shows the block and one tap opens the detail; a finding’s button opens its screen', async () => {
      state.seam.mockResolvedValue(answer())
      const events = mount({ door: door(['health']) })
      await flush()
      const section = block()
      expect(section.textContent).toContain('Your system’s health')
      expect(
        section
          .querySelector('[data-testid="salud-estado"]')
          .textContent.trim(),
      ).toBe('Working well')
      expect(section.textContent).toContain(
        'Available 99.8\u00a0% in the last 30 days',
      )
      expect(section.textContent).toContain('Most pages open in under 1 second')
      const bars = section.querySelectorAll(
        '[data-testid="salud-dias"] [data-state]',
      )
      expect(bars.length).toBe(30)
      expect([...bars].filter((b) => b.dataset.state === 'down').length).toBe(1)
      expect(
        section
          .querySelector('[data-testid="salud-dias"]')
          .getAttribute('aria-label'),
      ).toBe('Last 30 days: 28 days fine, 1 slow, 1 with a failure')
      expect(section.textContent).toContain('You have 3 things to review')
      expect(section.textContent).not.toMatch(/cell-9|TenantSiteDown|internal/)

      section.querySelector('[data-testid="salud-abrir"]').click()
      const sheet = await find('[data-testid="salud-detalle"]')
      expect(sheet.textContent).toContain('9 de noviembre at 10:00')
      expect(sheet.textContent).toContain('It lasted about 45 minutes.')
      expect(sheet.textContent).toContain('5 of 6 GB')
      const findings = [
        ...sheet.querySelectorAll('[data-testid="salud-hallazgos"] li'),
      ].map((li) => li.dataset.act)
      expect(findings).toEqual(['pay', 'plans', 'card'])
      button('See cards', sheet).click()
      await flush()
      expect(events).toEqual(['card'])
      // The sheet closes for the screen it opened.
      expect(document.querySelector('[data-testid="salud-detalle"]')).toBeNull()
      expect(state.toast.error).not.toHaveBeenCalled()
    })

    it('the detail never says «no failures» under a red bar', async () => {
      // 11-09 is red in the strip; no notice was sent for it.
      state.seam.mockResolvedValue(
        answer({
          incidents: { tracked: true, items: [], unannounced_down_days: 1 },
        }),
      )
      mount({ door: door(['health']) })
      await flush()
      block().querySelector('[data-testid="salud-abrir"]').click()
      const sheet = await find('[data-testid="salud-detalle"]')
      expect(
        sheet.querySelector('[data-testid="salud-leyenda"]').textContent,
      ).toContain('With a failure')
      expect(
        sheet
          .querySelector('[data-testid="salud-fallas-sin-aviso"]')
          .textContent.trim(),
      ).toBe('Our checks found failures on 1 day.')
      expect(sheet.textContent).not.toContain('There were no failures.')
      expect(sheet.querySelector('[data-testid="salud-fallas"]')).toBeNull()
    })

    it('a month with no red bar and no notice says so', async () => {
      state.seam.mockResolvedValue(
        answer({
          days: DAYS.map((day) => ({ day, state: 'ok' })),
          incidents: { tracked: true, items: [], unannounced_down_days: 0 },
        }),
      )
      mount({ door: door(['health']) })
      await flush()
      block().querySelector('[data-testid="salud-abrir"]').click()
      const sheet = await find('[data-testid="salud-detalle"]')
      expect(sheet.textContent).toContain('There were no failures.')
      expect(
        sheet.querySelector('[data-testid="salud-fallas-sin-aviso"]'),
      ).toBeNull()
    })

    it('a new site reads «still measuring»; a site not in service has no status line', async () => {
      state.seam.mockResolvedValue(
        answer({
          status: { state: 'off' },
          availability: { pct: null, sampled_days: 1, measuring: true },
          speed: { measuring: true, samples: 4 },
          findings: [],
        }),
      )
      mount({ door: door(['health']) })
      await flush()
      const section = block()
      expect(
        section
          .querySelector('[data-testid="salud-estado"]')
          .textContent.trim(),
      ).toBe('We are still measuring your system')
      expect(section.textContent).not.toContain('Working well')
      expect(section.textContent).toContain(
        'Not enough visits yet to measure the speed',
      )
      expect(section.querySelector('[data-testid="salud-revisar"]')).toBeNull()
    })

    it('a failed read is one quiet line with «Volver a intentar», never a toast', async () => {
      state.seam.mockRejectedValueOnce(new Error('platform down'))
      mount({ door: door(['health']) })
      await flush()
      const line = root.querySelector('[data-testid="salud-sin-lectura"]')
      expect(line.textContent).toContain(
        'We could not read your system’s health.',
      )
      expect(root.querySelector('[data-testid="salud-abrir"]')).toBeNull()
      expect(state.toast.error).not.toHaveBeenCalled()

      state.seam.mockResolvedValueOnce({ ok: false, reason: 'not_ready' })
      button('Try once more', line).click()
      await flush()
      expect(healthCalls()).toBe(2)
      expect(
        root.querySelector('[data-testid="salud-sin-lectura"]'),
      ).not.toBeNull()

      state.seam.mockResolvedValueOnce(answer())
      button('Try once more', root).click()
      await flush()
      expect(healthCalls()).toBe(3)
      expect(root.querySelector('[data-testid="salud-sin-lectura"]')).toBeNull()
      expect(root.querySelector('[data-testid="salud-abrir"]')).not.toBeNull()
      expect(state.toast.error).not.toHaveBeenCalled()
    })
  })

  describe('Mi cuenta opens a finding’s screen', () => {
    async function page(capabilities) {
      shellBoot.value = {
        user: { name: 'owner@example.test' },
        modules: {},
        account: { cuenta: true, plan: null },
      }
      state.call.mockResolvedValue(shellBoot.value)
      state.read.mockImplementation(async (fn) =>
        fn === 'bootstrap'
          ? door(capabilities).boot.value
          : fn === 'payment_methods'
            ? { ok: true, cards: [] }
            : [],
      )
      state.seam.mockImplementation(async (method) =>
        method === 'site_health' ? answer() : { ok: false, reason: 'disabled' },
      )
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/cuenta', component: Cuenta }],
      })
      router.push('/cuenta')
      await router.isReady()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(Cuenta) })
      app.use(router)
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.mount(root)
      await flush()
      return router
    }

    for (const [cta, tab] of [
      ['See cards', 'facturacion'],
      ['See invoices', 'facturacion'],
      ['See plans', 'tienda'],
    ])
      it(`«${cta}» opens ${tab}`, async () => {
        const router = await page(['health'])
        ;(await find('[data-testid="salud-abrir"]')).click()
        const sheet = await find('[data-testid="salud-detalle"]')
        button(cta, sheet).click()
        await flush()
        expect(router.currentRoute.value.query.tab).toBe(tab)
      })
  })
})

// Mi cuenta › Resumen › «Respaldos» (capability «backups», Boat my_backups and
// download_backup through miplan.call): the backup row of «Estado del sitio»
// opens the copies with their day and size, the newest, the next one and the
// copy kept off site; «Descargar» asks for the password, then gives Boat's
// 5-minute link. A late copy reads «Tu respaldo más reciente es de hace N
// días; ya lo estamos revisando» (never «al día») and offers no download,
// only «Pedir mis datos». Without the capability the row stays a row and
// nothing is asked. Nothing Boat may add reaches the screen.
describe('cuentaRespaldos', () => {
  beforeAll(() => useStubs('cuentaRespaldos'))

  // 2026-11-20 12:00 in a site at -07:00.
  const NOW = new Date('2026-11-20T19:00:00Z')

  const LINK = 'https://download.example/file/x?Authorization=tok'

  function listing(over = {}) {
    return {
      ok: true,
      site: 'shop',
      configured: true,
      backups: [
        {
          id: 's/shop/backups/2026-11-20.sql.gz',
          file_name: '2026-11-20.sql.gz',
          size_bytes: 1288490189,
          uploaded_at: '2026-11-20T03:20:00-07:00',
        },
        {
          id: 's/shop/backups/2026-11-19.sql.gz',
          file_name: '2026-11-19.sql.gz',
          size_bytes: 367001600,
          uploaded_at: '2026-11-19T03:21:00-07:00',
        },
      ],
      newest_at: '2026-11-20T03:20:00-07:00',
      stale: false,
      offsite: { state: 'ok', at: '2026-11-20T00:05:00-07:00' },
      next_upload_at: '2026-11-21T03:20:00-07:00',
      hold: null,
      downloadable: true,
      bucket: 'backups-bucket-name',
      ...over,
    }
  }

  describe('the words', () => {
    it('sizes and the link’s last minute', () => {
      expect(sizeText(1288490189)).toBe('1.2\u00a0GB')
      expect(sizeText(367001600)).toBe('350\u00a0MB')
      expect(sizeText(12 * 1024)).toBe('12\u00a0KB')
      for (const bad of [0, -1, null, 'x', undefined])
        expect(sizeText(bad)).toBe('')
      expect(linkUntil(300, new Date(2026, 10, 20, 10, 20))).toBe('10:25')
      expect(linkUntil(300, new Date(2026, 10, 20, 0, 58))).toBe('1:03')
      expect(linkUntil(300, new Date(2026, 10, 20, 23, 57))).toBe('0:02')
      expect(linkUntil(0)).toBe('')
    })

    it('the ready line says «hasta la 1:05» at one o’clock, «hasta las» otherwise', () => {
      const said = []
      const real = window.__
      window.__ = (text, values, context) => {
        said.push([text, values, context])
        return real(text, values)
      }
      try {
        expect(readyText(300, new Date(2026, 10, 20, 0, 58))).toBe(
          'Your download is ready. The link works for 5 minutes, until 1:03.',
        )
        expect(readyText(300, new Date(2026, 10, 20, 13, 0))).toBe(
          'Your download is ready. The link works for 5 minutes, until 13:05.',
        )
      } finally {
        window.__ = real
      }
      expect(said).toEqual([
        [
          'Your download is ready. The link works for 5 minutes, until 1:{0}.',
          ['03'],
          'Cuenta',
        ],
        [
          'Your download is ready. The link works for 5 minutes, until {0}.',
          ['13:05'],
          'Cuenta',
        ],
      ])
      expect(readyText(0)).toBe('')
    })

    it('a copy’s hour stays with its «a las» on a narrow row', () => {
      expect(keepHour('12 de noviembre a las 3:20')).toBe(
        '12 de noviembre a\u00a0las\u00a03:20',
      )
      expect(keepHour('Hoy a la 1:05')).toBe('Hoy a\u00a0la\u00a01:05')
      expect(keepHour('Today at 13:05')).toBe('Today\u00a0at\u00a013:05')
      expect(keepHour('sin hora')).toBe('sin hora')
      for (const bad of ['', null, undefined]) expect(keepHour(bad)).toBe('')
    })

    it('a late copy says how old it is and never «al día»', () => {
      const text = staleText('2026-11-17T03:20:00-07:00', NOW)
      expect(text).toBe(
        'Your newest backup is from 3 days ago; we are already looking into it.',
      )
      expect(holdText('stale', '2026-11-17T03:20:00-07:00', NOW)).toBe(text)
      // Late by Boat's word but under two whole days: still two.
      expect(staleText('2026-11-18T18:00:00-07:00', NOW)).toContain('2 days')
      expect(holdText('review')).toBe(
        'We are checking your backups. You can download them again as soon as we finish.',
      )
      expect(holdText(null)).toBe('')
      expect(holdText('mystery')).toBe('')
    })

    it('the copy kept off site', () => {
      expect(
        offsiteText({ state: 'ok', at: '2026-11-20T00:05:00-07:00' }, NOW),
      ).toBe('Today at 0:05')
      expect(
        offsiteText({ state: 'late', at: '2026-11-17T00:05:00-07:00' }, NOW),
      ).toBe('Late; we are already looking into it')
      expect(offsiteText({ state: 'none' }, NOW)).toBe('Not yet')
      expect(offsiteText({ state: 'weird' }, NOW)).toBe('Not yet')
    })

    it('the sheet’s states', () => {
      expect(backupsView(null).state).toBe('loading')
      expect(
        backupsView({ ok: false, reason: 'disabled', message: 'Aún no.' }),
      ).toMatchObject({ state: 'off', message: 'Aún no.' })
      expect(backupsView({ ok: false, reason: 'unreachable' }).state).toBe(
        'failed',
      )
      expect(
        backupsView(listing({ hold: 'unavailable', backups: [] })).state,
      ).toBe('failed')
      const empty = backupsView(listing({ backups: [], newest_at: null }), NOW)
      expect(empty.state).toBe('empty')
      expect(empty.downloadable).toBe(false)
      expect(empty.facts.map((f) => f.key)).toEqual(['next', 'offsite'])

      const view = backupsView(listing(), NOW, { owner: true })
      expect(view.state).toBe('list')
      expect(view.rows).toEqual([
        {
          id: 's/shop/backups/2026-11-20.sql.gz',
          when: 'Today\u00a0at\u00a03:20',
          size: '1.2\u00a0GB',
        },
        {
          id: 's/shop/backups/2026-11-19.sql.gz',
          when: '19 de noviembre\u00a0at\u00a03:21',
          size: '350\u00a0MB',
        },
      ])
      expect(
        view.facts.map((f) => [f.label, f.value, Boolean(f.warn)]),
      ).toEqual([
        ['Newest backup', 'Today at 3:20', false],
        ['Next backup', '21 de noviembre at 3:20', false],
        ['Copy kept off site', 'Today at 0:05', false],
      ])
      expect(view.downloadable).toBe(true)
      expect(view.ownerOnly).toBe('')
      expect(view.held).toBe('')
      expect(JSON.stringify(view)).not.toMatch(/bucket|backups-bucket-name/)

      // «Mi Plan» (billing only) reads the list, never «Descargar», and why.
      for (const options of [{ owner: false }, undefined]) {
        const billing = backupsView(listing(), NOW, options)
        expect(billing.rows).toHaveLength(2)
        expect(billing.downloadable).toBe(false)
        expect(billing.ownerOnly).toBe(
          'Only the account owner can download a backup.',
        )
      }
      // Held, nothing to say about the owner: the held line says it all.
      expect(
        backupsView(listing({ hold: 'review' }), NOW, { owner: false })
          .ownerOnly,
      ).toBe('')

      const late = backupsView(
        listing({
          stale: true,
          hold: 'stale',
          downloadable: false,
          newest_at: '2026-11-17T03:20:00-07:00',
        }),
        NOW,
      )
      expect(late.downloadable).toBe(false)
      expect(late.stale).toBe(true)
      expect(late.held).toContain('3 days ago')
      expect(late.facts[0].warn).toBe(true)
      // A copy Boat holds never downloads, whatever `downloadable` says.
      expect(
        backupsView(listing({ hold: 'review' }), NOW, { owner: true })
          .downloadable,
      ).toBe(false)
    })

    it('Resumen’s backup row reads the copy «Respaldos» lists', () => {
      const rows = [
        { key: 'backup', label: 'Last backup', value: 'hoy', warn: false },
        { key: 'ssl', label: 'Security certificate', value: 'x', warn: false },
      ]
      const late = {
        capabilities: ['backups'],
        backups: { newest_at: '2026-11-17T03:20:00-07:00', stale: true },
      }
      expect(withBackupCopy(rows, late, NOW)).toEqual([
        {
          key: 'backup',
          label: 'Last backup',
          value: '17 nov',
          warn: true,
        },
        rows[1],
      ])
      expect(
        withBackupCopy(
          rows,
          {
            capabilities: ['backups'],
            backups: { newest_at: null, stale: false },
          },
          NOW,
        )[0],
      ).toMatchObject({ value: 'No record', warn: false })
      // Without the capability (or an older Boat) the row stays the site's own.
      expect(withBackupCopy(rows, { backups: late.backups }, NOW)).toBe(rows)
      expect(withBackupCopy(rows, { capabilities: ['backups'] }, NOW)).toBe(
        rows,
      )
      expect(backupOwner({ account_owner: true })).toBe(true)
      expect(backupOwner({ account_owner: 'yes' })).toBe(false)
      expect(backupOwner(null)).toBe(false)
    })

    it('what download_backup answered', () => {
      expect(linkView({ ok: true, url: LINK, expires_in_sec: 300 })).toEqual({
        url: LINK,
        seconds: 300,
      })
      expect(linkView({ ok: true, url: 'javascript:alert(1)' }).refusal).toBe(
        'We could not prepare the download. Try again.',
      )
      expect(
        linkView({
          ok: false,
          reason: 'wrong_password',
          message: 'No.',
          next: 'password',
        }),
      ).toEqual({ refusal: 'No.', password: true, held: false })
      expect(
        linkView({ ok: false, reason: 'held', message: 'Revisando.' }).held,
      ).toBe(true)
      expect(backupsOn({ capabilities: ['backups'] })).toBe(true)
      expect(backupsOn({ capabilities: ['health'] })).toBe(false)
      expect(backupsOn({})).toBe(false)
    })
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function find(selector) {
    for (let i = 0; i < 600; i++) {
      const found = document.querySelector(selector)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return null
  }

  const button = (text, scope = document) =>
    [...scope.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  function type(input, value) {
    input.value = value
    input.dispatchEvent(new Event('input'))
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    state2.seam.mockReset()
    state2.mutate.mockReset()
    state2.exportStatus.mockReset()
    state2.exportStatus.mockResolvedValue({ export: null, can_request: true })
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    vi.useRealTimers()
  })

  function boot(capabilities, extra = { account_owner: true }) {
    return {
      ...extra,
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: {
        billing: { is_trial: false, monthly_price_mxn: 499 },
        health: { last_backup_at: '2026-11-20 03:20:00', ssl_days_left: 40 },
      },
      invoices: [],
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      ...(capabilities ? { capabilities } : {}),
    }
  }

  function mount(data) {
    const pagos = createPagos({
      read: vi.fn(),
      mutate: vi.fn(),
      navigate: vi.fn(),
      openSupport: () => true,
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = data
    pagos.loading.value = false
    pagos.resolvePaymentState(data.payment_state)
    root = document.createElement('div')
    document.body.appendChild(root)
    const events = []
    app = createApp({
      render: () =>
        h(CuentaResumen, {
          door: pagos,
          actions: ['activate', 'pay', 'support'],
          onAct: (key) => events.push(key),
        }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    return events
  }

  const backupCalls = (method) =>
    state2.seam.mock.calls.filter(([name]) => name === method)

  describe('Resumen’s backup row', () => {
    it('without the capability it is a row: no door, nothing asked', async () => {
      mount(boot(['health']))
      await flush()
      const sitio = root.querySelector('[data-testid="cuenta-sitio"]')
      expect(sitio.textContent).toContain('Last backup')
      expect(
        root.querySelector('[data-testid="cuenta-respaldos-abrir"]'),
      ).toBeNull()
      expect(backupCalls('my_backups')).toEqual([])
    })

    it('opens «Respaldos», then «Descargar», the password and Boat’s 5-minute link', async () => {
      state2.seam.mockImplementation(async (method, payload, options) => {
        if (method === 'my_backups') return listing()
        if (method === 'download_backup')
          return options?.password === 'secreto'
            ? { ok: true, url: LINK, expires_in_sec: 300 }
            : {
                ok: false,
                reason: 'wrong_password',
                message: 'That password is not right. Type it again.',
                next: 'password',
              }
        return { ok: false, reason: 'disabled' }
      })
      mount(boot(['backups']))
      await flush()
      root.querySelector('[data-testid="cuenta-respaldos-abrir"]').click()
      const sheet = await find('[data-testid="respaldos"]')
      await flush()
      expect(backupCalls('my_backups')).toEqual([['my_backups']])
      const list = sheet.querySelector('[data-testid="respaldos-lista"]')
      expect(list.textContent).toContain('Today\u00a0at\u00a03:20')
      expect(list.textContent).toContain('1.2\u00a0GB')
      expect(list.textContent).toContain('19 de noviembre\u00a0at\u00a03:21')
      const facts = sheet.querySelector(
        '[data-testid="respaldos-datos"]',
      ).textContent
      expect(facts).toContain('Next backup')
      expect(facts).toContain('Copy kept off site')
      expect(sheet.textContent).not.toMatch(/s\/shop|sql\.gz|bucket/)

      sheet.querySelector('[data-testid="respaldo-descargar"]').click()
      await flush()
      const confirm = () =>
        document.querySelector('[data-testid="respaldo-confirmar"]')
      expect(confirm().disabled).toBe(true) // no password yet
      type(document.querySelector('[data-testid="respaldo-password"]'), 'mal')
      await flush()
      confirm().click()
      await flush()
      const refusal = document.querySelector('[data-testid="respaldo-error"]')
      expect(refusal.textContent).toContain('That password is not right.')
      // The refusal sits right under the field it is about.
      expect(refusal.previousElementSibling.tagName).toBe('LABEL')
      expect(
        document.querySelector('[data-testid="respaldo-password"]').value,
      ).toBe('')
      type(
        document.querySelector('[data-testid="respaldo-password"]'),
        'secreto',
      )
      await flush()
      confirm().click()
      await flush()
      expect(backupCalls('download_backup').at(-1)).toEqual([
        'download_backup',
        { backup_id: 's/shop/backups/2026-11-20.sql.gz' },
        { password: 'secreto' },
      ])
      const ready = document.querySelector('[data-testid="respaldo-listo"]')
      expect(ready.textContent).toContain('The link works for 5 minutes')
      // The link names the copy it downloads: its day and size.
      const chosen = document.querySelector(
        '[data-testid="respaldo-elegido"]',
      ).textContent
      expect(chosen).toContain('Today\u00a0at\u00a03:20')
      expect(chosen).toContain('1.2\u00a0GB')
      expect(
        document
          .querySelector('[data-testid="respaldo-enlace"]')
          .getAttribute('href'),
      ).toBe(LINK)
      // Back to the list: the link is gone.
      button('Back to backups').click()
      await flush()
      expect(
        document.querySelector('[data-testid="respaldo-enlace"]'),
      ).toBeNull()
      expect(
        document.querySelector('[data-testid="respaldo-elegido"]'),
      ).toBeNull()
      expect(
        document.querySelector('[data-testid="respaldos-lista"]'),
      ).not.toBeNull()
    })

    it('a late copy: the line, no «Descargar», and «Pedir mis datos» closes for the export', async () => {
      state2.seam.mockImplementation(async (method) =>
        method === 'my_backups'
          ? listing({
              stale: true,
              hold: 'stale',
              downloadable: false,
              newest_at: '2026-11-17T03:20:00-07:00',
            })
          : { ok: false, reason: 'disabled' },
      )
      const events = mount(boot(['backups']))
      await flush()
      root.querySelector('[data-testid="cuenta-respaldos-abrir"]').click()
      const sheet = await find('[data-testid="respaldos"]')
      await flush()
      const held = sheet.querySelector(
        '[data-testid="respaldos-retenido"]',
      ).textContent
      expect(held).toContain(
        'Your newest backup is from 3 days ago; we are already looking into it.',
      )
      expect(sheet.textContent).not.toMatch(/al día|up to date/i)
      expect(
        sheet.querySelector('[data-testid="respaldo-descargar"]'),
      ).toBeNull()
      // The way on sits right under why, above the facts and the copies.
      expect(
        sheet.querySelector('[data-testid="respaldos-retenido"]')
          .nextElementSibling.dataset.testid,
      ).toBe('respaldos-datos-propios')
      button('Ask for my data', sheet).click()
      await flush()
      expect(document.querySelector('[data-testid="respaldos"]')).toBeNull()
      expect(events).toEqual([])
      expect(backupCalls('download_backup')).toEqual([])
    })

    it('Boat holding the link at the tap sends the owner back to the list, which says why', async () => {
      let held = false
      state2.seam.mockImplementation(async (method) => {
        if (method === 'my_backups')
          return held
            ? listing({ hold: 'review', downloadable: false })
            : listing()
        held = true
        return {
          ok: false,
          reason: 'held',
          hold: 'review',
          message: 'Revisando.',
        }
      })
      mount(boot(['backups']))
      await flush()
      root.querySelector('[data-testid="cuenta-respaldos-abrir"]').click()
      const sheet = await find('[data-testid="respaldos"]')
      await flush()
      sheet.querySelector('[data-testid="respaldo-descargar"]').click()
      await flush()
      type(
        document.querySelector('[data-testid="respaldo-password"]'),
        'secreto',
      )
      await flush()
      document.querySelector('[data-testid="respaldo-confirmar"]').click()
      await flush()
      expect(
        document.querySelector('[data-testid="respaldos-retenido"]')
          .textContent,
      ).toContain('We are checking your backups.')
      expect(
        document.querySelector('[data-testid="respaldo-descargar"]'),
      ).toBeNull()
      expect(backupCalls('my_backups').length).toBe(2)
    })

    it('«Mi Plan» sees the copies and why it cannot download them', async () => {
      state2.seam.mockImplementation(async (method) =>
        method === 'my_backups' ? listing() : { ok: false, reason: 'disabled' },
      )
      mount(boot(['backups'], { account_owner: false }))
      await flush()
      root.querySelector('[data-testid="cuenta-respaldos-abrir"]').click()
      const sheet = await find('[data-testid="respaldos"]')
      await flush()
      expect(
        sheet.querySelector('[data-testid="respaldos-lista"]').textContent,
      ).toContain('Today\u00a0at\u00a03:20')
      expect(
        sheet.querySelector('[data-testid="respaldo-descargar"]'),
      ).toBeNull()
      expect(
        sheet.querySelector('[data-testid="respaldos-solo-dueno"]').textContent,
      ).toContain('Only the account owner can download a backup.')
      expect(backupCalls('download_backup')).toEqual([])
    })

    it('the row shows the newest copy «Respaldos» lists, late in amber', async () => {
      const data = boot(['backups'])
      data.backups = { newest_at: '2026-11-17T03:20:00-07:00', stale: true }
      mount(data)
      await flush()
      const row = root.querySelector('[data-testid="cuenta-respaldos-abrir"]')
      expect(row.textContent).toContain('17 nov')
      expect(row.querySelector('.lucide-triangle-alert')).not.toBeNull()
    })

    it('a failed read is one line with «Volver a intentar»; Boat’s «disabled» says its sentence', async () => {
      state2.seam.mockRejectedValueOnce(new Error('platform down'))
      mount(boot(['backups']))
      await flush()
      root.querySelector('[data-testid="cuenta-respaldos-abrir"]').click()
      await find('[data-testid="respaldos"]')
      await flush()
      const line = document.querySelector(
        '[data-testid="respaldos-sin-lectura"]',
      )
      expect(line.textContent).toContain(
        'We could not read your backups right now.',
      )
      expect(line.textContent).not.toContain('platform down')
      state2.seam.mockResolvedValueOnce({
        ok: false,
        reason: 'disabled',
        message: 'Los respaldos todavía no están disponibles para tu sistema.',
      })
      button('Try once more', line).click()
      await flush()
      expect(
        document.querySelector('[data-testid="respaldos-apagado"]').textContent,
      ).toContain('todavía no están disponibles')
    })
  })
})

// Mi cuenta › Tienda › CFDI (Boat capability «stamp_packages»): the row reads
// the package and this month's stamps («Paquete de 150 timbres al mes», «87 de
// 150 timbres este mes»); «Cambiar paquete» opens Boat's packages (stamps a
// month, monthly price, price per stamp), its quote for the one chosen (today's
// charge and on which invoice, from when, the consent), what a stamp beyond the
// package costs and the rules, and «Confirmar» sends that package once through
// toggle_addon with its key. Turning CFDI on opens the same sheet. Without the
// capability the row and its switch are what they were, and Boat is asked
// nothing new.
describe('cuentaTimbres', () => {
  beforeAll(() => useStubs('cuentaTimbres'))

  const NOW = new Date(2026, 10, 16, 10, 0)

  const LADDER = [
    {
      qty: 50,
      monthly_mxn: 150,
      per_stamp_mxn: 3,
      included: 50,
      available: true,
      note: null,
    },
    {
      qty: 150,
      monthly_mxn: 375,
      per_stamp_mxn: 2.5,
      included: 150,
      available: true,
      note: null,
    },
    {
      qty: 400,
      monthly_mxn: 800,
      per_stamp_mxn: 2,
      included: 400,
      available: true,
      note: null,
    },
    {
      qty: 1000,
      monthly_mxn: 2000,
      per_stamp_mxn: 2,
      included: 1000,
      available: false,
      note: 'Tu plan permite hasta 500 timbres al mes',
    },
  ]

  const EXTRA =
    'Pasando tu paquete, cada timbre cuesta $3.00, IVA incluido, y se descuenta de tu saldo cada noche.'

  const RULES = [
    'Cada CFDI que timbras usa 1 timbre: una factura, una factura global o un complemento de pago.',
    'Un intento rechazado no gasta timbre.',
  ]

  // Boat's answers: its catalog's packages and prices, never figures of ours.
  const HELD = {
    ok: true,
    changed: false,
    state: 'active',
    delivered: true,
    package_qty: 150,
    monthly_mxn: 375,
    included: 150,
    plan_included: 0,
    used: 87,
    kept_until: null,
    scheduled: null,
    ladder: LADDER,
    extra_stamp: { price_mxn: 3, gated: false, message: EXTRA },
    rules: RULES,
    is_trial: false,
    message: 'Tu paquete: 150 timbres al mes.',
  }

  const UP = {
    ...HELD,
    changed: true,
    direction: 'increase',
    package_target: 400,
    included_target: 400,
    monthly_now_mxn: 375,
    monthly_target_mxn: 800,
    monthly_delta_mxn: 425,
    charge_now_mxn: 425,
    charge_on: 'next_invoice',
    first_month_mxn: null,
    decrease_effective_date: null,
    keeps_until: null,
    next_month: '2026-12-01',
  }

  const DOWN = {
    ...UP,
    direction: 'decrease',
    package_target: 50,
    included_target: 50,
    monthly_target_mxn: 150,
    monthly_delta_mxn: -225,
    charge_now_mxn: 0,
    charge_on: null,
    decrease_effective_date: '2026-12-01',
    keeps_until: '2026-11-30',
  }

  const OFF = {
    ...HELD,
    state: 'off',
    delivered: false,
    package_qty: null,
    monthly_mxn: 0,
    used: 0,
    included: 0,
  }

  const ACTIVATE = {
    ...OFF,
    changed: true,
    direction: 'activate',
    package_target: 150,
    included_target: 150,
    monthly_now_mxn: 0,
    monthly_target_mxn: 375,
    monthly_delta_mxn: 375,
    charge_now_mxn: 0,
    charge_on: 'delivery',
    first_month_mxn: 375,
    next_month: '2026-12-01',
  }

  // CFDI 400 turned off on 16 November, still running to the 30th.
  const KEPT = {
    ...HELD,
    state: 'kept',
    package_qty: 400,
    monthly_mxn: 800,
    included: 400,
    used: 120,
    kept_until: '2026-11-30',
    message:
      'Tu paquete: 400 timbres al mes. Se apaga el 30 de noviembre de 2026.',
  }

  const KEPT_DOWN = {
    ...KEPT,
    changed: true,
    direction: 'decrease',
    resumes: true,
    package_target: 150,
    included_target: 150,
    monthly_now_mxn: 800,
    monthly_target_mxn: 375,
    monthly_delta_mxn: 375,
    charge_now_mxn: 0,
    charge_on: null,
    decrease_effective_date: '2026-12-01',
    keeps_until: '2026-11-30',
    next_month: '2026-12-01',
  }

  const KEPT_UP = {
    ...KEPT,
    package_qty: 150,
    monthly_mxn: 375,
    included: 150,
    changed: true,
    direction: 'increase',
    resumes: true,
    package_target: 400,
    included_target: 400,
    monthly_now_mxn: 375,
    monthly_target_mxn: 800,
    monthly_delta_mxn: 800,
    charge_now_mxn: 425,
    charge_on: 'next_invoice',
    decrease_effective_date: null,
    keeps_until: null,
    next_month: '2026-12-01',
  }

  const KEPT_RESUME = {
    ...KEPT,
    changed: true,
    direction: 'resume',
    resumes: true,
    package_target: 400,
    charge_now_mxn: 0,
    charge_on: null,
    message: 'Reanudas CFDI con 400 timbres al mes.',
  }

  // 400 held, 150 scheduled for 1 December.
  const SCHEDULED = {
    ...HELD,
    package_qty: 400,
    monthly_mxn: 800,
    included: 400,
    scheduled: {
      package_qty: 150,
      effective_date: '2026-12-01',
      keeps_until: '2026-11-30',
      lands_now: false,
      waits: null,
    },
  }

  const CFDI_ADDON = {
    service_key: 'cfdi_timbres',
    service_name: 'CFDI',
    unit_price_mxn: 150,
    pricing_mode: 'flat',
    meter_unit: 'month',
    status: 'disponible',
    packages: [{ qty: 50, price: 150 }],
  }

  const STORE = {
    current_plan: 'pro',
    requested_plan: null,
    plans: [{ name: 'pro', plan_name: 'Pro', monthly_price_mxn: 499 }],
  }

  let app, root

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function find(selector) {
    for (let i = 0; i < 600; i++) {
      const found = document.querySelector(selector)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return null
  }

  beforeEach(() => {
    state3.read.mockReset()
    state3.mutate.mockReset()
    state3.seam.mockReset()
    state3.toast.mockReset()
    state3.box = null
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  // Boat's bootstrap: with «stamp_packages» the CFDI row's package and stamps.
  function boot(capabilities, { active = true, stamps = null } = {}) {
    return {
      ...(capabilities?.includes('stamp_packages')
        ? {
            stamp_packages: stamps || {
              state: active ? 'active' : 'off',
              package_qty: active ? 150 : null,
              included: active ? 150 : 0,
              used: active ? 87 : 0,
              scheduled: null,
              kept_until: null,
            },
          }
        : {}),
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: { billing: { is_trial: false, monthly_price_mxn: 499 } },
      invoices: [],
      store: { ...STORE, addons: [{ ...CFDI_ADDON, active }] },
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      ...(capabilities ? { capabilities } : {}),
    }
  }

  function readyDoor(data) {
    const pagos = createPagos({
      read: (...args) => state3.read(...args),
      mutate: (...args) => state3.mutate(...args),
      navigate: vi.fn(),
      openSupport: () => true,
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = data
    pagos.loading.value = false
    pagos.resolvePaymentState(data.payment_state)
    return pagos
  }

  function mountTienda(pagos, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () => h(CuentaTienda, { door: pagos, debounceMs: 0, ...props }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
  }

  function seams({ held = HELD, quote = UP } = {}) {
    state3.seam.mockImplementation(async (method, payload) => {
      if (method !== 'stamp_package_quote') return null
      if (payload.package_qty === undefined) return held
      if (typeof quote === 'function') return quote(payload)
      return payload.package_qty === held.package_qty
        ? { ...held, message: 'No hay cambios: ya tienes 150 timbres al mes.' }
        : quote
    })
  }

  function choose(qty) {
    const input = document.querySelector(
      `[data-testid="timbres-paquetes"] [data-qty="${qty}"] input`,
    )
    input.checked = true
    input.dispatchEvent(new Event('change'))
  }

  describe('the row and the sheet in the owner’s words', () => {
    it('«Paquete de 150 timbres al mes» and «87 de 150 timbres este mes»', () => {
      const row = stampsRow(boot(['stamp_packages']).stamp_packages)
      expect(row.package).toBe('Package of 150 stamps a month')
      expect(row.use).toBe('87 of 150 stamps this month')
      expect([row.held, row.warn, row.scheduled]).toEqual([true, false, ''])
      // From 80 % of the month's stamps the line turns amber.
      expect(
        stampsRow({
          state: 'active',
          package_qty: 150,
          included: 150,
          used: 120,
        }).warn,
      ).toBe(true)
      const later = stampsRow(
        {
          state: 'active',
          package_qty: 400,
          included: 400,
          used: 20,
          scheduled: {
            package_qty: 150,
            effective_date: '2026-12-01',
            lands_now: false,
            waits: null,
          },
        },
        NOW,
      )
      expect(later.scheduled).toBe(
        'Goes down to 150 stamps a month on 1 de diciembre',
      )
      expect(later.warn).toBe(false)
      expect(stampsRow({ state: 'off', package_qty: null }).held).toBe(false)
      expect(stampsRow(null)).toBeNull()
    })

    it('the ladder: stamps a month, the price and the price per stamp, the one held', () => {
      const rows = ladderRows(HELD)
      expect(
        rows.map((r) => [r.label, r.price, r.perStamp, r.current]),
      ).toEqual([
        ['50 stamps a month', '$150.00 a month', '$3.00 per stamp', false],
        ['150 stamps a month', '$375.00 a month', '$2.50 per stamp', true],
        ['400 stamps a month', '$800.00 a month', '$2.00 per stamp', false],
        ['1,000 stamps a month', '$2,000.00 a month', '$2.00 per stamp', false],
      ])
      expect(rows[3].available).toBe(false)
      expect(rows[3].note).toContain('hasta 500 timbres')
      expect(startingPackage(HELD)).toBe(150)
      expect(startingPackage(HELD, 400)).toBe(400)
      expect(startingPackage(HELD, 1000)).toBe(150) // Boat does not sell it here
      expect(startingPackage(OFF)).toBe(50)
      // Opening never arms a change: a scheduled one opens on itself, and a
      // CFDI turned off that still runs opens with nothing chosen.
      expect(startingPackage(SCHEDULED)).toBe(150)
      expect(startingPackage(KEPT)).toBeNull()
      expect(startingPackage(KEPT, 150)).toBe(150)
    })

    it('a CFDI turned off: another size turns it on again, with its consent', () => {
      const down = stampsQuoteView(KEPT_DOWN, NOW)
      expect(down.lines).toEqual([
        'CFDI turns back on: it no longer turns off on 30 de noviembre.',
        'You keep 400 stamps until 30 de noviembre; from 1 de diciembre you have 150 a month.',
        'From 1 de diciembre: $375.00 a month, IVA included.',
      ])
      expect(down.nothingToday).toBe(true)
      expect(down.consent).toContain('you agree to pay $375.00 a month')
      expect(down.lines.join(' ')).not.toContain('save')
      expect(down.lines.join(' ')).not.toContain('refunded')
      expect(stampsAction(KEPT_DOWN, NOW)).toEqual({
        label: 'Resume with 150 stamps',
        done: 'CFDI resumed with 150 stamps a month',
      })
      const up = stampsQuoteView(KEPT_UP, NOW)
      expect(up.lines[0]).toBe(
        'CFDI turns back on: it no longer turns off on 30 de noviembre.',
      )
      expect(up.amount).toBe('$425.00')
      expect(up.consent).toContain('you agree to pay $800.00 a month')
      expect(stampsAction(KEPT_UP, NOW).label).toBe('Resume with 400 stamps')
      // Its own package is the store's resume: no new consent.
      const same = stampsQuoteView(KEPT_RESUME, NOW)
      expect([same.consent, same.message]).toEqual([
        '',
        'Reanudas CFDI con 400 timbres al mes.',
      ])
      expect(stampsAction(KEPT_RESUME, NOW).label).toBe('Resume CFDI')
    })

    it('more stamps: what goes back to the saldo, and the gate’s at the month’s close', () => {
      const view = stampsQuoteView(
        { ...UP, saldo_back_mxn: 90, saldo_back_stamps: 30, gate_back: true },
        NOW,
      )
      expect(view.lines).toContain(
        'We return $90.00 to your saldo: 30 extra stamps already charged this month now fall inside your package.',
      )
      expect(view.lines).toContain(
        'Extra stamps charged to your saldo when stamped that now fall inside your package come back when the month closes.',
      )
      expect(stampsQuoteView(UP, NOW).lines.join(' ')).not.toContain('saldo')
    })

    it('verbs and the quote: today’s charge, from when, the consent', () => {
      expect(stampsAction(UP, NOW)).toEqual({
        label: 'Go up to 400 stamps',
        done: 'You went up to 400 stamps a month',
      })
      const up = stampsQuoteView(UP, NOW)
      expect([up.amount, up.per]).toEqual([
        '$425.00',
        'Added to your next invoice: this month’s difference, IVA included',
      ])
      expect(up.lines).toEqual([
        '400 stamps a month from today; the ones you already used this month count.',
        'From 1 de diciembre: $800.00 a month, IVA included.',
      ])
      expect(up.consent).toContain('you agree to pay $800.00 a month')
      expect(
        stampsQuoteView({ ...UP, charge_on: 'this_invoice' }, NOW).per,
      ).toBe('Added to this month’s invoice, IVA included')
      expect(stampsAction(DOWN, NOW)).toEqual({
        label: 'Schedule the change',
        done: 'Change scheduled',
      })
      const down = stampsQuoteView(DOWN, NOW)
      expect([down.amount, down.nothingToday]).toEqual(['', true])
      expect(down.lines).toEqual([
        'You keep 150 stamps until 30 de noviembre; from 1 de diciembre you have 50 a month.',
        'You save $225.00 a month, IVA included',
        'The month in progress is not refunded.',
      ])
      // Before this month's invoice it lands today.
      const now = {
        ...DOWN,
        decrease_effective_date: '2026-11-01',
        keeps_until: null,
      }
      expect(stampsAction(now, NOW).label).toBe('Go down to 50 stamps')
      expect(stampsQuoteView(now, NOW).lines[0]).toBe(
        'It goes down to 50 stamps a month today.',
      )
      expect(stampsAction(ACTIVATE, NOW)).toEqual({
        label: 'Turn on CFDI',
        done: 'CFDI turned on',
      })
      const on = stampsQuoteView(ACTIVATE, NOW)
      expect(on.nothingToday).toBe(true)
      expect(on.lines).toEqual([
        'The month it is ready is charged whole, $375.00, because its stamps count whole that month.',
        'Then $375.00 a month, IVA included.',
      ])
      const trial = stampsQuoteView(
        { ...ACTIVATE, is_trial: true, charge_on: null },
        NOW,
      )
      expect(trial.lines[0]).toContain('Nothing is charged during your trial')
      expect(trial.consent).toBe('')
      expect(stampsAction({ ...HELD, changed: false }, NOW)).toBeNull()
    })
  })

  describe('Tienda › CFDI', () => {
    it('without the capability the row is today’s, and its switch is today’s confirm', async () => {
      seams()
      mountTienda(readyDoor(boot(null, { active: false })))
      await find('[data-testid="cuenta-complementos"]')
      await flush()
      expect(root.querySelector('[data-testid="timbres-paquete"]')).toBeNull()
      expect(root.querySelector('[data-testid="timbres-cambiar"]')).toBeNull()
      root.querySelector('[data-testid="complemento-cfdi_timbres"]').click()
      const confirm = await find('[data-testid="cuenta-confirmar"]')
      expect(confirm).not.toBeNull()
      expect(
        document.querySelector('[data-testid="timbres-cambio"]'),
      ).toBeNull()
      expect(state3.seam).not.toHaveBeenCalled()
    })

    it('«Cambiar paquete», 400, «Confirmar»: one change with its key', async () => {
      seams()
      state3.mutate.mockResolvedValue({
        ...UP,
        ok: true,
        consent: 'PC-1',
        applied: true,
      })
      state3.read.mockResolvedValue(boot(['stamp_packages']))
      mountTienda(readyDoor(boot(['stamp_packages'])))
      const pkg = await find('[data-testid="timbres-paquete"]')
      expect(pkg.textContent).toContain('Package of 150 stamps a month')
      expect(
        root.querySelector('[data-testid="timbres-uso-mes"]').textContent,
      ).toContain('87 of 150 stamps this month')
      root.querySelector('[data-testid="timbres-cambiar"]').click()
      const sheet = await find('[data-testid="timbres-cambio"]')
      await flush()
      expect(state3.seam).toHaveBeenCalledWith('stamp_package_quote', {})
      expect(state3.seam).toHaveBeenCalledWith('stamp_package_quote', {
        package_qty: 150,
      })
      expect(sheet.textContent).toContain('$2.50 per stamp')
      expect(sheet.textContent).toContain('Your package')
      expect(
        document.querySelector('[data-testid="timbres-extra"]').textContent,
      ).toBe(EXTRA)
      expect(
        document.querySelector('[data-testid="timbres-reglas"]').textContent,
      ).toContain('complemento de pago')
      const confirm = document.querySelector(
        '[data-testid="timbres-confirmar"]',
      )
      expect(confirm.disabled).toBe(true) // the package held: nothing to change
      expect(confirm.textContent).toBe('Choose another package')
      choose(400)
      await flush()
      expect(state3.seam).toHaveBeenCalledWith('stamp_package_quote', {
        package_qty: 400,
      })
      expect(
        document.querySelector('[data-testid="timbres-monto"]').textContent,
      ).toContain('$425.00')
      expect(
        document.querySelector('[data-testid="timbres-consentimiento"]')
          .textContent,
      ).toContain('$800.00 a month, IVA included')
      expect(confirm.textContent).toBe('Go up to 400 stamps')
      expect(confirm.disabled).toBe(false)
      confirm.click()
      await flush()
      expect(state3.mutate).toHaveBeenCalledTimes(1)
      const [method, body] = state3.mutate.mock.calls[0]
      expect(method).toBe('toggle_addon')
      expect(body).toMatchObject({
        service_key: 'cfdi_timbres',
        action: 'activate',
        package_qty: 400,
      })
      expect(body.idempotency_key.length).toBeGreaterThan(8)
      expect(state3.toast).toHaveBeenCalledWith(
        'You went up to 400 stamps a month',
      )
      expect(state3.read).toHaveBeenCalled()
    })

    it('a lost answer goes again with the same key', async () => {
      seams()
      state3.mutate
        .mockRejectedValueOnce(new Error('timeout'))
        .mockResolvedValueOnce({ ...UP, ok: true, replayed: true })
      state3.read.mockResolvedValue(boot(['stamp_packages']))
      mountTienda(readyDoor(boot(['stamp_packages'])))
      ;(await find('[data-testid="timbres-cambiar"]')).click()
      await find('[data-testid="timbres-cambio"]')
      await flush()
      choose(400)
      await flush()
      const confirm = document.querySelector(
        '[data-testid="timbres-confirmar"]',
      )
      confirm.click()
      await flush()
      confirm.click()
      await flush()
      const keys = state3.mutate.mock.calls.map(
        ([, body]) => body.idempotency_key,
      )
      expect(keys).toHaveLength(2)
      expect(keys[0]).toBe(keys[1])
    })

    it('Boat’s refusal of a smaller package says why and changes nothing', async () => {
      seams({
        quote: {
          ok: false,
          reason: 'stamps_in_use',
          message:
            'Este mes ya usaste 200 timbres y con el paquete de 50 tendrías 50. Elige uno más grande, o bájalo a partir del 1 de diciembre de 2026.',
          next: null,
        },
      })
      mountTienda(readyDoor(boot(['stamp_packages'])))
      ;(await find('[data-testid="timbres-cambiar"]')).click()
      await find('[data-testid="timbres-cambio"]')
      await flush()
      choose(50)
      await flush()
      const refused = await find('[data-testid="timbres-negado"]')
      expect(refused.textContent).toContain('Este mes ya usaste 200 timbres')
      // Next to the packages, before the rules: in sight of the choice.
      expect(
        refused.closest('[data-testid="timbres-resultado"]'),
      ).not.toBeNull()
      const rules = document.querySelector('[data-testid="timbres-reglas"]')
      expect(
        refused.compareDocumentPosition(rules) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      const confirm = document.querySelector(
        '[data-testid="timbres-confirmar"]',
      )
      expect(confirm.disabled).toBe(true)
      expect(confirm.textContent).toBe('Choose another package')
      expect(state3.mutate).not.toHaveBeenCalled()
    })

    it('Boat’s package line replaces «Se mide por timbre», which stays without the capability', async () => {
      const perStamp = (caps) => {
        const data = boot(caps)
        data.store.addons = [
          { ...CFDI_ADDON, meter_unit: 'stamp', active: true },
        ]
        return data
      }
      seams()
      mountTienda(readyDoor(perStamp(['stamp_packages'])))
      await find('[data-testid="timbres-paquete"]')
      const row = () =>
        root.querySelector('[data-testid="cuenta-complementos"] li').textContent
      expect(row()).not.toContain('Measured per')
      app.unmount()
      root.remove()
      mountTienda(readyDoor(perStamp(null)))
      await find('[data-testid="cuenta-complementos"]')
      await flush()
      expect(row()).toContain('Measured per')
    })

    it('a tapped package’s answer comes into the sheet’s view; nothing moves when it shows', async () => {
      seams({
        quote: (payload) =>
          payload.package_qty === 50
            ? {
                ok: false,
                reason: 'stamps_in_use',
                message: 'Este mes ya usaste 87 timbres.',
                next: null,
              }
            : UP,
      })
      const scrollTo = vi.fn()
      state3.box = {
        clientHeight: 300,
        scrollTop: 40,
        getBoundingClientRect: () => ({ top: 100 }),
        scrollTo,
      }
      mountTienda(readyDoor(boot(['stamp_packages'])))
      ;(await find('[data-testid="timbres-cambiar"]')).click()
      await find('[data-testid="timbres-cambio"]')
      await flush()
      const outcome = document.querySelector(
        '[data-testid="timbres-resultado"]',
      )
      let top = 600
      outcome.getBoundingClientRect = () => ({ top })
      Object.defineProperty(outcome, 'offsetHeight', { value: 400 })
      // Opening on the package held reads Boat's answer without moving the sheet.
      expect(scrollTo).not.toHaveBeenCalled()
      choose(400)
      await flush()
      // Its first 140 px rise to the sheet's foot: 40 + (500 + 140) - 300 + 16.
      expect(scrollTo).toHaveBeenCalledTimes(1)
      expect(scrollTo.mock.calls[0][0].top).toBe(396)
      // Already in sight: the refusal of a smaller one shows where it is.
      top = 120
      choose(50)
      await flush()
      expect(await find('[data-testid="timbres-negado"]')).not.toBeNull()
      expect(scrollTo).toHaveBeenCalledTimes(1)
    })

    it('a confirm that does not go through is brought into view, with the same key kept', async () => {
      seams()
      state3.mutate.mockRejectedValueOnce(new Error('timeout'))
      const scrollTo = vi.fn()
      state3.box = {
        clientHeight: 300,
        scrollTop: 0,
        getBoundingClientRect: () => ({ top: 0 }),
        scrollTo,
      }
      mountTienda(readyDoor(boot(['stamp_packages'])))
      ;(await find('[data-testid="timbres-cambiar"]')).click()
      await find('[data-testid="timbres-cambio"]')
      await flush()
      choose(400)
      await flush()
      const outcome = document.querySelector(
        '[data-testid="timbres-resultado"]',
      )
      // The charge shows; the alert that follows it lands under the sheet's foot.
      const rect = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function () {
          return { top: this.getAttribute('role') === 'alert' ? 700 : 0 }
        })
      document.querySelector('[data-testid="timbres-confirmar"]').click()
      await flush()
      rect.mockRestore()
      // The lost call says so under the packages, not past the rules.
      expect(outcome.querySelector('[role="alert"]').textContent).toContain(
        'timeout',
      )
      expect(scrollTo).toHaveBeenCalled()
      expect(state3.mutate).toHaveBeenCalledTimes(1)
    })

    it('a package Boat does not sell here cannot be chosen and says why', async () => {
      seams()
      mountTienda(readyDoor(boot(['stamp_packages'])))
      ;(await find('[data-testid="timbres-cambiar"]')).click()
      const sheet = await find('[data-testid="timbres-cambio"]')
      await flush()
      const row = sheet.querySelector('[data-qty="1000"]')
      expect(row.querySelector('input').disabled).toBe(true)
      expect(row.getAttribute('aria-disabled')).toBe('true')
      expect(row.textContent).toContain(
        'Tu plan permite hasta 500 timbres al mes',
      )
    })

    it('turning CFDI on opens the same sheet and sends the package chosen', async () => {
      seams({
        held: OFF,
        quote: (payload) => ({
          ...ACTIVATE,
          package_target: payload.package_qty,
        }),
      })
      state3.mutate.mockResolvedValue({
        site: 'shop',
        service_key: 'cfdi_timbres',
        status: 'Active',
        package_qty: 50,
        note: 'Solicitado.',
        consent: 'PC-2',
      })
      state3.read.mockResolvedValue(boot(['stamp_packages'], { active: false }))
      mountTienda(readyDoor(boot(['stamp_packages'], { active: false })))
      ;(await find('[data-testid="complemento-cfdi_timbres"]')).click()
      const sheet = await find('[data-testid="timbres-cambio"]')
      await flush()
      expect(
        document.querySelector('[data-testid="cuenta-confirmar"]'),
      ).toBeNull()
      expect(sheet.closest('[role="dialog"]').getAttribute('aria-label')).toBe(
        'Turn on CFDI',
      )
      expect(sheet.textContent).toContain('Nothing is charged today.')
      expect(sheet.textContent).toContain(
        'The month it is ready is charged whole',
      )
      const confirm = document.querySelector(
        '[data-testid="timbres-confirmar"]',
      )
      expect(confirm.textContent).toBe('Turn on CFDI')
      confirm.click()
      await flush()
      expect(state3.mutate).toHaveBeenCalledWith(
        'toggle_addon',
        expect.objectContaining({ action: 'activate', package_qty: 50 }),
      )
      expect(state3.toast).toHaveBeenCalledWith('CFDI turned on')
    })

    it('a CFDI turned off opens with nothing chosen; a smaller size names the resume and its consent', async () => {
      seams({
        held: KEPT,
        quote: (payload) =>
          payload.package_qty === 400
            ? KEPT_RESUME
            : payload.package_qty === 150
              ? KEPT_DOWN
              : { ...KEPT_UP, package_target: payload.package_qty },
      })
      state3.mutate.mockResolvedValue({ ...KEPT_DOWN, consent: 'PC-3' })
      state3.read.mockResolvedValue(boot(['stamp_packages']))
      const kept = {
        state: 'kept',
        package_qty: 400,
        included: 400,
        used: 120,
        scheduled: null,
        kept_until: '2026-11-30',
      }
      mountTienda(readyDoor(boot(['stamp_packages'], { stamps: kept })))
      ;(await find('[data-testid="timbres-cambiar"]')).click()
      const sheet = await find('[data-testid="timbres-cambio"]')
      await flush()
      expect(state3.seam).toHaveBeenCalledTimes(1) // nothing quoted before a tap
      const confirm = document.querySelector(
        '[data-testid="timbres-confirmar"]',
      )
      expect(confirm.disabled).toBe(true)
      expect(confirm.textContent).toBe('Choose a package')
      expect(sheet.querySelector('input:checked')).toBeNull()
      choose(400)
      await flush()
      expect(confirm.textContent).toBe('Resume CFDI')
      expect(
        document.querySelector('[data-testid="timbres-consentimiento"]'),
      ).toBeNull()
      choose(150)
      await flush()
      expect(sheet.textContent).toContain(
        'CFDI turns back on: it no longer turns off on',
      )
      expect(sheet.textContent).not.toContain('You save')
      expect(
        document.querySelector('[data-testid="timbres-consentimiento"]')
          .textContent,
      ).toContain('$375.00 a month, IVA included')
      expect(confirm.textContent).toBe('Resume with 150 stamps')
      confirm.click()
      await flush()
      expect(state3.mutate).toHaveBeenCalledWith(
        'toggle_addon',
        expect.objectContaining({ action: 'activate', package_qty: 150 }),
      )
      expect(state3.toast).toHaveBeenCalledWith(
        'CFDI resumed with 150 stamps a month',
      )
    })

    it('a smaller package scheduled: the row says when, and the sheet opens on it with nothing to confirm', async () => {
      seams({
        held: SCHEDULED,
        quote: (payload) =>
          payload.package_qty === 150
            ? {
                ...SCHEDULED,
                message:
                  'Ese cambio ya está programado para el 1 de diciembre de 2026.',
              }
            : payload.package_qty === 400
              ? {
                  ...SCHEDULED,
                  changed: true,
                  direction: 'cancel',
                  package_target: 400,
                  message:
                    'Cancelas el cambio programado; sigues con 400 timbres al mes.',
                }
              : UP,
      })
      mountTienda(
        readyDoor(
          boot(['stamp_packages'], {
            stamps: {
              state: 'active',
              package_qty: 400,
              included: 400,
              used: 20,
              scheduled: SCHEDULED.scheduled,
              kept_until: null,
            },
          }),
        ),
      )
      const line = await find('[data-testid="timbres-programado"]')
      expect(line.textContent).toContain('Goes down to 150 stamps a month on')
      root.querySelector('[data-testid="timbres-cambiar"]').click()
      const sheet = await find('[data-testid="timbres-cambio"]')
      await flush()
      expect(state3.seam).toHaveBeenCalledWith('stamp_package_quote', {
        package_qty: 150,
      })
      expect(sheet.querySelector('[data-qty="150"] input').checked).toBe(true)
      expect(sheet.textContent).toContain('Ese cambio ya está programado')
      const confirm = document.querySelector(
        '[data-testid="timbres-confirmar"]',
      )
      expect(confirm.disabled).toBe(true)
      // Keeping the package held is its own words, never a second «Cancelar».
      choose(400)
      await flush()
      expect(confirm.textContent).toBe('Keep 400 stamps')
      expect(confirm.disabled).toBe(false)
      expect(state3.mutate).not.toHaveBeenCalled()
    })

    it('Boat’s seam switched off closes the sheet', async () => {
      state3.seam.mockResolvedValue({
        ok: false,
        reason: 'disabled',
        message: 'x',
      })
      mountTienda(readyDoor(boot(['stamp_packages'])))
      ;(await find('[data-testid="timbres-cambiar"]')).click()
      await flush()
      expect(
        document.querySelector('[data-testid="timbres-cambio"]'),
      ).toBeNull()
      expect(state3.mutate).not.toHaveBeenCalled()
    })
  })
})
