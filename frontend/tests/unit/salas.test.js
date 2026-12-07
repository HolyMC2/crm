import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import SalaCard from '@/components/salas/SalaCard.vue'
import SalaDoor from '@/components/salas/SalaDoor.vue'
import SalaComposer from '@/components/salas/SalaComposer.vue'
import { provideSalaRecord } from '@/salas/record'
import {
  bodyParts,
  firstUnread,
  insertMention,
  keptMentions,
  matchMembers,
  mentionQuery,
  outsideStates,
  threadRows,
} from '@/salas/text'
import { clockOf, dayLabel, whenLabel } from '@/salas/when'
import { filterCounts, inFilter } from '@/documentos/actividad'

vi.mock('frappe-ui', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
  call: vi.fn(),
}))

vi.mock('@/composables/muelleShell', async () => {
  const { ref } = await import('vue')
  return {
    shellBoot: ref({
      salas: { enabled: true, doctypes: ['Repair Order'] },
      time_zone: 'America/Mazatlan',
      locale: 'es-MX',
    }),
  }
})

const calls = []

let answers = {}

vi.mock('@/salas/api', () => ({
  salasApi: vi.fn(async (method, args) => {
    calls.push([method, args])
    const answer = answers[method]
    if (answer instanceof Error) throw answer
    return typeof answer === 'function' ? answer(args) : answer
  }),
  uploadToRoom: vi.fn(),
  failedWith: (error, kind) =>
    new RegExp(kind).test(String(error?.exc_type || '')),
}))

vi.mock('@/components/assistant/AssistantMic.vue', () => ({
  default: { render: () => null },
}))

