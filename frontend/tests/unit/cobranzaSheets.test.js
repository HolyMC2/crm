// Cobranza sheets mounted with their real logic: «Registrar pago» prefills from
// the invoice the worker came from, applies the amount oldest first, explains a
// refusal with both ways out and sends what the server needs; «Estado de
// cuenta» downloads ERPNext's PDF or says why there is none.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

const state = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    Button: {
      props: ['label', 'variant', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'button',
            { disabled: props.disabled, onClick: () => emit('click') },
            props.label,
          ),
    },
    // The desktop container renders its slots so the form can be driven.
    Dialog: {
      props: ['modelValue', 'title'],
      setup:
        (props, { slots }) =>
        () =>
          props.modelValue
            ? h('div', { role: 'dialog' }, [
                h('h2', props.title),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
    BottomSheet: { render: () => null },
    FormControl: {
      props: ['modelValue', 'label', 'type', 'options'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('label', [
            props.label,
            props.type === 'select'
              ? h(
                  'select',
                  {
                    'data-label': props.label,
                    value: props.modelValue,
                    onChange: (e) => emit('update:modelValue', e.target.value),
                  },
                  (props.options || []).map((o) =>
                    h(
                      'option',
                      { value: o.value, disabled: o.disabled },
                      o.label,
                    ),
                  ),
                )
              : h('input', {
                  'data-label': props.label,
                  value: props.modelValue,
                  onInput: (e) => emit('update:modelValue', e.target.value),
                }),
          ]),
    },
    toast: { success: vi.fn(), error: vi.fn() },
  }
})
vi.mock('@/composables/useCobranza', async (importOriginal) => ({
  ...(await importOriginal()),
  cobranzaApi: (...args) => state.api(...args),
}))

vi.mock('vue-router', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    RouterLink: {
      props: ['to'],
      setup:
        (props, { slots, attrs }) =>
        () =>
          h('a', { ...attrs, href: props.to?.path }, slots.default?.()),
    },
  }
})

import PaymentSheet from '@/components/cobranza/PaymentSheet.vue'
import { useCobranzaUndo } from '@/composables/useCobranzaActions'
import { toast } from 'frappe-ui'
import StatementSheet from '@/components/cobranza/StatementSheet.vue'

const CONTEXT = {
  customer: 'Laura',
  customer_name: 'Laura S.A.',
  company: 'Tienda',
  company_currency: 'MXN',
  invoices: [
    {
      name: 'OLD',
      overdue_days: 40,
      outstanding: 1000,
      currency: 'MXN',
      account: 'Clientes',
      next_due: null,
    },
    {
      name: 'NEW',
      overdue_days: 5,
      outstanding: 500,
      currency: 'MXN',
      account: 'Clientes',
      next_due: null,
    },
    {
      name: 'LATER',
      overdue_days: 0,
      outstanding: 200,
      currency: 'MXN',
      account: 'Clientes',
      next_due: '2026-10-30',
    },
  ],
  modes: [
    {
      name: 'Efectivo',
      account: 'Caja',
      needs_reference: false,
      problem: null,
    },
    {
      name: 'Transferencia',
      account: 'Banco',
      needs_reference: true,
      problem: null,
    },
  ],
  default_mode: 'Efectivo',
  today: '2026-10-14',
  can_pay: true,
  problem: null,
  can_cancel: true,
}
const flush = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
let app, root
function mount(component, props) {
  root = document.createElement('div')
  document.body.appendChild(root)
  const bound = reactive({ modelValue: true, ...props })
  const events = []
  app = createApp({
    render: () =>
      h(component, {
        ...bound,
        'onUpdate:modelValue': (v) => (bound.modelValue = v),
        onSaved: (r) => events.push(['saved', r]),
        onCollect: (r) => events.push(['collect', r]),
      }),
  })
  app.config.globalProperties.__ = (...args) => window.__(...args)
  app.mount(root)
  return events
}
// The control under its label: the kit's Field, or frappe-ui's (stubbed above).
const input = (label) => {
  const plain = root.querySelector(`[data-label="${label}"]`)
  if (plain) return plain
  const found = [...root.querySelectorAll('[data-kit-field] label')].find((l) =>
    l.textContent.trim().startsWith(label),
  )
  return found ? root.querySelector(`[id="${found.htmlFor}"]`) : null
}
const write = async (label, value, event = 'input') => {
  const field = input(label)
  field.value = value
  field.dispatchEvent(new Event(event))
  await flush()
}
const line = (name) =>
  root.querySelector(`[data-reparto-fila="${name}"]`).textContent
