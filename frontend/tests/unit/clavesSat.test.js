// «Claves SAT» (pages/ClavesSat.vue over erpnext_mexico_compliance
// fiscal.claves_sat): the groups that still need a key first, each with its
// key, the one it inherits or the suggested one; ✓ takes a suggestion, the
// pencil picks from the SAT catalog, «Aceptar N sugeridas» takes the clear
// ones, and one «Aplicar» sends every pick with the key each group had. A
// reader sees the keys and changes nothing. Every string has its es-MX entry.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, h, nextTick } from 'vue'
import {
  acceptable,
  changes,
  coverage,
  matches,
  rowKey,
  visibleRows,
  withSuggestions,
  withoutPick,
} from '@/components/productos/clavesSat'

const state = vi.hoisted(() => ({ call: vi.fn(), toast: vi.fn() }))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    toast: { success: (...a) => state.toast(...a), error: vi.fn() },
    Button: {
      props: ['label', 'disabled'],
      setup:
        (p, { attrs }) =>
        () =>
          h('button', { ...attrs, disabled: p.disabled }, p.label),
    },
  }
})
vi.mock('vue-router', () => ({ onBeforeRouteLeave: () => {} }))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const pass =
    (tag) =>
    (_p, { slots, attrs }) =>
    () =>
      h(tag, attrs, slots.default?.())
  return {
    AppBar: { render: () => null },
    ListGroup: { setup: pass('ul') },
    ListRow: {
      props: ['title', 'subtitle', 'selected'],
      setup:
        (p, { attrs }) =>
        () =>
          h('button', { ...attrs, 'data-selected': p.selected || null }, [
            p.title,
            ' ',
            p.subtitle,
          ]),
    },
    StatusChip: {
      props: ['label', 'tone'],
      setup: (p) => () => h('span', { 'data-chip': p.tone }, p.label),
    },
    ChipGroup: {
      props: ['options', 'modelValue'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit }) =>
        () =>
          h(
            'div',
            {},
            p.options.map((o) =>
              h(
                'button',
                {
                  'data-vista': o.value,
                  onClick: () => emit('update:modelValue', o.value),
                },
                o.label,
              ),
            ),
          ),
    },
    EmptyState: {
      props: ['title'],
      setup: (p) => () => h('p', { 'data-empty': '' }, p.title),
    },
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('div', { 'data-sheet': '' }, [
                h('h2', p.title),
                slots.header?.(),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
    Fab: {
      props: ['label', 'disabled'],
      setup:
        (p, { attrs }) =>
        () =>
          h(
            'button',
            { 'data-fab': '', disabled: p.disabled, onClick: attrs.onClick },
            p.label,
          ),
    },
  }
})

globalThis.__ = (text, args) =>
  String(text).replace(/\{(\d+)\}/g, (_m, i) => args?.[i] ?? '')

const GRUPOS = [
  {
    grupo: 'Fundas',
    padre: 'Accesorios',
    faltan: 30,
    articulos: 30,
    clave: null,
    sugerida: {
      clave: '43191600',
      descripcion:
        'Partes o accesorios de dispositivos de comunicación personal',
      confianza: 'media',
      otras: [{ clave: '52121512', descripcion: 'Fundas de almohada' }],
    },
  },
  {
    grupo: 'Celulares',
    padre: null,
    faltan: 5,
    articulos: 5,
    clave: null,
    sugerida: {
      clave: '43191501',
      descripcion: 'Teléfonos móviles',
      confianza: 'baja',
      otras: [],
    },
  },
  {
    grupo: 'Pantallas',
    padre: 'Refacciones',
    faltan: 0,
    articulos: 12,
    clave: null,
    heredada: {
      clave: '43191600',
      descripcion: 'Partes o accesorios',
      de: 'Refacciones',
    },
    sugerida: null,
  },
  {
    grupo: 'Reparación',
    padre: null,
    faltan: 0,
    articulos: 4,
    clave: '81111812',
    descripcion: 'Servicio de mantenimiento',
    servicio: true,
  },
  {
    grupo: 'Smartwatches',
    padre: 'Celulares',
    faltan: 0,
    articulos: 0,
    clave: null,
    sugerida: {
      clave: '54111500',
      descripcion: 'Relojes de pulsera o bolsillo',
      confianza: 'baja',
      otras: [],
    },
  },
]

