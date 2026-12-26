import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, ref, render } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import FichaView from '@/components/inmobiliaria/FichaView.vue'
import { boltGroupsFor, onStepAnswered } from '@/components/inmobiliaria/pasos'
import { externalLinkOf } from '@/composables/useInmobiliaria'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Button', 'call', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      inmobiliariaAvisos: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(),
          toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
          Button: {
            props: ['label'],
            setup: (props) => () => h('button', props.label),
          },
        }
      },
      inmobiliariaBolt: () => ({ call: vi.fn(), toast: {} }),
      inmobiliariaExternalLink: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(),
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label'],
            setup: (props) => () => h('button', props.label),
          },
        }
      },
      inmobiliariaAlToque: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(),
          toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
          Button: {
            props: ['label', 'loading'],
            setup: (props) => () =>
              h(
                'button',
                { 'aria-busy': props.loading || undefined },
                props.label,
              ),
          },
        }
      },
    },
    () => base,
  )
})

describe('inmobiliariaAvisos', () => {
  beforeAll(() => useStubs('inmobiliariaAvisos'))

  // What the inmobiliaria writers warn about, in their words: a row the batch
  // left out and a row in another currency (patrimonial.traer_movimientos), a
  // late correction (cumplimiento.corregir_aviso) and an email that did not go
  // out (patrimonial.enviar_estado_cuenta).
  const TOMADA =
    'ACC-SINV-2026-00007 ya está en la liquidación LIQ-0003 (borrador).'

  const MONEDA =
    'ACC-PINV-2026-00009 está en USD y la propiedad en MXN; agrégala a mano con el monto convertido.'

  const TARDIA =
    'Pasaron 45 días desde la presentación del 03-09-2026. El portal admite la corrección dentro de los 30 días siguientes al acuse; confirma con el portal antes de presentarla.'

  const CORREO =
    'No se pudo enviar el correo: revisa la cuenta de correo de salida.'

  // An action as inmobiliaria.api.fichas_admin builds it, pressed straight from
  // the ficha (a sheet's answer reaches the same done()).
  const accion = (overrides = {}) => ({
    id: 'traer',
    etiqueta: 'Traer movimientos',
    tipo: 'default',
    habilitada: true,
    metodo: 'inmobiliaria.api.fichas_admin.traer_movimientos_liquidacion',
    args: { liquidacion: 'LIQ-1' },
    exito: 'Movimientos del periodo traídos.',
    ...overrides,
  })

  // The lines of the advisory notice, as the worker reads them.
  function lineas(message) {
    const el = document.createElement('div')
    render(h(message), el)
    const textos = [...el.querySelectorAll('p')].map((p) => p.textContent)
    render(null, el)
    return textos
  }

  describe('Inmobiliaria actions: what the app warns about in its answer reaches the worker', () => {
    let app, root, router, changed
    beforeEach(() => {
      vi.clearAllMocks()
      call.mockReset()
    })
    afterEach(() => {
      app?.unmount()
      root?.remove()
      app = root = router = changed = null
      vi.restoreAllMocks()
    })
    async function mountFicha(acciones) {
      router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:rest(.*)*', component: { render: () => null } }],
      })
      await router.push('/inmobiliaria/liquidacion/LIQ-1')
      await router.isReady()
      changed = vi.fn()
      const ficha = {
        tipo_label: 'Liquidación a propietarios',
        titulo: 'Liquidación LIQ-1',
        doctype: 'Liquidacion a Propietarios',
        name: 'LIQ-1',
        secciones: [],
        acciones,
      }
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({
        render: () => h(FichaView, { ficha, onChanged: changed }),
      })
      app.config.globalProperties.__ = (text) => text
      app.use(router)
      app.mount(root)
    }
    // The worker presses the action and the app answers.
    async function press(id, answer) {
      call.mockResolvedValueOnce(answer)
      root.querySelector(`[data-accion="${id}"]`).click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    it('after «exito» every advisory of the answer shows, each entry of `avisos` and the `advertencia` on its own line, until the worker closes it', async () => {
      await mountFicha([accion()])
      await press('traer', {
        ingresos: 3,
        gastos: 1,
        avisos: [TOMADA, MONEDA],
        advertencia: TARDIA,
      })
      expect(call).toHaveBeenCalledWith(
        'inmobiliaria.api.fichas_admin.traer_movimientos_liquidacion',
        { liquidacion: 'LIQ-1' },
      )
      expect(toast.success).toHaveBeenCalledTimes(1)
      expect(toast.success).toHaveBeenCalledWith(
        'Movimientos del periodo traídos.',
      )
      expect(toast.warning).toHaveBeenCalledTimes(1)
      const [message, options] = toast.warning.mock.calls[0]
      expect(lineas(message)).toEqual([TOMADA, MONEDA, TARDIA])
      expect(toast.warning.mock.invocationCallOrder[0]).toBeGreaterThan(
        toast.success.mock.invocationCallOrder[0],
      )
      // «exito» keeps the toaster's time; the advisories wait for the worker.
      expect(options).toEqual({ duration: Infinity })
      expect(changed).toHaveBeenCalledTimes(1)
    })

    it('an answer without advisories shows only «exito»', async () => {
      await mountFicha([accion()])
      // The keys the app sends empty are no advisory either.
      await press('traer', {
        ingresos: 2,
        gastos: 0,
        avisos: [],
        advertencia: null,
        aviso_correo: null,
      })
      expect(toast.success).toHaveBeenCalledTimes(1)
      expect(toast.success).toHaveBeenCalledWith(
        'Movimientos del periodo traídos.',
      )
      expect(toast.warning).not.toHaveBeenCalled()
      expect(toast.error).not.toHaveBeenCalled()
      expect(changed).toHaveBeenCalledTimes(1)
    })

    it('a blocked action does nothing: no call, no notice, no reload', async () => {
      await mountFicha([
        accion({
          habilitada: false,
          motivo: 'Tu usuario no puede preparar liquidaciones.',
          solucion: 'Pide a un administrador inmobiliario que lo haga.',
        }),
      ])
      await press('traer', { avisos: [TOMADA], advertencia: TARDIA })
      expect(call).not.toHaveBeenCalled()
      expect(toast.success).not.toHaveBeenCalled()
      expect(toast.warning).not.toHaveBeenCalled()
      expect(changed).not.toHaveBeenCalled()
    })

    it('a late correction: after «Corrección preparada.» the warning shows and the new aviso opens', async () => {
      await mountFicha([
        accion({
          id: 'corregir',
          etiqueta: 'Corregir aviso presentado',
          metodo: 'inmobiliaria.api.fichas_admin.corregir_aviso',
          args: { aviso: 'AV-1' },
          exito: 'Corrección preparada.',
          abrir: 'url',
        }),
      ])
      await press('corregir', {
        aviso: 'AV-2',
        url: '/crm/inmobiliaria/aviso/AV-2',
        advertencia: TARDIA,
      })
      expect(toast.success).toHaveBeenCalledWith('Corrección preparada.')
      expect(toast.warning).toHaveBeenCalledTimes(1)
      expect(lineas(toast.warning.mock.calls[0][0])).toEqual([TARDIA])
      expect(router.currentRoute.value.fullPath).toBe(
        '/inmobiliaria/aviso/AV-2',
      )
      expect(changed).not.toHaveBeenCalled()
    })

    it('a statement sent by WhatsApp: the chat opens, the email that did not go out shows and the ficha reloads', async () => {
      const open = vi.spyOn(window, 'open').mockImplementation(() => null)
      await mountFicha([
        accion({
          id: 'estado-R1',
          etiqueta: 'Enviar estado de cuenta a Ana López',
          metodo: 'inmobiliaria.api.patrimonial.enviar_estado_cuenta',
          args: { liquidacion: 'LIQ-1', row_name: 'R1' },
          externo: 'whatsapp_url',
          exito: 'Estado de cuenta enviado.',
        }),
      ])
      const chat = 'https://wa.me/5215512345678?text=Estado%20de%20cuenta'
      await press('estado-R1', {
        propietario: 'Ana López',
        whatsapp_url: chat,
        email_enviado: false,
        enlace: 'https://inmo.test/estado-de-cuenta/abc',
        aviso: null,
        aviso_correo: CORREO,
      })
      expect(open).toHaveBeenCalledWith(chat, '_blank', 'noopener')
      expect(toast.warning).toHaveBeenCalledTimes(1)
      expect(lineas(toast.warning.mock.calls[0][0])).toEqual([CORREO])
      // An outside step still shows no «exito».
      expect(toast.success).not.toHaveBeenCalled()
      expect(changed).toHaveBeenCalledTimes(1)
    })

    it('the SAT file opens and the ficha reloads; the notices the file carries (`avisos`) are no warning', async () => {
      const open = vi.spyOn(window, 'open').mockImplementation(() => null)
      await mountFicha([
        accion({
          id: 'archivo-mes',
          etiqueta: 'Preparar archivo de todo el mes',
          metodo: 'inmobiliaria.api.fichas_admin.preparar_archivo_aviso',
          args: { aviso: 'AV-1', mes_completo: 1 },
          externo: 'archivo',
          exito: 'Archivo del mes listo para subirlo al portal del SAT.',
        }),
      ])
      const archivo = '/private/files/Aviso-PLD-2026-09-mes-completo.xml'
      await press('archivo-mes', {
        archivo,
        nombre: 'Aviso-PLD-2026-09-mes-completo.xml',
        avisos: ['AV-1', 'AV-3'],
      })
      expect(open).toHaveBeenCalledWith(archivo, '_blank', 'noopener')
      expect(toast.warning).not.toHaveBeenCalled()
      expect(changed).toHaveBeenCalledTimes(1)
    })
  })
})

