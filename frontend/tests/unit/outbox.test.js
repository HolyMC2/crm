// Replies typed without signal (composables/outbox.js) and their sheet
// (shell/OutboxDialog.vue): a message goes out once, or stays where the person
// can see it — two tabs, a closed app, an ended session and a sign-out included.
// The module has boot-time listeners, so each «tab» is a fresh import of it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

// NOTE: `call` is deliberately NOT a vi.fn(). vitest 4's spy-results
// bookkeeping flags rejected promises returned through a spy as unhandled
// whenever any mock hook (mockReset/mockClear) exists in the file — a false
// positive. Plain function + manual log sidesteps it.
const calls = []
let callBehavior = async () => ({})
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('frappe-ui', async (importOriginal) => ({
  ...(await importOriginal()),
  call: (...a) => {
    calls.push(a)
    return callBehavior(...a)
  },
  toast,
}))
const session = vi.hoisted(() => ({ logout: { submit: vi.fn() } }))
vi.mock('@/stores/session', () => ({ sessionStore: () => session }))

const ME = 'me@x.com'
const signedIn = (user) => {
  document.cookie = `user_id=${encodeURIComponent(user)}`
}
const online = (value) =>
  Object.defineProperty(navigator, 'onLine', { value, configurable: true })
const sentWords = () => calls.map(([, args]) => args.message)
const stored = (user = ME) =>
  Object.keys(localStorage)
    .filter((k) => k.startsWith(`doco-wa-outbox-v2:${user}:`))
    .map((k) => JSON.parse(localStorage.getItem(k)))
    .sort((a, b) => a._ts - b._ts)

/** Muelle opened (again) in a tab of this browser. */
async function tab() {
  vi.resetModules()
  return await import('@/composables/outbox')
}

/** The browser tells the other tabs a stored message changed. */
const toldOtherTabs = () =>
  window.dispatchEvent(new StorageEvent('storage', { key: null }))

/** One holder at a time per lock name, as the browser keeps it across tabs. */
function webLocks() {
  const tails = new Map()
  return {
    async request(name, { ifAvailable }, run) {
      const before = tails.get(name)
      if (before && ifAvailable) return run(null)
      const mine = (async () => {
        await before
        return run({ name })
      })()
      const tail = mine.catch(() => {})
      tails.set(name, tail)
      try {
        return await mine
      } finally {
        if (tails.get(name) === tail) tails.delete(name)
      }
    },
  }
}

const refused = (message, status = 417, exc_type = 'ValidationError') =>
  Object.assign(new Error(message), { messages: [message], status, exc_type })
const noAnswer = () => new TypeError('Failed to fetch')

const item = (message = 'hola', over = {}) => ({
  reference_doctype: 'CRM Deal',
  reference_name: 'CRM-DEAL-2026-00412',
  message,
  to: '5216691234567',
  ...over,
})

beforeEach(() => {
  calls.length = 0
  callBehavior = async () => 'WAMSG'
  localStorage.clear()
  signedIn(ME)
  online(true)
  toast.success.mockClear()
  toast.error.mockClear()
  session.logout.submit.mockClear()
})
afterEach(() => {
  delete navigator.locks
  vi.unstubAllGlobals()
})

