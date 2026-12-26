import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  accesos,
  ACCESOS_LIMIT,
  agendaPlan,
  continuarCards,
  continuarOpen,
  createReadGate,
  creditToday,
  dayTitle,
  dueMore,
  dueRows,
  eventLink,
  followUpQueueLink,
  followUpRows,
  globalInvoiceToday,
  greeting,
  HOY_PLIEGUE_STORAGE,
  landingOptions,
  loadHoyAvisos,
  loadHoyContinuar,
  loadHoySales,
  periodLabel,
  RESYNC_FRESH_MS,
  salesToday,
  saysMore,
  scanDrafts,
  sourceLink,
  withReturn,
  onboardingSteps,
} from '@/composables/useHoy'
import { PULL_THRESHOLD, pullDistance } from '@/composables/usePullRefresh'
import {
  prefetchHoy,
  takeCarriedHoy,
  takeHoy,
  takeHoyContinuar,
} from '@/utils/hoyPrefetch'
import { call } from 'frappe-ui'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  HOY_CACHE_MAX_AGE_MS,
  HOY_CACHE_PREFIX,
  HOY_MONEY_FRESH_MS,
  readCachedHoy,
  shopDay,
  writeCachedHoy,
  writeCachedSummary,
} from '@/utils/hoyCache'
import { currentScope } from '@/composables/muelleShell'
import { createApp, h, nextTick, ref } from 'vue'
import HoyLlego from '@/components/hoy/HoyLlego.vue'
import { HOY_LLEGO_METHOD, hoyLlegoView } from '@/utils/hoyLlego'
import { formatMoney } from '@/utils/display'
import {
  decisionAnswers,
  decisionDraft,
  hojaOf,
  invitePayload,
  inviteProblems,
  negocioChanges,
  negocioDraft,
  negocioMissing,
  negocioProblems,
  todosGroups,
} from '@/components/primeros/primerosPasos'
import InvitarSheet from '@/components/primeros/InvitarSheet.vue'
import NegocioSheet from '@/components/primeros/NegocioSheet.vue'
import PrimerosPasosSheet from '@/components/primeros/PrimerosPasosSheet.vue'
import ProductoSheet from '@/components/primeros/ProductoSheet.vue'
import { createPliegue } from '@/utils/pliegue'
import { callError } from '@/utils/contactos'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Button', 'Dropdown', 'call', 'getConfig', 'setConfig', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      hoy: async (importOriginal) => ({
        ...(await importOriginal()),
        call: vi.fn(() => Promise.resolve({})),
      }),
      hoyFollowUp: async (importOriginal) => ({
        ...(await importOriginal()),
        call: vi.fn(() => Promise.resolve({})),
      }),
      hoyLlego: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state.call(...args),
          toast: {
            success: (...args) => state.toast(...args),
            error: (...args) => state.error(...args),
            dismiss: (...args) => state.dismiss(...args),
          },
          Button: {
            props: ['label', 'loading'],
            setup:
              (p, { attrs }) =>
              () =>
                h('button', { ...attrs }, p.label),
          },
        }
      },
      hoySales: async (importOriginal) => ({
        ...(await importOriginal()),
        call: vi.fn(() => Promise.resolve({})),
      }),
      hoyPage: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => page.call(...args),
          toast: page.toast,
          // The menu's entries as buttons beside its trigger.
          Dropdown: {
            props: ['options'],
            setup:
              (props, { slots }) =>
              () =>
                h('div', { 'data-dropdown': '' }, [
                  slots.default?.(),
                  ...(props.options || []).map((option) =>
                    h(
                      'button',
                      {
                        'data-option': option.label,
                        onClick: () => option.onClick?.(),
                      },
                      option.label,
                    ),
                  ),
                ]),
          },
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
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      primerosPasos: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state2.call(...args),
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'type', 'form'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    type: props.type || 'button',
                    form: props.form,
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
    },
    () => base,
  )
})

// The mounted Hoy page: its calls, its toasts, the live watchers it registers
// and what «Hecho solo» says changed.
const page = vi.hoisted(() => ({
  call: vi.fn(),
  watches: [],
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  childChange: undefined,
}))

// Pendientes' writes reach the page's server like its other calls.
vi.mock('@/composables/usePendientes', async (importOriginal) => ({
  ...(await importOriginal()),
  pendientesApi: (method, args) =>
    page.call(`doco.pendientes.api.${method}`, args),
}))

// «Hecho solo» as a section that answers its own write: `changed` with its rows, or a plain one.
vi.mock('@/components/hoy/HoyHechoSolo.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['initial', 'pending'],
      emits: ['changed'],
      setup:
        (props, { emit }) =>
        () =>
          h('section', { 'data-hecho-solo': '' }, [
            ...(props.initial?.rows || []).map((row) =>
              h('p', { 'data-accion': row.name }, row.name),
            ),
            h('button', {
              'data-hecho-solo-filas': '',
              onClick: () => emit('changed', page.childChange),
            }),
            h('button', {
              'data-hecho-solo-cambio': '',
              onClick: () => emit('changed'),
            }),
          ]),
    },
  }
})

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toast: vi.fn(),
  error: vi.fn(),
  dismiss: vi.fn(),
  apps: new Set(['doco']),
  load: () => Promise.resolve(),
}))

vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  return {
    useRoute: () => ({ query: {}, params: {} }),
    useRouter: () => ({
      push: vi.fn(),
      replace: vi.fn(() => Promise.resolve()),
    }),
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

vi.mock('@/vendor/muelle-shell/live-sync/vue', () => ({
  useLiveWatch: (hub, doctypes, refetch) =>
    page.watches.push({ doctypes: [...doctypes], refetch }),
}))

vi.mock('@/components/hoy/HoySection.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['title', 'count', 'skeleton', 'collapsed', 'failed'],
      setup:
        (p, { slots, attrs }) =>
        () =>
          h(
            'section',
            {
              ...attrs,
              'data-skeleton': p.skeleton ? '' : undefined,
              'data-failed': p.failed ? '' : undefined,
              'data-collapsed': p.collapsed || undefined,
            },
            [
              h('h2', p.title),
              h('span', { 'data-count': '' }, p.count),
              slots.default?.(),
            ],
          ),
    },
  }
})

const state2 = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('@/components/ui', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('section', { role: 'dialog' }, [
                h('h2', props.title),
                props.subtitle
                  ? h('p', { 'data-subtitle': '' }, props.subtitle)
                  : null,
                slots.default?.(),
                h('footer', slots.actions?.()),
              ])
            : null,
    },
  }
})

// Hoy (/crm/hoy): agenda now/next, continuation cards with the return to Hoy,
// drafts kept in this tab, quick actions from the boot, and pull-to-refresh.
describe('hoy', () => {
  beforeAll(() => useStubs('hoy'))

  const at = (iso) => Date.parse(iso)

  const event = (id, start, end, extra = {}) => ({
    id,
    source: 'Event',
    title: id,
    start,
    end,
    status: 'Open',
    ...extra,
  })

  describe('agendaPlan', () => {
    const events = [
      event('done', '2026-10-08T14:00:00Z', '2026-10-08T15:00:00Z'),
      event('now', '2026-10-08T16:00:00Z', '2026-10-08T17:00:00Z'),
      event('late', '2026-10-08T21:00:00Z', '2026-10-08T22:00:00Z'),
      event('soon', '2026-10-08T18:00:00Z', '2026-10-08T18:30:00Z'),
      event('cancelled', '2026-10-08T19:00:00Z', '2026-10-08T19:30:00Z', {
        status: 'Cancelled',
      }),
      event('all', '2026-10-08T06:00:00Z', '2026-10-09T06:00:00Z', {
        allDay: true,
      }),
    ]

    it('marks Ahora and Siguiente and only counts what already ended', () => {
      const plan = agendaPlan(events, at('2026-10-08T16:30:00Z'))
      expect(plan.rows.map((row) => [row.id, row.state])).toEqual([
        ['now', 'now'],
        ['soon', 'next'],
        ['late', 'later'],
        ['all', 'allday'],
      ])
      expect(plan.earlier).toBe(1)
      expect(plan.total).toBe(5)
    })

    it('has no Siguiente once the day is over', () => {
      const plan = agendaPlan(events, at('2026-10-08T23:00:00Z'))
      expect(plan.rows.map((row) => row.id)).toEqual(['all'])
      expect(plan.earlier).toBe(4)
    })
  })

  describe('links back to Hoy', () => {
    it('adds the return protocol to any local path', () => {
      expect(withReturn('/posapp/')).toBe(
        '/posapp/?return_to=%2Fcrm%2Fhoy&return_label=Hoy',
      )
      expect(withReturn('/compras/nueva?x=1')).toContain('x=1&return_to=')
    })

    it('opens an event in the Agenda day view with the calendars Hoy read', () => {
      const link = eventLink(
        { source: 'Patient Appointment', id: 'APP-1' },
        '2026-10-08',
        ['Event', 'Patient Appointment'],
      )
      const url = new URL(link, 'https://x.invalid')
      expect(url.pathname).toBe('/agenda')
      expect(Object.fromEntries(url.searchParams)).toEqual({
        view: 'day',
        date: '2026-10-08',
        event: 'Patient Appointment:APP-1',
        cal: 'Event,Patient Appointment',
        return_to: '/crm/hoy',
        return_label: 'Hoy',
      })
      expect(eventLink(null, '2026-10-08', ['Event'])).not.toContain('cal=')
    })

    it('opens a post (Redes) in its composer, with the way back to Hoy', () => {
      const link = eventLink(
        { source: 'Redes', id: 'SP-00042' },
        '2026-11-16',
        ['Event', 'Redes'],
      )
      const url = new URL(link, 'https://x.invalid')
      expect(url.pathname).toBe('/social')
      expect(Object.fromEntries(url.searchParams)).toEqual({
        post: 'SP-00042',
        return_to: '/crm/hoy',
        return_label: 'Hoy',
      })
    })
  })

  describe('Para ahora', () => {
    it('lists overdue before due today and knows when there is more', () => {
      const section = {
        available: true,
        overdue: { rows: [{ name: 'A' }], has_more: false },
        today: { rows: [{ name: 'B' }], has_more: true },
      }
      expect(dueRows(section).map((row) => row.name)).toEqual(['A', 'B'])
      expect(dueMore(section)).toBe(true)
      expect(dueRows({ available: false })).toEqual([])
    })
  })

  describe('continuarCards', () => {
    it('turns each reported source into a card that opens its app and comes back', () => {
      const cards = continuarCards(
        {
          items: [
            {
              key: 'pos',
              opened_at: '2026-10-08T15:05:00Z',
              pos_profile: 'Mostrador',
              url: '/posapp/',
            },
            {
              key: 'taller',
              count: 2,
              capped: false,
              url: '/taller/orders',
              rows: [
                {
                  name: 'RO-1',
                  title: 'iPhone 13 · Pantalla',
                  status: 'En Trabajo',
                  url: '/taller/orders/RO-1',
                },
              ],
            },
            {
              key: 'clinica',
              waiting: 1,
              active: 3,
              url: '/clinica/reception',
            },
          ],
          sources: [
            {
              key: 'taller.unassigned_repairs',
              label: 'Reparaciones sin asignar',
              count: 4,
              url: '/taller/monitor',
              rows: [
                { name: 'RO-9', title: 'Moto G', url: '/taller/orders/RO-9' },
              ],
              action: { label: 'Asignar', method: 'taller.api.hoy.assign' },
            },
          ],
        },
        {
          drafts: [
            { key: 'k', title: 'New contact', to: '/contactos?create=1' },
          ],
          timeZone: 'America/Mazatlan',
          locale: 'es-MX',
        },
      )
      expect(cards.map((card) => card.key)).toEqual([
        'pos',
        'taller',
        'clinica',
        'taller.unassigned_repairs',
        'drafts',
      ])
      expect(cards[0].href).toBe(withReturn('/posapp/'))
      expect(cards[0].detail).toContain('Mostrador')
      expect(cards[1].rows[0].href).toBe(withReturn('/taller/orders/RO-1'))
      expect(cards[3].source.action.method).toBe('taller.api.hoy.assign')
      expect(cards[4].rows[0].to).toBe('/contactos?create=1')
    })

    it('a source with nothing to do draws no card', () => {
      expect(
        continuarCards({
          items: [],
          sources: [{ key: 'q', label: 'Cola', count: 0, rows: [] }],
        }),
      ).toEqual([])
    })

    it('draws nothing for sources the server did not report', () => {
      expect(continuarCards({ items: [], sources: [] })).toEqual([])
      expect(continuarCards(null)).toEqual([])
    })

    it('opens what Desk Hoy showed (purchases, bills, first steps) inside Muelle and comes back', () => {
      const [compras, gastos, pasos] = continuarCards({
        items: [],
        sources: [
          {
            key: 'doco.compras',
            label: 'Compras por continuar',
            count: 3,
            url: '/crm/compras',
            rows: [
              {
                name: 'PUR-ORD-1',
                title: 'Proveedor A',
                detail: 'Por recibir · Proveedor A',
                url: '/crm/compras/orden/PUR-ORD-1',
              },
              {
                name: 'PUR-SQTN-1',
                title: 'Cotización',
                url: '/app/supplier-quotation/PUR-SQTN-1',
              },
            ],
          },
          {
            key: 'doco.gastos',
            label: 'Facturas de proveedor',
            count: 1,
            url: '/crm/gastos',
            rows: [],
          },
          {
            key: 'abordo.primeros_pasos',
            label: 'Primeros pasos',
            detail: '2 de 5 listos',
            count: 3,
            url: '/app/primeros-pasos',
            rows: [{ name: 'negocio', title: 'Completa', url: null }],
            action: {
              label: 'Ocultar',
              method: 'abordo.primeros_pasos.hoy.hide',
            },
          },
        ],
      })
      // Pages of this app open in the router, with the return to Hoy.
      expect(compras.to).toBe(withReturn('/compras'))
      expect(compras.href).toBeUndefined()
      expect(compras.rows[0].to).toBe(withReturn('/compras/orden/PUR-ORD-1'))
      // A stage still on its native form opens there, and also comes back.
      expect(compras.rows[1].href).toBe(
        withReturn('/app/supplier-quotation/PUR-SQTN-1'),
      )
      expect(compras.rows[1].to).toBeUndefined()
      expect(compras.icon).toBe('lucide-shopping-cart')
      expect(gastos.icon).toBe('lucide-receipt')
      // The provider's own summary replaces the count line.
      expect(pasos.detail).toBe('2 de 5 listos')
      expect(compras.detail).toBe('3 to handle')
      // A step that waits on an earlier one has no link, only its reason.
      expect(pasos.rows[0].href).toBe('')
      expect(pasos.source.action.method).toBe('abordo.primeros_pasos.hoy.hide')
    })

    it('a folded group carries its figure, and its own line only when it says more', () => {
      const [taller, compras, explicar, archivos] = continuarCards({
        items: [
          { key: 'taller', count: 30, capped: true, url: '/taller', rows: [] },
        ],
        sources: [
          { key: 'doco.compras', label: 'Compras', count: 29, rows: [] },
          {
            key: 'doco.explicar',
            label: 'Por explicar',
            count: 5,
            detail: '4 con respuesta sugerida',
            rows: [],
          },
          {
            key: 'doco.archivos',
            label: 'Archivos',
            count: 289,
            capped: true,
            detail: '289',
            rows: [],
          },
        ],
      })
      expect(compras.count).toBe('29')
      // The fallback line stays on a card without rows; the header never says it.
      expect(compras.detail).toBe('29 to handle')
      expect(compras.note).toBe('')
      expect(explicar.note).toBe('4 con respuesta sugerida')
      expect(archivos.count).toBe('289+')
      expect(archivos.note).toBe('')
      expect(taller.count).toBe('30+')
      expect(saysMore('29 to handle', 29)).toBe('')
      expect(saysMore(' 2 por recibir ', 2)).toBe('2 por recibir')
    })
  })

  describe('Continuar folds', () => {
    const group = (key, rows = 1) => ({
      key,
      rows: Array.from({ length: rows }, (_, n) => ({ key: `${key}-${n}` })),
    })

    it('with two or more groups each starts folded; a group alone opens', () => {
      expect([...continuarOpen([group('a'), group('b')])]).toEqual([])
      expect([...continuarOpen([group('a'), group('caja', 0)])]).toEqual(['a'])
      expect([...continuarOpen([])]).toEqual([])
    })

    it('what the person opened or folded wins over the default', () => {
      const open = continuarOpen([group('a'), group('b'), group('c')], {
        b: true,
        z: true,
      })
      expect([...open]).toEqual(['b'])
      expect([...continuarOpen([group('a')], { a: false })]).toEqual([])
    })

    it('is kept per company on the device, and only for the tab when storage refuses', () => {
      const data = new Map()
      const storage = {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, String(value)),
      }
      const memory = createPliegue({
        key: HOY_PLIEGUE_STORAGE,
        storage: () => storage,
      })
      memory.write('Doco', { open: { 'doco.compras': true } })
      memory.write('Mumu', { open: { 'doco.compras': false } })
      const again = createPliegue({
        key: HOY_PLIEGUE_STORAGE,
        storage: () => storage,
      })
      expect(again.read('Doco')).toEqual({ open: { 'doco.compras': true } })
      expect(again.read('Mumu')).toEqual({ open: { 'doco.compras': false } })
      const refusing = createPliegue({
        key: HOY_PLIEGUE_STORAGE,
        storage: () => {
          throw new DOMException('denied', 'SecurityError')
        },
      })
      refusing.write('Doco', { open: { a: true } })
      expect(refusing.read('Doco')).toEqual({ open: { a: true } })
    })
  })

  describe('sourceLink', () => {
    it('routes /crm pages in the app and other apps by URL', () => {
      expect(sourceLink('/crm')).toEqual({ to: withReturn('/') })
      expect(sourceLink('/crm/gastos/factura/X')).toEqual({
        to: withReturn('/gastos/factura/X'),
      })
      expect(sourceLink('/crmx/a')).toEqual({ href: withReturn('/crmx/a') })
      expect(sourceLink('/taller/orders/RO-1')).toEqual({
        href: withReturn('/taller/orders/RO-1'),
      })
      expect(sourceLink('')).toEqual({ href: '' })
    })
  })

  describe('scanDrafts', () => {
    const storage = (entries) => {
      const map = new Map(Object.entries(entries))
      return Object.assign(Object.fromEntries(map), {
        getItem: (key) => map.get(key) ?? null,
      })
    }

    it('lists dirty Contactos drafts and my Compras drafts, newest first', () => {
      const rows = scanDrafts(
        storage({
          'contactos:s|ana:draft:note:customer:CUST-1': JSON.stringify({
            dirty: true,
            savedAt: 1,
          }),
          'contactos:s|ana:draft:identity:new:new': JSON.stringify({
            dirty: true,
            savedAt: 3,
          }),
          'contactos:s|ana:draft:tag:customer:CUST-2': JSON.stringify({
            dirty: false,
          }),
          'contactos:s|otro:draft:note:customer:CUST-3': JSON.stringify({
            dirty: true,
          }),
          'muelle:compras:draft:ana@x:PO-1': JSON.stringify({
            at: 2,
            form: {},
          }),
          'muelle:compras:draft:otro@x:PO-2': JSON.stringify({
            at: 9,
            form: {},
          }),
          'muelle:compras:draft:ana@x:broken': '{',
        }),
        { scope: 's|ana', user: 'ana@x' },
      )
      expect(rows.map((row) => row.to)).toEqual([
        '/contactos?create=1',
        '/compras/orden/PO-1',
        '/contactos/customer/CUST-1',
      ])
    })
  })

  describe('accesos', () => {
    const boot = (modules) => ({ modules })
    const on = (capabilities) => ({ enabled: true, capabilities })

    it('offers only what the boot allows, at most six', () => {
      const items = accesos(
        boot({
          pendientes: on({ read: true, create: true }),
          agenda: on({ read: true, create: false }),
          contactos: on({ read: true, create: true }),
          compras: { enabled: false, capabilities: { create: true } },
        }),
      )
      expect(items.map((item) => item.key)).toEqual([
        'pendientes.create',
        'contactos.create',
      ])
      expect(items[0].to).toContain('return_to=%2Fcrm%2Fhoy')
      const all = Object.fromEntries(
        [
          'pendientes',
          'agenda',
          'contactos',
          'compras',
          'garantias',
          'cobranza',
          'gastos',
          'archivos',
        ].map((key) => [key, on({ read: true, create: true })]),
      )
      expect(accesos(boot(all))).toHaveLength(ACCESOS_LIMIT)
      expect(accesos(null)).toEqual([])
    })

    it('keeps one slot for the shop manual once there is something to read', () => {
      const all = Object.fromEntries(
        [
          'pendientes',
          'agenda',
          'contactos',
          'compras',
          'garantias',
          'cobranza',
        ].map((key) => [key, on({ read: true, create: true })]),
      )
      const reader = accesos(
        boot({ ...all, manual: on({ read: true, published: true }) }),
      )
      expect(reader).toHaveLength(ACCESOS_LIMIT)
      expect(reader.at(-1)).toMatchObject({ key: 'manual.read', to: '/manual' })
      // Nothing published yet: a reader gets no tile, an editor always does.
      expect(
        accesos(boot({ ...all, manual: on({ read: true, published: false }) }))
          .map((item) => item.key)
          .includes('manual.read'),
      ).toBe(false)
      expect(
        accesos(boot({ manual: on({ read: true, write: true }) })).map(
          (item) => item.key,
        ),
      ).toEqual(['manual.read'])
    })
  })

  describe('where Muelle opens', () => {
    it('offers automatic, Hoy and the modules the worker has', () => {
      const options = landingOptions([
        { key: 'hoy', label: 'Hoy' },
        { key: 'pendientes', label: 'Pendientes' },
        { key: 'avisos', label: 'Avisos' },
        { key: 'ventas', label: 'Ventas' },
      ])
      expect(options.map((option) => option.value)).toEqual([
        '',
        'hoy',
        'pendientes',
        'ventas',
      ])
    })
  })

  describe('header copy', () => {
    it('greets by the shop clock and names the day', () => {
      expect(
        greeting(new Date('2026-10-08T15:00:00Z'), 'America/Mazatlan'),
      ).toBe('Good morning')
      expect(
        greeting(new Date('2026-10-09T03:00:00Z'), 'America/Mazatlan'),
      ).toBe('Good evening')
      expect(dayTitle('2026-10-08', 'es-MX')).toBe('jueves, 8 de octubre')
      expect(dayTitle('bad', 'es-MX')).toBe('')
    })
  })

  describe('pull-to-refresh', () => {
    it('resists the finger and needs the threshold', () => {
      expect(pullDistance(-10)).toBe(0)
      expect(pullDistance(100)).toBe(50)
      expect(pullDistance(1000)).toBeLessThanOrEqual(96)
      expect(pullDistance(2 * PULL_THRESHOLD)).toBe(PULL_THRESHOLD)
    })
  })

  describe('prefetch', () => {
    it('starts one read with the boot and hands it over once', async () => {
      call.mockClear()
      prefetchHoy()
      prefetchHoy()
      expect(call).toHaveBeenCalledTimes(1)
      expect(call).toHaveBeenCalledWith('crm.api.hoy.page')
      expect(takeHoy()).toBeTruthy()
      expect(takeHoy()).toBeNull()
    })

    it('hands over the day the HTML carried at once, once', async () => {
      call.mockClear()
      const day = { today: '2026-12-18', continuar: { available: true } }
      window.muelle_hoy_boot = day
      expect(takeCarriedHoy()).toBe(day)
      expect(takeCarriedHoy()).toBeNull()
      expect(takeHoy()).toBeNull()
      expect(call).not.toHaveBeenCalled()
    })

    it('leaves a day read started in <head> to takeHoy', async () => {
      const early = Promise.resolve({ today: '2026-12-18' })
      window.__muelle_hoy_promise__ = early
      expect(takeCarriedHoy()).toBeNull()
      expect(await takeHoy()).toEqual({ today: '2026-12-18' })
    })

    it('hands over «Continuar» started in <head> once', async () => {
      window.__muelle_hoy_continuar__ = Promise.resolve({
        continuar: { available: true },
      })
      expect(await takeHoyContinuar()).toEqual({
        continuar: { available: true },
      })
      expect(takeHoyContinuar()).toBeNull()
    })
  })

  describe('reads apart from the day', () => {
    it('«Continuar» reads the server copy, or fresh, or what <head> started', async () => {
      call.mockClear()
      await loadHoyContinuar()
      await loadHoyContinuar({ fresh: true })
      expect(call.mock.calls).toEqual([
        ['crm.api.hoy.continuar'],
        ['crm.api.hoy.continuar', { fresh: 1 }],
      ])
      call.mockClear()
      const head = { continuar: { available: true } }
      expect(await loadHoyContinuar({ started: Promise.resolve(head) })).toBe(
        head,
      )
      expect(call).not.toHaveBeenCalled()
      // A <head> read that failed is asked again.
      await loadHoyContinuar({ started: Promise.resolve(null) })
      expect(call).toHaveBeenCalledWith('crm.api.hoy.continuar')
    })

    it('the avisos section has its own read', async () => {
      call.mockClear()
      await loadHoyAvisos()
      expect(call).toHaveBeenCalledWith('crm.api.hoy.avisos_section')
    })
  })
})

