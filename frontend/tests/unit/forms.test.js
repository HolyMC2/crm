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
  channelLinks,
  fillBusiness,
  iframeSnippet,
  invalidDomains,
  isPublishable,
  isValidRoute,
  layoutFromFields,
  outcome,
  publicUrl,
  readiness,
  slugify,
  whatsappShareUrl,
  withUtm,
} from '@/components/Forms/formModel'
import { navItemAllowed, navItems, routeGroup } from '@/composables/navModel'
import { safeQueueReturn } from '@/utils/salesQueueContext'
import {
  flowView,
  followupProblem,
  mailView,
} from '@/components/Forms/channels/channelModel'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { formPhoneActions } from '@/components/Forms/formPhoneActions'
import {
  createApp,
  defineComponent,
  h,
  KeepAlive,
  nextTick,
  reactive,
  ref,
} from 'vue'
import {
  applyStateFieldOptions,
  findMissingMandatory,
} from '@/utils/fieldTransforms'
import { leadFields } from '../fixtures/leadMeta'
import DocoFormRenderer from '@/components/doco/forms/DocoFormRenderer.vue'
import EffectiveSettings from '@/components/Settings/EffectiveSettings.vue'
import { activeSettingsPage } from '@/composables/settings'
import DateField from '@/components/ui/DateField.vue'
import {
  addDays,
  inWords,
  joinValue,
  monthGrid,
  parseTime,
  parseTyped,
  timeOf,
  toTyped,
} from '@/components/ui/dateField'
import { bulkUpdate, bulkUpdateNotice } from '@/utils/bulkEdit'
import { useStubs } from './helpers/mockSwitch.js'

const callState = { behavior: async () => [] }

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['FormControl', 'call'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      fieldMemory: () => ({
        call: (...args) => callState.behavior(...args),
      }),
      docoFormRenderer: () => ({
        FormControl: defineComponent({
          name: 'FormControl',
          props: [
            'type',
            'label',
            'options',
            'modelValue',
            'disabled',
            'rows',
            'placeholder',
          ],
          emits: ['update:modelValue', 'blur'],
          setup(props, { emit }) {
            return () =>
              h('input', {
                'data-mock': 'formcontrol',
                'data-type': props.type || 'text',
                value: props.modelValue,
                onInput: (e) => emit('update:modelValue', e.target.value),
                onBlur: (e) => emit('blur', e),
              })
          },
        }),
        call: vi.fn(),
      }),
      effectiveSettings: () => ({ call: (...args) => api.call(...args) }),
    },
    () => base,
  )
})

vi.mock('@/components/Controls/Link.vue', () => ({
  default: defineComponent({
    name: 'Link',
    props: ['doctype', 'modelValue', 'label', 'placeholder', 'filters'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          'data-mock': 'link',
          'data-doctype': props.doctype,
          value: props.modelValue,
          onInput: (e) => emit('update:modelValue', e.target.value),
        })
    },
  }),
}))

const api = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('@/composables/settings', async () => {
  const { ref } = await import('vue')
  return { activeSettingsPage: ref('Effective configuration') }
})

// Forms pages (components/Forms/formModel.js): layout grouping, publish
// readiness, tagged share links, embed snippet and the form return path.
describe('formModel', () => {
  beforeAll(() => useStubs('formModel'))

  const field = (fieldname, extra = {}) => ({
    fieldname,
    fieldtype: 'Data',
    label: fieldname,
    ...extra,
  })

  const brk = (fieldtype, label = '') => ({
    fieldname: `${fieldtype}-${label}`,
    fieldtype,
    label,
  })

  describe('slugify / routes', () => {
    it('makes a web address from any title, accents included', () => {
      expect(slugify('  Cotización Rápida!  ')).toBe('cotizacion-rapida')
      expect(slugify('Contact us')).toBe('contact-us')
    })
    it('accepts only lowercase dash-separated addresses', () => {
      expect(isValidRoute('contact-us-2')).toBe(true)
      for (const bad of ['', 'Contact', 'a--b', '-a', 'a b', 'a/b'])
        expect(isValidRoute(bad)).toBe(false)
    })
  })

  describe('layoutFromFields', () => {
    it('groups rows into sections and columns and drops empty unlabeled ones', () => {
      const layout = layoutFromFields([
        brk('Section Break', 'You'),
        field('first_name'),
        brk('Column Break'),
        field('email'),
        brk('Section Break'),
      ])
      expect(layout).toHaveLength(1)
      expect(layout[0].label).toBe('You')
      expect(layout[0].columns.map((c) => c.map((f) => f.fieldname))).toEqual([
        ['first_name'],
        ['email'],
      ])
    })
  })

  describe('readiness', () => {
    const base = {
      title: 'Contact us',
      route: 'contact-us',
      fields: [field('first_name'), field('mobile_no')],
    }
    const byKey = (items) => Object.fromEntries(items.map((i) => [i.key, i]))

    it('is publishable with a title, address, a field and every hidden value', () => {
      const items = readiness({
        form: base,
        hiddenFields: [{ fieldname: 'status', default: 'New' }],
        settings: { assign_mode: 'rules' },
      })
      expect(isPublishable(items)).toBe(true)
      expect(byKey(items).contact.ok).toBe(true)
    })

    it('blocks on a missing hidden value and names it', () => {
      const items = readiness({
        form: base,
        hiddenFields: [{ fieldname: 'status', label: 'Status', default: '' }],
        settings: {},
      })
      expect(isPublishable(items)).toBe(false)
      expect(byKey(items).hidden.hint).toBe('Status')
    })

    it('blocks without fields or a valid address; a missing contact field only advises', () => {
      const items = readiness({
        form: {
          title: 'X',
          route: 'Bad Route',
          fields: [brk('Section Break')],
        },
        hiddenFields: [],
        settings: {},
      })
      const k = byKey(items)
      expect(k.fields.ok).toBe(false)
      expect(k.route.ok).toBe(false)
      expect(k.contact.blocking).toBe(false)
      expect(isPublishable(items)).toBe(false)
    })
  })

  describe('share links', () => {
    const url = publicUrl('https://shop.example', 'contact-us')

    it('builds the public address', () => {
      expect(url).toBe('https://shop.example/crm-form/contact-us')
    })

    it('tags each channel so submissions carry their source', () => {
      const links = channelLinks(url, 'contact-us')
      const ig = links.find((l) => l.key === 'instagram')
      const params = new URL(ig.url).searchParams
      expect(params.get('utm_source')).toBe('instagram')
      expect(params.get('utm_medium')).toBe('social')
      expect(params.get('utm_campaign')).toBe('contact-us')
      expect(new Set(links.map((l) => l.key)).size).toBe(links.length)
    })

    it('appends tags to a link that already has a query', () => {
      expect(
        withUtm('https://x/y?embed=1', { utm_source: 'a', bogus: 'b' }),
      ).toBe('https://x/y?embed=1&utm_source=a')
      expect(withUtm('https://x/y', {})).toBe('https://x/y')
    })

    it('shares to WhatsApp with the link encoded', () => {
      expect(whatsappShareUrl('Hola', url)).toBe(
        `https://wa.me/?text=${encodeURIComponent(`Hola ${url}`)}`,
      )
    })

    it('embeds with the embed flag and escapes the title', () => {
      const s = iframeSnippet(url, 'Say "hi"')
      expect(s).toContain('/crm-form/contact-us?embed=1&utm_source=website')
      expect(s).toContain('title="Say &quot;hi&quot;"')
    })

    it('flags domains the server would drop from the frame policy', () => {
      expect(
        invalidDomains('https://ok.example *.shop.example bad;domain'),
      ).toEqual(['bad;domain'])
    })
  })

  describe('texts and outcomes', () => {
    it('fills the business name wherever the token appears', () => {
      expect(fillBusiness('{business} · {business}', 'Acme')).toBe(
        'Acme · Acme',
      )
      expect(fillBusiness('', 'Acme')).toBe('')
    })
    it('reports lead forms by conversion and deal forms by wins', () => {
      expect(outcome({ total: 4, deals: 1, won: 1 }, 'CRM Lead')).toMatchObject(
        {
          primary: 1,
          rate: 25,
          won: 1,
        },
      )
      expect(outcome({ total: 4, won: 2 }, 'CRM Deal')).toMatchObject({
        rate: 50,
      })
      expect(outcome({ total: 0 }, 'CRM Lead')).toBeNull()
    })
  })

  describe('navigation', () => {
    it('shows Forms to managers only and lights its own group', () => {
      const forms = navItems.find((i) => i.key === 'forms')
      expect(forms.to).toBe('/forms')
      expect(navItemAllowed(forms, { isManager: false })).toBe(false)
      expect(navItemAllowed(forms, { isManager: true })).toBe(true)
      expect(navItemAllowed(navItems[0], {})).toBe(true)
      expect(routeGroup('/forms/contact-us')).toBe('forms')
    })

    it('carries a return to the form submissions, and nothing foreign', () => {
      const back = '/forms/contact-us?tab=submissions'
      expect(safeQueueReturn(back)).toBe(back)
      expect(safeQueueReturn('/forms')).toBe('/forms')
      for (const bad of [
        '/forms/',
        '/formsx',
        '//evil.test/forms/x',
        '/forms/a/b',
        '/forms/a\\b',
      ])
        expect(safeQueueReturn(bad)).toBe('')
    })
  })
})

