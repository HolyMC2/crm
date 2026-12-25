import { readFileSync } from 'node:fs'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  attachKind,
  attachKindLabel,
  attachProblem,
  firstFile,
} from '@/utils/composerAttach'
import {
  createApp,
  defineComponent,
  h,
  nextTick,
  onMounted,
  reactive,
  ref,
} from 'vue'
import CommentBox from '@/components/CommentBox.vue'
import { call } from 'frappe-ui'
import ChannelComposer from '@/components/doco/channel/ChannelComposer.vue'
import Chatflows from '@/pages/Chatflows.vue'
import ChatReadingSettings from '@/components/doco/inbox/ChatReadingSettings.vue'
import {
  cubetaChips,
  cubetaLabel,
  CUBETAS,
  triajeLine,
} from '@/components/correo/correo'
import EmailContent from '@/components/Activities/EmailContent.vue'
import SaveTemplateDialog from '@/components/Composer/SaveTemplateDialog.vue'
import SendDocumentDialog from '@/components/Composer/SendDocumentDialog.vue'
import { gemoji } from 'gemoji'
import { isEmoji } from '@/utils/emoji'
import { useStubs } from './helpers/mockSwitch.js'
import { until } from './helpers/until.js'

const state = vi.hoisted(() => ({ coreLoads: 0 }))

vi.mock('@/components/editor/composerParts.js', () => {
  state.coreLoads++
  const passthrough = (name) =>
    defineComponent({
      name,
      setup:
        (_, { slots }) =>
        () =>
          h('div', { class: name }, slots.default?.()),
    })
  const ComposerEditor = defineComponent({
    name: 'ComposerEditor',
    props: [
      'editable',
      'placeholder',
      'doctype',
      'docname',
      'mentions',
      'email',
    ],
    setup(props, { expose, slots }) {
      const editor = ref(null)
      onMounted(() => {
        editor.value = {
          mentions: props.mentions?.(),
          commands: { focus: () => {} },
        }
      })
      expose({ editor })
      return () => h('div', { class: 'composer-core' }, slots.default?.())
    },
  })
  return {
    ComposerEditor,
    ComposerToolbar: passthrough('ComposerToolbar'),
    EditorContent: passthrough('EditorContent'),
    EditorTableMenu: passthrough('EditorTableMenu'),
  }
})

vi.mock('@/components/IconPicker.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/AttachmentItem.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/utils', () => ({ submitShortcutLabel: 'Ctrl+Enter' }))

vi.mock('@/stores/users', () => ({
  usersStore: () => ({
    users: {
      data: {
        crmUsers: [{ name: 'ana@example.test', full_name: 'Ana', enabled: 1 }],
      },
    },
  }),
}))

vi.mock('@framework/ui', () => ({
  useTelemetry: () => ({ capture: () => {} }),
}))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      composerLazyEditor: () => ({
        FileUploader: { inheritAttrs: false, template: '<span />' },
        Button: { inheritAttrs: false, template: '<button />' },
      }),
      channelComposerWhatsapp: () => ({
        call: vi.fn(),
        toast: { error: vi.fn(), success: vi.fn() },
        Dialog: { template: '<div><slot /></div>' },
        Button: {
          props: ['label'],
          emits: ['click'],
          template: '<button @click="$emit(\'click\')">{{ label }}</button>',
        },
      }),
      chatflowRecovery: () => ({
        call: (...args) => state2.call(...args),
        toast: { error: vi.fn(), success: vi.fn() },
        createResource: () =>
          (state2.resource = reactive({
            data: [{ name: 'FLOW-1', flow_name: 'Existing flow' }],
            error: null,
            loading: false,
            reload: vi.fn(),
          })),
      }),
      chatReadingSettings: () => ({ call: (...args) => state3.call(...args) }),
      composerDialogs: () => {
        state4.toast = {
          success: vi.fn(),
          error: vi.fn(),
          loading: vi.fn(() => 'going-1'),
          dismiss: vi.fn(),
        }
        return {
          call: (...args) => state4.call(...args),
          toast: state4.toast,
          Dialog: {
            props: ['modelValue', 'title'],
            template:
              '<div v-if="modelValue" role="dialog"><slot /><slot name="actions" /></div>',
          },
          Button: {
            props: ['label', 'disabled'],
            emits: ['click'],
            template:
              '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
          },
        }
      },
    },
    importOriginal,
  ),
)

const state4 = vi.hoisted(() => ({ call: null, toast: null }))

// Plain holder, set before each mount: the component reads it at setup.
const h2 = vi.hoisted(() => ({ manual: { value: false } }))

vi.mock('@/composables/whatsapp', () => ({ whatsappManual: h2.manual }))

const state2 = vi.hoisted(() => ({
  call: vi.fn(),
  confirm: null,
  leave: null,
  resource: null,
}))

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: (guard) => {
    state2.leave = guard
  },
  onBeforeRouteUpdate: () => {},
}))

vi.mock('@/utils/dialogs', () => ({
  confirmDialog: (options) => {
    state2.confirm = options
  },
}))

vi.mock('@/utils/crmCapabilities', () => ({ hasApp: () => false }))

vi.mock('@/components/doco/flows/StepCardList.vue', () => ({
  default: { render: () => null },
}))

