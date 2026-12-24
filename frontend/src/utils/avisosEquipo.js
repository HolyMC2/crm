// «Avisos del equipo» and «Cómo me avisan» (doco entrega): the words for the
// router's channels, choices and states, kept apart from the pages so they are
// tested without a browser.
import { lapse } from '@/utils/avisoTelefono'

export const CHANNELS = ['WhatsApp', 'Telegram', 'Email', 'None']

export function channelLabel(channel) {
  return (
    {
      WhatsApp: 'WhatsApp',
      Telegram: 'Telegram',
      Email: __('Email', null, 'Avisos del equipo'),
      None: __('Only in Muelle', null, 'Avisos del equipo'),
      Push: __('Phone notification', null, 'Avisos del equipo'),
      'In-app': __('On screen', null, 'Avisos del equipo'),
    }[channel] ||
    channel ||
    ''
  )
}

// Where a person's channel comes from (entrega.reglas.channel_for).
export function originLabel(origin) {
  return (
    {
      sala: __('set for the room', null, 'Avisos del equipo'),
      propio: __('your own choice', null, 'Avisos del equipo'),
      persona: __('set by the owner', null, 'Avisos del equipo'),
      puesto: __('their puesto’s', null, 'Avisos del equipo'),
      negocio: __('the business’s', null, 'Avisos del equipo'),
    }[origin] || ''
  )
}

export function waitLabel(minutes) {
  const n = Number(minutes) || 0
  return n >= 60 && n % 60 === 0
    ? __('{0} h', [n / 60], 'Avisos del equipo')
    : __('{0} min', [n], 'Avisos del equipo')
}

export function quietLabel(value) {
  if (!value || value === 'sin')
    return __('No quiet hours', null, 'Avisos del equipo')
  const [from, to] = String(value).split('-')
  const clock = (hhmm) => String(hhmm || '').replace(/^0(\d)/, '$1')
  return __('{0} to {1}', [clock(from), clock(to)], 'Avisos del equipo')
}

export function digestLabel(value) {
  return (
    {
      Hourly: __('Every hour', null, 'Avisos del equipo'),
      'Every 3 hours': __('Every 3 hours', null, 'Avisos del equipo'),
      Daily: __('Once a day', null, 'Avisos del equipo'),
      Never: __('Never', null, 'Avisos del equipo'),
    }[value] ||
    value ||
    ''
  )
}

// The chips of one channel choice: `base` is the option that leaves it to the
// level above («Like their puesto (WhatsApp)»), value ''. A channel the person
// has not linked says so; the person cannot pick it until they link it, the
// owner can (`pickUnlinked`: it waits for the link and falls back meanwhile).
export function channelOptions({
  base = null,
  linked = null,
  has = null,
  pickUnlinked = false,
} = {}) {
  const out = []
  if (base) out.push({ value: '', label: base })
  for (const channel of CHANNELS) {
    // the business does not have it on its site
    if (has?.[channel] === false) continue
    const missing = linked && channel !== 'None' && linked[channel] === false
    out.push({
      value: channel,
      label: missing
        ? __('{0} (not linked)', [channelLabel(channel)], 'Avisos del equipo')
        : channelLabel(channel),
      disabled: Boolean(missing) && !pickUnlinked,
    })
  }
  return out
}

// One person's line on the owner's page: their channel and where it comes from.
export function personLine(person) {
  if (!person) return ''
  const channel = channelLabel(person.efectivo)
  const origin = originLabel(person.origen)
  return origin
    ? __('{0}, {1}', [channel, origin], 'Avisos del equipo')
    : channel
}

// When the business's default channel is off, where a waiting notice goes
// instead: '' (the default is on, or it is «Only in Muelle»), the first other
// channel that is on, or 'None' (no channel is on: it stays in Muelle).
export function fallbackChannel(page) {
  const chosen = page?.canal_por_defecto
  if (!page || !chosen || chosen === 'None' || page.canales?.[chosen]) return ''
  return (
    ['WhatsApp', 'Telegram', 'Email'].find(
      (channel) => channel !== chosen && page.canales?.[channel],
    ) || 'None'
  )
}

