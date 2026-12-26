import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  clearRecordCache,
  memoryRecord,
  recordKey,
  resetRecordMemory,
  RECORD_CACHE_MAX_CHARS,
  RECORD_CACHE_MAX_ENTRIES,
  saveRecord,
  storedRecord,
} from '@/utils/recordCache'
import {
  installRecordPrefetch,
  loadRecord,
  prefetchRecord,
  recordLoader,
  recordWritten,
  registerRecordLoader,
  resetRecordPrefetch,
  watchRecordChanges,
} from '@/utils/recordPrefetch'
import RecordCopy from '@/components/shell/RecordCopy.vue'
import { SOURCE_SLUGS } from '@/composables/usePendientes'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'call',
    'getConfig',
    'setConfig',
  ]),
)

// The IndexedDB surface utils/recordCache.js uses, in memory.
function fakeIndexedDB() {
  const dbs = new Map()
  const later = (fn) => setTimeout(fn, 0)
  function objectStore(rows, tx) {
    const request = (fn) => {
      const r = {}
      tx.pending++
      later(() => {
        r.result = fn()
        tx.pending--
        r.onsuccess?.()
        tx.settle()
      })
      return r
    }
    return {
      get: (key) => request(() => structuredClone(rows.get(key))),
      getAll: () =>
        request(() => [...rows.values()].map((v) => structuredClone(v))),
      put: (value) =>
        request(() => rows.set(value.key, structuredClone(value))),
      delete: (key) => request(() => rows.delete(key)),
    }
  }
  return {
    dbs,
    open(name) {
      const r = {}
      later(() => {
        let stores = dbs.get(name)
        const created = !stores
        if (created) dbs.set(name, (stores = new Map()))
        r.result = {
          createObjectStore: (store) => stores.set(store, new Map()),
          close() {},
          transaction() {
            const tx = {
              pending: 0,
              done: false,
              objectStore: (store) => objectStore(stores.get(store), tx),
              settle() {
                later(() => {
                  if (tx.pending || tx.done) return
                  tx.done = true
                  tx.oncomplete?.()
                })
              },
            }
            tx.settle()
            return tx
          },
        }
        if (created) r.onupgradeneeded?.()
        r.onsuccess?.()
      })
      return r
    },
    deleteDatabase(name) {
      const r = {}
      later(() => {
        dbs.delete(name)
        r.onsuccess?.()
      })
      return r
    },
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30))
const as = (user) => {
  document.cookie = `user_id=${encodeURIComponent(user)}`
}

describe('record copies (utils/recordCache)', () => {
  beforeEach(() => {
    globalThis.indexedDB = fakeIndexedDB()
    window.site_name = 'muelle.test'
    window.shell_scope = 'abc123'
    as('ana@example.test')
    resetRecordMemory()
    resetRecordPrefetch()
  })
  afterEach(() => {
    delete globalThis.indexedDB
  })

  it('never paints one user’s record for another on a shared phone', async () => {
    const key = recordKey('Producto', 'TORNILLO')
    saveRecord(
      key,
      { name: 'TORNILLO', price: 10 },
      { doctype: 'Item', name: 'TORNILLO' },
    )
    await settle()
    expect(memoryRecord(key).answer.price).toBe(10)
    as('beto@example.test')
    // Beto's key differs, and Ana's key is refused under Beto's scope.
    expect(recordKey('Producto', 'TORNILLO')).not.toBe(key)
    expect(memoryRecord(key)).toBeNull()
    expect(await storedRecord(key)).toBeNull()
    resetRecordMemory()
    expect(await storedRecord(recordKey('Producto', 'TORNILLO'))).toBeNull()
    // Beto's first save sweeps Ana's copies off the device.
    saveRecord(
      recordKey('Producto', 'CLAVO'),
      { name: 'CLAVO' },
      { doctype: 'Item', name: 'CLAVO' },
    )
    const meta = globalThis.indexedDB.dbs.get('muelle-records').get('meta')
    await vi.waitFor(() =>
      expect([...meta.values()].map((row) => row.name)).toEqual(['CLAVO']),
    )
  })

  it('a role change is another scope too', async () => {
    const key = recordKey('Producto', 'TORNILLO')
    saveRecord(key, { name: 'TORNILLO' })
    window.shell_scope = 'def456'
    expect(memoryRecord(key)).toBeNull()
    expect(await storedRecord(key)).toBeNull()
  })

  it('logout sweeps every copy', async () => {
    const key = recordKey('Producto', 'TORNILLO')
    saveRecord(key, { name: 'TORNILLO' }, { doctype: 'Item', name: 'TORNILLO' })
    await settle()
    await clearRecordCache()
    expect(memoryRecord(key)).toBeNull()
    expect(globalThis.indexedDB.dbs.has('muelle-records')).toBe(false)
    expect(await storedRecord(key)).toBeNull()
  })

  it('survives a reload through IndexedDB', async () => {
    const key = recordKey('Producto', 'TORNILLO')
    saveRecord(key, { name: 'TORNILLO', price: 10 })
    await settle()
    resetRecordMemory()
    expect(memoryRecord(key)).toBeNull()
    expect((await storedRecord(key)).answer.price).toBe(10)
  })

  it('keeps 40 records, none too big and none older than a day', async () => {
    for (let i = 0; i < RECORD_CACHE_MAX_ENTRIES + 5; i++)
      saveRecord(recordKey('Producto', `P${i}`), { i })
    await settle()
    expect(memoryRecord(recordKey('Producto', 'P0'))).toBeNull()
    expect(memoryRecord(recordKey('Producto', 'P44')).answer.i).toBe(44)
    const big = recordKey('Producto', 'BIG')
    saveRecord(big, { text: 'x'.repeat(RECORD_CACHE_MAX_CHARS) })
    expect(memoryRecord(big)).toBeNull()
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 25 * 3600 * 1000)
    expect(memoryRecord(recordKey('Producto', 'P44'))).toBeNull()
    vi.restoreAllMocks()
  })
})