describe('outbox', () => {
  it('keeps each message on the device under this person, and a reopened app has it', async () => {
    const ob = await tab()
    expect(ob.enqueueOutbox(item('uno'))).toBe(true)
    expect(ob.enqueueOutbox(item('dos'))).toBe(true)
    expect(stored().map((m) => m.message)).toEqual(['uno', 'dos'])
    const reopened = await tab()
    expect(reopened.outbox.value.map((m) => m.message)).toEqual(['uno', 'dos'])
  })

  it('takes over the queue an earlier version left, once', async () => {
    const old = [
      { ...item('uno'), _ts: 10, _attempts: 2 },
      { ...item('dos'), _ts: 20, _attempts: 0 },
    ]
    localStorage.setItem(`doco-wa-outbox-v1:${ME}`, JSON.stringify(old))
    const ob = await tab()
    expect(ob.outbox.value.map((m) => m.message)).toEqual(['uno', 'dos'])
    expect(localStorage.getItem(`doco-wa-outbox-v1:${ME}`)).toBeNull()
    const reopened = await tab()
    expect(reopened.outbox.value).toHaveLength(2)
  })

  it('says so when the device has no room, instead of keeping it only in memory', async () => {
    const ob = await tab()
    const real = globalThis.localStorage
    vi.stubGlobal(
      'localStorage',
      new Proxy(real, {
        get: (target, key) =>
          key === 'setItem'
            ? () => {
                throw new DOMException('full', 'QuotaExceededError')
              }
            : typeof target[key] === 'function'
              ? target[key].bind(target)
              : target[key],
      }),
    )
    expect(ob.enqueueOutbox(item())).toBe(false)
    expect(ob.outbox.value).toEqual([])
  })

  it('goes out in order, from the number the customer wrote to, each with its own id', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item('uno', { whatsapp_account: 'Sucursal Centro' }))
    ob.enqueueOutbox(item('dos'))
    await ob.flushOutbox()
    expect(sentWords()).toEqual(['uno', 'dos'])
    expect(calls[0][1].whatsapp_account).toBe('Sucursal Centro')
    const ids = calls.map(([, args]) => args.request_id)
    expect(ids.every(Boolean)).toBe(true)
    expect(new Set(ids).size).toBe(2)
    expect(ob.outbox.value).toEqual([])
    expect(stored()).toEqual([])
  })

  it('no answer: the queue stops, and the same message goes again with the same id', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item('uno'))
    ob.enqueueOutbox(item('dos'))
    callBehavior = async () => {
      throw noAnswer()
    }
    await ob.flushOutbox()
    expect(sentWords()).toEqual(['uno'])
    expect(ob.outbox.value).toHaveLength(2)
    // The app is closed and opened before the connection is good again.
    const reopened = await tab()
    callBehavior = async () => 'WAMSG'
    await reopened.flushOutbox()
    expect(sentWords()).toEqual(['uno', 'uno', 'dos'])
    expect(calls[1][1].request_id).toBe(calls[0][1].request_id)
    expect(reopened.outbox.value).toEqual([])
  })

  it('five times with no answer: it stops trying by itself and stays, until a person sends it', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item('terco'))
    callBehavior = async () => {
      throw noAnswer()
    }
    for (let i = 0; i < 7; i++) await ob.flushOutbox()
    expect(calls).toHaveLength(5)
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(stored().map((m) => m.message)).toEqual(['terco'])
    expect(ob.outboxHeld.value).toBe(1)
    callBehavior = async () => 'WAMSG'
    await ob.flushOutbox()
    expect(calls).toHaveLength(5)
    await ob.flushOutbox({ asked: true })
    expect(calls).toHaveLength(6)
    expect(ob.outbox.value).toEqual([])
  })

  it('a refusal keeps the message with why, never sends it by itself again, and lets the rest go', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item('fuera de hora'))
    ob.enqueueOutbox(item('otra', { reference_name: 'CRM-DEAL-2' }))
    callBehavior = async (_, args) => {
      if (args.message === 'fuera de hora')
        throw refused('Pasaron más de 24 horas.')
      return 'WAMSG'
    }
    await ob.flushOutbox()
    await ob.flushOutbox()
    expect(sentWords()).toEqual(['fuera de hora', 'otra'])
    expect(stored()).toEqual([
      expect.objectContaining({
        message: 'fuera de hora',
        _held: true,
        _reason: 'Pasaron más de 24 horas.',
      }),
    ])
  })

  it('says why without the record’s key', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item())
    callBehavior = async () => {
      throw refused(
        'Reference document CRM Deal CRM-DEAL-2026-00412 does not exist.',
        404,
        'DoesNotExistError',
      )
    }
    await ob.flushOutbox()
    expect(stored()[0]._reason).toBe(
      'This conversation is gone, or you can no longer write in it.',
    )
  })

  it('a server fault, «still on its way» or a busy conversation is not a refusal', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item())
    for (const [status, type] of [
      [500, 'OperationalError'],
      [429, 'TooManyRequestsError'],
      [429, 'NativeSendRefused'],
    ]) {
      callBehavior = async () => {
        throw refused('x', status, type)
      }
      await ob.flushOutbox()
      expect(ob.outboxHeld.value).toBe(0)
      expect(ob.outbox.value).toHaveLength(1)
    }
  })

  it('does not send while offline', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item())
    online(false)
    await ob.flushOutbox()
    await ob.flushOutbox({ asked: true })
    expect(calls).toEqual([])
    expect(ob.outbox.value).toHaveLength(1)
  })

  it('discards the one message, and not one already on its way', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item('uno'))
    ob.enqueueOutbox(item('dos'))
    ob.enqueueOutbox(item('tres'))
    const [uno, dos] = ob.outbox.value
    ob.discardOutbox(dos._id)
    expect(ob.outbox.value.map((m) => m.message)).toEqual(['uno', 'tres'])
    let answer
    callBehavior = () => new Promise((resolve) => (answer = resolve))
    const sending = ob.flushOutbox()
    await vi.waitFor(() => expect(ob.outboxSending.value).toBe(uno._id))
    ob.discardOutbox(uno._id)
    expect(ob.outbox.value.map((m) => m.message)).toEqual(['uno', 'tres'])
    callBehavior = async () => 'WAMSG'
    answer('WAMSG')
    await sending
    expect(ob.outbox.value).toEqual([])
  })
})

