import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import {
  codesText,
  languageLabel,
  nameOf,
  passwordProblem,
  sessionsLine,
  timezoneGroups,
  twoStepLine,
  zoneLabel,
} from '@/components/perfil/perfil'
import Perfil from '@/pages/Perfil.vue'
import { memoryRouter } from './helpers/memoryRouter'
import {
  BOOT_CACHE_PREFIX,
  currentScope,
  loadShell,
  resetShellForTests,
  shellBoot,
  shellError,
} from '@/composables/muelleShell'
import {
  billingLine,
  codeDigits,
  codeGap,
  formGap,
  maskEmail,
  POLL_FAST_FOR_MS,
  POLL_MS,
  POLL_SLOW_MS,
  pollDelay,
  PROGRESS_KEY,
  readProgress,
  refusalText,
  rowLine,
  sentLine,
  SIGN_IN_URL,
  triesLine,
} from '@/components/perfil/correo'
import CorreoSheet from '@/components/perfil/CorreoSheet.vue'
import { Button, Dialog, FormControl, toast } from 'frappe-ui'
import ExtraFieldsPanel from '@/components/contactos/ExtraFieldsPanel.vue'
import ExtraFieldForm from '@/components/contactos/ExtraFieldForm.vue'
import RecoveryMessage from '@/components/contactos/RecoveryMessage.vue'
import {
  accountExtraRoute,
  clauseLabel,
  coreFields,
  extraClauses,
  extraDisplay,
  extraFields,
  extraPayloadValue,
  isExtraClause,
  requestText,
  sectionOrderFor,
  sectionPosition,
} from '@/utils/extraFields'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import '@/uiHost'
import MuelleShell from '@/components/shell/MuelleShell.vue'
import NotPermitted from '@/pages/NotPermitted.vue'
import {
  askLoggedUser,
  PROBE_TIMEOUT_MS,
  refusalKind,
  resetSessionGuardForTests,
  sessionEnded,
  sessionLost,
  signInHref,
} from '@/utils/sessionGuard'
import { errorKind } from '@/utils/contactos'
import {
  createSettingsSession,
  discardSettingsDocument,
  settingsDocumentResource,
  settingsErrorKind,
} from '@/composables/settingsSession'
import RecordMemoria from '@/components/memoria/RecordMemoria.vue'
import AssistantMemories from '@/components/Settings/AssistantMemories.vue'
import {
  addPayload,
  amountText,
  editPayload,
  filterArgs,
  memoryRecord,
  metaLine,
  recordLabel,
} from '@/components/memoria/memoria'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({ call: vi.fn(), theme: null }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      perfil: async () => {
        const { h, ref } = await import('vue')
        state.theme = ref('light')
        return {
          call: (...args) => state.call(...args),
          // Seguridad's reads are GETs; without doco they fail and the rows hide.
          frappeRequest: ({ url, params }) => state.call(url, params),
          toast: { success: vi.fn(), error: vi.fn() },
          useColorScheme: () => ({
            colorScheme: state.theme,
            setColorScheme: (value) => (state.theme.value = value),
          }),
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'type', 'form'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    type: props.type || 'button',
                    form: props.form,
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      perfilCorreo: async () => {
        const { h, ref } = await import('vue')
        state.theme = ref('light')
        return {
          call: (...args) => state.call(...args),
          frappeRequest: ({ url, params }) => state.call(url, params),
          toast: { success: vi.fn(), error: vi.fn() },
          useColorScheme: () => ({
            colorScheme: state.theme,
            setColorScheme: (value) => (state.theme.value = value),
          }),
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'type', 'form'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    type: props.type || 'button',
                    form: props.form,
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      perfilSeguridad: async () => {
        const { h, ref } = await import('vue')
        state.theme = ref('light')
        return {
          call: (...args) => state.call(...args),
          frappeRequest: ({ url, params }) => state.call(url, params),
          toast: { success: vi.fn(), error: vi.fn() },
          useColorScheme: () => ({
            colorScheme: state.theme,
            setColorScheme: (value) => (state.theme.value = value),
          }),
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'type', 'form'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    type: props.type || 'button',
                    form: props.form,
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      personalizar: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state2.call(...args),
          Dialog: {
            props: ['modelValue', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.modelValue
                  ? h('div', { 'data-dialog': props.title }, slots.default?.())
                  : null,
          },
          Button: {
            props: [
              'label',
              'disabled',
              'loading',
              'variant',
              'icon',
              'iconLeft',
            ],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    // frappe-ui renders type="button": no form submit on click.
                    type: 'button',
                    ...attrs,
                    disabled: !!props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
          FormControl: {
            props: ['modelValue', 'label', 'type', 'options', 'disabled'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(props.type === 'textarea' ? 'textarea' : 'input', {
                  ...attrs,
                  'data-label': props.label,
                  'data-type': props.type || 'text',
                  value: props.modelValue ?? '',
                  onInput: (event) =>
                    emit('update:modelValue', event.target.value),
                }),
          },
        }
      },
      sessionGuard: async () => {
        const { h, ref } = await import('vue')
        return {
          call: (...args) => state3.call(...args),
          toast: { success: () => {}, error: () => {} },
          useColorScheme: () => ({
            colorScheme: ref('light'),
            setColorScheme: vi.fn(),
          }),
          Button: {
            props: ['label'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h('button', { onClick: () => emit('click') }, props.label),
          },
          createResource: () => ({ data: null, fetch: vi.fn() }),
          BottomSheet: { render: () => null },
        }
      },
      settingsSession: () => ({
        createDocumentResource: (...args) => resources.create(...args),
        getCachedDocumentResource: () => resources.cached,
      }),
      memoria: async () => {
        const { h } = await import('vue')
        return {
          call: async (url, args) => {
            const method = url.split('.').pop()
            state4.calls.push([method, args])
            const reply = state4.replies[method]
            return typeof reply === 'function' ? reply(args) : reply
          },
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-testid': attrs['data-testid'],
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
          ErrorMessage: {
            props: ['message'],
            setup: (props) => () => h('p', { role: 'alert' }, props.message),
          },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      perfil: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('section', { role: 'dialog' }, [
                      h('h2', props.title),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
        }
      },
      perfilCorreo: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title', 'dismissible'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('section', { role: 'dialog' }, [
                      h('h2', props.title),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
        }
      },
      perfilSeguridad: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('section', { role: 'dialog' }, [
                      h('h2', props.title),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
        }
      },
      memoria: async () => {
        const { h } = await import('vue')
        const field = {
          props: ['modelValue', 'label', 'type'],
          emits: ['update:modelValue'],
          setup:
            (props, { emit, attrs }) =>
            () =>
              h('input', {
                'aria-label': props.label,
                'data-testid': attrs['data-testid'],
                value: props.modelValue ?? '',
                onInput: (e) => emit('update:modelValue', e.target.value),
              }),
        }
        return {
          Field: field,
          DateField: field,
          Switch: {
            props: ['modelValue', 'label'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit }) =>
              () =>
                h('input', {
                  type: 'checkbox',
                  'aria-label': props.label,
                  checked: props.modelValue,
                  onChange: (e) => emit('update:modelValue', e.target.checked),
                }),
          },
          StatusChip: {
            props: ['label'],
            setup: (props) => () => h('span', props.label),
          },
          ListGroup: {
            setup:
              (_p, { slots }) =>
              () =>
                h('ul', slots.default?.()),
          },
          FilterChips: {
            props: ['modelValue', 'chips'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'div',
                  props.chips.map((c) =>
                    h(
                      'button',
                      {
                        'data-chip': c.value,
                        onClick: () => emit('update:modelValue', c.value),
                      },
                      c.label,
                    ),
                  ),
                ),
          },
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('div', { role: 'dialog' }, [
                      h('h2', props.title),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
          chipClass: () => '',
        }
      },
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({ call: vi.fn() }))

const state3 = vi.hoisted(() => ({ call: vi.fn(), mobile: null }))

vi.mock('@/composables/breakpoint', async () => {
  const { computed, ref } = await import('vue')
  state3.mobile = ref(false)
  return {
    isMobile: state3.mobile,
    isNarrow: state3.mobile,
    isWide: computed(() => !state3.mobile.value),
  }
})

vi.mock('@/stores/session', () => ({
  sessionStore: () => ({ logout: { submit: vi.fn() } }),
}))

vi.mock('@/composables/ventasNav', async () => {
  const { ref } = await import('vue')
  return {
    ventasCompact: ref(false),
    toggleVentasCompact: () => {},
    useVentasNav: () => ({
      primary: ref([]),
      more: ref([]),
      settings: ref([]),
      secondary: ref([]),
      groupOf: () => '',
      badgeFor: () => 0,
      sectionBadge: () => 0,
      isOpen: () => false,
      canClose: () => true,
      toggle: () => {},
    }),
  }
})

vi.mock('@/components/Notifications.vue', () => ({
  __esModule: true,
  default: { render: () => null },
}))

vi.mock('@/utils/listWarmup', () => ({ warmListsAfterFirstRoute: () => {} }))

vi.mock('@/utils/prefetch', async (importOriginal) => ({
  ...(await importOriginal()),
  afterFirstRoute: () => {},
}))

const resources = vi.hoisted(() => ({ cached: null, create: vi.fn() }))

const state4 = vi.hoisted(() => ({ calls: [], replies: {} }))

vi.mock('@/utils/crmCapabilities', () => ({
  hasApp: () => true,
  loadCapabilities: () => Promise.resolve(),
}))

// Mi perfil (/crm/perfil) for every signed-in person, Ventas or not: the name
// and photo from their own User, the password through crm.api.user, theme,
// language and time zone. No login or email is shown.
describe('perfil', () => {
  beforeAll(() => useStubs('perfil'))

  const USER = {
    name: 'karla@example.test',
    first_name: 'Karla',
    last_name: 'Méndez',
    user_image: '',
    language: 'es-MX',
    time_zone: 'America/Mazatlan',
    email: 'karla@example.test',
  }

  describe('rules', () => {
    it('a password says what is missing, in the order it is fixed', () => {
      expect(passwordProblem('', '', '')).toBe('Type your current password.')
      expect(passwordProblem('Old1!aaa', 'Old1!aaa', '')).toBe(
        'The new password must be different from the current one.',
      )
      expect(passwordProblem('Old1!aaa', 'short', '')).toBe(
        'The new password needs at least 8 characters.',
      )
      expect(passwordProblem('Old1!aaa', 'longbutweak', '')).toBe(
        'Mix lowercase, uppercase, a number and a symbol.',
      )
      expect(passwordProblem('Old1!aaa', 'New2@bbbb', 'New2@bbbc')).toBe(
        'The two new passwords do not match.',
      )
      expect(passwordProblem('Old1!aaa', 'New2@bbbb', 'New2@bbbb')).toBe('')
    })

    it('a time zone reads as its clock and city, never its id', () => {
      const now = new Date(2026, 10, 11, 10, 0)
      const label = zoneLabel('America/Mexico_City', now)
      // Mexico's cities as their people write them, accents included.
      expect(label).toMatch(/\(Ciudad de México\)$/)
      expect(zoneLabel('America/Mazatlan', now)).toMatch(/\(Mazatlán\)$/)
      expect(zoneLabel('Europe/Madrid', now)).toMatch(/\(Madrid\)$/)
      expect(label).not.toContain('America/')
      expect(label).not.toContain('_')
      expect(label[0]).toBe(label[0].toUpperCase())
      expect(zoneLabel('')).toBe('')
    })

    it('the shop’s zone and the zones on its clock come first', () => {
      const now = new Date(2026, 10, 11, 10, 0)
      const { suggested, rest } = timezoneGroups(
        [
          'Africa/Abidjan',
          'America/Mexico_City',
          'Europe/Madrid',
          'America/Mazatlan',
        ],
        { shop: 'America/Mazatlan', mine: 'Europe/Madrid', now },
      )
      const ids = suggested.map((row) => row.value)
      expect(ids).toContain('America/Mazatlan')
      expect(ids).toContain('Europe/Madrid')
      expect(ids).not.toContain('Africa/Abidjan')
      expect(rest.map((row) => row.value)).toContain('Africa/Abidjan')
      expect(
        [...suggested, ...rest].every((row) => !row.label.includes('/')),
      ).toBe(true)
    })

    it('a language outside the list reads as its name, never its code', () => {
      expect(languageLabel('pt-BR')).toMatch(/^Portugués/)
      expect(languageLabel('xx-unknown-zz-1')).toBe('Your current language')
    })

    it('the name is what the person typed, never a login', () => {
      expect(nameOf(USER)).toBe('Karla Méndez')
      expect(nameOf({ full_name: 'Karla' })).toBe('Karla')
      expect(nameOf({ name: 'karla@example.test' })).toBe('')
    })
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  // The sheets are async chunks: wait for their first render.
  async function until(find, tries = 100) {
    for (let i = 0; i < tries; i++) {
      const found = find()
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 10))
      await nextTick()
    }
    return find()
  }

  async function mount() {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(Perfil) })
    app.use(memoryRouter())
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    await flush()
  }

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    shellBoot.value = {
      user: { name: USER.name, full_name: 'Karla Méndez', puesto: 'Cajero' },
      modules: {},
    }
    state.call.mockReset()
    state.call.mockImplementation(async (method, args) => {
      if (method === 'frappe.client.get') return { ...USER }
      if (method === 'frappe.client.get_list')
        return [
          { name: 'es-MX', language_name: 'Español (México)' },
          { name: 'en', language_name: 'English' },
        ]
      if (method === 'frappe.core.doctype.user.user.get_timezones')
        return { timezones: ['America/Mazatlan', 'America/Mexico_City'] }
      if (method === 'frappe.client.set_value')
        return { ...USER, ...args.fieldname }
      if (method === 'crm.api.user.change_password') return null
      throw new Error(`unexpected ${method}`)
    })
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    shellBoot.value = null
  })

  describe('the Perfil page', () => {
    it('a cashier without Ventas sees their name and puesto, never their login', async () => {
      await mount()
      expect(state.call).toHaveBeenCalledWith('frappe.client.get', {
        doctype: 'User',
        name: USER.name,
      })
      expect(
        root.querySelector('[data-testid="perfil-nombre-actual"]').textContent,
      ).toContain('Karla Méndez')
      expect(root.textContent).toContain('Cajero')
      expect(root.textContent).not.toContain('karla@example.test')
      expect(root.textContent).toContain('Password')
      expect(root.querySelector('[data-testid="perfil-idioma"]').value).toBe(
        'es-MX',
      )
    })

    it('«Cómo me avisan» is one tap from the profile', async () => {
      await mount()
      const row = root.querySelector('[data-testid="perfil-avisos-row"]')
      expect(row.getAttribute('href')).toMatch(/\/perfil\/avisos$/)
      expect(row.textContent).toContain('How I get notified')
    })

    it('the pencil opens the name sheet and «Guardar nombre» writes only the name', async () => {
      await mount()
      root.querySelector('[data-testid="perfil-editar-nombre"]').click()
      const form = await until(() =>
        document.querySelector('[data-testid="perfil-nombre"]'),
      )
      const [first] = form.querySelectorAll('input')
      first.value = 'Karlita'
      first.dispatchEvent(new Event('input'))
      await nextTick()
      form.dispatchEvent(new Event('submit'))
      await flush()
      expect(state.call).toHaveBeenCalledWith('frappe.client.set_value', {
        doctype: 'User',
        name: USER.name,
        fieldname: { first_name: 'Karlita', last_name: 'Méndez' },
      })
      expect(
        root.querySelector('[data-testid="perfil-nombre-actual"]').textContent,
      ).toContain('Karlita Méndez')
      expect(shellBoot.value.user.full_name).toBe('Karlita Méndez')
    })

    it('the password sheet says what is missing and sends the change', async () => {
      await mount()
      root.querySelector('[data-testid="perfil-password-row"]').click()
      const form = await until(() =>
        document.querySelector('[data-testid="perfil-password"]'),
      )
      expect(
        document.querySelector('[data-testid="perfil-password-hint"]')
          .textContent,
      ).toContain('Type your current password.')
      const [current, next, confirm] = form.querySelectorAll('input')
      for (const [input, value] of [
        [current, 'Old1!aaa'],
        [next, 'New2@bbbb'],
        [confirm, 'New2@bbbb'],
      ]) {
        input.value = value
        input.dispatchEvent(new Event('input'))
      }
      await nextTick()
      form.dispatchEvent(new Event('submit'))
      await flush()
      expect(state.call).toHaveBeenCalledWith('crm.api.user.change_password', {
        old_password: 'Old1!aaa',
        new_password: 'New2@bbbb',
      })
    })

    it('the theme applies at once; a new language saves and reopens Muelle', async () => {
      const reload = vi.fn()
      vi.stubGlobal('location', { ...window.location, reload })
      await mount()
      const dark = [...root.querySelectorAll('[role="radio"]')].find((b) =>
        b.textContent.includes('Dark'),
      )
      dark.click()
      expect(state.theme.value).toBe('dark')
      expect(
        root.querySelector('[data-testid="perfil-guardar-preferencias"]'),
      ).toBeNull()
      const language = root.querySelector('[data-testid="perfil-idioma"]')
      language.value = 'en'
      language.dispatchEvent(new Event('change'))
      await flush()
      root.querySelector('[data-testid="perfil-guardar-preferencias"]').click()
      await flush()
      expect(state.call).toHaveBeenCalledWith('frappe.client.set_value', {
        doctype: 'User',
        name: USER.name,
        fieldname: { language: 'en', time_zone: 'America/Mazatlan' },
      })
      expect(reload).toHaveBeenCalled()
      vi.unstubAllGlobals()
    })

    it('a photo is removed with two taps in place', async () => {
      state.call.mockImplementation(async (method, args) => {
        if (method === 'frappe.client.get')
          return { ...USER, user_image: '/files/karla.jpg' }
        if (method === 'frappe.client.set_value')
          return { ...USER, ...args.fieldname }
        return []
      })
      await mount()
      const remove = () =>
        root.querySelector('[data-testid="perfil-quitar-foto"]')
      remove().click()
      await nextTick()
      expect(remove().textContent.trim()).toBe('Remove')
      expect(state.call).not.toHaveBeenCalledWith(
        'frappe.client.set_value',
        expect.anything(),
      )
      remove().click()
      await flush()
      expect(state.call).toHaveBeenCalledWith('frappe.client.set_value', {
        doctype: 'User',
        name: USER.name,
        fieldname: { user_image: '' },
      })
      expect(remove()).toBeNull()
    })

    it('an armed «Quitar» lets go when focus leaves or after a few seconds', async () => {
      state.call.mockImplementation(async (method) => {
        if (method === 'frappe.client.get')
          return { ...USER, user_image: '/files/karla.jpg' }
        return []
      })
      await mount()
      const remove = () =>
        root.querySelector('[data-testid="perfil-quitar-foto"]')
      remove().click()
      await nextTick()
      await nextTick()
      expect(remove().textContent.trim()).toBe('Remove')
      expect(document.activeElement).toBe(remove())
      remove().dispatchEvent(new Event('blur'))
      await nextTick()
      expect(remove().textContent.trim()).toBe('Remove photo')
      vi.useFakeTimers()
      try {
        remove().click()
        await nextTick()
        expect(remove().textContent.trim()).toBe('Remove')
        vi.advanceTimersByTime(4000)
        await nextTick()
        expect(remove().textContent.trim()).toBe('Remove photo')
      } finally {
        vi.useRealTimers()
      }
      expect(state.call).not.toHaveBeenCalledWith(
        'frappe.client.set_value',
        expect.anything(),
      )
    })

    it('the time zone list names the zones, the shop’s first', async () => {
      await mount()
      const select = root.querySelector('[data-testid="perfil-zona"]')
      expect(select.value).toBe('America/Mazatlan')
      const groups = [...select.querySelectorAll('optgroup')].map((g) =>
        g.getAttribute('label'),
      )
      expect(groups[0]).toBe('Suggested')
      expect(select.textContent).not.toContain('America/')
      expect(select.textContent).toContain('(Mazatlán)')
    })
  })
})

// Mi perfil › Seguridad › «Correo»: changing the address the person signs in
// with (doco's cambio_correo). The row only where doco offers it; the new
// address and the password, then the code mailed to it, then the change,
// followed through doco's guest `progreso` since it signs this browser out;
// «Entrar» at the end, and «Reportar problema» where Muelle's own mail did not
// follow.
describe('perfilCorreo', () => {
  beforeAll(() => useStubs('perfilCorreo'))

  const EMAIL = 'karla@example.test'

  const NEW = 'karla.nueva@correo.test'

  const API = 'doco.docoutils.cambio_correo.api.'

  const CHANGE = {
    offered: true,
    email: EMAIL,
    code_minutes: 15,
    pending: null,
    changing: false,
    billing: null,
  }

  let app, root

  const settle = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const $ = (id) => document.querySelector(`[data-testid="${id}"]`)

  async function type(input, value) {
    input.value = value
    input.dispatchEvent(new Event('input'))
    await nextTick()
  }

  async function tap(id) {
    $(id).click()
    await settle()
  }

  const calls = (method) =>
    state.call.mock.calls.filter(([name]) => name === method)

  function progressAnswers(...answers) {
    return vi.fn(async () => ({
      ok: true,
      json: async () => ({ message: answers.shift() }),
    }))
  }

  async function mountSheet(change = CHANGE, io = {}) {
    const ways = {
      navigate: vi.fn(),
      fetcher: progressAnswers({ state: 'done', billing: 'none' }),
      report: vi.fn(() => true),
      ...io,
    }
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () => h(CorreoSheet, { open: true, change, io: ways }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    await settle()
    return ways
  }

  async function askAndConfirm() {
    await type($('correo-nuevo'), NEW)
    await type($('correo-contrasena'), 'secreta')
    await tap('correo-guardar')
    await type($('correo-codigo'), '042 137')
    await tap('correo-guardar')
  }

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    sessionStorage.clear()
    state.call.mockReset()
    state.call.mockImplementation(async (method) => {
      if (method === `${API}pedir_codigo`)
        return {
          ok: true,
          sent: true,
          email: NEW,
          expires_in: 900,
          code_minutes: 15,
        }
      if (method === `${API}confirmar`)
        return {
          ok: true,
          state: 'changing',
          cambio: 'tok-'.padEnd(32, 'x'),
          email: NEW,
        }
      if (method === `${API}reenviar_codigo`)
        return { ok: true, sent: true, email: NEW, expires_in: 900 }
      throw new Error(`unexpected ${method}`)
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    app?.unmount()
    root?.remove()
    shellBoot.value = null
  })

  describe('what the person reads', () => {
    it('what stops «Enviar código», in the order it is fixed', () => {
      expect(formGap('', '', EMAIL)).toBe('Type the new email.')
      expect(formGap('karla', 'x', EMAIL)).toMatch(/valid email/)
      expect(formGap('Karla <k@x.mx>', 'x', EMAIL)).toMatch(/valid email/)
      expect(formGap(' KARLA@example.test ', 'x', EMAIL)).toMatch(/already/)
      expect(formGap(NEW, '', EMAIL)).toBe('Type your password.')
      expect(formGap(NEW, 'x', EMAIL)).toBe('')
    })

    it('a code is six digits however it is typed', () => {
      expect(codeDigits('042 137')).toBe('042137')
      expect(codeDigits('04-21-37-99')).toBe('042137')
      expect(codeGap('04213')).toMatch(/6 digits/)
      expect(codeGap('042137')).toBe('')
    })

    it('an old address shows masked', () => {
      expect(maskEmail('karla@example.test')).toBe('k•••@example.test')
      expect(maskEmail('')).toBe('•••')
    })

    it('the row says the address, a waiting code or Muelle’s mail', () => {
      expect(rowLine(null)).toBe('')
      expect(rowLine(CHANGE)).toBe(EMAIL)
      // Two lines at most on a 305 px phone: the sheet names the other address.
      expect(rowLine({ ...CHANGE, pending: { email: NEW } })).toBe(
        `${EMAIL}. Your code still needs typing`,
      )
      expect(
        rowLine({ ...CHANGE, billing: { state: 'kept', old: 'k•••@x.mx' } }),
      ).toBe(`${EMAIL}. Muelle still uses your old email`)
      expect(rowLine({ ...CHANGE, changing: true })).toBe(
        'Changing your email…',
      )
    })

    it('a wrong code says how many tries are left', () => {
      expect(triesLine(3)).toBe('3 tries left.')
      expect(triesLine(1)).toBe('1 try left.')
      expect(triesLine(0)).toBe('')
      expect(triesLine(undefined)).toBe('')
      const wrong = { ok: false, reason: 'wrong_code', message: 'Not right.' }
      expect(refusalText({ ...wrong, tries_left: 2 }, 'x')).toBe(
        'Not right. 2 tries left.',
      )
      expect(refusalText(wrong, 'x')).toBe('Not right.')
      // Only a wrong code counts tries; another refusal reads as doco said it.
      expect(
        refusalText(
          { ok: false, reason: 'wait', message: 'Wait.', tries_left: 2 },
          'x',
        ),
      ).toBe('Wait.')
      expect(refusalText(null, 'Fallback.')).toBe('Fallback.')
    })

    it('what happened to Muelle’s mail once the change is done', () => {
      expect(billingLine('synced', EMAIL)).toMatch(/will reach it too/)
      expect(billingLine('kept', EMAIL)).toMatch(
        /still go to k•••@example\.test/,
      )
      expect(billingLine('kept', EMAIL)).not.toContain(EMAIL)
      // Boat has not answered: nothing is said, a team member included.
      expect(billingLine('pending', EMAIL)).toBe('')
      expect(billingLine('none', EMAIL)).toBe('')
    })

    it('the progress read is a GET with the token and no cookie', async () => {
      const fetcher = progressAnswers({ state: 'changing', slow: false })
      expect(await readProgress('a b', fetcher)).toEqual({
        state: 'changing',
        slow: false,
      })
      const [url, options] = fetcher.mock.calls[0]
      expect(url).toBe(`/api/method/${API}progreso?cambio=a%20b`)
      // The session would resume under the old name while the rename runs.
      expect(options.credentials).toBe('omit')
    })

    it('reads often at first, then every ten seconds', () => {
      expect(pollDelay(0)).toBe(POLL_MS)
      expect(pollDelay(POLL_FAST_FOR_MS - 1)).toBe(POLL_MS)
      expect(pollDelay(POLL_FAST_FOR_MS)).toBe(POLL_SLOW_MS)
      // A 30-minute change stays inside doco's 120 reads in 10 minutes.
      let reads = 0
      for (let at = 0; at < 600000; at += pollDelay(at)) reads++
      expect(reads).toBeLessThan(120)
    })

    it('the code line says what is left of the code', () => {
      expect(sentLine(NEW, 900)).toBe(
        `We sent a code to ${NEW}. It expires in 15 minutes.`,
      )
      expect(sentLine(NEW, 120)).toMatch(/expires in 2 minutes/)
      expect(sentLine(NEW, 61)).toMatch(/expires in 2 minutes/)
      expect(sentLine(NEW, 45)).toMatch(/less than a minute/)
      expect(sentLine(NEW, 0)).toMatch(/expired/)
    })
  })

  describe('Cambiar correo', () => {
    it('the address and the password, then the code, then the change', async () => {
      vi.useFakeTimers()
      const io = await mountSheet(CHANGE, {
        fetcher: progressAnswers(
          { state: 'changing', slow: false },
          { state: 'done', billing: 'synced' },
        ),
      })
      expect(document.body.textContent).toContain(`You sign in with ${EMAIL}.`)
      expect($('correo-guardar').disabled).toBe(true)
      await askAndConfirm()
      expect(calls(`${API}pedir_codigo`)[0][1]).toEqual({
        email: NEW,
        password: 'secreta',
      })
      expect(calls(`${API}confirmar`)[0][1]).toEqual({ code: '042137' })
      expect($('correo-cambiando')).not.toBeNull()
      expect($('correo-cambiando').textContent).toContain(
        `When it ends, you sign in with ${NEW} and the same password.`,
      )
      // Nothing to tap while it runs: no actions bar.
      expect($('correo-guardar')).toBeNull()
      expect(document.querySelector('[role="dialog"] button')).toBeNull()
      expect(sessionStorage.getItem(PROGRESS_KEY)).toMatch(/^tok-/)

      await vi.advanceTimersByTimeAsync(POLL_MS)
      await settle()
      expect($('correo-cambiando')).not.toBeNull()
      await vi.advanceTimersByTimeAsync(POLL_MS)
      await settle()
      expect($('correo-listo').textContent).toContain(
        `Done. You now sign in with ${NEW}.`,
      )
      expect($('correo-listo').textContent).toMatch(/will reach it too/)
      expect(sessionStorage.getItem(PROGRESS_KEY)).toBeNull()
      expect(io.fetcher.mock.calls[0][0]).toContain('cambio=tok-')
      await tap('correo-entrar')
      expect(io.navigate).toHaveBeenCalledWith(SIGN_IN_URL)
    })

    it('doco’s refusal shows under the fields, in its words', async () => {
      state.call.mockImplementation(async () => ({
        ok: false,
        reason: 'wrong_password',
        message: 'That password is not right. Type it again.',
      }))
      await mountSheet()
      await type($('correo-nuevo'), NEW)
      await type($('correo-contrasena'), 'otra')
      await tap('correo-guardar')
      expect($('correo-error').textContent).toBe(
        'That password is not right. Type it again.',
      )
      expect($('correo-nuevo')).not.toBeNull()
      expect($('correo-codigo')).toBeNull()
    })

    it('a wrong code clears the field and keeps the sheet on the code', async () => {
      state.call.mockImplementation(async (method) =>
        method === `${API}confirmar`
          ? {
              ok: false,
              reason: 'wrong_code',
              message: 'The code is not right. Check it and try again.',
              tries_left: 3,
            }
          : { ok: true, sent: true, email: NEW, expires_in: 900 },
      )
      await mountSheet()
      await askAndConfirm()
      expect($('correo-error').textContent).toBe(
        'The code is not right. Check it and try again. 3 tries left.',
      )
      expect($('correo-codigo').value).toBe('')
      expect(sessionStorage.getItem(PROGRESS_KEY)).toBeNull()
      // The refusal sits right under the code, before «Enviar otro código».
      const order = [...document.querySelectorAll('[data-testid]')].map((el) =>
        el.getAttribute('data-testid'),
      )
      expect(order.indexOf('correo-codigo')).toBeLessThan(
        order.indexOf('correo-error'),
      )
      expect(order.indexOf('correo-error')).toBeLessThan(
        order.indexOf('correo-reenviar'),
      )
    })

    it('a slow change can be closed from its own button', async () => {
      vi.useFakeTimers()
      await mountSheet(CHANGE, {
        fetcher: progressAnswers({ state: 'changing', slow: true }),
      })
      await askAndConfirm()
      expect($('correo-cerrar')).toBeNull()
      await vi.advanceTimersByTimeAsync(POLL_MS)
      await settle()
      expect($('correo-cambiando').textContent).toMatch(/longer than usual/)
      expect($('correo-cerrar')).not.toBeNull()
    })

    it('Enter in the form sends the code', async () => {
      await mountSheet()
      await type($('correo-nuevo'), NEW)
      await type($('correo-contrasena'), 'secreta')
      const submit = $('correo-guardar')
      expect(submit.getAttribute('type')).toBe('submit')
      expect(submit.getAttribute('form')).toBe('perfil-correo')
      document
        .getElementById('perfil-correo')
        .dispatchEvent(new Event('submit', { cancelable: true }))
      await settle()
      expect(calls(`${API}pedir_codigo`)).toHaveLength(1)
      expect($('correo-codigo')).not.toBeNull()
      // On the code, the button confirms by its own tap.
      expect($('correo-guardar').getAttribute('type')).toBe('button')
    })

    it('a request reopened later says what is left of its code', async () => {
      await mountSheet({ ...CHANGE, pending: { email: NEW, expires_in: 110 } })
      expect($('correo-enviado').textContent).toBe(
        `We sent a code to ${NEW}. It expires in 2 minutes.`,
      )
    })

    it('a request still waiting opens on its code', async () => {
      await mountSheet({ ...CHANGE, pending: { email: NEW, expires_in: 0 } })
      expect($('correo-enviado').textContent).toMatch(/expired/)
      await tap('correo-reenviar')
      expect(calls(`${API}reenviar_codigo`)).toHaveLength(1)
      expect($('correo-enviado').textContent).toBe(
        `We sent a code to ${NEW}. It expires in 15 minutes.`,
      )
    })

    it('a change that fails says the old address still works and offers a report', async () => {
      vi.useFakeTimers()
      const answer = state.call.getMockImplementation()
      state.call.mockImplementation(async (method, ...rest) =>
        method === `${API}estado` ? CHANGE : answer(method, ...rest),
      )
      const io = await mountSheet(CHANGE, {
        fetcher: progressAnswers({ state: 'failed' }),
      })
      await askAndConfirm()
      await vi.advanceTimersByTimeAsync(POLL_MS)
      await settle()
      expect($('correo-fallo').textContent).toContain(
        `You still sign in with ${EMAIL}.`,
      )
      expect($('correo-fallo-sesion')).toBeNull()
      await tap('correo-fallo-reportar')
      expect(io.report).toHaveBeenCalledWith(
        'I could not change the email I sign in with.',
      )
    })

    it('a change that fails after signing this browser out offers «Entrar»', async () => {
      vi.useFakeTimers()
      // The job ends every session before it renames: the profile read is refused.
      const io = await mountSheet(CHANGE, {
        fetcher: progressAnswers({ state: 'failed' }),
      })
      await askAndConfirm()
      await vi.advanceTimersByTimeAsync(POLL_MS)
      await settle()
      expect($('correo-fallo').textContent).toContain(
        `You still sign in with ${EMAIL}.`,
      )
      expect($('correo-fallo-sesion').textContent).toBe(
        'Your session ended. Sign in again with that email.',
      )
      expect($('correo-fallo-reportar')).toBeNull()
      await tap('correo-entrar')
      expect(io.navigate).toHaveBeenCalledWith(SIGN_IN_URL)
      expect(io.report).not.toHaveBeenCalled()
    })

    it('Muelle’s mail that did not follow is said, with «Reportar problema»', async () => {
      const io = await mountSheet({
        ...CHANGE,
        billing: { state: 'kept', old: 'k•••@viejo.test' },
      })
      expect($('correo-facturas').textContent).toContain(
        'Muelle’s invoices and notices still go to k•••@viejo.test.',
      )
      await tap('correo-reportar')
      expect(io.report).toHaveBeenCalledWith(
        expect.stringMatching(/still go to my old email/),
      )
    })
  })

  describe('the «Correo» row in Mi perfil', () => {
    let emailChange
    beforeEach(() => {
      shellBoot.value = {
        user: { name: EMAIL, full_name: 'Karla Méndez', puesto: 'Dueño' },
        modules: {},
      }
      state.call.mockImplementation(async (method) => {
        if (method === 'frappe.client.get')
          return { name: EMAIL, first_name: 'Karla', email: EMAIL }
        if (method === 'frappe.client.get_list') return []
        if (method === 'frappe.core.doctype.user.user.get_timezones')
          return { timezones: [] }
        if (method === 'doco.docoutils.two_step.api.seguridad')
          return { two_step: null, sessions: null, email_change: emailChange }
        throw new Error(`unexpected ${method}`)
      })
    })

    async function mountPerfil() {
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(Perfil) })
      app.use(memoryRouter())
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.mount(root)
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        await nextTick()
      }
    }

    it('is not there where doco does not offer it', async () => {
      emailChange = null
      await mountPerfil()
      expect($('perfil-password-row')).not.toBeNull()
      expect($('perfil-correo-row')).toBeNull()
    })

    it('shows the address and opens «Cambiar correo»', async () => {
      emailChange = CHANGE
      await mountPerfil()
      expect($('perfil-correo-row').textContent).toContain(EMAIL)
      $('perfil-correo-row').click()
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        await nextTick()
      }
      expect($('correo-sheet')).not.toBeNull()
      expect($('correo-nuevo')).not.toBeNull()
    })
  })
})

// Mi perfil › Seguridad past the password: two-step verification (doco's
// two_step: Activar, the key for the app, the first code with the password,
// the recovery codes once; turning it off asks for the password and a code)
// and the devices signed in (sign out one, or all the others, two taps each).
// No login, email or session id is shown.
describe('perfilSeguridad', () => {
  beforeAll(() => useStubs('perfilSeguridad'))

  const EMAIL = 'karla@example.test'

  const API = 'doco.docoutils.two_step.api.'

  const USER = {
    name: EMAIL,
    first_name: 'Karla',
    last_name: 'Méndez',
    language: 'es-MX',
    time_zone: 'America/Mazatlan',
    email: EMAIL,
  }

  const OFF = {
    offered: true,
    on: false,
    enrolled: false,
    asked: false,
    required: false,
    codes_left: 0,
    since: null,
  }

  const ON = {
    ...OFF,
    on: true,
    enrolled: true,
    asked: true,
    codes_left: 10,
    since: '2026-11-11 10:00:00',
  }

  const CODES = Array.from({ length: 10 }, (_, i) => `AB${i}DE-FG${i}JK`)

  const SESSIONS = [
    {
      id: 'aaa',
      device: 'Safari en iPhone',
      kind: 'phone',
      current: true,
      support: false,
      last_active: '2026-11-11 10:00:00',
      started: '2026-11-10 09:00:00',
    },
    {
      id: 'bbb',
      device: 'Chrome en Windows',
      kind: 'computer',
      current: false,
      support: false,
      last_active: '2026-11-11 09:00:00',
      started: '2026-11-09 09:00:00',
    },
  ]

  let twoStep

  function answer(method, args) {
    if (method === 'frappe.client.get') return { ...USER }
    if (method === 'frappe.client.get_list') return []
    if (method === 'frappe.core.doctype.user.user.get_timezones')
      return { timezones: [] }
    if (method === `${API}seguridad`)
      return {
        two_step: twoStep,
        sessions: { count: 2, current_kind: 'phone' },
      }
    if (method === `${API}empezar`)
      return {
        uri: 'otpauth://totp/Tienda:karla?secret=PLACEHOLDER&issuer=Tienda',
        qr: 'data:image/svg+xml;base64,AAAA',
        key: 'ABCD EFGH IJKL MNOP',
        issuer: 'Tienda',
        expires_in: 600,
      }
    if (method === `${API}confirmar`) {
      twoStep = ON
      return { codes: CODES, status: ON }
    }
    if (method === `${API}desactivar`) {
      twoStep = OFF
      return { status: OFF }
    }
    if (method === 'doco.docoutils.sesiones.sesiones')
      return { sessions: SESSIONS, trusted_devices: 0 }
    if (method === 'doco.docoutils.sesiones.cerrar_otras')
      return {
        closed: 1,
        sesiones: { sessions: [SESSIONS[0]], trusted_devices: 0 },
      }
    if (method === 'frappe.core.doctype.user.user.clear_session') return null
    if (method === 'crm.api.user.change_password') return null
    throw new Error(`unexpected ${method} ${JSON.stringify(args)}`)
  }

  let app, root

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function until(find, tries = 100) {
    for (let i = 0; i < tries; i++) {
      const found = find()
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 10))
      await nextTick()
    }
    return find()
  }

  const $ = (id) => document.querySelector(`[data-testid="${id}"]`)

  async function type(input, value) {
    input.value = value
    input.dispatchEvent(new Event('input'))
    await nextTick()
  }

  async function mount() {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(Perfil) })
    app.use(memoryRouter())
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    await flush()
  }

  const calls = (method) =>
    state.call.mock.calls.filter(([name]) => name === method)

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    shellBoot.value = {
      user: { name: EMAIL, full_name: 'Karla Méndez', puesto: 'Dueño' },
      modules: {},
    }
    twoStep = OFF
    toast.success.mockClear()
    toast.error.mockClear()
    state.call.mockReset()
    state.call.mockImplementation(async (method, args) => answer(method, args))
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    shellBoot.value = null
  })

  describe('what the rows say', () => {
    it('two-step: off, on with its codes, on with none left', () => {
      expect(twoStepLine(OFF)).toMatch(/^Off\./)
      expect(twoStepLine(ON)).toBe('On. 10 recovery codes left.')
      expect(twoStepLine({ ...ON, codes_left: 1 })).toBe(
        'On. 1 recovery code left.',
      )
      expect(twoStepLine({ ...ON, codes_left: 0 })).toMatch(/make new ones/)
      expect(twoStepLine({ ...ON, asked: false })).toMatch(/not asking/)
    })

    it('devices: only this one, or how many', () => {
      expect(sessionsLine({ count: 1 })).toBe('Only this device')
      expect(sessionsLine({ count: 3 })).toBe('3 devices, this one included')
    })

    it('the codes file names the shop and says each code works once', () => {
      const text = codesText(['ABCDE-FGHJK'], 'Tienda')
      expect(text).toContain('Recovery codes for Tienda')
      expect(text).toContain('ABCDE-FGHJK')
      expect(text).toContain('works once')
    })
  })

  describe('Seguridad', () => {
    it('without doco the rows stay hidden', async () => {
      state.call.mockImplementation(async (method, args) => {
        if (method === `${API}seguridad`) throw new Error('no such method')
        return answer(method, args)
      })
      await mount()
      expect(
        root.querySelector('[data-testid="perfil-password-row"]'),
      ).not.toBe(null)
      expect(root.querySelector('[data-testid="perfil-dos-pasos-row"]')).toBe(
        null,
      )
      expect(root.querySelector('[data-testid="perfil-sesiones-row"]')).toBe(
        null,
      )
    })

    it('where it is not offered only the devices row shows', async () => {
      twoStep = null
      await mount()
      expect(root.querySelector('[data-testid="perfil-dos-pasos-row"]')).toBe(
        null,
      )
      expect(
        root.querySelector('[data-testid="perfil-sesiones-row"]').textContent,
      ).toContain('2 devices, this one included')
    })

    it('a shared demo login gets no devices row', async () => {
      // doco answers sessions: null there: the other sessions are other visitors'.
      twoStep = null
      state.call.mockImplementation(async (method, args) =>
        method === `${API}seguridad`
          ? { two_step: null, sessions: null }
          : answer(method, args),
      )
      await mount()
      expect(
        root.querySelector('[data-testid="perfil-password-row"]'),
      ).not.toBe(null)
      expect(root.querySelector('[data-testid="perfil-sesiones-row"]')).toBe(
        null,
      )
    })

    it('turning it on: Activar, the key, the code with the password, the codes once', async () => {
      await mount()
      root.querySelector('[data-testid="perfil-dos-pasos-row"]').click()
      const turnOn = await until(() => $('dos-pasos-activar'))
      expect(calls(`${API}empezar`)).toHaveLength(0)
      turnOn.click()
      await until(() => $('dos-pasos-clave'))
      expect(calls(`${API}empezar`)).toHaveLength(1)
      expect($('dos-pasos-llave').textContent).toContain('ABCD EFGH IJKL MNOP')
      expect($('dos-pasos-qr').getAttribute('src')).toMatch(/^data:image\/svg/)
      $('dos-pasos-siguiente').click()
      await until(() => $('dos-pasos-form'))
      expect($('dos-pasos-falta').textContent).toContain('6 digits')
      expect($('dos-pasos-enviar').disabled).toBe(true)
      await type($('dos-pasos-codigo'), '123 456')
      await type($('dos-pasos-password'), 'Secreto1!')
      expect($('dos-pasos-enviar').disabled).toBe(false)
      $('dos-pasos-form').dispatchEvent(new Event('submit'))
      await until(() => $('dos-pasos-codigos'))
      expect(calls(`${API}confirmar`)[0][1]).toEqual({
        code: '123 456',
        password: 'Secreto1!',
      })
      const shown = $('dos-pasos-codigos').textContent
      for (const code of CODES) expect(shown).toContain(code)
      // Said in the sheet: a toast would sit over its actions on the phone.
      expect($('dos-pasos-hecho').textContent).toContain(
        'Two-step verification is on',
      )
      expect(toast.success).not.toHaveBeenCalled()
      // The other device can be signed out from here.
      $('dos-pasos-cerrar-otras').click()
      await flush()
      expect(calls('doco.docoutils.sesiones.cerrar_otras')).toHaveLength(1)
      expect($('dos-pasos-otras').textContent).toContain('signed out')
      $('dos-pasos-listo').click()
      await flush()
      expect($('dos-pasos-codigos')).toBe(null)
      expect(
        root.querySelector('[data-testid="perfil-dos-pasos-row"]').textContent,
      ).toContain('On. 10 recovery codes left.')
      expect(document.body.textContent).not.toContain(EMAIL)
    })

    it('turning it off asks for the password and a code', async () => {
      twoStep = ON
      await mount()
      root.querySelector('[data-testid="perfil-dos-pasos-row"]').click()
      await until(() => $('dos-pasos-activa'))
      expect($('dos-pasos-quedan').textContent).toContain('10 recovery codes')
      $('dos-pasos-desactivar').click()
      await until(() => $('dos-pasos-form'))
      expect($('dos-pasos-que-pasa').textContent).toContain(
        'signing in asks only for your password',
      )
      await type($('dos-pasos-codigo'), 'abcde-fghjk')
      await type($('dos-pasos-password'), 'Secreto1!')
      $('dos-pasos-form').dispatchEvent(new Event('submit'))
      await flush()
      expect(calls(`${API}desactivar`)[0][1]).toEqual({
        password: 'Secreto1!',
        code: 'abcde-fghjk',
      })
      expect($('dos-pasos-form')).toBe(null)
    })

    it('a refusal stays in the sheet with the server’s words', async () => {
      state.call.mockImplementation(async (method, args) => {
        if (method === `${API}confirmar`) {
          const error = new Error(`${API}confirmar ValidationError`)
          error.messages = ['That code did not match.']
          throw error
        }
        return answer(method, args)
      })
      await mount()
      root.querySelector('[data-testid="perfil-dos-pasos-row"]').click()
      ;(await until(() => $('dos-pasos-activar'))).click()
      ;(await until(() => $('dos-pasos-siguiente'))).click()
      await until(() => $('dos-pasos-form'))
      await type($('dos-pasos-codigo'), '000000')
      await type($('dos-pasos-password'), 'Secreto1!')
      const clockTip = 'set the time on your phone to automatic'
      expect($('dos-pasos-form').textContent).toContain(clockTip)
      $('dos-pasos-form').dispatchEvent(new Event('submit'))
      await flush()
      expect($('dos-pasos-problema').textContent).toContain(
        'That code did not match.',
      )
      // The refusal says it; the tip under the field does not repeat it.
      expect($('dos-pasos-form').textContent).not.toContain(clockTip)
      expect($('dos-pasos-codigos')).toBe(null)
    })

    it('copying the key says so on the button, not in a toast', async () => {
      const writeText = vi.fn(async () => {})
      const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      })
      try {
        await mount()
        root.querySelector('[data-testid="perfil-dos-pasos-row"]').click()
        ;(await until(() => $('dos-pasos-activar'))).click()
        const copy = await until(() => $('dos-pasos-copiar-clave'))
        expect(copy.textContent).toContain('Copy key')
        copy.click()
        await flush()
        expect(writeText).toHaveBeenCalledWith('ABCDEFGHIJKLMNOP')
        expect($('dos-pasos-copiar-clave').textContent).toContain('Key copied')
        expect(toast.success).not.toHaveBeenCalled()
      } finally {
        if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard)
        else delete navigator.clipboard
      }
    })

    it('devices: this one first and never signed out from here; another with two taps', async () => {
      await mount()
      root.querySelector('[data-testid="perfil-sesiones-row"]').click()
      await until(() => $('sesiones-lista'))
      const rows = [...document.querySelectorAll('[data-testid="sesion"]')]
      expect(rows[0].textContent).toContain('This device')
      expect(rows[0].querySelector('[data-testid="sesion-cerrar"]')).toBe(null)
      const signOut = rows[1].querySelector('[data-testid="sesion-cerrar"]')
      signOut.click()
      await nextTick()
      expect(calls('frappe.core.doctype.user.user.clear_session')).toHaveLength(
        0,
      )
      expect(signOut.textContent).toContain('Yes, sign out')
      signOut.click()
      await flush()
      expect(
        calls('frappe.core.doctype.user.user.clear_session')[0][1],
      ).toEqual({
        sid_hash: 'bbb',
      })
      expect(document.querySelectorAll('[data-testid="sesion"]')).toHaveLength(
        1,
      )
      expect(document.body.textContent).not.toContain(EMAIL)
    })

    it('all the other devices sign out with two taps', async () => {
      await mount()
      root.querySelector('[data-testid="perfil-sesiones-row"]').click()
      const all = await until(() => $('sesiones-cerrar-otras'))
      all.click()
      await nextTick()
      expect(calls('doco.docoutils.sesiones.cerrar_otras')).toHaveLength(0)
      $('sesiones-cerrar-otras').click()
      await flush()
      expect(calls('doco.docoutils.sesiones.cerrar_otras')).toHaveLength(1)
      expect(document.querySelectorAll('[data-testid="sesion"]')).toHaveLength(
        1,
      )
      expect($('sesiones-aviso').textContent).toContain(
        'Signed out of 1 other device',
      )
      expect($('sesiones-cerrar-otras')).toBe(null)
    })

    it('a new password can also sign out the other devices', async () => {
      await mount()
      root.querySelector('[data-testid="perfil-password-row"]').click()
      const form = await until(() =>
        document.querySelector('[data-testid="perfil-password"]'),
      )
      const [current, next, confirm] = form.querySelectorAll(
        'input[type="password"]',
      )
      await type(current, 'Old1!aaa')
      await type(next, 'New2@bbbb')
      await type(confirm, 'New2@bbbb')
      const box = $('perfil-password-cerrar-otras')
      box.checked = true
      box.dispatchEvent(new Event('change'))
      await nextTick()
      form.dispatchEvent(new Event('submit'))
      await flush()
      expect(calls('crm.api.user.change_password')[0][1]).toEqual({
        old_password: 'Old1!aaa',
        new_password: 'New2@bbbb',
        logout_others: 1,
      })
    })
  })
})