const state3 = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    chipClass: () => 'chip',
    BottomSheet: { render: () => null },
    Segmented: { props: ['modelValue'], setup: () => () => h('div') },
    Switch: {
      props: ['modelValue', 'label', 'description', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (p, { attrs, emit }) =>
        () =>
          h('input', {
            ...attrs,
            type: 'checkbox',
            checked: p.modelValue,
            disabled: p.disabled,
            'aria-label': p.label,
            onChange: (e) => emit('update:modelValue', e.target.checked),
          }),
    },
    Field: {
      props: ['modelValue', 'label', 'type', 'options', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (p, { attrs, emit }) =>
        () =>
          p.type === 'select'
            ? h(
                'select',
                {
                  ...attrs,
                  value: p.modelValue,
                  onChange: (e) => emit('update:modelValue', e.target.value),
                },
                (p.options || []).map((o) =>
                  h('option', { value: o.value }, o.label),
                ),
              )
            : h('input', { ...attrs, value: p.modelValue }),
    },
  }
})

// A file dropped or pasted into a reply: the WhatsApp kind it goes as, and why it
// can't go when it is past WhatsApp's own limit.
describe('composerAttach', () => {
  beforeAll(() => useStubs('composerAttach'))

  const MB = 1024 * 1024

  const file = (type, size) => ({ type, size, name: 'x' })

  describe('composerAttach', () => {
    it('sends JPEG and PNG as a photo, MP4 as a video, any audio as audio', () => {
      expect(attachKind(file('image/jpeg', 1))).toBe('image')
      expect(attachKind(file('image/png', 1))).toBe('image')
      expect(attachKind(file('video/mp4', 1))).toBe('video')
      expect(attachKind(file('audio/ogg', 1))).toBe('audio')
    })

    it('sends what WhatsApp takes only as a file as a document', () => {
      for (const type of [
        'image/webp',
        'image/heic',
        'video/quicktime',
        'application/pdf',
        '',
      ])
        expect(attachKind(file(type, 1))).toBe('document')
    })

    it('says why a file past the limit cannot go, with its size', () => {
      expect(attachProblem(file('image/png', 6 * MB))).toBe(
        'WhatsApp acepta fotos de hasta 5 MB; este pesa 6.0 MB.',
      )
      expect(attachProblem(file('video/mp4', 20 * MB))).toContain('16 MB')
      expect(attachProblem(file('application/pdf', 60 * MB))).toBe('')
      expect(attachProblem(file('image/png', 0))).toBe('El archivo está vacío.')
      expect(attachProblem(null)).toBe('El archivo está vacío.')
    })

    it('names what waits over the composer', () => {
      expect(attachKindLabel('image')).toBe('Foto adjunta')
      expect(attachKindLabel('document')).toBe('Archivo adjunto')
    })

    it('takes the first file of a drop or paste and tells when more came', () => {
      const a = file('image/png', 1),
        b = file('application/pdf', 1)
      expect(firstFile({ files: [a, b] })).toEqual({ file: a, more: true })
      expect(firstFile({ files: [a] })).toEqual({ file: a, more: false })
      expect(firstFile({ files: [] })).toEqual({ file: null, more: false })
      expect(firstFile(null)).toEqual({ file: null, more: false })
    })
  })
})

