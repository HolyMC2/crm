// Productos › Precios as batches (pages/PreciosTandas.vue): what the person
// sees and what a tap, a key or a request sends. The queue's own rules are in
// tandas.test.js.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { RouterView, createMemoryHistory, createRouter } from 'vue-router'
import PreciosTandas from '@/pages/PreciosTandas.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['Button', 'call', 'toast']),
)

const linea = (codigo, mas = {}) => ({
  codigo,
  nombre: `Funda uso rudo ${codigo}`,
  precio: 149,
  hoy: null,
  costo: 48,
  vendidos: 0,
  antes: null,
  revision: null,
  avisos: [],
  raro: '',
  ...mas,
})
const tanda = (id, lineas, mas = {}) => ({
  id,
  tipo: 'sin',
  de: 'Sin precio',
  por: 'Como las otras 8',
  titulo: `${lineas.length} fundas uso rudo`,
  para: '',
  n: lineas.length,
  fuerza: 'fuerte',
  igual: false,
  base: 149,
  opciones: [139, 149, 159, 169],
  mas: 0,
  lineas,
  ...mas,
})
const FINAL = { clave: '9', unidad: 1, decimales: 2 }
const inicio = (mas = {}) => ({
  listo: true,
  arranque: {
    enabled: true,
    today: '2026-12-24',
    price_lists: [{ name: 'Público' }],
  },
  lista: 'Público',
  moneda: 'MXN',
  final: FINAL,
  salto: 30,
  iva: 0,
  ve_costos: true,
  puede: true,
  origen: null,
  ejemplos: ['Sube 8 % fundas, termina en 9', 'Micas sin precio, margen 60 %'],
  hoy: { precios: 0, mas: 0, record: 40 },
  tandas: [
    tanda('a', [linea('A15'), linea('A54', { vendidos: 2, antes: 100 })]),
    tanda('b', [linea('G24', { precio: 249, hoy: 149 })], {
      tipo: 'costo',
      titulo: 'Funda uso rudo G24',
      base: 249,
    }),
  ],
  ...mas,
})

let app
let root
let router
let calls
let answers

beforeEach(() => {
  calls = []
  answers = {
    inicio: () => inicio(),
    lineas: () => ({ tandas: {} }),
    aceptar: () => ({
      tanda: 'PT-1',
      guardados: 2,
      rechazados: 0,
      resultados: [],
      ahora: {},
      hoy: { precios: 2, mas: 98, record: 40 },
    }),
    deshacer: () => ({
      deshecha: true,
      ahora: {},
      hoy: { precios: 0, mas: 0 },
    }),
    hechas: () => ({ tandas: [] }),
    solo: () => ({
      puede: true,
      cuales: [
        {
          cual: 'precio_faltante',
          titulo: 'Poner el precio que falta',
          nivel: 'Pregúntame',
          regla: null,
        },
      ],
    }),
    proponer_solo: () => ({ to: '/crm/negocio/autonomia?firmar=t0' }),
    ajustes: () => ({
      terminacion: 'auto',
      salto: 30,
      dias: 180,
      finales: [],
      puede: true,
    }),
  }
  window.sysdefaults = { currency: 'MXN' }
  window.country_code = 'MX'
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const method = String(url).split('precios_tandas.')[1]
      const args = JSON.parse(init?.body || '{}')
      calls.push([method, args])
      const message = await answers[method]?.(args)
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ message }),
        text: async () => JSON.stringify({ message }),
      }
    }),
  )
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.unstubAllGlobals()
})

async function mount(at = '/productos/precios') {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/productos',
        name: 'Productos',
        component: { render: () => h('p', 'productos') },
      },
      { path: '/productos/precios', name: 'Precios', component: PreciosTandas },
      {
        path: '/negocio/autonomia',
        component: { render: () => h('p', 'autonomia') },
      },
      {
        path: '/productos/precios/tabla',
        name: 'PreciosTabla',
        component: { render: () => h('p', 'tabla') },
      },
    ],
  })
  router.push(at)
  await router.isReady()
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(RouterView) })
  app.config.globalProperties.__ = (s) => s
  app.use(router)
  app.mount(root)
  await vi.waitFor(() =>
    expect(
      root.querySelector('[data-tandas-pide], [data-empty], h3, p'),
    ).toBeTruthy(),
  )
  await nextTick()
}
const arriba = () => root.querySelector('.tanda:not([inert])')
const q = (selector) => root.querySelector(selector)
const texto = (el) => el?.textContent.replace(/\s+/g, ' ').trim()
const press = (key) =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
const de = (method) => calls.filter(([m]) => m === method).map(([, a]) => a)

