// Bancos conectados (syncfy_connector inside Bancos), retired: a bank login
// reads as its state and what it brought; the shell only reads it (no
// «Conectar», no Syncfy window, no step), while the connector is off the
// logins are history, and Bancos says how the bank's movements arrive instead.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  route: { query: {}, params: {} },
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    toast: state.toast,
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
  const pass = (tag) => ({
    setup:
      (_, { slots }) =>
      () =>
        h(tag, slots.default?.()),
  })
  return {
    AppBar: {
      props: ['title', 'context'],
      setup:
        (props, { slots }) =>
        () =>
          h('header', [h('h1', props.title), slots.actions?.()]),
    },
    ListRow: {
      props: ['title', 'subtitle', 'meta', 'icon', 'to'],
      emits: ['click'],
      setup:
        (props, { slots, emit, attrs }) =>
        () =>
          h(
            'div',
            {
              ...attrs,
              'data-row': props.title,
              'data-to': props.to ? JSON.stringify(props.to) : undefined,
              onClick: () => emit('click'),
            },
            [
              h('span', { 'data-title': '' }, props.title),
              h('span', { 'data-subtitle': '' }, props.subtitle),
              slots.trailing?.(),
            ],
          ),
    },
    ExpandTransition: pass('div'),
    EmptyState: pass('div'),
    BottomSheet: pass('div'),
    ChipGroup: pass('div'),
    DateField: pass('div'),
  }
})
vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  return {
    useRoute: () => state.route,
    useRouter: () => ({ push: state.push, replace: state.replace }),
    RouterLink: {
      props: ['to'],
      setup:
        (_, { slots, attrs }) =>
        () =>
          h('a', attrs, slots.default?.()),
    },
  }
})
vi.mock('@/utils/listCache', () => ({
  createListCache: () => ({ key: () => '', paint: () => {}, save: () => {} }),
}))
vi.mock('@/composables/liveList', () => ({
  useLiveList: () => ({ fresh: { value: new Set() }, mark: () => {} }),
}))

import * as conectados from '@/components/bancos/conectados'
import {
  conexionBank,
  conexionFullName,
  conexionLine,
  conexionName,
  conexionListLine,
  needsChipText,
  sameAccountName,
  syncfyAccountTitle,
  unlinkedText,
  waitingOf,
  waitingText,
} from '@/components/bancos/conectados'
import ConexionDetalle from '@/components/bancos/ConexionDetalle.vue'
import ConexionesSeccion from '@/components/bancos/ConexionesSeccion.vue'
import CuentasLista from '@/components/bancos/CuentasLista.vue'

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

const LOGIN = {
  name: 'cred-1',
  title: 'BBVA · ana',
  bank: 'BBVA',
  user: 'usuario ana',
  kind: 'Bank',
  kind_word: 'Banco',
  status: 'Needs attention',
  word: 'Hay que reconectar',
  tone: 'needs',
  step: 'reconnect',
  detail:
    'La institución rechazó el acceso. Reconecta y revisa usuario y contraseña.',
  asks_code: false,
  ready_at: '',
  refreshed_at: '',
  pulled_at: '',
  feeds_contador: false,
  company: 'Grupo Doco',
  enabled: true,
  accounts: [
    {
      name: 'acc-1',
      label: 'Cuenta de cheques',
      last4: '1234',
      type: 'Checking',
      currency: 'MXN',
      balance: 1500,
      cuenta: 'BBVA Debito - BBVA',
      cuenta_label: 'BBVA Debito',
      linked: true,
      contador: false,
      waiting: { revisar: 1, sin_enlazar: 0 },
    },
    {
      name: 'acc-2',
      label: 'Tarjeta oro',
      last4: '9876',
      type: 'Credit Card',
      currency: 'MXN',
      balance: -300,
      cuenta: null,
      cuenta_label: '',
      linked: false,
      contador: false,
      waiting: { revisar: 0, sin_enlazar: 12 },
    },
  ],
}
const REVISAR = [
  {
    name: 'mov-1',
    account: 'acc-1',
    date: '2026-11-06',
    title: 'Transferencia recibida',
    detail: 'Mercado Pago',
    amount: 190,
    currency: 'MXN',
    removed: false,
    reason: 'El movimiento está en USD pero la cuenta contable está en MXN.',
  },
  {
    name: 'mov-2',
    account: 'acc-1',
    date: '2026-11-05',
    title: 'Pago con tarjeta',
    detail: '',
    amount: -80,
    currency: 'MXN',
    removed: false,
    contador: true,
    reason: 'Contador detuvo este lote para revisarlo.',
  },
]

