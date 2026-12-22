import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  asksPassword,
  checkDigit,
  csdChip,
  csdProblems,
  currentStep,
  datosDraft,
  datosPayload,
  datosProblems,
  fromConstancia,
  modeChip,
  normRfc,
  pruebaLine,
  regimenChoices,
  rfcProblem,
  roadView,
  serieOptions,
  stepsView,
} from '@/components/ajustes/facturacion'
import FacturacionSheet from '@/components/ajustes/FacturacionSheet.vue'
import { caminoView } from '@/components/ajustes/facturacionCamino'
import { GIVE_UP_MS, WAITS, createCfdiStep } from '@/components/cuenta/cfdiStep'
import { shellBoot } from '@/composables/muelleShell'
import {
  inboundState,
  scannerHref,
  taskKind,
  warehouseRows,
} from '@/components/gastos/billAlmacen'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toast: vi.fn(),
  fiscalApp: 'present',
}))

vi.mock('@/utils/crmCapabilities', async (importOriginal) => ({
  ...(await importOriginal()),
  appState: () => state.fiscalApp,
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    toast: { success: (...args) => state.toast(...args), error: vi.fn() },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              disabled: props.disabled,
              'data-variant': props.variant,
              onClick: () => emit('click'),
            },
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
            ? h('section', { role: 'dialog' }, [
                h('h2', props.title),
                h('header', slots.header?.()),
                slots.default?.(),
                h('footer', slots.actions?.()),
              ])
            : null,
    },
  }
})

