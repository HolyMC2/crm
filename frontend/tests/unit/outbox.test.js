// Messages the server has not answered (composables/outbox.js) and their sheet
// (shell/OutboxDialog.vue): each goes out once, or stays where the person can see
// it — a server out of reach under a browser that says it is online, two tabs, a
// closed app, a lost answer, an ended session and a sign-out included.
// The module has boot-time listeners, so each «tab» is a fresh import of it.
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

// NOTE: `call` is deliberately NOT a vi.fn(). vitest 4's spy-results
// bookkeeping flags rejected promises returned through a spy as unhandled
// whenever any mock hook (mockReset/mockClear) exists in the file — a false
// positive. Plain function + manual log sidesteps it.
const calls = []
let callBehavior = async () => ({})
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Button', 'call', 'toast'])),
  call: (...a) => {
    calls.push(a)
    return callBehavior(...a)
  },
  toast,
}))
// The photos and notes kept beside their message: a browser's IndexedDB, shared by its tabs.
const files = vi.hoisted(() => new Map())
vi.mock('@/utils/keptFiles', () => ({
  keepFile: async (id, file) => (files.set(id, file), true),
  keptFile: async (id) => files.get(id) || null,
  dropFile: async (id) => files.delete(id),
  dropFilesBut: async () => {},
  keptUrl: (id) => (files.has(id) ? `blob:${id}` : ''),
}))
const upload = vi.hoisted(() => ({ send: null, asked: [] }))
vi.mock('@/utils/uploadReply', () => ({
  uploadReply: (...a) => {
    upload.asked.push(a)
    return upload.send(...a)
  },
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

/** Whether the server can be reached, whatever `navigator.onLine` says. */
let reachable = true
const pings = []
const answers = {
  '/api/method/ping': () => ({ status: 200 }),
}
function net(url, init) {
  if (url === '/api/method/ping') pings.push(url)
  if (!reachable) return Promise.reject(new TypeError('Failed to fetch'))
  return Promise.resolve(
    (
      answers[url] ||
      (() => ({ ok: true, status: 200, json: async () => ({ message: ME }) }))
    )(init),
  )
}

/** Muelle opened (again) in a tab of this browser. */
const tabs = []
async function tab() {
  vi.resetModules()
  const opened = await import('@/composables/outbox')
  tabs.push(opened)
  return opened
}
/** A tab that is gone runs no timers: this one sends nothing any more. */
const close = (opened) => (opened.outboxFlushing.value = true)

/** The browser tells the other tabs a stored message changed. */
const toldOtherTabs = () =>
  window.dispatchEvent(new StorageEvent('storage', { key: null }))

/** One holder at a time per lock name, as the browser keeps it across tabs. */
function webLocks() {
  const tails = new Map()
  return {
    query: async () => ({ held: [...tails.keys()].map((name) => ({ name })) }),
    /** Every tab that was open is closed. */
    drop: () => tails.clear(),
    async request(name, options, run = options) {
      const { ifAvailable } = options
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

// On a busy machine the first load of the module alone outlasts a test's time.
beforeAll(() => import('@/composables/outbox'), 60000)
beforeEach(() => {
  calls.length = 0
  pings.length = 0
  files.clear()
  upload.asked.length = 0
  upload.send = async () => '/files/foto.jpg'
  reachable = true
  vi.stubGlobal('fetch', net)
  callBehavior = async () => 'WAMSG'
  localStorage.clear()
  signedIn(ME)
  online(true)
  toast.success.mockClear()
  toast.error.mockClear()
  session.logout.submit.mockClear()
})
afterEach(() => {
  tabs.splice(0).forEach(close)
  vi.useRealTimers()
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

  it('five bad answers: it stops trying by itself and stays, until a person sends it', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item('terco'))
    callBehavior = async () => {
      throw refused('Internal Server Error', 500, undefined)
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

  it('a server never reached is not held against the message, however many tries', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item())
    for (const error of [
      noAnswer(),
      { status: 502 },
      { status: 503 },
      { status: 521 },
    ]) {
      callBehavior = async () => {
        throw error
      }
      for (let i = 0; i < 4; i++) await ob.flushOutbox()
    }
    expect(calls).toHaveLength(16)
    expect(stored()).toEqual([expect.objectContaining({ _attempts: 0 })])
    expect(ob.outboxHeld.value).toBe(0)
  })

  it('no signal: nothing is sent, asked or not', async () => {
    reachable = false
    online(false)
    const ob = await tab()
    ob.enqueueOutbox(item())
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

describe('outbox: by itself', () => {
  const pass = (ms) => vi.advanceTimersByTimeAsync(ms)

  it('the browser says it is online and the server is out of reach: it goes when the server answers, with no event and no tap', async () => {
    vi.useFakeTimers()
    const ob = await tab()
    reachable = false
    callBehavior = async () => {
      if (!reachable) throw noAnswer()
      return 'WAMSG'
    }
    const id = ob.keepReply(item('Ya está lista'))
    expect(await ob.sendKept(id)).toEqual({ waits: true })
    await pass(10 * 60000)
    expect(navigator.onLine).toBe(true)
    // it is the server that is asked again, not the message that is sent again
    expect(calls).toHaveLength(1)
    expect(pings.length).toBeGreaterThan(5)
    expect(ob.outboxWaiting.value.map((m) => m.message)).toEqual([
      'Ya está lista',
    ])
    reachable = true
    await pass(31000)
    expect(sentWords()).toEqual(['Ya está lista', 'Ya está lista'])
    expect(calls[1][1].request_id).toBe(calls[0][1].request_id)
    expect(ob.outbox.value).toEqual([])
  })

  it('the server answers and the message does not get through: tried again later each time, and nothing runs once it went', async () => {
    vi.useFakeTimers()
    const ob = await tab()
    const at = []
    const began = Date.now()
    callBehavior = async () => {
      at.push(Math.round((Date.now() - began) / 1000))
      throw { status: 502 }
    }
    ob.enqueueOutbox(item())
    await pass(240000)
    expect(at).toEqual([5, 25, 85, 205])
    callBehavior = async () => 'WAMSG'
    await pass(120000)
    expect(ob.outbox.value).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('one held for a person starts no timer', async () => {
    vi.useFakeTimers()
    const ob = await tab()
    ob.enqueueOutbox(item())
    callBehavior = async () => {
      throw refused('Pasaron más de 24 horas.')
    }
    await ob.flushOutbox()
    expect(ob.outboxHeld.value).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('outbox: from the tap', () => {
  it('an answered reply leaves nothing behind, and is never counted as waiting', async () => {
    const ob = await tab()
    const id = ob.keepReply(item())
    expect(ob.outboxWaiting.value).toEqual([])
    expect(stored()).toHaveLength(1)
    expect(await ob.sendKept(id)).toEqual({ ok: true, serverId: 'WAMSG' })
    expect(calls[0][1].request_id).toBe(id)
    expect(stored()).toEqual([])
  })

  it('a refusal stays a refusal: said to the person, and nothing sends it again', async () => {
    const ob = await tab()
    const id = ob.keepReply(item())
    callBehavior = async () => {
      throw refused('Pasaron más de 24 horas.')
    }
    await expect(ob.sendKept(id)).rejects.toMatchObject({ status: 417 })
    expect(stored()).toEqual([])
  })

  it('it arrived and only its answer was lost: the customer gets it once', async () => {
    // the server, as create_whatsapp_message: one row per request
    const rows = new Map()
    let losing = true
    callBehavior = async (_, { request_id, message }) => {
      if (!rows.has(request_id)) rows.set(request_id, message)
      if (losing) throw noAnswer()
      return `wa-request-${request_id}`
    }
    const ob = await tab()
    expect(await ob.sendKept(ob.keepReply(item('uno')))).toEqual({
      waits: true,
    })
    expect(await ob.sendKept(ob.keepReply(item('dos')))).toEqual({
      waits: true,
    })
    close(ob)
    losing = false
    const reopened = await tab()
    await reopened.flushOutbox()
    expect([...rows.values()]).toEqual(['uno', 'dos'])
    // asked for more than once, always as the same message
    expect(calls.length).toBeGreaterThan(2)
    expect(new Set(calls.map(([, args]) => args.request_id)).size).toBe(2)
    expect(reopened.outbox.value).toEqual([])
  })

  it('what is sent after one that waits goes behind it, also with the signal back', async () => {
    const ob = await tab()
    callBehavior = async () => {
      throw noAnswer()
    }
    await ob.sendKept(ob.keepReply(item('uno')))
    callBehavior = async () => 'WAMSG'
    const second = ob.keepReply(item('dos'))
    const elsewhere = ob.keepReply(
      item('otra', { reference_name: 'CRM-DEAL-2' }),
    )
    expect(await ob.sendKept(elsewhere)).toMatchObject({ ok: true })
    expect(await ob.sendKept(second)).toEqual({ waits: true })
    await vi.waitFor(() => expect(ob.outbox.value).toEqual([]))
    expect(sentWords()).toEqual(['uno', 'otra', 'uno', 'dos'])
  })

  it('a request the network holds joins the queue after 20 s; its late answer takes it off, with no second send', async () => {
    vi.useFakeTimers()
    const ob = await tab()
    const told = vi.fn()
    ob.onOutboxSent(told)
    let answer
    callBehavior = () => new Promise((resolve) => (answer = resolve))
    const sending = ob.sendKept(ob.keepReply(item()))
    await vi.advanceTimersByTimeAsync(20000)
    expect(await sending).toEqual({ waits: true })
    expect(ob.outboxWaiting.value).toHaveLength(1)
    answer('WAMSG')
    await vi.advanceTimersByTimeAsync(0)
    expect(ob.outbox.value).toEqual([])
    expect(told).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'hola' }),
      'WAMSG',
    )
    await vi.advanceTimersByTimeAsync(300000)
    expect(calls).toHaveLength(1)
  })

  it('one written before its conversation loaded: a lost lookup waits, and a repeat keeps the number it got', async () => {
    const ob = await tab()
    let numbers = async () => {
      throw noAnswer()
    }
    callBehavior = async (method) => {
      if (method.endsWith('get_deal_whatsapp_contacts')) return numbers()
      throw noAnswer()
    }
    const id = ob.keepReply(item('hola', { to: '' }))
    expect(await ob.sendKept(id)).toEqual({ waits: true })
    expect(stored()).toMatchObject([{ to: '', _attempts: 0 }])
    numbers = async () => [{ phone: '521999' }]
    await ob.flushOutbox()
    // the number changes meanwhile: the repeat must still be the same message
    numbers = async () => [{ phone: '521000' }]
    await ob.flushOutbox()
    const sent = calls.filter(([method]) =>
      method.endsWith('create_whatsapp_message'),
    )
    expect(sent.map(([, a]) => [a.to, a.request_id])).toEqual([
      ['521999', id],
      ['521999', id],
    ])
  })

  it('«Sign out» also asks about one still on its way', async () => {
    const ob = await tab()
    ob.keepReply(item())
    const logout = vi.fn()
    await ob.signOut(logout)
    expect(logout).not.toHaveBeenCalled()
    expect(ob.outboxSheet.open).toBe(true)
  })

  it('«Retry» on one that was held sends that one, not the other held ones', async () => {
    const ob = await tab()
    ob.enqueueOutbox(item('uno'))
    ob.enqueueOutbox(item('dos'))
    callBehavior = async () => {
      throw refused('No se pudo.')
    }
    await ob.flushOutbox()
    calls.length = 0
    callBehavior = async () => 'WAMSG'
    await ob.retryOutbox(ob.outbox.value[1]._id)
    expect(sentWords()).toEqual(['dos'])
    expect(ob.outbox.value.map((m) => m.message)).toEqual(['uno'])
  })
})

describe('outbox: a tab closed while it sent', () => {
  const locks = () =>
    Object.defineProperty(navigator, 'locks', {
      value: webLocks(),
      configurable: true,
    })

  it('an open tab’s message is left to it; a closed one’s goes out from here, with its id', async () => {
    locks()
    const a = await tab()
    callBehavior = () => new Promise(() => {})
    const id = a.keepReply(item('a medias'))
    a.sendKept(id)
    const b = await tab()
    callBehavior = async () => 'WAMSG'
    await b.flushOutbox({ asked: true })
    expect(calls).toHaveLength(1)
    expect(b.outboxWaiting.value).toEqual([])
    // The browser frees a closed tab's locks.
    navigator.locks.drop()
    await b.flushOutbox()
    expect(calls).toHaveLength(2)
    expect(calls[1][1].request_id).toBe(id)
    expect(b.outbox.value).toEqual([])
  })
})

describe('outbox: photos, voice notes and what is said to Muelle', () => {
  const photo = () => new File(['x'], 'foto.jpg', { type: 'image/jpeg' })
  const withPhoto = (over) =>
    item('Así quedó', {
      content_type: 'image',
      _file: { name: 'foto.jpg', type: 'image/jpeg' },
      ...over,
    })

  it('a photo waits with its words, goes up once and arrives once', async () => {
    const ob = await tab()
    const id = ob.keepReply(withPhoto())
    await ob.keepReplyFile(id, photo())
    upload.send = async () => {
      throw noAnswer()
    }
    expect(await ob.sendKept(id)).toEqual({ waits: true })
    expect(calls).toEqual([])
    close(ob)
    // the app is opened again; the photo goes up and the send's answer is lost
    const reopened = await tab()
    upload.send = async () => '/files/foto.jpg'
    callBehavior = async () => {
      throw noAnswer()
    }
    await reopened.flushOutbox()
    callBehavior = async () => 'WAMSG'
    await reopened.flushOutbox()
    expect(upload.asked).toHaveLength(2)
    expect(
      calls.map(([, a]) => [a.attach, a.content_type, a.message, a.request_id]),
    ).toEqual([
      ['/files/foto.jpg', 'image', 'Así quedó', id],
      ['/files/foto.jpg', 'image', 'Así quedó', id],
    ])
    expect(files.size).toBe(0)
  })

  it('a photo the server does not take is held with why, and a lost file says so', async () => {
    const ob = await tab()
    ob.enqueueOutbox(withPhoto())
    ob.enqueueOutbox(withPhoto({ message: 'otra' }))
    files.set(ob.outbox.value[0]._id, photo())
    upload.send = async () => {
      throw { status: 413 }
    }
    await ob.flushOutbox()
    expect(stored().map((m) => [m._held, m._reason])).toEqual([
      [true, 'No se pudo subir el archivo'],
      [true, 'The file is no longer on this device. Send it again.'],
    ])
  })

  it('discarding a photo takes it off the device', async () => {
    const ob = await tab()
    ob.enqueueOutbox(withPhoto())
    const [{ _id }] = ob.outbox.value
    files.set(_id, photo())
    ob.discardOutbox(_id)
    expect(files.size).toBe(0)
  })

  it('a voice note for Muelle carries its id and its screen; one it could not hear is held with why', async () => {
    const said = []
    let heard = { ok: true, text: 'cuánto vendí hoy' }
    answers['/api/method/doco.docoutils.assistant.voice_api.say'] = ({
      body,
    }) => {
      said.push([
        body.get('client_id'),
        body.get('context'),
        body.get('audio').size,
      ])
      return { ok: true, status: 200, json: async () => ({ message: heard }) }
    }
    const ob = await tab()
    const told = vi.fn()
    ob.onOutboxSent(told)
    const say = async () => {
      const id = ob.keepReply({
        _for: 'muelle',
        message: '',
        context: '{"route":"/crm/hoy"}',
        content_type: 'audio',
        _file: { name: 'nota.webm', type: 'audio/webm' },
        ms: 2000,
      })
      await ob.keepReplyFile(id, new Blob(['abc'], { type: 'audio/webm' }))
      return id
    }
    reachable = false
    const id = await say()
    expect(await ob.sendKept(id)).toEqual({ waits: true })
    await new Promise((resolve) => setTimeout(resolve)) // the ping that failed
    reachable = true
    await ob.flushOutbox()
    expect(said).toEqual([[id, '{"route":"/crm/hoy"}', 3]])
    expect(told).toHaveBeenCalledWith(
      expect.objectContaining({ ms: 2000 }),
      heard,
    )
    heard = { ok: false, message: 'No escuché nada claro.' }
    ob.waitKept(await say())
    await ob.flushOutbox()
    expect(stored()).toEqual([
      expect.objectContaining({
        _held: true,
        _reason: 'No escuché nada claro.',
      }),
    ])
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
  afterEach(() => delete answers['/api/method/frappe.auth.get_logged_user'])
  it('ended: the message waits for its person, and no try is counted', async () => {
    answers['/api/method/frappe.auth.get_logged_user'] = () => ({
      ok: false,
      status: 403,
    })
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

  it('shows a photo and a voice note as what they are', async () => {
    await mount([
      item('Así quedó', { content_type: 'image', _file: { name: 'foto.jpg' } }),
      {
        _for: 'muelle',
        message: '',
        content_type: 'audio',
        _file: { name: 'nota.webm' },
      },
    ])
    const [photo, note] = all('outbox-message')
    expect(photo.querySelector('img')).toBeTruthy()
    expect(photo.textContent).toContain('Así quedó')
    expect(note.textContent).toContain('Voice note')
    expect(note.textContent).toContain('Muelle')
  })

  it('with no signal it says when they go, with nothing to press in vain', async () => {
    online(false)
    reachable = false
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
