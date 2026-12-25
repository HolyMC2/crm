// «Al día»: where a card opens and how its person is reached.
import { actionLabel, openTarget } from '@/composables/useAvisos'
import { pendienteRoute } from '@/composables/usePendientes'
import { recordLink } from '@/composables/useAgenda'
import { di } from '@/utils/alDia'
import { shellBoot } from '@/composables/muelleShell'
import { withReturn } from '@/vendor/muelle-shell/contracts'

const BACK = { to: '/crm/decidir', label: 'Al día' }
const asDoor = (url) => {
  if (!url) return null
  let path = url
  try {
    path = withReturn(url, BACK)
  } catch {
    // an address outside the site's own apps opens as it is
  }
  return path.startsWith('/crm/') ? { to: path.slice(4) } : { href: path }
}

/** → { to } a page of the shell, { href } another app's, or null. */
export function doorOf(card, router) {
  if (!card) return null
  if (card.tipo === 'pendiente')
    return {
      to: pendienteRoute(card.row, {
        return_to: BACK.to,
        return_label: BACK.label,
      }),
    }
  if (card.tipo === 'aviso') {
    const where = openTarget(card.row, router, BACK.to, BACK.label)
    if (where.kind === 'route') return { to: where.to }
    return where.href ? { href: where.href } : null
  }
  if (card.tipo === 'agenda')
    return {
      to: {
        path: '/agenda',
        query: { view: 'day', event: `${card.row.source}:${card.row.id}` },
      },
    }
  if (card.tipo === 'hizo')
    return { to: { path: '/negocio/autonomia', query: { ver: 'hecho' } } }
  if (card.view.url) return asDoor(card.view.url)
  if (!card.record) return null
  const link = recordLink(card.record.doctype, card.record.name)
  return link.to ? link : asDoor(link.href)
}

const CHATS = { 'CRM Lead': '/leads/', 'CRM Deal': '/deals/' }
/** Llamar, WhatsApp, Contestar: what the card's foot offers when there is a person, and an aviso's own way to settle it. */
export function reachOf(card, detail = {}, { router, call = null } = {}) {
  const ways = []
  const phone = String(detail.phone || '').replace(/[^+\d]/g, '')
  const chat =
    card.record && CHATS[card.record.doctype]
      ? {
          path: `${CHATS[card.record.doctype]}${encodeURIComponent(card.record.name)}`,
          hash: '#whatsapp',
        }
      : null
  if (card.thread && chat)
    ways.push({
      key: 'chat',
      label: di('Answer'),
      icon: 'lucide-message-circle',
      to: doorOf(card, router)?.to || chat,
    })
  if (phone)
    ways.push({
      key: 'call',
      label: di('Call'),
      icon: 'lucide-phone',
      href: `tel:${phone}`,
      // the shop's own line dials it where there is one
      run: call
        ? () => call(phone, detail.person || '', shellBoot.value)
        : null,
    })
  if (phone && !card.thread)
    ways.push({
      key: 'whatsapp',
      label: 'WhatsApp',
      icon: 'lucide-message-circle',
      ...(chat
        ? { to: chat }
        : { href: `https://wa.me/${phone.replace(/^\+/, '')}`, blank: true }),
    })
  if (!ways.length && card.tipo === 'aviso' && card.row.category === 'alerts') {
    const door = doorOf(card, router)
    if (door)
      ways.push({
        key: 'open',
        label: actionLabel(card.row) || di('Open it'),
        icon: 'lucide-arrow-up-right',
        ...door,
      })
  }
  return ways
}
