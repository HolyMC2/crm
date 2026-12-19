// Payment proofs customers send by chat (doco comprobantes_pago): the check
// card in each of its states, what a tap sends, what it shows at the tap and
// when the server answers, refuses or never answers, the sheet drawn from what
// the thread carried, and the thread's chip words;
// the deposit card (doco depositos): whose a deposit is, answered at the tap,
// and the owner's rule's booking undone from either card; and the review
// cards (doco revisiones): a party's context and the «Reglas de aplicación»
// sheet's words and its undo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, shallowRef } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn(), toast: vi.fn() }))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    toast: { error: (...args) => state.toast(...args) },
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
              type: 'button',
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
  return {
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (p, { slots }) =>
        () =>
          p.open ? h('div', [slots.default?.(), slots.actions?.()]) : null,
    },
    ChipGroup: { setup: () => () => null },
    Switch: {
      props: ['modelValue', 'label'],
      setup: (p) => () => h('span', p.label),
    },
    chipClass: () => 'chip',
    StatusChip: {
      props: ['label', 'tone'],
      setup:
        (p, { attrs }) =>
        () =>
          h('span', { ...attrs, 'data-tone': p.tone }, p.label),
    },
    Field: {
      props: ['modelValue', 'label', 'type', 'options'],
      emits: ['update:modelValue'],
      setup:
        (p, { attrs, emit }) =>
        () =>
          p.type === 'select'
            ? h(
                'select',
                {
                  ...attrs,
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
    },
  }
})

// The customer search: a box that picks what the test types.
vi.mock('@/components/ajustes/AjustesLink.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['modelValue', 'doctype', 'label', 'required'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit }) =>
        () =>
          h('input', {
            'data-test-customer-link': p.doctype,
            value: p.modelValue,
            onChange: (e) => emit('update:modelValue', e.target.value),
          }),
    },
  }
})

import ProofCheckCard from '@/components/doco/inbox/ProofCheckCard.vue'
import ProofSheet from '@/components/doco/inbox/ProofSheet.vue'
import { proofTaps } from '@/components/doco/inbox/mediaTaps'
import DepositoCard from '@/components/dinero/DepositoCard.vue'
import DepositosReglasSheet from '@/components/dinero/DepositosReglasSheet.vue'
import ContextoParte from '@/components/revisiones/ContextoParte.vue'
import { destino } from '@/components/revisiones/contexto'
import {
  aplicadaTexto,
  reglaLabel,
  revisoresCambiados,
} from '@/components/dinero/depositos'
import {
  candidatoTexto,
  lecturaChip,
  pideCuenta,
  preseleccion,
  saldoAFavor,
  siLabel,
} from '@/components/doco/inbox/proofs'

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

// The taps' store outlives a card; each case starts with none on its way.
function forgetTaps() {
  for (const map of [proofTaps.saving, proofTaps.refused, proofTaps.answers])
    map.clear()
}

const refusal = (message) =>
  Object.assign(new Error('refused'), {
    exc_type: 'ValidationError',
    messages: [message],
  })

const POR_REVISAR = {
  name: 'CPG-2026-00001',
  estado: 'Por revisar',
  monto: 600,
  moneda: 'MXN',
  fecha: '2026-12-04',
  hora: '18:40',
  banco_emisor: 'BBVA',
  cliente: { customer: 'CARLOS PRAGA', nombre: 'Carlos Praga' },
  telefono: '•4567',
  avisos: [],
  banco: { estado: 'Sin evidencia', prueba: false },
  candidatos: [
    {
      doctype: 'POS Invoice',
      name: 'ACC-PSINV-1',
      label: 'ACC-PSINV-1',
      debe: 600,
      moneda: 'MXN',
      como: 'solo_prueba',
      razones: ['monto_exacto'],
    },
    {
      doctype: 'Repair Order',
      name: 'RO-00745',
      label: 'RO-00745 · Moto G24',
      debe: 900,
      moneda: 'MXN',
      como: 'anticipo',
      razones: [],
    },
  ],
  cuentas: [
    { name: 'BBVA', account_name: 'BBVA Débito' },
    { name: 'MP', account_name: 'Mercado Pago' },
  ],
  textos_rechazo: {
    no_en_banco: 'No aparece en nuestra cuenta.',
    otra_cuenta: 'Se envió a otra cuenta.',
    otro_monto: 'El monto no coincide.',
    no_es_del_cliente: 'No corresponde.',
  },
  puede_decidir: true,
  texto_confirmacion: '',
}

