import { describe, expect, it, vi } from 'vitest'

vi.mock('frappe-ui', () => ({ call: vi.fn(() => Promise.resolve({})) }))

import {
  channelLabel,
  channelOptions,
  digestLabel,
  fallbackChannel,
  isAppleMobile,
  isStandalone,
  personLine,
  quietLabel,
  stateLabel,
  waitLabel,
} from '@/utils/avisosEquipo'
import { deviceId, startPresence } from '@/composables/presence'

describe('Avisos del equipo words', () => {
  it('names each channel the way the worker says it', () => {
    expect(channelLabel('Email')).toBe('Email')
    expect(channelLabel('None')).toBe('Only in Muelle')
    expect(channelLabel('WhatsApp')).toBe('WhatsApp')
  })

  it('reads waits, quiet hours and summaries', () => {
    expect(waitLabel(10)).toBe('10 min')
    expect(waitLabel(60)).toBe('1 h')
    expect(quietLabel('21:00-08:00')).toBe('21:00 to 8:00')
    expect(quietLabel('sin')).toBe('No quiet hours')
    expect(digestLabel('Every 3 hours')).toBe('Every 3 hours')
    expect(digestLabel('Daily')).toBe('Once a day')
  })

  it('offers the level above first and marks a channel the person has not linked', () => {
    const options = channelOptions({
      base: 'Like their puesto (Cajero)',
      linked: { WhatsApp: false, Telegram: true, Email: true },
    })
    expect(options[0]).toEqual({
      value: '',
      label: 'Like their puesto (Cajero)',
    })
    const wa = options.find((o) => o.value === 'WhatsApp')
    expect(wa.disabled).toBe(true)
    expect(wa.label).toBe('WhatsApp (not linked)')
    expect(options.find((o) => o.value === 'None').disabled).toBe(false)
    const owner = channelOptions({
      linked: { WhatsApp: false },
      pickUnlinked: true,
    })
    expect(owner.find((o) => o.value === 'WhatsApp')).toMatchObject({
      label: 'WhatsApp (not linked)',
      disabled: false,
    })
    expect(channelOptions().map((o) => o.value)).toEqual([
      'WhatsApp',
      'Telegram',
      'Email',
      'None',
    ])
  })

  it('says where a person’s channel comes from', () => {
    expect(personLine({ efectivo: 'Telegram', origen: 'puesto' })).toBe(
      'Telegram, their puesto’s',
    )
    expect(personLine({ efectivo: 'None', origen: '' })).toBe('Only in Muelle')
  })

  it('says where a waiting notice goes when the default channel is off', () => {
    const page = (canales) => ({ canal_por_defecto: 'WhatsApp', canales })
    expect(fallbackChannel(page({ WhatsApp: true, Email: true }))).toBe('')
    expect(fallbackChannel(page({ WhatsApp: false, Email: true }))).toBe(
      'Email',
    )
    expect(fallbackChannel(page({ WhatsApp: false }))).toBe('None')
    expect(fallbackChannel({ canal_por_defecto: 'None', canales: {} })).toBe('')
  })

  it('tells how a notice reached me', () => {
    expect(stateLabel({ estado: 'Escalated', canal: 'WhatsApp' })).toBe(
      'Sent to your channel · WhatsApp',
    )
    expect(stateLabel({ estado: 'In summary' })).toBe('In the summary')
  })

  it('knows an iPhone and an installed app', () => {
    expect(
      isAppleMobile({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1)' }),
    ).toBe(true)
    expect(isAppleMobile({ userAgent: 'Macintosh', maxTouchPoints: 5 })).toBe(
      true,
    )
    expect(
      isAppleMobile({ userAgent: 'Mozilla/5.0 (Linux; Android 15)' }),
    ).toBe(false)
    expect(isStandalone({ matchMedia: () => ({ matches: true }) })).toBe(true)
    expect(
      isStandalone({ matchMedia: () => ({ matches: false }), navigator: {} }),
    ).toBe(false)
  })
})

describe('Muelle on screen (presence)', () => {
  function fakeDoc(state = 'visible') {
    const listeners = {}
    return {
      visibilityState: state,
      addEventListener: (name, fn) => (listeners[name] = fn),
      removeEventListener: (name) => delete listeners[name],
      fire(name) {
        listeners[name]?.()
      },
      listeners,
    }
  }

  it('keeps one id per browser', () => {
    const store = new Map()
    const storage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
    }
    const first = deviceId(storage)
    expect(first).toMatch(/^[a-z0-9]+$/)
    expect(deviceId(storage)).toBe(first)
  })

  it('says it is on screen while visible and that it left when hidden', async () => {
    vi.useFakeTimers()
    const doc = fakeDoc()
    const send = vi.fn(() => Promise.resolve({ ok: true }))
    const hide = vi.fn()
    const stop = startPresence({ doc, send, hide, every: 1000 })
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0].visible).toBe(1)
    vi.advanceTimersByTime(1000)
    expect(send).toHaveBeenCalledTimes(2)
    doc.visibilityState = 'hidden'
    doc.fire('visibilitychange')
    expect(hide).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(3000)
    expect(send).toHaveBeenCalledTimes(2)
    stop()
    vi.useRealTimers()
  })

  it('stops for the visit on a site without the router', async () => {
    vi.useFakeTimers()
    const doc = fakeDoc()
    const send = vi.fn(() => Promise.reject(new Error('no such method')))
    startPresence({ doc, send, hide: vi.fn(), every: 1000 })
    await Promise.resolve()
    await Promise.resolve()
    vi.advanceTimersByTime(5000)
    expect(send).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})
