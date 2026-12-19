// A screen of long groups on this device (Compras › Por comprar, Hoy ›
// Continuar): which groups the person left open or folded, and the screen's
// other choices (a sort, a folded «Ocultos»), per company. One localStorage
// key per screen holds every company:
//   { [company]: { open: { [group]: bool }, ...fields } }
// It is UI memory, not a setting: nothing reaches the server. When the
// browser refuses storage (private mode, blocked site data) the choices last
// for this tab only.

const isPlain = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/**
 * `key`: the screen's storage key. `max`: groups remembered per company, the
 * ones touched longest ago dropped first (a name that reads as a whole number
 * sorts ahead of the rest in a JS object, so it is the first to go).
 * `fields`: the screen's other choices, `{ name: { fallback, valid } }`.
 * `storage` is a getter: reading `window.localStorage` itself can throw.
 */
export function createPliegue({
  key,
  max = 300,
  fields = {},
  storage = () => globalThis.localStorage,
}) {
  let tab = {}
  let tabOnly = false

  /** One company's memory as the screen reads it: unknown values dropped. */
  function companyOf(raw) {
    const out = { open: {} }
    for (const [name, field] of Object.entries(fields))
      out[name] = field.fallback
    if (!isPlain(raw)) return out
    if (isPlain(raw.open))
      for (const [group, value] of Object.entries(raw.open))
        if (typeof value === 'boolean') out.open[group] = value
    for (const [name, field] of Object.entries(fields))
      if (field.valid(raw[name])) out[name] = raw[name]
    return out
  }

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
      raw = box.getItem(key)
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
      box.setItem(key, JSON.stringify(all))
    } catch {
      // private mode or a full quota: the choices last for this tab
      tabOnly = true
    }
  }

  /** `{ open, ...fields }` of `company` on this device. */
  function read(company) {
    return companyOf(readAll()[company || ''])
  }

  /** Merges `change` (`open: {group: bool}` and any field) into the company's memory and returns what the screen now reads. */
  function write(company, change = {}) {
    const all = { ...readAll() }
    const name = company || ''
    const current = companyOf(all[name])
    const open = { ...current.open }
    for (const [group, value] of Object.entries(change.open || {})) {
      if (typeof value !== 'boolean') continue
      // the newest choice goes last, so the prune drops the oldest
      delete open[group]
      open[group] = value
    }
    const groups = Object.keys(open)
    for (const old of groups.slice(0, Math.max(groups.length - max, 0)))
      delete open[old]
    const next = { open }
    for (const [field, rule] of Object.entries(fields))
      next[field] = rule.valid(change[field]) ? change[field] : current[field]
    all[name] = next
    writeAll(all)
    return companyOf(next)
  }

  return { read, write }
}