describe('the page', () => {
  it('opens on the first batch: what, why, how much, what it leaves', async () => {
    await mount()
    await vi.waitFor(() => expect(arriba()).toBeTruthy())
    expect(texto(arriba().querySelector('[data-tanda-titulo]'))).toBe(
      '2 fundas uso rudo',
    )
    expect(texto(arriba().querySelector('[data-tanda-por]'))).toBe(
      'Como las otras 8',
    )
    expect(texto(arriba().querySelector('[data-tanda-precio] b'))).toBe('$149')
    expect(texto(arriba().querySelector('[data-tanda-gana]'))).toBe(
      'Ganas $101 en cada uno68 %',
    )
    // what every name repeats is said once, in the title
    expect(
      texto(arriba().querySelector('[data-tanda-linea="A15"] .tanda-nombre')),
    ).toContain('A15')
    expect(
      texto(arriba().querySelector('[data-tanda-linea="A15"] .tanda-nombre')),
    ).not.toContain('Funda')
    expect(texto(q('[data-tandas-aceptar]'))).toBe('Aceptar los 2')
  })

  it('a tap accepts, the next one is up and the counters say it', async () => {
    await mount()
    await vi.waitFor(() => expect(arriba()).toBeTruthy())
    q('[data-tandas-aceptar]').click()
    await nextTick()
    expect(texto(arriba().querySelector('[data-tanda-titulo]'))).toBe(
      'Funda uso rudo G24',
    )
    await vi.waitFor(() => expect(de('aceptar')).toHaveLength(1))
    await vi.waitFor(() =>
      expect(texto(q('[data-tandas-contador]'))).toBe('$98'),
    )
    expect(JSON.parse(de('aceptar')[0].lineas).map((l) => l.precio)).toEqual([
      149, 149,
    ])
  })

  it('a price that jumps asks over the card, and only then goes', async () => {
    await mount()
    await vi.waitFor(() => expect(arriba()).toBeTruthy())
    press('ArrowLeft') // skip the first
    await nextTick()
    press('Enter')
    await nextTick()
    expect(texto(q('[data-tandas-pregunta]'))).toBe('Cambia más de 30 %')
    expect(texto(q('[data-tandas-aceptar]'))).toBe('Sí, así')
    expect(de('aceptar')).toHaveLength(0)
    press('Enter')
    await vi.waitFor(() => expect(de('aceptar')).toHaveLength(1))
    expect(JSON.parse(de('aceptar')[0].confirma)).toContain('salto')
  })

  it('keys pick, move and type the price', async () => {
    await mount()
    await vi.waitFor(() => expect(arriba()).toBeTruthy())
    const precio = () => texto(arriba().querySelector('[data-tanda-precio] b'))
    press('3')
    await nextTick()
    expect(precio()).toBe('$159')
    press('5') // soon after: «35…» is being typed
    await nextTick()
    expect(texto(q('[data-tanda-escrito]'))).toBe('$35')
    press('9')
    press('Enter')
    await vi.waitFor(() => expect(precio()).toBe('$359'))
    press('ArrowDown')
    await nextTick()
    expect(precio()).toBe('$339')
  })

  it('undo brings the batch back', async () => {
    await mount()
    await vi.waitFor(() => expect(arriba()).toBeTruthy())
    q('[data-tandas-saltar]').click()
    await nextTick()
    expect(texto(arriba().querySelector('[data-tanda-titulo]'))).toBe(
      'Funda uso rudo G24',
    )
    q('[data-tandas-deshacer]').click()
    await nextTick()
    expect(texto(arriba().querySelector('[data-tanda-titulo]'))).toBe(
      '2 fundas uso rudo',
    )
  })

  it('one product can stay out, and says so', async () => {
    await mount()
    await vi.waitFor(() => expect(arriba()).toBeTruthy())
    const quita = arriba().querySelector(
      '[data-tanda-linea="A15"] [data-tanda-quita]',
    )
    expect(quita.getAttribute('aria-label')).toBe('Quitar Funda uso rudo A15')
    quita.click()
    await nextTick()
    expect(texto(q('[data-tandas-aceptar]'))).toBe('Aceptar')
    expect(quita.getAttribute('aria-label')).toBe('Regresar Funda uso rudo A15')
  })

  it('a request shows what was understood as chips, and a chip changes it', async () => {
    answers.pedir = (args) => ({
      entendido: true,
      consulta: {
        texto: 'fundas',
        regla: 'porcentaje',
        valor: args.consulta ? JSON.parse(args.consulta).valor : 8,
      },
      fichas: [
        { clave: 'texto', dice: '«fundas»', valor: 'fundas', tipo: 'texto' },
        {
          clave: 'regla',
          dice: 'Sube 8 %',
          valor: 'porcentaje',
          cuanto: 8,
          tipo: 'regla',
        },
      ],
      falta: '',
      n: 1,
      dice: '1 producto.',
      fuera: [{ por: 'Sin precio de hoy', n: 4 }],
      final: FINAL,
      lista: 'Público',
      tandas: [
        tanda('p', [linea('X', { hoy: 149, precio: 159 })], {
          tipo: 'pedido',
          titulo: 'Funda X',
        }),
      ],
    })
    await mount()
    await vi.waitFor(() => expect(arriba()).toBeTruthy())
    const campo = q('[data-tandas-campo]')
    campo.value = 'sube 8 % las fundas'
    campo.dispatchEvent(new Event('input'))
    q('[data-tandas-pide]').dispatchEvent(
      new Event('submit', { cancelable: true }),
    )
    await vi.waitFor(() => expect(q('[data-ficha="regla"]')).toBeTruthy())
    expect(de('pedir')[0]).toMatchObject({ texto: 'sube 8 % las fundas' })
    expect(texto(q('[data-tandas-dice]'))).toBe(
      '1 producto. Sin precio de hoy: 4.',
    )
    expect(texto(arriba().querySelector('[data-tanda-titulo]'))).toBe('Funda X')
    q('[data-ficha="texto"] button[aria-label^="Quitar"]').click()
    await vi.waitFor(() => expect(de('pedir')).toHaveLength(2))
    expect(JSON.parse(de('pedir')[1].consulta)).toMatchObject({
      texto: '',
      valor: 8,
    })
    q('[data-tandas-salir]').click()
    await nextTick()
    expect(texto(arriba().querySelector('[data-tanda-titulo]'))).toBe(
      '2 fundas uso rudo',
    )
  })

  it('an order opens on its own products and keeps them in the table', async () => {
    answers.inicio = () =>
      inicio({
        origen: {
          doctype: 'Purchase Receipt',
          party: 'Perfeccel',
          products: 3,
        },
      })
    await mount('/productos/precios?desde=Purchase%20Receipt:PR-1')
    await vi.waitFor(() => expect(q('[data-tandas-origen]')).toBeTruthy())
    expect(de('inicio')[0]).toMatchObject({
      doctype: 'Purchase Receipt',
      name: 'PR-1',
    })
    expect(texto(q('[data-tandas-origen]'))).toBe('Recepción de Perfeccel')
    q('[data-tandas-tabla]').click()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.name).toBe('PreciosTabla'),
    )
    expect(router.currentRoute.value.query.desde).toBe('Purchase Receipt:PR-1')
  })

  it('who may only look sees why and cannot accept', async () => {
    answers.inicio = () =>
      inicio({
        puede: false,
        arranque: {
          enabled: true,
          today: '2026-12-24',
          price_lists: [{ name: 'P' }],
          write_reason: 'Pídeselo a Olga.',
        },
      })
    await mount()
    await vi.waitFor(() => expect(q('[data-tandas-solo-ver]')).toBeTruthy())
    expect(texto(q('[data-tandas-solo-ver]'))).toContain('Pídeselo a Olga.')
    expect(q('[data-tandas-aceptar]').disabled).toBe(true)
  })

  it('what was done is undone any day, and Muelle alone starts by signing', async () => {
    answers.hechas = () => ({
      tandas: [
        {
          name: 'PT-9',
          titulo: '16 fundas',
          estado: 'Aplicada',
          precios: 16,
          iguales: 0,
          mas: null,
          moneda: 'MXN',
          regla: null,
          creation: '2026-12-23 10:00:00',
        },
      ],
    })
    answers.deshacer = (args) =>
      args.los_demas
        ? { deshecha: true }
        : {
            deshecha: false,
            cambiaron: [{ codigo: 'x', nombre: 'Funda A15', precio: 189 }],
            quedan: 15,
          }
    await mount()
    await vi.waitFor(() => expect(arriba()).toBeTruthy())
    q('[data-tandas-marcador]').click()
    const hoja = () => document.querySelector('[data-tanda-hecha="PT-9"]')
    await vi.waitFor(() => expect(hoja()).toBeTruthy())
    hoja().querySelector('button').click()
    await vi.waitFor(() =>
      expect(texto(hoja())).toContain(
        'Funda A15 cambió después; no moví nada.',
      ),
    )
    hoja().querySelector('button').click()
    await vi.waitFor(() => expect(texto(hoja())).toContain('Deshecha'))
    expect(de('deshacer').map((a) => a.los_demas)).toEqual([0, 1])
    document.querySelector('[data-solo="precio_faltante"] button').click()
    await vi.waitFor(() => expect(de('proponer_solo')).toHaveLength(1))
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe(
        '/negocio/autonomia?firmar=t0',
      ),
    )
  })

  it('the end says how many, and the money only when there is some', async () => {
    answers.inicio = () => inicio({ tandas: [tanda('a', [linea('A15')])] })
    await mount()
    await vi.waitFor(() => expect(arriba()).toBeTruthy())
    q('[data-tandas-aceptar]').click()
    await vi.waitFor(() => expect(q('[data-tandas-fin]')).toBeTruthy())
    expect(texto(q('[data-tandas-fin] h2'))).toBe('1 precio')
    expect(q('[data-tandas-mas-al-mes]')).toBeNull()
  })
})
