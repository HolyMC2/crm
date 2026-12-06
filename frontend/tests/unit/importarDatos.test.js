// @vitest-environment node
// «Importar» for any other kind of record: the screen's pure helpers
// (components/importar/importarDatos.js) over crm.api.importar_datos' review.
import { describe, expect, it, vi } from 'vitest'

vi.mock('frappe-ui', () => ({ call: vi.fn() }))

import {
  SKIP,
  answersOf,
  blockerOf,
  choicesFor,
  dryRunLine,
  fieldOptions,
  initialDoctype,
  progressOf,
} from '@/components/importar/importarDatos'

const review = {
  vista: 'id-0123456789ab',
  importables: 3,
  titulos: [
    { columna: 'A', titulo: 'Código' },
    { columna: 'B', titulo: 'Lista' },
    { columna: 'C', titulo: 'Notas' },
  ],
  columnas: [
    {
      columna: 'A',
      titulo: 'Código',
      campo: 'item_code',
      etiqueta: 'Artículo',
    },
    {
      columna: 'B',
      titulo: 'Lista',
      campo: 'price_list',
      etiqueta: 'Lista de precios',
    },
  ],
  campos: [
    { campo: 'item_code', etiqueta: 'Artículo', obligatorio: true },
    { campo: 'price_list', etiqueta: 'Lista de precios', obligatorio: true },
    { campo: 'note', etiqueta: 'Nota', obligatorio: false },
  ],
  bloqueos: [],
}

describe('importarDatos', () => {
  it('starts every titled column on its proposed field, or none', () => {
    expect(choicesFor(review)).toEqual({
      A: 'item_code',
      B: 'price_list',
      C: '',
    })
  })

  it('turns the screen choices into the answers the server reads', () => {
    const choices = { A: 'item_code', B: '', C: 'note' }
    expect(answersOf(choices, review)).toEqual({
      item_code: 'A',
      price_list: SKIP,
      note: 'C',
    })
  })

  it('offers «do not import» first and marks the required fields', () => {
    const options = fieldOptions(review)
    expect(options[0].value).toBe('')
    expect(options.find((o) => o.value === 'item_code').label).toBe(
      'Artículo *',
    )
    expect(options.find((o) => o.value === 'note').label).toBe('Nota')
  })

  it('says why the import waits', () => {
    expect(blockerOf(review)).toBe('')
    expect(blockerOf({ ...review, bloqueos: ['Falta la llave'] })).toBe(
      'Falta la llave',
    )
    expect(blockerOf({ ...review, importables: 0 })).toContain('No row')
    expect(blockerOf({ ...review, vista: null })).toContain('No row')
  })

  it('reads the dry run in one line', () => {
    expect(dryRunLine({ probadas: 20, bien: 20, fallas: [] })).toContain(
      'all fine',
    )
    expect(
      dryRunLine({ probadas: 20, bien: 19, fallas: [{ fila: 4 }] }),
    ).toContain('19 fine, 1 would fail')
    expect(dryRunLine({ sin_prueba: true })).toContain('could not be tried')
    expect(dryRunLine(null)).toBe('')
  })

  it('counts done, unchanged and failed rows as progress', () => {
    expect(
      progressOf({ total: 10, hechas: 4, sin_cambios: 1, fallidas: 0 }).pct,
    ).toBe(50)
    expect(progressOf({ total: 0 }).text).toBe('Starting…')
  })

  it('takes the doctype a list opened it with', () => {
    expect(initialDoctype({ doctype: ' Item Price ' })).toBe('Item Price')
    expect(initialDoctype({ doctype: ['x'] })).toBe('')
    expect(initialDoctype({})).toBe('')
  })
})
