// Salas live state: rooms on or off here, the person's unread rooms, and the
// realtime event members get (crm_sala, on their own user channel). The doors
// (top bar, Más, a record's island) read `salas`; an open room listens with
// onSalaEvent. Off in the boot: nothing is asked and nothing listens.
import { reactive } from 'vue'
import { shellBoot } from '@/composables/muelleShell'
import { salasApi } from './api'

export const salas = reactive({
  loaded: false,
  enabled: false,
  doctypes: [],
  rooms: 0,
  messages: 0,
  open: 0,
  canChange: false,
})

const listeners = new Set()
let liveSocket = null
let timer = null
let pending = null

/** Rooms are on in this business (the boot says so before the first call). */
export function salasOn() {
  return Boolean(salas.loaded ? salas.enabled : shellBoot.value?.salas?.enabled)
}

/** Rooms are on for records of this doctype. */
export function salasFor(doctype) {
  if (!doctype || !salasOn()) return false
  const list = salas.loaded ? salas.doctypes : shellBoot.value?.salas?.doctypes
  return Array.isArray(list) && list.includes(doctype)
}

export function refreshSalas() {
  if (pending) return pending
  pending = salasApi('status')
    .then((data) => {
      salas.enabled = Boolean(data?.enabled)
      salas.doctypes = data?.doctypes || []
      salas.rooms = data?.unread?.rooms || 0
      salas.messages = data?.unread?.messages || 0
      salas.open = data?.unread?.open || 0
      salas.canChange = Boolean(data?.can_change)
      salas.loaded = true
    })
    .catch(() => {})
    .finally(() => {
      pending = null
    })
  return pending
}

function changed(data) {
  for (const fn of listeners) {
    try {
      fn(data || {})
    } catch {
      // one page's listener never stops the others
    }
  }
  clearTimeout(timer)
  timer = setTimeout(refreshSalas, 400)
}

/** Start once per socket; a later call with the same socket is a no-op. */
export function startSalasLive(socket) {
  if (!salasOn()) return
  if (socket && socket !== liveSocket) {
    liveSocket = socket
    socket.on('crm_sala', changed)
    if (typeof window !== 'undefined')
      window.addEventListener('socket:reconnected', () => changed({}))
  }
  if (!salas.loaded) refreshSalas()
}

/** Listen to room events while a page is open; returns the way to stop. */
export function onSalaEvent(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** «9+» past nine, like the bell. */
export function countLabel(n) {
  if (!n) return ''
  return n > 9 ? '9+' : String(n)
}
