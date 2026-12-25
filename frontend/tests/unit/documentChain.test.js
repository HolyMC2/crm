import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

vi.mock('@/components/ui', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      emits: ['update:open'],
      setup(props, { slots }) {
        return () =>
          props.open
            ? h('div', { 'data-testid': 'mock-bottom-sheet' }, [
                h('h2', props.title),
                slots.default?.(),
              ])
            : null
      },
    },
  }
})

import DocumentChainStrip from '@/components/common/DocumentChainStrip.vue'
import { clearDocumentChainCache } from '@/composables/useDocumentChain'
import { resetShellForTests, shellBoot } from '@/composables/muelleShell'

function sampleChain({
  costHidden = false,
  moneyHidden = false,
  withLedger = true,
} = {}) {
  return {
    root: { doctype: 'Sales Invoice', name: 'SINV-1' },
    nodes: [
      {
        doctype: 'Quotation',
        name: 'QTN-1',
        label: 'Cotización',
        title: 'QTN-1',
        status: 'Pedido',
        status_tone: 'success',
        date: '2026-12-01',
        amount: moneyHidden ? null : 1500,
        currency: moneyHidden ? '' : 'USD',
        route: '/crm/documentos/cotizaciones/QTN-1',
        current: false,
      },
      {
        doctype: 'Sales Order',
        name: 'SO-1',
        label: 'Pedido',
        title: 'SO-1',
        status: 'Completado',
        status_tone: 'success',
        date: '2026-12-02',
        amount: moneyHidden ? null : 1500,
        currency: moneyHidden ? '' : 'USD',
        route: '/crm/documentos/pedidos/SO-1',
        current: false,
      },
      {
        doctype: 'Sales Invoice',
        name: 'SINV-1',
        label: 'Factura',
        title: 'SINV-1',
        status: 'Pago parcial',
        status_tone: 'warning',
        date: '2026-12-03',
        amount: moneyHidden ? null : 1500,
        outstanding: moneyHidden ? null : 500,
        currency: moneyHidden ? '' : 'USD',
        route: '/crm/documentos/facturas/SINV-1',
        current: true,
      },
      {
        doctype: 'Payment Entry',
        name: 'PE-1',
        label: 'Cobro',
        title: 'PE-1',
        status: 'Confirmado',
        status_tone: 'success',
        date: '2026-12-04',
        amount: moneyHidden ? null : 1000,
        currency: moneyHidden ? '' : 'USD',
        route: '/crm/documentos/cobros/PE-1',
        current: false,
      },
    ],
    edges: [
      {
        from_doctype: 'Quotation',
        from_name: 'QTN-1',
        to_doctype: 'Sales Order',
        to_name: 'SO-1',
        relation: 'order',
      },
      {
        from_doctype: 'Sales Order',
        from_name: 'SO-1',
        to_doctype: 'Sales Invoice',
        to_name: 'SINV-1',
        relation: 'invoice',
      },
      {
        from_doctype: 'Sales Invoice',
        from_name: 'SINV-1',
        to_doctype: 'Payment Entry',
        to_name: 'PE-1',
        relation: 'payment',
      },
    ],
    ledger:
      withLedger && !costHidden && !moneyHidden
        ? {
            gl_count: 4,
            gl_debit: 2500,
            gl_credit: 2500,
            sle_count: 2,
            sle_qty_change: -3,
            sle_value_change: -900,
            currency: 'USD',
            gl_route: '/app/query-report/General%20Ledger?voucher_no=SINV-1',
            auxiliar_route: '/crm/bancos/auxiliar',
            sle_route: '/app/query-report/Stock%20Ledger?voucher_no=SINV-1',
            movimientos_route: '/crm/inventario/movimientos',
            vouchers: [{ doctype: 'Sales Invoice', name: 'SINV-1' }],
          }
        : null,
    meta: {
      total_nodes: 4,
      has_accounting: Boolean(withLedger && !costHidden && !moneyHidden),
      cost_hidden: costHidden,
      money_hidden: moneyHidden,
    },
  }
}

async function mountStrip(
  props,
  { initialPath = '/documentos/facturas/SINV-1' } = {},
) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/:pathMatch(.*)*', component: { render: () => h('div') } },
    ],
  })
  await router.push(initialPath)
  await router.isReady()

  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp(DocumentChainStrip, props)
  app.use(router)
  app.config.globalProperties.__ = window.__
  app.mount(host)
  return { app, host, router }
}

