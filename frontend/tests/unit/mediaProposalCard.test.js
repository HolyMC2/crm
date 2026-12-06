// What an app proposes with a file a customer sent (doco propuestas): the card
// shows what would change, «Sí» does it as the person who taps, and a decided
// proposal says who did it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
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
      setup: (p) => () => h('span', p.label),
    },
  }
})

import MediaProposalCard from '@/components/doco/inbox/MediaProposalCard.vue'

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
  beforeEach(() => state.call.mockReset())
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

  it('someone not asked sees who decides', async () => {
    mount({ ...PROPUESTA, puede_decidir: false, para: ['Luis R.'] })
    expect(host.querySelector('[data-media-proposal-si]')).toBeNull()
    expect(host.textContent).toContain('Esto lo decide Luis R.')
  })
})
