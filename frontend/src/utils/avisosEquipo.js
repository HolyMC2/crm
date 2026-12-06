// «Avisos del equipo» and «Cómo me avisan» (doco entrega): the words for the
// router's channels, choices and states, kept apart from the pages so they are
// tested without a browser.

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
  pickUnlinked = false,
} = {}) {
  const out = []
  if (base) out.push({ value: '', label: base })
  for (const channel of CHANNELS) {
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
  const by = row?.canal ? ` · ${row.canal}` : ''
  return (
    ({
      Waiting: __('Waiting', null, 'Avisos del equipo'),
      'On screen': __('Seen on screen', null, 'Avisos del equipo'),
      'On the phone': __('On your phone', null, 'Avisos del equipo'),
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