describe('inmobiliariaBolt', async () => {
  beforeAll(() => useStubs('inmobiliariaBolt'))

  const { accionOf, blockedText, boltGroupsOf } = await import(
    '@/composables/useInmobiliaria'
  )

  const ficha = {
    acciones: [
      {
        id: 'expediente',
        etiqueta: 'Expediente del cliente',
        tipo: 'default',
        habilitada: true,
        url: '/crm/inmobiliaria/expediente/X',
      },
      {
        id: 'cancelar',
        etiqueta: 'Cancelar venta',
        tipo: 'danger',
        habilitada: true,
      },
      {
        id: 'firmar',
        etiqueta: 'Firmar promesa',
        tipo: 'primary',
        habilitada: true,
      },
      {
        id: 'renta',
        etiqueta: 'Facturar la renta del mes',
        tipo: 'default',
        habilitada: false,
        motivo: 'Las rentas las factura administración.',
        solucion: 'Pide a administración que facture la renta del mes.',
      },
    ],
  }

  describe('the record bolt of Inmobiliaria', () => {
    it('lists the next step first, the other steps after it and the cancels in their own group last', () => {
      const [pasos, otras] = boltGroupsOf(ficha)
      expect(pasos.title).toBe('Siguiente paso')
      expect(pasos.items.map((i) => i.label)).toEqual([
        'Firmar promesa',
        'Expediente del cliente',
        'Facturar la renta del mes',
      ])
      expect(otras.title).toBe('Cancelar o deshacer')
      expect(otras.items.map((i) => i.label)).toEqual(['Cancelar venta'])
    })

    it('keeps a blocked action in its place and says why and what to do', () => {
      const renta = boltGroupsOf(ficha)[0].items[2]
      expect(renta.allowed).toBe(false)
      expect(renta.reason).toBe(
        'Las rentas las factura administración. Pide a administración que facture la renta del mes.',
      )
      expect(
        blockedText({
          motivo: 'Falta el RFC.',
          solucion: { etiqueta: 'Captúralo.' },
        }),
      ).toBe('Falta el RFC. Captúralo.')
    })

    it('a pick names its action by id; anything else is no action', () => {
      expect(accionOf(ficha, 'accion:firmar').etiqueta).toBe('Firmar promesa')
      expect(accionOf(ficha, 'accion:nada')).toBeNull()
      expect(accionOf(ficha, 'editar')).toBeNull()
    })

    it('a record without actions has no bolt groups', () => {
      expect(boltGroupsOf({ acciones: [] })).toEqual([])
      expect(boltGroupsOf(null)).toEqual([])
    })
  })
})

