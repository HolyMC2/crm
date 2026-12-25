import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import { firstModuleRoute, shellBoot } from '@/composables/muelleShell'
import Pendiente from '@/pages/Pendiente.vue'
import Pendientes from '@/pages/Pendientes.vue'
import { assistantOn } from '@/components/assistant/assistantDoor'
import { recoveryModule, recoveryReady } from '@/utils/shellRoutes'
import HuecosFiscales from '../../src/components/archivos/HuecosFiscales.vue'
import {
  capChange,
  passwordAction,
  plainActions,
  proposalCards,
} from '../../src/components/archivos/cfdiCola.js'

const state = vi.hoisted(() => ({
  api: vi.fn(),
  showModal: vi.fn(),
  route: null,
  router: { push: vi.fn(), replace: vi.fn(), beforeEach: vi.fn() },
}))

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  state.route = reactive({ params: {}, query: {}, fullPath: '/pendientes' })
  return {
    useRoute: () => state.route,
    useRouter: () => state.router,
    onBeforeRouteLeave: (guard) => (state.leave = guard),
  }
})

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  const button = {
    props: ['label', 'disabled', 'loading', 'variant', 'iconLeft'],
    emits: ['click'],
    setup:
      (props, { emit }) =>
      () =>
        h(
          'button',
          { disabled: !!props.disabled, onClick: () => emit('click') },
          props.label,
        ),
  }
  return {
    Button: button,
    // The menu's options as plain buttons, so a test can choose one.
    Dropdown: {
      props: ['options'],
      setup:
        (props, { slots }) =>
        () =>
          h('div', [
            slots.default?.(),
            ...(props.options || []).map((option) =>
              h(
                'button',
                { 'data-option': option.label, onClick: option.onClick },
                option.label,
              ),
            ),
          ]),
    },
    FeatherIcon: { render: () => null },
    // A text box that answers keystrokes (the comment box).
    FormControl: {
      props: ['modelValue', 'type'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          props.type === 'textarea'
            ? h('textarea', {
                value: props.modelValue,
                onInput: (event) =>
                  emit('update:modelValue', event.target.value),
              })
            : null,
    },
    toast: { success: vi.fn(), error: vi.fn() },
    call: vi.fn(),
  }
})

vi.mock('@/composables/usePendientes', async (importOriginal) => ({
  ...(await importOriginal()),
  pendientesApi: (...args) => state.api(...args),
}))

vi.mock('@/composables/muelleShell', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    loadShell: async () => actual.shellBoot.value,
  }
})

vi.mock('@/composables/doctypeModal', () => ({
  useDoctypeModal: () => ({ showModal: state.showModal }),
}))

vi.mock('@/components/Modals/DoctypeModals.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/pendientes/CompleteDialog.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/pendientes/CreateDialog.vue', () => ({
  default: {
    props: ['modelValue', 'reference'],
    setup: (props) => () =>
      props.modelValue
        ? h('div', { 'data-create': props.reference?.reference_type || '' })
        : null,
  },
}))

vi.mock('@/components/shell/ModuleLayout.vue', () => ({
  default: {
    setup:
      (_p, { slots }) =>
      () =>
        h('div', slots.default?.()),
  },
}))

vi.mock('@/components/pendientes/PendienteRow.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/pendientes/DeclineDialog.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/documentos/api', async (importOriginal) => ({
  ...(await importOriginal()),
  docApi: vi.fn(async () => ({
    events: [],
    assigned: [],
    attachments: [],
    tags: [],
    shared: [],
    can: { tag: true, share: true, email: false },
  })),
}))

vi.mock('@/components/correo/correo', async (importOriginal) => ({
  ...(await importOriginal()),
  hilo: vi.fn(async () => ({ correos: [], puede_enviar: false })),
}))

vi.mock('@/components/ui/MediaViewer.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['open', 'index', 'items', 'title'],
      emits: ['update:open', 'update:index'],
      setup: (props) => () =>
        props.open
          ? h('div', {
              'data-ui-viewer': '',
              'data-viewer-index': String(props.index),
              'data-viewer-url': props.items?.[props.index]?.url || '',
            })
          : null,
    },
  }
})

// The live list joins the app's socket (stores); here the page is on its own.
vi.mock('@/composables/liveList', async () => {
  const { ref } = await import('vue')
  return { useLiveList: () => ({ fresh: ref(new Set()), mark: () => {} }) }
})

