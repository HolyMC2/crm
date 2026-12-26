// @vitest-environment node
// A sale the POS linked, read in Notas: the reader's words and a readable day
// (utils/saleNote.js).
import { expect, it } from 'vitest'
import { readableNote } from '@/utils/saleNote'

const SAID = {
  'Sale {0}': 'Venta {0}',
  'Purchase of {0} on {1}': 'Compra de {0} el {1}',
}
const was = window.__
window.__ = (text, values = []) =>
  values.reduce((out, v, i) => out.replace(`{${i}}`, v), SAID[text] || text)
globalThis.__ = window.__

it('reads a linked sale in the reader’s words, whoever charged it', () => {
  const year = new Date().getFullYear()
  const english = readableNote({
    title: 'Sale ACC-SINV-1',
    content: `<p>Purchase $ 1,800.00 — ACC-SINV-1, ${year}-11-04</p>`,
  })
  expect(english).toEqual({
    title: 'Venta ACC-SINV-1',
    content: 'Compra de $ 1,800.00 el 4 nov',
  })
  const spanish = readableNote({
    title: 'Venta ACC-SINV-2',
    content: `Compra de $ 450.00 — ACC-SINV-2, ${year}-12-05`,
  })
  expect(spanish.content).toBe('Compra de $ 450.00 el 5 dic')
})

it('leaves what a person wrote as they wrote it', () => {
  const note = {
    title: 'Sale',
    content: '<p>Purchase pendiente 2026-11-04</p>',
  }
  expect(readableNote(note)).toEqual(note)
  expect(readableNote({ title: 'Vacía', content: null })).toEqual({
    title: 'Vacía',
    content: null,
  })
  window.__ = was
})