describe('hoyCache', () => {
  beforeAll(() => useStubs('hoyCache'))

  const SCOPE = 'muelle.test:ana%40example.test:abc123'

  const answer = (extra = {}) => ({
    user: 'ana@example.test',
    continuar: { available: true },
    ...extra,
  })

  beforeEach(() => {
    localStorage.clear()
  })

  describe('Hoy keeps its last answer per site, user and roles scope', () => {
    it('the saved answer comes back for the same scope', () => {
      writeCachedHoy(SCOPE, answer({ full_name: 'Ana' }))
      expect(readCachedHoy(SCOPE)).toMatchObject({ full_name: 'Ana' })
    })

    it('another user, or the same user after a roles change, does not see it', () => {
      writeCachedHoy(SCOPE, answer())
      expect(readCachedHoy('muelle.test:otro%40example.test:abc123')).toBeNull()
      expect(readCachedHoy('muelle.test:ana%40example.test:xyz789')).toBeNull()
    })

    it('a write under a new roles scope drops the same user’s older copies', () => {
      writeCachedHoy('muelle.test:ana%40example.test:old111', answer())
      writeCachedHoy(SCOPE, answer())
      expect(readCachedHoy('muelle.test:ana%40example.test:old111')).toBeNull()
      expect(localStorage.length).toBe(1)
    })

    it('a copy older than the window is not painted', () => {
      writeCachedHoy(SCOPE, answer())
      const key = localStorage.key(0)
      localStorage.setItem(
        key,
        JSON.stringify({
          at: Date.now() - HOY_CACHE_MAX_AGE_MS - 1,
          answer: answer(),
        }),
      )
      expect(readCachedHoy(SCOPE)).toBeNull()
    })

    it('a copy saved under an older answer shape is never painted', () => {
      localStorage.setItem(
        HOY_CACHE_PREFIX + 'v0:' + SCOPE,
        JSON.stringify({ at: Date.now(), answer: answer() }),
      )
      expect(readCachedHoy(SCOPE)).toBeNull()
    })

    it('unreadable storage reads as no copy, and a write that fails is silent', () => {
      localStorage.setItem(HOY_CACHE_PREFIX + 'v1:' + SCOPE, '{not json')
      expect(readCachedHoy(SCOPE)).toBeNull()
      const setItem = Storage.prototype.setItem
      Storage.prototype.setItem = () => {
        throw new Error('QuotaExceededError')
      }
      try {
        expect(() => writeCachedHoy(SCOPE, answer())).not.toThrow()
      } finally {
        Storage.prototype.setItem = setItem
      }
    })

    it('sign-out sweeps the saved Hoy answer with the other per-user shell keys', () => {
      const session = readFileSync(
        resolve(__dirname, '../../src/stores/session.js'),
        'utf8',
      )
      expect(session).toContain("k.startsWith('muelle:hoy:')")
    })

    it('the page paints the saved answer before its read, and saves each answer', () => {
      const page = readFileSync(
        resolve(__dirname, '../../src/pages/Hoy.vue'),
        'utf8',
      )
      expect(page).toContain('readCachedHoy(currentScope())')
      expect(page).toContain('writeCachedHoy(currentScope(), data.value)')
    })
  })

  describe('today’s money is never painted from an older copy', () => {
    const money = {
      ventas: {
        available: true,
        value: 1880,
        facts: [{ label: 'Tickets', value: 2 }],
      },
      credito: {
        available: true,
        label: 'Ventas a crédito',
        items: [{ name: 'X' }],
      },
      factura_global: {
        available: true,
        current: {
          from: '2026-12-07',
          to: '2026-12-13',
          count: 9,
          total: 2100,
        },
      },
      pendientes: { available: true, rows: [{ name: 'TODO-1' }] },
    }

    it('a copy of the last two minutes paints as saved', () => {
      writeCachedHoy(SCOPE, answer(money))
      const saved = readCachedHoy(SCOPE, Date.now() + HOY_MONEY_FRESH_MS - 1000)
      expect(saved.ventas.value).toBe(1880)
      expect(saved.credito.items).toHaveLength(1)
      expect(saved.factura_global.current.total).toBe(2100)
    })

    it('an older copy keeps the cards but holds their figures for the read', () => {
      writeCachedHoy(SCOPE, answer(money))
      const saved = readCachedHoy(SCOPE, Date.now() + HOY_MONEY_FRESH_MS + 1000)
      expect(saved.ventas).toEqual({
        available: true,
        held: true,
        label: undefined,
      })
      expect(saved.credito).toEqual({
        available: true,
        held: true,
        label: 'Ventas a crédito',
      })
      expect(saved.factura_global).toEqual({
        available: true,
        held: true,
        label: undefined,
      })
      // The rest of the day paints as saved.
      expect(saved.pendientes.rows).toHaveLength(1)
      // A card that was off stays off.
      writeCachedHoy(SCOPE, answer({ ventas: { available: false } }))
      expect(
        readCachedHoy(SCOPE, Date.now() + HOY_MONEY_FRESH_MS + 1000).ventas,
      ).toEqual({ available: false })
    })
  })

  describe('the morning opens from yesterday’s copy', () => {
    const EVENING = Date.parse('2026-12-17T23:00:00Z')
    const saveAt = (at, extra) =>
      localStorage.setItem(
        HOY_CACHE_PREFIX + 'v1:' + SCOPE,
        JSON.stringify({
          at,
          answer: answer({
            today: '2026-12-17',
            time_zone: 'UTC',
            pendientes: { available: true, today: { rows: [{ name: 'T-1' }] } },
            agenda: { available: true, events: [{ id: 'E-1' }] },
            avisos: { available: true, groups: [{ key: 'a' }] },
            ...extra,
          }),
        }),
      )

    it('a copy of 13 hours paints, holding what was due and the agenda of its day', () => {
      saveAt(EVENING)
      const saved = readCachedHoy(SCOPE, EVENING + 13 * 3600 * 1000)
      expect(saved.today).toBe('2026-12-18')
      expect(saved.pendientes).toEqual({
        available: true,
        held: true,
        label: undefined,
      })
      expect(saved.agenda).toEqual({
        available: true,
        held: true,
        label: undefined,
      })
      // The rest paints as saved.
      expect(saved.avisos.groups).toHaveLength(1)
      expect(saved.continuar).toEqual({ available: true })
      // A section that was off stays off.
      saveAt(EVENING, { agenda: { available: false, reason: 'x' } })
      expect(readCachedHoy(SCOPE, EVENING + 13 * 3600 * 1000).agenda).toEqual({
        available: false,
        reason: 'x',
      })
    })

    it('a copy of the same day keeps what is due and the agenda', () => {
      saveAt(EVENING - 3 * 3600 * 1000)
      const saved = readCachedHoy(SCOPE, EVENING)
      expect(saved.today).toBe('2026-12-17')
      expect(saved.pendientes.today.rows).toHaveLength(1)
      expect(saved.agenda.events).toHaveLength(1)
    })

    it('the window is a day and a half', () => {
      saveAt(EVENING)
      expect(readCachedHoy(SCOPE, EVENING + HOY_CACHE_MAX_AGE_MS - 1)).not.toBe(
        null,
      )
      expect(readCachedHoy(SCOPE, EVENING + HOY_CACHE_MAX_AGE_MS)).toBeNull()
      expect(HOY_CACHE_MAX_AGE_MS).toBe(36 * 3600 * 1000)
    })

    it('the day is the shop’s, not the phone’s', () => {
      const at = Date.parse('2026-12-18T05:00:00Z')
      expect(shopDay(at, 'UTC')).toBe('2026-12-18')
      expect(shopDay(at, 'America/Mazatlan')).toBe('2026-12-17')
      expect(shopDay(at, 'Not/AZone')).toBe('')
    })
  })
})

// Hoy reads once per render (the live hub's first-connect resync is answered by
// the read in flight) and lists the seller's deals without a next step.
describe('hoyFollowUp', () => {
  beforeAll(() => useStubs('hoyFollowUp'))

  function clock(start = 1000) {
    let t = start
    return { now: () => t, tick: (ms) => (t += ms) }
  }

  describe('createReadGate', () => {
    it('drops the first-connect resync while the first read is in flight', () => {
      const c = clock()
      const gate = createReadGate({ now: c.now })
      gate.start()
      expect(gate.admit({ reason: 'resync', full: true, names: [] })).toBe(
        false,
      )
      expect(gate.end()).toBe(false)
    })

    it('drops a resync that lands just after a read, admits a later one', () => {
      const c = clock()
      const gate = createReadGate({ now: c.now })
      gate.start()
      gate.end()
      c.tick(RESYNC_FRESH_MS - 1)
      expect(gate.admit({ reason: 'resync' })).toBe(false)
      expect(gate.admit({ reason: 'reconcile' })).toBe(false)
      c.tick(1)
      expect(gate.admit({ reason: 'resync' })).toBe(true)
    })

    it('a real change mid-read reloads exactly once after the read', () => {
      const gate = createReadGate({ now: clock().now })
      gate.start()
      expect(gate.admit({ reason: 'change', names: ['T-1'] })).toBe(false)
      expect(gate.admit({ reason: 'change', names: ['T-2'] })).toBe(false)
      expect(gate.end()).toBe(true)
      gate.start()
      expect(gate.end()).toBe(false)
    })

    it('a change with no read in flight reads now; so does an unlabelled push', () => {
      const gate = createReadGate({ now: clock().now })
      gate.start()
      gate.end()
      expect(gate.admit({ reason: 'change' })).toBe(true)
      expect(gate.admit()).toBe(true)
    })

    it('overlapping reads owe the reload only when the last one ends', () => {
      const gate = createReadGate({ now: clock().now })
      gate.start()
      gate.start()
      gate.admit({ reason: 'change' })
      expect(gate.end()).toBe(false)
      expect(gate.end()).toBe(true)
    })
  })

  describe('deals without a next step', () => {
    const section = {
      available: true,
      count: { value: 2, capped: false },
      rows: [
        { name: 'CRM-DEAL-1', title: 'iPhone 12 — Ana', status: 'Approved' },
        { name: 'CRM DEAL/2', title: 'Juan', status: null },
      ],
    }

    it('each row opens its deal and returns to Hoy', () => {
      const rows = followUpRows(section)
      expect(rows.map((row) => row.to)).toEqual([
        '/deals/CRM-DEAL-1?return_to=%2Fcrm%2Fhoy&return_label=Hoy',
        '/deals/CRM%20DEAL%2F2?return_to=%2Fcrm%2Fhoy&return_label=Hoy',
      ])
      expect(rows[0].title).toBe('iPhone 12 — Ana')
    })

    it('«See all» opens the list on «Sin seguimiento», narrowed to me', () => {
      expect(followUpQueueLink({ ...section, owner: 'ana@x.mx' })).toBe(
        '/deals?follow_up=missing&owner=ana%40x.mx&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
      )
      expect(followUpQueueLink(section)).toBe(
        '/deals?follow_up=missing&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
      )
    })

    it('no section for someone who sells nothing', () => {
      expect(followUpRows({ available: false })).toEqual([])
      expect(followUpRows(undefined)).toEqual([])
      expect(followUpQueueLink({ available: false })).toBe(null)
    })
  })

  describe('es-MX catalog', () => {
    it('translates every string the follow-up section shows', async () => {
      const { readFileSync } = await import('node:fs')
      const { dirname, resolve } = await import('node:path')
      const { fileURLToPath } = await import('node:url')
      const here = dirname(fileURLToPath(import.meta.url))
      const po = readFileSync(
        resolve(here, '../../../crm/locale/es.po'),
        'utf8',
      )
      const catalog = new Set(
        [
          ...po.matchAll(
            /^msgid "((?:[^"\\]|\\.)*)"\nmsgstr "(?:[^"\\]|\\.)+"/gm,
          ),
        ].map((m) => m[1]),
      )
      for (const text of [
        'Deals without a next step',
        'Every open deal of yours has a next step.',
        'Schedule',
        'See all',
      ])
        expect(catalog.has(text), text).toBe(true)
      // The row's verb carries Hoy's context, so a Desk «Programación» for
      // the bare word never reaches it; a pendiente's priority is feminine.
      expect(po).toContain('msgctxt "Hoy"\nmsgid "Schedule"\nmsgstr "Agendar"')
      expect(po).toContain(
        'msgctxt "Pendientes"\nmsgid "Medium"\nmsgstr "Media"',
      )
    })
  })

  describe('team follow-ups overdue (managers)', () => {
    it('each owner opens the list on «Vencidos» for them; no owner opens the whole queue', async () => {
      const { teamOverdueRows } = await import('@/composables/useHoy')
      const rows = teamOverdueRows({
        available: true,
        rows: [
          { owner: 'ana@x.mx', name: 'Ana', count: 4 },
          { owner: '', name: '', count: 2 },
        ],
      })
      expect(rows.map((row) => row.to)).toEqual([
        '/deals?follow_up=overdue&owner=ana%40x.mx&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
        '/deals?follow_up=overdue&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
      ])
      expect(teamOverdueRows({ available: false })).toEqual([])
    })

    it('its strings are in the es-MX catalog', async () => {
      const { readFileSync } = await import('node:fs')
      const { dirname, resolve } = await import('node:path')
      const { fileURLToPath } = await import('node:url')
      const here = dirname(fileURLToPath(import.meta.url))
      const po = readFileSync(
        resolve(here, '../../../crm/locale/es.po'),
        'utf8',
      )
      for (const text of [
        'Team follow-ups overdue',
        'No follow-up of your team is overdue.',
        'No owner',
        'Next step due {0}: {1} — {2}',
        'Overdue since {0}: {1} — {2} ({3})',
      ])
        expect(po, text).toMatch(
          new RegExp(
            `msgid "${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\nmsgstr "[^"]+"`,
          ),
        )
    })
  })
})

