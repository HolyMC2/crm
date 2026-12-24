// «Entrar con huella» (doco.docoutils.passkeys) in the browser: adding this
// device from Mi perfil, the list of devices, and what the phone is told.
import { call, frappeRequest } from 'frappe-ui'

const API = 'doco.docoutils.passkeys.api.'
/** Says that this browser added one, with its row's id. The sign-in page (doco's passkey_login.js) shows its button by it. */
export const HERE_KEY = 'doco_passkey_here'

const t = (text, replace) => __(text, replace, 'Perfil')

/** { on, devices: [{ id, device, added, last_used, synced, old_address }], ask: ''|'password'|'code', origin, full, known } */
export function loadDevices() {
  return frappeRequest({ url: `${API}mis_dispositivos`, method: 'GET' })
}

export function removeDevice(id) {
  return call(`${API}quitar`, { id })
}

/** The owner removes somebody else's. */
export function removeDeviceOf(user, id) {
  return call(`${API}quitar_de`, { user, id })
}

/** The row's line in Mi perfil and in Equipo. */
export function devicesLine(count) {
  if (!count) return t('Off')
  return count === 1 ? t('1 device') : t('{0} devices', [count])
}

export function addedHere() {
  try {
    return localStorage.getItem(HERE_KEY) || ''
  } catch {
    return ''
  }
}
export function rememberHere(id) {
  try {
    if (id) localStorage.setItem(HERE_KEY, id)
    else localStorage.removeItem(HERE_KEY)
  } catch {
    // Private windows: the sign-in page asks for the password.
  }
}

/** Why this browser cannot add one now; '' when it can. */
export function cannotAdd(status, browser = window) {
  if (!browser.PublicKeyCredential || !browser.navigator?.credentials?.create)
    return t(
      'This browser cannot sign in with a fingerprint. Open Muelle in Chrome, Safari or Edge.',
    )
  if (!status?.origin) return t('This address does not allow it.')
  if (status.origin !== browser.location.origin)
    return t('Open Muelle at {0} to turn it on.', [
      status.origin.replace(/^https?:\/\//, ''),
    ])
  if (status.full)
    return t('Remove a device you no longer use to add this one.')
  return ''
}

export function toBytes(text) {
  const plain = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(plain, (char) => char.charCodeAt(0))
}
export function toText(buffer) {
  const plain = String.fromCharCode(...new Uint8Array(buffer))
  return btoa(plain).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** The device already holds one for this account. */
export class AlreadyHere extends Error {}

/** Asks this device for its fingerprint and adds it. Answers { id, status }. */
export async function addThisDevice({ password, code } = {}) {
  const asked = await call(`${API}empezar`, { password, code })
  let made
  try {
    made = await navigator.credentials.create({
      publicKey: {
        ...asked,
        challenge: toBytes(asked.challenge),
        user: { ...asked.user, id: toBytes(asked.user.id) },
        excludeCredentials: (asked.excludeCredentials || []).map((row) => ({
          ...row,
          id: toBytes(row.id),
        })),
      },
    })
  } catch (error) {
    if (error?.name === 'InvalidStateError') throw new AlreadyHere()
    if (error?.name === 'NotAllowedError' || error?.name === 'AbortError')
      throw new Error(t('Your fingerprint was not read. Try again.'), {
        cause: error,
      })
    throw new Error(t('This device could not be added. Try again.'), {
      cause: error,
    })
  }
  const id = toText(made.rawId)
  const done = await call(`${API}terminar`, {
    credential: {
      id,
      rawId: id,
      type: made.type,
      response: {
        clientDataJSON: toText(made.response.clientDataJSON),
        attestationObject: toText(made.response.attestationObject),
      },
      clientExtensionResults: {},
    },
  })
  rememberHere(done.id)
  return done
}

/** The phone's password manager stops offering the ones that no longer sign in. Browsers without it keep them, and the sign-in page refuses. */
export function tellPhone(known, credential = window.PublicKeyCredential) {
  if (!known || typeof credential?.signalAllAcceptedCredentials !== 'function')
    return
  Promise.resolve(credential.signalAllAcceptedCredentials(known)).catch(
    () => {},
  )
}
