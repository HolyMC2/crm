import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
}))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const box = {
    setup:
      (_p, { slots, attrs }) =>
      () =>
        h('div', attrs, [slots.default?.(), slots.actions?.()]),
  }
  const empty = { setup: () => () => null }
  return {
    BottomSheet: box,
    KpiGrid: box,
    Button: empty,
    EmptyState: empty,
    FilterChips: empty,
    KpiTile: empty,
    Segmented: empty,
    StatusChip: empty,
  }
})

import InventarioAccionesPanel from '@/components/inventario/InventarioAccionesPanel.vue'

const flush = async () => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

describe('InventarioAccionesPanel clearance', () => {
  let root
  let app

  beforeEach(() => {
    state.call.mockReset()
    window.sysdefaults = { currency: 'USD' }
    window.country_code = 'US'
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  async function preview(suggestion, item = {}) {
    state.call.mockResolvedValue(suggestion)
    app = createApp({
      render: () =>
        h(InventarioAccionesPanel, {
          open: true,
          actionMode: 'liquidar',
          item: { item_code: 'FUNDA', warehouse: 'Principal', ...item },
        }),
    })
    app.mount(root)
    await flush()
    return root.querySelector('[data-markdown-preview]')
  }

  it('shows cost and margin to who gets them', async () => {
    const box = await preview({
      current_price: 100,
      suggested_price: 80,
      valuation_rate: 50,
      margin_amount: 30,
      margin_pct: 37.5,
      below_cost: false,
    })
    expect(box.textContent).toContain('$50.00')
    expect(box.textContent).toContain('$30.00')
    expect(box.querySelector('[data-markdown-margin]').className).toContain(
      'text-ink-green-8',
    )
  })

  it('shows a dash, never zero or green, for what the server keeps from this person', async () => {
    const box = await preview({ current_price: 100, suggested_price: 80 })
    const margin = box.querySelector('[data-markdown-margin]')
    expect(margin.textContent.trim()).toBe('—')
    expect(margin.className).not.toContain('green')
    expect(box.textContent).toContain('$80.00')
    expect(root.textContent).not.toContain('$0.00')
  })
})
