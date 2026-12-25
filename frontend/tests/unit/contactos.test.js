import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import {
  accessLost,
  callError,
  contactoRoute,
  contactScope,
  createReadCache,
  dueLabel,
  enterContactScope,
  errorGuard,
  errorKind,
  fieldOptions,
  formatDay,
  formatMoment,
  identityTypeLabel,
  legacyFilters,
  loadContactState,
  mergeConflict,
  mergeTaskPage,
  nextFollowup,
  optionLabel,
  purgeContactosState,
  recovery,
  saveContactState,
  saveSegmentScope,
  segmentScope,
  sourceSlug,
  stableRequest,
  writableFields,
} from '../../src/utils/contactos.js'
import {
  addResult,
  batches,
  displayNumber,
  fileProblem,
  filterRows,
  tally,
  withChoices,
} from '@/utils/contactosImportar'
import {
  contactosApi,
  contactosReads,
  prefetchRecord,
  readRecord,
  useContactosBootstrap,
  useContactosDraft,
  useRequestIds,
} from '../../src/composables/useContactos.js'
import {
  prefetchRecord as warmRecord,
  registerRecordLoader,
  resetRecordPrefetch,
} from '@/utils/recordPrefetch'
import { resetRecordMemory } from '@/utils/recordCache'
import {
  contactColumns,
  contactRowChannel,
  contactRowLine,
  filterLoadedContacts,
  followupWhen,
  formatDay as formatDay2,
  identityPrefill,
  normalizeContactSegment,
} from '@/utils/contactos'
import {
  availableKinds,
  chosenCount,
  currentDevice,
  namePreview,
  phoneStatus,
  platformLabel,
} from '@/utils/contactosTelefonos'
import { createApp, effectScope, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { Button, Dialog, FormControl } from 'frappe-ui'
import IdentityEditor from '@/components/contactos/IdentityEditor.vue'
import FollowupEditor from '@/components/contactos/FollowupEditor.vue'
import TagEditor from '@/components/contactos/TagEditor.vue'
import AddressEditor from '@/components/contactos/AddressEditor.vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    toast: state.toast,
    createResource: (options) => ({
      data: null,
      error: null,
      loading: false,
      params: options?.params || {},
      reload: () => Promise.resolve(null),
      submit: () => Promise.resolve(null),
      fetch: () => Promise.resolve(null),
    }),
    Dialog: {
      props: ['modelValue', 'options'],
      setup:
        (props, { slots }) =>
        () =>
          props.modelValue ? h('div', slots.default?.()) : null,
    },
    Button: {
      props: ['label', 'disabled', 'loading', 'variant', 'icon'],
      emits: ['click'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'button',
            { disabled: !!props.disabled, onClick: () => emit('click') },
            props.label,
          ),
    },
    FormControl: {
      props: ['modelValue', 'label', 'type', 'options', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('input', {
            'data-label': props.label,
            value: props.modelValue ?? '',
            onInput: (event) => emit('update:modelValue', event.target.value),
          }),
    },
  }
})

// The contact record and the list around their pendientes: the parts that read
// other apps (Contact 360, Archivos, the assistant, the task sheet) stay quiet.
const quiet = vi.hoisted(() => async () => {
  return {
    default: {
      inheritAttrs: false,
      render: () => null,
      methods: { reload() {} },
    },
  }
})
vi.mock('@/components/contactos/ContactosLayout.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      setup:
        (_, { slots }) =>
        () =>
          h('div', slots.default?.()),
    },
  }
})
// «Encargados a otros» says which record it asks for.
vi.mock('@/components/pendientes/RecordPendientes.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['referenceType', 'referenceName'],
      methods: { reload() {} },
      render() {
        return h('i', {
          'data-encargados': `${this.referenceType}:${this.referenceName}`,
        })
      },
    },
  }
})
vi.mock('@/components/assistant/AssistantSuggestion.vue', quiet)
vi.mock('@/components/captura/CapturarDocumentoButton.vue', quiet)
vi.mock('@/components/doco/contact/ContactTabPanel.vue', quiet)
vi.mock('@/components/contactos/ExtraFieldsPanel.vue', quiet)
vi.mock('@/components/contactos/ExtraFieldsSettings.vue', quiet)
vi.mock('@/components/documentos/AccionesMenu.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: {
        groups: { type: Array, default: () => [] },
        phone: { type: Boolean, default: false },
        subtitle: { type: String, default: '' },
      },
      emits: ['pick'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'div',
            {
              'data-testid': 'acciones-menu',
              'data-phone': props.phone ? 'true' : 'false',
            },
            (props.groups || []).flatMap((group) =>
              (group.items || []).map((item) =>
                h(
                  'button',
                  {
                    type: 'button',
                    'data-action-key': item.key,
                    'data-action-hint': item.hint || '',
                    onClick: () => emit('pick', item),
                  },
                  item.label,
                ),
              ),
            ),
          ),
    },
  }
})
vi.mock('@/components/Controls/Link.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['modelValue', 'doctype', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('input', {
            'data-link-doctype': props.doctype,
            'data-label': props.label,
            value: props.modelValue ?? '',
            onInput: (event) => emit('update:modelValue', event.target.value),
          }),
    },
  }
})
vi.mock('@/components/archivos', async () => ({
  ArchivosRegistroPanel: (await quiet()).default,
}))
// The shared pendiente sheet: it says it is open and on which record.
vi.mock('@/components/pendientes/CreateDialog.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['modelValue', 'reference', 'today'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          props.modelValue
            ? h(
                'div',
                {
                  'data-testid': 'pendiente-sheet',
                  'data-reference': props.reference?.reference_name,
                },
                h(
                  'button',
                  { onClick: () => emit('update:modelValue', false) },
                  'Cerrar hoja',
                ),
              )
            : null,
    },
  }
})
vi.mock('@/components/doco/contact/useContact360Tabs', async () => {
  const { ref } = await import('vue')
  return {
    useContact360Tabs: () => ({
      contactTabs: ref([]),
      sections: { error: null, reload() {} },
    }),
  }
})
vi.mock('@/components/documentos/timeline', () => ({
  loadTimeline: () => new Promise(() => {}),
}))
vi.mock('@/components/memoria/memoria', () => ({ memoryRecord: () => null }))
vi.mock('@/utils/crmCapabilities', () => ({
  ADDON_APP: 'doco_marketing',
  hasApp: () => false,
  loadCapabilities: () => {},
}))
vi.mock('@/composables/liveList', async () => {
  const { ref } = await import('vue')
  return { useLiveList: () => ({ fresh: ref(new Set()), mark: () => {} }) }
})
vi.mock('@/composables/pageKeys', () => ({
  focusSearch: () => {},
  useListKeys: () => {},
}))

// Editable inputs per meta field, enough to change one value like a worker.
vi.mock('@/components/contactos/MetaFields.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['modelValue', 'fields', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'div',
            (props.fields || []).map((field) =>
              h('input', {
                'data-field': field.fieldname,
                value: props.modelValue?.[field.fieldname] ?? '',
                onInput: (event) =>
                  emit('update:modelValue', {
                    ...props.modelValue,
                    [field.fieldname]: event.target.value,
                  }),
              }),
            ),
          ),
    },
  }
})

