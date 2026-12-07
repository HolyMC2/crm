import { parseLinkFilters, processField } from '@/utils/fieldTransforms'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fieldLayoutDialogs,
  renderFieldLayoutDialog,
} from '@/utils/renderFieldLayoutDialog'
import { createDocProxy, getClassNames } from '@/utils/scriptHelpers'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createApp, h, nextTick, ref } from 'vue'
import PaneState from '@/components/shell/PaneState.vue'
import Deal360 from '@/pages/Deal360.vue'

const context = vi.hoisted(() => ({
  route: { query: {}, params: { dealId: 'CRM-DEAL-1' } },
  push: vi.fn(),
  call: vi.fn(),
}))

vi.mock('vue-router', () => ({
  useRoute: () => context.route,
  useRouter: () => ({ replace: vi.fn(), push: context.push }),
  RouterLink: { props: ['to'], render: () => h('a') },
}))

vi.mock('frappe-ui', async () => ({
  ...(await vi.importActual('frappe-ui')),
  call: (...args) => context.call(...args),
}))

vi.mock('@/components/doco/inbox/DealWorkspace.vue', () => ({
  default: { render: () => h('div', { 'data-workspace': '' }, 'Workspace') },
}))

vi.mock('@/components/doco/inbox/DealContextPanel.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/composables/inbox', async () => {
  const { ref } = await import('vue')
  return {
    activeDeal: ref(null),
    selectDeal: vi.fn(),
    mobileView: ref('thread'),
    openContext: vi.fn(),
    activeTab: ref('overview'),
    onPresenceEvent: vi.fn(),
  }
})

vi.mock('@/stores/global', () => ({ globalStore: () => ({ $socket: null }) }))