// «Hoy llegó» on Hoy (doco assistant/ronda/entradas.hoy_llego): the morning
// brief's «what came in» block and the same cards. The view keeps /crm links
// inside the app, the card hides where there is nothing of the person's, and a
// tap runs the round's own «Hacerlo» / «Mañana» and reads the card again.
describe('hoyLlego', () => {
  beforeAll(() => useStubs('hoyLlego'))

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
    state.dismiss.mockReset()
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
      // only the server says a tap just marks it seen
      expect(view.cards.map((c) => c.seen)).toEqual([false, false])
      expect(
        hoyLlegoView({
          ...ANSWER,
          tarjetas: [{ ...ANSWER.tarjetas[1], visto: true }],
        }).cards[0].seen,
      ).toBe(true)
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

    // A tap answers on the card at once; each write's answer carries the cards, and nothing is read after it.
    const reads = () =>
      state.call.mock.calls.filter(([method]) => method === HOY_LLEGO_METHOD)
        .length

    it('«Mañana» takes the card off at the tap, and «Deshacer» brings it back', async () => {
      state.call.mockResolvedValueOnce({
        ...ANSWER,
        volver: 'doco.docoutils.assistant.ronda.api.hoy_volver',
        vuelve: '08:30',
      })
      await mount()
      let answer
      state.call.mockReturnValueOnce(
        new Promise((resolve) => (answer = resolve)),
      )
      $('[data-hoy-llego-tarjeta="HLZ-2"] [data-hoy-llego-manana]').click()
      await nextTick()
      expect($('[data-hoy-llego-tarjeta="HLZ-2"]')).toBeNull()
      expect(state.call).toHaveBeenCalledWith(ANSWER.manana, { name: 'HLZ-2' })
      const [said, options] = state.toast.mock.calls.at(-1)
      expect(said).toBe('Tomorrow at 08:30 it comes back.')
      answer({ ok: true, tarjetas: ANSWER.tarjetas.slice(0, 1) })
      await flush()
      expect($$('[data-hoy-llego-tarjeta]').length).toBe(1)
      state.call.mockResolvedValueOnce({ ok: true, tarjetas: ANSWER.tarjetas })
      options.action.onClick()
      await nextTick()
      expect($('[data-hoy-llego-tarjeta="HLZ-2"]')).not.toBeNull()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'doco.docoutils.assistant.ronda.api.hoy_volver',
        { name: 'HLZ-2' },
      )
      expect($$('[data-hoy-llego-tarjeta]').length).toBe(2)
      expect(reads()).toBe(1)
    })

    it('«Hacerlo» says «Doing it…» until the receipt, and the card leaves with it', async () => {
      state.call.mockResolvedValueOnce(ANSWER)
      await mount()
      let receipt
      state.call.mockReturnValueOnce(
        new Promise((resolve) => (receipt = resolve)),
      )
      $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-hacer]').click()
      await flush()
      const [method, args] = state.call.mock.calls.at(-1)
      expect(method).toBe(ANSWER.hacer)
      expect(args.name).toBe('HLZ-1')
      expect(args.request_id).toBeTruthy()
      // a card that can move money never shows done before the server says so
      expect(
        $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-haciendo]')
          .textContent,
      ).toBe('Doing it…')
      expect(
        $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-manana]'),
      ).toBeNull()
      expect(state.toast).not.toHaveBeenCalled()
      // the other cards stay live
      expect(
        $('[data-hoy-llego-tarjeta="HLZ-2"] [data-hoy-llego-hacer]'),
      ).not.toBeNull()
      receipt({
        ok: true,
        message: 'Quedó ligado',
        tarjetas: ANSWER.tarjetas.slice(1),
      })
      await flush()
      expect(state.toast).toHaveBeenCalledWith('Quedó ligado')
      expect($$('[data-hoy-llego-tarjeta]').length).toBe(1)
      expect(reads()).toBe(1)
    })

    it("a refused «Mañana» brings the card back with the server's sentence", async () => {
      state.call.mockResolvedValueOnce(ANSWER)
      await mount()
      state.call.mockResolvedValueOnce({
        ok: false,
        message: 'Ya no es tuyo',
        tarjetas: ANSWER.tarjetas,
      })
      state.toast.mockReturnValueOnce('manana-HLZ-2')
      $('[data-hoy-llego-tarjeta="HLZ-2"] [data-hoy-llego-manana]').click()
      await flush()
      expect(state.call).toHaveBeenCalledWith(ANSWER.manana, { name: 'HLZ-2' })
      // the toast that said it went is taken back
      expect(state.dismiss).toHaveBeenCalledWith('manana-HLZ-2')
      expect(
        $('[data-hoy-llego-tarjeta="HLZ-2"] [data-hoy-llego-motivo]')
          .textContent,
      ).toContain('Ya no es tuyo')
      expect(reads()).toBe(1)
    })

    it('a lost «Hacerlo» answer goes again as the same request, then waits for «Retry»', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        state.call.mockResolvedValueOnce(ANSWER)
        await mount()
        const gone = Object.assign(new Error('Failed to fetch'), { status: 0 })
        state.call.mockRejectedValueOnce(gone)
        state.call.mockRejectedValueOnce(gone)
        $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-hacer]').click()
        await flush()
        await vi.advanceTimersByTimeAsync(1600)
        await flush()
        const sent = state.call.mock.calls
          .filter(([method]) => method === ANSWER.hacer)
          .map(([, args]) => args.request_id)
        expect(sent.length).toBe(2)
        expect(sent[1]).toBe(sent[0])
        expect(
          $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-motivo]')
            .textContent,
        ).toContain('No answer came back.')
        // the first run may still be going: the server says so and runs nothing
        state.call.mockResolvedValueOnce({ ok: false, running: true })
        state.call.mockResolvedValueOnce({
          ok: true,
          message: 'Quedó ligado',
          tarjetas: ANSWER.tarjetas.slice(1),
        })
        $(
          '[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-reintentar]',
        ).click()
        await flush()
        await vi.advanceTimersByTimeAsync(1600)
        await flush()
        const again = state.call.mock.calls
          .filter(([method]) => method === ANSWER.hacer)
          .map(([, args]) => args.request_id)
        expect(new Set(again)).toEqual(new Set([sent[0]]))
        expect(state.toast).toHaveBeenCalledWith('Quedó ligado')
        expect($('[data-hoy-llego-tarjeta="HLZ-1"]')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    // HLZ-2 has no card to run: «Ya lo vi» only marks it seen
    const SEEN = {
      ...ANSWER,
      tarjetas: [ANSWER.tarjetas[0], { ...ANSWER.tarjetas[1], visto: true }],
    }

    it('«Ya lo vi» takes the card off at the tap; a refusal brings it back with why', async () => {
      state.call.mockResolvedValueOnce(SEEN)
      await mount()
      let answer
      state.call.mockReturnValueOnce(
        new Promise((resolve) => (answer = resolve)),
      )
      $('[data-hoy-llego-tarjeta="HLZ-2"] [data-hoy-llego-hacer]').click()
      await nextTick()
      expect($('[data-hoy-llego-tarjeta="HLZ-2"]')).toBeNull()
      expect($('[data-hoy-llego-haciendo]')).toBeNull()
      const [method, args] = state.call.mock.calls.at(-1)
      expect(method).toBe(ANSWER.hacer)
      expect(args.name).toBe('HLZ-2')
      answer({ ok: false, message: 'Ese aviso ya no te toca.' })
      await flush()
      expect(
        $('[data-hoy-llego-tarjeta="HLZ-2"] [data-hoy-llego-motivo]')
          .textContent,
      ).toContain('Ese aviso ya no te toca.')
      expect(reads()).toBe(1)
    })

    it('a request whose first run is still going says so, with «Retry», not as a lost answer', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        state.call.mockResolvedValueOnce(ANSWER)
        await mount()
        const still = {
          ok: false,
          running: true,
          message: 'Muelle todavía lo está haciendo.',
        }
        state.call.mockResolvedValueOnce(still)
        state.call.mockResolvedValueOnce(still)
        $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-hacer]').click()
        await flush()
        await vi.advanceTimersByTimeAsync(1600)
        await flush()
        expect(
          state.call.mock.calls.filter(([m]) => m === ANSWER.hacer).length,
        ).toBe(2)
        const said = $(
          '[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-motivo]',
        )
        expect(said.textContent.trim()).toBe('Muelle todavía lo está haciendo.')
        expect(said.getAttribute('role')).toBe('status')
        expect(said.classList.contains('text-ink-red-7')).toBe(false)
        expect(
          $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-reintentar]'),
        ).not.toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('a «Mañana» whose answer is lost twice is decided by one read', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        state.call.mockResolvedValueOnce(ANSWER)
        await mount()
        const gone = Object.assign(new Error('Failed to fetch'), { status: 0 })
        state.call.mockRejectedValueOnce(gone)
        state.call.mockRejectedValueOnce(gone)
        // it got there: the server no longer lists it
        state.call.mockResolvedValueOnce({
          ...ANSWER,
          tarjetas: ANSWER.tarjetas.slice(0, 1),
        })
        $('[data-hoy-llego-tarjeta="HLZ-2"] [data-hoy-llego-manana]').click()
        await flush()
        await vi.advanceTimersByTimeAsync(1600)
        await flush()
        expect(reads()).toBe(2)
        expect($('[data-hoy-llego-tarjeta="HLZ-2"]')).toBeNull()
        expect($('[data-hoy-llego-motivo]')).toBeNull()
        // it never got there: the read still lists it, and it comes back said so
        state.call.mockRejectedValueOnce(gone)
        state.call.mockRejectedValueOnce(gone)
        state.call.mockResolvedValueOnce(ANSWER)
        $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-manana]').click()
        await flush()
        await vi.advanceTimersByTimeAsync(1600)
        await flush()
        expect(reads()).toBe(3)
        expect(
          $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-motivo]')
            .textContent,
        ).toContain('No answer came back.')
      } finally {
        vi.useRealTimers()
      }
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

    it('renders from the initial prop from hoy.page without firing a second RPC', async () => {
      host = document.createElement('div')
      document.body.appendChild(host)
      app = createApp({
        render: () => h(HoyLlego, { initial: ANSWER }),
      })
      app.config.globalProperties.__ = (s) => s
      app.mount(host)
      await flush()
      expect(state.call).not.toHaveBeenCalled()
      expect($('[data-hoy-llego-linea="correo"]')).not.toBeNull()
      expect($$('[data-hoy-llego-tarjeta]').length).toBe(2)
    })

    it('an answered card hands the page its cards, with no read of the day', async () => {
      host = document.createElement('div')
      document.body.appendChild(host)
      const changed = vi.fn()
      app = createApp({
        render: () => h(HoyLlego, { initial: ANSWER, onChanged: changed }),
      })
      app.config.globalProperties.__ = (s) => s
      app.mount(host)
      await flush()
      state.call.mockResolvedValueOnce({
        ok: true,
        message: 'Quedó ligado',
        tarjetas: ANSWER.tarjetas.slice(1),
      })
      $('[data-hoy-llego-tarjeta="HLZ-1"] [data-hoy-llego-hacer]').click()
      await flush()
      expect($$('[data-hoy-llego-tarjeta]').length).toBe(1)
      expect(changed).toHaveBeenCalledTimes(1)
      expect(changed).toHaveBeenCalledWith({
        section: 'llego',
        rows: ANSWER.tarjetas.slice(1),
      })
      expect(reads()).toBe(0)
    })

    it('waits while pending is true and never fires an RPC when initial arrives', async () => {
      host = document.createElement('div')
      document.body.appendChild(host)
      const initial = ref(undefined)
      const pending = ref(true)
      app = createApp({
        setup: () => () =>
          h(HoyLlego, { initial: initial.value, pending: pending.value }),
      })
      app.config.globalProperties.__ = (s) => s
      app.mount(host)
      await flush()
      expect(state.call).not.toHaveBeenCalled()
      initial.value = ANSWER
      pending.value = false
      await flush()
      expect(state.call).not.toHaveBeenCalled()
      expect($('[data-hoy-llego-linea="correo"]')).not.toBeNull()
    })
  })
})

