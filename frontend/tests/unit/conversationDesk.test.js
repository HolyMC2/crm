import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import {
  collectFileNames,
  collectFileUrls,
  emailSaveArgs,
  isWhatsappAttachment,
  isWhatsappInboxMessage,
  mergeSavedMap,
  savedAttachmentsArgs,
  whatsappSaveArgs,
} from '../../src/composables/useConversationArchivos.js'
import {
  linksIn,
  splitConversationMedia,
} from '@/composables/conversationMedia'
import { createApp, h, nextTick } from 'vue'
import Inbox from '@/pages/Inbox.vue'
import { addonAvailable } from '@/utils/crmCapabilities'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'createResource',
    'getCachedResource',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

const context = vi.hoisted(() => ({ route: { query: {} }, replace: vi.fn() }))

vi.mock('vue-router', () => ({
  useRoute: () => context.route,
  useRouter: () => ({ replace: context.replace }),
}))

vi.mock('@/utils/crmCapabilities', async () => ({
  addonAvailable: (await import('vue')).ref(false),
}))

vi.mock('@/components/Inbox/ConversationWorkspace.vue', async () => ({
  __esModule: true,
  default: {
    emits: ['pending'],
    setup(_, { emit }) {
      return () =>
        h(
          'button',
          { 'data-native': '', onClick: () => emit('pending', true) },
          'Native conversation',
        )
    },
  },
}))

vi.mock('@/components/Inbox/ConversationLegacyWorkspace.vue', () => ({
  __esModule: true,
  default: { template: '<div data-legacy>Existing deal workspace</div>' },
}))

