// @vitest-environment node
// Precios por tandas: the arithmetic a tap waits for (utils/tandas.js, the same
// cases as doco's test_precios_pure.py) and the queue (useTandas): what leaves,
// what is saved, what comes back.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useTandas } from '@/composables/useTandas'
import * as t from '@/utils/tandas'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call', 'toast']),
)

const fin = (clave, unidad = 1, decimales = 2) => ({ clave, unidad, decimales })

describe('how a price ends', () => {
  it.each([
    ['9', 1, 151, 149],
    ['9', 1, 156, 159],
    ['9', 1, 7.4, 7],
    ['9', 1, 1231, 1249],
    ['0', 1, 148, 150],
    ['0', 1, 12.4, 10],
    ['0', 1, 8, 8],
    ['5', 1, 63, 65],
    ['entero', 1, 63.4, 63],
    ['9', 100, 45210, 44900],
    ['.90', 1, 13.2, 12.9],
    ['.99', 1, 13.6, 13.99],
    ['libre', 1, 13.456, 13.46],
  ])('«%s» in units of %i: %d → %d', (clave, unidad, valor, esperado) => {
    expect(t.terminar(valor, fin(clave, unidad))).toBe(esperado)
  })

  it('big prices keep the bigger step the shop uses for them', () => {
    const grande = { ...fin('0'), grande: 100 }
    expect([147, 940, 1238, 1380].map((v) => t.terminar(v, grande))).toEqual([
      150, 900, 1200, 1400,
    ])
    expect(t.mover(1200, 1, grande)).toBe(1300)
  })

  it('the round buttons always move and never reach zero', () => {
    for (const clave of ['9', '0', '5', '.90', '.99', 'entero', 'libre'])
      for (const valor of [1, 5, 9, 12, 19, 49, 50, 99, 150, 999, 1000, 1499]) {
        expect(t.mover(valor, 1, fin(clave))).toBeGreaterThan(valor)
        const abajo = t.mover(valor, -1, fin(clave))
        expect(abajo).toBeGreaterThan(0)
        expect(abajo).toBeLessThanOrEqual(valor)
      }
  })
})