// Hoy «Ventas de hoy»: Resultados' Ventas card for today, its facts, yesterday
// as context and the drill into the sales list with the return to Hoy. Hoy
// «Credit sales»: the Credito card, what Payjoy pays later, one row per sale.
describe('hoySales', () => {
  beforeAll(() => useStubs('hoySales'))

  const money = (n) => formatMoney(n, 'MXN')

  const SECTION = {
    available: true,
    currency: 'MXN',
    value: 1520.5,
    prev: 980,
    facts: [
      { label: 'Without VAT', value: 1310.78, format: 'money' },
      { label: 'Tickets', value: 12, format: 'count' },
    ],
    attention: {
      label: '1 cancelled · $200.00',
      drill: {
        path: '/crm/resultados/documentos',
        query: { tipo: 'canceladas', periodo: 'hoy' },
      },
    },
    drill: {
      label: 'See sales',
      path: '/crm/resultados/documentos',
      query: {
        tipo: 'ventas',
        periodo: 'hoy',
        compara: 'anterior',
        tienda: '',
      },
    },
  }

  const CREDIT = {
    available: true,
    currency: 'MXN',
    label: 'Credit sales',
    format: 'money',
    value: 3041,
    value_label: 'Payjoy pays later',
    facts: [
      { label: 'Sales', value: 2, format: 'count' },
      { label: 'Down payments', value: 769, format: 'money' },
    ],
    items: [
      {
        name: 'ACC-SINV-2026-04095',
        label: 'valeria guadalupe · Payjoy',
        customer: 'valeria guadalupe',
        provider: 'Payjoy',
        href: '/crm/resultados/documento/Sales%20Invoice/ACC-SINV-2026-04095',
        price: 3900,
        charged: 469,
        pays: 3041,
        missing_price: false,
      },
      {
        name: 'ACC-SINV-2026-04096',
        label: 'Cristhian · Payjoy',
        customer: 'Cristhian',
        provider: 'Payjoy',
        href: '/crm/resultados/documento/Sales%20Invoice/ACC-SINV-2026-04096',
        price: 0,
        charged: 300,
        pays: null,
        missing_price: true,
      },
    ],
    attention: {
      label: '1 without their credit price: upload the provider’s receipt',
      drill: {
        path: '/crm/resultados/documentos',
        query: { tipo: 'credito', periodo: 'hoy' },
      },
    },
    drill: {
      label: 'See credit sales',
      path: '/crm/resultados/documentos',
      query: { tipo: 'credito', periodo: 'hoy' },
    },
  }

  describe('salesToday', () => {
    it('shows the total, the facts and yesterday as a whole-day total', () => {
      const sales = salesToday(SECTION)
      expect(sales.empty).toBe(false)
      expect(sales.total).toBe(money(1520.5))
      expect(sales.facts).toEqual([
        `Without VAT ${money(1310.78)}`,
        'Tickets 12',
      ])
      expect(sales.yesterday).toBe(`Yesterday ${money(980)}`)
    })

    it('writes money as the shell does, whatever the phone’s locale', () => {
      const sales = salesToday({ ...SECTION, value: 5695, prev: 4280 })
      expect(sales.total).toBe('$5,695.00')
      expect(sales.yesterday).toBe('Yesterday $4,280.00')
    })

    it('opens the Resultados sales list for today and comes back to Hoy', () => {
      const sales = salesToday(SECTION)
      expect(sales.to).toBe(
        '/resultados/documentos?tipo=ventas&periodo=hoy&compara=anterior&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
      )
      expect(sales.attention).toEqual({
        label: '1 cancelled · $200.00',
        to: '/resultados/documentos?tipo=canceladas&periodo=hoy&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
      })
    })

    it('is empty before the first sale and off when the section is', () => {
      const none = salesToday({
        ...SECTION,
        value: 0,
        prev: 0,
        attention: null,
        facts: [{ label: 'Tickets', value: 0, format: 'count' }],
      })
      expect(none.empty).toBe(true)
      expect(none.facts).toEqual([])
      expect(none.yesterday).toBe('')
      expect(none.attention).toBe(null)
      expect(salesToday({ available: false })).toBe(null)
      expect(salesToday(undefined)).toBe(null)
    })

    const GLOBAL = {
      available: true,
      currency: 'MXN',
      automatic: false,
      due: {
        from: '2026-12-01',
        to: '2026-12-06',
        count: 42,
        total: 12345.5,
        closed: false,
      },
      due_periods: 1,
      current: {
        from: '2026-12-07',
        to: '2026-12-13',
        count: 9,
        total: 2100,
        closed: false,
      },
      href: '/contador/global?company=Tienda&year=2026&month=12&desde=2026-12-01&hasta=2026-12-06',
      review: { count: 0, href: null },
    }

    it('global invoice: the period that is over comes first, with its sales and its link', () => {
      const card = globalInvoiceToday(GLOBAL, 'es-MX')
      expect(card.due).toBe(true)
      expect(card.total).toBe('$12,345.50')
      expect(card.detail).toMatch(
        /^42 public sales without an invoice · 1.*6 (de )?dic/,
      )
      expect(card.note).toBe('')
      expect(card.action).toBe('Issue the global invoice')
      expect(card.href).toBe(GLOBAL.href)
    })

    it('global invoice: says how many earlier periods wait and when the month is closed', () => {
      expect(globalInvoiceToday({ ...GLOBAL, due_periods: 2 }).note).toBe(
        '1 earlier period is also waiting.',
      )
      expect(globalInvoiceToday({ ...GLOBAL, due_periods: 4 }).note).toBe(
        '3 earlier periods are also waiting.',
      )
      expect(
        globalInvoiceToday({
          ...GLOBAL,
          due: { ...GLOBAL.due, closed: true },
          due_periods: 2,
        }).note,
      ).toBe('Its month is already closed. 1 earlier period is also waiting.')
    })

    it('global invoice: with nothing over, the period in progress, and whether it issues itself', () => {
      const open = { ...GLOBAL, due: null, due_periods: 0 }
      const card = globalInvoiceToday(open, 'es-MX')
      expect(card.due).toBe(false)
      expect(card.total).toBe('$2,100.00')
      expect(card.detail).toMatch(
        /^9 public sales without an invoice · 7.*13 (de )?dic/,
      )
      expect(card.note).toBe('')
      expect(card.action).toBe('See the global invoice')
      expect(globalInvoiceToday({ ...open, automatic: true }).note).toBe(
        'It is issued by itself when the period ends.',
      )
      expect(
        globalInvoiceToday({
          ...open,
          current: { ...GLOBAL.current, count: 1, total: 116 },
        }).detail,
      ).toMatch(/^1 public sale without an invoice · /)
    })

    it('global invoice: off without the section, while held, and with nothing waiting', () => {
      expect(globalInvoiceToday(undefined)).toBeNull()
      expect(globalInvoiceToday({ available: false, reason: null })).toBeNull()
      expect(globalInvoiceToday({ available: true, held: true })).toBeNull()
      expect(
        globalInvoiceToday({
          ...GLOBAL,
          due: null,
          current: { ...GLOBAL.current, count: 0, total: 0 },
        }),
      ).toBeNull()
    })

    it('global invoice: one that waits for a person is said in its own line, with its link', () => {
      const href =
        '/contador/global?company=Tienda&year=2026&month=12&attempt=GFA-9'
      expect(globalInvoiceToday(GLOBAL).attention).toBeNull()
      expect(
        globalInvoiceToday({ ...GLOBAL, review: { count: 1, href } }).attention,
      ).toEqual({ label: '1 global invoice needs your review', href })
      // Nothing left to issue: the card is only that line.
      const only = globalInvoiceToday({
        ...GLOBAL,
        due: null,
        current: { ...GLOBAL.current, count: 0, total: 0 },
        review: { count: 3, href },
      })
      expect(only).toEqual({
        due: false,
        total: '',
        detail: '',
        note: '',
        href: null,
        action: '',
        attention: { label: '3 global invoices need your review', href },
      })
      expect(
        globalInvoiceToday({
          ...GLOBAL,
          review: { count: 1, href: 'https://evil.example/x' },
        }).attention.href,
      ).toBeNull()
      // A server older than this line.
      const { review: _review, ...older } = GLOBAL
      expect(globalInvoiceToday(older).attention).toBeNull()
    })

    it('global invoice: never links off the site', () => {
      for (const href of [
        'https://evil.example/contador',
        '//evil.example/contador',
        'javascript:alert(1)',
        '',
        null,
      ])
        expect(globalInvoiceToday({ ...GLOBAL, href }).href).toBeNull()
    })

    it('a period reads as its days in the person’s language', () => {
      expect(periodLabel('2026-11-30', '2026-11-30', 'es-MX')).toMatch(
        /^30 nov/,
      )
      expect(periodLabel('2026-12-07', '2026-12-13', 'es-MX')).toMatch(
        /^7.*13 (de )?dic/,
      )
      expect(periodLabel('2026-12-07', '2026-12-13', 'en-US')).toMatch(
        /^Dec 7.*13/,
      )
      expect(periodLabel('2026-12-07', '', 'es-MX')).toBe('')
      expect(periodLabel('ayer', 'hoy', 'es-MX')).toBe('')
    })

    it('the page shows the global invoice only held or with something waiting, as a link out of the shell', () => {
      const page = readFileSync(
        resolve(__dirname, '../../src/pages/Hoy.vue'),
        'utf8',
      )
      expect(page).toContain('v-if="globalSection?.held || globalInvoice"')
      expect(page).toContain(':href="globalInvoice.href"')
      expect(page).toContain('globalInvoiceToday(globalSection.value, locale)')
    })

    it('held (painted from an older copy): no figures until the read lands', () => {
      expect(salesToday({ available: true, held: true })).toBeNull()
      expect(
        creditToday({ available: true, held: true, label: 'Ventas a crédito' }),
      ).toBeNull()
    })

    it('never links outside the shell', () => {
      const sales = salesToday({
        ...SECTION,
        drill: { path: 'https://evil.example/x' },
        attention: { label: 'x', drill: { path: '//evil.example' } },
      })
      expect(sales.to).toBe(null)
      expect(sales.attention.to).toBe(null)
    })

    it('lists today’s credit sales with what the provider pays later', () => {
      const credit = creditToday(CREDIT)
      expect(credit.empty).toBe(false)
      expect(credit.label).toBe('Credit sales')
      expect(credit.total).toBe('$3,041.00')
      expect(credit.totalLabel).toBe('Payjoy pays later')
      expect(credit.facts).toEqual(['Down payments $769.00'])
      expect(credit.rows).toEqual([
        {
          name: 'ACC-SINV-2026-04095',
          title: 'valeria guadalupe',
          detail: 'Payjoy · Price $3,900.00 · Down payment $469.00',
          pays: '$3,041.00',
          missing: false,
          to: '/resultados/documento/Sales%20Invoice/ACC-SINV-2026-04095?return_to=%2Fcrm%2Fhoy&return_label=Hoy',
        },
        {
          name: 'ACC-SINV-2026-04096',
          title: 'Cristhian',
          detail: 'Payjoy · Down payment $300.00',
          pays: '',
          missing: true,
          to: '/resultados/documento/Sales%20Invoice/ACC-SINV-2026-04096?return_to=%2Fcrm%2Fhoy&return_label=Hoy',
        },
      ])
      expect(credit.attention.to).toBe(
        '/resultados/documentos?tipo=credito&periodo=hoy&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
      )
      expect(credit.to).toBe(
        '/resultados/documentos?tipo=credito&periodo=hoy&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
      )
    })

    it('without margin access: the sales, never what the provider pays', () => {
      const credit = creditToday({
        ...CREDIT,
        format: 'count',
        value: 2,
        value_label: 'sales',
        items: CREDIT.items.map(({ pays, ...item }) => item),
      })
      expect(credit.total).toBe('')
      expect(credit.rows.map((row) => row.pays)).toEqual(['', ''])
    })

    it('is empty on a day without credit sales and off when the section is', () => {
      expect(creditToday({ ...CREDIT, items: [] }).empty).toBe(true)
      expect(creditToday({ available: false })).toBe(null)
      expect(
        creditToday({
          ...CREDIT,
          items: [{ ...CREDIT.items[0], href: 'https://evil.example/x' }],
        }).rows[0].to,
      ).toBe(null)
    })

    it('loadHoySales calls crm.api.hoy.sales_today directly', async () => {
      call.mockClear()
      await loadHoySales()
      expect(call).toHaveBeenCalledWith('crm.api.hoy.sales_today')
    })

    it('its strings are in the es-MX catalog', async () => {
      const { readFileSync } = await import('node:fs')
      const { dirname, resolve } = await import('node:path')
      const { fileURLToPath } = await import('node:url')
      const here = dirname(fileURLToPath(import.meta.url))
      const po = readFileSync(
        resolve(here, '../../../crm/locale/es.po'),
        'utf8',
      )
      for (const text of [
        'Today’s sales',
        'See sales',
        'No sales yet today.',
        'Yesterday {0}',
        'Credit sales',
        'No credit sales today.',
        'No credit price',
        'Price {0}',
        'Down payment {0}',
        '{0} pays {1}',
        'Credit provider',
        'Global invoice',
        '1 public sale without an invoice',
        '{0} public sales without an invoice',
        'Its month is already closed.',
        '1 earlier period is also waiting.',
        '{0} earlier periods are also waiting.',
        'It is issued by itself when the period ends.',
        'Issue the global invoice',
        'See the global invoice',
        '1 global invoice needs your review',
        '{0} global invoices need your review',
      ])
        expect(po, text).toMatch(
          new RegExp(
            `msgid "${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\nmsgstr "[^"]+"`,
          ),
        )
    })
  })
})