describe('personalizar', () => {
  beforeAll(() => useStubs('personalizar'))

  const META = [
    { fieldname: 'customer_name', label: 'Nombre', fieldtype: 'Data' },
    {
      fieldname: 'pz_como_nos_conocis_1a2b',
      label: '¿Cómo nos conociste?',
      fieldtype: 'Select',
      options: '\nFacebook\nRecomendación\nPasaba por aquí',
      group: 'extra',
      kind: 'list',
    },
    {
      fieldname: 'pz_mayoreo_3c4d',
      label: 'Mayoreo',
      fieldtype: 'Check',
      group: 'extra',
      kind: 'check',
    },
    {
      fieldname: 'pz_visitas_5e6f',
      label: 'Visitas',
      fieldtype: 'Float',
      group: 'extra',
      kind: 'number',
    },
    {
      fieldname: 'pz_cliente_desde_7a8b',
      label: 'Cliente desde',
      fieldtype: 'Date',
      group: 'extra',
      kind: 'date',
    },
    {
      fieldname: 'pz_nota_9c0d',
      label: 'Nota',
      fieldtype: 'Data',
      group: 'extra',
      kind: 'text',
    },
  ]

  function record(fields = {}, version = 'v1') {
    return {
      source: 'customer',
      doctype: 'Customer',
      name: 'Ana López',
      title: 'Ana López',
      modified: version,
      capabilities: { read: true, write: true },
      editor_meta: { fields: META },
      fields: {
        customer_name: 'Ana López',
        pz_como_nos_conocis_1a2b: 'Facebook',
        pz_mayoreo_3c4d: 1,
        pz_visitas_5e6f: 12,
        pz_cliente_desde_7a8b: '2026-01-10',
        pz_nota_9c0d: null,
        ...fields,
      },
    }
  }

  class Refusal {
    constructor(guard, exc = 'ValidationError') {
      this.body = {
        exc_type: exc,
        _server_messages: JSON.stringify([
          JSON.stringify({ message: guard.message }),
        ]),
        guard,
      }
    }
  }

  function api(handlers) {
    state2.call.mockImplementation(async (method, args) => {
      const name = method.split('.').pop()
      const handler = handlers[name]
      if (!handler) throw new Error(`unexpected ${method}`)
      return handler(args)
    })
    globalThis.fetch = vi.fn(async (url, options) => {
      const method = url.replace('/api/method/', '')
      try {
        const message = await state2.call(method, JSON.parse(options.body))
        return { ok: true, status: 200, json: async () => ({ message }) }
      } catch (error) {
        if (!(error instanceof Refusal)) throw error
        return { ok: false, status: 417, json: async () => error.body }
      }
    })
  }

  const calls = (name) =>
    state2.call.mock.calls.filter(([m]) => m.split('.').pop() === name)

  let app, root, events

  async function settle() {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount(component, props) {
    root = document.createElement('div')
    document.body.append(root)
    events = []
    const listeners = Object.fromEntries(
      [
        'saved',
        'defined',
        'reload',
        'requested',
        'use-field',
        'open-section',
        'open-fields',
        'cancel',
      ].map((name) => [
        `on${name.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase())}`,
        (value) => events.push([name, value]),
      ]),
    )
    const host = { props: { ...props } }
    app = createApp({
      data: () => host,
      render() {
        return h(component, { ...this.props, ...listeners })
      },
    })
    app.component('Button', Button)
    app.component('Dialog', Dialog)
    app.component('FormControl', FormControl)
    app.config.globalProperties.__ = globalThis.__
    const vm = app.mount(root)
    await settle()
    return vm
  }

  function unmount() {
    app?.unmount()
    root?.remove()
    app = root = null
  }

  const q = (selector) => root.querySelector(selector)

  const qa = (selector) => [...root.querySelectorAll(selector)]

  async function click(selector) {
    q(selector).click()
    await settle()
  }

  async function type(selector, value) {
    const input = q(selector)
    input.value = value
    input.dispatchEvent(new Event('input'))
    await settle()
  }

  beforeEach(() => {
    state2.call.mockReset()
    globalThis.window.__ = globalThis.__
    globalThis.window.lang = 'es-MX'
    window.sessionStorage?.clear?.()
    window.localStorage?.clear?.()
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      value: { writeText: vi.fn(async () => {}) },
      configurable: true,
    })
  })

  afterEach(unmount)

  describe('extra field helpers', () => {
    it('splits «Datos» from «Más datos» by the server group', () => {
      expect(coreFields(META).map((f) => f.fieldname)).toEqual([
        'customer_name',
      ])
      expect(extraFields(META)).toHaveLength(5)
    })

    it('turns one filter row into Contactos clauses per kind', () => {
      const [list, check, number, date, text] = extraFields(META)
      expect(extraClauses(list, { value: 'Recomendación' })).toEqual([
        ['pz_como_nos_conocis_1a2b', '=', 'Recomendación'],
      ])
      expect(extraClauses(check, { value: '0' })).toEqual([
        ['pz_mayoreo_3c4d', '=', 0],
      ])
      expect(extraClauses(number, { from: '10', to: '' })).toEqual([
        ['pz_visitas_5e6f', '>=', 10],
      ])
      expect(
        extraClauses(date, { from: '2026-01-01', to: '2026-02-01' }),
      ).toEqual([
        ['pz_cliente_desde_7a8b', '>=', '2026-01-01'],
        ['pz_cliente_desde_7a8b', '<=', '2026-02-01'],
      ])
      expect(extraClauses(text, { value: ' 50%_off ' })).toEqual([
        ['pz_nota_9c0d', 'like', '%50\\%\\_off%'],
      ])
      expect(extraClauses(list, { value: '' })).toEqual([])
      expect(isExtraClause(['pz_mayoreo_3c4d', '=', 1])).toBe(true)
      expect(isExtraClause(['customer_name', '=', 'x'])).toBe(false)
    })

    it('labels the chips like the record reads', () => {
      const boot = [
        { fieldname: 'pz_talla_1', label: 'Talla', kind: 'list' },
        { fieldname: 'pz_visitas_2', label: 'Visitas', kind: 'number' },
        { fieldname: 'pz_nota_3', label: 'Nota', kind: 'text' },
      ]
      expect(clauseLabel(['pz_talla_1', '=', 'M'], boot)).toBe('Talla: M')
      expect(clauseLabel(['pz_visitas_2', '>=', 10], boot, 'en')).toBe(
        'Visitas from 10',
      )
      expect(clauseLabel(['pz_nota_3', 'like', '%azul%'], boot)).toBe(
        'Nota contains «azul»',
      )
      expect(clauseLabel(['pz_gone_4', '=', 'x'], boot)).toBe(
        'Retired field: x',
      )
    })

    it('sends what the native type stores', () => {
      const [list, check, number, date, text] = extraFields(META)
      expect(extraPayloadValue(check, true)).toBe(1)
      expect(extraPayloadValue(check, 0)).toBe(0)
      expect(extraPayloadValue(number, '')).toBe(0)
      expect(extraPayloadValue(number, '12.5')).toBe(12.5)
      expect(extraPayloadValue(number, 'doce')).toBe('doce')
      expect(extraPayloadValue(date, '')).toBe(null)
      expect(extraPayloadValue(list, '')).toBe('')
      expect(extraPayloadValue(text, '  hola ')).toBe('hola')
      expect(extraDisplay(check, 0)).toBe('No')
      expect(extraDisplay(text, null)).toBe('No data')
    })

    it('puts a section a saved order does not list yet last', () => {
      const order = ['identity', 'followups', 'notes']
      expect(sectionPosition(order, 'notes')).toBe(2)
      expect(sectionPosition(order, 'extra')).toBe(4)
      expect(sectionPosition(undefined, 'extra')).toBe(1)
    })

    it('offers «Más datos» in the order a manager saves only when the server knows it', () => {
      const fields = { fields: { define: false, limit: 15 } }
      // An order saved before «Más datos» shows it last, ready to move.
      expect(
        sectionOrderFor({ section_order: ['identity', 'notes'] }, fields),
      ).toEqual(['identity', 'notes', 'extra'])
      expect(
        sectionOrderFor({ section_order: ['extra', 'identity'] }, fields),
      ).toEqual(['extra', 'identity'])
      // A Contactos server without extra fields (older doco) would refuse «extra» on save.
      expect(
        sectionOrderFor({ section_order: ['identity', 'notes'] }, {}),
      ).toEqual(['identity', 'notes'])
      expect(sectionOrderFor(undefined, undefined)).toEqual([
        'identity',
        'followups',
        'notes',
        'addresses',
        'relations',
        'activity',
      ])
      // The saved order is never changed in place.
      const saved = { section_order: ['identity'] }
      sectionOrderFor(saved, fields)
      expect(saved.section_order).toEqual(['identity'])
    })

    it('a person opens their client account extra details and comes back', () => {
      const person = { source: 'contact', name: 'CONT-7', title: 'Laura Pérez' }
      expect(accountExtraRoute(person, 'Laura Pérez', 2)).toEqual({
        name: 'Contacto',
        params: { source: 'customer', name: 'Laura Pérez' },
        query: {
          return_to: '/crm/contactos/contact/CONT-7',
          return_label: 'Laura Pérez',
        },
      })
      expect(accountExtraRoute(person, 'Laura Pérez', 0)).toBeNull()
      expect(accountExtraRoute(person, '', 2)).toBeNull()
      expect(
        accountExtraRoute({ source: 'customer', name: 'Laura Pérez' }, 'x', 2),
      ).toBeNull()
    })

    it('builds a request the owner can read', () => {
      expect(
        requestText({ label: 'Talla', kind: 'list', record: 'Ana López' }),
      ).toBe(
        'Please add the extra field «Talla · List» for clientes. I need it for Ana López.',
      )
    })
  })

  describe('«Más datos» on a cliente', () => {
    it('shows each kind and fills a value through save_record', async () => {
      let saved = null
      api({
        save_record: ({ payload }) => {
          saved = payload
          return record({ pz_nota_9c0d: 'Le gusta azul' }, 'v2')
        },
      })
      await mount(ExtraFieldsPanel, {
        record: record(),
        capabilities: { fields: { define: false }, manager: false },
      })
      const values = qa('.c-extra-item').map((li) => li.textContent.trim())
      expect(values[0]).toContain('Facebook')
      expect(values[1]).toContain('Yes')
      expect(values[2]).toContain('12')
      expect(values[4]).toContain('No data')
      // A Cajero fills values but never adds fields.
      expect(q('[data-act="add-field"]')).toBeNull()
      expect(q('[data-act="ask-owner"]')).not.toBeNull()
      await click('[data-field="pz_nota_9c0d"] [data-act="edit-extra"]')
      await type(
        '[data-field="pz_nota_9c0d"] [data-input="value"] input',
        'Le gusta azul',
      )
      await click('[data-act="save-extra"]')
      expect(saved).toEqual({
        source: 'customer',
        name: 'Ana López',
        modified: 'v1',
        fields: { pz_nota_9c0d: 'Le gusta azul' },
        baseline: { pz_nota_9c0d: null },
      })
      expect(calls('save_record')[0][1].request_id).toBeTruthy()
      expect(events.find(([name]) => name === 'saved')[1].modified).toBe('v2')
      expect(q('[data-editing]')).toBeNull()
    })

    it('a stale version compares and keeps the typed value', async () => {
      const attempts = []
      api({
        save_record: ({ payload }) => {
          attempts.push(payload)
          if (attempts.length === 1)
            throw new Refusal(
              {
                code: 'conflict',
                message: 'Alguien cambió estos datos.',
                actions: [{ label: 'Comparar cambios', kind: 'call' }],
                retry_context: {},
              },
              'TimestampMismatchError',
            )
          return record({ pz_visitas_5e6f: 20 }, 'v3')
        },
        get_record: () => record({ pz_visitas_5e6f: 15 }, 'v2'),
      })
      await mount(ExtraFieldsPanel, {
        record: record(),
        capabilities: { fields: { define: true } },
      })
      await click('[data-field="pz_visitas_5e6f"] [data-act="edit-extra"]')
      await type(
        '[data-field="pz_visitas_5e6f"] [data-input="value"] input',
        '20',
      )
      await click('[data-act="save-extra"]')
      const compare = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Comparar cambios'),
      )
      compare.click()
      await settle()
      expect(q('[data-compare="extra"]').textContent).toContain('15')
      expect(
        q('[data-field="pz_visitas_5e6f"] [data-input="value"] input').value,
      ).toBe('20')
      const keep = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Keep mine'),
      )
      keep.click()
      await settle()
      expect(attempts[1]).toMatchObject({
        modified: 'v2',
        fields: { pz_visitas_5e6f: 20 },
        baseline: { pz_visitas_5e6f: 15 },
      })
    })

    it('a field the owner is still adding keeps the typed value and «Reintentar» sends the same request', async () => {
      const attempts = []
      api({
        save_record: (args) => {
          attempts.push(args)
          if (attempts.length === 1)
            throw new Refusal(
              {
                code: 'field_not_ready',
                message:
                  'Un campo que el dueño está agregando a clientes aún no está listo.',
                actions: [{ label: 'Reintentar', kind: 'retry' }],
                retry_context: { doctype: 'Customer' },
              },
              'FieldNotReadyError',
            )
          return record({ pz_nota_9c0d: 'Le gusta azul' }, 'v2')
        },
      })
      await mount(ExtraFieldsPanel, {
        record: record(),
        capabilities: { fields: { define: false }, manager: false },
      })
      await click('[data-field="pz_nota_9c0d"] [data-act="edit-extra"]')
      await type(
        '[data-field="pz_nota_9c0d"] [data-input="value"] input',
        'Le gusta azul',
      )
      await click('[data-act="save-extra"]')
      const alert = q('[role="alert"]')
      expect(alert.textContent).toContain('aún no está listo')
      expect(
        q('[data-field="pz_nota_9c0d"] [data-input="value"] input').value,
      ).toBe('Le gusta azul')
      const retry = [...alert.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Reintentar'),
      )
      retry.click()
      await settle()
      expect(attempts).toHaveLength(2)
      expect(attempts[1].request_id).toBe(attempts[0].request_id)
      expect(attempts[1].payload).toEqual(attempts[0].payload)
      expect(events.find(([name]) => name === 'saved')[1].modified).toBe('v2')
      expect(q('[data-editing]')).toBeNull()
    })

    it('the owner adds a field and comes back to it open, ready to fill', async () => {
      api({
        define_field: (args) => ({
          field: {
            fieldname: 'pz_talla_aa11',
            label: args.label,
            kind: args.kind,
            options: args.options,
            state: 'active',
          },
          replayed: false,
        }),
      })
      const vm = await mount(ExtraFieldsPanel, {
        record: record(),
        capabilities: { fields: { define: true } },
      })
      await click('[data-act="add-field"]')
      expect(q('[data-dialog]').dataset.dialog).toBe('Add field')
      await type('[data-input="label"]', 'Talla')
      await click('[data-kind="list"]')
      await type('[data-input="options"]', 'S\nM\nL')
      await click('[data-act="submit-extra-field"]')
      const [, args] = calls('define_field')[0]
      expect(args).toMatchObject({
        record_type: 'clientes',
        label: 'Talla',
        kind: 'list',
        options: ['S', 'M', 'L'],
      })
      expect(events.find(([name]) => name === 'defined')[1].fieldname).toBe(
        'pz_talla_aa11',
      )
      // Contacto reloads the record with the new field: it opens in edit mode.
      vm.props = {
        ...vm.props,
        record: {
          ...record(),
          editor_meta: {
            fields: [
              ...META,
              {
                fieldname: 'pz_talla_aa11',
                label: 'Talla',
                fieldtype: 'Select',
                options: '\nS\nM\nL',
                group: 'extra',
                kind: 'list',
              },
            ],
          },
        },
      }
      await settle()
      expect(q('[data-field="pz_talla_aa11"] [data-editing]')).not.toBeNull()
    })
  })

  describe('a list refusal with its own way out', () => {
    it('shows the guard actions to a host that handles them, and only those codes', async () => {
      const actions = []
      const guard = {
        code: 'field_retired',
        message: 'El campo «Talla» está retirado.',
        actions: [
          {
            label: 'Quitar filtro',
            kind: 'remove_filter',
            target: 'pz_talla_1',
          },
          { label: 'Reactivar', kind: 'reactivate', target: 'pz_talla_1' },
        ],
        retry_context: {},
      }
      await mount(RecoveryMessage, {
        error: { guard },
        guardCodes: ['field_retired'],
        onAction: (action) => actions.push(action.kind),
      })
      expect(root.textContent).toContain('El campo «Talla» está retirado.')
      await click('[data-guard-action="remove_filter"]')
      expect(actions).toEqual(['remove_filter'])
      unmount()
      // Any other refusal keeps the generic recovery and its own buttons.
      await mount(RecoveryMessage, {
        error: { guard: { ...guard, code: 'conflict' } },
        guardCodes: ['field_retired'],
        onAction: () => actions.push('wrong'),
      })
      expect(q('[data-guard-action]')).toBeNull()
      expect(root.querySelectorAll('button').length).toBeGreaterThan(0)
      expect(actions).toEqual(['remove_filter'])
    })
  })

  describe('adding a field: guards keep the draft and offer the way out', () => {
    it('a manager who is not the owner asks the owner instead', async () => {
      api({
        define_field: () => {
          throw new Refusal(
            {
              code: 'not_owner',
              message: 'Solo el dueño agrega o retira campos.',
              actions: [{ label: 'Pedírselo al dueño', kind: 'request_field' }],
              retry_context: {},
            },
            'PermissionError',
          )
        },
        request_field: () => ({
          asked: [{ user: 'ana@example.test', full_name: 'Ana' }],
          already: [],
        }),
      })
      await mount(ExtraFieldForm, {
        initialMode: 'define',
        record: { name: 'Ana López', title: 'Ana López' },
      })
      await type('[data-input="label"]', '¿Cómo nos conociste?')
      await click('[data-act="submit-extra-field"]')
      expect(q('[data-hint="owner-only"]').textContent).toContain(
        'Solo el dueño agrega o retira campos.',
      )
      expect(q('[data-input="label"]').value).toBe('¿Cómo nos conociste?')
      expect(q('[data-act="submit-extra-field"]').textContent).toBe(
        'Ask the owner',
      )
      await click('[data-act="submit-extra-field"]')
      expect(calls('request_field')[0][1]).toMatchObject({
        record_type: 'clientes',
        name: 'Ana López',
        label: '¿Cómo nos conociste?',
      })
      expect(root.textContent).toContain('We asked Ana.')
    })

    it('an owner with another to-do on the cliente gets the request copied instead', async () => {
      api({
        request_field: () => ({
          asked: [],
          already: [],
          unreachable: [{ user: 'ana@example.test', full_name: 'Ana' }],
        }),
      })
      await mount(ExtraFieldForm, {
        initialMode: 'request',
        record: { name: 'Ana López', title: 'Ana López' },
      })
      await type('[data-input="label"]', 'Talla')
      await click('[data-act="submit-extra-field"]')
      expect(root.textContent).toContain(
        'Ana already has another to-do on this cliente',
      )
      // The draft stays so it can be copied.
      expect(q('[data-input="label"]').value).toBe('Talla')
      await click('[data-act="copy-extra-request"]')
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        'Please add the extra field «Talla · Text» for clientes. I need it for Ana López.',
      )
      expect(q('[data-act="copy-extra-request"]')).toBeNull()
    })

    it('«Reintentar» after a busy table sends the same request', async () => {
      let attempt = 0
      api({
        define_field: () => {
          attempt += 1
          if (attempt === 1)
            throw new Refusal({
              code: 'busy',
              message: 'Clientes está ocupado; no se creó el campo.',
              actions: [{ label: 'Reintentar', kind: 'retry' }],
              retry_context: {},
            })
          return {
            field: {
              fieldname: 'pz_mayoreo_1',
              label: 'Mayoreo',
              kind: 'check',
            },
          }
        },
      })
      await mount(ExtraFieldForm, { initialMode: 'define' })
      await type('[data-input="label"]', 'Mayoreo')
      await click('[data-kind="check"]')
      await click('[data-act="submit-extra-field"]')
      expect(q('[data-guard="busy"]').textContent).toContain(
        'Clientes está ocupado',
      )
      await click('[data-guard-action="retry"]')
      const ids = calls('define_field').map(([, args]) => args.request_id)
      expect(ids).toHaveLength(2)
      expect(ids[0]).toBe(ids[1])
      expect(events.some(([name]) => name === 'defined')).toBe(true)
    })

    it('a taken name points to the field that already holds it', async () => {
      api({
        define_field: () => {
          throw new Refusal({
            code: 'exists',
            message: 'Ya existe un campo llamado «Talla».',
            actions: [
              {
                label: 'Usar ese campo',
                kind: 'use_field',
                target: 'pz_talla_1',
              },
            ],
            retry_context: {},
          })
        },
      })
      await mount(ExtraFieldForm, { initialMode: 'define' })
      await type('[data-input="label"]', 'talla')
      await click('[data-act="submit-extra-field"]')
      await click('[data-guard-action="use_field"]')
      expect(events).toContainEqual(['use-field', 'pz_talla_1'])
    })

    it('with nobody to ask, the request is copied', async () => {
      await mount(ExtraFieldForm, { initialMode: 'request' })
      await type('[data-input="label"]', 'Talla')
      expect(q('[data-act="submit-extra-field"]').textContent).toBe(
        'Copy request',
      )
      await click('[data-act="submit-extra-field"]')
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        'Please add the extra field «Talla · Text» for clientes.',
      )
    })
  })
})

