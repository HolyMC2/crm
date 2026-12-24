import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'

// A deal's quote answers at the tap: the quote editor's line edits and «Quitar»,
// the Artículos workspace's lines and adds, and the «Pedir firma» panel's copy,
// send and cancel (components/doco/inbox/QuoteEditor.vue, ItemWorkspace.vue,
// QuoteFirmaPanel.vue). Lines and totals show at once, marked pending, and the
// server's answer replaces them; a refusal brings them back with the reason.

const state = vi.hoisted(() => ({
  handler: async () => ({}),
  calls: [],
  picker: null,
}))

vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    call: vi.fn((method, args) => {
      state.calls.push([method, args])
      return state.handler(method.split('.').pop(), args, method)
    }),
    createResource: (opts = {}) => ({
      url: opts.url,
      data: null,
      params: null,
      loading: false,
      submit: vi.fn(),
    }),
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
    Button: defineComponent({
      props: ['disabled', 'loading', 'icon', 'variant', 'iconLeft'],
      emits: ['click'],
      setup:
        (p, { slots, emit }) =>
        () =>
          h(
            'button',
            {
              disabled: p.disabled || p.loading,
              'data-loading': p.loading ? 'true' : undefined,
              onClick: () => emit('click'),
            },
            p.icon ? null : slots.default?.(),
          ),
    }),
    Dialog: defineComponent({
      props: ['modelValue'],
      setup:
        (p, { slots }) =>
        () =>
          p.modelValue ? h('div', { role: 'dialog' }, slots.default?.()) : null,
    }),
  }
})
vi.mock('@/composables/inbox', () => ({ salesDocsEnabled: { value: true } }))
vi.mock('@/utils/recordPage', () => ({ pageRead: async () => null }))
vi.mock('@/composables/crmFormat', () => ({
  formatMoney: (n) => `$${Number(n || 0).toFixed(2)}`,
}))
vi.mock('@/composables/useNextStep', () => ({ requestNextStep: vi.fn() }))
vi.mock('vue-router', () => ({ useRoute: () => ({ fullPath: '/crm/inbox' }) }))
// The picker as the workspace sees it: open, the reason in its foot, the choice it
// reopens with, and «Guardar en cotización» sending what the test chose.
vi.mock('@/components/doco/inbox/WorkspaceItemPicker.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      props: ['modelValue', 'saveError', 'restore', 'quoteCodes'],
      emits: ['add', 'update:modelValue'],
      setup(props, { emit }) {
        state.picker = {
          props,
          add: (items, details) => emit('add', items, details),
        }
        return () =>
          props.modelValue
            ? h('div', { 'data-picker': '' }, props.saveError || '')
            : null
      },
    }),
  }
})

import { toast } from 'frappe-ui'
import QuoteEditor from '@/components/doco/inbox/QuoteEditor.vue'
import ItemWorkspace from '@/components/doco/inbox/ItemWorkspace.vue'
import QuoteFirmaPanel from '@/components/doco/inbox/QuoteFirmaPanel.vue'
import {
  conversationKey,
  pendingSends,
  threadSeen,
} from '@/composables/threadSends'
import { ensureSalesSummary, salesSummary } from '@/composables/salesDocs'
import { quoteOnScreen } from '@/utils/quoteLines'

const later = () => {
  let resolve, reject
  const promise = new Promise((a, b) => ((resolve = a), (reject = b)))
  return { promise, resolve, reject }
}
// No answer at all: offline, or the gateway gave up.
const lostError = () => new TypeError('Failed to fetch')
const refused = (text) =>
  Object.assign(new Error(text), {
    status: 417,
    messages: [text],
    exc_type: 'ValidationError',
  })
const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const called = (name) => state.calls.filter(([m]) => m.endsWith(`.${name}`))

const QUOTE = () => ({
  quotation: 'Q1',
  docstatus: 0,
  currency: 'MXN',
  total: 522,
  lines: [
    {
      name: 'L1',
      item_code: 'FUNDA',
      item_name: 'Funda brillos',
      qty: 1,
      rate: 150,
      discount_percentage: 0,
      amount: 150,
    },
    {
      name: 'L2',
      item_code: 'CARTERA',
      item_name: 'Funda cartera',
      qty: 2,
      rate: 150,
      discount_percentage: 0,
      amount: 300,
    },
  ],
})

