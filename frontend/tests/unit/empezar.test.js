// The first setup: two steps, a button that says what is missing, and an end
// that does not say «listo» when something is not.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Empezar from '@/pages/Empezar.vue'
import { $, $$, chip, flush, mountPage, tap, text, type } from './recurrentes'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  loadShell: vi.fn(() => Promise.resolve()),
}))
vi.mock('frappe-ui', async () => ({
  ...(await (await import('./helpers/frappeUi.js')).frappeUi(['call'])),
  call: (...args) => mocks.call(...args),
}))
vi.mock('@/composables/muelleShell', async (importOriginal) => ({
  ...(await importOriginal()),
  loadShell: mocks.loadShell,
}))

const CATALOG = {
  countries: [
    {
      code: 'CO',
      name: 'Colombia',
      currency: 'COP',
      tax_id_label: 'NIT',
      tax_id_hint: '900123456-8',
    },
    {
      code: 'PE',
      name: 'Perú',
      currency: 'PEN',
      tax_id_label: 'RUC',
      tax_id_hint: '20100047218',
    },
  ],
  currencies: ['COP', 'PEN', 'USD'],
  verticals: [
    { code: 'retail', label: 'Tienda', description: 'Mostrador.' },
    {
      code: 'healthcare',
      label: 'Clínica',
      description: 'Citas.',
      icon: 'lucide-heart-pulse',
    },
  ],
  team_sizes: [
    { code: '1-3', label: '1 a 3 personas' },
    { code: '4-15', label: '4 a 15 personas' },
  ],
  tiers: {
    starter: { label: 'Empezar', description: 'Para arrancar.' },
    growing: { label: 'En marcha', description: 'Con equipo.' },
    multi_branch: { label: 'Cadena', description: 'Varias.' },
  },
  current: { company_name: '', country: 'CO', currency: 'COP', tax_id: '' },
}
const READY = {
  company_name: 'Café Sol',
  country_name: 'Perú',
  currency: 'PEN',
  operation_tier_label: 'En marcha',
  readiness_warnings: [],
  quick_links: [],
}

let page
let answers
const calls = (method) =>
  mocks.call.mock.calls
    .filter(([name]) => name.endsWith(method))
    .map(([, args]) => args)
const open = async () => {
  page = await mountPage(Empezar, 'EmpezarNegocio', '/empezar')
}
const button = () => text('[data-btn-next-1], [data-empezar-activar]')

beforeEach(() => {
  localStorage.clear()
  mocks.call.mockReset()
  mocks.loadShell.mockClear()
  answers = {
    obtener_catalogo_inicio: () => CATALOG,
    validar_identificador_fiscal: ({ tax_id }) =>
      tax_id === 'mal'
        ? { valid: false, message: 'El RUC lleva 11 números.' }
        : { valid: true, normalized: tax_id },
    completar_inicio_rapido: () => READY,
  }
  mocks.call.mockImplementation(async (method, args) =>
    answers[method.split('.').pop()](args),
  )
})
afterEach(() => page?.end())

async function toSecond() {
  await type('[data-input-company]', 'Café Sol')
  await tap('[data-btn-next-1]')
}

describe('Empezar', () => {
  it('says on the button what is missing, and the country brings its currency and its tax id', async () => {
    await open()
    expect(button()).toBe('Write its name')
    expect($('[data-btn-next-1]').disabled).toBe(true)
    await type('[data-input-company]', 'Café Sol')
    await type('[data-pais]', 'PE')
    expect($('[data-select-currency]').value).toBe('PEN')
    expect(
      text('[data-input-tax-id]') ||
        $('[data-input-tax-id]').closest('label').textContent,
    ).toContain('RUC')
    expect(button()).toBe('Continue')
  })

  it('stops at a wrong tax id, but not at one nobody could check', async () => {
    await open()
    await type('[data-input-company]', 'Café Sol')
    await type('[data-input-tax-id]', 'mal')
    $('[data-input-tax-id]').dispatchEvent(new Event('blur'))
    await flush()
    expect(text()).toContain('El RUC lleva 11 números.')
    expect($('[data-btn-next-1]').disabled).toBe(true)
    answers.validar_identificador_fiscal = () =>
      Promise.reject(new TypeError('Failed to fetch'))
    await type('[data-input-tax-id]', '20100047218')
    await tap('[data-btn-next-1]')
    expect($('[data-empezar-paso-2]')).not.toBeNull()
  })

  it('asks what the business does before it starts, and sends it once however many times it is tapped', async () => {
    await open()
    await toSecond()
    expect(button()).toBe('Choose what your business does')
    await tap('[data-vertical-card="healthcare"]')
    await chip('4 a 15')
    expect(text('[data-tier-preview]')).toContain('En marcha')
    expect(text('[data-empezar-resumen]')).toBe(
      'Café Sol, Colombia, COP, 4 a 15 personas, 1 branch',
    )
    answers.completar_inicio_rapido = () =>
      Promise.reject(new TypeError('Failed to fetch'))
    await tap('[data-empezar-activar]')
    expect(text('[data-empezar-step-error]')).toContain(
      'What you wrote is kept',
    )
    answers.completar_inicio_rapido = () => READY
    await tap('[data-empezar-activar]')
    const [first, second] = calls('completar_inicio_rapido')
    expect(second.request_id).toBe(first.request_id)
    expect(second).toMatchObject({
      company_name: 'Café Sol',
      country: 'CO',
      vertical: 'healthcare',
      team_size: '4-15',
      branches: 1,
    })
    expect(text('[data-empezar-titular]')).toBe('Your business is ready')
    expect(mocks.loadShell).toHaveBeenCalledWith({ refresh: true })
  })

  it('does not say it is ready while something is missing', async () => {
    answers.completar_inicio_rapido = () => ({
      ...READY,
      readiness_warnings: ['Falta la cuenta de caja.'],
    })
    await open()
    await toSecond()
    await tap('[data-vertical-card="retail"]')
    await tap('[data-empezar-activar]')
    expect(text('[data-empezar-titular]')).toBe('Almost ready')
    expect(text('[data-empezar-falta]')).toBe('Falta la cuenta de caja.')
    // The server sent no links: there is still somewhere to go.
    expect($$('[data-quick-link]').map((a) => a.dataset.quickLink)).toEqual([
      '/hoy',
      '/posapp/',
      '/bancos',
    ])
  })

  it('keeps what was typed through a reload, until it is done', async () => {
    await open()
    await toSecond()
    await tap('[data-vertical-card="retail"]')
    page.end()
    await open()
    expect($('[data-empezar-paso-2]')).not.toBeNull()
    expect(button()).toBe('Start with Café Sol')
    await tap('[data-empezar-activar]')
    expect(localStorage.getItem('muelle:empezar')).toBeNull()
  })

  it('goes back to the first step with everything in place', async () => {
    await open()
    await toSecond()
    $('header button, header a')?.click()
    await flush()
    expect($('[data-empezar-paso-1]')).not.toBeNull()
    expect($('[data-input-company]').value).toBe('Café Sol')
  })

  it('says why it did not load and tries again', async () => {
    answers.obtener_catalogo_inicio = () =>
      Promise.reject({ messages: ['Solo quien administra puede configurar.'] })
    await open()
    expect(text('[role="alert"]')).toContain('Solo quien administra')
    answers.obtener_catalogo_inicio = () => CATALOG
    await chip('Try again')
    expect($('[data-empezar-paso-1]')).not.toBeNull()
  })
})