describe('the proofs helpers', () => {
  it('says what the person attests', () => {
    expect(siLabel({ banco: { prueba: true } })).toBe('Sí, es su pago')
    expect(siLabel({ banco: { prueba: false } })).toBe(
      'Ya lo vi en el banco: es su pago',
    )
    const aFavor = { como: 'saldo_a_favor' }
    expect(siLabel({ banco: { prueba: true } }, aFavor)).toBe(
      'Sí, es su pago: queda a favor',
    )
    expect(siLabel({ banco: { prueba: false } }, aFavor)).toBe(
      'Ya lo vi en el banco: queda a favor',
    )
  })

  it('offers «Saldo a favor» only once the proof has a customer', () => {
    expect(saldoAFavor({ cliente: { customer: '' } })).toBeNull()
    expect(saldoAFavor(POR_REVISAR)).toMatchObject({
      doctype: 'Customer',
      name: 'CARLOS PRAGA',
      como: 'saldo_a_favor',
    })
  })

  it('preselects only a candidate of the same amount', () => {
    expect(preseleccion(POR_REVISAR)).toBe(
      'POS Invoice|ACC-PSINV-1|solo_prueba',
    )
    expect(
      preseleccion({ candidatos: [{ ...POR_REVISAR.candidatos[1] }] }),
    ).toBe('')
  })

  it('words a candidate with its reasons', () => {
    expect(candidatoTexto(POR_REVISAR.candidatos[0])).toBe(
      'Prueba de la venta, mismo monto',
    )
  })

  it('asks for the account only when money is booked and nothing names it', () => {
    const anticipo = POR_REVISAR.candidatos[1]
    expect(pideCuenta(POR_REVISAR, anticipo)).toBe(true)
    expect(pideCuenta(POR_REVISAR, POR_REVISAR.candidatos[0])).toBe(false)
    expect(
      pideCuenta(
        { ...POR_REVISAR, banco: { transferencia: 'TRF-1' } },
        anticipo,
      ),
    ).toBe(false)
  })

  it('words the thread chip for each reading state', () => {
    expect(lecturaChip({ doco_lectura_estado: 'Pendiente' }).text).toBe(
      'Leyendo…',
    )
    expect(lecturaChip({ media_state: 'Omitido:linea' }).text).toBe('Sin leer')
    expect(
      lecturaChip({
        doco_lectura_estado: 'Listo',
        doco_lectura_tipo: 'comprobante_pago',
        doco_lectura: 'comprobante de pago, $600.00',
      }),
    ).toEqual({
      text: 'comprobante de pago, $600.00',
      proof: true,
      propuesta: false,
    })
    // a device photo an app proposed something with opens that proposal
    expect(
      lecturaChip({
        media_state: 'Listo',
        media_kind: 'foto_equipo',
        media_label: 'Foto del equipo: pantalla estrellada — orden RO-00745',
        media_proposal: true,
      }),
    ).toEqual({
      text: 'Foto del equipo: pantalla estrellada — orden RO-00745',
      proof: false,
      propuesta: true,
    })
    expect(lecturaChip({})).toBeNull()
  })
})