// Form channel sections (components/Forms/channels/channelModel.js).
describe('formChannels', () => {
  beforeAll(() => useStubs('formChannels'))

  describe('flowView', () => {
    it('needs the WhatsApp API before anything can be published', () => {
      expect(flowView({ mode: 'manual', flow: null })).toMatchObject({
        step: 'unavailable',
        canPublish: false,
        canBuild: true,
      })
      expect(flowView({ mode: 'off', flow: null })).toMatchObject({
        step: 'unavailable',
        canBuild: false,
      })
    })

    it('walks none → draft → published', () => {
      expect(flowView({ mode: 'api', flow: null }).step).toBe('none')
      const draft = flowView({
        mode: 'api',
        flow: { status: 'Draft', unsupported: [] },
      })
      expect(draft).toMatchObject({ step: 'draft', canPublish: true })
      expect(
        flowView({ mode: 'api', flow: { status: 'Published' } }).step,
      ).toBe('published')
    })

    it('blocks publishing when the form changed or a required question is unsupported', () => {
      expect(
        flowView({ mode: 'api', flow: { status: 'Draft', out_of_date: true } }),
      ).toMatchObject({ step: 'outdated', canPublish: false })
      const blocked = flowView({
        mode: 'api',
        flow: {
          status: 'Draft',
          unsupported: [
            { fieldname: 'a', required: true },
            { fieldname: 'b', required: false },
          ],
        },
      })
      expect(blocked.canPublish).toBe(false)
      expect(blocked.blocking.map((u) => u.fieldname)).toEqual(['a'])
    })

    it('treats other Meta states as not publishable from here', () => {
      expect(
        flowView({ mode: 'api', flow: { status: 'Blocked' } }),
      ).toMatchObject({ step: 'other', canPublish: false })
    })
  })

  describe('mailView', () => {
    it('passes readiness through with safe defaults', () => {
      expect(mailView(null)).toEqual({
        ready: false,
        sender: '',
        hint: '',
        reason: '',
      })
      expect(
        mailView({
          readiness: { ready: true, sender: 'a@b.test', reason: 'ok' },
        }),
      ).toMatchObject({ ready: true, sender: 'a@b.test' })
    })
  })

  describe('followupProblem', () => {
    const templates = [
      { name: 'ok', status: 'APPROVED' },
      { name: 'pending', status: 'PENDING' },
    ]
    const base = {
      mode: 'template',
      template: 'ok',
      templates,
      consentEnabled: true,
      whatsappMode: 'api',
    }
    it('is empty for no follow-up or a ready setup', () => {
      expect(followupProblem({ ...base, mode: 'none' })).toBe('')
      expect(followupProblem(base)).toBe('')
    })
    it('names the first thing to fix', () => {
      expect(followupProblem({ ...base, template: '' })).toMatch(
        /approved template/,
      )
      expect(followupProblem({ ...base, template: 'pending' })).toMatch(
        /PENDING/,
      )
      expect(followupProblem({ ...base, consentEnabled: false })).toMatch(
        /consent/,
      )
      expect(followupProblem({ ...base, whatsappMode: 'manual' })).toMatch(
        /API/,
      )
    })
  })
})

