import { io } from 'socket.io-client'
import { getCachedListResource, getCachedResource } from 'frappe-ui'
import { watchRecordChanges } from './utils/recordPrefetch'

export function initSocket() {
  let socketio_port = window.socketio_port || 9000
  let host = window.location.hostname
  let siteName = window.site_name
  let port = window.location.port ? `:${socketio_port}` : ''
  let url = `${window.location.protocol}//${host}${port}/${siteName}`

  // No reconnectionAttempts cap: the old `5` meant a laptop-sleep / long network
  // blip permanently killed realtime for the tab (socket.io stops retrying after
  // the cap) — every message after that needed an F5. Retry forever (default),
  // with capped backoff so a down server isn't hammered.
  // WebSocket first: the default polling-first handshake costs the boot three
  // to six XHRs and a long-poll that holds one of the page's HTTP/1.1
  // connections while the route's chunks queue behind it. A network that blocks
  // WebSockets still connects: tryAllTransports falls back to polling.
  // Not connected yet: the handshake authenticates against the backend, a
  // request the first screen's own would queue behind on a phone. main.js
  // connects once the first route has its data; listeners bound before that
  // (pages register on setup) fire from the first event.
  let socket = io(url, {
    withCredentials: true,
    reconnectionDelayMax: 30000,
    transports: ['websocket', 'polling'],
    tryAllTransports: true,
    autoConnect: false,
  })
  // Any gap in connectivity is a window where events were silently lost. Announce
  // recovery so data owners (inbox, threads) can refetch and catch up — socket.io's
  // `recovered` flag marks server-side session recovery with no missed packets.
  socket.on('disconnect', () => {
    socket._hadDrop = true
  })
  socket.io.on('reconnect', () => {
    if (socket._hadDrop && !socket.recovered) {
      window.dispatchEvent(new CustomEvent('socket:reconnected'))
    }
    socket._hadDrop = false
  })
  // A reconnect the worker asked for (the shell's LiveSign) opens a new
  // connection instead of socket.io's next attempt, so no `reconnect` fires.
  socket.on('connect', () => {
    if (socket._hadDrop && !socket.recovered) {
      window.dispatchEvent(new CustomEvent('socket:reconnected'))
    }
    socket._hadDrop = false
  })
  socket.on('refetch_resource', (data) => {
    if (data.cache_key) {
      let resource =
        getCachedResource(data.cache_key) ||
        getCachedListResource(data.cache_key)
      if (resource) {
        resource.reload()
      }
    }
  })
  // A change it hears drops that record's saved copy (utils/recordCache.js).
  watchRecordChanges(socket)
  return socket
}