// PROD-4-a: after a deploy or a restart the sid expires while the browser keeps
// its user_id cookie. The first call (crm.api.shell.boot) then answers 403
// PermissionError as Guest, and the worker used to land on «No tienes permiso»
// with «Pedir acceso»: a dead end. A refusal now asks the server who this
// browser is; Guest gets «Tu sesión terminó» and a sign-in that comes back to
// the same /crm route.
describe('sessionGuard', () => {
  beforeAll(() => useStubs('sessionGuard'))

  const refusal = () =>
    Object.assign(new Error('not whitelisted'), {
      status: 403,
      exc_type: 'PermissionError',
      messages: ['No tienes permiso para abrir esta app.'],
    })

  const answer = (status, body) => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  })

  const asGuest = () =>
    vi.fn(async () => answer(403, { exc_type: 'PermissionError' }))

  const asUser = () =>
    vi.fn(async () => answer(200, { message: 'ana@example.test' }))

  function boot() {
    return {
      user: { name: 'ana@example.test', full_name: 'Ana López' },
      modules: {
        hoy: { key: 'hoy', enabled: true, capabilities: {} },
        compras: { key: 'compras', enabled: true, capabilities: {} },
        ventas: { key: 'ventas', enabled: true, capabilities: {} },
      },
    }
  }

  const saveBoot = () =>
    localStorage.setItem(
      BOOT_CACHE_PREFIX + currentScope(),
      JSON.stringify({ at: Date.now(), boot: boot() }),
    )

  async function until(find, tries = 200) {
    for (let i = 0; i < tries; i++) {
      await Promise.resolve()
      await nextTick()
      const found = find()
      if (found) return found
      await new Promise((done) => setTimeout(done, 10))
    }
    return find()
  }

  let app, root, router

  beforeEach(() => {
    localStorage.clear()
    resetShellForTests()
    resetSessionGuardForTests()
    state3.call.mockReset()
    state3.mobile.value = false
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = root = null
    vi.unstubAllGlobals()
  })

  describe('the refusal classifier', () => {
    it('reads exception and status: permission, session, or nothing for a lost connection', () => {
      expect(refusalKind(refusal())).toBe('permission')
      expect(refusalKind({ status: 401 })).toBe('session')
      expect(refusalKind({ exc_type: 'SessionExpired' })).toBe('session')
      expect(refusalKind({ exc_type: 'CSRFTokenError', status: 400 })).toBe(
        'session',
      )
      expect(refusalKind(new TypeError('Failed to fetch'))).toBeNull()
      expect(refusalKind({ status: 502 })).toBeNull()
    })

    it('Contactos reuses it and keeps its guard codes and conflicts', () => {
      expect(errorKind(refusal())).toBe('permission')
      expect(errorKind({ status: 401 })).toBe('session')
      expect(
        errorKind({ exc_type: 'TimestampMismatchError', status: 403 }),
      ).toBe('conflict')
      expect(
        errorKind({
          status: 401,
          guard: { code: 'permission', message: 'x', actions: [] },
        }),
      ).toBe('permission')
      expect(errorKind(new TypeError('Failed to fetch'))).toBeNull()
    })

    it('asks who this browser is with a GET: a refusal is Guest, a lost connection is unknown', async () => {
      const guest = asGuest()
      expect(await askLoggedUser(guest)).toBe('Guest')
      expect(guest).toHaveBeenCalledWith(
        '/api/method/frappe.auth.get_logged_user',
        expect.objectContaining({ method: 'GET' }),
      )
      expect(await askLoggedUser(vi.fn(async () => answer(401, {})))).toBe(
        'Guest',
      )
      expect(await askLoggedUser(asUser())).toBe('ana@example.test')
      expect(await askLoggedUser(vi.fn(async () => answer(502, {})))).toBeNull()
      expect(
        await askLoggedUser(
          vi.fn(async () => {
            throw new TypeError('Failed to fetch')
          }),
        ),
      ).toBeNull()
    })

    it('a probe that hangs gives up and keeps the permission path', async () => {
      let signal
      const hang = vi.fn((url, init) => {
        signal = init.signal
        return new Promise(() => {})
      })
      expect(await askLoggedUser(hang, 10)).toBeNull()
      expect(signal.aborted).toBe(true)
      vi.useFakeTimers()
      try {
        const lost = sessionLost(refusal(), hang)
        await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS)
        expect(await lost).toBe(false)
      } finally {
        vi.useRealTimers()
      }
    })

    it('once the session ended, Contactos reads every refusal as the session', () => {
      sessionEnded.value = true
      expect(errorKind(refusal())).toBe('session')
      expect(errorKind(new TypeError('Failed to fetch'))).toBeNull()
      expect(
        errorKind({ exc_type: 'TimestampMismatchError', status: 403 }),
      ).toBe('conflict')
    })

    it('only a refusal answered by Guest is an ended session', async () => {
      expect(await sessionLost(refusal(), asUser())).toBe(false)
      expect(sessionEnded.value).toBe(false)
      const offline = vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      })
      expect(await sessionLost(refusal(), offline)).toBe(false)
      const network = asGuest()
      expect(await sessionLost(new TypeError('Failed to fetch'), network)).toBe(
        false,
      )
      expect(network).not.toHaveBeenCalled()
      expect(await sessionLost(refusal(), asGuest())).toBe(true)
      expect(sessionEnded.value).toBe(true)
    })

    it('signs in back to the same /crm route, never off the site', () => {
      expect(signInHref('/compras/orden/PO-0001?list=%2Fcompras')).toBe(
        '/login?redirect-to=' +
          encodeURIComponent('/crm/compras/orden/PO-0001?list=%2Fcompras'),
      )
      expect(signInHref('/hoy')).toBe('/login?redirect-to=%2Fcrm%2Fhoy')
      expect(signInHref('//evil.example/x')).toBe(
        '/login?redirect-to=' + encodeURIComponent('/crm//evil.example/x'),
      )
      expect(signInHref('\\evil')).toBe('/login?redirect-to=%2Fcrm')
    })
  })

  describe('the shell boot after a refusal', () => {
    it('signed out: the saved boot stays and the shell says the session ended', async () => {
      saveBoot()
      vi.stubGlobal('fetch', asGuest())
      const error = refusal()
      state3.call.mockRejectedValue(error)
      await expect(loadShell({ refresh: true })).rejects.toBe(error)
      expect(sessionEnded.value).toBe(true)
      expect(shellError.value).toBe('Your session ended')
      expect(shellBoot.value?.user?.name).toBe('ana@example.test')
      expect(
        localStorage.getItem(BOOT_CACHE_PREFIX + currentScope()),
      ).not.toBeNull()
    })

    it('the Guest answer resets user_id: the signed-in boot stays on screen, also for a call in the meantime', async () => {
      saveBoot()
      let answerGuest
      vi.stubGlobal(
        'fetch',
        vi.fn(
          () =>
            new Promise((resolve) => {
              answerGuest = () => resolve(answer(403, {}))
            }),
        ),
      )
      state3.call.mockRejectedValue(refusal())
      const first = loadShell({ refresh: true }).catch(() => null)
      await until(() => answerGuest)
      // Frappe's Guest answer set user_id=Guest; the shell asks again meanwhile.
      document.cookie = 'user_id=Guest; path=/'
      const second = loadShell().catch(() => null)
      answerGuest()
      await Promise.all([first, second])
      expect(sessionEnded.value).toBe(true)
      expect(shellBoot.value?.user?.name).toBe('ana@example.test')
      await loadShell().catch(() => null)
      expect(shellBoot.value?.user?.name).toBe('ana@example.test')
      document.cookie =
        'user_id=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
    })

    it('signed in again from another tab: a boot that works ends the session prompt, and refusals are permission answers again', async () => {
      saveBoot()
      vi.stubGlobal('fetch', asGuest())
      state3.call.mockRejectedValue(refusal())
      await loadShell({ refresh: true }).catch(() => null)
      expect(sessionEnded.value).toBe(true)
      // Bea signs in from another tab: the cookie and the boot are hers now.
      document.cookie = 'user_id=bea%40example.test; path=/'
      const hers = { ...boot(), user: { name: 'bea@example.test' } }
      state3.call.mockResolvedValue(hers)
      await loadShell({ refresh: true })
      expect(sessionEnded.value).toBe(false)
      expect(shellBoot.value?.user?.name).toBe('bea@example.test')
      vi.stubGlobal('fetch', asUser())
      state3.call.mockRejectedValue(refusal())
      await loadShell({ refresh: true }).catch(() => null)
      expect(sessionEnded.value).toBe(false)
      expect(shellError.value).not.toBe('Your session ended')
      document.cookie =
        'user_id=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
    })

    it('still signed in: a refusal drops the saved boot, as before', async () => {
      saveBoot()
      vi.stubGlobal('fetch', asUser())
      state3.call.mockRejectedValue(refusal())
      await expect(loadShell({ refresh: true })).rejects.toBeTruthy()
      expect(sessionEnded.value).toBe(false)
      expect(shellBoot.value).toBeNull()
      expect(
        localStorage.getItem(BOOT_CACHE_PREFIX + currentScope()),
      ).toBeNull()
    })
  })

  describe('what the worker sees', () => {
    async function mountShell(path) {
      router = createRouter({
        history: createMemoryHistory(),
        routes: [
          {
            path: '/hoy',
            component: { render: () => h('p', 'Hoy page') },
            meta: { app: 'hoy', title: 'Hoy' },
          },
          {
            path: '/compras/orden/:name',
            component: { render: () => h('p', 'Compras record') },
            meta: { app: 'compras', title: 'Compras', listParent: 'Compras' },
          },
          {
            path: '/deals',
            component: { render: () => h('p', 'Deals page') },
          },
          {
            path: '/cuenta',
            component: { render: () => h('p', 'Cuenta page') },
            meta: { app: 'cuenta', title: 'My account' },
          },
        ],
      })
      await router.push(path)
      await router.isReady()
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({
        render: () => h(MuelleShell, null, { default: () => h(RouterView) }),
      })
      app.config.globalProperties.__ = (text) => text
      app.use(router)
      app.mount(root)
    }
    async function mountNotPermitted(path) {
      router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/not-permitted', component: NotPermitted },
          { path: '/:rest(.*)*', component: { render: () => h('p', 'Other') } },
        ],
      })
      await router.push(path)
      await router.isReady()
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({ render: () => h(RouterView) })
      app.config.globalProperties.__ = (text) => text
      app.use(router)
      app.mount(root)
    }
    const labels = () =>
      [...root.querySelectorAll('button')].map((b) => b.textContent.trim())

    for (const path of ['/hoy', '/compras/orden/PO-0001']) {
      it(`${path} with an expired sid asks to sign in, not for access, and comes back to ${path}`, async () => {
        saveBoot()
        vi.stubGlobal('fetch', asGuest())
        state3.call.mockRejectedValue(refusal())
        const assign = vi
          .spyOn(window.location, 'assign')
          .mockImplementation(() => {})
        await mountShell(path)
        const prompt = await until(() =>
          root.querySelector('[data-testid="session-ended"]'),
        )
        expect(prompt.textContent).toContain('Your session ended')
        expect(labels()).toContain('Sign in')
        expect(labels()).not.toContain('Ask for access')
        expect(labels()).not.toContain('Retry permissions')
        ;[...prompt.querySelectorAll('button')]
          .find((b) => b.textContent === 'Sign in')
          .click()
        expect(assign).toHaveBeenCalledWith(
          '/login?redirect-to=' + encodeURIComponent('/crm' + path),
        )
      })
    }

    for (const path of ['/deals', '/cuenta']) {
      it(`${path}, a page the saved boot still opens, also waits behind the sign-in`, async () => {
        saveBoot()
        vi.stubGlobal('fetch', asGuest())
        state3.call.mockRejectedValue(refusal())
        await loadShell({ refresh: true }).catch(() => null)
        await mountShell(path)
        await until(() => root.querySelector('[data-testid="session-ended"]'))
        expect(root.textContent).not.toMatch(/Deals page|Cuenta page/)
        expect(labels()).toContain('Sign in')
      })
    }

    it('a real refusal while signed in keeps «Ask for access»', async () => {
      vi.stubGlobal('fetch', asUser())
      state3.call.mockRejectedValue(refusal())
      await mountShell('/hoy')
      await until(() => root.querySelector('[role="alert"]'))
      expect(root.querySelector('[data-testid="session-ended"]')).toBeNull()
      expect(labels()).toContain('Ask for access')
    })

    it('Not Permitted: Guest sees the session copy and sign-in, not «Pedir acceso»', async () => {
      saveBoot()
      vi.stubGlobal('fetch', asGuest())
      state3.call.mockRejectedValue(refusal())
      await mountNotPermitted('/not-permitted?intended=%2Fdeals')
      await until(() => root.querySelector('[data-testid="session-ended"]'))
      expect(root.textContent).toContain('Your session ended')
      expect(labels()).toEqual(['Sign in'])
      expect(root.textContent).not.toContain('You do not have access')
      // The saved boot still opens Hoy, but only signing in does.
      expect(router.currentRoute.value.path).toBe('/not-permitted')
    })

    it('Not Permitted: a signed-in refusal keeps «Pedir acceso»', async () => {
      vi.stubGlobal('fetch', asUser())
      state3.call.mockRejectedValue(refusal())
      await mountNotPermitted('/not-permitted?intended=%2Fdeals')
      await until(() => labels().includes('Ask for access'))
      expect(root.querySelector('[data-testid="session-ended"]')).toBeNull()
      expect(root.textContent).toContain('You do not have access to Ventas')
    })
  })
})

