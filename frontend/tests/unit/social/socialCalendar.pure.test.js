// @vitest-environment node
// W6 B6 — unit coverage for the pure formatters exported by socialCalendar.js.
// These have no network/reactive deps; we only stub frappe-ui so the module import
// (which pulls createResource/call/toast) resolves under the test runner.
import { describe, it, expect, vi } from 'vitest'

vi.mock('frappe-ui', () => ({
  createResource: vi.fn(),
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  FileUploadHandler: class {},
}))

import {
  chip,
  chLabel,
  channelFamily,
  CHANNEL_FAMILIES,
  toDtLocal,
  fromDtLocal,
  blankForm,
  moveBlock,
  moveWords,
  slotOn,
  stepDay,
  whenWords,
  channelName,
  networksOf,
  postState,
  postTitle,
  seasonName,
} from '@/composables/socialCalendar'

describe('chip', () => {
  it('maps known statuses to their token classes', () => {
    expect(chip('Published')).toBe('bg-surface-green-2 text-ink-green-8')
    expect(chip('Failed')).toBe('bg-surface-red-1 text-ink-red-8')
    expect(chip('Cancelado')).toContain('line-through')
  })
  it('falls back to a neutral gray for an unknown status', () => {
    expect(chip('Nope')).toBe('bg-surface-gray-2 text-ink-gray-6')
  })
})

describe('networksOf', () => {
  it('gives each network one mark that says how every channel of it stands', () => {
    expect(
      networksOf([
        { channel: 'FB Feed', status: 'Published' },
        { channel: 'IG Feed', status: 'Published' },
        { channel: 'IG Story', status: 'Failed' },
      ]),
    ).toEqual([
      {
        key: 'FB',
        label: 'Facebook',
        failed: false,
        title: 'Facebook: publicada',
      },
      {
        key: 'IG',
        label: 'Instagram',
        failed: true,
        title: 'Instagram: publicada, Historia de Instagram: no salió',
      },
    ])
  })
  it('takes a bare name, and leaves out a network it does not know', () => {
    expect(networksOf(['TikTok', { channel: 'X Post' }])).toEqual([
      { key: 'TikTok', label: 'TikTok', failed: false, title: 'TikTok' },
    ])
    expect(networksOf(null)).toEqual([])
  })
})

describe('postState', () => {
  it('says the state in words with its icon, and colours only what asks for somebody', () => {
    expect(postState({ status: 'Scheduled' })).toMatchObject({
      label: 'Programada',
      icon: 'lucide-clock',
      ink: 'text-ink-gray-7',
    })
    expect(postState({ status: 'Failed' }).ink).toContain('red')
    expect(postState({ status: 'Pending Approval' }).ink).toContain('amber')
  })
  it('a post held at its hour because its products ran out says so, until it is moved', () => {
    const held = {
      status: 'Scheduled',
      scheduled_time: '2026-12-24 12:00:00',
      stock_held_at: '2026-12-24 12:00:05',
    }
    expect(postState(held).label).toBe('Detenida: se agotó')
    expect(
      postState({ ...held, scheduled_time: '2026-12-26 12:00:00' }).label,
    ).toBe('Programada')
  })
})

describe('names on screen', () => {
  it('never shows an id, nor the emoji a season leads with', () => {
    expect(postTitle({ name: 'SP-00012' })).toBe('Sin título')
    expect(postTitle({ name: 'SP-00012', title: 'Fundas' })).toBe('Fundas')
    expect(seasonName('🎄 Navidad')).toBe('Navidad')
    expect(seasonName('Día de Reyes')).toBe('Día de Reyes')
    expect(channelName('IG Reel')).toBe('Reel de Instagram')
    expect(channelName('FB Feed')).toBe('Facebook')
  })
})

describe('channelFamily', () => {
  it('names the family of a channel and none for an unknown one', () => {
    expect(CHANNEL_FAMILIES.map((f) => f.key)).toEqual(['FB', 'IG', 'TikTok'])
    expect(channelFamily('IG Reel').label).toBe('Instagram')
    expect(channelFamily('TikTok').label).toBe('TikTok')
    expect(channelFamily('X Post')).toBe(null)
    expect(channelFamily(null)).toBe(null)
  })
})

