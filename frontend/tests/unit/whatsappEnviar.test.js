/* eslint-disable vue/one-component-per-file -- Test-local UI boundary doubles. */
// Sending in a WhatsApp conversation: a typed reply, a voice note and catalog cards
// show in the thread at the tap (composables/threadSends), one after another per
// conversation; the server's answer or the next read of the thread puts each bubble
// right, a refusal keeps it with the reason and «Reintentar», and a new bubble
// renders alone (WhatsAppBubble) instead of the whole thread.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive, ref } from 'vue'

const api = vi.hoisted(() => ({
  call: null,
  inbox: null,
  times: null,
  commands: null,
  sendDocument: null,
  docSend: null,
  prepare: null,
  noSignal: null,
  files: new Map(),
}))

vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  const passthrough = (tag) =>
    defineComponent({
      inheritAttrs: false,
      setup:
        (_, { slots }) =>
        () =>
          h(tag, slots.default?.()),
    })
  api.call = vi.fn()
  return {
    call: (...args) => api.call(...args),
    createResource: (options) => ({
      data: [],
      loading: false,
      fetch: vi.fn(),
      reload: vi.fn(),
      submit: vi.fn(),
      options,
    }),
    toast: { success: vi.fn(), error: vi.fn() },
    // the composer's box: a real textarea, so a test types and presses Enter
    Textarea: defineComponent({
      props: { modelValue: { type: String, default: '' } },
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('textarea', {
            value: props.modelValue,
            onInput: (e) => emit('update:modelValue', e.target.value),
          }),
    }),
    TextInput: passthrough('div'),
    Dialog: { render: () => null },
    // a kit button the test can press («Reintentar» on a file that did not go up)
    Button: defineComponent({
      inheritAttrs: false,
      props: { label: { type: String, default: '' } },
      setup:
        (props, { slots, attrs }) =>
        () =>
          h(
            'button',
            { onClick: attrs.onClick },
            slots.default?.() ?? props.label,
          ),
    }),
    Tooltip: passthrough('span'),
    Dropdown: passthrough('span'),
    FileUploader: defineComponent({
      setup:
        (_, { slots }) =>
        () =>
          h('div', slots.default?.({ openFileSelector: () => {} })),
    }),
  }
})
vi.mock('frappe-ui/experimental', () => ({
  TextEditor: { render: () => null },
}))
vi.mock('@framework/ui', () => ({
  useTelemetry: () => ({ capture: () => {} }),
}))
vi.mock('@/stores/users', () => ({
  usersStore: () => ({ users: { data: null }, getUser: () => null }),
}))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true) }
})
vi.mock('@/composables/muelleShell', async () => {
  const { ref } = await import('vue')
  return { shellBoot: ref({}) }
})
vi.mock('vue-router', () => ({ useRoute: () => ({ params: {} }) }))
// The thread's clock, counted: a bubble that renders again reads its time again.
vi.mock('@/utils', async (importOriginal) => {
  const real = await importOriginal()
  api.times = vi.fn((d) => `t:${d}`)
  return {
    ...real,
    formatClock: (d) => api.times(d),
    formatTimestampFull: (d) => `full:${d}`,
  }
})
vi.mock('@/composables/inbox', async () => {
  const { reactive, ref } = await import('vue')
  api.inbox = {
    notifyTyping: () => {},
    aiEnabled: ref(false),
    composerDraft: ref(null),
    hasTaller: ref(false),
    tallerPhotosRequest: ref(null),
    threadTools: ref([]),
    openThreadTool: vi.fn(),
    catalogResults: reactive({ data: null, loading: false, error: null }),
    catalogQuery: ref('bocina'),
    catalogCtx: ref(null),
    catalogFilters: reactive({
      group: '',
      brand: '',
      inStock: true,
      onSale: false,
      priceMin: '',
      priceMax: '',
    }),
    catalogTemplates: reactive({ data: [], submit: vi.fn() }),
    salesDocsEnabled: ref(false),
    runCatalogSearch: vi.fn(),
    onCatalogQuery: vi.fn(),
    closeCatalog: vi.fn(),
    setComposerDraft: vi.fn(),
    sendCatalogItems: vi.fn(),
    catalogStoreLink: vi.fn(),
    catalogLinkParams: () => ({ query: 'bocina' }),
    catalogChannel: () => 'whatsapp',
  }
  return api.inbox
})
vi.mock('@/utils/crmCapabilities', async () => {
  const { ref } = await import('vue')
  return { addonAvailable: ref(false) }
})
vi.mock('@/composables/outbox', async (importOriginal) => ({
  ...(await importOriginal()),
  loadOutboxSheet: vi.fn(async () => {}),
}))
// the server's answer about the signal, whatever `navigator.onLine` says
vi.mock('@/utils/signal', async () => {
  const { ref } = await import('vue')
  api.noSignal = ref(false)
  return {
    noSignal: api.noSignal,
    serverAnswers: async () => !api.noSignal.value,
    ahead: async (load) => load(),
  }
})
// the device's room for the files that wait with their message
vi.mock('@/utils/keptFiles', () => ({
  keepFile: async (id, file) => (api.files.set(id, file), true),
  keptFile: async (id) => api.files.get(id) || null,
  dropFile: async (id) => api.files.delete(id),
  dropFilesBut: async () => {},
  keptUrl: (id) => `blob:${id}`,
}))
vi.mock('@/composables/customerSignals', () => ({
  sendCustomerSignal: () => false,
}))
vi.mock('@/composables/composerCommands', async () => {
  const { reactive, ref } = await import('vue')
  api.commands = { catalog: ref(null), enabled: ref(false) }
  return {
    renderTemplate: (t) => t,
    sendDocument: (...args) => api.sendDocument(...args),
    useComposerCommands: () => ({
      catalog: api.commands.catalog,
      catalogLoading: ref(false),
      loadCatalog: vi.fn(),
      docDialog: reactive({ open: false, doctype: '' }),
      saveDialog: reactive({ open: false, body: '' }),
      charge: reactive({ open: false, mounted: false }),
      enabled: api.commands.enabled,
      items: ref([]),
    }),
  }
})
vi.mock('@/composables/slashCommands', async () => {
  const { ref } = await import('vue')
  return {
    templateLabel: (t) => t,
    stripSlash: (t) => t,
    fillHole: (t) => t,
    useSlashMenu: () => ({
      open: ref(false),
      ranked: ref([]),
      activeIndex: ref(0),
      scope: ref(''),
      update: () => {},
      close: () => {},
      onKeydown: () => {},
      pick: () => {},
    }),
  }
})
vi.mock('@/composables/salesDocs', () => ({ addItemsToQuotation: vi.fn() }))
// the photo cut to 2000 px: counted, and a lighter file back
vi.mock('@/components/ui/imageFiles', async (importOriginal) => {
  const real = await importOriginal()
  api.prepare = vi.fn(
    async () => new File(['x'.repeat(10)], 'foto.jpg', { type: 'image/jpeg' }),
  )
  return { ...real, prepareImage: (...args) => api.prepare(...args) }
})
vi.mock('@/components/IconPicker.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/components/Composer/SlashCommandMenu.vue', () => ({
  default: { render: () => null },
}))
// the composer's way to send a document, as the dialog receives it
vi.mock('@/components/Composer/SendDocumentDialog.vue', () => ({
  default: {
    props: ['send'],
    setup(props) {
      api.docSend = () => props.send
      return () => null
    },
  },
}))
vi.mock('@/components/Composer/SaveTemplateDialog.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/components/Composer/TemplateHoles.vue', () => ({
  default: { render: () => null },
}))

