// Compras › Por comprar on this device (porcomprar/pliegue.js): which supplier
// blocks are open, the sort chip and «Ocultos», per company, in one
// localStorage key; private mode keeps them for the tab.
import { describe, expect, it } from 'vitest'
import {
  PLIEGUE_STORAGE,
  SUPPLIERS_MAX,
  createPliegue,
} from '@/components/compras/porcomprar/pliegue'

function memoryStorage() {
  const data = new Map()
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  }
}

describe('Por comprar memory on the device', () => {
  it('reads nothing as every block untouched, the first sort and «Ocultos» shut', () => {
    const pliegue = createPliegue(() => memoryStorage())
    expect(pliegue.read('Doco')).toEqual({
      open: {},
      sort: '',
      hiddenOpen: false,
    })
  })

  it('writes and reads back the open blocks, the sort and «Ocultos»', () => {
    const storage = memoryStorage()
    const pliegue = createPliegue(() => storage)
    pliegue.write('Doco', { open: { 'SUP-ALT': true, 'sin-proveedor': false } })
    pliegue.write('Doco', { sort: 'vendido' })
    pliegue.write('Doco', { hiddenOpen: true })
    const again = createPliegue(() => storage)
    expect(again.read('Doco')).toEqual({
      open: { 'SUP-ALT': true, 'sin-proveedor': false },
      sort: 'vendido',
      hiddenOpen: true,
    })
    expect(JSON.parse(storage.data.get(PLIEGUE_STORAGE))).toEqual({
      Doco: {
        open: { 'SUP-ALT': true, 'sin-proveedor': false },
        sort: 'vendido',
        hiddenOpen: true,
      },
    })
  })

  it('keeps each company apart', () => {
    const storage = memoryStorage()
    const pliegue = createPliegue(() => storage)
    pliegue.write('Doco', { open: { 'SUP-ALT': true }, sort: 'quedan' })
    pliegue.write('Mumu', { open: { 'SUP-ALT': false } })
    expect(pliegue.read('Doco')).toMatchObject({
      open: { 'SUP-ALT': true },
      sort: 'quedan',
    })
    expect(pliegue.read('Mumu')).toMatchObject({
      open: { 'SUP-ALT': false },
      sort: '',
    })
  })

  it('private mode: a refused write keeps the choices for the tab', () => {
    const refusing = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('quota', 'QuotaExceededError')
      },
    }
    const pliegue = createPliegue(() => refusing)
    expect(pliegue.write('Doco', { open: { 'SUP-ALT': true } })).toMatchObject({
      open: { 'SUP-ALT': true },
    })
    pliegue.write('Doco', { sort: 'vendido' })
    expect(pliegue.read('Doco')).toEqual({
      open: { 'SUP-ALT': true },
      sort: 'vendido',
      hiddenOpen: false,
    })
  })

  it('blocked site data: even reaching the storage throws, the tab still remembers', () => {
    const pliegue = createPliegue(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    pliegue.write('Doco', { open: { 'SUP-PIX': true }, hiddenOpen: true })
    expect(pliegue.read('Doco')).toMatchObject({
      open: { 'SUP-PIX': true },
      hiddenOpen: true,
    })
  })

  it('a stored value that is not ours, or a sort it does not know, reads as nothing', () => {
    const storage = memoryStorage()
    storage.setItem(PLIEGUE_STORAGE, '{not json')
    expect(createPliegue(() => storage).read('Doco').open).toEqual({})
    storage.setItem(
      PLIEGUE_STORAGE,
      JSON.stringify({
        Doco: { open: { A: 'yes', B: true }, sort: 'precio', hiddenOpen: 1 },
      }),
    )
    expect(createPliegue(() => storage).read('Doco')).toEqual({
      open: { B: true },
      sort: '',
      hiddenOpen: false,
    })
  })

  it(`keeps at most ${SUPPLIERS_MAX} suppliers per company, the oldest choice dropped first`, () => {
    const storage = memoryStorage()
    const pliegue = createPliegue(() => storage)
    for (let n = 0; n < SUPPLIERS_MAX; n += 1)
      pliegue.write('Doco', { open: { [`SUP-${n}`]: true } })
    // touched again, the first one is now the newest
    pliegue.write('Doco', { open: { 'SUP-0': false } })
    pliegue.write('Doco', { open: { 'SUP-NEW': true } })
    const open = pliegue.read('Doco').open
    expect(Object.keys(open)).toHaveLength(SUPPLIERS_MAX)
    expect(open).not.toHaveProperty('SUP-1')
    expect(open['SUP-0']).toBe(false)
    expect(open['SUP-NEW']).toBe(true)
    // another company keeps its own
    pliegue.write('Mumu', { open: { 'SUP-1': true } })
    expect(pliegue.read('Mumu').open).toEqual({ 'SUP-1': true })
  })
})
