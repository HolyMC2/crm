// A supplier's credit (doco books/credito_proveedor) where the worker meets it:
// the chips of a Por comprar block, the supplier page's section and the debts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn(), undo: vi.fn() }))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    toast: { success: vi.fn(), error: vi.fn() },
    ErrorMessage: {
      props: ['message'],
      setup: (p) => () =>
        p.message ? h('p', { 'data-error': '' }, p.message) : null,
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
              disabled: props.disabled,
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
  }
})
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const pass = {
    setup:
      (_p, { slots }) =>
      () =>
        h('div', slots.default?.()),
  }
  const input = {
    props: ['modelValue', 'label', 'options', 'type'],
    emits: ['update:modelValue'],
    setup:
      (p, { emit, attrs }) =>
      () =>
        p.type === 'select'
          ? h(
              'select',
              {
                ...attrs,
                'aria-label': p.label,
                value: p.modelValue,
                onChange: (e) => emit('update:modelValue', e.target.value),
              },
              (p.options || []).map((o) =>
                h('option', { value: o.value }, o.label),
              ),
            )
          : h('input', {
              ...attrs,
              'aria-label': p.label,
              value: p.modelValue,
              onInput: (e) => emit('update:modelValue', e.target.value),
            }),
  }
  return {
    ListGroup: pass,
    StatusChip: {
      props: ['label', 'tone'],
      setup:
        (p, { attrs }) =>
        () =>
          h('span', { ...attrs, 'data-tone': p.tone }, p.label),
    },
    Switch: {
      props: ['modelValue', 'label'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              onClick: () => emit('update:modelValue', !p.modelValue),
            },
            p.label,
          ),
    },
    Field: input,
    DateField: input,
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('div', { 'data-sheet': p.title }, [
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})
vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  return {
    RouterLink: {
      props: ['to'],
      setup:
        (_p, { slots, attrs }) =>
        () =>
          h('a', attrs, slots.default?.()),
    },
  }
})
vi.mock('@/components/compras/ComprasPicker.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/composables/powerUndo', () => ({
  offerUndo: (...args) => state.undo(...args),
  runUndo: vi.fn(),
}))

import {
  blocksOf,
  creditChip,
  listChip,
} from '@/components/compras/porcomprar/porComprar'
import {
  accountOptions,
  asideLines,
  draftOf,
  draftProblem,
  heroOf,
  proposalAmount,
  proposalText,
  standingOf,
  valuesOf,
} from '@/components/compras/proveedorCondiciones'
import ProveedorCondiciones from '@/components/compras/ProveedorCondiciones.vue'
import { toast } from 'frappe-ui'
import { creditText } from '@/components/deudas/deudas'

const credit = (over = {}) => ({
  name: 'DEU-1',
  kind: 'Supplier credit',
  kind_words: 'línea de crédito',
  confirm_words: 'lo que le debes según el proveedor',
  currency: 'MXN',
  credit_only: true,
  limit_amount: 34000,
  used_amount: 12500,
  available_amount: 21500,
  bills_amount: 0,
  reconciled: true,
  confirmed_on: '2026-12-01',
  can_adjust: true,
  ...over,
})