// Pendientes record and list chains, mounted with the real pages: stale
// responses, cancelled work, native CRM Task create/edit and recovery.
describe('pendientesChains', () => {
  function deferred() {
    let resolve
    const promise = new Promise((done) => (resolve = done))
    return { promise, resolve }
  }

  const flush = async () => {
    for (let i = 0; i < 6; i++) await nextTick()
  }

  function item(name, values = {}) {
    return {
      doctype: 'CRM Task',
      name,
      description: `Tarea ${name}`,
      status: 'Open',
      source_status: 'Todo',
      date: '2026-10-05',
      modified: '2026-10-05 10:00:00',
      mine: true,
      // Frappe's word on this person and this pendiente (assignee or who asked).
      can_change: true,
      cancelled: false,
      next: [],
      ...values,
    }
  }

  function buttons(root) {
    return [...root.querySelectorAll('button')]
  }

  function button(root, label) {
    return buttons(root).find((node) => node.textContent.trim() === label)
  }

  let app, root

  function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const page = reactive({ ...props })
    app = createApp({ render: () => h(component, page) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(root)
    return page
  }

  beforeEach(() => {
    state.api.mockReset()
    state.showModal.mockReset()
    state.router.push.mockReset()
    state.router.replace.mockReset()
    state.route.query = {}
    shellBoot.value = {
      capabilities: { directory: false },
      sales_access: false,
      modules: {
        pendientes: {
          key: 'pendientes',
          enabled: true,
          reason: null,
          user: 'vendedor@example.test',
          today: '2026-10-05',
          sources: { ToDo: true, 'CRM Task': true },
          capabilities: {
            read: true,
            create: false,
            create_crm: true,
            team: true,
          },
        },
      },
    }
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('Pendiente record', () => {
    it('ignores an older response after the URL moved to another task', async () => {
      const first = deferred(),
        second = deferred()
      state.api
        .mockImplementationOnce(() => first.promise)
        .mockImplementationOnce(() => second.promise)
      const page = mount(Pendiente, { source: 'crm-task', name: 'A' })
      await flush()
      page.name = 'B'
      await flush()
      second.resolve(item('B'))
      await flush()
      first.resolve(item('A'))
      await flush()
      expect(root.querySelector('h1').textContent).toContain('Tarea B')
      state.api.mockResolvedValueOnce({ row: item('B', { status: 'Closed' }) })
      button(root, 'Mark done').click()
      await flush()
      expect(state.api).toHaveBeenLastCalledWith(
        'complete',
        expect.objectContaining({ doctype: 'CRM Task', name: 'B' }),
      )
    })

    it('undoes the task it completed even after moving to another one', async () => {
      const { toast } = await import('frappe-ui')
      state.api.mockResolvedValueOnce(item('A'))
      const page = mount(Pendiente, { source: 'crm-task', name: 'A' })
      await flush()
      const doneA = item('A', { status: 'Closed', modified: 'v2' })
      state.api.mockResolvedValueOnce({ row: doneA })
      button(root, 'Mark done').click()
      await flush()
      const undo = toast.success.mock.calls.at(-1)[1].action.onClick
      state.api.mockResolvedValueOnce(item('B'))
      page.name = 'B'
      await flush()
      state.api.mockResolvedValueOnce({ row: item('A') })
      undo()
      await flush()
      expect(state.api).toHaveBeenLastCalledWith(
        'reopen',
        expect.objectContaining({ name: 'A', modified: 'v2' }),
      )
      expect(root.querySelector('h1').textContent).toContain('Tarea B')
    })

    it('clears the previous task and disables actions while the next loads', async () => {
      state.api.mockResolvedValueOnce(item('A'))
      const page = mount(Pendiente, { source: 'crm-task', name: 'A' })
      await flush()
      const pending = deferred()
      state.api.mockImplementationOnce(() => pending.promise)
      page.name = 'B'
      await flush()
      expect(root.textContent).not.toContain('Tarea A')
      expect(button(root, 'Mark done')).toBeUndefined()
      pending.resolve(item('B'))
      await flush()
      expect(button(root, 'Mark done').disabled).toBe(false)
    })

    it('offers Reopen on cancelled work it owns and never Mark done', async () => {
      for (const [doctype, source, status] of [
        ['ToDo', 'todo', 'Cancelled'],
        ['CRM Task', 'crm-task', 'Canceled'],
      ]) {
        state.api.mockResolvedValueOnce(
          item('X', {
            doctype,
            status: 'Closed',
            source_status: status,
            cancelled: true,
          }),
        )
        mount(Pendiente, { source, name: 'X' })
        await flush()
        expect(button(root, 'Mark done')).toBeUndefined()
        expect(button(root, 'Reopen')).toBeDefined()
        expect(root.textContent).toContain('Reopen it to work on it again')
        state.api.mockResolvedValueOnce({ row: item('X', { doctype }) })
        button(root, 'Reopen').click()
        await flush()
        expect(state.api).toHaveBeenLastCalledWith(
          'reopen',
          expect.objectContaining({ doctype, name: 'X' }),
        )
        app.unmount()
        root.remove()
      }
      app = null
    })

    it('ticks subtasks at the tap, chains their versions and reads the page once after the run', async () => {
      const lines = (a, b) => [
        { index: 0, text: 'cable', checked: a },
        { index: 1, text: 'factura', checked: b },
      ]
      const todo = (values) =>
        item('A', {
          doctype: 'ToDo',
          checklist: lines(false, false),
          notes_text: '- [ ] cable\n- [ ] factura',
          ...values,
        })
      state.api.mockResolvedValueOnce(todo())
      mount(Pendiente, { source: 'todo', name: 'A' })
      await flush()
      let version = 1
      state.api.mockImplementation(async (method) =>
        method === 'item'
          ? todo({ checklist: lines(true, true), modified: 'v3' })
          : { row: { doctype: 'ToDo', name: 'A', modified: `v${++version}` } },
      )
      const boxes = () => [...root.querySelectorAll('li [role="checkbox"]')]
      boxes()[0].click()
      boxes()[1].click()
      await nextTick()
      // Both answer at once, and nothing on the page waits for the first.
      expect(boxes().map((box) => box.getAttribute('aria-checked'))).toEqual([
        'true',
        'true',
      ])
      expect(button(root, 'Mark done').disabled).toBe(false)
      const calls = (method) =>
        state.api.mock.calls.filter(([name]) => name === method)
      await vi.waitFor(() => expect(calls('check')).toHaveLength(2))
      expect(calls('check').map(([, args]) => args.modified)).toEqual([
        '2026-10-05 10:00:00',
        'v2',
      ])
      // The first read, then one after the run (not one per tick).
      await vi.waitFor(() => expect(calls('item')).toHaveLength(2))
    })

    it('owes a read that failed after a run and makes it when the connection is back', async () => {
      const todo = (values) =>
        item('A', {
          doctype: 'ToDo',
          checklist: [{ index: 0, text: 'cable', checked: false }],
          notes_text: '- [ ] cable',
          ...values,
        })
      state.api.mockResolvedValueOnce(todo())
      mount(Pendiente, { source: 'todo', name: 'A' })
      await flush()
      let offline = true
      state.api.mockImplementation(async (method) => {
        if (method !== 'item')
          return { row: { doctype: 'ToDo', name: 'A', modified: 'v2' } }
        if (offline) throw new Error('lost')
        return todo({
          checklist: [{ index: 0, text: 'cable', checked: true }],
          modified: 'v2',
        })
      })
      const calls = (method) =>
        state.api.mock.calls.filter(([name]) => name === method)
      root.querySelector('li [role="checkbox"]').click()
      await vi.waitFor(() => expect(calls('item')).toHaveLength(2))
      offline = false
      window.dispatchEvent(new Event('online'))
      await vi.waitFor(() => expect(calls('item')).toHaveLength(3))
      // Once made, it is owed no more.
      window.dispatchEvent(new Event('online'))
      await flush()
      expect(calls('item')).toHaveLength(3)
    })

    it("shows someone else's notes, read-only unless I may change it, and edits in the one task editor", async () => {
      state.api.mockResolvedValueOnce(
        item('73', {
          mine: false,
          can_change: false,
          assigned_to: 'ana@example.test',
          assigned_to_name: 'Ana Ruiz',
          notes: 'Llamar al 55 1234 5678 y pedir folio',
          blocked_reason: 'Solo quien lo tiene asignado puede completarlo.',
        }),
      )
      mount(Pendiente, { source: 'crm-task', name: '73' })
      await flush()
      expect(root.textContent).toContain('55 1234 5678')
      expect(root.textContent).toContain('Ana Ruiz')
      expect(root.textContent).toContain('Solo quien lo tiene asignado')
      expect(button(root, 'Mark done')).toBeUndefined()
      expect(button(root, 'Edit')).toBeUndefined()
      app.unmount()
      root.remove()
      // Who asked for it may change it: Edit opens the shared editor, never CRM's modal.
      state.api.mockResolvedValueOnce(
        item('74', { mine: false, assigned_to: 'ana@example.test' }),
      )
      mount(Pendiente, { source: 'crm-task', name: '74' })
      await flush()
      expect(root.querySelector('[data-create]')).toBeNull()
      button(root, 'Edit').click()
      await flush()
      expect(root.querySelector('[data-create]')).not.toBeNull()
      expect(state.showModal).not.toHaveBeenCalled()
    })
  })

  // The pendiente page's comment, «Que lo haga Muelle» and attach answer at
  // the tap; their writes go behind, and a refusal brings back what was there.
  describe('Pendiente record at the tap', () => {
    const ask = () => {
      let resolve, reject
      const promise = new Promise((done, fail) => {
        resolve = done
        reject = fail
      })
      return { promise, resolve, reject }
    }
    const refused = (message, status = 417) =>
      Object.assign(new Error('ValidationError'), {
        exc_type: 'ValidationError',
        status,
        messages: [message],
      })
    const todo = (values) =>
      item('A', {
        doctype: 'ToDo',
        can_comment: true,
        timeline: [],
        files: [],
        ...values,
      })
    let writes
    async function open(values = {}) {
      writes = []
      state.api.mockImplementation((method) => {
        if (method === 'item') return Promise.resolve(todo(values))
        const write = ask()
        writes.push({ method, ...write })
        return write.promise
      })
      mount(Pendiente, { source: 'todo', name: 'A' })
      await flush()
    }
    const filesSection = () =>
      root.querySelector('[data-testid="documentos-files"]')
    const calls = (method) =>
      state.api.mock.calls.filter(([name]) => name === method)

    it('ends with RecordActivity (camera and clip in the composer), with no private timeline or FormControl composer', async () => {
      await open()
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-testid="record-activity"]'),
        ).not.toBeNull(),
      )
      expect(
        root.querySelector('section[aria-labelledby="pendiente-activity"]'),
      ).toBeNull()
      expect(
        root.querySelector('section[aria-labelledby="pendiente-files"]'),
      ).toBeNull()
      expect(
        root.querySelector('[data-testid="record-activity-camera"]'),
      ).not.toBeNull()
      expect(
        root.querySelector('[data-testid="record-activity-attach"]'),
      ).not.toBeNull()
      expect(
        root.querySelector('[data-testid="record-activity-text"]'),
      ).not.toBeNull()
    })

    it('«Que lo haga Muelle» shows Muelle’s card at the tap; a refusal takes it back with the reason', async () => {
      assistantOn.value = true
      try {
        await open()
        button(root, 'Let Muelle do it').click()
        await nextTick()
        expect(
          root.querySelector('[data-testid="pendiente-muelle-status"]')
            .textContent,
        ).toContain('Muelle is starting')
        await vi.waitFor(() => expect(writes).toHaveLength(1))
        expect(calls('encargar')[0][1]).toMatchObject({
          doctype: 'ToDo',
          name: 'A',
        })
        writes[0].reject(
          refused(
            'Este pendiente ya está cerrado; ábrelo de nuevo para encargárselo a Muelle.',
          ),
        )
        await flush()
        expect(
          root.querySelector('[data-testid="pendiente-muelle-status"]'),
        ).toBeNull()
        expect(root.querySelector('[role="alert"]').textContent).toContain(
          'ábrelo de nuevo',
        )
      } finally {
        assistantOn.value = null
      }
    })

    it('a photo shows in RecordActivity at the tap while it goes up; a refusal keeps it with the reason, a lost answer with Retry, and tapping opens MediaViewer', async () => {
      const real = globalThis.fetch
      const created = URL.createObjectURL
      const uploads = []
      globalThis.fetch = vi.fn(() => {
        const upload = ask()
        uploads.push(upload)
        return upload.promise
      })
      URL.createObjectURL = vi.fn(() => 'blob:foto')
      try {
        await open()
        await vi.waitFor(() =>
          expect(
            root.querySelector('[data-testid="record-activity"]'),
          ).not.toBeNull(),
        )
        const input = root.querySelector('input[type="file"]:not([capture])')
        const photo = new File(['x'], 'mostrador.png', { type: 'image/png' })
        Object.defineProperty(input, 'files', {
          value: [photo],
          configurable: true,
        })
        input.dispatchEvent(new Event('change'))
        await nextTick()
        const tile = () => root.querySelector('[data-upload]')
        expect(tile().textContent).toContain('mostrador.png')
        expect(tile().textContent).toContain('Subiendo…')
        expect(tile().querySelector('img').getAttribute('src')).toBe(
          'blob:foto',
        )
        await vi.waitFor(() => expect(uploads).toHaveLength(1))
        uploads[0].resolve({
          ok: false,
          status: 413,
          json: async () => ({
            _server_messages: JSON.stringify([
              JSON.stringify({ message: 'El archivo es demasiado grande.' }),
            ]),
          }),
        })
        await flush()
        expect(tile().textContent).toContain('El archivo es demasiado grande.')
        // The same file meets the same «no»: only «Quitar».
        expect(button(tile(), 'Reintentar')).toBeUndefined()
        tile().querySelector('button[aria-label="Quitar"]').click()
        await flush()
        expect(tile()).toBeNull()
        // Picked again, its answer is lost on the way: one read finds no
        // such file, and «Reintentar» sends it again.
        input.dispatchEvent(new Event('change'))
        await vi.waitFor(() => expect(uploads).toHaveLength(2))
        uploads[1].reject(new TypeError('Failed to fetch'))
        await flush()
        expect(calls('item')).toHaveLength(2)
        expect(tile().querySelector('[role="alert"]').textContent).toBe(
          'Not uploaded',
        )
        button(tile(), 'Reintentar').click()
        await vi.waitFor(() => expect(uploads).toHaveLength(3))
        expect(tile().textContent).toContain('Subiendo…')
        uploads[2].resolve({
          ok: true,
          status: 200,
          json: async () => ({
            message: {
              name: 'F-1',
              file_name: 'mostrador.png',
              file_url: '/private/files/mostrador.png',
            },
          }),
        })
        await flush()
        expect(tile()).toBeNull()
        // Image opens in MediaViewer, never in a new tab.
        expect(filesSection().querySelector('a[target="_blank"]')).toBeNull()
        const mediaBtn = filesSection().querySelector('[data-attachment-media]')
        expect(mediaBtn).not.toBeNull()
        mediaBtn.click()
        await vi.waitFor(() =>
          expect(root.querySelector('[data-ui-viewer]')).not.toBeNull(),
        )
        expect(
          root
            .querySelector('[data-ui-viewer]')
            .getAttribute('data-viewer-url'),
        ).toBe('/private/files/mostrador.png')
        // The answer files it: the record is not read again for one file.
        expect(calls('item')).toHaveLength(2)
      } finally {
        globalThis.fetch = real
        URL.createObjectURL = created
      }
    })

    it('a lost upload answer the server kept is filed from one read, with no Retry and no second copy', async () => {
      const real = globalThis.fetch
      const created = URL.createObjectURL
      globalThis.fetch = vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      })
      URL.createObjectURL = vi.fn(() => 'blob:foto')
      try {
        await open({
          files: [{ name: 'F-0', file_name: 'mostrador.png', url: '/f0' }],
        })
        await vi.waitFor(() =>
          expect(
            root.querySelector('[data-testid="record-activity"]'),
          ).not.toBeNull(),
        )
        // The read after the lost answer has the new file beside the old one.
        state.api.mockImplementation((method) =>
          method === 'item'
            ? Promise.resolve(
                todo({
                  files: [
                    { name: 'F-0', file_name: 'mostrador.png', url: '/f0' },
                    { name: 'F-1', file_name: 'mostrador.png', url: '/f1' },
                  ],
                }),
              )
            : new Promise(() => {}),
        )
        const input = root.querySelector('input[type="file"]:not([capture])')
        const photo = new File(['x'], 'mostrador.png', { type: 'image/png' })
        Object.defineProperty(input, 'files', {
          value: [photo],
          configurable: true,
        })
        input.dispatchEvent(new Event('change'))
        await vi.waitFor(() => expect(calls('item')).toHaveLength(2))
        await flush()
        expect(root.querySelector('[data-upload]')).toBeNull()
        const mediaBtns = [
          ...filesSection().querySelectorAll('[data-attachment-media]'),
        ]
        expect(mediaBtns).toHaveLength(2)
        expect(filesSection().querySelector('a[target="_blank"]')).toBeNull()
        expect(globalThis.fetch).toHaveBeenCalledTimes(1)
      } finally {
        globalThis.fetch = real
        URL.createObjectURL = created
      }
    })

    it('a read that started before an upload’s answer keeps the file it lacks, and non-media files download', async () => {
      const real = globalThis.fetch
      let uploaded
      globalThis.fetch = vi.fn(
        () => new Promise((resolve) => (uploaded = resolve)),
      )
      try {
        await open()
        await vi.waitFor(() =>
          expect(
            root.querySelector('[data-testid="record-activity"]'),
          ).not.toBeNull(),
        )
        const reads = []
        state.api.mockImplementation((method) => {
          const write = ask()
          if (method === 'item') reads.push(write)
          else writes.push({ method, ...write })
          return write.promise
        })
        // «Hecho»: its run ends with one read of the pendiente.
        button(root, 'Mark done').click()
        await vi.waitFor(() => expect(writes).toHaveLength(1))
        writes[0].resolve({
          row: { doctype: 'ToDo', name: 'A', modified: 'v2' },
        })
        await vi.waitFor(() => expect(reads).toHaveLength(1))
        // While that read is out, a file goes up and is filed.
        const input = root.querySelector('input[type="file"]:not([capture])')
        const pdf = new File(['x'], 'nota.pdf', { type: 'application/pdf' })
        Object.defineProperty(input, 'files', { value: [pdf] })
        input.dispatchEvent(new Event('change'))
        await vi.waitFor(() => expect(uploaded).toBeTypeOf('function'))
        uploaded({
          ok: true,
          status: 200,
          json: async () => ({
            message: {
              name: 'F-2',
              file_name: 'nota.pdf',
              file_url: '/private/files/nota.pdf',
            },
          }),
        })
        await flush()
        reads[0].resolve(
          todo({ status: 'Closed', modified: 'v2', files: [], timeline: [] }),
        )
        await flush()
        const download = filesSection().querySelector(
          'a[data-attachment-download]',
        )
        expect(download).not.toBeNull()
        expect(download.getAttribute('href')).toBe('/private/files/nota.pdf')
        expect(download.getAttribute('download')).toBe('nota.pdf')
        expect(download.getAttribute('target')).toBeNull()
      } finally {
        globalThis.fetch = real
      }
    })
  })

  describe('Pendientes list cutover', () => {
    it('creates CRM Tasks natively when ToDo creation is denied', async () => {
      state.api.mockResolvedValue({ sections: {} })
      mount(Pendientes)
      await flush()
      // the desktop header keeps its list/board switch next to create
      expect(button(root, 'Board')).toBeDefined()
      expect(button(root, 'New pendiente')).toBeUndefined()
      button(root, 'New sales task').click()
      expect(state.showModal).toHaveBeenCalledWith(
        expect.objectContaining({
          doctype: 'CRM Task',
          defaults: expect.objectContaining({
            assigned_to: 'vendedor@example.test',
          }),
        }),
      )
    })

    it('opens contextual creation on a deal through the sales capability', async () => {
      state.api.mockResolvedValue({ sections: {} })
      state.route.query = {
        create: '1',
        reference_type: 'CRM Deal',
        reference_name: 'D-1',
      }
      mount(Pendientes)
      await flush()
      expect(root.querySelector('[data-create]').dataset.create).toBe(
        'CRM Deal',
      )
    })

    it('«Del equipo» narrows to one person from their chip', async () => {
      state.route.query = { segment: 'team' }
      state.api.mockResolvedValue({
        rows: [item('5', { mine: false, assigned_to_name: 'Ana López' })],
        has_more: false,
        people: [
          { user: 'ana@example.test', name: 'Ana López', count: 3 },
          { user: 'jess@example.test', name: 'Jessica Ruiz', count: 1 },
        ],
      })
      mount(Pendientes)
      await flush()
      const chips = [
        ...root.querySelectorAll('[data-pendientes-person] button'),
      ].map((node) => {
        const count = node.querySelector('.tabular-nums')?.textContent
        return [node.textContent.replace(count, '').trim(), count]
      })
      // By name with their open count, never the login.
      expect(chips).toEqual([
        ['Ana López', '3'],
        ['Jessica Ruiz', '1'],
      ])
      ;[...root.querySelectorAll('[data-pendientes-person] button')]
        .find((node) => node.textContent.includes('Jessica'))
        .click()
      expect(state.router.replace).toHaveBeenCalledWith({
        name: 'Pendientes',
        query: { segment: 'team', person: 'jess@example.test' },
      })

      // The URL moved: the list asks for that person's work only.
      state.api.mockResolvedValue({
        rows: [],
        has_more: false,
        people: [{ user: 'jess@example.test', name: 'Jessica Ruiz', count: 0 }],
      })
      state.route.query = { segment: 'team', person: 'jess@example.test' }
      await flush()
      expect(state.api).toHaveBeenCalledWith(
        'queue',
        expect.objectContaining({
          segment: 'team',
          assignee: 'jess@example.test',
        }),
      )
      // A filter emptied the list, not the team.
      expect(root.textContent).toContain('No pendientes with these filters.')
      expect(root.textContent).not.toContain('Your team has no open work')
    })

    it('returns to the same place after back, once the list has its height', async () => {
      // P1: the position was written once, one frame after the data arrived,
      // while the list was still shorter than when the worker left; the
      // browser clamped it (98 instead of 120, or 0).
      const frames = []
      const raf = vi
        .spyOn(globalThis, 'requestAnimationFrame')
        .mockImplementation((fn) => frames.push(fn))
      const step = () => frames.splice(0).forEach((fn) => fn())
      // happy-dom has no layout: give the list a height and clamp like a browser
      const box = { height: 447, content: 447 }
      const layout = (el) => {
        let top = 0
        Object.defineProperties(el, {
          clientHeight: { get: () => box.height },
          scrollHeight: { get: () => box.content },
          scrollTop: {
            get: () => top,
            set: (v) =>
              (top = Math.min(Math.max(0, v), box.content - box.height)),
          },
        })
        return el
      }
      const list = () => root.querySelector('.overflow-y-auto')
      const queue = {
        sections: {
          overdue: { rows: [item('1')], count: 1 },
          today: { rows: [item('2'), item('3')], count: 2 },
        },
      }
      try {
        state.api.mockResolvedValue(queue)
        mount(Pendientes)
        await flush()
        box.content = 567
        layout(list()).scrollTop = 120
        list().dispatchEvent(new Event('scroll'))
        state.leave?.() // opening a record saves the place
        app.unmount()
        root.remove()

        // back: the page mounts again and the rows arrive afterwards
        const response = deferred()
        state.api.mockReturnValue(response.promise)
        box.content = 447
        mount(Pendientes)
        await flush()
        layout(list())
        response.resolve(queue)
        await flush()
        box.content = 545 // sections rendered, the last rows still laying out
        step()
        expect(list().scrollTop).toBe(98)
        box.content = 567
        step()
        expect(list().scrollTop).toBe(120)
      } finally {
        raf.mockRestore()
        sessionStorage.clear()
      }
    })

    it('back from an owner screen into «Por aprobar»: the same place first, then the next row', async () => {
      // Review F5: the approval lists load their own rows, so the list's own
      // `loaded` never let them save their place, and the focus alone scrolled
      // the next row «nearest». They save and restore through listScroll too,
      // and the focus waits for the restore.
      const frames = []
      const raf = vi
        .spyOn(globalThis, 'requestAnimationFrame')
        .mockImplementation((fn) => frames.push(fn))
      let clock = 1000
      const now = vi.spyOn(Date, 'now').mockImplementation(() => clock)
      const step = () => {
        clock += 50
        frames.splice(0).forEach((fn) => fn())
      }
      const box = { height: 447, content: 447 }
      const layout = (el) => {
        let top = 0
        Object.defineProperties(el, {
          clientHeight: { get: () => box.height },
          scrollHeight: { get: () => box.content },
          scrollTop: {
            get: () => top,
            set: (v) =>
              (top = Math.min(Math.max(0, v), box.content - box.height)),
          },
        })
        return el
      }
      const list = () => root.querySelector('.overflow-y-auto')
      const row = (n) => ({
        doctype: 'Purchase Invoice',
        name: `PI-${n}`,
        title: `Factura ${n}`,
        detail: 'Pagar',
        requested_by_name: 'Ana',
        requested_at: '2026-10-13 09:00:00',
        url: `/crm/gastos/factura/PI-${n}`,
        state: 'pending',
        guard: null,
        ask: `TODO-${n}`,
        settle: false,
        kind: 'gastos',
        kind_label: 'Facturas',
      })
      const page = (rows) => ({
        view: 'decide',
        kinds: [{ key: 'gastos', label: 'Facturas', count: rows.length }],
        rows,
        has_more: false,
        count: { value: rows.length, capped: false },
      })
      const answers = {
        counts: {
          approve: { value: 8, capped: false },
          waiting: { value: 0, capped: false },
        },
      }
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => {
          const answer = answers[String(url).split('.').pop()]
          const message = typeof answer === 'function' ? await answer() : answer
          return { ok: true, status: 200, json: async () => ({ message }) }
        }),
      )
      const focusedAt = []
      const focus = vi
        .spyOn(HTMLElement.prototype, 'focus')
        .mockImplementation(function () {
          focusedAt.push([this.dataset.row, list().scrollTop])
        })
      const rows = [1, 2, 3, 4, 5, 6, 7, 8].map(row)
      try {
        shellBoot.value.modules.pendientes.capabilities.approve = true
        state.route.query = { segment: 'approve' }
        answers.queue = page(rows)
        mount(Pendientes)
        await flush()
        box.content = 900
        layout(list()).scrollTop = 300
        list().dispatchEvent(new Event('scroll'))
        sessionStorage.setItem(
          'muelle:aprobaciones:opened',
          JSON.stringify({
            key: 'Purchase Invoice:PI-4',
            index: 3,
            title: 'x',
          }),
        )
        state.leave?.() // opening the bill saves the place
        app.unmount()
        root.remove()

        // Paid: back with done; the rows arrive after the page mounted.
        const response = deferred()
        answers.queue = () => response.promise
        state.route.query = {
          segment: 'approve',
          done: 'Purchase Invoice:PI-4',
        }
        box.content = 447
        mount(Pendientes)
        await flush()
        layout(list())
        response.resolve(page(rows.filter((r) => r.name !== 'PI-4')))
        await flush()
        box.content = 850
        for (let i = 0; i < 12; i++) {
          step()
          await flush()
        }
        expect(list().scrollTop).toBe(300)
        expect(focusedAt).toEqual([['Purchase Invoice:PI-5', 300]])
      } finally {
        raf.mockRestore()
        now.mockRestore()
        focus.mockRestore()
        vi.unstubAllGlobals()
        sessionStorage.clear()
      }
    })

    it('a decision in «Por aprobar» reads no counts: one list read after the run', async () => {
      const card = (n) => ({
        id: `whatsapp:WhatsApp Send Review:W-${n}`,
        doctype: 'WhatsApp Send Review',
        name: `W-${n}`,
        title: `WhatsApp a Cliente ${n}`,
        kind: 'whatsapp',
        kind_label: 'Mensajes',
        url: '/crm/bandeja',
        state: 'pending',
        guard: null,
        act: true,
        card: {
          snapshot_hash: `h${n}`,
          options: [
            { key: 'enviar', label: 'Enviar', effect: 'send', recommended: 1 },
          ],
        },
      })
      const page = (rows) => ({
        view: 'decide',
        kinds: [{ key: 'whatsapp', label: 'Mensajes', count: rows.length }],
        rows,
        has_more: false,
        count: { value: rows.length, capped: false },
      })
      const sent = []
      const answers = {
        counts: {
          approve: { value: 2, capped: false },
          waiting: { value: 0, capped: false },
        },
        queue: page([card(1), card(2)]),
        decidir: { accion: 'ACC-1', estado: 'Aplicada', recibo: 'Enviado' },
      }
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => {
          const method = String(url).split('.').pop()
          sent.push(method)
          return {
            ok: true,
            status: 200,
            json: async () => ({ message: answers[method] }),
          }
        }),
      )
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        shellBoot.value.modules.pendientes.capabilities.approve = true
        state.route.query = { segment: 'approve' }
        mount(Pendientes)
        await vi.advanceTimersByTimeAsync(0)
        await flush()
        expect(sent.filter((m) => m === 'counts')).toHaveLength(1)
        const reads = sent.filter((m) => m === 'queue').length
        answers.queue = page([card(2)])
        root
          .querySelector(
            '[data-row="WhatsApp Send Review:W-1"] [data-decide="yes"]',
          )
          .click()
        await vi.advanceTimersByTimeAsync(0)
        await flush()
        expect(
          root
            .querySelector('[data-row="WhatsApp Send Review:W-1"]')
            .textContent.trim(),
        ).toBe('Enviado')
        await vi.advanceTimersByTimeAsync(800)
        await flush()
        expect(sent.filter((m) => m === 'queue')).toHaveLength(reads + 1)
        expect(sent.filter((m) => m === 'counts')).toHaveLength(1)
      } finally {
        vi.useRealTimers()
        vi.unstubAllGlobals()
      }
    })
  })

  describe('Permission recovery', () => {
    it('classifies the refused module and lands on one the worker has', () => {
      expect(recoveryModule('/pendientes?segment=team')).toBe('pendientes')
      expect(recoveryModule('/tasks/view?open=73')).toBe('pendientes')
      expect(recoveryModule('/contactos/customer/C')).toBe('contactos')
      expect(recoveryModule('/deals/D-1')).toBe('ventas')
      const todoOnly = {
        modules: {
          pendientes: { enabled: true },
          contactos: { enabled: false },
          ventas: { enabled: false },
        },
      }
      expect(recoveryReady('pendientes', todoOnly)).toBe(true)
      expect(recoveryReady('ventas', todoOnly)).toBe(false)
      expect(firstModuleRoute(todoOnly, 'ventas')).toMatchObject({
        key: 'pendientes',
        to: '/pendientes',
      })
      expect(firstModuleRoute(todoOnly, 'pendientes')).toBeNull()
    })
  })
})

