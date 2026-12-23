// The shop's card readers in the owner's words
// (payment_terminals.api.pairing): the server names its levels «L1» and «L2».

/** A bank's own terminal: the charge is made on it and typed at the register. */
export const isBankOwn = (row) =>
  row?.support_level === 'L1' || (row?.provider ?? row?.key) === 'l1'

export const makerLabel = (row) =>
  isBankOwn(row)
    ? __('My bank’s terminal', null, 'Conexiones')
    : row?.provider_label || row?.label || ''

/** A reader's state: `{ label, tone, ready, account }`; `account` is a maker whose account is not connected yet, which no test of the reader can fix. */
export function readerState(term) {
  if (term.enabled === false)
    return { label: __('Off', null, 'Conexiones'), tone: 'neutral' }
  if (isBankOwn(term))
    return {
      label: __('Ready', null, 'Conexiones'),
      tone: 'success',
      ready: true,
    }
  if (term.account_enabled === false)
    return {
      label: __('Account missing', null, 'Conexiones'),
      tone: 'warning',
      account: true,
    }
  return (
    {
      online: {
        label: __('Ready', null, 'Conexiones'),
        tone: 'success',
        ready: true,
      },
      busy: {
        label: __('Charging', null, 'Conexiones'),
        tone: 'info',
        ready: true,
      },
      offline: { label: __('No answer', null, 'Conexiones'), tone: 'danger' },
    }[term.status_code] || {
      label: __('Not tested', null, 'Conexiones'),
      tone: 'neutral',
    }
  )
}

/** The page's answer over the readers that are on: `{ tone, title }`. */
export function readersAnswer(terms) {
  const live = terms.filter((term) => term.enabled !== false)
  const states = live.map(readerState)
  const count = (test) => states.filter(test).length
  const ready = count((state) => state.ready)
  const missing = count((state) => state.account)
  const silent = count((state) => state.tone === 'danger')
  if (!live.length)
    return {
      tone: 'neutral',
      title: __('Your terminals are off', null, 'Conexiones'),
    }
  if (ready === live.length)
    return {
      tone: 'neutral',
      title:
        ready === 1
          ? __('Your terminal is ready to charge', null, 'Conexiones')
          : __('Your {0} terminals are ready to charge', [ready], 'Conexiones'),
    }
  if (silent)
    return {
      tone: 'danger',
      title:
        silent === 1
          ? __('One terminal does not answer', null, 'Conexiones')
          : __('{0} terminals do not answer', [silent], 'Conexiones'),
    }
  if (missing)
    return {
      tone: 'warning',
      title:
        live.length === 1
          ? __('Your terminal needs its account', null, 'Conexiones')
          : __(
              '{0} of {1} terminals ready: an account is missing',
              [ready, live.length],
              'Conexiones',
            ),
    }
  return {
    tone: 'neutral',
    title:
      live.length === 1
        ? __('Test your terminal before you charge', null, 'Conexiones')
        : __(
            '{0} of {1} terminals ready: test the rest',
            [ready, live.length],
            'Conexiones',
          ),
  }
}

/** The registers a reader already serves. */
export const registersOf = (term) =>
  term.pos_profiles?.length
    ? term.pos_profiles
    : term.pos_profile
      ? [term.pos_profile]
      : []

/** «Clip, Caja Norte, serie 044»: what tells one reader from another. */
export function readerLine(term) {
  return [
    makerLabel(term),
    ...registersOf(term),
    term.branch,
    term.device_serial
      ? __('serial {0}', [term.device_serial], 'Conexiones')
      : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/** The name a reader gets when the owner writes none. */
export function suggestedName(maker, register, terms) {
  const base = register
    ? __('{0} at {1}', [makerLabel(maker), register], 'Conexiones')
    : makerLabel(maker)
  const taken = new Set(terms.map((term) => term.label))
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base} ${n}`)) n += 1
  return `${base} ${n}`
}