describe('processField', () => {
  describe('processField', () => {
    // ─── Cloning ──────────────────────────────────────────────────

    it('returns a new object, not the original', () => {
      const raw = { fieldname: 'status', fieldtype: 'Data', label: 'Status' }
      const result = processField(raw)
      expect(result).not.toBe(raw)
    })

    it('does not mutate the original field', () => {
      const raw = {
        fieldname: 'status',
        fieldtype: 'Select',
        options: 'New\nOpen',
      }
      processField(raw)
      expect(raw.options).toBe('New\nOpen')
      expect(raw.fieldtype).toBe('Select')
    })

    it('does not mutate the original when overrides are applied', () => {
      const raw = { fieldname: 'x', fieldtype: 'Data', label: 'Original' }
      processField(raw, { propertyOverrides: { x: { label: 'Changed' } } })
      expect(raw.label).toBe('Original')
    })

    it('returns null for null input', () => {
      expect(processField(null)).toBeNull()
    })

    it('returns null for undefined input', () => {
      expect(processField(undefined)).toBeNull()
    })

    // ─── Select option transform ──────────────────────────────────

    it('converts Select options string to {label,value} array', () => {
      const raw = {
        fieldname: 'status',
        fieldtype: 'Select',
        options: 'New\nOpen\nClosed',
      }
      const result = processField(raw)
      expect(result.options).toEqual([
        { label: '', value: '' },
        { label: 'New', value: 'New' },
        { label: 'Open', value: 'Open' },
        { label: 'Closed', value: 'Closed' },
      ])
    })

    it('prepends blank option for non-required Select', () => {
      const raw = {
        fieldname: 'priority',
        fieldtype: 'Select',
        options: 'Low\nHigh',
      }
      const result = processField(raw)
      expect(result.options[0]).toEqual({ label: '', value: '' })
      expect(result.options).toHaveLength(3)
    })

    it('skips blank option for required Select', () => {
      const raw = {
        fieldname: 'status',
        fieldtype: 'Select',
        options: 'New\nOpen',
        reqd: 1,
      }
      const result = processField(raw)
      expect(result.options[0]).toEqual({ label: 'New', value: 'New' })
      expect(result.options).toHaveLength(2)
    })

    it('does not prepend blank when first option is already blank', () => {
      const raw = { fieldname: 'x', fieldtype: 'Select', options: '\nA\nB' }
      const result = processField(raw)
      expect(result.options[0]).toEqual({ label: '', value: '' })
      // should NOT have two blanks
      expect(result.options.filter((o) => o.value === '')).toHaveLength(1)
    })

    it('handles single option Select', () => {
      const raw = { fieldname: 'x', fieldtype: 'Select', options: 'Only' }
      const result = processField(raw)
      expect(result.options).toEqual([
        { label: '', value: '' },
        { label: 'Only', value: 'Only' },
      ])
    })

    it('handles empty options string', () => {
      const raw = { fieldname: 'x', fieldtype: 'Select', options: '' }
      const result = processField(raw)
      // '' split by \n gives [''] — first value is '' so no blank prepended
      expect(result.options).toEqual([{ label: '', value: '' }])
    })

    it('does not transform if options is already an array', () => {
      const opts = [{ label: 'A', value: 'A' }]
      const raw = { fieldname: 'x', fieldtype: 'Select', options: opts }
      const result = processField(raw)
      expect(result.options).toEqual(opts)
    })

    it('does not transform options for non-Select field types', () => {
      const raw = { fieldname: 'x', fieldtype: 'Data', options: 'Email' }
      const result = processField(raw)
      expect(result.options).toBe('Email')
    })

    // ─── Link→User transform ─────────────────────────────────────

    it('transforms Link with options=User to fieldtype User', () => {
      const raw = { fieldname: 'owner', fieldtype: 'Link', options: 'User' }
      const result = processField(raw)
      expect(result.fieldtype).toBe('User')
      // original untouched
      expect(raw.fieldtype).toBe('Link')
    })

    it('does not transform Link with other options', () => {
      const raw = {
        fieldname: 'org',
        fieldtype: 'Link',
        options: 'Organization',
      }
      const result = processField(raw)
      expect(result.fieldtype).toBe('Link')
      expect(result.options).toBe('Organization')
    })

    it('does not transform non-Link field types', () => {
      const raw = { fieldname: 'x', fieldtype: 'Data', options: 'User' }
      const result = processField(raw)
      expect(result.fieldtype).toBe('Data')
    })

    // ─── Perm overrides ──────────────────────────────────────────

    it('applies perm overrides', () => {
      const raw = { fieldname: 'salary', fieldtype: 'Currency', read_only: 0 }
      const result = processField(raw, {
        permOverrides: { salary: { read_only: 1 } },
      })
      expect(result.read_only).toBe(1)
    })

    it('perm overrides do not mutate original', () => {
      const raw = { fieldname: 'salary', fieldtype: 'Currency', read_only: 0 }
      processField(raw, { permOverrides: { salary: { read_only: 1 } } })
      expect(raw.read_only).toBe(0)
    })

    // ─── Script property overrides ────────────────────────────────

    it('applies script property overrides', () => {
      const raw = {
        fieldname: 'email',
        fieldtype: 'Data',
        hidden: 0,
        label: 'Email',
      }
      const result = processField(raw, {
        propertyOverrides: { email: { hidden: 1, label: 'Work Email' } },
      })
      expect(result.hidden).toBe(1)
      expect(result.label).toBe('Work Email')
    })

    it('script overrides win over perm overrides', () => {
      const raw = { fieldname: 'salary', fieldtype: 'Currency', read_only: 0 }
      const result = processField(raw, {
        permOverrides: { salary: { read_only: 1 } },
        propertyOverrides: { salary: { read_only: 0 } },
      })
      expect(result.read_only).toBe(0)
    })

    it('script overrides win over raw field values', () => {
      const raw = { fieldname: 'x', fieldtype: 'Data', label: 'Old', hidden: 0 }
      const result = processField(raw, {
        propertyOverrides: { x: { label: 'New', hidden: true } },
      })
      expect(result.label).toBe('New')
      expect(result.hidden).toBe(true)
    })

    it('unrelated overrides do not affect the field', () => {
      const raw = { fieldname: 'email', fieldtype: 'Data', label: 'Email' }
      const result = processField(raw, {
        propertyOverrides: { other_field: { hidden: true } },
      })
      expect(result.label).toBe('Email')
      expect(result.hidden).toBeUndefined()
    })

    // ─── Override changes Select options ──────────────────────────

    it('override can replace Select options string', () => {
      const raw = { fieldname: 'status', fieldtype: 'Select', options: 'A\nB' }
      const result = processField(raw, {
        propertyOverrides: { status: { options: 'X\nY\nZ' } },
      })
      expect(result.options).toEqual([
        { label: '', value: '' },
        { label: 'X', value: 'X' },
        { label: 'Y', value: 'Y' },
        { label: 'Z', value: 'Z' },
      ])
    })

    it('override reqd affects blank option prepending', () => {
      const raw = {
        fieldname: 'status',
        fieldtype: 'Select',
        options: 'A\nB',
        reqd: 0,
      }
      const result = processField(raw, {
        propertyOverrides: { status: { reqd: 1 } },
      })
      // reqd=1 from override → no blank option
      expect(result.options[0]).toEqual({ label: 'A', value: 'A' })
    })

    // ─── Combined transforms ─────────────────────────────────────

    it('applies overrides before Select transform', () => {
      // Override changes options string, then transform converts to array
      const raw = { fieldname: 's', fieldtype: 'Select', options: 'Old1\nOld2' }
      const result = processField(raw, {
        propertyOverrides: { s: { options: 'New1\nNew2\nNew3' } },
      })
      expect(result.options).toHaveLength(4) // blank + 3
      expect(result.options[1].value).toBe('New1')
    })

    it('preserves non-overridden properties', () => {
      const raw = {
        fieldname: 'x',
        fieldtype: 'Data',
        label: 'X',
        description: 'Help text',
        placeholder: 'Enter X',
      }
      const result = processField(raw, {
        propertyOverrides: { x: { label: 'Y' } },
      })
      expect(result.label).toBe('Y')
      expect(result.description).toBe('Help text')
      expect(result.placeholder).toBe('Enter X')
    })
  })
})