// A composer mounts its editor core the first time it opens, keeps it afterwards,
// and tells its caller when the TipTap instance is there.
// «Guardar como plantilla» and «Enviar documento» close at the tap; the composer
// shows what is going, and a refusal opens the dialog again as it was, with why.
describe('composerDialogs', () => {
  beforeAll(() => useStubs('composerDialogs'))
  let app
  let el
  afterEach(() => {
    app?.unmount()
    el?.remove()
    state4.toast.success.mockClear()
    state4.toast.error.mockClear()
    state4.toast.loading.mockClear()
    state4.toast.dismiss.mockClear()
  })
  const refused = (message, status = 417) =>
    Object.assign(new Error(message), { messages: [message], status })
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }
  function mount(component, props = {}) {
    const open = ref(true)
    const events = []
    el = document.createElement('div')
    document.body.append(el)
    app = createApp({
      render: () =>
        h(component, {
          modelValue: open.value,
          'onUpdate:modelValue': (v) => (open.value = v),
          onSaving: (row) => events.push(['saving', row]),
          onSaved: (row, local) => events.push(['saved', row, local]),
          onRefused: (local) => events.push(['refused', local]),
          onSent: (res) => events.push(['sent', res]),
          ...props,
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    return { open, events }
  }
  const button = (label) =>
    [...el.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === label,
    )
  async function fill(selector, value) {
    const field = el.querySelector(selector)
    field.value = value
    field.dispatchEvent(new Event('input'))
    await nextTick()
  }

  it('«Guardar como plantilla» closes at the tap with the template listed, and the saved row takes its place', async () => {
    let answer
    state4.call = vi.fn(() => new Promise((resolve) => (answer = resolve)))
    const { open, events } = mount(SaveTemplateDialog, { body: '' })
    await nextTick()
    await fill('input[type="text"]', 'Horario')
    await fill('textarea', 'Abrimos de 10 a 8.')
    button('Guardar').click()
    await nextTick()
    expect(open.value).toBe(false)
    expect(events[0]).toEqual([
      'saving',
      expect.objectContaining({ title: 'Horario', body: 'Abrimos de 10 a 8.' }),
    ])
    const saved = { id: 'CR-1', kind: 'reply', title: 'Horario' }
    answer(saved)
    await settle()
    expect(events[1]).toEqual(['saved', saved, events[0][1]])
  })

  it('a refused template opens the dialog again as it was, with why', async () => {
    state4.call = vi.fn(async () => {
      throw refused('Ya existe una plantilla con el atajo /horario.')
    })
    const { open, events } = mount(SaveTemplateDialog, { body: '' })
    await nextTick()
    await fill('input[type="text"]', 'Horario')
    await fill('textarea', 'Abrimos de 10 a 8.')
    button('Guardar').click()
    await settle()
    expect(open.value).toBe(true)
    expect(events.map((e) => e[0])).toEqual(['saving', 'refused'])
    // the state in a short word, then why
    expect(
      el
        .querySelector('[data-testid="template-refused"]')
        .textContent.replace(/\s+/g, ' ')
        .trim(),
    ).toBe('Not saved. Ya existe una plantilla con el atajo /horario.')
    expect(el.querySelector('input[type="text"]').value).toBe('Horario')
    expect(state4.toast.success).not.toHaveBeenCalled()
  })

  const CATALOG = {
    commands: [
      {
        kind: 'document',
        doctype: 'Quotation',
        label: 'Cotización',
        available: true,
      },
    ],
    documents: {
      Quotation: [{ name: 'QTN-1', title: 'QTN-1', date: '2026-12-01' }],
    },
    channels: [
      {
        value: 'whatsapp',
        label: 'WhatsApp',
        available: true,
        recipients: ['521555'],
        window_open: true,
      },
      {
        value: 'email',
        label: 'Correo',
        available: true,
        recipients: ['ana@example.test'],
      },
    ],
  }
  // a deal of its own per mount: the previews are kept a minute by deal, and one a slow
  // machine asked for in an earlier test must not answer this one
  let deals = 0
  const documentProps = (extra = {}) => ({
    referenceDoctype: 'CRM Deal',
    referenceName: `DEAL-${++deals}`,
    doctype: 'Quotation',
    channel: 'whatsapp',
    catalog: CATALOG,
    ...extra,
  })

  it('«Enviar documento» closes at the tap and hands the send to the composer, which shows it in the thread', async () => {
    state4.call = vi.fn(async () => null)
    let answer
    const send = vi.fn(() => new Promise((resolve) => (answer = resolve)))
    const { open, events } = mount(SendDocumentDialog, documentProps({ send }))
    await settle()
    button('Enviar').click()
    await nextTick()
    expect(open.value).toBe(false)
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        docname: 'QTN-1',
        channel: 'whatsapp',
        to: '521555',
      }),
    )
    answer({ sent: ['WA-DOC'], channel: 'whatsapp', inThread: true })
    await settle()
    // the bubble in the thread says it: no toast on top
    expect(state4.toast.loading).not.toHaveBeenCalled()
    expect(state4.toast.success).not.toHaveBeenCalled()
    expect(events.at(-1)[0]).toBe('sent')
  })

  describe('a quote as its own page to sign and pay', () => {
    const sheet = (over = {}) => ({
      available: true,
      can_ask: true,
      off: null,
      problems: [],
      stamp: 'c:100:abc',
      payment_enabled: true,
      ways: ['Mercado Pago'],
      request: null,
      share: null,
      ...over,
    })
    const server = (page) =>
      vi.fn(async (method, args) => {
        if (method.endsWith('deal_sheet')) return page
        if (method.endsWith('deal_page_preview')) return { html: '<p>x</p>' }
        if (method.endsWith('preview_document_message'))
          return args.as_page
            ? { caption: 'Revísala y fírmala', print_format: null }
            : { caption: 'Va el PDF', print_format: 'Cotización' }
        return null
      })
    const modes = () =>
      [...el.querySelectorAll('[data-modo]')].map((b) => [
        b.dataset.modo,
        b.textContent.trim(),
        b.getAttribute('aria-pressed'),
      ])
    const words = () => el.querySelector('textarea').value
    const ready = async (text) => {
      await vi.waitFor(() => expect(words()).toBe(text))
      await settle()
    }

    it('leads where the shop has it on, and goes with one key and the quote as seen', async () => {
      state4.call = server(sheet())
      const send = vi.fn(async () => ({ inThread: true }))
      mount(SendDocumentDialog, documentProps({ send }))
      await ready('Revísala y fírmala')
      expect(modes()).toEqual([
        ['page', 'Página para firmar y pagar', 'true'],
        ['pdf', 'PDF', 'false'],
      ])
      button('Enviar').click()
      await settle()
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          asPage: true,
          stamp: 'c:100:abc',
          requestId: expect.stringMatching(/^[0-9a-f]{32}$/),
          printFormat: '',
        }),
      )
    })

    it('the PDF is one tap away and takes its own words', async () => {
      state4.call = server(sheet())
      const send = vi.fn(async () => ({ inThread: true }))
      mount(SendDocumentDialog, documentProps({ send }))
      await ready('Revísala y fírmala')
      el.querySelector('[data-modo="pdf"]').click()
      await ready('Va el PDF')
      button('Enviar').click()
      await settle()
      expect(send.mock.calls[0][0].asPage).toBeUndefined()
    })

    it('says only «para firmar» when the shop takes no payment there', async () => {
      state4.call = server(sheet({ payment_enabled: false, ways: [] }))
      mount(SendDocumentDialog, documentProps())
      await ready('Revísala y fírmala')
      expect(modes()[0][1]).toBe('Página para firmar')
    })

    it('off: the PDF leads as always, and the page says so and does not go', async () => {
      state4.call = server(
        sheet({ off: { message: 'Está apagada.', actions: ['enable'] } }),
      )
      mount(SendDocumentDialog, documentProps())
      await ready('Va el PDF')
      expect(modes()[1][2]).toBe('true')
      el.querySelector('[data-modo="page"]').click()
      await vi.waitFor(() => expect(el.textContent).toContain('Está apagada.'))
      expect(button('Enviar').disabled).toBe(true)
    })

    it('«Pedir firma» opens on its own quote and on the page', async () => {
      state4.call = server(sheet({ off: { message: 'Apagada', actions: [] } }))
      mount(
        SendDocumentDialog,
        documentProps({
          referenceName: 'DEAL-X',
          openOn: 'QTN-0',
          openAs: 'page',
          catalog: {
            ...CATALOG,
            documents: {
              Quotation: [
                { name: 'QTN-1', date: '2026-12-01' },
                { name: 'QTN-0', date: '2026-11-01' },
              ],
            },
          },
        }),
      )
      await vi.waitFor(() => expect(modes()[0]?.[2]).toBe('true'))
      const asked = state4.call.mock.calls.find(([m]) =>
        m.endsWith('deal_sheet'),
      )
      expect(asked[1]).toEqual({ deal: 'DEAL-X', quotation: 'QTN-0' })
    })
  })

  describe('the format it goes out in', () => {
    const FORMATS = [
      { name: 'Cotización', label: 'Cotización', default: true },
      { name: 'Quotation Standard', label: 'Quotation Standard' },
      { name: 'Formato de mi tienda', label: 'Formato de mi tienda' },
    ]
    const server = (over = {}) =>
      vi.fn(async (method, args) => {
        if (method.endsWith('preview_document_message'))
          return { caption: 'Hola', print_format: 'Cotización', ...over }
        if (method.endsWith('print_formats')) return FORMATS
        if (method.endsWith('vista_previa'))
          return { html: `<p>${args.formato}</p>`, formato: args.formato }
        return null
      })
    const chips = () =>
      [...el.querySelectorAll('[data-formato]')].map((b) => [
        b.dataset.formato,
        b.getAttribute('aria-pressed'),
      ])
    const ready = async () => {
      await vi.waitFor(() => expect(chips().length).toBeGreaterThan(0))
      await settle()
    }
    const pages = () =>
      state4.call.mock.calls
        .filter(([m]) => m.endsWith('vista_previa'))
        .map(([, args]) => args.formato)
    beforeEach(() => localStorage.clear())

    it('shows the page in the shop’s own format and sends the one picked', async () => {
      state4.call = server()
      const send = vi.fn(async () => ({ inThread: true }))
      mount(SendDocumentDialog, documentProps({ send }))
      await ready()
      // the ones meant for a customer; the shop's other one is a tap away
      expect(chips()).toEqual([
        ['Cotización', 'true'],
        ['Quotation Standard', 'false'],
      ])
      expect(pages()).toEqual(['Cotización'])
      el.querySelector('[data-testid="send-format-more"]').click()
      await nextTick()
      el.querySelector('[data-formato="Formato de mi tienda"]').click()
      await settle()
      expect(pages().at(-1)).toBe('Formato de mi tienda')
      button('Enviar').click()
      await settle()
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ printFormat: 'Formato de mi tienda' }),
      )
    })

    it('the whole page has no letterhead to turn off: the PDF always carries it', async () => {
      const { default: PrintPreview } = await import(
        '@/components/impresion/PrintPreview.vue'
      )
      expect(PrintPreview.props.sends).toBeTruthy()
      const editor = readFileSync(
        'src/components/doco/inbox/QuoteEditor.vue',
        'utf8',
      )
      const picker = readFileSync(
        'src/components/impresion/SendFormat.vue',
        'utf8',
      )
      for (const source of [editor, picker])
        expect(source).toMatch(/<PrintPreview[^>]*\n\s+sends\n/)
    })

    it('starts on the last one this person used, and on the shop’s when that one is gone', async () => {
      state4.call = server()
      localStorage.setItem(
        'muelle:formato-al-enviar:guest',
        JSON.stringify({ Quotation: 'Quotation Standard' }),
      )
      mount(SendDocumentDialog, documentProps())
      await ready()
      expect(chips()).toContainEqual(['Quotation Standard', 'true'])
      app.unmount()
      localStorage.setItem(
        'muelle:formato-al-enviar:guest',
        JSON.stringify({ Quotation: 'Borrado' }),
      )
      mount(SendDocumentDialog, documentProps())
      await ready()
      expect(chips()).toContainEqual(['Cotización', 'true'])
    })

    it('offers nothing to choose where the server has no format to say', async () => {
      state4.call = server({ print_format: null })
      const send = vi.fn(async () => ({ inThread: true }))
      // another deal: a document's preview is kept for a minute
      mount(
        SendDocumentDialog,
        documentProps({ send, referenceName: 'DEAL-2' }),
      )
      await vi.waitFor(() =>
        expect(el.querySelector('textarea').value).toBe('Hola'),
      )
      await settle()
      expect(el.querySelector('[data-testid="send-format"]')).toBeNull()
      button('Enviar').click()
      await settle()
      expect(send.mock.calls[0][0].printFormat).toBe('')
    })
  })

  it('a refused document opens the dialog again as it was, with why', async () => {
    state4.call = vi.fn(async () => null)
    const send = vi.fn(async () => {
      throw refused('La ventana de 24 h de WhatsApp está cerrada.')
    })
    const { open } = mount(SendDocumentDialog, documentProps({ send }))
    await settle()
    el.querySelector('textarea').value = 'Hola, va tu cotización'
    el.querySelector('textarea').dispatchEvent(new Event('input'))
    await nextTick()
    button('Enviar').click()
    await settle()
    expect(open.value).toBe(true)
    expect(
      el
        .querySelector('[data-testid="document-refused"]')
        .textContent.replace(/\s+/g, ' ')
        .trim(),
    ).toBe('Not sent. La ventana de 24 h de WhatsApp está cerrada.')
    expect(el.querySelector('textarea').value).toBe('Hola, va tu cotización')
  })

  it('a document whose answer was lost never reads as unsent', async () => {
    state4.call = vi.fn(async () => null)
    const send = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    mount(SendDocumentDialog, documentProps({ send }))
    await settle()
    button('Enviar').click()
    await settle()
    const said = el.querySelector('[data-testid="document-refused"]')
    expect(said.textContent).toContain('revisa si llegó')
    // it may have gone out: never «No se envió.»
    expect(said.textContent).not.toContain('Not sent.')
  })

  it('a composer without a thread of its own sends as it is and says so when it went', async () => {
    state4.call = vi.fn(async (method) =>
      method === 'doco_marketing.api.composer.send_document'
        ? { sent: ['COM-1'], channel: 'email' }
        : null,
    )
    const { open, events } = mount(
      SendDocumentDialog,
      documentProps({ channel: 'email' }),
    )
    await settle()
    button('Enviar').click()
    await nextTick()
    expect(open.value).toBe(false)
    expect(state4.toast.loading).toHaveBeenCalledWith('Enviando documento…')
    await settle()
    expect(state4.call).toHaveBeenCalledWith(
      'doco_marketing.api.composer.send_document',
      expect.objectContaining({ channel: 'email', to: 'ana@example.test' }),
    )
    // the toast that said it was going says it went
    expect(state4.toast.success).toHaveBeenCalledWith('Documento enviado', {
      id: 'going-1',
    })
    expect(events.at(-1)).toEqual([
      'sent',
      expect.objectContaining({ channel: 'email' }),
    ])
  })

  it('a document no bubble carries shows it going until the answer, and a refusal takes that away and says why', async () => {
    let refuse
    state4.call = vi.fn((method) =>
      method === 'doco_marketing.api.composer.send_document'
        ? new Promise((resolve, reject) => (refuse = reject))
        : Promise.resolve(null),
    )
    // the conversation has no bubble for an email: it hands the send back
    const send = vi.fn(() => null)
    const { open } = mount(
      SendDocumentDialog,
      documentProps({ channel: 'email', send }),
    )
    await settle()
    button('Enviar').click()
    await nextTick()
    expect(open.value).toBe(false)
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'email' }),
    )
    expect(state4.toast.loading).toHaveBeenCalledWith('Enviando documento…')
    refuse(refused('El correo del cliente rebotó.'))
    await settle()
    expect(state4.toast.dismiss).toHaveBeenCalledWith('going-1')
    expect(state4.toast.success).not.toHaveBeenCalled()
    expect(open.value).toBe(true)
    expect(
      el
        .querySelector('[data-testid="document-refused"]')
        .textContent.replace(/\s+/g, ' ')
        .trim(),
    ).toBe('Not sent. El correo del cliente rebotó.')
  })
})