// «Primeros pasos» on Hoy: the owner's first-hour steps finish in Muelle. A row
// opens one of Hoy's sheets in place (business data and logo, one product,
// the invitation, the whole list) or a page of the shell, and the sheets call
// Abordo's own endpoints.
describe('primerosPasos', () => {
  beforeAll(() => useStubs('primerosPasos'))

  const DATOS = {
    empresa: 'Abarrotes La Güera',
    telefono: '6691234567',
    correo: '',
    calle: '',
    colonia: '',
    ciudad: '',
    estado: '',
    cp: '',
    rfc: '',
    rfc_aplica: true,
    rfc_editable: true,
    logo: '',
  }

  const OPCIONES = {
    perfiles: [
      { name: 'Dueño', description: 'Todo el negocio.', pos: true },
      { name: 'Cajero', description: 'Cobra en la caja.', pos: true },
      { name: 'Contador', description: 'Contabilidad.', pos: false },
    ],
    pos_profiles: ['Caja 2', 'POS Principal'],
    pos_default: 'POS Principal',
    tecnico_en_equipo: true,
  }

  // Two of the catalog questions Abordo asks before the first product.
  const PENDING = [
    {
      decision_key: 'catalog.serial_numbers',
      question: '¿Manejas equipos con número de serie o IMEI?',
      why: 'No se puede cambiar con ventas.',
      options: [
        { value: true, label: 'Sí, controlar cada serie o IMEI' },
        { value: false, label: 'No usar series' },
      ],
      default: true,
    },
    {
      decision_key: 'catalog.uom',
      question: '¿Cuál será la unidad base de tus artículos?',
      why: 'La unidad base no se cambia después.',
      options: [
        { value: 'pieza', label: 'Pieza' },
        { value: 'kg', label: 'Kilogramo' },
      ],
      default: 'pieza',
    },
  ]

  describe('which sheet a link opens', () => {
    it('knows only Hoy’s own sheets', () => {
      expect(hojaOf('negocio')).toBe('negocio')
      expect(hojaOf('todos')).toBe('todos')
      expect(hojaOf('otra')).toBe('')
      expect(hojaOf(['negocio'])).toBe('')
    })

    it('a link to a sheet on Hoy opens it in place; any other link keeps the way back', () => {
      expect(sourceLink('/crm/hoy?paso=negocio')).toEqual({ hoja: 'negocio' })
      expect(sourceLink('/crm/hoy?paso=nada')).toEqual({
        to: withReturn('/hoy?paso=nada'),
      })
      expect(sourceLink('/crm/productos/nuevo')).toEqual({
        to: withReturn('/productos/nuevo'),
      })
      expect(sourceLink('/taller/setup')).toEqual({
        href: withReturn('/taller/setup'),
      })
    })

    it('the Primeros pasos card opens its steps and its whole list on Hoy', () => {
      const [pasos] = continuarCards({
        items: [],
        sources: [
          {
            key: 'abordo.primeros_pasos',
            label: 'Primeros pasos',
            detail: '1 de 5 listos',
            count: 3,
            url: '/crm/hoy?paso=todos',
            rows: [
              {
                name: 'negocio',
                title: 'Completa',
                url: '/crm/hoy?paso=negocio',
              },
              {
                name: 'precios',
                title: 'Precios',
                url: '/crm/productos/precios?vista=sin-precio',
              },
              { name: 'primera_venta', title: 'Vende', url: null },
            ],
            action: {
              label: 'Ocultar',
              method: 'abordo.primeros_pasos.hoy.hide',
            },
          },
        ],
      })
      expect(pasos.hoja).toBe('todos')
      expect(pasos.action).toBe('See all')
      expect(pasos.rows[0]).toMatchObject({ hoja: 'negocio' })
      expect(pasos.rows[1].to).toBe(
        withReturn('/productos/precios?vista=sin-precio'),
      )
      // A step that waits on another links nowhere.
      expect(pasos.rows[2]).toMatchObject({ href: '' })
      expect(pasos.rows[2].hoja).toBeUndefined()
      // A checklist: an open step is an empty circle (never a tick), one that
      // waits is a lock, as in the whole list.
      expect(pasos.rows.map((row) => row.icon)).toEqual([
        'lucide-circle',
        'lucide-circle',
        'lucide-lock',
      ])
    })
  })

  describe('business details', () => {
    it('sends only what changed, and the RFC only where it may change', () => {
      const form = negocioDraft(DATOS)
      expect(negocioChanges(form, DATOS)).toEqual({})
      form.correo = ' hola@laguera.mx '
      form.rfc = 'EKU9003173C9'
      expect(negocioChanges(form, DATOS)).toEqual({
        correo: 'hola@laguera.mx',
        rfc: 'EKU9003173C9',
      })
      expect(negocioChanges(form, { ...DATOS, rfc_editable: false })).toEqual({
        correo: 'hola@laguera.mx',
      })
    })

    it('says what the step still misses, in its own words', () => {
      expect(negocioMissing(negocioDraft(DATOS), '')).toEqual([
        'logo',
        'email',
        'address',
      ])
      const done = { ...negocioDraft(DATOS), correo: 'a@b.mx', cp: '82000' }
      expect(negocioMissing(done, '/files/logo.png')).toEqual([])
    })

    it('a malformed email stops the save; an empty one is fine', () => {
      expect(negocioProblems({ correo: 'hola' })).toHaveProperty('correo')
      expect(negocioProblems({ correo: '' })).toEqual({})
    })

    it('an address that changes keeps its street and city', () => {
      const stored = {
        ...DATOS,
        calle: 'Av. Juárez 10',
        ciudad: 'Mazatlán',
        cp: '82000',
      }
      // One field of a stored address: the rest stays, nothing to ask.
      expect(
        negocioProblems({ ...negocioDraft(stored), cp: '82100' }, stored),
      ).toEqual({})
      expect(
        Object.keys(
          negocioProblems({ ...negocioDraft(stored), ciudad: ' ' }, stored),
        ),
      ).toEqual(['ciudad'])
      // A first address from the postal code alone.
      expect(
        Object.keys(
          negocioProblems({ ...negocioDraft(DATOS), cp: '82000' }, DATOS),
        ),
      ).toEqual(['calle', 'ciudad'])
      // Clearing a field sends it empty: the server clears it.
      expect(
        negocioChanges({ ...negocioDraft(stored), telefono: '' }, stored),
      ).toEqual({ telefono: '' })
    })
  })

  describe('the catalog questions before the first product', () => {
    it('start on the recommended answer and send each option’s own value', () => {
      const picked = decisionDraft(PENDING)
      expect(picked).toEqual({
        'catalog.serial_numbers': '0',
        'catalog.uom': '0',
      })
      expect(
        decisionAnswers(PENDING, { ...picked, 'catalog.uom': '1' }),
      ).toEqual({
        'catalog.serial_numbers': true,
        'catalog.uom': 'kg',
      })
      // A default that is not among the options leaves the question unanswered.
      const odd = [{ ...PENDING[1], default: 'caja' }]
      expect(decisionDraft(odd)).toEqual({ 'catalog.uom': '' })
      expect(decisionAnswers(odd, decisionDraft(odd))).toBeNull()
    })
  })

  describe('the invitation', () => {
    const ready = {
      nombre: ' Karla Méndez ',
      email: ' Karla@LaGuera.mx ',
      telefono: '',
      perfil: 'Cajero',
      pos_profile: '',
      entrega: 'correo',
    }

    it('sends the register only for a puesto that sells', () => {
      expect(invitePayload(ready, OPCIONES)).toEqual({
        nombre: 'Karla Méndez',
        email: 'karla@laguera.mx',
        telefono: '',
        perfil: 'Cajero',
        entrega: 'correo',
        pos_profile: 'POS Principal',
      })
      expect(
        invitePayload({ ...ready, perfil: 'Contador' }, OPCIONES),
      ).not.toHaveProperty('pos_profile')
      expect(
        invitePayload({ ...ready, pos_profile: 'Caja 2' }, OPCIONES)
          .pos_profile,
      ).toBe('Caja 2')
    })

    it('asks for a name, the email they sign in with, a puesto, and a phone for WhatsApp', () => {
      expect(inviteProblems(ready, OPCIONES)).toEqual({})
      expect(
        Object.keys(
          inviteProblems(
            { ...ready, nombre: '', email: 'x', perfil: 'Jefe' },
            OPCIONES,
          ),
        ),
      ).toEqual(['nombre', 'email', 'perfil'])
      expect(
        inviteProblems({ ...ready, entrega: 'whatsapp' }, OPCIONES),
      ).toHaveProperty('telefono')
    })
  })

  describe('the whole list', () => {
    it('opens with what is left (the next step first), then done, then hidden', () => {
      const groups = todosGroups({
        siguiente: 'productos',
        pasos: [
          { key: 'negocio', hecho: true, oculto: false, bloqueado: false },
          { key: 'precios', hecho: false, oculto: false, bloqueado: true },
          { key: 'productos', hecho: false, oculto: false, bloqueado: false },
          { key: 'equipo', hecho: false, oculto: true, bloqueado: false },
        ],
      })
      expect(groups.open.map((s) => s.key)).toEqual(['productos', 'precios'])
      expect(groups.done.map((s) => s.key)).toEqual(['negocio'])
      expect(groups.hidden.map((s) => s.key)).toEqual(['equipo'])
    })
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(component, props = {}) {
    const events = []
    root = document.createElement('div')
    document.body.appendChild(root)
    const listeners = {}
    for (const name of [
      'close',
      'saved',
      'invited',
      'tecnico',
      'hoja',
      'changed',
    ])
      listeners[`on${name[0].toUpperCase()}${name.slice(1)}`] = (...args) =>
        events.push([name, ...args])
    app = createApp({
      render: () => h(component, { open: true, ...props, ...listeners }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    await flush()
    return events
  }

  function type(selector, value) {
    const input = root.querySelector(selector)
    input.value = value
    input.dispatchEvent(new Event('input'))
  }

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    state2.call.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('«Datos de tu negocio»', () => {
    beforeEach(() => {
      state2.call.mockImplementation(async (method, args) => {
        if (method === 'abordo.primeros_pasos.negocio.datos')
          return { ...DATOS }
        if (method === 'abordo.primeros_pasos.negocio.guardar')
          return { ...DATOS, ...args }
        throw new Error(`unexpected ${method}`)
      })
    })

    it('shows the business by its name and what is missing, and saves only the changes', async () => {
      const events = await mount(NegocioSheet)
      expect(root.querySelector('[data-subtitle]').textContent).toBe(
        'Abarrotes La Güera',
      )
      expect(
        root.querySelector('[data-testid="negocio-falta"]').textContent,
      ).toContain('Missing: logo, email, address.')
      const save = root.querySelector('[data-testid="negocio-guardar"]')
      expect(save.disabled).toBe(true) // nothing changed yet
      type('[data-field="correo"] input', 'hola@laguera.mx')
      type('[data-field="cp"] input', '82000')
      await flush()
      expect(save.disabled).toBe(false)
      // A first address needs its street and city, asked in the sheet's words.
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(state2.call).not.toHaveBeenCalledWith(
        'abordo.primeros_pasos.negocio.guardar',
        expect.anything(),
      )
      expect(root.querySelector('[data-field="calle"]').textContent).toContain(
        'Write the street and number',
      )
      type('[data-field="calle"] input', 'Av. Juárez 10')
      type('[data-field="ciudad"] input', 'Mazatlán')
      await flush()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'abordo.primeros_pasos.negocio.guardar',
        {
          correo: 'hola@laguera.mx',
          calle: 'Av. Juárez 10',
          ciudad: 'Mazatlán',
          cp: '82000',
        },
      )
      expect(events.map(([name]) => name)).toEqual(['saved'])
    })

    it('fixing one field of a stored address sends that field alone', async () => {
      const stored = {
        ...DATOS,
        calle: 'Av. Juárez 10',
        colonia: 'Centro',
        ciudad: 'Mazatlán',
        estado: 'Sinaloa',
        cp: '82000',
      }
      state2.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.datos')) return { ...stored }
        return { ...stored, ...args }
      })
      const events = await mount(NegocioSheet)
      type('[data-field="cp"] input', '82100')
      await flush()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'abordo.primeros_pasos.negocio.guardar',
        { cp: '82100' },
      )
      expect(events.map(([name]) => name)).toEqual(['saved'])
    })

    it('a stamped RFC reads as text and says where it changes', async () => {
      state2.call.mockImplementation(async () => ({
        ...DATOS,
        rfc: 'EKU9003173C9',
        rfc_editable: false,
      }))
      await mount(NegocioSheet)
      const rfc = root.querySelector('[data-field="rfc"]')
      expect(rfc.querySelector('input')).toBeNull()
      expect(rfc.textContent).toContain('EKU9003173C9')
      expect(rfc.textContent).toContain('turn stamping on')
    })

    it('outside Mexico there is no RFC to ask for', async () => {
      state2.call.mockImplementation(async () => ({
        ...DATOS,
        rfc_aplica: false,
        rfc_editable: false,
      }))
      await mount(NegocioSheet)
      expect(root.querySelector('[data-field="rfc"]')).toBeNull()
    })

    it('a refusal stays in the sheet, in the server’s words', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.datos')) return { ...DATOS }
        throw Object.assign(new Error('x'), {
          messages: ['El RFC no es válido.'],
        })
      })
      const events = await mount(NegocioSheet)
      type('[data-field="correo"] input', 'hola@laguera.mx')
      await flush()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(
        root.querySelector('[data-testid="negocio-problema"]').textContent,
      ).toContain('El RFC no es válido.')
      expect(events).toEqual([])
    })
  })

  describe('«Agregar producto» without Mercado', () => {
    const calls = (method) =>
      state2.call.mock.calls.filter(([name]) => name === method)

    it('needs a name and a price, then writes the item and its price', async () => {
      state2.call.mockImplementation(async (method) =>
        method === 'abordo.guides.api.catalog_pending'
          ? []
          : { item: 'Coca 600', precio: 22 },
      )
      const events = await mount(ProductoSheet)
      expect(root.querySelector('[data-decision]')).toBeNull()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(calls('abordo.api.crear_producto')).toEqual([])
      expect(root.textContent).toContain('Write the product name.')
      expect(root.textContent).toContain('Write its selling price.')
      type('[data-field="nombre"] input', 'Coca 600')
      type('[data-field="precio"] input', '22,50')
      await flush()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(state2.call).toHaveBeenCalledWith('abordo.api.crear_producto', {
        nombre: 'Coca 600',
        precio: 22.5,
        codigo_barras: '',
      })
      expect(events.map(([name]) => name)).toEqual(['saved'])
    })

    it('a new shop answers its catalog questions first, on the recommended answers, then adds the product', async () => {
      state2.call.mockImplementation(async (method, args) => {
        if (method === 'abordo.guides.api.catalog_pending') return PENDING
        if (method === 'abordo.guides.api.answer_decisions')
          return Object.keys(args.answers).map((key) => ({ decision_key: key }))
        return { item: 'Funda', precio: 150 }
      })
      const events = await mount(ProductoSheet)
      const questions = [...root.querySelectorAll('[data-decision]')]
      expect(
        questions.map((q) => q.querySelector('p').textContent.trim()),
      ).toEqual(PENDING.map((d) => d.question))
      expect(root.textContent).not.toContain('catalog.') // never a stored key
      expect(root.querySelector('[data-field="nombre"]')).toBeNull()
      const chip = (q, label) =>
        [...q.querySelectorAll('button')].find(
          (b) => b.textContent.trim() === label,
        )
      // Recommended answers start chosen; a second tap keeps one chosen.
      expect(
        chip(questions[0], 'Sí, controlar cada serie o IMEI').getAttribute(
          'aria-pressed',
        ),
      ).toBe('true')
      chip(questions[0], 'Sí, controlar cada serie o IMEI').click()
      chip(questions[1], 'Kilogramo').click()
      await flush()
      expect(
        chip(questions[0], 'Sí, controlar cada serie o IMEI').getAttribute(
          'aria-pressed',
        ),
      ).toBe('true')
      expect(
        root.querySelector('[data-testid="decisiones-guardar"]').textContent,
      ).toBe('Save answers')
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(calls('abordo.guides.api.answer_decisions')).toEqual([
        [
          'abordo.guides.api.answer_decisions',
          { answers: { 'catalog.serial_numbers': true, 'catalog.uom': 'kg' } },
        ],
      ])
      // On to the product.
      expect(root.querySelector('[data-decision]')).toBeNull()
      type('[data-field="nombre"] input', 'Funda')
      type('[data-field="precio"] input', '150')
      await flush()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(calls('abordo.api.crear_producto')).toHaveLength(1)
      expect(events.map(([name]) => name)).toEqual(['saved'])
    })

    it('answers that are refused stay on the questions, in the server’s words', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method === 'abordo.guides.api.catalog_pending') return PENDING
        throw Object.assign(new Error('x'), {
          messages: ['Solo el dueño o la gerencia puede responder.'],
        })
      })
      const events = await mount(ProductoSheet)
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(
        root.querySelector('[data-testid="producto-problema"]').textContent,
      ).toContain('Solo el dueño o la gerencia puede responder.')
      expect(root.querySelectorAll('[data-decision]')).toHaveLength(2)
      expect(events).toEqual([])
    })
  })

  describe('«Invitar a alguien»', () => {
    const RESULT = {
      message: 'Usuario creado.',
      entrega: 'correo',
      mail_sent: true,
      access_url: 'https://tienda.example/acceso',
      whatsapp_url: 'https://wa.me/5216691234567?text=Hola',
      qr_data_uri: 'data:image/svg+xml,%3Csvg%2F%3E',
    }

    it('offers the site’s puestos by name, sends the invitation and shows the link once', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method === 'abordo.api.invitar_opciones') return OPCIONES
        if (method === 'abordo.api.invitar_usuario') return RESULT
        throw new Error(`unexpected ${method}`)
      })
      const events = await mount(InvitarSheet)
      const puestos = [
        ...root.querySelectorAll('[data-testid^="invitar-puesto-"]'),
      ].map((b) => b.textContent.trim())
      expect(puestos).toEqual(['Dueño', 'Cajero', 'Contador'])
      type('[data-field="nombre"] input', 'Karla Méndez')
      type('[data-field="email"] input', 'karla@laguera.mx')
      root.querySelector('[data-testid="invitar-puesto-Cajero"]').click()
      await flush()
      expect(root.textContent).toContain('Cobra en la caja.')
      // Two registers: the owner picks the one this person sells at.
      expect(
        root.querySelector('[data-field="pos_profile"] select').value,
      ).toBe('POS Principal')
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(state2.call).toHaveBeenCalledWith('abordo.api.invitar_usuario', {
        nombre: 'Karla Méndez',
        email: 'karla@laguera.mx',
        telefono: '',
        perfil: 'Cajero',
        entrega: 'correo',
        pos_profile: 'POS Principal',
      })
      expect(root.querySelector('h2').textContent).toBe('Invitation ready')
      // Said once, in the sheet's words: the mail went, the link is the backup.
      expect(
        root.querySelector('[data-testid="invitar-resultado"]').textContent,
      ).toContain('We sent the invitation to their email.')
      expect(
        root
          .querySelector('[data-testid="invitar-whatsapp"]')
          .getAttribute('href'),
      ).toBe(RESULT.whatsapp_url)
      expect(events.map(([name]) => name)).toEqual(['invited'])
      root.querySelector('[data-testid="invitar-cerrar"]').click()
      await flush()
      expect(events.map(([name]) => name)).toEqual(['invited', 'close'])
    })

    it('a mail that did not go out says so and offers the link', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method === 'abordo.api.invitar_opciones') return OPCIONES
        return { ...RESULT, mail_sent: false }
      })
      await mount(InvitarSheet)
      type('[data-field="nombre"] input', 'Karla Méndez')
      type('[data-field="email"] input', 'karla@laguera.mx')
      root.querySelector('[data-testid="invitar-puesto-Contador"]').click()
      await flush()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(
        root.querySelector('[data-testid="invitar-resultado"]').textContent,
      ).toContain('The email did not go out')
      expect(root.textContent).not.toContain('Usuario creado.')
    })

    it('a technician is added in Equipo instead', async () => {
      state2.call.mockResolvedValue(OPCIONES)
      const events = await mount(InvitarSheet)
      root.querySelector('[data-testid="invitar-tecnico"]').click()
      expect(events).toEqual([['tecnico']])
    })

    it('without a puesto nothing is sent', async () => {
      state2.call.mockResolvedValue(OPCIONES)
      await mount(InvitarSheet)
      type('[data-field="nombre"] input', 'Karla')
      type('[data-field="email"] input', 'karla@laguera.mx')
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(state2.call.mock.calls.map(([method]) => method)).toEqual([
        'abordo.api.invitar_opciones',
        'doco.erp_experience.equipo_tiendas.oferta',
      ]) // only the reads
      expect(root.textContent).toContain('Choose their puesto.')
    })
  })

  describe('the whole «Primeros pasos» list', () => {
    const TODOS = {
      en_hoy: true,
      hechos: 1,
      total: 3,
      siguiente: 'productos',
      pasos: [
        {
          key: 'negocio',
          titulo: 'Completa los datos de tu negocio',
          detalle: 'Datos y logo listos.',
          hecho: true,
          oculto: false,
          bloqueado: false,
          accion: { label: 'Subir logo', url: '/crm/hoy?paso=negocio' },
          otras: [],
        },
        {
          key: 'productos',
          titulo: 'Sube tus productos',
          detalle: 'Todavía no tienes artículos a la venta.',
          hecho: false,
          oculto: false,
          bloqueado: false,
          accion: { label: 'Agregar producto', url: '/crm/hoy?paso=producto' },
          otras: [
            {
              label: 'Importar desde Excel',
              url: '/app/abordo-wizard?etapa=catalogo&accion=importar',
            },
          ],
        },
        {
          key: 'equipo',
          titulo: 'Invita a tu equipo',
          detalle: '1 persona con acceso.',
          hecho: false,
          oculto: true,
          bloqueado: false,
          accion: { label: 'Invitar', url: '/crm/hoy?paso=invitar' },
          otras: [],
        },
      ],
    }

    it('lists every step, opens a sheet from a row, and hides a step in place', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method === 'abordo.primeros_pasos.hoy.todos') return TODOS
        if (method === 'abordo.primeros_pasos.api.ocultar_paso') return {}
        throw new Error(`unexpected ${method}`)
      })
      const events = await mount(PrimerosPasosSheet)
      expect(root.querySelector('[data-subtitle]').textContent).toBe(
        '1 of 3 done',
      )
      const order = [...root.querySelectorAll('[data-paso]')].map(
        (li) => li.dataset.paso,
      )
      expect(order).toEqual(['productos', 'negocio', 'equipo'])
      root.querySelector('[data-paso="productos"] [data-ui-list-row]').click()
      expect(events).toEqual([['hoja', 'producto']])
      // The spreadsheet import stays a Desk link beside the step.
      expect(
        root.querySelector('[data-paso="productos"] a').getAttribute('href'),
      ).toContain('/app/abordo-wizard?etapa=catalogo&accion=importar')
      root.querySelector('[data-testid="paso-ocultar-productos"]').click()
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'abordo.primeros_pasos.api.ocultar_paso',
        { paso: 'productos' },
      )
      expect(events.at(-1)).toEqual(['changed'])
      expect(
        state2.call.mock.calls.filter(([m]) => m.endsWith('.hoy.todos')).length,
      ).toBe(2)
    })

    it('opens with the steps Hoy already shows, and the rest joins them once read', async () => {
      let answer
      state2.call.mockReturnValue(new Promise((done) => (answer = done)))
      const known = onboardingSteps({
        available: true,
        sources: [
          {
            key: 'abordo.primeros_pasos',
            detail: '1 de 3 listos',
            count: 2,
            rows: [
              {
                name: 'productos',
                title: 'Sube tus productos',
                detail: 'Todavía no tienes artículos a la venta.',
                url: '/crm/hoy?paso=producto',
              },
              { name: 'venta', title: 'Haz tu primera venta', url: null },
            ],
          },
        ],
      })
      const events = await mount(PrimerosPasosSheet, { known })
      const steps = () =>
        [...root.querySelectorAll('[data-paso]')].map((li) => li.dataset.paso)
      // No loader: the steps, and how many are done, are there from the start.
      expect(root.querySelector('[role="status"]')).toBeNull()
      expect(steps()).toEqual(['productos', 'venta'])
      expect(root.querySelector('[data-subtitle]').textContent).toBe(
        '1 of 3 done',
      )
      root.querySelector('[data-paso="productos"] [data-ui-list-row]').click()
      expect(events).toEqual([['hoja', 'producto']])
      // What only the whole list says waits for it.
      expect(root.querySelector('[data-testid="primeros-en-hoy"]')).toBeNull()
      answer(TODOS)
      await flush()
      expect(steps()).toEqual(['productos', 'negocio', 'equipo'])
      expect(
        root.querySelector('[data-testid="primeros-en-hoy"]'),
      ).not.toBeNull()
    })

    it('says so and offers to try again when only the known steps could be shown', async () => {
      state2.call.mockRejectedValueOnce(new Error('offline'))
      await mount(PrimerosPasosSheet, {
        known: { partial: true, hechos: 1, total: 3, pasos: [TODOS.pasos[1]] },
      })
      expect(root.querySelector('[data-paso="productos"]')).not.toBeNull()
      state2.call.mockResolvedValue(TODOS)
      ;[...root.querySelectorAll('[role="alert"] button')]
        .find((button) => button.textContent.includes('Retry'))
        .click()
      await flush()
      expect(root.querySelector('[role="alert"]')).toBeNull()
      expect(root.querySelector('[data-paso="negocio"]')).not.toBeNull()
    })

    it('a done step keeps its row and leaves its other ways out', async () => {
      const done = {
        ...TODOS,
        pasos: TODOS.pasos.map((step) =>
          step.key === 'productos' ? { ...step, hecho: true } : step,
        ),
      }
      state2.call.mockImplementation(async (method) =>
        method.endsWith('.todos') ? done : {},
      )
      await mount(PrimerosPasosSheet)
      expect(root.querySelector('[data-paso="productos"]')).not.toBeNull()
      expect(root.querySelector('[data-paso="productos"] a')).toBeNull()
    })

    it('takes the card off Hoy from the list', async () => {
      state2.call.mockImplementation(async (method) =>
        method.endsWith('.todos') ? TODOS : {},
      )
      await mount(PrimerosPasosSheet)
      root.querySelector('[data-testid="primeros-en-hoy"]').click()
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'abordo.primeros_pasos.api.mostrar_en_hoy',
        { mostrar: 0 },
      )
    })
  })
})