describe('DocumentChainStrip', () => {
  let mounted = []

  beforeEach(() => {
    clearDocumentChainCache()
    resetShellForTests()
    window.sysdefaults = { currency: 'USD' }
    window.country_code = 'US'
    window.__ = (msg, replace) =>
      String(msg).replace(/\{(\d+)\}/g, (_m, i) =>
        replace?.[i] !== undefined ? String(replace[i]) : `{${i}}`,
      )
  })

  afterEach(() => {
    for (const { app, host } of mounted) {
      app.unmount()
      host.remove()
    }
    mounted = []
    clearDocumentChainCache()
    resetShellForTests()
  })

  it('Empezar (starter) tucks the chain into a calm 1-line summary row until tapped', async () => {
    const fetcher = vi.fn().mockResolvedValue(sampleChain())
    const view = await mountStrip({
      doctype: 'Sales Invoice',
      name: 'SINV-1',
      tier: 'starter',
      fetcher,
    })
    mounted.push(view)

    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="chain-starter-toggle"]'),
      ).toBeTruthy()
    })

    const toggle = view.host.querySelector(
      '[data-testid="chain-starter-toggle"]',
    )
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.textContent).toContain('Chain: 4 documents')
    expect(
      view.host.querySelector('[data-testid="chain-starter-body"]'),
    ).toBeNull()

    toggle.click()
    await nextTick()

    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(
      view.host.querySelector('[data-testid="chain-starter-body"]'),
    ).toBeTruthy()
    expect(
      view.host.querySelector('[data-testid="chain-node-Quotation-QTN-1"]'),
    ).toBeTruthy()
    // Non-accountant tier never shows ledger pill.
    expect(
      view.host.querySelector('[data-testid="chain-ledger-pill"]'),
    ).toBeNull()
  })

  it('En marcha (growing) shows inline tonal pills, highlights current, and navigates on 1 tap', async () => {
    const fetcher = vi.fn().mockResolvedValue(sampleChain())
    const view = await mountStrip({
      doctype: 'Sales Invoice',
      name: 'SINV-1',
      tier: 'growing',
      fetcher,
    })
    mounted.push(view)

    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="chain-track"]'),
      ).toBeTruthy()
    })

    const currentBtn = view.host.querySelector(
      '[data-testid="chain-node-Sales Invoice-SINV-1"]',
    )
    expect(currentBtn.getAttribute('aria-current')).toBe('page')
    expect(currentBtn.disabled).toBe(true)
    expect(currentBtn.className).toContain('min-h-11')

    const orderBtn = view.host.querySelector(
      '[data-testid="chain-node-Sales Order-SO-1"]',
    )
    expect(orderBtn.disabled).toBe(false)
    expect(orderBtn.getAttribute('data-tone')).toBe('success')

    const pushSpy = vi.spyOn(view.router, 'push')
    orderBtn.click()
    await nextTick()
    expect(pushSpy).toHaveBeenCalledWith('/documentos/pedidos/SO-1')
    expect(
      view.host.querySelector('[data-testid="chain-ledger-pill"]'),
    ).toBeNull()
  })

  it('Modo Contador (controller) adds the accounting pill and opens the lazy ledger drawer', async () => {
    shellBoot.value = { operation_tier: 'controller', accountant_lens: true }
    const fetcher = vi.fn().mockResolvedValue(sampleChain({ withLedger: true }))
    const view = await mountStrip({
      doctype: 'Sales Invoice',
      name: 'SINV-1',
      fetcher,
    })
    mounted.push(view)

    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="chain-ledger-pill"]'),
      ).toBeTruthy()
    })

    const pill = view.host.querySelector('[data-testid="chain-ledger-pill"]')
    expect(pill.textContent).toContain('6')
    expect(
      view.host.querySelector('[data-testid="chain-ledger-sheet"]'),
    ).toBeNull()

    pill.click()
    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="chain-ledger-sheet"]'),
      ).toBeTruthy()
    })

    expect(
      view.host.querySelector('[data-testid="chain-ledger-gl"]').textContent,
    ).toContain('4')
    expect(
      view.host.querySelector('[data-testid="chain-ledger-sle"]').textContent,
    ).toContain('2')
    expect(
      view.host
        .querySelector('[data-testid="chain-open-gl-desk"]')
        .getAttribute('href'),
    ).toContain('General%20Ledger')
  })

  it('strictly hides accounting pill and amounts when cost_hidden or money_hidden applies', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        sampleChain({ costHidden: true, moneyHidden: true, withLedger: true }),
      )
    const view = await mountStrip({
      doctype: 'Sales Invoice',
      name: 'SINV-1',
      tier: 'controller',
      accountant: true,
      fetcher,
    })
    mounted.push(view)

    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="chain-track"]'),
      ).toBeTruthy()
    })

    expect(
      view.host.querySelector('[data-testid="chain-ledger-pill"]'),
    ).toBeNull()
    expect(view.host.textContent).not.toContain('1,500')
  })

  it('caches repeated opens in memory and hides gracefully on empty/single-node chains', async () => {
    const single = {
      root: { doctype: 'Sales Invoice', name: 'SINV-SOLO' },
      nodes: [
        {
          doctype: 'Sales Invoice',
          name: 'SINV-SOLO',
          label: 'Factura',
          title: 'SINV-SOLO',
          status: 'Pagado',
          status_tone: 'success',
          route: '/crm/documentos/facturas/SINV-SOLO',
          current: true,
        },
      ],
      edges: [],
      ledger: null,
      meta: { total_nodes: 1, has_accounting: false },
    }
    const fetcher = vi.fn().mockResolvedValue(single)
    const first = await mountStrip({
      doctype: 'Sales Invoice',
      name: 'SINV-SOLO',
      tier: 'growing',
      fetcher,
    })
    mounted.push(first)

    await vi.waitFor(() => {
      expect(fetcher).toHaveBeenCalledTimes(1)
      expect(
        first.host.querySelector('[data-testid="document-chain-strip"]'),
      ).toBeNull()
    })

    // Second mount for the same record hits the short TTL cache -> still 1 call.
    const second = await mountStrip({
      doctype: 'Sales Invoice',
      name: 'SINV-SOLO',
      tier: 'growing',
      fetcher,
    })
    mounted.push(second)
    await nextTick()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('shows a calm retry alert on failure and recovers on tap', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(sampleChain())
    const view = await mountStrip({
      doctype: 'Sales Invoice',
      name: 'SINV-ERR',
      tier: 'growing',
      fetcher,
    })
    mounted.push(view)

    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="chain-error"]'),
      ).toBeTruthy()
    })

    view.host.querySelector('[data-testid="chain-retry"]').click()
    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="chain-track"]'),
      ).toBeTruthy()
    })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})