describe('the SAT key helpers', () => {
  it('lists the groups that need a key, and keeps a picked one', () => {
    expect(visibleRows(GRUPOS, 'faltan', '').map((r) => r.grupo)).toEqual([
      'Fundas',
      'Celulares',
    ])
    expect(
      visibleRows(GRUPOS, 'faltan', '', { Pantallas: { clave: '1' } }).map(
        (r) => r.grupo,
      ),
    ).toEqual(['Fundas', 'Celulares', 'Pantallas'])
    expect(visibleRows(GRUPOS, '', '')).toHaveLength(GRUPOS.length)
    expect(matches(GRUPOS[0], 'acces')).toBe(true)
    expect(matches(GRUPOS[1], 'telefonos movil')).toBe(true)
    expect(matches(GRUPOS[1], 'fundas')).toBe(false)
  })

  it('says which key a row shows', () => {
    expect(rowKey(GRUPOS[0]).kind).toBe('sugerida')
    // an unsure suggestion stays in the sheet
    expect(rowKey(GRUPOS[1]).kind).toBe('sin')
    expect(rowKey(GRUPOS[2])).toMatchObject({
      kind: 'heredada',
      de: 'Refacciones',
    })
    expect(rowKey(GRUPOS[3]).kind).toBe('propia')
    expect(rowKey(GRUPOS[3], { Reparación: { clave: null } }).kind).toBe(
      'quitar',
    )
    expect(rowKey({ grupo: 'X', faltan: 1 }).kind).toBe('sin')
  })

  it('takes only the clear suggestions at once', () => {
    expect(acceptable(GRUPOS).map((r) => r.grupo)).toEqual(['Fundas'])
    const picks = withSuggestions({}, acceptable(GRUPOS))
    expect(picks).toEqual({
      Fundas: {
        clave: '43191600',
        descripcion:
          'Partes o accesorios de dispositivos de comunicación personal',
      },
    })
    expect(acceptable(GRUPOS, picks)).toEqual([])
    expect(withoutPick(picks, 'Fundas')).toEqual({})
  })

  it('sends one change per pick with the key read before', () => {
    expect(
      changes(
        {
          Fundas: { clave: '43191600' },
          Reparación: { clave: null },
          Pantallas: { clave: '' },
          Gone: { clave: '1' },
        },
        GRUPOS,
      ),
    ).toEqual([
      { grupo: 'Fundas', clave: '43191600', antes: null },
      { grupo: 'Reparación', clave: '', antes: '81111812' },
    ])
  })

  it('counts own and group keys as covered', () => {
    expect(coverage({ total: 10, propia: 2, por_grupo: 3 })).toEqual({
      done: 5,
      total: 10,
      share: 0.5,
    })
    expect(coverage(null).share).toBe(0)
  })
})

let app
let root
afterEach(() => {
  app?.unmount()
  root?.remove()
  state.call.mockReset()
  state.toast.mockReset()
})