const linea = (codigo, mas = {}) => ({
  codigo,
  nombre: `Funda ${codigo}`,
  precio: 149,
  hoy: null,
  costo: 48,
  vendidos: 0,
  antes: null,
  revision: null,
  avisos: [],
  raro: '',
  fuera: false,
  ...mas,
})
const tanda = (id, lineas, mas = {}) => ({
  id,
  tipo: 'sin',
  de: 'Sin precio',
  por: 'Como las otras 8',
  titulo: `${lineas.length} fundas`,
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

describe('a batch and its big price', () => {
  it('moves what shares the big price and scales the rest; what is odd stays', () => {
    const una = tanda('a', [
      linea('1', { raro: 'Cuesta más del doble', precio: 239, costo: 115 }),
      linea('2'),
      linea('3'),
      linea('4', { precio: 159 }),
    ])
    expect(t.cara(una).precio).toBe(149)
    t.poner(una, 189, fin('9'))
    expect(una.lineas.map((l) => l.precio)).toEqual([239, 189, 189, 199])
    expect(una.tocada).toBe(true)
  })

  it('says what it leaves without the tax inside the price', () => {
    expect(t.deja(116, 50, 0.16).pct).toBeCloseTo(50)
    expect(t.deja(149, null)).toBeNull()
  })

  it('stops on what loses money, jumps too much or was a guess, once each', () => {
    const reglas = { salto: 30 }
    const baja = tanda('b', [linea('1', { hoy: 149, precio: 40 }), linea('2')])
    expect(t.freno(baja, reglas)).toMatchObject({ clave: 'abajo' })
    expect(t.freno(baja, reglas).lineas).toHaveLength(1)
    expect(t.freno(baja, reglas, new Set(['abajo']))).toBeNull()
    const sube = tanda('s', [linea('1', { hoy: 100, precio: 130 })])
    expect(t.freno(sube, reglas)).toMatchObject({ clave: 'salto' })
    const duda = tanda('d', [linea('1')], { fuerza: 'debil' })
    expect(t.freno(duda, reglas)).toMatchObject({ clave: 'duda' })
    expect(t.freno({ ...duda, tocada: true }, reglas)).toBeNull()
  })

  it('the button says what it does and to how many', () => {
    const dos = tanda('a', [linea('1'), linea('2')])
    expect(t.verbo(dos)).toBe('Aceptar los 2')
    dos.lineas[0].fuera = true
    expect(t.verbo(dos)).toBe('Aceptar')
    const igual = tanda('i', [
      linea('1', { hoy: 149 }),
      linea('2', { hoy: 149 }),
    ])
    expect(t.verbo(igual)).toBe('Siguen igual los 2')
  })

  it('the money is a difference times what sold', () => {
    expect(t.masAlMes(linea('1', { hoy: 100, precio: 120, vendidos: 3 }))).toBe(
      60,
    )
    expect(
      t.masAlMes(linea('1', { antes: 90, precio: 120, vendidos: 2 })),
    ).toBe(60)
    expect(t.masAlMes(linea('1', { precio: 120, vendidos: 2 }))).toBe(0)
  })
})

describe('the queue', () => {
  let llamadas
  let respuestas
  let reloj
  const inicio = (tandas) => ({
    listo: true,
    lista: 'Público',
    ve_costos: true,
    puede: true,
    iva: 0,
    salto: 30,
    final: fin('9'),
    hoy: { precios: 0, mas: 0, record: 0 },
    tandas,
  })
  const listo = () => vi.waitFor(() => expect(cola.guardando.value).toBe(0))
  let cola

  beforeEach(async () => {
    llamadas = []
    reloj = 1000
    respuestas = {
      inicio: () =>
        inicio([
          tanda('a', [linea('1', { vendidos: 2, antes: 100 }), linea('2')]),
          tanda('b', [linea('3')], { tipo: 'costo' }),
          tanda('c', [linea('4', { hoy: 149 })], { tipo: 'viejo' }),
        ]),
      aceptar: (args) => ({
        tanda: `PT-${llamadas.length}`,
        guardados: JSON.parse(args.lineas).length,
        rechazados: 0,
        resultados: [],
        ahora: {},
        hoy: { precios: JSON.parse(args.lineas).length, mas: 98, record: 0 },
      }),
      deshacer: () => ({
        deshecha: true,
        ahora: {},
        hoy: { precios: 0, mas: 0 },
      }),
    }
    cola = useTandas({
      ahora: () => reloj,
      api: async (method, args) => {
        llamadas.push([method, args])
        return respuestas[method](args)
      },
    })
    await cola.cargar({})
  })
  const de = (method) =>
    llamadas.filter(([m]) => m === method).map(([, a]) => a)

  it('a decision answers before its save, and the counters with it', async () => {
    const suma = cola.aceptar()
    expect(suma).toBe(98)
    expect(cola.actual.value.id).toBe('b')
    expect([cola.precios.value, cola.mas.value, cola.racha.value]).toEqual([
      2, 98, 1,
    ])
    expect(de('aceptar')).toHaveLength(0)
    await listo()
    const [cuerpo] = de('aceptar')
    expect(JSON.parse(cuerpo.lineas)[0]).toMatchObject({
      codigo: '1',
      precio: 149,
      igual: false,
    })
    expect(cuerpo.request_id).toBeTruthy()
  })

  it('saves go one after another, in the order they were tapped', async () => {
    let abiertas = 0
    let juntas = 0
    const antes = respuestas.aceptar
    respuestas.aceptar = async (args) => {
      juntas = Math.max(juntas, ++abiertas)
      await new Promise((r) => queueMicrotask(r))
      abiertas--
      return antes(args)
    }
    cola.aceptar()
    cola.aceptar()
    cola.aceptar()
    await listo()
    expect(juntas).toBe(1)
    expect(de('aceptar').map((a) => JSON.parse(a.lineas)[0].codigo)).toEqual([
      '1',
      '3',
      '4',
    ])
    expect(JSON.parse(de('aceptar')[2].lineas)[0].igual).toBe(true)
  })

  it('the streak holds while the pace does', () => {
    cola.aceptar()
    reloj += 5000
    cola.aceptar()
    expect(cola.racha.value).toBe(2)
    reloj += 60000
    cola.aceptar()
    expect([cola.racha.value, cola.mejorRacha.value]).toEqual([1, 2])
  })

  it('only what was refused comes back, with why, right after the card on top', async () => {
    respuestas.aceptar = () => ({
      tanda: 'PT-1',
      guardados: 1,
      rechazados: 1,
      resultados: [
        {
          item: '2',
          ok: false,
          kind: 'conflict',
          reason: 'Cambió en otro equipo.',
        },
      ],
      ahora: { 2: { precio: 155, revision: 'r2' } },
      hoy: { precios: 1, mas: 98 },
    })
    cola.aceptar()
    await listo()
    expect(cola.visibles.value.map((x) => x.id)).toEqual(['b', 'a', 'c'])
    const vuelve = cola.visibles.value[1]
    expect(vuelve.lineas).toHaveLength(1)
    expect(vuelve.lineas[0]).toMatchObject({
      codigo: '2',
      hoy: 155,
      revision: 'r2',
      motivo: 'Cambió en otro equipo.',
    })
    expect(cola.precios.value).toBe(1)
    expect(cola.aviso.value.dice).toContain('1 producto no se guardó')
  })

  it('a batch that must be confirmed asks in place and goes on the second yes', async () => {
    cola.poner1(cola.actual.value, cola.actual.value.lineas[0], 20)
    expect(cola.aceptar()).toBeNull()
    expect(cola.actual.value.pide).toMatchObject({ clave: 'abajo' })
    expect(cola.aceptar()).not.toBeNull()
    await listo()
    expect(JSON.parse(de('aceptar')[0].confirma)).toContain('abajo')
  })

  it('what stopped it can stay out and the rest goes', async () => {
    const una = cola.actual.value
    cola.poner1(una, una.lineas[0], 20)
    cola.aceptar()
    expect(cola.dejarFuera(una)).toBe(true)
    cola.aceptar()
    await listo()
    expect(JSON.parse(de('aceptar')[0].lineas).map((l) => l.codigo)).toEqual([
      '2',
    ])
  })

  it('undo before the save cancels it; after, it is undone on the server', async () => {
    cola.aceptar()
    expect(cola.deshacer().tanda.id).toBe('a')
    expect([cola.precios.value, cola.actual.value.id]).toEqual([0, 'a'])
    await listo()
    expect(de('aceptar')).toHaveLength(0)
    respuestas.deshacer = () => ({
      deshecha: true,
      ahora: { 1: { precio: null, revision: null } },
      hoy: { precios: 0, mas: 0 },
    })
    cola.aceptar()
    await listo()
    cola.deshacer()
    await listo()
    expect(de('deshacer')[0].tanda).toMatch(/^PT-/)
  })

  it("a request takes the queue's place and gives it back without what was decided", async () => {
    respuestas.pedir = () => ({
      entendido: true,
      consulta: { texto: 'fundas' },
      fichas: [],
      final: fin('0'),
      lista: 'Público',
      n: 1,
      dice: '1 producto',
      tandas: [tanda('p', [linea('3', { precio: 160 })], { tipo: 'pedido' })],
    })
    await cola.pedir({ texto: 'sube las fundas' })
    expect(cola.actual.value.id).toBe('p')
    cola.aceptar()
    cola.salirDelPedido()
    expect(cola.visibles.value.map((x) => x.id)).toEqual(['a', 'c'])
    await listo()
  })

  it('a filter keeps the kind that has something and «Todo» first', () => {
    expect(cola.filtros.value.map((f) => [f.label, f.count])).toEqual([
      ['Todo', 4],
      ['Subió el costo', 1],
      ['Sin precio', 2],
      ['Viejos', 1],
    ])
    cola.filtrar('viejo')
    expect(cola.actual.value.id).toBe('c')
  })
})
