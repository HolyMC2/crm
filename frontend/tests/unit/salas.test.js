import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { RouterView, createRouter, createWebHistory } from 'vue-router'
import SalaCard from '@/components/salas/SalaCard.vue'
import SalaDoor from '@/components/salas/SalaDoor.vue'
import SalaComposer from '@/components/salas/SalaComposer.vue'
import Sala from '@/pages/Sala.vue'
import { openForRecord, salasApi, uploadToRoom } from '@/salas/api'
import { scrollWithin } from '@/utils/scrollWithin'
import { call, toast } from 'frappe-ui'
import { provideSalaRecord } from '@/salas/record'
import { refreshSalas } from '@/salas/live'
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

vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    toast: { error: vi.fn(), success: vi.fn() },
    call: vi.fn(),
    Button: defineComponent({
      props: { label: { type: String, default: '' } },
      setup:
        (props, { attrs }) =>
        () =>
          h('button', attrs, props.label),
    }),
  }
})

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

vi.mock('@/salas/api', () => {
  const salasApi = vi.fn(async (method, args) => {
    calls.push([method, args])
    const answer = answers[method]
    if (answer instanceof Error) throw answer
    return typeof answer === 'function' ? answer(args) : answer
  })
  return {
    salasApi,
    uploadToRoom: vi.fn(),
    NEW_ROOM: 'nueva',
    openForRecord: vi.fn((doctype, name) =>
      salasApi('open_for_record', { doctype, name }),
    ),
    failedWith: (error, kind) =>
      new RegExp(kind).test(String(error?.exc_type || '')),
  }
})