// «Facturación electrónica» (Ajustes del negocio › ?hoja=facturacion): the
// owner turns on CFDI stamping from Muelle, step by step. The helpers (RFC
// check digit, the form, the steps), then the sheet as the owner uses it:
// a fresh tenant in test mode saves its tax details (after its password),
// passes «Probar» and turns «Timbrar al cobrar» on.
describe('facturacion', () => {
  const FE = 'erpnext_mexico_compliance.fiscal.facturacion_electronica.'

  const RFC = 'EKU9003173C9'

  const DATOS = {
    rfc: RFC,
    legal_name: 'ESCUELA KEMPER URGATE',
    tax_system: '601',
    zip: '42501',
  }

  const REGIMENES = [
    {
      value: '601',
      label: '601 General de Ley Personas Morales',
      persona: 'PM',
    },
    {
      value: '612',
      label: '612 Personas Físicas con Actividades',
      persona: 'PF',
    },
    {
      value: '626',
      label: '626 Régimen Simplificado de Confianza',
      persona: 'both',
    },
    { value: '616', label: '616 Sin obligaciones fiscales', persona: null },
  ]

  function pasos(over = {}) {
    const rows = [
      { clave: 'datos', requerido: true, hecho: false, bloqueado: false },
      { clave: 'csd', requerido: false, hecho: true, bloqueado: false },
      { clave: 'manifiesto', requerido: false, hecho: true, bloqueado: false },
      { clave: 'probar', requerido: true, hecho: false, bloqueado: true },
      { clave: 'ajustes', requerido: false, hecho: true, bloqueado: false },
    ].map((row) => ({ ...row, ...(over[row.clave] || {}) }))
    const actual = rows.find((r) => r.requerido && !r.hecho && !r.bloqueado)
    return rows.map((r) => ({
      ...r,
      actual: r.clave === (actual?.clave || 'ajustes'),
    }))
  }

  function prep(over = {}) {
    return {
      company: 'Abarrotes La Güera',
      disponible: true,
      puede_cambiar: true,
      confirmada: false,
      modo: 'test',
      listo: true,
      en_vivo: false,
      estado: {
        modo: 'test',
        paso: 'pruebas',
        titulo: 'Listo para pruebas',
        detalle: 'CSD no requerido en pruebas.',
        accion: { tipo: 'timbrar', label: 'Timbrar una factura' },
        requisitos: [],
      },
      datos: {
        rfc: '',
        legal_name: 'ABARROTES LA GUERA',
        tax_system: '',
        zip: '',
        street: '',
        city: '',
        rfc_editable: true,
        con_direccion: true,
      },
      regimenes: REGIMENES,
      pasos: pasos(),
      prueba: null,
      ajustes: {
        timbrar_al_cobrar: false,
        autofactura: false,
        serie: 'ACC-SINV-.YYYY.-',
        series: [
          { value: 'ACC-SINV-.YYYY.-', label: 'ACC-SINV-2026' },
          { value: 'F-.#####', label: 'F' },
        ],
      },
      manifiesto_url: 'https://www.facturapi.io/embedded/manifiesto',
      ...over,
    }
  }

  describe('the RFC', () => {
    it('normalizes and checks the SAT check digit', () => {
      expect(normRfc(' eku-900317 3c9 ')).toBe(RFC)
      expect(checkDigit('EKU9003173C')).toBe('9')
      expect(checkDigit('GODE561231GR')).toBe('8')
      expect(rfcProblem(RFC)).toBe('')
      expect(rfcProblem('GODE561231GR8')).toBe('')
      expect(rfcProblem('EKU9003173C8')).toBe(
        'The last character of the RFC should be 9.',
      )
    })

    it('says what is wrong in the owner’s words', () => {
      expect(rfcProblem('')).toBe('Type your company’s RFC.')
      expect(rfcProblem('XAXX010101000')).toBe(
        'That is the general public RFC, not your company’s.',
      )
      expect(rfcProblem('ABC12')).toBe(
        'The RFC has 13 characters for a person or 12 for a company.',
      )
      expect(rfcProblem('EKU9013173C9')).toBe(
        'The date inside the RFC is not valid.',
      )
    })
  })

  describe('the tax details', () => {
    it('starts from what the company has and lists what stops the save', () => {
      const form = datosDraft(prep().datos)
      expect(form.legal_name).toBe('ABARROTES LA GUERA')
      expect(Object.keys(datosProblems(form))).toEqual([
        'rfc',
        'tax_system',
        'zip',
      ])
      expect(datosProblems({ ...form, ...DATOS })).toEqual({})
    })

    it('asks for the street and city only when the company has no address', () => {
      const form = { ...DATOS }
      expect(Object.keys(datosProblems(form, { conDireccion: false }))).toEqual(
        ['street', 'city'],
      )
      expect(
        datosPayload(
          'Co',
          { ...form, street: ' Juárez 1 ', city: 'Pachuca' },
          {
            conDireccion: false,
          },
        ),
      ).toEqual({
        company: 'Co',
        rfc: RFC,
        legal_name: 'ESCUELA KEMPER URGATE',
        tax_system: '601',
        zip_code: '42501',
        street: 'Juárez 1',
        city: 'Pachuca',
      })
      expect(datosPayload('Co', form)).not.toHaveProperty('street')
    })

    it('does not check an RFC that comes with the CSD', () => {
      expect(
        datosProblems({ ...DATOS, rfc: '' }, { rfcEditable: false }),
      ).toEqual({})
    })

    it('offers the régimenes of the RFC’s persona type', () => {
      const values = (rfc) => regimenChoices(REGIMENES, rfc).map((r) => r.value)
      expect(values('')).toEqual(['601', '612', '626', '616'])
      expect(values(RFC)).toEqual(['601', '626', '616'])
      expect(values('GODE561231GR8')).toEqual(['612', '626', '616'])
    })

    it('fills the form from the constancia, keeping an RFC that is locked', () => {
      const leido = {
        rfc: 'gode561231gr8',
        legal_name: 'ELENA',
        tax_system: '612',
        zip: '',
      }
      const form = { ...DATOS }
      expect(fromConstancia(form, leido)).toEqual({
        ...DATOS,
        rfc: 'GODE561231GR8',
        legal_name: 'ELENA',
        tax_system: '612',
      })
      expect(fromConstancia(form, leido, { rfcEditable: false }).rfc).toBe(RFC)
    })
  })

  describe('the CSD', () => {
    const file = (name, size = 1500) => ({ name, size })
    it('wants the .cer, the .key and the password', () => {
      expect(Object.keys(csdProblems({}))).toEqual(['cer', 'key', 'password'])
      expect(
        csdProblems({ cer: file('a.cer'), key: file('a.key'), password: 'x' }),
      ).toEqual({})
      expect(
        csdProblems({ cer: file('a.key'), key: file('a.cer'), password: 'x' }),
      ).toEqual({
        cer: 'This is not a .cer file.',
        key: 'This is not a .key file.',
      })
      expect(
        csdProblems({
          cer: file('a.CER', 70000),
          key: file('a.key'),
          password: 'x',
        }).cer,
      ).toBe('This file is too big to be a CSD.')
    })
  })

  describe('the steps', () => {
    it('shows test mode’s CSD and Carta Manifiesto as not needed', () => {
      const view = stepsView(prep())
      expect(view.map((s) => [s.key, s.state, s.open])).toEqual([
        ['datos', 'current', true],
        ['csd', 'skipped', false],
        ['manifiesto', 'skipped', false],
        ['probar', 'blocked', false],
        ['ajustes', 'done', true],
      ])
      expect(currentStep(prep())).toBe('datos')
      expect(view[0].label).toBe('Tax details')
    })

    it('opens live steps in order', () => {
      const live = pasos({
        datos: { hecho: true },
        csd: { requerido: true, hecho: false },
        manifiesto: { requerido: true, hecho: false, bloqueado: true },
        ajustes: { hecho: false, bloqueado: true },
      })
      const view = stepsView({ pasos: live })
      expect(view.map((s) => s.state)).toEqual([
        'done',
        'current',
        'blocked',
        'blocked',
        'blocked',
      ])
      expect(currentStep({ pasos: live })).toBe('csd')
    })

    it('never says «not needed in test mode» when the mode is unknown', () => {
      // An older server, or a read that failed: steps marked done and not required.
      const view = stepsView({ ...prep(), modo: null })
      expect(view.map((s) => s.state)).not.toContain('skipped')
      expect(view.find((s) => s.key === 'csd').state).toBe('done')
      const live = stepsView({ ...prep(), modo: 'live' })
      expect(live.map((s) => s.state)).not.toContain('skipped')
    })

    it('reads the mode, the test and a refusal that waits for the password', () => {
      expect(modeChip(prep()).label).toBe('Test mode')
      expect(modeChip({ modo: 'live', en_vivo: true }).tone).toBe('success')
      expect(modeChip({})).toBeNull()
      expect(pruebaLine(null, prep())).toBeNull()
      expect(pruebaLine({ ok: true, modo: 'live' }, prep())).toBeNull()
      expect(pruebaLine({ ok: true, modo: 'test' }, prep()).ok).toBe(true)
      expect(asksPassword({ ok: false, clave: 'confirmar' })).toBe(true)
      expect(asksPassword({ ok: false, clave: 'password' })).toBe(false)
      expect(serieOptions(prep().ajustes).map((o) => o.label)).toEqual([
        'ACC-SINV-2026',
        'F',
      ])
    })
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount() {
    const events = []
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () =>
        h(FacturacionSheet, {
          open: true,
          onClose: () => events.push('close'),
          onChanged: () => events.push('changed'),
        }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.use(
      createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
      }),
    )
    app.mount(root)
    await flush()
    return events
  }

  function type(selector, value) {
    const input = root.querySelector(selector)
    input.value = value
    input.dispatchEvent(
      new Event(input.tagName === 'SELECT' ? 'change' : 'input'),
    )
  }

  const footer = (key) => root.querySelector(`footer [data-fe-accion="${key}"]`)

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    state.call.mockReset()
    state.toast.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('«Facturación electrónica» on a fresh tenant in test mode', () => {
    it('saves the tax details after the password, passes «Probar» and turns stamping on', async () => {
      let current = prep()
      let confirmed = false
      state.call.mockImplementation(async (method, args) => {
        if (method === FE + 'preparacion') return current
        if (method === FE + 'guardar_datos') {
          if (!confirmed)
            return { ok: false, clave: 'confirmar', mensaje: 'Pwd' }
          expect(args).toEqual({
            company: 'Abarrotes La Güera',
            rfc: RFC,
            legal_name: 'ESCUELA KEMPER URGATE',
            tax_system: '601',
            zip_code: '42501',
          })
          current = prep({
            datos: { ...current.datos, ...DATOS },
            pasos: pasos({
              datos: { hecho: true },
              probar: { bloqueado: false },
            }),
          })
          return {
            ok: true,
            mensaje: 'Datos fiscales guardados.',
            preparacion: current,
          }
        }
        if (
          method ===
          'erpnext_mexico_compliance.fiscal.confirmacion.confirmar_identidad'
        ) {
          if (args.password !== 'mi-clave')
            return { ok: false, mensaje: 'Esa contraseña no es la tuya.' }
          confirmed = true
          return { ok: true }
        }
        if (method === FE + 'probar') {
          current = prep({
            ...current,
            prueba: { ok: true, modo: 'test', cuando: '2026-12-05T13:00:00' },
            pasos: pasos({ datos: { hecho: true }, probar: { hecho: true } }),
          })
          return {
            ok: true,
            mensaje: 'La factura de prueba salió bien.',
            preparacion: current,
          }
        }
        if (method === FE + 'guardar_ajuste') {
          expect(args).toEqual({
            company: 'Abarrotes La Güera',
            clave: 'timbrar_al_cobrar',
            valor: 1,
          })
          current = prep({
            ...current,
            ajustes: { ...current.ajustes, timbrar_al_cobrar: true },
          })
          return current
        }
        throw new Error(`unexpected ${method}`)
      })
      const events = await mount()
      expect(root.querySelector('h2').textContent).toBe('Electronic invoicing')
      expect(root.querySelector('[data-fe-modo]').textContent).toContain(
        'Test mode',
      )
      expect(root.querySelector('[data-fe-paso="csd"]').dataset.feState).toBe(
        'skipped',
      )
      expect(root.querySelector('[data-fe-panel="datos"]')).not.toBeNull()

      // The RFC's check digit is caught in the field before anything is sent.
      type('input[data-fe-rfc]', 'EKU9003173C8')
      footer('datos').click()
      await flush()
      expect(state.call).not.toHaveBeenCalledWith(
        FE + 'guardar_datos',
        expect.anything(),
      )
      expect(
        root.querySelector('[data-fe-panel="datos"]').textContent,
      ).toContain('The last character of the RFC should be 9.')

      type('input[data-fe-rfc]', RFC)
      type('input[data-fe-razon]', 'ESCUELA KEMPER URGATE')
      type('select[data-fe-regimen]', '601')
      type('input[data-fe-cp]', '42501')
      await flush()
      footer('datos').click()
      await flush()
      // The server waits for the owner's password: the sheet asks for it in place.
      expect(root.querySelector('input[data-fe-password]')).not.toBeNull()
      type('input[data-fe-password]', 'otra')
      footer('confirmar').click()
      await flush()
      expect(root.querySelector('[data-fe-confirmar]').textContent).toContain(
        'Esa contraseña no es la tuya.',
      )
      type('input[data-fe-password]', 'mi-clave')
      footer('confirmar').click()
      await flush()
      // Confirmed, the save runs again by itself with what was typed.
      expect(state.call).toHaveBeenCalledWith(
        FE + 'guardar_datos',
        expect.objectContaining({ rfc: RFC }),
      )
      expect(root.querySelector('[data-fe-paso="datos"]').dataset.feState).toBe(
        'done',
      )
      expect(root.querySelector('[data-fe-panel="probar"]')).not.toBeNull()

      footer('probar').click()
      await flush()
      expect(state.toast).toHaveBeenCalledWith(
        'La factura de prueba salió bien.',
      )
      expect(
        root.querySelector('[data-fe-paso="probar"]').dataset.feState,
      ).toBe('done')
      expect(root.querySelector('[data-fe-panel="ajustes"]')).not.toBeNull()
      expect(footer('probar')).toBeNull()

      root.querySelector('button[data-fe-al-cobrar]').click()
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        FE + 'guardar_ajuste',
        expect.anything(),
      )
      expect(events).toContain('changed')
    })

    it('reads the constancia into the form without saving it', async () => {
      state.call.mockImplementation(async (method) => {
        if (method === FE + 'preparacion') return prep()
        throw new Error(`unexpected ${method}`)
      })
      const fetch = vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          message: {
            ok: true,
            datos: { ...DATOS, legal_name: 'ESCUELA KEMPER URGATE' },
          },
        }),
      }))
      vi.stubGlobal('fetch', fetch)
      try {
        await mount()
        const input = root.querySelector(
          '[data-fe-constancia] input[type="file"]',
        )
        Object.defineProperty(input, 'files', {
          value: [new File(['%PDF'], 'csf.pdf', { type: 'application/pdf' })],
        })
        input.dispatchEvent(new Event('change'))
        await flush()
        expect(fetch).toHaveBeenCalledWith(
          `/api/method/${FE}leer_constancia`,
          expect.objectContaining({ method: 'POST' }),
        )
        expect(root.querySelector('input[data-fe-rfc]').value).toBe(RFC)
        expect(root.querySelector('select[data-fe-regimen]').value).toBe('601')
        expect(state.call).not.toHaveBeenCalledWith(
          FE + 'guardar_datos',
          expect.anything(),
        )
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('shows a live CSD step with its upload, and nothing to change for a non-owner', async () => {
      const live = prep({
        modo: 'live',
        listo: false,
        estado: {
          modo: 'live',
          paso: 'csd',
          titulo: 'Sube tu CSD',
          accion: { tipo: 'csd' },
        },
        datos: { ...prep().datos, ...DATOS },
        pasos: pasos({
          datos: { hecho: true },
          csd: { requerido: true, hecho: false },
          manifiesto: { requerido: true, hecho: false, bloqueado: true },
          ajustes: { hecho: false, bloqueado: true },
        }),
      })
      state.call.mockImplementation(async () => live)
      await mount()
      expect(root.querySelector('[data-fe-panel="csd"]')).not.toBeNull()
      expect(root.querySelector('input[data-fe-csd-password]').type).toBe(
        'password',
      )
      footer('csd').click()
      await flush()
      expect(root.querySelector('[data-fe-panel="csd"]').textContent).toContain(
        'Choose your .cer file.',
      )
      app.unmount()
      root.remove()

      state.call.mockImplementation(async () => ({
        ...live,
        puede_cambiar: false,
      }))
      await mount()
      expect(root.querySelector('[data-fe-solo-dueno]')).not.toBeNull()
      expect(root.querySelector('footer button')).toBeNull()
    })

    it('the settings step shows how many products still miss their SAT key', async () => {
      const done = {
        datos: { hecho: true },
        probar: { hecho: true, bloqueado: false },
      }
      state.call.mockImplementation(async () =>
        prep({
          pasos: pasos(done),
          claves: { total: 51, sin_clave: 35, hoja: '/productos/claves-sat' },
        }),
      )
      const events = await mount()
      const row = root.querySelector('[data-fe-claves]')
      expect(row.textContent).toContain('SAT keys of your products')
      expect(row.textContent).toContain('35 without a key')
      expect(row.getAttribute('href')).toBe('/productos/claves-sat')
      row.click()
      await flush()
      expect(events).toContain('close')
    })

    it('an expired CSD reads in red, with the server’s own action on the button', async () => {
      state.call.mockImplementation(async () =>
        prep({
          modo: 'live',
          listo: false,
          estado: {
            modo: 'live',
            paso: 'csd_vencido',
            titulo: 'Tu CSD venció: no se puede timbrar',
            csd_vence: '2026-12-01',
            accion: { tipo: 'csd', label: 'Subir CSD nuevo' },
          },
          datos: { ...prep().datos, ...DATOS },
          pasos: pasos({
            datos: { hecho: true },
            csd: { requerido: true, hecho: false },
            manifiesto: { requerido: true, hecho: true },
            ajustes: { hecho: false, bloqueado: true },
          }),
        }),
      )
      await mount()
      const chip = root.querySelector('[data-fe-csd-vence]')
      expect(chip.textContent).toContain('Expired on')
      expect(footer('csd').textContent).toBe('Subir CSD nuevo')
      expect(csdChip({ paso: 'listo', csd_vence: '2027-01-01' }, 'x')).toEqual({
        label: 'Expires x',
        tone: 'neutral',
      })
      expect(csdChip({ paso: 'csd_vencido' }, 'x')).toBeNull()
    })

    it('a stuck CSD of another RFC offers to remove it; its upload refusal stays on the step', async () => {
      const live = prep({
        modo: 'live',
        listo: false,
        estado: {
          modo: 'live',
          paso: 'csd_ajeno',
          titulo: 'Tu timbrado está detenido',
          accion: { tipo: 'quitar_csd', label: 'Quitar ese CSD' },
        },
        datos: { ...prep().datos, ...DATOS },
        pasos: pasos({
          datos: { hecho: true },
          csd: { requerido: true, hecho: false },
          ajustes: { hecho: false, bloqueado: true },
        }),
      })
      state.call.mockImplementation(async (method) =>
        method.endsWith('quitar_csd')
          ? { ok: false, mensaje: 'No pudimos quitar el CSD de otro RFC.' }
          : live,
      )
      await mount()
      const remove = root.querySelector(
        'footer [data-fe-accion-2="quitar_csd"]',
      )
      expect(remove.textContent).toBe('Quitar ese CSD')
      remove.click()
      await flush()
      expect(root.querySelector('[data-fe-mensaje]').textContent).toContain(
        'No pudimos quitar el CSD de otro RFC.',
      )
    })

    it('a key of no known kind, a silent service and a dead key say so, with the rest waiting', async () => {
      for (const [paso, titulo] of [
        ['llave_desconocida', 'La llave de timbrado no es de tu empresa'],
        ['sin_respuesta', 'No pudimos revisar tu timbrado'],
        ['llave_inactiva', 'Tu timbrado está detenido'],
      ]) {
        state.call.mockImplementation(async () =>
          prep({
            modo: null,
            listo: false,
            estado: { modo: null, paso, titulo },
            pasos: pasos({
              csd: { requerido: true, hecho: false, bloqueado: true },
              manifiesto: { requerido: true, hecho: false, bloqueado: true },
              ajustes: { hecho: false, bloqueado: true },
            }),
          }),
        )
        await mount()
        expect(root.querySelector('[data-fe-estado]').textContent).toContain(
          titulo,
        )
        expect(root.querySelector('[data-fe-paso="csd"]').dataset.feState).toBe(
          'blocked',
        )
        // It already has a key: the path is past «Activar» and never sells.
        expect(
          root.querySelector('[data-fe-paso="activar"]').dataset.feState,
        ).toBe('done')
        expect(footer('buy')).toBeNull()
        app.unmount()
        root.remove()
      }
    })
  })

  // The first step, before there is a key: Boat's account and delivery decide it.
  describe('«Activar»', () => {
    const PRICE = {
      service_key: 'cfdi_timbres',
      service_name: 'Timbres CFDI',
      unit_price_mxn: 149,
      pricing_mode: 'flat',
      meter_unit: 'month',
      status: 'disponible',
      packages: [{ qty: 50, price: 149 }],
    }
    const account = (addon, over = {}) => ({
      site: { name: 'tienda.x.mx', is_trial: 0 },
      meters: { billing: { is_trial: false, billing_cycle: 'Mensual' } },
      invoices: [],
      capabilities: [],
      store: { plans: [], addons: addon ? [{ ...PRICE, ...addon }] : [] },
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      ...over,
    })
    const sold = (state, label_es, next = '', reason = '') =>
      account({ active: true, delivery: { state, label_es, next, reason } })
    const WITH_RFC = { rfc: RFC, rfc_aplica: true, rfc_editable: true }
    const NO_RFC = { rfc: '', rfc_aplica: true, rfc_editable: true }

    it.each([
      ['activar', { boot: account({}) }, 'buy', 'Turn on invoicing'],
      [
        'activar',
        { boot: account({}), negocio: NO_RFC },
        'buy',
        'Turn on invoicing',
      ],
      [
        'activar',
        { boot: account({}), negocio: { ...NO_RFC, rfc: 'ABC' } },
        'buy',
        'Turn on invoicing',
      ],
      [
        'rfc_fijo',
        {
          boot: account({}),
          negocio: { ...NO_RFC, rfc: 'ABC', rfc_editable: false },
        },
        'help',
        'Ask support for help',
      ],
      ['no_ofrecida', { boot: account(null) }, 'help', 'Ask support for help'],
      [
        'no_ofrecida',
        {
          boot: account({
            status: 'no_disponible',
            unavailable_reason: 'Todavía no se vende.',
          }),
        },
        'help',
        'Ask support for help',
      ],
      [
        'cuenta_detenida',
        { boot: account({}), hold: 'We are preparing your server.' },
        'check',
        'Check status',
      ],
      [
        'se_apaga',
        {
          boot: account({
            active: false,
            can_resume: true,
            service_until: '2026-12-31',
          }),
        },
        'resume',
        'Resume',
      ],
      [
        'preparando',
        { boot: sold('preparing', 'En cola; empieza en un momento') },
        null,
      ],
      ['preparando', { boot: sold('ready', 'Listo para usarse') }, null],
      // Boat says nothing of the delivery (an older one): no spinner, no button.
      ['en_marcha', { boot: account({ active: true }) }, null],
      ['en_marcha', { boot: account({ active: true, delivery: {} }) }, null],
      [
        'en_espera',
        { boot: sold('blocked', 'En espera; seguimos intentando') },
        null,
      ],
      [
        'tarda',
        { boot: sold('preparing', 'Activando'), paused: true },
        'check',
        'Check status',
      ],
      [
        'falta_rfc',
        {
          boot: sold('blocked', 'Falta el RFC de tu negocio', 'rfc', 'rfc'),
          negocio: NO_RFC,
        },
        'save',
        'Save RFC and continue',
      ],
      [
        'rfc_listo',
        { boot: sold('blocked', 'Falta el RFC de tu negocio', 'rfc', 'rfc') },
        'retry',
        'Continue',
      ],
      [
        'unknown_org',
        {
          boot: sold(
            'blocked',
            'Tu negocio ya factura con otra cuenta; te ayudamos a conectarla',
            'support',
            'unknown_org',
          ),
        },
        'help',
        'Ask support for help',
      ],
      [
        'unavailable',
        {
          boot: sold(
            'failed',
            'No se pudo activar; te ayudamos a terminar',
            'support',
            'unavailable',
          ),
        },
        'help',
        'Ask support for help',
      ],
      [
        'en_revision',
        {
          boot: sold('preparing', 'Estamos revisando la activación', 'support'),
        },
        'help',
        'Ask support for help',
      ],
      [
        'sin_leer',
        { boot: sold('preparing', 'Activando'), failed: true },
        'check',
        'Check status',
      ],
      ['sin_cuenta', { canBuy: false }, 'help', 'Ask support for help'],
      ['solo_dueno', { owner: false }, null],
      ['cargando', { boot: null }, null],
    ])(
      '%s: one sentence and at most one next step (%#)',
      (name, facts, key, label) => {
        const view = caminoView({ negocio: WITH_RFC, ...facts })
        expect(view.state).toBe(name)
        expect(view.action).toEqual(key ? { key, label } : null)
        // A state without a button is one that moves by itself or is not this person's.
        expect(view.waiting).toBe(['preparando', 'en_espera'].includes(name))
        expect(Boolean(view.text) || Boolean(view.price)).toBe(
          name !== 'cargando',
        )
        expect(view.askRfc).toBe(
          Boolean(rfcProblem(facts.negocio?.rfc ?? RFC)) &&
            ['activar', 'falta_rfc'].includes(name),
        )
      },
    )

    it('shows the whole road from the first tap, and «Activar» done once there is a key', () => {
      const road = roadView({ disponible: false })
      expect(road.map((s) => [s.key, s.state])).toEqual([
        ['activar', 'current'],
        ['datos', 'blocked'],
        ['csd', 'blocked'],
        ['manifiesto', 'blocked'],
        ['probar', 'blocked'],
        ['ajustes', 'blocked'],
      ])
      expect(roadView(prep())[0]).toMatchObject({
        key: 'activar',
        state: 'done',
      })
    })

    // The step over a Boat of its own: what each call answers, and a clock moved by hand.
    function bench({
      boots,
      negocio = WITH_RFC,
      arrived = async () => false,
      answer = { status: 'Active' },
      save = async (values) => ({ ...negocio, rfc: values.rfc }),
    }) {
      const calls = []
      let at = 0
      const timers = {
        list: [],
        set: (fn, ms) => timers.list.push({ fn, ms }),
        clear: (id) => id && (timers.list[id - 1] = null),
        last: () => timers.list.filter(Boolean).at(-1),
      }
      const answers = [...boots]
      const listeners = {}
      const page = {
        hidden: false,
        addEventListener: (name, fn) => (listeners[name] = fn),
        removeEventListener: (name) => delete listeners[name],
      }
      const step = createCfdiStep({
        canBuy: () => true,
        navigate: (to) => calls.push(['navigate', to]),
        arrived,
        io: {
          read: async (fn) => {
            if (fn !== 'bootstrap') return {}
            const next = answers.length > 1 ? answers.shift() : answers[0]
            if (next instanceof Error) throw next
            return next
          },
          mutate: async (fn, params) => {
            calls.push([fn, params])
            return answer
          },
          seam: async (fn, params) => {
            calls.push([fn, params])
            return { ok: true }
          },
        },
        negocioIo: {
          load: async () => negocio,
          save: async (values) => {
            calls.push(['guardar', values])
            return save(values)
          },
        },
        timers,
        now: () => at,
        page,
      })
      return {
        step,
        calls,
        timers,
        page,
        listeners,
        sleep: (ms) => (at += ms),
        async wake() {
          const due = timers.last()
          timers.list.splice(0)
          at += due.ms
          await due.fn()
        },
      }
    }
    const QUEUED = sold('preparing', 'En cola; empieza en un momento')
    const NEEDS_RFC = sold(
      'blocked',
      'Falta el RFC de tu negocio',
      'rfc',
      'rfc',
    )

    it('«Activar facturación» buys nothing: the confirm that names the price does, once however often it is tapped', async () => {
      const { step, calls } = bench({ boots: [account({}), QUEUED] })
      await step.start()
      await step.buy()
      expect(calls).toEqual([])
      expect(step.sheet.value).toBe('confirm')
      expect(step.confirm.value.verb).toBe('Turn on for $149 a month')
      await Promise.all([step.confirmed(), step.confirmed(), step.confirmed()])
      expect(calls).toEqual([
        ['toggle_addon', { service_key: 'cfdi_timbres', action: 'activate' }],
      ])
      expect(step.sheet.value).toBe('')
      expect(step.view.value.state).toBe('preparando')
      // Bought: there is nothing left on the step that buys.
      await step.buy()
      expect(step.sheet.value).toBe('')
      expect(calls).toHaveLength(1)
      step.dispose()
    })

    it('the step itself sends one purchase for several taps, whatever the payment door does', async () => {
      const { step } = bench({ boots: [account({}), QUEUED] })
      await step.start()
      await step.buy()
      const toggleAddon = vi.fn(async () => ({ ok: true }))
      step.door.value.toggleAddon = toggleAddon
      await Promise.all([step.confirmed(), step.confirmed(), step.confirmed()])
      expect(toggleAddon).toHaveBeenCalledTimes(1)
      step.dispose()
    })

    it('a confirm whose answer was lost reads the account again before anything can be bought again', async () => {
      const { step, calls } = bench({ boots: [account({}), QUEUED] })
      await step.start()
      await step.buy()
      step.door.value.toggleAddon = async () => ({ ok: false, error: 'Lost.' })
      await step.confirmed()
      expect(step.refused.value).toBe('Lost.')
      expect(step.sheet.value).toBe('confirm')
      await step.close()
      expect(step.view.value.state).toBe('preparando')
      expect(step.view.value.action).toBeNull()
      expect(calls).toEqual([])
      step.dispose()
    })

    it('saves the RFC before it opens the purchase, and opens nothing when the save is refused', async () => {
      const { step, calls } = bench({ boots: [account({})], negocio: NO_RFC })
      await step.start()
      await step.buy('eku-900317 3c9')
      expect(calls).toEqual([['guardar', { rfc: RFC }]])
      expect(step.sheet.value).toBe('confirm')
      step.dispose()

      const refused = bench({ boots: [account({})], negocio: NO_RFC })
      refused.step.dispose()
      const broken = createCfdiStep({
        canBuy: () => true,
        navigate: () => {},
        arrived: async () => false,
        io: { read: async () => account({}), mutate: vi.fn(), seam: vi.fn() },
        negocioIo: {
          load: async () => NO_RFC,
          save: async () => {
            throw new Error('no')
          },
        },
      })
      await broken.start()
      await broken.buy(RFC)
      expect(broken.sheet.value).toBe('')
      expect(broken.error.value).toBeTruthy()
      broken.dispose()
    })

    it('opens Boat’s packages where they are sold, never the prepaid packs, which turn nothing on', async () => {
      for (const [capabilities, sheet] of [
        [['stamp_packages', 'stamp_packs'], 'stamps'],
        [['stamp_packs'], 'confirm'],
      ]) {
        const { step } = bench({ boots: [account({}, { capabilities })] })
        await step.start()
        await step.buy()
        expect(step.sheet.value).toBe(sheet)
        step.dispose()
      }
    })

    it('a delivery Boat says nothing of reads as under way until tomorrow, and is not asked for again', async () => {
      const arrived = vi.fn(async () => false)
      const { step, calls, timers, page, listeners } = bench({
        boots: [account({}), account({ active: true })],
        arrived,
      })
      await step.start()
      await step.buy()
      await step.confirmed()
      expect(step.view.value).toMatchObject({
        state: 'en_marcha',
        text: 'Your invoicing is being turned on; look again here tomorrow.',
        waiting: false,
        action: null,
      })
      expect(timers.last()).toBeUndefined()
      page.hidden = false
      listeners.visibilitychange()
      await step.retry()
      expect(calls).toHaveLength(1)
      // The key may be here already: asked once a read, never in a loop.
      expect(arrived).toHaveBeenCalledTimes(2)
      step.dispose()
    })

    it('a retry Boat refuses says so in one sentence, with the priced purchase again', async () => {
      const { step, calls } = bench({
        boots: [NEEDS_RFC, NEEDS_RFC, account({})],
        answer: { ok: false, reason: 'changed', message: 'Ya no está activo.' },
      })
      await step.start()
      await step.retry()
      expect(calls).toEqual([
        ['toggle_addon', { service_key: 'cfdi_timbres', action: 'retry' }],
      ])
      expect(step.error.value).toBe(
        'Electronic invoicing was turned off; turn it on again to continue.',
      )
      expect(step.view.value).toMatchObject({
        state: 'activar',
        price: 'From $149 a month',
        action: { key: 'buy' },
      })
      expect(step.sheet.value).toBe('')
      await step.buy()
      expect(step.confirm.value.verb).toBe('Turn on for $149 a month')
      expect(calls).toHaveLength(1)
      step.dispose()
    })

    it('a retry while the account is on hold says why', async () => {
      const { step, calls } = bench({
        boots: [
          {
            ...NEEDS_RFC,
            payment_state: {
              status: 'provisioning',
              authoritative: true,
              invoices: {},
            },
          },
        ],
      })
      await step.start()
      await step.retry()
      expect(calls).toEqual([])
      expect(step.error.value).toBeTruthy()
      expect(step.error.value).toBe(step.door.value.paymentActionReason.value)
      step.dispose()
    })

    it('a refused RFC sends no retry, even when the business already had a valid one', async () => {
      const { step, calls } = bench({
        boots: [NEEDS_RFC],
        save: async () => {
          throw new Error('no')
        },
      })
      await step.start()
      await step.retry(RFC)
      await step.buy(RFC)
      expect(calls.map(([fn]) => fn)).toEqual(['guardar', 'guardar'])
      expect(step.error.value).toBeTruthy()
      step.dispose()

      const first = bench({
        boots: [account({})],
        save: async () => {
          throw new Error('no')
        },
      })
      await first.step.start()
      await first.step.buy(RFC)
      expect(first.step.sheet.value).toBe('')
      expect(first.step.error.value).toBeTruthy()
      first.step.dispose()
    })

    it('the retry after the RFC names no package and is sent once, only for an add-on still on and still waiting for it', async () => {
      const { step, calls } = bench({
        boots: [NEEDS_RFC, NEEDS_RFC, QUEUED],
        negocio: NO_RFC,
      })
      await step.start()
      expect(step.view.value.state).toBe('falta_rfc')
      await Promise.all([step.retry(RFC), step.retry(RFC)])
      expect(calls).toEqual([
        ['guardar', { rfc: RFC }],
        ['toggle_addon', { service_key: 'cfdi_timbres', action: 'retry' }],
      ])
      expect(step.view.value.state).toBe('preparando')
      step.dispose()

      // Turned off or already moving since the page read it: nothing is sent.
      const off = account({
        active: false,
        delivery: NEEDS_RFC.store.addons[0].delivery,
      })
      for (const now of [off, QUEUED, new Error('down')]) {
        const other = bench({ boots: [NEEDS_RFC, now] })
        await other.step.start()
        await other.step.retry()
        expect(other.calls).toEqual([])
        other.step.dispose()
      }
    })

    it('asks again with longer waits, rests while the tab is hidden, and stops after ten minutes', async () => {
      const { step, timers, wake, page, listeners, sleep } = bench({
        boots: [QUEUED],
      })
      await step.start()
      const waits = []
      for (let i = 0; i < 7; i++) {
        waits.push(timers.last().ms / 1000)
        await wake()
      }
      expect(waits).toEqual([...WAITS, 30])
      page.hidden = true
      listeners.visibilitychange()
      expect(timers.last()).toBeUndefined()
      page.hidden = false
      listeners.visibilitychange()
      await vi.waitFor(() => expect(timers.last().ms).toBe(3000))
      sleep(GIVE_UP_MS)
      await wake()
      expect(timers.last()).toBeUndefined()
      expect(step.view.value.action.key).toBe('check')
      await step.check()
      expect(step.view.value.state).toBe('preparando')
      step.stop()
      expect(timers.last()).toBeUndefined()
      expect(listeners.visibilitychange).toBeUndefined()
    })

    it('a read that fails says so instead of «Activando», and keeps asking', async () => {
      const { step, wake, timers } = bench({
        boots: [QUEUED, new Error('down'), QUEUED],
      })
      await step.start()
      await wake()
      expect(step.view.value.state).toBe('sin_leer')
      expect(timers.last()).toBeDefined()
      await wake()
      expect(step.view.value.state).toBe('preparando')
      step.dispose()
    })

    it('Boat’s «ready» asks the fiscal app until the key is there, then stops', async () => {
      let there = false
      const arrived = vi.fn(async () => there)
      const { step, wake, timers } = bench({
        boots: [QUEUED, sold('ready', 'Listo para usarse')],
        arrived,
      })
      await step.start()
      expect(arrived).not.toHaveBeenCalled()
      await wake()
      expect(arrived).toHaveBeenCalledTimes(1)
      there = true
      await wake()
      expect(arrived).toHaveBeenCalledTimes(2)
      expect(timers.last()).toBeUndefined()
    })

    describe('in the sheet', () => {
      let boat, mutations
      beforeEach(() => {
        mutations = []
        state.fiscalApp = 'missing'
        shellBoot.value = {
          user: { is_admin: true },
          account: { cuenta: true, available: true },
        }
        state.call.mockImplementation(async (method, params) => {
          if (method.endsWith('miplan.bootstrap')) return boat
          if (method.endsWith('negocio.datos')) return NO_RFC
          if (method.endsWith('negocio.guardar')) {
            mutations.push(['guardar', params])
            return { ...NO_RFC, rfc: params.rfc }
          }
          if (method.endsWith('miplan.toggle_addon')) {
            mutations.push(['toggle_addon', params])
            boat = QUEUED
            return { status: 'Active' }
          }
          throw new Error(`not expected: ${method}`)
        })
      })
      afterEach(() => {
        state.fiscalApp = 'present'
        shellBoot.value = null
      })
      const open = async () => {
        const events = await mount()
        await vi.waitFor(() =>
          expect(root.querySelector('[data-fe-cargando]')).toBeNull(),
        )
        return events
      }

      it('a wrong RFC stops the tap in its field: nothing is saved and nothing opens', async () => {
        boat = account({})
        await open()
        expect(root.querySelector('[data-fe-precio]').textContent.trim()).toBe(
          'From $149 a month',
        )
        for (const wrong of ['', 'ABC', 'EKU9003173C1']) {
          type('input[data-fe-activar-rfc]', wrong)
          await flush()
          footer('buy').click()
          await flush()
          expect(root.querySelector('[data-kit-field-error]')).not.toBeNull()
          expect(mutations).toEqual([])
          expect(root.querySelectorAll('[role="dialog"]')).toHaveLength(1)
        }
      })

      it('RFC, «Activar facturación» and the priced button: the purchase, then the wait in place', async () => {
        boat = account({})
        await open()
        // One filled button at a time.
        expect(
          root.querySelectorAll('footer [data-variant="solid"]'),
        ).toHaveLength(1)
        type('input[data-fe-activar-rfc]', RFC.toLowerCase())
        await flush()
        footer('buy').click()
        await vi.waitFor(() =>
          expect(
            root.querySelector('[data-testid="confirmar-hacer"]'),
          ).not.toBeNull(),
        )
        expect(mutations).toEqual([['guardar', { rfc: RFC }]])
        const pay = root.querySelector('[data-testid="confirmar-hacer"]')
        expect(pay.textContent).toBe('Turn on for $149 a month')
        pay.click()
        await vi.waitFor(() =>
          expect(root.querySelector('[data-fe-camino]')?.textContent).toContain(
            'In line; it starts in a moment',
          ),
        )
        expect(mutations.filter(([fn]) => fn === 'toggle_addon')).toHaveLength(
          1,
        )
        expect(root.querySelector('footer button')).toBeNull()
      })

      it('waits for the shell’s boot, and takes a fiscal app it cannot find for one not installed yet', async () => {
        boat = account({})
        const boot = shellBoot.value
        shellBoot.value = null
        state.fiscalApp = 'unknown'
        const answer = state.call.getMockImplementation()
        state.call.mockImplementation(async (method, params) =>
          method === 'crm.api.shell.boot' ? boot : answer(method, params),
        )
        await open()
        expect(footer('buy')).not.toBeNull()
      })

      it('never asks Boat when the business has its key, nor for someone who is not the owner', async () => {
        state.fiscalApp = 'present'
        for (const answer of [
          prep(),
          { disponible: false, puede_cambiar: false, pasos: [] },
        ]) {
          state.call.mockReset()
          state.call.mockImplementation(async () => answer)
          await mount()
          await vi.dynamicImportSettled()
          await flush()
          expect(state.call.mock.calls.map(([method]) => method)).toEqual([
            FE + 'preparacion',
          ])
          if (!answer.disponible) {
            expect(
              root.querySelector('[data-fe-camino]').textContent,
            ).toContain('Only the owner changes electronic invoicing.')
            expect(root.querySelector('footer button')).toBeNull()
          }
          app.unmount()
          root.remove()
        }
      })
    })
  })
})

