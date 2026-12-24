import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import HuellaSheet from '@/components/perfil/HuellaSheet.vue'
import HuellaPersonaSheet from '@/components/equipo/HuellaPersonaSheet.vue'
import {
  cannotAdd,
  devicesLine,
  HERE_KEY,
  tellPhone,
  toBytes,
  toText,
} from '@/components/perfil/huella'

// «Entrar con huella» in Mi perfil and in Equipo: adding the device in hand
// (with the proof the server asks for), the list, and removing with two taps.
const state = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    frappeRequest: ({ url }) => state.call(url),
    Button: {
      props: ['label', 'loading', 'disabled', 'type', 'form'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: props.type || 'button',
              form: props.form,
              disabled: props.disabled,
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
  }
})

const API = 'doco.docoutils.passkeys.api.'
const PHONE = {
  id: 'r1',
  device: 'Chrome en Android',
  added: '2026-12-01 10:00:00',
  last_used: null,
  synced: true,
  old_address: false,
}
const QUESTION = {
  challenge: 'AQID',
  rp: { id: 'x', name: 'Taller' },
  user: { id: 'BAUG', name: 'k', displayName: 'K' },
  excludeCredentials: [{ type: 'public-key', id: 'Bwg' }],
}
const made = {
  rawId: new Uint8Array([9]).buffer,
  type: 'public-key',
  response: {
    clientDataJSON: new Uint8Array([1]).buffer,
    attestationObject: new Uint8Array([2]).buffer,
  },
}

let app
let root
let status
let create

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => setTimeout(resolve))
    await nextTick()
  }
}
const $ = (id) => document.querySelector(`[data-testid="${id}"]`)
const words = (id) => $(id)?.textContent.replace(/\s+/g, ' ').trim()
const calls = (method) =>
  state.call.mock.calls.filter(([name]) => name === API + method)

async function mount(component, props) {
  root = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = (...args) => window.__(...args)
  app.mount(root)
  await flush()
}
const type = async (id, value) => {
  const input = $(id).matches('input') ? $(id) : $(id).querySelector('input')
  input.value = value
  input.dispatchEvent(new Event('input'))
  await nextTick()
}
const press = async (el) => {
  el.click()
  await flush()
}
const submit = async () => {
  document
    .querySelector('#perfil-huella')
    .dispatchEvent(new Event('submit', { cancelable: true }))
  await flush()
}

beforeEach(() => {
  window.__ = (text, values) =>
    String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  localStorage.clear()
  status = {
    on: true,
    devices: [],
    ask: '',
    origin: window.location.origin,
    full: false,
    known: null,
  }
  create = vi.fn(async () => made)
  window.PublicKeyCredential = class {}
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: { create },
  })
  state.call.mockReset()
  state.call.mockImplementation(async (method) => {
    if (method === `${API}mis_dispositivos`) return structuredClone(status)
    if (method === `${API}empezar`) return structuredClone(QUESTION)
    if (method === `${API}terminar`)
      return { id: 'r1', status: { ...status, devices: [PHONE] } }
    return { devices: [], known: null }
  })
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  delete window.PublicKeyCredential
})

