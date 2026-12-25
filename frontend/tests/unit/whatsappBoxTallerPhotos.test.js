/* eslint-disable vue/one-component-per-file -- Test-local UI boundary doubles. */
// The composer's «Fotos del taller»: offered on a deal or lead conversation of a
// tenant with Taller (the «+» menu), never on an unassigned thread; the
// Reparación tab's «Enviar al chat» opens it on that same deal's conversation.
// And its saved replies and templates: one button, never rows of chips. And a
// file dropped on it waits over the composer as the reply’s attachment.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive } from 'vue'

const api = vi.hoisted(() => ({
  inbox: null,
  capture: vi.fn(),
  addon: null,
  commandsEnabled: null,
  data: {
    'crm.api.whatsapp.get_quick_replies': [
      { label: 'Horario', text: 'Abrimos de 10 a 7.' },
    ],
    'crm.api.whatsapp.get_quick_templates': [
      { name: 'volvio_stock-es_MX', template: 'Ya tenemos tu producto.' },
      { name: 'equipo_listo-', template: 'Tu equipo está listo.' },
    ],
  },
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
  return {
    createResource: (options) => ({
      data: api.data[options?.url] || [],
      loading: false,
      fetch: vi.fn(),
      reload: vi.fn(),
      submit: vi.fn(),
    }),
    call: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
    Textarea: passthrough('div'),
    TextInput: passthrough('div'),
    Dialog: { render: () => null },
    Button: passthrough('span'),
    FileUploader: defineComponent({
      setup:
        (_, { slots }) =>
        () =>
          h('div', slots.default?.({ openFileSelector: () => {} })),
    }),
    // the «+» menu: its options as buttons, so a test can read and tap them
    Dropdown: defineComponent({
      props: { options: { type: Array, default: () => [] } },
      setup: (props) => () =>
        h(
          'div',
          { 'data-testid': 'attach-menu' },
          props.options.map((o) =>
            h('button', { type: 'button', onClick: o.onClick }, o.label),
          ),
        ),
    }),
  }
})
vi.mock('frappe-ui/experimental', () => ({
  TextEditor: { render: () => null },
}))
vi.mock('@framework/ui', () => ({
  useTelemetry: () => ({ capture: api.capture }),
}))
vi.mock('@/stores/users', () => ({
  usersStore: () => ({ users: { data: null } }),
}))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})
vi.mock('@/composables/inbox', async () => {
  const { ref } = await import('vue')
  api.inbox = {
    notifyTyping: () => {},
    aiEnabled: ref(false),
    composerDraft: ref(null),
    hasTaller: ref(true),
    tallerPhotosRequest: ref(null),
    threadTools: ref([]),
    openThreadTool: vi.fn(),
  }
  return api.inbox
})
vi.mock('@/utils/crmCapabilities', async () => {
  const { ref } = await import('vue')
  api.addon = ref(false)
  return { addonAvailable: api.addon }
})
vi.mock('@/composables/outbox', async (importOriginal) => ({
  ...(await importOriginal()),
  loadOutboxSheet: vi.fn(async () => {}),
}))
vi.mock('@/composables/composerCommands', async () => {
  const { reactive, ref } = await import('vue')
  return {
    renderTemplate: (t) => t,
    useComposerCommands: () => ({
      catalog: ref(null),
      catalogLoading: ref(false),
      loadCatalog: vi.fn(),
      docDialog: reactive({ open: false, doctype: '' }),
      saveDialog: reactive({ open: false, body: '' }),
      charge: reactive({ open: false, mounted: false }),
      enabled: (api.commandsEnabled ||= ref(false)),
      items: ref([]),
    }),
  }
})
vi.mock('@/composables/slashCommands', async () => {
  const { ref } = await import('vue')
  const { templateLabel } = await vi.importActual('@/composables/slashCommands')
  return {
    templateLabel,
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
vi.mock('@/components/IconPicker.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/components/Composer/SlashCommandMenu.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/components/Composer/SendDocumentDialog.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/components/Composer/SaveTemplateDialog.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/components/Composer/TemplateHoles.vue', () => ({
  default: { render: () => null },
}))
// The sheet itself is tested on its own; here only what the composer hands it.
vi.mock('@/components/doco/TallerPhotoSheet.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    __esModule: true, // defineAsyncComponent unwraps .default only for a module
    default: defineComponent({
      props: {
        open: Boolean,
        doctype: String,
        name: String,
        to: String,
        account: String,
        preselect: Object,
      },
      setup: (props) => () =>
        props.open
          ? h('div', {
              'data-testid': 'taller-sheet',
              'data-doctype': props.doctype,
              'data-name': props.name,
              'data-to': props.to,
              'data-account': props.account,
              'data-order': props.preselect?.order || '',
            })
          : null,
    }),
  }
})
import WhatsAppBox from '@/components/Activities/WhatsAppBox.vue'

let app, root
// the sheet is an async component: its first import resolves on a later task
const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
const menuItem = () =>
  [...root.querySelectorAll('[data-testid="attach-menu"] button')].find(
    (b) => b.textContent.trim() === 'Fotos del taller',
  )
const sheet = () => root.querySelector('[data-testid="taller-sheet"]')

async function mount(
  props = {},
  doc = { name: 'DEAL-1', mobile_no: '5215551112222' },
) {
  const state = reactive({ doc })
  root = document.createElement('div')
  document.body.append(root)
  app = createApp(
    defineComponent({
      setup: () => () =>
        h(WhatsAppBox, {
          doctype: 'CRM Deal',
          modelValue: state.doc,
          whatsapp: { reload: vi.fn() },
          reply: {},
          ...props,
        }),
    }),
  )
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  await settle()
  return state
}

beforeEach(() => {
  api.inbox.hasTaller.value = true
  api.inbox.tallerPhotosRequest.value = null
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  app = null
})

describe('WhatsApp composer «Fotos del taller»', () => {
  it('is offered on a deal and a lead conversation, from the «+» menu', async () => {
    await mount({ whatsappAccount: 'Taller Centro' })
    expect(menuItem()).toBeTruthy()
    menuItem().click()
    await settle()
    expect(sheet().dataset).toMatchObject({
      doctype: 'CRM Deal',
      name: 'DEAL-1',
      to: '5215551112222',
      account: 'Taller Centro',
    })
    app.unmount()
    root.remove()
    await mount(
      { doctype: 'CRM Lead' },
      { name: 'LEAD-1', mobile_no: '521555' },
    )
    menuItem().click()
    await settle()
    expect(sheet().dataset.name).toBe('LEAD-1')
  })

  it('is not offered without Taller or on an unassigned thread', async () => {
    api.inbox.hasTaller.value = false
    await mount()
    expect(menuItem()).toBeUndefined()
    app.unmount()
    root.remove()
    api.inbox.hasTaller.value = true
    await mount({ doctype: '', replyOnly: true, toOverride: '521555' })
    expect(menuItem()).toBeUndefined()
  })

  it('opens on the Reparación tab’s request only for that same deal', async () => {
    api.inbox.tallerPhotosRequest.value = {
      deal: 'DEAL-2',
      order: 'RO-9',
      photo: '',
    }
    await mount()
    expect(sheet()).toBeNull()
    expect(api.inbox.tallerPhotosRequest.value).not.toBeNull()
    api.inbox.tallerPhotosRequest.value = {
      deal: 'DEAL-1',
      order: 'RO-7',
      photo: '',
    }
    await settle()
    expect(sheet().dataset.order).toBe('RO-7')
    expect(api.inbox.tallerPhotosRequest.value).toBeNull()
  })
})

describe('WhatsApp composer replies and templates', () => {
  const button = () => root.querySelector('[data-testid="replies-button"]')
  const panel = () => root.querySelector('[data-testid="quick-panel"]')
  afterEach(() => {
    api.addon.value = false
    api.commandsEnabled.value = false
  })

  it('keeps them behind one button, templates by name instead of their key', async () => {
    await mount()
    expect(panel()).toBeNull()
    expect(root.textContent).not.toContain('volvio_stock')
    button().click()
    await settle()
    expect(panel().textContent).toContain('Horario')
    expect(panel().textContent).toContain('Volvio stock')
    expect(panel().textContent).toContain('Equipo listo')
    expect(panel().textContent).not.toContain('volvio_stock-es_MX')
    expect(button().getAttribute('aria-label')).toBe('Respuestas y plantillas')
  })

  it('opens the «/» menu instead where the composer has it', async () => {
    api.commandsEnabled.value = true
    await mount()
    button().click()
    await settle()
    expect(panel()).toBeNull()
  })

  it('offers the catálogo in the «+» menu, not as a chip', async () => {
    api.addon.value = true
    await mount()
    const items = [
      ...root.querySelectorAll('[data-testid="attach-menu"] button'),
    ].map((b) => b.textContent.trim())
    expect(items).toContain('Catálogo')
  })
})

describe('WhatsApp composer: a dropped file', () => {
  const MB = 1024 * 1024
  const zone = () => root.querySelector('[data-testid="composer-drop"]')
  const chip = () => root.querySelector('[data-testid="pending-attach"]')
  let uploads, toast
  beforeEach(async () => {
    ;({ toast } = await import('frappe-ui'))
    toast.error.mockReset()
    toast.success.mockReset()
    // upload_file goes by XMLHttpRequest (for its progress), answered at once
    uploads = []
    vi.stubGlobal(
      'XMLHttpRequest',
      class {
        constructor() {
          this.upload = {}
        }
        open(method, url) {
          this.url = url
        }
        setRequestHeader() {}
        abort() {}
        send(body) {
          this.body = body
          uploads.push(this)
          this.status = 200
          this.responseText = JSON.stringify({
            message: { file_url: '/files/cotizacion.pdf' },
          })
          setTimeout(() => this.onload(), 0)
        }
      },
    )
  })
  afterEach(() => vi.unstubAllGlobals())
  function drop(files) {
    const event = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', {
      value: { types: ['Files'], files },
    })
    zone().dispatchEvent(event)
    return event
  }
  const pdf = (size = 200 * 1024) =>
    new File([new Uint8Array(size)], 'cotizacion.pdf', {
      type: 'application/pdf',
    })

  it('waits over the composer as the reply’s file, filed on the record', async () => {
    await mount()
    expect(drop([pdf()]).defaultPrevented).toBe(true)
    // over the composer at the drop, before the upload answers
    await nextTick()
    expect(chip().textContent).toContain('Archivo adjunto')
    expect(chip().querySelector('[role="progressbar"]')).not.toBeNull()
    await settle()
    expect(uploads).toHaveLength(1)
    expect(uploads[0].url).toBe('/api/method/upload_file')
    expect(uploads[0].body.get('doctype')).toBe('CRM Deal')
    expect(uploads[0].body.get('docname')).toBe('DEAL-1')
    expect(chip().textContent).toContain('Archivo adjunto')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('takes the first of several and says so', async () => {
    await mount()
    drop([pdf(), pdf()])
    await settle()
    expect(uploads).toHaveLength(1)
    expect(toast.success).toHaveBeenCalledWith(
      'Va el primer archivo; manda los demás en otro mensaje.',
    )
  })

  it('refuses a file past WhatsApp’s limit before uploading it', async () => {
    await mount()
    drop([
      new File([new Uint8Array(17 * MB)], 'video.mp4', { type: 'video/mp4' }),
    ])
    await settle()
    expect(uploads).toHaveLength(0)
    expect(toast.error).toHaveBeenCalledWith(
      'WhatsApp acepta videos de hasta 16 MB; este pesa 17.0 MB.',
    )
    expect(chip()).toBeNull()
  })

  it('a photo still past the limit once cut down says why on its chip and never goes up', async () => {
    await mount()
    // this browser cannot read it, so it cannot be made lighter
    drop([
      new File([new Uint8Array(6 * MB)], 'foto.png', { type: 'image/png' }),
    ])
    await settle()
    expect(uploads).toHaveLength(0)
    expect(chip().textContent).toContain(
      'WhatsApp acepta fotos de hasta 5 MB; este pesa 6.0 MB.',
    )
    expect(
      [...chip().querySelectorAll('button')].map((b) => b.textContent.trim()),
    ).not.toContain('Retry')
  })
})