// The state of one recent notice, in words.
export function stateLabel(row) {
  // the phone's own receipt, or its silence when it was already sending them
  if (row?.estado === 'On the phone' && Number.isFinite(row.mostrado_ms))
    return __(
      'On your phone in {0}',
      [lapse(row.mostrado_ms)],
      'Avisos del equipo',
    )
  if (row?.estado === 'On the phone' && row.sin_mostrar)
    return __('Your phone has not shown it', null, 'Avisos del equipo')
  const by = row?.canal ? ` · ${row.canal}` : ''
  return (
    ({
      Waiting: __('Waiting', null, 'Avisos del equipo'),
      'On screen': __('Seen on screen', null, 'Avisos del equipo'),
      'On the phone': __('Sent to your phone', null, 'Avisos del equipo'),
      Escalated: __('Sent to your channel', null, 'Avisos del equipo'),
      'In summary': __('In the summary', null, 'Avisos del equipo'),
      Summarized: __('Sent in the summary', null, 'Avisos del equipo'),
      Read: __('Read', null, 'Avisos del equipo'),
      Skipped: __('Not sent', null, 'Avisos del equipo'),
      Failed: __('Failed', null, 'Avisos del equipo'),
    }[row?.estado] ||
      row?.estado ||
      '') + by
  )
}

// «Mensajes de clientes sin ver» (doco entrega.clientes): one line an hour at
// most about what no phone showed, by the channel each person has.
export function hoursLabel(value) {
  return value
    ? quietLabel(value)
    : __('Outside quiet hours', null, 'Avisos del equipo')
}

// The owner's page: by which channel it leaves this business, and what is
// missing when it cannot.
export function customersWay(page) {
  const on = page?.canales || {}
  const whatsapp = on.WhatsApp && page?.clientes?.numero
  if (whatsapp)
    return {
      line: __(
        'By WhatsApp from the business’s number. Meta bills each one to the business, and it counts in the monthly cap.',
        null,
        'Avisos del equipo',
      ),
      whatsapp: true,
    }
  const other = ['Telegram', 'Email'].find((channel) => on[channel])
  const why = on.WhatsApp
    ? __(
        'This business has no WhatsApp number connected.',
        null,
        'Avisos del equipo',
      )
    : __('WhatsApp is off.', null, 'Avisos del equipo')
  return {
    line: `${why} ${
      other
        ? __('It goes by {0}.', [channelLabel(other)], 'Avisos del equipo')
        : __(
            'It has no way out: turn on WhatsApp or Email above.',
            null,
            'Avisos del equipo',
          )
    }`,
    whatsapp: false,
  }
}

// One person's line in the owner's sheet: by where it reaches them, or why not.
export function customersLine(person, page) {
  const taken = page?.clientes?.personas?.[person?.user]
  if (taken)
    return __(
      'Unseen customers’ messages: by {0}',
      [channelLabel(taken)],
      'Avisos del equipo',
    )
  return taken === ''
    ? __(
        'Turned off the notice of unseen customers’ messages.',
        null,
        'Avisos del equipo',
      )
    : __(
        'The notice of unseen customers’ messages has no way to reach them yet.',
        null,
        'Avisos del equipo',
      )
}

// «Cómo me avisan»: what will happen with a message this phone shows late.
export function customersSentence(page) {
  const mine = page?.clientes
  if (!mine?.encendido) return ''
  if (!mine.activo)
    return __(
      'If your phone shows a customer’s message late, you find out when you open Muelle.',
      null,
      'Avisos del equipo',
    )
  if (!mine.canal)
    return __(
      'Link your WhatsApp and you will hear there of what your phone does not show you.',
      null,
      'Avisos del equipo',
    )
  return __(
    'If your phone has not shown you a customer’s message in {0}, you get how many there are and the link by {1}. One an hour at most, {2}.',
    [
      waitLabel(mine.espera_minutos),
      channelLabel(mine.canal),
      customersHours(page),
    ],
    'Avisos del equipo',
  )
}

