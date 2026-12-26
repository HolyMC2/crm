// «Cambios propuestos» (RevisarDeck, on the kit's deck): the card's words, and
// the deck sending each decision and putting a refused card back.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import {
  freshCards,
  listOf,
  progressOf,
  sourceText,
  startArgs,
  sureText,
} from '@/utils/revisar'

describe('revisar helpers', () => {
  it('a start names its scope and what it proposes', () => {
    expect(startArgs('nuevos', 'nombre')).toEqual({
      nuevos_dias: 30,
      que: '["nombre"]',
    })
    expect(startArgs('publicados')).toEqual({ publicados: 1 })
    expect(startArgs('Batas', 'todo')).toEqual({ item_group: 'Batas' })
    expect(startArgs('')).toEqual({})
  })

  it('says how sure and where from, and lists compatible models', () => {
    expect(sureText(0.9)).toBe('Very sure')
    expect(sureText(0.7)).toBe('Fairly sure')
    expect(sureText(0.3)).toBe('Check it')
    expect(sourceText('proveedor')).toBe('Supplier list')
    expect(sourceText('nada')).toBe('')
    expect(
      listOf({
        campo: 'doco_compatible_con',
        despues: 'Samsung Galaxy A02\nSamsung Galaxy A12\n',
      }),
    ).toEqual(['Samsung Galaxy A02', 'Samsung Galaxy A12'])
    expect(listOf({ campo: 'doco_titulo', despues: 'x' })).toBeNull()
  })

  it('counts progress and never shows a card twice', () => {
    expect(progressOf({ total: 80, pendientes: 68 })).toEqual({
      done: 12,
      total: 80,
      share: 0.15,
    })
    const shown = [{ name: 'a' }]
    expect(
      freshCards(
        shown,
        [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
        new Set(['c']),
      ),
    ).toEqual([{ name: 'b' }])
  })
})

const state = vi.hoisted(() => ({ calls: [], refuse: false, held: {} }))
vi.mock('@/composables/useCompras', async (importOriginal) => {
  const actual = await importOriginal()
  const card = (name, titulo) => ({
    name,
    titulo,
    etiqueta: 'Título completo',
    campo: 'doco_titulo',
    antes_texto: '',
    despues: `${titulo} completo`,
    despues_texto: `${titulo} completo`,
    motivo: 'El nombre lo dice.',
    fuente: 'proveedor',
    confianza: 0.9,
  })
  return {
    ...actual,
    comprasApi: vi.fn(async (method, args) => {
      const name = method.split('.').pop()
      state.calls.push([name, args])
      // a call the test answers itself, when it chooses
      if (state.held[name])
        return new Promise((resolve, reject) =>
          state.held[name].push({ resolve, reject }),
        )
      if (method.endsWith('.bootstrap'))
        return {
          trabajos: [
            { name: 'L1', titulo: 'Enriquecer Pantallas (3)', pendientes: 2 },
          ],
          lote: 'L1',
          titulo: 'Enriquecer Pantallas (3)',
          estado: 'Listo',
          conteo: { total: 2, pendientes: 2 },
          tipos: [
            {
              grupo: 'titulo',
              label: 'Título completo',
              pendientes: 2,
              seguras: 2,
            },
          ],
          tarjetas: [
            card('p1', 'Pantalla SM A05 ORI'),
            card('p2', 'Pantalla iPhone 11 JK'),
          ],
          puede_editar: true,
          segura: 0.85,
        }
      if (method.endsWith('.decide')) {
        if (state.refuse) {
          const error = new Error(
            'No puedes editar «Pantalla SM A05 ORI»; pídelo al dueño.',
          )
          error.messages = [
            'No puedes editar «Pantalla SM A05 ORI»; pídelo al dueño.',
          ]
          throw error
        }
        return {
          estado: args.action === 'skip' ? 'Rechazada' : 'Aplicada',
          conteo: { total: 2, pendientes: 1 },
        }
      }
      if (method.endsWith('.undo'))
        return { estado: 'Pendiente', conteo: { total: 2, pendientes: 2 } }
      if (method.endsWith('.deck'))
        return { lote: 'L1', conteo: { total: 2, pendientes: 1 }, tarjetas: [] }
      if (method.endsWith('.groups')) return [{ name: 'Batas', items: 12 }]
      if (method.endsWith('.nightly'))
        return { existe: true, puede: true, encendido: false, avisa_nombre: '' }
      if (method.endsWith('.set_nightly'))
        return {
          existe: true,
          puede: true,
          encendido: Boolean(args.on),
          avisa_nombre: 'Ana Ruiz',
        }
      if (method.endsWith('.start'))
        return {
          trabajos: [{ name: 'L2', titulo: 'Revisar nombres', pendientes: 0 }],
          lote: 'L2',
          titulo: 'Revisar nombres',
          estado: 'Preparando',
          conteo: { total: 0, pendientes: 0 },
          tipos: [],
          tarjetas: [],
          puede_editar: true,
        }
      return {}
    }),
  }
})

import RevisarDeck from '@/components/productos/RevisarDeck.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call']),
)

