// «Importar de Intercom o Freshdesk» (/crm/contactos/importar/historial) and
// a contact's «Historial importado»: pick where the file comes from and the
// file, see what it holds, import, follow it; then read what was said. The
// helpers, then the page and the tab as a manager uses them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import {
  conversationStatus,
  fileProblem,
  importStatus,
  nothingNew,
  reviewLines,
  summaryLines,
} from '@/components/importar/historial'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  upload: vi.fn(),
  phone: null,
}))
vi.mock('frappe-ui', async () => ({
  ...(await (await import('./helpers/frappeUi.js')).frappeUi(['call'])),
  call: (...args) => state.call(...args),
}))
vi.mock('@/composables/breakpoint', async (importOriginal) => {
  const { ref } = await import('vue')
  state.phone = ref(false)
  return { ...(await importOriginal()), isMobile: state.phone }
})
vi.mock('@/components/importar/importar', async (importOriginal) => ({
  ...(await importOriginal()),
  uploadSheet: (...args) => state.upload(...args),
}))

import ImportarHistorial from '@/pages/ImportarHistorial.vue'
import ContactHistoryTab from '@/components/doco/contact/ContactHistoryTab.vue'

const API = 'doco_marketing.api.history_import.'
const CONTACT = 'doco_marketing.api.contact360.'
const OPTIONS = {
  allowed: true,
  sources: ['Intercom', 'Freshdesk'],
  limit_mb: 10,
  limit_contacts: 20000,
  limit_conversations: 5000,
  recent: [],
}
const REVIEW = {
  ok: true,
  file: 'file-1',
  file_name: 'conversaciones.json',
  source: 'Freshdesk',
  kind: 'Conversations',
  contacts: 0,
  conversations: 2,
  messages: 7,
  skipped: 1,
  skipped_rows: [{ row: 3, reason: 'La conversación no trae su número.' }],
  notes: [],
  samples: [{ title: 'No carga', line: 'Dora Paz', messages: 4 }],
}
const row = (over = {}) => ({
  name: 'imp-1',
  source: 'Freshdesk',
  kind: 'Conversations',
  file_name: 'conversaciones.json',
  status: 'Queued',
  finished: false,
  failure: '',
  started_at: '2026-12-13 10:00:00',
  contacts_new: 0,
  contacts_matched: 0,
  conversations_new: 0,
  conversations_known: 0,
  messages_new: 0,
  rows_skipped: 0,
  skipped_rows: [],
  notes: [],
  ...over,
})

let app = null
let root = null
const flush = async () => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
const $ = (selector) => root.querySelector(selector)
const calls = (method) =>
  state.call.mock.calls.filter(([name]) => name === method)
const file = (name = 'conversaciones.json', size = 100) =>
  Object.defineProperty(new File(['x'], name), 'size', { value: size })

async function mount(component, props = {}) {
  const page = { render: () => h('p', 'page') }
  const router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      { path: '/', component: { render: () => h(component, props) } },
      { path: '/contactos', name: 'Contactos', component: page },
    ],
  })
  router.push('/')
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ render: () => h(RouterView) })
  app.use(router)
  app.config.globalProperties.__ = (text, values) =>
    String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  app.mount(root)
  await flush()
}

function pick(picked) {
  const input = $('[data-historial-archivo]')
  Object.defineProperty(input, 'files', { value: [picked], configurable: true })
  input.dispatchEvent(new Event('change'))
}

beforeEach(() => {
  state.call.mockReset()
  state.upload.mockReset()
  state.upload.mockResolvedValue('file-1')
  state.phone.value = false
})
afterEach(() => {
  vi.useRealTimers()
  app?.unmount()
  root?.remove()
  app = root = null
})

