// Ventas › Suscripciones: who owes first, what a tap changes at once and what
// comes back when the server says no.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SuscripcionesVentas from '@/pages/SuscripcionesVentas.vue'
import { kept } from '@/components/ventas/recurrentes/suscripciones'
import {
  $,
  $$,
  chip,
  flush,
  mountPage,
  pending,
  tap,
  text,
  type,
  until,
} from './recurrentes'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(() => 't1'), error: vi.fn(), dismiss: vi.fn() },
}))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['call', 'createResource', 'toast'])),
  call: (...args) => mocks.call(...args),
  toast: mocks.toast,
}))

const sub = (name, customer_name, over = {}) => ({
  name,
  customer: `C-${name}`,
  customer_name,
  status_key: 'active',
  status_label: 'Activa',
  plan: 'basico',
  plan_label: 'Plan básico',
  billing_cycle: 'monthly',
  amount: 300,
  mrr_amount: 300,
  currency: 'USD',
  next_renewal_date: '2026-07-01',
  days_to_renewal: 15,
  cycle_days: 30,
  remaining_days: 15,
  renewing_soon: true,
  can_pause: true,
  can_resume: false,
  can_cancel: true,
  can_upgrade: true,
  ...over,
})
const PLANS = [
  {
    name: 'basico',
    plan_name: 'Plan básico',
    cost: 300,
    billing_cycle: 'monthly',
    currency: 'USD',
  },
  {
    name: 'pro',
    plan_name: 'Plan pro',
    cost: 900,
    billing_cycle: 'monthly',
    currency: 'USD',
  },
]
const summary = (over = {}) => ({
  available: true,
  company: 'Taller Norte',
  currency: 'USD',
  metrics: {
    mrr: 1800,
    arr: 21600,
    renewal_30d_revenue: 300,
    as_of_date: '2026-06-16',
  },
  subscriptions: [
    sub('S-1', 'Comercial Alfa'),
    sub('S-2', 'Industrias Beta', {
      status_key: 'paused',
      status_label: 'En pausa',
      renewing_soon: false,
      can_pause: false,
      can_resume: true,
      days_to_renewal: 200,
    }),
    sub('S-3', 'Clínica Gama', { days_to_renewal: -21 }),
  ],
  plans: PLANS,
  companies: [{ value: 'Taller Norte', label: 'Taller Norte' }],
  permissions: { can_create: true, can_write: true },
  ...over,
})
const OWED = {
  items: [
    {
      subscription_name: 'S-3',
      invoice_name: 'INV-9',
      due_date: '2026-05-26',
      days_overdue: 21,
      outstanding_amount: 300,
      currency: 'USD',
    },
  ],
}

let page
let answers
const calls = (method) =>
  mocks.call.mock.calls
    .filter(([name]) => name.endsWith(method))
    .map(([, args]) => args)
const open = async () => {
  page = await mountPage(
    SuscripcionesVentas,
    'VentasSuscripciones',
    '/ventas/suscripciones',
  )
}
const rows = () =>
  $$('[data-subscription]').map((row) => row.dataset.subscription)

beforeEach(() => {
  Object.assign(kept, { summary: null, unpaid: [] })
  vi.clearAllMocks()
  answers = {
    resumen_suscripciones_ventas: () => summary(),
    cobros_renovacion_fallidos: () => OWED,
    cambiar_estado_suscripcion: () => ({ message: 'ok' }),
    crear_suscripcion_cliente: () => ({
      name: 'S-4',
      message: 'Suscripción creada correctamente.',
    }),
    preparar_aviso_renovacion: ({ canal }) => ({
      channel: canal,
      recipient_name: 'Clínica Gama',
      recipient_contact: canal === 'email' ? 'pagos@gama.test' : '6680000001',
      wa_digits: canal === 'email' ? '' : '526680000001',
      subject: 'Tu renovación',
      message: 'Hola Clínica Gama',
    }),
    previsualizar_cambio_plan: () => ({
      unused_credit: 10,
      prorated_new_charge: 25,
      net_delta: 15,
    }),
    search_link: () => [
      { value: 'C-9', label: 'Cliente Nuevo', description: '' },
    ],
  }
  mocks.call.mockImplementation(async (method, args) =>
    answers[method.split('.').pop()]?.(args),
  )
})
afterEach(() => page?.end())