describe('composerLazyEditor', () => {
  beforeAll(() => useStubs('composerLazyEditor'))

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  // The lazy chunk resolves through the module loader: poll for the mount.
  let app

  let root

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('CommentBox editor core', () => {
    it('loads on the first open, stays after closing, and reports the instance', async () => {
      const editable = ref(false)
      const box = ref(null)
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () =>
          h(CommentBox, {
            ref: box,
            editable: editable.value,
            modelValue: { name: 'CRM-DEAL-0001' },
            doctype: 'CRM Deal',
          }),
      })
      // Globals the app registers: the translation helper and the auto-imported Button.
      app.config.globalProperties.__ = globalThis.__
      app.component('Button', { inheritAttrs: false, template: '<button />' })
      app.mount(root)
      await flush()
      expect(state.coreLoads).toBe(0)
      expect(root.querySelector('.composer-core')).toBeNull()

      editable.value = true
      const ready = box.value.editorReady()
      await until(() => root.querySelector('.composer-core'))
      expect(state.coreLoads).toBe(1)
      expect(root.querySelector('.composer-core')).not.toBeNull()
      const editor = await ready
      expect(editor.mentions).toEqual([
        { id: 'ana@example.test', label: 'Ana' },
      ])
      expect(box.value.editor).toBe(editor)

      editable.value = false
      await flush()
      expect(root.querySelector('.composer-core')).not.toBeNull()
      expect(state.coreLoads).toBe(1)
    })
  })
})

