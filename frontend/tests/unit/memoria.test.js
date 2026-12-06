// A record's memory (doco memorias_api): the record page lists what the business told the
// assistant, the pencil edits in a sheet, the bin then «Borrar» deletes in place, «Añadir»
// adds; Ajustes › Asistente › Memorias lists every memory, filtered by the kind of record.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({ calls: [], replies: {} }))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: async (url, args) => {
      const method = url.split('.').pop()
      state.calls.push([method, args])
      const reply = state.replies[method]
      return typeof reply === 'function' ? reply(args) : reply
    },
    toast: { success: vi.fn(), error: vi.fn() },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              disabled: props.disabled,
              'data-testid': attrs['data-testid'],
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
    ErrorMessage: {
      props: ['message'],
      setup: (props) => () => h('p', { role: 'alert' }, props.message),
    },
  }
})
vi.mock('@/utils/crmCapabilities', () => ({
  hasApp: () => true,
  loadCapabilities: () => Promise.resolve(),
}))
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const field = {
    props: ['modelValue', 'label', 'type'],
    emits: ['update:modelValue'],
    setup:
      (props, { emit, attrs }) =>
      () =>
        h('input', {
          'aria-label': props.label,
          'data-testid': attrs['data-testid'],
          value: props.modelValue ?? '',
          onInput: (e) => emit('update:modelValue', e.target.value),
        }),
  }
  return {
    Field: field,
    DateField: field,
    Switch: {
      props: ['modelValue', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('input', {
            type: 'checkbox',
            'aria-label': props.label,
            checked: props.modelValue,
            onChange: (e) => emit('update:modelValue', e.target.checked),
          }),
    },
    StatusChip: {
      props: ['label'],
      setup: (props) => () => h('span', props.label),
    },
    ListGroup: {
      setup:
        (_p, { slots }) =>
        () =>
          h('ul', slots.default?.()),
    },
    FilterChips: {
      props: ['modelValue', 'chips'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'div',
            props.chips.map((c) =>
              h(
                'button',
                {
                  'data-chip': c.value,
                  onClick: () => emit('update:modelValue', c.value),
                },
                c.label,
              ),
            ),
          ),
    },
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('div', { role: 'dialog' }, [
                h('h2', props.title),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
    chipClass: () => '',
  }
})

import RecordMemoria from '@/components/memoria/RecordMemoria.vue'
import AssistantMemories from '@/components/Settings/AssistantMemories.vue'
import {
  addPayload,
  amountText,
  editPayload,
  filterArgs,
  memoryRecord,
  metaLine,
  recordLabel,
} from '@/components/memoria/memoria'

const NOW = new Date('2026-12-05T18:00:00')
const ROW = {
  name: 'MEM-0001',
  content: 'Solo le compro a crédito',
  amount: 34000,
  scope: 'tienda',
  source: 'Dictada',
  active: 1,
  confirmed_on: '2026-12-01',
  dictated_by: 'owner@example.com',
  dictated_by_name: 'Ana Dueña',
  created: '2026-12-01 10:00:00',
  reference_doctype: 'Supplier',
  reference_name: 'Distribuidora Norte',
  reference_title: 'Distribuidora Norte',
  can_edit: true,
}

const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
let app, root
function mount(component, props = {}) {
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
}
const button = (label) =>
  [...root.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === label,
  )
const byTest = (id) => root.querySelector(`[data-testid="${id}"]`)

afterEach(() => {
  app?.unmount()
  root?.remove()
  state.calls = []
  state.replies = {}
})

describe('memoria helpers', () => {
  it('says who said it, when, and when it was confirmed', () => {
    const line = metaLine(ROW, { now: NOW })
    expect(line).toContain('Ana Dueña')
    expect(line).toContain('confirmed')
    expect(metaLine({ ...ROW, source: 'Aprendida' }, { now: NOW })).toContain(
      'Learned from a correction',
    )
    expect(recordLabel(ROW)).toBe('Supplier Distribuidora Norte')
    expect(recordLabel({ ...ROW, reference_name: null })).toBe('')
  })

  it('shows the figure in the shop currency, and none when the server sent none', () => {
    expect(amountText(ROW, 'MXN')).toBe('$34,000.00')
    expect(amountText({ ...ROW, amount: null }, 'MXN')).toBe('')
  })

  it('sends only what changed on an edit', () => {
    const draft = {
      texto: 'Solo le compro a crédito',
      cifra: 40000,
      confirmada: '2026-12-01',
      activa: false,
    }
    expect(editPayload(ROW, draft)).toEqual({
      memoria: 'MEM-0001',
      cifra: 40000,
      activa: 0,
    })
    expect(editPayload(ROW, { ...draft, cifra: '' })).toMatchObject({
      cifra: 0,
    })
    expect(
      addPayload(
        { doctype: 'Supplier', name: 'X' },
        { texto: ' hola ', cifra: '', alcance: 'mia' },
      ),
    ).toEqual({
      doctype: 'Supplier',
      name: 'X',
      texto: 'hola',
      cifra: null,
      alcance: 'mia',
    })
  })

  it('finds the Contacto record by its source or its doctype', () => {
    expect(
      memoryRecord({ source: 'supplier', name: 'Distribuidora Norte' }),
    ).toEqual({
      doctype: 'Supplier',
      name: 'Distribuidora Norte',
    })
    expect(
      memoryRecord({ doctype: 'Customer', name: 'Lucía', source: 'customer' }),
    ).toEqual({
      doctype: 'Customer',
      name: 'Lucía',
    })
    expect(memoryRecord({ source: 'crm-lead', name: 'X' })).toBeNull()
    expect(memoryRecord({ source: 'supplier' })).toBeNull()
    expect(memoryRecord(null)).toBeNull()
  })

  it('filters every memory by the kind of record or none', () => {
    expect(filterArgs('', '')).toEqual({ todas: 1 })
    expect(filterArgs('Supplier', ' norte ')).toEqual({
      todas: 1,
      doctype: 'Supplier',
      texto: 'norte',
    })
    expect(filterArgs('none', '')).toEqual({ todas: 1, doctype: '' })
  })
})

describe('RecordMemoria on a record page', () => {
  it('lists the record memories with their figure and edits one in a sheet', async () => {
    state.replies.listar = {
      rows: [ROW],
      money: true,
      currency: 'MXN',
      can_add_shop: true,
    }
    state.replies.editar = { name: 'MEM-0001' }
    mount(RecordMemoria, { doctype: 'Supplier', name: 'Distribuidora Norte' })
    await flush()
    expect(state.calls[0]).toEqual([
      'listar',
      { doctype: 'Supplier', name: 'Distribuidora Norte' },
    ])
    expect(root.textContent).toContain('Solo le compro a crédito')
    expect(byTest('memoria-amount').textContent).toBe('$34,000.00')
    root.querySelector('[aria-label="Edit memory"]').click()
    await flush()
    const text = byTest('memoria-texto')
    expect(text.value).toBe('Solo le compro a crédito')
    text.value = 'A crédito, 30 días'
    text.dispatchEvent(new Event('input'))
    await flush()
    byTest('memoria-guardar').click()
    await flush()
    expect(state.calls).toContainEqual([
      'editar',
      { memoria: 'MEM-0001', texto: 'A crédito, 30 días' },
    ])
    expect(state.calls.filter(([m]) => m === 'listar')).toHaveLength(2)
  })

  it('deletes with the bin then «Borrar», in place', async () => {
    state.replies.listar = { rows: [ROW], money: true, currency: 'MXN' }
    mount(RecordMemoria, { doctype: 'Supplier', name: 'Distribuidora Norte' })
    await flush()
    root.querySelector('[aria-label="Delete memory"]').click()
    await flush()
    expect(state.calls.some(([m]) => m === 'olvidar')).toBe(false)
    byTest('memoria-borrar').click()
    await flush()
    expect(state.calls).toContainEqual(['olvidar', { memoria: 'MEM-0001' }])
  })

  it('adds a memory for the record; who may not write the shop keeps it private', async () => {
    state.replies.listar = {
      rows: [],
      money: false,
      currency: 'MXN',
      can_add_shop: false,
    }
    state.replies.agregar = { name: 'MEM-0002', downgraded: false }
    mount(RecordMemoria, { doctype: 'Customer', name: 'Lucía Ejemplo' })
    await flush()
    expect(root.textContent).toContain('Nothing remembered yet.')
    byTest('memoria-anadir').click()
    await flush()
    // no figure field for who does not see the money, no shop choice for who may not write it
    expect(byTest('memoria-cifra')).toBeNull()
    expect(root.querySelector('[role="radiogroup"]')).toBeNull()
    const text = byTest('memoria-texto')
    text.value = 'Le gusta que le escriban'
    text.dispatchEvent(new Event('input'))
    await flush()
    byTest('memoria-guardar').click()
    await flush()
    expect(state.calls).toContainEqual([
      'agregar',
      {
        doctype: 'Customer',
        name: 'Lucía Ejemplo',
        texto: 'Le gusta que le escriban',
        cifra: null,
        alcance: 'mia',
      },
    ])
  })

  it('a memory the person may not change has no pencil and no bin', async () => {
    state.replies.listar = {
      rows: [{ ...ROW, amount: null, can_edit: false }],
      money: false,
    }
    mount(RecordMemoria, { doctype: 'Supplier', name: 'Distribuidora Norte' })
    await flush()
    expect(root.querySelector('[aria-label="Edit memory"]')).toBeNull()
    expect(root.querySelector('[aria-label="Delete memory"]')).toBeNull()
    expect(byTest('memoria-amount')).toBeNull()
  })

  it('a server refusal shows in the sheet', async () => {
    state.replies.listar = { rows: [], money: true, can_add_shop: true }
    state.replies.agregar = () => {
      throw { messages: ['No puedes ver ese proveedor; dilo así.'] }
    }
    mount(RecordMemoria, { doctype: 'Supplier', name: 'Distribuidora Norte' })
    await flush()
    byTest('memoria-anadir').click()
    await flush()
    const text = byTest('memoria-texto')
    text.value = 'Solo a crédito'
    text.dispatchEvent(new Event('input'))
    await flush()
    byTest('memoria-guardar').click()
    await flush()
    expect(
      root.querySelector('[role="dialog"] [role="alert"]').textContent,
    ).toContain('No puedes ver ese proveedor')
  })
})

describe('AssistantMemories in Ajustes', () => {
  it('lists every memory with its record and filters by the kind of record', async () => {
    state.replies.listar = {
      rows: [ROW],
      money: true,
      currency: 'MXN',
      all: true,
    }
    mount(AssistantMemories)
    await flush()
    expect(state.calls[0]).toEqual(['listar', { todas: 1 }])
    expect(root.textContent).toContain('Supplier Distribuidora Norte')
    root.querySelector('[data-chip="Customer"]').click()
    await flush()
    expect(state.calls.at(-1)).toEqual([
      'listar',
      { todas: 1, doctype: 'Customer' },
    ])
    root.querySelector('[data-chip="none"]').click()
    await flush()
    expect(state.calls.at(-1)).toEqual(['listar', { todas: 1, doctype: '' }])
  })
})