describe('outbox: two tabs', () => {
  it.each([
    ['with Web Locks', true],
    ['without them (the server knows each id)', false],
  ])(
    'both wake at once and each message arrives once, %s',
    async (_, locks) => {
      if (locks)
        Object.defineProperty(navigator, 'locks', {
          value: webLocks(),
          configurable: true,
        })
      const a = await tab()
      a.enqueueOutbox(item('uno'))
      a.enqueueOutbox(item('dos'))
      const b = await tab()
      expect(b.outbox.value).toHaveLength(2)
      const arrived = new Map()
      callBehavior = async (_method, args) => {
        await new Promise((resolve) => setTimeout(resolve))
        arrived.set(args.request_id, args.message)
        return 'WAMSG'
      }
      await Promise.all([a.flushOutbox(), b.flushOutbox()])
      toldOtherTabs()
      expect([...arrived.values()]).toEqual(['uno', 'dos'])
      if (locks) expect(sentWords()).toEqual(['uno', 'dos'])
      expect(a.outbox.value).toEqual([])
      expect(b.outbox.value).toEqual([])
      expect(stored()).toEqual([])
    },
  )

  it('what one tab queues or discards, the other shows and never brings back', async () => {
    const a = await tab()
    const b = await tab()
    a.enqueueOutbox(item('de la A'))
    b.enqueueOutbox(item('de la B'))
    toldOtherTabs()
    expect(a.outbox.value.map((m) => m.message)).toEqual(['de la A', 'de la B'])
    expect(b.outbox.value.map((m) => m.message)).toEqual(['de la A', 'de la B'])
    // Discarded in B while A waits for an answer that never comes.
    let fail
    callBehavior = () => new Promise((_resolve, reject) => (fail = reject))
    const sending = a.flushOutbox()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    b.discardOutbox(b.outbox.value[0]._id)
    fail(noAnswer())
    await sending
    expect(stored().map((m) => m.message)).toEqual(['de la B'])
  })
})

describe('outbox: the session', () => {
  it('ended: the message waits for its person, and no try is counted', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 403 }))
    const ob = await tab()
    ob.enqueueOutbox(item())
    callBehavior = async () => {
      throw refused('Not permitted', 403, 'PermissionError')
    }
    for (let i = 0; i < 6; i++) await ob.flushOutbox()
    expect(stored()).toEqual([expect.objectContaining({ _attempts: 0 })])
    expect(ob.outboxHeld.value).toBe(0)
  })

  it('a page older than the session (CSRF) keeps it too', async () => {
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      status: 200,
      json: async () => ({ message: ME }),
    }))
    const ob = await tab()
    ob.enqueueOutbox(item())
    callBehavior = async () => {
      throw refused('Invalid Request', 400, 'CSRFTokenError')
    }
    await ob.flushOutbox()
    expect(stored()).toEqual([expect.objectContaining({ _attempts: 0 })])
  })

  it('never goes out under another person’s name', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item())
    signedIn('otra@x.com')
    await ob.flushOutbox({ asked: true })
    expect(calls).toEqual([])
    const theirs = await tab()
    expect(theirs.outbox.value).toEqual([])
    signedIn(ME)
    const mine = await tab()
    expect(mine.outbox.value).toHaveLength(1)
  })

  it('signing out takes this person’s messages and nobody else’s', async () => {
    signedIn('otra@x.com')
    const theirs = await tab()
    theirs.enqueueOutbox(item('de otra persona'))
    signedIn(ME)
    const ob = await tab()
    ob.enqueueOutbox(item('mío'))
    ob.forgetOutbox()
    expect(stored()).toEqual([])
    expect(stored('otra@x.com').map((m) => m.message)).toEqual([
      'de otra persona',
    ])
  })

  it('«Sign out» asks first only while something waits', async () => {
    const ob = await tab()
    const logout = vi.fn()
    await ob.signOut(logout)
    expect(logout).toHaveBeenCalledTimes(1)
    ob.enqueueOutbox(item())
    await ob.signOut(logout)
    expect(logout).toHaveBeenCalledTimes(1)
    expect(ob.outboxSheet).toMatchObject({
      open: true,
      wanted: true,
      leaving: true,
    })
  })
})

describe('signing out from a sheet', () => {
  it('waits until the closed sheet has stepped the browser back', async () => {
    const ob = await tab()
    const { closeSheet, openSheet } = await import(
      '@/components/ui/sheetHistory'
    )
    await openSheet('mas', () => {})
    expect(history.state.uiSheet).toBe('mas')
    let at
    closeSheet('mas')
    await ob.signOut(() => (at = history.state?.uiSheet || 'the page'))
    expect(at).toBe('the page')
  })
})