describe('channelComposerWhatsapp', () => {
  beforeAll(() => useStubs('channelComposerWhatsapp'))

  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.resetAllMocks()
    h2.manual.value = false
  })

  async function open(config) {
    call.mockImplementation(async (method) => {
      if (method === 'doco_marketing.api.channel.get_channel_config')
        return config
      return []
    })
    const show = ref(false)
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp({
      components: { ChannelComposer },
      setup: () => ({ show }),
      template:
        '<ChannelComposer v-model="show" doctype="CRM Deal" docname="DEAL-1" phone="5512345678" />',
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    show.value = true
    await vi.waitFor(() =>
      expect(call).toHaveBeenCalledWith(
        'doco_marketing.api.channel.get_channel_config',
      ),
    )
    await nextTick()
    await nextTick()
    return el
  }

  const labels = (el) =>
    [...el.querySelectorAll('button.press')].map((b) => b.textContent.trim())

  describe('channel composer WhatsApp rail', () => {
    it('offers the WhatsApp deeplink when marketing says the site is manual', async () => {
      const el = await open({ tier: 0, whatsapp_deeplink: true })
      expect(labels(el)).toEqual(['💬 WhatsApp', '✉ SMS', '📞 Llamar'])
    })

    it('drops only WhatsApp when marketing says the site is on the API, even if the SPA thought manual', async () => {
      h2.manual.value = true
      const el = await open({ tier: 2, whatsapp_deeplink: false })
      expect(labels(el)).toEqual(['✉ SMS', '📞 Llamar'])
    })

    it('an older marketing config without the key follows the site channel mode', async () => {
      h2.manual.value = false
      expect(labels(await open({ tier: 2 }))).toEqual(['✉ SMS', '📞 Llamar'])
      cleanups.splice(0).forEach((fn) => fn())
      h2.manual.value = true
      // The site mode composable is imported lazily for this older config only.
      const el = await open({ tier: 0 })
      await vi.waitFor(() =>
        expect(labels(el)).toEqual(['💬 WhatsApp', '✉ SMS', '📞 Llamar']),
      )
    })
  })
})