describe('parseLinkFilters', () => {
  describe('parseLinkFilters', () => {
    it('returns null for falsy input', () => {
      expect(parseLinkFilters(null)).toBeNull()
      expect(parseLinkFilters(undefined)).toBeNull()
      expect(parseLinkFilters('')).toBeNull()
      expect(parseLinkFilters(0)).toBeNull()
    })

    it('parses a valid JSON string', () => {
      expect(parseLinkFilters('{"company":"ACME"}')).toEqual({
        company: 'ACME',
      })
    })

    it('returns object as-is if already an object', () => {
      const obj = { company: 'ACME', enabled: 1 }
      expect(parseLinkFilters(obj)).toBe(obj)
    })

    it('returns null for invalid JSON string', () => {
      expect(parseLinkFilters('not json')).toBeNull()
    })

    it('handles array JSON', () => {
      expect(parseLinkFilters('[1,2]')).toEqual([1, 2])
    })
  })
})

describe('renderFieldLayoutDialog', () => {
  describe('renderFieldLayoutDialog', () => {
    beforeEach(() => {
      fieldLayoutDialogs.value = []
    })

    // ── Core promise behavior ──

    it('returns a Promise', () => {
      const result = renderFieldLayoutDialog({ title: 'Test' })
      expect(result).toBeInstanceOf(Promise)
    })

    it('pushes a dialog entry to fieldLayoutDialogs', () => {
      renderFieldLayoutDialog({ title: 'Test Dialog' })
      expect(fieldLayoutDialogs.value).toHaveLength(1)
      expect(fieldLayoutDialogs.value[0].props.title).toBe('Test Dialog')
      expect(fieldLayoutDialogs.value[0].key).toBeTruthy()
    })

    it('resolves with data when onResolve is called', async () => {
      const promise = renderFieldLayoutDialog({ title: 'Test' })
      fieldLayoutDialogs.value[0].props.onResolve({ name: 'Alice' })
      expect(await promise).toEqual({ name: 'Alice' })
    })

    it('resolves with null on cancel', async () => {
      const promise = renderFieldLayoutDialog({ title: 'Test' })
      fieldLayoutDialogs.value[0].props.onResolve(null)
      expect(await promise).toBeNull()
    })

    it('only resolves once even if onResolve is called multiple times', async () => {
      const promise = renderFieldLayoutDialog({ title: 'Test' })
      const entry = fieldLayoutDialogs.value[0]
      entry.props.onResolve({ first: true })
      entry.props.onResolve({ second: true })
      expect(await promise).toEqual({ first: true })
    })

    it('removes dialog entry after resolve (with delay)', async () => {
      vi.useFakeTimers()
      const promise = renderFieldLayoutDialog({ title: 'Test' })
      expect(fieldLayoutDialogs.value).toHaveLength(1)
      fieldLayoutDialogs.value[0].props.onResolve({ done: true })
      expect(fieldLayoutDialogs.value).toHaveLength(1)
      vi.advanceTimersByTime(300)
      expect(fieldLayoutDialogs.value).toHaveLength(0)
      vi.useRealTimers()
      await promise
    })

    // ── Options passthrough ──

    it('passes all core options through to dialog props', () => {
      renderFieldLayoutDialog({
        title: 'My Dialog',
        doctype: 'CRM Lost Reason',
        size: 'lg',
        defaults: { lead: 'LEAD-001' },
        required: ['lost_reason'],
        actions: [{ label: 'Save', variant: 'solid' }],
      })

      const props = fieldLayoutDialogs.value[0].props
      expect(props.title).toBe('My Dialog')
      expect(props.doctype).toBe('CRM Lost Reason')
      expect(props.size).toBe('lg')
      expect(props.defaults).toEqual({ lead: 'LEAD-001' })
      expect(props.required).toEqual(['lost_reason'])
      expect(props.actions).toEqual([{ label: 'Save', variant: 'solid' }])
    })

    it('passes fieldnames option', () => {
      renderFieldLayoutDialog({
        title: 'Pick Fields',
        doctype: 'CRM Lead',
        fieldnames: ['first_name', 'email', 'phone'],
      })
      const props = fieldLayoutDialogs.value[0].props
      expect(props.fieldnames).toEqual(['first_name', 'email', 'phone'])
    })

    it('passes inline fields', () => {
      renderFieldLayoutDialog({
        title: 'Inline',
        fields: [
          { fieldname: 'territory', fieldtype: 'Data', label: 'Territory' },
        ],
      })
      expect(fieldLayoutDialogs.value[0].props.fields).toHaveLength(1)
    })

    it('passes full tabs layout', () => {
      const tabs = [
        {
          name: 'tab1',
          label: 'Details',
          sections: [
            {
              name: 'sec1',
              label: 'Basic',
              columns: [
                {
                  name: 'col1',
                  fields: [
                    { fieldname: 'name', fieldtype: 'Data', label: 'Name' },
                  ],
                },
                {
                  name: 'col2',
                  fields: [
                    { fieldname: 'email', fieldtype: 'Data', label: 'Email' },
                  ],
                },
              ],
            },
          ],
        },
      ]
      renderFieldLayoutDialog({ title: 'Full Layout', tabs })
      const props = fieldLayoutDialogs.value[0].props
      expect(props.tabs).toHaveLength(1)
      expect(props.tabs[0].sections[0].columns).toHaveLength(2)
    })

    // ── onSubmit / onCancel passthrough ──

    it('passes onSubmit function through to dialog props', () => {
      const handler = vi.fn()
      renderFieldLayoutDialog({
        title: 'Test',
        fields: [{ fieldname: 'x', fieldtype: 'Data', label: 'X' }],
        onSubmit: handler,
      })
      expect(fieldLayoutDialogs.value[0].props.onSubmit).toBe(handler)
    })

    it('passes onCancel function through to dialog props', () => {
      const handler = vi.fn()
      renderFieldLayoutDialog({
        title: 'Test',
        fields: [{ fieldname: 'x', fieldtype: 'Data', label: 'X' }],
        onCancel: handler,
      })
      expect(fieldLayoutDialogs.value[0].props.onCancel).toBe(handler)
    })

    it('promise resolves with null when onCancel is provided and dialog is cancelled', async () => {
      const cancelHandler = vi.fn()
      const promise = renderFieldLayoutDialog({
        title: 'Test',
        onCancel: cancelHandler,
      })
      // Simulate cancel — onResolve called with null
      fieldLayoutDialogs.value[0].props.onResolve(null)
      expect(await promise).toBeNull()
    })

    it('promise still resolves with data even when onSubmit is provided', async () => {
      const submitHandler = vi.fn()
      const promise = renderFieldLayoutDialog({
        title: 'Test',
        onSubmit: submitHandler,
      })
      // Simulate submit — onResolve called with data
      fieldLayoutDialogs.value[0].props.onResolve({ foo: 'bar' })
      expect(await promise).toEqual({ foo: 'bar' })
    })

    // ── Concurrent dialogs ──

    it('supports multiple concurrent dialogs', () => {
      renderFieldLayoutDialog({ title: 'Dialog 1' })
      renderFieldLayoutDialog({ title: 'Dialog 2' })
      expect(fieldLayoutDialogs.value).toHaveLength(2)
      expect(fieldLayoutDialogs.value[0].key).not.toBe(
        fieldLayoutDialogs.value[1].key,
      )
    })

    it('resolves concurrent dialogs independently', async () => {
      const p1 = renderFieldLayoutDialog({ title: 'D1' })
      const p2 = renderFieldLayoutDialog({ title: 'D2' })
      fieldLayoutDialogs.value[1].props.onResolve({ from: 'D2' })
      fieldLayoutDialogs.value[0].props.onResolve({ from: 'D1' })
      expect(await p1).toEqual({ from: 'D1' })
      expect(await p2).toEqual({ from: 'D2' })
    })

    // ── Actions passthrough ──

    it('passes custom actions array', () => {
      const actions = [
        { label: 'Approve', variant: 'solid' },
        { label: 'Reject', variant: 'subtle', theme: 'red' },
        { label: 'Cancel' },
      ]
      renderFieldLayoutDialog({ title: 'Review', actions })
      expect(fieldLayoutDialogs.value[0].props.actions).toEqual(actions)
    })

    it('works without actions or onSubmit (default Submit via promise)', () => {
      renderFieldLayoutDialog({ title: 'Simple' })
      const props = fieldLayoutDialogs.value[0].props
      expect(props.actions).toBeUndefined()
      expect(props.onSubmit).toBeUndefined()
    })

    // ── submitLabel / cancelLabel passthrough ──

    it('passes submitLabel through to dialog props', () => {
      renderFieldLayoutDialog({
        title: 'Test',
        fields: [{ fieldname: 'x', fieldtype: 'Data', label: 'X' }],
        submitLabel: 'Save',
      })
      expect(fieldLayoutDialogs.value[0].props.submitLabel).toBe('Save')
    })

    it('passes cancelLabel through to dialog props', () => {
      renderFieldLayoutDialog({
        title: 'Test',
        fields: [{ fieldname: 'x', fieldtype: 'Data', label: 'X' }],
        cancelLabel: 'Discard',
      })
      expect(fieldLayoutDialogs.value[0].props.cancelLabel).toBe('Discard')
    })

    it('does not pass cancelLabel when not provided', () => {
      renderFieldLayoutDialog({ title: 'Test' })
      expect(fieldLayoutDialogs.value[0].props.cancelLabel).toBeUndefined()
    })

    // ── onResolve is separate from user options ──

    it('onResolve does not collide with user onSubmit', async () => {
      const submitFn = vi.fn()
      const promise = renderFieldLayoutDialog({
        title: 'Test',
        onSubmit: submitFn,
      })
      const entry = fieldLayoutDialogs.value[0]
      // onResolve is our internal hook, onSubmit is the user's
      expect(entry.props.onResolve).toBeTypeOf('function')
      expect(entry.props.onSubmit).toBe(submitFn)
      entry.props.onResolve({ data: 1 })
      expect(await promise).toEqual({ data: 1 })
    })
  })
})