describe('Por comprar block chips', () => {
  const queue = (supplierRow, quantitiesOnly = false) => ({
    on: 1,
    currency: 'MXN',
    quantities_only: quantitiesOnly,
    suppliers: [
      { supplier: 'NORTE', label: 'Norte', lead_days: 3, ...supplierRow },
    ],
    drafts: [],
    lines: [
      {
        item: 'A',
        item_name: 'Pantalla',
        proposed: 30,
        pack: 1,
        supplier: 'NORTE',
        offers: [{ supplier: 'NORTE', price: 1000 }],
      },
    ],
  })

  it('says what is left of the credit, amber when the block costs more or it does not agree', () => {
    const block = blocksOf(queue({ credit: credit() }))[0]
    expect(block.credit.available_amount).toBe(21500)
    expect(creditChip({ ...block, amount: 30000 })).toMatchObject({
      warn: true,
    })
    expect(creditChip(block).text).toContain('21,500')
    const cheap = { ...block, amount: 1000 }
    expect(creditChip(cheap).warn).toBe(false)
    expect(
      creditChip({ ...cheap, credit: credit({ reconciled: false }) }).warn,
    ).toBe(true)
    expect(
      creditChip({
        ...cheap,
        credit: credit({ available_amount: null, negative_balance: true }),
      }),
    ).toEqual({ text: 'Credit to reconcile', warn: true })
  })

  it('never carries the credit for who does not see money, and dates the newest list', () => {
    const lista = { name: 'CAT-9', date: '2026-11-10', stale: true }
    const block = blocksOf(queue({ credit: credit(), lista }, true))[0]
    expect(block.credit).toBeNull()
    expect(creditChip(block)).toBeNull()
    expect(listChip(block, new Date('2026-12-07T12:00:00Z'))).toMatchObject({
      warn: true,
      name: 'CAT-9',
    })
    expect(listChip({ lista: { name: null } })).toBeNull()
  })
})

describe('the credit in words', () => {
  it('reads the hero, the standing and the sheet draft', () => {
    expect(heroOf(credit())).toMatchObject({ label: 'Available', warn: false })
    expect(
      heroOf(credit({ available_amount: null, negative_balance: true })),
    ).toMatchObject({
      value: 'To reconcile',
      warn: true,
    })
    expect(standingOf(credit())).toEqual({
      label: 'Reconciled',
      tone: 'success',
    })
    expect(
      standingOf(credit({ reconciled: false, confirmed_on: null })).label,
    ).toBe('Not confirmed')
    // books the person cannot read never read as «Cuadra»
    expect(
      standingOf(credit({ reconciled: false, books_known: false })),
    ).toEqual({ label: 'No access to the books', tone: 'neutral' })
    const draft = draftOf(
      credit({ account: 'Saldo - X', lender: 'PJ', lender_name: 'Prestador' }),
    )
    expect(valuesOf(draft)).toEqual({
      kind: 'linea',
      credit_limit: 34000,
      account: 'Saldo - X',
      lender: 'PJ',
      credit_only: 1,
    })
    expect(draftProblem({ ...draft, kind: 'saldo', account: '' })).toContain(
      'account',
    )
    expect(
      accountOptions([{ account: 'A', label: 'A' }], 'linea')[0].value,
    ).toBe('')
    expect(
      accountOptions([{ account: 'A', label: 'A' }], 'saldo'),
    ).toHaveLength(1)
    expect(creditText({ credit: credit() }, (v) => `$${v}`)).toBe(
      'límite $34000 · quedan $21500',
    )
  })

  it('leaves drafts and purchases paid elsewhere out of the entry unless the owner includes them', () => {
    const proposal = {
      sense: 'cargo',
      adjust_amount: 0,
      full_amount: 37125,
      aside_amount: 37125,
      aside: [
        {
          kind: 'otra_cuenta',
          name: 'PINV-1',
          account: 'Caja Tienda',
          amount: 37125,
        },
      ],
    }
    expect(proposalAmount(proposal)).toBe(0)
    expect(proposalText(proposal, 'MXN')).toBe(
      'Nothing to post: put those records right.',
    )
    expect(proposalAmount(proposal, true)).toBe(37125)
    expect(proposalText(proposal, 'MXN', true)).toContain('Unbooked charge')
    expect(asideLines(proposal, 'MXN')[0].text).toContain(
      'PINV-1, paid from Caja Tienda',
    )
  })
})