import {
  conversationKey,
  discardSend,
  onThreadRead,
  pendingSends,
  queueSends,
  retrySend,
  sendMessage,
  threadReadFailed,
  threadSeen,
  waitingSends,
} from '@/composables/threadSends'
import { toast } from 'frappe-ui'
import WhatsAppArea from '@/components/Activities/WhatsAppArea.vue'
import { isMobile } from '@/composables/breakpoint'
import WhatsAppBox from '@/components/Activities/WhatsAppBox.vue'
import CatalogPicker from '@/components/doco/inbox/CatalogPicker.vue'
import {
  flushOutbox,
  forgetOutbox,
  loadOutboxSheet,
  outbox,
  outboxSheet,
} from '@/composables/outbox'

const SEND = 'crm.api.whatsapp.create_whatsapp_message'
let deals = 0
const newKey = () => conversationKey('CRM Deal', `DEAL-${++deals}`)
const flush = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
const refusal = (message, status = 417) =>
  Object.assign(new Error(message), { messages: [message], status })
const text = (message, extra = {}) => [
  { message, to: '5215550001111', ...extra },
]
const row = (name, message, extra = {}) => ({
  name,
  type: 'Outgoing',
  message,
  attach: '',
  content_type: 'text',
  status: 'Success',
  creation: '2026-12-19 12:00:00',
  ...extra,
})

// The browser's uploads (upload_file goes by XMLHttpRequest for its progress):
// each one waits until the test answers it.
function fakeUploads() {
  const sent = []
  class FakeXHR {
    constructor() {
      this.upload = {}
      this.headers = {}
      sent.push(this)
    }
    open(method, url) {
      this.url = url
    }
    setRequestHeader(key, value) {
      this.headers[key] = value
    }
    send(body) {
      this.body = body
    }
    abort() {
      this.onabort?.()
    }
    progress(loaded, total) {
      this.upload.onprogress?.({ lengthComputable: true, loaded, total })
    }
    answer(url) {
      this.status = 200
      this.responseText = JSON.stringify({ message: { file_url: url } })
      this.onload()
    }
    refuse(message, status = 417) {
      this.status = status
      this.responseText = JSON.stringify({
        _server_messages: JSON.stringify([JSON.stringify({ message })]),
      })
      this.onload()
    }
    fail() {
      this.onerror()
    }
  }
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
  return sent
}

beforeEach(() => {
  forgetOutbox()
  api.noSignal.value = false
  api.files.clear()
  api.call = vi.fn()
  api.times.mockClear()
})