const button = (text) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent.includes(text))
beforeEach(() => {
  state.api.mockReset()
  window.__ = (text, values) =>
    String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.unstubAllGlobals()
})

describe('«Registrar pago»', () => {
  it('starts from everything overdue, applies oldest first and registers it', async () => {
    state.api.mockImplementation(async (method) =>
      method.endsWith('payment_context')
        ? CONTEXT
        : { payment_entry: 'PE-1', can_cancel: true },
    )
    const events = mount(PaymentSheet, {
      customer: 'Laura',
      company: 'Tienda',
      caps: { collect: true },
    })
    await flush()
    expect(input('Amount received (MXN)').value).toBe('1500')
    const checked = [...root.querySelectorAll('input[type="checkbox"]')].map(
      (c) => c.checked,
    )
    expect(checked).toEqual([true, true, false])
    await write('Amount received (MXN)', '1200')
    expect(line('OLD')).toContain('now, paid off')
    expect(line('NEW')).toMatch(/200\.00 now, .*300\.00 left/)
    button('Register').click()
    await flush()
    const [method, args] = state.api.mock.calls.at(-1)
    expect(method).toMatch(/register_payment$/)
    expect(args).toMatchObject({
      customer: 'Laura',
      company: 'Tienda',
      mode_of_payment: 'Efectivo',
      posting_date: '2026-10-14',
      reference_no: '',
      allocations: [
        { invoice: 'OLD', amount: 1000 },
        { invoice: 'NEW', amount: 200 },
      ],
    })
    expect(args.request_id).toBeTruthy()
    expect(events).toEqual([
      ['saved', { payment_entry: 'PE-1', can_cancel: true }],
    ])
  })

  it('ERPNext’s seeded modes read in Spanish; the record name is what is sent', async () => {
    const catalog = {
      'Cash:Mode of Payment': 'Efectivo',
      'Wire Transfer:Mode of Payment': 'Transferencia',
      'Credit Card:Mode of Payment': 'Tarjeta de crédito',
      'Check:Mode of Payment': 'Cheque',
    }
    window.__ = (text, values, context) =>
      String((context && catalog[`${text}:${context}`]) || text).replace(
        /{(\d+)}/g,
        (m, i) => values?.[i] ?? m,
      )
    state.api.mockImplementation(async (method) =>
      method.endsWith('payment_context')
        ? {
            ...CONTEXT,
            modes: [
              { name: 'Cash', account: 'Caja', needs_reference: false },
              {
                name: 'Wire Transfer',
                account: 'Banco',
                needs_reference: true,
              },
              { name: 'Credit Card', account: null, problem: 'Sin cuenta' },
              { name: 'Check', account: null, problem: 'Sin cuenta' },
              { name: 'Vales Doco', account: 'Caja', needs_reference: false },
            ],
            default_mode: 'Cash',
          }
        : { payment_entry: 'PE-2', can_cancel: true },
    )
    mount(PaymentSheet, { customer: 'Laura', company: 'Tienda' })
    await flush()
    const mode = input('How did they pay?')
    expect(
      [...mode.querySelectorAll('option')].map((o) => [o.value, o.textContent]),
    ).toEqual([
      ['', 'Choose an option'],
      ['Cash', 'Efectivo'],
      ['Wire Transfer', 'Transferencia'],
      ['Credit Card', 'Tarjeta de crédito (no account)'],
      ['Check', 'Cheque (no account)'],
      ['Vales Doco', 'Vales Doco'],
    ])
    button('Register').click()
    await flush()
    const [, args] = state.api.mock.calls.at(-1)
    expect(args.mode_of_payment).toBe('Cash')
  })

  it('a bank payment asks for its reference before it can be saved', async () => {
    state.api.mockResolvedValue(CONTEXT)
    mount(PaymentSheet, {
      customer: 'Laura',
      company: 'Tienda',
      invoice: 'NEW',
    })
    await flush()
    expect(input('Amount received (MXN)').value).toBe('500')
    await write('How did they pay?', 'Transferencia', 'change')
    expect(root.querySelector('[data-payment-problem]').textContent).toMatch(
      /reference/,
    )
    expect(button('Register').disabled).toBe(true)
    await write('Transfer or deposit reference', 'SPEI 99')
    expect(root.querySelector('[data-payment-problem]')).toBeNull()
    expect(button('Register').disabled).toBe(false)
  })

  it('a refusal says the missing permission and offers the register and a request', async () => {
    state.api.mockResolvedValue({
      ...CONTEXT,
      can_pay: false,
      modes: [],
      problem:
        'Para registrar pagos necesitas permiso para crear y validar pagos (Payment Entry).',
    })
    const events = mount(PaymentSheet, {
      customer: 'Laura',
      company: 'Tienda',
      invoice: 'OLD',
      caps: { collect: true },
    })
    await flush()
    const refused = root.querySelector('[data-payment-refused]')
    expect(refused.textContent).toContain('(Payment Entry)')
    expect(refused.textContent).toContain('Copy access request')
    button('Collect at the register').click()
    await flush()
    expect(events).toEqual([['collect', 'OLD']])
    expect(button('Register payment')).toBeUndefined()
  })
})