describe('chatflowRecovery', () => {
  beforeAll(() => useStubs('chatflowRecovery'))

  let app, root

  async function tick() {
    await Promise.resolve()
    await nextTick()
  }

  function button(text) {
    return [...root.querySelectorAll('button')].find((el) =>
      el.textContent.includes(text),
    )
  }

  beforeEach(async () => {
    state2.call.mockReset()
    state2.confirm = null
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ render: () => h(Chatflows) })
    app.config.globalProperties.__ = (text) => text
    app.config.globalProperties.$router = { push: vi.fn() }
    app.component('RouterLink', { render: () => null })
    app.mount(root)
    await tick()
  })

  afterEach(() => {
    app.unmount()
    root.remove()
  })

  async function newDraft() {
    button('Nuevo flujo').click()
    await tick()
    const input = root.querySelector('input[placeholder^="Nombre del flujo"]')
    input.value = 'Keep this draft'
    input.dispatchEvent(new Event('input'))
    await tick()
    return input
  }

  describe('legacy customer flow recovery', () => {
    it('keeps unsaved text when discarding is cancelled and clears only after explicit confirmation', async () => {
      const input = await newDraft()
      button('Nuevo flujo').click()
      await tick()
      expect(state2.confirm).not.toBeNull()
      state2.confirm.onCancel()
      await tick()
      expect(input.value).toBe('Keep this draft')
      button('Nuevo flujo').click()
      await tick()
      state2.confirm.onConfirm()
      await tick()
      expect(
        root.querySelector('input[placeholder^="Nombre del flujo"]').value,
      ).toBe('')
    })
    it('blocks leaving during a save and retains the draft after failure', async () => {
      let reject
      state2.call.mockImplementation(
        () =>
          new Promise((resolve, fail) => {
            reject = fail
          }),
      )
      await newDraft()
      button('Guardar').click()
      await tick()
      await expect(state2.leave()).resolves.toBe(false)
      expect(button('Nuevo flujo').disabled).toBe(true)
      reject(new Error('Offline'))
      await tick()
      await tick()
      expect(
        root.querySelector('input[placeholder^="Nombre del flujo"]').value,
      ).toBe('Keep this draft')
      const leaving = state2.leave()
      state2.confirm.onCancel()
      await expect(leaving).resolves.toBe(false)
    })
    it('shows a retryable list error instead of reporting no flows', async () => {
      state2.resource.data = []
      state2.resource.error = new Error('Offline')
      await tick()
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'No se pudo cargar',
      )
      expect(root.textContent).not.toContain('Sin flujos')
      button('Reintentar').click()
      expect(state2.resource.reload).toHaveBeenCalledOnce()
    })
    it('does not fetch another flow until dirty selection is explicitly discarded', async () => {
      await newDraft()
      button('Existing flow').click()
      await tick()
      expect(state2.call).not.toHaveBeenCalled()
      state2.confirm.onCancel()
      await tick()
      expect(
        root.querySelector('input[placeholder^="Nombre del flujo"]').value,
      ).toBe('Keep this draft')
      button('Existing flow').click()
      await tick()
      state2.call.mockResolvedValue({
        name: 'FLOW-1',
        flow_name: 'Existing flow',
        steps: [],
      })
      state2.confirm.onConfirm()
      await tick()
      await tick()
      expect(state2.call).toHaveBeenCalledWith(
        'doco_marketing.api.chatflow.get_flow',
        { name: 'FLOW-1' },
      )
      await expect(state2.leave()).resolves.toBe(true)
    })
  })
})

