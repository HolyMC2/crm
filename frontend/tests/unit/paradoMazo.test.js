import { createApp, h, nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

const llama = vi.fn()
vi.mock('@/components/ui', async () => ({
  BottomSheet: { setup: () => () => null },
  Button: { setup: () => () => null },
  Field: { setup: () => () => null },
  chipClass: () => [],
}))
vi.mock('@/composables/useProductos', () => ({
  productosApi: (...args) => llama(...args),
  problemOf: (error) => ({ title: 'No se pudo', detail: error.message }),
  requestId: () => 'r1',
}))

import ParadoMazo from '@/components/parado/ParadoMazo.vue'
import { useParado } from '@/composables/useParado'

const linea = (codigo) => ({
  codigo,
  nombre: codigo,
  piezas: 1,
  costo: 46,
  hoy: 150,
  precio: 59,
})
const jugada = (clave, datos = {}) => ({
  clave,
  clase: 'caja',
  nombre: 'Caja de remate',
  accion: 'Armar la caja',
  dice: `Fundas ${clave}`,
  porque: 'Llevan 9 meses.',
  piezas: 2,
  productos: 2,
  parado: 92,
  espera: 1,
  dias: 30,
  mas: 0,
  lineas: [linea('A'), linea('B')],
  ...datos,
})

let app
afterEach(() => app?.unmount())

async function monta(jugadas, responde = {}) {
  llama.mockReset()
  llama.mockImplementation(async (metodo, args) => {
    const que = metodo.split('.').pop()
    if (que === 'tablero')
      return { puede: true, jugadas, raros: [], en_marcha: [], en_juego: 0 }
    return responde[que]?.(args)
  })
  const avisos = []
  const mesa = useParado({ avisa: (texto) => avisos.push(texto) })
  await mesa.cargar()
  const root = document.createElement('div')
  app = createApp({
    render: () =>
      h(ParadoMazo, {
        mesa,
        moneda: 'MXN',
        fin: { clave: '9', unidad: 1, decimales: 2 },
      }),
  })
  app.mount(root)
  const boton = () => root.querySelector('[data-parado-aceptar]')
  const dice = () => boton().textContent.trim()
  const toca = async (selector) => {
    root.querySelector(selector).click()
    await nextTick()
  }
  return { mesa, boton, dice, toca, avisos }
}
const pedidas = (que) =>
  llama.mock.calls.filter(([m]) => m.endsWith(`.${que}`)).map(([, a]) => a)

describe('la baraja de lo parado', () => {
  it('abajo del costo pide dos toques y manda lo que se aceptó perder', async () => {
    const { mesa, dice, toca } = await monta([jugada('k1')], {
      empezar: async () => ({ name: 'JUG-1', parado: 92 }),
    })
    expect(dice()).toBe('Armar la caja')
    for (let n = 0; n < 3; n += 1) await toca('[data-parado-menos]')
    expect(dice()).toMatch(/^Pierdes hasta/)
    await toca('[data-parado-aceptar]')
    expect(dice()).toMatch(/^Sí, perder/)
    expect(pedidas('empezar')).toHaveLength(0)
    const j = mesa.cola.value[0]
    const { pierde } = mesa.cambiosDe(j)
    expect(pierde).toBeGreaterThan(0)
    await mesa.aceptar(j).espera
    expect(JSON.parse(pedidas('empezar')[0].cambios).pierde).toBe(pierde)
  })

  it('sin la lista completa no deja aceptar una pérdida', async () => {
    const { boton, dice, toca } = await monta([jugada('k1', { mas: 60 })], {
      ver: () => new Promise(() => {}),
    })
    for (let n = 0; n < 3; n += 1) await toca('[data-parado-menos]')
    expect(dice()).toBe('Sumando lo que pierdes…')
    expect(boton().disabled).toBe(true)
  })

  it('la que el servidor rechaza vuelve arriba con su razón', async () => {
    const { mesa, avisos } = await monta([jugada('k1'), jugada('k2')], {
      empezar: async () => {
        throw new Error('Ya no queda ningún producto en esta jugada.')
      },
    })
    const primera = mesa.cola.value[0]
    const hecha = mesa.aceptar(primera)
    expect(mesa.cola.value.map((j) => j.clave)).toEqual(['k2'])
    await hecha.espera
    await nextTick()
    expect(mesa.cola.value.map((j) => j.clave)).toEqual(['k1', 'k2'])
    expect(avisos).toEqual(['Ya no queda ningún producto en esta jugada.'])
  })

  it('deshacer regresa la carta y quita la jugada', async () => {
    const { mesa } = await monta([jugada('k1')], {
      empezar: async () => ({ name: 'JUG-1', parado: 92 }),
      deshacer: async () => ({ quedan: 0 }),
    })
    await mesa.aceptar(mesa.cola.value[0]).espera
    expect(mesa.tablero.value.en_juego).toBe(92)
    await mesa.deshacer()
    expect(pedidas('deshacer')[0].name).toBe('JUG-1')
    expect(mesa.cola.value).toHaveLength(1)
    expect(mesa.tablero.value.en_juego).toBe(0)
    expect(mesa.tablero.value.en_marcha).toEqual([])
  })
})
