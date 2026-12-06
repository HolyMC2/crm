import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
} from '../../src/composables/useContactos.js'
import {
  contactColumns,
  followupWhen,
  formatDay as formatDay2,
  identityPrefill,
} from '@/utils/contactos'
import {
  availableKinds,
  chosenCount,
  currentDevice,
  namePreview,
  phoneStatus,
  platformLabel,
} from '@/utils/contactosTelefonos'
import { createApp, h, nextTick } from 'vue'
import { Button, Dialog, FormControl } from 'frappe-ui'
import IdentityEditor from '@/components/contactos/IdentityEditor.vue'
import FollowupEditor from '@/components/contactos/FollowupEditor.vue'
import TagEditor from '@/components/contactos/TagEditor.vue'
import AddressEditor from '@/components/contactos/AddressEditor.vue'

const state = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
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

  describe('structured recovery (finding 7)', () => {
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

  describe('three-way draft comparison (finding 3)', () => {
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

  describe('follow-up refresh (finding 8)', () => {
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

  describe('es-MX select labels (finding 12)', () => {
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

  describe('follow-up access loss (R2 M7)', () => {
    it('treats unavailable sections and permission refusals as lost access', () => {
      expect(accessLost({ unavailable: true })).toBe(true)
      expect(accessLost({ exc_type: 'PermissionError' })).toBe(true)
      expect(accessLost({ status: 403 })).toBe(true)
      expect(accessLost(new Error('Network down'))).toBe(false)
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
    it('a name-only edit from Inbox keeps both secondary channels (finding 2)', async () => {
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

    it('a restored draft over a newer version asks before saving (finding 3)', async () => {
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

    it('a save refused for a stale version shows the comparison and keeps the draft (finding 7)', async () => {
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
      await type('[data-label="Fecha *"]', '2026-10-09')
      await click('Guardar seguimiento')
      expect(root.textContent).toContain('Versión actual')
      await click('Reaplicar mis cambios')
      await click('Guardar seguimiento')
      const payload = calls('update_followup')[1][1].payload
      expect(payload).toMatchObject({ modified: 't2', date: '2026-10-09' })
    })
  })

  describe('TagEditor conflicts', () => {
    it('shows both tag sets and can continue from the latest record', async () => {
      api({
        save_tags: () => {
          throw conflictError()
        },
        get_record: () => ({ ...contact('v2'), tags: ['VIP', 'Mayoreo'] }),
      })
      await mount(TagEditor, {
        source: { doctype: 'Contact', name: 'CONT-1', modified: 'v1' },
        tags: ['VIP'],
      })
      await type(
        '[data-label="Etiquetas separadas por coma"]',
        'VIP, Frecuente',
      )
      await click('Guardar etiquetas')
      expect(root.textContent).toContain('Mayoreo')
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

  describe('review round 2', () => {
    it('Reintentar after a failed first save keeps the edits and replays one request (H3)', async () => {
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

    it('unsent follow-ups of a Customer and a Supplier with the same name stay apart (M6)', async () => {
      api({ create_followup: () => ({ ok: true }) })
      await mount(FollowupEditor, {
        source: { doctype: 'Customer', name: 'ACME' },
      })
      await type(
        '[data-label="Qué necesitas hacer *"]',
        'Cobrar saldo del cliente',
      )
      unmount()
      await mount(FollowupEditor, {
        source: { doctype: 'Supplier', name: 'ACME' },
      })
      expect(
        root.querySelector('[data-label="Qué necesitas hacer *"]').value,
      ).toBe('')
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
