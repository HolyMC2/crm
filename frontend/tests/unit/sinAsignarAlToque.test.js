import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

// Bandeja › «Sin asignar»: «Archivar», «Desarchivar», a conversion, «Vincular», a
// Messenger reply and the contact pane answer at the tap (composables/inbox.js,
// components/doco/inbox/OrphanContactPanel.vue).

// frappe-ui for the inbox composable: resources by url whose reads answer what the
// test set as the server's next answer (`answer`, or `held` to answer by hand),
// through the resource's transform like frappe-ui does; a swappable `call`.
const state = vi.hoisted(() => ({
  resources: {},
  calls: [],
  behavior: async () => ({}),
}))
vi.mock('frappe-ui', async () => {
  const { reactive } = await import('vue')
  const toast = {
    success: vi.fn(() => 'toast-1'),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }
  return {
    __state: state,
    createResource: (opts = {}) => {
      const shown = (data) =>
        opts.transform ? opts.transform(data) ?? data : data
      const r = reactive({
        url: opts.url,
        data: null,
        loading: false,
        answer: undefined,
        held: false,
        release: null,
        submit: vi.fn((params) => {
          r.lastParams = params
          const land = (answer) => {
            r.data = shown(answer)
            return r.data
          }
          if (r.held) {
            r.loading = true
            return new Promise((resolve) => {
              r.release = (answer) => {
                r.loading = false
                resolve(land(answer))
              }
            })
          }
          return Promise.resolve(
            r.answer === undefined ? r.data : land(r.answer),
          )
        }),
        fetch: vi.fn(),
        reload: vi.fn(),
        setData: vi.fn((data) => {
          r.data = shown(data)
        }),
      })
      state.resources[opts.url] = r
      return r
    },
    call: (...a) => {
      state.calls.push(a)
      return state.behavior(...a)
    },
    toast,
    FileUploader: { render: () => null },
    Dropdown: { render: () => null },
  }
})
// The «Sin asignar» workspace mounts with its chat, composer and contact pane as blanks.
const blank = vi.hoisted(() => () => ({ default: { render: () => null } }))
vi.mock('@/components/Activities/WhatsAppBox.vue', blank)
vi.mock('@/components/Activities/WhatsAppArea.vue', blank)
vi.mock('@/components/Activities/MessengerArea.vue', blank)
vi.mock('@/components/IconPicker.vue', blank)
vi.mock('@/components/doco/inbox/CannedReplyPicker.vue', blank)
vi.mock('@/components/doco/inbox/CatalogPicker.vue', blank)
vi.mock('@/utils/statusGuard', () => ({
  guardStatusChange: vi.fn((_, __, cb) => cb && cb()),
  setStatusSilent: vi.fn(),
}))

const URL = {
  unassigned: 'doco_marketing.api.inbox.get_unassigned_conversations',
  archived: 'doco_marketing.api.inbox.get_archived_orphans',
  thread: 'doco_marketing.api.inbox.get_unassigned_thread',
  queue: 'doco_marketing.api.inbox.get_conversation_queue',
}
const ANA = '5216691268349'
const BETO = '5216647626963'
const orphan = (phone, extra = {}) => ({
  unassigned: true,
  phone,
  contact_name: null,
  last_message: 'hola',
  last_message_ts: '2026-12-07 10:00:00',
  last_channel: 'whatsapp',
  ...extra,
})
const phones = (rows) => (rows || []).map((r) => r.phone || r.psid)
const names = (rows) => rows.map((r) => r.name)
const failure = (status, message) =>
  Object.assign(new Error('failed'), { status, messages: [message] })

