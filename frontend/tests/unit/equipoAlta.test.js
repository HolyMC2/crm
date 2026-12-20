import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createPagos } from '@/components/cuenta/pagos'
import {
  createSeatStep,
  cuentaRoute,
  seatOffer,
  seatsOnTheWay,
} from '@/components/cuenta/seatStep'
import { changeTitle } from '@/components/cuenta/usuarios'
import SeatStepSheet from '@/components/cuenta/SeatStepSheet.vue'
import { lazySeatStep } from '@/composables/useEquipo'
import {
  altaTitle,
  estadoTone,
  piezas,
  tipoLabel,
} from '@/composables/useAltas'

const state = vi.hoisted(() => ({ toast: vi.fn(), seam: null }))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: vi.fn(),
    toast: { success: (...args) => state.toast(...args), error: vi.fn() },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled', 'theme'],
      emits: ['click'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'button',
            { disabled: props.disabled, onClick: () => emit('click') },
            props.label,
          ),
    },
  }
})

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

// Mi cuenta's quote sheet asks Boat through the relay module itself.
vi.mock('@/components/cuenta/api', async (importOriginal) => ({
  ...(await importOriginal()),
  seam: (...args) => state.seam(...args),
}))

const state2 = vi.hoisted(() => ({
  calls: [],
  photos: [],
  detalle: null,
  lista: null,
  decidir: null,
  proponer: null,
  enviar: null,
}))

vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  const route = { name: '', params: {}, query: {}, fullPath: '/' }
  const router = {
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    beforeEach: vi.fn(),
    afterEach: vi.fn(),
    currentRoute: { value: route },
  }
  return {
    useRoute: () => route,
    useRouter: () => router,
    RouterLink: {
      props: ['to'],
      setup:
        (_, { slots }) =>
        () =>
          h('a', slots.default?.()),
    },
  }
})

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true) }
})

vi.mock('@/composables/useAltas', async (importOriginal) => ({
  ...(await importOriginal()),
  altasApi: async (method, args) => {
    state2.calls.push([method, args])
    if (method === 'boot') return { photo_cap: 4, can_propose: true }
    if (method === 'ubicaciones') return { rows: [] }
    if (method === 'proponer')
      return state2.proponer ? state2.proponer(args) : { name: 'ALTA-00001' }
    if (method === 'detalle') return state2.detalle
    if (method === 'lista') return state2.lista || { rows: [] }
    if (method === 'enviar') return state2.enviar ? state2.enviar(args) : {}
    if (method === 'decidir')
      return state2.decidir
        ? state2.decidir(args)
        : { item: 'IPN1', item_name: 'Conector FPC', said: [] }
    return {}
  },
  sendAltaPhoto: async (alta, file) => {
    state2.photos.push([alta, file.name])
    return { alta }
  },
}))

