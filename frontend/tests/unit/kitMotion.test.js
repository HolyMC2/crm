// How the kit's sheets and panels move (components/ui: glide.js, BottomSheet,
// ExpandTransition). No layout runs here, so a spec says where things are and
// reads what is drawn: which elements move, between which places, and that no
// frame asks for a height. The motion itself is proved by `lane film`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  AppBar,
  BottomSheet,
  configureUi,
  ExpandTransition,
  ToolDock,
} from '@/components/ui'
import { primaryDock } from '@/components/ui/primaryDock'
import { searchDock } from '@/components/ui/toolDock'
import { _resetSheetHistory } from '@/components/ui/sheetHistory'

const phone = ref(true)
configureUi({ isMobile: phone })

const SIZES =
  /^(?:min|max)?-?(?:height|width)|^(?:top|bottom|left|right|inset|margin|padding)/i
let app
let root
let played // what was asked to move: { el, frames, ms }
let places // selector → { top, height } now
let resized // the sheet's ResizeObserver callback

const played$ = (selector) =>
  played.filter(({ el }) => el.matches(selector)).at(-1)
const down = (frame) => Number(/0px (-?[\d.]+)px/.exec(frame?.translate)?.[1])

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'performance',
      'Date',
    ],
  })
  phone.value = true
  played = []
  places = {}
  resized = null
  Element.prototype.animate = function (frames, { duration }) {
    played.push({ el: this, frames, ms: duration })
    return {
      startTime: performance.now(),
      ready: Promise.resolve(),
      cancel: vi.fn(),
    }
  }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function () {
      const [, at] =
        Object.entries(places).find(([selector]) => this.matches(selector)) ||
        []
      const { top = 0, height = 0 } =
        (typeof at === 'function' ? at() : at) || {}
      return { top, height, bottom: top + height, width: height && 300 }
    },
  )
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
    function () {
      return this.getBoundingClientRect().height
    },
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback) {
        this.callback = callback
      }
      observe(el) {
        if (el.hasAttribute('data-ui-sheet')) resized = this.callback
      }
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  app?.unmount()
  app = null
  document.body.innerHTML = ''
  delete Element.prototype.animate
  _resetSheetHistory()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function flush() {
  for (let i = 0; i < 12; i++) await nextTick()
}
async function pass(ms) {
  await flush()
  vi.advanceTimersByTime(ms)
  await flush()
}
async function mount(render) {
  root = document.createElement('div')
  document.body.append(root)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { render: () => null } }],
  })
  app = createApp({ render })
  app.use(router)
  app.mount(root)
  await flush()
}
const inPlace = (selector) => {
  const el = document.querySelector(selector)
  return [el.style.translate, el.style.clipPath, el.style.opacity].join('')
}

describe('a panel that opens in place', () => {
  const s = reactive({ open: false })
  // The panel is 100 px at 50; «after» is under it, and 200 px once it is out.
  const flows = () => {
    const panel = document.querySelector('#panel')
    return panel && !panel.hasAttribute('hidden') ? 100 : 0
  }
  const list = () => [
    h('p', { id: 'before' }, 'Antes'),
    h(ExpandTransition, () =>
      s.open ? h('div', { id: 'panel' }, 'Detalle') : null,
    ),
    h('p', { id: 'after' }, 'Después'),
  ]
  beforeEach(async () => {
    s.open = false
    places = {
      '#before': { top: 0, height: 50 },
      '#panel': { top: 50, height: 100 },
      '#after': () => ({ top: 50 + flows(), height: 40 }),
    }
    await mount(list)
  })

  it('uncovers itself while what is under it slides from its place, and no frame asks for a height', async () => {
    s.open = true
    await flush()
    const after = played$('#after')
    expect(down(after.frames[0])).toBe(-100)
    expect(after.frames.at(-1).translate).toMatch(/^0px -?0(?:\.\d)?/)
    const panel = played$('#panel')
    expect(panel.frames[0].clipPath).toContain(' 100px ')
    expect(Number(panel.frames[0].opacity)).toBe(0)
    expect(played$('#before')).toBeUndefined()
    for (const { frames } of played)
      for (const name of Object.keys(frames[0])) expect(name).not.toMatch(SIZES)
    await pass(600)
    expect(inPlace('#panel')).toBe('')
    expect(inPlace('#after')).toBe('')
  })

  it('stays in the page until it is covered, then the rest is in its own place', async () => {
    s.open = true
    await pass(600)
    s.open = false
    await flush()
    const after = played$('#after')
    expect(Math.abs(down(after.frames[0]))).toBe(0)
    expect(down(after.frames.at(-1))).toBeCloseTo(-100, 0)
    expect(document.querySelector('#panel')).not.toBeNull()
    await pass(600)
    expect(document.querySelector('#panel')).toBeNull()
    expect(inPlace('#after')).toBe('')
  })

  it('shut half way, it goes back from where it is', async () => {
    s.open = true
    await pass(100)
    s.open = false
    await flush()
    const from = down(played$('#after').frames[0])
    expect(from).toBeLessThan(-10)
    expect(from).toBeGreaterThan(-90)
  })

  it('opened again on its way out, it opens from where it is', async () => {
    s.open = true
    await pass(600)
    s.open = false
    await pass(100)
    s.open = true
    await flush()
    expect(document.querySelectorAll('#panel')).toHaveLength(1)
    const from = down(played$('#after').frames[0])
    expect(from).toBeLessThan(-10)
    expect(from).toBeGreaterThan(-95)
  })

  it('with less motion asked for, it is there and gone at once', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    s.open = true
    await flush()
    s.open = false
    await flush()
    expect(document.querySelector('#panel')).toBeNull()
    expect(played).toEqual([])
  })

  it('over the command bar it comes up from behind it, and moves nothing else', async () => {
    app.unmount()
    primaryDock.value = true
    document.body.innerHTML =
      '<main id="lista"></main><div id="shell-page-panel"></div><div id="shell-page-tools"></div>'
    places = {
      '#lista': { top: 0, height: 700 },
      '[data-tool-dock-panel]': { top: 500, height: 200 },
    }
    played = []
    const open = ref(false)
    await mount(() =>
      h(ToolDock, { open: open.value }, { panel: () => 'Filtros' }),
    )
    open.value = true
    await flush()
    const panel = played$('[data-tool-dock-panel]')
    expect(down(panel.frames[0])).toBe(200)
    expect(panel.frames[0].clipPath).toContain(' 200px ')
    // Solid from the start: nothing of the page shows through it.
    expect(panel.frames[0].opacity).toBeUndefined()
    expect(played.every(({ el }) => el === panel.el)).toBe(true)
    primaryDock.value = false
  })
})