describe('importar historial', () => {
  describe('the words', () => {
    it('a reviewed file reads as what it holds, one in the singular', () => {
      expect(
        reviewLines({ contacts: 1200, conversations: 0, messages: 0 }),
      ).toEqual([`${(1200).toLocaleString()} contacts`])
      expect(
        reviewLines({ contacts: 0, conversations: 1, messages: 1 }),
      ).toEqual(['1 conversation', '1 message'])
      expect(reviewLines(null)).toEqual([])
    })

    it('a finished import says what it brought and what was already there', () => {
      expect(
        summaryLines(
          row({
            contacts_new: 2,
            contacts_matched: 1,
            conversations_new: 1,
            conversations_known: 3,
            messages_new: 9,
            rows_skipped: 1,
          }),
        ),
      ).toEqual([
        '2 new contacts',
        '1 contact was already in Muelle',
        '1 new conversation',
        '3 conversations were already imported',
        '9 new messages',
      ])
      expect(summaryLines(row())).toEqual([])
    })

    it('a second import of the same file is «nothing new»', () => {
      expect(nothingNew(row({ status: 'Done', conversations_known: 2 }))).toBe(
        true,
      )
      expect(nothingNew(row({ status: 'Done', messages_new: 1 }))).toBe(false)
      expect(nothingNew(row({ status: 'Running' }))).toBe(false)
    })

    it('states are words with a tone, never the stored code', () => {
      expect(importStatus(row({ status: 'Running' }))).toEqual({
        label: 'Importing',
        tone: 'info',
      })
      expect(importStatus(row({ status: 'Failed' })).tone).toBe('danger')
      expect(conversationStatus('closed')).toEqual({
        label: 'Closed',
        tone: 'neutral',
      })
      expect(conversationStatus('')).toBeNull()
    })

    it('a file of another kind or too big is not sent', () => {
      expect(fileProblem(file('clientes.xlsx'), 10)).toBe(
        'Choose the file you exported from Intercom or Freshdesk.',
      )
      expect(fileProblem(file('c.json', 11 * 1024 * 1024), 10)).toBe(
        'The file is larger than 10 MB.',
      )
      expect(fileProblem(file('c.csv'), 10)).toBe('')
    })
  })

  describe('the page', () => {
    it('who may not import reads why and gets no file field', async () => {
      state.call.mockResolvedValue({
        allowed: false,
        reason: 'Solo el dueño o un gerente importa.',
      })
      await mount(ImportarHistorial)
      expect($('[data-historial-sin-permiso]').textContent).toContain(
        'Solo el dueño o un gerente importa.',
      )
      expect($('[data-historial-archivo]')).toBeNull()
    })

    it('a picked file is uploaded, reviewed and shown before anything is imported', async () => {
      state.call.mockImplementation((method) =>
        Promise.resolve(method === API + 'review' ? REVIEW : OPTIONS),
      )
      await mount(ImportarHistorial)
      root
        .querySelectorAll('[role="radio"], [role="tab"], button')
        .forEach((b) => b.textContent.trim() === 'Freshdesk' && b.click())
      await flush()
      pick(file())
      await flush()
      expect(state.upload).toHaveBeenCalledTimes(1)
      expect(calls(API + 'review')).toEqual([
        [API + 'review', { source: 'Freshdesk', file: 'file-1' }],
      ])
      expect(calls(API + 'start')).toEqual([])
      const review = $('[data-historial-revision]')
      expect(review.textContent).toContain('conversaciones.json')
      expect(
        [...$('[data-historial-contenido]').children].map((li) =>
          li.textContent.trim(),
        ),
      ).toEqual(['2 conversations', '7 messages'])
      expect(review.textContent).toContain('No carga')
      expect($('[data-historial-fuera]').textContent).toContain('Row 3')
      expect($('[data-historial-fuera]').textContent).toContain(
        'La conversación no trae su número.',
      )
    })

    it('a file the server refuses says why and stays on the start', async () => {
      state.call.mockImplementation((method) =>
        Promise.resolve(
          method === API + 'review'
            ? { ok: false, problem: 'Esto no parece una exportación.' }
            : OPTIONS,
        ),
      )
      await mount(ImportarHistorial)
      pick(file('precios.csv'))
      await flush()
      expect($('[data-historial-problema]').textContent).toContain(
        'Esto no parece una exportación.',
      )
      expect($('[data-historial-revision]')).toBeNull()
      // A file of another kind never leaves the browser.
      pick(file('fotos.zip'))
      await flush()
      expect(state.upload).toHaveBeenCalledTimes(1)
    })

    it('«Importar» starts it once, follows it and ends on what it did', async () => {
      vi.useFakeTimers()
      const answers = [
        row({ status: 'Running' }),
        row({
          status: 'Done',
          finished: true,
          conversations_new: 2,
          messages_new: 7,
          rows_skipped: 1,
          skipped_rows: REVIEW.skipped_rows,
        }),
      ]
      state.call.mockImplementation((method) => {
        if (method === API + 'review') return Promise.resolve(REVIEW)
        if (method === API + 'start')
          return Promise.resolve({ ok: true, import: row() })
        if (method === API + 'status') return Promise.resolve(answers.shift())
        return Promise.resolve(OPTIONS)
      })
      await mount(ImportarHistorial)
      pick(file())
      await flush()
      const go = $('[data-historial-importar]')
      go.click()
      go.click()
      await flush()
      expect(calls(API + 'start')).toEqual([
        [API + 'start', { source: 'Freshdesk', file: 'file-1' }],
      ])
      expect($('[data-historial-estado]').textContent).toContain(
        'Importing «conversaciones.json»…',
      )
      await vi.advanceTimersByTimeAsync(2000)
      await flush()
      expect($('[data-historial-resumen]')).toBeNull()
      await vi.advanceTimersByTimeAsync(2000)
      await flush()
      expect($('[data-historial-resumen]').textContent.trim()).toBe(
        'Import finished',
      )
      expect(
        [...$('[data-historial-lineas]').children].map((li) =>
          li.textContent.trim(),
        ),
      ).toEqual(['2 new conversations', '7 new messages'])
      // What it left out is said once, with each row's reason.
      expect($('[data-historial-fuera]').textContent).toContain(
        'Rows left out (1)',
      )
      // Finished: nothing asks again.
      await vi.advanceTimersByTimeAsync(10000)
      expect(calls(API + 'status')).toHaveLength(2)
    })

    it('the same file again ends on «nothing new»', async () => {
      state.call.mockResolvedValue({
        ...OPTIONS,
        recent: [
          row({
            status: 'Done',
            finished: true,
            conversations_known: 2,
          }),
        ],
      })
      await mount(ImportarHistorial)
      $('[data-importacion="imp-1"]').click()
      await flush()
      expect($('[data-historial-nada-nuevo]')).not.toBeNull()
      expect(
        [...$('[data-historial-lineas]').children].map((li) =>
          li.textContent.trim(),
        ),
      ).toEqual(['2 conversations were already imported'])
    })

    it('an import still running when the page opens is followed, and one that stopped says why', async () => {
      vi.useFakeTimers()
      state.call.mockImplementation((method) =>
        Promise.resolve(
          method === API + 'status'
            ? row({
                status: 'Failed',
                finished: true,
                failure: 'La importación se detuvo.',
              })
            : { ...OPTIONS, recent: [row({ status: 'Running' })] },
        ),
      )
      await mount(ImportarHistorial)
      expect($('[data-historial-estado]').textContent).toContain('Importing')
      // Nobody is held on an import that runs: another file can be chosen.
      $('[data-historial-otro]').click()
      await flush()
      expect($('[data-historial-inicio]')).not.toBeNull()
      expect($('[data-historial-estado]')).toBeNull()
      $('[data-importacion="imp-1"]').click()
      await flush()
      await vi.advanceTimersByTimeAsync(2000)
      await flush()
      expect($('[data-historial-resumen]').textContent.trim()).toBe(
        'The import stopped',
      )
      expect($('[data-historial-estado]').textContent).toContain(
        'La importación se detuvo.',
      )
    })
  })

  describe('historial importado', () => {
    const HOSTILE = '<img src=x onerror="window.hacked = 1"><b>Hola</b>'
    const THREAD = {
      name: 'conv-1',
      subject: 'Pantalla rota',
      messages: [
        {
          name: 'm1',
          direction: 'Incoming',
          author_name: 'Ana López',
          sent_at: '2025-11-14 10:00:00',
          text: HOSTILE,
        },
        {
          name: 'm2',
          direction: 'Outgoing',
          author_name: 'Carla',
          sent_at: '2025-11-14 10:10:00',
          text: 'Tráela mañana',
        },
        {
          name: 'm3',
          direction: 'Note',
          author_name: 'Carla',
          sent_at: null,
          text: 'Cliente frecuente',
        },
      ],
    }

    it('lists the contact’s conversations and opens one as plain text', async () => {
      state.call.mockImplementation((method) =>
        Promise.resolve(
          method === CONTACT + 'get_contact_history'
            ? {
                conversations: [
                  {
                    name: 'conv-1',
                    source: 'Intercom',
                    subject: 'Pantalla rota',
                    status: 'closed',
                    started_at: '2025-11-14 10:00:00',
                    last_message_at: '2025-11-14 10:10:00',
                    message_count: 3,
                  },
                  {
                    name: 'conv-2',
                    source: 'Intercom',
                    subject: '',
                    status: '',
                    started_at: null,
                    last_message_at: null,
                    message_count: 0,
                  },
                ],
              }
            : THREAD,
        ),
      )
      await mount(ContactHistoryTab, { docname: 'Ana López' })
      expect(calls(CONTACT + 'get_contact_history')).toEqual([
        [CONTACT + 'get_contact_history', { contact: 'Ana López' }],
      ])
      const first = $('[data-conversacion="conv-1"]')
      expect(first.textContent).toContain('Pantalla rota')
      expect(first.textContent).toContain('3 messages')
      expect(first.textContent).toContain('Closed')
      expect($('[data-conversacion="conv-2"]').textContent).toContain(
        'Conversation',
      )
      first.click()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-historial-mensajes]'),
        ).not.toBeNull(),
      )
      expect(calls(CONTACT + 'get_contact_history_thread')).toEqual([
        [
          CONTACT + 'get_contact_history_thread',
          { contact: 'Ana López', conversation: 'conv-1' },
        ],
      ])
      const items = [
        ...document.querySelectorAll('[data-historial-mensajes] > li'),
      ]
      expect(items.map((li) => li.dataset.sentido)).toEqual([
        'Incoming',
        'Outgoing',
        'Note',
      ])
      // What the export said is shown as text: no element comes out of it.
      expect(items[0].querySelector('p').textContent).toBe(HOSTILE)
      expect(items[0].querySelector('img, b')).toBeNull()
      expect(window.hacked).toBeUndefined()
      expect(items[2].textContent).toContain('Internal note')
    })

    it('a contact without imported conversations says so', async () => {
      state.call.mockResolvedValue({ conversations: [] })
      await mount(ContactHistoryTab, { docname: 'Beto' })
      expect($('[data-historial-vacio]')).not.toBeNull()
    })
  })
})
