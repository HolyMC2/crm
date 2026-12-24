// The little of IndexedDB that «Recibido» uses, in memory: one factory is one
// browser profile, shared by the worker and the page of a spec. A transaction
// ends when its requests do, as the browser's does.
export function memoryIdb({ full = false } = {}) {
  const databases = new Map()
  const later = (fn) => queueMicrotask(fn)

  function transaction(stores) {
    const tx = { oncomplete: null, onerror: null, onabort: null, error: null }
    let open = 0
    const settle = () =>
      later(() => {
        if (!open) tx.error ? tx.onabort?.() : tx.oncomplete?.()
      })
    const ask = (work) => {
      open += 1
      const request = { onsuccess: null, onerror: null, result: undefined }
      later(() => {
        try {
          request.result = work()
          request.onsuccess?.()
        } catch (error) {
          tx.error = error
        }
        open -= 1
        settle()
      })
      return request
    }
    tx.objectStore = (name) => {
      const rows = stores.get(name)
      return {
        getAll: () => ask(() => [...rows.values()].map((row) => ({ ...row }))),
        put: (row) =>
          ask(() => {
            if (full) throw new Error('QuotaExceededError')
            rows.set(row.id, row)
          }),
        delete: (id) => ask(() => void rows.delete(id)),
      }
    }
    settle()
    return tx
  }

  return {
    rows: (db, store) => [...(databases.get(db)?.get(store)?.values() || [])],
    open(name) {
      const request = {}
      later(() => {
        const fresh = !databases.has(name)
        if (fresh) databases.set(name, new Map())
        const stores = databases.get(name)
        request.result = {
          createObjectStore: (store) => stores.set(store, new Map()),
          transaction: () => transaction(stores),
          close: () => {},
        }
        if (fresh) request.onupgradeneeded?.()
        request.onsuccess?.()
      })
      return request
    },
  }
}