let app, root
function mountWith(component, props) {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp(component, props)
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
}
const $ = (sel) => root.querySelector(sel)
const line = (name) => root.querySelector(`[data-quote-line="${name}"]`)
const change = async (input, value) => {
  input.value = String(value)
  input.dispatchEvent(new Event('change'))
  await nextTick()
}

beforeEach(() => {
  state.calls.length = 0
  vi.clearAllMocks()
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  app = null
})

describe('quote lines on screen', () => {
  it('a qty or discount works the line out as the server does and keeps its tax ratio', () => {
    const shown = quoteOnScreen(QUOTE(), [
      { kind: 'patch', row: 'L1', patch: { qty: 3 } },
      { kind: 'patch', row: 'L2', patch: { discount_percentage: 10 } },
    ])
    expect(shown.lines.map((l) => [l.amount, !!l.pending])).toEqual([
      [450, true],
      [270, true],
    ])
    // 522 / 450 on the server's lines: 720 × 1.16
    expect(shown.total).toBe(835.2)
    expect(shown.pending).toBe(true)
  })

  it('an add raises the line of the same article and adds the new one at its list price', () => {
    const shown = quoteOnScreen(QUOTE(), [
      {
        kind: 'add',
        id: 'r1',
        items: [
          { item_code: 'FUNDA', qty: 1 },
          { item_code: 'MICA', qty: 2, item_name: 'Mica', rate: 80 },
        ],
      },
    ])
    expect(shown.lines.map((l) => [l.item_code, l.qty, l.amount])).toEqual([
      ['FUNDA', 2, 300],
      ['CARTERA', 2, 300],
      ['MICA', 2, 160],
    ])
    expect(shown.lines[2].name).toBe('+r1:MICA')
  })

  it('with nothing saving the server answer is shown as it came', () => {
    const quote = QUOTE()
    expect(quoteOnScreen(quote, [])).toBe(quote)
  })
})

