import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, h, nextTick } from 'vue'
import FiscalMx from '@/pages/FiscalMx.vue'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => mocks.call(...args),
  toast: {
    success: (...args) => mocks.toastSuccess(...args),
    error: (...args) => mocks.toastError(...args),
  },
}))

vi.mock('@/components/ui', () => {
  const AppBar = {
    props: ['title', 'context', 'back', 'backLabel', 'loading'],
    setup:
      (props, { slots }) =>
      () =>
        h('header', { 'data-appbar': true }, [
          h('h1', props.title),
          slots.actions?.(),
        ]),
  }
  const Button = {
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
            disabled: props.disabled || props.loading,
            onClick: (e) => emit('click', e),
          },
          props.label,
        ),
  }
  const EmptyState = {
    props: ['title', 'message', 'action', 'state'],
    emits: ['action'],
    setup:
      (props, { emit, attrs }) =>
      () =>
        h('div', { ...attrs, 'data-empty-state': props.state || 'empty' }, [
          h('p', props.title),
          props.message ? h('p', props.message) : null,
          props.action
            ? h(
                'button',
                { type: 'button', onClick: () => emit('action') },
                props.action,
              )
            : null,
        ]),
  }
  const KpiGrid = {
    setup:
      (_, { slots, attrs }) =>
      () =>
        h('div', attrs, slots.default?.()),
  }
  const KpiTile = {
    props: ['label', 'value', 'hint', 'tone'],
    setup:
      (props, { attrs }) =>
      () =>
        h('div', { ...attrs, 'data-kpi-tone': props.tone || 'default' }, [
          h('span', props.label),
          h('strong', props.value),
          props.hint ? h('small', props.hint) : null,
        ]),
  }
  const Segmented = {
    props: ['modelValue', 'options', 'label'],
    emits: ['update:modelValue'],
    setup:
      (props, { emit, attrs }) =>
      () =>
        h(
          'div',
          attrs,
          (props.options || []).map((opt) =>
            h(
              'button',
              {
                type: 'button',
                'data-tab': opt.value,
                'aria-pressed': String(opt.value === props.modelValue),
                onClick: () => emit('update:modelValue', opt.value),
              },
              opt.label,
            ),
          ),
        ),
  }
  const StatusChip = {
    props: ['label', 'tone'],
    setup: (props) => () =>
      h(
        'span',
        { 'data-status-chip': true, 'data-tone': props.tone },
        props.label,
      ),
  }
  return {
    AppBar,
    Button,
    EmptyState,
    KpiGrid,
    KpiTile,
    Segmented,
    StatusChip,
  }
})

