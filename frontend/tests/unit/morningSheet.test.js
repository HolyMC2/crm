import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import MorningSheet from '@/components/hoy/MorningSheet.vue'
import HandoverSheet from '@/components/hoy/HandoverSheet.vue'
import { currentScope } from '@/composables/muelleShell'
import { loadHoyHandover } from '@/composables/useHoy'
import {
  HOY_CACHE_PREFIX,
  readCachedSummary,
  writeCachedSummary,
} from '@/utils/hoyCache'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      morningSheet: () => ({ call: (...args) => state.call(...args) }),
      handoverSheet: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state2.call(...args),
          toast: {
            success: (...args) => state2.toast(...args),
            error: vi.fn(),
          },
          Button: {
            props: ['label', 'loading', 'variant'],
            emits: ['click'],
            setup:
              (p, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  { ...attrs, onClick: () => emit('click') },
                  p.label,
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
      morningSheet: async () => {
        const { h } = await import('vue')
        return {
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h(
                      'div',
                      { 'data-sheet': p.title, 'data-sub': p.subtitle },
                      [slots.default?.()],
                    )
                  : null,
          },
          Segmented: {
            props: ['modelValue', 'options', 'label'],
            emits: ['update:modelValue'],
            setup:
              (p, { emit, attrs }) =>
              () =>
                h(
                  'div',
                  attrs,
                  p.options.map((o) =>
                    h(
                      'button',
                      {
                        'data-segment': o.value,
                        'aria-pressed': String(p.modelValue === o.value),
                        onClick: () => emit('update:modelValue', o.value),
                      },
                      o.label,
                    ),
                  ),
                ),
          },
        }
      },
      handoverSheet: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h(
                      'div',
                      { 'data-sheet': p.title, 'data-sub': p.subtitle },
                      [
                        h('div', { 'data-body': '' }, slots.default?.()),
                        slots.actions
                          ? h('footer', { 'data-actions': '' }, slots.actions())
                          : null,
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

const state2 = vi.hoisted(() => ({ call: vi.fn(), toast: vi.fn() }))

// Where the handover sheet scrolls its body (jsdom lays nothing out).
const scrolls = vi.hoisted(() => vi.fn())
vi.mock('@/utils/scrollWithin', () => ({
  scrollWithin: (...args) => scrolls(...args),
}))

// «Resumen de ayer» (crm.api.morning): yesterday's rows with their buttons,
// and the owner's choice of whether it arrives each morning and at what hour.
describe('morningSheet', () => {
  beforeAll(() => useStubs('morningSheet'))

  const SUMMARY = {
    day: '2026-11-20',
    day_label: 'viernes 20 de noviembre',
    rows: [
      {
        key: 'ventas',
        title: 'Ventas de ayer',
        value: '$12,400',
        detail: '14 tickets',
        to: '/resultados?periodo=ayer',
        attention: false,
      },
      {
        key: 'seguimientos',
        title: 'Seguimientos sin hacer',
        value: '26',
        detail: 'Jenni 14, Tere 9',
        to: '/deals?follow_up=overdue',
        attention: true,
      },
      {
        key: 'taller.vencidos',
        title: 'Pendientes vencidos del taller',
        value: '3',
        detail: '',
        href: '/taller/orders?group=waiting&overdue=1',
        attention: true,
      },
    ],
    settings: {
      morning: true,
      morning_hour: 8,
      hours: [7, 8, 9],
      can_change: true,
    },
  }

  let app

  let host

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  // Opens the sheet with the server's answer `summary` (null: no read answered);
  // `settle` false returns at the first render.
  async function mount(summary = SUMMARY, { settle = true, ...props } = {}) {
    if (summary)
      state.call.mockResolvedValueOnce(JSON.parse(JSON.stringify(summary)))
    host = document.createElement('div')
    document.body.appendChild(host)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:all(.*)', component: { render: () => null } }],
    })
    app = createApp({
      render: () => h(MorningSheet, { open: true, timeZone: 'UTC', ...props }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(host)
    if (settle) await flush()
  }

  const $ = (sel) => host.querySelector(sel)
  // The shop's yesterday (the sheet is told the shop is on UTC).
  const yesterday = () =>
    new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10)
  const keepCopy = (answer, age = 0) =>
    localStorage.setItem(
      `${HOY_CACHE_PREFIX}resumen:v1:${currentScope()}`,
      JSON.stringify({ at: Date.now() - age, answer }),
    )

  afterEach(() => {
    app?.unmount()
    host?.parentNode?.removeChild(host)
    state.call.mockReset()
    localStorage.clear()
  })

  describe('Resumen de ayer', () => {
    it('lists yesterday with a button per row', async () => {
      await mount()
      expect(state.call).toHaveBeenCalledWith('crm.api.morning.summary')
      expect($('[data-sheet]').getAttribute('data-sub')).toBe(
        'viernes 20 de noviembre',
      )
      const sales = $('[data-morning="ventas"] a')
      expect(sales.textContent).toContain('$12,400')
      expect(sales.getAttribute('href')).toContain('/resultados?periodo=ayer')
      expect(sales.getAttribute('href')).toContain('return_to=')
      expect($('[data-morning="taller.vencidos"] a').getAttribute('href')).toBe(
        '/taller/orders?group=waiting&overdue=1',
      )
    })

    it('says so when nothing from yesterday needs you', async () => {
      await mount({ ...SUMMARY, rows: [] })
      expect($('[data-morning-clear]')).toBeTruthy()
    })

    it('lets the owner choose the hour and turn it off', async () => {
      await mount()
      state.call.mockResolvedValueOnce({
        settings: { ...SUMMARY.settings, morning_hour: 7 },
      })
      $('[data-morning-hour] [data-segment="7"]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.morning.save_settings',
        { changes: { morning_hour: 7 } },
      )
      state.call.mockResolvedValueOnce({
        settings: { ...SUMMARY.settings, morning: false },
      })
      $('[data-morning-switch] [role="switch"], [data-morning-switch]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.morning.save_settings',
        { changes: { morning: false } },
      )
      expect($('[data-morning-hour]')).toBeNull()
    })

    it('opens filled from the device’s copy, then reads behind it', async () => {
      writeCachedSummary(currentScope(), { ...SUMMARY, day: yesterday() })
      await mount({ ...SUMMARY, day: yesterday() }, { settle: false })
      expect($('[data-morning="ventas"]').textContent).toContain('$12,400')
      expect($('[role="status"]')).toBeNull()
      await flush()
      expect(state.call).toHaveBeenCalledWith('crm.api.morning.summary')
      expect($('[role="alert"]')).toBeNull()
    })

    it('a count the worker changed since moves in place when the read behind the copy answers', async () => {
      writeCachedSummary(currentScope(), { ...SUMMARY, day: yesterday() })
      const rows = SUMMARY.rows.map((row) =>
        row.key === 'seguimientos' ? { ...row, value: '4' } : row,
      )
      await mount({ ...SUMMARY, day: yesterday(), rows }, { settle: false })
      const followUps = () =>
        $('[data-morning="seguimientos"] .tabular-nums').textContent
      expect(followUps()).toBe('26')
      await flush()
      expect(followUps()).toBe('4')
      // The device's copy is the new answer for the next open.
      expect(
        readCachedSummary(currentScope(), 'UTC').answer.rows.find(
          (row) => row.key === 'seguimientos',
        ).value,
      ).toBe('4')
    })

    it('a failed read behind the copy keeps it and says so', async () => {
      keepCopy({ ...SUMMARY, day: yesterday() })
      state.call.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      await mount(null, { settle: false })
      expect($('[data-morning="ventas"]')).toBeTruthy()
      await flush()
      expect(state.call).toHaveBeenCalledWith('crm.api.morning.summary')
      expect($('[data-morning="ventas"]').textContent).toContain('$12,400')
      expect($('[role="alert"]').textContent).toBe(
        'The summary could not refresh. Try again.',
      )
    })

    it('a copy of another day waits for the read', async () => {
      keepCopy({ ...SUMMARY, day: '2020-01-01' })
      await mount({ ...SUMMARY, day: yesterday() }, { settle: false })
      expect($('[role="status"]')).toBeTruthy()
      expect($('[data-morning="ventas"]')).toBeNull()
      await flush()
      expect($('[data-morning="ventas"]')).toBeTruthy()
      // The answer is the device's copy for the rest of the day.
      expect(readCachedSummary(currentScope(), 'UTC').answer.rows).toHaveLength(
        3,
      )
    })

    it('a saved setting stays in the device’s copy', async () => {
      await mount({ ...SUMMARY, day: yesterday() })
      state.call.mockResolvedValueOnce({
        settings: { ...SUMMARY.settings, morning_hour: 7 },
      })
      $('[data-morning-hour] [data-segment="7"]').click()
      await flush()
      expect(
        readCachedSummary(currentScope(), 'UTC').answer.settings.morning_hour,
      ).toBe(7)
    })

    it('has no setting for someone who may not change it', async () => {
      await mount({
        ...SUMMARY,
        settings: { ...SUMMARY.settings, can_change: false },
      })
      expect($('[data-morning-switch]')).toBeNull()
    })
  })
})

// «Entregar turno» (crm.api.handover): the open work Hoy built, a note, one
// tap to hand over, and the owner's switch to stop asking for it.
describe('handoverSheet', () => {
  beforeAll(() => useStubs('handoverSheet'))

  const PREPARE = {
    enabled: true,
    can_change: true,
    sections: [
      {
        key: 'taller_prometidos',
        title: 'Prometidos para hoy y sin terminar',
        count: 3,
        rows: [
          {
            title: 'iPhone 12 · Rosa Pérez',
            detail: 'Prometido hoy 17:00 · RO-00706',
            href: '/taller/orders/RO-00706',
          },
        ],
      },
    ],
    last: { name: 'n1', by_name: 'Tere', when: 'ayer a las 21:05' },
  }

  let app, root, events, props
  let scopes = 0

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  // Opens the sheet with the server's answer `prepare` (null: no read answered).
  async function mount(prepare = PREPARE, extra = {}, { settle = true } = {}) {
    if (prepare) state2.call.mockResolvedValueOnce(prepare)
    root = document.createElement('div')
    document.body.appendChild(root)
    events = { give: vi.fn(), close: vi.fn(), changed: vi.fn() }
    props = reactive({ open: true, ...extra })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:all(.*)', component: { render: () => null } }],
    })
    app = createApp({
      render: () =>
        h(HandoverSheet, {
          ...props,
          onGive: events.give,
          onClose: events.close,
          onChanged: events.changed,
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(root)
    if (settle) await flush()
  }

  const $ = (sel) => root.querySelector(sel)

  // Each case is another person on the device: Hoy's kept read is per scope.
  beforeEach(() => (window.shell_scope = `caso-${++scopes}`))
  afterEach(() => {
    app?.unmount()
    root?.remove()
    state2.call.mockReset()
    state2.toast.mockReset()
    scrolls.mockReset()
    delete window.shell_scope
  })

  describe('Entregar turno', () => {
    it('shows what stays open, with the rest counted, and the last handover', async () => {
      await mount()
      expect(state2.call).toHaveBeenCalledWith('crm.api.handover.prepare')
      const section = $('[data-handover-section="taller_prometidos"]')
      expect(section.textContent).toContain('iPhone 12 · Rosa Pérez')
      expect(section.textContent).toContain('And 2 more')
      expect(section.querySelector('a').getAttribute('href')).toBe(
        '/taller/orders/RO-00706',
      )
      expect($('[data-handover-last]').textContent).toContain('Tere')
    })

    it('keeps «Entregar turno» at the thumb, under no lede, and the note is a kit field', async () => {
      await mount()
      expect($('[data-sheet]').getAttribute('data-sub')).toBeNull()
      expect($('[data-actions] [data-handover-give]')).toBeTruthy()
      expect($('[data-body] [data-handover-give]')).toBeNull()
      const note = $('[data-kit-field] textarea[data-handover-note]')
      expect(note.placeholder).toBe('')
      expect($('[data-kit-field]').textContent).toContain(
        'Note for the next shift',
      )
      // The owner's switch keeps its label and no hint line.
      expect($('label[for="entrega-switch"]').textContent.trim()).toBe(
        'Ask for the shift handover',
      )
    })

    it('gives the note to Hoy at the tap and writes nothing itself', async () => {
      await mount()
      const note = $('[data-handover-note]')
      note.value = '  El proveedor viene a las 11 '
      note.dispatchEvent(new Event('input'))
      await nextTick()
      $('[data-handover-give]').click()
      await flush()
      expect(events.give).toHaveBeenCalledWith('El proveedor viene a las 11')
      expect($('[data-handover-note]').value).toBe('')
      expect(
        state2.call.mock.calls.filter(([m]) => m.endsWith('.hand_over')),
      ).toEqual([])
    })

    it('a refused handover opens again as typed, the reason beside the pinned button', async () => {
      await mount(PREPARE, { open: false })
      props.refused = {
        note: 'Falta cobrar RO-00706',
        problem: 'Close the register before handing over.',
      }
      props.open = true
      await flush()
      const problem = $('[data-actions] [data-handover-problem]')
      expect(problem.getAttribute('role')).toBe('alert')
      expect(problem.textContent).toContain(
        'Close the register before handing over.',
      )
      expect($('[data-body] [data-handover-problem]')).toBeNull()
      expect($('[data-handover-note]').value).toBe('Falta cobrar RO-00706')
      $('[data-handover-give]').click()
      await nextTick()
      expect(events.give).toHaveBeenCalledWith('Falta cobrar RO-00706')
      expect($('[data-handover-problem]')).toBeNull()
    })

    it('a refusal that lands while the sheet is open again shows beside the button and keeps what is typed', async () => {
      await mount(PREPARE, { giving: true })
      const note = $('[data-handover-note]')
      note.value = 'Otra nota'
      note.dispatchEvent(new Event('input'))
      props.refused = {
        note: 'Falta cobrar RO-00706',
        problem: 'Close the register before handing over.',
      }
      props.giving = false
      await flush()
      expect($('[data-actions] [data-handover-problem]').textContent).toContain(
        'Close the register before handing over.',
      )
      expect($('[data-handover-note]').value).toBe('Otra nota')
    })

    it('a refusal keeps the typed note in view, unfocused, and reads what is open again', async () => {
      // Hoy's read of a moment ago would open the sheet with no read of its own.
      state2.call.mockResolvedValueOnce(PREPARE)
      await loadHoyHandover(currentScope())
      state2.call.mockReset()
      await mount(PREPARE, { open: false })
      props.refused = {
        note: 'Falta cobrar RO-00706',
        problem: 'Close the register before handing over.',
      }
      props.open = true
      await flush()
      expect(state2.call).toHaveBeenCalledWith('crm.api.handover.prepare')
      const note = $('[data-handover-note]')
      expect(scrolls).toHaveBeenCalledWith(
        note.closest('[data-kit-field]'),
        expect.objectContaining({ block: 'nearest' }),
      )
      // The phone keyboard stays down.
      expect(document.activeElement).not.toBe(note)
    })

    it('a refusal from a handover switched off since shows its off line, not the button', async () => {
      state2.call.mockResolvedValueOnce(PREPARE)
      await loadHoyHandover(currentScope())
      state2.call.mockReset()
      await mount({ ...PREPARE, enabled: false, sections: [] }, { open: false })
      props.refused = {
        note: 'Falta cobrar RO-00706',
        problem: 'The shift handover is off in this shop.',
      }
      props.open = true
      await flush()
      expect($('[data-handover-off]').textContent).toContain(
        'The shift handover is off in this shop.',
      )
      // Said once, by the off line, with the owner's switch under it.
      expect($('[data-handover-problem]')).toBeNull()
      expect($('[data-handover-give]')).toBeNull()
      expect($('[data-handover-switch]')).toBeTruthy()
    })

    it('a handover on its way takes no second one', async () => {
      await mount(PREPARE, { giving: true })
      $('[data-handover-give]').click()
      await nextTick()
      expect(events.give).not.toHaveBeenCalled()
    })

    it('opens filled from what Hoy read at idle, with no read of its own', async () => {
      state2.call.mockResolvedValueOnce(PREPARE)
      await loadHoyHandover(currentScope())
      state2.call.mockReset()
      await mount(null, {}, { settle: false })
      expect(
        $('[data-handover-section="taller_prometidos"]').textContent,
      ).toContain('iPhone 12')
      await flush()
      expect(state2.call).not.toHaveBeenCalled()
    })

    it('an older read paints at once and is read again behind it', async () => {
      state2.call.mockResolvedValueOnce(PREPARE)
      const then = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 60_000)
      await loadHoyHandover(currentScope())
      then.mockRestore()
      state2.call.mockReset()
      await mount({ ...PREPARE, sections: [] }, {}, { settle: false })
      expect($('[data-handover-section="taller_prometidos"]')).toBeTruthy()
      await flush()
      expect(state2.call).toHaveBeenCalledWith('crm.api.handover.prepare')
      expect($('[data-handover-clear]')).toBeTruthy()
    })

    it('the last handover is the one Hoy knows, the one just given included', async () => {
      await mount(PREPARE, {
        last: { name: 'n2', by_name: 'Ana', when: 'today at 21:05' },
      })
      expect($('[data-handover-last]').textContent).toBe(
        'Last handover: Ana, today at 21:05',
      )
    })

    it('says so when nothing stays open', async () => {
      await mount({ ...PREPARE, sections: [] })
      expect($('[data-handover-clear]')).toBeTruthy()
      expect($('[data-handover-give]')).toBeTruthy()
    })

    it('lets the owner stop asking for it', async () => {
      await mount()
      state2.call.mockResolvedValueOnce({ settings: { handover: false } })
      state2.call.mockResolvedValueOnce({
        ...PREPARE,
        enabled: false,
        sections: [],
      })
      $(
        '[data-handover-switch] [role="switch"], [data-handover-switch]',
      ).click()
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'crm.api.handover.save_settings',
        {
          changes: { handover: false },
        },
      )
      expect($('[data-handover-off]')).toBeTruthy()
      // Off, there is nothing to hand over: no button at the thumb.
      expect($('[data-handover-give]')).toBeNull()
      expect(events.changed).toHaveBeenCalled()
    })

    it('has no switch for someone who may not change it', async () => {
      await mount({ ...PREPARE, can_change: false })
      expect($('[data-handover-switch]')).toBeNull()
    })
  })
})
