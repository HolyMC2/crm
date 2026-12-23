// Gastos › «Pagar» several bills (components/gastos/BulkPaySheet.vue): bills of
// one supplier take any amount, oldest first or by hand; the rows on screen are
// what is paid, or what goes into the one payment left in draft.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

const state = vi.hoisted(() => ({ api: vi.fn(), send: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  Button: (await import('@/components/ui/Button.vue')).default,
  FormControl: { render: () => null },
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('vue-router', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    useRouter: () => ({ push: vi.fn() }),
    RouterLink: {
      props: ['to'],
      setup:
        (props, { slots, attrs }) =>
        () =>
          h('a', { ...attrs, href: props.to?.path }, slots.default?.()),
    },
  }
})
vi.mock('@/components/power/PowerSheet.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['modelValue', 'title'],
      setup:
        (p, { slots }) =>
        () =>
          p.modelValue
            ? h('div', { role: 'dialog' }, [
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})
// Every read and write of Gastos goes through comprasApi.
vi.mock('@/composables/useCompras', async (importOriginal) => ({
  ...(await importOriginal()),
  comprasApi: (method, args) => state.api(method.split('.').at(-1), args),
}))
vi.mock('@/composables/useGastos', async (importOriginal) => ({
  ...(await importOriginal()),
  sendPayment: (...args) => state.send(...args),
}))

import BulkPaySheet from '@/components/gastos/BulkPaySheet.vue'
import { forgetPayOptions } from '@/composables/useGastos'
import { toast } from 'frappe-ui'

const bill = (name, due_date, outstanding_amount, extra = {}) => ({
  name,
  bill_no: `F-${name}`,
  party: 'Distribuidora',
  supplier: 'SUP-1',
  company: 'Tienda',
  currency: 'MXN',
  owed_currency: 'MXN',
  docstatus: 1,
  due_date,
  overdue: due_date < '2026-12-22',
  outstanding_amount,
  ...extra,
})
// the list's order is not the due order: the sheet sorts them
const NEW = bill('NEW', '2026-12-28', 300.5)
const OLD = bill('OLD', '2026-12-01', 1000)
const OPTIONS = {
  today: '2026-12-22',
  currency: 'MXN',
  company_currency: 'MXN',
  can_pay: true,
  can_draft: true,
  drafts: [],
  accounts: [
    {
      account: 'Banco',
      label: 'Banco',
      type: 'Bank',
      currency: 'MXN',
      is_default: true,
    },
  ],
  modes: {},
}

describe('pay several bills of one supplier', () => {
  let app, root, events, bound
  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }
  const drafts = () =>
    state.api.mock.calls
      .filter(([m]) => m === 'draft_payment')
      .map(([, a]) => a)
  async function open(rows = [NEW, OLD], options = {}, draft = null) {
    forgetPayOptions()
    state.api.mockImplementation(async (method) => {
      if (method === 'pay_options') return { ...OPTIONS, ...options }
      if (method === 'draft_payment')
        return draft
          ? draft()
          : {
              payment_entry: 'PE-1',
              draft: true,
              amount: 1100,
              currency: 'MXN',
              can_cancel: true,
            }
      return {}
    })
    root = document.createElement('div')
    document.body.appendChild(root)
    events = []
    bound = reactive({ modelValue: false, rows })
    app = createApp({
      render: () =>
        h(BulkPaySheet, {
          ...bound,
          'onUpdate:modelValue': (v) => (bound.modelValue = v),
          onDone: (r) => events.push(r),
        }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    bound.modelValue = true
    await flush()
  }
  const $ = (sel) => root.querySelector(sel)
  const write = async (field, value) => {
    field.value = value
    field.dispatchEvent(new Event('input'))
    await flush()
  }
  const reference = () =>
    [...root.querySelectorAll('[data-kit-field] label')]
      .find((l) => l.textContent.includes('Transfer or check number'))
      .querySelector('input')

  beforeEach(() => {
    state.api.mockReset()
    state.send.mockReset()
    state.send.mockImplementation(async (_api, name) => ({
      status: 'done',
      bill: name,
      result: {
        name,
        payment_entry: `PE-${name}`,
        outstanding_amount: 0,
        can_cancel: true,
      },
    }))
  })
  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  it('a smaller amount goes to the oldest bill first, and each bill is paid what it shows', async () => {
    await open()
    expect($('[data-bulk-amount]').value).toBe('1300.5')
    await write($('[data-bulk-amount]'), '1100')
    expect($('[data-reparto-fila="OLD"]').textContent).toContain('paid off')
    expect($('[data-reparto-fila="NEW"]').textContent).toMatch(
      /100\.00 now, .*200\.50 left/,
    )
    await write(reference(), 'TRF 1')
    $('[data-bulk-pay]').click()
    await flush()
    expect(
      state.send.mock.calls.map(([, name, form]) => [name, form.amount]),
    ).toEqual([
      ['NEW', 100],
      ['OLD', 1000],
    ])
    expect(drafts()).toEqual([])
  })

  it('leaves one payment in draft with the same rows; «Deshacer» discards it', async () => {
    await open()
    await write($('[data-bulk-amount]'), '1100')
    $('[data-bulk-draft]').click()
    await flush()
    expect(drafts()).toEqual([]) // a bank payment without its reference: nothing is sent
    expect(root.textContent).toContain('transfer or check number')
    await write(reference(), 'TRF 1')
    $('[data-bulk-draft]').click()
    await flush()
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0]).toMatchObject({
      supplier: 'SUP-1',
      company: 'Tienda',
      account: 'Banco',
      amount: 1100,
      reference_no: 'TRF 1',
      allocations: [
        { bill: 'OLD', amount: 1000 },
        { bill: 'NEW', amount: 100 },
      ],
    })
    expect(state.send).not.toHaveBeenCalled()
    expect(events).toEqual([[]])
    await toast.success.mock.lastCall[1].action.onClick()
    await flush()
    expect(
      state.api.mock.calls.find(([m]) => m === 'cancel_payment')[1],
    ).toMatchObject({
      payment_entry: 'PE-1',
      draft: 1,
    })
  })

  it('more than the bills owe is only a draft, and a retry keeps its request', async () => {
    let lost = true
    const answer = async () => {
      if (lost) throw Object.assign(new Error('offline'), { offline: true })
      return {
        payment_entry: 'PE-2',
        draft: true,
        amount: 1500,
        currency: 'MXN',
      }
    }
    await open([NEW, OLD], {}, answer)
    await write(reference(), 'TRF 1')
    await write($('[data-bulk-amount]'), '1500')
    expect($('[data-bulk-pay]').disabled).toBe(true)
    expect($('[data-bulk-split]').textContent).toMatch(
      /199\.50 is still not split/,
    )
    $('[data-bulk-draft]').click()
    await flush()
    expect(bound.modelValue).toBe(true)
    lost = false
    $('[data-bulk-draft]').click()
    await flush()
    const [first, second] = drafts()
    expect(second.request_id).toBe(first.request_id)
    expect(second.amount).toBe(1500)
    expect(bound.modelValue).toBe(false)
  })

  it('bills of two suppliers are paid in full, each its own, with no draft', async () => {
    await open([OLD, bill('B', '2026-12-10', 50, { supplier: 'SUP-2' })])
    expect($('[data-bulk-amount]')).toBeNull()
    expect($('[data-bulk-draft]')).toBeNull()
    await write(reference(), 'TRF 1')
    $('[data-bulk-pay]').click()
    await flush()
    expect(
      state.send.mock.calls.map(([, name, form]) => [name, form.amount]),
    ).toEqual([
      ['OLD', 1000],
      ['B', 50],
    ])
  })

  it('who does not pay leaves the draft, and sees the one already waiting', async () => {
    await open([OLD], {
      can_pay: false,
      drafts: [
        {
          name: 'PE-7',
          amount: 900,
          currency: 'MXN',
          by: 'Mariana',
          invoices: [{ invoice: 'OLD', amount: 900 }],
        },
      ],
    })
    expect($('[data-bulk-pay]')).toBeNull()
    expect($('[data-bulk-draft]').disabled).toBe(false)
    expect($('[data-pago-en-borrador]').getAttribute('href')).toMatch(
      /\/pagos\/PE-7$/,
    )
  })
})