// «Agregar 1 usuario» from an alta the plan's cap refused (Equipo): what the
// refusal offers comes from who asks and what Boat sells. The owner on a Boat
// with «seats» buys one in place: Boat's unit price on the button, Mi cuenta's
// quote sheet preset to one more, «Agregar 1 usuario» calls set_seats and the
// alta that asked goes again. Without the capability the way is Mi cuenta ›
// Tienda (or Boat's own next step); anyone else is told to ask the owner.
describe('equipoSeatStep', () => {
  const QUOTE = {
    ok: true,
    changed: false,
    users: {
      included: 2,
      extra: 1,
      extra_target: 1,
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
  }

  const boot = (capabilities = ['seats'], local = {}) => ({
    site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
    meters: { seats: { max_users: 3, max_sucursales: 1 } },
    seats_local: { users_used: 3, sucursales_used: 1, ...local },
    invoices: [],
    payment_state: { status: 'ready', authoritative: true, invoices: {} },
    capabilities,
  })

  describe('what a refusal at the cap offers', () => {
    it('someone who cannot open Mi cuenta is told to ask the owner, with no money', () => {
      expect(seatOffer({ allowed: false, key: 'users' })).toEqual({
        mode: 'ask',
        label: 'Ask the owner to add a user.',
      })
      expect(seatOffer({ allowed: false, key: 'sucursales' }).label).toBe(
        'Ask the owner to add a register.',
      )
    })

    it('without the capability, or without a readable plan, the way is Mi cuenta › Tienda', () => {
      const store = {
        mode: 'link',
        label: 'See plans in My account',
        act: 'plans',
        text: '',
      }
      expect(
        seatOffer({ allowed: true, data: boot([]), seats: null, key: 'users' }),
      ).toEqual(store)
      expect(seatOffer({ allowed: true, data: null, key: 'users' })).toEqual(
        store,
      )
      expect(
        seatOffer({
          allowed: true,
          data: boot(),
          seats: { refusal: { ok: false, reason: 'disabled' } },
          key: 'users',
        }),
      ).toEqual(store)
      expect(cuentaRoute('plans')).toEqual({
        path: '/cuenta',
        query: { tab: 'tienda' },
      })
    })

    it('a refusal from Boat says Boat’s sentence with its own next step', () => {
      const offer = seatOffer({
        allowed: true,
        data: boot(),
        seats: {
          refusal: {
            ok: false,
            reason: 'trial',
            message: 'Activa tu plan para agregar usuarios o cajas.',
            next: 'activate_plan',
          },
        },
        key: 'users',
      })
      expect(offer).toMatchObject({
        mode: 'link',
        text: 'Activa tu plan para agregar usuarios o cajas.',
        label: 'Activate your plan',
        act: 'activate',
      })
      expect(cuentaRoute(offer.act)).toEqual({
        path: '/cuenta',
        query: { activar: '1' },
      })
    })

    it('a plan that sells no extra users points to the plans', () => {
      const quote = {
        ...QUOTE,
        users: { ...QUOTE.users, unit_price_mxn: 0 },
      }
      expect(
        seatOffer({
          allowed: true,
          data: boot(),
          seats: { quote },
          key: 'users',
        }),
      ).toMatchObject({
        mode: 'link',
        act: 'plans',
        text: 'Your plan does not sell extra ones; another plan may include more.',
      })
    })

    it('the owner on a Boat that sells seats buys one at Boat’s price, IVA included', () => {
      const offer = seatOffer({
        allowed: true,
        data: boot(),
        seats: { quote: QUOTE },
        key: 'users',
      })
      expect(offer).toEqual({
        mode: 'buy',
        label: 'Add 1 user for $99.00 a month, IVA included',
        change: { key: 'users', extra: 1, planned: 1, target: 2 },
      })
    })

    it('with a decrease scheduled, one more is one more than today, never a smaller decrease', () => {
      const quote = {
        ...QUOTE,
        users: {
          ...QUOTE.users,
          extra: 2,
          extra_target: 2,
          scheduled_extra: 0,
        },
      }
      const offer = seatOffer({
        allowed: true,
        data: boot(['seats'], { users_cap: 4 }),
        seats: { quote },
        key: 'users',
      })
      expect(offer.mode).toBe('buy')
      expect(offer.change).toEqual({
        key: 'users',
        extra: 2,
        planned: 0,
        target: 3,
      })
      const { extra, planned, target } = offer.change
      expect(changeTitle('users', extra, target, planned)).toBe('Add 1 user')
    })

    it('a seat Boat has that has not reached the site offers to check again, not to buy', () => {
      // Boat: 2 included + 2 extra; the site still caps at 3.
      const quote = { ...QUOTE, users: { ...QUOTE.users, extra: 2 } }
      const waiting = boot(['seats'], { users_cap: 3 })
      expect(seatsOnTheWay(quote, waiting, 'users')).toBe(1)
      expect(
        seatOffer({
          allowed: true,
          data: waiting,
          seats: { quote },
          key: 'users',
        }),
      ).toEqual({
        mode: 'wait',
        label:
          'Your plan already has one more user; it takes a moment to reach this system.',
      })
      // The cap arrived and the plan is full again: one more is a new purchase.
      const arrived = boot(['seats'], { users_cap: 4 })
      expect(seatsOnTheWay(quote, arrived, 'users')).toBe(0)
      expect(
        seatOffer({
          allowed: true,
          data: arrived,
          seats: { quote },
          key: 'users',
        }).mode,
      ).toBe('buy')
      // No limit on the site, or no figure from it: nothing to compare.
      expect(
        seatsOnTheWay(quote, boot(['seats'], { users_cap: 0 }), 'users'),
      ).toBe(0)
      expect(seatsOnTheWay(quote, boot(), 'users')).toBeNull()
    })

    it('without the site’s cap, a purchase from this page a moment ago still waits', () => {
      const args = { allowed: true, data: boot(), seats: { quote: QUOTE } }
      expect(seatOffer({ ...args, key: 'users', bought: true })).toEqual({
        mode: 'wait',
        label:
          'Your plan already has one more user; it takes a moment to reach this system.',
      })
      expect(seatOffer({ ...args, key: 'users', bought: false }).mode).toBe(
        'buy',
      )
      // With the site's cap, the comparison decides.
      expect(
        seatOffer({
          ...args,
          data: boot(['seats'], { users_cap: 3 }),
          key: 'users',
          bought: true,
        }).mode,
      ).toBe('buy')
    })
  })

  describe('the page’s seat step', () => {
    function io(seamAnswer = async () => QUOTE) {
      return {
        read: vi.fn(async (fn) => (fn === 'bootstrap' ? boot() : null)),
        mutate: vi.fn(),
        seam: vi.fn(seamAnswer),
      }
    }
    const pagos = async () => ({
      createPagos: (options) =>
        createPagos({ ...options, timers: { set: () => 0, clear: () => {} } }),
    })

    it('reads Boat once a minute and opens the quote sheet preset to one more', async () => {
      let clock = 0
      const fake = io()
      const step = createSeatStep({
        allowed: () => true,
        navigate: vi.fn(),
        pagos,
        io: fake,
        now: () => clock,
      })
      const offer = await step.offer('users')
      expect(offer.mode).toBe('buy')
      expect(offer.label).toBe('Add 1 user for $99.00 a month, IVA included')
      expect(fake.read).toHaveBeenCalledWith('bootstrap', { require_fresh: 1 })
      expect(fake.seam).toHaveBeenCalledWith('seats_quote', { extra_users: 0 })
      await step.offer('users')
      expect(fake.read).toHaveBeenCalledTimes(1)
      clock = 61_000
      await step.offer('users')
      expect(fake.read).toHaveBeenCalledTimes(2)

      const answers = []
      offer.run((result) => answers.push(result))
      expect(step.open.value).toBe(true)
      expect(step.change.value).toEqual({
        key: 'users',
        extra: 1,
        planned: 1,
        target: 2,
      })
      step.done()
      expect(step.open.value).toBe(false)
      expect(answers).toEqual([true])
      step.dispose()
    })

    it('closing settles «no change», a way out settles «left» and goes there', async () => {
      const navigate = vi.fn()
      const step = createSeatStep({
        allowed: () => true,
        navigate,
        pagos,
        io: io(),
      })
      const offer = await step.offer('users')
      const answers = []
      offer.run((result) => answers.push(result))
      step.close()
      offer.run((result) => answers.push(result))
      step.act('pay')
      expect(answers).toEqual([false, 'left'])
      expect(navigate).toHaveBeenCalledWith({
        path: '/cuenta',
        query: { tab: 'facturacion' },
      })
    })

    it('reopened after a purchase, the alta offers no second buy until the cap arrives', async () => {
      let clock = 0
      let cap = 3
      let extra = 1
      const fake = {
        read: vi.fn(async (fn) =>
          fn === 'bootstrap' ? boot(['seats'], { users_cap: cap }) : null,
        ),
        mutate: vi.fn(),
        seam: vi.fn(async () => ({
          ...QUOTE,
          users: { ...QUOTE.users, extra, extra_target: extra },
        })),
      }
      const step = createSeatStep({
        allowed: () => true,
        navigate: vi.fn(),
        pagos,
        io: fake,
        now: () => clock,
      })
      const first = await step.offer('users')
      expect(first.mode).toBe('buy')
      const answers = []
      first.run((result) => answers.push(result))
      // Boat applies the seat at once; the site's cap follows later.
      extra = 2
      step.done({ ok: true, applied: ['users'], scheduled: [] })
      expect(answers).toEqual([true])
      // A new alta sheet a moment later: the seat is on its way, nothing to buy.
      clock = 10_000
      const again = await step.offer('users')
      expect(again).toEqual({
        mode: 'wait',
        label:
          'Your plan already has one more user; it takes a moment to reach this system.',
      })
      expect(again.run).toBeUndefined()
      // A wait is read again each time; once the cap is here and full, one more is a sale.
      cap = 4
      clock = 20_000
      const later = await step.offer('users')
      expect(later.mode).toBe('buy')
      later.run(() => {})
      expect(step.change.value.target).toBe(3)
      step.dispose()
    })

    it('without the site’s cap, the page remembers its purchase for a few minutes', async () => {
      let clock = 0
      const fake = io()
      const step = createSeatStep({
        allowed: () => true,
        navigate: vi.fn(),
        pagos,
        io: fake,
        now: () => clock,
      })
      ;(await step.offer('users')).run(() => {})
      step.done({ ok: true, applied: ['users'] })
      clock = 60_000
      expect((await step.offer('users')).mode).toBe('wait')
      clock = 6 * 60_000
      expect((await step.offer('users')).mode).toBe('buy')
      step.dispose()
    })

    it('a change that adds none of this seat brings the alta back as it was', async () => {
      let clock = 0
      const step = createSeatStep({
        allowed: () => true,
        navigate: vi.fn(),
        pagos,
        io: io(),
        now: () => clock,
      })
      const answers = []
      ;(await step.offer('users')).run((result) => answers.push(result))
      step.done({ ok: true, applied: [], scheduled: ['users'] })
      expect(answers).toEqual([false])
      clock = 1_000
      expect((await step.offer('users')).mode).toBe('buy')
      step.dispose()
    })

    it('someone without Mi cuenta never reads the plan', async () => {
      const fake = io()
      const step = createSeatStep({
        allowed: () => false,
        navigate: vi.fn(),
        pagos,
        io: fake,
      })
      expect(await step.offer('users')).toEqual({
        mode: 'ask',
        label: 'Ask the owner to add a user.',
      })
      expect(fake.read).not.toHaveBeenCalled()
      expect(fake.seam).not.toHaveBeenCalled()
    })

    it('Equipo loads the step with the first refusal that asks for it', async () => {
      const lazy = lazySeatStep({ allowed: () => false, navigate: vi.fn() })
      expect(lazy.step.value).toBeNull()
      expect((await lazy.offer('users')).mode).toBe('ask')
      expect(typeof lazy.step.value.offer).toBe('function')
    })
  })

  describe('«Agregar 1 usuario» in the quote sheet', () => {
    let app, root
    beforeEach(() => {
      state.toast.mockReset()
      window.__ = (text, values) =>
        String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    })
    afterEach(() => {
      app?.unmount()
      root?.remove()
    })
    const flush = async () => {
      for (let i = 0; i < 10; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        await nextTick()
      }
    }

    it('quotes one more, applies it with set_seats and lets the alta go again', async () => {
      const fake = {
        read: vi.fn(async (fn) => (fn === 'bootstrap' ? boot() : null)),
        mutate: vi.fn(),
        seam: vi.fn(async (method, payload) => {
          if (method === 'seats_quote' && payload.extra_users === 2)
            return {
              ...QUOTE,
              users: { ...QUOTE.users, extra_target: 2 },
              changed: true,
              increase: ['users'],
              decrease: [],
              charge_now_mxn: 66,
              charge_on: 'next_invoice',
              monthly_delta_mxn: 99,
            }
          if (method === 'seats_quote') return QUOTE
          if (method === 'set_seats')
            return {
              ok: true,
              changed: true,
              applied: ['users'],
              scheduled: [],
            }
          return null
        }),
      }
      state.seam = fake.seam
      const step = createSeatStep({
        allowed: () => true,
        navigate: vi.fn(),
        pagos: async () => ({
          createPagos: (options) =>
            createPagos({
              ...options,
              timers: { set: () => 0, clear: () => {} },
            }),
        }),
        io: fake,
      })
      const offer = await step.offer('users')
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(SeatStepSheet, { step }) })
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.mount(root)
      const answers = []
      offer.run((result) => answers.push(result))
      await flush()
      expect(document.querySelector('[role="dialog"] h2').textContent).toBe(
        'Add 1 user',
      )
      const confirm = document.querySelector('[data-testid="cambio-confirmar"]')
      expect(confirm.textContent).toBe('Add 1 user')
      confirm.click()
      await flush()
      const [, payload] = fake.seam.mock.calls.find(([m]) => m === 'set_seats')
      expect(payload.extra_users).toBe(2)
      expect(payload.idempotency_key).toBeTruthy()
      expect(state.toast).toHaveBeenCalledWith('You added 1 user')
      expect(answers).toEqual([true])
    })
  })
})