// The page itself: the day paints without waiting for «Continuar», which has its
// own read; the day the HTML carried needs no read; an avisos change re-reads
// only the avisos; live changes and returns read the server's copy, at most once
// per RESYNC_FRESH_MS for a resync.
describe('hoyPage', () => {
  let Hoy
  let app
  let host
  let avisosVersion
  beforeAll(async () => {
    useStubs('hoyPage')
    Hoy = (await import('@/pages/Hoy.vue')).default
    ;({ avisosVersion } = await import('@/composables/useAvisos'))
  })

  const DAY = {
    user: 'ana@example.test',
    full_name: 'Ana',
    today: '2026-12-18',
    time_zone: 'UTC',
    pendientes: { available: true, overdue: { rows: [] }, today: { rows: [] } },
    agenda: { available: true, events: [], sources: ['Event'] },
    avisos: { available: true, groups: [], total: 0 },
    ventas: { available: false },
    credito: { available: false },
    factura_global: { available: false },
    llego: { available: false },
    hecho_solo: { rows: [] },
  }
  const CONTINUAR = {
    available: true,
    items: [],
    sources: [
      {
        key: 'doco.compras',
        label: 'Compras',
        count: 2,
        detail: '2 por recibir',
        url: '/crm/compras',
        rows: [],
      },
    ],
  }
  const AVISO = {
    key: 'a-1',
    title: 'Te asignaron una tarea',
    category: 'direct',
    count: 1,
    unread: true,
    latest: '2026-12-18 10:00:00',
  }

  function deferred() {
    let resolve
    let reject
    const promise = new Promise((yes, no) => {
      resolve = yes
      reject = no
    })
    return { promise, resolve, reject }
  }
  /** The server: each method answers from `answers` (a value, a function of the args, or a promise). */
  function serve(answers) {
    page.call.mockImplementation(async (method, args) => {
      const answer = answers[method]
      return typeof answer === 'function' ? answer(args) : answer ?? {}
    })
  }
  const calls = (method) =>
    page.call.mock.calls.filter(([name]) => name === method)
  const section = (id) => host.querySelector(`section#${id}`)
  const watcher = (doctype) =>
    page.watches.find((watch) => watch.doctypes.includes(doctype))
  async function mount() {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(Hoy) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
  }

  beforeEach(() => {
    localStorage.clear()
    page.call.mockReset()
    page.watches.length = 0
    delete window.muelle_hoy_boot
    delete window.__muelle_hoy_promise__
    delete window.__muelle_hoy_continuar__
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  it('paints the day the HTML carried without reading it or today’s sales', async () => {
    window.muelle_hoy_boot = { ...DAY }
    window.__muelle_hoy_continuar__ = Promise.resolve({ continuar: CONTINUAR })
    serve({})
    await mount()
    await vi.waitFor(() =>
      expect(section('continuar').textContent).toContain('Compras'),
    )
    expect(calls('crm.api.hoy.page')).toEqual([])
    expect(calls('crm.api.hoy.sales_today')).toEqual([])
    // «Continuar» came from the read <head> started.
    expect(calls('crm.api.hoy.continuar')).toEqual([])
  })

  it('«Continuar» holds its place until its own read lands, then fills it and the copy', async () => {
    const continuar = deferred()
    serve({
      'crm.api.hoy.page': DAY,
      'crm.api.hoy.continuar': () => continuar.promise,
    })
    await mount()
    await vi.waitFor(() =>
      expect(section('continuar').hasAttribute('data-skeleton')).toBe(true),
    )
    expect(calls('crm.api.hoy.page')).toEqual([['crm.api.hoy.page']])
    expect(calls('crm.api.hoy.continuar')).toEqual([['crm.api.hoy.continuar']])
    // The rest of the day is on screen meanwhile.
    expect(section('avisos').hasAttribute('data-skeleton')).toBe(false)
    continuar.resolve({ continuar: CONTINUAR })
    await vi.waitFor(() =>
      expect(section('continuar').textContent).toContain('Compras'),
    )
    expect(section('continuar').hasAttribute('data-skeleton')).toBe(false)
    expect(JSON.stringify({ ...localStorage })).toContain('doco.compras')
  })

  it('a day that carries «Continuar» needs no second read', async () => {
    serve({ 'crm.api.hoy.page': { ...DAY, continuar: CONTINUAR } })
    await mount()
    await vi.waitFor(() =>
      expect(section('continuar').textContent).toContain('Compras'),
    )
    expect(calls('crm.api.hoy.continuar')).toEqual([])
  })

  it('a «Continuar» read that fails says so instead of holding its place', async () => {
    serve({
      'crm.api.hoy.page': DAY,
      'crm.api.hoy.continuar': () => Promise.reject(new Error('offline')),
    })
    await mount()
    await vi.waitFor(() =>
      expect(section('continuar').hasAttribute('data-failed')).toBe(true),
    )
    expect(section('continuar').hasAttribute('data-skeleton')).toBe(false)
    expect(section('continuar').getAttribute('data-collapsed')).toBe(
      'This section could not load.',
    )
  })

  it('an avisos change re-reads only the avisos', async () => {
    serve({
      'crm.api.hoy.page': DAY,
      'crm.api.hoy.continuar': { continuar: CONTINUAR },
      'crm.api.hoy.avisos_section': {
        avisos: { available: true, groups: [AVISO], total: 1 },
      },
    })
    await mount()
    await vi.waitFor(() =>
      expect(section('continuar').textContent).toContain('Compras'),
    )
    page.call.mockClear()
    avisosVersion.value += 1
    await vi.waitFor(() =>
      expect(section('avisos').textContent).toContain('Te asignaron una tarea'),
    )
    expect(calls('crm.api.hoy.avisos_section')).toHaveLength(1)
    expect(calls('crm.api.hoy.page')).toEqual([])
    expect(calls('crm.api.hoy.continuar')).toEqual([])
  })

  it('five returns to the app right after a read never read the day again', async () => {
    serve({
      'crm.api.hoy.page': DAY,
      'crm.api.hoy.continuar': { continuar: CONTINUAR },
      'crm.api.hoy.avisos_section': { avisos: DAY.avisos },
    })
    await mount()
    await vi.waitFor(() =>
      expect(section('continuar').textContent).toContain('Compras'),
    )
    page.call.mockClear()
    for (let i = 0; i < 5; i++) {
      // A return: useAvisos bumps the avisos, the hub resyncs every watcher.
      avisosVersion.value += 1
      for (const watch of page.watches)
        watch.refetch({ reason: 'resync', full: true, names: [] })
      await vi.waitFor(() =>
        expect(calls('crm.api.hoy.avisos_section').length).toBeGreaterThan(i),
      )
    }
    expect(calls('crm.api.hoy.page')).toEqual([])
    expect(calls('crm.api.hoy.continuar')).toEqual([])
  })

  it('a live change reads the server copy; a register or repair change reads fresh', async () => {
    serve({
      'crm.api.hoy.page': DAY,
      'crm.api.hoy.continuar': { continuar: CONTINUAR },
    })
    await mount()
    await vi.waitFor(() =>
      expect(section('continuar').textContent).toContain('Compras'),
    )
    page.call.mockClear()
    watcher('ToDo').refetch({ reason: 'change', full: false, names: ['T-1'] })
    await vi.waitFor(() =>
      expect(calls('crm.api.hoy.continuar')).toHaveLength(1),
    )
    expect(calls('crm.api.hoy.page')).toEqual([['crm.api.hoy.page']])
    expect(calls('crm.api.hoy.continuar')).toEqual([['crm.api.hoy.continuar']])
    expect(watcher('ToDo').doctypes).not.toContain('Repair Order')

    page.call.mockClear()
    watcher('Repair Order').refetch({
      reason: 'change',
      full: false,
      names: ['RO-1'],
    })
    await vi.waitFor(() => expect(calls('crm.api.hoy.page')).toHaveLength(1))
    expect(calls('crm.api.hoy.page')).toEqual([
      ['crm.api.hoy.page', { fresh: 1 }],
    ])
    expect(calls('crm.api.hoy.continuar')).toEqual([
      ['crm.api.hoy.continuar', { fresh: 1 }],
    ])
  })

  describe('Continuar in folds', () => {
    const GROUPS = {
      available: true,
      items: [{ key: 'pos', url: '/posapp/', rows: [] }],
      sources: [
        {
          key: 'doco.compras',
          label: 'Compras por continuar',
          count: 29,
          url: '/crm/compras',
          rows: [
            { name: 'PO-1', title: 'CellCity', url: '/crm/compras/orden/PO-1' },
          ],
        },
        {
          key: 'doco.explicar',
          label: 'Por explicar',
          count: 5,
          detail: '4 con respuesta sugerida',
          url: '/crm/por-explicar',
          rows: [{ name: 'BT-1', title: 'OXXO', url: '/crm/por-explicar' }],
        },
      ],
    }
    const group = (key) =>
      section('continuar').querySelector(`[data-hoy-grupo="${key}"]`)

    it('two or more groups start as one header row each: name, figure, the way to the list', async () => {
      serve({ 'crm.api.hoy.page': { ...DAY, continuar: GROUPS } })
      await mount()
      await vi.waitFor(() => expect(group('doco.compras')).toBeTruthy())
      const compras = group('doco.compras')
      expect(compras.hasAttribute('data-hoy-plegado')).toBe(true)
      expect(compras.textContent).toContain('Compras por continuar')
      expect(compras.querySelector('[data-hoy-cifra]').textContent).toBe('29')
      // The figure says it: no «29 to handle» line under a folded header.
      expect(compras.querySelector('[data-hoy-nota]')).toBeNull()
      expect(compras.textContent).not.toContain('CellCity')
      const nota = group('doco.explicar').querySelector('[data-hoy-nota]')
      expect(nota.textContent).toBe('4 con respuesta sugerida')
      // A screen reader hears the note with the toggle, not only name and figure.
      expect(
        group('doco.explicar')
          .querySelector('[data-hoy-plegar]')
          .getAttribute('aria-describedby'),
      ).toBe(nota.id)
      expect(
        compras
          .querySelector('[data-hoy-plegar]')
          .hasAttribute('aria-describedby'),
      ).toBe(false)
      // «Ver todos» sits beside the toggle, never inside it.
      const link = compras.querySelector('[data-hoy-ver-todos]')
      expect(link.closest('button[data-hoy-plegar]')).toBeNull()
      expect(link.getAttribute('data-to')).toContain('/compras')
      // A source without rows (the register) stays one row.
      expect(section('continuar').textContent).toContain('Register open')
      // The header's disc sits on the kit row's 16 px edge at every width.
      const head = compras.querySelector('[data-hoy-plegar]').parentElement
      expect(head.className).toContain('pl-4')
      expect(head.className).not.toMatch(/sm:pl-/)
    })

    it('a source with a count and no rows is a header too: its figure in the column, the row its link', async () => {
      serve({
        'crm.api.hoy.page': {
          ...DAY,
          continuar: {
            ...GROUPS,
            sources: [
              ...GROUPS.sources,
              {
                key: 'doco.transferencias',
                label: 'Transferencias',
                count: 5,
                detail: '5 comprobantes por revisar',
                url: '/crm/transferencias',
                rows: [],
              },
            ],
          },
        },
      })
      await mount()
      await vi.waitFor(() => expect(group('doco.transferencias')).toBeTruthy())
      const row = group('doco.transferencias')
      expect(row.querySelector('[data-hoy-cifra]').textContent).toBe('5')
      expect(row.querySelector('[data-hoy-plegar]')).toBeNull()
      expect(row.hasAttribute('data-hoy-plegado')).toBe(false)
      expect(
        row.querySelector('[data-hoy-abrir]').getAttribute('data-to'),
      ).toContain('/transferencias')
      // It does not count as a group: the two with rows still start folded.
      expect(group('doco.compras').hasAttribute('data-hoy-plegado')).toBe(true)
    })

    it('a tap opens the rows in place and the device remembers it', async () => {
      serve({ 'crm.api.hoy.page': { ...DAY, continuar: GROUPS } })
      await mount()
      await vi.waitFor(() => expect(group('doco.compras')).toBeTruthy())
      const toggle = group('doco.compras').querySelector('[data-hoy-plegar]')
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      expect(group('doco.compras').className).not.toContain('bg-surface-gray-1')
      toggle.click()
      await nextTick()
      expect(group('doco.compras').textContent).toContain('CellCity')
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
      // An open group sits on one step of tone, so its rows read as its own.
      expect(group('doco.compras').className).toContain('bg-surface-gray-1')
      expect(JSON.parse(localStorage.getItem(HOY_PLIEGUE_STORAGE))).toEqual({
        '': { open: { 'doco.compras': true } },
      })
      app.unmount()
      host.remove()
      await mount()
      await vi.waitFor(() => expect(group('doco.compras')).toBeTruthy())
      expect(group('doco.compras').textContent).toContain('CellCity')
      expect(group('doco.explicar').hasAttribute('data-hoy-plegado')).toBe(true)
    })

    it('a group alone opens', async () => {
      serve({
        'crm.api.hoy.page': {
          ...DAY,
          continuar: { ...GROUPS, sources: GROUPS.sources.slice(0, 1) },
        },
      })
      await mount()
      await vi.waitFor(() =>
        expect(group('doco.compras')?.textContent).toContain('CellCity'),
      )
    })
  })

  describe('the rest of the day', () => {
    it('Accesos starts with «Resumen de ayer» and «Entregar turno» as tiles, the last handover as its one line', async () => {
      serve({
        'crm.api.hoy.page': {
          ...DAY,
          resumen: { available: true },
          turno: {
            available: true,
            last: { by_name: 'Tere', when: 'ayer a las 21:05' },
          },
        },
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
      })
      await mount()
      await vi.waitFor(() =>
        expect(
          section('accesos').querySelector(
            '[data-testid="hoy-entregar-turno"]',
          ),
        ).toBeTruthy(),
      )
      const tiles = section('accesos').querySelectorAll('button')
      expect(tiles[0].getAttribute('data-testid')).toBe('hoy-ver-resumen')
      expect(tiles[1].getAttribute('data-testid')).toBe('hoy-entregar-turno')
      const last = section('accesos').querySelector(
        '[data-testid="hoy-turno-ultima"]',
      )
      expect(last.textContent).toBe('Last: ayer a las 21:05')
      // The time is the point: the line wraps to a second line, never «…».
      expect(last.className).not.toContain('truncate')
      expect(last.className).toContain('line-clamp-2')
      expect(section('accesos').getAttribute('data-collapsed')).toBeNull()
    })

    it('no handover yet: the tile has no line under its word', async () => {
      serve({
        'crm.api.hoy.page': { ...DAY, turno: { available: true } },
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
      })
      await mount()
      await vi.waitFor(() =>
        expect(
          section('accesos').querySelector(
            '[data-testid="hoy-entregar-turno"]',
          ),
        ).toBeTruthy(),
      )
      expect(
        section('accesos').querySelector('[data-testid="hoy-turno-ultima"]'),
      ).toBeNull()
    })

    it('«Para ahora» has no extra line for more pendientes: its figure and «Ver todos» say it', async () => {
      serve({
        'crm.api.hoy.page': {
          ...DAY,
          pendientes: {
            available: true,
            overdue: { rows: [], has_more: true },
            today: { rows: [] },
          },
          agenda: {
            available: true,
            sources: ['Event'],
            events: [
              {
                id: 'E-1',
                source: 'Event',
                title: 'Cita',
                start: '2099-12-18T18:00:00Z',
                end: '2099-12-18T19:00:00Z',
              },
            ],
          },
        },
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
      })
      await mount()
      await vi.waitFor(() => expect(section('ahora')).toBeTruthy())
      expect(
        section('ahora').querySelector('[data-to="/pendientes"]'),
      ).toBeNull()
    })

    it('«Enterado» steps down to tonal while the trial card holds the filled «Activar»', async () => {
      const trial = {
        ...CONTINUAR,
        sources: [
          {
            key: 'doco.cuenta',
            label: 'Te quedan 5 días de prueba',
            count: 1,
            url: '/crm/cuenta?activar=1',
            rows: [],
          },
        ],
      }
      const pending = {
        name: 'H-1',
        by_name: 'Tere',
        when: 'ayer',
        note: 'El proveedor pasa a las 11',
      }
      serve({
        'crm.api.hoy.page': {
          ...DAY,
          continuar: trial,
          turno: { available: true, pending },
        },
      })
      await mount()
      await vi.waitFor(() =>
        expect(host.querySelector('[data-testid="hoy-activar"]')).toBeTruthy(),
      )
      expect(
        host
          .querySelector('[data-testid="hoy-turno-enterado"]')
          .getAttribute('data-variant'),
      ).toBe('subtle')
      app.unmount()
      host.remove()
      serve({
        'crm.api.hoy.page': {
          ...DAY,
          continuar: CONTINUAR,
          turno: { available: true, pending },
        },
      })
      await mount()
      await vi.waitFor(() =>
        expect(
          host.querySelector('[data-testid="hoy-turno-enterado"]'),
        ).toBeTruthy(),
      )
      expect(
        host
          .querySelector('[data-testid="hoy-turno-enterado"]')
          .getAttribute('data-variant'),
      ).toBe('solid')
    })
  })
  describe('at the tap', () => {
    const TODAY = '2026-12-18'
    const task = (name, description, date) => ({
      doctype: 'ToDo',
      name,
      description,
      date,
      status: 'Open',
      group: date < TODAY ? 'overdue' : 'today',
      modified: `${name}-v1`,
    })
    const dayWith = (overdue, extra = {}) => ({
      ...DAY,
      today: TODAY,
      pendientes: {
        available: true,
        overdue: {
          rows: overdue,
          count: { value: overdue.length, capped: false },
        },
        today: { rows: [], count: { value: 0, capped: false } },
      },
      ...extra,
    })
    const REPAIRS = {
      key: 'taller.unassigned_repairs',
      label: 'Reparaciones sin asignar',
      count: 3,
      url: '/taller/monitor',
      rows: [
        {
          name: 'RO-1',
          title: 'Moto G · Pantalla',
          url: '/taller/orders/RO-1',
          modified: 'ro-v1',
          group: 'LAB',
        },
        {
          name: 'RO-2',
          title: 'iPhone 11 · Batería',
          url: '/taller/orders/RO-2',
          modified: 'ro2-v1',
          group: 'LAB',
        },
      ],
      action: {
        label: 'Asignar',
        method: 'taller.api.hoy.assign',
        field_label: 'Técnico',
        choices: { LAB: [{ value: 'tere@example.test', label: 'Tere' }] },
      },
    }
    const withRepairs = { available: true, items: [], sources: [REPAIRS] }
    const ahora = () => section('ahora')
    const repairs = () =>
      section('continuar').querySelector(
        '[data-hoy-grupo="taller.unassigned_repairs"]',
      )
    const option = (label) => ahora().querySelector(`[data-option="${label}"]`)
    const toastAction = (call) => call[1].action
    const refused = (message) =>
      callError('doco.pendientes.api.reschedule', 417, {
        exc_type: 'ValidationError',
        _server_messages: JSON.stringify([JSON.stringify({ message })]),
      })
    async function pick(who = 'Tere') {
      const button = [...repairs().querySelectorAll('button')].find(
        (each) => each.textContent.trim() === 'Asignar',
      )
      button.click()
      await nextTick()
      const choice = [
        ...host.querySelectorAll('[role="dialog"] li button'),
      ].find((each) => each.textContent.trim() === who)
      choice.click()
      await nextTick()
      // Its toast comes in the frame after the row leaves.
      await new Promise((done) => setImmediate(done))
    }

    beforeEach(() => {
      for (const fn of Object.values(page.toast)) fn.mockReset()
      page.childChange = undefined
    })
    afterEach(() => vi.useRealTimers())

    it('«Reprogramar» takes the row off before the write answers, with «Deshacer» that puts it back at the tap', async () => {
      const moved = deferred()
      serve({
        'crm.api.hoy.page': dayWith([
          task('T-1', 'Llamar a Ana', '2026-12-10'),
          task('T-2', 'Pedir fundas', '2026-12-11'),
        ]),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'doco.pendientes.api.reschedule': (args) =>
          args.date === '2026-12-19'
            ? moved.promise
            : { row: { modified: 'T-1-v3' } },
      })
      await mount()
      await vi.waitFor(() =>
        expect(ahora().textContent).toContain('Llamar a Ana'),
      )
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      page.call.mockClear()
      option('Tomorrow').click()
      await nextTick()
      // Gone at the tap, the figure with it, while the write is still out.
      expect(ahora().textContent).not.toContain('Llamar a Ana')
      expect(ahora().querySelector('[data-count]').textContent).toBe('1')
      expect(calls('doco.pendientes.api.reschedule')).toEqual([
        [
          'doco.pendientes.api.reschedule',
          expect.objectContaining({
            name: 'T-1',
            date: '2026-12-19',
            modified: 'T-1-v1',
            fila: 0,
          }),
        ],
      ])
      const [said] = page.toast.success.mock.calls
      expect(said[0]).toMatch(/^Moved to /)
      expect(toastAction(said).label).toBe('Undo')
      moved.resolve({ row: { modified: 'T-1-v2' } })
      await vi.advanceTimersByTimeAsync(2000)
      // No read of the day or of «Continuar» after the pendiente's own write.
      expect(calls('crm.api.hoy.page')).toEqual([])
      expect(calls('crm.api.hoy.continuar')).toEqual([])
      // «Deshacer» brings it back at the tap, sent with the version the move left.
      toastAction(said).onClick()
      await nextTick()
      expect(ahora().textContent).toContain('Llamar a Ana')
      expect(ahora().textContent.indexOf('Llamar a Ana')).toBeLessThan(
        ahora().textContent.indexOf('Pedir fundas'),
      )
      expect(ahora().querySelector('[data-count]').textContent).toBe('2')
      await vi.advanceTimersByTimeAsync(2000)
      expect(calls('doco.pendientes.api.reschedule')[1][1]).toEqual(
        expect.objectContaining({ date: '2026-12-10', modified: 'T-1-v2' }),
      )
      expect(calls('crm.api.hoy.page')).toEqual([])
    })

    it('a group with more waiting is refilled from Pendientes’ own list as soon as the write answers, and «Deshacer» keeps its length', async () => {
      const day = dayWith([
        task('T-1', 'Llamar a Ana', '2026-12-10'),
        task('T-2', 'Pedir fundas', '2026-12-11'),
      ])
      day.pendientes.overdue.has_more = true
      day.pendientes.overdue.count.value = 3
      serve({
        'crm.api.hoy.page': day,
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'doco.pendientes.api.reschedule': { row: { modified: 'T-1-v2' } },
        'doco.pendientes.api.queue': {
          rows: [
            task('T-2', 'Pedir fundas', '2026-12-11'),
            task('T-3', 'Cotizar pantallas', '2026-12-12'),
          ],
          has_more: false,
        },
      })
      await mount()
      await vi.waitFor(() =>
        expect(ahora().textContent).toContain('Llamar a Ana'),
      )
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      page.call.mockClear()
      option('Tomorrow').click()
      await nextTick()
      expect(ahora().textContent).not.toContain('Cotizar pantallas')
      // No settling wait: the group is whole again a moment after the answer.
      await vi.advanceTimersByTimeAsync(10)
      expect(calls('doco.pendientes.api.queue')).toEqual([
        ['doco.pendientes.api.queue', { segment: 'overdue', page_length: 2 }],
      ])
      expect(ahora().textContent).toContain('Cotizar pantallas')
      expect(ahora().textContent).not.toContain('Llamar a Ana')
      expect(ahora().querySelector('[data-count]').textContent).toBe('2')
      // «Deshacer» puts the row back in its place; the group keeps its two rows.
      toastAction(page.toast.success.mock.calls[0]).onClick()
      await nextTick()
      expect(ahora().querySelectorAll('article')).toHaveLength(2)
      expect(ahora().textContent).toContain('Llamar a Ana')
      expect(ahora().textContent).not.toContain('Cotizar pantallas')
      expect(ahora().querySelector('[data-count]').textContent).toBe('3')
      await vi.advanceTimersByTimeAsync(2000)
      expect(calls('doco.pendientes.api.queue')).toHaveLength(1)
      expect(calls('crm.api.hoy.page')).toEqual([])
      expect(calls('crm.api.hoy.continuar')).toEqual([])
    })

    it('a refused new date brings the row back with the server’s words', async () => {
      serve({
        'crm.api.hoy.page': dayWith([
          task('T-1', 'Llamar a Ana', '2026-12-10'),
          task('T-2', 'Pedir fundas', '2026-12-11'),
        ]),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'doco.pendientes.api.reschedule': () =>
          new Promise((_, no) =>
            setTimeout(
              () =>
                no(refused('Reabre el pendiente antes de cambiar su fecha.')),
              600,
            ),
          ),
      })
      await mount()
      await vi.waitFor(() =>
        expect(ahora().textContent).toContain('Llamar a Ana'),
      )
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      page.toast.success.mockReturnValue('moved')
      option('Tomorrow').click()
      await nextTick()
      expect(ahora().textContent).not.toContain('Llamar a Ana')
      expect(page.toast.success.mock.calls[0][0]).toMatch(/^Moved to /)
      await vi.advanceTimersByTimeAsync(700)
      expect(ahora().textContent).toContain('Llamar a Ana')
      expect(page.toast.error).toHaveBeenCalledWith(
        expect.stringContaining(
          'Reabre el pendiente antes de cambiar su fecha.',
        ),
        expect.anything(),
      )
      // Its «Movido a…» goes with it: that «Deshacer» would undo nothing.
      expect(page.toast.dismiss).toHaveBeenCalledWith('moved')
    })

    it('a refused tap while «Continuar» is still on its way keeps that read: «Continuar» fills when it lands', async () => {
      const later = deferred()
      serve({
        'crm.api.hoy.page': dayWith([
          task('T-1', 'Llamar a Ana', '2026-12-10'),
          task('T-2', 'Pedir fundas', '2026-12-11'),
        ]),
        'crm.api.hoy.continuar': () => later.promise,
        'doco.pendientes.api.reschedule': () =>
          Promise.reject(
            refused('Reabre el pendiente antes de cambiar su fecha.'),
          ),
      })
      await mount()
      await vi.waitFor(() =>
        expect(ahora().textContent).toContain('Llamar a Ana'),
      )
      expect(section('continuar').hasAttribute('data-skeleton')).toBe(true)
      option('Tomorrow').click()
      // The put-back reads the day again, «Continuar» left to its own read.
      await vi.waitFor(() => expect(calls('crm.api.hoy.page')).toHaveLength(2))
      await new Promise((done) => setTimeout(done, 0))
      expect(ahora().textContent).toContain('Llamar a Ana')
      later.resolve({ continuar: CONTINUAR })
      await vi.waitFor(() =>
        expect(section('continuar').textContent).toContain('Compras'),
      )
      expect(section('continuar').hasAttribute('data-skeleton')).toBe(false)
      expect(calls('crm.api.hoy.continuar')).toHaveLength(1)
    })

    it('a put-back read that overtakes a teammate’s read takes over its «Continuar» read', async () => {
      const reads = []
      serve({
        'crm.api.hoy.page': () => {
          if (!reads.length) {
            reads.push(null)
            return dayWith([
              task('T-1', 'Llamar a Ana', '2026-12-10'),
              task('T-2', 'Pedir fundas', '2026-12-11'),
            ])
          }
          const read = deferred()
          reads.push(read)
          return read.promise
        },
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'doco.pendientes.api.reschedule': () =>
          Promise.reject(
            refused('Reabre el pendiente antes de cambiar su fecha.'),
          ),
      })
      await mount()
      await vi.waitFor(() =>
        expect(section('continuar').textContent).toContain('Compras'),
      )
      page.call.mockClear()
      // A teammate's change reads the day (and, after it, «Continuar»)…
      watcher('Event').refetch({
        reason: 'change',
        full: false,
        names: ['E-1'],
      })
      await vi.waitFor(() => expect(reads).toHaveLength(2))
      // …and a refused move reads the day again before that read answers.
      option('Tomorrow').click()
      await vi.waitFor(() => expect(reads).toHaveLength(3))
      const moved = {
        ...CONTINUAR,
        sources: [{ ...CONTINUAR.sources[0], label: 'Compras de hoy' }],
      }
      serve({
        'crm.api.hoy.page': () => reads.at(-1).promise,
        'crm.api.hoy.continuar': { continuar: moved },
      })
      reads[2].resolve(
        dayWith([
          task('T-1', 'Llamar a Ana', '2026-12-10'),
          task('T-2', 'Pedir fundas', '2026-12-11'),
        ]),
      )
      reads[1].resolve(dayWith([task('T-2', 'Pedir fundas', '2026-12-11')]))
      await vi.waitFor(() =>
        expect(section('continuar').textContent).toContain('Compras de hoy'),
      )
      expect(calls('crm.api.hoy.continuar')).toEqual([
        ['crm.api.hoy.continuar'],
      ])
    })

    it('a deal’s next step moved: the day is read once after the run, for «Tratos sin seguimiento»', async () => {
      serve({
        'crm.api.hoy.page': dayWith([
          {
            ...task('T-1', 'Llamar a Ana', '2026-12-10'),
            doctype: 'CRM Task',
            reference_type: 'CRM Deal',
            reference_name: 'D-1',
          },
          task('T-2', 'Pedir fundas', '2026-12-11'),
        ]),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'doco.pendientes.api.reschedule': { row: { modified: 'T-1-v2' } },
      })
      await mount()
      await vi.waitFor(() =>
        expect(ahora().textContent).toContain('Llamar a Ana'),
      )
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      page.call.mockClear()
      option('Tomorrow').click()
      await nextTick()
      expect(ahora().textContent).not.toContain('Llamar a Ana')
      await vi.advanceTimersByTimeAsync(2000)
      // The server's copy, which the task's change already dropped; «Continuar» stays.
      expect(calls('crm.api.hoy.page')).toEqual([['crm.api.hoy.page']])
      expect(calls('crm.api.hoy.continuar')).toEqual([])
    })

    it('that read keeps the «Continuar» on screen even when the day carries the server’s kept copy', async () => {
      const deal = {
        ...task('T-1', 'Llamar a Ana', '2026-12-10'),
        doctype: 'CRM Task',
        reference_type: 'CRM Deal',
        reference_name: 'D-1',
      }
      let days = 0
      serve({
        // The first read leaves «Continuar» to its own; the one after the run carries an older copy.
        'crm.api.hoy.page': () =>
          days++
            ? dayWith([], { continuar: CONTINUAR })
            : dayWith([deal, task('T-2', 'Pedir fundas', '2026-12-11')]),
        'crm.api.hoy.continuar': { continuar: withRepairs },
        'doco.pendientes.api.reschedule': { row: { modified: 'T-1-v2' } },
      })
      await mount()
      await vi.waitFor(() => expect(repairs()).not.toBeNull())
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      page.call.mockClear()
      option('Tomorrow').click()
      await nextTick()
      await vi.advanceTimersByTimeAsync(2000)
      expect(calls('crm.api.hoy.page')).toHaveLength(1)
      expect(repairs()).not.toBeNull()
      expect(section('continuar').textContent).not.toContain('Compras')
    })

    it('«Hecho» then the toast’s «Deshacer»: the row is open again at the tap, and no day read follows', async () => {
      serve({
        'crm.api.hoy.page': dayWith([
          task('T-1', 'Llamar a Ana', '2026-12-10'),
          task('T-2', 'Pedir fundas', '2026-12-11'),
        ]),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'doco.pendientes.api.complete': { row: { modified: 'T-1-v2' } },
        'doco.pendientes.api.reopen': { row: { modified: 'T-1-v3' } },
      })
      await mount()
      await vi.waitFor(() =>
        expect(ahora().textContent).toContain('Llamar a Ana'),
      )
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      page.call.mockClear()
      ahora().querySelector('button[role="checkbox"]').click()
      await nextTick()
      // Ticked in place, then off the list.
      expect(
        ahora()
          .querySelector('button[role="checkbox"]')
          .getAttribute('aria-checked'),
      ).toBe('true')
      await vi.advanceTimersByTimeAsync(2000)
      expect(ahora().textContent).not.toContain('Llamar a Ana')
      const [said] = page.toast.success.mock.calls
      toastAction(said).onClick()
      await nextTick()
      expect(ahora().textContent).toContain('Llamar a Ana')
      expect(
        ahora()
          .querySelector('button[role="checkbox"]')
          .getAttribute('aria-checked'),
      ).toBe('false')
      await vi.advanceTimersByTimeAsync(2000)
      expect(calls('doco.pendientes.api.reopen')[0][1]).toEqual(
        expect.objectContaining({ name: 'T-1', modified: 'T-1-v2', fila: 0 }),
      )
      expect(calls('crm.api.hoy.page')).toEqual([])
      expect(calls('crm.api.hoy.continuar')).toEqual([])
    })

    it('the live echo of its own write reads nothing; a teammate’s change still reads the day', async () => {
      serve({
        'crm.api.hoy.page': dayWith([
          task('T-1', 'Llamar a Ana', '2026-12-10'),
          task('T-2', 'Pedir fundas', '2026-12-11'),
        ]),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'doco.pendientes.api.reschedule': { row: { modified: 'T-1-v2' } },
      })
      await mount()
      await vi.waitFor(() =>
        expect(ahora().textContent).toContain('Llamar a Ana'),
      )
      option('Tomorrow').click()
      await vi.waitFor(() =>
        expect(calls('doco.pendientes.api.reschedule')).toHaveLength(1),
      )
      page.call.mockClear()
      expect(
        watcher('ToDo').refetch({
          reason: 'change',
          full: false,
          names: ['T-1'],
        }),
      ).toBe(true)
      expect(calls('crm.api.hoy.page')).toEqual([])
      watcher('ToDo').refetch({ reason: 'change', full: false, names: ['T-9'] })
      await vi.waitFor(() => expect(calls('crm.api.hoy.page')).toHaveLength(1))
    })

    it('another write still on its way does not hide a teammate’s change to a record written minutes ago', async () => {
      const slow = deferred()
      serve({
        'crm.api.hoy.page': dayWith([
          task('T-1', 'Llamar a Ana', '2026-12-10'),
          task('T-2', 'Pedir fundas', '2026-12-11'),
        ]),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'doco.pendientes.api.reschedule': (args) =>
          args.name === 'T-2' ? slow.promise : { row: { modified: 'T-1-v2' } },
      })
      await mount()
      await vi.waitFor(() =>
        expect(ahora().textContent).toContain('Llamar a Ana'),
      )
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      option('Tomorrow').click()
      await vi.advanceTimersByTimeAsync(5000)
      // T-2's write is still out when a teammate changes T-1.
      option('Tomorrow').click()
      await nextTick()
      expect(calls('doco.pendientes.api.reschedule')).toHaveLength(2)
      page.call.mockClear()
      expect(
        watcher('ToDo').refetch({
          reason: 'change',
          full: false,
          names: ['T-2'],
        }),
      ).toBe(true)
      expect(calls('crm.api.hoy.page')).toEqual([])
      watcher('ToDo').refetch({ reason: 'change', full: false, names: ['T-1'] })
      await vi.advanceTimersByTimeAsync(0)
      expect(calls('crm.api.hoy.page')).toHaveLength(1)
      slow.resolve({ row: { modified: 'T-2-v2' } })
      await vi.advanceTimersByTimeAsync(2000)
    })

    it('a section that says its rows patches only itself; a plain change reads the day', async () => {
      serve({
        'crm.api.hoy.page': {
          ...DAY,
          hecho_solo: { rows: [{ name: 'A-1' }, { name: 'A-2' }] },
        },
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
      })
      await mount()
      await vi.waitFor(() =>
        expect(host.querySelector('[data-accion="A-1"]')).toBeTruthy(),
      )
      page.call.mockClear()
      page.childChange = { section: 'hecho_solo', rows: [{ name: 'A-2' }] }
      host.querySelector('[data-hecho-solo-filas]').click()
      await nextTick()
      expect(host.querySelector('[data-accion="A-1"]')).toBeNull()
      expect(host.querySelector('[data-accion="A-2"]')).toBeTruthy()
      expect(page.call).not.toHaveBeenCalled()
      host.querySelector('[data-hecho-solo-cambio]').click()
      await vi.waitFor(() => expect(calls('crm.api.hoy.page')).toHaveLength(1))
      expect(calls('crm.api.hoy.continuar')).toHaveLength(1)
    })

    describe('«Asignar» in «Continuar»', () => {
      async function mountRepairs(answers) {
        serve({
          'crm.api.hoy.page': DAY,
          'crm.api.hoy.continuar': (args) =>
            args?.provider
              ? {
                  provider: args.provider,
                  source: { ...REPAIRS, count: 2, rows: REPAIRS.rows.slice(1) },
                }
              : { continuar: withRepairs },
          ...answers,
        })
        await mount()
        await vi.waitFor(() =>
          expect(repairs()?.textContent).toContain('Moto G'),
        )
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        page.call.mockClear()
      }

      it('the repair leaves at the pick with «Deshacer»; nothing goes out until its toast is gone', async () => {
        await mountRepairs({ 'taller.api.hoy.assign': { ok: true } })
        await pick()
        expect(repairs().textContent).not.toContain('Moto G')
        expect(repairs().querySelector('[data-hoy-cifra]').textContent).toBe(
          '2',
        )
        const [said] = page.toast.success.mock.calls
        expect(said[0]).toBe('Assigned to Tere')
        expect(toastAction(said).label).toBe('Undo')
        expect(calls('taller.api.hoy.assign')).toEqual([])
        await vi.advanceTimersByTimeAsync(8000)
        expect(calls('taller.api.hoy.assign')).toEqual([
          [
            'taller.api.hoy.assign',
            { name: 'RO-1', value: 'tere@example.test', modified: 'ro-v1' },
          ],
        ])
        await vi.advanceTimersByTimeAsync(100)
        // Only that provider is read again, never the day.
        expect(calls('crm.api.hoy.continuar')).toEqual([
          [
            'crm.api.hoy.continuar',
            { provider: 'taller.unassigned_repairs', fresh: 1 },
          ],
        ])
        expect(calls('crm.api.hoy.page')).toEqual([])
        expect(repairs().textContent).not.toContain('Moto G')
        expect(repairs().textContent).toContain('iPhone 11')
      })

      it('«Deshacer» while the toast shows puts it back and sends nothing', async () => {
        await mountRepairs({ 'taller.api.hoy.assign': { ok: true } })
        await pick()
        toastAction(page.toast.success.mock.calls[0]).onClick()
        await nextTick()
        expect(repairs().textContent).toContain('Moto G')
        expect(repairs().querySelector('[data-hoy-cifra]').textContent).toBe(
          '3',
        )
        await vi.advanceTimersByTimeAsync(10000)
        expect(calls('taller.api.hoy.assign')).toEqual([])
        expect(calls('crm.api.hoy.continuar')).toEqual([])
      })

      it('a refused pick comes back with the provider’s reason', async () => {
        await mountRepairs({
          'taller.api.hoy.assign': () =>
            new Promise((yes) =>
              setTimeout(
                () =>
                  yes({
                    ok: false,
                    message: 'La orden cambió; recarga el tablero',
                  }),
                600,
              ),
            ),
          'crm.api.hoy.continuar': (args) =>
            args?.provider
              ? { provider: args.provider, source: REPAIRS }
              : { continuar: withRepairs },
        })
        await pick()
        expect(repairs().textContent).not.toContain('Moto G')
        await vi.advanceTimersByTimeAsync(8700)
        expect(repairs().textContent).toContain('Moto G')
        expect(page.toast.error).toHaveBeenCalledWith(
          'La orden cambió; recarga el tablero',
        )
      })

      it('an answer that never came: the provider’s read decides whether it was kept', async () => {
        const lost = () => Promise.reject(new TypeError('Failed to fetch'))
        await mountRepairs({ 'taller.api.hoy.assign': lost })
        await pick()
        await vi.advanceTimersByTimeAsync(8100)
        // The read shows it assigned (gone from the provider): no error.
        expect(repairs().textContent).not.toContain('Moto G')
        expect(page.toast.error).not.toHaveBeenCalled()
        app.unmount()
        host.remove()
        vi.useRealTimers()
        await mountRepairs({
          'taller.api.hoy.assign': lost,
          'crm.api.hoy.continuar': (args) =>
            args?.provider
              ? { provider: args.provider, source: REPAIRS }
              : { continuar: withRepairs },
        })
        await pick()
        await vi.advanceTimersByTimeAsync(8100)
        expect(repairs().textContent).toContain('Moto G')
        expect(page.toast.error).toHaveBeenCalledWith(
          'That did not go through. Try again.',
        )
      })

      it('a pick still held when the page goes away goes out as a keepalive request, which outlives the page', async () => {
        await mountRepairs({ 'taller.api.hoy.assign': { ok: true } })
        const sent = vi.fn(async () => ({
          ok: true,
          json: async () => ({ message: { ok: true } }),
        }))
        vi.stubGlobal('fetch', sent)
        page.toast.success.mockReturnValue('held')
        try {
          await pick()
          window.dispatchEvent(new Event('pagehide'))
          await vi.advanceTimersByTimeAsync(0)
          expect(sent).toHaveBeenCalledTimes(1)
          const [url, init] = sent.mock.calls[0]
          expect(url).toBe('/api/method/taller.api.hoy.assign')
          expect(init).toEqual(
            expect.objectContaining({ method: 'POST', keepalive: true }),
          )
          expect(JSON.parse(init.body)).toEqual({
            name: 'RO-1',
            value: 'tere@example.test',
            modified: 'ro-v1',
          })
          expect(calls('taller.api.hoy.assign')).toEqual([])
          expect(page.toast.dismiss).toHaveBeenCalledWith('held')
        } finally {
          vi.unstubAllGlobals()
        }
      })

      it('a pick for the worker reads the whole «Continuar» after the run: their own work in it moves too', async () => {
        const mine = {
          ...REPAIRS,
          action: {
            ...REPAIRS.action,
            choices: {
              LAB: [
                ...REPAIRS.action.choices.LAB,
                { value: 'ana@example.test', label: 'Ana' },
              ],
            },
          },
        }
        const left = { ...mine, count: 2, rows: REPAIRS.rows.slice(1) }
        await mountRepairs({
          'taller.api.hoy.assign': { ok: true },
          'crm.api.hoy.continuar': (args) =>
            args?.fresh
              ? {
                  continuar: {
                    available: true,
                    items: [],
                    sources: [left],
                  },
                }
              : { continuar: { ...withRepairs, sources: [mine] } },
        })
        await pick('Ana')
        await vi.advanceTimersByTimeAsync(8100)
        expect(calls('crm.api.hoy.continuar')).toEqual([
          ['crm.api.hoy.continuar', { fresh: 1 }],
        ])
        expect(calls('crm.api.hoy.page')).toEqual([])
        expect(repairs().textContent).not.toContain('Moto G')
        expect(repairs().textContent).toContain('iPhone 11')
      })

      it('a pick still held goes out when Hoy closes', async () => {
        await mountRepairs({ 'taller.api.hoy.assign': { ok: true } })
        page.toast.success.mockReturnValue('held')
        await pick()
        app.unmount()
        host.remove()
        await vi.advanceTimersByTimeAsync(0)
        expect(calls('taller.api.hoy.assign')).toHaveLength(1)
        expect(page.toast.dismiss).toHaveBeenCalledWith('held')
        app = null
      })
    })
  })

  // «Resumen de ayer» and «Entregar turno» open filled; «Entregar turno» and
  // «Enterado» answer at the tap, their writes queue and answer with «Turno».
  describe('the handover and yesterday’s summary at the tap', () => {
    const LAST = { name: 'N-0', by_name: 'Tere', when: 'yesterday at 21:05' }
    const PREPARE = {
      enabled: true,
      can_change: false,
      sections: [
        {
          key: 'pendientes',
          title: 'Your pendientes still open',
          count: 1,
          rows: [{ title: 'Llamar a Juan' }],
        },
      ],
      last: LAST,
    }
    const PENDING = {
      name: 'H-1',
      by: 'tere@example.test',
      by_name: 'Tere',
      when: 'today at 07:58',
      note: 'El proveedor pasa a las 11',
      sections: [],
    }
    const yesterday = () =>
      new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10)
    const summary = () => ({
      day: yesterday(),
      day_label: 'ayer',
      rows: [
        { key: 'ventas', title: 'Ventas de ayer', value: '$100', to: '/x' },
      ],
      settings: { morning: false, hours: [8], can_change: false },
    })
    const turnoDay = (turno, extra = {}) => ({
      ...DAY,
      turno: { available: true, ...turno },
      ...extra,
    })
    const lostAnswer = () => new TypeError('Failed to fetch')
    const refusal = (method, status, message) =>
      callError(method, status, {
        exc_type: 'ValidationError',
        _server_messages: JSON.stringify([JSON.stringify({ message })]),
      })
    const sheet = () => host.querySelector('[data-handover-sheet]')
    const tileLine = () =>
      section('accesos').querySelector('[data-testid="hoy-turno-ultima"]')
    const notice = () =>
      host.querySelector('[data-testid="hoy-turno-anterior"]')
    async function openHandover() {
      await vi.waitFor(() =>
        expect(
          host.querySelector('[data-testid="hoy-entregar-turno"]'),
        ).toBeTruthy(),
      )
      // The idle read is in before the tap.
      await vi.waitFor(() =>
        expect(calls('crm.api.handover.prepare')).toHaveLength(1),
      )
      await new Promise((done) => setTimeout(done, 0))
      host.querySelector('[data-testid="hoy-entregar-turno"]').click()
      await vi.waitFor(() => expect(sheet()).toBeTruthy())
    }
    async function give(text) {
      const note = sheet().querySelector('[data-handover-note]')
      note.value = text
      note.dispatchEvent(new Event('input'))
      await nextTick()
      host.querySelector('[data-handover-give]').click()
      await nextTick()
    }

    let scopes = 0
    beforeEach(() => {
      window.shell_scope = `turno-${++scopes}`
      for (const fn of Object.values(page.toast)) fn.mockReset()
    })
    afterEach(() => delete window.shell_scope)

    it('reads both sheets at idle once the day is on screen, so they open filled', async () => {
      const behind = deferred()
      let summaries = 0
      serve({
        'crm.api.hoy.page': turnoDay(
          { last: LAST },
          { resumen: { available: true } },
        ),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.morning.summary': () =>
          ++summaries === 1 ? summary() : behind.promise,
        'crm.api.handover.prepare': PREPARE,
      })
      await mount()
      await vi.waitFor(() => {
        expect(calls('crm.api.morning.summary')).toHaveLength(1)
        expect(calls('crm.api.handover.prepare')).toHaveLength(1)
      })
      await new Promise((done) => setTimeout(done, 0))
      host.querySelector('[data-testid="hoy-ver-resumen"]').click()
      await vi.waitFor(() =>
        expect(host.querySelector('[data-morning="ventas"]')).toBeTruthy(),
      )
      // Filled from the idle read while its own read behind it is still out.
      expect(calls('crm.api.morning.summary')).toHaveLength(2)
      behind.resolve(summary())
      host.querySelector('[data-testid="hoy-entregar-turno"]').click()
      await vi.waitFor(() =>
        expect(sheet().textContent).toContain('Llamar a Juan'),
      )
      expect(calls('crm.api.handover.prepare')).toHaveLength(1)
    })

    it('a return to Hoy within ten minutes reads the handover sheet no more', async () => {
      serve({
        'crm.api.hoy.page': turnoDay({ last: LAST }),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.handover.prepare': PREPARE,
      })
      await mount()
      await vi.waitFor(() =>
        expect(calls('crm.api.handover.prepare')).toHaveLength(1),
      )
      app.unmount()
      host.remove()
      await mount()
      await vi.waitFor(() =>
        expect(
          host.querySelector('[data-testid="hoy-entregar-turno"]'),
        ).toBeTruthy(),
      )
      await new Promise((done) => setTimeout(done, 400))
      expect(calls('crm.api.handover.prepare')).toHaveLength(1)
    })

    it('with yesterday’s summary on the device, however old, Hoy leaves its read to the sheet', async () => {
      const copy = summary()
      const then = vi
        .spyOn(Date, 'now')
        .mockReturnValue(Date.now() - 60 * 60 * 1000)
      writeCachedSummary(currentScope(), copy)
      then.mockRestore()
      serve({
        'crm.api.hoy.page': turnoDay(
          { last: LAST },
          { resumen: { available: true } },
        ),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.morning.summary': summary,
        'crm.api.handover.prepare': PREPARE,
      })
      await mount()
      await vi.waitFor(() =>
        expect(calls('crm.api.handover.prepare')).toHaveLength(1),
      )
      await new Promise((done) => setTimeout(done, 0))
      expect(calls('crm.api.morning.summary')).toEqual([])
      host.querySelector('[data-testid="hoy-ver-resumen"]').click()
      await vi.waitFor(() =>
        expect(host.querySelector('[data-morning="ventas"]')).toBeTruthy(),
      )
      expect(calls('crm.api.morning.summary')).toHaveLength(1)
    })

    it('«Entregar turno» closes at the tap and the tile says it at once; its answer reads nothing more', async () => {
      const given = deferred()
      serve({
        'crm.api.hoy.page': turnoDay({ last: LAST }),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.handover.prepare': PREPARE,
        'crm.api.handover.hand_over': () => given.promise,
      })
      await mount()
      await openHandover()
      expect(tileLine().textContent).toBe('Last: yesterday at 21:05')
      const reads = calls('crm.api.hoy.page').length
      await give('El proveedor viene a las 11')
      expect(sheet()).toBeNull()
      expect(tileLine().textContent).toMatch(/^Last: today at \d\d:\d\d$/)
      const [[, args]] = calls('crm.api.handover.hand_over')
      expect(args.note).toBe('El proveedor viene a las 11')
      expect(args.request_id).toBeTruthy()
      const last = { name: 'N-1', by_name: 'Ana', when: 'today at 21:30' }
      given.resolve({
        message: 'Shift handed over.',
        last,
        turno: { available: true, pending: null, last },
      })
      await vi.waitFor(() =>
        expect(page.toast.success).toHaveBeenCalledWith('Shift handed over.'),
      )
      expect(tileLine().textContent).toBe('Last: today at 21:30')
      expect(calls('crm.api.hoy.page')).toHaveLength(reads)
    })

    it('a refused handover opens the sheet again as typed, the reason beside its button, and the tile as it was', async () => {
      serve({
        'crm.api.hoy.page': turnoDay({ last: LAST }),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.handover.prepare': PREPARE,
        'crm.api.handover.hand_over': () =>
          Promise.reject(
            refusal(
              'crm.api.handover.hand_over',
              417,
              'The shift handover is off in this shop.',
            ),
          ),
      })
      await mount()
      await openHandover()
      await give('Falta cobrar RO-00706')
      await vi.waitFor(() => expect(sheet()).toBeTruthy())
      expect(
        host.querySelector('footer [data-handover-problem]').textContent,
      ).toContain('The shift handover is off in this shop.')
      expect(sheet().querySelector('[data-handover-note]').value).toBe(
        'Falta cobrar RO-00706',
      )
      expect(tileLine().textContent).toBe('Last: yesterday at 21:05')
      // A refusal is not sent again by itself.
      expect(calls('crm.api.handover.hand_over')).toHaveLength(1)
    })

    it('a handover refused while its sheet is open again shows the reason there', async () => {
      const given = deferred()
      serve({
        'crm.api.hoy.page': turnoDay({ last: LAST }),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.handover.prepare': PREPARE,
        'crm.api.handover.hand_over': () => given.promise,
      })
      await mount()
      await openHandover()
      await give('Falta cobrar RO-00706')
      expect(sheet()).toBeNull()
      host.querySelector('[data-testid="hoy-entregar-turno"]').click()
      await vi.waitFor(() => expect(sheet()).toBeTruthy())
      given.reject(
        refusal(
          'crm.api.handover.hand_over',
          417,
          'The shift handover is off in this shop.',
        ),
      )
      await vi.waitFor(() =>
        expect(
          host.querySelector('footer [data-handover-problem]')?.textContent,
        ).toContain('The shift handover is off in this shop.'),
      )
      expect(sheet().querySelector('[data-handover-note]').value).toBe(
        'Falta cobrar RO-00706',
      )
      expect(tileLine().textContent).toBe('Last: yesterday at 21:05')
    })

    it('a lost answer goes once more as the same request, so it never writes two notes', async () => {
      let tries = 0
      const last = { name: 'N-1', by_name: 'Ana', when: 'today at 21:30' }
      serve({
        'crm.api.hoy.page': turnoDay({ last: LAST }),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.handover.prepare': PREPARE,
        'crm.api.handover.hand_over': () =>
          ++tries === 1
            ? Promise.reject(lostAnswer())
            : {
                message: 'Shift handed over.',
                last,
                turno: { available: true, last },
              },
      })
      await mount()
      await openHandover()
      await give('Nota')
      await vi.waitFor(() =>
        expect(calls('crm.api.handover.hand_over')).toHaveLength(2),
      )
      const [[, first], [, second]] = calls('crm.api.handover.hand_over')
      expect(second.request_id).toBe(first.request_id)
      await vi.waitFor(() =>
        expect(tileLine().textContent).toBe('Last: today at 21:30'),
      )
      expect(sheet()).toBeNull()
    })

    it('«Enterado» takes the notice off at the tap; its answer reads nothing more', async () => {
      const seen = deferred()
      serve({
        'crm.api.hoy.page': turnoDay({ pending: PENDING, last: LAST }),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.handover.prepare': PREPARE,
        'crm.api.handover.acknowledge': () => seen.promise,
      })
      await mount()
      await vi.waitFor(() => expect(notice()).toBeTruthy())
      const reads = calls('crm.api.hoy.page').length
      host.querySelector('[data-testid="hoy-turno-enterado"]').click()
      await nextTick()
      expect(notice()).toBeNull()
      expect(calls('crm.api.handover.acknowledge')).toEqual([
        ['crm.api.handover.acknowledge', { name: 'H-1' }],
      ])
      seen.resolve({
        seen: true,
        turno: { available: true, pending: null, last: LAST },
      })
      await new Promise((done) => setTimeout(done, 0))
      expect(notice()).toBeNull()
      expect(calls('crm.api.hoy.page')).toHaveLength(reads)
      expect(calls('crm.api.hoy.continuar')).toHaveLength(1)
    })

    it('a refused «Enterado» brings the notice back with the reason beside its button', async () => {
      serve({
        'crm.api.hoy.page': turnoDay({ pending: PENDING }),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.handover.prepare': PREPARE,
        'crm.api.handover.acknowledge': () => Promise.reject(lostAnswer()),
      })
      await mount()
      await vi.waitFor(() => expect(notice()).toBeTruthy())
      host.querySelector('[data-testid="hoy-turno-enterado"]').click()
      await nextTick()
      expect(notice()).toBeNull()
      await vi.waitFor(() => expect(notice()).toBeTruthy())
      // A lost answer was tried once more before it was put back.
      expect(calls('crm.api.handover.acknowledge')).toHaveLength(2)
      expect(
        notice().querySelector('[data-testid="hoy-turno-problema"]')
          .textContent,
      ).toContain('Could not mark it as seen. Try again.')
    })

    it('a refused «Enterado» keeps its reason on its notice: a newer handover comes without it', async () => {
      let reads = 0
      const NEWER = { ...PENDING, name: 'H-2', note: 'Cerrar caja 2' }
      serve({
        'crm.api.hoy.page': () =>
          turnoDay({ pending: ++reads === 1 ? PENDING : NEWER }),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.handover.prepare': PREPARE,
        'crm.api.handover.acknowledge': () =>
          Promise.reject(
            refusal('crm.api.handover.acknowledge', 417, 'Not now.'),
          ),
      })
      await mount()
      await vi.waitFor(() => expect(notice()).toBeTruthy())
      host.querySelector('[data-testid="hoy-turno-enterado"]').click()
      const reason = () =>
        notice()?.querySelector('[data-testid="hoy-turno-problema"]')
      await vi.waitFor(() =>
        expect(reason()?.textContent).toContain('Not now.'),
      )
      watcher('CRM Shift Note').refetch({
        reason: 'change',
        full: false,
        names: ['H-2'],
      })
      await vi.waitFor(() =>
        expect(notice().textContent).toContain('Cerrar caja 2'),
      )
      expect(reason()).toBeNull()
    })

    it('a handover that no longer exists stays off', async () => {
      serve({
        'crm.api.hoy.page': turnoDay({ pending: PENDING }),
        'crm.api.hoy.continuar': { continuar: CONTINUAR },
        'crm.api.handover.prepare': PREPARE,
        'crm.api.handover.acknowledge': () =>
          Promise.reject(
            refusal(
              'crm.api.handover.acknowledge',
              404,
              'This handover no longer exists.',
            ),
          ),
      })
      await mount()
      await vi.waitFor(() => expect(notice()).toBeTruthy())
      host.querySelector('[data-testid="hoy-turno-enterado"]').click()
      await vi.waitFor(() =>
        expect(calls('crm.api.handover.acknowledge')).toHaveLength(1),
      )
      await new Promise((done) => setTimeout(done, 0))
      expect(notice()).toBeNull()
    })
  })
})