describe('adding this device', () => {
  it('right after a password sign-in it is one tap and the finger', async () => {
    const changed = vi.fn()
    await mount(HuellaSheet, { open: true, onChanged: changed })
    expect($('huella-password')).toBeNull()
    expect($('huella-activar').disabled).toBe(false)
    await submit()
    const { publicKey } = create.mock.calls[0][0]
    expect([...publicKey.challenge]).toEqual([1, 2, 3])
    expect([...publicKey.user.id]).toEqual([4, 5, 6])
    expect([...publicKey.excludeCredentials[0].id]).toEqual([7, 8])
    expect(calls('terminar')[0][1].credential).toMatchObject({
      id: 'CQ',
      response: { clientDataJSON: 'AQ', attestationObject: 'Ag' },
    })
    expect(localStorage.getItem(HERE_KEY)).toBe('r1')
    expect(words('huella-dispositivo')).toContain('This device.')
    expect($('huella-activar')).toBeNull()
    expect(changed).toHaveBeenCalled()
  })

  it('later it asks for the password, and for the code with two-step', async () => {
    status.ask = 'code'
    await mount(HuellaSheet, { open: true })
    expect($('huella-activar').disabled).toBe(true)
    await type('huella-password', 'secreta')
    expect($('huella-activar').disabled).toBe(true)
    await type('huella-codigo', ' 123456 ')
    expect($('huella-activar').disabled).toBe(false)
    await submit()
    expect(calls('empezar')[0][1]).toEqual({
      password: 'secreta',
      code: '123456',
    })
  })

  it('a finger that was not read adds nothing and can be tried again', async () => {
    create.mockRejectedValueOnce(
      Object.assign(new Error('x'), { name: 'NotAllowedError' }),
    )
    await mount(HuellaSheet, { open: true })
    await submit()
    expect(words('huella-problema')).toBe(
      'Your fingerprint was not read. Try again.',
    )
    expect(calls('terminar')).toHaveLength(0)
    expect(localStorage.getItem(HERE_KEY)).toBeNull()
    await submit()
    expect(localStorage.getItem(HERE_KEY)).toBe('r1')
  })

  it('a device that already holds one is remembered, not added twice', async () => {
    status.devices = [PHONE]
    create.mockRejectedValueOnce(
      Object.assign(new Error('x'), { name: 'InvalidStateError' }),
    )
    await mount(HuellaSheet, { open: true })
    await submit()
    expect(words('huella-aviso')).toContain('This device already has it')
    expect(localStorage.getItem(HERE_KEY)).toBeTruthy()
  })

  it('what the server refuses is said as it said it', async () => {
    state.call.mockImplementation(async (method) => {
      if (method === `${API}empezar`)
        throw Object.assign(new Error('x'), {
          messages: ['That password is not right. Type it again.'],
        })
      return { ...status, ask: 'password' }
    })
    await mount(HuellaSheet, { open: true })
    await type('huella-password', 'mala')
    await submit()
    expect(words('huella-problema')).toBe(
      'That password is not right. Type it again.',
    )
    expect(create).not.toHaveBeenCalled()
  })

  it('says why this browser or this address cannot', async () => {
    const here = { location: { origin: 'https://viejo.test' }, navigator }
    expect(cannotAdd(status, { ...here })).toContain('This browser')
    const able = { ...here, PublicKeyCredential: class {} }
    expect(cannotAdd({ origin: 'https://nuevo.test' }, able)).toBe(
      'Open Muelle at nuevo.test to turn it on.',
    )
    expect(cannotAdd({ origin: 'https://viejo.test' }, able)).toBe('')
    expect(
      cannotAdd({ origin: 'https://viejo.test', full: true }, able),
    ).toContain('Remove a device')
    status.origin = 'https://nuevo.test'
    await mount(HuellaSheet, { open: true })
    expect(words('huella-por-que-no')).toContain('nuevo.test')
    expect($('huella-activar')).toBeNull()
  })
})

describe('the devices', () => {
  it('two taps remove one, and this browser forgets it had it', async () => {
    localStorage.setItem(HERE_KEY, 'r1')
    status.devices = [
      PHONE,
      { ...PHONE, id: 'r2', device: 'Edge en Windows', old_address: true },
    ]
    await mount(HuellaSheet, { open: true })
    const rows = document.querySelectorAll('[data-testid="huella-dispositivo"]')
    expect(rows[1].textContent).toContain('previous address')
    await press($('huella-quitar'))
    expect(calls('quitar')).toHaveLength(0)
    expect(words('huella-quitar')).toBe('Yes, remove')
    await press($('huella-quitar'))
    expect(calls('quitar')).toEqual([[`${API}quitar`, { id: 'r1' }]])
    expect(localStorage.getItem(HERE_KEY)).toBeNull()
    expect(words('huella-aviso')).toContain('no longer signs you in')
    expect($('huella-activar')).not.toBeNull()
  })

  it('the owner removes somebody else’s in Equipo', async () => {
    const removed = vi.fn()
    await mount(HuellaPersonaSheet, {
      open: true,
      user: 'ana@example.test',
      who: 'Ana',
      devices: [PHONE],
      onRemoved: removed,
    })
    expect(document.body.textContent).not.toContain('ana@example.test')
    await press($('huella-quitar'))
    await press($('huella-quitar'))
    expect(calls('quitar_de')).toEqual([
      [`${API}quitar_de`, { user: 'ana@example.test', id: 'r1' }],
    ])
    expect(removed).toHaveBeenCalledWith([])
  })

  it('the row counts them', () => {
    expect([0, 1, 3].map(devicesLine)).toEqual(['Off', '1 device', '3 devices'])
  })

  it('the phone is told which ones still work, where it listens', () => {
    const known = { rpId: 'x', userId: 'BAUG', allAcceptedCredentialIds: [] }
    const signal = vi.fn(async () => {})
    tellPhone(known, { signalAllAcceptedCredentials: signal })
    expect(signal).toHaveBeenCalledWith(known)
    tellPhone(null, { signalAllAcceptedCredentials: signal })
    tellPhone(known, {})
    expect(signal).toHaveBeenCalledTimes(1)
  })

  it('base64url goes both ways', () => {
    for (const bytes of [[], [0], [251, 255, 190], [1, 2, 3, 4]])
      expect([...toBytes(toText(new Uint8Array(bytes).buffer))]).toEqual(bytes)
  })
})