describe('settingsSession', () => {
  beforeAll(() => useStubs('settingsSession'))

  describe('settings session', () => {
    it('keeps dirty state across inactive categories and waits for every save', async () => {
      const session = createSettingsSession()
      const dirty = ref(false),
        pending = ref(false)
      const remove = session.register({ dirty, pending })
      dirty.value = true
      await nextTick()
      expect(session.dirty.value).toBe(true)
      const confirm = vi.fn(() => true)
      pending.value = true
      expect(session.canLeave(confirm)).toBe(false)
      expect(confirm).not.toHaveBeenCalled()
      pending.value = false
      expect(session.canLeave(confirm)).toBe(true)
      remove()
      expect(session.dirty.value).toBe(false)
    })
    it('cancel leaves all drafts intact; confirmed discard resets shared document data', () => {
      const session = createSettingsSession()
      const resource = {
        originalDoc: { title: 'Saved', rows: [{ qty: 2 }] },
        doc: { title: 'Draft' },
      }
      const discard = vi.fn(() => discardSettingsDocument(resource))
      session.register({ dirty: () => true, discard })
      expect(session.canLeave(() => false)).toBe(false)
      expect(discard).not.toHaveBeenCalled()
      expect(resource.doc.title).toBe('Draft')
      expect(session.canLeave(() => true)).toBe(true)
      expect(resource.doc).toEqual(resource.originalDoc)
      resource.doc.rows[0].qty = 9
      expect(resource.originalDoc.rows[0].qty).toBe(2)
    })
    it('does not reload a shared dirty User when opening another editor', () => {
      resources.create.mockClear()
      resources.cached = { isDirty: true, doc: { first_name: 'Unsent' } }
      const result = settingsDocumentResource({
        doctype: 'User',
        name: 'actor@example.invalid',
      })
      expect(result).toBe(resources.cached)
      expect(resources.create).not.toHaveBeenCalled()
      resources.cached = null
      settingsDocumentResource({
        doctype: 'User',
        name: 'other@example.invalid',
      })
      expect(resources.create).toHaveBeenCalledOnce()
    })
    it.each([
      [{ exc_type: 'PermissionError' }, 'denied'],
      [{ response: { status: 403 } }, 'denied'],
      [{ exc_type: 'DoesNotExistError' }, 'not_configured'],
      [new Error('network timeout'), 'unavailable'],
      [
        { message: 'proxy mentions permission while unavailable', status: 503 },
        'unavailable',
      ],
    ])(
      'classifies actual refusal separately from missing setup and outage',
      (error, kind) => {
        expect(settingsErrorKind(error)).toBe(kind)
      },
    )
  })
})

