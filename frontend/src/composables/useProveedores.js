import { onBeforeUnmount, onMounted } from 'vue'
import { comprasApi } from '@/composables/useCompras'
import { globalStore } from '@/stores/global'
import { formatDate } from '@/utils/display'

// Compras › Proveedores: each supplier's conversation and the tasks that ask
// several of them for prices (doco.proveedores.api). The server cuts every
// answer to what the person may see; the page only draws what it receives.
const SERVICE = 'doco.proveedores.api'

export function proveedoresApi(method, args = {}) {
  return comprasApi(`${SERVICE}.${method}`, args)
}

/** Reload when the server says something of a supplier changed. The event has no words: only which conversation and which task. */
export function useProveedoresLive(match, reload) {
  let timer = 0
  const heard = (event) => {
    if (!match(event || {})) return
    window.clearTimeout(timer)
    timer = window.setTimeout(reload, 400)
  }
  onMounted(() => globalStore().$socket?.on('proveedores', heard))
  onBeforeUnmount(() => {
    window.clearTimeout(timer)
    globalStore().$socket?.off('proveedores', heard)
  })
}

export const hiloRoute = (name) => ({
  name: 'ComprasProveedor',
  params: { name },
})
export const encargoRoute = (name) => ({
  name: 'CompraEncargo',
  params: { name },
})

const FILE_KINDS = {
  lista: () => __('Price list', null, 'Proveedores'),
  cotizacion: () => __('Quote', null, 'Proveedores'),
  respuesta_pedido: () => __('Answer to your order'),
  factura: () => __('Bill', null, 'Proveedores'),
  banco: () => __('Account to pay'),
  guia: () => __('Tracking number', null, 'Proveedores'),
  repetido: () => __('You already had it'),
}
export const fileKind = (key) => FILE_KINDS[key]?.() || ''

const STEPS = {
  pedir_lista: () => __('Ask for the list'),
  pedir_precio: () => __('Ask for the price'),
  dar_seguimiento: () => __('Follow up', null, 'Proveedores'),
  negociar: () => __('Ask for a better price'),
  contestar: () => __('Answer', null, 'Proveedores'),
}
export const stepLabel = (key) => STEPS[key]?.() || ''

const STATES = {
  'Por escribir': () => __('Not written to yet', null, 'Proveedores'),
  Esperando: () => __('Waiting', null, 'Proveedores'),
  Contestó: () => __('Answered', null, 'Proveedores'),
  Completo: () => __('Complete', null, 'Proveedores'),
  Fuera: () => __('Left out', null, 'Proveedores'),
}
const INKS = { Esperando: 'text-ink-amber-7', Completo: 'text-ink-green-7' }
/** Where a supplier is in a task, as words with their ink: a chip would leave its name no room on a small phone. */
export function inviteState(key) {
  return {
    label: (STATES[key] || STATES['Por escribir'])(),
    ink: INKS[key] || 'text-ink-gray-8',
  }
}

/** Runs of promotions and automatic texts read as one quiet line, so what matters is in sight. */
export function threadRows(messages) {
  const rows = []
  for (const m of messages) {
    const quiet =
      m.sentido === 'Entrante' &&
      !m.cosa &&
      ['promocion', 'automatico'].includes(m.clase)
    const last = rows.at(-1)
    if (quiet && last?.quiet) last.items.push(m)
    else rows.push({ quiet, key: m.name, items: [m], m })
  }
  return rows
}

/** «17 oct»: the sentence around it already says «el». */
export const day = (value) =>
  value ? formatDate(value, { relative: false }) : ''