// «En el almacén» on a supplier bill: what Escáner offers for its goods, and
// where each row goes (always with the way back to the bill).
describe('billAlmacen', () => {
  const back = { to: '/crm/gastos/factura/PI-1', label: 'Gastos' }

  const data = (extra = {}) => ({
    stock: true,
    update_stock: true,
    scanner: true,
    can_open: true,
    receipts: [],
    warehouses: ['Tienda - GD'],
    receive: { allowed: true, code: null, reason: null },
    inbounds: [],
    tasks: [],
    ...extra,
  })

  const rows = (extra, opts = {}) =>
    warehouseRows(data(extra), { bill: 'PI-1', back, ...opts })

  describe('bill warehouse rows', () => {
    it('a registered bill with stock offers «Verify and put away» in Escáner', () => {
      const [row] = rows()
      expect(row.title).toBe('Verify and put away')
      expect(row.step).toBe(true)
      const url = new URL(row.href, 'https://x.invalid')
      expect(url.pathname).toBe('/scan/inbound')
      expect(Object.fromEntries(url.searchParams)).toEqual({
        source_doctype: 'Purchase Invoice',
        source_name: 'PI-1',
        warehouse: 'Tienda - GD',
        return_to: '/crm/gastos/factura/PI-1',
        return_label: 'Gastos',
      })
    })

    it('one row per warehouse when the goods go to several', () => {
      const list = rows({ warehouses: ['A', 'B'] }).filter((r) => r.step)
      expect(list.map((r) => r.subtitle)).toEqual(['A', 'B'])
    })

    it('a started receiving opens itself instead, with where it stands', () => {
      const list = rows({
        inbounds: [
          {
            name: 'SIN-1',
            status: 'Open',
            warehouse: 'Tienda - GD',
            verified: true,
            assigned_to: 'Ana López',
          },
        ],
      })
      expect(list.some((r) => r.step)).toBe(false)
      expect(list[0].subtitle).toBe(
        'Verified, to put away · Tienda - GD · Ana López',
      )
      expect(list[0].href).toMatch(/^\/scan\/inbound\/SIN-1\?return_to=/)
    })

    it('without a manager it says why and offers to ask one', () => {
      const [row] = rows({
        receive: { allowed: false, code: 'manager', reason: 'Ask a manager.' },
      })
      expect(row.href).toBeUndefined()
      expect(row.reason).toBe('Ask a manager.')
      expect(row.ask).toBe(true)
    })

    it('a draft says to register it first, with no ask (the hero has the step)', () => {
      const [row] = rows({
        receive: { allowed: false, code: 'draft', reason: 'Register first.' },
      })
      expect(row.reason).toBe('Register first.')
      expect(row.ask).toBe(false)
    })

    it('without the scanner role nothing links into Escáner and it says who to ask', () => {
      const list = rows({
        can_open: false,
        tasks: [{ name: 'T-1', task_type: 'count', status: 'Open' }],
      })
      expect(list.every((r) => !r.href)).toBe(true)
      expect(list[0].reason).toMatch(/scanner user role/)
    })

    it('open tasks name their kind and link to Escáner', () => {
      const task = rows({
        tasks: [
          {
            name: 'ST-7',
            task_type: 'putaway',
            status: 'In Progress',
            assigned_to: 'Ana',
          },
        ],
      }).find((r) => r.key === 'task:ST-7')
      expect(task.title).toBe('Put away')
      expect(task.subtitle).toBe('In progress · Ana')
      expect(task.href).toMatch(/^\/scan\/tasks\/ST-7\?/)
    })

    it('a bill that does not move stock points to its receipts', () => {
      expect(
        rows({ update_stock: false, receive: null }).map((r) => r.key),
      ).toEqual(['sin-recepcion'])
      const list = rows({
        update_stock: false,
        receive: null,
        receipts: [{ name: 'PR-1', docstatus: 1 }],
      })
      expect(list).toHaveLength(1)
      expect(list[0]).toMatchObject({
        receipt: 'PR-1',
        subtitle: 'Goods received',
      })
    })

    it('prices come before the labels that print them, only when asked for', () => {
      const list = rows({}, { labels: true, prices: '/productos/precios?x=1' })
      expect(list.slice(-2).map((r) => r.key)).toEqual(['precios', 'etiquetas'])
      expect(list.at(-2)).toMatchObject({
        title: 'Review prices',
        to: '/productos/precios?x=1',
      })
      expect(rows().some((r) => r.key === 'precios')).toBe(false)
    })

    it('labels come last, only when asked for', () => {
      expect(rows({}, { labels: true }).at(-1)).toMatchObject({
        key: 'etiquetas',
        labels: true,
      })
      expect(rows().some((r) => r.labels)).toBe(false)
    })

    it('services only (no stock): no section at all', () => {
      expect(rows({ stock: false }, { labels: true })).toEqual([])
      expect(warehouseRows(null, { bill: 'PI-1' })).toEqual([])
    })

    it('words for states and kinds', () => {
      expect(inboundState({ status: 'Open', verified: false })).toBe(
        'To verify',
      )
      expect(inboundState({ status: 'Completed' })).toBe('Put away')
      expect(taskKind('count')).toBe('Count')
      expect(taskKind('nuevo')).toBe('Task')
      expect(scannerHref('/tasks', {})).toBe('/scan/tasks')
    })
  })
})
