import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, render } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import FichaView from '@/components/inmobiliaria/FichaView.vue'
import { externalLinkOf } from '@/composables/useInmobiliaria'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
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
    },
    importOriginal,
  ),
)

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
