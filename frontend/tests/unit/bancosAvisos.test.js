// Avisos del banco (phones and alert mails feeding Bancos): the words each
// phone, account and notice reads as, what counts as waiting for the owner,
// and the calls that go to emc's own endpoints.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({ call: (...args) => state.call(...args) }))

import {
  appLabels,
  appOptions,
  avisoLine,
  avisosApi,
  cuentaLine,
  estadoWord,
  pendientes,
  resumenLine,
  telefonoLine,
  telefonoNeeds,
  whatsappLink,
} from '@/components/bancos/avisos'

const NOW = new Date('2026-12-03T18:00:00')
const phone = (over = {}) => ({
  name: 'T1',
  nombre: 'Teléfono de prueba',
  estado: 'Activo',
  permiso: 1,
  ultimo_contacto: '2026-12-03 17:55:00',
  apps: [{ app: 'com.ejemplo.banco', nombre: 'Banco Ejemplo' }],
  ...over,
})

beforeEach(() => state.call.mockReset())

describe('avisosApi', () => {
  it('calls emc and leaves empty arguments out', async () => {
    state.call.mockResolvedValue({ ok: true })
    await avisosApi('activar_cuenta', {
      company: 'C',
      app: 'com.x.y',
      terminacion: '',
    })
    expect(state.call).toHaveBeenCalledWith(
      'erpnext_mexico_compliance.fiscal.banking.avisos.api.activar_cuenta',
      { company: 'C', app: 'com.x.y' },
    )
  })
})

describe('phones', () => {
  it('says what is wrong before when it last reported', () => {
    expect(telefonoLine(phone({ permiso: 0 }), NOW)).toBe(
      'Falta darle permiso de leer avisos',
    )
    expect(telefonoLine(phone({ apps: [] }), NOW)).toBe(
      'Elige en el teléfono las apps de tu banco',
    )
    expect(telefonoLine(phone(), NOW)).toBe(
      'Último contacto hace 5 min · Banco Ejemplo',
    )
    expect(telefonoLine(phone({ estado: 'Esperando' }), NOW)).toBe(
      'Esperando que escanees el QR',
    )
  })

  it('needs the owner without permission, without apps or after a silent day', () => {
    expect(telefonoNeeds(phone(), NOW)).toBe(false)
    expect(telefonoNeeds(phone({ permiso: 0 }), NOW)).toBe(true)
    expect(
      telefonoNeeds(phone({ ultimo_contacto: '2026-12-01 10:00:00' }), NOW),
    ).toBe(true)
    expect(telefonoNeeds(phone({ estado: 'Esperando' }), NOW)).toBe(false)
  })
})

describe('accounts', () => {
  const cuenta = {
    bank_account: 'BA',
    nombre: 'Débito',
    banco_conocido: 'BBVA',
    apps_sugeridas: ['com.bancomer.mbanking'],
    avisos: true,
    conexion: {
      source: 'Avisos',
      enabled: 1,
      aviso_app: 'com.bancomer.mbanking',
      sender_filter: '@bbva.mx',
      aviso_terminacion: '6977',
    },
  }

  it('reads how the movements arrive', () => {
    expect(cuentaLine(cuenta, { 'com.bancomer.mbanking': 'BBVA México' })).toBe(
      'App BBVA México · correos @bbva.mx · ••6977',
    )
    expect(
      cuentaLine({ ...cuenta, conexion: { ...cuenta.conexion, enabled: 0 } }),
    ).toBe('Avisos en pausa')
    expect(
      cuentaLine({ avisos: false, conexion: { source: 'Syncfy', enabled: 1 } }),
    ).toBe('Hoy llega por Syncfy')
    expect(cuentaLine({ avisos: false, conexion: null })).toBe('Sin avisos')
    expect(
      cuentaLine({ avisos: false, conexion: { source: 'Correo', enabled: 1 } }),
    ).toBe('Estados de cuenta por correo')
  })

  it('offers the phone apps first, then the bank known apps', () => {
    const options = appOptions({ ...cuenta, conexion: null }, [phone()])
    expect(options.map((o) => o.value)).toEqual([
      'com.ejemplo.banco',
      'com.bancomer.mbanking',
    ])
    expect(options[1].label).toBe('App de BBVA')
    expect(appLabels([phone()])).toEqual({
      'com.ejemplo.banco': 'Banco Ejemplo',
    })
  })
})

describe('notices', () => {
  it('reads money in and out, or the text when it was not read', () => {
    expect(
      avisoLine({ tipo: 'Cargo', importe: 45, contraparte: 'CAFETERIA' }),
    ).toBe('Salió $45.00 · CAFETERIA')
    expect(avisoLine({ tipo: 'Abono', importe: 500 })).toBe('Entró $500.00')
    expect(avisoLine({ texto: 'Movimiento por $99.00' })).toBe(
      'Movimiento por $99.00',
    )
    expect(
      avisoLine({ app_nombre: 'Banco', texto: 'Banco. Movimiento por $9.00' }),
    ).toBe('Movimiento por $9.00')
  })

  it('words the states', () => {
    expect(estadoWord('Por asignar')).toEqual({
      label: '¿De qué cuenta?',
      tone: 'warning',
    })
    expect(estadoWord('Registrado').tone).toBe('success')
  })

  it('counts what waits for the owner', () => {
    const r = {
      por_revisar: [{}, {}],
      no_aparecen: [{}],
      telefonos: [phone({ permiso: 0 }), phone()],
    }
    expect(pendientes(r, NOW)).toBe(4)
    expect(pendientes(null)).toBe(0)
  })

  it('summarizes the section', () => {
    expect(resumenLine({ telefonos: [], cuentas: [] })).toMatch(/al momento/)
    expect(
      resumenLine({
        telefonos: [phone()],
        cuentas: [{ avisos: true, conexion: { enabled: 1 } }],
      }),
    ).toBe('1 cuenta · 1 teléfono')
  })

  it('sends the pairing link by WhatsApp', () => {
    expect(
      whatsappLink('https://tienda.example/vincular-telefono?c=abc'),
    ).toMatch(/^https:\/\/wa\.me\/\?text=.*vincular-telefono%3Fc%3Dabc$/)
  })
})
