// Equipo › persona «Errores»: how the page words a person's mistakes and what
// «Anotar error» sends.
import { describe, expect, it } from 'vitest'

import {
  countLine,
  kindsLine,
  noteArgs,
  rowLine,
} from '@/components/equipo/errores'

describe('the mistakes section', () => {
  it('counts the month and the window, or says there are none', () => {
    expect(countLine({ mes: 2, en_dias: 5, dias: 90 })).toBe(
      '2 this month · 5 in 90 days',
    )
    expect(countLine({ mes: 0, en_dias: 0, dias: 90 })).toBe(
      'No mistakes in 90 days',
    )
    expect(kindsLine({ por_tipo: [{ tipo: 'Recepción', n: 3 }] })).toBe(
      'Recepción 3',
    )
  })
  it('a row says when, what kind, the document and who noticed', () => {
    expect(
      rowLine({
        fecha: '2026-11-27 18:53',
        tipo: 'Recepción',
        documento: { doctype: 'Repair Order', name: 'RO-00751' },
        detectado_por: 'Dueño',
      }),
    ).toBe('2026-11-27 · Recepción · RO-00751 · noticed by Dueño')
  })
  it('a note sends what happened and only the optional parts given', () => {
    expect(
      noteArgs('ana@x', { que_paso: ' Cobró sin ticket ', tipo: 'Cobro' }),
    ).toEqual({ user: 'ana@x', que_paso: 'Cobró sin ticket', tipo: 'Cobro' })
    expect(
      noteArgs('ana@x', {
        que_paso: 'x',
        tipo: 'Recepción',
        documento: 'RO-1',
        costo: '150',
      }),
    ).toMatchObject({ documento: 'RO-1', costo: 150 })
  })
})
