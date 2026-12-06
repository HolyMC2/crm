import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  asksPassword,
  checkDigit,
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
  serieOptions,
  stepsView,
} from '@/components/ajustes/facturacion'
import FacturacionSheet from '@/components/ajustes/FacturacionSheet.vue'
import {
  inboundState,
  scannerHref,
  taskKind,
  warehouseRows,
} from '@/components/gastos/billAlmacen'

const state = vi.hoisted(() => ({ call: vi.fn(), toast: vi.fn() }))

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

  // ── the helpers ───────────────────────────────────────────────────────────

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

  // ── the sheet ─────────────────────────────────────────────────────────────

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

    it('says when electronic invoicing is not connected', async () => {
      state.call.mockImplementation(async () => ({ disponible: false }))
      await mount()
      expect(
        root.querySelector('[data-fe-sin-conexion]').textContent,
      ).toContain('Electronic invoicing is not connected yet.')
      expect(root.querySelector('footer button')).toBeNull()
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
