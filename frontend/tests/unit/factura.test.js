// A sale's invoice from its ticket in Resultados (components/factura over the
// fiscal app's api.v1.factura): the receptor's form says what each field still
// needs and offers only the régimen, uses and ways of payment that apply;
// «Timbrar» and «Corregir factura» send it; «Cancelar» asks why in plain words
// and sends a mistake that is redone to «Corregir»; «Reenviar» asks for the
// mail; a correction that waits says what is happening and what can be done.
// Every string has its es-MX entry.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, h, nextTick, reactive } from 'vue'
import {
  cancelConsequence,
  cancelLabel,
  correctionActions,
  customerFor,
  fixedForm,
  hasProblems,
  normRfc,
  paymentOptions,
  problems,
  regimeOptions,
  startForm,
  useOptions,
} from '@/components/factura/factura'
import FacturaSheet from '@/components/factura/FacturaSheet.vue'
import FacturaCorreccion from '@/components/factura/FacturaCorreccion.vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toast: vi.fn(),
  toastError: vi.fn(),
}))
vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
  toast: {
    success: (...a) => state.toast(...a),
    error: (...a) => state.toastError(...a),
  },
}))
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('div', { 'data-sheet': '' }, [
                h('h2', p.title),
                h('p', { 'data-subtitle': '' }, p.subtitle),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
    Field: {
      inheritAttrs: false,
      props: ['modelValue', 'label', 'type', 'options', 'error'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h('label', { 'data-field': attrs['data-testid'] }, [
            p.label,
            p.type === 'select'
              ? h(
                  'select',
                  {
                    'data-testid': attrs['data-testid'],
                    value: p.modelValue,
                    onChange: (e) => emit('update:modelValue', e.target.value),
                  },
                  [
                    h('option', { value: '' }, ''),
                    ...(p.options || []).map((o) =>
                      h('option', { value: o.value }, o.label),
                    ),
                  ],
                )
              : h('input', {
                  'data-testid': attrs['data-testid'],
                  value: p.modelValue,
                  onInput: (e) => emit('update:modelValue', e.target.value),
                }),
            p.error ? h('span', { 'data-error': '' }, p.error) : null,
          ]),
    },
  }
})

globalThis.__ = (text, args) =>
  String(text).replace(/\{(\d+)\}/g, (_m, i) => args?.[i] ?? '')

const API = 'erpnext_mexico_compliance.api.v1.factura.'

// What `acciones` answers for a stamped sale to a company.
function context(extra = {}) {
  return {
    stamped: true,
    puede: { corregir: true, cancelar: true, reenviar: true },
    receptor: {
      customer: 'CUST-1',
      customer_name: 'Ferretería del Puerto',
      tax_id: 'fpu 180429-tm6',
      tax_regime: '601',
      zip_code: '82000',
      mx_cfdi_use: 'G03',
    },
    regimenes: [
      { value: '601', label: '601 - General de Ley', persona: 'PM' },
      { value: '612', label: '612 - Personas Físicas', persona: 'PF' },
      { value: '626', label: '626 - RESICO', persona: 'both' },
      { value: '616', label: '616 - Sin obligaciones', persona: null },
    ],
    usos: [
      {
        key: 'G01',
        label: 'Adquisición de mercancías',
        regimes: ['601', '626'],
      },
      {
        key: 'G03',
        label: 'Gastos en general',
        regimes: ['601', '612', '626'],
      },
      {
        key: 'S01',
        label: 'Sin efectos fiscales',
        regimes: ['601', '612', '616'],
      },
    ],
    pago: { option: 'PUE', form: '01', choices: [] },
    formas: {
      '01': 'Efectivo',
      '04': 'Tarjeta de crédito',
      28: 'Tarjeta de débito',
      99: 'Por definir',
    },
    relacion: null,
    motivos: [
      { code: '03', label: 'La venta no se hizo', alcance: 'venta' },
      {
        code: '02',
        label: 'Tiene un error y no se va a rehacer',
        alcance: 'timbre',
      },
    ],
    correo: 'compras@ferreteria.example.com',
    ...extra,
  }
}

