// «Cambiar con Muelle»: the owner says what to change in a printed page, sees it,
// steps it back and saves it. Nothing is saved while it is being tried, and what
// did not work stays written.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, effectScope, h, nextTick } from 'vue'

const api = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['call', 'toast'])),
  call: (...a) => api.call(...a),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: {} }),
  useRouter: () => ({
    push() {},
    back() {},
    beforeEach: () => () => {},
    currentRoute: { value: { fullPath: '/', query: {} } },
  }),
}))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true), isNarrow: ref(true), isWide: ref(false) }
})

import { useChangeFormat } from '@/composables/changeFormat'
import ChangeFormat from '@/components/impresion/ChangeFormat.vue'
import PrintPreview from '@/components/impresion/PrintPreview.vue'
import { curateFormats } from '@/documentos/tools'
import { PRINT } from '@/documentos/profiles/_ventas.js'

globalThis.__ = (text) => text
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
  await nextTick()
}

const page = (over = {}) => ({
  estado: 'listo',
  cambio: 1,
  mensaje: 'Hice más grande el total.',
  base: 'Cotización moderna',
  propio: false,
  sugerido: 'Cotización de Sol',
  html: '<p>1</p>',
  css: '',
  pagina: { html: '<p>1</p>' },
  ...over,
})
/** The server: each request takes the next answer in `turns` (a list of states). */
function server(...turns) {
  let current = []
  api.call = vi.fn(async (method, args) => {
    const name = method.split('.').at(-1)
    if (name === 'pedir') {
      current = [...turns.shift()]
      return { id: 'p1' }
    }
    if (name === 'como_va')
      return current.length > 1 ? current.shift() : current[0]
    if (name === 'guardar_como') return { name: args.nuevo_nombre }
    if (name === 'guardar') return { name: args.name }
    return null
  })
}
const sent = (name) =>
  api.call.mock.calls
    .filter(([m]) => m.endsWith(`.${name}`))
    .map(([, args]) => args)

const target = { doctype: 'Quotation', name: 'COT-1', formato: 'Standard' }
let scope, change
const start = (over = {}) => {
  scope = effectScope()
  change = scope.run(() => useChangeFormat(() => ({ ...target, ...over })))
  return change
}
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  scope?.stop()
  vi.useRealTimers()
})

