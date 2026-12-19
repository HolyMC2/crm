import { createPliegue as createScreenPliegue } from '@/utils/pliegue'
import { SORTS } from './porComprar'

// Compras › Por comprar on this device: which supplier blocks the person left
// open or folded, the sort chip and whether «Ocultos» is open, per company
// (utils/pliegue.js keeps it).

export const PLIEGUE_STORAGE = 'muelle.compras.porcomprar.v1'
/** Suppliers remembered per company; the ones touched longest ago go first. */
export const SUPPLIERS_MAX = 300

/** `storage` is a getter: reading `window.localStorage` itself can throw. */
export function createPliegue(storage = () => globalThis.localStorage) {
  return createScreenPliegue({
    key: PLIEGUE_STORAGE,
    max: SUPPLIERS_MAX,
    storage,
    fields: {
      sort: { fallback: '', valid: (value) => SORTS.includes(value) },
      hiddenOpen: {
        fallback: false,
        valid: (value) => typeof value === 'boolean',
      },
    },
  })
}

const device = createPliegue()
export const readPliegue = (company) => device.read(company)
export const writePliegue = (company, change) => device.write(company, change)