describe('a payment left in draft', () => {
  const DRAFT = {
    payment_entry: 'PE-9',
    draft: true,
    amount: 1200.5,
    currency: 'MXN',
    can_cancel: true,
  }
  // The server: the context, then `answer` for each save.
  function serve(context = {}, answer = async () => DRAFT) {
    const sent = []
    state.api.mockImplementation(async (method, args) => {
      if (method.endsWith('payment_context'))
        return { ...CONTEXT, can_draft: true, ...context }
      sent.push(args)
      return answer(sent.length)
    })
    return sent
  }
  const open = async (props = {}) => {
    const events = mount(PaymentSheet, {
      customer: 'Laura',
      company: 'Tienda',
      ...props,
    })
    await flush()
    return events
  }
  const pick = async (way) => {
    root.querySelector(`[data-testid="reparto-${way}"]`).click()
    await flush()
  }

  it('sends the rows on screen and says it is a draft', async () => {
    const sent = serve()
    const events = await open()
    await write('Amount received (MXN)', '1,200.50')
    expect(line('NEW')).toMatch(/200\.50 now, .*299\.50 left/)
    button('Leave in draft').click()
    await flush()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      draft: 1,
      amount: 1200.5,
      allocations: [
        { invoice: 'OLD', amount: 1000 },
        { invoice: 'NEW', amount: 200.5 },
      ],
    })
    expect(events).toEqual([['saved', DRAFT]])
  })

  it('by hand starts from oldest first and sends what was written', async () => {
    const sent = serve()
    await open()
    await write('Amount received (MXN)', '1200')
    await pick('hand')
    const amounts = () =>
      [...root.querySelectorAll('[data-reparto-monto]')].map((i) => i.value)
    expect(amounts()).toEqual(['1000', '200'])
    const [old, recent] = root.querySelectorAll('[data-reparto-monto]')
    old.value = '700'
    old.dispatchEvent(new Event('input'))
    await flush()
    // 300 has no invoice: it registers nowhere, a draft keeps it in their favour
    expect(root.querySelector('[data-payment-problem]').textContent).toMatch(
      /300\.00 is still not split/,
    )
    expect(root.querySelector('[data-payment-register]').disabled).toBe(true)
    expect(root.querySelector('[data-payment-draft]').disabled).toBe(false)
    recent.value = '500'
    recent.dispatchEvent(new Event('input'))
    await flush()
    root.querySelector('[data-payment-register]').click()
    await flush()
    expect(sent[0].allocations).toEqual([
      { invoice: 'OLD', amount: 700 },
      { invoice: 'NEW', amount: 500 },
    ])
    expect(sent[0].draft).toBeUndefined()
  })

  it('never saves without a tap, twice, or under a second request after a lost answer', async () => {
    let release
    const lost = Object.assign(new Error('offline'), { offline: true })
    const sent = serve({}, (n) =>
      n === 1
        ? new Promise((_resolve, reject) => (release = () => reject(lost)))
        : Promise.resolve(DRAFT),
    )
    await open()
    expect(sent).toHaveLength(0)
    root.querySelector('[data-payment-draft]').click()
    await nextTick()
    root.querySelector('[data-payment-draft]').click()
    root.querySelector('[data-payment-register]').click()
    await flush()
    expect(sent).toHaveLength(1)
    release()
    await flush()
    // the other button asks about the same payment: it learns there is a draft
    root.querySelector('[data-payment-register]').click()
    await flush()
    expect(sent).toHaveLength(2)
    expect(sent[1].request_id).toBe(sent[0].request_id)
  })

  it('who may not submit payments gets the draft alone', async () => {
    serve({ can_pay: false, problem: 'Necesitas permiso para validar pagos.' })
    await open()
    expect(root.querySelector('[data-payment-refused]')).toBeNull()
    expect(root.querySelector('[data-payment-register]')).toBeNull()
    expect(root.querySelector('h2').textContent).toBe('Payment in draft')
    expect(root.querySelector('[data-payment-draft]').disabled).toBe(false)
  })

  it('points at the draft that already waits for these invoices', async () => {
    const draft = (name, invoice) => ({
      name,
      amount: 900,
      currency: 'MXN',
      by: 'Mariana',
      invoices: [{ invoice, amount: 900 }],
    })
    serve({ drafts: [draft('PE-7', 'OLD'), draft('PE-8', 'LATER')] })
    await open()
    const links = [...root.querySelectorAll('[data-pago-en-borrador]')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      expect.stringMatching(/\/cobros\/PE-7$/),
    ])
    expect(links[0].textContent).toContain('Mariana')
  })

  it('«Deshacer» discards the draft, never a payment someone confirmed', async () => {
    const call = vi.fn().mockResolvedValue({ cancelled: true })
    const undo = useCobranzaUndo({ call })
    undo.paymentSaved(DRAFT)
    const [message, { action }] = toast.success.mock.lastCall
    expect(message).toMatch(/1,200\.50 left in draft/)
    await action.onClick()
    expect(call.mock.lastCall.slice(1)).toEqual([
      'doco.workspaces.receivables_actions.cancel_payment',
      { payment_entry: 'PE-9', draft: 1 },
    ])
  })
})