// «Comprobantes por chat» settings (doco comprobantes_pago): the register's
// receipt line and the bank accounts customers pay into, each saved by itself.
describe('chatReadingSettings', () => {
  beforeAll(() => useStubs('chatReadingSettings'))

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const line = (linea, extra = {}) => ({
    provider: 'WhatsApp',
    linea,
    nombre: linea,
    numero: '',
    leer: true,
    acuse_al_instante: false,
    ...extra,
  })

  const AJUSTES = {
    lineas: [line('Ventas', { numero: '+52 669 000 0270' }), line('Taller')],
    revisan: ['Accounts User'],
    siempre: ['System Manager'],
    aviso_a: 'conversacion',
    limite_diario: 500,
    minutos_para_persona: 30,
    linea_caja: '',
    cuentas: [
      {
        bank_account: 'BBVA',
        nombre: 'BBVA Débito',
        banco: 'BBVA',
        clabe: true,
        recibe: true,
      },
      {
        bank_account: 'Caja Ahorro',
        nombre: 'Caja de ahorro',
        banco: 'Banco Local',
        clabe: false,
        recibe: false,
      },
    ],
    medios: [
      {
        tipo: 'foto_equipo',
        etiqueta: 'Foto del equipo',
        que_hace: 'Proponer al técnico agregarla a la evidencia de la orden',
        activo: true,
      },
    ],
    idioma: 'en',
    idiomas: [
      { value: 'en', label: 'English' },
      { value: 'es-MX', label: 'Español (México)' },
    ],
    roles: ['Accounts User', 'System Manager'],
    vision: true,
    puede_cambiar: true,
  }

  describe('chat reading settings', () => {
    let host, app
    async function mount(data) {
      state3.call.mockResolvedValueOnce(data)
      host = document.createElement('div')
      document.body.appendChild(host)
      app = createApp({ render: () => h(ChatReadingSettings) })
      app.mount(host)
      await flush()
    }
    beforeEach(() => state3.call.mockReset())
    afterEach(() => {
      app?.unmount()
      host?.remove()
    })

    it('the register line: picked among the WhatsApp lines that read', async () => {
      await mount(AJUSTES)
      const select = host.querySelector('[data-chat-reading-caja]')
      expect([...select.options].map((o) => o.textContent)).toEqual([
        'Automática',
        'Ventas (+52 669 000 0270)',
        'Taller',
      ])
      state3.call.mockResolvedValue({ ...AJUSTES, linea_caja: 'Ventas' })
      select.value = 'Ventas'
      select.dispatchEvent(new Event('change'))
      await flush()
      expect(state3.call).toHaveBeenLastCalledWith(
        'doco.docoutils.comprobantes_pago.api.guardar_ajustes_lectura',
        { cambios: JSON.stringify({ linea_caja: 'Ventas' }) },
      )
    })

    it('photos and files are read per line, each kind an app takes and the language are set by themselves', async () => {
      await mount(AJUSTES)
      const [ventas] = host.querySelectorAll('[data-chat-reading-medios]')
      state3.call.mockResolvedValue(AJUSTES)
      ventas.checked = false
      ventas.dispatchEvent(new Event('change'))
      await flush()
      expect(state3.call).toHaveBeenLastCalledWith(
        'doco.docoutils.comprobantes_pago.api.guardar_ajustes_lectura',
        {
          cambios: JSON.stringify({
            lineas: [
              { provider: 'WhatsApp', linea: 'Ventas', leer_medios: false },
            ],
          }),
        },
      )
      const tipo = host.querySelector(
        '[data-chat-reading-tipo="foto_equipo"] input',
      )
      expect(tipo.getAttribute('aria-label')).toBe('Foto del equipo')
      tipo.checked = false
      tipo.dispatchEvent(new Event('change'))
      await flush()
      expect(state3.call).toHaveBeenLastCalledWith(
        'doco.docoutils.comprobantes_pago.api.guardar_ajustes_lectura',
        { cambios: JSON.stringify({ medios: { foto_equipo: false } }) },
      )
      const idioma = host.querySelector('[data-chat-reading-idioma]')
      idioma.value = 'es-MX'
      idioma.dispatchEvent(new Event('change'))
      await flush()
      expect(state3.call).toHaveBeenLastCalledWith(
        'doco.docoutils.comprobantes_pago.api.guardar_ajustes_lectura',
        { cambios: JSON.stringify({ idioma: 'es-MX' }) },
      )
    })

    it('one reading line needs no choice', async () => {
      await mount({ ...AJUSTES, lineas: [line('Ventas')] })
      expect(host.querySelector('[data-chat-reading-caja]')).toBeNull()
    })

    it("the store's web chat says whether visitors may send photos and PDF; only its row", async () => {
      const chat = line('c'.repeat(64), {
        provider: 'Webchat',
        nombre: 'Chat de Tienda',
        adjuntos: true,
        avisa: false,
      })
      await mount({ ...AJUSTES, idiomas: [], lineas: [line('Ventas'), chat] })
      const switches = host.querySelectorAll('[data-chat-reading-adjuntos]')
      expect(switches).toHaveLength(1)
      // the web chat does not tell the visitor by itself: no «avisar al instante» on its row
      expect(host.querySelectorAll('[data-chat-reading-acuse]')).toHaveLength(1)
      expect(
        host.querySelector(
          `[data-chat-reading-linea="${chat.linea}"] [data-chat-reading-acuse]`,
        ),
      ).toBeNull()
      expect(
        host.querySelector(`[data-chat-reading-linea="${chat.linea}"]`)
          .textContent,
      ).toContain('Chat de la página')
      // lines exist: no «connect a line» notice, even with one language
      expect(host.textContent).not.toContain('Conecta una línea')
      state3.call.mockResolvedValue(AJUSTES)
      switches[0].checked = false
      switches[0].dispatchEvent(new Event('change'))
      await flush()
      expect(state3.call).toHaveBeenLastCalledWith(
        'doco.docoutils.comprobantes_pago.api.guardar_ajustes_lectura',
        {
          cambios: JSON.stringify({
            lineas: [
              { provider: 'Webchat', linea: chat.linea, adjuntos: false },
            ],
          }),
        },
      )
    })

    it('an account without a CLABE is switched to receive; one with a CLABE already does', async () => {
      await mount(AJUSTES)
      const [clabe, otra] = host.querySelectorAll('[data-chat-reading-recibe]')
      expect(clabe.disabled).toBe(true)
      expect(clabe.checked).toBe(true)
      expect(otra.disabled).toBe(false)
      state3.call.mockResolvedValue(AJUSTES)
      otra.checked = true
      otra.dispatchEvent(new Event('change'))
      await flush()
      expect(state3.call).toHaveBeenLastCalledWith(
        'doco.docoutils.comprobantes_pago.api.guardar_ajustes_lectura',
        {
          cambios: JSON.stringify({
            cuentas: [{ bank_account: 'Caja Ahorro', recibe: true }],
          }),
        },
      )
    })
  })
})