describe('the check card', () => {
  let host, app, shown
  function mount(p) {
    const proof = shallowRef({ ...p })
    shown = proof
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      render: () =>
        h(ProofCheckCard, {
          proof: proof.value,
          'onUpdate:proof': (next) => (proof.value = next),
        }),
    })
    app.mount(host)
  }
  beforeEach(() => {
    state.call.mockReset()
    state.toast.mockReset()
    forgetTaps()
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  it('waiting: the matching sale is chosen and «Sí» proves it with no money', async () => {
    mount(POR_REVISAR)
    await flush()
    const si = host.querySelector('[data-proof-si]')
    expect(si.textContent).toBe('Ya lo vi en el banco: es su pago')
    expect(si.disabled).toBe(false)
    expect(
      host
        .querySelector('[data-proof-candidato="ACC-PSINV-1"]')
        .getAttribute('aria-checked'),
    ).toBe('true')
    state.call.mockResolvedValue({ ...POR_REVISAR, estado: 'Confirmado' })
    si.click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.comprobantes_pago.api.decidir',
      expect.objectContaining({
        name: 'CPG-2026-00001',
        accion: 'si',
        doctype: 'POS Invoice',
        docname: 'ACC-PSINV-1',
        como: 'solo_prueba',
      }),
    )
    expect(state.call.mock.calls[0][1].bank_account).toBeUndefined()
  })

  it('an anticipo with two accounts waits for the account', async () => {
    mount(POR_REVISAR)
    await flush()
    host.querySelector('[data-proof-candidato="RO-00745"]').click()
    await flush()
    expect(host.querySelector('[data-proof-si]').disabled).toBe(true)
    const select = host.querySelector('[data-proof-cuenta]')
    select.value = 'BBVA'
    select.dispatchEvent(new Event('change'))
    await flush()
    expect(host.querySelector('[data-proof-si]').disabled).toBe(false)
  })

  it('bank proven: «Sí, es su pago»', async () => {
    mount({ ...POR_REVISAR, banco: { estado: 'Banxico: llegó', prueba: true } })
    await flush()
    expect(host.querySelector('[data-proof-si]').textContent).toBe(
      'Sí, es su pago',
    )
    expect(host.querySelector('[data-proof-banco]').textContent).toBe(
      'Banxico: llegó',
    )
  })

  it('«No coincide» needs a reason and sends its text', async () => {
    mount(POR_REVISAR)
    await flush()
    host.querySelector('[data-proof-no]').click()
    await flush()
    expect(host.querySelector('[data-proof-no-confirmar]').disabled).toBe(true)
    host.querySelector('[data-proof-motivo="otro_monto"]').click()
    await flush()
    state.call.mockResolvedValue({ ...POR_REVISAR, estado: 'No coincide' })
    host.querySelector('[data-proof-no-confirmar]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.comprobantes_pago.api.decidir',
      expect.objectContaining({
        accion: 'no',
        motivo: 'otro_monto',
        texto: 'El monto no coincide.',
      }),
    )
  })

  it('a proof with no amount cannot be confirmed and says why', async () => {
    mount({ ...POR_REVISAR, monto: 0 })
    await flush()
    expect(host.querySelector('[data-proof-si]').disabled).toBe(true)
    expect(host.textContent).toContain('Escribe el monto')
  })

  it('confirmed: shows who decided and what it paid, no buttons', async () => {
    mount({
      ...POR_REVISAR,
      estado: 'Confirmado',
      puede_decidir: false,
      revisado_por: 'Ana López',
      destino: { doctype: 'Sales Invoice', name: 'ACC-SINV-1' },
      cliente_avisado: 'confirmacion',
    })
    await flush()
    expect(host.querySelector('[data-proof-si]')).toBeNull()
    expect(host.querySelector('[data-proof-decidido]').textContent).toContain(
      'Ana López pagó ACC-SINV-1',
    )
    expect(host.querySelector('[data-proof-avisado]').textContent).toBe(
      'Ya se le confirmó',
    )
    expect(host.querySelector('[data-proof-estado]').dataset.tone).toBe(
      'success',
    )
  })

  it('duplicate and backfilled proofs say so', async () => {
    mount({
      ...POR_REVISAR,
      estado: 'Duplicado',
      puede_decidir: false,
      duplicado_de: 'CPG-2026-00000',
      backfill: true,
    })
    await flush()
    expect(host.querySelector('[data-proof-estado]').textContent).toBe(
      'Repetido',
    )
    expect(host.querySelector('[data-proof-decidido]').textContent).toContain(
      'CPG-2026-00000',
    )
    expect(host.querySelector('[data-proof-backfill]')).not.toBeNull()
  })

  it('«Saldo a favor» is booked only when picked, with its own words', async () => {
    mount(POR_REVISAR)
    await flush()
    const option = host.querySelector('[data-proof-como="saldo_a_favor"]')
    expect(option.getAttribute('aria-checked')).toBe('false')
    option.click()
    await flush()
    const si = host.querySelector('[data-proof-si]')
    expect(si.textContent).toBe('Ya lo vi en el banco: queda a favor')
    // two accounts and nothing names one: the account first
    expect(si.disabled).toBe(true)
    const select = host.querySelector('[data-proof-cuenta]')
    select.value = 'BBVA'
    select.dispatchEvent(new Event('change'))
    await flush()
    state.call.mockResolvedValue({ ...POR_REVISAR, estado: 'Confirmado' })
    host.querySelector('[data-proof-si]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.comprobantes_pago.api.decidir',
      expect.objectContaining({
        accion: 'si',
        doctype: 'Customer',
        docname: 'CARLOS PRAGA',
        como: 'saldo_a_favor',
        bank_account: 'BBVA',
      }),
    )
  })

  it('a proof from nobody known: the person picks the customer, then what it pays', async () => {
    mount({
      ...POR_REVISAR,
      cliente: { customer: '', nombre: '' },
      candidatos: [],
    })
    await flush()
    expect(
      host.querySelector('[data-proof-sin-candidatos]').textContent,
    ).toContain('Elige de qué cliente es')
    expect(host.querySelector('[data-proof-candidatos]')).toBeNull()
    expect(host.querySelector('[data-proof-si]').disabled).toBe(true)
    host.querySelector('[data-proof-cambiar-cliente]').click()
    // the search loads when the person opens it
    const box = await vi.waitFor(() => {
      const found = host.querySelector('[data-test-customer-link="Customer"]')
      if (!found) throw new Error('not loaded yet')
      return found
    })
    state.call.mockResolvedValue({ ...POR_REVISAR })
    box.value = 'CARLOS PRAGA'
    box.dispatchEvent(new Event('change'))
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.comprobantes_pago.api.corregir',
      { name: 'CPG-2026-00001', customer: 'CARLOS PRAGA' },
    )
    // the card shows the customer's balances again, the matching sale chosen
    await flush()
    expect(
      host
        .querySelector('[data-proof-candidato="ACC-PSINV-1"]')
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(
      host.querySelector('[data-proof-como="saldo_a_favor"]'),
    ).not.toBeNull()
  })

  it('a refusal stays on the card', async () => {
    mount(POR_REVISAR)
    await flush()
    state.call.mockImplementation(async () => {
      throw Object.assign(new Error('refused'), {
        messages: ['Solo quien revisa los comprobantes decide.'],
      })
    })
    host.querySelector('[data-proof-no-es]').click()
    await flush()
    expect(host.querySelector('[role="alert"]').textContent).toContain(
      'Solo quien revisa',
    )
  })

  const CONFIRMADO = {
    ...POR_REVISAR,
    estado: 'Confirmado',
    puede_decidir: false,
    revisado_por: 'Ana López',
    destino: { doctype: 'POS Invoice', name: 'ACC-PSINV-1' },
  }

  it('«Sí» answers at the tap with «Confirmando…»; what it booked only from the server', async () => {
    let answer
    state.call.mockImplementation(() => new Promise((r) => (answer = r)))
    mount(POR_REVISAR)
    await flush()
    host.querySelector('[data-proof-si]').click()
    await nextTick()
    expect(
      host.querySelector('[data-proof-pendiente]').textContent.trim(),
    ).toBe('Confirmando…')
    expect(host.querySelector('[data-proof-si]')).toBeNull()
    expect(host.querySelector('[data-proof-no]')).toBeNull()
    expect(host.querySelector('[data-proof-decidido]')).toBeNull()
    // the server still says «Por revisar»: nothing paid or told is claimed
    expect(host.querySelector('[data-proof-estado]').textContent).toBe(
      'Por revisar',
    )
    answer(CONFIRMADO)
    await flush()
    expect(host.querySelector('[data-proof-pendiente]')).toBeNull()
    expect(host.querySelector('[data-proof-decidido]').textContent).toContain(
      'Ana López pagó ACC-PSINV-1',
    )
    expect(state.call).toHaveBeenCalledTimes(1)
  })

  it('«No coincide» and «No es comprobante» say what they mark until the answer', async () => {
    const held = []
    state.call.mockImplementation(() => new Promise((r) => held.push(r)))
    mount(POR_REVISAR)
    await flush()
    host.querySelector('[data-proof-no]').click()
    await flush()
    host.querySelector('[data-proof-motivo="otro_monto"]').click()
    await flush()
    host.querySelector('[data-proof-no-confirmar]').click()
    await nextTick()
    expect(
      host.querySelector('[data-proof-pendiente]').textContent.trim(),
    ).toBe('Marcando que no coincide…')
    app.unmount()
    host.remove()
    forgetTaps()
    mount({ ...POR_REVISAR, name: 'CPG-2026-00002' })
    await flush()
    host.querySelector('[data-proof-no-es]').click()
    await nextTick()
    expect(
      host.querySelector('[data-proof-pendiente]').textContent.trim(),
    ).toBe('Marcando que no es comprobante…')
    // the tab's one queue goes on with the next case
    for (const answer of held.splice(0)) answer({ ...POR_REVISAR })
    await flush()
    for (const answer of held.splice(0)) answer({ ...POR_REVISAR })
    await flush()
  })

  it('a card closed before a refusal comes back with the reason and the choice as it was', async () => {
    let refuse
    state.call.mockImplementation(
      () => new Promise((_, reject) => (refuse = reject)),
    )
    mount(POR_REVISAR)
    await flush()
    host.querySelector('[data-proof-candidato="RO-00745"]').click()
    await flush()
    const select = host.querySelector('[data-proof-cuenta]')
    select.value = 'MP'
    select.dispatchEvent(new Event('change'))
    await flush()
    host.querySelector('[data-proof-si]').click()
    await nextTick()
    // the sheet closes while it saves
    app.unmount()
    host.remove()
    refuse(refusal('Ese anticipo ya se pagó con otro comprobante.'))
    await flush()
    // nobody sees the card: the reason is a toast
    expect(state.toast).toHaveBeenCalledWith(
      'Ese anticipo ya se pagó con otro comprobante.',
    )
    mount(POR_REVISAR)
    await flush()
    expect(host.querySelector('[role="alert"]').textContent).toContain(
      'Ese anticipo ya se pagó',
    )
    expect(
      host
        .querySelector('[data-proof-candidato="RO-00745"]')
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(host.querySelector('[data-proof-cuenta]').value).toBe('MP')
    expect(host.querySelector('[data-proof-si]').disabled).toBe(false)
  })

  it('a refused decision is not an error in «Corregir», and a saved correction drops it', async () => {
    state.call.mockImplementation(async () => {
      throw refusal('Ese anticipo ya se pagó con otro comprobante.')
    })
    mount(POR_REVISAR)
    await flush()
    host.querySelector('[data-proof-candidato="RO-00745"]').click()
    await flush()
    const select = host.querySelector('[data-proof-cuenta]')
    select.value = 'MP'
    select.dispatchEvent(new Event('change'))
    await flush()
    host.querySelector('[data-proof-si]').click()
    await flush()
    expect(host.querySelector('[data-proof-problema]').textContent).toContain(
      'Ese anticipo ya se pagó',
    )
    host.querySelector('[data-proof-abrir-corregir]').click()
    await flush()
    expect(
      host.querySelector('[data-proof-corregir] [role="alert"]'),
    ).toBeNull()
    state.call.mockReset()
    state.call.mockResolvedValue({ ...POR_REVISAR, monto: 650 })
    host.querySelector('[data-proof-guardar-correccion]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.comprobantes_pago.api.corregir',
      expect.objectContaining({ name: 'CPG-2026-00001' }),
    )
    expect(host.querySelector('[data-proof-corregir]')).toBeNull()
    expect(host.querySelector('[data-proof-si]')).not.toBeNull()
    expect(host.querySelector('[data-proof-problema]')).toBeNull()
    // a card opened again starts from the corrected proof, not the refused choice
    app.unmount()
    host.remove()
    mount(POR_REVISAR)
    await flush()
    expect(host.querySelector('[data-proof-problema]')).toBeNull()
    expect(
      host
        .querySelector('[data-proof-candidato="RO-00745"]')
        .getAttribute('aria-checked'),
    ).toBe('false')
  })

  it('a card closed while it saves shows «Confirmando…» when it opens again', async () => {
    let answer
    state.call.mockImplementation(() => new Promise((r) => (answer = r)))
    mount(POR_REVISAR)
    await flush()
    host.querySelector('[data-proof-si]').click()
    await nextTick()
    app.unmount()
    host.remove()
    mount(POR_REVISAR)
    await flush()
    expect(host.querySelector('[data-proof-pendiente]')).not.toBeNull()
    expect(host.querySelector('[data-proof-si]')).toBeNull()
    answer(CONFIRMADO)
    await flush()
    expect(shown.value.estado).toBe('Confirmado')
  })

  it('a lost answer reads the proof again before anything shows as refused', async () => {
    state.call.mockImplementation(async (method) => {
      if (method.endsWith('.decidir')) throw new TypeError('Failed to fetch')
      return CONFIRMADO
    })
    mount(POR_REVISAR)
    await flush()
    host.querySelector('[data-proof-si]').click()
    await flush()
    expect(state.call.mock.calls.map((c) => c[0])).toEqual([
      'doco.docoutils.comprobantes_pago.api.decidir',
      'doco.docoutils.comprobantes_pago.api.ver',
    ])
    // the server kept it: the answer is the proof as it is, no refusal
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(host.querySelector('[data-proof-decidido]').textContent).toContain(
      'Ana López pagó ACC-PSINV-1',
    )
  })

  it('a lost answer the server never kept asks for another tap', async () => {
    state.call.mockImplementation(async (method) => {
      if (method.endsWith('.decidir')) throw new TypeError('Failed to fetch')
      return POR_REVISAR
    })
    mount(POR_REVISAR)
    await flush()
    host.querySelector('[data-proof-si]').click()
    await flush()
    expect(host.querySelector('[role="alert"]').textContent).toBe(
      'No se pudo. Intenta otra vez.',
    )
    expect(host.querySelector('[data-proof-si]').disabled).toBe(false)
  })
})

