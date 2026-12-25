import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createPagos } from '@/components/cuenta/pagos'
import CuentaTienda from '@/components/cuenta/CuentaTienda.vue'
import Cuenta from '@/pages/Cuenta.vue'
import { shellBoot } from '@/composables/muelleShell'
import TiendaEnLinea from '@/components/cuenta/TiendaEnLinea.vue'
import {
  addressView,
  checklistRows,
  couponsView,
  POLL_MS,
  profileSettingsView,
  stateChip,
  turnOnRefusal,
  turnOnView,
  typedName,
  verdictView,
} from '@/components/cuenta/tiendaEnLinea'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  seam: vi.fn(),
  toast: vi.fn(),
  support: [],
}))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuentaTiendaAutoservicio: async () => {
        const { h } = await import('vue')
        return {
          // The shell's boot, read again after the plan.
          call: vi.fn(async () => ({
            user: { name: 'owner@example.test' },
            modules: {},
            account: { cuenta: true, plan: null },
          })),
          toast: { success: (...args) => state.toast(...args), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      cuentaTiendaEnLinea: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(async () => ({})),
          toast: {
            success: (...args) => state2.toast(...args),
            error: (...args) => state2.toastError(...args),
          },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    'data-testid': attrs['data-testid'],
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/ui', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('section', { role: 'dialog', 'aria-label': props.title }, [
                h('h2', props.title),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})

vi.mock('@/components/cuenta/api', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuentaTiendaAutoservicio: async (importOriginal) => ({
        ...(await importOriginal()),
        read: (...args) => state.read(...args),
        mutate: (...args) => state.mutate(...args),
        seam: (...args) => state.seam(...args),
      }),
      cuentaTiendaEnLinea: async (importOriginal) => ({
        ...(await importOriginal()),
        read: (...args) => state2.read(...args),
        mutate: (...args) => state2.mutate(...args),
        seam: (...args) => state2.seam(...args),
        storeReadiness: (...args) => state2.readiness(...args),
        turnOnStore: (...args) => state2.turnOn(...args),
        onlineCoupons: (...args) => state2.coupons(...args),
        saveOnlineCoupons: (...args) => state2.saveCoupons(...args),
        storefrontProfileSettings: (...args) => state2.profileSettings(...args),
        saveStorefrontProfileSettings: (...args) =>
          state2.saveProfileSettings(...args),
      }),
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({
  seam: vi.fn(),
  readiness: vi.fn(),
  turnOn: vi.fn(),
  read: vi.fn(),
  mutate: vi.fn(),
  toast: vi.fn(),
  toastError: vi.fn(),
  coupons: vi.fn(),
  saveCoupons: vi.fn(),
  profileSettings: vi.fn(),
  saveProfileSettings: vi.fn(),
}))

// Mi cuenta › Tienda where Boat offers self-service (bootstrap capabilities):
// «Agregar 1 usuario» is two taps (the stepper, then the button named after
// the change over Boat's quote, which must answer the count on screen), a
// refusal says Boat's reason with its next step (support for «desactiva»),
// «Activar Taller» is three taps and its row follows the install,
// «Desactivar» is two taps in place with Boat's note, a plan change reads
// Boat's quote and applies at once, and a change Boat scheduled shows under
// the plan with the way to cancel it. Without the capabilities Tienda is what
// it was: no seats, no apps, the plan button a request Muelle confirms.
describe('cuentaTiendaAutoservicio', () => {
  beforeAll(() => useStubs('cuentaTiendaAutoservicio'))

  const STORE = {
    current_plan: 'pro',
    requested_plan: null,
    plans: [
      { name: 'basico', plan_name: 'Básico', monthly_price_mxn: 299 },
      { name: 'pro', plan_name: 'Pro', monthly_price_mxn: 499 },
      { name: 'premium', plan_name: 'Premium', monthly_price_mxn: 899 },
    ],
    addons: [],
  }

  const SEATS = {
    ok: true,
    changed: false,
    users: {
      included: 2,
      extra: 0,
      extra_target: 0,
      unit_price_mxn: 99,
      max_total: 5,
      scheduled_extra: null,
    },
    sucursales: {
      included: 1,
      extra: 0,
      extra_target: 0,
      unit_price_mxn: 149,
      max_total: 3,
      scheduled_extra: null,
    },
    pending: null,
    message: 'No hay cambios.',
  }

  const APPS = {
    ok: true,
    unavailable_reason: null,
    apps: [
      {
        app: 'taller',
        title_es: 'Taller',
        blurb_es: 'Órdenes de reparación',
        description_es: 'Recibe equipos, diagnostica y entrega.',
        features_es: ['Órdenes con fotos'],
        status: 'available',
        seed_options: ['clean', 'sample'],
      },
      {
        app: 'hrms',
        title_es: 'RRHH',
        status: 'active',
        can_deactivate: true,
        deactivate_note:
          'Se quita del menú del Escritorio. Tus datos se quedan y puedes volver a activarla cuando quieras.',
      },
    ],
  }

  let app, root

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  // An async chunk's first import can take a while on a busy machine.
  async function find(selector) {
    for (let i = 0; i < 600; i++) {
      const found = document.querySelector(selector)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return null
  }

  const button = (text, scope = document) =>
    [...scope.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  beforeEach(() => {
    state.read.mockReset()
    state.mutate.mockReset()
    state.seam.mockReset()
    state.toast.mockReset()
    state.support.length = 0
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  function boot(capabilities, overrides = {}) {
    return {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: {
        billing: { is_trial: false, monthly_price_mxn: 499 },
        seats: { max_users: 2, max_sucursales: 1 },
      },
      seats_local: { users_used: 2, sucursales_used: 1 },
      invoices: [],
      store: STORE,
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      ...(capabilities ? { capabilities } : {}),
      ...overrides,
    }
  }

  function readyDoor(data) {
    const pagos = createPagos({
      read: (...args) => state.read(...args),
      mutate: (...args) => state.mutate(...args),
      navigate: vi.fn(),
      openSupport: (text) => state.support.push(text) > 0,
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = data
    pagos.loading.value = false
    pagos.resolvePaymentState(data.payment_state)
    return pagos
  }

  function mount(pagos) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const events = []
    app = createApp({
      render: () =>
        h(CuentaTienda, { door: pagos, onAct: (key) => events.push(key) }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    return events
  }

  describe('Tienda without self-service capabilities', () => {
    it('shows no users, cajas or apps and asks Boat nothing new; a plan change stays a request', async () => {
      state.mutate.mockResolvedValue({ note: 'Recibimos tu solicitud.' })
      state.read.mockResolvedValue(boot())
      mount(readyDoor(boot()))
      await flush()
      expect(root.querySelector('[data-testid="cuenta-usuarios"]')).toBeNull()
      expect(root.querySelector('[data-testid="cuenta-apps"]')).toBeNull()
      expect(state.seam).not.toHaveBeenCalled()
      root.querySelector('[data-testid="plan-cambiar"]').click()
      await find('[data-testid="cuenta-confirmar"]')
      expect(document.body.textContent).toContain('Muelle confirms the change')
      expect(document.querySelector('[data-testid="plan-cambio"]')).toBeNull()
    })
  })

  describe('Usuarios y cajas', () => {
    it('reads Boat’s counts; «+» then «Confirmar» adds one user over Boat’s quote', async () => {
      state.seam.mockImplementation(async (method, payload) => {
        if (method === 'seats_quote' && payload.extra_users === 0) return SEATS
        if (method === 'seats_quote')
          return {
            ...SEATS,
            users: { ...SEATS.users, extra_target: payload.extra_users },
            changed: true,
            increase: ['users'],
            decrease: [],
            charge_now_mxn: 66,
            charge_on: 'next_invoice',
            monthly_delta_mxn: 99,
            message:
              'Agregas 1 usuario por $99.00 al mes, IVA incluido. Tu próxima factura suma $66.00 por los días que faltan de este mes.',
          }
        if (method === 'set_seats')
          return { ok: true, changed: true, applied: ['users'], scheduled: [] }
        return null
      })
      state.read.mockResolvedValue(boot(['seats']))
      const pagos = readyDoor(boot(['seats']))
      mount(pagos)
      const users = await find('[data-testid="usuarios-users"]')
      await flush()
      expect(state.seam).toHaveBeenCalledWith('seats_quote', { extra_users: 0 })
      expect(users.textContent).toContain('Your plan includes 2')
      expect(users.textContent).toContain('2 in use')
      expect(users.textContent).toContain(
        '$99.00 a month for each extra user, IVA included',
      )
      users.querySelector('[data-testid="usuarios-mas"]').click()
      const sheet = await find('[data-testid="usuarios-cambio"]')
      await flush()
      expect(document.querySelector('[role="dialog"] h2').textContent).toBe(
        'Add 1 user',
      )
      expect(state.seam).toHaveBeenLastCalledWith('seats_quote', {
        extra_users: 1,
      })
      expect(
        sheet.querySelector('[data-testid="cambio-monto"]').textContent.trim(),
      ).toBe('$66.00')
      expect(sheet.textContent).toContain(
        'Added to your next invoice for the rest of this month, IVA included',
      )
      expect(sheet.textContent).toContain('The increase applies today.')
      expect(sheet.textContent).toContain('Agregas 1 usuario por $99.00')
      expect(sheet.textContent).not.toMatch(/\+\s*IVA/)
      const confirm = document.querySelector('[data-testid="cambio-confirmar"]')
      // The button says what happens; its toast repeats the verb.
      expect(confirm.textContent).toBe('Add 1 user')
      confirm.click()
      await flush()
      const [, payload] = state.seam.mock.calls.find(([m]) => m === 'set_seats')
      expect(payload.extra_users).toBe(1)
      expect(typeof payload.idempotency_key).toBe('string')
      expect(payload.idempotency_key.length).toBeGreaterThan(0)
      expect(state.toast).toHaveBeenCalledWith('You added 1 user')
      // The account is read again, and with it the counts.
      expect(state.read).toHaveBeenCalledWith('bootstrap', { require_fresh: 1 })
    })

    it('a decrease Boat refuses says its reason and offers support, never Equipo', async () => {
      // 2 included + 2 extra, 4 active: «no extras» is refused, which names the extras.
      const inUse = (cap) => ({
        ok: false,
        reason: 'seats_in_use',
        message: `Tienes 4 usuarios activos. Desactiva ${4 - cap} para bajar a ${cap}.`,
        next: 'deactivate',
        deactivate: { users: 4 - cap },
        active: 4,
      })
      state.seam.mockImplementation(async (method, payload) => {
        if (method !== 'seats_quote') return null
        if (payload.extra_users === 2)
          return {
            ...SEATS,
            users: { ...SEATS.users, extra: 2, extra_target: 2 },
          }
        return inUse(2 + payload.extra_users)
      })
      const data = boot(['seats'], {
        meters: {
          billing: { is_trial: false, monthly_price_mxn: 499 },
          seats: { max_users: 4, max_sucursales: 1 },
        },
        seats_local: { users_used: 4, sucursales_used: 1 },
      })
      const events = mount(readyDoor(data))
      const users = await find('[data-testid="usuarios-users"]')
      await flush()
      expect(users.textContent).toContain(
        'Your plan includes 2, plus 2 users extra',
      )
      users.querySelector('[data-testid="usuarios-menos"]').click()
      const refused = await find('[data-testid="cambio-negado"]')
      await flush()
      expect(state.seam).toHaveBeenLastCalledWith('seats_quote', {
        extra_users: 1,
      })
      expect(refused.textContent).toContain(
        'Tienes 4 usuarios activos. Desactiva 1 para bajar a 3.',
      )
      expect(
        document.querySelector('[data-testid="cambio-confirmar"]').disabled,
      ).toBe(true)
      expect(button('Open Equipo', refused)).toBeUndefined()
      button('Ask support for help', refused).click()
      await flush()
      // The sheet closes first; the page then opens support.
      expect(events).toEqual(['support'])
      expect(
        document.querySelector('[data-testid="usuarios-cambio"]'),
      ).toBeNull()
      expect(state.seam).not.toHaveBeenCalledWith(
        'set_seats',
        expect.anything(),
      )
    })

    it('a quote still answering an earlier tap never confirms the count on screen', async () => {
      const asked = []
      state.seam.mockImplementation((method, payload) => {
        if (method === 'seats_quote' && payload.extra_users === 0)
          return Promise.resolve(SEATS)
        if (method === 'seats_quote')
          return new Promise((resolve) =>
            asked.push({ target: payload.extra_users, resolve }),
          )
        if (method === 'set_seats')
          return Promise.resolve({
            ok: true,
            applied: ['users'],
            scheduled: [],
          })
        return Promise.resolve(null)
      })
      const quote = (n) => ({
        ...SEATS,
        users: { ...SEATS.users, extra_target: n },
        changed: true,
        increase: ['users'],
        decrease: [],
        charge_now_mxn: 66 * n,
        charge_on: 'next_invoice',
        monthly_delta_mxn: 99 * n,
        message: `Agregas ${n} usuarios.`,
      })
      const { default: UsuariosCajas } = await import(
        '@/components/cuenta/UsuariosCajas.vue'
      )
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () =>
          h(UsuariosCajas, {
            door: readyDoor(boot(['seats'])),
            debounceMs: 20,
          }),
      })
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.mount(root)
      const users = await find('[data-testid="usuarios-users"]')
      await flush()
      users.querySelector('[data-testid="usuarios-mas"]').click()
      const sheet = await find('[data-testid="usuarios-cambio"]')
      await flush()
      expect(asked.map((a) => a.target)).toEqual([1])
      // «+» again (2), and the quote for 1 lands inside the wait.
      sheet.querySelector('[data-testid="cambio-mas"]').click()
      await flush()
      asked[0].resolve(quote(1))
      await flush()
      const confirm = () =>
        document.querySelector('[data-testid="cambio-confirmar"]')
      expect(
        sheet.querySelector('[data-testid="cambio-cantidad"]').textContent,
      ).toBe('2')
      expect(confirm().disabled).toBe(true)
      expect(sheet.querySelector('[data-testid="cambio-monto"]')).toBeNull()
      await new Promise((resolve) => setTimeout(resolve, 40))
      await flush()
      expect(asked.map((a) => a.target)).toEqual([1, 2])
      asked[1].resolve(quote(2))
      await flush()
      expect(
        sheet.querySelector('[data-testid="cambio-monto"]').textContent.trim(),
      ).toBe('$132.00')
      expect(confirm().disabled).toBe(false)
      expect(confirm().textContent).toBe('Add 2 users')
      confirm().click()
      await flush()
      const [, payload] = state.seam.mock.calls.find(([m]) => m === 'set_seats')
      expect(payload.extra_users).toBe(2)
      expect(state.toast).toHaveBeenCalledWith('You added 2 users')
    })

    it('with a decrease scheduled, «+» reads as a change to that decrease', async () => {
      const scheduled = {
        ...SEATS,
        users: {
          ...SEATS.users,
          extra: 3,
          extra_target: 1,
          scheduled_extra: 1,
        },
        pending: { seats: { extra_users: 1, effective_date: '2026-12-01' } },
      }
      state.seam.mockImplementation(async (method, payload) => {
        if (method !== 'seats_quote') return null
        if (payload.extra_users === 0) return scheduled
        return {
          ...scheduled,
          users: { ...scheduled.users, extra_target: payload.extra_users },
          changed: true,
          increase: [],
          decrease: ['users'],
          decrease_effective_date: '2099-12-01',
          monthly_delta_mxn: -99,
          message: 'Bajas a 2 usuarios extra desde el 1 de diciembre.',
        }
      })
      mount(readyDoor(boot(['seats'])))
      const users = await find('[data-testid="usuarios-users"]')
      await flush()
      expect(users.textContent).toContain('Goes down to 1 extra on')
      users.querySelector('[data-testid="usuarios-mas"]').click()
      await find('[data-testid="usuarios-cambio"]')
      await flush()
      expect(state.seam).toHaveBeenLastCalledWith('seats_quote', {
        extra_users: 2,
      })
      expect(document.querySelector('[role="dialog"] h2').textContent).toBe(
        'Go down to 2 users extra',
      )
      expect(
        document.querySelector('[data-testid="cambio-confirmar"]').textContent,
      ).toBe('Schedule the decrease')
    })

    it('a trial reads Boat’s refusal with «Activar tu plan»; Boat unreachable offers to retry', async () => {
      state.seam.mockResolvedValueOnce({
        ok: false,
        reason: 'trial',
        message: 'Activa tu plan para agregar usuarios o cajas.',
        next: 'activate_plan',
      })
      const events = mount(readyDoor(boot(['seats'])))
      const refused = await find('[data-testid="usuarios-negado"]')
      await flush()
      expect(refused.textContent).toContain(
        'Activa tu plan para agregar usuarios o cajas.',
      )
      button('Activate your plan', refused).click()
      expect(events).toEqual(['activate'])
      app.unmount()
      root.remove()
      state.seam.mockRejectedValueOnce(
        Object.assign(
          new Error('doco.docoutils.miplan.call PlatformUnavailable'),
          {
            messages: [
              'No se pudo contactar la plataforma. Intenta de nuevo en unos minutos.',
            ],
          },
        ),
      )
      mount(readyDoor(boot(['seats'])))
      const section = await find('[data-testid="cuenta-usuarios"]')
      await flush()
      expect(section.textContent).toContain(
        'No se pudo contactar la plataforma.',
      )
      expect(button('Try again', section)).toBeDefined()
    })
  })

  describe('Aplicaciones', () => {
    it('«Activar», «con datos de ejemplo», «Activar»: three taps, then the row follows the install', async () => {
      const polls = []
      let installing = false
      state.seam.mockImplementation(async (method, payload) => {
        if (method === 'my_apps')
          return installing
            ? {
                ...APPS,
                apps: [
                  {
                    ...APPS.apps[0],
                    status: 'active',
                  },
                  APPS.apps[1],
                ],
              }
            : APPS
        if (method === 'activate_app') {
          installing = true
          return {
            ok: true,
            dispatched: true,
            app: payload.app,
            status: 'installing',
            progress: {
              phase: 'queued',
              label_es: 'En cola; empieza en un momento',
              step: 0,
              steps: 3,
            },
          }
        }
        return null
      })
      mount(readyDoor(boot(['apps'])))
      const taller = await find('[data-testid="app-taller"]')
      await flush()
      expect(taller.textContent).toContain('Taller')
      expect(taller.textContent).not.toMatch(/\$/)
      expect(root.textContent).toContain(
        'They come with your plan at no extra cost.',
      )
      const hrms = root.querySelector('[data-testid="app-hrms"]')
      expect(hrms.textContent).toContain('Active app')
      taller.querySelector('[data-testid="app-activar"]').click()
      const sheet = await find('[data-testid="app-activacion"]')
      expect(document.querySelector('[role="dialog"] h2').textContent).toBe(
        'Turn on Taller',
      )
      expect(sheet.textContent).toContain(
        'Recibe equipos, diagnostica y entrega.',
      )
      const start = sheet.querySelector('[data-testid="app-inicio"]')
      expect(start.querySelector('[role="radiogroup"]')).not.toBeNull()
      expect(start.textContent).toContain('You start with your own data.')
      button('With sample data', start).click()
      await flush()
      expect(start.textContent).toContain(
        'To try it before you use it with your own data.',
      )
      document.querySelector('[data-testid="app-confirmar"]').click()
      await flush()
      expect(state.seam).toHaveBeenCalledWith('activate_app', {
        app: 'taller',
        seed_choice: 'sample',
      })
      expect(state.toast).toHaveBeenCalledWith(
        'We are installing it; it takes a few minutes.',
      )
      const row = root.querySelector('[data-testid="app-taller"]')
      expect(row.dataset.status).toBe('installing')
      expect(row.textContent).toContain('En cola; empieza en un momento')
      polls.push(state.seam.mock.calls.filter(([m]) => m === 'my_apps').length)
      expect(polls[0]).toBe(1)
    })

    it('a poll asks Boat again while an app installs, and stops once it is active', async () => {
      const timers = []
      state.seam
        .mockResolvedValueOnce({
          ...APPS,
          apps: [
            {
              ...APPS.apps[0],
              status: 'installing',
              progress: { label_es: 'Instalando Taller', step: 1, steps: 3 },
            },
          ],
        })
        .mockResolvedValueOnce({
          ...APPS,
          apps: [{ ...APPS.apps[0], status: 'active' }],
        })
      const { default: Aplicaciones } = await import(
        '@/components/cuenta/Aplicaciones.vue'
      )
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () =>
          h(Aplicaciones, {
            door: readyDoor(boot(['apps'])),
            timers: {
              set: (fn) => timers.push(fn) && timers.length,
              clear: () => {},
            },
          }),
      })
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.mount(root)
      await flush()
      const row = root.querySelector('[data-testid="app-taller"]')
      expect(row.textContent).toContain('Instalando Taller, step 1 of 3')
      expect(
        row.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'),
      ).toBe('33')
      expect(timers).toHaveLength(1)
      timers[0]()
      await flush()
      expect(
        root.querySelector('[data-testid="app-taller"]').dataset.status,
      ).toBe('active')
      expect(timers).toHaveLength(1)
    })

    it('«Desactivar» is two taps in place with Boat’s note about what it hides', async () => {
      state.seam.mockImplementation(async (method, payload) => {
        if (method === 'my_apps') return APPS
        if (method === 'deactivate_app')
          return {
            ok: true,
            changed: true,
            app: payload.app,
            status: 'available',
            note: 'Se quita del menú del Escritorio. Tus datos se quedan y puedes volver a activarla cuando quieras.',
          }
        return null
      })
      mount(readyDoor(boot(['apps'])))
      const hrms = await find('[data-testid="app-hrms"]')
      await flush()
      hrms.querySelector('[data-testid="app-desactivar"]').click()
      await flush()
      expect(state.seam).not.toHaveBeenCalledWith(
        'deactivate_app',
        expect.anything(),
      )
      const sure = hrms.querySelector('[data-testid="app-desactivar-si"]')
      expect(sure.textContent.trim()).toBe('Turn off RRHH')
      expect(hrms.textContent).toContain('Tus datos se quedan')
      sure.click()
      await flush()
      expect(state.seam).toHaveBeenCalledWith('deactivate_app', { app: 'hrms' })
      expect(state.toast).toHaveBeenCalledWith(
        'Se quita del menú del Escritorio. Tus datos se quedan y puedes volver a activarla cuando quieras.',
      )
    })

    it('a seam Boat answers as disabled hides the block', async () => {
      state.seam.mockResolvedValue({ ok: false, reason: 'disabled' })
      mount(readyDoor(boot(['apps'])))
      await flush()
      await flush()
      expect(root.querySelector('[data-testid="cuenta-apps"]')).toBeNull()
    })
  })

  describe('Cambiar de plan', () => {
    const QUOTE = {
      ok: true,
      changed: true,
      action: 'change',
      target: { plan: 'premium', plan_name: 'Premium', cycle: 'Mensual' },
      applies: 'now',
      plan_effective_date: '2099-01-01',
      charge_now_mxn: 266.67,
      charge_on: 'next_invoice',
      new_price_mxn: 899,
      new_cycle: 'Mensual',
      message:
        'Cambias a Premium desde hoy. Precio: $899.00 al mes, IVA incluido.',
    }

    it('the plan’s button opens Boat’s quote; «Cambiar de plan» applies it', async () => {
      state.seam.mockImplementation(async (method) => {
        if (method === 'plan_change_quote') return QUOTE
        if (method === 'change_plan') return { ...QUOTE, consent: 'PC-1' }
        return null
      })
      state.read.mockResolvedValue(boot(['plan_change']))
      mount(readyDoor(boot(['plan_change'])))
      await flush()
      const [, premium] = root.querySelectorAll('[data-testid="plan-cambiar"]')
      premium.click()
      const sheet = await find('[data-testid="plan-cambio"]')
      await flush()
      expect(state.seam).toHaveBeenCalledWith('plan_change_quote', {
        target_plan: 'premium',
        cycle: 'Mensual',
      })
      expect(
        sheet
          .querySelector('[data-testid="plan-cambio-monto"]')
          .textContent.trim(),
      ).toBe('$266.67')
      expect(sheet.textContent).toContain('Then $899.00 a month, IVA included')
      expect(sheet.textContent).toContain(
        'Your plan changes on 1 de enero de 2099.',
      )
      expect(document.body.textContent).not.toContain(
        'Muelle confirms the change',
      )
      document.querySelector('[data-testid="plan-cambio-confirmar"]').click()
      await flush()
      const [, payload] = state.seam.mock.calls.find(
        ([m]) => m === 'change_plan',
      )
      expect(payload).toMatchObject({
        target_plan: 'premium',
        cycle: 'Mensual',
      })
      expect(payload.idempotency_key).toBeTruthy()
      expect(state.toast).toHaveBeenCalledWith('Plan changed')
      expect(state.mutate).not.toHaveBeenCalledWith(
        'request_plan',
        expect.anything(),
      )
    })

    it('«Pagar por año» quotes the yearly cycle; Boat sending it to Muelle keeps the request', async () => {
      state.seam.mockResolvedValue({
        ok: false,
        reason: 'support_only',
        message:
          'Este cambio de plan lo hace soporte. Solicítalo y te avisamos.',
        next: 'request_plan',
      })
      mount(readyDoor(boot(['plan_change'])))
      await flush()
      const current = root.querySelector('[data-current="true"]')
      // Boat quotes the yearly price in the sheet: none of ours beside the button.
      expect(current.textContent).not.toContain('$4,990')
      current.querySelector('[data-testid="plan-anual"]').click()
      const refused = await find('[data-testid="plan-cambio-negado"]')
      await flush()
      expect(state.seam).toHaveBeenCalledWith('plan_change_quote', {
        target_plan: 'pro',
        cycle: 'Anual',
      })
      expect(refused.textContent).toContain(
        'Este cambio de plan lo hace soporte.',
      )
      // A request carries the plan, never the cycle: the cycle goes to support.
      button('Request the change', refused).click()
      await flush()
      expect(state.support).toEqual([
        'I want to switch my plan Pro to the yearly cycle.',
      ])
      // Another plan Boat sends to Muelle keeps the request it always was.
      const [basico] = root.querySelectorAll('[data-testid="plan-cambiar"]')
      basico.click()
      const again = await find('[data-testid="plan-cambio-negado"]')
      await flush()
      button('Request the change', again).click()
      const confirm = await find('[data-testid="cuenta-confirmar"]')
      expect(confirm.textContent).toContain('Muelle confirms the change')
    })
  })

  describe('a plan change Boat scheduled', () => {
    it('shows under the current plan and «Cancelar el cambio programado» undoes it', async () => {
      const scheduledQuote = {
        ok: true,
        changed: true,
        action: 'cancel',
        current: { plan: 'pro', plan_name: 'Pro', cycle: 'Mensual' },
        target: { plan: 'pro', plan_name: 'Pro', cycle: 'Mensual' },
        pending: {
          plan: {
            plan: 'basico',
            cycle: null,
            effective_date: '2099-12-01',
            blocked: null,
            installing: false,
          },
        },
        message: 'Cancelas el cambio programado; tu plan sigue igual.',
      }
      let pendingOn = true
      state.seam.mockImplementation(async (method, payload) => {
        if (method === 'plan_change_quote' && payload.target_plan === 'pro')
          return pendingOn
            ? scheduledQuote
            : { ok: false, reason: 'same_plan', message: 'Ya tienes ese plan.' }
        if (method === 'change_plan') {
          pendingOn = false
          return { ok: true, changed: true, action: 'cancel' }
        }
        return null
      })
      state.read.mockResolvedValue(boot(['plan_change']))
      mount(readyDoor(boot(['plan_change'])))
      const line = await find('[data-testid="plan-programado"]')
      await flush()
      expect(state.seam).toHaveBeenCalledWith('plan_change_quote', {
        target_plan: 'pro',
        cycle: 'Mensual',
      })
      expect(line.closest('[data-current="true"]')).not.toBeNull()
      expect(line.textContent).toContain(
        'You switch to Básico on 1 de diciembre de 2099.',
      )
      const [basico] = root.querySelectorAll('#cuenta-planes ~ ul > li')
      expect(basico.textContent).toContain(
        'Scheduled for 1 de diciembre de 2099',
      )
      expect(basico.querySelector('[data-testid="plan-cambiar"]')).toBeNull()
      line.querySelector('[data-testid="plan-programado-cancelar"]').click()
      const sheet = await find('[data-testid="plan-cambio"]')
      await flush()
      expect(document.querySelector('[role="dialog"] h2').textContent).toBe(
        'Cancel the scheduled change',
      )
      // Today's plan and cycle: no cycle to pick.
      expect(sheet.querySelector('[role="radiogroup"]')).toBeNull()
      expect(sheet.textContent).toContain('Cancelas el cambio programado')
      const confirm = document.querySelector(
        '[data-testid="plan-cambio-confirmar"]',
      )
      expect(confirm.textContent).toBe('Cancel the scheduled change')
      confirm.click()
      await flush()
      const [, payload] = state.seam.mock.calls.find(
        ([m]) => m === 'change_plan',
      )
      expect(payload).toMatchObject({ target_plan: 'pro', cycle: 'Mensual' })
      expect(state.toast).toHaveBeenCalledWith('Scheduled change cancelled')
      await flush()
      expect(root.querySelector('[data-testid="plan-programado"]')).toBeNull()
    })

    it('a scheduled switch to the yearly cycle hides «Pagar cada año» and offers the undo', async () => {
      state.seam.mockImplementation(async (method, payload) =>
        method === 'plan_change_quote' && payload.target_plan === 'pro'
          ? {
              ok: true,
              changed: true,
              action: 'cancel',
              pending: {
                plan: {
                  plan: null,
                  cycle: 'Anual',
                  effective_date: '2099-12-01',
                },
              },
              message: 'Cancelas el cambio programado; tu plan sigue igual.',
            }
          : null,
      )
      mount(readyDoor(boot(['plan_change'])))
      const line = await find('[data-testid="plan-programado"]')
      await flush()
      expect(line.textContent).toContain(
        'You pay yearly from 1 de diciembre de 2099.',
      )
      const current = root.querySelector('[data-current="true"]')
      expect(current.querySelector('[data-testid="plan-anual"]')).toBeNull()
      expect(
        current.querySelector('[data-testid="plan-programado-cancelar"]'),
      ).not.toBeNull()
    })
  })

  describe('Cambiar de plan on a trial', () => {
    it('Boat changes plans only once activated: a trial keeps the request', async () => {
      const data = boot(['plan_change'], {
        site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 1 },
        meters: { billing: { is_trial: true, monthly_price_mxn: 499 } },
      })
      mount(readyDoor(data))
      await flush()
      root.querySelector('[data-testid="plan-cambiar"]').click()
      const confirm = await find('[data-testid="cuenta-confirmar"]')
      expect(confirm.textContent).toContain('Muelle confirms the change')
      expect(state.seam).not.toHaveBeenCalled()
    })
  })

  describe('the Cuenta page with self-service', () => {
    it('?tab=tienda opens users and cajas; Boat’s «desactiva» step asks support, never Equipo', async () => {
      shellBoot.value = {
        user: { name: 'owner@example.test' },
        account: { cuenta: true, plan: null },
      }
      state.read.mockImplementation(async (fn) =>
        fn === 'bootstrap' ? boot(['seats']) : null,
      )
      state.seam.mockResolvedValue({
        ok: false,
        reason: 'seats_in_use',
        message: 'Tienes 3 usuarios activos. Desactiva 1 para bajar a 2.',
        next: 'deactivate',
        deactivate: { users: 1 },
        active: 3,
      })
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/cuenta', component: Cuenta, meta: { app: 'cuenta' } },
          {
            path: '/equipo',
            name: 'Equipo',
            component: { render: () => null },
          },
        ],
      })
      await router.push('/cuenta?tab=tienda')
      await router.isReady()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(Cuenta) })
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.use(router)
      app.mount(root)
      const refused = await find('[data-testid="usuarios-negado"]')
      await flush()
      expect(refused.textContent).toContain('Desactiva 1 para bajar a 2.')
      button('Ask support for help', refused).click()
      await flush()
      expect(router.currentRoute.value.path).toBe('/cuenta')
      // No support window on this test page: Tienda says where help is.
      expect(root.textContent).toContain(
        'Open Help and choose Report a problem.',
      )
    })

    it('«Ver planes» from a refusal brings the plans into view: users and apps sit above them', async () => {
      shellBoot.value = {
        user: { name: 'owner@example.test' },
        account: { cuenta: true, plan: null },
      }
      state.read.mockImplementation(async (fn) =>
        fn === 'bootstrap' ? boot(['seats']) : null,
      )
      state.seam.mockImplementation(async (method, payload) => {
        if (method === 'seats_quote' && payload.extra_users === 0) return SEATS
        return {
          ok: false,
          reason: 'over_plan_total',
          message:
            'Tu plan Pro permite máximo 2 usuarios en total. Cambia de plan para tener más.',
          next: 'plan_change',
          max_total: 2,
        }
      })
      const scrolled = []
      Element.prototype.scrollIntoView = function () {
        scrolled.push(this.id)
      }
      try {
        const router = createRouter({
          history: createMemoryHistory(),
          routes: [
            { path: '/cuenta', component: Cuenta, meta: { app: 'cuenta' } },
          ],
        })
        await router.push('/cuenta?tab=tienda')
        await router.isReady()
        root = document.createElement('div')
        document.body.appendChild(root)
        app = createApp({ render: () => h(Cuenta) })
        app.config.globalProperties.__ = (...args) => window.__(...args)
        app.use(router)
        app.mount(root)
        const users = await find('[data-testid="usuarios-users"]')
        await flush()
        users.querySelector('[data-testid="usuarios-mas"]').click()
        const refused = await find('[data-testid="cambio-negado"]')
        await flush()
        expect(refused.textContent).toContain('máximo 2 usuarios en total')
        button('See plans', refused).click()
        await flush()
        // The sheet closes and the plans' title comes up under the bar.
        expect(
          document.querySelector('[data-testid="usuarios-cambio"]'),
        ).toBeNull()
        for (let i = 0; i < 40 && !scrolled.includes('cuenta-planes'); i++)
          await new Promise((resolve) => setTimeout(resolve, 25))
        expect(scrolled).toContain('cuenta-planes')
        expect(router.currentRoute.value.query.tab).toBe('tienda')
        // The closed sheet hands focus back to «+», which scrolls to it: the
        // plans come back under the bar.
        const plus = root.querySelector('[data-testid="usuarios-mas"]')
        scrolled.length = 0
        plus.focus()
        plus.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(scrolled).toContain('cuenta-planes')
        // Once the owner touches the page, it is theirs.
        root.firstElementChild.dispatchEvent(
          new Event('pointerdown', { bubbles: true }),
        )
        scrolled.length = 0
        plus.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
        await new Promise((resolve) => setTimeout(resolve, 200))
        expect(scrolled).toEqual([])
      } finally {
        delete Element.prototype.scrollIntoView
      }
    })
  })
})