let app, root
const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
async function mount() {
  window.__ = (text, args) =>
    String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
  window.matchMedia = () => ({ matches: true }) // reduced motion: no fly-out wait
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp(RevisarDeck, { lote: 'L1' })
  app.config.globalProperties.__ = window.__
  app.mount(root)
  await settle()
}
const card = () => root.querySelector('[data-testid="revisar-tarjeta"]')
// A decision takes the card off first (the kit's swipe.js); a card on its way out says so in its style.
const fade = async () => {
  await nextTick()
  await vi.waitFor(() => {
    if (/will-change/.test(card()?.getAttribute('style') || ''))
      throw new Error('the card is still leaving')
  })
}
const click = async (id) => {
  root.querySelector(`[data-testid="${id}"]`).click()
  await fade()
  await settle()
}
afterEach(() => {
  app?.unmount()
  root?.remove()
  state.calls.length = 0
  state.refuse = false
  state.held = {}
})

describe('the deck', () => {
  it('applies the top card, skips the next and undoes the skip', async () => {
    await mount()
    expect(card().textContent).toContain('Pantalla SM A05 ORI completo')
    expect(card().textContent).toContain('Supplier list')
    await click('revisar-aplicar')
    expect(state.calls.find(([m]) => m === 'decide')[1]).toMatchObject({
      name: 'p1',
      action: 'apply',
      lote: 'L1',
    })
    expect(card().textContent).toContain('Pantalla iPhone 11 JK')
    await click('revisar-saltar')
    expect(state.calls.filter(([m]) => m === 'decide').at(-1)[1]).toMatchObject(
      { name: 'p2', action: 'skip' },
    )
    await click('revisar-deshacer')
    expect(state.calls.at(-1)).toEqual(['undo', { name: 'p2', lote: 'L1' }])
    expect(card().textContent).toContain('Pantalla iPhone 11 JK')
  })

  it('a refused decision puts the card back and says why; the keys decide too', async () => {
    await mount()
    state.refuse = true
    await click('revisar-aplicar')
    expect(card().textContent).toContain('Pantalla SM A05 ORI')
    expect(root.textContent).toContain('pídelo al dueño')
    state.refuse = false
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    await fade()
    await settle()
    expect(state.calls.filter(([m]) => m === 'decide').at(-1)[1]).toMatchObject(
      { name: 'p1', action: 'skip' },
    )
  })

  it('«Deshacer» brings a skipped card back at the tap, and the undo goes after its skip', async () => {
    await mount()
    state.held = { decide: [], undo: [] }
    await click('revisar-saltar')
    expect(card().textContent).toContain('Pantalla iPhone 11 JK')
    await click('revisar-deshacer')
    expect(card().textContent).toContain('Pantalla SM A05 ORI')
    // the skip has not answered: the undo waits behind it
    expect(state.calls.map(([m]) => m)).not.toContain('undo')
    state.held.decide[0].resolve({
      estado: 'Rechazada',
      conteo: { total: 2, pendientes: 1 },
    })
    await settle()
    const order = state.calls.map(([m]) => m)
    expect(order.indexOf('undo')).toBeGreaterThan(order.indexOf('decide'))
    expect(state.calls.find(([m]) => m === 'undo')[1]).toEqual({
      name: 'p1',
      lote: 'L1',
    })
    state.held.undo[0].resolve({
      estado: 'Pendiente',
      conteo: { total: 2, pendientes: 2 },
    })
    await settle()
    expect(card().textContent).toContain('Pantalla SM A05 ORI')
    expect(root.textContent).toContain('0 of 2 reviewed')
  })

  it('a card decided again before its undo answers stays decided', async () => {
    await mount()
    state.held = { undo: [] }
    await click('revisar-saltar')
    await click('revisar-deshacer')
    expect(card().textContent).toContain('Pantalla SM A05 ORI')
    // the count steps back with the card at the tap
    expect(root.textContent).toContain('0 of 2 reviewed')
    await click('revisar-aplicar')
    expect(card().textContent).toContain('Pantalla iPhone 11 JK')
    expect(root.textContent).toContain('1 of 2 reviewed')
    state.held.undo[0].resolve({
      estado: 'Pendiente',
      conteo: { total: 2, pendientes: 2 },
    })
    await settle()
    expect(card().textContent).toContain('Pantalla iPhone 11 JK')
    expect(card().textContent).not.toContain('Pantalla SM A05 ORI')
    expect(state.calls.filter(([m]) => m === 'decide').at(-1)[1]).toMatchObject(
      { name: 'p1', action: 'apply' },
    )
  })

  it('a refused decision does not bring back a card decided again since', async () => {
    await mount()
    state.held = { decide: [] }
    await click('revisar-saltar')
    await click('revisar-deshacer')
    await click('revisar-aplicar')
    expect(card().textContent).toContain('Pantalla iPhone 11 JK')
    const why = 'No puedes editar «Pantalla SM A05 ORI»; pídelo al dueño.'
    state.held.decide[0].reject(
      Object.assign(new Error(why), { messages: [why] }),
    )
    await settle()
    // the skip went nowhere, so its undo sends nothing; the apply goes
    expect(state.calls.map(([m]) => m)).not.toContain('undo')
    expect(card().textContent).toContain('Pantalla iPhone 11 JK')
    state.held.decide[1].resolve({
      estado: 'Aplicada',
      conteo: { total: 2, pendientes: 1 },
    })
    await settle()
    expect(card().textContent).toContain('Pantalla iPhone 11 JK')
  })

  it('undoing an applied change shows the saving mark until Doco answers', async () => {
    await mount()
    await click('revisar-aplicar')
    state.held = { undo: [] }
    await click('revisar-deshacer')
    const progreso = root.querySelector('[data-testid="revisar-progreso"]')
    expect(progreso.querySelector('[data-guardando]')).not.toBeNull()
    expect(root.textContent).toContain('1 of 2 reviewed')
    state.held.undo[0].resolve({
      estado: 'Deshecha',
      conteo: { total: 2, pendientes: 1 },
    })
    await settle()
    expect(progreso.querySelector('[data-guardando]')).toBeNull()
    expect(card().textContent).toContain('Pantalla iPhone 11 JK')
  })

  it('a refused undo takes the card back off the deck, with the reason', async () => {
    await mount()
    await click('revisar-saltar')
    state.held = { undo: [] }
    await click('revisar-deshacer')
    expect(card().textContent).toContain('Pantalla SM A05 ORI')
    const why = 'No puedes editar «Pantalla SM A05 ORI»; pídelo al dueño.'
    state.held.undo[0].reject(
      Object.assign(new Error(why), { messages: [why] }),
    )
    await settle()
    expect(card().textContent).toContain('Pantalla iPhone 11 JK')
    expect(root.textContent).toContain('pídelo al dueño')
  })

  it('the sure ones of a kind apply after a second tap', async () => {
    await mount()
    await click('revisar-seguras-titulo')
    expect(state.calls.some(([m]) => m === 'apply_safe')).toBe(false)
    expect(root.textContent).toContain('Yes, apply 2')
  })

  it('starts a names-only job over the newest and turns the nightly check on', async () => {
    await mount()
    await click('revisar-trabajo')
    const tap = async (id) => {
      document.querySelector(`[data-testid="${id}"]`).click()
      await settle()
    }
    await tap('revisar-mas')
    expect(document.body.textContent).toContain('Batas')
    await tap('revisar-que-nombre')
    await tap('revisar-alcance-nuevos')
    await tap('revisar-empezar')
    expect(state.calls.find(([m]) => m === 'start')[1]).toEqual({
      nuevos_dias: 30,
      que: '["nombre"]',
    })
    await click('revisar-trabajo')
    await tap('revisar-mas')
    await tap('revisar-cada-noche')
    expect(state.calls.find(([m]) => m === 'set_nightly')[1]).toEqual({ on: 1 })
    expect(document.body.textContent).toContain('Ana Ruiz hears about it')
  })
})
