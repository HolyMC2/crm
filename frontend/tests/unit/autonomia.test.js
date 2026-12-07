// «Lo que Muelle hace solo»: what each area's row says, the cap chips from
// the shop's own amounts, the form the server takes, the taps a decision
// still allows, how the owner signs, and what a link opens.
import { describe, expect, it } from 'vitest'
import {
  NO_CAP,
  areaLine,
  capOptions,
  entryOf,
  formOf,
  formProblem,
  payloadOf,
  rowActions,
  signWays,
  stateChip,
} from '@/components/autonomia/autonomia'

describe('autonomia', () => {
  it('says each area in one line: its stop, Pausa, the second key, its rules', () => {
    expect(areaLine({ dial: null, reglas: [] })).toBe('Pregúntame')
    const dial = {
      describe:
        'Inventario y compras: Hazlo y avísame, hasta $3,000 por acción',
      firma_doble_desde: 20000,
      segundo_firmante_nombre: 'Ana López',
    }
    expect(areaLine({ dial, reglas: [{}, {}] })).toBe(
      'Hazlo y avísame, hasta $3,000 por acción, segunda firma de Ana López, 2 reglas',
    )
    expect(areaLine({ dial, reglas: [] }, true)).toBe(
      'En pausa, segunda firma de Ana López',
    )
  })

  it('offers caps from the shop amounts, keeping the one held now', () => {
    const labels = capOptions([500, 1500], 800, 'MXN').map((o) => o.label)
    expect(labels[0]).toBe('Nada solo')
    expect(labels.at(-1)).toBe('Sin tope')
    expect(capOptions([500, 1500], 800, 'MXN').map((o) => o.value)).toEqual([
      0,
      500,
      1500,
      800,
      NO_CAP,
    ])
    expect(capOptions([], 0, 'MXN').map((o) => o.value)).toEqual([0, NO_CAP])
  })

  it('sends the rule as the server takes it, and says what is missing', () => {
    const area = formOf(null, { tipo: 'Área', area: 'inventario' })
    expect(area.nivel).toBe(1)
    area.nivel = 2
    area.hora_veto = ''
    expect(formProblem(area, false)).toBe('Elige a qué hora.')
    area.hora_veto = '18:00'
    expect(formProblem(area, true)).toBe(
      'Escribe desde cuánto pide la segunda firma.',
    )
    area.firma_doble_desde = 20000
    expect(formProblem(area, true)).toBe('Elige quién da la segunda firma.')
    area.segundo_firmante = 'ana@x.mx'
    expect(formProblem(area, true)).toBe('')
    expect(payloadOf(area, true)).toMatchObject({
      tipo: 'Área',
      area: 'inventario',
      nivel: 2,
      hora_veto: '18:00',
      firma_doble_desde: 20000,
      segundo_firmante: 'ana@x.mx',
    })
    expect(payloadOf(area, false)).toMatchObject({
      firma_doble_desde: 0,
      segundo_firmante: null,
    })
    const hold = formOf(null, {
      tipo: 'Permiso',
      area: 'clientes',
      herramienta: 'apartado',
      enviar_sin_revisar: 1,
    })
    expect(payloadOf(hold, false)).toMatchObject({
      herramienta: 'apartado',
      enviar_sin_revisar: 1,
    })
    expect(payloadOf(area, false)).not.toHaveProperty('enviar_sin_revisar')
  })

  it('lists what a decision still allows and its state in words', () => {
    expect(
      rowActions({ deshacer: true, no_lo_hagas: false, estuvo_mal: true }),
    ).toEqual({ deshacer: true, noLoHagas: false, estuvoMal: true })
    expect(stateChip('Ensayo')).toEqual({
      label: 'Lo habría hecho',
      tone: 'neutral',
    })
    expect(stateChip('Programada').label).toBe('A su hora')
  })

  it('signs with the password, or a code by what the identity has', () => {
    expect(signWays({ contrasena: true, canales: ['correo'] })).toEqual([
      'contraseña',
      'correo',
    ])
    expect(
      signWays({ contrasena: false, canales: ['correo', 'whatsapp'] }),
    ).toEqual(['correo', 'whatsapp'])
  })

  it('opens what a link from the round, the bot or a receipt names', () => {
    expect(entryOf({ firmar: 'abc' })).toEqual({ kind: 'firmar', token: 'abc' })
    expect(entryOf({ desde: 'ACC-00001' })).toEqual({
      kind: 'desde',
      accion: 'ACC-00001',
    })
    expect(entryOf({ regla: 'PERM-00001', nivel: '4' })).toEqual({
      kind: 'regla',
      name: 'PERM-00001',
      nivel: 4,
    })
    expect(entryOf({ area: 'inventario' })).toEqual({
      kind: 'area',
      area: 'inventario',
    })
    expect(entryOf({})).toBeNull()
  })
})