function customersHours(page) {
  const { turno, horas } = page.clientes
  if (turno) return __('only during your shift', null, 'Avisos del equipo')
  if (horas) return __('from {0}', [quietLabel(horas)], 'Avisos del equipo')
  return page.silencio && page.silencio !== 'sin'
    ? __('never from {0}', [quietLabel(page.silencio)], 'Avisos del equipo')
    : __('at any hour', null, 'Avisos del equipo')
}

// What to offer a person whose phone held a notice: {kind, label, line}. `on`
// turns their notice on, `whatsapp` links their number; `line` alone says it is
// already so, or who can turn it on.
export function customersOffer(page) {
  const mine = page?.clientes
  if (!mine) return null
  if (!mine.encendido)
    return {
      line: __(
        'Whoever runs the business can turn on a WhatsApp for the customers’ messages you have not seen: Team notices.',
        null,
        'Avisos del equipo',
      ),
    }
  if (!mine.canal)
    return page.canales?.WhatsApp && page.whatsapp?.numero
      ? {
          kind: 'whatsapp',
          label: __('Tell me by WhatsApp', null, 'Avisos del equipo'),
        }
      : null
  const channel = channelLabel(mine.canal)
  return mine.activo
    ? {
        line: __(
          'The customers’ messages it does not show you reach you by {0}.',
          [channel],
          'Avisos del equipo',
        ),
      }
    : {
        kind: 'on',
        label: __('Tell me by {0}', [channel], 'Avisos del equipo'),
      }
}

// iPhone and iPad (iPadOS reports a Mac with touch): web push only once Muelle
// is on the home screen.
export function isAppleMobile(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || '')
  return (
    /iPhone|iPad|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && nav?.maxTouchPoints > 1)
  )
}

export function isStandalone(win = globalThis.window) {
  try {
    return Boolean(
      win?.matchMedia?.('(display-mode: standalone)')?.matches ||
        win?.navigator?.standalone,
    )
  } catch {
    return false
  }
}

// WhatsApp for the team (doco entrega.whatsapp): the template Muelle supplies,
// the monthly cap and which notices may open a closed conversation.
export const TEMPLATE_EVENTS = ['Mention', 'Task', 'Approval', 'Brief']
const EVENT_FIELDS = {
  Mention: 'wa_plantilla_mencion',
  Task: 'wa_plantilla_pendiente',
  Approval: 'wa_plantilla_aprobacion',
  Brief: 'wa_plantilla_resumen',
}

export function templateLabel(state) {
  return (
    {
      approved: __('Approved', null, 'Avisos del equipo'),
      pending: __('In Meta review', null, 'Avisos del equipo'),
      rejected: __('Rejected by Meta', null, 'Avisos del equipo'),
      missing: __('Not requested yet', null, 'Avisos del equipo'),
      no_whatsapp: __('No WhatsApp number', null, 'Avisos del equipo'),
    }[state?.estado] || ''
  )
}

export function templateTone(state) {
  return (
    { approved: 'success', pending: 'info', rejected: 'danger' }[
      state?.estado
    ] || 'neutral'
  )
}

// What the owner reads when the template cannot go yet ('' when it can or it
// is only waiting for Meta).
export function templateTrouble(state) {
  if (state?.estado === 'rejected')
    return __(
      'Meta rejected it: until it is approved, a closed conversation gets nothing.',
      null,
      'Avisos del equipo',
    )
  if (state?.estado === 'no_whatsapp')
    return __(
      'This business has no WhatsApp number connected.',
      null,
      'Avisos del equipo',
    )
  if (state?.problema)
    return __(
      'Meta did not receive the request; it is tried again tomorrow.',
      null,
      'Avisos del equipo',
    )
  return ''
}

