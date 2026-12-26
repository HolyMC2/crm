// @vitest-environment node
// «Mensajes de clientes sin ver» (doco entrega.clientes): the words of both
// settings, what a phone that held a notice is offered, and the door its link
// opens.
import { describe, expect, it, vi } from 'vitest'

vi.mock('vue-router', () => ({ useRoute: () => ({}) }))

import {
  customersLine,
  customersOffer,
  customersSentence,
  customersWay,
  hoursLabel,
} from '@/utils/avisosEquipo'
import { phoneSteps, stepsWorth } from '@/utils/avisoTelefono'
import { onInbox, startPresence } from '@/composables/presence'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call']),
)

const owner = (canales, clientes = {}) => ({
  canales,
  clientes: { activo: true, numero: true, personas: {}, ...clientes },
})
const mine = (clientes, more = {}) => ({
  canales: { WhatsApp: true },
  whatsapp: { numero: true },
  silencio: '21:00-08:00',
  clientes: {
    encendido: true,
    activo: true,
    canal: 'WhatsApp',
    espera_minutos: 10,
    horas: '',
    turno: false,
    ...clientes,
  },
  ...more,
})

describe('the owner’s page', () => {
  it('says by where it leaves, who pays, and what is missing', () => {
    const by = customersWay(owner({ WhatsApp: true }))
    expect(by.whatsapp).toBe(true)
    expect(by.line).toContain('Meta bills each one to the business')
    const noNumber = customersWay(
      owner({ WhatsApp: true, Email: true }, { numero: false }),
    )
    expect(noNumber).toEqual({
      whatsapp: false,
      line: 'This business has no WhatsApp number connected. It goes by Email.',
    })
    expect(customersWay(owner({ Email: true })).line).toBe(
      'WhatsApp is off. It goes by Email.',
    )
    expect(customersWay(owner({})).line).toContain('It has no way out')
  })

  it('says of each person whether it reaches them', () => {
    const page = owner({}, { personas: { ana: 'WhatsApp', luis: '' } })
    expect(customersLine({ user: 'ana' }, page)).toContain('by WhatsApp')
    expect(customersLine({ user: 'luis' }, page)).toContain('Turned off')
    expect(customersLine({ user: 'eva' }, page)).toContain('no way to reach')
  })

  it('names its hours', () => {
    expect(hoursLabel('')).toBe('Outside quiet hours')
    expect(hoursLabel('09:00-19:00')).toBe('9:00 to 19:00')
  })
})

describe('«Cómo me avisan»', () => {
  it('says what will happen with a message the phone shows late', () => {
    const text = customersSentence(mine())
    expect(text).toContain('in 10 min')
    expect(text).toContain('by WhatsApp')
    expect(text).toContain('One an hour at most, never from 21:00 to 8:00.')
    expect(customersSentence(mine({ turno: true }))).toContain('your shift')
    expect(customersSentence(mine({ horas: '09:00-19:00' }))).toContain(
      'from 9:00 to 19:00',
    )
    expect(customersSentence(mine({}, { silencio: 'sin' }))).toContain(
      'at any hour',
    )
    expect(customersSentence(mine({ canal: 'Email' }))).toContain('by Email')
    expect(customersSentence(mine({ activo: false }))).toContain(
      'when you open Muelle',
    )
    expect(customersSentence(mine({ canal: '' }))).toContain(
      'Link your WhatsApp',
    )
    expect(customersSentence({ clientes: { encendido: false } })).toBe('')
  })

  it('offers it to whoever does not have it, and says who can turn it on', () => {
    expect(customersOffer(mine()).kind).toBeUndefined()
    expect(customersOffer(mine()).line).toContain('reach you by WhatsApp')
    expect(customersOffer(mine({ activo: false }))).toEqual({
      kind: 'on',
      label: 'Tell me by WhatsApp',
    })
    expect(customersOffer(mine({ canal: '' })).kind).toBe('whatsapp')
    expect(
      customersOffer(mine({ canal: '' }, { whatsapp: { numero: false } })),
    ).toBeNull()
    expect(customersOffer({ clientes: { encendido: false } }).line).toContain(
      'Whoever runs the business',
    )
    expect(customersOffer({})).toBeNull()
  })
})

describe('what to do on a phone that holds its notices', () => {
  it('promises nothing, least of all on a vivo', () => {
    expect(stepsWorth({ maker: 'vivo' })).toContain('no setting makes sure')
    expect(stepsWorth({ maker: 'samsung' })).toContain('not always enough')
    expect(stepsWorth({ kind: 'computer' })).toBe('')
    expect(phoneSteps({ maker: 'vivo' })).toHaveLength(2)
  })
})

describe('being in the inbox', () => {
  it('goes with the heartbeat and with the last word when Muelle hides', () => {
    const doc = {
      visibilityState: 'visible',
      on: {},
      addEventListener: (name, fn) => (doc.on[name] = fn),
      removeEventListener: () => {},
    }
    const send = vi.fn(() => Promise.resolve())
    const hide = vi.fn()
    let there = false
    const stop = startPresence({ doc, send, hide, atInbox: () => there })
    expect(send.mock.lastCall[0]).not.toHaveProperty('bandeja')
    there = true
    stop.ping()
    expect(send.mock.lastCall[0].bandeja).toBe(1)
    doc.visibilityState = 'hidden'
    doc.on.visibilitychange()
    expect(hide.mock.lastCall[1]).toEqual({ bandeja: 1 })
    stop()
  })

  it('is the Bandeja and the calls, nothing else', () => {
    expect(
      ['Inbox', 'Calls List', 'Hoy'].map((name) => onInbox({ name })),
    ).toEqual([true, true, false])
  })
})