describe('«Estado de cuenta»', () => {
  it('downloads ERPNext’s PDF, or says why there is none', async () => {
    const pdf = new Blob(['%PDF-1.4'], { type: 'application/pdf' })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(pdf, {
          status: 200,
          headers: {
            'content-type': 'application/pdf',
            'content-disposition':
              'attachment; filename="Estado de cuenta - Laura - 2026-10-14.pdf"',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            exc_type: 'ValidationError',
            _server_messages: JSON.stringify([
              JSON.stringify({
                message:
                  'Laura no tiene movimientos del 1 al 2. Elige un periodo más amplio.',
              }),
            ]),
          }),
          { status: 417, headers: { 'content-type': 'application/json' } },
        ),
      )
    vi.stubGlobal('fetch', fetch)
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    mount(StatementSheet, {
      customer: 'Laura',
      company: 'Tienda',
      today: '2026-10-14',
    })
    await flush()
    expect(input('From').value).toBe('2026-07-16')
    button('Download PDF').click()
    await flush()
    const url = new URL(fetch.mock.calls[0][0], 'https://x.invalid')
    expect(url.pathname).toBe(
      '/api/method/doco.workspaces.receivables_actions.statement_pdf',
    )
    expect(Object.fromEntries(url.searchParams)).toEqual({
      customer: 'Laura',
      company: 'Tienda',
      from_date: '2026-07-16',
      to_date: '2026-10-14',
    })
    expect(root.textContent).toContain(
      'Ready: Estado de cuenta - Laura - 2026-10-14.pdf',
    )
    button('Download PDF').click()
    await flush()
    expect(root.querySelector('[role="alert"]').textContent).toContain(
      'no tiene movimientos',
    )
  })
})