// Mi cuenta › Tienda › «Tu tienda en línea» (Boat capability «storefront_address»):
// the store's address with Boat's word on it (Funcionando, Conectando…, Sin
// dirección); «Elegir dirección» opens a sheet that checks the name with Boat as
// it is typed and «Conectar» connects it once Boat says it is free; a connecting
// address is read again by itself until it works, with no button to press; and
// «Enciende tu tienda» lists what doco checks, each step with where it is
// fixed, turning the store on only when all pass, for the system's
// administrator, with Boat's refusal in its words. Without the capability Tienda
// shows none of it and asks nothing new.
describe('cuentaTiendaEnLinea', () => {
  beforeAll(() => useStubs('cuentaTiendaEnLinea'))

  const ZONE = 'tiendas.example'

  const NONE = {
    ok: true,
    zone: ZONE,
    address: null,
    url: null,
    state: 'none',
    slow: false,
    message: null,
    can_choose: true,
    blocked: null,
    suggested: 'acme',
    published: false,
  }

  const CONNECTING = {
    ...NONE,
    address: `acme.${ZONE}`,
    url: `https://acme.${ZONE}`,
    state: 'connecting',
    can_choose: false,
    suggested: null,
  }

  const LIVE = { ...CONNECTING, state: 'live' }

  const ITEMS = [
    {
      key: 'address',
      required: true,
      ok: false,
      label: 'Your shop’s address works',
      hint: 'Choose your shop’s address above.',
      fix: { kind: 'address', label: 'Choose the address' },
    },
    {
      key: 'products',
      required: true,
      ok: false,
      label: 'At least one product published with a price and a photo',
      hint: 'Publish your products in the online shop from Productos.',
      fix: {
        kind: 'route',
        route: '/crm/productos',
        label: 'Open my products',
      },
    },
    {
      key: 'payment',
      required: true,
      ok: true,
      label: 'A way to take orders and be paid',
      hint: 'Buyers can order and pay.',
      fix: null,
    },
    {
      key: 'delivery',
      required: true,
      ok: false,
      label: 'Delivery or pickup at the store',
      hint: 'Offer delivery with its fee, or pickup at the store.',
      fix: {
        kind: 'route',
        route: '/desk/storefront-profile/Tienda#enable_shipping',
        label: 'Open delivery',
      },
    },
    {
      key: 'name',
      required: true,
      ok: false,
      label: 'Your shop’s name',
      hint: 'Give your shop the name buyers see.',
      fix: { kind: 'name', label: 'Save the name' },
    },
    {
      key: 'contact',
      required: true,
      ok: null,
      label: 'How buyers reach you',
      hint: '',
      fix: null,
    },
  ]

  function readiness(over = {}) {
    return {
      ok: true,
      profile: 'Tienda',
      items: ITEMS,
      address: NONE,
      blocked: null,
      on: false,
      profile_on: false,
      published: false,
      can_turn_on: false,
      ready: false,
      owner: true,
      ...over,
    }
  }

  const READY = readiness({
    items: ITEMS.map((item) => ({ ...item, ok: true, fix: null })),
    address: LIVE,
    can_turn_on: true,
    ready: true,
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function find(selector) {
    for (let i = 0; i < 400; i++) {
      const found = document.querySelector(selector)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return null
  }

  const text = (selector) =>
    document.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim()

  beforeEach(() => {
    for (const mock of Object.values(state2)) mock.mockReset()
    window.__ = (value, values) =>
      String(value).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    vi.useRealTimers()
  })

  function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
    })
    app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.use(router)
    app.mount(root)
  }

  describe('the address and the checklist in the owner’s words', () => {
    it('one chip per state', () => {
      expect(stateChip('live')).toEqual({ label: 'Working', tone: 'success' })
      expect(stateChip('connecting')).toEqual({
        label: 'Connecting…',
        tone: 'warning',
      })
      expect(stateChip('none')).toEqual({
        label: 'No address',
        tone: 'neutral',
      })
      expect(stateChip('stalled')).toEqual({
        label: 'Not opening',
        tone: 'danger',
      })
    })

    it('Boat’s answer as the address part shows it', () => {
      const live = addressView(LIVE)
      expect([live.state, live.address, live.url, live.canChoose]).toEqual([
        'live',
        `acme.${ZONE}`,
        `https://acme.${ZONE}`,
        false,
      ])
      expect(live.line).toBe('Buyers open your store at this address.')
      // Connecting has no link yet; Boat's «taking longer» sentence wins when it sends one.
      expect(addressView(CONNECTING).url).toBe(null)
      expect(
        addressView({
          ...CONNECTING,
          slow: true,
          message: 'Está tardando más.',
        }).line,
      ).toBe('Está tardando más.')
      const none = addressView(NONE)
      expect([none.state, none.canChoose, none.suggested, none.zone]).toEqual([
        'none',
        true,
        'acme',
        ZONE,
      ])
      const off = addressView({
        ...NONE,
        can_choose: false,
        blocked: {
          reason: 'no_shop',
          message: 'Primero activa tu tienda en línea.',
          next: 'addons',
        },
      })
      expect(off.blocked).toEqual({
        text: 'Primero activa tu tienda en línea.',
        next: 'addons',
      })
      expect(addressView({ ok: false, reason: 'disabled' })).toEqual({
        hidden: true,
      })
      expect(addressView(null)).toBe(null)
      // An operator's host that does not answer: Boat's sentence, no link.
      const stalled = addressView({
        ...LIVE,
        state: 'stalled',
        message: 'La dirección de tu tienda no abre ahora.',
      })
      expect([stalled.state, stalled.url, stalled.line]).toEqual([
        'stalled',
        null,
        'La dirección de tu tienda no abre ahora.',
      ])
    })

    it('the name as typed: lower case, no accents, hyphens for spaces, no zone', () => {
      expect(typedName('Ferretería López')).toBe('ferreteria-lopez')
      expect(typedName('Mi_Tienda 3')).toBe('mi-tienda-3')
      expect(typedName(`acme.${ZONE}`, ZONE)).toBe('acme')
      expect(typedName('x'.repeat(80))).toHaveLength(63)
    })

    it('Boat’s verdict: Disponible, Ocupada, No válida, in Boat’s words', () => {
      expect(
        verdictView({
          ok: true,
          verdict: 'available',
          available: true,
          address: `acme.${ZONE}`,
          message: 'Está disponible.',
        }),
      ).toEqual({
        label: 'Available',
        tone: 'success',
        text: `Buyers will open your store at acme.${ZONE}.`,
        available: true,
      })
      const taken = verdictView({
        ok: true,
        verdict: 'taken',
        available: false,
        message: 'Esa dirección ya la usa otra tienda.',
      })
      expect([taken.label, taken.tone, taken.text]).toEqual([
        'Taken',
        'warning',
        'Esa dirección ya la usa otra tienda.',
      ])
      for (const verdict of ['reserved', 'invalid', 'own_system'])
        expect(verdictView({ ok: true, verdict, available: false }).label).toBe(
          'Not valid',
        )
      const unchecked = verdictView({
        ok: true,
        verdict: 'unverified',
        available: false,
        message: 'No pudimos revisar ese nombre.',
      })
      expect([unchecked.label, unchecked.text, unchecked.available]).toEqual([
        '',
        'No pudimos revisar ese nombre.',
        false,
      ])
      const limited = verdictView({
        ok: false,
        reason: 'rate_limited',
        message: 'Espera un minuto.',
      })
      expect([limited.label, limited.text, limited.available]).toEqual([
        '',
        'Espera un minuto.',
        false,
      ])
    })

    it('each step and where it is fixed', () => {
      const rows = checklistRows(readiness())
      expect(rows.map((row) => [row.key, row.state])).toEqual([
        ['address', 'missing'],
        ['products', 'missing'],
        ['payment', 'ok'],
        ['delivery', 'missing'],
        ['name', 'missing'],
        ['contact', 'unknown'],
      ])
      expect(rows[4].fix).toEqual({ kind: 'name', label: 'Save the name' })
      expect(rows[0].fix).toEqual({
        kind: 'address',
        label: 'Choose the address',
      })
      expect(rows[1].fix).toEqual({
        kind: 'shell',
        label: 'Open my products',
        to: '/productos',
      })
      expect(rows[3].fix).toEqual({
        kind: 'href',
        label: 'Open delivery',
        href: '/desk/storefront-profile/Tienda#enable_shipping',
      })
      expect(rows[2].fix).toBe(null)
    })

    it('«Encender tienda» says why it waits', () => {
      expect(turnOnView(readiness({ on: true })).on).toBe(true)
      expect(turnOnView(readiness({ owner: false })).reason).toBe(
        'Only whoever runs the system can turn the store on.',
      )
      expect(turnOnView(readiness()).reason).toBe(
        'Complete the steps above to turn it on.',
      )
      expect(turnOnView(READY)).toEqual({ on: false, can: true, reason: '' })
      expect(
        turnOnRefusal({
          ok: false,
          message: 'Muelle todavía pide:',
          missing: [{ label: 'Nombre de la tienda', hint: 'Ponle nombre.' }],
        }),
      ).toEqual({
        text: 'Muelle todavía pide:',
        missing: [{ label: 'Nombre de la tienda', hint: 'Ponle nombre.' }],
      })
    })
  })

  describe('choosing and connecting the address', () => {
    it('«Elegir dirección» checks the shop’s own name and connects it', async () => {
      state2.readiness.mockResolvedValue(readiness())
      state2.seam.mockImplementation(async (method, payload) => {
        if (method === 'storefront_address_check')
          return {
            ok: true,
            name: payload.name,
            address: `${payload.name}.${ZONE}`,
            verdict: 'available',
            available: true,
            message: 'Está disponible.',
          }
        return CONNECTING
      })
      mount(TiendaEnLinea)
      await flush()
      expect(text('[data-testid="tienda-direccion-estado"]')).toBe('No address')
      ;(await find('[data-testid="tienda-direccion-elegir"]')).click()
      const field = await find('[data-testid="direccion-nombre"]')
      await flush()
      expect(field.value).toBe('acme')
      expect(text('[data-testid="direccion-zona"]')).toBe(`.${ZONE}`)
      expect(state2.seam).toHaveBeenCalledWith('storefront_address_check', {
        name: 'acme',
      })
      expect(text('[data-testid="direccion-veredicto"]')).toContain('Available')
      const connect = document.querySelector(
        '[data-testid="direccion-conectar"]',
      )
      expect(connect.disabled).toBe(false)
      state2.readiness.mockResolvedValue(readiness({ address: CONNECTING }))
      connect.click()
      await flush()
      expect(state2.seam).toHaveBeenCalledWith('storefront_address_connect', {
        name: 'acme',
      })
      expect(document.querySelector('[role="dialog"]')).toBe(null)
      expect(text('[data-testid="tienda-direccion-estado"]')).toBe(
        'Connecting…',
      )
      expect(text('[data-testid="tienda-direccion-linea"]')).toBe(
        'Muelle is connecting it. It takes a few minutes; you do not have to stay here.',
      )
      expect(state2.toast).toHaveBeenCalledWith('Connecting your address')
    })

    it('a taken name says so in Boat’s words and «Conectar» waits', async () => {
      state2.readiness.mockResolvedValue(
        readiness({ address: { ...NONE, suggested: null } }),
      )
      state2.seam.mockImplementation(async (method, payload) =>
        method === 'storefront_address_check'
          ? {
              ok: true,
              name: payload.name,
              verdict: 'taken',
              available: false,
              message: 'Esa dirección ya la usa otra tienda.',
            }
          : null,
      )
      mount(TiendaEnLinea)
      await flush()
      ;(await find('[data-testid="tienda-direccion-elegir"]')).click()
      const field = await find('[data-testid="direccion-nombre"]')
      expect(text('[data-testid="direccion-veredicto"]')).toBe(
        'Type a name to check it.',
      )
      field.value = 'Otra Tienda'
      field.dispatchEvent(new Event('input'))
      expect(field.value).toBe('otra-tienda')
      await new Promise((resolve) => setTimeout(resolve, 450))
      await flush()
      expect(state2.seam).toHaveBeenCalledWith('storefront_address_check', {
        name: 'otra-tienda',
      })
      const veredicto = document.querySelector(
        '[data-testid="direccion-veredicto"]',
      )
      expect(
        veredicto.querySelector('[data-ui-status]').textContent.trim(),
      ).toBe('Taken')
      expect(veredicto.textContent).toContain(
        'Esa dirección ya la usa otra tienda.',
      )
      expect(
        document.querySelector('[data-testid="direccion-conectar"]').disabled,
      ).toBe(true)
    })

    it('a name taken between the check and «Conectar» is refused there', async () => {
      state2.readiness.mockResolvedValue(readiness())
      state2.seam.mockImplementation(async (method) =>
        method === 'storefront_address_check'
          ? {
              ok: true,
              verdict: 'available',
              available: true,
              address: `acme.${ZONE}`,
            }
          : {
              ok: false,
              reason: 'taken',
              message: 'Esa dirección ya la usa otra tienda.',
            },
      )
      mount(TiendaEnLinea)
      await flush()
      ;(await find('[data-testid="tienda-direccion-elegir"]')).click()
      await find('[data-testid="direccion-nombre"]')
      await flush()
      document.querySelector('[data-testid="direccion-conectar"]').click()
      await flush()
      expect(document.querySelector('[role="dialog"]')).not.toBe(null)
      expect(text('[data-testid="direccion-veredicto"]')).toContain('Taken')
      expect(state2.toast).not.toHaveBeenCalled()
    })

    it('a connecting address is read again by itself until it works', async () => {
      vi.useFakeTimers()
      state2.readiness.mockResolvedValue(readiness({ address: CONNECTING }))
      state2.seam.mockResolvedValue(CONNECTING)
      mount(TiendaEnLinea)
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()
      expect(text('[data-testid="tienda-direccion-estado"]')).toBe(
        'Connecting…',
      )
      expect(state2.seam).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(POLL_MS)
      expect(state2.seam).toHaveBeenCalledTimes(1)
      expect(state2.seam).toHaveBeenCalledWith('storefront_address_state')
      state2.seam.mockResolvedValue(LIVE)
      state2.readiness.mockResolvedValue(readiness({ address: LIVE }))
      await vi.advanceTimersByTimeAsync(POLL_MS)
      await nextTick()
      expect(text('[data-testid="tienda-direccion-estado"]')).toBe('Working')
      expect(
        document.querySelector('[data-testid="tienda-direccion-url"]').href,
      ).toBe(`https://acme.${ZONE}/`)
      // Working: the checklist is read again and the reads stop.
      expect(state2.readiness).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(POLL_MS * 3)
      expect(state2.seam).toHaveBeenCalledTimes(2)
      // The page offers no button to check it again.
      expect(document.body.textContent).not.toMatch(/Refresh|Check status/)
    })

    it('a store not on yet says what comes first, with its way there', async () => {
      state2.readiness.mockResolvedValue(
        readiness({
          address: {
            ...NONE,
            can_choose: false,
            suggested: null,
            blocked: {
              reason: 'no_shop',
              message: 'Primero activa tu tienda en línea en Complementos.',
              next: 'addons',
            },
          },
        }),
      )
      const acts = []
      mount(TiendaEnLinea, { onAct: (key) => acts.push(key) })
      await flush()
      expect(
        document.querySelector('[data-testid="tienda-direccion-elegir"]'),
      ).toBe(null)
      const negada = await find('[data-testid="tienda-direccion-negada"]')
      expect(negada.textContent).toContain('Primero activa tu tienda en línea')
      negada.querySelector('button').click()
      expect(acts).toEqual(['addons'])
    })
  })

  describe('«Enciende tu tienda»', () => {
    it('each step says what is missing and links to its fix', async () => {
      state2.readiness.mockResolvedValue(readiness())
      mount(TiendaEnLinea)
      await flush()
      const steps = await find('[data-testid="tienda-pasos"]')
      expect(
        [...steps.querySelectorAll('li')].map((li) => li.dataset.state),
      ).toEqual(['missing', 'missing', 'ok', 'missing', 'missing', 'unknown'])
      const products = document.querySelector(
        '[data-testid="tienda-paso-products"] a',
      )
      expect([
        products.textContent.trim(),
        products.getAttribute('href'),
      ]).toEqual(['Open my products', '/productos'])
      const delivery = document.querySelector(
        '[data-testid="tienda-paso-delivery"] a',
      )
      expect(delivery.getAttribute('href')).toBe(
        '/desk/storefront-profile/Tienda#enable_shipping',
      )
      const button = document.querySelector(
        '[data-testid="tienda-encender-boton"]',
      )
      expect(button.disabled).toBe(true)
      expect(text('#tienda-encender-motivo')).toBe(
        'Complete the steps above to turn it on.',
      )
    })

    it('«Encender tienda» turns it on when every step passes', async () => {
      state2.readiness.mockResolvedValue(READY)
      state2.turnOn.mockResolvedValue({
        ...READY,
        ok: true,
        changed: true,
        on: true,
        published: true,
        profile_on: true,
      })
      mount(TiendaEnLinea)
      await flush()
      const button = await find('[data-testid="tienda-encender-boton"]')
      expect(button.disabled).toBe(false)
      button.click()
      await flush()
      expect(state2.turnOn).toHaveBeenCalledTimes(1)
      expect(text('[data-testid="tienda-encendida"]')).toBe(
        'Your store is online. See my store',
      )
      expect(state2.toast).toHaveBeenCalledWith('Your store is online.')
    })

    it('Boat’s refusal shows its words and what it still asks for', async () => {
      state2.readiness.mockResolvedValue(READY)
      state2.turnOn.mockResolvedValue({
        ...READY,
        ok: false,
        reason: 'platform_refused',
        message: 'Muelle todavía pide esto antes de poner tu tienda en línea:',
        missing: [
          { label: 'Nombre de la tienda', hint: 'Ponle nombre a tu tienda.' },
        ],
      })
      mount(TiendaEnLinea)
      await flush()
      ;(await find('[data-testid="tienda-encender-boton"]')).click()
      await flush()
      const negado = document.querySelector(
        '[data-testid="tienda-encender-negado"]',
      )
      expect(text('[data-testid="tienda-encender-negado"] p')).toBe(
        'Muelle todavía pide esto antes de poner tu tienda en línea:',
      )
      expect(
        [...negado.querySelectorAll('li')].map((li) => li.textContent.trim()),
      ).toEqual(['Nombre de la tienda: Ponle nombre a tu tienda.'])
      expect(state2.toast).not.toHaveBeenCalled()
    })

    it('only the system’s administrator can turn it on; the sentence says so', async () => {
      state2.readiness.mockResolvedValue({
        ...READY,
        owner: false,
        can_turn_on: false,
      })
      mount(TiendaEnLinea)
      await flush()
      const button = await find('[data-testid="tienda-encender-boton"]')
      expect(button.disabled).toBe(true)
      expect(text('#tienda-encender-motivo')).toBe(
        'Only whoever runs the system can turn the store on.',
      )
      button.click()
      await flush()
      expect(state2.turnOn).not.toHaveBeenCalled()
    })

    it('a failed read offers to try again', async () => {
      state2.readiness.mockRejectedValueOnce(new Error('network'))
      state2.readiness.mockResolvedValue(readiness())
      mount(TiendaEnLinea)
      await flush()
      const retry = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Try again',
      )
      expect(retry).toBeTruthy()
      retry.click()
      await flush()
      expect(await find('[data-testid="tienda-pasos"]')).not.toBe(null)
    })
  })

  describe('what the block says when a step comes first', () => {
    it('the store not on in Muelle is said once, above, with «Ver complementos»', async () => {
      const blocked = {
        reason: 'no_shop',
        message: 'Primero activa tu tienda en línea en Complementos.',
        next: 'addons',
      }
      state2.readiness.mockResolvedValue(
        readiness({
          items: [],
          address: { ...NONE, can_choose: false, suggested: null, blocked },
          blocked: {
            message: blocked.message,
            next: 'addons',
            reason: 'no_shop',
          },
        }),
      )
      mount(TiendaEnLinea)
      await flush()
      expect(await find('[data-testid="tienda-direccion-negada"]')).not.toBe(
        null,
      )
      expect(document.querySelector('[data-testid="tienda-encender"]')).toBe(
        null,
      )
      expect(
        document.body.textContent.split('Primero activa tu tienda').length - 1,
      ).toBe(1)
    })

    it('a store with no settings yet asks support, with its button', async () => {
      state2.readiness.mockResolvedValue(
        readiness({
          items: [],
          profile: null,
          blocked: {
            message: 'Tu tienda todavía no tiene su configuración.',
            next: 'support',
            reason: 'no_profile',
          },
        }),
      )
      const acts = []
      mount(TiendaEnLinea, { onAct: (key) => acts.push(key) })
      await flush()
      const block = await find('[data-testid="tienda-encender-bloqueo"]')
      expect(block.textContent).toContain('Tu tienda todavía no tiene')
      block.querySelector('button').click()
      expect(acts).toEqual(['support'])
      expect(
        document.querySelector('[data-testid="tienda-encender-boton"]'),
      ).toBe(null)
    })

    it('the store’s name is saved in its step and the steps are read again', async () => {
      state2.readiness.mockResolvedValue(readiness())
      state2.seam.mockResolvedValue({ ok: true, shop_name: 'Ferretería Acme' })
      mount(TiendaEnLinea)
      await flush()
      const field = await find('[data-testid="tienda-nombre"]')
      const save = document.querySelector(
        '[data-testid="tienda-nombre-guardar"]',
      )
      expect(save.disabled).toBe(true)
      field.value = '  Ferretería Acme '
      field.dispatchEvent(new Event('input'))
      await flush()
      expect(save.disabled).toBe(false)
      save.click()
      await flush()
      expect(state2.seam).toHaveBeenCalledWith('storefront_shop_name', {
        name: 'Ferretería Acme',
      })
      expect(state2.readiness).toHaveBeenCalledTimes(2)
      expect(state2.toast).toHaveBeenCalledWith('Name saved')
    })

    it('a refused name says Boat’s words in the step', async () => {
      state2.readiness.mockResolvedValue(readiness())
      state2.seam.mockResolvedValue({
        ok: false,
        reason: 'invalid_name',
        message: 'Escribe el nombre de tu tienda, de 1 a 80 letras.',
      })
      mount(TiendaEnLinea)
      await flush()
      const field = await find('[data-testid="tienda-nombre"]')
      field.value = 'Acme'
      field.dispatchEvent(new Event('input'))
      await flush()
      document.querySelector('[data-testid="tienda-nombre-guardar"]').click()
      await flush()
      expect(text('[data-testid="tienda-nombre-error"]')).toBe(
        'Escribe el nombre de tu tienda, de 1 a 80 letras.',
      )
      expect(state2.readiness).toHaveBeenCalledTimes(1)
    })
  })

  describe('Boat switching the choice off', () => {
    it('doco passes Boat’s refusal on, so the block is not drawn', async () => {
      state2.readiness.mockResolvedValue(
        readiness({
          address: { ok: false, reason: 'disabled', message: 'No.' },
        }),
      )
      mount(TiendaEnLinea)
      await flush()
      expect(
        document.querySelector('[data-testid="cuenta-tienda-en-linea"]'),
      ).toBe(null)
    })

    it('a connecting tab stops reading and hides once Boat says it is off', async () => {
      vi.useFakeTimers()
      state2.readiness.mockResolvedValue(readiness({ address: CONNECTING }))
      state2.seam.mockResolvedValue({ ok: false, reason: 'disabled' })
      mount(TiendaEnLinea)
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()
      expect(
        document.querySelector('[data-testid="cuenta-tienda-en-linea"]'),
      ).not.toBe(null)
      await vi.advanceTimersByTimeAsync(POLL_MS)
      await nextTick()
      expect(state2.seam).toHaveBeenCalledTimes(1)
      expect(
        document.querySelector('[data-testid="cuenta-tienda-en-linea"]'),
      ).toBe(null)
      await vi.advanceTimersByTimeAsync(POLL_MS * 3)
      expect(state2.seam).toHaveBeenCalledTimes(1)
    })

    it('any other refusal stops the reads and keeps the last answer', async () => {
      vi.useFakeTimers()
      state2.readiness.mockResolvedValue(readiness({ address: CONNECTING }))
      state2.seam.mockResolvedValue({ ok: false, reason: 'rate_limited' })
      mount(TiendaEnLinea)
      await vi.advanceTimersByTimeAsync(POLL_MS)
      await vi.advanceTimersByTimeAsync(POLL_MS * 3)
      expect(state2.seam).toHaveBeenCalledTimes(1)
      expect(text('[data-testid="tienda-direccion-estado"]')).toBe(
        'Connecting…',
      )
    })
  })

  describe('Tienda shows it only where Boat offers it', () => {
    function door(capabilities) {
      const data = {
        site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
        meters: { billing: { is_trial: false, monthly_price_mxn: 499 } },
        invoices: [],
        store: { current_plan: 'pro', plans: [], addons: [] },
        payment_state: { status: 'ready', authoritative: true, invoices: {} },
        ...(capabilities ? { capabilities } : {}),
      }
      const pagos = createPagos({
        read: (...args) => state2.read(...args),
        mutate: (...args) => state2.mutate(...args),
        navigate: vi.fn(),
        openSupport: () => true,
        timers: { set: () => 0, clear: () => {} },
      })
      pagos.boot.value = data
      pagos.loading.value = false
      pagos.resolvePaymentState(data.payment_state)
      return pagos
    }

    it('without «storefront_address»: no block and nothing asked', async () => {
      state2.seam.mockResolvedValue(null)
      mount(CuentaTienda, { door: door(['apps']) })
      await flush()
      expect(
        document.querySelector('[data-testid="cuenta-tienda-en-linea"]'),
      ).toBe(null)
      expect(state2.readiness).not.toHaveBeenCalled()
      expect(state2.seam.mock.calls.map((call) => call[0])).not.toContain(
        'storefront_address_state',
      )
    })

    it('with it: the block reads doco’s checklist once', async () => {
      state2.seam.mockResolvedValue(null)
      state2.readiness.mockResolvedValue(readiness())
      mount(CuentaTienda, { door: door(['storefront_address']) })
      expect(await find('[data-testid="cuenta-tienda-en-linea"]')).not.toBe(
        null,
      )
      await flush()
      expect(state2.readiness).toHaveBeenCalledTimes(1)
    })
  })

  // «Cupones en la tienda en línea» (doco storefront_online_coupons): one switch
  // for whether the online checkout takes coupons, its own read under the steps.
  describe('«Cupones en la tienda en línea»', () => {
    const SHOP = { profile: 'Tienda', on: true, can_change: true }
    const couponSwitch = () =>
      document.querySelector('[data-testid="tienda-cupones-switch"]')

    it('reads doco’s answer as the row shows it', () => {
      expect(couponsView(null)).toBe(null)
      expect(couponsView({ profile: null, on: true })).toBe(null)
      expect(couponsView(SHOP)).toEqual({ on: true, canChange: true })
      expect(couponsView({ profile: 'Tienda', on: false })).toEqual({
        on: false,
        canChange: false,
      })
      // an older answer without `on` reads as on, like the cell
      expect(couponsView({ profile: 'Tienda' }).on).toBe(true)
    })

    it('the owner turns it off; the cell’s answer stays and the toast says it', async () => {
      state2.readiness.mockResolvedValue(READY)
      state2.coupons.mockResolvedValue(SHOP)
      state2.saveCoupons.mockResolvedValue({ ...SHOP, on: false })
      mount(TiendaEnLinea)
      await flush()
      const button = await find('[data-testid="tienda-cupones-switch"]')
      expect(
        [
          ...document.querySelectorAll(
            '[data-testid="tienda-cupones"] label span',
          ),
        ].map((span) => span.textContent.trim()),
      ).toEqual([
        'Coupons in the online store',
        'Your customers can use coupons when they pay online. Turn it off if you sell online only at list prices.',
      ])
      expect(button.getAttribute('aria-checked')).toBe('true')
      button.click()
      await flush()
      expect(state2.saveCoupons).toHaveBeenCalledWith(false)
      expect(couponSwitch().getAttribute('aria-checked')).toBe('false')
      expect(state2.toast).toHaveBeenCalledWith(
        'Your online store takes no coupons now.',
      )
    })

    it('a refusal puts the switch back and says why', async () => {
      state2.readiness.mockResolvedValue(READY)
      state2.coupons.mockResolvedValue(SHOP)
      state2.saveCoupons.mockRejectedValue({ messages: ['No tienes permiso.'] })
      mount(TiendaEnLinea)
      await flush()
      ;(await find('[data-testid="tienda-cupones-switch"]')).click()
      await flush()
      expect(couponSwitch().getAttribute('aria-checked')).toBe('true')
      expect(state2.toastError).toHaveBeenCalled()
    })

    it('whoever cannot change it reads it, disabled, with who can', async () => {
      state2.readiness.mockResolvedValue(READY)
      state2.coupons.mockResolvedValue({
        ...SHOP,
        on: false,
        can_change: false,
      })
      mount(TiendaEnLinea)
      await flush()
      const button = await find('[data-testid="tienda-cupones-switch"]')
      expect(button.disabled).toBe(true)
      expect(button.getAttribute('aria-checked')).toBe('false')
      expect(text('[data-testid="tienda-cupones-solo-ver"]')).toBe(
        'Whoever runs the system can change it.',
      )
      button.click()
      await flush()
      expect(state2.saveCoupons).not.toHaveBeenCalled()
    })

    it('no row where there is no shop or the read is refused', async () => {
      state2.readiness.mockResolvedValue(READY)
      state2.coupons.mockRejectedValue(new Error('403'))
      mount(TiendaEnLinea)
      await flush()
      expect(
        await find(
          '[data-testid="tienda-pasos"], [data-testid="tienda-encendida"], [data-testid="tienda-encender-boton"]',
        ),
      ).not.toBe(null)
      expect(document.querySelector('[data-testid="tienda-cupones"]')).toBe(
        null,
      )
    })
  })

  describe('Storefront profile shelf and checkout note', () => {
    const PROFILE_STATE = {
      profile: 'Tienda',
      featured_source: 'featured',
      featured_group: '',
      checkout_note: '',
      campaign_theme: '',
      categories_title: '',
      featured_categories: [],
      restrict_public_prices: false,
      retail_price_groups: [],
      quote_only_groups: [],
      hide_public_discounts: false,
      groups: ['Accesorios', 'Audio', 'Hogar'],
      can_change: true,
    }

    it('parses doco profile settings answer cleanly', () => {
      expect(profileSettingsView(null)).toBe(null)
      expect(profileSettingsView({ profile: null })).toBe(null)
      expect(profileSettingsView(PROFILE_STATE)).toEqual({
        source: 'featured',
        group: '',
        note: '',
        campaignTheme: '',
        categoriesTitle: '',
        featuredCategories: [],
        restrictPublicPrices: false,
        retailPriceGroups: [],
        quoteOnlyGroups: [],
        hidePublicDiscounts: false,
        groups: ['Accesorios', 'Audio', 'Hogar'],
        canChange: true,
      })
      expect(
        profileSettingsView({
          ...PROFILE_STATE,
          featured_source: 'item_group',
          featured_group: ' Audio ',
          checkout_note: ' Empaque discreto ',
          campaign_theme: 'azul',
          categories_title: ' Encuentra lo tuyo. ',
          featured_categories: ['Celulares', 'Audio', 'Celulares'],
          restrict_public_prices: true,
          retail_price_groups: ['Accesorios', 'Celulares'],
          quote_only_groups: ['Refacciones'],
          hide_public_discounts: true,
          can_change: false,
        }),
      ).toEqual({
        source: 'item_group',
        group: 'Audio',
        note: 'Empaque discreto',
        campaignTheme: 'azul',
        categoriesTitle: 'Encuentra lo tuyo.',
        featuredCategories: ['Celulares', 'Audio'],
        restrictPublicPrices: true,
        retailPriceGroups: ['Accesorios', 'Celulares'],
        quoteOnlyGroups: ['Refacciones'],
        hidePublicDiscounts: true,
        groups: ['Accesorios', 'Audio', 'Hogar'],
        canChange: false,
      })
    })

    it('lets the owner configure shelf, checkout note, campaign style, home categories, and price policy', async () => {
      state2.readiness.mockResolvedValue(READY)
      state2.coupons.mockResolvedValue({
        profile: 'Tienda',
        on: true,
        can_change: true,
      })
      state2.profileSettings.mockResolvedValue(PROFILE_STATE)
      state2.saveProfileSettings.mockResolvedValue({
        ...PROFILE_STATE,
        featured_source: 'item_group',
        featured_group: 'Audio',
        checkout_note: 'Empaque 100% discreto',
        campaign_theme: 'azul',
        categories_title: 'Encuentra lo tuyo.',
        featured_categories: ['Celulares', 'Audio'],
        restrict_public_prices: true,
        retail_price_groups: ['Accesorios', 'Celulares'],
        quote_only_groups: ['Refacciones'],
        hide_public_discounts: true,
      })
      mount(TiendaEnLinea)
      await flush()
      const origin = await find('[data-testid="tienda-fila-origen"]')
      origin.value = 'item_group'
      origin.dispatchEvent(new Event('change'))
      await flush()
      const category = await find('[data-testid="tienda-fila-categoria"]')
      category.value = 'Audio'
      category.dispatchEvent(new Event('change'))
      const noteInput = document.querySelector(
        '[data-testid="tienda-nota-pago"]',
      )
      noteInput.value = 'Empaque 100% discreto'
      noteInput.dispatchEvent(new Event('input'))
      const themeSelect = document.querySelector(
        '[data-testid="tienda-estilo-campana"]',
      )
      themeSelect.value = 'azul'
      themeSelect.dispatchEvent(new Event('change'))
      const titleInput = document.querySelector(
        '[data-testid="tienda-titulo-categorias"]',
      )
      titleInput.value = 'Encuentra lo tuyo.'
      titleInput.dispatchEvent(new Event('input'))
      const featInput = document.querySelector(
        '[data-testid="tienda-categorias-inicio"]',
      )
      featInput.value = 'Celulares\nAudio'
      featInput.dispatchEvent(new Event('input'))
      const restrictBox = document.querySelector(
        '[data-testid="tienda-precios-restringidos"]',
      )
      restrictBox.checked = true
      restrictBox.dispatchEvent(new Event('change'))
      await flush()
      const retailInput = await find('[data-testid="tienda-categorias-precio"]')
      retailInput.value = 'Accesorios\nCelulares'
      retailInput.dispatchEvent(new Event('input'))
      const quoteInput = document.querySelector(
        '[data-testid="tienda-categorias-cotizacion"]',
      )
      quoteInput.value = 'Refacciones'
      quoteInput.dispatchEvent(new Event('input'))
      const listOnlyBox = document.querySelector(
        '[data-testid="tienda-solo-precio-lista"]',
      )
      listOnlyBox.checked = true
      listOnlyBox.dispatchEvent(new Event('change'))
      await flush()
      const saveBtn = document.querySelector(
        '[data-testid="tienda-perfil-guardar"]',
      )
      expect(saveBtn.disabled).toBe(false)
      saveBtn.click()
      await flush()
      expect(state2.saveProfileSettings).toHaveBeenCalledWith({
        featured_source: 'item_group',
        featured_group: 'Audio',
        checkout_note: 'Empaque 100% discreto',
        campaign_theme: 'azul',
        categories_title: 'Encuentra lo tuyo.',
        featured_categories: ['Celulares', 'Audio'],
        restrict_public_prices: 1,
        retail_price_groups: ['Accesorios', 'Celulares'],
        quote_only_groups: ['Refacciones'],
        hide_public_discounts: 1,
      })
      expect(state2.toast).toHaveBeenCalledWith('Store settings saved.')
    })

    it('renders read-only controls when the user cannot change settings', async () => {
      state2.readiness.mockResolvedValue(READY)
      state2.profileSettings.mockResolvedValue({
        ...PROFILE_STATE,
        can_change: false,
      })
      mount(TiendaEnLinea)
      await flush()
      const origin = await find('[data-testid="tienda-fila-origen"]')
      expect(origin.disabled).toBe(true)
      expect(
        document.querySelector('[data-testid="tienda-perfil-guardar"]'),
      ).toBe(null)
      expect(text('[data-testid="tienda-perfil-solo-ver"]')).toBe(
        'Whoever runs the system can change it.',
      )
    })

    it('hides the block when the read fails or there is no shop', async () => {
      state2.readiness.mockResolvedValue(READY)
      state2.profileSettings.mockRejectedValue(new Error('403'))
      mount(TiendaEnLinea)
      await flush()
      expect(document.querySelector('[data-testid="tienda-perfil"]')).toBe(null)
    })
  })
})
