// Statements by mail and by upload on an account (Bancos › cuenta): «Subir
// estado» sends the file to that account, «Cómo llega» opens the channel
// sheet, and the words each line reads as. Server: emc fiscal/banking/estados.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn(), query: {} }))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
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
vi.mock('@/components/ui', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    AppBar: { props: ['title'], setup: (p) => () => h('h1', p.title) },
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
    useRoute: () => ({ query: state.query, params: {} }),
    useRouter: () => ({
      replace: vi.fn(),
      push: vi.fn(),
      back: vi.fn(),
      currentRoute: { value: { fullPath: '/crm/bancos/cuenta' } },
      beforeEach: () => () => {},
      afterEach: () => () => {},
    }),
  }
})
vi.mock('@/composables/liveList', () => ({
  useLiveList: () => ({ fresh: { value: new Set() }, mark: () => {} }),
}))
import CuentaDetalle from '@/components/bancos/CuentaDetalle.vue'
import {
  acceptFormats,
  avisosLine,
  canalLine,
  canalValues,
  estadosApi,
  needsServer,
  parLine,
  splitBuzon,
  ultimoEstadoLine,
} from '@/components/bancos/estados'

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

const header = (over = {}) => ({
  cuenta: 'BBVA Oro',
  kind: 'tarjeta',
  label: 'BBVA Oro 4190',
  company: 'Mi Empresa',
  currency: 'MXN',
  balance: -1200,
  pending: 0,
  reconcilable: true,
  ...over,
})

function server({ can = { estados: true, saldos: false } } = {}) {
  state.call.mockImplementation(async (method, args) => {
    if (method.endsWith('.cuenta')) return { header: header(), can }
    if (method.endsWith('.movimientos'))
      return { rows: [], readable: true, vista: 'banco', next: null }
    if (method.endsWith('estados.canal'))
      return {
        canal: { activo: false, aviso_dias: 5 },
        conexion: null,
        buzones: [],
        senales: [],
        ultimo_estado: null,
      }
    if (method.endsWith('estados.subir_estado'))
      return { name: 'IMP-1', status: 'Received', source_name: args.filename }
    return {}
  })
}

describe('the account page', () => {
  let app, host
  beforeEach(() => {
    state.call.mockReset()
    host = document.createElement('div')
    document.body.appendChild(host)
  })
  afterEach(() => {
    app?.unmount()
    host.remove()
  })
  const mount = async () => {
    app = createApp({ render: () => h(CuentaDetalle, { cuenta: 'BBVA Oro' }) })
    app.mount(host)
    await flush()
  }

  it('offers «Subir estado» and «Cómo llega» to who handles statements', async () => {
    server()
    await mount()
    expect(
      host.querySelector('[data-bancos-subir-estado]').textContent,
    ).toContain('Subir estado')
    host.querySelector('[data-bancos-como-llega-cuenta]').click()
    // The sheet is an async component: it loads on its first open.
    await new Promise((resolve) => setTimeout(resolve, 150))
    await flush()
    const canal = state.call.mock.calls.find(([m]) =>
      m.endsWith('estados.canal'),
    )
    expect(canal[1]).toEqual({
      company: 'Mi Empresa',
      bank_account: 'BBVA Oro',
    })
    expect(document.querySelector('[data-bancos-estado-canal]')).not.toBeNull()
  })

  it('hides both from who does not', async () => {
    server({ can: { estados: false } })
    await mount()
    expect(host.querySelector('[data-bancos-subir-estado]')).toBeNull()
    expect(host.querySelector('[data-bancos-como-llega-cuenta]')).toBeNull()
  })

  it('sends the picked file to this account and says it arrived', async () => {
    server()
    await mount()
    const input = host.querySelector('[data-bancos-subir-estado] input')
    const file = new File(['%PDF-sintetico'], 'estado.pdf', {
      type: 'application/pdf',
    })
    Object.defineProperty(input, 'files', { value: [file] })
    input.dispatchEvent(new Event('change'))
    // the file is read before it goes (FileReader): on a busy machine that takes more than a tick
    const sent = () =>
      state.call.mock.calls.find(([m]) => m.endsWith('estados.subir_estado'))
    for (let waited = 0; !sent() && waited < 3000; waited += 20) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    await flush()
    const upload = sent()
    expect(upload[1]).toMatchObject({
      company: 'Mi Empresa',
      bank_account: 'BBVA Oro',
      filename: 'estado.pdf',
    })
    expect(atob(upload[1].content_base64)).toBe('%PDF-sintetico')
    expect(host.querySelector('[data-bancos-subida]').textContent).toContain(
      'estado.pdf',
    )
  })
})