const SAMPLE_RESUMEN = {
  company: 'Comercial Norte SA de CV',
  rfc: 'EKU9003173C9',
  currency: 'MXN',
  year: 2026,
  month: 4,
  period: { start: '2026-04-01', end: '2026-04-30' },
  diot: {
    proveedores_count: 2,
    iva_acreditable_total: 2400.5,
    iva_retenido_total: 150,
    iva_no_acreditable_total: 0,
    base_total: 15000,
    columns: 54,
    avisos_count: 1,
    warnings: [
      {
        rfc: 'BAD',
        nombre: 'Proveedor Incompleto',
        avisos: ['falta el RFC del proveedor (12 o 13 caracteres)'],
      },
    ],
    rows: [
      {
        rfc: 'AAA010101AAA',
        nombre: 'Proveedor Uno SA',
        tipo_tercero: '04',
        tipo_operacion: '85',
        base_16: 10000,
        base_8: 0,
        iva_16: 1600,
        iva_8: 0,
        iva_import_16: 0,
        iva_retenido: 0,
      },
      {
        rfc: 'BBB020202BBB',
        nombre: 'Servicios Frontera SA',
        tipo_tercero: '04',
        tipo_operacion: '03',
        base_16: 0,
        base_8: 10000,
        iva_16: 0,
        iva_8: 800.5,
        iva_import_16: 0,
        iva_retenido: 150,
      },
    ],
  },
  contabilidad_electronica: {
    aplica: true,
    estado: 'obligada',
    motivo: 'PM obligada',
    catalogo: {
      listo: true,
      cuentas_mapeadas: 12,
      cuentas_totales: 12,
      cobertura_pct: 100,
    },
    balanza: { listo: true, movimientos: 45 },
    polizas: { listo: true, movimientos: 45 },
  },
  sat_69b: {
    company: 'Comercial Norte SA de CV',
    total_revisados: 2,
    alertas_count: 1,
    definitivos_count: 1,
    presuntos_count: 0,
    limpios_count: 1,
    ultima_actualizacion: '2026-04-01',
    proveedores: [
      {
        rfc: 'DEF010101AA1',
        supplier: 'SUP-01',
        nombre: 'Facturera Riesgo SA',
        situacion: 'Definitivo',
        nivel_riesgo: 'critico',
        en_riesgo: true,
        publicacion: 'DOF 15/01/2026',
      },
      {
        rfc: 'AAA010101AAA',
        supplier: 'SUP-02',
        nombre: 'Proveedor Uno SA',
        situacion: 'Sin coincidencia',
        nivel_riesgo: 'limpio',
        en_riesgo: false,
        publicacion: '',
      },
    ],
  },
  nomina: {
    empleados_activos: 3,
    empleados_calculados: 2,
    sin_sbc_count: 1,
    sin_nss_count: 1,
    dias_mes: 30,
    uma_diaria: 117.31,
    prima_riesgo_pct: 0.54355,
    prima_riesgo_configurada: true,
    patronal_estimado: 7450.25,
    obrero_estimado: 980.1,
    infonavit_estimado: 1500.0,
    total_estimado: 8430.35,
    datos_faltantes: null,
    empleados: [
      {
        employee: 'EMP-001',
        employee_name: 'Ana Lopez',
        sbc: 520,
        nss_capturado: true,
        patronal: 4100.25,
        obrero: 520.1,
        infonavit: 780,
        falta_sbc: false,
      },
      {
        employee: 'EMP-002',
        employee_name: 'Carlos Ruiz',
        sbc: 0,
        nss_capturado: false,
        patronal: 0,
        obrero: 0,
        infonavit: 0,
        falta_sbc: true,
      },
    ],
    ptu: {
      anio_utilidad: 2025,
      porcentaje_ley: 10,
      exento_umas: 15,
      fecha_limite_moral: '2026-05-30',
      fecha_limite_fisica: '2026-06-29',
      en_ventana: true,
      empleados_elegibles: 2,
      empleados_con_salario: 2,
      empleados_sin_salario: 1,
      listo: false,
    },
  },
}

let app
let root

beforeEach(() => {
  window.sysdefaults = { currency: 'MXN' }
  window.country_code = 'MX'
})

afterEach(() => {
  app?.unmount()
  root?.remove()
  mocks.call.mockReset()
  mocks.toastSuccess.mockReset()
  mocks.toastError.mockReset()
  vi.restoreAllMocks()
})

async function settle() {
  for (let i = 0; i < 4; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

async function mountPage(handler) {
  mocks.call.mockImplementation(
    handler ||
      (async (method) => {
        if (method.endsWith('.resumen_fiscal_mx')) return SAMPLE_RESUMEN
        if (method.endsWith('.generar_diot_txt')) {
          return {
            filename: 'DIOT_EKU9003173C9_202604.txt',
            content: '04|85|AAA010101AAA|' + '|'.repeat(50) + '01',
            warnings: SAMPLE_RESUMEN.diot.warnings,
          }
        }
        if (method.endsWith('.verificar_proveedores_69b')) {
          return SAMPLE_RESUMEN.sat_69b
        }
        return null
      }),
  )
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ render: () => h(FiscalMx) })
  app.mount(root)
  await settle()
  return root
}