export function templateEventOptions() {
  return TEMPLATE_EVENTS.map((evento) => ({
    value: evento,
    label: {
      Mention: __('A mention', null, 'Avisos del equipo'),
      Task: __('A task', null, 'Avisos del equipo'),
      Approval: __('An approval', null, 'Avisos del equipo'),
      Brief: __('The daily brief', null, 'Avisos del equipo'),
    }[evento],
  }))
}

// The picked events as the settings' switches.
export function eventChanges(picked) {
  const on = new Set(picked || [])
  return Object.fromEntries(
    TEMPLATE_EVENTS.map((evento) => [
      EVENT_FIELDS[evento],
      on.has(evento) ? 1 : 0,
    ]),
  )
}

// The cap's chips: the presets, the stored value when it is not one, and
// those above the plan's ceiling off.
export function capOptions(page) {
  const presets = page?.whatsapp?.topes || []
  const values = [...new Set([...presets, Number(page?.wa_tope_mensual) || 0])]
    .filter((n) => n > 0)
    .sort((a, b) => a - b)
  const ceiling = Number(page?.whatsapp?.tope_plan) || 0
  return values.map((n) => ({
    value: n,
    label: String(n),
    disabled: ceiling > 0 && n > ceiling,
  }))
}

// One person's acceptance of team notices on their WhatsApp, in words.
export function consentLine(person) {
  const yes = person?.whatsapp_acepta
  if (yes)
    return yes.como === 'QR'
      ? __('Accepted notices on WhatsApp by QR', null, 'Avisos del equipo')
      : __('Accepted notices on WhatsApp by link', null, 'Avisos del equipo')
  if (person?.whatsapp)
    return __(
      'Has not accepted notices on WhatsApp: they do it in My profile, How I get notified.',
      null,
      'Avisos del equipo',
    )
  return __(
    'Has no WhatsApp linked: they link it in My profile, How I get notified.',
    null,
    'Avisos del equipo',
  )
}

// The number that sent my «Cómo me avisan» code, waiting for my yes.
export function linkQuestion(pending) {
  return __(
    'Link the number {0}?',
    [pending?.numero || ''],
    'Avisos del equipo',
  )
}

// The Telegram account that opened my «Cómo me avisan» link, waiting for my yes.
export function telegramQuestion(pending) {
  return __(
    'Link the Telegram {0}?',
    [pending?.cuenta || 'Telegram'],
    'Avisos del equipo',
  )
}

function sentence(text) {
  const words = String(text || '').trim()
  return words ? words[0].toUpperCase() + words.slice(1) + '.' : ''
}

// The team's notices by email, on the owner's page: the mailbox they leave
// from and whether a reply comes back into the room (doco entrega.correo).
export function mailState(correo) {
  if (!correo) return { line: '', ask: false }
  if (!correo.listo) return { line: sentence(correo.razon), ask: true }
  return correo.respuestas
    ? {
        line: __(
          'From {0}. A reply lands in its room.',
          [correo.cuenta],
          'Avisos del equipo',
        ),
        ask: false,
      }
    : {
        line: __(
          'From {0}. Replies do not come back: this business reads no mailbox in Muelle.',
          [correo.cuenta],
          'Avisos del equipo',
        ),
        ask: true,
      }
}

// The same for me: where my notices arrive and whether I can answer by email.
export function myMail(correo) {
  if (!correo) return { line: '', answers: false }
  if (!correo.listo) return { line: sentence(correo.razon), answers: false }
  if (!correo.direccion)
    return {
      line: __('Your user has no email address.', null, 'Avisos del equipo'),
      answers: false,
    }
  return { line: correo.direccion, answers: Boolean(correo.respuestas) }
}

// How a phone gets its topic in the ntfy app: Android opens the app's own link,
// an iPhone copies the server and the topic (its app opens no links), a
// computer shows a QR of this page for the phone. The stores the step offers
// follow the same device.
export function ntfyWay({ phone, apple }) {
  if (!phone) return 'qr'
  return apple ? 'copiar' : 'abrir'
}

export function ntfyStores({ phone, apple }) {
  if (!phone) return ['android', 'iphone']
  return [apple ? 'iphone' : 'android']
}