describe('the sheet of messages waiting', () => {
  let app
  let root
  let ob
  const all = (id) => [...document.querySelectorAll(`[data-testid="${id}"]`)]
  const one = (id) => all(id)[0]
  const tap = async (el, detail = 1) => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
    await nextTick()
  }

  async function mount(items, how) {
    ob = await tab()
    for (const each of items) ob.enqueueOutbox(each)
    const { default: OutboxDialog } = await import(
      '@/components/shell/OutboxDialog.vue'
    )
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
    })
    await router.push('/')
    ob.openOutbox(how)
    root = document.createElement('div')
    document.body.append(root)
    app = createApp(OutboxDialog)
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(root)
    await vi.waitFor(() => expect(one('outbox-queue')).toBeTruthy())
  }
  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
  })

  it('names the person, never the record’s key or the bare number', async () => {
    await mount([
      item('Ya está lista', { _name: 'Karla Mendoza' }),
      item('¿Sigue interesado?', { _name: '6691234567' }),
    ])
    const [karla, unknown] = all('outbox-message')
    expect(karla.textContent).toContain('Karla Mendoza')
    expect(karla.textContent).toContain('Ya está lista')
    expect(karla.querySelector('a').getAttribute('href')).toContain('/inbox?')
    expect(unknown.textContent).toContain('+52 669 123 4567')
    const words = document.body.textContent
    expect(words).not.toContain('CRM-DEAL')
    expect(words).not.toContain('5216691234567')
  })

  it('discards with two taps in place; a double tap on the bin is not two', async () => {
    await mount([item('uno', { _name: 'Ana' }), item('dos', { _name: 'Beto' })])
    const bin = one('outbox-discard')
    await tap(bin, 1)
    await tap(bin, 2)
    expect(ob.outbox.value).toHaveLength(2)
    expect(bin.textContent.trim()).toBe('Discard')
    await tap(bin, 1)
    expect(ob.outbox.value.map((m) => m.message)).toEqual(['dos'])
  })

  it('forgets the first tap when the person goes elsewhere', async () => {
    await mount([item('uno', { _name: 'Ana' }), item('dos', { _name: 'Beto' })])
    const bin = one('outbox-discard')
    await tap(bin)
    bin.dispatchEvent(new FocusEvent('blur'))
    await nextTick()
    await tap(bin)
    expect(ob.outbox.value).toHaveLength(2)
  })

  it('says why one did not go, and «Send now» tries it again and closes', async () => {
    await mount([item('uno', { _name: 'Ana' })])
    callBehavior = async () => {
      throw refused('Pasaron más de 24 horas.')
    }
    await tap(one('outbox-send'))
    await vi.waitFor(() =>
      expect(one('outbox-reason').textContent).toContain(
        'Pasaron más de 24 horas.',
      ),
    )
    // The reason is on the row: no second word about it in a toast.
    expect(toast.error).not.toHaveBeenCalled()
    callBehavior = async () => 'WAMSG'
    await tap(one('outbox-send'))
    await vi.waitFor(() => expect(ob.outboxSheet.open).toBe(false))
    expect(session.logout.submit).not.toHaveBeenCalled()
  })

  it('offline it says when they go, with nothing to press in vain', async () => {
    online(false)
    await mount([item()])
    expect(one('outbox-send').disabled).toBe(true)
    expect(document.body.textContent).toContain(
      'Offline: they go out when the connection returns.',
    )
  })

  it('signing out: sends them and goes on, or stays if one did not go', async () => {
    await mount([item('uno'), item('dos')], { leaving: true })
    callBehavior = async (_, args) => {
      if (args.message === 'dos') throw refused('No se pudo.')
      return 'WAMSG'
    }
    await tap(one('outbox-send'))
    await vi.waitFor(() => expect(ob.outboxHeld.value).toBe(1))
    expect(session.logout.submit).not.toHaveBeenCalled()
    callBehavior = async () => 'WAMSG'
    await vi.waitFor(() => expect(one('outbox-send').disabled).toBe(false))
    await tap(one('outbox-send'))
    await vi.waitFor(() =>
      expect(session.logout.submit).toHaveBeenCalledTimes(1),
    )
  })

  it('signing out without them takes two taps too', async () => {
    await mount([item()], { leaving: true })
    await tap(one('outbox-leave'))
    expect(session.logout.submit).not.toHaveBeenCalled()
    expect(one('outbox-leave').textContent).toContain(
      'Yes, delete and sign out',
    )
    await tap(one('outbox-leave'))
    await vi.waitFor(() =>
      expect(session.logout.submit).toHaveBeenCalledTimes(1),
    )
  })
})