describe('inmobiliariaExternalLink', () => {
  beforeAll(() => useStubs('inmobiliariaExternalLink'))

  const PORTAL_SAT = 'https://sppld.sat.gob.mx/'

  // The aviso's action as inmobiliaria.api.fichas_admin builds it.
  const portal = (overrides = {}) => ({
    id: 'portal',
    etiqueta: 'Abrir el portal del SAT',
    tipo: 'default',
    habilitada: true,
    url: PORTAL_SAT,
    external: true,
    ...overrides,
  })

  describe('Inmobiliaria actions that lead out of the app: the SAT portal opens in a new tab', () => {
    let app, root
    afterEach(() => {
      app?.unmount()
      root?.remove()
      app = root = null
    })
    async function mountFicha(ficha) {
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:rest(.*)*', component: { render: () => null } }],
      })
      await router.push('/inmobiliaria/aviso/AV-1')
      await router.isReady()
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({ render: () => h(FichaView, { ficha }) })
      app.config.globalProperties.__ = (text) => text
      app.use(router)
      app.mount(root)
    }

    it('an external https action is a link out: its address, a new tab, no opener and no referrer', () => {
      expect(externalLinkOf(portal())).toEqual({
        href: PORTAL_SAT,
        target: '_blank',
        rel: 'noopener noreferrer',
      })
    })

    it('an https address the app does not mark external is not a link out', () => {
      for (const external of [undefined, false, 1, 'true'])
        expect(externalLinkOf(portal({ external }))).toEqual({})
    })

    it('marked external, only an https address leads out: http, //host, javascript: and /crm/ paths do not', () => {
      for (const url of [
        'http://sppld.sat.gob.mx/',
        '//sppld.sat.gob.mx/',
        'javascript:alert(1)',
        '/crm/inmobiliaria/aviso/AV-1',
        undefined,
      ])
        expect(externalLinkOf(portal({ url }))).toEqual({})
    })

    it('a missing action is no link out', () => {
      expect(externalLinkOf()).toEqual({})
      expect(externalLinkOf(null)).toEqual({})
      expect(externalLinkOf({})).toEqual({})
    })

    it('on the aviso screen «Abrir el portal del SAT» is an anchor to the portal in a new tab; blocked, in-app and unmarked actions keep theirs', async () => {
      await mountFicha({
        tipo_label: 'Aviso PLD',
        titulo: 'Aviso AV-1',
        doctype: 'Aviso PLD',
        name: 'AV-1',
        secciones: [],
        acciones: [
          // The same rule holds for the filled «siguiente paso».
          portal({ id: 'portal-primario', tipo: 'primary' }),
          portal(),
          portal({
            id: 'portal-bloqueado',
            habilitada: false,
            motivo: 'El aviso todavía no tiene su archivo.',
            solucion: 'Prepara el archivo del aviso.',
          }),
          {
            id: 'cobranza',
            etiqueta: 'Ver la cobranza',
            tipo: 'default',
            habilitada: true,
            url: '/crm/cobranza/CXC-1',
          },
          {
            id: 'otra',
            etiqueta: 'Otra página',
            tipo: 'default',
            habilitada: true,
            url: 'https://example.test/',
          },
        ],
      })
      for (const link of [
        root.querySelector('[data-testid="inmo-siguiente-paso"]'),
        root.querySelector('[data-accion="portal"]'),
      ]) {
        expect(link.tagName).toBe('A')
        expect(link.getAttribute('href')).toBe(PORTAL_SAT)
        expect(link.getAttribute('target')).toBe('_blank')
        expect(link.getAttribute('rel')).toBe('noopener noreferrer')
      }
      // Blocked, it stays a button that says why.
      const bloqueado = root.querySelector('[data-accion="portal-bloqueado"]')
      expect(bloqueado.tagName).toBe('BUTTON')
      expect(bloqueado.hasAttribute('href')).toBe(false)
      // A page of the app goes through the router, in this tab, with the way back.
      const cobranza = root.querySelector('[data-accion="cobranza"]')
      expect(cobranza.getAttribute('href')).toMatch(
        /^\/cobranza\/CXC-1\?return_to=/,
      )
      expect(cobranza.hasAttribute('target')).toBe(false)
      // An address the app does not mark external does not lead out.
      const otra = root.querySelector('[data-accion="otra"]')
      expect(otra.hasAttribute('href')).toBe(false)
      expect(otra.hasAttribute('target')).toBe(false)
    })
  })
})