describe('contactos', () => {
  function storage() {
    const values = {}
    Object.defineProperties(values, {
      getItem: { value: (key) => values[key] ?? null },
      setItem: {
        value: (key, value) => {
          values[key] = String(value)
        },
      },
      removeItem: {
        value: (key) => {
          delete values[key]
        },
      },
    })
    return values
  }

  describe('Contactos source, draft and return contracts', () => {
    it('keeps native source routes distinct, including both prospect sources', () => {
      expect(sourceSlug('CRM Lead')).toBe('crm-lead')
      expect(sourceSlug('Lead')).toBe('lead')
      expect(contactoRoute({ doctype: 'Supplier', name: 'PROV-001' })).toEqual({
        name: 'Contacto',
        params: { source: 'supplier', name: 'PROV-001' },
      })
    })
    it('uses the server boot site and encoded session cookie to isolate drafts', () => {
      const boot = {
        site_name: 'tenant-a',
        document: { cookie: 'sid=private; user_id=worker%40shop.test' },
        location: { host: 'other-host' },
      }
      expect(contactScope(boot)).toBe('tenant-a:worker@shop.test')
    })
    it('purges only Contactos state on an actor/site switch', () => {
      const data = storage()
      data.setItem('unrelated', 'preserve')
      enterContactScope(data, 'shop:alice')
      saveContactState(data, 'shop:alice', 'draft:identity', {
        draft: { first_name: 'Ana' },
      })
      enterContactScope(data, 'shop:bob')
      expect(loadContactState(data, 'shop:alice', 'draft:identity')).toBeNull()
      expect(data.getItem('unrelated')).toBe('preserve')
      expect(data.getItem('contactos:active-scope')).toBe('shop:bob')
    })
    it('preserves page, cursor, filters, selection and scroll without storing record summaries', () => {
      const data = storage()
      const snapshot = {
        q: 'secondary@example.test',
        segment: 'customers',
        filters: { kind: 'person' },
        cursor: 'opaque-cursor',
        cursorStack: [null],
        selected: 'contact:C-01',
        scrollTop: 180,
      }
      saveContactState(data, 'shop:worker', 'list', snapshot)
      expect(loadContactState(data, 'shop:worker', 'list')).toMatchObject(
        snapshot,
      )
      expect(loadContactState(data, 'other:worker', 'list')).toBeNull()
      purgeContactosState(data)
      expect(loadContactState(data, 'shop:worker', 'list')).toBeNull()
    })
    it('keeps one request ID for explicit retry and changes it for materially edited payloads', () => {
      const first = stableRequest(null, {
        source: 'contact',
        fields: { first_name: 'Ana' },
      })
      const persisted = JSON.parse(JSON.stringify(first))
      expect(
        stableRequest(persisted, {
          source: 'contact',
          fields: { first_name: 'Ana' },
        }).id,
      ).toBe(first.id)
      expect(
        stableRequest(persisted, {
          source: 'contact',
          fields: { first_name: 'Bea' },
        }).id,
      ).not.toBe(first.id)
    })
    it('does not break navigation when private session storage is unavailable', () => {
      const denied = {
        setItem() {
          throw new Error('Denied')
        },
        getItem() {
          throw new Error('Denied')
        },
      }
      expect(() => enterContactScope(denied, 'shop:alice')).not.toThrow()
      expect(loadContactState(denied, 'shop:alice', 'list')).toBeNull()
      expect(saveContactState(denied, 'shop:alice', 'list', {})).toBe(false)
    })
  })

  describe('Contactos source field ownership and follow-up priority', () => {
    it('submits only changed, explicitly writable fields and excludes native links', () => {
      const meta = [
        { fieldname: 'first_name' },
        { fieldname: 'full_name', read_only: true },
        { fieldname: 'links' },
        { fieldname: 'phone_nos' },
      ]
      expect(
        writableFields(
          {
            first_name: 'Ana',
            full_name: 'Ana López',
            links: [],
            phone_nos: [{ phone: '+526671234567' }],
          },
          meta,
          { first_name: 'Ana', phone_nos: [] },
        ),
      ).toEqual({ phone_nos: [{ phone: '+526671234567' }] })
    })
    it('keeps required native Select values while preserving their labels', () => {
      expect(fieldOptions({ options: 'Individual\nCompany' })).toEqual([
        { label: 'Individual', value: 'Individual' },
        { label: 'Company', value: 'Company' },
      ])
    })
    it('prioritizes an own overdue task and does not reopen a cancelled or completed source', () => {
      const tasks = [
        { name: 'closed', status: 'Closed', date: '2026-09-01' },
        { name: 'cancelled', status: 'Cancelled', date: '2026-09-02' },
        { name: 'next', status: 'Open', date: '2026-10-10' },
        { name: 'due', status: 'Open', date: '2026-10-01' },
      ]
      expect(nextFollowup(tasks, '2026-10-04').name).toBe('due')
      expect(dueLabel(tasks[3], '2026-10-04')).toBe('Vencido')
      expect(
        dueLabel({ status: 'Open', date: '2026-10-04' }, '2026-10-04'),
      ).toBe('Hoy')
      expect(dueLabel(tasks[1], '2026-10-04')).toBe('Cancelado')
      expect(
        dueLabel(
          { status: 'Closed', source_status: 'Cancelled' },
          '2026-10-04',
        ),
      ).toBe('Cancelado')
      expect(
        nextFollowup([{ status: 'Open', source_status: 'Cancelled' }]),
      ).toBeNull()
    })
    it('does not infer a hidden commercial party type', () => {
      expect(identityTypeLabel({ source: 'customer', kind: 'unknown' })).toBe(
        'Registro',
      )
    })
    it('rejects old filters that cannot preserve exact list scope', () => {
      expect(
        legacyFilters([['customer_type', '=', 'Company']], 'customer'),
      ).toEqual({
        unsupported: false,
        filters: { source: 'customer', kind: 'company' },
      })
      expect(
        legacyFilters([['name', '=', 'Acme']], 'organization').unsupported,
      ).toBe(true)
      expect(
        legacyFilters([['phone', 'like', '%67%']], 'contact').unsupported,
      ).toBe(true)
      expect(legacyFilters('{bad json', 'contact').unsupported).toBe(true)
    })
  })

  describe('Contactos saved segment scope', () => {
    it('restores search and all native facets without changing their exact membership scope', () => {
      const saved = saveSegmentScope('secondary@example.test', {
        source: 'customer',
        kind: 'person',
        tags: 'Revisar RFC',
        disabled: false,
        native_filters: [['territory', '=', 'Sinaloa']],
      })
      const reopened = segmentScope(JSON.parse(JSON.stringify(saved)))
      expect(reopened.q).toBe('secondary@example.test')
      expect(reopened.filters).toEqual({
        source: 'customer',
        kind: 'person',
        tags: 'Revisar RFC',
        disabled: false,
        native_filters: [['territory', '=', 'Sinaloa']],
      })
      expect(reopened.filters).not.toHaveProperty('q')
      reopened.filters.native_filters[0][2] = 'Otro territorio'
      expect(saved.native_filters).toEqual([['territory', '=', 'Sinaloa']])
    })
    it('keeps an intentionally cleared search and does not reuse the saved search invisibly', () => {
      const original = { q: 'Ana', source: 'contact', missing_phone: true }
      const controls = segmentScope(original)
      const edited = saveSegmentScope('', controls.filters)
      expect(edited).toEqual({ q: '', source: 'contact', missing_phone: true })
      expect(original.q).toBe('Ana')
      expect(segmentScope({ source: 'supplier' })).toEqual({
        q: '',
        filters: { source: 'supplier' },
      })
    })
    it('requires review of malformed saved scope instead of opening the whole directory', () => {
      expect(() => segmentScope({ q: ['Ana'], source: 'contact' })).toThrow(
        /revisión/,
      )
      expect(() => segmentScope([])).toThrow(/revisión/)
      expect(() => segmentScope(null)).toThrow(/revisión/)
    })
  })

  describe('Intl date formatting', () => {
    const now = new Date('2026-10-04T12:00:00Z')
    const tz = { system: 'America/Mexico_City', user: 'America/Mexico_City' }
    it('formats date-only values in the user language without shifting the day', () => {
      expect(formatDay('2026-10-05', { lang: 'es-MX', now })).toMatch(/5.*oct/)
      expect(formatDay('2026-10-05', { lang: 'en', now })).toMatch(/Oct 5/)
      expect(formatDay('2025-01-02', { lang: 'es-MX', now })).toMatch(/2025/)
      expect(formatDay('')).toBe('')
    })
    it('reads naive server timestamps in the system zone and shows recent ones relatively', () => {
      const later = Date.parse('2026-10-04T21:22:01Z')
      expect(
        formatMoment('2026-10-04 13:22:01.123456', {
          lang: 'es-MX',
          timezone: tz,
          now: later,
        }),
      ).toBe('hace 2 horas')
      expect(
        formatMoment('2026-10-04 13:22:01', {
          lang: 'es-MX',
          timezone: { system: 'America/Mexico_City', user: 'America/Tijuana' },
          now: Date.parse('2026-10-08T21:22:01Z'),
        }),
      ).toMatch(/4 oct.*12:22/)
      expect(formatMoment('not a date')).toBe('not a date')
    })
  })

  describe('structured recovery', () => {
    const spanish =
      'Alguien cambió estos datos. Recarga y compara antes de guardar.'
    it('classifies conflicts from the exception type, not the Spanish text', () => {
      const error = Object.assign(new Error(spanish), {
        exc_type: 'TimestampMismatchError',
        messages: [spanish],
      })
      expect(errorKind(error)).toBe('conflict')
      expect(recovery(error).kind).toBe('conflict')
      // The same wording without a stable signal is not guessed as a conflict.
      expect(errorKind(new Error(spanish))).toBe(null)
    })
    it('reads a GuardDTO code from the error or its server messages', () => {
      const guard = { code: 'version_conflict', message: spanish, actions: [] }
      expect(errorGuard({ guard })).toEqual(guard)
      expect(errorKind({ messages: [JSON.stringify(guard)] })).toBe('conflict')
      const permission = {
        code: 'permission',
        message: 'Sin permiso',
        actions: [],
      }
      expect(recovery({ exc_guard: permission }).kind).toBe('permission')
      expect(errorKind({ exc_type: 'PermissionError' })).toBe('permission')
      expect(errorKind({ status: 401 })).toBe('session')
    })
  })

  describe('three-way draft comparison', () => {
    it('keeps my change, shows theirs and rebases onto the latest', () => {
      const base = { first_name: 'Ana', last_name: 'López' }
      const mine = { first_name: 'Ana María', last_name: 'López' }
      const latest = { first_name: 'Ana', last_name: 'Pérez' }
      const result = mergeConflict(base, mine, latest)
      expect(result.overlap).toBe(false)
      expect(result.rebased).toEqual({
        first_name: 'Ana María',
        last_name: 'Pérez',
      })
      expect(result.rows.map((row) => row.field).sort()).toEqual([
        'first_name',
        'last_name',
      ])
    })
    it('flags fields both people changed differently', () => {
      const result = mergeConflict({ city: 'A' }, { city: 'B' }, { city: 'C' })
      expect(result.overlap).toBe(true)
      expect(result.rows[0]).toMatchObject({ mine: 'B', theirs: 'C' })
    })
  })

  describe('follow-up page merge', () => {
    it('replaces the page unless more was explicitly requested', () => {
      const first = [{ name: 'A' }]
      expect(mergeTaskPage(first, [{ name: 'A' }], { saved: true })).toEqual([
        { name: 'A' },
      ])
      expect(mergeTaskPage(first, [{ name: 'B' }], true)).toEqual([
        { name: 'A' },
        { name: 'B' },
      ])
    })
  })

  describe('es-MX select labels', () => {
    it('localizes labels and keeps native values', () => {
      expect(fieldOptions({ options: 'Company\nIndividual' }, 'es-MX')).toEqual(
        [
          { label: 'Empresa', value: 'Company' },
          { label: 'Persona', value: 'Individual' },
        ],
      )
      expect(optionLabel('Billing', 'es-MX')).toBe('Facturación')
      expect(optionLabel('Shipping', 'es')).toBe('Envío')
      expect(optionLabel('Billing', 'en')).toBe('Billing')
      expect(optionLabel('Unknown', 'es-MX')).toBe('Unknown')
    })
  })

  describe('guard-preserving call errors', () => {
    it('keeps the top-level guard and readable messages of a refusal', () => {
      const guard = {
        code: 'channel_set_required',
        message: 'Incluye todos',
        actions: [],
      }
      const error = callError('doco.contactos.api.save_record', 417, {
        exc_type: 'TimestampMismatchError',
        _server_messages: JSON.stringify([
          JSON.stringify({ message: 'Incluye todos' }),
        ]),
        guard,
      })
      expect(error.guard).toEqual(guard)
      expect(error.messages).toEqual(['Incluye todos'])
      expect(error.status).toBe(417)
      expect(errorKind(error)).toBe('conflict')
      expect(callError('m', 500, {}).messages).toEqual([
        'No pudimos completar la acción.',
      ])
    })
  })

  describe('storage scope', () => {
    it('ignores a DOM element exposed as window.user and uses the session cookie', () => {
      const element = { toString: () => '[object SVGSymbolElement]' }
      const scope = contactScope({
        site_name: 'tienda.example',
        user: element,
        document: { cookie: 'sid=x; user_id=ana%40tienda.example' },
      })
      expect(scope).toBe('tienda.example:ana@tienda.example')
      expect(
        contactScope({ site_name: 's', document: { cookie: 'user_id=b%40s' } }),
      ).not.toBe(scope)
    })
  })

  describe('follow-up access loss', () => {
    it('treats unavailable sections and permission refusals as lost access', () => {
      expect(accessLost({ unavailable: true })).toBe(true)
      expect(accessLost({ exc_type: 'PermissionError' })).toBe(true)
      expect(accessLost({ status: 403 })).toBe(true)
      expect(accessLost(new Error('Network down'))).toBe(false)
    })

    it('maps legacy kind/role segments to filters, formats phones with their data prefix, and filters loaded contacts locally', () => {
      expect(normalizeContactSegment('companies', {})).toEqual({
        segment: 'all',
        filters: { kind: 'company' },
      })
      expect(normalizeContactSegment('suppliers', { tags: 'VIP' })).toEqual({
        segment: 'all',
        filters: { tags: 'VIP', role: 'supplier' },
      })
      expect(normalizeContactSegment('followups', {})).toEqual({
        segment: 'followups',
        filters: {},
      })
      expect(
        contactRowChannel({ fields: { mobile_no: '6959517355' } }),
      ).toEqual({ text: '695 951 7355', isPhone: true })
      expect(contactRowChannel({ fields: { phone: '+14155550100' } })).toEqual({
        text: '+1 415 555 0100',
        isPhone: true,
      })
      expect(
        contactRowChannel({ fields: { email_id: 'ana@shop.test' } }),
      ).toEqual({ text: 'ana@shop.test', isPhone: false })
      expect(
        contactRowLine({
          name: 'CONT-9',
          fields: { company_name: 'Taller Norte' },
        }),
      ).toEqual({ text: 'Taller Norte', isPhone: false })

      const sample = [
        {
          source: 'contact',
          name: 'C-1',
          title: 'María López',
          fields: { mobile_no: '+52 695 951 7355', email_id: 'maria@x.test' },
        },
        {
          source: 'contact',
          name: 'C-2',
          title: 'Juan Pérez',
          fields: { phone: '6671112222', company_name: 'Refacciones Sur' },
        },
      ]
      expect(filterLoadedContacts(sample, 'maria').map((r) => r.name)).toEqual([
        'C-1',
      ])
      expect(
        filterLoadedContacts(sample, 'lopez maria').map((r) => r.name),
      ).toEqual(['C-1'])
      expect(filterLoadedContacts(sample, '695951').map((r) => r.name)).toEqual(
        ['C-1'],
      )
      expect(
        filterLoadedContacts(sample, 'refacciones').map((r) => r.name),
      ).toEqual(['C-2'])
      expect(filterLoadedContacts(sample, '   ')).toHaveLength(2)
    })
  })
})

describe('contactosImportar', () => {
  const rows = withChoices([
    {
      key: 'a',
      name: 'María López',
      org: '',
      numbers: ['+526691234567'],
      emails: [],
    },
    {
      key: 'b',
      name: 'Taller Norte',
      org: 'Refacciones',
      numbers: ['+526699876543'],
      emails: ['t@x.mx'],
    },
    { key: 'c', name: 'Mamá', org: '', numbers: ['+14155550100'], emails: [] },
  ])

  describe('contactosImportar', () => {
    it('accepts only a .vcf under 5 MB', () => {
      expect(fileProblem({ name: 'contactos.vcf', size: 10 })).toBe('')
      expect(fileProblem({ name: 'x', type: 'text/x-vcard', size: 10 })).toBe(
        '',
      )
      expect(fileProblem({ name: 'clientes.xlsx', size: 10 })).toMatch('.vcf')
      expect(fileProblem({ name: 'a.vcf', size: 6 * 1024 * 1024 })).toMatch(
        '5 MB',
      )
    })

    it('starts every row as Cliente and counts the choices', () => {
      expect(tally(rows)).toEqual({ cliente: 3, otro: 0, total: 3 })
      const chosen = rows.map((row) =>
        row.key === 'b'
          ? { ...row, kind: 'otro' }
          : row.key === 'c'
            ? { ...row, kind: 'no' }
            : row,
      )
      expect(tally(chosen)).toEqual({ cliente: 1, otro: 1, total: 2 })
    })

    it('finds rows by name, company or at least three digits', () => {
      expect(filterRows(rows, 'lópez').map((r) => r.key)).toEqual(['a'])
      expect(filterRows(rows, 'refacc').map((r) => r.key)).toEqual(['b'])
      expect(filterRows(rows, '987 65').map((r) => r.key)).toEqual(['b'])
      expect(filterRows(rows, '66')).toEqual([])
      expect(filterRows(rows, '  ')).toHaveLength(3)
    })

    it('sends only the chosen rows, in batches, without screen-only fields', () => {
      const chosen = rows.map((row, i) => ({
        ...row,
        kind: i === 2 ? 'no' : row.kind,
        extra: 1,
      }))
      const parts = batches(chosen, 1)
      expect(parts).toHaveLength(2)
      expect(Object.keys(parts[0][0]).sort()).toEqual(
        ['emails', 'first', 'key', 'kind', 'last', 'name', 'numbers'].sort(),
      )
      expect(batches([])).toEqual([])
    })

    it('shows numbers grouped and adds batch results', () => {
      expect(displayNumber('+526691234567')).toBe('+52 669 123 4567')
      expect(displayNumber('+14155550100')).toBe('+1 415 555 0100')
      expect(displayNumber('+34600111222')).toBe('+34600111222')
      const total = addResult(
        addResult(null, { created: 2, skipped: 1, failed: [] }),
        {
          created: 1,
          skipped: 0,
          failed: [{ key: 'z', message: 'x' }],
        },
      )
      expect(total).toEqual({
        created: 3,
        skipped: 1,
        failed: [{ key: 'z', message: 'x' }],
      })
    })
  })
})