// «Por ligar» inside Huecos fiscales (CFDI sin compra): each waiting CFDI
// shows Muelle's proposals as cards and one tap does one of them; a supplier's
// ZIP opens in place with its password; the settings sheet asks for the
// password and a reason only to raise the automatic expense cap.
describe('huecosPorLigar', () => {
  const LIGAR = 'erpnext_mexico_compliance.fiscal.cfdi_cola.ligar'

  const UUID = '6F2A3C1D-1111-4222-8333-944455556666'

  async function settle() {
    for (let i = 0; i < 12; i++) {
      await Promise.resolve()
      await nextTick()
      await new Promise((r) => setTimeout(r, 0))
    }
  }

  function stubApi(routes) {
    const calls = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = url.split('/api/method/')[1]
        const args = JSON.parse(init.body)
        calls.push([method, args])
        const key = Object.keys(routes).find((k) => method.endsWith(k))
        let message = key ? routes[key] : null
        if (typeof message === 'function') message = message(args)
        return { ok: true, status: 200, json: async () => ({ message }) }
      }),
    )
    return calls
  }

  let app, root

  function mount(props) {
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ render: () => h(HuecosFiscales, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    return settle()
  }

  const button = (label) =>
    [...root.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === label,
    )

  const click = (el) => {
    el.dispatchEvent(new Event('click'))
    return settle()
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = root = null
    vi.unstubAllGlobals()
  })

  const cfdiRow = {
    key: `sin_compra:SAT Received CFDI:${UUID}`,
    kind: 'sin_compra',
    doctype: 'SAT Received CFDI',
    name: UUID,
    title: 'PROVEEDOR DE LUZ',
    subtitle: `CSS160330CP7 · ${UUID}`,
    date: '2026-11-20',
    amount: 580,
    currency: 'MXN',
    reason:
      'El SAT tiene este CFDI recibido y no hay una compra registrada con él.',
    actions: [{ label: 'Abrir CFDI del SAT', kind: 'route', target: '/app/x' }],
    proposals: [
      {
        tipo: 'vincular',
        titulo: 'Es Purchase Invoice PINV-0007',
        razon: 'mismo total; mismo RFC',
        accion: {
          label: 'Ligar',
          kind: 'call',
          target: LIGAR,
          args: {
            uuid: UUID,
            accion: 'vincular',
            doctype: 'Purchase Invoice',
            name: 'PINV-0007',
          },
        },
      },
      {
        tipo: 'gasto',
        titulo: 'Registrarlo como gasto (borrador)',
        razon: 'Una sola línea por el subtotal.',
        accion: {
          label: 'Crear gasto',
          kind: 'call',
          target: LIGAR,
          args: { uuid: UUID, accion: 'gasto' },
        },
      },
    ],
  }

  const zipRow = {
    key: 'sin_compra:Documento Captado:DC-1',
    kind: 'sin_compra',
    doctype: 'Documento Captado',
    name: 'DC-1',
    title: 'facturas.zip',
    subtitle: 'Proveedor (facturas@proveedor.mx)',
    reason: 'Necesito la contraseña de los ZIP de Proveedor.',
    actions: [
      {
        label: 'Abrir con la contraseña',
        kind: 'password',
        target: 'erpnext_mexico_compliance.fiscal.captacion_correo.abrir_zip',
        args: { documento: 'DC-1' },
      },
    ],
  }

  const gaps = (rows) => ({
    company: 'Doco MX',
    kinds: [
      { key: 'sin_compra', label: 'CFDI sin compra', count: rows.length },
    ],
    kind: 'sin_compra',
    rows,
    has_more: false,
    sat_enabled: true,
  })

  describe('por ligar', () => {
    it('shows each proposal as a card and a tap does that one', async () => {
      const calls = stubApi({
        '.gaps': gaps([cfdiRow]),
        '.ligar': {
          message: 'Gasto PINV-0009 en borrador. Revísala y envíala.',
        },
      })
      await mount({ company: 'Doco MX', kind: 'sin_compra' })
      const cards = [...root.querySelectorAll('[data-huecos-propuesta]')]
      expect(cards.map((c) => c.dataset.huecosPropuesta)).toEqual([
        'vincular',
        'gasto',
      ])
      expect(cards[0].textContent).toContain('mismo total; mismo RFC')
      expect(button('Crear compra (borrador)')).toBeUndefined()
      await click(button('Crear gasto'))
      expect(calls.find(([m]) => m === LIGAR)[1]).toEqual({
        uuid: UUID,
        accion: 'gasto',
      })
      expect(root.textContent).toContain('Gasto PINV-0009 en borrador')
      // The gap it closed leaves at once; the queue is not read again.
      expect(root.querySelector('[data-huecos-propuesta]')).toBeNull()
      expect(calls.filter(([m]) => m.endsWith('.gaps'))).toHaveLength(1)
    })

    it('opens a held ZIP with the password typed in place, then forgets it', async () => {
      const calls = stubApi({
        '.gaps': gaps([zipRow]),
        '.abrir_zip': { ok: true, mensaje: 'Se abrió: entraron 2 archivo(s).' },
      })
      await mount({ company: 'Doco MX', kind: 'sin_compra' })
      const field = root.querySelector('[data-huecos-zip] input')
      expect(field.type).toBe('password')
      field.value = 's3creta'
      field.dispatchEvent(new Event('input'))
      await settle()
      await click(button('Abrir con la contraseña'))
      expect(calls.find(([m]) => m.endsWith('.abrir_zip'))[1]).toEqual({
        documento: 'DC-1',
        password: 's3creta',
      })
      expect(root.textContent).toContain('Se abrió: entraron 2 archivo(s).')
    })

    it('reads the row shapes and the cap direction', () => {
      expect(proposalCards(cfdiRow).map((c) => c.action?.label)).toEqual([
        'Ligar',
        'Crear gasto',
      ])
      expect(passwordAction(zipRow).target).toContain('abrir_zip')
      expect(plainActions(zipRow)).toEqual([])
      expect(capChange(0, 500)).toBe('sube')
      expect(capChange(500, 0)).toBe('baja')
      expect(capChange('500', 500)).toBe('igual')
    })
  })
})
