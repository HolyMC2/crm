import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { formatDateTime } from '@/utils'
import { mobileBackOr } from '@/utils/historyBack'
import { createApp, h, nextTick, reactive } from 'vue'
import InboxCalls from '@/components/Settings/Inbox/InboxCalls.vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lastMessageText } from '@/utils/inboxMessage'
import {
  clearedKey,
  clearedTarget,
  filtersHideUnstatused,
  orphansForFilters,
} from '@/utils/inboxOrphans'
import { inboxSpace, inboxSpaceQuery } from '@/utils/inboxSpaces'
import Workspace from '@/components/Inbox/ConversationWorkspace.vue'
import { matchesQuery, normalizeSearch, stepMatch } from '@/utils/threadSearch'
import { stalenessBucket, stalenessLabel } from '@/utils/summaryStaleness'
import {
  formatCallDuration,
  isValidOutcome,
  outcomeLabel,
  OUTCOMES,
  tomorrow9Epoch,
} from '@/utils/postcallOutcome'
import {
  nowTitleOf,
  reachLineOf,
  skippedAreas,
  whyLineOf,
} from '@/components/Settings/Inbox/ringNow'
import { useStubs } from './helpers/mockSwitch.js'
import PostCallSheet from '@/components/doco/inbox/PostCallSheet.vue'
import { nextStepDialog } from '@/composables/useNextStep'
import ReviewQueue from '@/components/Inbox/ReviewQueue.vue'
import WhatsAppQueue from '@/pages/WhatsAppQueue.vue'
import { LIVE_DELAY_MS } from '@/composables/liveList'

