// public/push-sw.js: a deck card's notice shows its buttons; a button posts its
// token with no session and says «Hecho», or opens the card when the door refuses.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const SOURCE = readFileSync(
  resolve(__dirname, '../../public/push-sw.js'),
  'utf8',
)

function worker(fetchImpl) {
  const handlers = {}
  const scope = {
    addEventListener: (type, fn) => (handlers[type] = fn),
    registration: { showNotification: vi.fn(() => Promise.resolve()) },
    clients: {
      matchAll: vi.fn(() => Promise.resolve([])),
      openWindow: vi.fn(() => Promise.resolve()),
    },
  }
  const fetch = vi.fn(fetchImpl)
  new Function('self', 'fetch', SOURCE)(scope, fetch)
  return { handlers, scope, fetch }
}

async function fire(handler, event) {
  let work
  handler({ ...event, waitUntil: (p) => (work = p) })
  await work
}

const notice = {
  title: 'Te piden una aprobación',
  body: 'De Ana',
  tag: 'entrega:GASTO-1',
  url: '/crm/decidir?tarjeta=gastos%3AExpense%3AGASTO-1',
  acciones: [
    { accion: 'aprobar', titulo: 'Aprobar', t: 'tok-a' },
    { accion: 'rechazar', titulo: 'Rechazar', t: 'tok-r' },
    { accion: 'otra', titulo: 'Otra', t: 'tok-o' },
  ],
}

describe('push-sw: a deck card from the lock screen', () => {
  let sw
  beforeEach(() => {
    sw = worker(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            message: { ok: true, recibo: 'Aprobado', url: '/x' },
          }),
      }),
    )
  })

  it('shows two buttons at most and keeps their tokens out of sight', async () => {
    await fire(sw.handlers.push, { data: { json: () => notice } })
    const [title, options] =
      sw.scope.registration.showNotification.mock.calls[0]
    expect(title).toBe('Te piden una aprobación')
    expect(options.actions).toEqual([
      { action: 'aprobar', title: 'Aprobar' },
      { action: 'rechazar', title: 'Rechazar' },
    ])
    expect(options.data).toEqual({
      url: notice.url,
      tokens: { aprobar: 'tok-a', rechazar: 'tok-r' },
    })
  })

  it('a button posts only its token, with no session, and says «Hecho»', async () => {
    const close = vi.fn()
    await fire(sw.handlers.notificationclick, {
      action: 'aprobar',
      notification: {
        close,
        tag: notice.tag,
        data: { url: notice.url, tokens: { aprobar: 'tok-a' } },
      },
    })
    expect(close).toHaveBeenCalled()
    const [url, init] = sw.fetch.mock.calls[0]
    expect(url).toBe('/api/method/doco.pendientes.aviso.desde_aviso')
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit' })
    expect(JSON.parse(init.body)).toEqual({ t: 'tok-a' })
    const [title, options] =
      sw.scope.registration.showNotification.mock.calls[0]
    expect(title).toBe('Hecho')
    expect(options).toMatchObject({ body: 'Aprobado', tag: notice.tag })
    expect(sw.scope.clients.openWindow).not.toHaveBeenCalled()
  })

  it('a refused button opens the card the door names; a plain tap opens it too', async () => {
    sw = worker(() =>
      Promise.resolve({
        ok: false,
        json: () =>
          Promise.resolve({
            message: {
              ok: false,
              motivo: 'Esa tarjeta cambió',
              url: '/crm/decidir?tarjeta=nueva',
            },
          }),
      }),
    )
    const data = { url: notice.url, tokens: { aprobar: 'tok-a' } }
    await fire(sw.handlers.notificationclick, {
      action: 'aprobar',
      notification: { close() {}, data },
    })
    expect(sw.scope.clients.openWindow).toHaveBeenCalledWith(
      '/crm/decidir?tarjeta=nueva',
    )
    await fire(sw.handlers.notificationclick, {
      action: '',
      notification: { close() {}, data },
    })
    expect(sw.fetch).toHaveBeenCalledTimes(1)
    expect(sw.scope.clients.openWindow).toHaveBeenLastCalledWith(notice.url)
  })
})