describe('the proof sheet', () => {
  let host, app
  beforeEach(() => {
    state.call.mockReset()
    forgetTaps()
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })
  function mount(props) {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(ProofSheet, { open: true, ...props }) })
    app.mount(host)
  }

  it('opened on a proof this tab answered before, tells its host nothing new', async () => {
    const decidido = vi.fn()
    const CONFIRMADO = {
      ...POR_REVISAR,
      estado: 'Confirmado',
      puede_decidir: false,
    }
    proofTaps.answers.set(POR_REVISAR.name, { record: CONFIRMADO, at: 1 })
    state.call.mockResolvedValue(CONFIRMADO)
    // the list's sheet waits mounted and closed, then opens on that proof
    const open = ref(false)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      render: () =>
        h(ProofSheet, {
          open: open.value,
          name: POR_REVISAR.name,
          onDecidido: decidido,
        }),
    })
    app.mount(host)
    await flush()
    open.value = true
    await flush()
    expect(host.querySelector('[data-proof-estado]').textContent).toBe(
      'Confirmado',
    )
    expect(decidido).not.toHaveBeenCalled()
  })

  it('opens drawn from what the thread carried, read again behind it', async () => {
    let read
    state.call.mockImplementation(() => new Promise((r) => (read = r)))
    mount({
      mensaje: { doctype: 'WhatsApp Message', name: 'wa-1' },
      carried: POR_REVISAR,
    })
    await nextTick()
    expect(host.textContent).not.toContain('Cargando')
    expect(host.querySelector('[data-proof-si]').disabled).toBe(false)
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.comprobantes_pago.api.ver',
      { name: 'CPG-2026-00001' },
    )
    // someone else decided it meanwhile: the read draws what changed
    read({ ...POR_REVISAR, monto: 650 })
    await flush()
    expect(host.querySelector('.num').textContent).toContain('650')
  })

  it('a decision answered while the read was on its way is not undone by that read', async () => {
    const reads = []
    state.call.mockImplementation(
      (method) =>
        new Promise((r) =>
          method.endsWith('.ver')
            ? reads.push(r)
            : r({
                ...POR_REVISAR,
                estado: 'Confirmado',
                puede_decidir: false,
                revisado_por: 'Ana López',
                destino: { doctype: 'POS Invoice', name: 'ACC-PSINV-1' },
              }),
        ),
    )
    mount({
      mensaje: { doctype: 'WhatsApp Message', name: 'wa-1' },
      carried: POR_REVISAR,
    })
    await nextTick()
    host.querySelector('[data-proof-si]').click()
    await flush()
    reads[0]({ ...POR_REVISAR })
    await flush()
    expect(host.querySelector('[data-proof-decidido]').textContent).toContain(
      'Ana López pagó ACC-PSINV-1',
    )
  })
})