const settle = async () => {
  for (let i = 0; i < 4; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

async function mount(answer) {
  state.call.mockImplementation(async (method) => {
    if (method.endsWith('.resumen')) return answer
    if (method.endsWith('.aplicar')) return { aplicados: [] }
    if (method.endsWith('.buscar'))
      return [{ clave: '43191501', descripcion: 'Teléfonos móviles' }]
    return null
  })
  const Page = (await import('@/pages/ClavesSat.vue')).default
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(Page) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  await settle()
  return root
}

const ANSWER = {
  disponible: true,
  puede_cambiar: true,
  cobertura: { total: 51, propia: 4, por_grupo: 12, sin_clave: 35 },
  grupos: GRUPOS,
  sin_grupo: 0,
}
const shown = (el) =>
  [...el.querySelectorAll('[data-claves-grupo]')].map((li) =>
    li.getAttribute('data-claves-grupo'),
  )

describe('the SAT keys screen', () => {
  it('opens on the groups without a key, with the coverage', async () => {
    const el = await mount(ANSWER)
    expect(shown(el)).toEqual(['Fundas', 'Celulares'])
    expect(el.querySelector('[data-claves-cobertura]').textContent).toContain(
      'of 51 products have their key',
    )
    expect(
      el.querySelector('[data-claves-cobertura]').textContent,
    ).not.toContain('without a group')
    expect(el.querySelector('[data-fab]')).toBeNull()
    el.querySelector('[data-vista=""]').click()
    await settle()
    expect(shown(el)).toEqual([
      'Fundas',
      'Celulares',
      'Pantallas',
      'Reparación',
      'Smartwatches',
    ])
    // a group with nothing for sale yet can take its key before its products
    const empty = el.querySelector('[data-claves-grupo="Smartwatches"]')
    expect(empty.textContent).toContain('Nothing for sale yet')
    expect(empty.querySelector('[data-claves-cambiar]')).not.toBeNull()
  })

  it('products without a group join the coverage line, with no sentence of their own', async () => {
    const el = await mount({ ...ANSWER, sin_grupo: 560 })
    const line = el
      .querySelector('[data-claves-cobertura]')
      .textContent.replace(/\s+/g, ' ')
      .trim()
    expect(line).toBe('16 of 51 products have their key, 560 without a group')
  })

  it('applies the accepted suggestions with the key each group had', async () => {
    const el = await mount(ANSWER)
    // Celulares' suggestion is unsure: no ✓ on its row, the sheet offers it
    expect(
      el.querySelector('[data-claves-grupo="Celulares"] [data-claves-aceptar]'),
    ).toBeNull()
    el.querySelector('[data-claves-aceptar-todas]').click()
    await settle()
    el.querySelector(
      '[data-claves-grupo="Celulares"] [data-claves-cambiar]',
    ).click()
    await settle()
    el.querySelector('[data-claves-opcion="43191501"]').click()
    await settle()
    el.querySelector('[data-claves-usar]').click()
    await settle()
    expect(el.querySelector('[data-fab]').textContent).toBe('Apply to 2 groups')
    el.querySelector('[data-fab]').click()
    await settle()
    const call = state.call.mock.calls.find(([m]) => m.endsWith('.aplicar'))
    expect(JSON.parse(call[1].cambios)).toEqual([
      { grupo: 'Fundas', clave: '43191600', antes: null },
      { grupo: 'Celulares', clave: '43191501', antes: null },
    ])
    expect(state.toast).toHaveBeenCalledWith('Keys set for 2 groups')
  })

  it('picks a key from the catalog in the sheet', async () => {
    const el = await mount(ANSWER)
    el.querySelector(
      '[data-claves-grupo="Fundas"] [data-claves-cambiar]',
    ).click()
    await settle()
    const sheet = el.querySelector('[data-sheet]')
    expect(sheet.textContent).toContain('Key of Fundas')
    // The suggestion and the other keys it could be, before any search.
    expect(
      [...sheet.querySelectorAll('[data-claves-opcion]')].map((b) =>
        b.getAttribute('data-claves-opcion'),
      ),
    ).toEqual(['43191600', '52121512'])
    expect(sheet.querySelector('[data-claves-usar]').disabled).toBe(true)
    sheet.querySelector('[data-claves-opcion="52121512"]').click()
    await settle()
    el.querySelector('[data-claves-usar]').click()
    await settle()
    expect(el.querySelector('[data-sheet]')).toBeNull()
    expect(
      el.querySelector('[data-claves-grupo="Fundas"] [data-claves-clave]')
        .textContent,
    ).toContain('52121512')
    expect(el.querySelector('[data-fab]').textContent).toBe('Apply to 1 group')
  })

  it('a reader sees the keys and changes nothing', async () => {
    const el = await mount({ ...ANSWER, puede_cambiar: false })
    expect(el.querySelector('[data-claves-solo-lectura]')).not.toBeNull()
    expect(el.querySelector('[data-claves-cambiar]')).toBeNull()
    expect(el.querySelector('[data-claves-aceptar-todas]')).toBeNull()
  })

  it('says when the site is not ready', async () => {
    const el = await mount({ disponible: false, grupos: [] })
    expect(el.querySelector('[data-empty]').textContent).toBe(
      'SAT keys by group are not ready yet',
    )
  })
})

const here = dirname(fileURLToPath(import.meta.url))
const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
const catalog = new Set()
for (const m of po.matchAll(
  /^(?:msgctxt "((?:[^"\\]|\\.)*)"\n)?msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)+)"/gm,
)) {
  catalog.add(`${m[1] || ''}\u0004${m[2].replace(/\\"/g, '"')}`)
}

describe('es-MX', () => {
  it('every string of the screen has its Spanish under «Claves SAT»', () => {
    const source = readFileSync(
      resolve(here, '../../src/pages/ClavesSat.vue'),
      'utf8',
    )
    const missing = []
    let count = 0
    for (const m of source.matchAll(
      /\b(?:__|t)\(\s*'((?:[^'\\]|\\.)*)'\s*(?:,\s*(?:\[[^\]]*\]|null|[\w.[\]]+)\s*,\s*(CTX))?/g,
    )) {
      const text = m[1]
      if (text === 'Back' || text === 'Retry') continue
      if (text === 'Check your connection and try again.') continue
      count += 1
      if (!catalog.has(`Claves SAT\u0004${text}`)) missing.push(text)
    }
    expect(count).toBeGreaterThan(30)
    expect(missing).toEqual([])
  })
})
