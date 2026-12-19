import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import MorningSheet from '@/components/hoy/MorningSheet.vue'
import HandoverSheet from '@/components/hoy/HandoverSheet.vue'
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

  async function mount(summary = SUMMARY) {
    state.call.mockResolvedValueOnce(JSON.parse(JSON.stringify(summary)))
    host = document.createElement('div')
    document.body.appendChild(host)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:all(.*)', component: { render: () => null } }],
    })
    app = createApp({ render: () => h(MorningSheet, { open: true }) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(host)
    await flush()
  }

  const $ = (sel) => host.querySelector(sel)

  afterEach(() => {
    app?.unmount()
    host?.parentNode?.removeChild(host)
    state.call.mockReset()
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

  let app, root, events

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(prepare = PREPARE) {
    state2.call.mockResolvedValueOnce(prepare)
    root = document.createElement('div')
    document.body.appendChild(root)
    events = { done: vi.fn(), close: vi.fn(), changed: vi.fn() }
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:all(.*)', component: { render: () => null } }],
    })
    app = createApp({
      render: () =>
        h(HandoverSheet, {
          open: true,
          onDone: events.done,
          onClose: events.close,
          onChanged: events.changed,
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(root)
    await flush()
  }

  const $ = (sel) => root.querySelector(sel)

  afterEach(() => {
    app?.unmount()
    root?.remove()
    state2.call.mockReset()
    state2.toast.mockReset()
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

    it('hands over with the note in one tap', async () => {
      await mount()
      const note = $('[data-handover-note]')
      note.value = 'El proveedor viene a las 11'
      note.dispatchEvent(new Event('input'))
      state2.call.mockResolvedValueOnce({ message: 'Turno entregado.' })
      $('[data-handover-give]').click()
      await flush()
      expect(state2.call).toHaveBeenLastCalledWith(
        'crm.api.handover.hand_over',
        {
          note: 'El proveedor viene a las 11',
        },
      )
      expect(state2.toast).toHaveBeenCalledWith('Turno entregado.')
      expect(events.done).toHaveBeenCalled()
      expect(events.close).toHaveBeenCalled()
    })

    it('shows a refusal beside the pinned button and keeps the note for another tap', async () => {
      await mount()
      const note = $('[data-handover-note]')
      note.value = 'Falta cobrar RO-00706'
      note.dispatchEvent(new Event('input'))
      state2.call.mockRejectedValueOnce({
        messages: ['Close the register before handing over.'],
      })
      $('[data-handover-give]').click()
      await flush()
      const problem = $('[data-actions] [data-handover-problem]')
      expect(problem.getAttribute('role')).toBe('alert')
      expect(problem.textContent).toContain(
        'Close the register before handing over.',
      )
      expect($('[data-body] [data-handover-problem]')).toBeNull()
      expect($('[data-handover-note]').value).toBe('Falta cobrar RO-00706')
      expect(events.close).not.toHaveBeenCalled()
      state2.call.mockResolvedValueOnce({ message: 'Turno entregado.' })
      $('[data-handover-give]').click()
      await flush()
      expect($('[data-handover-problem]')).toBeNull()
      expect(events.close).toHaveBeenCalled()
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