describe('QuoteEditor', () => {
  const mount = async () => {
    mountWith(QuoteEditor, {
      deal: 'D1',
      quotation: 'Q1',
      to: '5216690000000',
    })
    await flush()
  }

  it('a qty edit shows the line and the total at the tap, pending, and the answer replaces them', async () => {
    const answer = later()
    state.handler = (name) =>
      name === 'get_quotation_detail'
        ? QUOTE()
        : name === 'update_quotation_line'
          ? answer.promise
          : {}
    ensureSalesSummary('D1')
    await flush()
    salesSummary.data = { quotations: [{ name: 'Q1', grand_total: 522 }] }
    await mount()
    await change(line('L1').querySelector('[data-quote-qty]'), 3)
    const amount = line('L1').querySelector('[data-quote-line-amount]')
    expect(amount.textContent.trim()).toBe('$450.00')
    expect(amount.getAttribute('aria-busy')).toBe('true')
    expect($('[data-quote-total]').textContent.trim()).toBe('$870.00')
    expect($('[data-quote-total]').getAttribute('aria-busy')).toBe('true')
    // the server is the judge of price
    answer.resolve({
      ...QUOTE(),
      total: 871.5,
      lines: [{ ...QUOTE().lines[0], qty: 3, amount: 450 }, QUOTE().lines[1]],
    })
    await flush()
    expect($('[data-quote-total]').textContent.trim()).toBe('$871.50')
    expect($('[data-quote-total]').hasAttribute('aria-busy')).toBe(false)
    // the panel's row shows the server's total with the answer, before its read
    expect(salesSummary.data.quotations[0].grand_total).toBe(871.5)
    expect(called('get_quotation_detail')).toHaveLength(1)
  })

  it('edits queue in tap order and one summary read follows the run', async () => {
    const first = later()
    state.handler = (name, args) =>
      name === 'get_quotation_detail'
        ? QUOTE()
        : name === 'update_quotation_line'
          ? args.row_name === 'L1'
            ? first.promise
            : { ...QUOTE(), total: 1000 }
          : {}
    await mount()
    await change(line('L1').querySelector('[data-quote-qty]'), 2)
    await change(line('L2').querySelector('[data-quote-qty]'), 4)
    await flush()
    expect(called('update_quotation_line').map(([, a]) => a.row_name)).toEqual([
      'L1',
    ])
    first.resolve(QUOTE())
    await flush()
    expect(called('update_quotation_line').map(([, a]) => a.row_name)).toEqual([
      'L1',
      'L2',
    ])
    await wait(900)
    expect(called('get_quotation_detail')).toHaveLength(1)
  })

  it('a refused discount brings the line back with the reason on it', async () => {
    state.handler = async (name) => {
      if (name === 'get_quotation_detail') return QUOTE()
      if (name === 'update_quotation_line')
        throw refused('Descuento máximo 15% — más requiere un gerente.')
      return {}
    }
    await mount()
    await change(line('L1').querySelector('[data-quote-discount]'), 20)
    await flush()
    expect(line('L1').querySelector('[data-quote-discount]').value).toBe('0')
    expect(
      line('L1').querySelector('[data-quote-line-amount]').textContent.trim(),
    ).toBe('$150.00')
    expect(
      line('L1').querySelector('[data-quote-line-reason]').textContent,
    ).toContain('Descuento máximo 15%')
    expect($('[data-quote-total]').textContent.trim()).toBe('$522.00')
  })

  it('a lost answer asks the quote before calling the edit refused', async () => {
    let reads = 0
    const kept = () => ({
      ...QUOTE(),
      lines: [{ ...QUOTE().lines[0], qty: 5, amount: 750 }, QUOTE().lines[1]],
    })
    state.handler = async (name) => {
      if (name === 'get_quotation_detail') {
        reads += 1
        return reads === 1 ? QUOTE() : kept()
      }
      if (name === 'update_quotation_line') throw lostError()
      return {}
    }
    await mount()
    await change(line('L1').querySelector('[data-quote-qty]'), 5)
    await flush()
    expect(reads).toBe(2)
    expect(line('L1').querySelector('[data-quote-line-reason]')).toBeNull()
    expect(line('L1').querySelector('[data-quote-qty]').value).toBe('5')
    expect(called('update_quotation_line')).toHaveLength(1)
  })

  it('«Quitar» takes the line and its amount off at the tap; a refusal brings it back', async () => {
    const answer = later()
    state.handler = (name) =>
      name === 'get_quotation_detail'
        ? QUOTE()
        : name === 'remove_quotation_line'
          ? answer.promise
          : {}
    await mount()
    line('L1').querySelector('[data-quote-remove]').click()
    await nextTick()
    expect(line('L1')).toBeNull()
    expect($('[data-quote-total]').textContent.trim()).toBe('$348.00')
    answer.reject(
      refused('La cotización ya fue emitida; ábrela para modificarla.'),
    )
    await flush()
    expect(
      line('L1').querySelector('[data-quote-line-reason]').textContent,
    ).toContain('ya fue emitida')
  })

  it('«Emitir» spins on its own button and locks the lines until the server answers', async () => {
    const answer = later()
    state.handler = (name) =>
      name === 'get_quotation_detail'
        ? QUOTE()
        : name === 'submit_quotation'
          ? answer.promise
          : {}
    await mount()
    $('[data-quote-submit]').click()
    await flush()
    expect($('[data-quote-submit]').getAttribute('aria-busy')).toBe('true')
    // its label stays in the button (hidden under the spinner), so the row keeps its
    // width; the button keeps its full ink and a second tap does nothing
    expect($('[data-quote-submit]').textContent).toContain('Emitir')
    expect($('[data-quote-submit]').disabled).toBe(false)
    expect($('[data-quote-submit]').getAttribute('aria-disabled')).toBe('true')
    expect($('[data-quote-send]').disabled).toBe(true)
    $('[data-quote-submit]').click()
    await flush()
    expect(called('submit_quotation')).toHaveLength(1)
    expect($('[data-quote-send]').hasAttribute('aria-busy')).toBe(false)
    expect(line('L1').querySelector('[data-quote-qty]').disabled).toBe(true)
    answer.resolve({ ...QUOTE(), docstatus: 1 })
    await flush()
    expect(toast.success).toHaveBeenCalledWith('Cotización emitida.')
    expect(line('L1').querySelector('[data-quote-qty]')).toBeNull()
  })

  it('«Enviar por WhatsApp» shows its bubble in the chat at the tap and never sends it again on its own', async () => {
    const answer = later()
    state.handler = (name) =>
      name === 'get_quotation_detail'
        ? QUOTE()
        : name === 'send_quotation_whatsapp'
          ? answer.promise
          : {}
    await mount()
    $('[data-quote-send]').click()
    await nextTick()
    const bubble = pendingSends(conversationKey('CRM Deal', 'D1')).at(-1)
    expect(bubble.message).toBe('Quote Q1 · Total $522.00')
    expect($('[data-quote-send]').textContent).toContain('Sending…')
    expect($('[data-quote-send]').textContent).toContain('Enviar por WhatsApp')
    answer.reject(lostError())
    await flush()
    expect(called('send_quotation_whatsapp')).toHaveLength(1)
    expect($('[data-quote-action-reason]').textContent).toContain(
      'Check the chat before sending it again',
    )
    // the bubble waits for a read of the thread before it says it did not go out
    expect(bubble._failed).toBe(false)
  })

  it("a lost «Enviar por WhatsApp» leaves its bubble once the thread shows the server's row", async () => {
    const caption = 'Cotización Q1 · Total $ 522.00'
    state.handler = async (name) => {
      if (name === 'get_quotation_detail') return { ...QUOTE(), caption }
      if (name === 'send_quotation_whatsapp') throw lostError()
      return {}
    }
    await mount()
    $('[data-quote-send]').click()
    await nextTick()
    const key = conversationKey('CRM Deal', 'D1')
    const bubble = pendingSends(key).at(-1)
    // the words the server writes under the PDF, its money format included
    expect(bubble.message).toBe(caption)
    await flush()
    threadSeen(
      key,
      [
        {
          name: 'WA-0001',
          type: 'Outgoing',
          message: caption,
          attach: '/private/files/Q1.pdf',
        },
      ],
      Date.now(),
    )
    expect(pendingSends(key)).not.toContain(bubble)
    expect(bubble._failed).toBe(false)
  })

  it('a line saved after a refused write on it shows no refusal', async () => {
    const first = later()
    const second = later()
    let writes = 0
    state.handler = (name) =>
      name === 'get_quotation_detail'
        ? QUOTE()
        : name === 'update_quotation_line'
          ? ++writes === 1
            ? first.promise
            : second.promise
          : {}
    await mount()
    await change(line('L1').querySelector('[data-quote-qty]'), 7)
    await change(line('L1').querySelector('[data-quote-qty]'), 2)
    first.reject(refused('Cantidad inválida.'))
    await flush()
    second.resolve({
      ...QUOTE(),
      lines: [{ ...QUOTE().lines[0], qty: 2, amount: 300 }, QUOTE().lines[1]],
    })
    await flush()
    expect(line('L1').querySelector('[data-quote-qty]').value).toBe('2')
    expect(line('L1').querySelector('[data-quote-line-reason]')).toBeNull()
  })

  it('«Enviar por WhatsApp» tapped while a discount saves does not go when the discount is refused', async () => {
    const answer = later()
    state.handler = (name) =>
      name === 'get_quotation_detail'
        ? QUOTE()
        : name === 'update_quotation_line'
          ? answer.promise
          : {}
    await mount()
    // the blur saves the discount, then the click sends
    await change(line('L1').querySelector('[data-quote-discount]'), 20)
    $('[data-quote-send]').click()
    await nextTick()
    const key = conversationKey('CRM Deal', 'D1')
    const bubble = pendingSends(key).at(-1)
    expect(bubble.message).toBe('Quote Q1 · Total $487.20')
    answer.reject(refused('Descuento máximo 15% — más requiere un gerente.'))
    await flush()
    expect(called('send_quotation_whatsapp')).toHaveLength(0)
    expect(pendingSends(key)).not.toContain(bubble)
    expect($('[data-quote-action-reason]').textContent).toContain(
      'No se envió: una línea no se guardó',
    )
    expect(
      line('L1').querySelector('[data-quote-line-reason]').textContent,
    ).toContain('Descuento máximo 15%')
    expect($('[data-quote-send]').hasAttribute('aria-busy')).toBe(false)
  })

  it('a send behind a saved edit goes with the total the server answered', async () => {
    const answer = later()
    const send = later()
    state.handler = (name) =>
      name === 'get_quotation_detail'
        ? QUOTE()
        : name === 'update_quotation_line'
          ? answer.promise
          : name === 'send_quotation_whatsapp'
            ? send.promise
            : {}
    await mount()
    await change(line('L1').querySelector('[data-quote-qty]'), 3)
    $('[data-quote-send]').click()
    await nextTick()
    const bubble = pendingSends(conversationKey('CRM Deal', 'D1')).at(-1)
    // at the tap, the total on screen while the edit saves
    expect(bubble.message).toBe('Quote Q1 · Total $870.00')
    answer.resolve({
      ...QUOTE(),
      total: 871.5,
      caption: 'Cotización Q1 · Total $ 871.50',
      lines: [{ ...QUOTE().lines[0], qty: 3, amount: 450 }, QUOTE().lines[1]],
    })
    await flush()
    expect(called('send_quotation_whatsapp')).toHaveLength(1)
    expect(bubble.message).toBe('Cotización Q1 · Total $ 871.50')
    send.resolve({})
    await flush()
    expect(toast.success).toHaveBeenCalledWith(
      'Cotización enviada a la conversación.',
    )
  })

  it('«Emitir» tapped while an edit saves does not go when the edit is refused', async () => {
    const answer = later()
    state.handler = (name) =>
      name === 'get_quotation_detail'
        ? QUOTE()
        : name === 'update_quotation_line'
          ? answer.promise
          : {}
    await mount()
    await change(line('L2').querySelector('[data-quote-qty]'), 5)
    $('[data-quote-submit]').click()
    await nextTick()
    answer.reject(refused('Línea no encontrada.'))
    await flush()
    expect(called('submit_quotation')).toHaveLength(0)
    expect($('[data-quote-action-reason]').textContent).toContain(
      'No se emitió: una línea no se guardó',
    )
    // the draft stays editable
    expect(line('L2').querySelector('[data-quote-qty]').disabled).toBe(false)
  })

  it('a lost «Emitir» answer says nothing more once the quote reads back issued', async () => {
    let reads = 0
    state.handler = async (name) => {
      if (name === 'get_quotation_detail') {
        reads += 1
        return reads === 1 ? QUOTE() : { ...QUOTE(), docstatus: 1 }
      }
      if (name === 'submit_quotation') throw lostError()
      return {}
    }
    await mount()
    $('[data-quote-submit]').click()
    await flush()
    expect(reads).toBe(2)
    expect($('[data-quote-action-reason]')).toBeNull()
    expect(toast.success).toHaveBeenCalledWith('Cotización emitida.')
    expect(called('submit_quotation')).toHaveLength(1)
  })
})