describe('conversationDesk', () => {
  const source = readFileSync(
    resolve(
      process.cwd(),
      '../crm/fcrm/page/customer_conversations/customer_conversations.js',
    ),
    'utf8',
  )

  const roots = []

  afterEach(() => {
    roots.splice(0).forEach((root) => root.remove())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const account = {
    provider: 'WhatsApp',
    account_id: '123',
    label: 'Fictional account',
  }

  const doc = {
    name: 'a'.repeat(64),
    ...account,
    peer_id: '5215550100000',
    generation: 1,
    control_state: 'Human',
    allowed_actions: ['take'],
  }

  function mount(rpc) {
    const root = document.createElement('div')
    document.body.append(root)
    roots.push(root)
    const frappe = {
      pages: { 'customer-conversations': {} },
      session: { user: 'one@example.invalid' },
      call: vi.fn(rpc),
      ui: { make_app_page: () => ({ main: root }) },
    }
    new Function('frappe', source)(frappe)
    frappe.pages['customer-conversations'].on_page_load(root)
    return { page: root.customer_conversations, root, frappe }
  }

  const response = (method) => {
    if (method.endsWith('list_intents')) return []
    if (method.endsWith('list_accounts')) return { accounts: [account] }
    if (method.endsWith('list_threads'))
      return {
        items: [{ ...doc, preview: '<script>queue</script>' }],
        next_cursor: null,
      }
    if (method.endsWith('get_history'))
      return {
        conversation: doc,
        messages: [
          {
            id: 'one',
            content: '<img src=x onerror="alert(1)">',
            timestamp: '2026-01-01',
          },
        ],
        next_cursor: null,
      }
    return doc
  }

  describe('native Desk customer page', () => {
    it('retains the same UUID when the request explicitly reports database contention', async () => {
      let first = true
      const { page, frappe } = mount(async ({ method }) => {
        if (method.endsWith('queue_message')) {
          if (first) {
            first = false
            throw { exc_type: 'ReplyRequestPending', status: 409 }
          }
          return { message: { name: 'accepted-on-recheck', state: 'Queued' } }
        }
        return { message: response(method) }
      })
      await page.load()
      await page.select(doc)
      page.doc = {
        ...doc,
        provider: 'Webchat',
        human_owner: frappe.session.user,
        send_available: true,
        allowed_actions: ['release'],
      }
      page.draft = 'Keep this request'
      await page.queueReply()
      const original = structuredClone(page.replyPending)
      expect(original.payload.text).toBe('Keep this request')
      await page.queueReply()
      expect(
        frappe.call.mock.calls
          .filter(([args]) => args.method.endsWith('queue_message'))
          .map(([args]) => args.args),
      ).toEqual([original, original])
      expect(page.replyPending).toBeNull()
    })
    it('replies to Webchat through the same outbox and preserves a draft while refreshing history', async () => {
      const web = {
        ...doc,
        provider: 'Webchat',
        display_name: 'Visitante ABCDEF12',
        human_owner: 'one@example.invalid',
        allowed_actions: ['release'],
        send_available: true,
      }
      const row = {
        name: 'intent-web',
        state: 'Accepted',
        text: 'Respuesta',
        can_cancel: false,
      }
      const { page, root, frappe } = mount(async ({ method }) => ({
        message: method.endsWith('get_history')
          ? { conversation: web, messages: [], next_cursor: null }
          : method.endsWith('list_intents')
            ? [row]
            : method.endsWith('queue_message')
              ? row
              : response(method),
      }))
      await page.load()
      await page.select(web)
      expect(root.querySelector('textarea').maxLength).toBe(2000)
      expect(root.textContent).toContain('Visitante ABCDEF12')
      expect(root.textContent).toContain('Disponible en la conversación')
      expect(root.textContent).not.toContain('Aceptado por WhatsApp')
      page.draft = 'Respuesta'
      await page.history(web.name)
      expect(page.draft).toBe('Respuesta')
      await page.queueReply()
      expect(
        frappe.call.mock.calls.find(([args]) =>
          args.method.endsWith('queue_message'),
        )[0].args.payload,
      ).toEqual({ type: 'text', text: 'Respuesta' })
      expect(page.draft).toBe('')
    })

    it('consumes an exact authorized route account instead of selecting the first account', async () => {
      const requested = {
        ...account,
        account_id: '456',
        label: 'Requested account',
      }
      const { page, frappe } = mount(async ({ method }) => ({
        message: method.endsWith('list_accounts')
          ? { accounts: [account, requested] }
          : response(method),
      }))
      frappe.route_options = { provider: 'WhatsApp', account_id: '456' }
      await page.load()
      expect(page.account).toEqual(requested)
      expect(frappe.route_options).toBeNull()
      expect(
        frappe.call.mock.calls.find(([args]) =>
          args.method.endsWith('list_threads'),
        )[0].args.account_id,
      ).toBe('456')
    })
    it.each([
      { provider: 'WhatsApp', account_id: 'denied' },
      { provider: 'Instagram', account_id: '123' },
      { provider: 'WhatsApp' },
    ])(
      'does not fall back to another account when route scope is unavailable: %j',
      async (requested) => {
        const { page, root, frappe } = mount(async ({ method }) => ({
          message: response(method),
        }))
        frappe.route_options = requested
        await page.load()
        expect(page.account).toBeUndefined()
        expect(page.items).toEqual([])
        expect(root.textContent).toContain(
          'La cuenta solicitada no está disponible',
        )
        expect(root.querySelector('select').value).toBe('')
        expect(frappe.route_options).toBeNull()
        expect(
          frappe.call.mock.calls.some(([args]) =>
            args.method.endsWith('list_threads'),
          ),
        ).toBe(false)
      },
    )
    it('walks exact account list to history/control and CRM deep link with inert text', async () => {
      const { page, root, frappe } = mount(async ({ method }) => ({
        message: response(method),
      }))
      await page.load()
      await page.select(doc)
      expect(root.textContent).toContain('123')
      expect(root.textContent).toContain('5215550100000')
      expect(root.textContent).toContain('<img src=x onerror="alert(1)">')
      expect(root.querySelector('img, script, textarea')).toBeNull()
      expect(root.querySelector('a').getAttribute('href')).toBe(
        '/crm/inbox?conversation=' + doc.name,
      )
      expect(
        frappe.call.mock.calls.some(([args]) =>
          /send_message|enqueue|set_value/.test(args.method),
        ),
      ).toBe(false)
    })
    it('keeps the same command after response loss and blocks account refresh until resolved', async () => {
      let fail = true
      const { page, frappe } = mount(async ({ method }) => {
        if (method.endsWith('apply_control') && fail)
          throw new TypeError('Lost response')
        return { message: response(method) }
      })
      await page.load()
      await page.select(doc)
      await page.control('take', null, 'Reason')
      const before = { ...page.pending },
        count = frappe.call.mock.calls.length
      await page.load()
      expect(frappe.call.mock.calls).toHaveLength(count)
      fail = false
      await page.control()
      const commands = frappe.call.mock.calls.filter(([args]) =>
        args.method.endsWith('apply_control'),
      )
      expect(commands[0][0].args).toEqual(before)
      expect(commands[1][0].args).toEqual(before)
      expect(page.pending).toBeNull()
    })
    it('refreshes Webchat in the background without frappe.call, so a failed round opens no dialog', async () => {
      vi.useFakeTimers()
      const webAccount = { ...account, provider: 'Webchat' }
      const web = { ...doc, provider: 'Webchat' }
      const reply = (method) =>
        method.endsWith('list_accounts')
          ? { accounts: [webAccount] }
          : method.endsWith('get_history')
            ? { conversation: web, messages: [], next_cursor: null }
            : response(method)
      const { page, root, frappe } = mount(async ({ method }) => ({
        message: reply(method),
      }))
      frappe.get_route = () => ['customer-conversations']
      frappe.csrf_token = 'csrf'
      let down = false
      const fetch = vi.fn(async (url) =>
        down
          ? { ok: false, status: 502, json: async () => JSON.parse('<html>') }
          : {
              ok: true,
              status: 200,
              json: async () => ({
                message: reply(url.replace('/api/method/', '')),
              }),
            },
      )
      vi.stubGlobal('fetch', fetch)
      await page.load()
      await page.select(web)
      const count = frappe.call.mock.calls.length
      page.startRefresh()
      await vi.advanceTimersByTimeAsync(15000)
      expect(fetch.mock.calls.map(([url]) => url.split('.').at(-1))).toEqual([
        'list_threads',
        'get_history',
        'list_intents',
      ])
      const [, init] = fetch.mock.calls[0]
      expect(init.method).toBe('POST')
      expect(init.headers['X-Frappe-CSRF-Token']).toBe('csrf')
      expect(init.body.get('account_id')).toBe('123')
      expect(init.body.has('cursor')).toBe(false)
      down = true
      await vi.advanceTimersByTimeAsync(15000)
      page.stopRefresh()
      expect(frappe.call.mock.calls).toHaveLength(count)
      expect(root.textContent).toContain('Actualiza para comprobar tu acceso')
    })
    it('discards a response when the authenticated actor changes', async () => {
      let resolve
      const { page, root, frappe } = mount(
        () =>
          new Promise((done) => {
            resolve = done
          }),
      )
      const loading = page.load()
      frappe.session.user = 'two@example.invalid'
      resolve({ message: { accounts: [account] } })
      await loading
      expect(page.accounts).toEqual([])
      expect(root.textContent).not.toContain(account.label)
    })
    it('reuses the same reply UUID/body after response loss and shows the durable row', async () => {
      let fail = true
      const row = {
        name: 'intent1',
        state: 'Queued',
        text: 'Frozen reply',
        can_cancel: true,
        actor_user: 'one@example.invalid',
        conversation_generation: 1,
      }
      const { page, frappe, root } = mount(async ({ method }) => {
        if (method.endsWith('queue_message')) {
          if (fail) throw new TypeError('Lost response')
          return { message: row }
        }
        if (method.endsWith('list_intents'))
          return { message: fail ? [] : [row] }
        return { message: response(method) }
      })
      await page.load()
      await page.select(doc)
      page.doc = {
        ...doc,
        human_owner: frappe.session.user,
        send_available: true,
        allowed_actions: ['release'],
      }
      page.draft = 'Frozen reply'
      await page.queueReply()
      const command = structuredClone(page.replyPending)
      expect(root.querySelector('textarea').disabled).toBe(true)
      page.draft = 'Must not replace frozen request'
      fail = false
      await page.queueReply()
      const calls = frappe.call.mock.calls.filter(([args]) =>
        args.method.endsWith('queue_message'),
      )
      expect(calls[0][0].args).toEqual(command)
      expect(calls[1][0].args).toEqual(command)
      expect(root.textContent).toContain('En cola')
      expect(page.replyPending).toBeNull()
    })
    it('never retries or cancels Unknown and only reads after an uncertain retry response', async () => {
      let state = 'Failed'
      const row = () => ({
        name: 'intent1',
        state,
        text: '<script>inert</script>',
        can_retry: true,
        can_cancel: true,
        actor_user: 'one@example.invalid',
        conversation_generation: 1,
      })
      const { page, root, frappe } = mount(async ({ method }) => {
        if (method.endsWith('retry_intent')) {
          state = 'Unknown'
          throw new TypeError('Lost response')
        }
        if (method.endsWith('get_intent')) return { message: row() }
        if (method.endsWith('list_intents')) return { message: [row()] }
        return { message: response(method) }
      })
      await page.load()
      await page.select(doc)
      page.doc = {
        ...doc,
        human_owner: frappe.session.user,
        allowed_actions: ['release'],
      }
      await page.changeIntent('retry', row())
      await page.reconcileIntent()
      expect(root.textContent).toContain('Resultado incierto')
      expect(root.querySelector('script')).toBeNull()
      expect(root.textContent).not.toContain('Reintentar envío')
      expect(root.textContent).not.toContain('Cancelar envío')
      expect(
        frappe.call.mock.calls.filter(([args]) =>
          args.method.endsWith('retry_intent'),
        ),
      ).toHaveLength(1)
      expect(
        frappe.call.mock.calls.filter(([args]) =>
          args.method.endsWith('get_intent'),
        ),
      ).toHaveLength(1)
    })
  })
})

describe('conversationArchivos', () => {
  describe('save_attachment args', () => {
    it('builds WhatsApp args from the message name and attach URL', () => {
      expect(
        whatsappSaveArgs({ name: 'WA-1', attach: '/private/files/a.jpg' }),
      ).toEqual({
        source_doctype: 'WhatsApp Message',
        source_name: 'WA-1',
        file_url: '/private/files/a.jpg',
      })
    })
    it('includes company only when given', () => {
      expect(
        whatsappSaveArgs({ name: 'WA-1', attach: '/x.jpg' }, 'Doco MX'),
      ).toMatchObject({ company: 'Doco MX' })
      expect(
        whatsappSaveArgs({ name: 'WA-1', attach: '/x.jpg' }),
      ).not.toHaveProperty('company')
    })
    it('builds email args from the Communication name and File docname', () => {
      expect(
        emailSaveArgs({ name: 'COMM-1' }, { name: 'F-1', file_url: '/f.pdf' }),
      ).toEqual({
        source_doctype: 'Communication',
        source_name: 'COMM-1',
        file: 'F-1',
      })
    })
  })

  describe('eligible attachments', () => {
    it('a WhatsApp message counts only with a known media type and an attach URL', () => {
      expect(
        isWhatsappAttachment({ content_type: 'image', attach: '/a.jpg' }),
      ).toBe(true)
      expect(
        isWhatsappAttachment({ content_type: 'document', attach: '/a.pdf' }),
      ).toBe(true)
      expect(isWhatsappAttachment({ content_type: 'text', attach: '/a' })).toBe(
        false,
      )
      expect(isWhatsappAttachment({ content_type: 'image', attach: '' })).toBe(
        false,
      )
      expect(isWhatsappAttachment(null)).toBe(false)
    })
    it('a unified-inbox message is only eligible on a WhatsApp conversation', () => {
      const message = { content_type: 'image', attach: '/a.jpg' }
      expect(isWhatsappInboxMessage(message, { provider: 'WhatsApp' })).toBe(
        true,
      )
      expect(isWhatsappInboxMessage(message, { provider: 'Messenger' })).toBe(
        false,
      )
      expect(isWhatsappInboxMessage(message, { provider: 'Webchat' })).toBe(
        false,
      )
      expect(isWhatsappInboxMessage(message, null)).toBe(false)
    })
  })

  describe('collecting what to ask about', () => {
    it('dedupes WhatsApp attach URLs and skips non-media rows', () => {
      const messages = [
        { content_type: 'image', attach: '/a.jpg' },
        { content_type: 'text', attach: null },
        { content_type: 'image', attach: '/a.jpg' },
        { content_type: 'document', attach: '/b.pdf' },
      ]
      expect(collectFileUrls(messages)).toEqual(['/a.jpg', '/b.pdf'])
    })
    it('only collects WhatsApp rows from a mixed-provider inbox list', () => {
      const messages = [
        { content_type: 'image', attach: '/a.jpg' },
        { content_type: 'image', attach: '/b.jpg' },
      ]
      expect(
        collectFileUrls(messages, (m) =>
          isWhatsappInboxMessage(m, { provider: 'Messenger' }),
        ),
      ).toEqual([])
      expect(
        collectFileUrls(messages, (m) =>
          isWhatsappInboxMessage(m, { provider: 'WhatsApp' }),
        ),
      ).toEqual(['/a.jpg', '/b.jpg'])
    })
    it('dedupes email File docnames', () => {
      expect(
        collectFileNames([{ name: 'F-1' }, { name: 'F-2' }, { name: 'F-1' }]),
      ).toEqual(['F-1', 'F-2'])
      expect(collectFileNames([])).toEqual([])
      expect(collectFileNames(undefined)).toEqual([])
    })
  })

  describe('saved_attachments call', () => {
    it('sends only the non-empty keys, each as a JSON array', () => {
      expect(savedAttachmentsArgs({ fileUrls: ['/a.jpg'] })).toEqual({
        file_urls: JSON.stringify(['/a.jpg']),
      })
      expect(savedAttachmentsArgs({ files: ['F-1'] })).toEqual({
        files: JSON.stringify(['F-1']),
      })
      expect(
        savedAttachmentsArgs({ fileUrls: ['/a.jpg'], files: ['F-1'] }),
      ).toEqual({
        file_urls: JSON.stringify(['/a.jpg']),
        files: JSON.stringify(['F-1']),
      })
      expect(savedAttachmentsArgs()).toEqual({})
      expect(savedAttachmentsArgs({ fileUrls: [], files: [] })).toEqual({})
    })
    it('maps the server result into the reactive saved-state object, keeping unrelated keys', () => {
      const target = { '/old.jpg': 'DOC-OLD' }
      mergeSavedMap(target, { '/a.jpg': 'DOC-1', '/b.jpg': null })
      expect(target).toEqual({ '/old.jpg': 'DOC-OLD', '/a.jpg': 'DOC-1' })
    })
  })

  describe('es catalog has every new msgid this package added', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const files = [
      '../../src/components/Activities/WhatsAppArea.vue',
      '../../src/components/Activities/EmailArea.vue',
      '../../src/components/Activities/MessengerArea.vue',
      '../../src/components/Activities/ArchivosAttachmentActions.vue',
    ]
    const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
    const catalog = new Map()
    for (const m of po.matchAll(
      /^msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"/gm,
    ))
      catalog.set(m[1], m[2])

    // Only the strings this package introduced, so pre-existing strings
    // these files already carried (checked by the project's own
    // archivos.test.js pattern) don't need a second owner here.
    const introduced = [
      'In Files',
      'Save to Files',
      'Link to…',
      'Files actions',
      'Files…',
      'Saved to Files',
    ]
    it('every ARC-S2.3 msgid used in the touched files is catalogued', () => {
      for (const file of files) {
        const source = readFileSync(resolve(here, file), 'utf8')
        const strings = [
          ...source.matchAll(/__\(\s*(['"])((?:(?!\1).)+)\1/gs),
        ].map((m) => m[2])
        for (const text of strings.filter((s) => introduced.includes(s)))
          expect(catalog.get(text), `${file}: ${text}`).toBeTruthy()
      }
    })
    it('the introduced strings resolve to a non-empty Spanish string', () => {
      for (const text of introduced)
        expect(catalog.get(text), text).toBeTruthy()
    })
  })

  describe('useConversationArchivos composable shape', () => {
    it('exposes the reactive saved map plus the actions every area calls', async () => {
      const mod = await import(
        '../../src/composables/useConversationArchivos.js'
      )
      const state = mod.useConversationArchivos()
      expect(state.saved).toEqual({})
      expect(typeof state.isBusy).toBe('function')
      expect(typeof state.save).toBe('function')
      expect(typeof state.linkTo).toBe('function')
      expect(typeof state.refreshSaved).toBe('function')
      expect(state.isBusy('/a.jpg')).toBe(false)
    })
  })
})

describe('conversationMedia', () => {
  describe('conversation media', () => {
    it('finds links without the punctuation that ends the sentence', () => {
      expect(
        linksIn('Mira https://doco.mx/equipo. Y (http://wa.me/5215550001)!'),
      ).toEqual(['https://doco.mx/equipo', 'http://wa.me/5215550001'])
      expect(linksIn('')).toEqual([])
    })

    it('splits the thread and the record files into media, docs and links, newest first', () => {
      const { media, docs, links } = splitConversationMedia(
        [
          {
            name: 'm1',
            content_type: 'image',
            attach: '/private/files/foto.jpg',
            message: 'la pantalla https://x.mx/a',
            creation: '2026-10-01 10:00:00',
            type: 'Incoming',
          },
          {
            name: 'm2',
            content_type: 'document',
            attach: '/files/Cotizaci%C3%B3n.pdf',
            creation: '2026-10-03 10:00:00',
          },
          {
            name: 'm3',
            content_type: 'text',
            message: 'ubicación: https://maps.app/1',
            creation: '2026-10-02 10:00:00',
          },
          { name: 'm4', content_type: 'audio', attach: '/files/nota.ogg' },
        ],
        [
          // the same file the chat already shows is not counted twice
          {
            name: 'f1',
            file_url: '/private/files/foto.jpg',
            file_name: 'foto.jpg',
          },
          {
            name: 'f2',
            file_url: '/private/files/IMG_1.jpeg',
            file_name: 'IMG_1.jpeg',
            creation: '2026-10-05 09:00:00',
          },
          {
            name: 'f3',
            file_url: '/files/garantia.pdf',
            file_name: 'garantia.pdf',
            file_size: 2048,
            creation: '2026-09-01 09:00:00',
          },
        ],
      )
      expect(media.map((m) => m.key)).toEqual(['f2', 'm1'])
      expect(media[1]).toMatchObject({ kind: 'image', mine: false })
      expect(docs.map((d) => [d.name, d.ext])).toEqual([
        ['Cotización.pdf', 'PDF'],
        ['garantia.pdf', 'PDF'],
      ])
      expect(links.map((l) => [l.url, l.host])).toEqual([
        ['https://maps.app/1', 'maps.app'],
        ['https://x.mx/a', 'x.mx'],
      ])
    })
  })
})

describe('conversationInboxShell', () => {
  const cleanups = []

  beforeEach(() => {
    addonAvailable.value = false
    context.route.query = {}
    context.replace.mockReset()
  })

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  function mount() {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(Inbox) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    return el
  }

  describe('one Inbox launcher', () => {
    it('opens the native workspace without importing or mounting optional activity UI', async () => {
      const el = mount()
      await vi.waitFor(() =>
        expect(el.querySelector('[data-native]')).not.toBeNull(),
      )
      expect(el.querySelector('[data-legacy]')).toBeNull()
      expect(el.querySelector('nav')).toBeNull()
    })
    it('preserves the existing deal deep link when the addon is installed', async () => {
      addonAvailable.value = true
      context.route.query = { deal: 'CRM-DEAL-1' }
      const el = mount()
      await vi.waitFor(() =>
        expect(el.querySelector('[data-legacy]')).not.toBeNull(),
      )
      expect(el.querySelector('[data-native]')).toBeNull()
    })
    it('defaults to Negocios y actividad when the addon is installed', async () => {
      addonAvailable.value = true
      const el = mount()
      await vi.waitFor(() =>
        expect(el.querySelector('[data-legacy]')).not.toBeNull(),
      )
      expect(el.querySelector('[data-native]')).toBeNull()
      const buttons = [...el.querySelectorAll('nav [role="radio"]')]
      expect(buttons.map((b) => b.textContent.trim())).toEqual([
        'Chats',
        'Activity',
        'To approve',
      ])
      expect(buttons[1].getAttribute('aria-checked')).toBe('true')
      buttons[0].click()
      expect(context.replace).toHaveBeenCalledWith({
        query: {
          workspace: 'conversations',
          deal: undefined,
          conversation: undefined,
        },
      })
    })
    it('opens the conversation queue on request or on a conversation deep link', async () => {
      addonAvailable.value = true
      context.route.query = { workspace: 'conversations' }
      const first = mount()
      await vi.waitFor(() =>
        expect(first.querySelector('[data-native]')).not.toBeNull(),
      )
      context.route.query = { conversation: 'a'.repeat(64) }
      const second = mount()
      await vi.waitFor(() =>
        expect(second.querySelector('[data-native]')).not.toBeNull(),
      )
    })
    it('keeps an uncertain command in its native workspace until resolved', async () => {
      addonAvailable.value = true
      context.route.query = { workspace: 'conversations' }
      const el = mount()
      await vi.waitFor(() =>
        expect(el.querySelector('[data-native]')).not.toBeNull(),
      )
      el.querySelector('[data-native]').click()
      await nextTick()
      expect(el.querySelector('nav').dataset.pending).toBe('true')
      const buttons = [...el.querySelectorAll('nav [role="radio"]')]
      buttons[1].click()
      expect(context.replace).not.toHaveBeenCalled()
    })
  })
})
