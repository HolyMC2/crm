import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, effectScope, nextTick, ref } from 'vue'
import { activityLabel, activityState } from '@/utils/activityState'

const h = vi.hoisted(() => ({
  requests: [],
  resources: {},
  calls: [],
  callHandler: null,
  activityRows: [],
  handlers: {},
  addon: null,
  whatsapp: null,
  manual: null,
  area: null,
  composer: null,
  composerCalls: [],
}))

vi.mock('@/utils/crmCapabilities', () => ({ addonAvailable: h.addon }))

vi.mock('@/composables/whatsapp', () => ({
  whatsappEnabled: h.whatsapp,
  whatsappManual: h.manual,
  whatsappModeKnown: { value: true },
}))

vi.mock('@/composables/inbox', () => ({
  catalogOpen: false,
  openCatalog: () => {},
}))

vi.mock('@/utils', () => ({ startCase: (s) => s }))

vi.mock('@/stores/users', () => ({
  usersStore: () => ({ getUser: () => ({ full_name: 'Fictional user' }) }),
}))

vi.mock('@/stores/global', () => ({
  globalStore: () => ({
    $socket: {
      on: (name, fn) => {
        h.handlers[name] = fn
      },
      off: (name) => {
        delete h.handlers[name]
      },
      emit: () => {},
    },
  }),
}))

vi.mock('@/composables/useTimelinePreferences', () => ({
  useTimelinePreferences: () => ({ isNewestFirst: false }),
}))

vi.mock('@/data/document', () => ({
  useDocument: () => ({ document: { doc: {}, reload: () => {} } }),
}))

vi.mock('vue-router', () => ({ useRoute: () => ({ hash: '' }) }))

vi.mock('@framework/ui', () => ({
  useTelemetry: () => ({ capture: () => {} }),
}))

vi.mock('frappe-ui', async () => {
  const { reactive } = await import('vue')
  return {
    Button: {
      inheritAttrs: false,
      emits: ['click'],
      template: '<button @click="$emit(\'click\')" />',
    },
    Tooltip: { inheritAttrs: false, template: '<span />' },
    toast: { error: () => {} },
    call: (url, params) => {
      h.calls.push({ url, params })
      if (h.callHandler) return Promise.resolve(h.callHandler(url, params))
      return Promise.resolve(null)
    },
    createResource: (options) => {
      const request = (params) => {
        h.requests.push({
          url: options.url,
          params: params ?? options.params,
          cache: options.cache,
        })
        return Promise.resolve()
      }
      if (options.auto) request(options.params)
      const resource = reactive({
        data:
          options.url === 'crm.api.activities.get_activities'
            ? options.transform([h.activityRows, [], [], [], []])
            : null,
        loading: false,
        fetch: request,
        reload: request,
        submit: request,
      })
      h.resources[options.url] = { options, resource }
      return resource
    },
  }
})

vi.mock('@/components/Activities/ActivityHeader.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/EmailArea.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/CommentArea.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/CallArea.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/NoteArea.vue', () => ({
  default: {
    inheritAttrs: false,
    props: ['note'],
    template: '<span data-notes-tab-note>{{ note.title }}</span>',
  },
}))