describe('record reads (utils/recordPrefetch)', () => {
  beforeEach(() => {
    globalThis.indexedDB = fakeIndexedDB()
    window.site_name = 'muelle.test'
    window.shell_scope = 'abc123'
    as('ana@example.test')
    resetRecordMemory()
    resetRecordPrefetch()
  })
  afterEach(() => {
    delete globalThis.indexedDB
  })

  function producto(load) {
    registerRecordLoader('Producto', {
      id: (p) => p.item,
      load,
      doctype: (p) => ['Item', p.item],
      copy: (a) => ({
        ...a,
        actions: a.actions.map((x) => ({ ...x, enabled: false })),
      }),
    })
  }

  it('paints the last copy at once, then the fresh answer replaces it', async () => {
    producto(() => Promise.resolve({}))
    const key = recordKey('Producto', 'TORNILLO')
    saveRecord(key, { price: 10, actions: [{ key: 'edit', enabled: true }] })
    let answer
    const read = () => new Promise((resolve) => (answer = resolve))
    const painted = []
    const pending = loadRecord(
      'Producto',
      { item: 'TORNILLO' },
      {
        read,
        paint: (copy) => painted.push(copy),
      },
    )
    // Same frame: the copy, its actions off.
    expect(painted).toHaveLength(1)
    expect(painted[0].price).toBe(10)
    expect(painted[0].actions[0].enabled).toBe(false)
    answer({ price: 12, actions: [{ key: 'edit', enabled: true }] })
    expect((await pending).price).toBe(12)
    expect(memoryRecord(key).answer.price).toBe(12)
    expect(painted).toHaveLength(1)
  })

  it('a stored copy that arrives after the fresh answer is never painted', async () => {
    producto(() => Promise.resolve({}))
    const key = recordKey('Producto', 'TORNILLO')
    saveRecord(key, { price: 10, actions: [] })
    await settle()
    resetRecordMemory()
    const painted = []
    const fresh = await loadRecord(
      'Producto',
      { item: 'TORNILLO' },
      {
        read: () => Promise.resolve({ price: 12, actions: [] }),
        paint: (copy) => painted.push(copy),
      },
    )
    await settle()
    expect(fresh.price).toBe(12)
    expect(painted).toEqual([])
  })

  it('a press and the page share one read', async () => {
    const load = vi.fn(() => Promise.resolve({ price: 12, actions: [] }))
    producto(load)
    prefetchRecord('Producto', { item: 'TORNILLO' })
    prefetchRecord('Producto', { item: 'TORNILLO' })
    const read = vi.fn()
    const fresh = await loadRecord(
      'Producto',
      { item: 'TORNILLO' },
      { read, paint: () => {} },
    )
    expect(load).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
    expect(fresh.price).toBe(12)
  })

  it('a read answers one page load: the next load, seconds later, asks again', async () => {
    producto(() => Promise.resolve({}))
    let price = 10
    const read = vi.fn(() => Promise.resolve({ price, actions: [] }))
    const first = await loadRecord('Producto', { item: 'TORNILLO' }, { read })
    expect(first.price).toBe(10)
    // The page wrote a new price and loads again: never the read from before.
    price = 12
    const again = await loadRecord('Producto', { item: 'TORNILLO' }, { read })
    expect(read).toHaveBeenCalledTimes(2)
    expect(again.price).toBe(12)
  })

  it('a write drops the kept read and a revisit paints what the page shows now', async () => {
    const load = vi.fn(() => Promise.resolve({ price: 10, actions: [] }))
    producto(load)
    prefetchRecord('Producto', { item: 'TORNILLO' })
    await settle()
    recordWritten('Producto', { item: 'TORNILLO' }, { price: 12, actions: [] })
    const painted = []
    const read = vi.fn(() => Promise.resolve({ price: 12, actions: [] }))
    await loadRecord(
      'Producto',
      { item: 'TORNILLO' },
      { read, paint: (copy) => painted.push(copy.price) },
    )
    expect(read).toHaveBeenCalledTimes(1)
    expect(painted).toEqual([12])
  })

  it('a failed prefetch leaves the page its own read and error', async () => {
    producto(() =>
      Promise.reject(Object.assign(new Error('403'), { status: 403 })),
    )
    prefetchRecord('Producto', { item: 'TORNILLO' })
    const read = vi.fn(() => Promise.reject(new Error('own')))
    await expect(
      loadRecord('Producto', { item: 'TORNILLO' }, { read }),
    ).rejects.toThrow('own')
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('a refused read forgets the copy', async () => {
    producto(() => Promise.resolve({}))
    const key = recordKey('Producto', 'TORNILLO')
    saveRecord(key, { price: 10, actions: [] })
    await expect(
      loadRecord(
        'Producto',
        { item: 'TORNILLO' },
        {
          read: () =>
            Promise.reject(
              Object.assign(new Error('no'), { exc_type: 'PermissionError' }),
            ),
        },
      ),
    ).rejects.toThrow()
    expect(memoryRecord(key)).toBeNull()
  })

  it('a live change drops the copy it names', async () => {
    producto(() => Promise.resolve({}))
    const handlers = {}
    watchRecordChanges({ on: (event, fn) => (handlers[event] = fn) })
    const key = recordKey('Producto', 'TORNILLO')
    const other = recordKey('Producto', 'CLAVO')
    saveRecord(key, { price: 10 }, { doctype: 'Item', name: 'TORNILLO' })
    saveRecord(other, { price: 2 }, { doctype: 'Item', name: 'CLAVO' })
    await settle()
    handlers.list_update({ doctype: 'Item', name: 'TORNILLO' })
    await settle()
    expect(memoryRecord(key)).toBeNull()
    expect(memoryRecord(other)).not.toBeNull()
    resetRecordMemory()
    expect(await storedRecord(key)).toBeNull()
    expect(await storedRecord(other)).not.toBeNull()
  })

  it('a finger on a row starts its record’s read, once', async () => {
    const load = vi.fn(() => Promise.resolve({ actions: [] }))
    producto(load)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/productos',
          name: 'Productos',
          component: { render: () => null },
        },
        {
          path: '/productos/:item',
          name: 'Producto',
          component: { render: () => null },
        },
      ],
    })
    await router.push('/productos')
    installRecordPrefetch(router, document)
    const link = document.createElement('a')
    link.setAttribute('href', '/crm/productos/TORNILLO')
    link.innerHTML = '<span>Tornillo</span>'
    document.body.append(link)
    const down = () =>
      link.firstChild.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    down()
    down()
    expect(load).toHaveBeenCalledTimes(1)
    expect(load.mock.calls[0][0]).toEqual({ item: 'TORNILLO' })
    link.remove()
  })
})

