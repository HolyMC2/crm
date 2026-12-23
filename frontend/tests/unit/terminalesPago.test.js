import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  click,
  mountPage,
  refusal,
  sent,
  serve,
  settle,
  text,
  write,
} from './helpers/planeacion.js'
import TerminalesPago from '@/pages/TerminalesPago.vue'
import { scan, scanClaim, settleScan } from '@/components/escaneo/scanDoor'
import { helpSheet } from '@/components/shell/helpDoor'
import { readersAnswer, suggestedName } from '@/components/negocio/terminales'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({
  call: (...args) => call(...args),
  toast: { success: vi.fn(), error: vi.fn() },
}))

const READ = 'crm.api.terminales.page'
const PAIR = 'emparejar_terminal'
const TEST = 'probar_terminal'

const MAKERS = [
  {
    key: 'clip',
    label: 'Clip',
    support_level: 'L2',
    serial_hint: 'Ej. N500',
    default_mode_of_payment: 'Tarjeta Clip',
  },
  {
    key: 'l1',
    label: 'L1',
    support_level: 'L1',
    serial_hint: 'Ej. TPV-1',
    default_mode_of_payment: 'Tarjeta bancaria',
  },
].map((maker) => ({ ...maker, available: true }))
const reader = (name, over = {}) => ({
  name,
  label: `Lector ${name}`,
  provider: 'clip',
  provider_label: 'Clip',
  support_level: 'L2',
  device_serial: `DEMO-${name}`,
  enabled: true,
  account_enabled: true,
  status_code: 'online',
  status_label: 'Conectada',
  pos_profiles: ['Caja 1'],
  mode_of_payment: 'Tarjeta Clip',
  ...over,
})
const shop = (terminals, over = {}) => ({
  providers: MAKERS,
  terminals,
  pos_profiles: ['Caja 1'],
  modes_of_payment: ['Efectivo', 'Tarjeta Clip'],
  ...over,
})

