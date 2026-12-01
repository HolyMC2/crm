// Gastos › Suscripciones: how a subscription and its charges read, and what a
// switch sends.
import { describe, expect, it } from 'vitest'

import {
  changeArgs,
  chargeMarks,
  rowChip,
  rowMeta,
} from '@/utils/suscripciones'

describe('subscriptions', () => {
  it('a row says how much, how often and the next charge', () => {
    const meta = rowMeta({
      monto: 49.9,
      cada: 'Mes',
      activa: true,
      proximo: '2026-12-29',
    })
    expect(meta).toContain('every month')
    expect(meta).toContain('next 2026-12-29')
    expect(rowMeta({ monto: 49.9, cada: 'Mes', activa: false })).toContain(
      'paused',
    )
  })
  it('the chip says what to check, else that it is in order', () => {
    expect(rowChip({ activa: true, falta: ['Falta el CFDI'] }).tone).toBe(
      'warning',
    )
    expect(rowChip({ activa: true, falta: [] }).label).toBe('In order')
    expect(rowChip({ activa: false }).label).toBe('Paused')
  })
  it('a charge shows booked, bank and CFDI', () => {
    const marks = chargeMarks({ registrada_en: 'JE-1', banco: null, cfdi: 'U' })
    expect(marks.map((m) => m.on)).toEqual([true, false, true])
  })
  it('a switch sends only what changed', () => {
    expect(changeArgs('SUS-1', { activa: false })).toEqual({
      suscripcion: 'SUS-1',
      activa: false,
    })
  })
})