describe('words', () => {
  beforeEach(() => state.call.mockReset())

  it('calls emc and leaves empty arguments out', async () => {
    state.call.mockResolvedValue({})
    await estadosApi('canal', { company: 'C', bank_account: 'B', x: '' })
    expect(state.call).toHaveBeenCalledWith(
      'erpnext_mexico_compliance.fiscal.banking.estados.canal',
      { company: 'C', bank_account: 'B' },
    )
  })

  it('names how the statement arrives, or what went wrong', () => {
    expect(canalLine({ canal: { activo: false } })).toBe('Apagado')
    expect(
      canalLine({
        canal: { activo: true, remitente: 'estados@banco.mx', dia_habitual: 5 },
      }),
    ).toBe('estados@banco.mx · llega el día 5')
    expect(
      canalLine({ canal: { activo: true, rechazo: 'Correo 11: sin firma' } }),
    ).toBe('Correo 11: sin firma')
    expect(avisosLine({ conexion: { source: 'Avisos', enabled: 1 } })).toBe(
      'Al momento',
    )
    expect(avisosLine({ conexion: null })).toBe('Apagados')
    expect(ultimoEstadoLine({ ultimo_estado: null })).toBe(
      'Aún no llega ningún estado',
    )
    // A balance only where the statement proved it (the server sends none otherwise).
    expect(
      ultimoEstadoLine({ ultimo_estado: { hasta: '2026-11-05', saldo: null } }),
    ).not.toContain('saldo')
    expect(
      ultimoEstadoLine(
        { ultimo_estado: { hasta: '2026-11-05', saldo: '1250.50' } },
        'MXN',
      ),
    ).toMatch(/^Corte .* · saldo \$1,250\.50$/)
  })

  it('sends only what the sheet sets, the sender exact and lower case', () => {
    expect(
      canalValues({
        activo: true,
        buzon: 'BOX',
        remitente: ' Estados@Banco.MX ',
        autenticador: ' MX.Hosting.example ',
        dia: '5',
        avisoDias: '',
      }),
    ).toEqual({
      estado_correo: 1,
      buzon_tipo: 'Email Account',
      buzon: 'BOX',
      remitente: 'estados@banco.mx',
      asunto: '',
      autenticador: 'mx.hosting.example',
      dia_habitual: 5,
      aviso_dias: 5,
    })
    expect(splitBuzon('Archivos::CONN-1')).toEqual({
      tipo: 'Archivos',
      name: 'CONN-1',
    })
    expect(splitBuzon('BOX')).toEqual({ tipo: 'Email Account', name: 'BOX' })
    expect(acceptFormats(['.pdf', '.xml'])).toBe('.pdf,.xml')
    // A phone's picker only offers what `accept` names: RAR and 7z included.
    expect(acceptFormats()).toContain('.7z')
    expect(acceptFormats()).toContain('.rar')
  })

  it('asks for the checking server only for a mailbox of an unknown service', () => {
    const buzones = [
      { tipo: 'Email Account', name: 'GMAIL', firma: true },
      { tipo: 'Email Account', name: 'HOSTING', firma: false },
    ]
    expect(needsServer(buzones, 'Email Account::GMAIL')).toBe(false)
    expect(needsServer(buzones, 'Email Account::HOSTING')).toBe(true)
    expect(needsServer(buzones, '')).toBe(false)
  })

  it('reads a near pair as a question about the statement row', () => {
    const line = parLine(
      {
        importe: 500,
        par_diferencia: 75,
        fila: { description: 'RESTAURANTE', withdrawal: 575 },
      },
      'MXN',
    )
    expect(line.title).toContain('es esta fila del estado')
    expect(line.subtitle).toContain('RESTAURANTE')
    expect(line.subtitle).toContain('+')
  })
})
