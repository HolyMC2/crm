import { SORTS } from './porComprar'

// Compras › Por comprar on this device: which supplier blocks the person left
// open or folded, the sort chip and whether «Ocultos» is open, per company.
// One localStorage key holds every company:
//   { [company]: { open: { [supplier | 'sin-proveedor']: bool }, sort, hiddenOpen } }
// It is UI memory, not a setting: nothing reaches the server. When the browser
// refuses storage (private mode, blocked site data) the choices last for this
// tab only.

export const PLIEGUE_STORAGE = 'muelle.compras.porcomprar.v1'
/** Suppliers remembered per company; the ones touched longest ago go first
 *  (a name that reads as a whole number sorts ahead of the rest in a JS
 *  object, so it is the first to go). */
export const SUPPLIERS_MAX = 300

const isPlain = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** One company's memory as the screen reads it: unknown values dropped. */
function companyOf(raw) {
  const out = { open: {}, sort: '', hiddenOpen: false }
  if (!isPlain(raw)) return out
  if (isPlain(raw.open))
    for (const [key, value] of Object.entries(raw.open))
      if (typeof value === 'boolean') out.open[key] = value
  if (SORTS.includes(raw.sort)) out.sort = raw.sort
  out.hiddenOpen = raw.hiddenOpen === true
  return out
}

/** `storage` is a getter: reading `window.localStorage` itself can throw. */
export function createPliegue(storage = () => globalThis.localStorage) {
  let tab = {}
  let tabOnly = false

  function store() {
    try {
      return storage() || null
    } catch {
      return null
    }
  }

  function readAll() {
    if (tabOnly) return tab
    const box = store()
    if (!box) {
      tabOnly = true
      return tab
    }
    let raw
    try {
      raw = box.getItem(PLIEGUE_STORAGE)
    } catch {
      tabOnly = true
      return tab
    }
    try {
      const parsed = raw ? JSON.parse(raw) : {}
      tab = isPlain(parsed) ? parsed : {}
    } catch {
      // a value that is not ours: the next write replaces it
      tab = {}
    }
    return tab
  }

  function writeAll(all) {
    tab = all
    if (tabOnly) return
    const box = store()
    if (!box) {
      tabOnly = true
      return
    }
    try {
      box.setItem(PLIEGUE_STORAGE, JSON.stringify(all))
    } catch {
      // private mode or a full quota: the choices last for this tab
      tabOnly = true
    }
  }

  /** `{ open, sort, hiddenOpen }` of `company` on this device. */
  function read(company) {
    return companyOf(readAll()[company || ''])
  }

  /**
   * Merges `change` (`open: {key: bool}`, `sort`, `hiddenOpen`) into the
   * company's memory and returns what the screen now reads.
   */
  function write(company, change = {}) {
    const all = { ...readAll() }
    const key = company || ''
    const current = companyOf(all[key])
    const open = { ...current.open }
    for (const [supplier, value] of Object.entries(change.open || {})) {
      if (typeof value !== 'boolean') continue
      // the newest choice goes last, so the prune drops the oldest
      delete open[supplier]
      open[supplier] = value
    }
    const keys = Object.keys(open)
    for (const old of keys.slice(0, Math.max(keys.length - SUPPLIERS_MAX, 0)))
      delete open[old]
    const next = {
      open,
      sort: SORTS.includes(change.sort) ? change.sort : current.sort,
      hiddenOpen:
        typeof change.hiddenOpen === 'boolean'
          ? change.hiddenOpen
          : current.hiddenOpen,
    }
    all[key] = next
    writeAll(all)
    return companyOf(next)
  }

  return { read, write }
}

const device = createPliegue()
export const readPliegue = (company) => device.read(company)
export const writePliegue = (company, change) => device.write(company, change)
