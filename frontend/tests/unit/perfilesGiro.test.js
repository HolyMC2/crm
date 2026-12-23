import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  button,
  click,
  mountPage,
  refusal,
  sent,
  serve,
  settle,
  text,
} from './helpers/planeacion.js'
import PerfilesGiro from '@/pages/PerfilesGiro.vue'

const { call, toast } = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('frappe-ui', () => ({ call: (...args) => call(...args), toast }))

const READ = 'listar_perfiles_giro'
const SAVE = 'activar_perfil_giro'
const doc = (doctype, label, profiles, over = {}) => ({
  doctype,
  label,
  icon: 'lucide-package',
  route: `/crm/documentos/tipo/${encodeURIComponent(doctype)}`,
  quick_create: {
    label: `Nuevo ${label}`,
    route: `/crm/documentos/tipo/${encodeURIComponent(doctype)}/nuevo`,
  },
  profiles,
  ...over,
})
const DOCS = [
  doc('Stock Entry', 'Movimientos', ['retail', 'manufacturing']),
  doc('BOM', 'Recetas', ['manufacturing'], { icon: 'lucide-cog' }),
]
function shop(on = ['retail'], over = {}) {
  const trade = (key, label, missing = []) => ({
    key,
    label,
    icon: 'lucide-store',
    description: label,
    highlights: ['Uno', 'Dos'],
    activo: on.includes(key),
    disponible: !missing.length,
    apps_faltantes: missing,
  })
  return {
    perfiles: [
      trade('retail', 'Comercio'),
      trade('manufacturing', 'Manufactura'),
      trade('healthcare', 'Clínica', ['healthcare']),
    ],
    doctypes_activos: DOCS.filter((row) =>
      row.profiles.some((key) => on.includes(key)),
    ),
    puede_cambiar: true,
    ...over,
  }
}

describe('Módulos por giro', () => {
  let page
  const open = async (answers) => {
    serve(call, answers)
    page = await mountPage(PerfilesGiro, {
      name: 'NegocioModulos',
      path: '/negocio/modulos',
    })
  }
  const q = (selector) => document.querySelector(selector)
  const headline = () => text(q('[data-perfiles-respuesta]'))
  const knob = (key) => {
    const node = q(`[data-perfil-switch="${key}"]`)
    return node.matches('[role="switch"]')
      ? node
      : node.querySelector('[role="switch"]')
  }
  const isOn = (key) => knob(key).getAttribute('aria-checked') === 'true'
  beforeEach(() => {
    call.mockReset()
    toast.error.mockReset()
  })
  afterEach(() => page?.unmount())

  it('says what the shop does and unfolds the documents of what is on', async () => {
    await open({ [READ]: shop(['retail', 'manufacturing']) })
    expect(headline()).toBe('Your shop: Comercio and Manufactura')
    // one shared by two trades shows once, under the first that is on
    expect(document.querySelectorAll('[data-doctype-row]')).toHaveLength(2)
    expect(
      q('[data-perfil-card="retail"] [data-doctype-row="Stock Entry"]'),
    ).not.toBeNull()
    expect(q('[data-doctype-nuevo="BOM"]').getAttribute('href')).toBe(
      '/documentos/tipo/BOM/nuevo',
    )
    // an icon the shell does not ship is never a blank disc
    expect(q('[data-doctype-row="BOM"]').innerHTML).not.toContain('lucide-cog')
  })

  it('turns a trade on at the tap, before the server answers', async () => {
    let finish
    await open({
      [READ]: shop(),
      [SAVE]: () =>
        new Promise((done) => {
          finish = () => done(shop(['retail', 'manufacturing']))
        }),
    })
    await click(knob('manufacturing'))
    expect(isOn('manufacturing')).toBe(true)
    expect(headline()).toBe('Your shop: Comercio and Manufactura')
    finish()
    await settle()
    expect(sent(call, SAVE)).toEqual([{ perfil: 'manufacturing', activo: 1 }])
    expect(q('[data-doctype-row="BOM"]')).not.toBeNull()
  })

  it('puts the switch back when the server refuses, and says why', async () => {
    await open({
      [READ]: shop(),
      [SAVE]: refusal('Hoy no se puede.', { status: 417 }),
    })
    await click(knob('manufacturing'))
    expect(isOn('manufacturing')).toBe(false)
    expect(toast.error).toHaveBeenCalledWith('Hoy no se puede.')
  })

  it('keeps the last of two quick taps', async () => {
    const waits = []
    await open({
      [READ]: shop(),
      [SAVE]: ({ activo }) =>
        new Promise((done) => {
          waits.push(() =>
            done(shop(activo ? ['retail', 'manufacturing'] : ['retail'])),
          )
        }),
    })
    await click(knob('manufacturing'))
    await click(knob('manufacturing'))
    expect(isOn('manufacturing')).toBe(false)
    // one write at a time, in the order of the taps
    expect(waits).toHaveLength(1)
    waits[0]()
    await settle()
    expect(isOn('manufacturing')).toBe(false)
    waits[1]()
    await settle()
    expect(sent(call, SAVE).map((args) => args.activo)).toEqual([1, 0])
    expect(isOn('manufacturing')).toBe(false)
  })

  it('leads a trade without its app to where apps are switched on', async () => {
    await open({ [READ]: shop() })
    const row = q('[data-perfil-card="healthcare"]')
    expect(row.querySelector('[role="switch"]')).toBeNull()
    // the app's own name is for the server
    expect(text(row)).not.toContain('healthcare')
    await click(button('See the app', row))
    expect(page.router.currentRoute.value).toMatchObject({
      name: 'Cuenta',
      query: { tab: 'tienda' },
    })
  })

  it('tells someone who may not change it who can, and offers no switch', async () => {
    await open({ [READ]: shop(['retail'], { puede_cambiar: false }) })
    expect(text(q('[data-perfiles-solo-lectura]'))).toContain('The owner')
    expect(document.querySelectorAll('[role="switch"]')).toHaveLength(0)
    expect(text(q('[data-perfil-estado="retail"]'))).toBe('On')
    // what is on still opens
    expect(q('[data-doctype-link="Stock Entry"]')).not.toBeNull()
  })

  it('asks a shop with nothing on what it does', async () => {
    await open({ [READ]: shop([]) })
    expect(headline()).toBe('Say what your shop does')
  })

  it('offers to retry a read that broke, never one that was refused', async () => {
    await open({ [READ]: new TypeError('Failed to fetch') })
    expect(button('Retry')).toBeTruthy()
    page.unmount()
    await open({ [READ]: refusal('Tu cuenta no tiene acceso.') })
    expect(text(q('[data-pane-state="denied"]'))).toContain(
      'Tu cuenta no tiene acceso.',
    )
    expect(() => button('Retry')).toThrow()
  })
})