describe('bancos conectados words', () => {
  it('names the bank of a login and the logins that need the person', () => {
    expect(conexionBank({ title: 'Acme Bank · t**t' })).toBe('Acme Bank')
    expect(needsChipText([])).toBe('')
    expect(
      needsChipText([
        { title: 'Acme Bank · t**t', word: 'Hay que reconectar' },
      ]),
    ).toBe('Acme Bank: hay que reconectar')
    expect(needsChipText([{ title: '', word: 'No se pudo sincronizar' }])).toBe(
      'No se pudo sincronizar',
    )
    expect(needsChipText([{ title: 'A' }, { title: 'B' }])).toBe(
      '2 conexiones necesitan atención',
    )
  })

  it('names a login by its bank, and says who logs in only to tell two apart', () => {
    const a = { name: 'a', bank: 'Acme Bank', user: 'usuario t**t' }
    const b = { name: 'b', bank: 'Acme Bank', user: 'usuario m**a' }
    const c = { name: 'c', bank: 'BBVA', user: 'usuario a**a' }
    expect(conexionName(a, [a, c])).toBe('Acme Bank')
    expect(conexionName(a, [a, b, c])).toBe('Acme Bank, usuario t**t')
    // The same user twice at one bank: the user tells nothing apart.
    expect(conexionName(a, [a, { ...a, name: 'a2' }])).toBe('Acme Bank')
    expect(conexionFullName(c)).toBe('BBVA, usuario a**a')
    // An older server sends only the connector's title.
    expect(conexionName({ name: 'x', title: 'Acme Bank · t**t' })).toBe(
      'Acme Bank',
    )
    expect(conexionFullName({ title: '' })).toBe('Conexión')
  })

  it('reads two names of one account as the same', () => {
    expect(sameAccountName('ACME Checking', 'ACME Checking ••0001')).toBe(true)
    expect(sameAccountName('Débito BBVA', 'debito-bbva')).toBe(true)
    expect(sameAccountName('BBVA Debito', 'Cuenta de cheques ••1234')).toBe(
      false,
    )
    expect(sameAccountName('', '')).toBe(false)
  })

  it('gives the reason on the list when the chip already shows the state', () => {
    const now = new Date(2026, 10, 7, 14, 0, 0)
    const refused = {
      tone: 'needs',
      word: 'Hay que reconectar',
      detail: 'La institución rechazó el acceso.',
      refreshed_at: '2026-11-07 12:00:00',
    }
    expect(conexionListLine(refused, now)).toBe(
      'La institución rechazó el acceso.',
    )
    expect(conexionListLine({ ...refused, detail: '' }, now)).toMatch(
      /^Actualizada hace 2 h/,
    )
    expect(conexionListLine({ tone: 'busy', word: 'Conectando' }, now)).toBe(
      'Conectando',
    )
  })

  it('reads a working login by its freshness and any other by its state', () => {
    const now = new Date(2026, 10, 7, 14, 0, 0)
    expect(
      conexionLine(
        { tone: 'ok', word: 'Conectada', refreshed_at: '2026-11-07 12:00:00' },
        now,
      ),
    ).toMatch(/^Actualizada hace 2 h/)
    expect(conexionLine({ tone: 'needs', word: 'Pide un código' }, now)).toBe(
      'Pide un código',
    )
  })

  it('names an account without repeating the bank its header names', () => {
    const login = { title: 'Acme Bank · t**t' }
    expect(
      syncfyAccountTitle(
        { label: 'Acme Bank · ACME Checking · ••0001', last4: '0001' },
        login,
      ),
    ).toBe('ACME Checking ••0001')
    expect(
      syncfyAccountTitle({ label: 'Cuenta de cheques', last4: '1234' }, login),
    ).toBe('Cuenta de cheques ••1234')
    expect(syncfyAccountTitle({ label: '' }, login)).toBe('Cuenta')
  })

  it('tells two logins at one bank apart by the code one asks', () => {
    const now = new Date(2026, 10, 7, 14, 0, 0)
    expect(
      conexionLine(
        {
          tone: 'ok',
          word: 'Conectada',
          asks_code: true,
          refreshed_at: '2026-11-07 13:00:00',
        },
        now,
      ),
    ).toMatch(/^Pide código, actualizada hace 1 h$/)
  })

  it('adds up what waits for the person, in words', () => {
    expect(waitingOf(LOGIN)).toEqual({ revisar: 1, sin_enlazar: 12 })
    expect(waitingText(waitingOf(LOGIN))).toBe(
      '1 por revisar, 12 esperan una cuenta',
    )
    expect(waitingText({ revisar: 0, sin_enlazar: 1 })).toBe(
      '1 espera una cuenta',
    )
    expect(waitingText({})).toBe('')
    expect(waitingText({ revisar: 1200, sin_enlazar: 7562 })).toBe(
      '1,200 por revisar, 7,562 esperan una cuenta',
    )
  })

  it('says on the list how many accounts are unlinked and what they hold back', () => {
    // doco 2026-11-11: BBVA synced 96 movements into two unlinked accounts and read as broken.
    const bbva = {
      accounts: [
        {
          name: 'deb',
          linked: false,
          type: 'Checking',
          waiting: { sin_enlazar: 80 },
        },
        {
          name: 'oro',
          linked: false,
          type: 'Credit Card',
          waiting: { sin_enlazar: 16 },
        },
        { name: 'sat', linked: false, type: 'Tax' },
      ],
    }
    expect(unlinkedText(bbva, 96)).toBe(
      '2 cuentas sin enlazar: 96 movimientos esperan',
    )
    expect(unlinkedText({ accounts: [bbva.accounts[0]] }, 1)).toBe(
      '1 cuenta sin enlazar: 1 movimiento espera',
    )
  })

  it('no longer carries a way to open Syncfy or act on a login', () => {
    for (const gone of [
      'syncfy',
      'stepLabel',
      'askText',
      'readyText',
      'jobOf',
      'QUE_CONECTAS',
    ])
      expect(conectados[gone]).toBeUndefined()
  })
})