describe('the format of the quote', () => {
  it('goes out in the one the person sees, the shop’s own until they pick', async () => {
    localStorage.clear()
    const sent = []
    state.handler = (name, args) => {
      if (name === 'get_quotation_detail')
        return { ...QUOTE(), print_format: 'Cotización' }
      if (name === 'print_formats')
        return [
          { name: 'Cotización', label: 'Cotización' },
          { name: 'Quotation Standard', label: 'Quotation Standard' },
        ]
      if (name === 'send_quotation_whatsapp') sent.push(args.print_format)
      return {}
    }
    mountWith(QuoteEditor, { deal: 'D1', quotation: 'Q1', to: '521555' })
    await vi.waitFor(() =>
      expect($('[data-quote-preview]')?.textContent).toContain('Cotización'),
    )
    $('[data-quote-send]').click()
    await flush()
    expect(sent).toEqual(['Cotización'])
  })
})

describe('ItemWorkspace', () => {
  const doc = (doctype, name, extra = {}) => ({
    doctype,
    name,
    docstatus: 0,
    date: '2026-12-20 01:57:00',
    currency: 'MXN',
    grand_total: 450,
    ...extra,
  })
  const workspace = (documents) => ({
    documents,
    customers: ['C1'],
    customer_totals: [],
    totals: [],
    can_write: true,
    can_invoice: true,
  })
  const items = () => ({
    name: 'Q1',
    doctype: 'Quotation',
    docstatus: 0,
    currency: 'MXN',
    total: 450,
    lines: QUOTE().lines.map((l) => ({ ...l, uom: 'Nos' })),
  })
  const withMica = () => ({
    ...QUOTE(),
    total: 530,
    warnings: [],
    lines: [
      ...QUOTE().lines,
      {
        name: 'L3',
        item_code: 'MICA',
        item_name: 'Mica',
        qty: 1,
        rate: 80,
        amount: 80,
        discount_percentage: 0,
      },
    ],
  })
  const mount = async () => {
    mountWith(ItemWorkspace, {
      deal: 'D1',
      doctype: 'CRM Deal',
      enabled: true,
      hasTaller: false,
    })
    await flush()
  }
  const row = (name) => root.querySelector(`[data-item-line="${name}"]`)
  const buttonWith = (text) =>
    [...root.querySelectorAll('button')].find((b) =>
      b.textContent.includes(text),
    )

  it('a qty edit answers at the tap and the workspace is read once after the run', async () => {
    const answer = later()
    state.handler = (name) =>
      name === 'get_workspace'
        ? workspace([doc('Quotation', 'Q1')])
        : name === 'get_document_items'
          ? items()
          : name === 'update_quotation_line'
            ? answer.promise
            : {}
    await mount()
    await change(row('L2').querySelector('input'), 3)
    const amount = row('L2').querySelector('[data-item-line-amount]')
    expect(amount.textContent.trim()).toBe('$450.00')
    expect(amount.getAttribute('aria-busy')).toBe('true')
    expect($('[data-item-total]').textContent.trim()).toBe('$600.00')
    answer.resolve({ ...QUOTE(), total: 600 })
    await flush()
    expect($('[data-item-total]').hasAttribute('aria-busy')).toBe(false)
    // the history row takes the server's total with the answer
    expect(root.textContent).not.toContain('$450.00')
    expect(called('get_workspace')).toHaveLength(1)
    await wait(900)
    expect(called('get_workspace')).toHaveLength(2)
    // the answer carried the lines: they are not read again
    expect(called('get_document_items')).toHaveLength(1)
  })

  it('an add closes the picker, shows its lines at the tap and goes again with its request id after a lost answer', async () => {
    let adds = 0
    state.handler = async (name) => {
      if (name === 'get_workspace') return workspace([doc('Quotation', 'Q1')])
      if (name === 'get_document_items') return items()
      if (name === 'add_items_to_quotation') {
        adds += 1
        if (adds === 1) throw lostError()
        return withMica()
      }
      return {}
    }
    await mount()
    buttonWith('Agregar artículos').click()
    await flush()
    expect($('[data-picker]')).not.toBeNull()
    state.picker.add([{ item_code: 'MICA', qty: 1 }], {
      MICA: { item_name: 'Mica', price: 80, currency: 'MXN' },
    })
    await nextTick()
    expect($('[data-picker]')).toBeNull()
    const id = called('add_items_to_quotation')[0][1].request_id
    expect(row(`+${id}:MICA`).textContent).toContain('Mica')
    expect($('[data-item-total]').textContent.trim()).toBe('$530.00')
    await wait(1100)
    await flush()
    const ids = called('add_items_to_quotation').map(([, a]) => a.request_id)
    expect(ids).toEqual([id, id])
    expect(row('L3')).not.toBeNull()
    expect(row(`+${id}:MICA`)).toBeNull()
  })

  it('an add whose answer is lost twice stays closed when the draft read shows its lines', async () => {
    let reads = 0
    state.handler = async (name) => {
      if (name === 'get_workspace') return workspace([doc('Quotation', 'Q1')])
      if (name === 'get_document_items')
        return ++reads === 1
          ? items()
          : {
              ...items(),
              total: 530,
              lines: withMica().lines.map((l) => ({ ...l, uom: 'Nos' })),
            }
      if (name === 'add_items_to_quotation') throw lostError()
      return {}
    }
    await mount()
    state.picker.add([{ item_code: 'MICA', qty: 1 }], {
      MICA: { item_name: 'Mica', price: 80, currency: 'MXN' },
    })
    await vi.waitFor(() => expect(row('L3')).not.toBeNull())
    await flush()
    expect(called('add_items_to_quotation')).toHaveLength(2)
    expect($('[data-picker]')).toBeNull()
    expect($('[data-item-total]').textContent.trim()).toBe('$530.00')
  })

  it('a refused add takes its lines out and reopens the picker with the reason; the same choice keeps its request id', async () => {
    state.handler = async (name) => {
      if (name === 'get_workspace') return workspace([doc('Quotation', 'Q1')])
      if (name === 'get_document_items') return items()
      if (name === 'add_items_to_quotation')
        throw refused('Artículo MICA no es vendible.')
      return {}
    }
    await mount()
    const choice = [{ item_code: 'MICA', qty: 1 }]
    state.picker.add(choice, { MICA: { item_name: 'Mica', price: 80 } })
    await flush()
    expect(root.querySelectorAll('[data-item-line]')).toHaveLength(2)
    expect($('[data-picker]').textContent).toContain('no es vendible')
    expect(state.picker.props.restore.items).toEqual(choice)
    state.picker.add(choice, {})
    await flush()
    const ids = called('add_items_to_quotation').map(([, a]) => a.request_id)
    expect(ids[1]).toBe(ids[0])
  })

  it('«+» and «−» change how many at the tap; one is the least', async () => {
    const asked = []
    state.handler = (name, params) => {
      if (name === 'get_workspace')
        return workspace([doc('Quotation', 'Q1', { docstatus: 0 })])
      if (name === 'get_document_items') return items()
      if (name === 'update_quotation_line') asked.push(params.qty)
      return new Promise(() => {})
    }
    await mount()
    const less = () => row('L1').querySelector('[data-qty-less]')
    const more = () => row('L1').querySelector('[data-qty-more]')
    expect(row('L1').querySelector('input').value).toBe('1')
    expect(less().disabled).toBe(true)
    more().click()
    await flush()
    more().click()
    await flush()
    expect(row('L1').querySelector('input').value).toBe('3')
    expect(less().disabled).toBe(false)
    expect(asked[0]).toBe(2)
  })

  it('«Crear factura» spins only on its own button and sends a request id', async () => {
    const answer = later()
    state.handler = (name) =>
      name === 'get_workspace'
        ? workspace([doc('Sales Order', 'SO1', { docstatus: 1 })])
        : name === 'get_document_items'
          ? { name: 'SO1', doctype: 'Sales Order', docstatus: 1, lines: [] }
          : name === 'create_invoice'
            ? answer.promise
            : {}
    await mount()
    buttonWith('Crear factura').click()
    await flush()
    expect(buttonWith('Crear factura').dataset.loading).toBe('true')
    expect(called('create_invoice')[0][1].request_id).toMatch(/.{8,}/)
    expect(buttonWith('Vincular documento').disabled).toBe(false)
    answer.reject(refused('Confirm the order before invoicing it.'))
    await flush()
    expect($('[data-item-action-reason]').textContent).toContain(
      'Confirm the order',
    )
  })

  it('«Crear factura» tapped again after a lost answer sends the same request id', async () => {
    let tries = 0
    state.handler = async (name) => {
      if (name === 'get_workspace')
        return workspace([doc('Sales Order', 'SO1', { docstatus: 1 })])
      if (name === 'get_document_items')
        return { name: 'SO1', doctype: 'Sales Order', docstatus: 1, lines: [] }
      if (name === 'create_invoice') {
        tries += 1
        if (tries === 1) throw lostError()
        return { name: 'SI1' }
      }
      return {}
    }
    await mount()
    buttonWith('Crear factura').click()
    await flush()
    buttonWith('Crear factura').click()
    await flush()
    const ids = called('create_invoice').map(([, a]) => a.request_id)
    expect(ids).toHaveLength(2)
    expect(ids[1]).toBe(ids[0])
  })

  it('«Confirmar y crear orden» tapped while a qty saves does not go when the qty is refused', async () => {
    const answer = later()
    state.handler = (name) =>
      name === 'get_workspace'
        ? workspace([doc('Quotation', 'Q1')])
        : name === 'get_document_items'
          ? items()
          : name === 'update_quotation_line'
            ? answer.promise
            : {}
    await mount()
    await change(row('L2').querySelector('input'), 9)
    buttonWith('Crear orden de venta').click()
    await flush()
    buttonWith('Confirmar y crear orden').click()
    await nextTick()
    answer.reject(refused('Sin existencias para 9.'))
    await flush()
    expect(called('accept_quotation')).toHaveLength(0)
    expect($('[role="dialog"]')).toBeNull()
    expect($('[data-item-action-reason]').textContent).toContain(
      'No se creó la orden: una línea no se guardó',
    )
    expect(
      row('L2').querySelector('[data-item-line-reason]').textContent,
    ).toContain('Sin existencias')
  })
})