vi.mock('@/utils/scrollWithin', async (importOriginal) => ({
  ...(await importOriginal()),
  scrollWithin: vi.fn(() => false),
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

    it('starts the room on the first tap and goes to it at once, back to the record', async () => {
      answers.for_record = { enabled: true, rooms: [], can_open: true }
      answers.open_for_record = () => new Promise(() => {})
      await mount(SalaDoor, {}, { doctype: 'Repair Order', name: 'RO-1' })
      expect(calls[0]).toEqual([
        'for_record',
        { doctype: 'Repair Order', name: 'RO-1' },
      ])
      const door = root.querySelector('[data-testid="sala-door"]')
      // a finger on it warms the room page (utils/recordPrefetch.js)
      expect(door.getAttribute('data-record-href')).toBe('/crm/salas/nueva')
      door.click()
      await wait()
      // the room has not answered yet: the page it waits on is already there
      expect(calls.map((c) => c[0])).toContain('open_for_record')
      expect(router.currentRoute.value.path).toBe('/salas/nueva')
      expect(router.currentRoute.value.query).toEqual({
        tipo: 'Repair Order',
        registro: 'RO-1',
        de: '/documentos/tipo/Repair%20Order/RO-1',
      })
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

    it('mentions a coworker picked with «@» and hands over the text and mentions', async () => {
      const sent = []
      await mount(SalaComposer, {
        room: 'SALA-1',
        members,
        onSend: (draft) => sent.push(draft),
      })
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
      expect(sent).toHaveLength(1)
      expect(sent[0].body).toBe('@Luis Pérez ¿ya llegó la pantalla?')
      expect(sent[0].mentions.map((p) => p.user)).toEqual(['luis@x'])
      expect(sent[0].files).toEqual([])
      expect(input.value).toBe('')
      expect(calls.map((c) => c[0])).not.toContain('post')
    })

    it('drops a mention whose name was deleted from the text', async () => {
      const sent = []
      await mount(SalaComposer, {
        room: 'SALA-1',
        members,
        onSend: (draft) => sent.push(draft),
      })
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
      expect(sent[0].mentions).toEqual([])
    })
  })

  describe('people outside the room', () => {
    const outside = [
      { member: 'M1', name: 'Refacciones López', reviewed: true },
      { member: 'M2', name: 'Chalán', reviewed: false },
    ]

    it('sends the text to whom «Para» picks and says it waits for approval', async () => {
      const sent = []
      await mount(SalaComposer, {
        room: 'SALA-1',
        members: [],
        outside,
        customer: { can_send: true },
        onSend: (draft) => sent.push(draft),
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
      expect(sent[0].outside).toEqual(['M2', 'M1'])
      expect(sent[0].toCustomer).toBe(true)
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
  // A room's writes answer at the tap (salas/writes.js): the message is in the
  // thread and the box empty before the post answers; the card shows the answer
  // asked for; an archived room is open at once; a record's door goes to the
  // room page, which waits there on the start.
  describe('the room at the tap', () => {
    const members = [
      { user: 'luis@x', name: 'Luis Pérez', me: true },
      { user: 'ana@x', name: 'Ana López' },
    ]
    const first = {
      name: 'M0',
      kind: 'Text',
      sender: 'ana@x',
      sender_name: 'Ana López',
      mine: false,
      body: '¿Ya llegó la pantalla?',
      files: [],
      mentions: [],
      at: '2026-12-19 10:00:00.000000',
      card: null,
    }
    const roomRead = (status = 'Open', more = []) => ({
      room: {
        name: 'SALA-1',
        title: 'iPhone 14',
        status,
        record: { doctype: 'Repair Order', name: 'RO-1', kind: 'Orden' },
        members,
        outside: [],
        customer: null,
        manages: true,
      },
      messages: [first, ...more],
      more: false,
      last_read: null,
    })
    const saved = (args, name, extra = {}) => ({
      name,
      kind: 'Text',
      sender: 'luis@x',
      sender_name: 'Luis Pérez',
      mine: true,
      body: args.body,
      files: [],
      mentions: [],
      at: '2026-12-19 10:05:00.000000',
      card: null,
      ...extra,
    })
    const refused = (status, excType, sentence) =>
      Object.assign(new Error('refused'), {
        status,
        exc_type: excType,
        messages: [sentence],
      })
    function deferred() {
      let resolve, reject
      const promise = new Promise((yes, no) => {
        resolve = yes
        reject = no
      })
      return { promise, resolve, reject }
    }
    const $ = (selector) => root.querySelector(selector)
    const posts = () => calls.filter((c) => c[0] === 'post').map((c) => c[1])
    const reads = () => calls.filter((c) => c[0] === 'read')
    const bubbles = (text) =>
      [...root.querySelectorAll('[data-testid="sala-message"]')].filter((m) =>
        m.textContent.includes(text),
      )

    async function mountRoom(path) {
      router = createRouter({
        history: createWebHistory('/crm'),
        routes: [
          { path: '/salas', component: { render: () => null } },
          { path: '/salas/:name', component: { render: () => null } },
        ],
      })
      router.push(path)
      await router.isReady()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp(Sala)
      app.config.globalProperties.__ = (text) => text
      app.use(router)
      app.mount(root)
    }
    async function openRoom(read = roomRead()) {
      answers.read = read
      await mountRoom('/salas/SALA-1')
      await vi.waitFor(() => expect($('[data-message="M0"]')).toBeTruthy())
    }
    async function write(text) {
      const input = $('[data-testid="sala-input"]')
      input.value = text
      input.dispatchEvent(new Event('input'))
      await nextTick()
      $('[data-testid="sala-composer"]').dispatchEvent(
        new Event('submit', { cancelable: true }),
      )
      await nextTick()
    }

    const shownBy = () =>
      scrollWithin.mock.calls.map(([el, options]) => [
        el.getAttribute('data-testid'),
        options.block,
      ])

    beforeEach(() => {
      toast.error.mockClear()
      scrollWithin.mockClear()
      uploadToRoom.mockReset()
      globalThis.URL.createObjectURL = vi.fn(() => 'blob:local')
      globalThis.URL.revokeObjectURL = vi.fn()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('shows the message in the thread and empties the box at the tap, then puts the server’s in its place', async () => {
      const post = deferred()
      answers.post = () => post.promise
      await openRoom()
      await write('¿Ya quedó la pantalla?')
      // the post has not answered: the message is already in the thread
      expect($('[data-testid="sala-input"]').value).toBe('')
      expect(bubbles('¿Ya quedó la pantalla?')).toHaveLength(1)
      expect($('[data-testid="sala-sending"]').textContent).toBe('Enviando…')
      await vi.waitFor(() => expect(posts()).toHaveLength(1))
      expect(posts()[0].client_id).toBeTruthy()
      post.resolve(saved(posts()[0], 'M9'))
      await vi.waitFor(() => expect($('[data-message="M9"]')).toBeTruthy())
      expect(bubbles('¿Ya quedó la pantalla?')).toHaveLength(1)
      expect($('[data-testid="sala-sending"]')).toBeNull()
    })

    it('posts to whom «Para» picks, the customer too', async () => {
      answers.post = (args) => saved(args, 'M12')
      const read = roomRead()
      read.room.outside = [{ member: 'EXT-1', name: 'Refacciones López' }]
      read.room.customer = { can_send: true, label: 'Ana', route: '/x' }
      await openRoom(read)
      $('[data-para="cliente"]').click()
      $('[data-para="EXT-1"]').click()
      await nextTick()
      await write('¿Tienes la pantalla?')
      await vi.waitFor(() => expect(posts()).toHaveLength(1))
      expect(JSON.parse(posts()[0].outside)).toEqual(['EXT-1'])
      expect(posts()[0].to_customer).toBe(1)
    })

    it('uploads a message’s files side by side, the post waiting for all of them', async () => {
      const uploads = []
      uploadToRoom.mockImplementation((room, file) => {
        const upload = deferred()
        uploads.push([file.name, upload])
        return upload.promise
      })
      answers.post = (args) => saved(args, 'M10')
      await openRoom()
      const picker = $('[data-testid="sala-file-input"]')
      Object.defineProperty(picker, 'files', {
        configurable: true,
        value: [
          new File(['a'], 'nota.pdf', { type: 'application/pdf' }),
          new File(['b'], 'cotizacion.pdf', { type: 'application/pdf' }),
        ],
      })
      picker.dispatchEvent(new Event('change'))
      await nextTick()
      await write('')
      await vi.waitFor(() =>
        expect(uploads.map((u) => u[0])).toEqual([
          'nota.pdf',
          'cotizacion.pdf',
        ]),
      )
      // both are on their way at once, and the thread shows them already
      expect(posts()).toEqual([])
      expect(root.querySelectorAll('[data-testid="sala-file"]')).toHaveLength(2)
      uploads[1][1].resolve({ name: 'F2' })
      uploads[0][1].resolve({ name: 'F1' })
      await vi.waitFor(() => expect(posts()).toHaveLength(1))
      expect(JSON.parse(posts()[0].files)).toEqual(['F1', 'F2'])
    })

    it('keeps a message whose answer was lost, and «Reintentar» sends the same one', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      answers.post = () => Promise.reject(new TypeError('Failed to fetch'))
      await openRoom()
      await write('Ya la pegué')
      await vi.advanceTimersByTimeAsync(6000)
      await vi.waitFor(() =>
        expect($('[data-testid="sala-not-sent"]')).toBeTruthy(),
      )
      // sent again twice by itself, always as the same message
      expect(posts()).toHaveLength(3)
      expect(new Set(posts().map((p) => p.client_id)).size).toBe(1)
      expect($('[data-testid="sala-not-sent"]').textContent).toContain(
        'No se mandó',
      )
      expect(bubbles('Ya la pegué')).toHaveLength(1)
      const id = posts()[0].client_id
      answers.post = (args) => saved(args, 'M11')
      $('[data-testid="sala-not-sent-action"]').click()
      await vi.waitFor(() => expect($('[data-message="M11"]')).toBeTruthy())
      expect(posts().at(-1).client_id).toBe(id)
      expect($('[data-testid="sala-not-sent"]')).toBeNull()
      expect(bubbles('Ya la pegué')).toHaveLength(1)
    })

    it('shows the server’s message, not «No se mandó», when the room holds what a lost answer sent', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      answers.post = () => Promise.reject(new TypeError('Failed to fetch'))
      await openRoom()
      // the server kept the post; only its answers were lost
      answers.read = () =>
        roomRead('Open', [
          saved(posts()[0], 'M13', { client_id: posts()[0].client_id }),
        ])
      await write('Ya la pegué')
      await vi.advanceTimersByTimeAsync(6000)
      await vi.waitFor(() => expect($('[data-message="M13"]')).toBeTruthy())
      expect($('[data-testid="sala-not-sent"]')).toBeNull()
      expect(bubbles('Ya la pegué')).toHaveLength(1)
      expect(posts()).toHaveLength(3)
    })

    it('says why a refused message did not go, in view, and «Editar» puts it back in the box once the room is open', async () => {
      answers.post = refused(
        417,
        'ValidationError',
        'Esta sala está archivada. Ábrela de nuevo desde su registro para escribir.',
      )
      await openRoom()
      // archived meanwhile: the read after the refusal says so
      answers.read = roomRead('Archived')
      await write('Ya la pegué')
      await vi.waitFor(() =>
        expect($('[data-testid="sala-archived"]')).toBeTruthy(),
      )
      expect(posts()).toHaveLength(1)
      expect($('[data-testid="sala-not-sent"]').textContent).toContain(
        'No se mandó: Esta sala está archivada.',
      )
      expect(shownBy()).toContainEqual(['sala-not-sent', 'nearest'])
      // no box to go back to while the room is archived
      expect($('[data-testid="sala-not-sent-action"]')).toBeNull()
      answers.open_for_record = { room: 'SALA-1' }
      answers.read = roomRead('Open')
      $('[data-testid="sala-archived"] button').click()
      await nextTick()
      const action = $('[data-testid="sala-not-sent-action"]')
      expect(action.textContent.trim()).toBe('Editar')
      action.click()
      await nextTick()
      expect(bubbles('Ya la pegué')).toHaveLength(0)
      expect($('[data-testid="sala-input"]').value).toBe('Ya la pegué')
    })

    it('sends a refused message’s file again as filed after «Editar», with no second upload', async () => {
      uploadToRoom.mockResolvedValue({ name: 'F1' })
      answers.post = refused(
        417,
        'ValidationError',
        'Escribe menos de 2000 letras.',
      )
      await openRoom()
      const picker = $('[data-testid="sala-file-input"]')
      Object.defineProperty(picker, 'files', {
        configurable: true,
        value: [new File(['a'], 'nota.pdf', { type: 'application/pdf' })],
      })
      picker.dispatchEvent(new Event('change'))
      await nextTick()
      await write('Mira')
      await vi.waitFor(() =>
        expect($('[data-testid="sala-not-sent-action"]')).toBeTruthy(),
      )
      $('[data-testid="sala-not-sent-action"]').click()
      await nextTick()
      answers.post = (args) => saved(args, 'M14')
      await write('Mira')
      await vi.waitFor(() => expect($('[data-message="M14"]')).toBeTruthy())
      expect(uploadToRoom).toHaveBeenCalledTimes(1)
      expect(posts().map((p) => JSON.parse(p.files))).toEqual([['F1'], ['F1']])
    })

    describe('a card for me', () => {
      const card = {
        name: 'C1',
        kind: 'Card',
        sender: 'bot@x',
        sender_name: 'Asistente',
        mine: false,
        body: '',
        files: [],
        mentions: [],
        at: '2026-12-19 10:01:00.000000',
        card: {
          summary: 'Traer la pantalla',
          mine: true,
          for_name: 'Luis Pérez',
          actions: [
            { key: 'voy', label: 'Voy' },
            { key: 'hecho', label: 'Hecho' },
          ],
          answer: null,
        },
      }
      const buttons = () =>
        [...root.querySelectorAll('[data-testid="sala-card-action"]')].map(
          (b) => b.textContent.trim(),
        )

      it('shows the answer asked for at the tap, then the server’s', async () => {
        const answer = deferred()
        answers.card_action = () => answer.promise
        await openRoom(roomRead('Open', [card]))
        $('[data-action="hecho"]').click()
        await nextTick()
        expect(buttons()).toEqual([])
        const line = $('[data-testid="sala-card-answer"]')
        expect(line.textContent).toContain('Hecho · Luis Pérez')
        expect(line.querySelector('.lucide-check')).toBeNull()
        answer.resolve({
          message: {
            ...card,
            card: {
              ...card.card,
              actions: [],
              answer: {
                text: 'Listo',
                by: 'Luis Pérez',
                at: '2026-12-19 10:06',
              },
            },
          },
        })
        await vi.waitFor(() =>
          expect($('[data-testid="sala-card-answer"]').textContent).toContain(
            'Listo · Luis Pérez',
          ),
        )
        expect($('[data-testid="sala-card-answer"] .lucide-check')).toBeTruthy()
      })

      it('brings its buttons back with the reason in view when the tap is refused', async () => {
        answers.card_action = refused(
          403,
          'PermissionError',
          'Ya no es tuyo: lo tiene Ana López.',
        )
        await openRoom(roomRead('Open', [card]))
        $('[data-action="hecho"]').click()
        await vi.waitFor(() =>
          expect($('[data-testid="sala-card-error"]').textContent).toContain(
            'Ya no es tuyo: lo tiene Ana López.',
          ),
        )
        expect(buttons()).toEqual(['Voy', 'Hecho'])
        expect($('[data-testid="sala-card-answer"]')).toBeNull()
        // the whole card comes into view, its foot under the reason
        expect(scrollWithin).toHaveBeenCalledWith(
          $('[data-message="C1"] [data-testid="sala-card"]'),
          { block: 'nearest' },
        )
      })
    })

    it('opens an archived room at the tap, with no second load of the room', async () => {
      const open = deferred()
      answers.open_for_record = () => open.promise
      await openRoom(roomRead('Archived'))
      $('[data-testid="sala-archived"] button').click()
      await nextTick()
      expect($('[data-testid="sala-archived"]')).toBeNull()
      expect($('[data-testid="sala-composer"]')).toBeTruthy()
      answers.read = roomRead('Open')
      open.resolve({ room: 'SALA-1' })
      // one quiet read after it brings the «opened again» line
      await vi.waitFor(() => expect(reads()).toHaveLength(2))
      expect($('[data-testid="sala-archived"]')).toBeNull()
      expect($('[data-message="M0"]')).toBeTruthy()
    })

    it('keeps a thread read to its end at its end when «Abrir de nuevo» brings the taller box', async () => {
      await openRoom(roomRead('Archived'))
      const thread = $('[data-testid="sala-thread"]')
      let top = 500
      Object.defineProperties(thread, {
        scrollHeight: { configurable: true, get: () => 1000 },
        // the composer takes more of the screen than the archived strip
        clientHeight: {
          configurable: true,
          get: () => ($('[data-testid="sala-composer"]') ? 300 : 500),
        },
        scrollTop: {
          configurable: true,
          get: () => top,
          set(value) {
            top = value
          },
        },
      })
      thread.scrollTo = ({ top: to }) =>
        (top = Math.min(to, thread.scrollHeight - thread.clientHeight))
      answers.open_for_record = { room: 'SALA-1' }
      answers.read = roomRead('Open')
      $('[data-testid="sala-archived"] button').click()
      await vi.waitFor(() => expect(reads()).toHaveLength(2))
      await wait()
      expect(top).toBe(700)
      expect($('[data-testid="sala-new-below"]')).toBeNull()
    })

    it('shows the room archived again with the reason when the reopen is refused', async () => {
      answers.open_for_record = refused(
        403,
        'PermissionError',
        'No puedes abrir esta sala.',
      )
      await openRoom(roomRead('Archived'))
      $('[data-testid="sala-archived"] button').click()
      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith('No puedes abrir esta sala.'),
      )
      expect($('[data-testid="sala-archived"]')).toBeTruthy()
      expect(reads()).toHaveLength(1)
    })

    it('waits on a record’s room start on the room page, then shows the room', async () => {
      const open = deferred()
      answers.open_for_record = () => open.promise
      answers.read = roomRead()
      await mountRoom(
        '/salas/nueva?tipo=Repair%20Order&registro=RO-1&de=%2Fdocumentos%2Ftipo%2FRepair%2520Order%2FRO-1',
      )
      await vi.waitFor(() =>
        expect(root.textContent).toContain('Abriendo la sala…'),
      )
      expect(calls).toContainEqual([
        'open_for_record',
        { doctype: 'Repair Order', name: 'RO-1' },
      ])
      open.resolve({ room: 'SALA-1' })
      await vi.waitFor(() => expect($('[data-message="M0"]')).toBeTruthy())
      expect(router.currentRoute.value.path).toBe('/salas/SALA-1')
      expect(router.currentRoute.value.query.de).toBe(
        '/documentos/tipo/Repair%20Order/RO-1',
      )
    })

    it('says why a record’s room did not open, with the way to the rooms', async () => {
      answers.open_for_record = refused(
        403,
        'PermissionError',
        'Esta orden ya tiene su sala y no estás en ella.',
      )
      await mountRoom('/salas/nueva?tipo=Repair%20Order&registro=RO-1')
      await vi.waitFor(() =>
        expect(root.textContent).toContain(
          'Esta orden ya tiene su sala y no estás en ella.',
        ),
      )
      expect(root.textContent).toContain('Ir a mis salas')
      expect(reads()).toEqual([])
    })

    it('opens a record’s room on the one call its door made, the page arriving after the answer', async () => {
      const real = await vi.importActual('@/salas/api')
      openForRecord.mockImplementation(real.openForRecord)
      call.mockImplementation((method, args) =>
        salasApi(method.replace('crm.api.salas.', ''), args),
      )
      try {
        // where the shop has rooms on, as the rooms' status reads it
        answers.status = { enabled: true, doctypes: ['Repair Order'] }
        await refreshSalas()
        answers.for_record = { enabled: true, rooms: [], can_open: true }
        answers.open_for_record = { room: 'SALA-1' }
        const read = deferred()
        answers.read = () => read.promise
        const page = deferred()
        const Orden = defineComponent({
          setup() {
            provideSalaRecord('Repair Order', 'RO-1', 'iPhone 14 de Ana')
            return () => h(SalaDoor)
          },
        })
        router = createRouter({
          history: createWebHistory('/crm'),
          routes: [
            { path: '/ordenes/:name', component: Orden },
            { path: '/salas', component: { render: () => null } },
            // the room page's chunk comes after the server's answer
            { path: '/salas/:name', component: () => page.promise },
          ],
        })
        router.push('/ordenes/RO-1')
        await router.isReady()
        root = document.createElement('div')
        document.body.appendChild(root)
        app = createApp(RouterView)
        app.use(router)
        app.mount(root)
        await vi.waitFor(() =>
          expect($('[data-testid="sala-door"]')).toBeTruthy(),
        )
        $('[data-testid="sala-door"]').click()
        await vi.waitFor(() =>
          expect(calls.filter((c) => c[0] === 'open_for_record')).toHaveLength(
            1,
          ),
        )
        await wait()
        page.resolve(Sala)
        await vi.waitFor(() =>
          expect(router.currentRoute.value.path).toBe('/salas/SALA-1'),
        )
        expect(calls.filter((c) => c[0] === 'open_for_record')).toHaveLength(1)
        // the bar reads the record and its kind until the room's own come
        expect(root.textContent).toContain('iPhone 14 de Ana')
        expect(root.textContent).toContain('Reparación')
        read.resolve(roomRead())
        await vi.waitFor(() => expect($('[data-message="M0"]')).toBeTruthy())
        expect(root.textContent).not.toContain('iPhone 14 de Ana')
        expect(root.textContent).not.toContain('Reparación')
        expect(root.textContent).toContain('Orden')
      } finally {
        openForRecord.mockImplementation((doctype, name) =>
          salasApi('open_for_record', { doctype, name }),
        )
        call.mockReset()
      }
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