describe('sinAsignarAlToque', () => {
  let inbox, frappe, res
  const sent = (end) => state.calls.filter(([m]) => m.endsWith(end))
  // A write the test answers by hand: its resolver lands in box.answer (or box.fail).
  function held(end, other = async () => ({})) {
    const box = { answer: null, fail: null }
    state.behavior = (method, args) =>
      method.endsWith(end)
        ? new Promise((resolve, reject) => {
            box.answer = resolve
            box.fail = reject
          })
        : other(method, args)
    return box
  }

  beforeEach(async () => {
    vi.resetModules()
    vi.useFakeTimers()
    localStorage.clear()
    sessionStorage.clear()
    for (const key of Object.keys(state.resources)) delete state.resources[key]
    state.calls.length = 0
    state.behavior = async () => ({})
    inbox = await import('@/composables/inbox')
    frappe = await import('frappe-ui')
    for (const fn of Object.values(frappe.toast)) fn.mockClear()
    res = state.resources
    res[URL.unassigned].answer = [orphan(ANA), orphan(BETO)]
    await inbox.reloadUnassigned()
    res[URL.thread].answer = { messages: [{ name: 'WA-1', type: 'Incoming' }] }
    inbox.selectUnassigned(ANA, 'whatsapp')
    await Promise.resolve()
    res[URL.unassigned].submit.mockClear()
  })
  afterEach(() => vi.useRealTimers())

  describe('«Archivar» and «Desarchivar»', () => {
    it('«Archivar» closes the chat and takes its row out at the tap, with «Deshacer»; nothing is read after it', async () => {
      const write = held('.archive_orphan')
      const done = inbox.archiveOrphan('whatsapp', ANA)
      expect(phones(res[URL.unassigned].data)).toEqual([BETO])
      expect(inbox.activeUnassigned.value).toBe(null)
      expect(inbox.mobileView.value).toBe('list')
      const [text, options] = frappe.toast.success.mock.calls.at(-1)
      expect(text).toBe('Archived')
      expect(options.action.label).toBe('Undo')
      // a read that started before the write ended still lists it: it stays off
      res[URL.unassigned].held = true
      const early = inbox.reloadUnassigned()
      await vi.waitFor(() => expect(write.answer).toBeTypeOf('function'))
      expect(sent('.archive_orphan')[0][1]).toEqual({
        channel: 'whatsapp',
        identifier: ANA,
      })
      write.answer({ archived: true })
      await done
      res[URL.unassigned].release([orphan(ANA), orphan(BETO)])
      await early
      expect(phones(res[URL.unassigned].data)).toEqual([BETO])
      await vi.advanceTimersByTimeAsync(3000)
      expect(res[URL.unassigned].submit).toHaveBeenCalledTimes(1)
      expect(res[URL.queue].submit).not.toHaveBeenCalled()
    })

    it('a read that started before «Archivar» and answers after a later read still keeps the row off', async () => {
      res[URL.unassigned].held = true
      const early = inbox.reloadUnassigned()
      const answerEarly = res[URL.unassigned].release
      await inbox.archiveOrphan('whatsapp', ANA)
      const late = inbox.reloadUnassigned()
      res[URL.unassigned].release([orphan(BETO)])
      await late
      answerEarly([orphan(ANA), orphan(BETO)])
      await early
      expect(phones(res[URL.unassigned].data)).toEqual([BETO])
    })

    it('a refused «Archivar» puts the row back in its place and opens the chat again with the reason', async () => {
      state.behavior = async (method) => {
        if (method.endsWith('.archive_orphan'))
          throw failure(403, 'Esa conversación es privada del asistente.')
        return {}
      }
      await inbox.archiveOrphan('whatsapp', ANA)
      expect(phones(res[URL.unassigned].data)).toEqual([ANA, BETO])
      expect(inbox.activeUnassigned.value).toBe(ANA)
      expect(inbox.mobileView.value).toBe('thread')
      expect(inbox.unassignedThread.data.messages).toHaveLength(1)
      expect(frappe.toast.error).toHaveBeenCalledWith(
        'Esa conversación es privada del asistente.',
        { id: 'toast-1', action: undefined },
      )
      expect(sent('.archive_orphan')).toHaveLength(1)
    })

    it('«Deshacer» puts the row and the chat back and sends «Desarchivar», with no second toast', async () => {
      await inbox.archiveOrphan('whatsapp', ANA)
      const [, options] = frappe.toast.success.mock.calls.at(-1)
      frappe.toast.success.mockClear()
      const undone = options.action.onClick()
      expect(phones(res[URL.unassigned].data)).toEqual([ANA, BETO])
      expect(inbox.activeUnassigned.value).toBe(ANA)
      await undone
      expect(sent('.unarchive_orphan')[0][1]).toEqual({
        channel: 'whatsapp',
        identifier: ANA,
      })
      expect(frappe.toast.success).not.toHaveBeenCalled()
      // a read that started between the two writes does not take it away
      expect(phones(res[URL.unassigned].data)).toEqual([ANA, BETO])
    })

    it('«Desarchivar» moves the row from «Archivados» to «Sin asignar» at the tap; a refusal moves it back with the reason', async () => {
      const CARLA = '5216668871590'
      res[URL.archived].answer = [orphan(CARLA)]
      await inbox.reloadArchived()
      inbox.selectUnassigned(CARLA, 'whatsapp', true)
      const write = held('.unarchive_orphan')
      const done = inbox.unarchiveOrphan('whatsapp', CARLA)
      expect(phones(res[URL.archived].data)).toEqual([])
      expect(phones(res[URL.unassigned].data)).toContain(CARLA)
      expect(inbox.activeUnassignedArchived.value).toBe(false)
      await vi.waitFor(() => expect(write.fail).toBeTypeOf('function'))
      write.fail(failure(403, 'Not permitted.'))
      await done
      expect(phones(res[URL.archived].data)).toEqual([CARLA])
      expect(phones(res[URL.unassigned].data)).not.toContain(CARLA)
      expect(inbox.activeUnassignedArchived.value).toBe(true)
      expect(frappe.toast.error.mock.calls.at(-1)[0]).toBe('Not permitted.')
      expect(res[URL.archived].submit).toHaveBeenCalledTimes(1)
    })
  })

  describe('conversions and links', () => {
    const KEY = 'whatsapp:6691268349'
    const answerFor = (name, doctype = 'CRM Deal') => ({
      doctype,
      name,
      reference: { doctype, name },
      repointed: 1,
      queue_row: {
        deal: name,
        name,
        ref_doctype: doctype,
        contact_name: 'Ana López',
        last_message: 'hola',
      },
    })
    beforeEach(async () => {
      res[URL.queue].answer = [
        { name: 'D-1', deal: 'D-1', ref_doctype: 'CRM Deal' },
        { name: 'D-2', deal: 'D-2', ref_doctype: 'CRM Deal' },
      ]
      await inbox.reloadQueue()
      res[URL.queue].submit.mockClear()
    })

    it('«+ Trato» moves the chat to the top of the queue under a provisional name at the tap, and the answer opens the record', async () => {
      const write = held('.assign_unassigned')
      const done = inbox.assignUnassigned(
        ANA,
        'CRM Deal',
        { first_name: 'Ana' },
        'whatsapp',
        { title: 'Ana', draft: { first_name: 'Ana' } },
      )
      const [first] = inbox.queueRows.value
      expect(first).toMatchObject({
        contact_name: 'Ana',
        ref_doctype: 'CRM Deal',
        last_message: 'hola',
      })
      expect(names(inbox.queueRows.value).slice(1)).toEqual(['D-1', 'D-2'])
      expect(phones(res[URL.unassigned].data)).toEqual([BETO])
      // the chat stays open, showing what it becomes, until the answer names it
      expect(inbox.activeUnassigned.value).toBe(ANA)
      expect(inbox.orphanMoving.get(KEY)).toMatchObject({ doctype: 'CRM Deal' })
      // its row opens the chat it came from, never a record that does not exist yet
      inbox.selectDeal(first.name, 'CRM Deal')
      expect(inbox.activeDeal.value).toBe(null)
      expect(inbox.activeUnassigned.value).toBe(ANA)
      // a queue read that started before the answer keeps the new conversation on top
      res[URL.queue].held = true
      const early = inbox.reloadQueue()
      await vi.waitFor(() => expect(write.answer).toBeTypeOf('function'))
      const [, args] = sent('.assign_unassigned')[0]
      expect(args).toMatchObject({
        target_doctype: 'CRM Deal',
        first_name: 'Ana',
        phone: ANA,
      })
      expect(args.request_id).toBeTruthy()
      write.answer(answerFor('CRM-DEAL-9'))
      await done
      expect(names(inbox.queueRows.value)).toEqual(['CRM-DEAL-9', 'D-1', 'D-2'])
      expect(inbox.activeDeal.value).toBe('CRM-DEAL-9')
      expect(inbox.activeUnassigned.value).toBe(null)
      expect(inbox.orphanMoving.size).toBe(0)
      res[URL.queue].held = false
      res[URL.queue].release([
        { name: 'D-1', deal: 'D-1', ref_doctype: 'CRM Deal' },
        { name: 'D-2', deal: 'D-2', ref_doctype: 'CRM Deal' },
      ])
      await early
      expect(names(inbox.queueRows.value)).toEqual(['CRM-DEAL-9', 'D-1', 'D-2'])
      // its own echo reads nothing; neither list is read after the answer
      res[URL.queue].submit.mockClear()
      inbox.onThreadUpdate({ deal: 'CRM-DEAL-9', request_id: args.request_id })
      await vi.advanceTimersByTimeAsync(3000)
      expect(res[URL.queue].submit).not.toHaveBeenCalled()
      expect(res[URL.unassigned].submit).not.toHaveBeenCalled()
    })

    it('on desktop the capture panel waits while its conversion is on its way, and takes taps again after a refusal', async () => {
      const write = held('.assign_unassigned')
      const { default: Workspace } = await import(
        '@/components/doco/inbox/UnassignedWorkspace.vue'
      )
      const root = document.createElement('div')
      document.body.appendChild(root)
      const app = createApp(Workspace)
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      const buttons = () =>
        [...root.querySelectorAll('button')].filter((b) =>
          /^\+ (Crear Trato|Lead|Cliente)$/.test(b.textContent.trim()),
        )
      await nextTick()
      expect(buttons()).toHaveLength(3)
      expect(buttons().some((b) => b.disabled)).toBe(false)
      buttons()[0].click()
      await nextTick()
      // the panel says it is busy, and its buttons dim
      const busy = root.querySelector('[aria-busy="true"]')
      expect(busy?.contains(buttons()[0])).toBe(true)
      expect(buttons().every((b) => b.disabled)).toBe(true)
      // a second tap sends nothing
      buttons()[1].click()
      await vi.waitFor(() => expect(write.fail).toBeTypeOf('function'))
      expect(sent('.assign_unassigned')).toHaveLength(1)
      write.fail(failure(417, 'Falta el valor estimado del trato.'))
      await vi.waitFor(() =>
        expect(root.textContent).toContain(
          'Falta el valor estimado del trato.',
        ),
      )
      expect(root.querySelector('[aria-busy]')).toBe(null)
      expect(buttons().some((b) => b.disabled)).toBe(false)
      app.unmount()
      root.remove()
    })

    it('on narrow desktop the header shows filled «Capturar y convertir», «Archivar» is an icon button, and the 24 h guard drops «lead»', async () => {
      inbox.paneRoom.value = false
      inbox.panelChoice.value = null
      res[URL.thread].answer = {
        messages: [
          {
            name: 'WA-OLD',
            type: 'Incoming',
            creation: '2026-01-01 10:00:00',
          },
        ],
      }
      inbox.selectUnassigned(ANA, 'whatsapp')
      await Promise.resolve()
      const { default: Workspace } = await import(
        '@/components/doco/inbox/UnassignedWorkspace.vue'
      )
      const root = document.createElement('div')
      document.body.appendChild(root)
      const app = createApp(Workspace)
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      await nextTick()

      const capture = root.querySelector('[data-testid="orphan-capture"]')
      expect(capture?.textContent.trim()).toBe('Capturar y convertir')
      expect(capture.className).toContain('bg-[var(--muelle-accent)]')

      const archive = root.querySelector('[data-testid="orphan-archive"]')
      expect(archive?.getAttribute('aria-label')).toBe('Archivar')
      expect(archive?.getAttribute('title')).toBe('Archivar')
      expect(archive?.textContent.trim()).toBe('')

      expect(root.querySelector('[data-testid="wa-window"]')?.textContent).toBe(
        'Pasaron 24 h desde su último mensaje: WhatsApp solo deja mandar una plantilla. Captura al cliente para mandársela.',
      )

      capture.click()
      await nextTick()
      expect(inbox.panelChoice.value).toBe(true)
      expect(inbox.panes.value).toEqual({
        queue: false,
        panel: true,
        fold: true,
      })

      app.unmount()
      root.remove()
    })

    it('a refused conversion brings the chat back to «Sin asignar», and its sheet the fields and the reason', async () => {
      state.behavior = async (method) => {
        if (method.endsWith('.assign_unassigned'))
          throw failure(417, 'Falta el valor estimado del trato.')
        return {}
      }
      await inbox.assignUnassigned(
        ANA,
        'CRM Deal',
        { first_name: 'Ana' },
        'whatsapp',
        { title: 'Ana', draft: { first_name: 'Ana', email: 'a@b.mx' } },
      )
      expect(phones(res[URL.unassigned].data)).toEqual([ANA, BETO])
      expect(names(inbox.queueRows.value)).toEqual(['D-1', 'D-2'])
      expect(inbox.orphanRefusal.value).toMatchObject({
        key: KEY,
        reason: 'Falta el valor estimado del trato.',
      })
      expect(inbox.orphanDrafts.get(KEY)).toEqual({
        first_name: 'Ana',
        email: 'a@b.mx',
      })
      expect(inbox.orphanMoving.size).toBe(0)
      expect(inbox.activeUnassigned.value).toBe(ANA)
      // the open chat's sheet says it; no toast over it
      expect(frappe.toast.error).not.toHaveBeenCalled()
      expect(sent('.assign_unassigned')).toHaveLength(1)
    })

    it('a lost answer whose chat left «Sin asignar» asks again with the same request id and opens the record', async () => {
      let tries = 0
      state.behavior = async (method) => {
        if (method.endsWith('.assign_unassigned')) {
          if (++tries <= 3)
            throw Object.assign(new Error('lost'), { status: 502 })
          return answerFor('CRM-DEAL-9')
        }
        if (method.endsWith('.get_unassigned_thread')) return { messages: [] }
        return {}
      }
      const done = inbox.assignUnassigned(ANA, 'CRM Deal', {}, 'whatsapp', {
        title: 'Ana',
      })
      await vi.advanceTimersByTimeAsync(6000)
      await done
      const ids = sent('.assign_unassigned').map(([, a]) => a.request_id)
      expect(ids).toHaveLength(4)
      expect(new Set(ids).size).toBe(1)
      expect(sent('.get_unassigned_thread')).toHaveLength(1)
      expect(inbox.activeDeal.value).toBe('CRM-DEAL-9')
      expect(phones(res[URL.unassigned].data)).toEqual([BETO])
      expect(inbox.orphanRefusal.value).toBe(null)
    })

    it('«Vincular» to an existing deal brings that conversation to the top at the tap', async () => {
      const write = held('.assign_unassigned')
      const done = inbox.linkUnassignedToExisting(
        ANA,
        'CRM Deal',
        'D-2',
        'whatsapp',
        { title: 'Ana López' },
      )
      expect(names(inbox.queueRows.value)).toEqual(['D-2', 'D-1'])
      expect(phones(res[URL.unassigned].data)).toEqual([BETO])
      await vi.waitFor(() => expect(write.fail).toBeTypeOf('function'))
      expect(sent('.assign_unassigned')[0][1]).toMatchObject({
        reference_doctype: 'CRM Deal',
        reference_name: 'D-2',
        phone: ANA,
      })
      // refused: the deal goes back to its place and the chat to «Sin asignar»
      write.fail(failure(403, 'Sin permiso para editar CRM Deal.'))
      await done
      expect(names(inbox.queueRows.value)).toEqual(['D-1', 'D-2'])
      expect(phones(res[URL.unassigned].data)).toEqual([ANA, BETO])
      expect(inbox.orphanRefusal.value.reason).toBe(
        'Sin permiso para editar CRM Deal.',
      )
    })

    it('«+ Cliente» keeps the chat in «Sin asignar» with the person’s name and «Contacto» at the tap', async () => {
      const write = held('.assign_unassigned')
      const done = inbox.assignUnassigned(
        ANA,
        'Customer',
        { first_name: 'Ana', customer: {} },
        'whatsapp',
        { title: 'Ana' },
      )
      const [row] = res[URL.unassigned].data
      expect(row).toMatchObject({ registered: true, contact_name: 'Ana' })
      expect(inbox.unassignedThread.data.contact).toMatchObject({ name: 'Ana' })
      expect(names(inbox.queueRows.value)).toEqual(['D-1', 'D-2'])
      await vi.waitFor(() => expect(write.answer).toBeTypeOf('function'))
      write.answer({
        doctype: 'Customer',
        name: 'Ana',
        reference: { doctype: 'Contact', name: 'CONT-7' },
        kept_unassigned: true,
        contact: 'CONT-7',
        queue_row: null,
      })
      await done
      expect(inbox.unassignedThread.data.contact.contact).toBe('CONT-7')
      expect(res[URL.unassigned].data[0].contact).toBe('CONT-7')
      expect(inbox.activeUnassigned.value).toBe(ANA)
      expect(res[URL.unassigned].submit).not.toHaveBeenCalled()
    })
  })

  describe('a Messenger reply without a record', () => {
    const PSID = '7788990011'
    beforeEach(async () => {
      res[URL.thread].answer = {
        messages: [{ id: 'MM-1', direction: 'in', content: 'hola' }],
      }
      inbox.selectUnassigned(PSID, 'messenger')
      await Promise.resolve()
    })

    it('shows the bubble at the tap and lets it go when the thread shows the row; no list is read', async () => {
      const write = held('.send_unassigned_messenger')
      const done = inbox.sendUnassignedMessenger('¿Qué modelo es?')
      const shown = inbox.pendingOrphanSends(
        PSID,
        inbox.unassignedThread.data.messages,
      )
      expect(shown).toHaveLength(1)
      expect(shown[0]).toMatchObject({
        _optimistic: true,
        direction: 'out',
        content: '¿Qué modelo es?',
      })
      await vi.waitFor(() => expect(write.answer).toBeTypeOf('function'))
      res[URL.thread].answer = {
        messages: [
          { id: 'MM-1', direction: 'in', content: 'hola' },
          { id: 'MM-2', direction: 'out', content: '¿Qué modelo es?' },
        ],
      }
      write.answer({ name: 'MM-2', psid: PSID })
      await done
      await nextTick()
      expect(inbox.orphanSends.has(PSID)).toBe(false)
      // its own realtime echo reads the thread only
      res[URL.thread].submit.mockClear()
      inbox.onMessengerInbound({ psid: PSID, direction: 'Outgoing' })
      expect(res[URL.thread].submit).toHaveBeenCalledTimes(1)
      expect(res[URL.unassigned].submit).not.toHaveBeenCalled()
      expect(res[URL.queue].submit).not.toHaveBeenCalled()
      // a customer's message reads the lists
      inbox.onMessengerInbound({ psid: PSID, direction: 'Incoming' })
      expect(res[URL.unassigned].submit).toHaveBeenCalledTimes(1)
    })

    it('a refused reply drops the bubble and rejects with the reason', async () => {
      state.behavior = async (method) => {
        if (method.endsWith('.send_unassigned_messenger'))
          throw failure(417, 'Pasaron más de 7 días.')
        return {}
      }
      await expect(inbox.sendUnassignedMessenger('hola')).rejects.toMatchObject(
        { messages: ['Pasaron más de 7 días.'] },
      )
      expect(inbox.orphanSends.has(PSID)).toBe(false)
      expect(sent('.send_unassigned_messenger')).toHaveLength(1)
    })
  })
})