describe('the sends of a conversation', () => {
  it('show at the tap and leave when the read after the answer shows the row', async () => {
    const key = newKey()
    api.call = vi.fn(async () => 'WA-1')
    const [bubble] = queueSends(key, text('Te la aparto'), async ([b]) => [
      await sendMessage({ message: b.message }),
    ])
    expect(pendingSends(key)).toEqual([bubble])
    expect(bubble).toMatchObject({
      message: 'Te la aparto',
      type: 'Outgoing',
      status: '',
      _optimistic: true,
    })
    await flush()
    expect(api.call).toHaveBeenCalledWith(SEND, { message: 'Te la aparto' })
    // the bubble waits for its row: a pending state never says «sent» alone
    expect(pendingSends(key)).toEqual([bubble])
    threadSeen(key, [row('WA-1', 'Te la aparto')], Date.now())
    expect(pendingSends(key)).toEqual([])
  })

  it('hide behind the realtime echo that came before the answer', async () => {
    const key = newKey()
    let answer
    api.call = vi.fn(() => new Promise((resolve) => (answer = resolve)))
    threadSeen(key, [row('WA-OLD', 'Te la aparto')], Date.now())
    const [bubble] = queueSends(key, text('Te la aparto'), async () => [
      await sendMessage({}),
    ])
    await flush()
    // the old row with the same words is not this send's
    threadSeen(key, [row('WA-OLD', 'Te la aparto')], Date.now())
    expect(bubble._hidden).toBe(false)
    threadSeen(
      key,
      [row('WA-OLD', 'Te la aparto'), row('WA-2', 'Te la aparto')],
      Date.now(),
    )
    expect(bubble._hidden).toBe(true)
    answer('WA-2')
    await flush()
    expect(pendingSends(key)).toEqual([])
  })

  it('go one after another in the conversation, in the order they were tapped', async () => {
    const key = newKey()
    const order = []
    let first
    api.call = vi.fn((_, args) => {
      order.push(args.message)
      return args.message === 'uno'
        ? new Promise((resolve) => (first = resolve))
        : Promise.resolve('WA-' + args.message)
    })
    const send = async ([b]) => [await sendMessage({ message: b.message })]
    queueSends(key, text('uno'), send)
    queueSends(key, text('dos'), send)
    await flush()
    expect(order).toEqual(['uno'])
    first('WA-uno')
    await flush()
    expect(order).toEqual(['uno', 'dos'])
    expect(pendingSends(key).map((b) => b.message)).toEqual(['uno', 'dos'])
  })

  it('keep a refused message with the server’s reason; «Reintentar» sends the same again', async () => {
    const key = newKey()
    api.call = vi.fn(async () => {
      throw refusal('Fuera de la ventana de 24 horas.')
    })
    const send = async ([b]) => [await sendMessage({ message: b.message })]
    const [bubble] = queueSends(key, text('Hola'), send)
    await flush()
    expect(bubble).toMatchObject({
      _failed: true,
      _reason: 'Fuera de la ventana de 24 horas.',
      message: 'Hola',
    })
    // a read without its row keeps it: it never went out
    threadSeen(key, [], Date.now() + 1000)
    expect(pendingSends(key)).toEqual([bubble])
    api.call = vi.fn(async () => 'WA-3')
    retrySend(bubble)
    expect(bubble._failed).toBe(false)
    await flush()
    expect(api.call).toHaveBeenCalledWith(SEND, { message: 'Hola' })
    threadSeen(key, [row('WA-3', 'Hola')], Date.now())
    expect(pendingSends(key)).toEqual([])
  })

  it('wait for a read when the answer was lost, and never resend what the thread shows', async () => {
    const key = newKey()
    api.call = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    const send = async ([b]) => [await sendMessage({ message: b.message })]
    const [lost] = queueSends(key, text('¿Te la aparto?'), send)
    const [gone] = queueSends(key, text('¿Sigue en pie?'), send)
    await flush()
    expect(lost._failed).toBe(false)
    expect(gone._failed).toBe(false)
    // the read after the loss: the first one reached the customer, the second did not
    threadSeen(key, [row('WA-4', '¿Te la aparto?')], Date.now() + 1000)
    expect(pendingSends(key)).toEqual([gone])
    expect(gone).toMatchObject({ _failed: true, _reason: 'No connection' })
    discardSend(gone)
    expect(pendingSends(key)).toEqual([])
  })

  it('let a message said lost leave when a later read shows it went out after all', async () => {
    const key = newKey()
    api.call = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    const [late] = queueSends(key, text('Paso a las 6'), async () => [
      await sendMessage({}),
    ])
    await flush()
    threadSeen(key, [], Date.now() + 1000)
    expect(late).toMatchObject({ _failed: true, _reason: 'No connection' })
    // the realtime echo of the message that did reach the customer
    threadSeen(key, [row('WA-7', 'Paso a las 6')], Date.now() + 2000)
    expect(pendingSends(key)).toEqual([])
  })

  it('ask again when the read after a lost answer failed too, waiting longer each time', async () => {
    vi.useFakeTimers()
    try {
      const key = newKey()
      const read = vi.fn()
      const stop = onThreadRead(key, read)
      api.call = vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      })
      const [lost] = queueSends(key, text('¿La recoges hoy?'), async () => [
        await sendMessage({}),
      ])
      await vi.advanceTimersByTimeAsync(5000)
      expect(read).toHaveBeenCalledTimes(1)
      threadReadFailed(key)
      threadReadFailed(key) // one read waiting, however many fail
      await vi.advanceTimersByTimeAsync(5000)
      expect(read).toHaveBeenCalledTimes(2)
      threadReadFailed(key)
      await vi.advanceTimersByTimeAsync(5000)
      expect(read).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(5000)
      expect(read).toHaveBeenCalledTimes(3)
      // offline: the next read waits for the connection
      vi.stubGlobal('navigator', { ...globalThis.navigator, onLine: false })
      threadReadFailed(key)
      await vi.advanceTimersByTimeAsync(60000)
      expect(read).toHaveBeenCalledTimes(3)
      window.dispatchEvent(new Event('online'))
      expect(read).toHaveBeenCalledTimes(4)
      threadSeen(key, [], Date.now())
      expect(lost).toMatchObject({ _failed: true, _reason: 'No connection' })
      // said: nothing more to ask
      threadReadFailed(key)
      window.dispatchEvent(new Event('online'))
      await vi.advanceTimersByTimeAsync(60000)
      expect(read).toHaveBeenCalledTimes(4)
      stop()
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })

  it('offer no «Reintentar» for a refusal that sending again cannot change', async () => {
    const key = newKey()
    const send = vi.fn(async () => [
      { reason: 'It is no longer in the catalog.', final: true },
    ])
    const [card] = queueSends(key, text('*Funda*'), send)
    await flush()
    expect(card).toMatchObject({ _failed: true, _final: true })
    retrySend(card)
    await flush()
    expect(send).toHaveBeenCalledTimes(1)
    expect(card._failed).toBe(true)
  })

  it('read the thread once when no echo came after the answer', async () => {
    vi.useFakeTimers()
    try {
      const key = newKey()
      const read = vi.fn()
      const stop = onThreadRead(key, read)
      api.call = vi.fn(async () => 'WA-5')
      queueSends(key, text('Listo'), async () => [await sendMessage({})])
      await vi.advanceTimersByTimeAsync(4000)
      expect(read).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(2000)
      expect(read).toHaveBeenCalledTimes(1)
      stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it('leave a message the server answered for once a later read has the thread', async () => {
    const key = newKey()
    const [card] = queueSends(
      key,
      [{ message: '*Funda*', match: { message: '*Funda*', attach: null } }],
      async () => [{ ok: true }],
    )
    await flush()
    // a read asked before the answer may lack it
    threadSeen(key, [], 0)
    expect(pendingSends(key)).toEqual([card])
    threadSeen(key, [], Date.now() + 1000)
    expect(pendingSends(key)).toEqual([])
  })
})

describe('the thread', () => {
  let app
  let root
  const messages = ref([])
  async function mount() {
    root = document.createElement('div')
    document.body.append(root)
    app = createApp(
      defineComponent({
        setup: () => () =>
          h(WhatsAppArea, {
            messages: messages.value,
            modelValue: { reload: vi.fn() },
            onRetry: (m) => retrySend(m),
            onDiscard: (m) => discardSend(m),
          }),
      }),
    )
    app.component('Badge', { render: () => null })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
  }
  afterEach(() => {
    app?.unmount()
    root?.remove()
  })
  const bubbles = () => [...root.querySelectorAll('[class*="group/message"]')]

  it('renders a new bubble alone: the rows already there keep their render', async () => {
    messages.value = [
      row('WA-10', 'Hola', { type: 'Incoming' }),
      row('WA-11', '¿Tienen la bocina del XR?', { type: 'Incoming' }),
      row('WA-12', 'Sí, en $650'),
    ]
    await mount()
    expect(bubbles()).toHaveLength(3)
    expect(api.times).toHaveBeenCalledTimes(3)
    api.times.mockClear()
    const key = newKey()
    api.call = vi.fn(() => new Promise(() => {}))
    queueSends(key, text('Te la aparto'), async () => [await sendMessage({})])
    messages.value = [...messages.value, ...pendingSends(key)]
    await flush()
    expect(bubbles()).toHaveLength(4)
    expect(bubbles()[3].textContent).toContain('Te la aparto')
    expect(api.times).toHaveBeenCalledTimes(1)
  })

  it('says a send did not go out, why, and offers «Retry»', async () => {
    const key = newKey()
    api.call = vi.fn(async () => {
      throw refusal('El cliente bloqueó este número.')
    })
    queueSends(key, text('Te la aparto'), async () => [await sendMessage({})])
    await flush()
    messages.value = [...pendingSends(key)]
    await mount()
    const failed = root.querySelector('[data-testid="send-failed"]')
    expect(failed.textContent).toContain('Not sent')
    expect(failed.textContent).toContain('El cliente bloqueó este número.')
    const buttons = [...failed.querySelectorAll('button')].map((b) =>
      b.textContent.trim(),
    )
    expect(buttons).toEqual(['Retry', 'Edit'])
    expect(bubbles()[0].textContent).toContain('Te la aparto')
    api.call = vi.fn(async () => 'WA-13')
    failed.querySelector('button').click()
    await flush()
    expect(api.call).toHaveBeenCalledTimes(1)
    expect(root.querySelector('[data-testid="send-failed"]')).toBeNull()
  })

  it('one that waits says so in the shell’s words, opens the list, and goes back to the box', async () => {
    const key = newKey()
    const [, deal] = key.split('\u0000')
    api.noSignal.value = true
    const { enqueueOutbox } = await import('@/composables/outbox')
    enqueueOutbox({
      reference_doctype: 'CRM Deal',
      reference_name: deal,
      message: 'Te la aparto',
      to: '521555',
    })
    messages.value = waitingSends(key)
    await mount()
    const line = root.querySelector('[data-testid="send-waiting"]')
    const [waits, edit] = line.querySelectorAll('button')
    expect(waits.textContent.trim()).toBe('Waiting to send')
    expect(edit.textContent.trim()).toBe('Edit')
    expect(root.querySelector('[data-testid="send-failed"]')).toBeNull()
    waits.click()
    expect(outboxSheet.open).toBe(true)
    outboxSheet.open = false
  })

  it('a note on its way shows its clock and nothing to unpin; one not saved says why and offers «Retry» and «Edit»', async () => {
    root = document.createElement('div')
    document.body.append(root)
    const asked = []
    const note = (extra) => ({
      name: 'tmp-nota-1',
      title: 'Llamar después de las 5',
      content: '<div>Llamar después de las 5</div>',
      modified: '2026-12-19 17:00:00',
      ...extra,
    })
    const pinned = ref([note({ _pending: true })])
    app = createApp({
      render: () =>
        h(WhatsAppArea, {
          messages: [],
          pinnedNotes: pinned.value,
          modelValue: { reload: vi.fn() },
          onRetry: (n) => asked.push(['retry', n.name]),
          onEdit: (n) => asked.push(['edit', n.name]),
          onUnpinNote: (n) => asked.push(['unpin', n.name]),
        }),
    })
    app.component('Badge', { render: () => null })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
    const pins = () => root.querySelector('.wa-pins')
    expect(pins().textContent).toContain('Llamar después de las 5')
    expect(pins().querySelector('.lucide-clock')).not.toBeNull()
    expect(pins().querySelector('button[title="Unpin"]')).toBeNull()
    pinned.value = [
      note({ _failed: true, _reason: 'No tienes permiso para crear notas.' }),
    ]
    await flush()
    const failed = pins().querySelector('[data-testid="save-failed"]')
    expect(failed.textContent).toContain('Not saved.')
    expect(failed.textContent).toContain('No tienes permiso para crear notas.')
    const [retry, edit] = failed.querySelectorAll('button')
    retry.click()
    edit.click()
    expect(asked).toEqual([
      ['retry', 'tmp-nota-1'],
      ['edit', 'tmp-nota-1'],
    ])
  })

  it('a card the catalog no longer has offers only «Remove»', async () => {
    const key = newKey()
    queueSends(
      key,
      [
        {
          message: '*Funda*',
          attach: '/files/funda.jpg',
          content_type: 'image',
        },
      ],
      async () => [{ reason: 'It is no longer in the catalog.', final: true }],
    )
    await flush()
    messages.value = [...pendingSends(key)]
    await mount()
    const failed = root.querySelector('[data-testid="send-failed"]')
    expect(failed.textContent).toContain('It is no longer in the catalog.')
    expect(
      [...failed.querySelectorAll('button')].map((b) => b.textContent.trim()),
    ).toEqual(['Remove'])
  })
})

describe('the composer', () => {
  let app
  let root
  const reload = vi.fn()
  async function mount(
    doc = { name: `DEAL-C${++deals}`, mobile_no: '521555' },
    props = {},
  ) {
    root = document.createElement('div')
    document.body.append(root)
    app = createApp(
      defineComponent({
        setup: () => () =>
          h(WhatsAppBox, {
            doctype: 'CRM Deal',
            modelValue: doc,
            whatsapp: reactive({ reload, attach: '', content_type: 'text' }),
            reply: {},
            ...props,
          }),
      }),
    )
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
    return conversationKey('CRM Deal', doc.name)
  }
  afterEach(() => {
    app?.unmount()
    root?.remove()
    reload.mockClear()
  })
  async function enter(words) {
    const box = root.querySelector('textarea')
    box.value = words
    box.dispatchEvent(new Event('input'))
    await nextTick()
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await nextTick()
    return box
  }

  it('Enter puts the reply in the thread at once and reads nothing after the answer', async () => {
    const key = await mount()
    api.call = vi.fn(async () => 'WA-20')
    const box = await enter('Sí, mañana a las 6')
    expect(pendingSends(key).map((b) => b.message)).toEqual([
      'Sí, mañana a las 6',
    ])
    expect(box.value).toBe('')
    await flush()
    expect(api.call).toHaveBeenCalledWith(
      SEND,
      expect.objectContaining({
        reference_name: key.split('\u0000')[1],
        message: 'Sí, mañana a las 6',
        to: '521555',
      }),
    )
    expect(reload).not.toHaveBeenCalled()
  })

  describe('with no signal', () => {
    afterEach(() => vi.restoreAllMocks())

    it('under a browser that says it is online, the reply waits in the thread and goes once when the server answers', async () => {
      expect(navigator.onLine).toBe(true)
      const key = await mount({
        name: 'CRM-DEAL-2026-00412',
        lead_name: 'Karla Mendoza',
        mobile_no: '521555',
      })
      api.call = vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      })
      const box = await enter('Ya está lista')
      const [sending] = pendingSends(key)
      expect(sending).toMatchObject({ message: 'Ya está lista' })
      expect(waitingSends(key)).toEqual([])
      await flush()
      expect(box.value).toBe('')
      expect(pendingSends(key)).toEqual([])
      expect(waitingSends(key)).toEqual([
        expect.objectContaining({
          // the same bubble, now waiting
          name: sending.name,
          message: 'Ya está lista',
          _waiting: true,
          _failed: false,
        }),
      ])
      expect(outbox.value).toEqual([
        expect.objectContaining({ _name: 'Karla Mendoza', to: '521555' }),
      ])
      const lostId = api.call.mock.calls[0][1].request_id
      api.call = vi.fn(async () => 'WA-50')
      const stop = onThreadRead(key, vi.fn())
      await flushOutbox()
      expect(api.call).toHaveBeenCalledTimes(1)
      expect(api.call.mock.calls[0][1].request_id).toBe(lostId)
      expect(waitingSends(key)).toEqual([])
      // it keeps its place until the thread shows its row
      expect(pendingSends(key)).toMatchObject([{ name: sending.name }])
      threadSeen(key, [row('WA-50', 'Ya está lista')], Date.now())
      expect(pendingSends(key)).toEqual([])
      stop()
    })

    it('sent by another tab, the open thread is read again for its row', async () => {
      const key = await mount()
      api.noSignal.value = true
      await enter('Lo manda la otra')
      await flush()
      const read = vi.fn()
      const stop = onThreadRead(key, read)
      // the other tab takes it off the device, and the browser says so here
      localStorage.clear()
      window.dispatchEvent(new StorageEvent('storage', { key: null }))
      await flush()
      expect(waitingSends(key)).toEqual([])
      expect(read).toHaveBeenCalledTimes(1)
      stop()
    })

    it('known to be gone, the reply waits at once, in order, without asking the network for each', async () => {
      const key = await mount()
      api.noSignal.value = true
      await enter('uno')
      await enter('dos')
      await flush()
      expect(api.call).not.toHaveBeenCalled()
      expect(waitingSends(key).map((b) => b.message)).toEqual(['uno', 'dos'])
    })

    it('the sheet of waiting messages is already here: it could not load now', async () => {
      loadOutboxSheet.mockClear()
      await mount()
      await vi.waitFor(() => expect(loadOutboxSheet).toHaveBeenCalled())
    })

    it('a device with no room to keep it leaves the words in the box', async () => {
      await mount()
      api.noSignal.value = true
      const real = globalThis.localStorage
      vi.stubGlobal('localStorage', {
        ...real,
        getItem: (key) => real.getItem(key),
        setItem: () => {
          throw new DOMException('full', 'QuotaExceededError')
        },
      })
      const box = await enter('No me pierdas')
      vi.unstubAllGlobals()
      expect(box.value).toBe('No me pierdas')
      expect(toast.error).toHaveBeenCalled()
      expect(api.call).not.toHaveBeenCalled()
    })

    it('before the record has loaded: the reply waits under the page’s record, never with another customer’s number', async () => {
      const deal = `DEAL-C${++deals}`
      // the record in hand is still the conversation shown before
      const before = { name: 'OTRO-TRATO', mobile_no: '520000' }
      await mount(before, { docname: deal, toOverride: '521555' })
      api.noSignal.value = true
      await enter('Ya está lista')
      expect(outbox.value).toMatchObject([
        { reference_name: deal, to: '521555', message: 'Ya está lista' },
      ])
      app.unmount()
      root.remove()
      forgetOutbox()
      await mount(before, { docname: deal })
      await enter('¿Me lees?')
      await flush()
      expect(waitingSends(conversationKey('CRM Deal', deal))).toMatchObject([
        { message: '¿Me lees?', _waiting: true },
      ])
      // no guess: the server says which number to answer, as the open thread picks it
      expect(outbox.value).toMatchObject([{ reference_name: deal, to: '' }])
      api.noSignal.value = false
      api.call = vi.fn(async (method) =>
        method.endsWith('get_deal_whatsapp_contacts')
          ? [
              { phone: '520001', last_incoming: '2026-12-20 10:00:00' },
              {
                phone: '521555',
                whatsapp_account: 'Centro',
                last_incoming: '2026-12-24 09:00:00',
              },
            ]
          : 'WA-60',
      )
      await flushOutbox()
      const sent = api.call.mock.calls.filter(([method]) => method === SEND)
      expect(sent).toHaveLength(1)
      expect(sent[0][1]).toMatchObject({
        reference_name: deal,
        to: '521555',
        whatsapp_account: 'Centro',
        message: '¿Me lees?',
      })
      expect(outbox.value).toEqual([])
    })

    it('an unassigned number’s reply waits too, and says so', async () => {
      await mount({ name: '', mobile_no: '521555' })
      api.call = vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      })
      toast.success.mockClear()
      const box = await enter('Hola')
      await flush()
      expect(box.value).toBe('')
      expect(outbox.value.map((m) => m.message)).toEqual(['Hola'])
      expect(toast.success).toHaveBeenCalledTimes(1)
    })
  })

  it('a refused reply stays in the thread with its words, not back in the box', async () => {
    const key = await mount()
    api.call = vi.fn(async () => {
      throw refusal('Fuera de la ventana de 24 horas.')
    })
    const box = await enter('¿Te la aparto?')
    await flush()
    const [bubble] = pendingSends(key)
    expect(bubble).toMatchObject({
      message: '¿Te la aparto?',
      _failed: true,
      _reason: 'Fuera de la ventana de 24 horas.',
    })
    expect(box.value).toBe('')
  })

  it('a voice note is a bubble that plays the recording before it is uploaded', async () => {
    class Recorder {
      static isTypeSupported = (m) => m === 'audio/mp4'
      constructor() {
        this.state = 'inactive'
      }
      start() {
        this.state = 'recording'
        this.ondataavailable({ data: new Blob(['x'.repeat(2000)]) })
      }
      stop() {
        this.state = 'inactive'
        setTimeout(() => this.onstop?.(), 0)
      }
    }
    vi.stubGlobal('MediaRecorder', Recorder)
    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      onLine: true,
      mediaDevices: {
        getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
      },
    })
    const urls = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:nota')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const xhrs = fakeUploads()
    const uploaded = () => xhrs[0].answer('/files/nota.m4a')
    try {
      root = document.createElement('div')
      document.body.append(root)
      const doc = { name: 'DEAL-VOZ', mobile_no: '521555' }
      app = createApp({
        render: () =>
          h(WhatsAppBox, {
            doctype: 'CRM Deal',
            modelValue: doc,
            whatsapp: reactive({ reload, attach: '', content_type: 'text' }),
            reply: {},
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      await flush()
      root.querySelector('[aria-label="Grabar nota de voz"]').click()
      await flush()
      const sendButton = [...root.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === 'Enviar',
      )
      sendButton.click()
      // the bubble is there at the tap, before the recorder hands the file over
      const key = conversationKey('CRM Deal', 'DEAL-VOZ')
      expect(pendingSends(key)).toHaveLength(1)
      await flush()
      const [bubble] = pendingSends(key)
      expect(bubble).toMatchObject({
        content_type: 'audio',
        attach: 'blob:nota',
        _failed: false,
      })
      expect(urls).toHaveBeenCalled()
      // the recording bar has left, the upload is still on its way
      expect(
        root.querySelector('[aria-label="Grabar nota de voz"]'),
      ).not.toBeNull()
      expect(api.call).not.toHaveBeenCalled()
      api.call = vi.fn(async () => 'WA-30')
      uploaded()
      await flush()
      expect(api.call).toHaveBeenCalledWith(
        SEND,
        expect.objectContaining({
          attach: '/files/nota.m4a',
          content_type: 'audio',
          message: '',
        }),
      )
    } finally {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })
})

describe('the composer’s files, notes and documents', () => {
  let app
  let root
  let box
  let changes
  let xhrs
  const reload = vi.fn()
  async function mount(
    doc = { name: `DEAL-F${++deals}`, mobile_no: '521555' },
  ) {
    xhrs = fakeUploads()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:foto')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    changes = []
    box = ref(null)
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({
      render: () =>
        h(WhatsAppBox, {
          ref: box,
          doctype: 'CRM Deal',
          modelValue: doc,
          whatsapp: reactive({ reload, attach: '', content_type: 'text' }),
          reply: {},
          onActivity: (change) => changes.push(change),
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
    return conversationKey('CRM Deal', doc.name)
  }
  afterEach(() => {
    app?.unmount()
    root?.remove()
    reload.mockClear()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    api.prepare.mockClear()
    api.commands.enabled.value = false
  })
  const photo = () =>
    new File(['p'.repeat(3000)], 'IMG_2041.jpg', { type: 'image/jpeg' })
  async function camera(file = photo()) {
    const input = root.querySelector('input[capture]')
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    input.dispatchEvent(new Event('change'))
    await nextTick()
  }
  async function type(words, key = 'Enter') {
    const area = root.querySelector('textarea')
    area.value = words
    area.dispatchEvent(new Event('input'))
    await nextTick()
    area.dispatchEvent(new KeyboardEvent('keydown', { key }))
    await nextTick()
    return area
  }
  const chip = () => root.querySelector('[data-testid="pending-attach"]')

  it('a camera photo shows over the composer at the tap and goes up cut down, its progress a thin line', async () => {
    await mount()
    await camera()
    // before anything went up: the photo itself and the line at its start
    expect(chip().querySelector('img').getAttribute('src')).toBe('blob:foto')
    expect(chip().querySelector('[role="progressbar"]')).not.toBeNull()
    // the picture says what goes: no words beside it, a named ✕ to take it off
    expect(chip().textContent.trim()).toBe('')
    expect(chip().querySelector('img').getAttribute('alt')).toBe('Foto adjunta')
    expect(
      chip().querySelector('button[title="Quitar adjunto"]'),
    ).not.toBeNull()
    await flush()
    expect(api.prepare).toHaveBeenCalledTimes(1)
    const sent = xhrs[0].body.get('file')
    expect(sent.name).toBe('foto.jpg')
    expect(sent.size).toBe(10)
    xhrs[0].progress(5, 10)
    await nextTick()
    expect(
      chip()
        .querySelector('[role="progressbar"]')
        .getAttribute('aria-valuenow'),
    ).toBe('50')
    xhrs[0].answer('/files/foto.jpg')
    await flush()
    expect(chip().querySelector('[role="progressbar"]')).toBeNull()
    expect(chip().querySelector('img')).not.toBeNull()
  })

  it('«Enviar» while the photo goes up puts it in the thread at once and sends it when the upload ends', async () => {
    const key = await mount()
    api.call = vi.fn(async () => 'WA-40')
    await camera()
    await type('Así llegó el equipo.')
    const [bubble] = pendingSends(key)
    expect(bubble).toMatchObject({
      message: 'Así llegó el equipo.',
      attach: 'blob:foto',
      content_type: 'image',
      _failed: false,
    })
    expect(chip()).toBeNull()
    await flush()
    expect(api.call).not.toHaveBeenCalled()
    xhrs[0].answer('/files/foto.jpg')
    await flush()
    expect(api.call).toHaveBeenCalledWith(
      SEND,
      expect.objectContaining({
        message: 'Así llegó el equipo.',
        attach: '/files/foto.jpg',
        content_type: 'image',
      }),
    )
    // the server's row takes the bubble's place, and the phone's picture is let go
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    threadSeen(
      key,
      [
        row('WA-40', 'Así llegó el equipo.', {
          attach: '/files/foto.jpg',
          content_type: 'image',
        }),
      ],
      Date.now(),
    )
    expect(pendingSends(key)).toEqual([])
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:foto')
  })

  it('a photo with no signal waits with its words, cut down, and goes up when it returns', async () => {
    const key = await mount()
    await camera()
    await type('Así llegó el equipo.')
    await flush()
    xhrs[0].fail()
    await flush()
    expect(pendingSends(key)).toEqual([])
    const [waiting] = waitingSends(key)
    expect(waiting).toMatchObject({
      message: 'Así llegó el equipo.',
      attach: `blob:${waiting.name}`,
      content_type: 'image',
      _waiting: true,
    })
    expect(api.files.get(waiting.name).size).toBe(10)
    api.call = vi.fn(async () => 'WA-41')
    const going = flushOutbox()
    await flush()
    xhrs[1].answer('/files/foto.jpg')
    await going
    expect(api.call).toHaveBeenCalledTimes(1)
    expect(api.call.mock.calls[0][1]).toMatchObject({
      attach: '/files/foto.jpg',
      content_type: 'image',
      message: 'Así llegó el equipo.',
    })
    expect(outbox.value).toEqual([])
    expect(api.files.size).toBe(0)
  })

  it('a refused upload keeps the photo with why; «Retry» sends the same cut-down file again', async () => {
    await mount()
    await camera()
    await flush()
    xhrs[0].refuse('El archivo pesa demasiado.')
    await flush()
    expect(chip().textContent).toContain('Not uploaded.')
    expect(chip().textContent).toContain('El archivo pesa demasiado.')
    expect(chip().querySelector('img').getAttribute('src')).toBe('blob:foto')
    const retry = [...chip().querySelectorAll('button')].find(
      (b) => b.textContent.trim() === 'Retry',
    )
    retry.click()
    await flush()
    expect(xhrs).toHaveLength(2)
    expect(xhrs[1].body.get('file').size).toBe(10)
    expect(api.prepare).toHaveBeenCalledTimes(1)
  })

  it('a photo whose send waited on a refused upload stays in the thread with why', async () => {
    const key = await mount()
    await camera()
    await type('¿Es esta?')
    await flush()
    xhrs[0].refuse('El archivo pesa demasiado.')
    await flush()
    const [bubble] = pendingSends(key)
    expect(bubble).toMatchObject({
      _failed: true,
      _reason: 'El archivo pesa demasiado.',
      attach: 'blob:foto',
    })
    expect(api.call).not.toHaveBeenCalled()
  })

  // with a mouse the note has its own button; on a phone it is a tile of «Adjuntar»
  async function noteMode() {
    isMobile.value = false
    await nextTick()
    root.querySelector('[data-testid="composer-note"]').click()
    await nextTick()
  }

  it('a note is on the thread at the tap, the box is free, and the answer’s row takes its place', async () => {
    await mount()
    let answer
    api.call = vi.fn(() => new Promise((resolve) => (answer = resolve)))
    await noteMode()
    const area = await type('Llamar después de las 5')
    expect(area.value).toBe('')
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({
      kind: 'note',
      row: { title: 'Llamar después de las 5', _pending: true },
    })
    await flush()
    expect(api.call).toHaveBeenCalledWith(
      'frappe.client.insert',
      expect.objectContaining({
        doc: expect.objectContaining({
          doctype: 'FCRM Note',
          title: 'Llamar después de las 5',
        }),
      }),
    )
    answer({
      name: 'NOTE-1',
      title: 'Llamar después de las 5',
      content: '<div>Llamar después de las 5</div>',
      owner: 'ana@example.test',
      modified: '2026-12-19 17:00:00',
      creation: '2026-12-19 17:00:00',
    })
    await expect(changes[0].saving).resolves.toMatchObject({ name: 'NOTE-1' })
    // the activities are not read again for it
    expect(api.call).toHaveBeenCalledTimes(1)
  })

  it('a refused note says why and leaves the box alone; «Edit» puts its words back', async () => {
    await mount()
    api.call = vi.fn(async () => {
      throw refusal('No tienes permiso para crear notas.', 403)
    })
    await noteMode()
    const area = await type('Cliente pide factura')
    await expect(changes[0].saving).rejects.toMatchObject({
      reason: 'No tienes permiso para crear notas.',
      lost: false,
    })
    expect(area.value).toBe('')
    box.value.editNote({ ...changes[0].row, _failed: true })
    await nextTick()
    expect(root.querySelector('textarea').value).toBe('Cliente pide factura')
  })

  it('a note whose answer was lost is looked for on the record before it is called unsaved', async () => {
    await mount()
    api.call = vi.fn(async (method) => {
      if (method === 'frappe.client.insert')
        throw new TypeError('Failed to fetch')
      return [
        {
          name: 'NOTE-9',
          title: 'Pieza el lunes',
          content: '<div>Pieza el lunes</div>',
        },
      ]
    })
    await noteMode()
    await type('Pieza el lunes')
    await expect(changes[0].saving).resolves.toMatchObject({ name: 'NOTE-9' })
    expect(api.call).toHaveBeenCalledWith(
      'frappe.client.get_list',
      expect.objectContaining({
        doctype: 'FCRM Note',
        filters: expect.objectContaining({
          content: '<div>Pieza el lunes</div>',
        }),
      }),
    )
  })

  it('a comment whose answer was lost is looked for in the record’s activities, which any worker of the record reads', async () => {
    await mount()
    api.call = vi.fn(async (method) => {
      if (method === 'crm.api.comment.add_comment')
        throw new TypeError('Failed to fetch')
      return [
        [
          {
            name: 'COM-9',
            activity_type: 'comment',
            content: '<p>Ya revisé la pantalla</p>',
            owner: 'ana@example.test',
            creation: '2026-12-19 17:00:00',
          },
        ],
        [],
        [],
        [],
        [],
      ]
    })
    box.value.retryNote({
      name: 'tmp-comentario-3',
      activity_type: 'comment',
      content: '<p>Ya revisé la pantalla</p>',
      _words: '<p>Ya revisé la pantalla</p>',
      _failed: true,
    })
    await expect(changes[0].saving).resolves.toMatchObject({ name: 'COM-9' })
    expect(api.call).toHaveBeenCalledWith('crm.api.activities.get_activities', {
      name: expect.any(String),
      doctype: 'CRM Deal',
    })
    expect(api.call).not.toHaveBeenCalledWith(
      'frappe.client.get_list',
      expect.anything(),
    )
  })

  it('«Retry» after a lost answer still saves when the look for it is refused', async () => {
    await mount()
    api.call = vi.fn(async (method) => {
      if (method === 'frappe.client.get_list')
        throw refusal('No tienes permiso para leer notas.', 403)
      return {
        name: 'NOTE-4',
        title: 'Pieza el lunes',
        content: '<div>Pieza el lunes</div>',
      }
    })
    box.value.retryNote({
      name: 'tmp-nota-4',
      title: 'Pieza el lunes',
      content: '<div>Pieza el lunes</div>',
      _words: 'Pieza el lunes',
      _failed: true,
      _lost: true,
    })
    await expect(changes[0].saving).resolves.toMatchObject({ name: 'NOTE-4' })
    expect(api.call).toHaveBeenCalledWith(
      'frappe.client.insert',
      expect.anything(),
    )
  })

  it('without a thread, a photo with no signal waits with its words', async () => {
    await mount({ name: '', mobile_no: '521555' })
    await camera()
    await type('Así llegó el equipo.')
    await flush()
    xhrs[0].fail()
    await flush()
    expect(chip()).toBeNull()
    expect(outbox.value).toMatchObject([
      { message: 'Así llegó el equipo.', content_type: 'image', to: '521555' },
    ])
    expect(api.files.size).toBe(1)
  })

  it('without a thread, a photo whose upload failed after a newer pick gives its words back and says why', async () => {
    await mount({ name: '', mobile_no: '521555' })
    await camera()
    await type('Así llegó el equipo.')
    expect(root.querySelector('textarea').value).toBe('')
    await camera(
      new File(['q'.repeat(3000)], 'IMG_2042.jpg', { type: 'image/jpeg' }),
    )
    await flush()
    xhrs[0].refuse('El archivo pesa demasiado.')
    await flush()
    expect(root.querySelector('textarea').value).toBe('Así llegó el equipo.')
    expect(toast.error).toHaveBeenCalledWith('El archivo pesa demasiado.')
    // the newer photo keeps its place over the box
    expect(chip()).not.toBeNull()
  })

  it('«Retry» on a comment that was not saved saves the same words again', async () => {
    await mount()
    api.call = vi.fn(async () => ({
      name: 'COM-1',
      content: '<p>Ya revisé la pantalla</p>',
      owner: 'ana@example.test',
      creation: '2026-12-19 17:00:00',
    }))
    box.value.retryNote({
      name: 'tmp-comentario-1',
      activity_type: 'comment',
      content: '<p>Ya revisé la pantalla</p>',
      _words: '<p>Ya revisé la pantalla</p>',
      _failed: true,
      _reason: 'Sin conexión',
    })
    expect(changes[0]).toMatchObject({
      kind: 'comment',
      row: { name: 'tmp-comentario-1', _pending: true, _failed: false },
    })
    await expect(changes[0].saving).resolves.toMatchObject({
      name: 'COM-1',
      activity_type: 'comment',
    })
    expect(api.call).toHaveBeenCalledWith('crm.api.comment.add_comment', {
      reference_doctype: 'CRM Deal',
      reference_name: expect.any(String),
      content: '<p>Ya revisé la pantalla</p>',
    })
  })

  it('«Enviar documento» on WhatsApp is a bubble at the tap; a refusal takes it away and gives the dialog why', async () => {
    api.commands.enabled.value = true
    const key = await mount()
    const payload = {
      referenceDoctype: 'CRM Deal',
      referenceName: key.split('\u0000')[1],
      doctype: 'Quotation',
      docname: 'QTN-1',
      channel: 'whatsapp',
      to: '521555',
      caption: 'Te comparto tu cotización',
    }
    let answer
    api.sendDocument = vi.fn(
      () => new Promise((resolve, reject) => (answer = { resolve, reject })),
    )
    const refused = api.docSend()(payload)
    expect(pendingSends(key)).toHaveLength(1)
    expect(pendingSends(key)[0]).toMatchObject({
      content_type: 'document',
      message: 'Te comparto tu cotización',
    })
    await flush()
    answer.reject(refusal('La ventana de 24 h está cerrada.'))
    await expect(refused).rejects.toMatchObject({
      messages: ['La ventana de 24 h está cerrada.'],
    })
    await flush()
    expect(pendingSends(key)).toEqual([])
    const sent = api.docSend()(payload)
    await flush()
    answer.resolve({ sent: ['WA-DOC'], channel: 'whatsapp' })
    await expect(sent).resolves.toMatchObject({ inThread: true })
    await flush()
    threadSeen(
      key,
      [row('WA-DOC', 'Hola', { content_type: 'document' })],
      Date.now(),
    )
    expect(pendingSends(key)).toEqual([])
  })
})

describe('a voice note right after another', () => {
  it('the mic tapped again while the last one is stopping records anew, and each note keeps its own sound', async () => {
    const recorders = []
    class Recorder {
      static isTypeSupported = (m) => m === 'audio/mp4'
      constructor(stream) {
        this.stream = stream
        this.state = 'inactive'
        recorders.push(this)
      }
      start() {
        this.state = 'recording'
      }
      stop() {
        this.state = 'inactive'
      }
    }
    const streams = []
    vi.stubGlobal('MediaRecorder', Recorder)
    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      onLine: true,
      mediaDevices: {
        getUserMedia: async () => {
          const track = { stop: vi.fn() }
          streams.push(track)
          return { getTracks: () => [track] }
        },
      },
    })
    const blobs = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob)
      return `blob:${blobs.length}`
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    fakeUploads() // never answered: the uploads stay on their way
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp({
      render: () =>
        h(WhatsAppBox, {
          doctype: 'CRM Deal',
          modelValue: { name: 'DEAL-VOZ2', mobile_no: '521555' },
          whatsapp: reactive({
            reload: vi.fn(),
            attach: '',
            content_type: 'text',
          }),
          reply: {},
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    try {
      app.mount(root)
      await flush()
      const mic = () => root.querySelector('[aria-label="Grabar nota de voz"]')
      const send = () =>
        [...root.querySelectorAll('button')]
          .find((b) => b.textContent.trim() === 'Enviar')
          .click()
      mic().click()
      await flush()
      recorders[0].ondataavailable({ data: new Blob(['a'.repeat(2000)]) })
      send()
      await nextTick()
      // the first recorder has not handed over its last part yet
      mic().click()
      await flush()
      expect(recorders).toHaveLength(2)
      recorders[0].ondataavailable({ data: new Blob(['b'.repeat(1000)]) })
      recorders[0].onstop()
      await flush()
      // the second recording goes on: its bar, its mic
      expect(root.textContent).toContain('Grabando nota de voz…')
      expect(streams[0].stop).toHaveBeenCalled()
      expect(streams[1].stop).not.toHaveBeenCalled()
      expect(blobs[0].size).toBe(3000)
      recorders[1].ondataavailable({ data: new Blob(['c'.repeat(1500)]) })
      send()
      recorders[1].onstop()
      await flush()
      expect(blobs[1].size).toBe(1500)
      expect(
        pendingSends(conversationKey('CRM Deal', 'DEAL-VOZ2')),
      ).toHaveLength(2)
    } finally {
      app.unmount()
      root.remove()
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })

  it('a recorder that stopped by itself (a call took the mic) still sends its note, and what is typed after it goes out', async () => {
    const recorders = []
    class Recorder {
      static isTypeSupported = (m) => m === 'audio/mp4'
      constructor() {
        this.state = 'inactive'
        recorders.push(this)
      }
      start() {
        this.state = 'recording'
      }
      stop() {
        this.state = 'inactive'
      }
    }
    vi.stubGlobal('MediaRecorder', Recorder)
    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      onLine: true,
      mediaDevices: {
        getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
      },
    })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:nota')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const xhrs = fakeUploads()
    const answerUploads = () =>
      xhrs.filter((x) => !x.status).forEach((x) => x.answer('/files/nota.m4a'))
    api.call = vi.fn(async (_, args) => `WA-${args.content_type}`)
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp({
      render: () =>
        h(WhatsAppBox, {
          doctype: 'CRM Deal',
          modelValue: { name: 'DEAL-VOZ3', mobile_no: '521555' },
          whatsapp: reactive({
            reload: vi.fn(),
            attach: '',
            content_type: 'text',
          }),
          reply: {},
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    try {
      app.mount(root)
      await flush()
      root.querySelector('[aria-label="Grabar nota de voz"]').click()
      await flush()
      // the track ended: the recorder handed over its last part and stopped alone
      recorders[0].ondataavailable({ data: new Blob(['a'.repeat(2000)]) })
      recorders[0].state = 'inactive'
      recorders[0].onstop?.()
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Enviar')
        .click()
      await flush()
      answerUploads()
      await flush()
      const box = root.querySelector('textarea')
      box.value = 'Te la aparto'
      box.dispatchEvent(new Event('input'))
      await nextTick()
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      await flush()
      expect(api.call).toHaveBeenCalledWith(
        SEND,
        expect.objectContaining({
          attach: '/files/nota.m4a',
          content_type: 'audio',
        }),
      )
      expect(api.call).toHaveBeenCalledWith(
        SEND,
        expect.objectContaining({ message: 'Te la aparto' }),
      )
    } finally {
      app.unmount()
      root.remove()
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })

  it.each([
    ['in its conversation', { name: 'DEAL-V9', mobile_no: '521' }, {}],
    ['of a number nobody assigned', { name: '', mobile_no: '521' }, {}],
    [
      'before its record loads',
      { name: 'OTRO', mobile_no: '520' },
      { docname: 'DEAL-V10' },
    ],
  ])('a note with no signal, %s: it waits', async (_, doc, props) => {
    class Recorder {
      static isTypeSupported = (m) => m === 'audio/mp4'
      state = 'inactive'
      start() {
        this.state = 'recording'
        this.ondataavailable({ data: new Blob(['a'.repeat(2000)]) })
      }
      stop() {
        this.state = 'inactive'
        setTimeout(() => this.onstop?.(), 0)
      }
    }
    vi.stubGlobal('MediaRecorder', Recorder)
    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      onLine: true,
      mediaDevices: {
        getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
      },
    })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:nota')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    fakeUploads()
    api.noSignal.value = true
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp({
      render: () =>
        h(WhatsAppBox, {
          doctype: 'CRM Deal',
          modelValue: doc,
          whatsapp: reactive({
            reload: vi.fn(),
            attach: '',
            content_type: 'text',
          }),
          reply: {},
          ...props,
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    try {
      app.mount(root)
      await flush()
      root.querySelector('[aria-label="Grabar nota de voz"]').click()
      await flush()
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Enviar')
        .click()
      await flush()
      expect(outbox.value.map((m) => m.content_type)).toEqual(['audio'])
      expect(api.files.size).toBe(1)
    } finally {
      app.unmount()
      root.remove()
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })
})

describe('the Catálogo sheet', () => {
  let app
  let root
  const ITEMS = [
    {
      item_code: 'BOC-XR',
      item_name: 'Bocina iPhone XR',
      price: 650,
      stock: 3,
    },
    {
      item_code: 'BOC-XS',
      item_name: 'Bocina iPhone XS',
      price: 700,
      stock: 2,
    },
  ]
  beforeEach(() => {
    const s = api.inbox
    s.catalogResults.data = { items: ITEMS }
    s.catalogTemplates.data = [
      {
        id: '',
        title: 'Básica',
        intro: '',
        caption: '*{{articulo}}*\n{{precio}}',
        closing: '',
        store_link: 0,
      },
    ]
    s.closeCatalog.mockClear()
    s.sendCatalogItems.mockReset()
    s.catalogStoreLink.mockReset()
  })
  afterEach(() => {
    app?.unmount()
    root?.remove()
  })
  async function mount(ctx) {
    api.inbox.catalogCtx.value = ctx
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ render: () => h(CatalogPicker) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
  }
  const cards = () =>
    [...root.querySelectorAll('[aria-pressed]')].filter((b) =>
      b.getAttribute('aria-label')?.startsWith('Bocina'),
    )

  it('closes at «Enviar» and the conversation shows one bubble per card', async () => {
    const name = `DEAL-CAT${++deals}`
    await mount({
      reference_doctype: 'CRM Deal',
      reference_name: name,
      channel: 'whatsapp',
      to: '521555',
    })
    for (const card of cards()) card.click()
    await flush()
    let answer
    api.inbox.sendCatalogItems.mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    )
    root.querySelector('[data-testid="catalog-send"]').click()
    expect(api.inbox.closeCatalog).toHaveBeenCalledTimes(1)
    const key = conversationKey('CRM Deal', name)
    expect(pendingSends(key).map((b) => b.message)).toEqual([
      '*Bocina iPhone XR*\n$650',
      '*Bocina iPhone XS*\n$700',
    ])
    await flush()
    const [codes, , ctx] = api.inbox.sendCatalogItems.mock.calls[0]
    expect(codes).toEqual(['BOC-XR', 'BOC-XS'])
    expect(ctx.reference_name).toBe(name)
    // the server took the first card and refused the second
    answer({
      sent: ['BOC-XR'],
      skipped: [{ item_code: 'BOC-XS', reason: 'send_failed' }],
      intro: '',
      closing: '',
    })
    await flush()
    const [first, second] = pendingSends(key)
    expect(first._failed).toBe(false)
    expect(second).toMatchObject({
      _failed: true,
      _reason: 'WhatsApp did not accept it.',
    })
    // «Reintentar» sends that card alone
    api.inbox.sendCatalogItems.mockResolvedValue({
      sent: ['BOC-XS'],
      skipped: [],
    })
    retrySend(second)
    await flush()
    expect(api.inbox.sendCatalogItems.mock.calls[1][0]).toEqual(['BOC-XS'])
    expect(second._failed).toBe(false)
  })

  async function reviewWithStoreLink() {
    const name = `DEAL-CAT${++deals}`
    api.inbox.catalogResults.data = {
      items: ITEMS,
      store: { route: '/tienda' },
    }
    api.inbox.catalogStoreLink.mockResolvedValue({
      url: 'https://tienda.example/b',
    })
    await mount({
      reference_doctype: 'CRM Deal',
      reference_name: name,
      channel: 'whatsapp',
      to: '521555',
    })
    cards()[0].click()
    await flush()
    root.querySelector('[data-testid="catalog-review-open"]').click()
    await flush()
    // the worker switches the store link on: the link is made
    root.querySelector('[data-testid="store-link-toggle"]').click()
    await flush()
    expect(api.inbox.catalogStoreLink).toHaveBeenCalledTimes(1)
    api.inbox.sendCatalogItems.mockResolvedValue({ sent: ['BOC-XR'] })
    return conversationKey('CRM Deal', name)
  }

  it('sends the store link the sheet showed, in its own bubble after the cards', async () => {
    const key = await reviewWithStoreLink()
    root.querySelector('[data-testid="catalog-send"]').click()
    expect(pendingSends(key).map((b) => b.message)).toEqual([
      '*Bocina iPhone XR*\n$650',
      'Ve más en la tienda: https://tienda.example/b',
    ])
    await flush()
    const [, texts] = api.inbox.sendCatalogItems.mock.calls[0]
    expect(texts.closing).toBe('Ve más en la tienda: https://tienda.example/b')
  })

  it('a store link switched off after it was made never reaches the customer', async () => {
    const key = await reviewWithStoreLink()
    root.querySelector('[data-testid="store-link-toggle"]').click()
    await flush()
    root.querySelector('[data-testid="catalog-send"]').click()
    expect(pendingSends(key).map((b) => b.message)).toEqual([
      '*Bocina iPhone XR*\n$650',
    ])
    await flush()
    const [, texts] = api.inbox.sendCatalogItems.mock.calls[0]
    expect(texts.closing).toBe('')
  })

  it('sent from the pick step, the store line holds its place until the link is made', async () => {
    const name = `DEAL-CAT${++deals}`
    api.inbox.catalogResults.data = {
      items: ITEMS,
      store: { route: '/tienda' },
    }
    api.inbox.catalogTemplates.data = [
      {
        id: 'con-tienda',
        title: 'Con tienda',
        intro: '',
        caption: '*{{articulo}}*\n{{precio}}',
        closing: '',
        store_link: 1,
      },
    ]
    let made
    api.inbox.catalogStoreLink.mockImplementation(
      () => new Promise((resolve) => (made = resolve)),
    )
    api.inbox.sendCatalogItems.mockResolvedValue({
      sent: ['BOC-XR'],
      closing: 'sent',
    })
    await mount({
      reference_doctype: 'CRM Deal',
      reference_name: name,
      channel: 'whatsapp',
      to: '521555',
    })
    cards()[0].click()
    await flush()
    root.querySelector('[data-testid="catalog-send"]').click()
    const key = conversationKey('CRM Deal', name)
    expect(pendingSends(key).map((b) => b.message)).toEqual([
      '*Bocina iPhone XR*\n$650',
      'Ve más en la tienda: …',
    ])
    await flush()
    made({ url: 'https://tienda.example/c' })
    await flush()
    expect(pendingSends(key)[1].message).toBe(
      'Ve más en la tienda: https://tienda.example/c',
    )
    const [, texts] = api.inbox.sendCatalogItems.mock.calls[0]
    expect(texts.closing).toBe('Ve más en la tienda: https://tienda.example/c')
  })

  it('an unassigned number’s catalog still waits for the send, then closes', async () => {
    await mount({
      reference_doctype: '',
      reference_name: '',
      channel: 'whatsapp',
      to: '521555',
    })
    cards()[0].click()
    await flush()
    api.inbox.sendCatalogItems.mockResolvedValue({ sent_count: 1, skipped: [] })
    root.querySelector('[data-testid="catalog-send"]').click()
    expect(api.inbox.closeCatalog).not.toHaveBeenCalled()
    await flush()
    expect(api.inbox.closeCatalog).toHaveBeenCalledTimes(1)
  })
})