describe('ProveedorCondiciones', () => {
  let app, root
  const board = (over = {}) => ({
    supplier: 'NORTE',
    credit: credit({ reconciled: false }),
    can_read_credit: true,
    can_set_credit: true,
    money_visible: true,
    lista: {
      fuente: 'lista',
      name: 'CAT-9',
      date: '2026-11-10',
      age_days: 27,
      stale: true,
      cadence_days: 14,
    },
    lead_days: 3,
    can_edit_supplier: true,
    ...over,
  })

  beforeEach(() => {
    state.call.mockReset()
    state.undo.mockReset()
    root = document.createElement('div')
    document.body.appendChild(root)
  })
  afterEach(() => {
    app?.unmount()
    root.remove()
  })

  const mount = (supplier = ref('NORTE')) => {
    app = createApp({
      render: () => h(ProveedorCondiciones, { supplier: supplier.value }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
  }
  const flush = async () => {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  it('confirms the supplier figure, shows why the books differ and adjusts on the owner tap', async () => {
    state.call.mockImplementation(async (method, args) => {
      if (method.endsWith('.condiciones')) return board()
      if (method.endsWith('.confirmar_saldo'))
        return {
          ...board(),
          confirmacion: {
            explicacion: {
              lines: [
                'Diferencia: según el proveedor le debes $2,000.00 menos de lo que dicen tus libros.',
              ],
            },
            propuesta: { side: 'debit', sense: 'abono', adjust_amount: 2000 },
            contras: [{ account: 'Banco - X', label: 'Banco', kind: 'dinero' }],
          },
        }
      if (method.endsWith('.ajustar'))
        return {
          ...board({ credit: credit() }),
          ajuste: { journal_entry: 'JV-1', adjust_amount: args.amount },
        }
      throw new Error(method)
    })
    mount()
    await flush()
    expect(root.querySelector('[data-pv-estado]').textContent).toBe(
      'To reconcile',
    )
    expect(root.querySelector('[data-pv-disponible]').textContent).toContain(
      '21,500',
    )

    root.querySelector('[data-pv-confirmar]').click()
    await flush()
    const figure = root.querySelector('[data-pv-cifra-proveedor]')
    figure.value = '10000'
    figure.dispatchEvent(new Event('input'))
    await flush()
    root.querySelector('[data-pv-confirmar-cifra]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.proveedor_condiciones.confirmar_saldo',
      expect.objectContaining({ supplier: 'NORTE', amount: 10000 }),
    )
    expect(root.querySelector('[data-pv-explicacion]').textContent).toContain(
      'Diferencia',
    )
    expect(root.querySelector('[data-pv-propuesta]').textContent).toContain(
      'Unbooked repayment',
    )
    expect(root.querySelector('[data-pv-ajustar]').disabled).toBe(true)

    const contra = root.querySelector('[data-pv-contra]')
    contra.value = 'Banco - X'
    contra.dispatchEvent(new Event('change'))
    await flush()
    root.querySelector('[data-pv-ajustar]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.proveedor_condiciones.ajustar',
      { supplier: 'NORTE', contra: 'Banco - X', amount: 2000 },
    )
    expect(state.undo).toHaveBeenLastCalledWith(
      'Entry JV-1 posted',
      expect.any(Function),
    )
    expect(root.querySelector('[data-pv-estado]').textContent).toBe(
      'Reconciled',
    )
  })

  it('posts what was left out only once the owner includes it', async () => {
    state.call.mockImplementation(async (method, args) => {
      if (method.endsWith('.condiciones')) return board()
      if (method.endsWith('.confirmar_saldo'))
        return {
          ...board(),
          confirmacion: {
            explicacion: { lines: ['Diferencia: …'] },
            propuesta: {
              side: 'credit',
              sense: 'cargo',
              adjust_amount: 500,
              full_amount: 1500,
              aside_amount: 1000,
              since: '2026-11-01',
              aside: [{ kind: 'borrador', name: 'REC-2', amount: 1000 }],
            },
            contras: [{ account: 'Banco - X', label: 'Banco', kind: 'dinero' }],
          },
        }
      if (method.endsWith('.ajustar'))
        return {
          ...board({ credit: credit() }),
          ajuste: { journal_entry: 'JV-2', adjust_amount: args.amount },
        }
      throw new Error(method)
    })
    mount()
    await flush()
    root.querySelector('[data-pv-confirmar]').click()
    await flush()
    const figure = root.querySelector('[data-pv-cifra-proveedor]')
    figure.value = '5000'
    figure.dispatchEvent(new Event('input'))
    await flush()
    root.querySelector('[data-pv-confirmar-cifra]').click()
    await flush()
    expect(root.querySelector('[data-pv-propuesta]').textContent).toContain(
      '500',
    )
    root.querySelector('[data-pv-incluir]').click()
    await flush()
    expect(root.querySelector('[data-pv-propuesta]').textContent).toContain(
      '1,500',
    )
    const contra = root.querySelector('[data-pv-contra]')
    contra.value = 'Banco - X'
    contra.dispatchEvent(new Event('change'))
    await flush()
    root.querySelector('[data-pv-ajustar]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.proveedor_condiciones.ajustar',
      {
        supplier: 'NORTE',
        contra: 'Banco - X',
        amount: 1500,
        since: '2026-11-01',
        include_aside: 1,
      },
    )
  })

  it('a staff member without the right to set it sees no edit', async () => {
    state.call.mockResolvedValue(
      board({ can_set_credit: false, can_edit_supplier: false }),
    )
    mount()
    await flush()
    expect(root.querySelector('[data-pv-editar]')).toBeNull()
    expect(root.querySelector('[data-pv-confirmar]')).toBeNull()
    expect(root.querySelector('[data-pv-pedir]')).toBeNull()
  })

  const dayMore = () =>
    root.querySelector('[data-pv-entrega] [aria-label="One day more"]')
  const sentDays = () =>
    state.call.mock.calls.filter(([method]) => method.endsWith('.dias'))

  it('delivery days stepped just before leaving are saved at once', async () => {
    state.call.mockImplementation(async (method, args) =>
      board({ supplier: args.supplier }),
    )
    mount()
    await flush()
    dayMore().click()
    await flush()
    expect(sentDays()).toHaveLength(0)
    app.unmount()
    app = null
    await flush()
    expect(sentDays().map(([, args]) => args)).toEqual([
      { supplier: 'NORTE', lead_days: 4 },
    ])
  })

  it('another supplier showing sends the last one its days, never its own', async () => {
    state.call.mockImplementation(async (method, args) =>
      args.supplier === 'SUR'
        ? board({ supplier: 'SUR', lead_days: 9 })
        : board({ supplier: args.supplier }),
    )
    const supplier = ref('NORTE')
    mount(supplier)
    await flush()
    dayMore().click()
    await flush()
    supplier.value = 'SUR'
    await flush()
    expect(sentDays().map(([, args]) => args)).toEqual([
      { supplier: 'NORTE', lead_days: 4 },
    ])
    expect(root.querySelector('[data-pv-entrega]').textContent).toContain('9')
  })

  it('days refused after the page left name the supplier and which days', async () => {
    toast.error.mockClear()
    state.call.mockImplementation(async (method, args) => {
      if (method.endsWith('.dias')) throw new Error('Not allowed to change it')
      return board({ supplier: args.supplier })
    })
    app = createApp({
      render: () =>
        h(ProveedorCondiciones, {
          supplier: 'NORTE',
          supplierTitle: 'Refacciones del Norte',
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
    dayMore().click()
    root.querySelector('[data-pv-cadencia] [aria-label="One day more"]').click()
    await flush()
    app.unmount()
    app = null
    await flush()
    expect(toast.error.mock.calls.map(([text]) => text).sort()).toEqual([
      'The days between lists of Refacciones del Norte were not saved: Not allowed to change it',
      'The delivery days of Refacciones del Norte were not saved: Not allowed to change it',
    ])
  })
})