describe('ConexionDetalle', () => {
  let host, app
  beforeEach(() => {
    state.call.mockReset()
    state.route = { query: {}, params: {} }
    host = document.createElement('div')
    document.body.appendChild(host)
  })
  afterEach(() => {
    app?.unmount()
    host.remove()
  })
  const mount = (can, conexion = LOGIN) => {
    state.call.mockImplementation(async (method) => {
      if (method === 'crm.api.bancos.conexion')
        return { conexion, revisar: REVISAR, can }
      return {}
    })
    app = createApp({
      render: () => h(ConexionDetalle, { name: 'cred-1' }),
    })
    app.mount(host)
  }
  const HISTORY = {
    ...LOGIN,
    enabled: false,
    word: 'Ya no se sincroniza',
    tone: 'off',
    step: null,
    detail:
      'Syncfy ya no se usa. Lo que trajo se queda en tus cuentas; los movimientos nuevos llegan con los avisos del banco o con el estado de cuenta.',
    refreshed_at: '2026-11-20 19:07:25',
  }

  it('reads a login as history while the connector is off, with nothing to tap', async () => {
    mount({ conectados: true, conectar: false, contador: false }, HISTORY)
    await flush()
    expect(host.querySelector('h1').textContent).toBe('BBVA')
    expect(
      host.querySelector('[data-bancos-conexion-estado]').textContent.trim(),
    ).toBe('Ya no se sincroniza')
    expect(host.textContent).toContain('Syncfy ya no se usa.')
    // no last refresh, no step, no link, no retry: only what it brought
    expect(host.textContent).not.toContain('Actualizada')
    expect(host.querySelectorAll('button')).toHaveLength(0)
    expect(host.querySelector('[data-bancos-conexion-escritorio]')).toBeNull()
    const rows = [...host.querySelectorAll('[data-syncfy-account]')]
    expect(
      rows.map((r) => r.querySelector('[data-title]').textContent),
    ).toEqual(['Cuenta de cheques ••1234', 'Tarjeta oro ••9876'])
    expect(rows[1].querySelector('[data-subtitle]').textContent).toBe(
      'Sin enlazar, 12 movimientos no entraron a Bancos',
    )
    expect(host.textContent).not.toContain('Enlazar')
    expect(
      host.querySelector('[data-syncfy-movimiento="mov-1"]').textContent,
    ).toContain('está en USD')
    // the page never calls the connector
    expect(
      state.call.mock.calls.every(([m]) => m === 'crm.api.bancos.conexion'),
    ).toBe(true)
  })

  it('sends a manager to the Desk form while the connector still runs', async () => {
    mount({ conectados: true, conectar: true })
    await flush()
    const desk = host.querySelector('[data-bancos-conexion-escritorio]')
    expect(desk.getAttribute('href')).toBe('/app/syncfy-connection/cred-1')
    expect(desk.textContent).toContain('Administrar en el escritorio')
    expect(host.querySelector('[data-bancos-conexion-paso]')).toBeNull()
    expect(host.querySelector('[data-bancos-conexion-acciones]')).toBeNull()
    expect(host.querySelectorAll('button')).toHaveLength(0)
  })

  it('does not repeat the name of an account created from this one', async () => {
    const [first, second] = LOGIN.accounts
    mount(
      { conectados: true, conectar: false },
      {
        ...LOGIN,
        accounts: [
          { ...first, cuenta_label: 'Cuenta de cheques' },
          {
            ...second,
            cuenta_label: 'Tarjeta Oro',
            linked: true,
            contador: true,
          },
        ],
      },
    )
    await flush()
    const lines = [
      ...host.querySelectorAll('[data-syncfy-account] [data-subtitle]'),
    ]
    expect(lines.map((l) => l.textContent)).toEqual([
      'Llega a su cuenta en Bancos, 1 por revisar',
      'Llega a su cuenta en Bancos (Contador)',
    ])
  })

  it('sends a movement Contador held to Contador, and nothing else is a button', async () => {
    mount({ conectados: true, conectar: false, contador: true })
    await flush()
    const row = host.querySelector('[data-syncfy-movimiento="mov-2"]')
    const link = row.querySelector('[data-bancos-revisar-contador]')
    expect(link.textContent.trim()).toBe('Revisar en Contador')
    expect(link.getAttribute('href')).toBe('/contador/bancos')
    expect(host.querySelectorAll('button')).toHaveLength(0)
  })

  it('tells someone without Contador whom to ask about a movement Contador held', async () => {
    mount({ conectados: true, conectar: false, contador: false })
    await flush()
    const row = host.querySelector('[data-syncfy-movimiento="mov-2"]')
    expect(row.querySelector('[data-bancos-revisar-contador]')).toBeNull()
    expect(
      row
        .querySelector('[data-bancos-revisar-contador-pide]')
        .textContent.trim(),
    ).toBe('Se revisa en Contador. Pide al área de contabilidad que lo vea.')
  })
})