describe('factura', () => {
  describe('the receptor form', () => {
    it('starts from the sale, with the RFC as it is written on an invoice', () => {
      const form = startForm(context())
      expect(form.tax_id).toBe('FPU180429TM6')
      expect(normRfc(' xaxx-010101 000 ')).toBe('XAXX010101000')
      expect(form.customer).toBe('CUST-1')
      expect(form.mx_payment_mode).toBe('01')
      expect(startForm(null).tax_id).toBe('')
    })

    it('offers the régimen of a person or of a company, and all when it cannot tell', () => {
      const values = (rfc) => regimeOptions(context(), rfc).map((r) => r.value)
      expect(values('FPU180429TM6')).toEqual(['601', '626', '616'])
      expect(values('CACX7605101P8')).toEqual(['612', '626', '616'])
      expect(values('')).toEqual(['601', '612', '626', '616'])
    })

    it('offers the uses the régimen allows; the general public takes one', () => {
      const values = (form) => useOptions(context(), form).map((u) => u.value)
      expect(values({ tax_id: 'FPU180429TM6', tax_regime: '601' })).toEqual([
        'G01',
        'G03',
        'S01',
      ])
      expect(values({ tax_id: 'CACX7605101P8', tax_regime: '612' })).toEqual([
        'G03',
        'S01',
      ])
      expect(values({ tax_id: 'XAXX010101000', tax_regime: '' })).toEqual([
        'S01',
      ])
      expect(values({ tax_id: 'FPU180429TM6', tax_regime: '' })).toEqual([])
      expect(
        useOptions(context(), { tax_id: 'FPU180429TM6', tax_regime: '601' })[0]
          .label,
      ).toBe('G01 · Adquisición de mercancías')
    })

    it('asks how it was paid only when the payments leave a choice', () => {
      expect(fixedForm(context())).toBe('01')
      expect(paymentOptions(context())).toEqual([])
      const open = context({
        pago: { option: 'PUE', form: '', choices: ['*'] },
      })
      expect(fixedForm(open)).toBe('')
      expect(paymentOptions(open).map((o) => o.value)).toEqual([
        '01',
        '04',
        '28',
      ])
      const tie = context({
        pago: { option: 'PUE', form: '04', choices: ['28', '04'] },
      })
      expect(paymentOptions(tie)).toEqual([
        { value: '04', label: '04 · Tarjeta de crédito' },
        { value: '28', label: '28 · Tarjeta de débito' },
      ])
      // a sale with a balance is paid later: the payments say so
      const owed = context({ pago: { option: 'PPD', form: '99', choices: [] } })
      expect(fixedForm(owed)).toBe('99')
      expect(paymentOptions(owed)).toEqual([])
    })

    it('says what each field still needs, and nothing when it is good', () => {
      const ctx = context()
      expect(hasProblems(problems(startForm(ctx), ctx))).toBe(false)
      const bad = problems(
        {
          tax_id: 'FPU18',
          customer_name: ' ',
          tax_regime: '',
          zip_code: '8200',
          mx_cfdi_use: 'P01',
          mx_payment_mode: '',
        },
        context({ pago: { option: 'PUE', form: '', choices: ['*'] } }),
      )
      expect(Object.values(bad).every(Boolean)).toBe(true)
      expect(bad.tax_id).toMatch(/13 characters/)
      // the general public's RFC needs no régimen
      const generic = {
        ...startForm(ctx),
        tax_id: 'XAXX010101000',
        tax_regime: '',
        mx_cfdi_use: 'S01',
      }
      expect(problems(generic, ctx).tax_regime).toBe('')
      // a use the régimen does not allow is not good
      expect(
        problems(
          { ...startForm(ctx), tax_regime: '616', mx_cfdi_use: 'G03' },
          ctx,
        ).mx_cfdi_use,
      ).not.toBe('')
    })
  })

  describe('what a cancel reason does to the sale', () => {
    it('says that only the invoice is cancelled, or that the sale goes too', () => {
      expect(cancelConsequence({ code: '02', alcance: 'timbre' })).toMatch(
        /^Only the invoice is cancelled in the SAT\. The sale stays recorded/,
      )
      expect(cancelConsequence({ code: '03', alcance: 'venta' })).toMatch(
        /^The sale is cancelled too: its goods go back to stock/,
      )
      expect(cancelLabel({ alcance: 'timbre' })).toBe('Cancel the invoice')
      expect(cancelLabel({ alcance: 'venta' })).toBe(
        'Cancel the invoice and the sale',
      )
    })

    it('claims nothing when the fiscal app does not say', () => {
      expect(cancelConsequence({ code: '02' })).toBe('')
      expect(cancelConsequence(null)).toBe('')
      expect(cancelLabel(null)).toBe('Cancel the invoice')
    })
  })

  describe('the customer of the receptor’s data', () => {
    const had = (tax_id) => ({ receptor: { customer: 'CUST-1', tax_id } })
    const typed = (tax_id) => ({ customer: 'CUST-1', tax_id })

    it('stays the sale’s customer while no generic RFC comes or goes', () => {
      expect(customerFor(typed('FPU180429TM7'), had('FPU180429TM6'))).toBe(
        'CUST-1',
      )
      expect(customerFor(typed('xaxx-010101 000'), had('XAXX010101000'))).toBe(
        'CUST-1',
      )
      expect(
        customerFor({ customer: 'CUST-9', tax_id: 'CACX7605101P8' }, null),
      ).toBe('CUST-9')
    })

    it('takes a generic RFC as its own when it had none', () => {
      expect(customerFor(typed('XAXX010101000'), had(''))).toBe('CUST-1')
      expect(customerFor(typed('FPU180429TM6'), had(null))).toBe('CUST-1')
    })

    it('is left to the server when the RFC goes to a generic one or leaves one', () => {
      // the shared walk-in customer must not take the typed RFC, nor a real customer the generic one
      expect(
        customerFor(typed('FPU180429TM6'), had('XAXX010101000')),
      ).toBeNull()
      expect(
        customerFor(typed('XAXX010101000'), had('FPU180429TM6')),
      ).toBeNull()
      expect(
        customerFor(typed('XEXX010101000'), had('XAXX010101000')),
      ).toBeNull()
    })
  })

  describe('a correction in progress', () => {
    it('offers what its stage allows, undo marked as such', () => {
      expect(
        correctionActions({ acciones: ['continuar', 'deshacer'] }),
      ).toEqual([
        {
          key: 'continuar',
          label: 'Ask for the cancellation again',
          undo: false,
        },
        { key: 'deshacer', label: 'Undo the correction', undo: true },
      ])
      expect(correctionActions({ acciones: ['revisar', 'otra'] })).toEqual([
        { key: 'revisar', label: 'Check with the SAT', undo: false },
      ])
      expect(correctionActions(null)).toEqual([])
    })
  })

  describe('the sheet and the banner', () => {
    let app
    let el
    let events

    function mount(component, props) {
      events = { done: [], mode: [], open: [], reload: [] }
      const live = reactive({ ...props })
      el = document.createElement('div')
      document.body.appendChild(el)
      app = createApp({
        render: () =>
          h(component, {
            ...live,
            onDone: (value) => events.done.push(value),
            onMode: (value) => {
              events.mode.push(value)
              live.mode = value
            },
            'onUpdate:open': (value) => events.open.push(value),
            onReload: () => events.reload.push(true),
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      return live
    }
    const settle = async () => {
      for (let i = 0; i < 6; i++) await nextTick()
      await Promise.resolve()
      await nextTick()
    }
    const sent = (method) =>
      state.call.mock.calls.filter(([name]) => name === method)
    const input = (id) => el.querySelector(`[data-testid="${id}"]`)
    function type(id, value) {
      const node = input(id)
      node.value = value
      node.dispatchEvent(
        new Event(node.tagName === 'SELECT' ? 'change' : 'input'),
      )
    }
    const confirm = () => input('factura-confirmar')

    beforeEach(() => {
      state.call.mockReset()
      state.toast.mockReset()
      state.toastError.mockReset()
      state.call.mockImplementation(async (method) => {
        if (method === `${API}acciones`) return context()
        return { stamped: true, puede: {}, correccion: null }
      })
    })
    afterEach(() => {
      app?.unmount()
      el?.remove()
    })

    it('«Corregir factura» says what it does and sends the corrected data once', async () => {
      mount(FacturaSheet, { open: true, mode: 'corregir', name: 'SINV-1' })
      await settle()
      expect(el.querySelector('h2').textContent).toBe('Correct the invoice')
      expect(el.querySelector('[data-subtitle]').textContent).toMatch(
        /this one is cancelled in the SAT/,
      )
      expect(input('factura-rfc').value).toBe('FPU180429TM6')
      type('factura-rfc', 'fpu180429tm7')
      type('factura-nombre', 'Ferretería del Puerto SA')
      await settle()
      confirm().click()
      confirm().click()
      await settle()
      expect(sent(`${API}corregir`)).toEqual([
        [
          `${API}corregir`,
          {
            name: 'SINV-1',
            customer: 'CUST-1',
            customer_name: 'Ferretería del Puerto SA',
            tax_id: 'FPU180429TM7',
            tax_regime: '601',
            zip_code: '82000',
            mx_cfdi_use: 'G03',
            mx_payment_mode: '01',
          },
        ],
      ])
      expect(state.toast).toHaveBeenCalledWith('Invoice corrected')
      expect(events.done).toHaveLength(1)
      expect(events.open).toEqual([false])
    })

    it('a correction the customer must accept says the SAT is still cancelling', async () => {
      state.call.mockImplementation(async (method) =>
        method === `${API}acciones`
          ? context()
          : { stamped: true, correccion: { etapa: 'cancelling' } },
      )
      mount(FacturaSheet, { open: true, mode: 'corregir', name: 'SINV-1' })
      await settle()
      type('factura-cp', '82010')
      await settle()
      confirm().click()
      await settle()
      expect(state.toast.mock.calls[0][0]).toMatch(/SAT is cancelling/)
    })

    it('what a field still needs shows on the first try and nothing is sent', async () => {
      mount(FacturaSheet, { open: true, mode: 'corregir', name: 'SINV-1' })
      await settle()
      expect(el.querySelectorAll('[data-error]')).toHaveLength(0)
      type('factura-cp', '820')
      await settle()
      confirm().click()
      await settle()
      expect(
        el.querySelector('[data-field="factura-cp"] [data-error]').textContent,
      ).toBe('The postal code has 5 digits.')
      expect(sent(`${API}corregir`)).toHaveLength(0)
    })

    it('a refusal stays in the sheet with what was typed', async () => {
      state.call.mockImplementation(async (method) => {
        if (method === `${API}acciones`) return context()
        throw {
          messages: [
            'Cancelación de Sales Invoice: el mes 11/2026 está <b>declarado</b>.',
          ],
        }
      })
      mount(FacturaSheet, { open: true, mode: 'corregir', name: 'SINV-1' })
      await settle()
      type('factura-nombre', 'Otro nombre')
      await settle()
      confirm().click()
      await settle()
      expect(
        el.querySelector('[data-testid="factura-error"]').textContent,
      ).toContain('el mes 11/2026 está declarado.')
      expect(input('factura-nombre').value).toBe('Otro nombre')
      expect(events.open).toEqual([])
      expect(confirm().disabled).toBe(false)
    })

    it('«Timbrar» a sale to the general public fills the rest from a known RFC', async () => {
      const blank = context({
        stamped: false,
        receptor: {
          customer: null,
          customer_name: '',
          tax_id: '',
          tax_regime: '',
          zip_code: '',
          mx_cfdi_use: '',
        },
        pago: { option: 'PUE', form: '', choices: ['*'] },
      })
      state.call.mockImplementation(async (method) => {
        if (method === `${API}acciones`) return blank
        if (method === `${API}receptor_por_rfc`)
          return {
            customer: 'CUST-9',
            customer_name: 'Ana Ruiz',
            tax_regime: '612',
            zip_code: '82140',
            mx_cfdi_use: 'G03',
          }
        return 'SINV-1'
      })
      mount(FacturaSheet, { open: true, mode: 'timbrar', name: 'SINV-1' })
      await settle()
      expect(el.querySelector('h2').textContent).toBe('Stamp the invoice')
      type('factura-rfc', 'CACX7605101P8')
      await settle()
      expect(sent(`${API}receptor_por_rfc`)[0][1]).toEqual({
        rfc: 'CACX7605101P8',
      })
      expect(input('factura-nombre').value).toBe('Ana Ruiz')
      expect(input('factura-cp').value).toBe('82140')
      confirm().click()
      await settle()
      // the way of payment is still missing: the sale's payments left it open
      expect(
        el.querySelector('[data-field="factura-forma"] [data-error]'),
      ).not.toBeNull()
      type('factura-forma', '04')
      await settle()
      confirm().click()
      await settle()
      const stamp = sent(
        'erpnext_mexico_compliance.overrides.sales_invoice.stamp_with_review',
      )
      expect(stamp).toHaveLength(1)
      expect(stamp[0][1]).toEqual({
        invoice_name: 'SINV-1',
        customer: 'CUST-9',
        customer_name: 'Ana Ruiz',
        tax_id: 'CACX7605101P8',
        tax_regime: '612',
        zip_code: '82140',
        mx_cfdi_use: 'G03',
        mx_payment_mode: '04',
        mx_payment_option: 'PUE',
        mx_return_relationship: null,
      })
      expect(state.toast).toHaveBeenCalledWith('Invoice stamped')
    })

    it('a credit note says what it returns when it is stamped', async () => {
      state.call.mockImplementation(async (method) =>
        method === `${API}acciones`
          ? context({
              stamped: false,
              relacion: {
                value: '03',
                options: [
                  { value: '03', label: 'El cliente devolvió la mercancía' },
                  {
                    value: '01',
                    label: 'Descuento o ajuste, sin devolver mercancía',
                  },
                ],
              },
            })
          : 'SINV-RET-1',
      )
      mount(FacturaSheet, { open: true, mode: 'timbrar', name: 'SINV-RET-1' })
      await settle()
      expect(input('factura-relacion').value).toBe('03')
      type('factura-relacion', '01')
      await settle()
      confirm().click()
      await settle()
      expect(
        sent(
          'erpnext_mexico_compliance.overrides.sales_invoice.stamp_with_review',
        )[0][1].mx_return_relationship,
      ).toBe('01')
    })

    it('«Cancelar» asks why in plain words and waits for a reason', async () => {
      mount(FacturaSheet, {
        open: true,
        mode: 'cancelar',
        name: 'SINV-1',
        cfdi: { puede: { corregir: true } },
      })
      await settle()
      const reasons = [...el.querySelectorAll('[role="radio"]')]
      expect(reasons.map((r) => r.textContent.trim())).toEqual([
        'La venta no se hizo',
        'Tiene un error y no se va a rehacer',
      ])
      expect(el.textContent).not.toMatch(/\b0[1-4]\b/)
      expect(confirm().disabled).toBe(true)
      reasons[0].click()
      await settle()
      expect(reasons[0].getAttribute('aria-checked')).toBe('true')
      confirm().click()
      await settle()
      expect(sent(`${API}cancelar`)).toEqual([
        [`${API}cancelar`, { name: 'SINV-1', motivo: '03' }],
      ])
      expect(state.toast).toHaveBeenCalledWith('Cancellation requested')
    })

    it('a mistake that is redone goes to «Corregir factura», for who may correct', async () => {
      const live = mount(FacturaSheet, {
        open: true,
        mode: 'cancelar',
        name: 'SINV-1',
        cfdi: { puede: { corregir: true } },
      })
      await settle()
      input('factura-ir-a-corregir').click()
      await settle()
      expect(events.mode).toEqual(['corregir'])
      expect(el.querySelector('h2').textContent).toBe('Correct the invoice')
      expect(sent(`${API}cancelar`)).toHaveLength(0)
      live.cfdi = { puede: { corregir: false } }
      live.mode = 'cancelar'
      await settle()
      expect(input('factura-ir-a-corregir')).toBeNull()
    })

    it('«Cancelar» says what the chosen reason does before it is confirmed', async () => {
      mount(FacturaSheet, { open: true, mode: 'cancelar', name: 'SINV-1' })
      await settle()
      const notice = () => input('factura-consecuencia')
      const reason = (code) => el.querySelector(`[data-motivo="${code}"]`)
      expect(notice()).toBeNull()
      expect(confirm().textContent.trim()).toBe('Cancel the invoice')

      reason('02').click()
      await settle()
      expect(notice().getAttribute('data-alcance')).toBe('timbre')
      expect(notice().getAttribute('role')).toBe('status')
      expect(notice().textContent.trim()).toBe(
        'Only the invoice is cancelled in the SAT. The sale stays recorded, with its stock and its books.',
      )
      expect(confirm().textContent.trim()).toBe('Cancel the invoice')

      reason('03').click()
      await settle()
      expect(notice().getAttribute('data-alcance')).toBe('venta')
      expect(notice().textContent.trim()).toBe(
        'The sale is cancelled too: its goods go back to stock and its books are reversed.',
      )
      expect(confirm().textContent.trim()).toBe(
        'Cancel the invoice and the sale',
      )
      confirm().click()
      await settle()
      expect(sent(`${API}cancelar`)).toEqual([
        [`${API}cancelar`, { name: 'SINV-1', motivo: '03' }],
      ])
    })

    it('a global invoice’s own reason cancels only the invoice, and a reason the server does not explain shows no notice', async () => {
      state.call.mockImplementation(async (method) =>
        method === `${API}acciones`
          ? context({
              motivos: [
                { code: '04', label: 'Una de sus ventas se facturó aparte' },
                {
                  code: '02',
                  label: 'Tiene un error y no se va a rehacer',
                  alcance: 'timbre',
                },
              ],
            })
          : { stamped: true, puede: {} },
      )
      mount(FacturaSheet, { open: true, mode: 'cancelar', name: 'SINV-1' })
      await settle()
      el.querySelector('[data-motivo="04"]').click()
      await settle()
      expect(input('factura-consecuencia')).toBeNull()
      el.querySelector('[data-motivo="02"]').click()
      await settle()
      expect(input('factura-consecuencia').getAttribute('data-alcance')).toBe(
        'timbre',
      )
    })

    it('a correction that fails after its corrected invoice was issued reads the ticket again and hands over to it', async () => {
      const late =
        'La factura corregida ya se emitió, pero no se pudo pedir la cancelación de la original.'
      state.call.mockImplementation(async (method) => {
        if (method === `${API}acciones`) return context()
        throw { messages: [late] }
      })
      const live = mount(FacturaSheet, {
        open: true,
        mode: 'corregir',
        name: 'SINV-1',
        cfdi: { puede: { corregir: true }, correccion: null },
      })
      await settle()
      type('factura-nombre', 'Otro nombre')
      await settle()
      confirm().click()
      await settle()
      expect(events.reload).toHaveLength(1)
      expect(events.done).toHaveLength(0)
      expect(events.open).toEqual([])
      expect(
        el.querySelector('[data-testid="factura-error"]').textContent,
      ).toContain(late)
      // the ticket came back with the correction waiting: its banner takes over
      live.cfdi = {
        puede: {},
        correccion: {
          etapa: 'substitute',
          acciones: ['continuar', 'deshacer'],
        },
      }
      await settle()
      expect(events.open).toEqual([false])
      expect(state.toastError).toHaveBeenCalledWith(late)
    })

    it('a correction refused before anything was issued reads the ticket and keeps the form open', async () => {
      state.call.mockImplementation(async (method) => {
        if (method === `${API}acciones`) return context()
        throw { messages: ['El mes en curso ya está cerrado.'] }
      })
      const live = mount(FacturaSheet, {
        open: true,
        mode: 'corregir',
        name: 'SINV-1',
        cfdi: { puede: { corregir: true }, correccion: null },
      })
      await settle()
      type('factura-cp', '82010')
      await settle()
      confirm().click()
      await settle()
      expect(events.reload).toHaveLength(1)
      live.cfdi = { puede: { corregir: true }, correccion: null }
      await settle()
      expect(events.open).toEqual([])
      expect(state.toastError).not.toHaveBeenCalled()
      expect(input('factura-cp').value).toBe('82010')
    })

    it('a failed cancel or resend does not read the ticket again', async () => {
      state.call.mockImplementation(async (method) => {
        if (method === `${API}acciones`) return context()
        throw { messages: ['El SAT no respondió.'] }
      })
      mount(FacturaSheet, { open: true, mode: 'cancelar', name: 'SINV-1' })
      await settle()
      el.querySelector('[data-motivo="02"]').click()
      await settle()
      confirm().click()
      await settle()
      expect(events.reload).toHaveLength(0)
      expect(
        el.querySelector('[data-testid="factura-error"]').textContent,
      ).toContain('El SAT no respondió.')
    })

    it('correcting to or from a generic RFC leaves the customer to the server', async () => {
      mount(FacturaSheet, { open: true, mode: 'corregir', name: 'SINV-1' })
      await settle()
      type('factura-rfc', 'XAXX010101000')
      await settle()
      type('factura-uso', 'S01')
      await settle()
      confirm().click()
      await settle()
      const sentData = sent(`${API}corregir`)[0][1]
      expect(sentData.customer).toBeNull()
      expect(sentData.tax_id).toBe('XAXX010101000')
      expect(sent(`${API}receptor_por_rfc`)).toHaveLength(0)
    })

    it('«Timbrar» a walk-in sale with a real RFC does not send the walk-in customer, and a generic RFC is not looked up', async () => {
      const walkIn = context({
        stamped: false,
        receptor: {
          customer: 'MOSTRADOR',
          customer_name: 'Cliente de mostrador',
          tax_id: 'XAXX010101000',
          tax_regime: '',
          zip_code: '82000',
          mx_cfdi_use: 'S01',
        },
      })
      state.call.mockImplementation(async (method) =>
        method === `${API}acciones` ? walkIn : 'SINV-1',
      )
      mount(FacturaSheet, { open: true, mode: 'timbrar', name: 'SINV-1' })
      await settle()
      type('factura-rfc', 'FPU180429TM6')
      type('factura-nombre', 'Ferretería del Puerto')
      await settle()
      type('factura-regimen', '601')
      await settle()
      type('factura-uso', 'G03')
      await settle()
      confirm().click()
      await settle()
      const stamp = sent(
        'erpnext_mexico_compliance.overrides.sales_invoice.stamp_with_review',
      )
      expect(stamp).toHaveLength(1)
      expect(stamp[0][1].customer).toBeNull()
      expect(stamp[0][1].tax_id).toBe('FPU180429TM6')
      expect(sent(`${API}receptor_por_rfc`)).toHaveLength(0)
    })

    it('«Reenviar» starts from the customer’s mail and sends to the one typed', async () => {
      mount(FacturaSheet, { open: true, mode: 'reenviar', name: 'SINV-1' })
      await settle()
      expect(input('factura-correo').value).toBe(
        'compras@ferreteria.example.com',
      )
      type('factura-correo', 'no es un correo')
      await settle()
      confirm().click()
      await settle()
      expect(sent(`${API}enviar_por_correo`)).toHaveLength(0)
      type('factura-correo', ' ana@example.com ')
      await settle()
      confirm().click()
      await settle()
      expect(sent(`${API}enviar_por_correo`)[0][1]).toEqual({
        name: 'SINV-1',
        email: 'ana@example.com',
      })
    })

    it('an invoice that cannot be read offers to try again', async () => {
      state.call.mockRejectedValueOnce({
        messages: ['No tienes permiso para ver esta venta.'],
      })
      mount(FacturaSheet, { open: true, mode: 'cancelar', name: 'SINV-1' })
      await settle()
      expect(el.querySelector('[role="alert"]').textContent).toContain(
        'No tienes permiso para ver esta venta.',
      )
      expect(confirm()).toBeNull()
      el.querySelector('[role="alert"] button').click()
      await settle()
      expect(el.querySelectorAll('[role="radio"]')).toHaveLength(2)
    })

    it('a rejected correction says why and offers to ask again or undo, undo in two taps', async () => {
      state.call.mockResolvedValue({ stamped: true, correccion: null })
      mount(FacturaCorreccion, {
        name: 'SINV-1',
        correction: {
          etapa: 'rejected',
          mensaje: 'No se aceptó cancelar la factura original.',
          acciones: ['continuar', 'deshacer'],
          error: null,
        },
      })
      await settle()
      expect(el.textContent).toContain(
        'No se aceptó cancelar la factura original.',
      )
      el.querySelector('[data-accion="deshacer"]').click()
      await settle()
      expect(state.call).not.toHaveBeenCalled()
      el.querySelector('[data-testid="factura-deshacer-si"]').click()
      await settle()
      expect(state.call.mock.calls).toEqual([
        [`${API}deshacer_correccion`, { name: 'SINV-1' }],
      ])
      expect(events.done).toHaveLength(1)
      el.querySelector('[data-accion="continuar"]').click()
      await settle()
      expect(state.call.mock.calls[1]).toEqual([
        `${API}continuar_correccion`,
        { name: 'SINV-1' },
      ])
    })

    it('a correction that only waits offers to check, and a refusal stays on the banner', async () => {
      state.call.mockRejectedValue({ messages: ['El SAT no respondió.'] })
      mount(FacturaCorreccion, {
        name: 'SINV-1',
        correction: {
          etapa: 'cancelling',
          mensaje: 'El SAT espera a tu cliente.',
          acciones: ['revisar'],
        },
      })
      await settle()
      expect(
        [...el.querySelectorAll('button')].map((b) => b.textContent.trim()),
      ).toEqual(['Check with the SAT'])
      el.querySelector('[data-accion="revisar"]').click()
      await settle()
      expect(el.querySelector('[role="alert"]').textContent).toContain(
        'El SAT no respondió.',
      )
      expect(events.done).toHaveLength(0)
    })
  })

  describe('the ticket page', () => {
    it('reads the ticket again when the sheet asks, as it does after a change', () => {
      const here = dirname(fileURLToPath(import.meta.url))
      const page = readFileSync(
        resolve(here, '../../src/pages/ResultadosDocumento.vue'),
        'utf8',
      )
      const sheet = page.match(/<FacturaSheet[\s\S]*?\/>/)[0]
      expect(sheet).toContain('@done="reload"')
      expect(sheet).toContain('@reload="reload"')
      expect(sheet).toContain(':cfdi="doc?.cfdi || null"')
    })
  })

  describe('es.po', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
    const read = (file) =>
      readFileSync(resolve(here, '../../src/components/factura', file), 'utf8')

    it('translates every string of the invoice sheet and banner', () => {
      const text = ['factura.js', 'FacturaSheet.vue', 'FacturaCorreccion.vue']
        .map(read)
        .join('\n')
      const keys = new Set([
        ...[...text.matchAll(/\bt\(\s*'([^']+)'/g)].map((m) => m[1]),
        ...[...text.matchAll(/__\(\s*'([^']+)',\s*null,\s*CTX/g)].map(
          (m) => m[1],
        ),
      ])
      expect(keys.size).toBeGreaterThan(30)
      for (const key of keys)
        expect(po, key).toContain(`msgctxt "Factura"\nmsgid "${key}"\nmsgstr "`)
    })
  })
})