describe('scriptHelpers', () => {
  describe('getClassNames', () => {
    it('extracts single class name', () => {
      expect(getClassNames('class CRMLead { }')).toEqual(['CRMLead'])
    })

    it('extracts multiple class names', () => {
      const script = 'class CRMDeal { }\nclass CRMProducts { }'
      expect(getClassNames(script)).toEqual(['CRMDeal', 'CRMProducts'])
    })

    it('handles class with extends', () => {
      expect(getClassNames('class CRMLead extends Base { }')).toEqual([
        'CRMLead',
      ])
    })

    it('ignores class in single-line comments', () => {
      const script = '// class Ignored { }\nclass CRMLead { }'
      expect(getClassNames(script)).toEqual(['CRMLead'])
    })

    it('ignores class in multi-line comments', () => {
      const script = '/* class Ignored { } */\nclass CRMLead { }'
      expect(getClassNames(script)).toEqual(['CRMLead'])
    })

    it('ignores class in multi-line comment spanning lines', () => {
      const script = `/*
      class Ignored {
        onLoad() {}
      }
    */
    class CRMLead { }`
      expect(getClassNames(script)).toEqual(['CRMLead'])
    })

    it('returns empty array for no classes', () => {
      expect(getClassNames('const x = 1')).toEqual([])
    })

    it('returns empty array for empty string', () => {
      expect(getClassNames('')).toEqual([])
    })

    it('handles class names with underscores and numbers', () => {
      expect(getClassNames('class My_Class_2 { }')).toEqual(['My_Class_2'])
    })

    it('handles mixed comments and classes', () => {
      const script = `
      // class Skipped1 { }
      class CRMDeal { }
      /* class Skipped2 { } */
      class CRMProducts { }
    `
      expect(getClassNames(script)).toEqual(['CRMDeal', 'CRMProducts'])
    })
  })

  describe('createDocProxy', () => {
    // ─── Read ─────────────────────────────────────────────────────

    it('reads properties from source object', () => {
      const data = { lead_name: 'John', status: 'New' }
      const instance = {}
      const proxy = createDocProxy(data, instance)
      expect(proxy.lead_name).toBe('John')
      expect(proxy.status).toBe('New')
    })

    it('reads properties from source getter function', () => {
      const data = { lead_name: 'John' }
      const instance = {}
      const proxy = createDocProxy(() => data, instance)
      expect(proxy.lead_name).toBe('John')
    })

    it('returns undefined for missing property', () => {
      const proxy = createDocProxy({ a: 1 }, {})
      expect(proxy.b).toBeUndefined()
    })

    it('returns undefined when source is null', () => {
      const proxy = createDocProxy(() => null, {})
      expect(proxy.anything).toBeUndefined()
    })

    // ─── Write ────────────────────────────────────────────────────

    it('writes properties to source object', () => {
      const data = { status: 'New' }
      const proxy = createDocProxy(data, {})
      proxy.status = 'Qualified'
      expect(data.status).toBe('Qualified')
    })

    it('writes properties to source via getter function', () => {
      const data = { status: 'New' }
      const proxy = createDocProxy(() => data, {})
      proxy.status = 'Qualified'
      expect(data.status).toBe('Qualified')
    })

    // ─── trigger() ────────────────────────────────────────────────

    it('trigger calls method on instance', () => {
      const instance = {
        _myMethod: vi.fn().mockReturnValue('result'),
      }
      const proxy = createDocProxy({ name: 'test' }, instance)
      const result = proxy.trigger('_myMethod', 'arg1')
      expect(instance._myMethod).toHaveBeenCalledWith('arg1')
      expect(result).toBe('result')
    })

    it('trigger with non-existent method does not throw', () => {
      const instance = {}
      const proxy = createDocProxy({ name: 'test' }, instance)
      expect(() => proxy.trigger('nonExistent')).not.toThrow()
    })

    it('trigger binds correct this context', () => {
      let capturedThis = null
      const instance = {
        myMethod() {
          capturedThis = this
        },
      }
      const proxy = createDocProxy({ name: 'test' }, instance)
      proxy.trigger('myMethod')
      expect(capturedThis).toBe(instance)
    })

    // ─── has / in operator ────────────────────────────────────────

    it('supports "in" operator', () => {
      const proxy = createDocProxy({ lead_name: 'John' }, {})
      expect('lead_name' in proxy).toBe(true)
      expect('missing' in proxy).toBe(false)
    })

    it('"in" returns false when source is null', () => {
      const proxy = createDocProxy(() => null, {})
      expect('anything' in proxy).toBe(false)
    })

    // ─── ownKeys ──────────────────────────────────────────────────

    it('returns own keys from source', () => {
      const proxy = createDocProxy({ a: 1, b: 2 }, {})
      expect(Object.keys(proxy)).toEqual(['a', 'b'])
    })
  })
})

