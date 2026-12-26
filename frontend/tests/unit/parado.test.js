// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  alterna,
  cifras,
  comoVa,
  cuentas,
  filtros,
  franja,
  grande,
  mueve,
  paraEnviar,
  sinCambios,
  todosA,
} from '@/utils/parado'
import { letreroHtml } from '@/utils/letrero'

const FIN = { clave: '9', unidad: 1, decimales: 2 }
const linea = (codigo, datos = {}) => ({
  codigo,
  nombre: `Funda ${codigo}`,
  piezas: 2,
  costo: 46.4,
  hoy: 150,
  precio: 59,
  ...datos,
})
const jugada = (datos = {}) => ({
  clave: 'k1',
  clase: 'caja',
  dice: 'Fundas',
  piezas: 4,
  productos: 2,
  parado: 185.6,
  espera: 2,
  dias: 30,
  mas: 0,
  lineas: [linea('A'), linea('B')],
  ...datos,
})

describe('una jugada en la carta', () => {
  it('suma lo que queda a su precio', () => {
    const c = cuentas(jugada(), sinCambios())
    expect(c).toMatchObject({ piezas: 4, precio: 59, todo: 236, pierde: 0 })
    expect(c.sobre).toBeCloseTo(12.6)
    expect(c.trae).toBe(118)
  })

  it('dice cuánto pierde abajo del costo, y al subir deja de perder', () => {
    const j = jugada()
    const abajo = todosA(j, sinCambios(), 30)
    expect(cuentas(j, abajo).pierde).toBeCloseTo(65.6)
    let arriba = abajo
    for (let n = 0; n < 3; n += 1) arriba = mueve(j, arriba, 1, FIN)
    expect(cuentas(j, arriba)).toMatchObject({ precio: 59, pierde: 0 })
  })

  it('cambiar el precio o los productos borra la pérdida aceptada', () => {
    const j = jugada()
    const aceptada = { ...todosA(j, sinCambios(), 30), pierde: 65.6 }
    expect(mueve(j, aceptada, -1, FIN).pierde).toBe(0)
    expect(alterna(aceptada, 'A').pierde).toBe(0)
    expect(todosA(j, aceptada, 20).pierde).toBe(0)
  })

  it('quita y regresa un producto', () => {
    const j = jugada()
    const sin = alterna(sinCambios(), 'A')
    expect(cuentas(j, sin)).toMatchObject({ piezas: 2, productos: 1 })
    expect(alterna(sin, 'A').quitar).toEqual([])
  })

  it('con la lista a medias cuenta con los totales del servidor', () => {
    const j = jugada({ mas: 98, productos: 100, piezas: 150, parado: 6960 })
    const c = cuentas(j, alterna(sinCambios(), 'A'))
    expect(c).toMatchObject({ piezas: 148, productos: 99, todo: 148 * 59 })
    expect(c.parado).toBeCloseTo(6960 - 92.8)
  })

  it('con la lista a medias no da por buena la pérdida', () => {
    const j = jugada({ mas: 98, productos: 100, piezas: 150, parado: 6960 })
    const abajo = todosA(j, sinCambios(), 30)
    expect(cuentas(j, abajo).pierde).toBeGreaterThan(0)
    expect(cuentas(j, abajo).completa).toBe(false)
    expect(cuentas({ ...j, mas: 0 }, abajo).completa).toBe(true)
  })

  it('manda solo lo que la persona cambió', () => {
    const j = jugada()
    expect(paraEnviar(j, sinCambios())).toEqual({})
    const cambios = { ...alterna(todosA(j, sinCambios(), 79), 'B'), dias: 15 }
    expect(paraEnviar(j, cambios)).toEqual({
      precios: { A: 79, B: 79 },
      quitar: ['B'],
      dias: 15,
    })
    expect(paraEnviar(j, todosA(j, sinCambios(), 59))).toEqual({})
  })
})

describe('las palabras y los números', () => {
  it('cada clase dice lo suyo', () => {
    const j = jugada()
    const c = cuentas(j, sinCambios())
    expect(grande(j, c, 'MXN').antes).toMatch(/150$/)
    const varios = jugada({ lineas: [linea('A'), linea('B', { hoy: 220 })] })
    expect(grande(varios, cuentas(varios, sinCambios()), 'MXN').antes).toMatch(
      /150 a .*220$/,
    )
    expect(cifras(j, { ...c, dias: 15 }, 'MXN')[2][1]).toBe('en 15 días')
    expect(
      cifras({ ...j, clase: 'precio' }, c, 'MXN').map(([, d]) => d),
    ).toEqual(['parado', 'si sale todo', 'al ritmo de hoy'])
    expect(cifras(j, { ...c, trae: 0 }, 'MXN')[2][0]).toBe('Poco')
    expect(grande({ ...j, clase: 'lote' }, c, 'MXN').dice).toBe(
      '4 piezas juntas',
    )
  })

  it('los filtros llevan «Todas» primero y no enseñan lo vacío', () => {
    const vacio = filtros({ jugadas: [] })
    expect(vacio.map((f) => f.value)).toEqual([''])
    const f = filtros({
      jugadas: [
        { clase: 'caja', nombre: 'Caja de remate' },
        { clase: 'caja', nombre: 'Caja de remate' },
      ],
      en_marcha: [{}],
      raros: [{}, {}],
    })
    expect(f.map((x) => [x.value, x.count])).toEqual([
      ['', 2],
      ['marcha', 1],
      ['costos', 2],
      ['caja', 2],
    ])
  })

  it('la franja siempre suma uno', () => {
    const dinero = {
      parado: 100,
      grupos: [60, 20, 10, 5, 3, 2].map((parado, n) => ({
        grupo: `G${n}`,
        parado,
      })),
    }
    for (const juego of [0, 25, 400]) {
      const total = franja(dinero, juego).reduce((s, f) => s + f.parte, 0)
      expect(total).toBeCloseTo(1)
    }
    expect(franja({ parado: 0 })).toEqual([])
  })

  it('cómo va, en una línea', () => {
    expect(comoVa({ vendidas: 9, tope: 40, faltan: 6 })).toBe(
      '9 de 40 piezas, faltan 6 días',
    )
    expect(comoVa({ vendidas: 0, piezas: 1, faltan: 0 })).toBe(
      '0 de 1 pieza, termina hoy',
    )
  })

  it('el letrero escapa lo que trae el nombre', () => {
    const html = letreroHtml({
      grande: 'Todo a $59',
      letra: '<b>Fundas</b> & más',
    })
    expect(html).toContain('&lt;b&gt;Fundas&lt;/b&gt; &amp; más')
    expect(html).not.toContain('<b>')
  })
})