describe('correoTriaje', () => {
  beforeAll(() => useStubs('correoTriaje'))

  describe('the assistant buckets in the mail queue', () => {
    beforeEach(() => {
      globalThis.window = globalThis.window || {}
      window.sysdefaults = { currency: 'MXN', number_format: '#,###.##' }
    })
    afterEach(() => {
      delete window.sysdefaults
    })

    it('shows only buckets with mail, «Todo» first, in the queue order', () => {
      const chips = cubetaChips({ noise: 14, action: 3, money: 2 })
      expect(chips.map((c) => c.value)).toEqual([
        '',
        'action',
        'money',
        'noise',
      ])
      expect(chips[1]).toMatchObject({ label: 'Te necesita', count: 3 })
    })

    it('shows no chips before anything was sorted', () => {
      expect(cubetaChips({})).toEqual([])
      expect(cubetaChips()).toEqual([])
    })

    it('names every bucket the server sends', () => {
      for (const value of [
        'action',
        'waiting',
        'agenda',
        'papers',
        'money',
        'security',
        'later',
        'noise',
      ])
        expect(cubetaLabel(value)).not.toBe('')
      expect(CUBETAS).toHaveLength(8)
      expect(cubetaLabel('unknown')).toBe('')
    })

    it('puts the bucket, the money and what to do on one line', () => {
      const now = new Date('2026-11-16T12:00:00')
      const line = triajeLine(
        {
          cubeta: 'money',
          monto: 899,
          vence: '2026-11-28',
          accion: 'Pagar el recibo de Telcel',
          resumen: 'Telcel: recibo por pagar',
        },
        { now },
      )
      expect(line.startsWith('Dinero · ')).toBe(true)
      expect(line).toContain('899')
      expect(line).toContain('vence')
      expect(line.endsWith('— Pagar el recibo de Telcel')).toBe(true)
    })

    it('falls back to the summary and stays empty without a sorting', () => {
      expect(
        triajeLine({ cubeta: 'later', resumen: 'Boletín de Medium' }),
      ).toBe('Leer luego — Boletín de Medium')
      expect(triajeLine(null)).toBe('')
    })
  })
})

// The email frame styles itself with the page's own stylesheets, by reference:
// the Activities chunk no longer carries a copy of index.css.
describe('emailContent', () => {
  beforeAll(() => useStubs('emailContent'))

  let app

  let root

  const added = []

  function addHead(tag, attrs, text) {
    const el = document.createElement(tag)
    Object.assign(el, attrs)
    if (text) el.textContent = text
    document.head.appendChild(el)
    added.push(el)
  }

  beforeEach(() => {
    // happy-dom would fetch the stylesheet the test links; the frame only names it.
    if (window.happyDOM?.settings)
      window.happyDOM.settings.disableCSSFileLoading = true
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    added.splice(0).forEach((el) => el.remove())
  })

  describe('EmailContent frame styles', () => {
    it('links the stylesheets the page loaded instead of inlining them', async () => {
      addHead('link', {
        rel: 'stylesheet',
        href: '/assets/crm/frontend/assets/index-test.css',
      })
      addHead('style', {}, '.shell-mark{color:red}')
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () => h(EmailContent, { content: '<p>Hola <b>Marco</b></p>' }),
      })
      app.mount(root)
      await nextTick()

      const srcdoc = root.querySelector('iframe').getAttribute('srcdoc')
      expect(srcdoc).toContain('<p>Hola <b>Marco</b></p>')
      expect(srcdoc).toMatch(
        /<link rel="stylesheet" href="[^"]*\/assets\/crm\/frontend\/assets\/index-test\.css">/,
      )
      expect(srcdoc).toContain('<style>.shell-mark{color:red}</style>')
      expect(srcdoc).not.toContain('@font-face')
      expect(srcdoc.length).toBeLessThan(20_000)
    })
  })
})

describe('emoji', () => {
  beforeAll(() => useStubs('emoji'))

  describe('isEmoji tells an emoji from an icon name without the gemoji table', () => {
    it('every emoji the IconPicker offers is one', () => {
      const missed = gemoji.map((g) => g.emoji).filter((e) => !isEmoji(e))
      expect(missed).toEqual([])
    })

    it('flags, keycaps, skin tones and joined sequences count', () => {
      for (const emoji of ['🇲🇽', '1️⃣', '#️⃣', '👍🏽', '👨‍👩‍👧', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '❤️', '☺️'])
        expect(isEmoji(emoji), emoji).toBe(true)
    })

    it('icon names, words, digits and components are not', () => {
      for (const value of [
        'check',
        'bell-off',
        'calendar-days',
        'x',
        'a',
        '1',
        '#',
        '',
        ' ',
        '👍 bueno',
        { render: () => null },
        null,
        undefined,
      ])
        expect(isEmoji(value), String(value)).toBe(false)
    })
  })
})
