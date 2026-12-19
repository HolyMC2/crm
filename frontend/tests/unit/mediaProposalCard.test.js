// What an app proposes with a file a customer sent (doco propuestas): the card
// shows what would change, «Sí» does it as the person who taps («Aplicando…»
// until the app answers), «No» reads «Descartada» at the tap, a refusal brings
// the buttons back with the reason, and a decided proposal says who did it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    toast: { error: () => {} },
    Button: {
      props: ['label', 'loading', 'disabled', 'variant'],
      setup:
        (p, { attrs }) =>
        () =>
          h('button', { ...attrs, disabled: p.disabled }, p.label),
    },
  }
})
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    StatusChip: {
      props: ['label', 'tone'],
      setup:
        (p, { attrs }) =>
        () =>
          h('span', attrs, p.label),
    },
  }
})

import MediaProposalCard from '@/components/doco/inbox/MediaProposalCard.vue'
import { proposalTaps } from '@/components/doco/inbox/mediaTaps'
import { shellBoot } from '@/composables/muelleShell'

const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

const PROPUESTA = {
  name: 'PMD-2026-00001',
  estado: 'Pendiente',
  medio: 'constancia_fiscal',
  tipo: 'Constancia fiscal',
  titulo: '¿Actualizo los datos fiscales de Ana López?',
  detalle: '',
  cambios: [
    { label: 'RFC', actual: '', nuevo: 'LOAA800101AB1' },
    { label: 'Régimen', actual: '616', nuevo: '626' },
  ],
  archivo: true,
  es_imagen: false,
  es_video: false,
  puede_decidir: true,
}

describe('media proposal card', () => {
  let host, app, model
  function mount(propuesta) {
    model = ref(propuesta)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      render: () =>
        h(MediaProposalCard, {
          propuesta: model.value,
          'onUpdate:propuesta': (v) => (model.value = v),
        }),
    })
    app.mount(host)
  }
  beforeEach(() => {
    state.call.mockReset()
    for (const map of [
      proposalTaps.saving,
      proposalTaps.refused,
      proposalTaps.answers,
    ])
      map.clear()
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  it('shows what would change and «Sí» applies it', async () => {
    mount(PROPUESTA)
    const rows = [...host.querySelectorAll('[data-media-proposal-cambios] dt')]
    expect(rows.map((r) => r.textContent.trim())).toEqual(['RFC', 'Régimen'])
    state.call.mockResolvedValue({
      ...PROPUESTA,
      estado: 'Aplicada',
      puede_decidir: false,
      decidida_por: 'Karla M.',
      resultado: { doctype: 'Customer', name: 'CUST-0001' },
      resultado_texto: 'datos fiscales actualizados',
    })
    host.querySelector('[data-media-proposal-si]').click()
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.comprobantes_pago.propuestas.aplicar',
      { name: 'PMD-2026-00001' },
    )
    expect(
      host.querySelector('[data-media-proposal-decidida]').textContent.trim(),
    ).toBe('Lo hizo Karla M.: datos fiscales actualizados.')
    expect(host.querySelector('[data-media-proposal-si]')).toBeNull()
  })

  const text = (sel) => host.querySelector(sel)?.textContent.trim()

  it('«No» reads «Descartada» at the tap in the words the server answers', async () => {
    let answer
    state.call.mockImplementation(() => new Promise((r) => (answer = r)))
    shellBoot.value = { user: { full_name: 'Karla M.' } }
    mount(PROPUESTA)
    host.querySelector('[data-media-proposal-no]').click()
    await nextTick()
    shellBoot.value = null
    expect(text('[data-media-proposal-estado]')).toBe('Descartada')
    expect(text('[data-media-proposal-pendiente]')).toBe(
      'Karla M. la descartó.',
    )
    expect(host.querySelector('[data-media-proposal-si]')).toBeNull()
    expect(host.querySelector('[data-media-proposal-no]')).toBeNull()
    expect(state.call).toHaveBeenCalledWith(
      'doco.docoutils.comprobantes_pago.propuestas.descartar',
      { name: 'PMD-2026-00001' },
    )
    answer({
      ...PROPUESTA,
      estado: 'Descartada',
      puede_decidir: false,
      decidida_por: 'Karla M.',
    })
    await flush()
    expect(text('[data-media-proposal-decidida]')).toBe('Karla M. la descartó.')
    expect(model.value.estado).toBe('Descartada')
  })

  it('«Sí» says «Aplicando…» at the tap and claims nothing until the app answers', async () => {
    let answer
    state.call.mockImplementation(() => new Promise((r) => (answer = r)))
    mount(PROPUESTA)
    host.querySelector('[data-media-proposal-si]').click()
    await nextTick()
    expect(text('[data-media-proposal-pendiente]')).toBe('Aplicando…')
    expect(text('[data-media-proposal-estado]')).toBe('Por decidir')
    expect(host.querySelector('[data-media-proposal-no]')).toBeNull()
    answer({
      ...PROPUESTA,
      estado: 'Aplicada',
      puede_decidir: false,
      decidida_por: 'Karla M.',
      resultado_texto: 'datos fiscales actualizados',
    })
    await flush()
    expect(text('[data-media-proposal-decidida]')).toBe(
      'Lo hizo Karla M.: datos fiscales actualizados.',
    )
  })

  it('a refusal brings the buttons back with the reason', async () => {
    let refuse
    state.call.mockImplementation(
      () => new Promise((_, reject) => (refuse = reject)),
    )
    mount(PROPUESTA)
    host.querySelector('[data-media-proposal-si]').click()
    await nextTick()
    expect(text('[data-media-proposal-pendiente]')).toBe('Aplicando…')
    refuse(
      Object.assign(new Error('refused'), {
        exc_type: 'ValidationError',
        messages: ['La app que propuso esto ya no está instalada.'],
      }),
    )
    await flush()
    expect(host.querySelector('[data-media-proposal-pendiente]')).toBeNull()
    expect(host.querySelector('[data-media-proposal-si]')).not.toBeNull()
    expect(text('[role="alert"]')).toBe(
      'La app que propuso esto ya no está instalada.',
    )
    expect(text('[data-media-proposal-estado]')).toBe('Por decidir')
  })

  it('someone not asked sees who decides', async () => {
    mount({ ...PROPUESTA, puede_decidir: false, para: ['Luis R.'] })
    expect(host.querySelector('[data-media-proposal-si]')).toBeNull()
    expect(host.textContent).toContain('Esto lo decide Luis R.')
  })
})
