// A spec file that holds several surfaces keeps each surface's own stub of a
// module: `vi.mock(id, () => switchable({ a: factoryA, b: factoryB }))` builds
// every stub once, and the module answers with the stub of the describe that
// runs (`beforeAll(() => useStubs('b'))`). A describe without a stub of its
// own, and the file's imports before any describe runs, get the first one.
// Exports are read at use time (Vite turns `import { call }` into a property
// read), so a page imported once sees the stub of whichever describe renders it.
let active = ''

export function useStubs(name) {
  active = name
}

export async function switchable(factories, importOriginal) {
  const built = {}
  for (const [name, make] of Object.entries(factories))
    built[name] = await make(importOriginal)
  const first = built[Object.keys(built)[0]]
  const current = () => built[active] ?? first
  const stub = {}
  for (const key of new Set(Object.values(built).flatMap(Object.keys)))
    Object.defineProperty(stub, key, {
      enumerable: true,
      get: () => current()[key],
    })
  return stub
}