vi.mock('@/components/Activities/TaskArea.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/AttachmentArea.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/DataFields.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/UserAvatar.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/ActivityIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/EmailIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/DetailsIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/CalendarIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/PhoneIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/NoteIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/TaskIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/AttachmentIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/WhatsAppIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/EventArea.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

// The thread shows its rows' words and state; the composer hands Activities its
// note or comment (WhatsAppBox's «activity») and takes «Reintentar» / «Editar».
vi.mock('@/components/Activities/WhatsAppArea.vue', () => ({
  default: {
    inheritAttrs: false,
    props: ['messages', 'pinnedNotes'],
    emits: ['retry', 'edit'],
    setup(_, { emit }) {
      h.area = {
        retry: (row) => emit('retry', row),
        edit: (row) => emit('edit', row),
      }
    },
    template: `<div>
      <p v-for="m in messages" :key="m.name" data-thread-row :data-name="m.name" :data-state="m._failed ? 'fallo' : m._pending ? 'guardando' : ''" v-html="m.content" />
      <p v-for="n in pinnedNotes" :key="n.name" data-pinned-note :data-name="n.name" :data-state="n._failed ? 'fallo' : n._pending ? 'guardando' : ''">{{ n.title }}</p>
    </div>`,
  },
}))

vi.mock('@/components/Activities/WhatsAppBox.vue', () => ({
  default: {
    inheritAttrs: false,
    emits: ['activity'],
    setup(_, { emit, expose }) {
      h.composer = { activity: (change) => emit('activity', change) }
      expose({
        retryNote: (row) => h.composerCalls.push(['retry', row.name]),
        editNote: (row) => h.composerCalls.push(['edit', row.name]),
      })
    },
    template: '<span data-api-box />',
  },
}))

vi.mock('@/components/Activities/WhatsAppManualBox.vue', () => ({
  default: { inheritAttrs: false, template: '<span data-manual-box />' },
}))

vi.mock('@/components/Activities/MessengerArea.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/MessengerBox.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/doco/inbox/CatalogPicker.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/LoadingIndicator.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/ListViews/EmptyState.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/LeadsIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/DealsIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/DotIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/CommentIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/SelectIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/MissedCallIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/DeclinedCallIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/InboundCallIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Icons/OutboundCallIcon.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/FadedScrollableDiv.vue', () => ({
  default: { inheritAttrs: false, template: '<div><slot /></div>' },
}))

vi.mock('@/components/CommunicationArea.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Modals/WhatsappTemplateSelectorModal.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/WhatsappTemplateReview.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/doco/ConversationReviewStrip.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/doco/inbox/ConversationAutoAckStrip.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/AllModals.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/FilesUploader/FilesUploader.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

vi.mock('@/components/Activities/TimelineTimestamp.vue', () => ({
  default: { inheritAttrs: false, template: '<span />' },
}))

// Mount the real Activities controller with presentation children stubbed.
// Assert requests and realtime behavior, not source text or copied conditions.
describe('activitiesStandalone', () => {
  let app, container, scope

  h.addon = ref(false)

  h.whatsapp = ref(false)

  h.manual = ref(false)

  beforeEach(() => {
    h.requests = []
    h.resources = {}
    h.activityRows = []
    h.handlers = {}
    h.composerCalls = []
    h.addon.value = false
    h.whatsapp.value = false
    h.manual.value = false
    scope = effectScope()
  })

  afterEach(() => {
    app?.unmount()
    app = null
    container?.remove()
    scope.stop()
  })

  async function mountActivities(
    addon,
    whatsapp,
    title = 'Activity',
    doctype = 'CRM Deal',
    moreTabs = [],
  ) {
    h.addon.value = addon
    h.whatsapp.value = whatsapp
    // reset module so each instance gets this test's capability refs.
    vi.resetModules()
    const { default: Activities } = await import(
      '@/components/Activities/Activities.vue'
    )
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(Activities, {
      doctype,
      docname: 'fictional-deal',
      tabs: [{ name: title }, ...moreTabs],
    })
    app.config.globalProperties.__ = globalThis.__
    app.config.warnHandler = () => {}
    const vm = app.mount(container)
    await nextTick()
    return vm
  }

  describe('the composer’s note or comment on the WhatsApp thread', () => {
    const refused = (reason) =>
      Promise.reject(Object.assign(new Error(reason), { reason }))
    const note = {
      name: 'tmp-nota-1',
      title: 'Llamar después de las 5',
      content: '<div>Llamar después de las 5</div>',
      owner: 'fictional@example.invalid',
      creation: '2026-12-19 17:00:00',
      modified: '2026-12-19 17:00:00',
      _words: 'Llamar después de las 5',
      _pending: true,
    }
    const comment = {
      name: 'tmp-comentario-2',
      activity_type: 'comment',
      content: '<p>La pieza llega el lunes</p>',
      owner: 'fictional@example.invalid',
      creation: '2026-12-19 17:00:00',
      _words: '<p>La pieza llega el lunes</p>',
      _pending: true,
    }
    const threadRow = (name) =>
      container.querySelector(`[data-thread-row][data-name="${name}"]`)
    const pinned = (name) =>
      container.querySelector(`[data-pinned-note][data-name="${name}"]`)
    const settle = async () => {
      for (let i = 0; i < 4; i++) await nextTick()
    }

    it('a refused note and a refused comment keep their words on the thread when the pane reads the activities again', async () => {
      const vm = await mountActivities(false, true, 'WhatsApp', 'CRM Deal', [
        { name: 'Notes' },
      ])
      const { options, resource } =
        h.resources['crm.api.activities.get_activities']
      h.composer.activity({
        kind: 'note',
        row: note,
        saving: refused('No tienes permiso para crear notas.'),
      })
      h.composer.activity({
        kind: 'comment',
        row: comment,
        saving: refused('No tienes permiso para comentar.'),
      })
      await settle()
      expect(pinned('tmp-nota-1').dataset.state).toBe('fallo')
      expect(threadRow('tmp-comentario-2').dataset.state).toBe('fallo')
      // Resumen and back: the pane reads the activities again
      vm.refresh()
      resource.data = options.transform([
        [],
        [],
        [{ ...note, name: 'NOTE-7', title: 'Factura pedida', _pending: false }],
        [],
        [],
      ])
      await settle()
      expect(pinned('tmp-nota-1').textContent).toBe('Llamar después de las 5')
      expect(pinned('tmp-nota-1').dataset.state).toBe('fallo')
      expect(threadRow('tmp-comentario-2').textContent).toBe(
        'La pieza llega el lunes',
      )
      expect(threadRow('tmp-comentario-2').dataset.state).toBe('fallo')
      // «Reintentar» and «Editar» reach the composer with the row
      h.area.retry({ name: 'tmp-comentario-2' })
      h.area.edit({ name: 'tmp-nota-1' })
      await settle()
      expect(h.composerCalls).toEqual([
        ['retry', 'tmp-comentario-2'],
        ['edit', 'tmp-nota-1'],
      ])
      expect(pinned('tmp-nota-1')).toBeNull()
      // the Notas tab lists saved notes only
      vm.changeTabTo('notes')
      await settle()
      expect(
        [...container.querySelectorAll('[data-notes-tab-note]')].map(
          (n) => n.textContent,
        ),
      ).toEqual(['Factura pedida'])
    })

    it('a comment on its way outlives a read, and the saved row takes its place once', async () => {
      await mountActivities(false, true, 'WhatsApp')
      const { options, resource } =
        h.resources['crm.api.activities.get_activities']
      let answer
      h.composer.activity({
        kind: 'comment',
        row: comment,
        saving: new Promise((resolve) => (answer = resolve)),
      })
      await settle()
      expect(threadRow('tmp-comentario-2').dataset.state).toBe('guardando')
      resource.data = options.transform([[], [], [], [], []])
      await settle()
      expect(threadRow('tmp-comentario-2').dataset.state).toBe('guardando')
      const saved = {
        name: 'COM-1',
        activity_type: 'comment',
        content: '<p>La pieza llega el lunes</p>',
        owner: 'fictional@example.invalid',
        creation: '2026-12-19 17:00:01',
        attachments: [],
      }
      answer(saved)
      await settle()
      expect(threadRow('tmp-comentario-2')).toBeNull()
      expect(threadRow('COM-1').dataset.state).toBe('')
      // the next read brings the same row: still one on the thread
      resource.data = options.transform([[saved], [], [], [], []])
      await settle()
      expect(container.querySelectorAll('[data-thread-row]')).toHaveLength(1)
    })
  })

  describe('native Activities with optional messaging', () => {
    it.each(['CRM Lead', 'CRM Deal'])(
      'keeps %s activity and WhatsApp resources scoped to their parent type',
      async (doctype) => {
        await mountActivities(false, true, 'WhatsApp', doctype)
        expect(
          h.requests.find((r) => r.url === 'crm.api.activities.get_activities'),
        ).toMatchObject({
          params: { name: 'fictional-deal', doctype },
          cache: ['activity', doctype, 'fictional-deal'],
        })
        expect(
          h.requests.find(
            (r) => r.url === 'crm.api.whatsapp.get_whatsapp_messages',
          ),
        ).toMatchObject({
          params: {
            reference_name: 'fictional-deal',
            reference_doctype: doctype,
          },
          cache: ['whatsapp_messages', doctype, 'fictional-deal'],
        })
      },
    )

    it('core and clinic-only views load native activities without optional requests, including realtime', async () => {
      await mountActivities(false, false)
      expect(h.requests.map((r) => r.url)).toEqual([
        'crm.api.activities.get_activities',
      ])
      for (const event of [
        'whatsapp_message',
        'messenger_message',
        'doco_marketing:thread_update',
      ]) {
        h.handlers[event]?.({
          reference_doctype: 'CRM Deal',
          reference_name: 'fictional-deal',
        })
      }
      expect(h.requests.map((r) => r.url)).toEqual([
        'crm.api.activities.get_activities',
      ])
    })

    it('manual WhatsApp shows only the wa.me composer and never loads API messages', async () => {
      h.manual.value = true
      await mountActivities(false, false, 'WhatsApp')
      expect(container.querySelector('[data-manual-box]')).not.toBeNull()
      expect(container.querySelector('[data-api-box]')).toBeNull()
      expect(
        h.requests.some((r) => r.url.startsWith('crm.api.whatsapp.')),
      ).toBe(false)
    })

    it('a WhatsApp read again keeps the rows that did not change, so only a new or changed message renders', async () => {
      await mountActivities(false, true, 'WhatsApp')
      const { options, resource } =
        h.resources['crm.api.whatsapp.get_whatsapp_messages']
      const read = (status) => [
        {
          name: 'WA-1',
          type: 'Incoming',
          message: '¿Tienen la bocina?',
          status: '',
          creation: '2026-12-19 10:00:00',
        },
        {
          name: 'WA-2',
          type: 'Outgoing',
          message: 'Sí, en $650',
          status,
          creation: '2026-12-19 10:01:00',
        },
      ]
      resource.data = options.transform(read('sent'))
      const [asked, answer] = resource.data
      // the realtime echo of a status change and of a new message
      resource.data = options.transform([
        ...read('read'),
        {
          name: 'WA-3',
          type: 'Outgoing',
          message: 'Te la aparto',
          status: 'sent',
          creation: '2026-12-19 10:02:00',
        },
      ])
      expect(resource.data.map((r) => r.name)).toEqual(['WA-1', 'WA-2', 'WA-3'])
      expect(resource.data[0]).toBe(asked)
      expect(resource.data[1]).not.toBe(answer)
      expect(resource.data[1].status).toBe('read')
    })

    it('API WhatsApp never shows the manual composer', async () => {
      await mountActivities(false, true, 'WhatsApp')
      expect(container.querySelector('[data-api-box]')).not.toBeNull()
      expect(container.querySelector('[data-manual-box]')).toBeNull()
    })

    it('configured WhatsApp works without starting marketing resources', async () => {
      await mountActivities(false, true, 'WhatsApp')
      expect(
        h.requests.some(
          (r) => r.url === 'crm.api.whatsapp.get_whatsapp_messages',
        ),
      ).toBe(true)
      expect(h.requests.some((r) => r.url.startsWith('doco_marketing.'))).toBe(
        false,
      )
      h.handlers.whatsapp_message({
        reference_doctype: 'CRM Deal',
        reference_name: 'fictional-deal',
      })
      expect(h.requests.some((r) => r.url.startsWith('doco_marketing.'))).toBe(
        false,
      )
    })

    it('installed marketing retains its extra resources and realtime refresh', async () => {
      await mountActivities(true, true, 'WhatsApp')
      expect(
        h.requests.some(
          (r) => r.url === 'doco_marketing.api.inbox.get_contact_refs',
        ),
      ).toBe(true)
      const before = h.requests.filter((r) =>
        r.url.endsWith('get_communications'),
      ).length
      h.handlers.messenger_message({ reference_name: 'fictional-deal' })
      expect(
        h.requests.filter((r) => r.url.endsWith('get_communications')),
      ).toHaveLength(before + 1)
    })
  })

  function fieldChange(field, oldValue, value, extra = {}) {
    return {
      activity_type: 'changed',
      creation: '2026-09-26 12:00:00',
      owner: 'fictional@example.invalid',
      is_lead: false,
      data: { field, field_label: field, old_value: oldValue, value, ...extra },
    }
  }

  describe('native Activities history presentation', () => {
    it('keeps a withheld change readable without empty from/to labels or leaking supplied values', async () => {
      h.activityRows = [
        fieldChange('Status', 'PRIVATE-OLD', 'PRIVATE-NEW', {
          values_withheld: true,
        }),
        fieldChange('Description', 'Before', 'After'),
      ]
      await mountActivities(false, false)
      expect(historyParts('Status')).toEqual([
        'Fictional user',
        'changed',
        'Status',
        '(Valores históricos ocultos)',
      ])
      expect(historyParts('Description')).toEqual([
        'Fictional user',
        'changed',
        'Description',
        'from',
        'Before',
        'to',
        'After',
      ])
      expect(container.textContent).not.toContain('PRIVATE-')
    })

    it('renders withheld and permitted changes together after expanding a real group', async () => {
      const status = fieldChange('Status', '', '', { values_withheld: true })
      status.other_versions = [fieldChange('Description', 'Before', 'After')]
      h.activityRows = [status]
      await mountActivities(false, false)
      expect(container.textContent).not.toContain('Valores históricos ocultos')
      container.querySelector('.activities button').click()
      await nextTick()
      expect(historyParts('Status')).toEqual([
        'Status',
        'changed',
        '(Valores históricos ocultos)',
      ])
      expect(historyParts('Description')).toEqual([
        'Description',
        'changed',
        'Before',
        'to',
        'After',
      ])
      expect(
        container.textContent.match(/Valores históricos ocultos/g),
      ).toHaveLength(1)
    })
  })

  function historyParts(label) {
    const field = [...container.querySelectorAll('span')].find(
      (element) => element.textContent.trim() === label,
    )
    expect(field).toBeDefined()
    return [...field.parentElement.children]
      .map((element) => element.textContent.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
  }
})

// Next-activity colour state + label (utils/activityState.js). Frappe timestamps
// are naive local strings, so every case here builds `now` as a local Date and
// feeds naive strings — a UTC-parsed "…Z" would shift the day and break "Hoy".
describe('activityState', () => {
  const NOW = new Date(2026, 8, 11, 10, 0, 0)

  it.each([
    [null, 'none'],
    ['', 'none'],
    [undefined, 'none'],
    ['nunca', 'none'], // unparseable: none, not a throw
    ['2026-09-09 12:00:00', 'overdue'],
    ['2026-09-11 09:59:00', 'overdue'], // earlier the same day
    ['2026-09-11 15:00:00', 'today'],
    ['2026-09-11 23:59:00', 'today'],
    ['2026-09-12 00:30:00', 'planned'],
    ['2026-12-01 09:00:00', 'planned'],
  ])('activityState(%j) is %s', (at, state) => {
    expect(activityState(at, NOW)).toBe(state)
  })

  it.each([
    [null, ''],
    ['nunca', ''],
    ['2026-09-09 10:00:00', 'Vencida · 2 d'], // whole days overdue
    ['2026-09-11 07:00:00', 'Vencida · 3 h'], // then hours inside the first day
    ['2026-09-11 09:45:00', 'Vencida'], // then a bare label
    ['2026-09-11 15:00:00', 'Hoy 15:00'],
    ['2026-09-11 18:05:00', 'Hoy 18:05'],
    ['2026-09-12 08:00:00', 'Mañana'],
    ['2026-09-14 08:00:00', 'En 3 d'],
    ['2026-09-18 08:00:00', 'En 7 d'],
    ['2026-10-12 08:00:00', '12 oct'], // beyond a week, a short date
    ['2027-01-03 08:00:00', '3 ene'],
  ])('activityLabel(%j) is «%s»', (at, label) => {
    expect(activityLabel(at, NOW)).toBe(label)
  })

  it('counts calendar days, not 24h blocks', () => {
    // 22:00 today -> 01:00 tomorrow is 3 hours away but still "Mañana".
    const lateNight = new Date(2026, 8, 11, 22, 0, 0)
    expect(activityLabel('2026-09-12 01:00:00', lateNight)).toBe('Mañana')
    expect(activityState('2026-09-12 01:00:00', lateNight)).toBe('planned')
  })
})