describe('the deposit card', () => {
  const DEPOSITO = {
    name: 'DEP-2026-00001',
    estado: 'Por revisar',
    monto: 600,
    moneda: 'MXN',
    fecha: '2026-12-04',
    banco: 'BBVA Débito',
    aviso: true,
    ordenante: 'CARLOS PRAGA',
    descripcion: 'SPEI RECIBIDO RO-00745',
    cliente: { customer: '', nombre: '' },
    candidatos: [
      {
        doctype: 'Repair Order',
        name: 'RO-00745',
        label: 'RO-00745 · Moto G24',
        debe: 600,
        moneda: 'MXN',
        como: 'anticipo',
        cliente_nombre: 'Carlos Praga',
        razones: ['monto_exacto', 'ordenante'],
      },
      {
        doctype: 'Sales Invoice',
        name: 'ACC-SINV-9',
        label: 'ACC-SINV-9',
        debe: 900,
        moneda: 'MXN',
        como: 'pago',
        razones: [],
      },
    ],
    puede_decidir: true,
  }
  let host, app
  function mount(component, props) {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(component, props) })
    app.mount(host)
  }
  beforeEach(() => {
    state.call.mockReset()
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  it("waiting: the one exact match is chosen, a tap books it, or it is no customer's", async () => {
    mount(DepositoCard, { deposito: DEPOSITO })
    await flush()
    expect(
      host
        .querySelector('[data-deposito-candidato="RO-00745"]')
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(host.querySelector('[data-deposito-quien]').textContent).toContain(
      'CARLOS PRAGA',
    )
    state.call.mockResolvedValue({
      ...DEPOSITO,
      estado: 'Aplicado',
      puede_decidir: false,
    })
    host.querySelector('[data-deposito-si]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.depositos.api.aplicar',
      {
        name: 'DEP-2026-00001',
        doctype: 'Repair Order',
        docname: 'RO-00745',
        como: 'anticipo',
      },
    )
    app.unmount()
    host.remove()
    mount(DepositoCard, { deposito: DEPOSITO })
    await flush()
    host.querySelector('[data-deposito-no-es]').click()
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.docoutils.depositos.api.no_es',
      { name: 'DEP-2026-00001' },
    )
  })

  it('applied by a rule: says which, and «Deshacer» takes a second tap', async () => {
    mount(DepositoCard, {
      deposito: {
        ...DEPOSITO,
        estado: 'Aplicado por regla',
        puede_decidir: false,
        puede_deshacer: true,
        destino: { doctype: 'Repair Order', name: 'RO-00745' },
        regla: 'deposito_y_anticipo',
        regla_nombre: 'depósito y anticipo de una orden',
      },
    })
    await flush()
    expect(host.querySelector('[data-deposito-decidido]').textContent).toBe(
      'Lo apliqué solo a RO-00745 con la regla «depósito y anticipo de una orden».',
    )
    host.querySelector('[data-deposito-deshacer]').click()
    await flush()
    expect(state.call).not.toHaveBeenCalled()
    state.call.mockResolvedValue({ ...DEPOSITO })
    host.querySelector('[data-deposito-deshacer-si]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.depositos.api.deshacer',
      { name: 'DEP-2026-00001' },
    )
  })

  // the card as the page holds it: the answer it emits replaces it
  function mountCard(deposito) {
    const shown = shallowRef({ ...deposito })
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      render: () =>
        h(DepositoCard, {
          deposito: shown.value,
          'onUpdate:deposito': (next) => (shown.value = next),
        }),
    })
    app.mount(host)
  }
  const text = (sel) => host.querySelector(sel)?.textContent.trim()
  const refusal = (sentence) =>
    Object.assign(new Error('ValidationError'), {
      exc_type: 'ValidationError',
      messages: [sentence],
    })
  const APLICADO = {
    ...DEPOSITO,
    estado: 'Aplicado',
    puede_decidir: false,
    puede_deshacer: true,
    destino: { doctype: 'Repair Order', name: 'RO-00745' },
    revisado_por: 'Tere',
  }

  it('a choice answers on the card at the tap, «Guardando» until the books say «Aplicado»', async () => {
    let answer
    state.call.mockImplementation(() => new Promise((r) => (answer = r)))
    mountCard(DEPOSITO)
    await flush()
    host.querySelector('[data-deposito-si]').click()
    await nextTick()
    expect(text('[data-deposito-decidido]')).toBe(
      'Es el anticipo de RO-00745 · Moto G24',
    )
    expect(text('[data-deposito-estado]')).toBe('Guardando')
    expect(host.querySelector('[data-deposito-si]')).toBeNull()
    expect(host.querySelector('[data-deposito-deshacer]')).toBeNull()
    answer(APLICADO)
    await flush()
    expect(text('[data-deposito-estado]')).toBe('Aplicado')
    expect(text('[data-deposito-decidido]')).toBe('Tere lo aplicó a RO-00745')
    expect(host.querySelector('[data-deposito-deshacer]')).not.toBeNull()
  })

  it('a refusal gives the choices back with the reason, the pick kept', async () => {
    let refuse
    state.call.mockImplementation(() => new Promise((_, no) => (refuse = no)))
    mountCard(DEPOSITO)
    await flush()
    host.querySelector('[data-deposito-candidato="ACC-SINV-9"]').click()
    await flush()
    host.querySelector('[data-deposito-si]').click()
    await nextTick()
    expect(text('[data-deposito-decidido]')).toBe('Es el pago de ACC-SINV-9')
    refuse(
      refusal(
        'ACC-SINV-9 ya no está entre lo que este depósito puede pagar. Actualiza la tarjeta.',
      ),
    )
    await flush()
    expect(text('[data-deposito-estado]')).toBe('¿De quién es?')
    expect(
      host
        .querySelector('[data-deposito-candidato="ACC-SINV-9"]')
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(text('[role="alert"]')).toContain('ya no está')
    // the books answered: nothing to read again
    expect(state.call).toHaveBeenCalledTimes(1)
  })

  it('with no answer the deposit is read again before anything says no', async () => {
    let after = APLICADO
    state.call.mockImplementation(async (method) => {
      if (method.endsWith('.no_es')) throw new TypeError('Failed to fetch')
      if (method.endsWith('.ver')) return after
      throw new Error(method)
    })
    mountCard(DEPOSITO)
    await flush()
    host.querySelector('[data-deposito-no-es]').click()
    await flush()
    expect(state.call.mock.calls.map((c) => c[0])).toEqual([
      'doco.docoutils.depositos.api.no_es',
      'doco.docoutils.depositos.api.ver',
    ])
    // the books kept it: no refusal shown
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(text('[data-deposito-estado]')).toBe('Aplicado')
    app.unmount()
    host.remove()
    state.call.mockClear()
    // the books did not: the choices come back with why
    after = DEPOSITO
    mountCard(DEPOSITO)
    await flush()
    host.querySelector('[data-deposito-no-es]').click()
    await flush()
    expect(state.call).toHaveBeenCalledTimes(2)
    expect(host.querySelector('[data-deposito-si]')).not.toBeNull()
    expect(text('[role="alert"]')).toBe('No se pudo. Intenta otra vez.')
  })

  it('«Dejarlo a su favor» names the customer on the line, never their record id', async () => {
    state.call.mockImplementation((method) =>
      method.endsWith('record_fields.title')
        ? Promise.resolve('Lupita Ochoa')
        : new Promise(() => {}),
    )
    // the deposit's own customer: the name it came with
    mountCard({
      ...DEPOSITO,
      cliente: { customer: 'CUST-00031', nombre: 'Carlos Praga' },
    })
    await flush()
    host.querySelector('[data-deposito-a-favor-abrir]').click()
    await flush()
    host.querySelector('[data-deposito-a-favor-si]').click()
    await nextTick()
    expect(text('[data-deposito-decidido]')).toBe(
      'Queda a favor de Carlos Praga',
    )
    app.unmount()
    host.remove()
    // another customer picked in the search: the title the box shows
    mountCard(DEPOSITO)
    await flush()
    host.querySelector('[data-deposito-a-favor-abrir]').click()
    await vi.waitFor(() =>
      expect(host.querySelector('[data-test-customer-link]')).not.toBeNull(),
    )
    const link = host.querySelector('[data-test-customer-link]')
    link.value = 'CUST-00047'
    link.dispatchEvent(new Event('change'))
    // the box shows the title once doco answers; the card takes the same one
    await vi.waitFor(() =>
      expect(state.call).toHaveBeenCalledWith(
        'doco.docoutils.assistant.record_fields.title',
        { doctype: 'Customer', name: 'CUST-00047' },
      ),
    )
    await flush()
    host.querySelector('[data-deposito-a-favor-si]').click()
    await nextTick()
    expect(text('[data-deposito-decidido]')).toBe(
      'Queda a favor de Lupita Ochoa',
    )
  })

  it('«Deshacer $X» says «Deshaciendo» until the books answer', async () => {
    let answer
    state.call.mockImplementation(() => new Promise((r) => (answer = r)))
    mountCard(APLICADO)
    await flush()
    host.querySelector('[data-deposito-deshacer]').click()
    await flush()
    host.querySelector('[data-deposito-deshacer-si]').click()
    await nextTick()
    expect(text('[data-deposito-estado]')).toBe('Deshaciendo')
    expect(text('[data-deposito-decidido]')).toBe('Tere lo aplicó a RO-00745')
    expect(host.querySelector('[data-deposito-deshacer-si]')).toBeNull()
    expect(host.querySelector('[data-deposito-deshacer]')).toBeNull()
    answer({ ...DEPOSITO })
    await flush()
    expect(text('[data-deposito-estado]')).toBe('¿De quién es?')
    expect(host.querySelector('[data-deposito-si]')).not.toBeNull()
  })

  const REGLA = {
    ...POR_REVISAR,
    estado: 'Confirmado',
    puede_decidir: false,
    banco: { estado: 'Aviso del banco', prueba: true },
    destino: { doctype: 'Sales Invoice', name: 'ACC-SINV-1' },
    regla: {
      deposito: 'DEP-2026-00002',
      nombre: 'comprobante y movimiento del banco',
      puede_deshacer: true,
    },
  }

  it('a proof the rule applied: the bank shows it, and the proof card undoes it at the tap', async () => {
    forgetTaps()
    const proof = shallowRef(REGLA)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      render: () =>
        h(ProofCheckCard, {
          proof: proof.value,
          'onUpdate:proof': (next) => (proof.value = next),
        }),
    })
    app.mount(host)
    await flush()
    expect(host.querySelector('[data-proof-banco]').textContent).toBe(
      'El banco ya lo muestra',
    )
    expect(host.querySelector('[data-proof-decidido]').textContent).toBe(
      'Lo apliqué solo a ACC-SINV-1 con la regla «comprobante y movimiento del banco».',
    )
    host.querySelector('[data-proof-deshacer]').click()
    await flush()
    let answer
    state.call.mockImplementation(() => new Promise((r) => (answer = r)))
    host.querySelector('[data-proof-deshacer-si]').click()
    await nextTick()
    expect(
      host.querySelector('[data-proof-pendiente]').textContent.trim(),
    ).toBe('Deshaciendo…')
    expect(host.querySelector('[data-proof-deshacer]')).toBeNull()
    expect(host.querySelector('[data-proof-deshacer-si]')).toBeNull()
    answer({ ...POR_REVISAR })
    await flush()
    // one call: the proof's own undo answers with the proof, no second read
    expect(state.call.mock.calls).toEqual([
      [
        'doco.docoutils.comprobantes_pago.api.deshacer',
        { name: 'CPG-2026-00001' },
      ],
    ])
    expect(host.querySelector('[data-proof-si]')).not.toBeNull()
  })

  it('an undone proof corrected afterwards keeps the correction, the undo told once', async () => {
    forgetTaps()
    const proof = shallowRef(REGLA)
    const decididos = []
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      render: () =>
        h(ProofCheckCard, {
          proof: proof.value,
          'onUpdate:proof': (next) => (proof.value = next),
          onDecidido: (p) => decididos.push(p.estado),
        }),
    })
    app.mount(host)
    await flush()
    host.querySelector('[data-proof-deshacer]').click()
    await flush()
    state.call.mockResolvedValue({ ...POR_REVISAR })
    host.querySelector('[data-proof-deshacer-si]').click()
    await flush()
    expect(decididos).toEqual(['Por revisar'])
    state.call.mockResolvedValue({ ...POR_REVISAR, monto: 650 })
    host.querySelector('[data-proof-abrir-corregir]').click()
    await flush()
    host.querySelector('[data-proof-guardar-correccion]').click()
    await flush()
    expect(proof.value.monto).toBe(650)
    expect(host.querySelector('.num').textContent).toContain('650')
    expect(decididos).toEqual(['Por revisar'])
  })

  it('a refused undo brings the receipt back with the reason', async () => {
    forgetTaps()
    mount(ProofCheckCard, { proof: REGLA })
    await flush()
    host.querySelector('[data-proof-deshacer]').click()
    await flush()
    state.call.mockRejectedValue(
      refusal(
        'Pasaron más de 7 días: cancela el pago en Bancos si no era de este cliente.',
      ),
    )
    host.querySelector('[data-proof-deshacer-si]').click()
    await nextTick()
    expect(host.querySelector('[data-proof-pendiente]')).not.toBeNull()
    await flush()
    expect(host.querySelector('[data-proof-pendiente]')).toBeNull()
    expect(host.querySelector('[data-proof-decidido]')).not.toBeNull()
    expect(host.querySelector('[data-proof-deshacer]')).not.toBeNull()
    expect(host.querySelector('[role="alert"]').textContent).toContain(
      'Pasaron más de 7 días',
    )
  })
})