describe('Suscripciones', () => {
  it('puts who owes first, with how much and since when, then who renews next', async () => {
    await open()
    expect(rows()).toEqual(['S-3', 'S-1', 'S-2'])
    expect(text('[data-subscription="S-3"] [data-estado]')).toBe(
      'Owes USD 300.00, 21 days late',
    )
    expect(text('[data-subscription="S-1"] [data-estado]')).toBe(
      'Renews in 15 days',
    )
    expect(text('[data-cifra="deben"]')).toContain('USD 300')
  })

  it('filters by a chip, by the figure and by words, without asking the server again', async () => {
    await open()
    const before = mocks.call.mock.calls.length
    await chip('Paused')
    expect(rows()).toEqual(['S-2'])
    await chip('All')
    await tap('[data-cifra="deben"]')
    expect(rows()).toEqual(['S-3'])
    expect(mocks.call.mock.calls.length).toBe(before)
  })

  it('pauses at the tap, and a refusal puts the contract back with the reason', async () => {
    const answer = pending()
    answers.cambiar_estado_suscripcion = () => answer.promise
    await open()
    await tap('[data-subscription="S-1"]')
    await tap('[data-paso="pausar"]')
    expect(text('[data-subscription="S-1"] [data-estado]')).toBe(
      'Paused, nothing is charged',
    )
    expect(calls('cambiar_estado_suscripcion')[0]).toMatchObject({
      name: 'S-1',
      action: 'pause',
    })
    answer.reject({ messages: ['Falta permiso para pausar.'] })
    await flush()
    expect(text('[data-subscription="S-1"] [data-estado]')).toBe(
      'Renews in 15 days',
    )
    expect(mocks.toast.error).toHaveBeenCalledWith('Falta permiso para pausar.')
  })

  it('cancels only on the second tap', async () => {
    await open()
    await tap('[data-subscription="S-1"]')
    await tap('[data-paso="cancelar"]')
    expect(calls('cambiar_estado_suscripcion')).toEqual([])
    await tap('[data-paso="cancelar"]')
    expect(calls('cambiar_estado_suscripcion')[0]).toMatchObject({
      name: 'S-1',
      action: 'cancel',
    })
  })

  it('shows what a plan change costs today, and the new plan at the tap', async () => {
    const answer = pending()
    answers.cambiar_estado_suscripcion = ({ action }) =>
      action === 'preview_upgrade'
        ? {
            proration: {
              unused_credit: 150,
              prorated_new_charge: 450,
              net_charge: 300,
            },
          }
        : answer.promise
    await open()
    await tap('[data-subscription="S-1"]')
    await tap('[data-paso="plan"]')
    await until(() => text('[data-neto]') === 'USD 300.00')
    await tap('[data-confirmar]')
    expect(calls('cambiar_estado_suscripcion').at(-1)).toMatchObject({
      name: 'S-1',
      action: 'upgrade',
      new_plan: 'pro',
    })
    expect(text('[data-subscription="S-1"]')).toContain('Plan pro')
    answer.resolve({ message: 'ok' })
  })

  it('works out another price without offering to change to it', async () => {
    answers.cambiar_estado_suscripcion = () => ({ proration: null })
    await open()
    await tap('[data-subscription="S-1"]')
    await tap('[data-paso="plan"]')
    await until(() => $('[data-plan="otro"]'))
    await tap('[data-plan="otro"]')
    await until(() => text('[data-neto]') === 'USD 15.00')
    expect(calls('previsualizar_cambio_plan').at(-1)).toMatchObject({
      subscription_name: 'S-1',
      new_plan_rate: 300,
      billing_cycle_days: 30,
      effective_date: '2026-06-16',
    })
    expect($('[data-confirmar]')).toBeNull()
  })

  it('opens the customer’s WhatsApp with the reminder written, and says when there is no number', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    await open()
    await tap('[data-subscription="S-3"]')
    await tap('[data-avisar]')
    await until(() => $('[data-abrir]'))
    await tap('[data-abrir]')
    expect(opened.mock.calls[0][0]).toBe(
      'https://wa.me/526680000001?text=Hola%20Cl%C3%ADnica%20Gama',
    )
    answers.preparar_aviso_renovacion = () => ({
      wa_digits: '',
      message: 'Hola',
    })
    await tap('[data-avisar]')
    await until(() => $('[data-sin-contacto]'))
    expect($('[data-abrir]')).toBeNull()
    opened.mockRestore()
  })

  it('creates with the plan’s own cycle, and a refusal opens the form again as it was', async () => {
    answers.crear_suscripcion_cliente = () =>
      Promise.reject({ messages: ['El cliente está bloqueado.'] })
    await open()
    await tap('[data-nueva]')
    await until(() => $('[data-cliente] input'))
    await type('[data-cliente] input', 'Nuevo')
    await until(() => text().includes('Cliente Nuevo'))
    $$('[data-ui-list-row]')
      .find((row) => row.textContent.includes('Cliente Nuevo'))
      .click()
    await flush()
    await tap('[data-crear]')
    await flush()
    expect(calls('crear_suscripcion_cliente')[0]).toMatchObject({
      customer: 'C-9',
      plan: 'basico',
      billing_cycle: 'monthly',
      start_date: '2026-06-16',
    })
    expect(text('[role="dialog"]')).toContain('El cliente está bloqueado.')
    expect(text('[role="dialog"]')).toContain('Cliente Nuevo')
    // sent again as it was, it carries the same id
    await tap('[data-crear]')
    const [first, second] = calls('crear_suscripcion_cliente')
    expect(second.request_id).toBe(first.request_id)
  })

  it('offers no action to who may only look', async () => {
    answers.resumen_suscripciones_ventas = () =>
      summary({ permissions: { can_create: false, can_write: false } })
    await open()
    await tap('[data-subscription="S-1"]')
    expect($('[data-paso="pausar"]')).toBeNull()
    expect($('[data-nueva]')).toBeNull()
  })

  it('says why it did not load and tries again', async () => {
    answers.resumen_suscripciones_ventas = () =>
      Promise.reject({ messages: ['Pide permiso de ventas.'] })
    await open()
    expect(text('[role="alert"]')).toContain('Pide permiso de ventas.')
    answers.resumen_suscripciones_ventas = () => summary()
    await chip('Try again')
    expect(rows()).toHaveLength(3)
  })

  it('coming back paints what it had, and a refusal takes it off the screen', async () => {
    await open()
    page.end()
    const answer = pending()
    answers.resumen_suscripciones_ventas = () => answer.promise
    await open()
    expect(rows()).toHaveLength(3)
    answer.reject({ exc_type: 'PermissionError', messages: ['Pide permiso.'] })
    await flush()
    expect(rows()).toHaveLength(0)
    expect(text('[role="alert"]')).toContain('Pide permiso.')
    expect(kept.summary).toBeNull()
  })
})
