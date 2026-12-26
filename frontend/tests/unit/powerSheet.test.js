// PowerSheet on a phone: its buttons stay at the foot, so what a press answers at
// the end of a long form is brought into sight (a payment that was refused).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import PowerSheet from '@/components/power/PowerSheet.vue'
import { _resetSheetHistory } from '@/components/ui/sheetHistory'
import { scrollWithin } from '@/utils/scrollWithin'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['Dialog']),
)

vi.mock('@/composables/breakpoint', async () => ({
  isMobile: (await import('vue')).ref(true),
}))
vi.mock('@/utils/scrollWithin', () => ({ scrollWithin: vi.fn() }))

const s = reactive({ open: false, loaded: false, problem: '', note: '' })
let app

async function flush() {
  for (let i = 0; i < 8; i++) await nextTick()
  await vi.waitFor(() => {})
}
beforeEach(async () => {
  Object.assign(s, { open: false, loaded: true, problem: '', note: '' })
  scrollWithin.mockClear()
  const root = document.createElement('div')
  document.body.append(root)
  app = createApp({
    render: () =>
      h(
        PowerSheet,
        { modelValue: s.open, title: 'Registrar pago', kind: 'payment' },
        {
          default: () => [
            h('input', { id: 'monto' }),
            s.loaded ? h('p', { role: 'status', id: 'resumen' }, 'Debe') : null,
            s.note ? h('p', { role: 'status', id: 'nota' }, s.note) : null,
            s.problem
              ? h('div', [h('p', { role: 'alert', id: 'no' }, s.problem)])
              : null,
          ],
          actions: () => h('button', { id: 'pagar' }, 'Registrar'),
        },
      ),
  })
  app.use(
    createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: { render: () => null } }],
    }),
  )
  app.mount(root)
  s.open = true
  await flush()
})
afterEach(() => {
  app.unmount()
  document.body.innerHTML = ''
  _resetSheetHistory()
})
const get = (id) => document.getElementById(id)
const shown = () => scrollWithin.mock.calls.map(([el]) => el.id)

describe('PowerSheet on a phone', () => {
  it('brings into sight why a press was refused, each time, and what it answered', async () => {
    get('pagar').click()
    s.problem = 'El banco no contesta.'
    await flush()
    expect(shown()).toEqual(['no'])
    expect(scrollWithin.mock.calls[0][1].block).toBe('nearest')
    s.problem = 'La factura ya se pagó.'
    await flush()
    expect(shown()).toEqual(['no', 'no'])
    s.note = 'Solicitud copiada.'
    await flush()
    expect(shown().at(-1)).toBe('nota')
  })

  it('stays still for what nobody pressed for: the form that loads, a figure while typing', async () => {
    s.loaded = false
    await flush()
    s.loaded = true
    await flush()
    get('pagar').click()
    get('monto').dispatchEvent(new Event('input', { bubbles: true }))
    s.note = 'Es más de lo que debe.'
    await flush()
    expect(shown()).toEqual([])
  })
})