describe('the filters of a docked search', () => {
  it('hang over the list: the figures under the title stay, so nothing hops', async () => {
    searchDock.value = true
    document.body.innerHTML =
      '<div id="shell-page-panel"></div><div id="shell-page-tools"></div>'
    const open = ref(false)
    await mount(() =>
      h(
        AppBar,
        { title: 'Por comprar', searchable: true, searchOpen: open.value },
        { summary: () => '3 por recibir', 'search-panel': () => 'Accesos' },
      ),
    )
    open.value = true
    await flush()
    expect(
      document.querySelector('#shell-page-panel [data-appbar-search-panel]'),
    ).not.toBeNull()
    expect(
      document.querySelector('[data-appbar-summary]').textContent,
    ).toContain('3 por recibir')
    searchDock.value = false
  })
})

describe('a sheet moves as one thing', () => {
  const s = reactive({ open: false, keeps: false })
  const said = []
  const SHEET = '[data-ui-sheet]'
  let tall
  const sheet = () => document.querySelector(SHEET)
  // Where the sheet is drawn now, in px under its place.
  const at = () =>
    Number(/0px (-?[\d.]+)px/.exec(sheet().style.translate)?.[1] || 0)
  const touch = (type, y, target = sheet().querySelector('.touch-none')) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        isPrimary: true,
        button: 0,
        clientX: 100,
        clientY: y,
      }),
    )
  async function open() {
    s.open = true
    await pass(800)
    played = []
  }
  // Down 160 px at a brisk pace, and let go: a flick.
  async function throwIt() {
    touch('pointerdown', 400)
    for (let i = 1; i <= 8; i++) {
      vi.advanceTimersByTime(10)
      touch('pointermove', 400 + i * 20)
    }
    touch('pointerup', 560)
    await flush()
  }
  beforeEach(async () => {
    Object.assign(s, { open: false, keeps: false })
    said.length = 0
    tall = 300
    places = { [SHEET]: () => ({ top: 700 - tall, height: tall }) }
    await mount(() =>
      h(
        BottomSheet,
        {
          open: s.open,
          title: 'Pasos',
          'onUpdate:open': (value) => {
            said.push(value)
            if (!s.keeps) s.open = value
          },
        },
        { default: () => 'Contenido', actions: () => h('button', 'Guardar') },
      ),
    )
  })

  it('rises from the foot of the screen', async () => {
    s.open = true
    await flush()
    const { frames } = played$(SHEET)
    expect(down(frames[0])).toBe(300)
    expect(Math.abs(down(frames.at(-1)))).toBeLessThan(1)
  })

  it('grows from the size it had when its content arrives, its foot in place', async () => {
    await open()
    tall = 480
    resized()
    const { frames } = played$(SHEET)
    expect(down(frames[0])).toBe(180)
    expect(Math.abs(down(frames.at(-1)))).toBeLessThan(1)
    const foot = played$('[data-ui-sheet-actions]').frames
    for (const [i, frame] of frames.entries())
      expect(down(frame) + down(foot[i])).toBeCloseTo(0, 1)
    await pass(800)
    expect(inPlace(SHEET)).toBe('')
    expect(inPlace('[data-ui-sheet-actions]')).toBe('')
  })

  it('content there before the first frame is its size, not a change', async () => {
    s.open = true
    await flush()
    tall = 480
    resized()
    const { frames } = played$(SHEET)
    expect(down(frames[0])).toBe(480)
    expect(played$('[data-ui-sheet-actions]')).toBeUndefined()
  })

  it('content that arrives while it rises changes where it goes, not where it is', async () => {
    s.open = true
    await pass(80)
    const before = played$(SHEET).frames
    tall = 480
    resized()
    const { frames } = played$(SHEET)
    // 80 ms is the frame 4.8 of the way in; it is 180 px taller now.
    expect(down(frames[0])).toBeGreaterThan(down(before[6]) + 180)
    expect(down(frames[0])).toBeLessThan(down(before[3]) + 180)
  })

  it('on a wide screen it grows to both sides of its middle', async () => {
    phone.value = false
    await open()
    tall = 480
    resized()
    const { frames } = played$(SHEET)
    expect(down(frames[0])).toBe(90)
    expect(frames[0].clipPath).toContain(' 180px ')
  })

  it('on a wide screen it is cut to its own corners until what waits past them is gone', async () => {
    const css = document.createElement('style')
    css.textContent = '[data-ui-sheet] { border-radius: 28px }'
    document.head.append(css)
    phone.value = false
    await open()
    tall = 480
    resized()
    // Under the motion too, for a last frame that comes after it: the strip past
    // its foot is there until the attribute goes.
    expect(sheet().hasAttribute('data-growing')).toBe(true)
    expect(sheet().style.clipPath).toContain('round 28px')
    await pass(400)
    expect(sheet().hasAttribute('data-growing')).toBe(false)
    expect(inPlace(SHEET)).toBe('')
    css.remove()
  })

  it('follows the keyboard at once', async () => {
    await open()
    vi.stubGlobal('innerHeight', window.innerHeight - 250)
    tall = 200
    resized()
    expect(played).toEqual([])
  })

  it('thrown down and touched on its way, it stops under the finger', async () => {
    await open()
    await throwIt()
    await pass(60)
    // anywhere on it, not only its handle
    touch('pointerdown', 500, sheet().querySelector('[data-ui-sheet-body]'))
    const caught = at()
    expect(caught).toBeGreaterThan(160)
    expect(caught).toBeLessThan(300)
    await pass(1000)
    expect(at()).toBe(caught)
    expect(said).toEqual([])
  })

  it('caught and pulled back up, it stays open', async () => {
    await open()
    await throwIt()
    await pass(60)
    touch('pointerdown', 500)
    for (let i = 1; i <= 8; i++) {
      vi.advanceTimersByTime(10)
      touch('pointermove', 500 - i * 20)
    }
    touch('pointerup', 340)
    await pass(1000)
    expect(said).toEqual([])
    expect(at()).toBe(0)
  })

  it('caught and let go, it goes on down and closes', async () => {
    await open()
    await throwIt()
    await pass(60)
    touch('pointerdown', 500)
    touch('pointerup', 500)
    await pass(1000)
    expect(said).toEqual([false])
    expect(sheet()).toBeNull()
  })

  it('the touch that catches it presses nothing', async () => {
    await open()
    await throwIt()
    await pass(60)
    const button = sheet().querySelector('[data-ui-sheet-actions] button')
    const pressed = vi.fn()
    button.addEventListener('click', pressed)
    touch('pointerdown', 500, button)
    touch('pointerup', 500, button)
    button.click()
    expect(pressed).not.toHaveBeenCalled()
  })

  it('a page that keeps it open gets it back in its place', async () => {
    s.keeps = true
    await open()
    await throwIt()
    await pass(1000)
    expect(said).toEqual([false])
    await pass(1000)
    expect(at()).toBe(0)
    expect(sheet().hasAttribute('data-gone')).toBe(false)
  })

  it('a page that closes it a moment later, from its address, never sees it come back', async () => {
    s.keeps = true
    await open()
    await throwIt()
    await pass(500)
    expect(said).toEqual([false])
    await pass(120)
    played = []
    s.open = false
    await pass(1000)
    expect(played$(SHEET)).toBeUndefined()
    expect(sheet()).toBeNull()
  })

  it('with less motion asked for, a flick closes it at once', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    await open()
    await throwIt()
    expect(said).toEqual([false])
    expect(played).toEqual([])
  })
})