describe('OrphanContactPanel at the tap', () => {
  let fetches
  const task = {
    name: 'TODO-1',
    modified: '2026-12-19 10:00:00',
    status: 'Open',
    date: '2026-12-20',
    description: 'Llamar para la pantalla',
  }
  const record = {
    capabilities: {
      notes: { create: true },
      followups: { create: true },
    },
    notes: { rows: [] },
    followups: { rows: [task] },
  }
  beforeEach(() => {
    vi.resetModules()
    fetches = []
    globalThis.fetch = vi.fn(async (url, init) => {
      const method = String(url).split('doco.contactos.api.')[1]
      const body = init?.body ? JSON.parse(init.body) : {}
      fetches.push({ method, body })
      const answers = {
        get_record: record,
        update_followup: { rows: [{ ...task, status: 'Closed' }] },
        add_note: {
          rows: [
            {
              name: 'CMT-1',
              content: body.payload?.content,
              comment_by: 'karla@doco.mx',
              creation: '2026-12-19 10:01:00',
            },
          ],
        },
      }
      // the note's answer waits for the test
      if (method === 'add_note')
        return new Promise((resolve) => {
          fetches.at(-1).answer = () =>
            resolve({
              ok: true,
              json: async () => ({ message: answers.add_note }),
            })
        })
      return { ok: true, json: async () => ({ message: answers[method] }) }
    })
  })
  afterEach(() => {
    delete globalThis.fetch
  })

  async function mountPanel() {
    const { default: Panel } = await import(
      '@/components/doco/inbox/OrphanContactPanel.vue'
    )
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      render: () =>
        h(Panel, { contact: { contact: 'CONT-7', name: 'Ana López' } }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.use(
      createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/', component: { render: () => null } },
          {
            path: '/contactos/:source/:name',
            name: 'Contacto',
            component: { render: () => null },
          },
        ],
      }),
    )
    app.mount(root)
    await vi.waitFor(() => expect(root.textContent).toContain('Llamar'))
    return root
  }

  it('«Hecho» takes the follow-up out at once with «Deshacer»; a note shows while it saves', async () => {
    const frappe = await import('frappe-ui')
    frappe.toast.success.mockClear()
    const root = await mountPanel()
    const hecho = [...root.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === 'Hecho',
    )
    hecho.click()
    await nextTick()
    expect(root.textContent).not.toContain('Llamar para la pantalla')
    const [text, options] = frappe.toast.success.mock.calls.at(-1)
    expect(text).toBe('Pendiente hecho')
    expect(options.action.label).toBe('Deshacer')
    await vi.waitFor(() =>
      expect(fetches.some((f) => f.method === 'update_followup')).toBe(true),
    )

    const box = root.querySelector('textarea')
    box.value = 'Es técnico, no compra'
    box.dispatchEvent(new Event('input'))
    await nextTick()
    const guardar = [...root.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === 'Guardar',
    )
    guardar.click()
    await nextTick()
    const pending = root.querySelector('[data-pending]')
    expect(pending.textContent).toContain('Es técnico, no compra')
    expect(pending.textContent).toContain('Saving…')
    expect(box.value).toBe('')
    const note = await vi.waitFor(() => {
      const f = fetches.find((x) => x.method === 'add_note')
      expect(f?.answer).toBeTypeOf('function')
      return f
    })
    expect(note.body.payload).toEqual({
      source: 'contact',
      name: 'CONT-7',
      content: 'Es técnico, no compra',
    })
    note.answer()
    await vi.waitFor(() =>
      expect(root.querySelector('[data-pending]')).toBe(null),
    )
    expect(root.textContent).toContain('Es técnico, no compra')
    expect(root.textContent).toContain('karla@doco.mx')
  })
})