describe('asking for a change', () => {
  it('waits for the page, and asks the next one on top of it', async () => {
    server(
      [{ estado: 'cambiando' }, { estado: 'probando' }, page()],
      [page({ html: '<p>2</p>', mensaje: 'Quité quién atiende.' })],
    )
    const c = start()
    const first = c.ask('  Más grande el total ')
    await flush()
    expect(c.working.value).toBe('cambiando')
    await vi.advanceTimersByTimeAsync(950)
    expect(c.working.value).toBe('probando')
    await vi.advanceTimersByTimeAsync(950)
    expect(await first).toBe(true)
    expect(c.working.value).toBe('')
    expect(c.draft.value.html).toBe('<p>1</p>')
    expect(sent('pedir')[0]).toMatchObject({
      doctype: 'Quotation',
      name: 'COT-1',
      formato: 'Standard',
      instruccion: 'Más grande el total',
    })
    expect(sent('pedir')[0]).not.toHaveProperty('html')

    await c.ask('Quita quién atiende')
    expect(sent('pedir')[1].html).toBe('<p>1</p>')
    expect(JSON.parse(sent('pedir')[1].antes)).toEqual([
      { pidio: 'Más grande el total', hizo: 'Hice más grande el total.' },
    ])
    expect(c.said.value).toBe('Quité quién atiende.')
    c.undo()
    expect(c.draft.value.html).toBe('<p>1</p>')
    expect(c.said.value).toBe('Hice más grande el total.')
    c.undo()
    expect(c.draft.value).toBeNull()
    expect(sent('guardar')).toEqual([])
    expect(sent('guardar_como')).toEqual([])
  })

  it('starts from what an editor holds unsaved', async () => {
    server([page()])
    await start({ start: { html: '<i>x</i>', css: 'i{}' } }).ask('Más compacta')
    expect(sent('pedir')[0]).toMatchObject({ html: '<i>x</i>', css: 'i{}' })
  })

  it('a question or a refusal moves nothing', async () => {
    server(
      [{ estado: 'listo', cambio: 0, mensaje: '¿Cuál es tu CLABE?' }],
      [{ estado: 'error', mensaje: 'No logré ese cambio.' }],
    )
    const c = start()
    expect(await c.ask('Pon mi CLABE')).toBe(false)
    expect(c.said.value).toBe('¿Cuál es tu CLABE?')
    expect(await c.ask('Hazla redonda')).toBe(false)
    expect(c.error.value).toBe('No logré ese cambio.')
    expect(c.draft.value).toBeNull()
  })

  it('stops looking when the page goes away', async () => {
    server([{ estado: 'cambiando' }])
    const c = start()
    c.ask('Más compacta')
    await flush()
    c.discard()
    const asked = sent('como_va').length
    await vi.advanceTimersByTimeAsync(5000)
    expect(sent('como_va')).toHaveLength(asked)
    expect(c.working.value).toBe('')
  })

  it('saves a new one, or over the shop’s own with the version it started from', async () => {
    server([page()], [page({ propio: true, base: 'La mía', modified: 'ayer' })])
    const c = start()
    await c.ask('Más compacta')
    expect(
      await c.save({ nombre: 'Cotización de Sol', siempre: true }),
    ).toEqual({
      name: 'Cotización de Sol',
      label: 'Cotización de Sol',
    })
    expect(sent('guardar_como')[0]).toMatchObject({
      siempre: 1,
      html: '<p>1</p>',
    })
    expect(c.draft.value).toBeNull()
    await c.ask('Más compacta')
    await c.save()
    expect(sent('guardar')[0]).toMatchObject({
      name: 'La mía',
      modified: 'ayer',
    })
  })
})

describe('the field under the page', () => {
  let app, el, saved
  const q = (id) => el.querySelector(`[data-testid="${id}"]`)
  const mount = async (props = {}) => {
    saved = vi.fn()
    el = document.createElement('div')
    document.body.append(el)
    // one `useChangeFormat` for the life of the page
    const made = start()
    app = createApp(
      defineComponent({
        setup: () => () =>
          h(ChangeFormat, { change: made, onSaved: saved, ...props }),
      }),
    )
    app.mount(el)
    await flush()
  }
  const write = async (text) => {
    const box = q('format-words')
    box.value = text
    box.dispatchEvent(new Event('input'))
    await nextTick()
    box.closest('form').dispatchEvent(new Event('submit'))
    await flush()
  }
  afterEach(() => {
    app?.unmount()
    el?.remove()
  })

  it('offers ideas until the first change, then says what it did and keeps it', async () => {
    server([page()])
    await mount({ usual: true })
    expect(el.querySelector('[aria-label="Ideas"]')).toBeTruthy()
    expect(q('format-keep')).toBeNull()
    el.querySelector('[aria-label="Ideas"] button').click()
    await flush()
    expect(sent('pedir')[0].instruccion).toBe('Más compacta')
    expect(q('format-said').textContent.trim()).toBe(
      'Hice más grande el total.',
    )
    expect(el.querySelector('[aria-label="Ideas"]')).toBeNull()

    q('format-keep').click()
    await nextTick()
    // a format of Muelle's is never written over: it asks for a name
    expect(q('format-save').textContent).not.toContain('Cambiar este')
    expect(q('format-save').querySelector('input').value).toBe(
      'Cotización de Sol',
    )
    q('format-save').dispatchEvent(new Event('submit'))
    await flush()
    expect(sent('guardar_como')[0]).toMatchObject({
      nuevo_nombre: 'Cotización de Sol',
      siempre: 1,
    })
    expect(saved).toHaveBeenCalledWith({
      name: 'Cotización de Sol',
      label: 'Cotización de Sol',
    })
  })

  it('the shop’s own is changed in place unless it says otherwise', async () => {
    server([page({ propio: true, base: 'La mía' })])
    await mount()
    await write('Más compacta')
    q('format-keep').click()
    await nextTick()
    expect(q('format-save').textContent).toContain('Cambiar este')
    q('format-save').dispatchEvent(new Event('submit'))
    await flush()
    expect(sent('guardar')[0].name).toBe('La mía')
    expect(sent('guardar_como')).toEqual([])
  })

  it('what did not work stays written, to say it another way', async () => {
    server([{ estado: 'error', mensaje: 'No logré ese cambio.' }])
    await mount()
    await write('Hazla redonda')
    expect(q('format-said').textContent.trim()).toBe('No logré ese cambio.')
    expect(q('format-words').value).toBe('Hazla redonda')
    expect(q('format-undo')).toBeNull()
  })
})