describe('Terminales de pago', () => {
  let page
  const open = async (answers) => {
    serve(call, answers)
    page = await mountPage(TerminalesPago, {
      name: 'NegocioTerminales',
      path: '/negocio/terminales',
    })
  }
  const q = (selector) => document.querySelector(selector)
  const answerText = () => text(q('[data-terminales-respuesta]'))
  const appears = (selector) =>
    vi.waitFor(() => {
      if (!q(selector)) throw new Error(`${selector} is not on screen`)
      return q(selector)
    })
  beforeEach(() => {
    call.mockReset()
    helpSheet.open = false
  })
  afterEach(() => page?.unmount())

  it('pairs the first reader from its maker and its serial alone, and tests it', async () => {
    const own = reader('T1', { status_code: 'unknown' })
    await open({
      [READ]: shop([]),
      [PAIR]: { terminal: own },
      [TEST]: { ok: true, guidance: 'Respondió.', terminal: reader('T1') },
    })
    expect(answerText()).toBe('Which terminal do you have?')
    await click(q('[data-proveedor-emparejar="clip"]'))
    await appears('[data-form-serial]')
    // one register is not asked
    expect(q('[data-form-pos-profile]')).toBeNull()
    await click(q('[data-form-submit]'))
    expect(text(q('[data-form-error]'))).toContain('serial number')
    await write(q('[data-form-serial]'), ' N500W1 ')
    await click(q('[data-form-submit]'))
    expect(sent(call, PAIR)).toEqual([
      {
        provider: 'clip',
        device_serial: 'N500W1',
        label: 'Clip at Caja 1',
        pos_profile: 'Caja 1',
        mode_of_payment: 'Tarjeta Clip',
        request_id: expect.any(String),
      },
    ])
    await settle()
    expect(sent(call, TEST)).toEqual([{ terminal_name: 'T1' }])
    expect(answerText()).toBe('Your terminal is ready to charge')
  })

  it('keeps the sheet and the request when the pairing fails', async () => {
    let refuse = true
    await open({
      [READ]: shop([reader('T1')]),
      [PAIR]: () =>
        refuse
          ? refusal('Ese número ya está en otra tienda.', { status: 417 })
          : { terminal: reader('T2') },
      [TEST]: { ok: true, terminal: reader('T2') },
    })
    await click(q('[data-terminales-abrir-emparejar]'))
    await appears('[data-form-serial]')
    await write(q('[data-form-serial]'), 'N2')
    await click(q('[data-form-submit]'))
    expect(text(q('[data-form-error]'))).toBe(
      'Ese número ya está en otra tienda.',
    )
    refuse = false
    await click(q('[data-form-submit]'))
    const [first, second] = sent(call, PAIR)
    expect(second.request_id).toBe(first.request_id)
  })

  it('says which reader does not answer and what to do about it', async () => {
    await open({
      [READ]: shop([reader('T1'), reader('T2')]),
      [TEST]: {
        ok: false,
        guidance: 'Verifica que esté encendida.',
        terminal: reader('T2', { status_code: 'offline' }),
      },
    })
    expect(answerText()).toBe('Your 2 terminals are ready to charge')
    await click(q('[data-terminal-probar="T2"]'))
    expect(answerText()).toBe('One terminal does not answer')
    expect(text(q('[data-terminal-estado="T2"]'))).toBe('No answer')
    expect(text(q('[data-terminal-guia="T2"]'))).toBe(
      'Verifica que esté encendida.',
    )
  })

  it('offers help, not a test, to a reader whose maker’s account is missing', async () => {
    await open({
      [READ]: shop([reader('T1', { account_enabled: false })]),
    })
    expect(answerText()).toBe('Your terminal needs its account')
    expect(q('[data-terminal-probar="T1"]')).toBeNull()
    await click(q('[data-terminal-cuenta="T1"] button'))
    expect(helpSheet.open).toBe(true)
  })

  it('never shows the server’s level names', async () => {
    const bank = reader('T3', {
      provider: 'l1',
      provider_label: 'L1',
      support_level: 'L1',
      status_code: 'standalone',
      status_label: 'Independiente (L1)',
      account_enabled: false,
    })
    await open({ [READ]: shop([bank]) })
    expect(text(q('[data-terminal-row="T3"]'))).toContain('My bank’s terminal')
    expect(text(q('[data-terminales-lista]'))).not.toContain('L1')
    expect(answerText()).toBe('Your terminal is ready to charge')
  })

  it('edits a name and adds a register without offering another serial', async () => {
    await open({
      [READ]: shop([reader('T1')], { pos_profiles: ['Caja 1', 'Caja 2'] }),
      [PAIR]: { terminal: reader('T1', { label: 'Mostrador' }) },
    })
    await click(q('[data-terminal-editar="T1"]'))
    await appears('[data-form-label]')
    expect(q('[data-form-serial]')).toBeNull()
    // it has a way to pay already, and the register it serves is not offered
    expect(q('[data-form-mode-of-payment]')).toBeNull()
    expect(
      [...q('[data-form-pos-profile]').options].map((o) => o.value),
    ).toEqual(['', 'Caja 2'])
    await write(q('[data-form-label]'), 'Mostrador')
    await write(q('[data-form-pos-profile]'), 'Caja 2')
    await click(q('[data-form-submit]'))
    expect(sent(call, PAIR)[0]).toMatchObject({
      provider: 'clip',
      device_serial: 'DEMO-T1',
      label: 'Mostrador',
      pos_profile: 'Caja 2',
    })
    // a rename is not a pairing: nothing is tested
    expect(sent(call, TEST)).toHaveLength(0)
  })

  it('takes a scanned code as the serial, with the maker already picked', async () => {
    await open({ [READ]: shop([]) })
    await click(q('[data-proveedor-emparejar="l1"]'))
    await appears('[data-form-escanear]')
    await click(q('[data-form-escanear]'))
    expect(scan.open).toBe(true)
    // the page reads the code itself, as the shell's scanner hands it over
    scanClaim()('TPV-77')
    settleScan(null)
    await settle()
    await appears('[data-form-serial]')
    expect(q('[data-form-serial]').value).toBe('TPV-77')
    expect(
      q('[data-testid="form-provider-l1"]').getAttribute('aria-pressed'),
    ).toBe('true')
  })

  it('on a shop without the app, opens Apps for whom may turn it on', async () => {
    await open({ [READ]: { setup: 'me' } })
    expect(text(q('[data-terminales-falta]'))).toContain(
      'Your shop has no payment terminals yet',
    )
    expect(q('[data-terminales-error]')).toBeNull()
    expect(q('[data-terminales-proveedores]')).toBeNull()
    expect(q('[data-terminales-abrir-emparejar]')).toBeNull()
    await click(q('[data-terminales-siguiente]'))
    expect(page.router.currentRoute.value.name).toBe('Cuenta')
    expect(page.router.currentRoute.value.query).toEqual({ tab: 'tienda' })
  })

  it('on a shop without the app, says whom to ask to whoever may not turn it on', async () => {
    await open({ [READ]: { setup: 'owner' } })
    expect(text(q('[data-terminales-falta]'))).toContain(
      'Ask whoever manages the Muelle account',
    )
    expect(q('[data-terminales-siguiente]')).toBeNull()
  })

  it('on a shop without the app or an account page, asks Muelle; a scan pairs nothing', async () => {
    await open({ [READ]: { setup: 'muelle' } })
    scanClaim()('N500W1')
    await settle()
    expect(q('[data-form-serial]')).toBeNull()
    await click(q('[data-terminales-siguiente]'))
    expect(helpSheet.open).toBe(true)
  })

  it('tells a role that may not enter whom to ask, without role names or a way to pair', async () => {
    await open({
      [READ]: refusal(
        'Esta acción solo está permitida para System Manager, POS Manager',
      ),
    })
    const pane = text(q('[data-pane-state="denied"]'))
    expect(pane).toContain('ask them, or the owner')
    expect(pane).not.toContain('Manager')
    expect(q('[data-terminales-abrir-emparejar]')).toBeNull()
  })

  it('counts the readers left to test, and just asks for the test of a lone one', () => {
    const untested = (name) => reader(name, { status_code: 'unknown' })
    expect(readersAnswer([untested('A')]).title).toBe(
      'Test your terminal before you charge',
    )
    expect(readersAnswer([reader('A'), untested('B')]).title).toBe(
      '1 of 2 terminals ready: test the rest',
    )
    // one that is off is not waited for
    expect(
      readersAnswer([reader('A'), reader('B', { enabled: false })]).title,
    ).toBe('Your terminal is ready to charge')
  })

  it('names a second reader of the same register apart from the first', () => {
    const [clip] = MAKERS
    expect(suggestedName(clip, 'Caja 1', [])).toBe('Clip at Caja 1')
    expect(suggestedName(clip, 'Caja 1', [{ label: 'Clip at Caja 1' }])).toBe(
      'Clip at Caja 1 2',
    )
  })
})