describe('chLabel', () => {
  it('picks the platform verb by channel family', () => {
    expect(chLabel('IG Feed')).toBe('Ver en Instagram')
    expect(chLabel('FB Reel')).toBe('Ver en Facebook')
    expect(chLabel('TikTok')).toBe('Ver en TikTok')
  })
})

describe('toDtLocal / fromDtLocal round-trip', () => {
  it('converts a site datetime to the <input type=datetime-local> form and back', () => {
    expect(toDtLocal('2026-07-15 09:30:00')).toBe('2026-07-15T09:30')
    expect(fromDtLocal('2026-07-15T09:30')).toBe('2026-07-15 09:30:00')
    const src = '2026-07-15 09:30:00'
    expect(fromDtLocal(toDtLocal(src))).toBe(src)
  })
  it('handles empties on both sides', () => {
    expect(toDtLocal('')).toBe('')
    expect(toDtLocal(null)).toBe('')
    expect(fromDtLocal('')).toBe(null)
    expect(fromDtLocal(null)).toBe(null)
  })
})

describe('blankForm', () => {
  it('returns a pristine composer form with the WhatsApp CTA default', () => {
    const f = blankForm()
    expect(Object.keys(f).sort()).toEqual(
      [
        'captions',
        'channelStates',
        'channels',
        'cta_link',
        'cta_type',
        'media',
        'name',
        'scheduled_time',
        'shop',
        'status',
        'title',
      ].sort(),
    )
    expect(f.cta_type).toBe('WhatsApp')
    expect(f.channels).toEqual([])
    expect(f.captions).toEqual({})
    expect(f.media).toEqual([])
    // each call is a fresh object (no shared reference between forms)
    expect(blankForm().channels).not.toBe(f.channels)
  })
})

describe('a post on another day', () => {
  const NOW = new Date(2026, 11, 24, 15, 10)

  it('keeps its hour, and an hour already gone today becomes the next half hour', () => {
    expect(slotOn('2026-12-26', '09:30', NOW)).toBe('2026-12-26 09:30:00')
    expect(slotOn('2026-12-26', '', NOW)).toBe('2026-12-26 10:00:00')
    expect(slotOn('2026-12-24', '19:00', NOW)).toBe('2026-12-24 19:00:00')
    expect(slotOn('2026-12-24', '10:00', NOW)).toBe('2026-12-24 16:00:00')
    expect(slotOn('2026-12-24', '', new Date(2026, 11, 24, 23, 40))).toBe('')
  })

  it('says the day the way a person does', () => {
    expect(whenWords('2026-12-24 16:00:00', NOW)).toBe('hoy, 16:00')
    expect(moveWords('2026-12-25 10:00:00', NOW)).toBe('Mover a mañana, 10:00')
    expect(moveWords('2026-12-26 19:00:00', NOW)).toMatch(
      /^Mover al sáb 26( de)? dic, 19:00$/,
    )
  })

  it('keeps the date of a post already out or handed to Meta', () => {
    const on = (status) => [{ channel: 'FB Feed', status }]
    expect(moveBlock({ status: 'Published' })).not.toBe('')
    expect(
      moveBlock({ status: 'Scheduled', channels: on('Scheduled') }),
    ).toContain('Meta')
    expect(moveBlock({ status: 'Scheduled', channels: on('Pending') })).toBe('')
    expect(moveBlock({ status: 'Failed', channels: on('Failed') })).toBe('')
  })

  it('steps over the days that take no post and stops at the edge', () => {
    const keys = ['d1', 'd2', 'd3', 'd4', 'd5']
    const takes = (key) => !['d1', 'd3'].includes(key)
    expect(stepDay(keys, 'd2', 1, takes)).toBe('d4')
    expect(stepDay(keys, 'd4', -1, takes)).toBe('d2')
    expect(stepDay(keys, 'd2', -1, takes)).toBeNull()
    expect(stepDay(keys, 'd5', 1, takes)).toBeNull()
    expect(stepDay(keys, '', 1, takes)).toBe('d2')
  })
})