// Salas in the SPA: a record's island opens (or starts) its room and comes
// back to the record; the composer sends text, «@» mentions and nothing else;
// a card's buttons show only to its person, and passing the work on picks
// someone in the room first.
describe('salasSurface', () => {
  const wait = async (ms = 20) => {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, ms))
    await nextTick()
  }

  let app, root, router

  async function mount(component, props = {}, record = null) {
    router = createRouter({
      history: createWebHistory('/crm'),
      routes: [
        {
          path: '/documentos/tipo/:doctype/:name',
          component: { render: () => null },
        },
        { path: '/salas/:name', component: { render: () => null } },
      ],
    })
    router.push('/documentos/tipo/Repair%20Order/RO-1')
    await router.isReady()
    const Host = defineComponent({
      setup() {
        if (record) provideSalaRecord(record.doctype, record.name)
        return () => h(component, props)
      },
    })
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp(Host)
    app.use(router)
    app.mount(root)
    await wait()
  }

  beforeEach(() => {
    window.__ = (text) => text
    calls.length = 0
    answers = {}
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('the record island’s room door', () => {
    it('shows only where rooms are on for that kind of record', async () => {
      await mount(SalaDoor, {}, { doctype: 'Purchase Order', name: 'PO-1' })
      expect(root.querySelector('[data-testid="sala-door"]')).toBeNull()
      expect(calls).toEqual([])
    })

    it('starts the room on the first tap and comes back to the record', async () => {
      answers.for_record = { enabled: true, rooms: [], can_open: true }
      answers.open_for_record = { room: 'SALA-00001' }
      await mount(SalaDoor, {}, { doctype: 'Repair Order', name: 'RO-1' })
      expect(calls[0]).toEqual([
        'for_record',
        { doctype: 'Repair Order', name: 'RO-1' },
      ])
      root.querySelector('[data-testid="sala-door"]').click()
      await wait()
      expect(calls.map((c) => c[0])).toContain('open_for_record')
      expect(router.currentRoute.value.path).toBe('/salas/SALA-00001')
      expect(router.currentRoute.value.query.de).toBe(
        '/documentos/tipo/Repair%20Order/RO-1',
      )
    })

    it('opens the person’s room straight away and shows what is new in it', async () => {
      answers.for_record = {
        enabled: true,
        rooms: [
          { name: 'SALA-00002', member: true, unread: 3, status: 'Open' },
        ],
        can_open: true,
      }
      await mount(SalaDoor, {}, { doctype: 'Repair Order', name: 'RO-1' })
      const door = root.querySelector('[data-testid="sala-door"]')
      expect(door.getAttribute('aria-label')).toBe('Sala, 3 mensajes nuevos')
      expect(
        root.querySelector('[data-testid="sala-door-count"]').textContent,
      ).toBe('3')
      door.click()
      await wait()
      expect(calls.map((c) => c[0])).not.toContain('open_for_record')
      expect(router.currentRoute.value.path).toBe('/salas/SALA-00002')
    })

    it('does not start a second room for someone who may not join', async () => {
      answers.for_record = {
        enabled: true,
        rooms: [{ name: 'SALA-00003', member: false, unread: 0 }],
        can_open: false,
      }
      await mount(SalaDoor, {}, { doctype: 'Repair Order', name: 'RO-1' })
      root.querySelector('[data-testid="sala-door"]').click()
      await wait()
      expect(calls.map((c) => c[0])).not.toContain('open_for_record')
      expect(router.currentRoute.value.path).toBe(
        '/documentos/tipo/Repair%20Order/RO-1',
      )
    })
  })

  describe('the room’s composer', () => {
    const members = [
      { user: 'ana@x', name: 'Ana López', me: true },
      { user: 'luis@x', name: 'Luis Pérez' },
    ]

    function type(text) {
      const input = root.querySelector('[data-testid="sala-input"]')
      input.value = text
      input.setSelectionRange(text.length, text.length)
      input.dispatchEvent(new Event('input'))
      return input
    }

    it('sends nothing while empty', async () => {
      await mount(SalaComposer, { room: 'SALA-1', members })
      expect(root.querySelector('[data-testid="sala-send"]').disabled).toBe(
        true,
      )
    })

    it('mentions a coworker picked with «@» and sends text, mentions and an id', async () => {
      answers.post = (args) => ({ name: 'M1', body: args.body })
      await mount(SalaComposer, { room: 'SALA-1', members })
      type('@lu')
      await wait()
      const options = root.querySelectorAll(
        '[data-testid="sala-mentions"] [role="option"]',
      )
      expect([...options].map((o) => o.textContent.trim())).toEqual([
        'Luis Pérez',
      ])
      options[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      await wait()
      const input = root.querySelector('[data-testid="sala-input"]')
      expect(input.value).toBe('@Luis Pérez ')
      type('@Luis Pérez ¿ya llegó la pantalla?')
      await wait()
      root
        .querySelector('[data-testid="sala-composer"]')
        .dispatchEvent(new Event('submit', { cancelable: true }))
      await wait()
      const post = calls.find((c) => c[0] === 'post')
      expect(post[1].room).toBe('SALA-1')
      expect(post[1].body).toBe('@Luis Pérez ¿ya llegó la pantalla?')
      expect(JSON.parse(post[1].mentions)).toEqual(['luis@x'])
      expect(JSON.parse(post[1].files)).toEqual([])
      expect(post[1].client_id).toBeTruthy()
      expect(input.value).toBe('')
    })

    it('drops a mention whose name was deleted from the text', async () => {
      answers.post = { name: 'M2' }
      await mount(SalaComposer, { room: 'SALA-1', members })
      type('@lu')
      await wait()
      root
        .querySelector('[data-testid="sala-mentions"] [role="option"]')
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      await wait()
      type('ya no lo menciono')
      await wait()
      root
        .querySelector('[data-testid="sala-composer"]')
        .dispatchEvent(new Event('submit', { cancelable: true }))
      await wait()
      const post = calls.find((c) => c[0] === 'post')
      expect(JSON.parse(post[1].mentions)).toEqual([])
    })
  })

  describe('people outside the room', () => {
    const outside = [
      { member: 'M1', name: 'Refacciones López', reviewed: true },
      { member: 'M2', name: 'Chalán', reviewed: false },
    ]

    it('sends the text to whom «Para» picks and says it waits for approval', async () => {
      answers.post = { name: 'M3' }
      await mount(SalaComposer, {
        room: 'SALA-1',
        members: [],
        outside,
        customer: { can_send: true },
      })
      const chips = [...root.querySelectorAll('[data-para]')]
      expect(chips.map((c) => c.textContent.trim())).toEqual([
        'Cliente',
        'Refacciones López',
        'Chalán',
      ])
      root.querySelector('[data-para="M2"]').click()
      await wait()
      expect(root.querySelector('[data-testid="sala-para-note"]')).toBeNull()
      root.querySelector('[data-para="cliente"]').click()
      root.querySelector('[data-para="M1"]').click()
      await wait()
      expect(
        root.querySelector('[data-testid="sala-para-note"]').textContent,
      ).toContain('Por aprobar')
      const input = root.querySelector('[data-testid="sala-input"]')
      input.value = '¿Tienes la pantalla?'
      input.dispatchEvent(new Event('input'))
      await wait()
      root
        .querySelector('[data-testid="sala-composer"]')
        .dispatchEvent(new Event('submit', { cancelable: true }))
      await wait()
      const post = calls.find((c) => c[0] === 'post')
      expect(JSON.parse(post[1].outside)).toEqual(['M2', 'M1'])
      expect(post[1].to_customer).toBe(1)
      expect(
        root.querySelector('[data-para="M1"]').getAttribute('aria-pressed'),
      ).toBe('false')
    })
  })

  describe('a card in the room', () => {
    const members = [
      { user: 'ana@x', name: 'Ana López' },
      { user: 'luis@x', name: 'Luis Pérez', me: true },
      { user: 'carla@x', name: 'Carla Ruiz' },
      { user: 'bot@x', name: 'Asistente', bot: true },
    ]
    const actions = [
      { key: 'voy', label: 'Voy' },
      { key: 'hecho', label: 'Hecho' },
      { key: 'no_puedo', label: 'No puedo' },
      { key: 'reasignar', label: 'Pasar a otra persona', pick: 'member' },
    ]
    const buttons = () =>
      [...root.querySelectorAll('[data-testid="sala-card-action"]')].map((b) =>
        b.textContent.trim(),
      )

    it('shows its buttons only to its person, and its answer to everyone', async () => {
      const card = {
        summary: 'Traer la pantalla',
        for_name: 'Luis Pérez',
        mine: false,
        actions,
        answer: { text: 'En eso', by: 'Luis Pérez' },
      }
      await mount(SalaCard, { card, members })
      expect(root.textContent).toContain('Para Luis Pérez')
      expect(
        root.querySelector('[data-testid="sala-card-answer"]').textContent,
      ).toContain('En eso · Luis Pérez')
      expect(buttons()).toEqual([])
    })

    it('passes the work to someone in the room, never to the assistant', async () => {
      const answered = []
      const card = { summary: 'Traer la pantalla', mine: true, actions }
      await mount(SalaCard, {
        card,
        members,
        onAnswer: (key, value) => answered.push([key, value]),
      })
      expect(buttons()).toEqual([
        'Voy',
        'Hecho',
        'No puedo',
        'Pasar a otra persona',
      ])
      root.querySelector('[data-action="voy"]').click()
      expect(answered).toEqual([['voy', undefined]])
      root.querySelector('[data-action="reasignar"]').click()
      await wait()
      const pick = root.querySelector('[data-testid="sala-card-pick"]')
      const chips = [...pick.querySelectorAll('button[aria-pressed]')]
      expect(chips.map((c) => c.textContent.trim())).toEqual([
        'Ana López',
        'Carla Ruiz',
      ])
      const confirm = root.querySelector(
        '[data-testid="sala-card-pick-confirm"]',
      )
      expect(confirm.disabled).toBe(true)
      chips[1].click()
      await wait()
      confirm.click()
      expect(answered.at(-1)).toEqual(['reasignar', 'carla@x'])
    })
  })
})

describe('salasText', () => {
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
      const parts = bodyParts(
        '@Luis Pérez trae <b>la</b> pantalla, @Ana López',
        [
          { user: 'luis@x', name: 'Luis Pérez' },
          { user: 'ana@x', name: 'Ana López', me: true },
        ],
      )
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

  describe('what became of a message sent outside', () => {
    it('groups the people by state and says why one did not go', () => {
      expect(
        outsideStates({
          customer: { state: 'review' },
          people: [
            { name: 'Refacciones López', state: 'review' },
            { name: 'Chalán', state: 'failed', reason: 'sin plantilla' },
          ],
        }).map((l) => l.text),
      ).toEqual([
        'Para el cliente y Refacciones López · en Por aprobar',
        'Para Chalán · no salió: sin plantilla',
      ])
      expect(outsideStates(null)).toEqual([])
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
      expect(whenLabel('2026-12-04 08:00:00', '2026-12-05', 'es-MX')).toBe(
        'ayer',
      )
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
      expect(
        filterCounts([sala, { kind: 'comment' }, { kind: 'edit' }]),
      ).toEqual({ all: 3, comment: 2, email: 0, change: 1 })
    })
  })
})
