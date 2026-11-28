// The cancel sheet over cash in an open register or a safe: the step each
// worker gets (sign, ask, wait), in words that name the caja and the people.
import { describe, expect, it, vi } from 'vitest'

const calls = []
vi.mock('frappe-ui', () => ({
  call: async (method, args) => {
    calls.push({ method, args })
    if (method.endsWith('posting_status')) throw new Error('no posawesome')
    return {}
  },
}))

const { cashPlan, cashStatus, cashWhere, planMissing } = await import(
  '@/documentos/cajaAbierta'
)

const drawer = {
  account: 'Caja Tienda - GD',
  kind: 'Drawer',
  open_shifts: ['POS-OPEN-1'],
  state: 'blocked',
}
const status = (over = {}) => ({
  event: 'cancel',
  blocked: true,
  legs: [drawer],
  can_authorize: false,
  can_request: true,
  signs_alone: false,
  cancellation_request: null,
  authorization: null,
  ...over,
})

describe('cash guard on cancel', () => {
  it('nothing blocked is a plain cancel', () => {
    expect(cashPlan(null)).toBeNull()
    expect(cashPlan(status({ blocked: false }))).toBeNull()
    expect(cashPlan(status({ event: 'submit' }))).toBeNull()
  })

  it('the owner signs alone: reason and password, then cancel', () => {
    const plan = cashPlan(
      status({ can_authorize: true, signs_alone: true }),
      'marco@x',
    )
    expect(plan.mode).toBe('firmar')
    expect(plan.fields).toEqual(['reason', 'password'])
    expect(plan.confirm).toBe('Firmar y cancelar')
    expect(plan.message).toContain('Caja Tienda - GD, con turno abierto')
    expect(plan.message).not.toMatch(/supervisor|@/)
  })

  it('a supervisor signs what someone asked, by name and reason', () => {
    const plan = cashPlan(
      status({
        can_authorize: true,
        cancellation_request: {
          requested_by: 'jenni@x',
          requested_by_name: 'Jenni Corona',
          request_reason: 'Ticket duplicado',
          stale: false,
        },
      }),
      'marco@x',
    )
    expect(plan.mode).toBe('firmar')
    expect(plan.message).toMatch(
      /^Jenni pidió la cancelación: «Ticket duplicado»/,
    )
  })

  it('a worker who cannot sign asks for the signature, once', () => {
    const plan = cashPlan(status(), 'jenni@x')
    expect(plan.mode).toBe('pedir')
    expect(plan.fields).toEqual(['reason'])
    expect(plan.message).toContain('Control de efectivo')
    const waiting = cashPlan(
      status({
        cancellation_request: {
          requested_by: 'jenni@x',
          requested_by_name: 'Jenni Corona',
          request_reason: 'Ticket duplicado',
          stale: false,
        },
      }),
      'jenni@x',
    )
    expect(waiting.mode).toBe('espera')
    expect(waiting.message).toMatch(/^Pediste la cancelación/)
  })

  it('a stale request is asked again', () => {
    const plan = cashPlan(
      status({
        cancellation_request: { requested_by: 'jenni@x', stale: true },
      }),
      'jenni@x',
    )
    expect(plan.mode).toBe('pedir')
  })

  it('a signature already given leaves the plain cancel, saying who signed', () => {
    const plan = cashPlan(
      status({
        authorization: { state: 'Issued', issued_by_name: 'Marco Pérez' },
      }),
    )
    expect(plan.mode).toBe('firmada')
    expect(plan.fields).toEqual([])
    expect(plan.message).toMatch(/^Marco ya firmó/)
  })

  it('confirming a draft into an open drawer: the owner signs, others use the register', () => {
    const draft = status({ event: 'submit', can_request: false })
    expect(cashPlan(draft, 'jenni@x')).toBeNull() // the cancel sheet ignores a submit status
    const other = cashPlan(draft, 'jenni@x', 'submit')
    expect(other.mode).toBe('nadie')
    expect(other.message).toContain('punto de venta')
    const owner = cashPlan(
      { ...draft, can_authorize: true, signs_alone: true },
      'marco@x',
      'submit',
    )
    expect(owner.mode).toBe('firmar')
    expect(owner.confirm).toBe('Firmar y confirmar')
    expect(owner.tone).toBe('primary')
  })

  it('nobody here may ask: say who can', () => {
    expect(cashPlan(status({ can_request: false })).mode).toBe('nadie')
  })

  it('names a safe and several places', () => {
    expect(
      cashWhere([
        drawer,
        {
          account: 'Caja fuerte - GD',
          kind: 'Safe',
          safe: 'Caja fuerte centro',
          state: 'blocked',
        },
      ]),
    ).toBe(
      'la caja Caja Tienda - GD, con turno abierto y la caja fuerte Caja fuerte centro',
    )
    expect(cashWhere([{ ...drawer, state: 'residual' }])).toBe(
      'una caja con turno abierto',
    )
  })

  it('the button asks for what is missing', () => {
    const plan = cashPlan(status({ can_authorize: true }))
    expect(planMissing(plan, { reason: 'corto' })).toMatch(/ocho letras/)
    expect(planMissing(plan, { reason: 'Ticket duplicado' })).toMatch(
      /contraseña/,
    )
    expect(
      planMissing(plan, { reason: 'Ticket duplicado', password: 'x' }),
    ).toBe('')
    expect(planMissing(null)).toBe('')
  })

  it('a site without the register app cancels as before', async () => {
    expect(await cashStatus('Sales Order', 'SO-1')).toBeNull()
    expect(calls).toHaveLength(0)
    expect(await cashStatus('Sales Invoice', 'SINV-1')).toBeNull()
    expect(calls).toHaveLength(1)
  })
})