describe('webFormConditionalEval', () => {
  // Load the inline conditional-logic parser straight out of crm_form.html (the guest
  // page's security boundary) so we test the exact code that ships, not a copy.
  const html = readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '../../../crm/www/crm_form.html',
    ),
    'utf8',
  )

  const src = html
    .split('// [conditional-eval:start]')[1]
    .split('// [conditional-eval:end]')[0]

  // eslint-disable-next-line no-new-func
  const { truthy } = new Function(`${src}; return { truthy };`)()

  describe('crm_form.html conditional-logic evaluator', () => {
    const doc = { organization: 'Acme', first_name: 'Al', n: '10', items: [1] }

    describe('correctness', () => {
      it('plain fieldname → truthiness', () => {
        expect(truthy('organization', doc, false)).toBe(true)
        expect(truthy('missing', doc, false)).toBe(false)
      })
      it('eval: comparisons and logic', () => {
        expect(truthy('eval:doc.organization == "Acme"', doc, false)).toBe(true)
        expect(truthy('eval:doc.organization == "Other"', doc, false)).toBe(
          false,
        )
        expect(truthy('eval:doc.n > 5', doc, false)).toBe(true)
        expect(
          truthy('eval:doc.first_name && doc.organization', doc, false),
        ).toBe(true)
        expect(truthy('eval:!doc.missing', doc, false)).toBe(true)
        expect(
          truthy(
            'eval:(doc.a || doc.organization) && doc.first_name',
            doc,
            false,
          ),
        ).toBe(true)
      })
      it('empty/blank expression → fallback', () => {
        expect(truthy('', doc, true)).toBe(true)
        expect(truthy('   ', doc, false)).toBe(false)
      })
      it('array field → non-empty truthiness', () => {
        expect(truthy('items', doc, false)).toBe(true)
      })
    })

    describe('security — never executes arbitrary JS, always falls back', () => {
      const attacks = [
        'eval:window',
        'eval:document',
        'eval:globalThis',
        'eval:fetch("/x")',
        'eval:alert(1)',
        'eval:doc.constructor.constructor("return 1")()',
        'eval:(0).constructor.constructor("return 1")()',
        'eval:doc.x = 1',
      ]
      for (const expr of attacks) {
        it(`rejects ${expr}`, () => {
          // any parse error → fallback is returned, so the expression never runs
          expect(truthy(expr, doc, false)).toBe(false)
          expect(truthy(expr, doc, true)).toBe(true)
        })
      }
      it('cannot cause side effects on globals', () => {
        globalThis.__pwned = false
        truthy('eval:(globalThis.__pwned = true)', doc, false)
        expect(globalThis.__pwned).toBe(false)
        delete globalThis.__pwned
      })
    })
  })
})