describe('QuoteFirmaPanel', () => {
  const sheet = (over = {}) => ({
    available: true,
    can_ask: true,
    off: null,
    problems: [],
    stamp: 's1',
    amount: 450,
    currency: 'MXN',
    payment_enabled: false,
    request: { name: 'FIR-1', state: 'Pendiente', created: '' },
    share: { url: 'https://x/f/abc', text: 'Acéptala aquí: https://x/f/abc' },
    payment: null,
    ...over,
  })
  const mount = async (first) => {
    state.handler = (name) => (name === 'deal_sheet' ? first : {})
    mountWith(QuoteFirmaPanel, {
      deal: 'D2',
      quotation: 'Q1',
      to: '5216690000000',
    })
    await flush()
  }
  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(() => Promise.resolve()) },
    })
  })

  it('«Copiar enlace» copies the open link at the tap, with no call', async () => {
    await mount(sheet())
    state.calls.length = 0
    $('[data-firma-copy]').click()
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      'Acéptala aquí: https://x/f/abc',
    )
    await flush()
    expect(toast.success).toHaveBeenCalledWith('Enlace copiado.')
    expect(state.calls).toHaveLength(0)
  })

  it('«Enviar al chat» puts the bubble in the chat at the tap and a lost answer is never sent again', async () => {
    await mount(sheet())
    const answer = later()
    state.handler = (name) => (name === 'send_message' ? answer.promise : {})
    $('[data-firma-send]').click()
    await flush()
    const bubble = pendingSends(conversationKey('CRM Deal', 'D2')).at(-1)
    expect(bubble.message).toBe('Acéptala aquí: https://x/f/abc')
    expect($('[data-firma-send]').textContent).toContain('Sending…')
    // the label stays in the button, hidden, so the row does not rewrap
    expect($('[data-firma-send]').textContent).toContain(
      'Enviar el enlace al chat',
    )
    expect($('[data-firma-send]').disabled).toBe(false)
    answer.reject(lostError())
    await flush()
    expect(called('send_message')).toHaveLength(1)
    expect($('[data-firma-reason]').textContent).toContain(
      'Check the chat before sending it again',
    )
  })

  it("a refused link on «Enviar al chat» says the server's reason and sends nothing", async () => {
    await mount(sheet({ request: null, share: null }))
    state.handler = (name) =>
      name === 'deal_request'
        ? {
            ok: false,
            refusal: { message: 'La cotización cambió desde que la viste.' },
          }
        : name === 'deal_sheet'
          ? sheet({ request: null, share: null })
          : {}
    $('[data-firma-send]').click()
    await flush()
    expect($('[data-firma-reason]').textContent).toContain(
      'La cotización cambió desde que la viste.',
    )
    expect(called('send_message')).toHaveLength(0)
  })

  it('«Cancelar enlace» stops the link at the tap; a refusal brings it back with the reason', async () => {
    await mount(sheet())
    const answer = later()
    state.handler = (name) => (name === 'deal_cancel' ? answer.promise : {})
    $('[data-firma-cancel]').click()
    await nextTick()
    expect($('[data-firma-cancel]')).toBeNull()
    expect(root.textContent).toContain('Enlace cancelado')
    answer.reject(refused('Esa solicitud no es de esta cotización.'))
    await flush()
    expect($('[data-firma-cancel]')).not.toBeNull()
    expect($('[data-firma-reason]').textContent).toContain(
      'no es de esta cotización',
    )
  })
})
