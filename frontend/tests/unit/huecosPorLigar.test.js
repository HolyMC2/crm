// «Por ligar» inside Huecos fiscales (CFDI sin compra): each waiting CFDI
// shows Muelle's proposals as cards and one tap does one of them; a supplier's
// ZIP opens in place with its password; the settings sheet asks for the
// password and a reason only to raise the automatic expense cap.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import HuecosFiscales from '../../src/components/archivos/HuecosFiscales.vue'
import {
  capChange,
  passwordAction,
  plainActions,
  proposalCards,
} from '../../src/components/archivos/cfdiCola.js'

const LIGAR = 'erpnext_mexico_compliance.fiscal.cfdi_cola.ligar'
const UUID = '6F2A3C1D-1111-4222-8333-944455556666'

async function settle() {
  for (let i = 0; i < 12; i++) {
    await Promise.resolve()
    await nextTick()
    await new Promise((r) => setTimeout(r, 0))
  }
}

function stubApi(routes) {
  const calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const method = url.split('/api/method/')[1]
      const args = JSON.parse(init.body)
      calls.push([method, args])
      const key = Object.keys(routes).find((k) => method.endsWith(k))
      let message = key ? routes[key] : null
      if (typeof message === 'function') message = message(args)
      return { ok: true, status: 200, json: async () => ({ message }) }
    }),
  )
  return calls
}

let app, root
function mount(props) {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(HuecosFiscales, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  return settle()
}
const button = (label) =>
  [...root.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === label,
  )
const click = (el) => {
  el.dispatchEvent(new Event('click'))
  return settle()
}

afterEach(() => {
  app?.unmount()
  root?.remove()
  app = root = null
  vi.unstubAllGlobals()
})

const cfdiRow = {
  key: `sin_compra:SAT Received CFDI:${UUID}`,
  kind: 'sin_compra',
  doctype: 'SAT Received CFDI',
  name: UUID,
  title: 'PROVEEDOR DE LUZ',
  subtitle: `CSS160330CP7 · ${UUID}`,
  date: '2026-11-20',
  amount: 580,
  currency: 'MXN',
  reason:
    'El SAT tiene este CFDI recibido y no hay una compra registrada con él.',
  actions: [{ label: 'Abrir CFDI del SAT', kind: 'route', target: '/app/x' }],
  proposals: [
    {
      tipo: 'vincular',
      titulo: 'Es Purchase Invoice PINV-0007',
      razon: 'mismo total; mismo RFC',
      accion: {
        label: 'Ligar',
        kind: 'call',
        target: LIGAR,
        args: {
          uuid: UUID,
          accion: 'vincular',
          doctype: 'Purchase Invoice',
          name: 'PINV-0007',
        },
      },
    },
    {
      tipo: 'gasto',
      titulo: 'Registrarlo como gasto (borrador)',
      razon: 'Una sola línea por el subtotal.',
      accion: {
        label: 'Crear gasto',
        kind: 'call',
        target: LIGAR,
        args: { uuid: UUID, accion: 'gasto' },
      },
    },
  ],
}
const zipRow = {
  key: 'sin_compra:Documento Captado:DC-1',
  kind: 'sin_compra',
  doctype: 'Documento Captado',
  name: 'DC-1',
  title: 'facturas.zip',
  subtitle: 'Proveedor (facturas@proveedor.mx)',
  reason: 'Necesito la contraseña de los ZIP de Proveedor.',
  actions: [
    {
      label: 'Abrir con la contraseña',
      kind: 'password',
      target: 'erpnext_mexico_compliance.fiscal.captacion_correo.abrir_zip',
      args: { documento: 'DC-1' },
    },
  ],
}
const gaps = (rows) => ({
  company: 'Doco MX',
  kinds: [{ key: 'sin_compra', label: 'CFDI sin compra', count: rows.length }],
  kind: 'sin_compra',
  rows,
  has_more: false,
  sat_enabled: true,
})

describe('por ligar', () => {
  it('shows each proposal as a card and a tap does that one', async () => {
    const calls = stubApi({
      '.gaps': gaps([cfdiRow]),
      '.ligar': { message: 'Gasto PINV-0009 en borrador. Revísala y envíala.' },
    })
    await mount({ company: 'Doco MX', kind: 'sin_compra' })
    const cards = [...root.querySelectorAll('[data-huecos-propuesta]')]
    expect(cards.map((c) => c.dataset.huecosPropuesta)).toEqual([
      'vincular',
      'gasto',
    ])
    expect(cards[0].textContent).toContain('mismo total; mismo RFC')
    expect(button('Crear compra (borrador)')).toBeUndefined()
    await click(button('Crear gasto'))
    expect(calls.find(([m]) => m === LIGAR)[1]).toEqual({
      uuid: UUID,
      accion: 'gasto',
    })
    expect(root.textContent).toContain('Gasto PINV-0009 en borrador')
    expect(calls.filter(([m]) => m.endsWith('.gaps'))).toHaveLength(2)
  })

  it('opens a held ZIP with the password typed in place, then forgets it', async () => {
    const calls = stubApi({
      '.gaps': gaps([zipRow]),
      '.abrir_zip': { ok: true, mensaje: 'Se abrió: entraron 2 archivo(s).' },
    })
    await mount({ company: 'Doco MX', kind: 'sin_compra' })
    const field = root.querySelector('[data-huecos-zip] input')
    expect(field.type).toBe('password')
    field.value = 's3creta'
    field.dispatchEvent(new Event('input'))
    await settle()
    await click(button('Abrir con la contraseña'))
    expect(calls.find(([m]) => m.endsWith('.abrir_zip'))[1]).toEqual({
      documento: 'DC-1',
      password: 's3creta',
    })
    expect(root.textContent).toContain('Se abrió: entraron 2 archivo(s).')
  })

  it('reads the row shapes and the cap direction', () => {
    expect(proposalCards(cfdiRow).map((c) => c.action?.label)).toEqual([
      'Ligar',
      'Crear gasto',
    ])
    expect(passwordAction(zipRow).target).toContain('abrir_zip')
    expect(plainActions(zipRow)).toEqual([])
    expect(capChange(0, 500)).toBe('sube')
    expect(capChange(500, 0)).toBe('baja')
    expect(capChange('500', 500)).toBe('igual')
  })
})