describe('ConexionesSeccion', () => {
  let host, app
  beforeEach(() => {
    state.call.mockReset()
    state.replace.mockReset()
    state.route = { query: {}, params: {} }
    host = document.createElement('div')
    document.body.appendChild(host)
  })
  afterEach(() => {
    app?.unmount()
    host.remove()
  })
  const OK = {
    ...LOGIN,
    name: 'cred-2',
    title: 'Banorte · ana',
    bank: 'Banorte',
    status: 'Connected',
    word: 'Conectada',
    tone: 'ok',
    step: 'sync',
    refreshed_at: '',
    accounts: [],
  }
  const OFF = {
    ...OK,
    name: 'cred-3',
    title: 'HSBC · ana',
    bank: 'HSBC',
    word: 'Desconectada',
    tone: 'off',
  }
  let reported
  const mount = (can, conexiones = [LOGIN, OK, OFF], enabled = true) => {
    reported = []
    state.call.mockResolvedValue({ enabled, conexiones, can })
    app = createApp({
      render: () =>
        h(ConexionesSeccion, {
          company: 'Grupo Doco',
          can,
          onNeeds: (list) => reported.push(list.map((c) => c.name)),
        }),
    })
    app.mount(host)
  }
  const history = (c) => ({
    ...c,
    word: 'Ya no se sincroniza',
    tone: 'off',
    step: null,
  })

  it('reports the logins that need the person, for the chip on the total', async () => {
    mount({ conectados: true, conectar: true })
    await flush()
    expect(reported.at(-1)).toEqual(['cred-1'])
    app.unmount()
    expect(reported.at(-1)).toEqual([])
  })

  it('lists the logins, flags the one that needs the person, folds the off ones', async () => {
    mount({ conectados: true, conectar: true })
    await flush()
    expect(state.call).toHaveBeenCalledWith('crm.api.bancos.conexiones', {
      company: 'Grupo Doco',
    })
    const rows = [...host.querySelectorAll('[data-conexion]')]
    expect(rows.map((r) => r.dataset.conexion)).toEqual(['cred-1', 'cred-2'])
    expect(rows[0].querySelector('[data-conexion-aviso]').textContent).toBe(
      'Hay que reconectar',
    )
    expect(
      host.querySelector('[data-bancos-conexiones-apagadas]').textContent,
    ).toContain('Desconectadas')
    expect(host.textContent).not.toContain('HSBC')
  })

  it('never offers to connect a bank, to a manager or anyone else', async () => {
    for (const can of [
      { conectados: true, conectar: true },
      { conectados: true, conectar: false },
    ]) {
      mount(can, [])
      await flush()
      expect(host.querySelector('[data-bancos-conectar-fila]')).toBeNull()
      expect(host.querySelector('[data-bancos-conexiones-invita]')).toBeNull()
      expect(host.textContent).not.toContain('Conectar')
      app.unmount()
    }
    app = null
  })

  it('lists what Syncfy brought as history while the connector is off', async () => {
    mount(
      { conectados: true, conectar: false },
      [history(LOGIN), history(OK), history(OFF)],
      false,
    )
    await flush()
    expect(host.querySelector('h2').textContent.trim()).toBe(
      'Lo que trajo Syncfy',
    )
    expect(
      host.querySelector('[data-bancos-conexiones-historial]').textContent,
    ).toContain('Ya no se sincroniza')
    // every login stays listed (none folded) and opens its read-only page
    const rows = [...host.querySelectorAll('[data-conexion]')]
    expect(rows.map((r) => r.dataset.conexion)).toEqual([
      'cred-1',
      'cred-2',
      'cred-3',
    ])
    expect(JSON.parse(rows[0].querySelector('[data-to]').dataset.to)).toEqual({
      name: 'BancoConexion',
      params: { conexion: 'cred-1' },
      query: {},
    })
    expect(host.querySelector('[data-conexion-aviso]')).toBeNull()
    expect(host.querySelector('[data-bancos-conexiones-apagadas]')).toBeNull()
    expect(reported.at(-1)).toEqual([])
  })

  it('shows no history section for a company Syncfy brought nothing for', async () => {
    mount({ conectados: true, conectar: false }, [], false)
    await flush()
    expect(state.call).toHaveBeenCalled()
    expect(host.querySelector('[data-bancos-conexiones]')).toBeNull()
  })

  it('names each login by its bank, and two at one bank by who logs in', async () => {
    const TWIN = { ...LOGIN, name: 'cred-4', user: 'usuario m**a' }
    mount({ conectados: true, conectar: true }, [LOGIN, OK])
    await flush()
    const titles = () =>
      [...host.querySelectorAll('[data-conexion] [data-title]')].map(
        (t) => t.textContent,
      )
    expect(titles()).toEqual(['BBVA', 'Banorte'])
    app.unmount()
    mount({ conectados: true, conectar: true }, [LOGIN, TWIN, OK])
    await flush()
    expect(titles()).toEqual([
      'BBVA, usuario ana',
      'BBVA, usuario m**a',
      'Banorte',
    ])
  })

  it('stays out of the page where there are no logins to read', async () => {
    mount({ conectados: false, conectar: false })
    await flush()
    expect(host.querySelector('[data-bancos-conexiones]')).toBeNull()
    expect(state.call).not.toHaveBeenCalled()
  })
})