// CRM-S5.4: no blank pane. A pane says it is loading, empty, denied or
// failed, with the action that moves the worker on.
describe('paneStates', () => {
  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup())
    context.call.mockReset()
    context.push.mockReset()
  })

  function mount(component, props = {}) {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    return el
  }

  const flush = async () => {
    for (let i = 0; i < 5; i++) await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  describe('PaneState', () => {
    it('announces loading as a busy status', () => {
      const el = mount(PaneState, { state: 'loading' })
      const pane = el.querySelector('[data-pane-state="loading"]')
      expect(pane.getAttribute('role')).toBe('status')
      expect(pane.getAttribute('aria-busy')).toBe('true')
      expect(pane.textContent).toContain('Loading…')
    })

    it('explains an error and offers its action', async () => {
      const retry = vi.fn()
      const el = mount(PaneState, {
        state: 'error',
        action: 'Retry',
        onRetry: retry,
      })
      const pane = el.querySelector('[data-pane-state="error"]')
      expect(pane.getAttribute('role')).toBe('alert')
      expect(pane.textContent).toContain('This could not be loaded')
      pane.querySelector('button').click()
      expect(retry).toHaveBeenCalledOnce()
    })

    it('tells a denied worker what to do', () => {
      const el = mount(PaneState, { state: 'denied' })
      expect(el.textContent).toContain('Ask your manager for access')
    })
  })

  describe('Deal 360 never shows an empty record', () => {
    it('keeps the workspace while the deal is there', async () => {
      context.call.mockResolvedValue({ name: 'CRM-DEAL-1' })
      const el = mount(Deal360, { dealId: 'CRM-DEAL-1' })
      await flush()
      expect(el.querySelector('[data-workspace]')).not.toBeNull()
      expect(el.querySelector('[data-pane-state]')).toBeNull()
    })

    it('says a missing deal is missing and offers the way back', async () => {
      context.call.mockResolvedValue(undefined)
      const el = mount(Deal360, { dealId: 'CRM-DEAL-NOPE' })
      await flush()
      expect(el.querySelector('[data-workspace]')).toBeNull()
      const pane = el.querySelector('[data-pane-state="empty"]')
      expect(pane.textContent).toContain('We could not find this deal')
      pane.querySelector('button').click()
      expect(context.push).toHaveBeenCalledOnce()
    })

    it('says a forbidden deal is forbidden', async () => {
      context.call.mockRejectedValue(
        Object.assign(new Error('no'), {
          exc_type: 'PermissionError',
          status: 403,
        }),
      )
      const el = mount(Deal360, { dealId: 'CRM-DEAL-2' })
      await flush()
      expect(
        el.querySelector('[data-pane-state="denied"]').textContent,
      ).toContain('You cannot open this deal')
    })

    it('offers a retry when the check fails for another reason', async () => {
      // The page read and the check behind it both fail.
      context.call
        .mockRejectedValueOnce(new Error('network'))
        .mockRejectedValueOnce(new Error('network'))
      const el = mount(Deal360, { dealId: 'CRM-DEAL-3' })
      await flush()
      const pane = el.querySelector('[data-pane-state="error"]')
      expect(pane.textContent).toContain('The deal could not be loaded')
      context.call.mockResolvedValue({ name: 'CRM-DEAL-3' })
      pane.querySelector('button').click()
      await flush()
      expect(el.querySelector('[data-workspace]')).not.toBeNull()
    })

    it("takes the page read's verdict without a second check", async () => {
      context.call.mockImplementation(async (method) =>
        method === 'crm.api.record_page.deal'
          ? { state: 'missing', reads: [] }
          : { name: 'CRM-DEAL-4' },
      )
      const el = mount(Deal360, { dealId: 'CRM-DEAL-4' })
      await flush()
      expect(el.querySelector('[data-pane-state]')).not.toBeNull()
      expect(context.call.mock.calls.map((c) => c[0])).toEqual([
        'crm.api.record_page.deal',
      ])
    })
  })
})