describe('a copy enables no action', () => {
  it('RecordCopy says the copy is being refreshed, and the amounts may change', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp({
      render: () => h(RecordCopy, { copy: true, money: true }),
    })
    app.config.globalProperties.__ = (text) => text
    app.mount(root)
    await nextTick()
    const pill = document.querySelector('[data-testid="record-copy"]')
    expect(pill.getAttribute('role')).toBe('status')
    expect(pill.textContent).toContain(
      'Saved copy, updating… Amounts may change.',
    )
    app.unmount()
    root.remove()
  })

  it('the loaders’ copies carry no permission', async () => {
    await import('@/utils/recordLoaders')
    const pendiente = recordLoader('Pendiente').copy({
      name: 'T1',
      can_change: true,
      can_comment: true,
    })
    expect(pendiente.can_change || pendiente.can_comment).toBe(false)
    const producto = recordLoader('Producto').copy({
      actions: [{ key: 'edit', enabled: true }],
    })
    expect(producto.actions[0].enabled).toBe(false)
    const documento = recordLoader('Documento').copy({
      actions: { edit: { allowed: true }, submit: { allowed: true } },
    })
    expect(Object.values(documento.actions).some((a) => a.allowed)).toBe(false)
    const contacto = recordLoader('Contacto').copy({
      capabilities: { write: true, notes: true, sources: ['Contact'] },
    })
    expect(contacto.capabilities).toEqual({
      write: false,
      notes: false,
      sources: ['Contact'],
    })
  })

  it('Pendiente slugs match usePendientes', async () => {
    const { PENDIENTE_SOURCES } = await import('@/utils/recordLoaders')
    expect(
      Object.fromEntries(
        Object.entries(PENDIENTE_SOURCES).map(([slug, doctype]) => [
          doctype,
          slug,
        ]),
      ),
    ).toEqual({ ...SOURCE_SLUGS })
  })
})