describe('the review cards', () => {
  let host, app
  beforeEach(() => {
    state.call.mockReset()
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  it("a supplier's context: what is owed, what waits, the last payments, each opening its record", async () => {
    state.call.mockResolvedValue({
      party_type: 'Supplier',
      party: 'SUP-1',
      nombre: 'Refacciones del Norte',
      saldos: [{ moneda: 'MXN', total: 1500 }],
      abiertos: [
        {
          seccion: 'abiertos',
          doctype: 'Purchase Order',
          name: 'PUR-ORD-1',
          label: 'PUR-ORD-1',
          monto: 1500,
          moneda: 'MXN',
          fecha: '2026-12-01',
          detalle: 'Orden de compra por facturar',
          url: '/app/purchase-order/PUR-ORD-1',
        },
      ],
      pendientes: [
        {
          seccion: 'pendientes',
          doctype: 'SAT Received CFDI',
          name: 'UUID-1',
          label: 'CFDI sin compra',
          monto: 1500,
          moneda: 'MXN',
          url: '/app/sat-received-cfdi/UUID-1',
        },
      ],
      pagos: [
        {
          seccion: 'pagos',
          doctype: 'Payment Entry',
          name: 'PE-1',
          label: 'Transferencia',
          monto: 300,
          moneda: 'MXN',
          fecha: '2026-11-20',
          url: '/app/payment-entry/PE-1',
        },
      ],
      conversaciones: [],
    })
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      render: () => h(ContextoParte, { partyType: 'Supplier', party: 'SUP-1' }),
    })
    // the shell installs __ for every template
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.revisiones.api.contexto',
      { party_type: 'Supplier', party: 'SUP-1' },
    )
    expect(host.querySelector('[data-contexto-saldo]').textContent).toContain(
      'You owe',
    )
    const rows = [...host.querySelectorAll('[data-contexto-fila]')]
    expect(rows.map((r) => r.getAttribute('data-contexto-fila'))).toEqual([
      'abiertos',
      'pendientes',
      'pagos',
    ])
    expect(rows[0].getAttribute('href')).toBe('/app/purchase-order/PUR-ORD-1')
    expect(rows[2].textContent).toContain('2026-11-20')
    // a shell screen opens inside the shell, a Desk page as a link
    expect(destino({ url: '/crm/compras/orden/X' })).toEqual({
      to: '/compras/orden/X',
    })
    expect(destino({ url: 'https://elsewhere' })).toBeNull()
  })

  it('the rules sheet sends only the sources whose reviewers changed, and words what a rule applied', () => {
    const fuentes = [
      { fuente: 'sat', roles: ['Contador', 'System Manager'] },
      { fuente: 'compras_mp', roles: ['Accounts Manager'] },
    ]
    expect(
      revisoresCambiados(fuentes, {
        sat: ['System Manager', 'Contador'],
        compras_mp: [],
      }),
    ).toEqual({ compras_mp: [] })
    expect(reglaLabel('cfdi_y_orden')).toBe(
      'CFDI de proveedor y su orden de compra',
    )
    const aplicada = {
      tipo: 'compra_mp_conocida',
      estado: 'Aplicado por regla',
      monto: 129,
      moneda: 'MXN',
      aplicado_en: '2026-12-06 10:15:00',
    }
    expect(aplicadaTexto(aplicada)).toContain(
      'Compra de Mercado Pago de un vendedor conocido',
    )
    expect(
      aplicadaTexto({ ...aplicada, estado: 'Deshecho', deshecho_por: 'Ana' }),
    ).toMatch(/^Deshecho por Ana/)
  })

  describe('the rules sheet undo', () => {
    const ROW = {
      name: 'APR-2026-00002',
      tipo: 'compra_mp_conocida',
      estado: 'Aplicado por regla',
      monto: 129,
      moneda: 'MXN',
      detalle: '$129.00 de PRUEBA SOFTWARE registrado como gasto.',
      aplicado_en: '2026-12-18 10:15:00',
      puede_deshacer: true,
    }
    const DESHECHO = {
      ...ROW,
      estado: 'Deshecho',
      deshecho_por: 'Tere',
      puede_deshacer: false,
    }
    function serve({ deshacer, aplicadas = ROW }) {
      state.call.mockImplementation((method) => {
        if (method.endsWith('.ajustes_depositos'))
          return Promise.resolve({
            company: 'Tienda',
            puede_cambiar: true,
            preguntar: 1,
            reglas: [],
            revisores: [],
            aplicadas: [ROW],
          })
        if (method.endsWith('revisiones.api.deshacer')) return deshacer()
        if (method.endsWith('revisiones.api.aplicadas'))
          return Promise.resolve({ filas: [aplicadas] })
        return Promise.reject(new Error(method))
      })
    }
    async function undo() {
      host = document.createElement('div')
      document.body.appendChild(host)
      app = createApp({
        render: () =>
          h(DepositosReglasSheet, { open: true, company: 'Tienda' }),
      })
      app.mount(host)
      await flush()
      const button = () =>
        host.querySelector(`[data-revision-deshacer="${ROW.name}"]`)
      button().click()
      await flush()
      expect(button().textContent).toBe('Sí, deshacer')
      button().click()
      await nextTick()
      return button
    }
    const line = () =>
      host.querySelector('[data-revision-estado]').textContent.trim()
    const calls = (end) =>
      state.call.mock.calls.filter(([m]) => m.endsWith(end)).length

    it('«Sí, deshacer» marks the row at the tap and takes the answer’s row, the sheet not read again', async () => {
      let answer
      serve({ deshacer: () => new Promise((r) => (answer = r)) })
      const button = await undo()
      expect(line()).toMatch(/^Deshaciendo, \$129\.00/)
      expect(button()).toBeNull()
      answer(DESHECHO)
      await flush()
      expect(line()).toMatch(/^Deshecho por Tere, \$129\.00/)
      expect(calls('.ajustes_depositos')).toBe(1)
      expect(calls('.aplicadas')).toBe(0)
    })

    it('a refused undo comes back with its reason; one already undone counts as done', async () => {
      const no = () =>
        Promise.reject(
          Object.assign(new Error('PermissionError'), {
            exc_type: 'PermissionError',
            messages: [
              'No puedes deshacer lo que aplicó esta regla, o ya pasaron 7 días.',
            ],
          }),
        )
      serve({ deshacer: no })
      let button = await undo()
      await flush()
      expect(calls('.aplicadas')).toBe(1)
      expect(button().textContent).toBe('Deshacer')
      expect(host.querySelector('[role="alert"]').textContent).toContain(
        'ya pasaron 7 días',
      )
      app.unmount()
      host.remove()
      // a retry after a lost answer: the server says no, the rows say done
      serve({ deshacer: no, aplicadas: DESHECHO })
      button = await undo()
      await flush()
      expect(line()).toMatch(/^Deshecho por Tere/)
      expect(button()).toBeNull()
      expect(host.querySelector('[role="alert"]')).toBeNull()
    })

    it('a refused undo’s reason does not outlive the sheet closing and opening again', async () => {
      serve({
        deshacer: () =>
          Promise.reject(
            Object.assign(new Error('PermissionError'), {
              exc_type: 'PermissionError',
              messages: ['Ya pasaron 7 días.'],
            }),
          ),
      })
      const open = ref(true)
      host = document.createElement('div')
      document.body.appendChild(host)
      app = createApp({
        render: () =>
          h(DepositosReglasSheet, { open: open.value, company: 'Tienda' }),
      })
      app.mount(host)
      await flush()
      const button = () =>
        host.querySelector(`[data-revision-deshacer="${ROW.name}"]`)
      button().click()
      await flush()
      button().click()
      await flush()
      await flush()
      expect(host.querySelector('[role="alert"]').textContent).toContain(
        '7 días',
      )
      open.value = false
      await flush()
      open.value = true
      await flush()
      expect(calls('.ajustes_depositos')).toBe(2)
      expect(button().textContent).toBe('Deshacer')
      expect(host.querySelector('[role="alert"]')).toBeNull()
    })
  })
})