const api = vi.hoisted(() => ({
  calls: [],
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
// «¿Cómo fue la llamada?»: its write, its toasts and the next-step ask it makes
const postcall = vi.hoisted(() => ({
  call: vi.fn(),
  next: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('@/composables/useNextStep', async (importOriginal) => ({
  ...(await importOriginal()),
  requestNextStep: (...args) => postcall.next(...args),
}))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Avatar',
    'Button',
    'Dialog',
    'Dropdown',
    'FormControl',
    'call',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getConfig',
    'setConfig',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      inboxCalls: () => ({
        call: (...args) => api.call(...args),
        toast: api.toast,
        Button: {
          props: ['label', 'disabled', 'type'],
          setup: (p) => () =>
            h(
              'button',
              { type: p.type || 'button', disabled: p.disabled },
              p.label,
            ),
        },
        FormControl: {
          props: ['modelValue', 'label', 'type'],
          emits: ['update:modelValue'],
          setup:
            (p, { emit }) =>
            () =>
              h('input', {
                'aria-label': p.label,
                'data-field': p.label,
                value: p.modelValue ?? '',
                onInput: (e) => emit('update:modelValue', e.target.value),
              }),
        },
      }),
      postcall: () => ({
        call: (...args) => postcall.call(...args),
        toast: postcall.toast,
      }),
      inboxTools: async () => {
        const { h: render } = await import('vue')
        return {
          call: (...args) => context.call(...args),
          Dialog: {
            props: ['modelValue', 'title', 'size'],
            setup:
              (props, { slots }) =>
              () =>
                props.modelValue ? render('div', slots.default?.()) : null,
          },
        }
      },
      reviewQueue: async () => {
        const { reactive: makeReactive } = await import('vue')
        return {
          Avatar: { props: ['label'], render: () => null },
          call: (...args) => context.call(...args),
          toast: {
            success: vi.fn(),
            error: vi.fn(),
            info: vi.fn(),
            loading: vi.fn(),
            dismiss: vi.fn(),
          },
          createResource(options) {
            const resource = makeReactive({
              data: null,
              loading: false,
              error: null,
              async reload() {
                resource.loading = true
                resource.error = null
                try {
                  const data = await context.call(
                    options.url,
                    options.makeParams?.() || {},
                  )
                  resource.data = data
                  resource.loading = false
                  options.onSuccess?.(data)
                  return data
                } catch (err) {
                  resource.error = err
                  resource.loading = false
                  options.onError?.(err)
                  return null
                }
              },
              fetch() {
                return resource.reload()
              },
              setData(data) {
                resource.data = data
              },
            })
            if (options.auto) resource.reload()
            return resource
          },
        }
      },
    },
    () => base,
  )
})

vi.mock('@/components/Controls/Link.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/Settings/Inbox/SettingSwitch.vue', () => ({
  default: {
    props: ['label', 'modelValue', 'disabled', 'blocked'],
    emits: ['update:modelValue'],
    setup:
      (p, { emit }) =>
      () =>
        h(
          'div',
          {
            'data-switch': p.label,
            'data-disabled': String(!!p.disabled),
            onClick: () => emit('update:modelValue', p.modelValue ? 0 : 1),
          },
          p.blocked || '',
        ),
  },
}))

const context = vi.hoisted(() => ({
  call: vi.fn(),
  listeners: {},
  listenerSets: new Map(),
  replace: vi.fn(),
  query: {},
  emit(name, payload) {
    for (const fn of context.listenerSets.get(name) || []) fn(payload)
  },
}))

vi.mock('vue-router', async () => {
  const { h: render } = await import('vue')
  return {
    RouterLink: {
      props: ['to'],
      setup:
        (props, { slots }) =>
        () =>
          render('a', slots.default?.()),
    },
    useRoute: () => ({ query: context.query }),
    // beforeEach and currentRoute: what the «Filtros» sheet's history reads
    useRouter: () => ({
      replace: context.replace,
      beforeEach: () => {},
      currentRoute: { value: { fullPath: '/inbox' } },
    }),
    onBeforeRouteLeave: vi.fn(),
    onBeforeRouteUpdate: vi.fn(),
  }
})

vi.mock('@/stores/session', () => ({
  sessionStore: () => ({ user: 'agent@example.invalid' }),
}))

vi.mock('@/stores/global', () => ({
  globalStore: () => ({
    $socket: {
      connected: true,
      emit: vi.fn(),
      on: (name, handler) => {
        context.listeners[name] = handler
        if (!context.listenerSets.has(name))
          context.listenerSets.set(name, new Set())
        context.listenerSets.get(name).add(handler)
      },
      off: (name, handler) => {
        if (handler) {
          context.listenerSets.get(name)?.delete(handler)
        } else {
          context.listenerSets.delete(name)
        }
        delete context.listeners[name]
      },
    },
  }),
}))

describe('inboxBackAndDates', () => {
  beforeAll(() => useStubs('inboxBackAndDates'))

  describe('thread timestamps are es-MX', () => {
    it('formats a Frappe timestamp without English month or am/pm', () => {
      const out = formatDateTime('2026-10-15 10:32:30.534991')
      expect(out).not.toMatch(/Oct|am|pm/)
      expect(out).toMatch(/15/)
      expect(out).toMatch(/oct/i)
    })

    it('is empty for a missing value', () => {
      expect(formatDateTime(null)).toBe('')
    })
  })

  describe('mobileBackOr', () => {
    afterEach(() => vi.restoreAllMocks())

    it('pops history when vue-router left a back entry', () => {
      const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
      vi.spyOn(window.history, 'state', 'get').mockReturnValue({
        back: '/crm/inbox',
      })
      const fallback = vi.fn()
      mobileBackOr(fallback)
      expect(back).toHaveBeenCalledTimes(1)
      expect(fallback).not.toHaveBeenCalled()
    })

    it('uses the fallback on a deep link with no history entry', () => {
      const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
      vi.spyOn(window.history, 'state', 'get').mockReturnValue(null)
      const fallback = vi.fn()
      mobileBackOr(fallback)
      expect(back).not.toHaveBeenCalled()
      expect(fallback).toHaveBeenCalledTimes(1)
    })
  })
})

// Bandeja › Llamadas (InboxCalls.vue): who the shop's line rings and where each
// person takes calls (crm.api.calls.team / save_team_member), what a caller hears
// when nobody can answer, and the call goals (moved here from «Service»).
describe('inboxCalls', () => {
  beforeAll(() => useStubs('inboxCalls'))

  const TEAM = {
    numbers: ['+526690000001'],
    enabled: true,
    people: [
      {
        user: 'tere@example.com',
        full_name: 'Tere',
        device: 'Computer',
        has_mobile: false,
        mobile_end: '',
        has_sip: false,
      },
      {
        user: 'jenni@example.com',
        full_name: 'Jenni',
        device: 'Phone',
        has_mobile: true,
        mobile_end: '4321',
        has_sip: false,
      },
    ],
  }

  const cleanups = []

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  beforeEach(() => api.call.mockReset())

  // `whatsapp`: the shop's WhatsApp numbers (crm.api.whatsapp_calls.numbers).
  async function mount(doc, team = TEAM, whatsapp = []) {
    api.call.mockImplementation(async (method) => {
      api.calls.push(method)
      return method === 'crm.api.whatsapp_calls.numbers' ? whatsapp : team
    })
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({
      render: () => h(InboxCalls, { doc: reactive(doc) }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await nextTick()
    await nextTick()
    return el
  }

  describe('the shop line settings', () => {
    it('lists who answers and where, with the phone ending shown', async () => {
      const el = await mount({})
      expect(api.call).toHaveBeenCalledWith('crm.api.calls.team')
      const rows = [...el.querySelectorAll('[data-call-team] li')]
      expect(rows.map((r) => r.querySelector('p').textContent.trim())).toEqual([
        'Tere',
        'Jenni',
      ])
      expect(rows[1].querySelector('select').value).toBe('Phone')
      expect(rows[1].textContent).toContain('On their phone ···4321')
    })

    it('asks for the mobile number before sending calls to a phone', async () => {
      const el = await mount({})
      const select = el.querySelector('[data-call-team] li select')
      select.value = 'Phone'
      select.dispatchEvent(new Event('change'))
      await nextTick()
      expect(api.call).not.toHaveBeenCalledWith(
        'crm.api.calls.save_team_member',
        expect.anything(),
      )
      const form = el.querySelector('[data-ask-mobile]')
      const input = form.querySelector('input')
      input.value = '669 555 0000'
      input.dispatchEvent(new Event('input'))
      await nextTick()
      form.dispatchEvent(new Event('submit'))
      await nextTick()
      expect(api.call).toHaveBeenLastCalledWith(
        'crm.api.calls.save_team_member',
        {
          user: 'tere@example.com',
          rings: 1,
          device: 'Phone',
          mobile_no: '669 555 0000',
        },
      )
    })

    const LINE = {
      account: 'Ventas',
      label: 'Ventas',
      number: '+526690000001',
      on: false,
      problem: '',
    }
    const flick = async (el) => {
      el.querySelector('[data-line=Ventas]').click()
      for (let i = 0; i < 6; i++) await nextTick()
    }

    it('turns a WhatsApp number’s calls on at once, and only then offers to record', async () => {
      const el = await mount({ call_record_whatsapp: 0 }, TEAM, [LINE])
      await nextTick()
      expect(el.querySelector('[data-record]')).toBeNull()
      api.call.mockImplementation(async (method) =>
        String(method).endsWith('.turn') ? [{ ...LINE, on: true }] : TEAM,
      )
      await flick(el)
      expect(api.call).toHaveBeenCalledWith('crm.api.whatsapp_calls.turn', {
        account: 'Ventas',
        on: 1,
      })
      expect(el.querySelector('[data-record]')).not.toBeNull()
    })

    it('says why Meta refused and leaves the switch off', async () => {
      const el = await mount({}, TEAM, [LINE])
      await nextTick()
      // A plain function: vitest reports a spy's own rejected result as unhandled.
      const refusal = [
        'Agrega una forma de pago a la cuenta de WhatsApp en Meta.',
      ]
      api.call.mockImplementation((method) =>
        String(method).endsWith('.turn')
          ? { then: (_ok, fail) => fail({ messages: refusal }) }
          : Promise.resolve(TEAM),
      )
      await flick(el)
      const section = el.querySelector('[data-whatsapp-calls]')
      expect(section.querySelector('[role=alert]').textContent).toContain(
        'forma de pago',
      )
      expect(section.querySelector('[data-record]')).toBeNull()
    })

    it('hides devices and messages where every call is a WhatsApp one', async () => {
      const el = await mount({}, { ...TEAM, devices: false })
      expect(el.querySelector('[data-call-team] select')).toBeNull()
      expect(el.querySelector('[data-nobody-answers]')).toBeNull()
    })

    it('says to connect the number when the shop has none', async () => {
      const el = await mount({}, { numbers: [], people: [], enabled: false })
      expect(el.querySelector('[data-no-line]').textContent).toContain(
        'Ajustes › Teléfono',
      )
      expect(el.querySelector('[data-call-team]')).toBeNull()
    })

    it('blocks the after-hours message until office hours are on', async () => {
      const el = await mount({ office_hours_enabled: 0, call_after_hours: 0 })
      const after = el.querySelector(
        '[data-switch="Answer calls outside office hours with a message"]',
      )
      expect(after.dataset.disabled).toBe('true')
      expect(after.textContent).toContain('Turn office hours on')
    })

    it('shows the messages only while their switch is on', async () => {
      const el = await mount({
        office_hours_enabled: 1,
        call_after_hours: 1,
        call_after_hours_message: '',
        call_voicemail: 0,
        call_ring_seconds: 25,
      })
      const fields = [...el.querySelectorAll('[data-field]')].map(
        (n) => n.dataset.field,
      )
      expect(fields).toContain('Ring the team for (seconds)')
      expect(fields).toContain('Message for calls outside office hours')
      expect(fields).not.toContain('What callers hear before leaving a message')
      expect(el.textContent).toContain(
        'Write what callers hear outside office hours.',
      )
    })

    it('keeps the call goals here, only where the server has them', async () => {
      let el = await mount({ call_callback_minutes: 30, call_pickup_goal: 80 })
      let fields = [...el.querySelectorAll('[data-field]')].map(
        (n) => n.dataset.field,
      )
      expect(fields).toEqual(
        expect.arrayContaining([
          'Return a missed call within (minutes)',
          'Calls picked up goal (%)',
        ]),
      )
      cleanups.splice(0).forEach((cleanup) => cleanup())
      el = await mount({})
      fields = [...el.querySelectorAll('[data-field]')].map(
        (n) => n.dataset.field,
      )
      expect(fields.join('\n')).not.toMatch(
        /missed call|picked up|Ring the team/,
      )
    })
  })

  describe('who answers: sales on shift or these people', () => {
    const SHIFT_TEAM = {
      ...TEAM,
      people: TEAM.people.map((p, i) => ({ ...p, always: i === 1 })),
      kept: true,
      default_rule: 'shift',
      areas: [
        { key: 'Ventas - GD', label: 'Ventas', people: 2 },
        { key: 'Taller - GD', label: 'Taller', people: 1 },
        { key: '', label: '', people: 1 },
      ],
    }
    const NOW = {
      numbers: 1,
      closed: false,
      rule: 'shift',
      mode: 'shift',
      because: '',
      fallback: 'list',
      people: [
        {
          user: 'tere@example.com',
          full_name: 'Tere',
          kind: 'shift',
          shift: '9–15',
          checked_in: '9:02',
          reach: 'muelle',
        },
        {
          user: 'jenni@example.com',
          full_name: 'Jenni',
          kind: 'always',
          reach: 'muelle_off',
        },
      ],
    }
    async function mountShift(doc) {
      const el = await mount(doc, SHIFT_TEAM)
      api.call.mockImplementation(async (method, args) => {
        api.calls.push([method, args])
        if (method === 'crm.api.calls.ring_now') return NOW
        return SHIFT_TEAM
      })
      return el
    }

    it('defaults to sales on shift where the shop keeps shifts', async () => {
      const el = await mountShift({
        call_ring_rule: '',
        call_ring_fallback: 'list',
      })
      const checked = el.querySelector('[data-ring-rule] [aria-checked="true"]')
      expect(checked.textContent).toContain('Sales on shift')
      expect(el.querySelector('[data-ring-areas]')).not.toBeNull()
      expect(el.querySelector('[data-ring-fallback]')).not.toBeNull()
      expect(el.querySelectorAll('[data-always]')).toHaveLength(2)
    })

    it('says who rings now and why, for the unsaved choices', async () => {
      const doc = reactive({
        call_ring_rule: 'shift',
        call_ring_fallback: 'list',
        call_ring_skip_areas: '',
      })
      const el = await mountShift(doc)
      // the preview asks once the choices stop changing
      await vi.waitFor(
        () =>
          expect(
            el.querySelector('[data-ring-now-title]')?.textContent,
          ).toContain('A call rings now'),
        { timeout: 5000 },
      )
      await nextTick()
      const asked = api.call.mock.calls.filter(
        ([m]) => m === 'crm.api.calls.ring_now',
      )
      expect(asked.at(-1)[1]).toEqual({
        rule: 'shift',
        fallback: 'list',
        skip_areas: '',
      })
      const now = el.querySelector('[data-ring-now]')
      expect(now.querySelector('[data-ring-now-title]').textContent).toContain(
        'A call rings now',
      )
      const tere = now.querySelector('[data-ring-person="tere@example.com"]')
      expect(tere.textContent).toContain('shift 9–15')
      expect(tere.textContent).toContain('checked in 9:02')
      expect(tere.textContent).toContain('in Muelle')
      const jenni = now.querySelector('[data-ring-person="jenni@example.com"]')
      expect(jenni.textContent).toContain('always rings')
      expect(jenni.textContent).toContain('Muelle is closed')
    })

    it('takes an area off the line on the draft', async () => {
      const doc = reactive({
        call_ring_rule: 'shift',
        call_ring_fallback: 'list',
        call_ring_skip_areas: '',
      })
      const el = await mountShift(doc)
      const taller = el.querySelector('[data-area="Taller - GD"]')
      expect(taller.getAttribute('aria-pressed')).toBe('true')
      taller.click()
      await nextTick()
      expect(doc.call_ring_skip_areas).toBe('["Taller - GD"]')
      expect(
        el
          .querySelector('[data-area="Taller - GD"]')
          .getAttribute('aria-pressed'),
      ).toBe('false')
      el.querySelector('[data-area="Taller - GD"]').click()
      await nextTick()
      expect(doc.call_ring_skip_areas).toBe('')
    })

    it('marks a person to always ring', async () => {
      const el = await mountShift({ call_ring_rule: 'shift' })
      el.querySelector('[data-always]').click()
      await nextTick()
      expect(api.call).toHaveBeenCalledWith('crm.api.calls.save_team_member', {
        user: 'tere@example.com',
        rings: 1,
        always: 1,
      })
    })

    it('hides the shift choices under these people', async () => {
      const el = await mountShift({ call_ring_rule: 'list' })
      expect(el.querySelector('[data-ring-areas]')).toBeNull()
      expect(el.querySelector('[data-ring-fallback]')).toBeNull()
      expect(el.querySelector('[data-always]')).toBeNull()
    })

    it('warns when nobody on shift would go to a message that is off', async () => {
      const el = await mountShift({
        call_ring_rule: 'shift',
        call_ring_fallback: 'message',
        call_voicemail: 0,
      })
      expect(el.textContent).toContain('Let callers leave a message first')
    })
  })
})

describe('inboxMessage', () => {
  beforeAll(() => useStubs('inboxMessage'))

  const here = dirname(fileURLToPath(import.meta.url))

  const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')

  // the es.po catalogue as the running app sees it
  const catalogue = Object.fromEntries(
    [...po.matchAll(/^msgid "(.*)"\nmsgstr "(.*)"$/gm)].map((m) => [
      m[1],
      m[2],
    ]),
  )

  const original = globalThis.__

  afterEach(() => {
    globalThis.__ = original
  })

  describe('inbox last message line', () => {
    it('names a provider system event in Spanish instead of its English text', () => {
      globalThis.__ = (msg) => catalogue[msg] || msg
      expect(lastMessageText('Flow completed')).toBe(
        'Flujo de WhatsApp completado',
      )
      expect(lastMessageText('New Order Received via WhatsApp')).toBe(
        'Nuevo pedido por WhatsApp',
      )
      expect(lastMessageText('[131052] Media file size too big')).toBe(
        'Archivo demasiado grande para recibirlo',
      )
    })

    it('leaves what a person wrote as it is', () => {
      globalThis.__ = (msg) => catalogue[msg] || msg
      expect(lastMessageText('Hola, ¿ya está mi celular?')).toBe(
        'Hola, ¿ya está mi celular?',
      )
      expect(lastMessageText('Flow completed, gracias')).toBe(
        'Flow completed, gracias',
      )
      expect(lastMessageText(null)).toBe('')
    })
  })
})

describe('inboxOrphans', () => {
  beforeAll(() => useStubs('inboxOrphans'))

  const rows = [
    { phone: '1', last_message_ts: '2026-10-27 17:45:00' },
    { phone: '2', last_message_ts: '2026-10-29 09:00:00' },
  ]

  describe('orphansForFilters', () => {
    it('keeps orphans on the default «Abiertos» view', () => {
      expect(
        orphansForFilters(rows, { dealState: 'open', leadState: 'open' }),
      ).toEqual(rows)
    })

    it('keeps orphans on «Todos los estados»', () => {
      expect(orphansForFilters(rows, { dealState: '', leadState: '' })).toEqual(
        rows,
      )
    })

    it('hides orphans for a hand-picked status, «Cerrados» or an etiqueta', () => {
      expect(orphansForFilters(rows, { dealStatus: ['Completado'] })).toEqual(
        [],
      )
      expect(orphansForFilters(rows, { leadStatus: ['Nuevo'] })).toEqual([])
      expect(orphansForFilters(rows, { repairStatus: ['Recibido'] })).toEqual(
        [],
      )
      expect(orphansForFilters(rows, { dealState: 'closed' })).toEqual([])
      expect(orphansForFilters(rows, { leadState: 'closed' })).toEqual([])
      expect(orphansForFilters(rows, { tag: 'vip' })).toEqual([])
    })

    it('keeps the orphans last heard from inside a date range', () => {
      expect(
        orphansForFilters(rows, {
          dealState: 'open',
          leadState: 'open',
          dateFrom: '2026-10-28',
        }),
      ).toEqual([rows[1]])
      expect(orphansForFilters(rows, { dateTo: '2026-10-27' })).toEqual([
        rows[0],
      ])
      expect(
        orphansForFilters(rows, {
          dateFrom: '2026-10-27',
          dateTo: '2026-10-29',
        }),
      ).toEqual(rows)
    })

    it('handles an empty list', () => {
      expect(orphansForFilters(null, {})).toEqual([])
      expect(orphansForFilters([], {})).toEqual([])
    })
  })

  describe('filtersHideUnstatused', () => {
    it('the default view hides nothing', () => {
      expect(
        filtersHideUnstatused({ dealState: 'open', leadState: 'open' }),
      ).toBe(false)
      expect(filtersHideUnstatused({})).toBe(false)
    })

    it('a real narrowing hides Archivados, Limpiados and comments', () => {
      expect(filtersHideUnstatused({ dateFrom: '2026-10-01' })).toBe(true)
      expect(filtersHideUnstatused({ dealState: 'closed' })).toBe(true)
      expect(filtersHideUnstatused({ dealStatus: ['Ganado'] })).toBe(true)
      expect(filtersHideUnstatused({ tag: 'x' })).toBe(true)
    })
  })

  describe('clearedTarget', () => {
    it('opens a cleared deal or lead as the record', () => {
      const row = {
        name: 'CRM-LEAD-1',
        ref_doctype: 'CRM Lead',
        cleared_by: 'a@x',
      }
      expect(clearedTarget(row)).toEqual({
        kind: 'record',
        name: 'CRM-LEAD-1',
        doctype: 'CRM Lead',
      })
      expect(clearedKey(row)).toBe('CRM Lead:CRM-LEAD-1')
    })

    it('opens a «Sin asignar» chat the assistant cleared as that chat', () => {
      const wa = {
        unassigned: true,
        last_channel: 'whatsapp',
        phone: '5216690000001',
      }
      const fb = {
        unassigned: true,
        last_channel: 'messenger',
        psid: '2486',
        phone: undefined,
      }
      expect(clearedTarget(wa)).toEqual({
        kind: 'orphan',
        id: '5216690000001',
        channel: 'whatsapp',
      })
      expect(clearedTarget(fb)).toEqual({
        kind: 'orphan',
        id: '2486',
        channel: 'messenger',
      })
      expect(clearedKey(wa)).not.toBe(clearedKey(fb))
    })
  })
})

describe('inboxSpaces', () => {
  beforeAll(() => useStubs('inboxSpaces'))

  describe('Inbox spaces (CRM-S3.4: «Por aprobar» is an Inbox filter)', () => {
    it('opens «Negocios y actividad» by default and the others when asked', () => {
      expect(inboxSpace({})).toBe('activity')
      expect(inboxSpace({ workspace: 'conversations' })).toBe('conversations')
      expect(inboxSpace({ workspace: 'review' })).toBe('review')
      expect(inboxSpace({ conversation: 'c1' })).toBe('conversations')
      expect(inboxSpace({ conversation: 'c1', deal: 'D-1' })).toBe('activity')
    })

    it('without the marketing add-on only native conversations exist', () => {
      expect(inboxSpace({ workspace: 'review' }, false)).toBe('conversations')
    })

    it('switching keeps the way back and drops stale deep links', () => {
      const query = {
        return_to: '/pendientes',
        deal: 'D-1',
        conversation: 'c1',
      }
      expect(inboxSpaceQuery(query, 'review')).toEqual({
        return_to: '/pendientes',
        deal: undefined,
        conversation: undefined,
        workspace: 'review',
      })
      expect(inboxSpaceQuery(query, 'activity')).toMatchObject({
        workspace: undefined,
        conversation: undefined,
      })
      expect(inboxSpaceQuery(query, 'conversations')).toMatchObject({
        workspace: 'conversations',
        conversation: 'c1',
      })
    })
  })
})

describe('inboxTools', () => {
  beforeAll(() => useStubs('inboxTools'))

  const account = {
    provider: 'Webchat',
    account_id: 'a'.repeat(64),
    label: 'Test store',
    active: true,
  }

  const conversation = {
    ...account,
    name: 'conv1',
    peer_id: 'b'.repeat(64),
    generation: 4,
    control_state: 'Human',
    human_owner: 'agent@example.invalid',
    allowed_actions: ['release'],
    send_available: true,
    display_name: 'Visitante BBBBBBBB',
    labels: [],
    snoozed_until: null,
  }

  const LABELS = [
    { name: 'VIP', color: 'red' },
    { name: 'Mayoreo', color: 'blue' },
  ]

  const MACRO = {
    name: 'macro-1',
    title: 'Cerrar venta',
    steps: [
      { action: 'Add label', value: 'VIP' },
      { action: 'Close', value: '' },
    ],
  }

  const cleanups = []

  async function flush() {
    for (let i = 0; i < 12; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const calls = (suffix) =>
    context.call.mock.calls.filter(([m]) => m.endsWith(suffix))

  function base(method) {
    if (method.endsWith('list_accounts')) return { accounts: [account] }
    if (method.endsWith('list_threads')) return { items: [], next_cursor: null }
    if (method.endsWith('list_queue'))
      return {
        items: [{ ...conversation, labels: ['VIP'], preview: 'Hola' }],
        next_start: null,
      }
    if (method.endsWith('get_history'))
      return { conversation, messages: [], next_cursor: null }
    if (method.endsWith('list_intents')) return []
    if (method.endsWith('get_settings'))
      return { labels: LABELS, can_manage: false }
    if (method.endsWith('list_macros')) return [MACRO]
    if (method.endsWith('list_notes')) return []
    if (method.endsWith('record_notes')) return { records: [], notes: [] }
    return {}
  }

  async function mount() {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(Workspace) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return el
  }

  const tools = (el) =>
    el.querySelector('section[aria-label="Etiquetas, posponer y macros"]')

  const button = (el, text) =>
    [...el.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === text,
    )

  async function choose(select, value) {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
  }

  // Order, label, availability and the manager's links: the «Filtros» sheet.
  async function openFilters(el) {
    el.querySelector('[data-ui-filters-chip]').click()
    await flush()
    const sheet = document.querySelector('[role="dialog"]')
    expect(sheet, 'the «Filtros» sheet').toBeTruthy()
    return sheet
  }

  beforeEach(() => {
    vi.useFakeTimers()
    context.call.mockReset()
    context.replace.mockReset()
    context.listeners = {}
    context.query = { conversation: 'conv1' }
    context.call.mockImplementation(base)
  })

  afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup())
    vi.useRealTimers()
  })

  describe('inbox queue views', () => {
    it('reopens the queue the person left and filters it by label', async () => {
      context.query = { queue: 'mine' }
      const el = await mount()
      expect(calls('list_queue').at(-1)[1]).toMatchObject({
        view: 'mine',
        label: null,
      })
      expect(calls('list_threads')).toHaveLength(0)
      expect(el.textContent).toContain('VIP')
      await button(el, 'Sin asignar').click()
      await flush()
      expect(calls('list_queue').at(-1)[1]).toMatchObject({
        view: 'unassigned',
      })
      expect(context.replace).toHaveBeenLastCalledWith({
        query: { queue: 'unassigned' },
      })
      const sheet = await openFilters(el)
      sheet.querySelector('[data-testid="queue-label-VIP"]').click()
      await flush()
      expect(calls('list_queue').at(-1)[1]).toMatchObject({
        view: 'unassigned',
        label: 'VIP',
      })
      expect(
        el.querySelector('[data-ui-filters-chip]').getAttribute('aria-label'),
      ).toBe('1 filters on')
    })
    it('keeps the per-account list and hides the manager report from others', async () => {
      const el = await mount()
      expect(calls('list_threads')).toHaveLength(1)
      expect(calls('list_queue')).toHaveLength(0)
      // One account's list is the filter that is on; no view chip is.
      expect(el.querySelector('[data-chip][aria-pressed="true"]')).toBeNull()
      expect(
        el.querySelector('[data-ui-filters-chip]').getAttribute('aria-label'),
      ).toBe('1 filters on')
      const sheet = await openFilters(el)
      expect(sheet.querySelector('[role="radio"]')).toBeNull()
      expect(sheet.textContent).not.toContain('Desempeño del equipo')
    })
    it('goes from one account to every conversation by clearing the filter or tapping the account again', async () => {
      const el = await mount()
      let sheet = await openFilters(el)
      const on = sheet.querySelector(
        `[data-testid="queue-account-Webchat:${'a'.repeat(64)}"]`,
      )
      expect(on.getAttribute('aria-pressed')).toBe('true')
      on.click()
      await flush()
      expect(calls('list_queue').at(-1)[1]).toMatchObject({ view: 'all' })
      expect(
        el.querySelector('[data-chip="all"]').getAttribute('aria-pressed'),
      ).toBe('true')
      expect(
        el.querySelector('[data-ui-filters-chip]').getAttribute('aria-label'),
      ).toBe('Filters')
    })
    it('offers the other channel accounts in the sheet, each by its exact name', async () => {
      const second = { ...account, account_id: 'c'.repeat(64), label: 'Outlet' }
      const whatsapp = {
        provider: 'WhatsApp',
        account_id: '5215550100',
        label: 'Ventas',
        active: false,
      }
      context.call.mockImplementation((method) =>
        method.endsWith('list_accounts')
          ? { accounts: [account, second, whatsapp] }
          : base(method),
      )
      const el = await mount()
      const sheet = await openFilters(el)
      const inactive = sheet.querySelector(
        '[data-testid="queue-account-WhatsApp:5215550100"]',
      )
      expect(inactive.textContent).toContain('WhatsApp · Ventas')
      expect(inactive.textContent).toContain('5215550100 · Inactiva')
      const before = calls('list_threads').length
      sheet
        .querySelector(
          `[data-testid="queue-account-Webchat:${'c'.repeat(64)}"]`,
        )
        .click()
      await flush()
      expect(calls('list_threads')).toHaveLength(before + 1)
      expect(calls('list_threads').at(-1)[1]).toMatchObject({
        account_id: 'c'.repeat(64),
      })
    })
  })

  describe('waiting customers and availability', () => {
    it('shows how long each customer waits and lists the longest wait first', async () => {
      vi.setSystemTime(new Date(2026, 10, 3, 12, 0, 0))
      context.query = { queue: 'all' }
      context.call.mockImplementation((method) => {
        if (method.endsWith('get_settings'))
          return { labels: [], can_manage: false, first_response_minutes: 15 }
        if (method.endsWith('list_queue'))
          return {
            items: [
              { ...conversation, waiting_since: '2026-11-03 11:40:00' },
              {
                ...conversation,
                name: 'conv2',
                waiting_since: '2026-11-03 11:52:00',
              },
            ],
            next_start: null,
          }
        return base(method)
      })
      const el = await mount()
      const waits = [...el.querySelectorAll('.num')].map((n) => n.textContent)
      expect(waits).toContain('Espera 20 min')
      expect(waits).toContain('Espera 8 min')
      const late = [...el.querySelectorAll('.num')].find(
        (n) => n.textContent === 'Espera 20 min',
      )
      expect(late.className).toContain('text-ink-red-7')
      const sheet = await openFilters(el)
      await [...sheet.querySelectorAll('[role="radio"]')]
        .find((b) => b.textContent.includes('Esperan más'))
        .click()
      await flush()
      expect(calls('list_queue').at(-1)[1]).toMatchObject({
        view: 'all',
        sort: 'waiting',
      })
    })
    it('lets the person stop and resume receiving new conversations', async () => {
      context.query = { queue: 'mine' }
      context.call.mockImplementation((method) => {
        if (method.endsWith('get_settings'))
          return {
            labels: [],
            can_manage: false,
            auto_assign: true,
            availability: { listed: true, receives_new: true, open: 2 },
          }
        if (method.endsWith('set_availability'))
          return { listed: true, receives_new: false, open: 2 }
        return base(method)
      })
      const el = await mount()
      // Receiving is the normal state: it says nothing on the list.
      expect(el.querySelector('[data-queue-paused]')).toBeNull()
      const sheet = await openFilters(el)
      expect(sheet.textContent).toContain('Tienes 2 abiertas')
      sheet.querySelector('[role="switch"]').click()
      await flush()
      expect(calls('set_availability').at(-1)[1]).toEqual({ receives_new: 0 })
      // Paused stays in sight on the list, with the way back on.
      const paused = el.querySelector('[data-queue-paused]')
      expect(paused.textContent).toContain('No te llegan nuevas')
      context.call.mockImplementation((method) =>
        method.endsWith('set_availability')
          ? { listed: true, receives_new: true, open: 2 }
          : base(method),
      )
      paused.querySelector('[role="switch"]').click()
      await flush()
      expect(calls('set_availability').at(-1)[1]).toEqual({ receives_new: 1 })
      expect(el.querySelector('[data-queue-paused]')).toBeNull()
    })
    it('hides the switch when automatic assignment is off', async () => {
      context.query = { queue: 'mine' }
      const el = await mount()
      const sheet = await openFilters(el)
      expect(sheet.querySelector('[role="radio"]')).not.toBeNull()
      expect(sheet.querySelector('[role="switch"]')).toBeNull()
      expect(el.querySelector('[role="switch"]')).toBeNull()
    })
    it('shows the wait and the customer rating on the open conversation', async () => {
      context.call.mockImplementation((method) =>
        method.endsWith('get_history')
          ? {
              conversation: {
                ...conversation,
                waiting_since: '2026-11-03 11:40:00',
                ratings: [{ rating: 4, comment: 'Rápido' }],
              },
              messages: [],
              next_cursor: null,
            }
          : base(method),
      )
      const el = await mount()
      expect(el.textContent).toContain('Espera respuesta desde')
      expect(el.textContent).toContain('4/5')
      expect(el.textContent).toContain('«Rápido»')
    })
  })

  describe('conversation tools', () => {
    it('labels, snoozes and runs a macro against the open conversation', async () => {
      const el = await mount()
      const [labelSelect, snoozeSelect, macroSelect] =
        tools(el).querySelectorAll('select')
      await choose(labelSelect, 'Mayoreo')
      expect(calls('set_labels').at(-1)[1]).toMatchObject({
        name: 'conv1',
        labels: '["Mayoreo"]',
      })
      expect(typeof calls('set_labels').at(-1)[1].command_id).toBe('string')
      expect(el.textContent).toContain('Etiquetas guardadas.')
      await choose(snoozeSelect, '3h')
      expect(calls('snooze_conversation').at(-1)[1]).toMatchObject({
        name: 'conv1',
        preset: '3h',
      })
      await choose(macroSelect, 'macro-1')
      expect(tools(el).textContent).toContain('etiquetar VIP → cerrar')
      await button(el, 'Aplicar').click()
      await flush()
      expect(calls('run_macro').at(-1)[1]).toMatchObject({
        name: 'conv1',
        macro: 'macro-1',
        expected_generation: 4,
      })
      expect(el.textContent).toContain('Macro «Cerrar venta» aplicada.')
    })
    it('shows the server reason when a macro step is refused', async () => {
      const el = await mount()
      context.call.mockImplementation(async (method) => {
        if (method.endsWith('run_macro'))
          throw {
            messages: [
              'Step 1 (Add label) could not run: <b>VIP</b> no existe.',
            ],
          }
        return base(method)
      })
      await choose(tools(el).querySelectorAll('select')[2], 'macro-1')
      await button(el, 'Aplicar').click()
      await flush()
      expect(tools(el).querySelector('[role="alert"]').textContent).toBe(
        'Step 1 (Add label) could not run: VIP no existe.',
      )
    })
    it('hides snooze and macros on a conversation someone else owns', async () => {
      context.call.mockImplementation((method) =>
        method.endsWith('get_history')
          ? {
              conversation: {
                ...conversation,
                human_owner: 'other@example.invalid',
              },
              messages: [],
              next_cursor: null,
            }
          : base(method),
      )
      const el = await mount()
      expect(tools(el).querySelectorAll('select')).toHaveLength(1)
      expect(tools(el).textContent).not.toContain('Posponer')
    })
  })

  describe('private notes and help articles', () => {
    it('loads notes when opened and saves one with a mention', async () => {
      const el = await mount()
      expect(calls('list_notes')).toHaveLength(0)
      const details = [...el.querySelectorAll('details')].find((d) =>
        d.querySelector('summary').textContent.includes('Notas internas'),
      )
      // Closed, the panel renders no field, so the reply composer is the first one.
      expect(details.querySelector('textarea')).toBeNull()
      details.open = true
      details.dispatchEvent(new Event('toggle'))
      await flush()
      expect(calls('list_notes').at(-1)[1]).toEqual({ name: 'conv1' })
      context.call.mockImplementation((method) =>
        method.endsWith('mentionable')
          ? [{ name: 'two@example.invalid', label: 'Dos' }]
          : base(method),
      )
      const note = details.querySelector('textarea')
      note.value = 'Revisar el pedido'
      note.dispatchEvent(new Event('input', { bubbles: true }))
      const search = details.querySelector('input[type="search"]')
      search.value = 'do'
      search.dispatchEvent(new Event('input', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(300)
      await flush()
      await button(details, 'Dos').click()
      await flush()
      expect(details.textContent).toContain('@Dos')
      details
        .querySelector('form')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await flush()
      expect(calls('add_note').at(-1)[1]).toMatchObject({
        name: 'conv1',
        content: 'Revisar el pedido',
        mentions: '["two@example.invalid"]',
      })
      expect(note.value).toBe('')
    })
    it('shows the linked deal notes and saves a note on the deal', async () => {
      const deal = { doctype: 'CRM Deal', name: 'DEAL-1', label: 'Mostrador' }
      context.call.mockImplementation((method) => {
        if (method.endsWith('list_notes'))
          return [
            {
              name: 'n1',
              author_name: 'Uno',
              content: 'Interna',
              creation: '2026-11-02 10:00:00',
            },
          ]
        if (method.endsWith('record_notes'))
          return {
            records: [deal],
            notes: [
              {
                name: 'f1',
                title: 'Llamar',
                content: 'Llamar el lunes',
                author_name: 'Dos',
                creation: '2026-11-01 09:00:00',
                record: deal,
              },
            ],
          }
        return base(method)
      })
      const el = await mount()
      const details = [...el.querySelectorAll('details')].find((d) =>
        d.querySelector('summary').textContent.includes('Notas internas'),
      )
      details.open = true
      details.dispatchEvent(new Event('toggle'))
      await flush()
      const items = [...details.querySelectorAll('li')].map(
        (li) => li.textContent,
      )
      expect(items[0]).toContain('Trato «Mostrador»')
      expect(items[0]).toContain('Llamar el lunes')
      expect(items[1]).toContain('Interna')
      const where = [...details.querySelectorAll('select')][0]
      await choose(where, 'CRM Deal|DEAL-1')
      expect(details.querySelector('input[type="search"]')).toBeNull()
      const note = details.querySelector('textarea')
      note.value = 'Cotizar 3 piezas'
      note.dispatchEvent(new Event('input', { bubbles: true }))
      details
        .querySelector('form')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await flush()
      expect(calls('add_record_note').at(-1)[1]).toEqual({
        name: 'conv1',
        doctype: 'CRM Deal',
        docname: 'DEAL-1',
        content: 'Cotizar 3 piezas',
      })
      expect(calls('add_note')).toHaveLength(0)
    })
    it('inserts a picked help article into the reply draft', async () => {
      const el = await mount()
      context.call.mockImplementation((method) =>
        method.endsWith('search_help')
          ? [
              {
                name: 'h1',
                title: 'Envíos',
                url: 'https://shop.example.invalid/envios',
                snippet: 'Tiempos de envío',
              },
            ]
          : base(method),
      )
      await button(el, 'Artículo de ayuda').click()
      await vi.advanceTimersByTimeAsync(300)
      await flush()
      await [...el.querySelectorAll('button')]
        .find((b) => b.textContent.includes('Tiempos de envío'))
        .click()
      await flush()
      expect(el.querySelector('textarea').value).toBe(
        'Envíos: https://shop.example.invalid/envios',
      )
    })
  })

  describe('team performance', () => {
    it('opens for managers and shows each person and the team total', async () => {
      context.call.mockImplementation((method) => {
        if (method.endsWith('get_settings'))
          return { labels: [], can_manage: true }
        if (method.endsWith('performance'))
          return {
            from_date: '2026-10-05',
            to_date: '2026-11-03',
            targets: { first_response_minutes: 15, resolution_hours: 24 },
            rows: [
              {
                person: 'agent@example.invalid',
                person_name: 'Agente Uno',
                replies: 3,
                avg_first_response_minutes: 4.5,
                first_response_met_pct: 100,
                closed: 2,
                avg_resolution_hours: null,
                resolution_met_pct: null,
                ratings: 1,
                avg_rating: 5,
              },
            ],
            total: { person_name: 'Equipo', replies: 3, closed: 2 },
          }
        return base(method)
      })
      const el = await mount()
      const sheet = await openFilters(el)
      ;[...sheet.querySelectorAll('button')]
        .find((b) => b.textContent.includes('Desempeño del equipo'))
        .click()
      await flush()
      expect(calls('performance').at(-1)[1]).toEqual({
        from_date: null,
        to_date: null,
      })
      expect(el.textContent).toContain('Agente Uno')
      expect(el.textContent).toContain('100 %')
      expect(el.textContent).toContain('Equipo')
      expect(el.querySelector('input[type="date"]').value).toBe('2026-10-05')
    })
  })
})

// In-thread search pure helpers.
describe('threadSearch', () => {
  beforeAll(() => useStubs('threadSearch'))

  describe('threadSearch', () => {
    it('normalizes case + diacritics', () => {
      expect(normalizeSearch('Qué Pásó')).toBe('que paso')
    })

    it('matches diacritic-insensitively both directions', () => {
      expect(matchesQuery('¿cuánto por la reparación?', 'reparacion')).toBe(
        true,
      )
      expect(matchesQuery('sin acento aqui', 'aquí')).toBe(true)
    })

    it('requires 2+ chars', () => {
      expect(matchesQuery('hola', 'h')).toBe(false)
      expect(matchesQuery('hola', ' h ')).toBe(false)
    })

    it('no match when absent', () => {
      expect(matchesQuery('nota de voz', 'factura')).toBe(false)
    })

    it('stepMatch wraps both directions and handles empty', () => {
      expect(stepMatch(-1, 0, 1)).toBe(-1)
      expect(stepMatch(-1, 3, 1)).toBe(0)
      expect(stepMatch(-1, 3, -1)).toBe(2)
      expect(stepMatch(2, 3, 1)).toBe(0)
      expect(stepMatch(0, 3, -1)).toBe(2)
    })
  })
})

// Thread AI summary staleness label. Pure logic — no frappe-ui mock, so the
// vitest-4 spy-results trap (see outbox.test.js) is irrelevant here. Compares
// two UTC epoch-ms values.
describe('threadSummary', () => {
  beforeAll(() => useStubs('threadSummary'))

  const base = 1_700_000_000_000

  // arbitrary fixed epoch ms
  const at = (elapsedMs) => stalenessBucket(base, base + elapsedMs)

  const label = (elapsedMs) => stalenessLabel(base, base + elapsedMs)

  const SEC = 1000

  const MIN = 60 * SEC

  const HOUR = 60 * MIN

  const DAY = 24 * HOUR

  describe('stalenessBucket', () => {
    it('returns null for a missing timestamp', () => {
      expect(stalenessBucket(null)).toBeNull()
      expect(stalenessBucket(undefined)).toBeNull()
      expect(stalenessBucket(0)).toBeNull()
    })

    it('buckets sub-45s as a moment', () => {
      expect(at(0)).toEqual({ unit: 'moment', value: 0 })
      expect(at(10 * SEC)).toEqual({ unit: 'moment', value: 0 })
      expect(at(44 * SEC)).toEqual({ unit: 'moment', value: 0 })
    })

    it('buckets minutes (never zero minutes above the moment threshold)', () => {
      expect(at(45 * SEC)).toEqual({ unit: 'min', value: 1 })
      expect(at(3 * MIN)).toEqual({ unit: 'min', value: 3 })
      expect(at(59 * MIN)).toEqual({ unit: 'min', value: 59 })
    })

    it('buckets hours', () => {
      expect(at(60 * MIN)).toEqual({ unit: 'hour', value: 1 })
      expect(at(2 * HOUR)).toEqual({ unit: 'hour', value: 2 })
      expect(at(23 * HOUR)).toEqual({ unit: 'hour', value: 23 })
    })

    it('buckets days', () => {
      expect(at(24 * HOUR)).toEqual({ unit: 'day', value: 1 })
      expect(at(50 * HOUR)).toEqual({ unit: 'day', value: 2 })
    })

    it('clamps a future timestamp to a moment (no negatives)', () => {
      expect(stalenessBucket(base, base - 5 * MIN)).toEqual({
        unit: 'moment',
        value: 0,
      })
    })
  })

  describe('stalenessLabel', () => {
    it('returns empty string for a missing timestamp', () => {
      expect(stalenessLabel(null)).toBe('')
    })

    it('formats es-MX labels per bucket', () => {
      expect(label(10 * SEC)).toBe('hace un momento')
      expect(label(5 * MIN)).toBe('hace 5 min')
      expect(label(3 * HOUR)).toBe('hace 3 h')
      expect(label(2 * DAY)).toBe('hace 2 d')
    })
  })
})

// Post-llamada pure helpers. No frappe-ui mock, so the vitest-4 spy-results trap
// (see outbox.test.js) is irrelevant here. The tomorrow-9 epoch is asserted by
// LOCAL-time properties rather than a hardcoded number so the test is
// timezone-agnostic (CI runs in whatever tz).
describe('postcall', () => {
  beforeAll(() => useStubs('postcall'))

  describe('outcome enum', () => {
    it('exposes the five spec outcomes as ascii values', () => {
      expect(OUTCOMES.map((o) => o.value)).toEqual([
        'contesto',
        'no_contesto',
        'buzon',
        'venta',
        'otro',
      ])
    })

    it('validates membership', () => {
      expect(isValidOutcome('venta')).toBe(true)
      expect(isValidOutcome('no_contesto')).toBe(true)
      expect(isValidOutcome('missed')).toBe(false)
      expect(isValidOutcome('')).toBe(false)
      expect(isValidOutcome(undefined)).toBe(false)
    })

    it('maps values to es-MX labels', () => {
      expect(outcomeLabel('no_contesto')).toBe('No contestó')
      expect(outcomeLabel('venta')).toBe('Venta')
      expect(outcomeLabel('nope')).toBe('')
    })
  })

  describe('tomorrow9Epoch', () => {
    const at = (y, mo, d, h, mi) => new Date(y, mo, d, h, mi, 0, 0).getTime()

    it('lands on 09:00 local the next calendar day', () => {
      const now = at(2026, 6, 25, 14, 30) // Sat Jul 25 2026 14:30 local
      const d = new Date(tomorrow9Epoch(now))
      expect(d.getHours()).toBe(9)
      expect(d.getMinutes()).toBe(0)
      expect(d.getSeconds()).toBe(0)
      expect(d.getDate()).toBe(26)
    })

    it('is always in the future and within ~48h', () => {
      const now = Date.now()
      const e = tomorrow9Epoch(now)
      expect(e).toBeGreaterThan(now)
      expect(e - now).toBeLessThan(48 * 3600 * 1000)
    })

    it('rolls the month over correctly (last day of month)', () => {
      const now = at(2026, 0, 31, 23, 15) // Jan 31 → Feb 1
      const d = new Date(tomorrow9Epoch(now))
      expect(d.getMonth()).toBe(1) // February
      expect(d.getDate()).toBe(1)
      expect(d.getHours()).toBe(9)
    })

    it('defaults now to Date.now()', () => {
      expect(typeof tomorrow9Epoch()).toBe('number')
    })
  })

  describe('the sheet answers at the tap', () => {
    const ended = {
      call_log: 'CALL-1',
      direction: 'Outgoing',
      duration: 95,
      to: '+52 55 5010 0999',
      reference_doctype: 'CRM Deal',
      reference_name: 'CRM-DEAL-1',
    }
    let app = null
    let el = null

    afterEach(() => {
      app?.unmount()
      el?.remove()
      app = el = null
      nextStepDialog.open = false
      vi.resetAllMocks()
    })

    async function openSheet() {
      el = document.createElement('div')
      document.body.append(el)
      let sheet = null
      app = createApp({
        render: () => h(PostCallSheet, { ref: (r) => (sheet = r) }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      sheet.open(ended)
      await nextTick()
      // «Contestó», not «No contestó»
      const chip = [...el.querySelectorAll('button[aria-pressed]')].find((b) =>
        b.textContent.trim().endsWith('Contestó'),
      )
      chip.click()
      await nextTick()
      return sheet
    }
    const dialog = () =>
      el.querySelector('[role="dialog"][aria-label="Llamada terminada"]')
    const save = () =>
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Guardar')
        .click()
    function pending() {
      let settle = null
      postcall.call.mockImplementation(
        (method) =>
          new Promise((resolve, reject) => {
            if (method.endsWith('log_outcome')) settle = { resolve, reject }
            else resolve({ doco_call_outcome: '' })
          }),
      )
      return () => settle
    }

    it('closes at the tap and asks for the next step; the outcome saves behind it', async () => {
      const write = pending()
      await openSheet()
      save()
      await nextTick()
      expect(dialog()).toBeNull()
      expect(postcall.next).toHaveBeenCalledWith({
        deal: 'CRM-DEAL-1',
        reason: 'call',
      })
      expect(postcall.call).toHaveBeenCalledWith(
        'doco_marketing.api.postcall.log_outcome',
        expect.objectContaining({ call: 'CALL-1', outcome: 'contesto' }),
      )
      expect(postcall.toast.success).not.toHaveBeenCalled()
      write().resolve({ ok: true })
      await vi.waitFor(() =>
        expect(postcall.toast.success).toHaveBeenCalledWith('Guardado'),
      )
      expect(dialog()).toBeNull()
    })

    it('a refusal opens it again as chosen, with the reason', async () => {
      const write = pending()
      await openSheet()
      save()
      await nextTick()
      expect(dialog()).toBeNull()
      write().reject(
        Object.assign(new Error('x'), {
          exc_type: 'PermissionError',
          messages: ['No tienes permiso para registrar esta llamada.'],
        }),
      )
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      expect(
        dialog().querySelector('[data-postcall-problema]').textContent,
      ).toContain('No tienes permiso para registrar esta llamada.')
      expect(
        dialog().querySelector('button[aria-pressed="true"]').textContent,
      ).toContain('Contestó')
      expect(postcall.toast.success).not.toHaveBeenCalled()
    })

    it('a refusal that lands while «Próximo paso» is open waits for it to shut, then comes back alone', async () => {
      let asked = null
      postcall.next.mockImplementation(
        () => new Promise((resolve) => (asked = resolve)),
      )
      const write = pending()
      await openSheet()
      save()
      await nextTick()
      write().reject(
        Object.assign(new Error('x'), {
          exc_type: 'PermissionError',
          messages: ['No tienes permiso para registrar esta llamada.'],
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(dialog()).toBeNull()
      nextStepDialog.open = true
      asked()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(dialog()).toBeNull()
      nextStepDialog.open = false
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      expect(
        dialog().querySelector('[data-postcall-problema]').textContent,
      ).toContain('No tienes permiso para registrar esta llamada.')
      expect(
        dialog().querySelector('button[aria-pressed="true"]').textContent,
      ).toContain('Contestó')
      expect(postcall.toast.error).not.toHaveBeenCalled()
    })

    it('without an answer, the call log says it was kept before anything says no', async () => {
      const write = pending()
      await openSheet()
      save()
      await nextTick()
      postcall.call.mockImplementation(async (method) =>
        method === 'frappe.client.get_value'
          ? { doco_call_outcome: 'contesto' }
          : null,
      )
      write().reject(new TypeError('Failed to fetch'))
      await vi.waitFor(() =>
        expect(postcall.toast.success).toHaveBeenCalledWith('Guardado'),
      )
      expect(postcall.call).toHaveBeenCalledWith('frappe.client.get_value', {
        doctype: 'CRM Call Log',
        filters: 'CALL-1',
        fieldname: 'doco_call_outcome',
      })
      expect(dialog()).toBeNull()
      expect(postcall.toast.error).not.toHaveBeenCalled()
    })
  })

  describe('formatCallDuration', () => {
    it('formats minutes:seconds', () => {
      expect(formatCallDuration(0)).toBe('0:00')
      expect(formatCallDuration(5)).toBe('0:05')
      expect(formatCallDuration(65)).toBe('1:05')
      expect(formatCallDuration(600)).toBe('10:00')
      expect(formatCallDuration(3661)).toBe('61:01')
    })

    it('floors fractional seconds', () => {
      expect(formatCallDuration(9.9)).toBe('0:09')
    })

    it('collapses junk / negatives to 0:00', () => {
      expect(formatCallDuration(-5)).toBe('0:00')
      expect(formatCallDuration(NaN)).toBe('0:00')
      expect(formatCallDuration(null)).toBe('0:00')
      expect(formatCallDuration(undefined)).toBe('0:00')
    })
  })
})

// Bandeja › Llamadas: the words for who a call rings right now (ringNow.js).
describe('ringNow', () => {
  beforeAll(() => useStubs('ringNow'))

  const someone = [{ user: 'a@example.com' }]

  describe('who rings now', () => {
    it('says what happens to a call right now', () => {
      expect(nowTitleOf(null)).toBe('')
      expect(nowTitleOf({ closed: true, people: someone })).toContain(
        'Closed now',
      )
      expect(nowTitleOf({ mode: 'shift', people: someone })).toBe(
        'A call rings now',
      )
      expect(
        nowTitleOf({
          mode: 'fallback',
          because: 'nobody',
          fallback: 'list',
          people: someone,
        }),
      ).toContain('the list rings')
      expect(
        nowTitleOf({
          mode: 'fallback',
          because: 'nobody',
          fallback: 'message',
          people: [],
        }),
      ).toContain('callers go to the message')
      expect(
        nowTitleOf({ mode: 'fallback', because: 'no_shifts', people: someone }),
      ).toContain('keeps no shifts')
      expect(nowTitleOf({ mode: 'list', people: [] })).toContain('Nobody rings')
    })

    it('says why each person rings and where the call finds them', () => {
      expect(whyLineOf({ kind: 'shift', shift: '9–15', checked_in: '' })).toBe(
        'shift 9–15',
      )
      expect(whyLineOf({ kind: 'shift', shift: '', checked_in: '10:02' })).toBe(
        'checked in 10:02',
      )
      expect(whyLineOf({ kind: 'always' })).toBe('always rings')
      expect(whyLineOf({ kind: 'list' })).toBe('on the list')
      expect(reachLineOf({ reach: 'phone', mobile_end: '4321' })).toBe(
        'on their phone ···4321',
      )
      expect(reachLineOf({ reach: 'muelle_off' })).toBe('Muelle is closed')
      expect(reachLineOf({ reach: 'muelle' })).toBe('in Muelle')
      expect(reachLineOf({ reach: 'sip' })).toBe('on the softphone')
    })

    it('reads the areas off the line', () => {
      expect([...skippedAreas('["Taller", 2]')]).toEqual(['Taller'])
      expect(skippedAreas('nope').size).toBe(0)
      expect(skippedAreas('').size).toBe(0)
    })
  })
})

describe('reviewQueue', () => {
  beforeAll(() => useStubs('reviewQueue'))

  const cleanups = []
  afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup())
    vi.useRealTimers()
  })

  function mount(component) {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(component) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    return el
  }

  async function settle() {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  it('shows EmptyState error with Retry when get_queue rejects, instead of empty copy', async () => {
    context.call.mockReset()
    let fail = true
    context.call.mockImplementation(async (method) => {
      if (method === 'doco_marketing.api.review_queue.get_queue') {
        if (fail) {
          throw Object.assign(new Error('Sin conexión con la cola'), {
            messages: ['Sin conexión con la cola'],
          })
        }
        return []
      }
      if (method === 'doco_marketing.api.review_queue.counts')
        return { pendiente: 0, fallido: 0 }
      return undefined
    })
    const el = mount(ReviewQueue)
    await settle()
    const errorPane = el.querySelector('[data-review-error]')
    expect(errorPane).not.toBeNull()
    expect(errorPane.dataset.paneState).toBe('error')
    expect(errorPane.textContent).toContain('Sin conexión con la cola')
    expect(errorPane.textContent).not.toContain('Nothing to send')
    fail = false
    errorPane.querySelector('button').click()
    await settle()
    expect(el.querySelector('[data-review-error]')).toBeNull()
    expect(el.querySelector('[data-pane-state="empty"]').textContent).toContain(
      'Nothing to send',
    )
  })

  it('reloads queue and counts on live WhatsApp Send Review updates with no Actualizar button', async () => {
    vi.useFakeTimers()
    context.call.mockReset()
    context.call.mockImplementation(async (method) => {
      if (method === 'doco_marketing.api.review_queue.get_queue') return []
      if (method === 'doco_marketing.api.review_queue.counts')
        return { pendiente: 1, fallido: 0 }
      return undefined
    })
    const el = mount(ReviewQueue)
    await settle()
    expect(el.querySelector('[data-review-toolbar]')).toBeNull()
    expect(el.textContent).not.toContain('Actualizar')
    const beforeQueue = context.call.mock.calls.filter(
      ([m]) => m === 'doco_marketing.api.review_queue.get_queue',
    ).length
    const beforeCounts = context.call.mock.calls.filter(
      ([m]) => m === 'doco_marketing.api.review_queue.counts',
    ).length
    context.emit('list_update', {
      doctype: 'WhatsApp Send Review',
      name: 'REV-99',
      user: 'other@example.invalid',
    })
    await vi.advanceTimersByTimeAsync(LIVE_DELAY_MS + 50)
    await settle()
    expect(
      context.call.mock.calls.filter(
        ([m]) => m === 'doco_marketing.api.review_queue.get_queue',
      ).length,
    ).toBeGreaterThan(beforeQueue)
    expect(
      context.call.mock.calls.filter(
        ([m]) => m === 'doco_marketing.api.review_queue.counts',
      ).length,
    ).toBeGreaterThan(beforeCounts)
  })

  it('standalone WhatsAppQueue wraps ReviewQueue with its toolbar and no Actualizar button', async () => {
    context.call.mockReset()
    context.query = {}
    context.call.mockImplementation(async (method) => {
      if (method === 'doco_marketing.api.review_queue.get_queue') return []
      if (method === 'doco_marketing.api.review_queue.counts')
        return { pendiente: 2, fallido: 0 }
      return undefined
    })
    const el = mount(WhatsAppQueue)
    await settle()
    expect(el.querySelector('[data-review-toolbar]')).not.toBeNull()
    expect(el.querySelector('[data-review-queue]')).not.toBeNull()
    expect(el.textContent).not.toContain('Actualizar')
  })
})