describe('CuentasLista', () => {
  let host, app
  beforeEach(() => {
    state.call.mockReset()
    state.push.mockReset()
    state.route = { query: { empresa: 'Grupo Doco' }, params: {} }
    host = document.createElement('div')
    document.body.appendChild(host)
  })
  afterEach(() => {
    app?.unmount()
    host.remove()
  })
  const SECOND = {
    ...LOGIN,
    name: 'cred-9',
    title: 'Banorte · ana',
    bank: 'Banorte',
  }
  const mount = (conexiones, can = {}) => {
    state.call.mockImplementation(async (method) => {
      if (method === 'crm.api.bancos.cuentas')
        return {
          company: 'Grupo Doco',
          empresas: ['Grupo Doco'],
          currency: 'MXN',
          total: 1500,
          pending: 3,
          cards: [],
          can: {
            conectados: true,
            conectar: true,
            catalogo: false,
            ...can,
          },
        }
      if (method === 'crm.api.bancos.conexiones')
        return { enabled: true, conexiones, can: { conectar: true } }
      if (method === 'crm.api.bancos.avisos_resumen') return {}
      return {}
    })
    app = createApp({ render: () => h(CuentasLista) })
    app.mount(host)
  }
  const settle = async () => {
    await flush()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await flush()
  }

  it('brings a login that needs the person up to the total and opens it', async () => {
    mount([LOGIN])
    await settle()
    expect(host.querySelector('[data-bancos-pending]').textContent).toContain(
      '3 movimientos por explicar',
    )
    const chip = host.querySelector('[data-bancos-conexion-aviso]')
    expect(chip.textContent.trim()).toBe('BBVA: hay que reconectar')
    chip.click()
    expect(state.push).toHaveBeenCalledWith({
      name: 'BancoConexion',
      params: { conexion: 'cred-1' },
      query: { empresa: 'Grupo Doco' },
    })
  })

  it('counts several and shows nothing when every login works', async () => {
    mount([LOGIN, SECOND])
    await settle()
    expect(
      host.querySelector('[data-bancos-conexion-aviso]').textContent.trim(),
    ).toBe('2 conexiones necesitan atención')
    app.unmount()
    mount([{ ...LOGIN, tone: 'ok', word: 'Conectada' }])
    await settle()
    expect(host.querySelector('[data-bancos-conexion-aviso]')).toBeNull()
  })

  it('says how the bank arrives: notices, statements by mail, an upload', async () => {
    mount([], { conectados: false, conectar: false, estados: true })
    await settle()
    const section = host.querySelector('[data-bancos-como-llega]')
    expect(section.querySelector('h2').textContent.trim()).toBe(
      'Cómo llega tu banco',
    )
    const mail = section.querySelector('[data-bancos-estados-correo]')
    const upload = section.querySelector('[data-bancos-subir-estado]')
    expect(mail.textContent).toContain('Estados de cuenta por correo')
    expect(upload.textContent).toContain('Subir un estado de cuenta')
    for (const row of [mail, upload])
      expect(row.querySelector('[href]').getAttribute('href')).toBe(
        '/contador/bancos?tab=fuentes',
      )
    expect(host.textContent).not.toContain('Conectar un banco')
    expect(host.textContent).not.toContain('Syncfy')
  })

  it('leaves the section out where the plan has no bank automation', async () => {
    mount([], {
      conectados: false,
      conectar: false,
      estados: false,
      avisos: false,
    })
    await settle()
    expect(host.querySelector('[data-bancos-como-llega]')).toBeNull()
  })
})