describe('contactosReadCache', () => {
  function deferred() {
    let resolve
    const promise = new Promise((r) => (resolve = r))
    return { promise, resolve }
  }

  describe('Contactos read cache', () => {
    it('shares one in-flight request between callers of the same key', async () => {
      const cache = createReadCache()
      const answer = deferred()
      const fetcher = vi.fn(() => answer.promise)
      const first = cache.load('k', fetcher)
      const second = cache.load('k', fetcher)
      answer.resolve({ rows: [1] })
      expect(await first).toEqual({ rows: [1] })
      expect(await second).toBe(await first)
      expect(fetcher).toHaveBeenCalledTimes(1)
      expect(cache.get('k').value).toEqual({ rows: [1] })
    })

    it('asks again with fresh even while a request is in flight', async () => {
      const cache = createReadCache()
      const fetcher = vi
        .fn()
        .mockResolvedValueOnce('old')
        .mockResolvedValueOnce('new')
      const stale = cache.load('k', fetcher)
      const fresh = cache.load('k', fetcher, { fresh: true })
      expect(await stale).toBe('old')
      expect(await fresh).toBe('new')
      expect(fetcher).toHaveBeenCalledTimes(2)
    })

    it('keeps at most max entries, dropping the least recently used', async () => {
      const cache = createReadCache({ max: 2 })
      await cache.load('a', () => 1)
      await cache.load('b', () => 2)
      cache.get('a')
      await cache.load('c', () => 3)
      expect(cache.get('b')).toBeNull()
      expect(cache.get('a').value).toBe(1)
      expect(cache.size).toBe(2)
    })

    it('does not store an answer that arrives after clear()', async () => {
      const cache = createReadCache()
      const answer = deferred()
      const pending = cache.load('k', () => answer.promise)
      cache.clear()
      answer.resolve('before the write')
      expect(await pending).toBe('before the write')
      expect(cache.get('k')).toBeNull()
    })

    it('does not cache failures and lets the next caller retry', async () => {
      const cache = createReadCache()
      await expect(
        cache.load('k', () => Promise.reject(new Error('403'))),
      ).rejects.toThrow('403')
      expect(cache.get('k')).toBeNull()
      expect(await cache.load('k', () => 'ok')).toBe('ok')
    })
  })
})

describe('contactosRequests', () => {
  function answer(message) {
    return { ok: true, status: 200, json: async () => ({ message }) }
  }

  describe('Contactos request reuse', () => {
    let calls
    beforeEach(() => {
      contactosReads.clear()
      calls = []
      globalThis.fetch = vi.fn(async (url, init) => {
        const method = url.split('.').pop()
        calls.push(method)
        return answer({ method, args: JSON.parse(init.body || '{}') })
      })
    })
    afterEach(() => {
      vi.useRealTimers()
      delete globalThis.fetch
    })

    it('a hover prefetch and the record open share one get_record', async () => {
      const ref = { source: 'contact', name: 'Ana' }
      prefetchRecord(ref)
      const record = await readRecord(ref)
      expect(record.args).toEqual(ref)
      expect(calls).toEqual(['get_record'])
      await readRecord(ref)
      expect(calls).toEqual(['get_record'])
    })

    it('a write clears cached reads, so the next open asks the server', async () => {
      const ref = { source: 'contact', name: 'Ana' }
      await readRecord(ref)
      await contactosApi('save_record', { payload: {}, request_id: 'x' })
      await readRecord(ref)
      expect(calls).toEqual(['get_record', 'save_record', 'get_record'])
    })

    it('a record older than 15 s is fetched again; fresh always asks', async () => {
      vi.useFakeTimers()
      const ref = { source: 'customer', name: 'C1' }
      await readRecord(ref)
      vi.advanceTimersByTime(16_000)
      await readRecord(ref)
      await readRecord(ref, { fresh: true })
      expect(calls).toEqual(['get_record', 'get_record', 'get_record'])
    })

    it('pages share one bootstrap and render a cached copy at once', async () => {
      const list = useContactosBootstrap()
      await list.ensure()
      const record = useContactosBootstrap()
      expect(record.boot.value).toEqual(list.boot.value)
      await record.ensure()
      expect(calls).toEqual(['bootstrap'])
      await record.reload()
      expect(calls).toEqual(['bootstrap', 'bootstrap'])
    })

    it('a stale bootstrap revalidates in the background without blocking', async () => {
      vi.useFakeTimers()
      const first = useContactosBootstrap()
      await first.ensure()
      vi.advanceTimersByTime(61_000)
      const again = useContactosBootstrap()
      const pending = again.ensure()
      expect(again.boot.value).not.toBeNull()
      await pending
      await vi.runAllTimersAsync()
      expect(calls).toEqual(['bootstrap', 'bootstrap'])
    })
  })
})

describe('contactosTabla', () => {
  // The Contactos desktop table: what its next-action cell says and which
  // columns a narrow list keeps.
  const day = { lang: 'es', now: new Date('2026-11-06T12:00:00Z') }

  describe('followupWhen', () => {
    it('says an overdue follow-up is overdue, with its day', () => {
      expect(followupWhen({ date: '2026-11-03' }, '2026-11-06', day)).toBe(
        `Vencido, ${formatDay2('2026-11-03', day)}`,
      )
    })
    it('says «Hoy» for today and the bare day for later', () => {
      expect(followupWhen({ date: '2026-11-06' }, '2026-11-06', day)).toBe(
        'Hoy',
      )
      expect(followupWhen({ date: '2026-11-13' }, '2026-11-06', day)).toBe(
        formatDay2('2026-11-13', day),
      )
    })
    it('says «Sin fecha» for an undated follow-up', () => {
      expect(followupWhen({ date: null }, '2026-11-06', day)).toBe('Sin fecha')
    })
  })

  describe('contactColumns', () => {
    const all = ['roles', 'phone', 'company', 'next']
    it('keeps every column where the list has room, or before it is measured', () => {
      expect(contactColumns(all, 1200)).toEqual(all)
      expect(contactColumns(all, 0)).toEqual(all)
    })
    it('keeps the name, the way to reach them and the follow-up in a narrow list', () => {
      expect(contactColumns(all, 808)).toEqual(['phone', 'next'])
    })
    it('keeps a column the worker added that is not roles or company', () => {
      expect(contactColumns(['phone', 'saldo', 'company'], 700)).toEqual([
        'phone',
        'saldo',
      ])
    })
  })
})

