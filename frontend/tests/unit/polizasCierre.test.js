import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import PolizasCierre from '@/pages/PolizasCierre.vue'

const api = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({ call: (...args) => api.call(...args) }))
// The sheet in place, so a spec reads its fields without following a Teleport.
vi.mock('@/components/ui/BottomSheet.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['open', 'title', 'subtitle', 'dismissible', 'flush'],
      emits: ['update:open'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('div', { role: 'dialog', 'aria-label': props.title }, [
                props.subtitle,
                slots.header?.(),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})

const SAMPLE_POLIZAS = {
  company: 'Demo Co',
  currency: 'USD',
  acc_frozen_upto: '2026-03-31',
  can_create: true,
  can_submit: true,
  can_lock: true,
  voucher_types: ['Journal Entry', 'Opening Entry', 'Depreciation Entry'],
  default_cost_center: 'Main - DC',
  accounts: [
    {
      name: '1110 - Bank - DC',
      label: 'Bank',
      account_number: '1110',
      root_type: 'Asset',
      is_pl: false,
    },
    {
      name: '5110 - Rent - DC',
      label: 'Rent',
      account_number: '5110',
      root_type: 'Expense',
      is_pl: true,
    },
    {
      name: '2110 - Payable - DC',
      label: 'Payable',
      account_number: '2110',
      root_type: 'Liability',
      is_pl: false,
    },
  ],
  polizas: [
    {
      name: 'ACC-JV-2026-0001',
      posting_date: '2026-04-15',
      voucher_type: 'Journal Entry',
      user_remark: 'Renta abril',
      total_debit: 1500,
      total_credit: 1500,
      docstatus: 1,
      status: 'Contabilizada',
      status_key: 'submitted',
      is_reversal: false,
      reversal_of: null,
      reversed_by: null,
      reversible: true,
      line_count: 2,
      accounts: [
        {
          account: '5110 - Rent - DC',
          debit: 1500,
          credit: 0,
          cost_center: 'Main - DC',
        },
        {
          account: '1110 - Bank - DC',
          debit: 0,
          credit: 1500,
          cost_center: '',
        },
      ],
    },
    {
      name: 'ACC-JV-2026-0002',
      posting_date: '2026-04-16',
      voucher_type: 'Journal Entry',
      user_remark: 'Ajuste en borrador',
      total_debit: 300,
      total_credit: 300,
      docstatus: 0,
      status: 'Borrador',
      status_key: 'draft',
      is_reversal: false,
      reversal_of: null,
      reversed_by: null,
      reversible: false,
      line_count: 2,
      accounts: [],
    },
  ],
  total: 2,
}

const SAMPLE_CIERRE = {
  company: 'Demo Co',
  currency: 'USD',
  period: { year: 2026, month: 4, start: '2026-04-01', end: '2026-04-30' },
  semaforo: 'amarillo',
  ready: true,
  progress: { ok: 3, total: 4, pct: 75 },
  checks: [
    {
      key: 'bancos_sin_conciliar',
      label: 'Movimientos bancarios sin conciliar',
      estado: 'warn',
      count: 2,
      detail: '2 movimiento(s) bancario(s) con saldo pendiente de conciliar.',
      route: '/bancos',
    },
    {
      key: 'documentos_borrador',
      label: 'Documentos en borrador en el período',
      estado: 'ok',
      count: 0,
      detail: 'No hay pólizas, facturas ni pagos en borrador.',
      route: '/bancos/polizas',
    },
    {
      key: 'por_explicar',
      label: 'Movimientos sin clasificar («Por explicar»)',
      estado: 'ok',
      count: 0,
      detail: 'Sin movimientos bancarios por explicar en el período.',
      route: '/bancos/por-explicar',
    },
    {
      key: 'balanza_cuadrada',
      label: 'Balanza de comprobación (cargos = abonos)',
      estado: 'ok',
      count: 0,
      detail: 'Cuadra al centavo en el libro mayor del período.',
      route: '/bancos/balanza',
    },
    {
      key: 'bloqueo_periodo',
      label: 'Bloqueo contable del período',
      estado: 'warn',
      count: 1,
      detail: 'Abierto (último bloqueo: 2026-03-31).',
      route: null,
    },
  ],
  trial_balance: { debit: 5000, credit: 5000, difference: 0, balanced: true },
  drafts: {
    journal_entries: 0,
    sales_invoices: 0,
    purchase_invoices: 0,
    payment_entries: 0,
    total: 0,
  },
  freeze: {
    acc_frozen_upto: '2026-03-31',
    is_locked: false,
    period_closing_voucher: null,
  },
  can_lock: true,
  sat_installed: false,
  sat_cierre: null,
  sat_error: null,
}

const SERVICE = 'doco.workspaces.polizas_cierre'

describe('PolizasCierre.vue', () => {
  let app
  let host
  let router
  let answers

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-05-12T12:00:00') })
    answers = {
      listar_polizas: () => SAMPLE_POLIZAS,
      cierre_estado: () => SAMPLE_CIERRE,
    }
    api.call.mockReset()
    api.call.mockImplementation(async (method, args) =>
      answers[method.split('.').pop()](args),
    )
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
    vi.useRealTimers()
  })

  async function settle() {
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }
  async function open(path) {
    const page = { render: () => null }
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/bancos', name: 'Bancos', component: page },
        { path: '/bancos/polizas', name: 'Polizas', component: PolizasCierre },
        {
          path: '/bancos/cierre',
          name: 'CierrePeriodo',
          component: PolizasCierre,
        },
        {
          path: '/documentos/tipo/:doctype',
          name: 'DocumentosTipo',
          component: page,
        },
        { path: '/:rest(.*)*', component: page },
      ],
    })
    await router.push(path)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(PolizasCierre) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(host)
    await settle()
  }
  const $ = (selector) => host.querySelector(selector)
  const row = (name) => $(`[data-poliza-row="${name}"]`)
  const tap = async (el) => {
    el.click()
    await settle()
  }
  const appears = (selector) =>
    vi.waitFor(() => {
      const el = $(selector)
      expect(el, selector).toBeTruthy()
      return el
    })
  async function type(selector, value) {
    const el = $(selector)
    expect(el, `missing ${selector}`).toBeTruthy()
    el.value = value
    el.dispatchEvent(
      new Event(el.tagName === 'SELECT' ? 'change' : 'input', {
        bubbles: true,
      }),
    )
    await nextTick()
  }
  const sent = (method) =>
    api.call.mock.calls.find(([name]) => name === `${SERVICE}.${method}`)?.[1]

  describe('the journal', () => {
    it('names each entry by what it was for and marks only the ones that are not posted', async () => {
      await open('/bancos/polizas')
      expect(api.call).toHaveBeenCalledWith(`${SERVICE}.listar_polizas`, {})
      expect(row('ACC-JV-2026-0001').textContent).toContain('Renta abril')
      expect(
        row('ACC-JV-2026-0001').querySelector('[data-ui-status]'),
      ).toBeNull()
      expect(
        row('ACC-JV-2026-0002').querySelector('[data-ui-status]').textContent,
      ).toContain('Borrador')
    })

    it('shows an entry’s lines in place, with reversing only where it can be reversed', async () => {
      await open('/bancos/polizas')
      await tap(row('ACC-JV-2026-0001').querySelector('[data-poliza-abrir]'))
      expect($('[data-poliza-lines]').textContent).toContain('5110 - Rent - DC')
      expect($('[data-poliza-revert="ACC-JV-2026-0001"]')).toBeTruthy()
      await tap(row('ACC-JV-2026-0002').querySelector('[data-poliza-abrir]'))
      expect($('[data-poliza-revert]')).toBeNull()
      // A draft is posted on its own record.
      expect($('[data-poliza-documento]').textContent).toContain(
        'Open to post it',
      )
      await tap($('[data-poliza-documento]'))
      expect(router.currentRoute.value.fullPath).toBe(
        '/documentos/tipo/Journal%20Entry/ACC-JV-2026-0002',
      )
    })

    it('opens the folio another page linked', async () => {
      answers.listar_polizas = ({ query }) => ({
        ...SAMPLE_POLIZAS,
        polizas: SAMPLE_POLIZAS.polizas.filter((p) => p.name === query),
      })
      await open('/bancos/polizas?buscar=ACC-JV-2026-0001')
      expect(sent('listar_polizas')).toEqual({ query: 'ACC-JV-2026-0001' })
      expect($('[data-poliza-lines]')).toBeTruthy()
    })

    it('still reaches a linked folio older than the ones the server searches', async () => {
      answers.listar_polizas = () => ({ ...SAMPLE_POLIZAS, polizas: [] })
      await open('/bancos/polizas?buscar=ACC-JV-2024-0009')
      const way = $('[data-pane-state="empty"] button')
      expect(way.textContent).toContain('ACC-JV-2024-0009')
      await tap(way)
      expect(router.currentRoute.value.fullPath).toBe(
        '/documentos/tipo/Journal%20Entry/ACC-JV-2024-0009',
      )
    })

    it('keeps the chosen state in the address', async () => {
      await open('/bancos/polizas')
      await tap($('[data-chip="draft"]'))
      expect(router.currentRoute.value.query).toEqual({ estado: 'draft' })
      expect(api.call.mock.lastCall[1]).toEqual({ estado: 'draft' })
    })

    it('keeps the list on screen when refreshing it fails', async () => {
      await open('/bancos/polizas')
      answers.listar_polizas = () => {
        throw new Error('Sin conexión')
      }
      window.dispatchEvent(new Event('focus'))
      await settle()
      expect(api.call).toHaveBeenCalledTimes(2)
      expect(row('ACC-JV-2026-0001')).toBeTruthy()
      // Another list has nothing to keep: it says why.
      await tap($('[data-chip="draft"]'))
      expect($('[data-polizas-error]').textContent).toContain('Sin conexión')
    })

    it('posts an entry only once its debits and credits balance', async () => {
      answers.crear_poliza = () => ({ name: 'ACC-JV-2026-0099', docstatus: 1 })
      await open('/bancos/polizas')
      await tap($('[data-polizas-new]'))
      await appears('[data-poliza-composer]')
      const submit = () => $('[data-poliza-submit]')
      expect(submit().disabled).toBe(true)

      await type('select[data-line-account="0"]', '5110 - Rent - DC')
      await type('input[data-line-debit="0"]', '150.00')
      await type('select[data-line-account="1"]', '1110 - Bank - DC')
      await type('input[data-line-credit="1"]', '100.00')
      expect($('[data-composer-balance-text]').textContent).toContain('50.00')
      expect(submit().disabled).toBe(true)

      await tap($('[data-composer-add-line]'))
      await type('input[data-line-credit="2"]', '50.00')
      // It balances, but a line has no account yet: the foot says what is left.
      expect($('[data-composer-balance-text]').textContent).toContain(
        'needs its account',
      )
      expect(submit().disabled).toBe(true)
      await type('select[data-line-account="2"]', '2110 - Payable - DC')
      expect(submit().disabled).toBe(false)

      await tap(submit())
      const args = sent('crear_poliza')
      expect(args).toMatchObject({
        company: 'Demo Co',
        posting_date: '2026-05-12',
        voucher_type: 'Journal Entry',
        submit: 1,
        request_id: expect.stringMatching(/^je-/),
      })
      expect(JSON.parse(args.accounts)).toEqual([
        { account: '5110 - Rent - DC', debit: 150, credit: 0 },
        { account: '1110 - Bank - DC', debit: 0, credit: 100 },
        { account: '2110 - Payable - DC', debit: 0, credit: 50 },
      ])
      expect($('[data-polizas-banner]').textContent).toContain(
        'ACC-JV-2026-0099',
      )
    })

    it('keeps what was typed when the server refuses the entry', async () => {
      answers.crear_poliza = () => {
        throw new Error('El periodo está bloqueado.')
      }
      await open('/bancos/polizas')
      await tap($('[data-polizas-new]'))
      await appears('[data-poliza-composer]')
      await type('select[data-line-account="0"]', '5110 - Rent - DC')
      await type('input[data-line-debit="0"]', '10')
      await type('select[data-line-account="1"]', '1110 - Bank - DC')
      await type('input[data-line-credit="1"]', '10')
      await tap($('[data-poliza-submit]'))
      expect($('[data-composer-error]').textContent).toContain('bloqueado')
      expect($('input[data-line-debit="0"]').value).toBe('10')
    })

    it('reverses an entry with the opposite one', async () => {
      answers.revertir_poliza = () => ({ name: 'ACC-JV-2026-0100' })
      await open('/bancos/polizas')
      await tap(row('ACC-JV-2026-0001').querySelector('[data-poliza-abrir]'))
      await tap($('[data-poliza-revert]'))
      await appears('[data-revert-sheet]')
      expect(sent('revertir_poliza')).toBeUndefined()
      await tap($('[data-revert-confirm]'))
      expect(sent('revertir_poliza')).toMatchObject({
        company: 'Demo Co',
        name: 'ACC-JV-2026-0001',
        posting_date: '2026-05-12',
        request_id: expect.stringMatching(/^rev-/),
      })
      expect($('[data-polizas-banner]').textContent).toContain(
        'ACC-JV-2026-0100',
      )
    })
  })

  describe('the close', () => {
    it('opens on the last month that ended, with what is left to do first', async () => {
      await open('/bancos/cierre')
      expect(sent('cierre_estado')).toEqual({ year: 2026, month: 4 })
      expect($('[data-cierre-titulo]').textContent).toContain('1 thing left')
      const order = [...host.querySelectorAll('[data-cierre-check]')].map(
        (el) => el.dataset.cierreCheck,
      )
      expect(order[0]).toBe('bancos_sin_conciliar')
      expect(
        $('[data-cierre-check="bancos_sin_conciliar"] a').getAttribute('href'),
      ).toBe('/bancos')
      // Nothing left to do there: no door.
      expect($('[data-cierre-check="por_explicar"] a')).toBeNull()
      expect($('[data-cierre-sat]')).toBeNull()
    })

    it('follows the month in the address', async () => {
      await open('/bancos/cierre?mes=2026-02')
      expect(sent('cierre_estado')).toEqual({ year: 2026, month: 2 })
      await tap($('[data-periodo-prev]'))
      expect(router.currentRoute.value.query).toEqual({ mes: '2026-01' })
      expect(api.call.mock.lastCall[1]).toEqual({ year: 2026, month: 1 })
    })

    it('takes each kind of draft to the list where it is finished', async () => {
      const drafts = (counts) => () => ({
        ...SAMPLE_CIERRE,
        checks: SAMPLE_CIERRE.checks.map((c) =>
          c.key === 'documentos_borrador'
            ? { ...c, estado: 'warn', count: 3 }
            : c,
        ),
        drafts: { ...SAMPLE_CIERRE.drafts, ...counts },
      })
      answers.cierre_estado = drafts({ sales_invoices: 2, payment_entries: 1 })
      await open('/bancos/cierre')
      const links = [...host.querySelectorAll('[data-cierre-borrador]')]
      expect(links.map((a) => a.textContent.trim())).toEqual([
        '2 sales invoices',
        '1 payment',
      ])
      const to = new URL(links[0].getAttribute('href'), 'http://x')
      expect(decodeURIComponent(to.pathname)).toBe(
        '/documentos/tipo/Sales Invoice',
      )
      expect(JSON.parse(to.searchParams.get('de'))).toEqual([
        ['docstatus', '=', 0],
        ['posting_date', 'between', ['2026-04-01', '2026-04-30']],
        ['company', '=', 'Demo Co'],
      ])
      app.unmount()
      host.remove()
      answers.cierre_estado = drafts({ journal_entries: 3 })
      await open('/bancos/cierre')
      expect(
        $('[data-cierre-check="documentos_borrador"] a').getAttribute('href'),
      ).toBe('/bancos/polizas?estado=draft')
    })

    it('locks the month only after the sheet confirms it', async () => {
      answers.bloquear_periodo = () => ({ acc_frozen_upto: '2026-04-30' })
      await open('/bancos/cierre')
      await tap($('[data-cierre-lock-open]'))
      await appears('[data-lock-sheet]')
      expect(sent('bloquear_periodo')).toBeUndefined()
      answers.cierre_estado = () => ({
        ...SAMPLE_CIERRE,
        freeze: {
          acc_frozen_upto: '2026-04-30',
          is_locked: true,
          period_closing_voucher: null,
        },
      })
      await tap($('[data-lock-confirm]'))
      expect(sent('bloquear_periodo')).toMatchObject({
        company: 'Demo Co',
        upto_date: '2026-04-30',
        request_id: expect.stringMatching(/^lock-/),
      })
      expect($('[data-cierre-titulo]').textContent).toContain('closed')
      expect($('[data-cierre-lock-chip]').textContent).toContain('2026')
    })

    it('warns before locking a day that has not passed, and still lets them', async () => {
      answers.cierre_estado = () => ({
        ...SAMPLE_CIERRE,
        period: {
          year: 2026,
          month: 5,
          start: '2026-05-01',
          end: '2026-05-31',
        },
      })
      await open('/bancos/cierre?mes=2026-05')
      await tap($('[data-cierre-lock-open]'))
      await appears('[data-lock-sheet]')
      const said = [...host.querySelectorAll('[data-lock-warning]')].map((p) =>
        p.textContent.trim(),
      )
      expect(said.join(' ')).toContain('That day has not passed')
      expect($('[data-lock-confirm]').disabled).toBe(false)
    })

    it('says who can lock the month to someone who cannot', async () => {
      answers.cierre_estado = () => ({ ...SAMPLE_CIERRE, can_lock: false })
      await open('/bancos/cierre')
      expect($('[data-cierre-lock-open]')).toBeNull()
      expect($('[data-cierre-hero]').textContent).toContain(
        'An accounts manager locks the month',
      )
    })

    it('puts the month’s taxes beside the books where the tax app is installed', async () => {
      answers.cierre_estado = () => ({
        ...SAMPLE_CIERRE,
        sat_installed: true,
        sat_cierre: {
          semaforo: 'amarillo',
          checks: [
            {
              key: 'descarga',
              label: 'Descarga SAT',
              estado: 'ok',
              detail: '24 CFDIs emitidos sincronizados',
              accion: { ruta: '/credenciales' },
            },
            {
              key: 'efos',
              label: 'Proveedores 69-B',
              titulo: 'Revisar proveedores',
              estado: 'bad',
              detail: '1 emisor en el listado 69-B',
              accion: { ruta: '/cfdis?f=69b' },
            },
          ],
        },
      })
      await open('/bancos/cierre')
      expect($('[data-cierre-contador]').getAttribute('href')).toBe(
        '/contador/impuestos?tab=cierre',
      )
      const first = $('[data-cierre-sat-check]')
      expect(first.dataset.cierreSatCheck).toBe('efos')
      expect(first.querySelector('a').getAttribute('href')).toBe(
        '/contador/cfdis?f=69b',
      )
      expect($('[data-cierre-sat-check="descarga"] a')).toBeNull()
    })
  })
})
