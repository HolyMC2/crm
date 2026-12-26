// @vitest-environment node
// utils/avisoTelefono.js and avisosEquipo's stateLabel: how late a phone showed
// a notice, and what to do on it by its maker.
import { describe, expect, it } from 'vitest'
import {
  browserName,
  lapse,
  makerOf,
  phoneSteps,
  testLine,
} from '@/utils/avisoTelefono'
import { channelOptions, stateLabel } from '@/utils/avisosEquipo'

describe('how late a phone showed it', () => {
  it('in seconds, then in minutes', () => {
    expect([200, 1400, 59400, 60000, 156000].map(lapse)).toEqual([
      '1 s',
      '1 s',
      '59 s',
      '1 min',
      '2 min 36 s',
    ])
  })

  it('says it arrived, that it was locked, that it was late or that it was not shown', () => {
    expect(testLine({ step: 'shown', ms: 900 })).toBe('It arrived in 1 s')
    expect(testLine({ step: 'shown', ms: 900, locked: true })).toBe(
      'Locked, it arrived in 1 s',
    )
    expect(testLine({ step: 'late', ms: 156000 })).toBe(
      'It arrived 2 min 36 s late',
    )
    expect(testLine({ step: 'missing' })).toBe('This phone has not shown it')
    expect(testLine({ step: 'missing' }, true)).toBe(
      'This computer has not shown it',
    )
  })
})

describe('what to do on the phone', () => {
  it('knows the maker from the model, or says it does not', () => {
    expect(
      ['SM-S921B', 'V2502A', 'vivo X300 Pro', 'Pixel 9', 'CPH2609', ''].map(
        makerOf,
      ),
    ).toEqual(['samsung', 'vivo', 'vivo', 'pixel', '', ''])
  })

  it('names a menu only for a maker that documents it', () => {
    const vivo = phoneSteps({ maker: 'vivo', browser: 'Chrome' })
    expect(vivo[0]).toContain('Background power consumption management')
    expect(vivo[1]).toContain('Chrome')
    const other = phoneSteps({ maker: '', browser: 'Edge' })
    expect(other).toHaveLength(1)
    expect(other[0]).toContain('Edge')
    expect(other[0]).not.toContain('Open Settings')
  })

  it('names the browser that gets the notices', () => {
    const nav = (brand, userAgent = '') => ({
      userAgentData: brand && { brands: [{ brand }] },
      userAgent,
    })
    expect(browserName(nav('Google Chrome'))).toBe('Chrome')
    expect(browserName(nav('Microsoft Edge', 'Chrome/159 Edg/159'))).toBe(
      'Edge',
    )
    expect(browserName(nav(null, 'Android 16; Mobile; Firefox/140'))).toBe(
      'Firefox',
    )
  })
})

describe('the latest notices', () => {
  const sent = { estado: 'On the phone', canal: 'notificación en el teléfono' }

  it('tell sent from shown', () => {
    expect(stateLabel({ ...sent, mostrado_ms: 2100 })).toBe(
      'On your phone in 2 s',
    )
    expect(stateLabel({ ...sent, mostrado_ms: null, sin_mostrar: true })).toBe(
      'Your phone has not shown it',
    )
    expect(stateLabel({ ...sent, mostrado_ms: null })).toContain(
      'Sent to your phone',
    )
  })

  it('a channel the business does not have is not offered', () => {
    const values = channelOptions({ has: { WhatsApp: false } }).map(
      (o) => o.value,
    )
    expect(values).toEqual(['Telegram', 'Email', 'None'])
  })
})