// Shell D3: the Forms list is on phones, the builder (/forms/:formId) is
// desk-only, so no action in the list's phone ⋯ sheet may route to a desk-only
// page (it would land on «Ábrelo en una computadora»).
describe('formPhoneActions', () => {
  beforeAll(() => useStubs('formPhoneActions'))

  const here = dirname(fileURLToPath(import.meta.url))

  const read = (path) => readFileSync(resolve(here, '../../src', path), 'utf8')

  const router = read('router.js')

  const formsPage = read('pages/Forms.vue')

  // Route names whose route block carries `desktopOnly: true`.
  function desktopOnlyRouteNames() {
    const names = new Set()
    for (const match of router.matchAll(
      /^\s*\{\s*\n\s*path: '[^']*',\n([\s\S]*?)\n {2}\},?$/gmu,
    )) {
      const block = match[1]
      const name = block.match(/^\s*name: '([^']+)'/mu)?.[1]
      if (name && /desktopOnly: true/u.test(block)) names.add(name)
    }
    return names
  }

  const variants = [
    [{ name: 'f1', route: 'a', published: 1 }, {}],
    [{ name: 'f2', route: 'b', published: 0, incompatible_fields: 3 }, {}],
    [{ name: 'f3', route: 'c', published: 1 }, { confirmingDelete: true }],
  ]

  describe('Forms list phone ⋯ sheet (Shell D3)', () => {
    const deskOnly = desktopOnlyRouteNames()

    it('reads the desk-only routes from router.js', () => {
      expect(deskOnly.has('Form')).toBe(true) // the builder
      expect(deskOnly.has('Forms')).toBe(false) // the list stays on phones
    })

    it('offers no action that targets a desktopOnly route', () => {
      for (const [form, opts] of variants) {
        const actions = formPhoneActions(form, opts)
        expect(actions.length).toBeGreaterThan(0)
        for (const a of actions) {
          if (a.to) expect(deskOnly.has(a.to.name), a.key).toBe(false)
        }
        const keys = actions.map((a) => a.key)
        expect(keys).not.toContain('edit')
        expect(keys).not.toContain('submissions')
        expect(keys).toEqual(
          expect.arrayContaining([
            'copy',
            'qr',
            'public',
            'publish',
            'duplicate',
            'delete',
          ]),
        )
      }
    })

    it('the page runs phone actions without opening a desk-only page', () => {
      expect(formsPage).toMatch(/formPhoneActions\(/u)
      const start = formsPage.indexOf('async function runPhoneAction')
      const end = formsPage.indexOf('function downloadQrPng')
      expect(start).toBeGreaterThan(-1)
      expect(end).toBeGreaterThan(start)
      const phoneCode = formsPage.slice(start, end)
      for (const [, name] of phoneCode.matchAll(/name: '([^']+)'/gu))
        expect(deskOnly.has(name), name).toBe(false)
      // «Duplicar» opens the builder only off a phone.
      expect(formsPage).toMatch(
        /if \(isMobile\.value\) forms\.reload\(\)\s*else router\.push\(\{ name: 'Form'/u,
      )
    })

    it('returns nothing without a form', () => {
      expect(formPhoneActions(null)).toEqual([])
    })
  })
})

describe('fieldMemory', () => {
  beforeAll(() => useStubs('fieldMemory'))

  const NOW = Date.parse('2026-09-28T12:00:00')

  const daysAgo = (d) => NOW - d * 86400000

  describe('rankSuggestions', () => {
    let rankSuggestions
    beforeEach(async () => {
      ;({ rankSuggestions } = await import('@/composables/fieldMemory'))
    })

    it('puts values used with the same context first', () => {
      const out = rankSuggestions(
        [
          {
            value: 'otro@x.mx',
            context: 'CRM-DEAL-2',
            uses: 9,
            last_used: NOW,
          },
          {
            value: 'ana@x.mx',
            context: 'CRM-DEAL-1',
            uses: 1,
            last_used: daysAgo(30),
          },
        ],
        [],
        { context: 'CRM-DEAL-1', now: NOW },
      )
      expect(out).toEqual(['ana@x.mx', 'otro@x.mx'])
    })

    it('then prefix matches before substring matches, and drops non-matches', () => {
      const out = rankSuggestions(
        [
          { value: 'mi ana', uses: 50, last_used: NOW },
          { value: 'ana@x.mx', uses: 1, last_used: NOW },
          { value: 'luis@x.mx', uses: 99, last_used: NOW },
        ],
        [],
        { prefix: 'an', now: NOW },
      )
      expect(out).toEqual(['ana@x.mx', 'mi ana'])
    })

    it('then uses × recency decay', () => {
      const out = rankSuggestions(
        [
          { value: 'viejo', uses: 10, last_used: daysAgo(60) }, // 10 × 0.5^(60/14) ≈ 0.51
          { value: 'nuevo', uses: 2, last_used: daysAgo(1) }, // ≈ 1.9
          { value: 'medio', uses: 4, last_used: daysAgo(14) }, // 2
        ],
        [],
        { now: NOW },
      )
      expect(out).toEqual(['medio', 'nuevo', 'viejo'])
    })

    it('merges server and local rows, deduping case/accent-insensitively', () => {
      const out = rankSuggestions(
        [{ value: 'Cotización', uses: 1, last_used: daysAgo(3) }],
        [
          { value: 'cotizacion', context: 'D1', uses: 5, last_used: NOW },
          { value: 'Saldo', uses: 1, last_used: NOW },
        ],
        { context: 'D1', now: NOW },
      )
      // the server spelling wins; the local row lends its context + uses
      expect(out).toEqual(['Cotización', 'Saldo'])
    })

    it('caps at 8 and skips blanks', () => {
      const rows = Array.from({ length: 12 }, (_, i) => ({
        value: `v${i}`,
        uses: 1,
        last_used: NOW,
      }))
      rows.push({ value: '   ' }, { value: null })
      const out = rankSuggestions(rows, [], { now: NOW })
      expect(out).toHaveLength(8)
      expect(out[0]).toBe('v0')
    })

    it('accepts Frappe datetime strings and bare strings', () => {
      const out = rankSuggestions(
        [
          { value: 'a', uses: 1, last_used: '2026-01-01 10:00:00' },
          { value: 'b', uses: 1, last_used: '2026-09-27 10:00:00' },
        ],
        ['c'],
        { now: NOW },
      )
      expect(out).toEqual(['b', 'a', 'c'])
    })
  })

  describe('suggest / remember (fail soft)', () => {
    beforeEach(() => {
      vi.resetModules()
      localStorage.clear()
    })

    it('falls back to the local copy when the backend is missing', async () => {
      const calls = []
      callState.behavior = async (method, args) => {
        calls.push([method, args])
        throw new Error('404 method not found')
      }
      const { suggest, remember } = await import('@/composables/fieldMemory')
      remember([{ scope: 'email.to', value: 'ana@x.mx', context: 'D1' }])
      const out = await suggest('email.to', 'an', 'D1')
      expect(out).toEqual(['ana@x.mx'])
      // after the first failure it stops calling the server for a while
      const n = calls.length
      await suggest('email.to', '', 'D1')
      expect(calls.length).toBe(n)
    })

    it('merges server rows with local ones', async () => {
      callState.behavior = async (method) => {
        if (method.endsWith('suggest_values'))
          return [{ value: 'srv@x.mx', uses: 3, last_used: Date.now() }]
        return null
      }
      const { suggest, remember } = await import('@/composables/fieldMemory')
      remember([{ scope: 'email.to', value: 'loc@x.mx' }])
      const out = await suggest('email.to', '', null)
      expect(out.sort()).toEqual(['loc@x.mx', 'srv@x.mx'])
    })
  })
})

describe('checkMandatory', () => {
  const filled = { lead_name: 'John', status: 'New', priority: 'High' }
  // [what, doc, propertyOverrides, label, missing?]
  it.each([
    [
      'an empty required field',
      { lead_name: '', status: 'New' },
      undefined,
      'Lead Name',
      true,
    ],
    ['a filled required field', filled, undefined, 'Lead Name', false],
    ['a filled required status', filled, undefined, 'Status', false],
    [
      'null',
      { lead_name: null, status: 'New', priority: 'Low' },
      undefined,
      'Lead Name',
      true,
    ],
    [
      'a field not in the doc',
      { status: 'New', priority: 'Low' },
      undefined,
      'Lead Name',
      true,
    ],
    [
      'whitespace only',
      { lead_name: '   ', status: 'New', priority: 'Low' },
      undefined,
      'Lead Name',
      true,
    ],
    [
      'an empty array',
      { lead_name: [], status: 'New', priority: 'Low' },
      undefined,
      'Lead Name',
      true,
    ],
    [
      'a script reqd=true on an optional field',
      { ...filled, priority: 'Low', email: '' },
      { email: { reqd: true } },
      'Email',
      true,
    ],
    [
      'a script reqd=false',
      { lead_name: '', status: 'New', priority: 'Low' },
      { lead_name: { reqd: false } },
      'Lead Name',
      false,
    ],
    [
      'a script hidden=true',
      { lead_name: '', status: 'New', priority: 'Low' },
      { lead_name: { hidden: true } },
      'Lead Name',
      false,
    ],
    // lost_reason is hidden and optional in the meta; the script shows it and requires it
    [
      'a script that unhides and requires a hidden field',
      { ...filled, status: 'Lost', priority: 'Low', lost_reason: '' },
      { lost_reason: { hidden: false, reqd: true } },
      'Lost Reason',
      true,
    ],
    [
      'hidden winning over reqd in one override',
      { lead_name: '', status: 'New', priority: 'Low' },
      { lead_name: { hidden: true, reqd: true } },
      'Lead Name',
      false,
    ],
    // website: mandatory_depends_on eval:doc.source === "Website"
    [
      'mandatory_depends_on true',
      { ...filled, source: 'Website', website: '' },
      undefined,
      'Website',
      true,
    ],
    [
      'mandatory_depends_on false',
      { ...filled, source: 'Referral', website: '' },
      undefined,
      'Website',
      false,
    ],
    [
      'a script reqd over mandatory_depends_on false',
      { ...filled, source: 'Referral', website: '' },
      { website: { reqd: true } },
      'Website',
      true,
    ],
    [
      'a script reqd=false over mandatory_depends_on true',
      { ...filled, source: 'Website', website: '' },
      { website: { reqd: false } },
      'Website',
      false,
    ],
  ])(
    '%s: «%s» missing is %s',
    (_what, doc, propertyOverrides, label, missing) => {
      const found = findMissingMandatory(
        leadFields,
        doc,
        propertyOverrides ? { propertyOverrides } : undefined,
      )
      expect(found.includes(label)).toBe(missing)
    },
  )

  it('finds nothing missing when all is filled or there is nothing to check', () => {
    expect(findMissingMandatory(leadFields, filled)).toEqual([])
    expect(findMissingMandatory([], {})).toEqual([])
    expect(findMissingMandatory(null, {})).toEqual([])
    expect(findMissingMandatory(leadFields, null)).toEqual([])
  })

  it('skips a hidden mandatory field and names one without a label by its fieldname', () => {
    expect(
      findMissingMandatory(
        [{ fieldname: 'x', label: 'X', reqd: 1, hidden: 1, fieldtype: 'Data' }],
        { x: '' },
      ),
    ).not.toContain('X')
    expect(
      findMissingMandatory(
        [{ fieldname: 'custom_field', reqd: 1, fieldtype: 'Data' }],
        { custom_field: '' },
      ),
    ).toContain('custom_field')
  })
})

describe('applyStateFieldOptions', () => {
  beforeAll(() => useStubs('applyStateFieldOptions'))

  const stateField = { fieldname: 'state', fieldtype: 'Data', label: 'State' }

  const stateOptions = { India: ['Goa', 'Kerala', 'Punjab'] }

  describe('applyStateFieldOptions', () => {
    it('turns the Address state field into an Autocomplete for a known country', () => {
      const result = applyStateFieldOptions(
        stateField,
        { country: 'India' },
        'Address',
        stateOptions,
      )
      expect(result.fieldtype).toBe('Autocomplete')
      expect(result.options).toEqual(['Goa', 'Kerala', 'Punjab'])
    })

    it('prepends an out-of-list current state value so it stays visible', () => {
      const result = applyStateFieldOptions(
        stateField,
        { country: 'India', state: 'California' },
        'Address',
        stateOptions,
      )
      expect(result.options).toEqual(['California', 'Goa', 'Kerala', 'Punjab'])
    })

    it('does not duplicate a current value already in the list', () => {
      const result = applyStateFieldOptions(
        stateField,
        { country: 'India', state: 'Goa' },
        'Address',
        stateOptions,
      )
      expect(result.options).toEqual(['Goa', 'Kerala', 'Punjab'])
    })

    it('does not mutate the input field', () => {
      applyStateFieldOptions(
        stateField,
        { country: 'India' },
        'Address',
        stateOptions,
      )
      expect(stateField.fieldtype).toBe('Data')
      expect(stateField.options).toBeUndefined()
    })

    it('leaves the field unchanged when the country has no state list', () => {
      const result = applyStateFieldOptions(
        stateField,
        { country: 'France' },
        'Address',
        stateOptions,
      )
      expect(result).toBe(stateField)
    })

    it('hints to pick a country first when regional state data exists but no country is set', () => {
      const withEmptyDoc = applyStateFieldOptions(
        stateField,
        {},
        'Address',
        stateOptions,
      )
      expect(withEmptyDoc.fieldtype).toBe('Data')
      expect(withEmptyDoc.placeholder).toBe(
        'Select Country to see state options',
      )

      const withNullDoc = applyStateFieldOptions(
        stateField,
        null,
        'Address',
        stateOptions,
      )
      expect(withNullDoc.placeholder).toBe(
        'Select Country to see state options',
      )
    })

    it('does not mutate the input field when adding the country hint', () => {
      applyStateFieldOptions(stateField, {}, 'Address', stateOptions)
      expect(stateField.placeholder).toBeUndefined()
    })

    it('leaves the field unchanged when no options map is provided (app absent)', () => {
      expect(
        applyStateFieldOptions(
          stateField,
          { country: 'India' },
          'Address',
          undefined,
        ),
      ).toBe(stateField)
      expect(
        applyStateFieldOptions(stateField, { country: 'India' }, 'Address', {}),
      ).toBe(stateField)
    })

    it('only applies to the Address doctype', () => {
      const result = applyStateFieldOptions(
        stateField,
        { country: 'India' },
        'CRM Lead',
        stateOptions,
      )
      expect(result).toBe(stateField)
    })

    it('only applies to the state field', () => {
      const cityField = { fieldname: 'city', fieldtype: 'Data' }
      const result = applyStateFieldOptions(
        cityField,
        { country: 'India' },
        'Address',
        stateOptions,
      )
      expect(result).toBe(cityField)
    })

    it('handles a nullish field safely', () => {
      expect(
        applyStateFieldOptions(
          null,
          { country: 'India' },
          'Address',
          stateOptions,
        ),
      ).toBeNull()
    })
  })
})

// F3: DocoFormRenderer — thin frappe-ui-skin renderer over the vendored
// muelle-forms contract. frappe-ui + Link are mocked to minimal inputs so the
// test pins RENDERER behavior (sections, visibility, updates, errors), not
// upstream widget internals.
describe('docoFormRenderer', () => {
  beforeAll(() => useStubs('docoFormRenderer'))

  const DESCRIPTOR = {
    contract: 'muelle-forms/1',
    kind: 'form',
    doctype: 'Repair Order',
    surface: 'crm',
    variant: 'intake-inline',
    hash: 'sha256:' + 'a'.repeat(64),
    lang: 'es',
    sections: [
      {
        key: 'equipo',
        columns: 3,
        fields: [
          {
            fieldname: 'device_model',
            label: 'Modelo',
            type: 'Link',
            widget: 'link',
            link: { doctype: 'Device Model' },
          },
          {
            fieldname: 'general_status',
            label: 'Condición',
            type: 'Select',
            widget: 'select',
            options: ['Good', 'Bad'],
          },
        ],
      },
      {
        key: 'falla',
        fields: [
          {
            fieldname: 'falla_reportada',
            label: 'Falla',
            type: 'Small Text',
            widget: 'textarea',
            reqd: true,
          },
        ],
      },
      {
        key: 'oculta',
        visible_when: { '==': [{ var: 'kind' }, 'never'] },
        fields: [
          {
            fieldname: 'phone_pin',
            label: 'PIN',
            type: 'Password',
            widget: 'password',
          },
        ],
      },
    ],
  }

  function mountRenderer(props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(DocoFormRenderer, props)
    app.config.warnHandler = () => {}
    app.mount(el)
    return el
  }

  describe('DocoFormRenderer', () => {
    it('renders visible sections + fields, skips false visible_when sections', () => {
      const el = mountRenderer({ descriptor: DESCRIPTOR, draft: reactive({}) })
      expect(el.querySelector('[data-section="equipo"]')).toBeTruthy()
      expect(
        el.querySelector('[data-fieldname="device_model"] [data-mock="link"]'),
      ).toBeTruthy()
      expect(
        el.querySelector(
          '[data-fieldname="device_model"] [data-doctype="Device Model"]',
        ),
      ).toBeTruthy()
      expect(
        el.querySelector(
          '[data-fieldname="falla_reportada"] [data-type="textarea"]',
        ),
      ).toBeTruthy()
      expect(el.querySelector('[data-section="oculta"]')).toBeNull()
    })

    it('sections filter renders only requested keys', () => {
      const el = mountRenderer({
        descriptor: DESCRIPTOR,
        draft: reactive({}),
        sections: ['falla'],
      })
      expect(el.querySelector('[data-section="falla"]')).toBeTruthy()
      expect(el.querySelector('[data-section="equipo"]')).toBeNull()
    })

    it('emits update:draft, never mutates the draft itself', async () => {
      const draft = reactive({})
      const updates = []
      const el = mountRenderer({
        descriptor: DESCRIPTOR,
        draft,
        'onUpdate:draft': (fieldname, v) => updates.push([fieldname, v]),
      })
      const input = el.querySelector('[data-fieldname="falla_reportada"] input')
      input.value = 'no prende'
      input.dispatchEvent(new Event('input'))
      expect(updates).toEqual([['falla_reportada', 'no prende']])
      expect(draft.falla_reportada).toBeUndefined()
    })

    it('renders field-bound errors with aria-live', () => {
      const el = mountRenderer({
        descriptor: DESCRIPTOR,
        draft: reactive({}),
        errors: [
          {
            fieldname: 'falla_reportada',
            kind: 'reqd',
            message: 'Falla: requerido',
          },
        ],
      })
      const err = el.querySelector(
        '[data-fieldname="falla_reportada"] [aria-live="polite"]',
      )
      expect(err).toBeTruthy()
      expect(err.textContent.trim()).toBe('Falla: requerido')
    })

    it('unknown widget falls back to a text input, never throws', () => {
      const mutated = JSON.parse(JSON.stringify(DESCRIPTOR))
      mutated.sections[0].fields[1].widget = 'x-unknown-99'
      const el = mountRenderer({ descriptor: mutated, draft: reactive({}) })
      expect(
        el.querySelector(
          '[data-fieldname="general_status"] [data-mock="formcontrol"]',
        ),
      ).toBeTruthy()
    })
  })
})

describe('effectiveSettings', () => {
  beforeAll(() => useStubs('effectiveSettings'))

  const source = (doctype, name, editor = null) => ({
    doctype,
    name,
    url: `/app/${doctype.toLowerCase().replaceAll(' ', '-')}/${encodeURIComponent(name)}`,
    editor,
    can_write: true,
  })

  const scalar = (doctype, name, values, editor = null) => ({
    state: 'configured',
    values,
    source: source(doctype, name, editor),
  })

  function response() {
    return {
      scope: { company: null, pipeline: null },
      choices: {
        state: 'configured',
        pipelines: [{ name: 'PIPE-A', label: 'Retail', company: 'Company A' }],
        truncated: false,
      },
      sections: {
        pipeline: {
          ...scalar(
            'CRM Pipeline',
            'PIPE-A',
            {
              label: 'Retail',
              company: 'Company A',
              currency: 'USD',
              probability_policy: 'Manual',
              roles: ['Sales Manager'],
              default: {
                state: 'configured',
                label: 'Retail',
                company: 'Company A',
                reason: 'explicit_default',
              },
            },
            'Sales pipelines',
          ),
          items: [
            {
              status: 'Qualified',
              type: 'Open',
              probability: 25,
              has_entry_requirements: true,
            },
          ],
        },
        site_timezone: scalar('System Settings', 'System Settings', {
          time_zone: 'America/Mazatlan',
          effective_timezone: 'America/Mazatlan',
          uses_framework_fallback: false,
        }),
        personal_timezone: scalar(
          'User',
          'manager@example.invalid',
          {
            time_zone: 'Europe/Madrid',
            effective_timezone: 'Europe/Madrid',
            inherits_site: false,
          },
          'Preferences',
        ),
        crm_currency: scalar(
          'FCRM Settings',
          'FCRM Settings',
          { currency: 'MXN' },
          'Dashboard',
        ),
        hierarchy: scalar(
          'FCRM Settings',
          'FCRM Settings',
          { enable_sales_hierarchy: 1 },
          'Sales Hierarchy',
        ),
        system_defaults: scalar(
          'System Settings',
          'System Settings',
          { currency: 'USD', date_format: 'dd-mm-yyyy', time_format: 'HH:mm' },
          'Defaults',
        ),
        slas: {
          state: 'configured',
          applicability: 'record_conditions_required',
          items: [
            {
              name: 'Business response',
              document_type: 'CRM Deal',
              enabled: true,
              default: true,
              conditional: true,
              start_date: '2026-01-01',
              end_date: '2026-12-31',
              hours: [{ day: 'Monday', start: '09:00:00', end: '17:00:00' }],
              source: source(
                'CRM Service Level Agreement',
                'SLA-A',
                'SLA Policies',
              ),
              holiday: {
                ...scalar('CRM Holiday List', 'Holidays A', {
                  from_date: '2026-01-01',
                  to_date: '2026-12-31',
                }),
                items: [{ date: '2026-12-25', weekly_off: false }],
                truncated: false,
              },
            },
          ],
          warnings: [],
          truncated: false,
        },
        assignment: {
          state: 'configured',
          applicability: 'record_conditions_required',
          items: [
            {
              name: 'Deal routing',
              document_type: 'CRM Deal',
              enabled: true,
              priority: 3,
              method: 'Round Robin',
              conditional: true,
              weekdays: ['Tuesday'],
              source: source(
                'Assignment Rule',
                'Deal routing',
                'Assignment Rules',
              ),
            },
          ],
          warnings: [],
          truncated: false,
        },
      },
    }
  }

  const cleanups = []

  beforeEach(() => {
    api.call.mockReset()
    activeSettingsPage.value = 'Effective configuration'
  })

  afterEach(() => cleanups.splice(0).forEach((fn) => fn()))

  async function flush() {
    for (let i = 0; i < 16; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount(data = response(), implementation) {
    api.call.mockImplementation(
      implementation || (() => Promise.resolve(structuredClone(data))),
    )
    const el = document.createElement('div')
    document.body.append(el)
    const shown = ref(true)
    const app = createApp({
      render: () =>
        h(KeepAlive, null, {
          default: () =>
            shown.value ? h(EffectiveSettings) : h('div', 'Other editor'),
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return { el, shown }
  }

  function button(el, label) {
    return [...el.querySelectorAll('button')].find((item) =>
      item.textContent.includes(label),
    )
  }

  async function input(el, value, event = 'input') {
    el.value = value
    el.dispatchEvent(new Event(event, { bubbles: true }))
    await flush()
  }

  async function review(el) {
    el.querySelector('form').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    )
    await flush()
  }

  describe('effective configuration (synthetic permissioned DTOs)', () => {
    it('reads saved sources only and distinguishes timezone, currency and independent schedules', async () => {
      const { el } = await mount()
      expect(api.call.mock.calls).toEqual([
        [
          'crm.api.effective_settings.get_effective_settings',
          { pipeline: null, company: null },
        ],
      ])
      for (const text of [
        'America/Mazatlan',
        'Europe/Madrid',
        'CRM reporting currency',
        'System currency setting',
        'Monday: 09:00:00 — 17:00:00',
        'Tuesday',
        '2026-12-25',
        'not a schedule selected for this pipeline',
        'do not inherit SLA working hours',
      ])
        expect(el.textContent).toContain(text)
      expect(
        el.querySelector('a[href="/app/crm-holiday-list/Holidays%20A"]'),
      ).toBeTruthy()
      expect(el.textContent).toContain(
        'Explicit deal probabilities are preserved',
      )
    })
    it('reviews an explicitly chosen scope without assuming a candidate rule matches it', async () => {
      const { el } = await mount()
      await input(el.querySelector('input[list]'), 'Company A')
      await input(el.querySelector('select'), 'PIPE-A', 'change')
      expect(api.call).toHaveBeenCalledTimes(1)
      await review(el)
      expect(api.call.mock.calls[1][1]).toEqual({
        pipeline: 'PIPE-A',
        company: 'Company A',
      })
      expect(el.textContent).toContain('Record conditions apply')
      expect(el.textContent).toContain('native applicability still decides')
    })
    it('keeps missing, denied and unavailable sources distinct without fallback values', async () => {
      const data = response()
      data.sections.pipeline = { state: 'not_configured' }
      data.sections.site_timezone = { state: 'denied' }
      data.sections.personal_timezone = {
        state: 'not_configured',
        values: {
          time_zone: null,
          effective_timezone: null,
          inherits_site: true,
        },
        source: source('User', 'Manager', 'Preferences'),
      }
      data.sections.crm_currency = { state: 'unavailable' }
      const { el } = await mount(data)
      expect(el.textContent).toContain('No readable configuration is saved')
      expect(el.textContent).toContain('permissions do not allow reading')
      expect(el.textContent).toContain('source could not be read')
      expect(el.textContent).toContain('Site timezone is not readable')
      expect(el.textContent).not.toContain('Asia/Kolkata')
      expect(el.textContent).not.toContain('America/Mazatlan')
    })
    it('retains selection after a failed request and retries without showing it as empty configuration', async () => {
      let failing = false
      const { el } = await mount(response(), () =>
        failing
          ? Promise.reject(new TypeError('offline'))
          : Promise.resolve(response()),
      )
      await input(el.querySelector('input[list]'), 'Company A')
      failing = true
      await review(el)
      expect(el.textContent).toContain('selection is preserved')
      expect(el.querySelector('input[list]').value).toBe('Company A')
      expect(el.textContent).toContain('Retail')
      failing = false
      await review(el)
      expect(el.textContent).not.toContain('selection is preserved')
      expect(api.call.mock.calls.at(-1)[1].company).toBe('Company A')
    })
    it('routes to canonical settings editors without mutating sources or accepting external links', async () => {
      const data = response()
      data.sections.pipeline.source.url = 'https://other.example/settings'
      data.sections.slas.items[0].name = '<script>bad()</script>'
      const { el } = await mount(data)
      button(el, 'Open Sales pipelines').click()
      await flush()
      expect(activeSettingsPage.value).toBe('Sales pipelines')
      expect(el.querySelector('a[href^="https:"]')).toBeNull()
      expect(el.querySelector('script')).toBeNull()
      expect(el.textContent).toContain('<script>bad()</script>')
      expect(api.call).toHaveBeenCalledTimes(1)
    })
    it('shows partial and bounded lists and preserves native no-weekday restriction semantics', async () => {
      const data = response()
      data.choices.truncated = true
      data.sections.slas.warnings = ['denied']
      data.sections.slas.items[0].holiday.truncated = true
      data.sections.assignment.truncated = true
      data.sections.assignment.items[0].weekdays = []
      const { el } = await mount(data)
      expect(el.textContent).toContain('pipeline list is limited')
      expect(el.textContent).toContain('This summary is incomplete')
      expect(el.textContent).toContain('first 100 dates')
      expect(el.textContent).toContain('assignment summary is incomplete')
      expect(el.textContent).toContain('No weekday restriction')
    })
    it('refreshes saved sources when returning from an editor while retaining the selected scope', async () => {
      const { el, shown } = await mount()
      await input(el.querySelector('input[list]'), 'Company A')
      shown.value = false
      await flush()
      shown.value = true
      await flush()
      expect(api.call).toHaveBeenCalledTimes(2)
      expect(api.call.mock.calls[1][1].company).toBe('Company A')
      expect(el.querySelector('input[list]').value).toBe('Company A')
    })
    it('reports top-level scope denial separately and refuses an incomplete DTO', async () => {
      const { el } = await mount(null, () =>
        Promise.reject({ exc_type: 'PermissionError' }),
      )
      expect(el.textContent).toContain('cannot review this configuration scope')
      api.call.mockResolvedValue({ scope: {}, choices: {}, sections: {} })
      await review(el)
      expect(el.textContent).toContain('Configuration could not be loaded')
      expect(el.textContent).not.toContain('No readable configuration is saved')
    })
  })
})

describe('dateField', () => {
  beforeAll(() => useStubs('dateField'))

  const TODAY = new Date(2026, 9, 18)

  // sábado 18 de octubre de 2026

  describe('es-MX dates (dd/mm/aaaa, 24 h)', () => {
    it('shows day/month/year and reads what a worker types', () => {
      expect(toTyped('2026-09-29')).toBe('29/09/2026')
      expect(toTyped('2026-09-29 14:30:00')).toBe('29/09/2026')
      expect(parseTyped('29/09/2026')).toBe('2026-09-29')
      expect(parseTyped('29-9-26')).toBe('2026-09-29')
      expect(parseTyped('29092026')).toBe('2026-09-29')
      expect(parseTyped('3/11', TODAY)).toBe('2026-11-03')
      expect(parseTyped('')).toBe('')
    })
    it('refuses what is not a date (no US month/day swap)', () => {
      expect(parseTyped('09/29/2026')).toBeNull()
      expect(parseTyped('31/02/2026')).toBeNull()
      expect(parseTyped('mañana')).toBeNull()
    })
    it('times are 24-hour', () => {
      expect(parseTime('7:05')).toBe('07:05')
      expect(parseTime('1430')).toBe('14:30')
      expect(parseTime('14.30')).toBe('14:30')
      expect(parseTime('9')).toBe('09:00')
      expect(parseTime('24:00')).toBeNull()
      expect(parseTime('7:61')).toBeNull()
      expect(timeOf('2026-10-18 14:30:00')).toBe('14:30')
    })
    it('stores what Frappe expects per field type', () => {
      expect(joinValue('date', '2026-10-18', '')).toBe('2026-10-18')
      expect(joinValue('datetime', '2026-10-18', '14:30')).toBe(
        '2026-10-18 14:30:00',
      )
      expect(joinValue('datetime', '2026-10-18', '')).toBe(
        '2026-10-18 00:00:00',
      )
      expect(joinValue('time', '', '09:15')).toBe('09:15:00')
      expect(joinValue('date', '', '')).toBe('')
    })
    it('says the date in words next to the field', () => {
      expect(inWords('2026-10-18', TODAY)).toBe('hoy')
      expect(inWords('2026-10-19', TODAY)).toBe('mañana')
      expect(inWords('2026-10-24', TODAY)).toBe('sábado 24 de octubre')
      expect(inWords('2027-01-04', TODAY)).toMatch(/4 de enero de 2027$/)
      expect(addDays(7, TODAY)).toBe('2026-10-25')
    })
    it('the month starts on Monday', () => {
      const weeks = monthGrid(2026, 10)
      expect(weeks[0].slice(0, 3)).toEqual([null, null, null])
      expect(weeks[0][3]).toBe('2026-10-01')
      expect(weeks.every((w) => w.length === 7)).toBe(true)
    })
  })

  function mount(props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const emitted = []
    const app = createApp({
      render: () =>
        h(DateField, {
          ...props,
          'onUpdate:modelValue': (v) => emitted.push(v),
        }),
    })
    app.mount(el)
    const input = async (node, value) => {
      node.value = value
      node.dispatchEvent(new Event('input'))
      node.dispatchEvent(new Event('change'))
      await nextTick()
    }
    const click = async (sel) => {
      el.querySelector(sel).click()
      await nextTick()
    }
    return { el, emitted, input, click, unmount: () => app.unmount() }
  }

  describe('DateField', () => {
    it('a typed date emits the stored form; no native date input', async () => {
      const w = mount({ modelValue: '', label: 'Vence' })
      expect(w.el.querySelector('input[type="date"]')).toBeNull()
      await w.input(w.el.querySelector('input'), '29/09/2026')
      expect(w.emitted.at(-1)).toBe('2026-09-29')
      w.unmount()
    })
    it('a wrong date explains the format in Spanish', async () => {
      const w = mount({ modelValue: '', label: 'Vence' })
      await w.input(w.el.querySelector('input'), '09/29/2026')
      expect(w.el.textContent).toContain('día/mes/año')
      expect(w.emitted).toEqual([])
      w.unmount()
    })
    it('the month picks a day; required has no «Quitar»', async () => {
      const w = mount({
        modelValue: '2026-10-18',
        label: 'Fecha',
        required: true,
      })
      expect(w.el.textContent).not.toContain('Quitar')
      await w.click('[aria-label="Abrir calendario"]')
      await w.click('[aria-label="20 de octubre de 2026"]')
      expect(w.emitted.at(-1)).toBe('2026-10-20')
      w.unmount()
    })
    it('datetime keeps the time in 24 h', async () => {
      const w = mount({
        modelValue: '2026-10-18 09:00:00',
        mode: 'datetime',
        label: 'Cita',
      })
      const time = w.el.querySelectorAll('input')[1]
      expect(time.value).toBe('09:00')
      await w.input(time, '17:45')
      expect(w.emitted.at(-1)).toBe('2026-10-18 17:45:00')
      expect(w.el.textContent).toContain('24 horas')
      w.unmount()
    })
  })
})

// Desktop bulk edit tells the person what Frappe's bulk update did: some
// documents refused (count and the first reason) or the batch went to the
// background. Bodies are the shapes Frappe 16.35 `bulk_update.py` returns.
describe('bulkEdit', () => {
  beforeAll(() => useStubs('bulkEdit'))

  const caught = (message) =>
    JSON.stringify({
      message,
      title: 'Message',
      indicator: 'red',
      raise_exception: 1,
    })

  function answer(body, status = 200) {
    const fetch = vi.fn(async () => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    }))
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  afterEach(() => vi.unstubAllGlobals())

  async function edit(names) {
    const outcome = await bulkUpdate('CRM Lead', names, { status: 'Junk' })
    return bulkUpdateNotice(outcome, names.length)
  }

  describe('bulk edit outcome', () => {
    it('names how many documents refused and the first reason', async () => {
      const fetch = answer({
        message: ['CRM-LEAD-2', 'CRM-LEAD-3'],
        _server_messages: JSON.stringify([
          caught('Value missing for Lead: <b>First Name</b>'),
          caught('Another reason'),
        ]),
      })
      expect(await edit(['CRM-LEAD-1', 'CRM-LEAD-2', 'CRM-LEAD-3'])).toEqual({
        type: 'warning',
        message:
          '2 of 3 records were not updated: Value missing for Lead: First Name',
      })
      const [url, init] = fetch.mock.calls[0]
      expect(url).toBe(
        '/api/method/frappe.desk.doctype.bulk_update.bulk_update.submit_cancel_or_update_docs',
      )
      expect(JSON.parse(init.body)).toEqual({
        doctype: 'CRM Lead',
        docnames: ['CRM-LEAD-1', 'CRM-LEAD-2', 'CRM-LEAD-3'],
        action: 'update',
        data: { status: 'Junk' },
      })
    })

    it('is an error when every document refused, and gives the count alone when Frappe said no reason', async () => {
      answer({ message: ['CRM-LEAD-1'] })
      expect(await edit(['CRM-LEAD-1'])).toEqual({
        type: 'error',
        message: '1 of 1 records were not updated.',
      })
    })

    it('names a missing mandatory field, which Frappe prints without raising', async () => {
      answer({
        message: ['CRM-LEAD-1'],
        _server_messages: JSON.stringify([
          JSON.stringify({ message: 'Saved', alert: 1, indicator: 'green' }),
          JSON.stringify({
            message: 'Error: Value missing for Lead: First Name',
            title: 'Message',
          }),
        ]),
      })
      expect(await edit(['CRM-LEAD-1', 'CRM-LEAD-2'])).toEqual({
        type: 'warning',
        message:
          '1 of 2 records were not updated: Error: Value missing for Lead: First Name',
      })
    })

    it('says the edit went to the background when Frappe enqueued it', async () => {
      answer({
        _server_messages: JSON.stringify([
          JSON.stringify({
            message: 'Bulk operation is enqueued in background.',
            alert: 1,
          }),
        ]),
      })
      const names = Array.from({ length: 25 }, (_, i) => `CRM-LEAD-${i}`)
      expect(await edit(names)).toEqual({
        type: 'info',
        message:
          'Updating 25 records in the background. Reload the list in a moment to see the changes.',
      })
    })

    it('stays quiet when every document saved', async () => {
      answer({ message: [] })
      expect(await edit(['CRM-LEAD-1', 'CRM-LEAD-2'])).toBeNull()
    })

    it('rejects with the server reason when Frappe refuses the batch', async () => {
      answer(
        {
          exc_type: 'ValidationError',
          _server_messages: JSON.stringify([
            caught('Bulk operations only support up to 500 documents.'),
          ]),
        },
        417,
      )
      await expect(edit(['CRM-LEAD-1'])).rejects.toMatchObject({
        messages: ['Bulk operations only support up to 500 documents.'],
      })
    })
  })
})