// «Registrar algo nuevo» and «Altas por revisar»: the worker's form sends the row,
// then each photo, then hands it over; nothing goes without a photo or a name. The
// alta page shows the assistant's proposal and, to who decides, the three ways out;
// «Dar de alta» sends the name and group the person kept.
describe('altas', () => {
  let app

  let host

  async function mount(path, props = {}) {
    const page = (await import(`@/pages/${path}.vue`)).default
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(page, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
    await settle()
    return host
  }

  async function settle() {
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r))
    await nextTick()
  }

  function type(input, value) {
    input.value = value
    input.dispatchEvent(new Event('input'))
  }

  beforeEach(() => {
    state2.calls = []
    state2.photos = []
    state2.decidir = null
    state2.proponer = null
    state2.enviar = null
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:foto')
    globalThis.URL.revokeObjectURL = vi.fn()
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  describe('words', () => {
    it('counts pieces and names the alta by the best name it has', () => {
      expect(piezas(1)).toBe('1 piece')
      expect(piezas(10)).toBe('10 pieces')
      expect(
        altaTitle({ propuesta: { nombre: 'Conector FPC' }, nombre: 'fpc' }),
      ).toBe('Conector FPC')
      expect(altaTitle({ propuesta: {}, nombre: 'fpc a26' })).toBe('fpc a26')
      expect(estadoTone('Por revisar')).toBe('warning')
      expect(tipoLabel('Se usa en el taller')).toBe('Used in the workshop')
    })
  })

  describe('Registrar algo nuevo', () => {
    it('waits for a photo or a name, then sends the row, the photos and hands it over', async () => {
      const root = await mount('AltaNueva')
      const send = root.querySelector('[data-alta-enviar]')
      expect(send.disabled).toBe(true)
      expect(root.querySelector('[data-alta-falta]').textContent).toContain(
        'Take a photo or write what it is.',
      )
      const input = root.querySelector('[data-alta-camara] input')
      const file = new File(['x'], 'etiqueta.jpg', { type: 'image/jpeg' })
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new Event('change'))
      type(root.querySelector('[data-alta-nombre]'), 'pin de carga a26')
      await nextTick()
      expect(root.querySelectorAll('[data-alta-foto]').length).toBe(1)
      expect(send.disabled).toBe(false)
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await settle()
      const methods = state2.calls.map(([m]) => m)
      expect(methods.slice(-2)).toEqual(['proponer', 'enviar'])
      // the hand-over keeps one id, so a resend tells the owners once
      const asked = state2.calls.find(([m]) => m === 'proponer')[1]
      expect(state2.calls.find(([m]) => m === 'enviar')[1]).toEqual({
        alta: 'ALTA-00001',
        request_id: `${asked.request_id}-enviar`,
      })
      expect(state2.calls.find(([m]) => m === 'proponer')[1]).toMatchObject({
        nombre: 'pin de carga a26',
        cantidad: 1,
        tipo: 'Para vender',
      })
      expect(state2.photos).toEqual([['ALTA-00001', 'etiqueta.jpg']])
      expect(root.querySelector('[data-alta-enviada]')).not.toBeNull()
    })

    it('«Enviar» shows the registration on its way at the tap, then sent once Doco has it', async () => {
      let answer
      state2.proponer = () => new Promise((resolve) => (answer = resolve))
      const root = await mount('AltaNueva')
      type(root.querySelector('[data-alta-nombre]'), 'pin de carga a26')
      await nextTick()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await nextTick()
      const shown = root.querySelector('[data-alta-enviada]')
      expect(shown.textContent).toContain('Sending…')
      expect(shown.querySelector('[data-guardando]')).not.toBeNull()
      expect(state2.calls.map(([m]) => m)).not.toContain('enviar')
      answer({ name: 'ALTA-00001' })
      await settle()
      expect(root.querySelector('[data-alta-enviada]').textContent).toContain(
        'Sent',
      )
      expect(root.querySelector('[data-guardando]')).toBeNull()
      expect(state2.calls.map(([m]) => m).slice(-2)).toEqual([
        'proponer',
        'enviar',
      ])
    })

    it('a refused registration comes back as typed with the reason; one refused while the next is typed waits above it', async () => {
      const refused = (text) =>
        Object.assign(new Error(text), { status: 417, messages: [text] })
      let refuse
      state2.proponer = () => new Promise((_, reject) => (refuse = reject))
      const root = await mount('AltaNueva')
      type(root.querySelector('[data-alta-nombre]'), 'pin de carga a26')
      await nextTick()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await nextTick()
      expect(root.querySelector('[data-alta-enviada]')).not.toBeNull()
      refuse(refused('Ese lugar ya no existe. Elige otro.'))
      await settle()
      expect(root.querySelector('[data-alta-enviada]')).toBeNull()
      expect(root.querySelector('[data-alta-nombre]').value).toBe(
        'pin de carga a26',
      )
      expect(root.querySelector('[data-alta-problema]').textContent).toBe(
        'Ese lugar ya no existe. Elige otro.',
      )
      // in the sticky footer, right above «Enviar», never under it
      expect(
        root.querySelector('[data-alta-problema]').nextElementSibling,
      ).toBe(root.querySelector('[data-alta-enviar]'))

      // Sent again, then «Registrar otro» and a second one typed meanwhile.
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await nextTick()
      root.querySelector('[data-alta-otra]').click()
      await nextTick()
      type(root.querySelector('[data-alta-nombre]'), 'flux ycs')
      await nextTick()
      refuse(refused('Ese lugar ya no existe. Elige otro.'))
      await settle()
      expect(root.querySelector('[data-alta-nombre]').value).toBe('flux ycs')
      const held = root.querySelector('[data-alta-no-salio]')
      expect(held.textContent).toContain('«pin de carga a26» was not sent.')
      held.querySelector('[data-alta-abrir-retenida]').click()
      await nextTick()
      expect(root.querySelector('[data-alta-nombre]').value).toBe(
        'pin de carga a26',
      )
      // the draft set aside was never sent: a neutral line, no failure
      const aside = root.querySelector('[data-alta-no-salio]')
      expect(aside.textContent).toContain('flux ycs')
      expect(aside.textContent).not.toContain('was not sent')
      expect(aside.getAttribute('role')).toBeNull()
      expect(aside.className).toContain('bg-surface-gray-2')
    })

    it('two refused while a third is typed are both kept, and each opens as typed', async () => {
      const refused = (text) =>
        Object.assign(new Error(text), { status: 417, messages: [text] })
      const refusals = []
      state2.proponer = () => new Promise((_, reject) => refusals.push(reject))
      const root = await mount('AltaNueva')
      const name = () => root.querySelector('[data-alta-nombre]')
      const lines = () => [...root.querySelectorAll('[data-alta-no-salio]')]
      for (const typed of ['pin de carga a26', 'flex g32']) {
        type(name(), typed)
        await nextTick()
        root.querySelector('form').dispatchEvent(new Event('submit'))
        await nextTick()
        root.querySelector('[data-alta-otra]').click()
        await nextTick()
      }
      type(name(), 'mica 9h')
      await nextTick()
      refusals.shift()(refused('Ese cajón ya no existe.'))
      await settle()
      refusals.shift()(refused('Falta la foto de la etiqueta.'))
      await settle()
      expect(name().value).toBe('mica 9h')
      expect(lines().map((line) => line.textContent)).toEqual([
        expect.stringContaining('«pin de carga a26» was not sent.'),
        expect.stringContaining('«flex g32» was not sent.'),
      ])
      expect(lines()[1].textContent).toContain('Falta la foto de la etiqueta.')

      lines()[0].querySelector('[data-alta-abrir-retenida]').click()
      await nextTick()
      expect(name().value).toBe('pin de carga a26')
      expect(root.querySelector('[data-alta-problema]').textContent).toBe(
        'Ese cajón ya no existe.',
      )
      expect(lines().map((line) => line.textContent.trim())).toEqual([
        expect.stringContaining('«flex g32» was not sent.'),
        expect.stringContaining('mica 9h'),
      ])

      lines()[0].querySelector('[data-alta-abrir-retenida]').click()
      await nextTick()
      expect(name().value).toBe('flex g32')
      // the one just left keeps its reason; the typed one stays neutral
      expect(lines().map((line) => line.textContent)).toEqual([
        expect.stringContaining('mica 9h'),
        expect.stringContaining('Ese cajón ya no existe.'),
      ])
      expect(lines()[0].getAttribute('role')).toBeNull()
      expect(lines()[1].getAttribute('role')).toBe('alert')
    })

    it('a registration whose row was made goes on with the photos and the hand-over when sent again', async () => {
      const refused = (text) =>
        Object.assign(new Error(text), { status: 417, messages: [text] })
      let handOvers = 0
      state2.enviar = () => {
        handOvers += 1
        if (handOvers === 1)
          throw refused('No se pudo avisar. Intenta otra vez.')
        return {}
      }
      const root = await mount('AltaNueva')
      type(root.querySelector('[data-alta-nombre]'), 'pin de carga a26')
      await nextTick()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await settle()
      expect(root.querySelector('[data-alta-problema]').textContent).toBe(
        'No se pudo avisar. Intenta otra vez.',
      )
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await settle()
      const methods = state2.calls.map(([m]) => m)
      expect(methods.filter((m) => m === 'proponer')).toHaveLength(1)
      expect(methods.filter((m) => m === 'enviar')).toHaveLength(2)
      expect(root.querySelector('[data-alta-enviada]').textContent).toContain(
        'Sent',
      )
    })

    it('the kinds and the place read as their labels, no line under them', async () => {
      const root = await mount('AltaNueva')
      const kinds = [...root.querySelectorAll('fieldset label')].map((label) =>
        label.textContent.trim(),
      )
      expect(kinds).toEqual([
        'To sell',
        'Used in the workshop',
        'Tool or equipment',
      ])
      expect(root.textContent).not.toContain('Without a place')
    })
  })

  describe('Altas por revisar', () => {
    it('a card paints the small copy of its first photo, else the photo', async () => {
      const card = (name, extra) => ({
        name,
        estado: 'Por revisar',
        nombre: 'fpc a26',
        tipo: 'Para vender',
        cantidad: 1,
        fotos: [`/private/files/${name}.jpg`],
        ...extra,
      })
      state2.lista = {
        rows: [
          card('ALTA-1', { miniaturas: ['/private/files/ALTA-1-card.webp'] }),
          card('ALTA-2'),
        ],
      }
      const root = await mount('ProductosAltas')
      const src = (name) =>
        root.querySelector(`[data-alta="${name}"] img`)?.getAttribute('src')
      expect(src('ALTA-1')).toBe('/private/files/ALTA-1-card.webp')
      expect(src('ALTA-2')).toBe('/private/files/ALTA-2.jpg')
      // The cards follow the views: no sentence above them.
      expect(root.textContent).not.toContain('The assistant proposes the name')
    })
  })

  describe('Una alta', () => {
    const detalle = (extra = {}) => ({
      name: 'ALTA-00001',
      estado: 'Por revisar',
      nombre: 'fpc a26',
      tipo: 'Para vender',
      cantidad: 10,
      lugar: 'Anaquel A › Caja 3',
      codigo: '43009948',
      quien: 'Jessica',
      fotos: ['/files/a.jpg'],
      agente_estado: 'Lista',
      propuesta: {
        nombre: 'Conector FPC de carga para Samsung A26',
        grupo: 'Centros de Carga',
        compatible: ['Samsung Galaxy A26'],
        etiqueta: '10Pcs Charging FPCA26 A266',
        nota: null,
      },
      parecido: null,
      parecidos: [],
      can_decide: true,
      grupos: ['Centros de Carga', 'Insumos de Taller'],
      money_hidden: false,
      ...extra,
    })

    it('shows the proposal and creates it with the name and group kept', async () => {
      state2.detalle = detalle()
      const root = await mount('Alta', { name: 'ALTA-00001' })
      expect(root.querySelector('[data-alta-propuesta]').textContent).toContain(
        'Conector FPC de carga para Samsung A26',
      )
      root.querySelector('[data-alta-dar]').click()
      await settle()
      const name = document.querySelector('[data-alta-dar-nombre]')
      expect(name.value).toBe('Conector FPC de carga para Samsung A26')
      expect(document.querySelector('[data-alta-dar-grupo]').value).toBe(
        'Centros de Carga',
      )
      document.querySelector('#alta-dar').dispatchEvent(new Event('submit'))
      await settle()
      const [, args] = state2.calls.find(([m]) => m === 'decidir')
      expect(args).toMatchObject({
        alta: 'ALTA-00001',
        accion: 'alta',
        datos: {
          nombre: 'Conector FPC de carga para Samsung A26',
          grupo: 'Centros de Carga',
          codigo: '43009948',
        },
      })
    })

    async function openAndSend(root, kind, form) {
      root.querySelector(`[data-alta-${kind}]`).click()
      await settle()
      document.querySelector(form).dispatchEvent(new Event('submit'))
      await nextTick()
    }

    it('«Dar de alta» says what it is doing at the tap and that it is in only from the answer, reading nothing after', async () => {
      state2.detalle = detalle()
      let answer
      state2.decidir = () => new Promise((resolve) => (answer = resolve))
      const root = await mount('Alta', { name: 'ALTA-00001' })
      await openAndSend(root, 'dar', '#alta-dar')
      expect(document.querySelector('#alta-dar')).toBeNull()
      expect(root.querySelector('[data-alta-acciones]')).toBeNull()
      expect(root.querySelector('[data-alta-guardando]').textContent).toContain(
        'Creating «Conector FPC de carga para Samsung A26»…',
      )
      // It posts stock: nothing says it is in before Doco does.
      expect(root.textContent).toContain('To review')
      expect(root.textContent).not.toContain('is in.')
      answer({
        alta: 'ALTA-00001',
        estado: 'Dada de alta',
        item: 'IPN1',
        item_name: 'Conector FPC',
        said: [],
        decidido_por: 'Ana Ruiz',
      })
      await settle()
      expect(root.querySelector('[data-alta-guardando]')).toBeNull()
      expect(root.textContent).toContain('Created')
      expect(root.textContent).toContain('Conector FPC is in.')
      expect(root.querySelector('[data-alta-decision]').textContent).toContain(
        'Decided by Ana Ruiz.',
      )
      expect(state2.calls.filter(([m]) => m === 'detalle')).toHaveLength(1)
    })

    it('«No» reads as not created at the tap, with the saving mark until Doco answers', async () => {
      state2.detalle = detalle()
      let answer
      state2.decidir = () => new Promise((resolve) => (answer = resolve))
      const root = await mount('Alta', { name: 'ALTA-00001' })
      root.querySelector('[data-alta-no]').click()
      await settle()
      type(document.querySelector('[data-alta-motivo]'), 'Ya lo tenemos')
      await nextTick()
      document.querySelector('#alta-no').dispatchEvent(new Event('submit'))
      await nextTick()
      expect(root.textContent).toContain('Not created')
      expect(root.querySelector('[data-alta-guardando]')).not.toBeNull()
      answer({
        alta: 'ALTA-00001',
        estado: 'Rechazada',
        motivo: 'Ya lo tenemos',
        decidido_por: 'Ana Ruiz',
      })
      await settle()
      expect(root.querySelector('[data-alta-guardando]')).toBeNull()
      expect(root.querySelector('[data-alta-decision]').textContent).toContain(
        'Decided by Ana Ruiz. Ya lo tenemos',
      )
    })

    it('a refused «Dar de alta» takes the sentence back and reopens its sheet as typed, with the reason', async () => {
      state2.detalle = detalle()
      let refuse
      state2.decidir = () => new Promise((_, reject) => (refuse = reject))
      const root = await mount('Alta', { name: 'ALTA-00001' })
      root.querySelector('[data-alta-dar]').click()
      await settle()
      type(document.querySelector('[data-alta-dar-nombre]'), 'Conector A26')
      await nextTick()
      document.querySelector('#alta-dar').dispatchEvent(new Event('submit'))
      await nextTick()
      expect(document.querySelector('#alta-dar')).toBeNull()
      const why =
        'Ya hay un producto con el código 43009948: usa «Es el mismo que…».'
      refuse(Object.assign(new Error(why), { status: 417, messages: [why] }))
      await settle()
      expect(root.querySelector('[data-alta-guardando]')).toBeNull()
      expect(root.querySelector('[data-alta-acciones]')).not.toBeNull()
      expect(document.querySelector('[data-alta-dar-nombre]').value).toBe(
        'Conector A26',
      )
      expect(document.querySelector('#alta-dar').textContent).toContain(why)
    })

    it('a lost answer goes again with the same request id, and the alta read says it went before anything reads as refused', async () => {
      state2.detalle = detalle()
      state2.decidir = () =>
        Promise.reject(
          Object.assign(new Error('offline'), {
            offline: true,
            messages: ['No connection.'],
          }),
        )
      const root = await mount('Alta', { name: 'ALTA-00001' })
      root.querySelector('[data-alta-dar]').click()
      await settle()
      vi.useFakeTimers()
      try {
        document.querySelector('#alta-dar').dispatchEvent(new Event('submit'))
        state2.detalle = detalle({
          estado: 'Dada de alta',
          item: 'IPN1',
          decidido_por: 'Ana Ruiz',
        })
        await vi.advanceTimersByTimeAsync(4500)
      } finally {
        vi.useRealTimers()
      }
      await settle()
      const sent = state2.calls.filter(([m]) => m === 'decidir')
      expect(sent).toHaveLength(3)
      expect(new Set(sent.map(([, a]) => a.request_id)).size).toBe(1)
      expect(root.querySelector('[data-alta-decision]').textContent).toContain(
        'Decided by Ana Ruiz.',
      )
      expect(document.querySelector('#alta-dar')).toBeNull()
      expect(root.textContent).not.toContain('No connection.')
    })

    it('«Es el mismo que…» says it adds or sets the count as picked, and the amber block shows the new stock from the answer', async () => {
      const parecido = {
        item: 'IPN7',
        nombre: 'Conector FPC A26',
        grupo: 'Centros de Carga',
        existencia: 2,
        motivo: '',
      }
      state2.detalle = detalle({ parecido })
      let answer
      state2.decidir = () => new Promise((resolve) => (answer = resolve))
      const root = await mount('Alta', { name: 'ALTA-00001' })
      root.querySelector('[data-alta-mismo]').click()
      await settle()
      const total = [
        ...document.querySelectorAll('#alta-sumar [role="radio"]'),
      ].find((option) => option.textContent.includes('in total'))
      total.click()
      await nextTick()
      document.querySelector('#alta-sumar').dispatchEvent(new Event('submit'))
      await nextTick()
      const saying = root.querySelector('[data-alta-guardando]').textContent
      expect(saying).toContain('Leaving «Conector FPC A26» at 10 pieces…')
      expect(saying).not.toContain('Adding')
      expect(state2.calls.find(([m]) => m === 'decidir')[1].datos).toEqual({
        item: 'IPN7',
        modo: 'contar',
      })
      answer({
        alta: 'ALTA-00001',
        estado: 'Sumada a un producto',
        item: 'IPN7',
        item_name: 'Conector FPC A26',
        antes: 2,
        despues: 10,
        said: [],
        decidido_por: 'Ana Ruiz',
      })
      await settle()
      expect(root.querySelector('[data-alta-parecido]').textContent).toContain(
        '10 in stock there',
      )
      expect(state2.calls.filter(([m]) => m === 'detalle')).toHaveLength(1)
    })

    it('«Sumar» says it adds the pieces while it saves', async () => {
      state2.detalle = detalle({
        parecido: { item: 'IPN7', nombre: 'Conector FPC A26', existencia: 2 },
      })
      state2.decidir = () => new Promise(() => {})
      const root = await mount('Alta', { name: 'ALTA-00001' })
      await openAndSend(root, 'mismo', '#alta-sumar')
      expect(root.querySelector('[data-alta-guardando]').textContent).toContain(
        'Adding 10 pieces to «Conector FPC A26»…',
      )
    })

    it('«No» shows its reason while it saves and says who was told only from the answer', async () => {
      state2.detalle = detalle()
      let answer
      state2.decidir = () => new Promise((resolve) => (answer = resolve))
      const root = await mount('Alta', { name: 'ALTA-00001' })
      root.querySelector('[data-alta-no]').click()
      await settle()
      type(document.querySelector('[data-alta-motivo]'), 'Ya lo tenemos')
      await nextTick()
      document.querySelector('#alta-no').dispatchEvent(new Event('submit'))
      await nextTick()
      expect(root.querySelector('[data-alta-guardando]').textContent).toContain(
        'Not created: Ya lo tenemos',
      )
      expect(root.textContent).not.toContain('was told why')
      answer({
        alta: 'ALTA-00001',
        estado: 'Rechazada',
        motivo: 'Ya lo tenemos',
      })
      await settle()
      expect(root.querySelector('[data-alta-dicho]').textContent).toContain(
        'was told why',
      )
    })

    it('a decision refused after the worker left says why in a toast that opens the alta', async () => {
      const { toast } = await import('frappe-ui')
      const { useRouter } = await import('vue-router')
      toast.error.mockClear()
      useRouter().push.mockClear()
      state2.detalle = detalle()
      let refuse
      state2.decidir = () => new Promise((_, reject) => (refuse = reject))
      const root = await mount('Alta', { name: 'ALTA-00001' })
      await openAndSend(root, 'dar', '#alta-dar')
      expect(root.querySelector('[data-alta-guardando]')).not.toBeNull()
      app.unmount()
      app = null
      const why = 'Ese grupo ya no existe. Elige otro.'
      refuse(Object.assign(new Error(why), { status: 417, messages: [why] }))
      await settle()
      const [said, { action }] = toast.error.mock.calls.at(-1)
      expect(said).toBe(
        `«Conector FPC de carga para Samsung A26» was not created: ${why}`,
      )
      expect(document.querySelector('#alta-dar')).toBeNull()
      expect(action.label).toBe('Open it')
      action.onClick()
      expect(useRouter().push).toHaveBeenCalledWith({
        name: 'Alta',
        params: { name: 'ALTA-00001' },
      })
    })

    it('who waits sees no way to decide, only who decides it', async () => {
      state2.detalle = detalle({ can_decide: false })
      const root = await mount('Alta', { name: 'ALTA-00001' })
      expect(root.querySelector('[data-alta-acciones]')).toBeNull()
      expect(root.querySelector('[data-alta-espera]')).not.toBeNull()
    })
  })
})