// A record's memory (doco memorias_api): the record page lists what the business told the
// assistant, the pencil edits in a sheet, the bin then «Borrar» deletes in place, «Añadir»
// adds; Ajustes › Asistente › Memorias lists every memory, filtered by the kind of record.
describe('memoria', () => {
  beforeAll(() => useStubs('memoria'))

  const NOW = new Date('2026-12-05T18:00:00')

  const ROW = {
    name: 'MEM-0001',
    content: 'Solo le compro a crédito',
    amount: 34000,
    scope: 'tienda',
    source: 'Dictada',
    active: 1,
    confirmed_on: '2026-12-01',
    dictated_by: 'owner@example.com',
    dictated_by_name: 'Ana Dueña',
    created: '2026-12-01 10:00:00',
    reference_doctype: 'Supplier',
    reference_name: 'Distribuidora Norte',
    reference_title: 'Distribuidora Norte',
    can_edit: true,
  }

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  let app, root

  function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
  }

  const button = (label) =>
    [...root.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === label,
    )

  const byTest = (id) => root.querySelector(`[data-testid="${id}"]`)

  afterEach(() => {
    app?.unmount()
    root?.remove()
    state4.calls = []
    state4.replies = {}
  })

  describe('memoria helpers', () => {
    it('says who said it, when, and when it was confirmed', () => {
      const line = metaLine(ROW, { now: NOW })
      expect(line).toContain('Ana Dueña')
      expect(line).toContain('confirmed')
      expect(metaLine({ ...ROW, source: 'Aprendida' }, { now: NOW })).toContain(
        'Learned from a correction',
      )
      expect(recordLabel(ROW)).toBe('Supplier Distribuidora Norte')
      expect(recordLabel({ ...ROW, reference_name: null })).toBe('')
    })

    it('shows the figure in the shop currency, and none when the server sent none', () => {
      expect(amountText(ROW, 'MXN')).toBe('$34,000.00')
      expect(amountText({ ...ROW, amount: null }, 'MXN')).toBe('')
    })

    it('sends only what changed on an edit', () => {
      const draft = {
        texto: 'Solo le compro a crédito',
        cifra: 40000,
        confirmada: '2026-12-01',
        activa: false,
      }
      expect(editPayload(ROW, draft)).toEqual({
        memoria: 'MEM-0001',
        cifra: 40000,
        activa: 0,
      })
      expect(editPayload(ROW, { ...draft, cifra: '' })).toMatchObject({
        cifra: 0,
      })
      expect(
        addPayload(
          { doctype: 'Supplier', name: 'X' },
          { texto: ' hola ', cifra: '', alcance: 'mia' },
        ),
      ).toEqual({
        doctype: 'Supplier',
        name: 'X',
        texto: 'hola',
        cifra: null,
        alcance: 'mia',
      })
    })

    it('finds the Contacto record by its source or its doctype', () => {
      expect(
        memoryRecord({ source: 'supplier', name: 'Distribuidora Norte' }),
      ).toEqual({
        doctype: 'Supplier',
        name: 'Distribuidora Norte',
      })
      expect(
        memoryRecord({
          doctype: 'Customer',
          name: 'Lucía',
          source: 'customer',
        }),
      ).toEqual({
        doctype: 'Customer',
        name: 'Lucía',
      })
      expect(memoryRecord({ source: 'crm-lead', name: 'X' })).toBeNull()
      expect(memoryRecord({ source: 'supplier' })).toBeNull()
      expect(memoryRecord(null)).toBeNull()
    })

    it('filters every memory by the kind of record or none', () => {
      expect(filterArgs('', '')).toEqual({ todas: 1 })
      expect(filterArgs('Supplier', ' norte ')).toEqual({
        todas: 1,
        doctype: 'Supplier',
        texto: 'norte',
      })
      expect(filterArgs('none', '')).toEqual({ todas: 1, doctype: '' })
    })
  })

  describe('RecordMemoria on a record page', () => {
    it('lists the record memories with their figure and edits one in a sheet', async () => {
      state4.replies.listar = {
        rows: [ROW],
        money: true,
        currency: 'MXN',
        can_add_shop: true,
      }
      state4.replies.editar = { name: 'MEM-0001' }
      mount(RecordMemoria, { doctype: 'Supplier', name: 'Distribuidora Norte' })
      await flush()
      expect(state4.calls[0]).toEqual([
        'listar',
        { doctype: 'Supplier', name: 'Distribuidora Norte' },
      ])
      expect(root.textContent).toContain('Solo le compro a crédito')
      expect(byTest('memoria-amount').textContent).toBe('$34,000.00')
      root.querySelector('[aria-label="Edit memory"]').click()
      await flush()
      const text = byTest('memoria-texto')
      expect(text.value).toBe('Solo le compro a crédito')
      text.value = 'A crédito, 30 días'
      text.dispatchEvent(new Event('input'))
      await flush()
      byTest('memoria-guardar').click()
      await flush()
      expect(state4.calls).toContainEqual([
        'editar',
        { memoria: 'MEM-0001', texto: 'A crédito, 30 días' },
      ])
      expect(state4.calls.filter(([m]) => m === 'listar')).toHaveLength(2)
    })

    it('deletes with the bin then «Borrar», in place', async () => {
      state4.replies.listar = { rows: [ROW], money: true, currency: 'MXN' }
      mount(RecordMemoria, { doctype: 'Supplier', name: 'Distribuidora Norte' })
      await flush()
      root.querySelector('[aria-label="Delete memory"]').click()
      await flush()
      expect(state4.calls.some(([m]) => m === 'olvidar')).toBe(false)
      byTest('memoria-borrar').click()
      await flush()
      expect(state4.calls).toContainEqual(['olvidar', { memoria: 'MEM-0001' }])
    })

    it('adds a memory for the record; who may not write the shop keeps it private', async () => {
      state4.replies.listar = {
        rows: [],
        money: false,
        currency: 'MXN',
        can_add_shop: false,
      }
      state4.replies.agregar = { name: 'MEM-0002', downgraded: false }
      mount(RecordMemoria, { doctype: 'Customer', name: 'Lucía Ejemplo' })
      await flush()
      expect(root.textContent).toContain('Nothing remembered yet.')
      byTest('memoria-anadir').click()
      await flush()
      // no figure field for who does not see the money, no shop choice for who may not write it
      expect(byTest('memoria-cifra')).toBeNull()
      expect(root.querySelector('[role="radiogroup"]')).toBeNull()
      const text = byTest('memoria-texto')
      text.value = 'Le gusta que le escriban'
      text.dispatchEvent(new Event('input'))
      await flush()
      byTest('memoria-guardar').click()
      await flush()
      expect(state4.calls).toContainEqual([
        'agregar',
        {
          doctype: 'Customer',
          name: 'Lucía Ejemplo',
          texto: 'Le gusta que le escriban',
          cifra: null,
          alcance: 'mia',
        },
      ])
    })

    it('a memory the person may not change has no pencil and no bin', async () => {
      state4.replies.listar = {
        rows: [{ ...ROW, amount: null, can_edit: false }],
        money: false,
      }
      mount(RecordMemoria, { doctype: 'Supplier', name: 'Distribuidora Norte' })
      await flush()
      expect(root.querySelector('[aria-label="Edit memory"]')).toBeNull()
      expect(root.querySelector('[aria-label="Delete memory"]')).toBeNull()
      expect(byTest('memoria-amount')).toBeNull()
    })

    it('a server refusal shows in the sheet', async () => {
      state4.replies.listar = { rows: [], money: true, can_add_shop: true }
      state4.replies.agregar = () => {
        throw { messages: ['No puedes ver ese proveedor; dilo así.'] }
      }
      mount(RecordMemoria, { doctype: 'Supplier', name: 'Distribuidora Norte' })
      await flush()
      byTest('memoria-anadir').click()
      await flush()
      const text = byTest('memoria-texto')
      text.value = 'Solo a crédito'
      text.dispatchEvent(new Event('input'))
      await flush()
      byTest('memoria-guardar').click()
      await flush()
      expect(
        root.querySelector('[role="dialog"] [role="alert"]').textContent,
      ).toContain('No puedes ver ese proveedor')
    })
  })

  describe('AssistantMemories in Ajustes', () => {
    it('lists every memory with its record and filters by the kind of record', async () => {
      state4.replies.listar = {
        rows: [ROW],
        money: true,
        currency: 'MXN',
        all: true,
      }
      mount(AssistantMemories)
      await flush()
      expect(state4.calls[0]).toEqual(['listar', { todas: 1 }])
      expect(root.textContent).toContain('Supplier Distribuidora Norte')
      root.querySelector('[data-chip="Customer"]').click()
      await flush()
      expect(state4.calls.at(-1)).toEqual([
        'listar',
        { todas: 1, doctype: 'Customer' },
      ])
      root.querySelector('[data-chip="none"]').click()
      await flush()
      expect(state4.calls.at(-1)).toEqual(['listar', { todas: 1, doctype: '' }])
    })
  })
})
