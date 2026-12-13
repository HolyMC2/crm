// Minimal globals that CRM code expects
globalThis.__ = (msg, args) => {
  if (!args) return msg
  let str = msg
  if (Array.isArray(args)) {
    args.forEach((arg, i) => {
      str = str.replace(`{${i}}`, arg)
    })
  }
  return str
}

globalThis.window = globalThis.window || {}
// The specs' shop: Mexico, in pesos (what the boot gives utils/tenantFormat.js).
globalThis.window.sysdefaults = { currency: 'MXN' }
globalThis.window.country_code = 'MX'

// vi.waitFor gives up after 1 s unless told otherwise; the first open of an async
// sheet compiles its chunk inside that wait, which takes longer on a loaded host
// (red in lands under load). Waits default to 10 s; the test's own timeout still
// bounds them, and a wait given its own timeout keeps it.
const waitFor = vi.waitFor
vi.waitFor = (callback, options) =>
  waitFor(
    callback,
    typeof options === 'number'
      ? { timeout: options }
      : { timeout: 10000, ...options },
  )
