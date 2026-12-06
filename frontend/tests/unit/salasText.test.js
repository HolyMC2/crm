import { describe, expect, it } from 'vitest'
import {
  bodyParts,
  firstUnread,
  insertMention,
  keptMentions,
  matchMembers,
  mentionQuery,
  threadRows,
} from '@/salas/text'
import { clockOf, dayLabel, whenLabel } from '@/salas/when'
import { filterCounts, inFilter } from '@/documentos/actividad'

const MEMBERS = [
  { user: 'ana@x', name: 'Ana López', me: true },
  { user: 'luis@x', name: 'Luis Pérez' },
  { user: 'lupita@x', name: 'Lupita Ávila' },
  { user: 'carlos@x', name: 'Carlos Ruiz' },
]

describe('salas composer mentions', () => {
  it('finds the «@» word under the caret, not an email', () => {
    expect(mentionQuery('hola @lu', 8)).toEqual({ start: 5, query: 'lu' })
    expect(mentionQuery('@', 1)).toEqual({ start: 0, query: '' })
    expect(mentionQuery('ana@correo', 10)).toBeNull()
    expect(mentionQuery('hola @luis\nya', 13)).toBeNull()
    expect(mentionQuery('sin arroba', 10)).toBeNull()
  })

  it('offers the other members by any word of their name, accents ignored', () => {
    expect(matchMembers(MEMBERS, 'lu').map((m) => m.user)).toEqual([
      'luis@x',
      'lupita@x',
    ])
    expect(matchMembers(MEMBERS, 'avi').map((m) => m.user)).toEqual([
      'lupita@x',
    ])
    expect(matchMembers(MEMBERS, 'ana')).toEqual([])
    expect(matchMembers(MEMBERS, '').length).toBe(3)
  })

  it('writes «@Name » and keeps only the names still in the text', () => {
    const out = insertMention('hola @lu ya', 5, 8, 'Luis Pérez')
    expect(out).toEqual({ text: 'hola @Luis Pérez  ya', caret: 17 })
    const picked = [
      { user: 'luis@x', name: 'Luis Pérez' },
      { user: 'carlos@x', name: 'Carlos Ruiz' },
    ]
    expect(keptMentions('hola @Luis Pérez', picked)).toEqual([picked[0]])
  })
})

describe('salas message parts', () => {
  it('splits the mentioned names out, marking mine, never as HTML', () => {
    const parts = bodyParts('@Luis Pérez trae <b>la</b> pantalla, @Ana López', [
      { user: 'luis@x', name: 'Luis Pérez' },
      { user: 'ana@x', name: 'Ana López', me: true },
    ])
    expect(parts).toEqual([
      { text: '@Luis Pérez', mention: true, me: false },
      { text: ' trae <b>la</b> pantalla, ', mention: false },
      { text: '@Ana López', mention: true, me: true },
    ])
    expect(bodyParts('', [])).toEqual([])
    expect(bodyParts('solo texto')).toEqual([
      { text: 'solo texto', mention: false },
    ])
  })
})

describe('salas thread', () => {
  const m = (name, sender, at, kind = 'Text', mine = false) => ({
    name,
    sender,
    at,
    kind,
    mine,
  })

  it('groups a sender’s run, breaks it on another day, a system line or a pause', () => {
    const rows = threadRows([
      m('1', 'luis@x', '2026-12-04 18:00:00'),
      m('2', 'luis@x', '2026-12-05 09:00:00'),
      m('3', 'luis@x', '2026-12-05 09:01:00'),
      m('4', null, '2026-12-05 09:02:00', 'System'),
      m('5', 'luis@x', '2026-12-05 09:03:00'),
      m('6', 'luis@x', '2026-12-05 09:30:00'),
    ])
    expect(rows.map((r) => r.type)).toEqual([
      'day',
      'message',
      'day',
      'message',
      'message',
      'system',
      'message',
      'message',
    ])
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]))
    expect(byKey['2'].first).toBe(true)
    expect(byKey['2'].last).toBe(false)
    expect(byKey['3'].first).toBe(false)
    expect(byKey['3'].last).toBe(true)
    expect(byKey['5'].first).toBe(true)
    // 27 minutes later starts a new run
    expect(byKey['6'].first).toBe(true)
  })

  it('marks where the unread messages of others start', () => {
    const list = [
      m('1', 'luis@x', '2026-12-05 09:00:00'),
      m('2', 'ana@x', '2026-12-05 09:05:00', 'Text', true),
      m('3', 'luis@x', '2026-12-05 09:10:00'),
    ]
    expect(firstUnread(list, '2026-12-05 09:01:00')).toBe(2)
    expect(firstUnread(list, null)).toBe(-1)
    expect(firstUnread(list, '2026-12-05 10:00:00')).toBe(-1)
  })
})

describe('salas times', () => {
  it('reads the shop’s wall clock and its language', () => {
    expect(clockOf('2026-12-05 17:40:12.123')).toBe('17:40')
    expect(whenLabel('2026-12-05 17:40:12', '2026-12-05', 'es-MX')).toBe(
      '17:40',
    )
    expect(whenLabel('2026-12-04 08:00:00', '2026-12-05', 'es-MX')).toBe('ayer')
    expect(whenLabel('2026-12-04 08:00:00', '2026-12-05', 'en')).toBe(
      'yesterday',
    )
    expect(whenLabel('2026-11-20 08:00:00', '2026-12-05', 'es-MX')).toMatch(
      /20 nov/,
    )
    expect(dayLabel('2026-12-05', '2026-12-05', 'es-MX')).toBe('Hoy')
    expect(dayLabel('2026-12-01', '2026-12-05', 'es-MX')).toMatch(
      /^Martes, 1 de diciembre/,
    )
  })
})

describe('room messages in Actividad', () => {
  it('count as what people said, not as changes', () => {
    const sala = { kind: 'sala', text: 'llegó' }
    expect(inFilter(sala, 'comment')).toBe(true)
    expect(inFilter(sala, 'change')).toBe(false)
    expect(inFilter(sala, 'email')).toBe(false)
    expect(filterCounts([sala, { kind: 'comment' }, { kind: 'edit' }])).toEqual(
      { all: 3, comment: 2, email: 0, change: 1 },
    )
  })
})