describe('inmobiliariaAlToque', () => {
  beforeAll(() => useStubs('inmobiliariaAlToque'))

  const PASO = 'inmobiliaria.api.shell.paso'
  const NO =
    'Solo se bloquean unidades disponibles. La unidad U-1 está apartada.'
  // A refusal as frappe-ui hands it over: the status and the app's own words.
  const refusal = (status = 417) =>
    Object.assign(new Error('ValidationError'), {
      status,
      exc_type: 'ValidationError',
      messages: [NO],
    })
  const lostAnswer = () => new TypeError('Failed to fetch')
  function deferred() {
    let resolve, reject
    const promise = new Promise((ok, no) => {
      resolve = ok
      reject = no
    })
    return { promise, resolve, reject }
  }

  // Steps as inmobiliaria.api.shell builds them: `cambio` marks a plain one.
  const escriturar = {
    id: 'escriturar',
    etiqueta: 'Pasar a escriturar',
    tipo: 'primary',
    habilitada: true,
    metodo: 'inmobiliaria.api.acciones.marcar_por_escriturar',
    args: { venta: 'V-1' },
    campos: [],
    exito: 'Lista para escriturar.',
    cambio: {
      estado: 'Por escriturar',
      etiqueta: 'Por escriturar',
      tono: 'info',
    },
  }
  const bloquear = {
    id: 'bloquear',
    etiqueta: 'Bloquear',
    tipo: 'default',
    habilitada: true,
    metodo: 'inmobiliaria.api.acciones.bloquear_unidad',
    args: { unidad: 'U-1' },
    campos: [
      {
        fieldname: 'motivo',
        label: 'Motivo',
        fieldtype: 'Small Text',
        reqd: true,
      },
    ],
    exito: 'Unidad bloqueada.',
    cambio: { estado: 'Bloqueada', etiqueta: 'Bloqueada', tono: 'danger' },
  }
  const recordatorio = {
    id: 'recordatorio',
    etiqueta: 'Enviar recordatorio de pago',
    tipo: 'default',
    habilitada: true,
    metodo: 'inmobiliaria.api.cobranza.enviar_recordatorio',
    args: { venta: 'V-2' },
    externo: 'whatsapp_url',
    cambio: null,
  }
  const venta = (name, acciones, estatus = 'Promesa firmada') => ({
    tipo: 'venta',
    tipo_label: 'Venta inmobiliaria',
    titulo: 'Ana López',
    doctype: 'Venta Inmobiliaria',
    name,
    estatus: { label: estatus, tone: 'info' },
    secciones: [],
    acciones,
  })
  const unidad = (name, acciones, estatus = 'Disponible') => ({
    tipo: 'unidad',
    tipo_label: 'Unidad inmobiliaria',
    titulo: 'Departamento 1001',
    doctype: 'Unidad Inmobiliaria',
    name,
    estatus: { label: estatus, tone: 'success' },
    secciones: [],
    acciones,
  })

  describe('a plain step of an Inmobiliaria ficha answers at the tap', () => {
    let app, root, ficha, changes, answers, off
    beforeEach(() => {
      vi.clearAllMocks()
      call.mockReset()
    })
    afterEach(() => {
      app?.unmount()
      root?.remove()
      off?.()
      app = root = ficha = changes = answers = off = null
    })
    // The ficha as the page holds it: what `changed` carries is painted, and
    // so is the record a step's answer carries for it (onStepAnswered).
    async function mountFicha(inicial) {
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:rest(.*)*', component: { render: () => null } }],
      })
      await router.push(`/inmobiliaria/${inicial.tipo}/${inicial.name}`)
      await router.isReady()
      ficha = ref(inicial)
      changes = []
      answers = []
      off = onStepAnswered((paso) => {
        answers.push(paso)
        if (paso.ficha && paso.name === ficha.value.name)
          ficha.value = paso.ficha
      })
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({
        render: () =>
          h(FichaView, {
            ficha: ficha.value,
            onChanged: (update) => {
              changes.push(update)
              if (update?.ficha) ficha.value = update.ficha
            },
          }),
      })
      app.config.globalProperties.__ = (text) => text
      app.use(router)
      app.mount(root)
    }
    const $ = (selector) => document.body.querySelector(selector)
    const chip = () =>
      root.querySelector('[data-testid="inmo-ficha"] header').textContent
    const problem = () =>
      root.querySelector('[data-testid="inmo-accion-problema"]')
    const labels = (node) =>
      [...node.querySelectorAll('button')].map((b) => b.textContent.trim())

    it('«Pasar a escriturar» shows «Por escriturar» before the app answers; the answer paints the record it carries and nothing is read again', async () => {
      const answer = deferred()
      call.mockImplementation((method) =>
        method === PASO ? answer.promise : Promise.reject(refusal()),
      )
      await mountFicha(venta('V-1', [escriturar]))
      root.querySelector('[data-testid="inmo-siguiente-paso"]').click()
      await nextTick()

      // At the tap: the next state, where the step was and in the record's chip.
      expect(
        root.querySelector('[data-testid="inmo-paso-guardando"]').textContent,
      ).toContain('Por escriturar')
      expect(
        root.querySelector('[data-testid="inmo-siguiente-paso"]'),
      ).toBeNull()
      expect(chip()).toContain('Por escriturar')
      expect(call).toHaveBeenCalledTimes(1)
      expect(call).toHaveBeenCalledWith(PASO, {
        tipo: 'venta',
        name: 'V-1',
        accion: 'escriturar',
        valores: {},
        request_id: expect.any(String),
      })
      expect(toast.success).not.toHaveBeenCalled()

      const after = venta(
        'V-1',
        [
          {
            id: 'escritura',
            etiqueta: 'Registrar escritura',
            tipo: 'primary',
            habilitada: true,
          },
        ],
        'Por escriturar',
      )
      answer.resolve({ respuesta: null, ficha: after })
      await vi.waitFor(() =>
        expect(answers).toEqual([{ tipo: 'venta', name: 'V-1', ficha: after }]),
      )
      await nextTick()
      expect(
        root.querySelector('[data-testid="inmo-paso-guardando"]'),
      ).toBeNull()
      expect(
        root.querySelector('[data-testid="inmo-siguiente-paso"]').textContent,
      ).toContain('Registrar escritura')
      expect(toast.success).toHaveBeenCalledWith('Lista para escriturar.')
      // the record came with the answer: no read of the ficha after it
      expect(call).toHaveBeenCalledTimes(1)
    })

    it('a step that sends something keeps its spinner until the app answers', async () => {
      const answer = deferred()
      call.mockImplementation(() => answer.promise)
      const open = vi.spyOn(window, 'open').mockImplementation(() => null)
      await mountFicha(venta('V-2', [recordatorio]))
      root.querySelector('[data-accion="recordatorio"]').click()
      await nextTick()
      const button = root.querySelector('[data-accion="recordatorio"]')
      expect(button.querySelector('.animate-spin')).not.toBeNull()
      expect(
        root.querySelector('[data-testid="inmo-paso-guardando"]'),
      ).toBeNull()
      expect(chip()).toContain('Promesa firmada')
      expect(changes).toEqual([])
      expect(call).toHaveBeenCalledWith(recordatorio.metodo, { venta: 'V-2' })
      answer.resolve({ whatsapp_url: 'https://wa.me/5215512345678' })
      await vi.waitFor(() => expect(open).toHaveBeenCalled())
      open.mockRestore()
    })

    it('a refusal brings the record back as it was, with the app’s words on its line', async () => {
      call.mockImplementation(() => Promise.reject(refusal()))
      const before = venta('V-3', [escriturar])
      await mountFicha(before)
      root.querySelector('[data-testid="inmo-siguiente-paso"]').click()
      await vi.waitFor(() => expect(problem()).not.toBeNull())
      expect(problem().textContent).toContain(NO)
      expect(chip()).toContain('Promesa firmada')
      expect(changes.at(-1)).toEqual({ ficha: before })
      expect(
        root.querySelector('[data-testid="inmo-paso-guardando"]'),
      ).toBeNull()
      expect(
        root.querySelector('[data-testid="inmo-siguiente-paso"]'),
      ).not.toBeNull()
      // the app's reasoned «no» meets the same request again: no «Reintentar»
      expect(problem().textContent).not.toContain('Reintentar')
      // the refusal itself says what happened: nothing is read after it
      expect(call).toHaveBeenCalledTimes(1)
      expect(toast.success).not.toHaveBeenCalled()
    })

    it('a lost answer reads the record before it says anything: a step the app kept shows as kept', async () => {
      const kept = venta('V-4', [], 'Por escriturar')
      call.mockImplementation((method) =>
        method === PASO ? Promise.reject(lostAnswer()) : Promise.resolve(kept),
      )
      await mountFicha(venta('V-4', [escriturar]))
      root.querySelector('[data-testid="inmo-siguiente-paso"]').click()
      await vi.waitFor(() =>
        expect(answers).toEqual([{ tipo: 'venta', name: 'V-4', ficha: kept }]),
      )
      expect(call.mock.calls.map(([method]) => method)).toEqual([
        PASO,
        'inmobiliaria.api.shell.ficha',
      ])
      expect(call.mock.calls[1][1]).toEqual({ tipo: 'venta', name: 'V-4' })
      expect(problem()).toBeNull()
      expect(toast.success).toHaveBeenCalledWith('Lista para escriturar.')
    })

    it('a lost answer the record does not show is told with «Reintentar», which sends the same request again', async () => {
      const before = venta('V-5', [escriturar])
      let pasos = 0
      call.mockImplementation((method) => {
        if (method !== PASO) return Promise.resolve(before)
        pasos++
        return pasos === 1
          ? Promise.reject(lostAnswer())
          : Promise.resolve({
              respuesta: null,
              ficha: venta('V-5', [], 'Por escriturar'),
            })
      })
      await mountFicha(before)
      root.querySelector('[data-testid="inmo-siguiente-paso"]').click()
      await vi.waitFor(() => expect(problem()).not.toBeNull())
      expect(chip()).toContain('Promesa firmada')
      const retry = [...problem().querySelectorAll('button')].find(
        (b) => b.textContent.trim() === 'Reintentar',
      )
      retry.click()
      await vi.waitFor(() => expect(chip()).toContain('Por escriturar'))
      const sent = call.mock.calls.filter(([method]) => method === PASO)
      expect(sent).toHaveLength(2)
      expect(sent[1][1].request_id).toBe(sent[0][1].request_id)
    })

    it('a lost answer whose record moved elsewhere (a teammate) is no «kept»: the record as it is, and «Reintentar»', async () => {
      const elsewhere = venta('V-6', [], 'Cancelada')
      call.mockImplementation((method) =>
        method === PASO
          ? Promise.reject(lostAnswer())
          : Promise.resolve(elsewhere),
      )
      await mountFicha(venta('V-6', [escriturar]))
      root.querySelector('[data-testid="inmo-siguiente-paso"]').click()
      await vi.waitFor(() => expect(problem()).not.toBeNull())
      expect(chip()).toContain('Cancelada')
      expect(labels(problem())).toContain('Reintentar')
      expect(toast.success).not.toHaveBeenCalled()
      expect(answers).toEqual([])
    })

    it('a step the record no longer offers (it moved on meanwhile): the record as the app has it now, why, and nothing to redo', async () => {
      const now = venta('V-7', [], 'Escriturada')
      call.mockImplementation(() =>
        Promise.resolve({
          respuesta: null,
          ficha: now,
          rechazo: 'La ficha cambió mientras tanto y ya muestra cómo quedó.',
        }),
      )
      await mountFicha(venta('V-7', [escriturar]))
      root.querySelector('[data-testid="inmo-siguiente-paso"]').click()
      await vi.waitFor(() => expect(problem()).not.toBeNull())
      expect(chip()).toContain('Escriturada')
      expect(problem().textContent).toContain('ya muestra cómo quedó')
      // fresh on screen: no «Reintentar» that meets the same «no», no re-read
      expect(labels(problem())).toEqual(['Entendido'])
      expect(answers).toEqual([{ tipo: 'venta', name: 'V-7', ficha: now }])
      expect(call).toHaveBeenCalledTimes(1)
      expect(toast.success).not.toHaveBeenCalled()
    })

    it('an answer that lands after the worker went to another record still reaches the page; a refusal then names the record', async () => {
      const first = deferred()
      const second = deferred()
      const pending = [first, second]
      call.mockImplementation(() => pending.shift().promise)
      await mountFicha(venta('V-8', [escriturar]))
      root.querySelector('[data-testid="inmo-siguiente-paso"]').click()
      await nextTick()
      ficha.value = venta('V-9', [escriturar]) // the next row
      await nextTick()
      const kept = venta('V-8', [], 'Por escriturar')
      first.resolve({ respuesta: null, ficha: kept })
      await vi.waitFor(() =>
        expect(answers).toEqual([{ tipo: 'venta', name: 'V-8', ficha: kept }]),
      )
      expect(chip()).toContain('Promesa firmada') // V-9 stays as it is
      expect(toast.success).toHaveBeenCalledWith('Lista para escriturar.')

      root.querySelector('[data-testid="inmo-siguiente-paso"]').click()
      await nextTick()
      ficha.value = unidad('U-2', [bloquear])
      await nextTick()
      second.reject(refusal())
      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          `Pasar a escriturar Ana López: ${NO}`,
        ),
      )
      expect(problem()).toBeNull()
    })

    it('while a step saves, the bolt says so in one row, as the screen does, and offers its links only', async () => {
      const answer = deferred()
      call.mockImplementation(() => answer.promise)
      const expediente = {
        id: 'expediente',
        etiqueta: 'Expediente del cliente',
        tipo: 'default',
        habilitada: true,
        url: '/crm/inmobiliaria/expediente/EXP-1',
      }
      const before = venta('V-10', [escriturar, recordatorio, expediente])
      await mountFicha(before)
      const allowed = (f) =>
        Object.fromEntries(
          boltGroupsFor(f)
            .flatMap((g) => g.items)
            .map((i) => [i.key, i.allowed || i.reason]),
        )
      expect(allowed(before)).toEqual({
        'accion:escriturar': true,
        'accion:recordatorio': true,
        'accion:expediente': true,
      })
      root.querySelector('[data-testid="inmo-siguiente-paso"]').click()
      await nextTick()
      expect(allowed(ficha.value)).toEqual({
        'accion:guardando': 'Guardando…',
        'accion:expediente': true,
      })
      // the row names the state being saved, never the steps it replaced
      const rows = boltGroupsFor(ficha.value)
        .flatMap((g) => g.items)
        .map((i) => i.label)
      expect(rows).toEqual(['Por escriturar', 'Expediente del cliente'])
      answer.resolve({ respuesta: null, ficha: venta('V-10', [expediente]) })
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      expect(allowed(ficha.value)).toEqual({ 'accion:expediente': true })
    })

    it('«Bloquear»: the sheet closes at the tap with «Bloqueada» on the record; refused, «Reintentar» opens it again as typed, with why', async () => {
      const answer = deferred()
      call.mockImplementation(() => answer.promise)
      await mountFicha(unidad('U-1', [bloquear]))
      root.querySelector('[data-accion="bloquear"]').click()
      await vi.waitFor(() =>
        expect($('[data-testid="inmo-accion-form"]')).not.toBeNull(),
      )
      const motivo = $('#inmo-motivo')
      motivo.value = 'Obra en el piso'
      motivo.dispatchEvent(new Event('input'))
      $('[data-testid="inmo-accion-form"]').requestSubmit()
      await nextTick()

      expect(call).toHaveBeenCalledWith(PASO, {
        tipo: 'unidad',
        name: 'U-1',
        accion: 'bloquear',
        valores: { motivo: 'Obra en el piso' },
        request_id: expect.any(String),
      })
      expect(
        root.querySelector('[data-testid="inmo-paso-guardando"]').textContent,
      ).toContain('Bloqueada')
      expect(chip()).toContain('Bloqueada')
      await vi.waitFor(() =>
        expect($('[data-testid="inmo-accion-form"]')).toBeNull(),
      )

      answer.reject(refusal())
      await vi.waitFor(() => expect(problem()).not.toBeNull())
      expect(chip()).toContain('Disponible')
      expect(problem().textContent).toContain(NO)
      ;[...problem().querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Reintentar')
        .click()
      await vi.waitFor(() =>
        expect($('[data-testid="inmo-accion-form"]')).not.toBeNull(),
      )
      expect($('#inmo-motivo').value).toBe('Obra en el piso')
      expect($('[data-testid="inmo-accion-form"]').textContent).toContain(NO)
    })

    it('a step its sheet sent that the worker may no longer take (403): «Actualizar la ficha», no «Reintentar» that meets the same «no»', async () => {
      call.mockImplementation(() => Promise.reject(refusal(403)))
      await mountFicha(unidad('U-3', [bloquear]))
      root.querySelector('[data-accion="bloquear"]').click()
      await vi.waitFor(() =>
        expect($('[data-testid="inmo-accion-form"]')).not.toBeNull(),
      )
      const motivo = $('#inmo-motivo')
      motivo.value = 'Obra en el piso'
      motivo.dispatchEvent(new Event('input'))
      $('[data-testid="inmo-accion-form"]').requestSubmit()
      await vi.waitFor(() => expect(problem()).not.toBeNull())
      expect(chip()).toContain('Disponible')
      expect(problem().textContent).toContain(NO)
      expect(labels(problem())).toEqual(['Actualizar la ficha', 'Entendido'])
    })
  })
})