describe('the page itself', () => {
  let app, el
  afterEach(() => {
    app?.unmount()
    el?.remove()
  })
  const open = async (pide) => {
    const answer = api.call.getMockImplementation()
    api.call = vi.fn(async (method, args) =>
      method.endsWith('.vista_previa')
        ? { html: `<p>${args.formato}</p>`, formato: args.formato, pide }
        : answer(method, args),
    )
    el = document.createElement('div')
    document.body.append(el)
    app = createApp(
      defineComponent({
        setup: () => () =>
          h(PrintPreview, {
            open: true,
            doctype: 'Quotation',
            name: 'COT-1',
            formats: [
              { name: 'Moderna', label: 'Moderna', default: true },
              { name: 'Con fotos', label: 'Con fotos' },
            ],
          }),
      }),
    )
    app.mount(el)
    await vi.advanceTimersByTimeAsync(50)
    await vi.waitFor(() =>
      expect(document.querySelector('iframe')).toBeTruthy(),
    )
  }
  const shown = () => document.querySelector('iframe').getAttribute('srcdoc')
  const ask = () => document.querySelector('[data-testid="format-ask"]')

  it('only who may change it is offered to', async () => {
    server()
    await open(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(ask()).toBeNull()
    expect(document.body.textContent).toContain('Descargar PDF')
  })

  it('shows the change on the page, and forgets it when another format is picked', async () => {
    server([{ estado: 'cambiando' }], [page2()])
    await open(true)
    await vi.waitFor(() => expect(ask()).toBeTruthy())
    ask().querySelector('[aria-label="Ideas"] button').click()
    await flush()
    const other = [...document.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === 'Con fotos',
    )
    other.click()
    await flush()
    const looked = sent('como_va').length
    await vi.advanceTimersByTimeAsync(4000)
    expect(sent('como_va')).toHaveLength(looked)
    expect(shown()).toContain('<p>Con fotos</p>')

    ask().querySelector('[aria-label="Ideas"] button').click()
    await flush()
    await vi.advanceTimersByTimeAsync(50)
    expect(sent('pedir').at(-1).formato).toBe('Con fotos')
    expect(shown()).toContain('<p>cambiada</p>')
    // while a change is on screen there is nothing to download yet
    expect(document.body.textContent).not.toContain('Descargar PDF')
    expect(document.body.textContent).toContain('Guardar formato')
  })
})
const page2 = () => page({ pagina: { html: '<p>cambiada</p>' } })

describe('the formats a person picks from', () => {
  const list = (...names) =>
    names.map((name) => ({
      name,
      label: name,
      owner_default: name === names[0],
    }))

  it('the one the owner chose is never left out', () => {
    const out = curateFormats(
      list('Cotización de Sol', 'Cotización moderna', 'Quotation Classic'),
      PRINT.Quotation,
    )
    expect(out.map((f) => [f.label, f.default])).toEqual([
      ['Cotización de Sol', true],
      ['Moderna', false],
    ])
  })

  it('Muelle’s own go first and none is in English', () => {
    for (const [doctype, curate] of Object.entries(PRINT)) {
      if (doctype === 'POS Invoice') continue
      expect(curate.only).toContain(curate.first)
      for (const name of curate.only)
        expect(curate.labels[name] || name).not.toMatch(
          /Standard|Quotation|Order/,
        )
    }
  })
})