describe('FiscalMx compliance hub', () => {
  it('loads monthly summary, renders KPI strip and Contabilidad Electrónica pills', async () => {
    const el = await mountPage()
    expect(mocks.call).toHaveBeenCalledWith(
      'erpnext_mexico_compliance.fiscal.workspace_mx.resumen_fiscal_mx',
      expect.objectContaining({
        year: expect.any(Number),
        month: expect.any(Number),
      }),
    )
    expect(
      el.querySelector('[data-testid="kpi-diot-proveedores"]').textContent,
    ).toContain('2')
    expect(
      el.querySelector('[data-testid="kpi-iva-acreditable"]').textContent,
    ).toContain('2,400.50')
    const kpi69b = el.querySelector('[data-testid="kpi-alertas-69b"]')
    expect(kpi69b.textContent).toContain('1')
    expect(kpi69b.getAttribute('data-kpi-tone')).toBe('danger')
    expect(
      el.querySelector('[data-testid="kpi-empleados-imss"]').textContent,
    ).toContain('3')
    const strip = el.querySelector('[data-testid="conta-electronica-strip"]')
    expect(strip.textContent).toContain('Catálogo listo (12/12)')
    expect(strip.textContent).toContain('Balanza lista')
    expect(strip.textContent).toContain('Pólizas listas')
  })

  it('reloads summary when month or year selector changes', async () => {
    const el = await mountPage()
    const monthSelect = el.querySelector('[data-testid="select-month"]')
    monthSelect.value = '2'
    monthSelect.dispatchEvent(new Event('change'))
    await settle()
    expect(mocks.call).toHaveBeenLastCalledWith(
      'erpnext_mexico_compliance.fiscal.workspace_mx.resumen_fiscal_mx',
      expect.objectContaining({ month: 2 }),
    )
  })

  it('renders DIOT preview table, warnings, and triggers 1-tap .txt download', async () => {
    const createUrl = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:diot-test')
    const revokeUrl = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {})
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    const el = await mountPage()
    expect(
      el.querySelector('[data-testid="diot-warnings"]').textContent,
    ).toContain('Proveedor Incompleto')
    const rows = el.querySelectorAll('[data-testid="diot-table"] tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('AAA010101AAA')

    el.querySelector('[data-testid="btn-download-diot"]').click()
    await settle()

    expect(mocks.call).toHaveBeenCalledWith(
      'erpnext_mexico_compliance.fiscal.workspace_mx.generar_diot_txt',
      expect.objectContaining({ company: 'Comercial Norte SA de CV' }),
    )
    expect(createUrl).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeUrl).toHaveBeenCalledWith('blob:diot-test')
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      'Archivo DIOT_EKU9003173C9_202604.txt descargado',
    )
  })

  it('switches to Lista 69-B tab, filters suppliers, and verifies explicit RFCs', async () => {
    const el = await mountPage()
    el.querySelector('[data-tab="efos"]').click()
    await settle()

    expect(
      el.querySelectorAll('[data-testid="efos-table"] tbody tr'),
    ).toHaveLength(2)
    const search = el.querySelector('[data-testid="efos-search"]')
    search.value = 'DEF010101AA1'
    search.dispatchEvent(new Event('input'))
    await settle()
    expect(
      el.querySelectorAll('[data-testid="efos-table"] tbody tr'),
    ).toHaveLength(1)

    const manual = el.querySelector('[data-testid="efos-manual-rfcs"]')
    manual.value = 'PRE020202BB2'
    manual.dispatchEvent(new Event('input'))
    await settle()
    el.querySelector('[data-testid="btn-check-manual-rfcs"]').click()
    await settle()

    expect(mocks.call).toHaveBeenCalledWith(
      'erpnext_mexico_compliance.fiscal.workspace_mx.verificar_proveedores_69b',
      {
        company: 'Comercial Norte SA de CV',
        rfcs: 'PRE020202BB2',
      },
    )
  })

  it('switches to Nómina e IMSS tab and displays IMSS, PTU, checks, and employee breakdown', async () => {
    const el = await mountPage()
    el.querySelector('[data-tab="nomina"]').click()
    await settle()

    expect(
      el.querySelector('[data-testid="nomina-patronal"]').textContent,
    ).toContain('7,450.25')
    expect(
      el.querySelector('[data-testid="nomina-infonavit"]').textContent,
    ).toContain('1,500.00')
    expect(
      el.querySelector('[data-testid="nomina-ptu-card"]').textContent,
    ).toContain('2026-05-30')
    expect(
      el.querySelector('[data-testid="nomina-checks"]').textContent,
    ).toContain('sin salario base de cotización')
    const empRows = el.querySelectorAll('[data-testid="nomina-table"] tbody tr')
    expect(empRows).toHaveLength(2)
    expect(empRows[1].textContent).toContain('Sin capturar')
  })

  it('shows error state and retries cleanly when summary call fails', async () => {
    let attempts = 0
    const el = await mountPage(async () => {
      attempts += 1
      if (attempts === 1) throw new Error('Sin conexión con el servidor')
      return SAMPLE_RESUMEN
    })
    const errBox = el.querySelector('[data-testid="fiscal-error"]')
    expect(errBox.textContent).toContain('Sin conexión con el servidor')
    errBox.querySelector('button').click()
    await settle()
    expect(el.querySelector('[data-testid="fiscal-kpis"]')).not.toBeNull()
  })

  it('registers /bancos/fiscal-mx route as BancosFiscalMx in router.js', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const routerSrc = readFileSync(resolve(here, '../../src/router.js'), 'utf8')
    expect(routerSrc).toContain("path: '/bancos/fiscal-mx'")
    expect(routerSrc).toContain("name: 'BancosFiscalMx'")
    expect(routerSrc).toContain("title: 'Cumplimiento fiscal MX'")
  })
})