describe('contactosTelefonos', () => {
  const state = {
    kinds: [
      { key: 'clientes', available: true, included: true, count: 1103 },
      { key: 'proveedores', available: true, included: false, count: 40 },
      { key: 'otros', available: true, included: true, count: 7 },
      { key: 'equipo', available: true, included: false, count: 5 },
      { key: 'pacientes', available: false, included: false, count: 0 },
    ],
  }

  describe('Contactos en los teléfonos', () => {
    it('offers only the kinds this shop has, with their words', () => {
      const kinds = availableKinds(state)
      expect(kinds.map((k) => k.label)).toEqual([
        'Clientes',
        'Proveedores',
        'Otros contactos',
        'Tu equipo',
      ])
    })

    it('counts what the chosen kinds send', () => {
      expect(chosenCount(state)).toBe(1110)
      expect(chosenCount(null)).toBe(0)
    })

    it('previews the name as the phone shows it', () => {
      expect(namePreview('', 'Doco')).toBe('Ana López')
      expect(namePreview('kind', 'Doco')).toBe('Ana López · Cliente')
      expect(namePreview('shop', 'Mumu')).toBe('Ana López · Mumu')
      expect(namePreview('shop', '')).toBe('Ana López')
    })

    it('says whether each phone is set up and when it last synced', () => {
      const now = new Date('2026-11-14T12:00:00')
      expect(phoneStatus({ ready: false }, now)).toBe(
        'Falta instalar el perfil en el iPhone',
      )
      expect(phoneStatus({ ready: true, last_seen: null }, now)).toBe(
        'Todavía no se conecta',
      )
      expect(
        phoneStatus({ ready: true, last_seen: '2026-11-14 11:55:00' }, now),
      ).toBe('Se actualizó hace 5 min')
    })

    it('names platforms and recognises the phone in hand', () => {
      expect(platformLabel('iphone')).toBe('iPhone')
      expect(platformLabel('nada')).toBe('Otro')
      expect(currentDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe(
        'iphone',
      )
      expect(currentDevice('Mozilla/5.0 (Linux; Android 14; SM-A155M)')).toBe(
        'android',
      )
      expect(currentDevice('Mozilla/5.0 (X11; Linux x86_64)')).toBe('')
    })
  })
})

describe('contactosEditors', () => {
  const CONTACT_META = {
    doctype: 'Contact',
    can_write: true,
    fields: [
      { fieldname: 'first_name', label: 'Nombre', fieldtype: 'Data' },
      { fieldname: 'last_name', label: 'Apellido', fieldtype: 'Data' },
      { fieldname: 'phone_nos', label: 'Teléfonos', fieldtype: 'Table' },
      { fieldname: 'email_ids', label: 'Correos', fieldtype: 'Table' },
    ],
  }

  const PHONES = [
    { phone: '5511111111', is_primary_mobile_no: 1, is_primary_phone: 1 },
    { phone: '5522222222', is_primary_mobile_no: 0, is_primary_phone: 0 },
  ]

  const EMAILS = [
    { email_id: 'ana@example.com', is_primary: 1 },
    { email_id: 'ana.casa@example.com', is_primary: 0 },
  ]

  function contact(version, overrides = {}) {
    return {
      doctype: 'Contact',
      name: 'CONT-1',
      source: 'contact',
      modified: version,
      fields: {
        first_name: 'Ana',
        last_name: 'López',
        phone_nos: PHONES,
        email_ids: EMAILS,
        ...overrides,
      },
    }
  }

  // A refused save as doco sends it: native exception type plus a top-level
  // GuardDTO (reports/contactos-crm-followups.md).
  class Refusal {
    constructor(code = 'conflict') {
      this.body = {
        exc_type: 'TimestampMismatchError',
        _server_messages: JSON.stringify([
          JSON.stringify({ message: 'Alguien cambió estos datos.' }),
        ]),
        guard: {
          code,
          message: 'Alguien cambió estos datos.',
          actions: [
            {
              label: 'Comparar cambios',
              kind: 'call',
              target: 'doco.contactos.api.get_record',
            },
          ],
          retry_context: {},
        },
      }
    }
  }

  function conflictError(code) {
    return new Refusal(code)
  }

  // contactosApi talks to Frappe with fetch so a refusal keeps its guard.
  function api(handlers) {
    state.call.mockImplementation(async (method, args) => {
      const name = method.replace('doco.contactos.api.', '')
      const handler = handlers[name]
      if (!handler) throw new Error(`unexpected ${name}`)
      return handler(args)
    })
    globalThis.fetch = vi.fn(async (url, options) => {
      const method = url.replace('/api/method/', '')
      try {
        const message = await state.call(method, JSON.parse(options.body))
        return { ok: true, status: 200, json: async () => ({ message }) }
      } catch (error) {
        if (!(error instanceof Refusal)) throw error
        return { ok: false, status: 417, json: async () => error.body }
      }
    })
  }

  const calls = (name) =>
    state.call.mock.calls.filter(([m]) => m === `doco.contactos.api.${name}`)

  let app, root

  async function settle() {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount(component, props) {
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({
      render: () => h(component, { modelValue: true, ...props }),
    })
    // main.js registers these globally for the whole SPA.
    app.component('Button', Button)
    app.component('Dialog', Dialog)
    app.component('FormControl', FormControl)
    app.mount(root)
    await settle()
  }

  function unmount() {
    app?.unmount()
    root?.remove()
    app = root = null
  }

  function button(text) {
    return [...root.querySelectorAll('button')].find((el) =>
      el.textContent.includes(text),
    )
  }

  async function type(selector, value) {
    const input = root.querySelector(selector)
    input.value = value
    input.dispatchEvent(new Event('input'))
    await settle()
  }

  async function click(text) {
    button(text).click()
    await settle()
  }

  beforeEach(() => {
    state.call.mockReset()
    sessionStorage.clear()
  })

  afterEach(unmount)

  describe('IdentityEditor on an existing record', () => {
    it('a name-only edit from Inbox keeps both secondary channels', async () => {
      api({
        get_editor_meta: () => CONTACT_META,
        get_record: () => contact('v1'),
        save_record: () => ({ ok: true }),
      })
      // Inbox context carries only the primary channels; it must not seed an edit.
      await mount(IdentityEditor, {
        source: { doctype: 'Contact', name: 'CONT-1' },
        defaults: {
          source: 'contact',
          fields: { first_name: 'Ana' },
          phones: [{ phone: '5511111111', is_primary_phone: 1 }],
          emails: [{ email_id: 'ana@example.com', is_primary: 1 }],
        },
      })
      expect(root.querySelectorAll('[data-label^="Teléfono "]')).toHaveLength(2)
      expect(root.querySelectorAll('[data-label^="Correo "]')).toHaveLength(2)
      await type('[data-field="first_name"]', 'Ana María')
      await click('Guardar cambios')
      const [[, { payload }]] = calls('save_record')
      expect(payload.fields).toEqual({ first_name: 'Ana María' })
      expect(payload.modified).toBe('v1')
      expect(payload.baseline).toEqual({ first_name: 'Ana' })
      expect(payload.channel_mode).toBeUndefined()
    })

    it('a restored draft over a newer version asks before saving', async () => {
      let version = 'v1'
      api({
        get_editor_meta: () => CONTACT_META,
        get_record: () =>
          version === 'v1'
            ? contact('v1')
            : contact('v2', { last_name: 'Pérez' }),
        save_record: () => ({ ok: true }),
      })
      const source = { doctype: 'Contact', name: 'CONT-1' }
      await mount(IdentityEditor, { source })
      await type('[data-field="first_name"]', 'Ana María')
      unmount() // closed or reloaded before any save
      version = 'v2' // another worker changed the last name meanwhile
      await mount(IdentityEditor, { source })
      expect(root.textContent).toContain('Comparar con la versión actual')
      expect(root.textContent).toContain('Pérez')
      expect(button('Guardar cambios').disabled).toBe(true)
      await click('Reaplicar mis cambios')
      await click('Guardar cambios')
      const [[, { payload }]] = calls('save_record')
      expect(payload.modified).toBe('v2')
      expect(payload.fields).toEqual({ first_name: 'Ana María' })
    })

    it('a save refused for a stale version shows the comparison and keeps the draft', async () => {
      let refused = false
      api({
        get_editor_meta: () => CONTACT_META,
        get_record: () =>
          refused ? contact('v2', { first_name: 'Anita' }) : contact('v1'),
        save_record: () => {
          refused = true
          throw conflictError()
        },
      })
      await mount(IdentityEditor, {
        source: { doctype: 'Contact', name: 'CONT-1' },
      })
      await type('[data-field="first_name"]', 'Ana María')
      await click('Guardar cambios')
      expect(root.textContent).toContain(
        'Tú y otra persona cambiaron los mismos datos',
      )
      expect(root.querySelector('[data-field="first_name"]').value).toBe(
        'Ana María',
      )
      await click('Usar la versión actual')
      expect(root.querySelector('[data-field="first_name"]').value).toBe(
        'Anita',
      )
    })
  })

  describe('FollowupEditor conflicts', () => {
    const task = {
      name: 'TODO-1',
      modified: 't1',
      status: 'Open',
      date: '2026-10-05',
      description: 'Llamar',
    }
    it('compares, then reapplies my date on the latest task version', async () => {
      let attempt = 0
      api({
        update_followup: () => {
          if (attempt++ === 0) throw conflictError()
          return { ok: true }
        },
        get_followup: ({ name }) => ({
          ...task,
          name,
          modified: 't2',
          date: '2026-10-07',
        }),
      })
      await mount(FollowupEditor, {
        source: { doctype: 'Contact', name: 'CONT-1' },
        followup: task,
      })
      // The pendiente's words once and the one date: nothing greyed out.
      expect(root.textContent).toContain('Llamar')
      expect(
        [...root.querySelectorAll('[data-label]')].map((el) =>
          el.getAttribute('data-label'),
        ),
      ).toEqual(['Fecha'])
      await type('[data-label="Fecha"]', '2026-10-09')
      await click('Reprogramar')
      expect(root.textContent).toContain('Versión actual')
      await click('Reaplicar mis cambios')
      await click('Reprogramar')
      const payload = calls('update_followup')[1][1].payload
      expect(payload).toMatchObject({ modified: 't2', date: '2026-10-09' })
    })
  })

  describe('TagEditor', () => {
    it('«Guardar etiquetas» hands the typed tags and where they started to the page, and closes', async () => {
      api({})
      const saved = [],
        open = []
      await mount(TagEditor, {
        source: { doctype: 'Contact', name: 'CONT-1', modified: 'v1' },
        tags: ['VIP'],
        onSave: (event) => saved.push(event),
        'onUpdate:modelValue': (value) => open.push(value),
      })
      await type(
        '[data-label="Etiquetas separadas por coma"]',
        'VIP, Frecuente, VIP',
      )
      await click('Guardar etiquetas')
      expect(saved).toEqual([
        {
          tags: ['VIP', 'Frecuente'],
          base: { modified: 'v1', tags: ['VIP'] },
        },
      ])
      expect(open).toEqual([false])
      // Doco is the page's to call: the dialog sends nothing itself.
      expect(state.call).not.toHaveBeenCalled()
      expect(window.__MUELLE_HAS_DRAFT__).toBe(false)
    })

    it('a refused save opens with what was typed, compares and can continue from the latest record', async () => {
      api({
        get_record: () => ({ ...contact('v2'), tags: ['VIP', 'Mayoreo'] }),
      })
      await mount(TagEditor, {
        source: { doctype: 'Contact', name: 'CONT-1', modified: 'v1' },
        tags: ['VIP'],
        refused: {
          error: callError(
            'doco.contactos.api.save_tags',
            417,
            conflictError().body,
          ),
          tags: ['VIP', 'Frecuente'],
          base: { modified: 'v1', tags: ['VIP'] },
        },
      })
      expect(
        root.querySelector('[data-label="Etiquetas separadas por coma"]').value,
      ).toBe('VIP, Frecuente')
      await vi.waitFor(() => expect(root.textContent).toContain('Mayoreo'))
      await click('Usar la versión actual')
      expect(
        root.querySelector('[data-label="Etiquetas separadas por coma"]').value,
      ).toBe('VIP, Mayoreo')
    })
  })

  describe('AddressEditor conflicts', () => {
    const ADDRESS_META = {
      doctype: 'Address',
      fields: [{ fieldname: 'city', label: 'Ciudad', fieldtype: 'Data' }],
    }
    it('a new address with a changed parent adopts the parent version without crashing', async () => {
      let attempt = 0
      api({
        get_editor_meta: () => ADDRESS_META,
        get_record: () => contact('v2'),
        save_address: () => {
          if (attempt++ === 0) throw conflictError()
          return { ok: true }
        },
      })
      await mount(AddressEditor, {
        source: { doctype: 'Contact', name: 'CONT-1', modified: 'v1' },
      })
      await type('[data-field="city"]', 'Mazatlán')
      await click('Guardar dirección')
      await click('Guardar dirección')
      const payloads = calls('save_address').map(([, args]) => args.payload)
      expect(payloads[0].source_modified).toBe('v1')
      expect(payloads[1]).toMatchObject({
        source_modified: 'v2',
        fields: { city: 'Mazatlán' },
      })
    })

    it('an existing address shows field differences against the latest one', async () => {
      api({
        get_editor_meta: () => ADDRESS_META,
        get_record: ({ source }) =>
          source === 'address'
            ? {
                doctype: 'Address',
                name: 'ADDR-1',
                modified: 'a2',
                fields: { city: 'Culiacán' },
              }
            : contact('v1'),
        save_address: () => {
          throw conflictError()
        },
      })
      await mount(AddressEditor, {
        source: { doctype: 'Contact', name: 'CONT-1', modified: 'v1' },
        address: {
          name: 'ADDR-1',
          modified: 'a1',
          fields: { city: 'Mazatlán' },
        },
      })
      await type('[data-field="city"]', 'Escuinapa')
      await click('Guardar dirección')
      expect(root.textContent).toContain('Culiacán')
      expect(root.textContent).toContain('Escuinapa')
    })
  })

  describe('IdentityEditor channel replacement', () => {
    it('removing a phone sends the whole table against its whole original', async () => {
      api({
        get_editor_meta: () => CONTACT_META,
        get_record: () => contact('v1'),
        save_record: () => ({ ok: true }),
      })
      await mount(IdentityEditor, {
        source: { doctype: 'Contact', name: 'CONT-1' },
      })
      root.querySelector('[aria-label="Quitar teléfono 2"]').click()
      await settle()
      await click('Guardar cambios')
      const [[, { payload }]] = calls('save_record')
      expect(payload.channel_mode).toBe('replace')
      expect(payload.fields.phone_nos).toEqual([PHONES[0]])
      expect(payload.baseline.phone_nos).toEqual(PHONES)
      expect(payload.fields).not.toHaveProperty('email_ids')
    })

    it('a baseline_required refusal opens the comparison instead of retrying', async () => {
      let refused = false
      api({
        get_editor_meta: () => CONTACT_META,
        get_record: () =>
          refused ? contact('v2', { last_name: 'Ruiz' }) : contact('v1'),
        save_record: () => {
          refused = true
          throw conflictError('baseline_required')
        },
      })
      await mount(IdentityEditor, {
        source: { doctype: 'Contact', name: 'CONT-1' },
      })
      await type('[data-field="first_name"]', 'Ana María')
      await click('Guardar cambios')
      expect(calls('save_record')).toHaveLength(1)
      expect(root.textContent).toContain('Ruiz')
      expect(button('Guardar cambios').disabled).toBe(true)
    })
  })

  describe('editor retries and draft scope', () => {
    it('Reintentar after a failed first save keeps the edits and replays one request', async () => {
      let attempts = 0
      api({
        get_editor_meta: () => CONTACT_META,
        get_record: () => contact('v1'),
        save_record: () => {
          if (attempts++ === 0) throw new Error('Network down')
          return { ok: true }
        },
      })
      await mount(IdentityEditor, {
        source: { doctype: 'Contact', name: 'CONT-1' },
      })
      await type('[data-field="first_name"]', 'Ana María')
      root.querySelector('[aria-label="Quitar correo 2"]').click()
      await settle()
      await click('Guardar cambios')
      expect(root.querySelector('[data-field="first_name"]').value).toBe(
        'Ana María',
      )
      await click('Reintentar')
      expect(root.querySelector('[data-field="first_name"]').value).toBe(
        'Ana María',
      )
      const sent = calls('save_record').map(([, args]) => args)
      expect(sent).toHaveLength(2)
      expect(sent[1].request_id).toBe(sent[0].request_id)
      expect(sent[1].payload.fields.email_ids).toEqual([EMAILS[0]])
    })

    it('an unsaved new date on a Customer stays apart from a Supplier with the same name', async () => {
      const task = {
        name: 'TODO-9',
        modified: 't1',
        status: 'Open',
        date: '2026-10-05',
        description: 'Cobrar saldo',
      }
      api({})
      await mount(FollowupEditor, {
        source: { doctype: 'Customer', name: 'ACME' },
        followup: task,
      })
      await type('[data-label="Fecha"]', '2026-10-20')
      unmount()
      await mount(FollowupEditor, {
        source: { doctype: 'Supplier', name: 'ACME' },
        followup: task,
      })
      expect(root.querySelector('[data-label="Fecha"]').value).toBe(
        '2026-10-05',
      )
    })
  })

  describe('IdentityEditor opened from another screen (Registrar cliente)', () => {
    it('creates the person with the conversation name, number and the customer role', async () => {
      const CUSTOMER_META = {
        doctype: 'Customer',
        can_create: true,
        fields: [
          { fieldname: 'customer_name', label: 'Cliente', fieldtype: 'Data' },
          { fieldname: 'customer_type', label: 'Tipo', fieldtype: 'Select' },
        ],
      }
      api({
        get_editor_meta: ({ source }) =>
          source === 'customer'
            ? CUSTOMER_META
            : { ...CONTACT_META, can_create: true },
        candidates: () => ({ rows: [] }),
        create_identity: () => [{ doctype: 'Contact', name: 'CONT-9' }],
      })
      await mount(IdentityEditor, {
        defaults: identityPrefill({
          create: '1',
          first_name: 'María',
          last_name: 'López',
          phone: '5216691000103',
          party: 'customer',
        }),
      })
      expect(root.querySelector('[data-field="first_name"]').value).toBe(
        'María',
      )
      expect(root.querySelector('[data-field="customer_name"]').value).toBe(
        'María López',
      )
      await click('Revisar y crear')
      const [[, { payload }]] = calls('create_identity')
      expect(payload.source).toBe('contact')
      expect(payload.fields).toMatchObject({
        first_name: 'María',
        last_name: 'López',
        phone_nos: [
          {
            phone: '5216691000103',
            is_primary_mobile_no: 1,
            is_primary_phone: 1,
          },
        ],
      })
      expect(payload.party).toEqual({
        source: 'customer',
        fields: { customer_name: 'María López', customer_type: 'Individual' },
      })
    })
  })

  describe('IdentityEditor principal phone and email', () => {
    const chips = () => [...root.querySelectorAll('[role="radio"]')]
    it('makes another phone the principal with one tap and sends it', async () => {
      api({
        get_editor_meta: () => CONTACT_META,
        get_record: () => contact('v1'),
        save_record: () => ({ ok: true }),
      })
      await mount(IdentityEditor, {
        source: { doctype: 'Contact', name: 'CONT-1' },
      })
      const phones = chips().slice(0, 2)
      expect(phones.map((el) => el.textContent.trim())).toEqual([
        'Principal',
        'Hacer principal',
      ])
      expect(root.textContent).toContain(
        'El principal es el que ven los tratos, las llamadas y WhatsApp.',
      )
      phones[1].click()
      await settle()
      expect(chips()[1].getAttribute('aria-checked')).toBe('true')
      expect(chips()[0].textContent.trim()).toBe('Hacer principal')
      await click('Guardar cambios')
      const [[, { payload }]] = calls('save_record')
      expect(payload.fields.phone_nos).toEqual([
        { phone: '5511111111', is_primary_mobile_no: 0, is_primary_phone: 0 },
        { phone: '5522222222', is_primary_mobile_no: 1, is_primary_phone: 1 },
      ])
      expect(payload.channel_mode).toBe('replace')
    })

    it('removing the principal hands it to the first number left', async () => {
      api({
        get_editor_meta: () => CONTACT_META,
        get_record: () => contact('v1'),
        save_record: () => ({ ok: true }),
      })
      await mount(IdentityEditor, {
        source: { doctype: 'Contact', name: 'CONT-1' },
      })
      root.querySelector('[aria-label="Quitar teléfono 1"]').click()
      await settle()
      await click('Guardar cambios')
      const [[, { payload }]] = calls('save_record')
      expect(payload.fields.phone_nos).toEqual([
        { phone: '5522222222', is_primary_mobile_no: 1, is_primary_phone: 1 },
      ])
    })

    it('the first phone added to a contact without one is the principal', async () => {
      api({
        get_editor_meta: () => CONTACT_META,
        get_record: () => contact('v1', { phone_nos: [] }),
        save_record: () => ({ ok: true }),
      })
      await mount(IdentityEditor, {
        source: { doctype: 'Contact', name: 'CONT-1' },
      })
      await click('Añadir teléfono')
      expect(chips()[0].getAttribute('aria-checked')).toBe('true')
      await click('Añadir teléfono')
      expect(chips()[1].getAttribute('aria-checked')).toBe('false')
    })
  })

  describe('IdentityEditor on a customer (Editar datos del cliente)', () => {
    const CUSTOMER_META = {
      doctype: 'Customer',
      can_write: true,
      fields: [
        { fieldname: 'customer_name', label: 'Nombre', fieldtype: 'Data' },
        {
          fieldname: 'customer_primary_contact',
          label: 'Contacto principal',
          fieldtype: 'Link',
          options: 'Contact',
        },
        {
          fieldname: 'mobile_no',
          label: 'Móvil',
          fieldtype: 'Read Only',
          read_only: true,
          derived_from: 'customer_primary_contact',
        },
      ],
    }
    let customerPhone
    function customer() {
      return {
        doctype: 'Customer',
        name: 'Carlos Morales',
        source: 'customer',
        modified: 'c1',
        fields: {
          customer_name: 'Carlos Morales',
          customer_primary_contact: 'CONT-1',
          mobile_no: customerPhone,
        },
      }
    }
    beforeEach(() => {
      customerPhone = '5511111111'
      api({
        get_editor_meta: ({ source }) =>
          source === 'customer' ? CUSTOMER_META : CONTACT_META,
        get_record: ({ source }) =>
          source === 'customer' ? customer() : contact('v1'),
        save_record: ({ payload }) => {
          if (payload.source === 'contact') customerPhone = '5522222222'
          return { ok: true }
        },
      })
    })

    it('shows the phone as the contact’s, not as a field that saves and comes back', async () => {
      const saved = vi.fn()
      await mount(IdentityEditor, {
        source: { doctype: 'Customer', name: 'Carlos Morales' },
        onSaved: saved,
      })
      expect(root.querySelector('[data-field="mobile_no"]')).toBeNull()
      expect(root.textContent).toContain('Móvil')
      expect(root.textContent).toContain('5511111111')
      expect(root.textContent).toContain(
        'Vienen de su contacto principal: cámbialos ahí.',
      )
      await click('Editar en el contacto')
      // The contact opens over the customer with its own phones and principal chips.
      expect(root.querySelectorAll('[data-label^="Teléfono "]')).toHaveLength(2)
      root.querySelectorAll('[role="radio"]')[1].click()
      await settle()
      const saves = [...root.querySelectorAll('button')].filter((el) =>
        el.textContent.includes('Guardar cambios'),
      )
      saves.at(-1).click()
      await settle()
      const [[, { payload }]] = calls('save_record')
      expect(payload.source).toBe('contact')
      expect(payload.name).toBe('CONT-1')
      expect(saved).toHaveBeenCalled()
      // Back on the customer, the phone is the contact's new principal.
      expect(root.querySelectorAll('[data-label^="Teléfono "]')).toHaveLength(0)
      expect(root.textContent).toContain('5522222222')
      // A customer save never carries the copied phone.
      await type('[data-field="customer_name"]', 'Carlos Morales R.')
      await click('Guardar cambios')
      const customerSave = calls('save_record').at(-1)[1].payload
      expect(customerSave.fields).toEqual({
        customer_name: 'Carlos Morales R.',
      })
    })
  })
})

describe('contactosPendientes', () => {
  const TODAY = '2026-12-19'
  const open = (name, description, date, modified = 't1') => ({
    name,
    description,
    date,
    modified,
    status: 'Open',
    reference_type: 'Contact',
    reference_name: 'CONT-1',
    reference_label: 'Ana López',
  })
  let tasks, writes, app, root, router

  // contactosApi talks to Frappe with fetch; every other read answers nothing.
  function server(handlers) {
    state.call.mockImplementation(async (method, args) => {
      if (!method.startsWith('doco.contactos.api.')) return null
      const name = method.replace('doco.contactos.api.', '')
      if (!handlers[name]) throw new Error(`unexpected ${name}`)
      return handlers[name](args)
    })
    globalThis.fetch = vi.fn(async (url, options) => {
      try {
        const message = await state.call(
          url.replace('/api/method/', ''),
          JSON.parse(options.body),
        )
        return { ok: true, status: 200, json: async () => ({ message }) }
      } catch (error) {
        if (!error.refusal) throw error
        return {
          ok: false,
          status: error.status || 417,
          json: async () => error.refusal,
        }
      }
    })
  }
  const refusal = (message, status = 417) =>
    Object.assign(new Error(message), {
      status,
      refusal: {
        exc_type: status >= 500 ? 'Exception' : 'ValidationError',
        _server_messages: JSON.stringify([JSON.stringify({ message })]),
      },
    })
  const calls = (name) =>
    state.call.mock.calls
      .filter(([m]) => m === `doco.contactos.api.${name}`)
      .map(([, args]) => args)

  function standardServer(update) {
    server({
      bootstrap: () => ({
        capabilities: { followups: { create: true } },
        today: TODAY,
        configuration: {},
      }),
      get_record: () => ({
        doctype: 'Contact',
        name: 'CONT-1',
        source: 'contact',
        title: 'Ana López',
        kind: 'person',
        capabilities: { write: true },
        fields: {},
        editor_meta: { fields: [] },
        refs: [],
        relations: [],
        addresses: [],
        notes: { rows: [] },
        followups: { rows: tasks.filter((t) => t.status === 'Open') },
      }),
      list_followups: ({ status }) => ({
        rows: tasks.filter((t) => t.status === status),
        has_more: false,
      }),
      update_followup: (args) => {
        writes.push(args)
        return update(args)
      },
    })
  }
  // The server's side of an accepted write: the task as it is now.
  function accept({ payload }) {
    const task = tasks.find((t) => t.name === payload.name)
    Object.assign(task, { status: payload.status, modified: 't2' })
    return { rows: [{ ...task }] }
  }
  function deferred() {
    let resolve, reject
    const promise = new Promise((ok, no) => {
      resolve = ok
      reject = no
    })
    return { promise, resolve, reject }
  }

  async function settle() {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }
  async function mount(path) {
    const Contacto = (await import('@/pages/Contacto.vue')).default
    const Contactos = (await import('@/pages/Contactos.vue')).default
    router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/contactos', name: 'Contactos', component: Contactos },
        {
          path: '/contactos/:source/:name',
          name: 'Contacto',
          component: Contacto,
        },
        { path: '/inbox', name: 'Inbox', component: { render: () => null } },
      ],
    })
    await router.push(path)
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ render: () => h(RouterView) })
    app.config.globalProperties.__ = globalThis.__
    // main.js registers these globally for the whole SPA.
    for (const [name, component] of Object.entries({
      Button,
      Dialog,
      FormControl,
    }))
      app.component(name, component)
    app.use(router)
    app.mount(root)
    await router.isReady()
    await settle()
  }
  const button = (text, within = root) =>
    [...within.querySelectorAll('button')].find(
      (el) => el.textContent.trim() === text,
    )
  const section = () =>
    root.querySelector('.c-followup-section') || document.createElement('div')
  const openTitles = () =>
    [...section().querySelectorAll('article.c-followup h3')]
      .filter((el) => !el.closest('.text-ink-gray-6'))
      .map((el) => el.textContent.trim())

  // The pendientes' overlay outlives a page, per site and user: each case is
  // its own site, so no tap carries over into the next case.
  let site = 0
  beforeEach(() => {
    window.site_name = `pendientes-${++site}`
    tasks = [
      open('TODO-1', 'Llamar para confirmar', '2026-12-18'),
      open('TODO-2', 'Enviar cotización', '2026-12-19'),
      { ...open('TODO-3', 'Confirmar envío', '2026-12-16'), status: 'Closed' },
    ]
    writes = []
    state.call.mockReset()
    Object.values(state.toast).forEach((fn) => fn.mockReset())
    state.toast.success.mockReturnValue('toast-1')
    sessionStorage.clear()
    contactosReads.clear()
    window.__MUELLE_HAS_DRAFT__ = false
  })
  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = root = null
    delete globalThis.fetch
    delete window.site_name
  })
  const hero = () => root.querySelector('.c-followup-cta')?.textContent || ''

  describe('Contacto', () => {
    it('speaks of pendientes and offers «Nuevo pendiente» when none is open', async () => {
      tasks = []
      standardServer(accept)
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() =>
        expect(root.querySelector('.c-followup-cta')?.textContent).toContain(
          'Nuevo pendiente',
        ),
      )
      expect(section().querySelector('h2').textContent).toBe('Pendientes')
      expect(section().textContent).toContain('No tienes pendientes aquí.')
      expect(root.textContent).not.toContain('seguimiento')
    })

    it('a second visit paints the kept record with its type, before the server answers', async () => {
      registerRecordLoader('Contacto', {
        id: (params) => `${params.source}/${params.name}`,
      })
      onTestFinished(() => registerRecordLoader('Contacto', null))
      standardServer(accept)
      const answered = state.call.getMockImplementation()
      const read = deferred()
      let visits = 0
      state.call.mockImplementation(async (method, args) => {
        if (method !== 'doco.contactos.api.get_record')
          return answered(method, args)
        if (++visits > 1) await read.promise
        const answer = await answered(method, args)
        // doco names the type in the refs, not on the record.
        const { doctype, ...rest } = answer
        return { ...rest, refs: [{ doctype, name: 'CONT-1', title: 'Ana' }] }
      })
      const asked = () =>
        root.querySelector('[data-encargados]')?.dataset.encargados
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(asked()).toBe('Contact:CONT-1'))
      await router.push('/contactos')
      await settle()
      contactosReads.clear() // a while later
      await router.push('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(asked()).toBeTruthy())
      await vi.waitFor(() => expect(visits).toBe(2))
      expect(asked()).toBe('Contact:CONT-1')
      read.resolve()
    })

    it('«Hecho» moves the pendiente into Completados on the tap and says so where the finger is', async () => {
      const write = deferred()
      standardServer((args) => write.promise.then(() => accept(args)))
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() =>
        expect(openTitles()).toEqual([
          'Llamar para confirmar',
          'Enviar cotización',
        ]),
      )
      expect(root.querySelector('.c-followup-cta').textContent).toContain(
        'Pendiente vencido',
      )
      button('Hecho', section().querySelector('article')).click()
      await settle()
      // The write has not answered yet: the screen already has.
      expect(openTitles()).toEqual(['Enviar cotización'])
      expect(section().textContent).toContain('Completados (2)')
      expect(root.querySelector('.c-followup-cta').textContent).toContain(
        'Pendiente hoy',
      )
      expect(state.toast.success).toHaveBeenCalledWith(
        'Pendiente hecho',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Deshacer' }),
        }),
      )
      expect(root.textContent).not.toContain('Seguimiento completado')
      const reads = calls('list_followups').length
      write.resolve()
      await settle()
      // One quiet read of both lists after the run, and the row stays done.
      await vi.waitFor(() =>
        expect(calls('list_followups').length).toBe(reads + 3),
      )
      await settle()
      expect(openTitles()).toEqual(['Enviar cotización'])
      expect(writes[0].payload).toEqual({
        name: 'TODO-1',
        modified: 't1',
        status: 'Closed',
      })
    })

    it('«Deshacer» reopens it with the version the «Hecho» left', async () => {
      standardServer(accept)
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(openTitles()).toHaveLength(2))
      button('Hecho', section().querySelector('article')).click()
      await settle()
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      const [, options] = state.toast.success.mock.calls[0]
      options.action.onClick()
      await settle()
      expect(openTitles()).toEqual([
        'Llamar para confirmar',
        'Enviar cotización',
      ])
      await vi.waitFor(() => expect(writes).toHaveLength(2))
      expect(writes[1].payload).toEqual({
        name: 'TODO-1',
        modified: 't2',
        status: 'Open',
      })
    })

    it('a refused «Hecho» brings the row back with the reason, which the read after it leaves in place, and «Reintentar» sends the same write', async () => {
      let refuse = true
      standardServer((args) => {
        if (refuse) {
          refuse = false
          throw refusal('El servidor no respondió.', 503)
        }
        return accept(args)
      })
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(openTitles()).toHaveLength(2))
      await settle()
      const reads = calls('list_followups').length
      button('Hecho', section().querySelector('article')).click()
      await vi.waitFor(() =>
        expect(section().textContent).toContain('El servidor no respondió.'),
      )
      expect(section().textContent).toContain(
        '«Llamar para confirmar» sigue pendiente',
      )
      expect(openTitles()).toEqual([
        'Llamar para confirmar',
        'Enviar cotización',
      ])
      expect(section().textContent).toContain('Completados (1)')
      expect(state.toast.dismiss).toHaveBeenCalledWith('toast-1')
      // The quiet read after the run answers: the reason and «Reintentar» stay.
      await vi.waitFor(
        () => expect(calls('list_followups').length).toBe(reads + 3),
        { timeout: 2000 },
      )
      await settle()
      expect(section().textContent).toContain('El servidor no respondió.')
      button('Reintentar', section()).click()
      await vi.waitFor(() => expect(writes).toHaveLength(2))
      expect(writes[1].request_id).toBe(writes[0].request_id)
      await vi.waitFor(() =>
        expect(openTitles()).toEqual(['Enviar cotización']),
      )
      expect(section().textContent).not.toContain('El servidor no respondió.')
    })

    it('a refusal that trying again cannot fix gives the reason alone', async () => {
      standardServer(() => {
        throw refusal('Solo quien lo asignó puede cerrarlo.')
      })
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(openTitles()).toHaveLength(2))
      button('Hecho', section().querySelector('article')).click()
      await vi.waitFor(() =>
        expect(section().textContent).toContain(
          'Solo quien lo asignó puede cerrarlo.',
        ),
      )
      expect(button('Reintentar', section())).toBeUndefined()
      expect(section().textContent).not.toContain('borrador')
      expect(openTitles()).toHaveLength(2)
    })

    it('«Hecho y siguiente» closes it, opens the pendiente sheet on this record, and says «Pendiente hecho» once the sheet closes', async () => {
      standardServer(accept)
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(openTitles()).toHaveLength(2))
      button('Hecho y siguiente', section().querySelector('article')).click()
      const sheet = () => root.querySelector('[data-testid="pendiente-sheet"]')
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      expect(sheet().getAttribute('data-reference')).toBe('CONT-1')
      expect(openTitles()).toEqual(['Enviar cotización'])
      // Not the old editor rescheduling another one.
      expect(root.textContent).not.toContain('Qué necesitas hacer')
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      await settle()
      // Nothing lands on the sheet the worker fills next.
      expect(state.toast.success).not.toHaveBeenCalled()
      button('Cerrar hoja', sheet()).click()
      await settle()
      expect(state.toast.success).toHaveBeenCalledTimes(1)
      expect(state.toast.success).toHaveBeenCalledWith(
        'Pendiente hecho',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Deshacer' }),
        }),
      )
    })

    it('leaving the record with the next sheet still up still says «Pendiente hecho»', async () => {
      standardServer(accept)
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(openTitles()).toHaveLength(2))
      button('Hecho y siguiente', section().querySelector('article')).click()
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-testid="pendiente-sheet"]'),
        ).not.toBeNull(),
      )
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      await settle()
      expect(state.toast.success).not.toHaveBeenCalled()
      app.unmount()
      app = null
      expect(state.toast.success).toHaveBeenCalledTimes(1)
      expect(state.toast.success).toHaveBeenCalledWith(
        'Pendiente hecho',
        expect.anything(),
      )
    })

    it('a tap leaves silent updates free: a request id is no draft', async () => {
      standardServer(accept)
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(openTitles()).toHaveLength(2))
      button('Hecho', section().querySelector('article')).click()
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      await settle()
      expect(window.__MUELLE_HAS_DRAFT__).toBe(false)
    })
  })

  describe('Contacto etiquetas', () => {
    let stored, saves
    function tagServer(save) {
      server({
        bootstrap: () => ({
          capabilities: {},
          today: TODAY,
          configuration: {},
        }),
        // CONT-1 is the contact under test; any other is a second one with no tags.
        get_record: ({ name = 'CONT-1' } = {}) => ({
          doctype: 'Contact',
          name,
          source: 'contact',
          title: name === 'CONT-1' ? 'Ana López' : 'Luis Pérez',
          kind: 'person',
          modified: name === 'CONT-1' ? stored.modified : 'w1',
          tags: name === 'CONT-1' ? [...stored.tags] : [],
          capabilities: { write: true },
          fields: {},
          editor_meta: { fields: [] },
          refs: [],
          relations: [],
          addresses: [],
          notes: { rows: [] },
          followups: { rows: [] },
        }),
        list_followups: () => ({ rows: [], has_more: false }),
        save_tags: (args) => {
          saves.push(args)
          return save(args)
        },
      })
    }
    // Doco's side of an accepted save: the tags and the version it left.
    function keep({ payload }) {
      stored = { tags: payload.tags, modified: `v${saves.length + 1}` }
      return {
        source: 'contact',
        doctype: 'Contact',
        name: 'CONT-1',
        tags: payload.tags,
        modified: stored.modified,
        versions: { 'Contact:CONT-1': stored.modified },
        replayed: false,
      }
    }
    const chips = () =>
      [...root.querySelectorAll('.c-tags span')].map((el) =>
        el.textContent.trim(),
      )
    const field = () =>
      root.querySelector('[data-label="Etiquetas separadas por coma"]')
    async function edit(label, value) {
      button(label).click()
      await settle()
      field().value = value
      field().dispatchEvent(new Event('input'))
      await settle()
      button('Guardar etiquetas').click()
      await settle()
    }
    beforeEach(() => {
      tasks = []
      stored = { tags: ['VIP'], modified: 'v1' }
      saves = []
    })
    afterEach(() => {
      registerRecordLoader('Contacto', null)
      resetRecordPrefetch()
      resetRecordMemory()
    })

    it('«Guardar etiquetas» shows the chips and closes at the tap; the answer patches the record with no read after it', async () => {
      const write = deferred()
      tagServer((args) => write.promise.then(() => keep(args)))
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(chips()).toEqual(['VIP']))
      const reads = calls('get_record').length
      await edit('Editar etiquetas', 'VIP, Mayoreo')
      // Doco has not answered yet: the screen already has.
      expect(field()).toBeNull()
      expect(chips()).toEqual(['VIP', 'Mayoreo'])
      expect(saves[0].payload).toEqual({
        source: 'contact',
        name: 'CONT-1',
        modified: 'v1',
        tags: ['VIP', 'Mayoreo'],
      })
      write.resolve()
      await settle()
      expect(chips()).toEqual(['VIP', 'Mayoreo'])
      expect(calls('get_record')).toHaveLength(reads)
      // The next save starts from the version this one left.
      await edit('Editar etiquetas', 'Mayoreo')
      await vi.waitFor(() => expect(saves).toHaveLength(2))
      expect(saves[1].payload).toMatchObject({
        modified: 'v2',
        tags: ['Mayoreo'],
      })
      await settle()
      expect(chips()).toEqual(['Mayoreo'])
    })

    it('a contact without tags shows its first one at the tap', async () => {
      stored = { tags: [], modified: 'v1' }
      tagServer(keep)
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(button('Añadir etiqueta')).toBeTruthy())
      await edit('Añadir etiqueta', 'VIP')
      expect(chips()).toEqual(['VIP'])
      expect(button('Editar etiquetas')).toBeTruthy()
    })

    it('a second save before the first answers goes after it, with the version the first left', async () => {
      const first = deferred()
      tagServer((args) =>
        saves.length === 1 ? first.promise.then(() => keep(args)) : keep(args),
      )
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(chips()).toEqual(['VIP']))
      await edit('Editar etiquetas', 'VIP, Mayoreo')
      button('Editar etiquetas').click()
      await settle()
      // The dialog opens on what the chips show, not on what Doco has so far.
      expect(field().value).toBe('VIP, Mayoreo')
      button('Cancelar').click()
      await settle()
      await edit('Editar etiquetas', 'VIP, Mayoreo, Frecuente')
      expect(chips()).toEqual(['VIP', 'Mayoreo', 'Frecuente'])
      expect(saves).toHaveLength(1)
      first.resolve()
      await vi.waitFor(() => expect(saves).toHaveLength(2))
      expect(saves[1].payload).toMatchObject({
        modified: 'v2',
        tags: ['VIP', 'Mayoreo', 'Frecuente'],
      })
      await settle()
      expect(chips()).toEqual(['VIP', 'Mayoreo', 'Frecuente'])
    })

    it('a refusal brings the chips back and opens the dialog with what was typed and why; «Reintentar» sends the same request', async () => {
      let refuse = true
      tagServer((args) => {
        if (refuse) {
          refuse = false
          throw refusal('El servidor no respondió.', 503)
        }
        return keep(args)
      })
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(chips()).toEqual(['VIP']))
      await edit('Editar etiquetas', 'VIP, Mayoreo')
      await vi.waitFor(() =>
        expect(root.textContent).toContain('El servidor no respondió.'),
      )
      expect(field().value).toBe('VIP, Mayoreo')
      expect(chips()).toEqual(['VIP'])
      button('Reintentar').click()
      await vi.waitFor(() => expect(saves).toHaveLength(2))
      expect(saves[1].request_id).toBe(saves[0].request_id)
      await settle()
      expect(field()).toBeNull()
      expect(chips()).toEqual(['VIP', 'Mayoreo'])
    })

    it('with another dialog up, a refusal waits in a toast with «Abrir»', async () => {
      const write = deferred()
      tagServer(() =>
        write.promise.then(() => {
          throw refusal('Este contacto está bloqueado.')
        }),
      )
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(chips()).toEqual(['VIP']))
      await edit('Editar etiquetas', 'VIP, Mayoreo')
      const other = document.createElement('div')
      other.setAttribute('role', 'dialog')
      document.body.append(other)
      write.resolve()
      await vi.waitFor(() => expect(state.toast.error).toHaveBeenCalled())
      other.remove()
      expect(chips()).toEqual(['VIP'])
      expect(field()).toBeNull()
      const [title, options] = state.toast.error.mock.calls[0]
      expect(title).toBe('Las etiquetas no se guardaron')
      expect(options.description).toContain('Este contacto está bloqueado.')
      options.action.onClick()
      await settle()
      expect(field().value).toBe('VIP, Mayoreo')
      expect(root.textContent).toContain('Este contacto está bloqueado.')
    })

    it('a refusal while the tag dialog is open again: «Abrir» shows it there, with what was sent and why', async () => {
      const write = deferred()
      tagServer(() =>
        write.promise.then(() => {
          throw refusal('Este contacto está bloqueado.')
        }),
      )
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(chips()).toEqual(['VIP']))
      await edit('Editar etiquetas', 'VIP, Mayoreo')
      button('Editar etiquetas').click()
      await settle()
      field().value = 'VIP, Mayoreo, Fre'
      field().dispatchEvent(new Event('input'))
      await settle()
      // The tag dialog itself is the one up (frappe-ui's Dialog has the role; the stub here has not).
      const up = document.createElement('div')
      up.setAttribute('role', 'dialog')
      document.body.append(up)
      write.resolve()
      await vi.waitFor(() => expect(state.toast.error).toHaveBeenCalled())
      up.remove()
      expect(chips()).toEqual(['VIP'])
      expect(root.textContent).not.toContain('Este contacto está bloqueado.')
      state.toast.error.mock.calls[0][1].action.onClick()
      await settle()
      expect(field().value).toBe('VIP, Mayoreo')
      expect(root.textContent).toContain('Este contacto está bloqueado.')
    })

    it('an answer that lands after another contact opened leaves no older read of this one for the way back', async () => {
      // The route's record read as the SPA registers it (utils/recordLoaders.js).
      registerRecordLoader('Contacto', {
        id: (p) => (p.source && p.name ? `${p.source}/${p.name}` : null),
        load: (p) =>
          contactosApi('get_record', { source: p.source, name: p.name }),
      })
      const write = deferred()
      tagServer((args) => write.promise.then(() => keep(args)))
      await mount('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(chips()).toEqual(['VIP']))
      await edit('Editar etiquetas', 'VIP, Mayoreo')
      await router.push('/contactos/contact/CONT-2')
      await vi.waitFor(() => expect(root.textContent).toContain('Luis Pérez'))
      // A finger on the way back starts CONT-1's read before Doco answers.
      warmRecord('Contacto', { source: 'contact', name: 'CONT-1' })
      await settle()
      write.resolve()
      await settle()
      await router.push('/contactos/contact/CONT-1')
      await vi.waitFor(() => expect(chips()).toEqual(['VIP', 'Mayoreo']))
    })
  })

  describe('Mis pendientes', () => {
    const listOpen = () =>
      [...root.querySelectorAll('article.c-task-row[data-key-row] h3')].map(
        (el) => el.textContent.trim(),
      )

    it('lists the open ones and folds the done and cancelled under «Completados»', async () => {
      tasks.push({
        ...open('TODO-4', 'Avisar que está listo', '2026-12-17'),
        status: 'Cancelled',
      })
      standardServer(accept)
      await mount('/contactos?segment=followups')
      await vi.waitFor(() =>
        expect(listOpen()).toEqual([
          'Llamar para confirmar',
          'Enviar cotización',
        ]),
      )
      expect(root.textContent).not.toContain('Cancelados')
      const fold = () =>
        root.querySelector('[data-testid="followups-done-toggle"]')
      await vi.waitFor(() =>
        expect(fold()?.textContent).toContain('Completados (2)'),
      )
      expect(
        root.querySelectorAll('[data-testid="followup-done-row"]'),
      ).toHaveLength(0)
      fold().click()
      await settle()
      const done = [
        ...root.querySelectorAll('[data-testid="followup-done-row"]'),
      ].map((el) => el.textContent.replace(/\s+/g, ' ').trim())
      expect(done).toHaveLength(2)
      // The fold already says «Completados»; a cancelled one says so.
      expect(done.join(' ')).not.toContain('Completado')
      expect(done.filter((row) => row.includes('Cancelado'))).toHaveLength(1)
      // A done row is quiet: the row itself opens the record, no pill per row.
      const rows = [
        ...root.querySelectorAll('[data-testid="followup-done-row"]'),
      ]
      expect(rows.every((row) => row.tagName === 'A')).toBe(true)
      expect(rows[0].getAttribute('href')).toBe('/crm/contactos/contact/CONT-1')
      expect(rows.some((row) => row.querySelector('button'))).toBe(false)
    })

    it('with every pendiente done the list only says it is up to date', async () => {
      tasks = tasks.map((t) => ({ ...t, status: 'Closed' }))
      standardServer(accept)
      await mount('/contactos?segment=followups')
      await vi.waitFor(() =>
        expect(root.querySelector('.c-empty h2')?.textContent).toContain(
          'Tus pendientes están al día',
        ),
      )
      const empty = root.querySelector('.c-empty')
      expect(empty.querySelector('p')).toBeNull()
      expect(empty.querySelector('button')).toBeNull()
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-testid="followups-done-toggle"]')
            ?.textContent,
        ).toContain('Completados (3)'),
      )
    })

    it('«Hecho y siguiente» opens the next record at once and leaves no draft behind', async () => {
      tasks[1].reference_name = 'CONT-2'
      const write = deferred()
      standardServer((args) => write.promise.then(() => accept(args)))
      await mount('/contactos?segment=followups')
      await vi.waitFor(() => expect(listOpen()).toHaveLength(2))
      const first = root.querySelector('article.c-task-row[data-key-row]')
      button('Hecho y siguiente', first).click()
      await settle()
      await vi.waitFor(() =>
        expect(router.currentRoute.value.params).toMatchObject({
          source: 'contact',
          name: 'CONT-2',
        }),
      )
      expect(state.toast.success).toHaveBeenCalledWith(
        'Pendiente hecho',
        expect.anything(),
      )
      write.resolve()
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      expect(writes[0].payload.status).toBe('Closed')
      expect(window.__MUELLE_HAS_DRAFT__).toBe(false)
    })

    it('«Hecho y siguiente» onto the same person: the record already shows it done, and reads once the write lands', async () => {
      const write = deferred()
      standardServer((args) => write.promise.then(() => accept(args)))
      await mount('/contactos?segment=followups')
      await vi.waitFor(() => expect(listOpen()).toHaveLength(2))
      const first = root.querySelector('article.c-task-row[data-key-row]')
      button('Hecho y siguiente', first).click()
      await vi.waitFor(() =>
        expect(router.currentRoute.value.params).toMatchObject({
          name: 'CONT-1',
        }),
      )
      await vi.waitFor(() =>
        expect(section().textContent).toContain('Completados (2)'),
      )
      expect(openTitles()).toEqual(['Enviar cotización'])
      expect(hero()).toContain('Pendiente hoy')
      await settle()
      const reads = calls('list_followups').length
      write.resolve()
      await vi.waitFor(
        () => expect(calls('list_followups').length).toBe(reads + 3),
        { timeout: 2000 },
      )
      await settle()
      expect(calls('list_followups').length).toBe(reads + 3)
      expect(openTitles()).toEqual(['Enviar cotización'])
    })

    it('back on the list while the write is on its way, the done one stays off it', async () => {
      tasks[1].reference_name = 'CONT-2'
      const write = deferred()
      standardServer((args) => write.promise.then(() => accept(args)))
      await mount('/contactos?segment=followups')
      await vi.waitFor(() => expect(listOpen()).toHaveLength(2))
      const first = root.querySelector('article.c-task-row[data-key-row]')
      button('Hecho y siguiente', first).click()
      await vi.waitFor(() =>
        expect(router.currentRoute.value.params).toMatchObject({
          name: 'CONT-2',
        }),
      )
      await router.push('/contactos?segment=followups')
      await settle()
      await vi.waitFor(() =>
        expect(calls('list_followups').some((a) => a.status === 'Open')).toBe(
          true,
        ),
      )
      await settle()
      expect(listOpen()).toEqual(['Enviar cotización'])
      write.resolve()
      await vi.waitFor(() => expect(tasks[0].status).toBe('Closed'))
      await settle()
      expect(listOpen()).toEqual(['Enviar cotización'])
    })

    it('a refusal after the list has gone says what stayed and why', async () => {
      tasks[1].reference_name = 'CONT-2'
      standardServer(() => {
        throw refusal('El pendiente cambió.')
      })
      await mount('/contactos?segment=followups')
      await vi.waitFor(() => expect(listOpen()).toHaveLength(2))
      const first = root.querySelector('article.c-task-row[data-key-row]')
      button('Hecho y siguiente', first).click()
      await vi.waitFor(() => expect(state.toast.error).toHaveBeenCalled())
      expect(state.toast.error).toHaveBeenCalledWith(
        '«Llamar para confirmar» sigue pendiente',
        expect.objectContaining({ description: 'El pendiente cambió.' }),
      )
    })
  })

  describe('Contactos lista', () => {
    const sampleRows = [
      {
        source: 'contact',
        name: 'CONT-1',
        title: 'María López',
        kind: 'person',
        fields: { mobile_no: '6959517355', email_id: 'maria@shop.test' },
        refs: [{ doctype: 'Customer', name: 'CUST-1' }],
      },
      {
        source: 'contact',
        name: 'CONT-2',
        title: 'Juan Pérez',
        kind: 'person',
        fields: { phone: '+14155550100', company_name: 'Taller Norte' },
        refs: [],
      },
      {
        source: 'organization',
        name: 'ORG-1',
        title: 'Refacciones Sur',
        kind: 'company',
        fields: { email_id: 'ventas@refacciones.test' },
        refs: [{ doctype: 'Supplier', name: 'SUP-1' }],
      },
    ]

    function setWidth(px) {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: px,
      })
      window.dispatchEvent(new Event('resize'))
    }

    function listServer(overrides = {}) {
      server({
        bootstrap: () => ({
          capabilities: {
            create: true,
            manager: true,
            sources: { customer: { create: true } },
            fields: { define: false },
          },
          today: TODAY,
          default_segment: 'all',
          segments: {
            rows: [
              {
                name: 'SEG-1',
                title: 'VIP Norte',
                visibility: 'Team',
                filters: { q: '', role: 'customer' },
              },
            ],
          },
          extra_fields: [
            {
              fieldname: 'pz_talla',
              label: 'Talla',
              kind: 'list',
              options: ['Chica', 'Mediana'],
            },
          ],
          configuration: { country: 'Mexico' },
          ...(overrides.bootstrap ? overrides.bootstrap() : {}),
        }),
        search: (args) =>
          overrides.search
            ? overrides.search(args)
            : { rows: sampleRows, has_more: false, next_cursor: null },
        save_segment: (args) =>
          overrides.save_segment ? overrides.save_segment(args) : { ok: true },
        get_editor_meta: (args) =>
          overrides.get_editor_meta
            ? overrides.get_editor_meta(args)
            : {
                doctype:
                  args?.source === 'organization'
                    ? 'CRM Organization'
                    : args?.source === 'customer'
                      ? 'Customer'
                      : 'Contact',
                can_create: true,
                fields: [
                  { fieldname: 'first_name', label: 'Nombre' },
                  { fieldname: 'last_name', label: 'Apellidos' },
                  { fieldname: 'organization_name', label: 'Empresa' },
                  { fieldname: 'customer_name', label: 'Cliente' },
                  { fieldname: 'phone_nos', label: 'Teléfonos' },
                ],
              },
        create_identity: (args) =>
          overrides.create_identity
            ? overrides.create_identity(args)
            : { source: 'contact', name: 'CONT-NEW' },
        candidates: (args) =>
          overrides.candidates ? overrides.candidates(args) : { rows: [] },
      })
    }

    beforeEach(() => setWidth(1280))
    afterEach(() => {
      vi.useRealTimers()
      setWidth(1280)
    })

    it('keeps Lista to views only, maps legacy ?segment=companies to Tipo filter, formats numbers in .num, drops lede/paging, and appends rows with Cargar más', async () => {
      let pageCalls = 0
      listServer({
        search: (args) => {
          pageCalls++
          if (args.cursor === 'cur-2')
            return {
              rows: [
                {
                  source: 'organization',
                  name: 'ORG-2',
                  title: 'Baterías del Norte',
                  kind: 'company',
                  fields: { mobile_no: '+526691234567' },
                },
              ],
              has_more: false,
              next_cursor: null,
            }
          return {
            rows: sampleRows.slice(0, 2),
            has_more: true,
            next_cursor: 'cur-2',
          }
        },
      })
      await mount('/contactos?segment=companies')
      await vi.waitFor(() =>
        expect(root.querySelectorAll('.c-contact-row')).toHaveLength(2),
      )

      // No desktop lede and no page-by-page paging footer.
      expect(root.textContent).not.toContain(
        'Personas, empresas y tu siguiente acción',
      )
      expect(root.querySelector('.c-pagination')).toBeNull()
      expect(root.textContent).not.toContain('registros en esta página')

      // Views only in Lista chips (no Personas/Empresas/Clientes/Proveedores).
      const listChipLabels = [
        ...root.querySelectorAll('[data-testid^="contactos-list-"]'),
      ].map((el) => el.textContent.trim())
      expect(listChipLabels).toEqual([
        'Todos',
        'Mis pendientes',
        'Direcciones',
        'Posibles duplicados',
      ])

      // Legacy ?segment=companies mapped to filters.kind = 'company'.
      expect(calls('search')[0].filters).toEqual({ kind: 'company' })
      expect(root.querySelector('[data-chip="kind"]')?.textContent.trim()).toBe(
        'Empresas',
      )
      expect(root.querySelector('[data-chip="kind"] .lucide-x')).not.toBeNull()

      // Search placeholder is short; long hint is aria-label.
      const input = root.querySelector('[data-list-search]')
      expect(input.getAttribute('placeholder')).toBe('Buscar contactos')
      expect(input.getAttribute('aria-label')).toBe(
        'Buscar nombre, teléfono, correo o RFC',
      )

      // Phone numbers grouped via displayPhone in .num tabular figures.
      const channels = [...root.querySelectorAll('.c-row-channel')]
      expect(channels[0].textContent.trim()).toBe('695 951 7355')
      expect(channels[0].classList.contains('num')).toBe(true)
      expect(channels[1].textContent.trim()).toBe('+1 415 555 0100')
      expect(channels[1].classList.contains('num')).toBe(true)

      // Desktop «Cargar más» appends page 2 cleanly.
      const more = root.querySelector('[data-testid="contactos-load-more"]')
      expect(more).not.toBeNull()
      more.click()
      await vi.waitFor(() =>
        expect(root.querySelectorAll('.c-contact-row')).toHaveLength(3),
      )
      expect(pageCalls).toBe(2)
      expect(root.textContent).toContain('+52 669 123 4567')
      expect(
        root.querySelector('[data-testid="contactos-load-more"]'),
      ).toBeNull()

      // «Nuevo» starts on Empresa when filtered to kind=company.
      button('Nuevo').click()
      await vi.waitFor(() =>
        expect(calls('get_editor_meta')[0]?.source).toBe('organization'),
      )
    })

    it('renders desktop inline filter ChipGroups, kit BottomSheet for Más filtros without Select option, unified AccionesMenu on phone/desktop, and Guardar como vista sheet', async () => {
      listServer()
      await mount('/contactos')
      await vi.waitFor(() =>
        expect(root.querySelectorAll('.c-contact-row')).toHaveLength(3),
      )

      // Unified AccionesMenu: saved views first, list actions carry no hints.
      const menu = root.querySelector('[data-testid="acciones-menu"]')
      expect(menu.getAttribute('data-phone')).toBe('false')
      const actionKeys = [
        ...menu.querySelectorAll('button[data-action-key]'),
      ].map((el) => el.getAttribute('data-action-key'))
      expect(actionKeys[0]).toBe('vista:SEG-1')
      expect(actionKeys).toContain('guardar')
      expect(
        menu
          .querySelector('[data-action-key="guardar"]')
          .getAttribute('data-action-hint'),
      ).toBe('')
      expect(
        menu.querySelector('[data-action-key="guardar"]').textContent.trim(),
      ).toBe('Guardar como vista')

      // Desktop Filtros opens inline ChipGroups; Más filtros opens kit BottomSheet without «Select option».
      root.querySelector('[data-testid="contactos-filters-toggle"]').click()
      await settle()
      expect(
        root.querySelector('[data-testid="contactos-desktop-filters"]'),
      ).not.toBeNull()
      root.querySelector('[data-contactos-more-filters]').click()
      await settle()
      const sheet = document.querySelector('[data-ui-sheet]')
      expect(sheet).not.toBeNull()
      expect(sheet.textContent).toContain('Más filtros')
      expect(sheet.textContent).toContain('Etiqueta')
      expect(sheet.textContent).not.toContain('Select option')
      button('Listo', sheet).click()
      await settle()

      // «Guardar como vista» opens kit BottomSheet with Field, Solo yo · Equipo chips, no paragraph, and Cancelar + Guardar vista in #actions.
      menu.querySelector('[data-action-key="guardar"]').click()
      await settle()
      const saveSheet = document.querySelector('[data-ui-sheet]')
      expect(saveSheet.textContent).toContain('Guardar como vista')
      expect(saveSheet.textContent).toContain('Solo yo')
      expect(saveSheet.textContent).toContain('Equipo')
      expect(saveSheet.textContent).not.toContain('El segmento conserva')
      const actions = [
        ...saveSheet.querySelectorAll('[data-ui-sheet-actions] button'),
      ].map((el) => el.textContent.trim())
      expect(actions).toEqual(['Cancelar', 'Guardar vista'])
      button('Cancelar', saveSheet).click()
      await settle()

      // Phone width uses the same AccionesMenu (phone=true), no .c-mobile-actions, and formats phone numbers in .num.
      setWidth(412)
      await settle()
      expect(root.querySelector('.c-mobile-actions')).toBeNull()
      const phoneMenu = root.querySelector('[data-testid="acciones-menu"]')
      expect(phoneMenu.getAttribute('data-phone')).toBe('true')
      expect(
        phoneMenu
          .querySelector('[data-action-key="guardar"]')
          .textContent.trim(),
      ).toBe('Guardar como vista')
      expect(
        root.querySelector('[data-testid="contactos-phone-list"] .num')
          ?.textContent,
      ).toBe('695 951 7355')
    })

    it('makes desktop empty-state Nuevo contacto subtle instead of a second filled button', async () => {
      listServer({
        search: () => ({ rows: [], has_more: false, next_cursor: null }),
      })
      await mount('/contactos')
      await vi.waitFor(() =>
        expect(root.querySelector('.c-empty')).not.toBeNull(),
      )
      const emptyBtn = button('Nuevo contacto', root.querySelector('.c-empty'))
      expect(emptyBtn.getAttribute('data-kit-button')).toBe('subtle')
    })

    it('filters loaded rows locally on each keystroke immediately while debounced server answers reconcile without stale clobbering', async () => {
      vi.useFakeTimers()
      const firstSearch = deferred()
      const secondSearch = deferred()
      listServer({
        search: (args) => {
          if (!args.q)
            return { rows: sampleRows, has_more: true, next_cursor: 'cur-2' }
          if (args.q === 'maria') return firstSearch.promise
          if (args.q === 'juan') return secondSearch.promise
          return { rows: [], has_more: false, next_cursor: null }
        },
      })
      await mount('/contactos')
      await settle()
      const rowTitles = () =>
        [...root.querySelectorAll('.c-contact-row strong')].map((el) =>
          el.textContent.trim(),
        )
      expect(rowTitles()).toEqual([
        'María López',
        'Juan Pérez',
        'Refacciones Sur',
      ])
      expect(calls('search')).toHaveLength(1)

      // Keystroke 1: immediately filters loaded rows without waiting for debounce or server.
      const input = root.querySelector('[data-list-search]')
      input.value = 'maria'
      input.dispatchEvent(new Event('input'))
      await nextTick()
      expect(rowTitles()).toEqual(['María López'])
      expect(
        root
          .querySelector('[data-testid="contactos-desktop-list"]')
          .getAttribute('data-provisional'),
      ).toBe('true')
      expect(
        root.querySelector('[data-testid="contactos-load-more"]'),
      ).toBeNull()
      expect(calls('search')).toHaveLength(1)

      // Advance debounce (120 ms): server search for 'maria' fires.
      await vi.advanceTimersByTimeAsync(130)
      expect(calls('search')).toHaveLength(2)
      expect(calls('search')[1].q).toBe('maria')

      // Keystroke 2 while 'maria' is still in flight: immediately filters locally to Juan.
      input.value = 'juan'
      input.dispatchEvent(new Event('input'))
      await nextTick()
      expect(rowTitles()).toEqual(['Juan Pérez'])
      await vi.advanceTimersByTimeAsync(130)
      expect(calls('search')).toHaveLength(3)
      expect(calls('search')[2].q).toBe('juan')

      // Older 'maria' server response arrives late: MUST NOT clobber 'juan'.
      firstSearch.resolve({
        rows: [sampleRows[0]],
        has_more: false,
        next_cursor: null,
      })
      await settle()
      expect(rowTitles()).toEqual(['Juan Pérez'])

      // Newer 'juan' server response arrives: reconciles and clears provisional state.
      secondSearch.resolve({
        rows: [
          sampleRows[1],
          {
            source: 'contact',
            name: 'CONT-9',
            title: 'Juan Carlos',
            kind: 'person',
            fields: { mobile_no: '6672223333' },
          },
        ],
        has_more: false,
        next_cursor: null,
      })
      await settle()
      expect(rowTitles()).toEqual(['Juan Pérez', 'Juan Carlos'])
      expect(
        root
          .querySelector('[data-testid="contactos-desktop-list"]')
          .getAttribute('data-provisional'),
      ).toBeNull()
    })

    it('fetches the target list only once on mount when boot sets a default segment', async () => {
      listServer({
        bootstrap: () => ({ default_segment: 'customers' }),
      })
      await mount('/contactos')
      await settle()
      const customerSearches = calls('search').filter(
        (args) => args.filters?.role === 'customer',
      )
      expect(customerSearches).toHaveLength(1)
    })

    it('tracks scroll in memory and persists to sessionStorage only on pagehide/unmount', async () => {
      listServer()
      await mount('/contactos')
      await vi.waitFor(() =>
        expect(root.querySelectorAll('.c-contact-row')).toHaveLength(3),
      )
      const spy = vi.spyOn(sessionStorage, 'setItem')
      const scroller = root.querySelector('.c-list-scroll')
      scroller.scrollTop = 240
      scroller.dispatchEvent(new Event('scroll'))
      scroller.scrollTop = 320
      scroller.dispatchEvent(new Event('scroll'))
      expect(spy).not.toHaveBeenCalled()

      window.dispatchEvent(new Event('pagehide'))
      expect(spy).toHaveBeenCalledTimes(1)
      expect(
        loadContactState(sessionStorage, contactScope(), 'list')?.scrollTop,
      ).toBe(320)
      spy.mockRestore()
    })

    it('wires ?create=1 prefill defaults into IdentityEditor and returns via goToReturn on save', async () => {
      listServer()
      await mount(
        '/contactos?create=1&first_name=Mar%C3%ADa&last_name=L%C3%B3pez&phone=5216691000103&party=customer&return_to=%2Fcrm%2Finbox%3Fdeal%3DD-1%26resolve%3D1&return_label=Conversaciones',
      )
      await vi.waitFor(() =>
        expect(root.querySelector('[data-field="first_name"]')?.value).toBe(
          'María',
        ),
      )
      expect(root.querySelector('[data-field="last_name"]')?.value).toBe(
        'López',
      )
      expect(
        root.querySelector('[data-testid="contactos-return"]')?.textContent,
      ).toContain('Volver a Conversaciones')
      button('Revisar y crear').click()
      await vi.waitFor(() =>
        expect(router.currentRoute.value.fullPath).toBe(
          '/inbox?deal=D-1&resolve=1',
        ),
      )
    })
  })

  describe('request ids and drafts', () => {
    it('a request id stays the same on a retry and never holds silent updates back', () => {
      const scope = effectScope()
      scope.run(() => {
        const { id } = useRequestIds('duplicate-review')
        const merge = { source: 'A', target: 'B' }
        const first = id(merge)
        expect(id({ ...merge })).toBe(first)
        expect(id({ source: 'A', target: 'C' })).not.toBe(first)
        const { id: draftId } = useContactosDraft('list-operations')
        draftId({ name: 'TODO-1', status: 'Closed' })
      })
      scope.stop()
      expect(window.__MUELLE_HAS_DRAFT__).toBe(false)
    })

    it('typed text is a draft until it is saved; an old receipt with nothing typed is not', async () => {
      const scope = effectScope()
      await scope.run(async () => {
        const note = useContactosDraft('note:contact:CONT-1', { text: '' })
        note.draft.value.text = 'Llamar el lunes'
        await nextTick()
        expect(window.__MUELLE_HAS_DRAFT__).toBe(true)
        note.clear()
        expect(window.__MUELLE_HAS_DRAFT__).toBe(false)
        // What an older build left after a «Hecho»: a receipt marked dirty.
        sessionStorage.setItem(
          `contactos:${contactScope()}:draft:record-actions:contact:CONT-1`,
          JSON.stringify({
            draft: {},
            receipt: { id: 'r1' },
            dirty: true,
            savedAt: Date.now(),
          }),
        )
        useContactosDraft('note:contact:CONT-2', { text: '' })
      })
      scope.stop()
      expect(window.__MUELLE_HAS_DRAFT__).toBe(false)
    })
  })
})
