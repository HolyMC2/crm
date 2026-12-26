import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'
import { createMemoryHistory, createRouter, createWebHistory } from 'vue-router'
import { statusLabel, statusTone } from '@/utils/display'
import {
  AppBar,
  BottomSheet,
  ChipGroup,
  configureUi,
  EmptyState,
  Fab,
  FilterChips,
  KpiTile,
  ListRow,
  PageHeader,
  SearchPanel,
  Segmented,
  StatusChip,
  t,
} from '@/components/ui'
import ToolDock from '@/components/ui/ToolDock.vue'
import { primaryDock } from '@/components/ui/primaryDock'
import {
  pageToolsDocked,
  searchDock,
  searchDockActive,
} from '@/components/ui/toolDock'
import fs, { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path, { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseColor } from '@/utils'
import {
  funnelColorClasses,
  NEUTRAL_FUNNEL_COLORS,
  statusColorName,
} from '@/utils/statusColors'
import { pipelineStageOptions } from '@/utils/dealsListSummary'
import FunnelView from '@/components/doco/FunnelView.vue'
import {
  hideHints,
  HINT_LETTERS,
  hintLabels,
  hintsShown,
  hintTargets,
  letterHintsOn,
  onHintKey,
  onHintTrigger,
  shortcutOf,
  showHints,
  useLetterHints,
} from '@/composables/letterHints'
import {
  registerPageKeys,
  shellCheatSheet,
  useShellKeyboard,
} from '@/composables/shellKeyboard'
import { userScopedKey } from '@/utils/storageKeys'
import { menuPlace } from '@/components/documentos/menuPlace'
import { scrollParent, scrollWithin } from '@/utils/scrollWithin'
import BottomSheet2 from '@/components/ui/BottomSheet.vue'
import { _openSheets, _resetSheetHistory } from '@/components/ui/sheetHistory'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'call',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getConfig',
    'setConfig',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      muelleUiKit: async () => {
        const { h } = await import('vue')
        return {
          Button: {
            props: ['label', 'variant', 'size'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  { type: 'button', onClick: () => emit('click') },
                  props.label,
                ),
          },
        }
      },
      linkControlOnce: () => ({
        createResource: (options) => {
          const resource = {
            data: null,
            loading: false,
            params: options.params,
            update({ params }) {
              resource.params = params
            },
            reload() {
              reloads.push(JSON.stringify(resource.params))
              resource.loading = true
            },
          }
          return resource
        },
      }),
    },
    () => base,
  )
})

// SPEC §4: no API called twice for one render. The Link control's doctype and
// filters watchers both fire at mount with the same query.
const reloads = []

vi.mock('@/components/frappe-ui/Autocomplete.vue', () => ({
  default: { render: () => h('div') },
}))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true) }
})

// @muelle/ui (muelle/workspace/packages/ui) as the apps vendor it: the same
// behaviour as the crm's own components/ui, wired through configureUi instead
// of the crm's modules. Assertions are on roles, ARIA and events, not classes.
describe('muelleUiKit', () => {
  beforeAll(() => useStubs('muelleUiKit'))

  const state = { phone: ref(true), boot: ref(null) }

  configureUi({
    statusLabel,
    statusTone,
    isMobile: state.phone,
    bell: { render: () => h('button', { 'data-bell': '' }, 'Avisos') },
    showBell: () => Boolean(state.boot.value?.avisos),
  })

  let app, root, router

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  // Mount `component` with reactive props; v-model updates write back. Returns
  // the props and the emitted events.
  async function mount(component, props = {}, slots = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const bound = reactive({ ...props })
    const events = []
    const listeners = {}
    for (const key of [
      'modelValue',
      'open',
      'scope',
      'search',
      'searchOpen',
      'query',
      'fullscreen',
    ])
      listeners[`onUpdate:${key}`] = (value) => {
        bound[key] = value
        events.push([`update:${key}`, value])
      }
    for (const name of [
      'back',
      'action',
      'apply-filters',
      'clear-filters',
      'start-select',
      'select-all',
      'clear-selection',
    ])
      listeners[
        `on${name.replace(/(^|-)(\w)/g, (m, d, c) => c.toUpperCase())}`
      ] = (value) => events.push([name, value])
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { render: () => null } },
        { path: '/:any(.*)', component: { render: () => null } },
      ],
    })
    router.push('/')
    await router.isReady()
    app = createApp({
      render: () => h(component, { ...bound, ...listeners }, slots),
    })
    app.use(router)
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    await flush()
    return { bound, events }
  }

  const all = (selector) => [...document.querySelectorAll(selector)]

  // The on-screen keyboard as the visual viewport sees it: it shrinks when the
  // keyboard shows and grows back when it goes (Android's back button keeps the
  // field focused, so the viewport is the only sign).
  function keyboard() {
    const viewport = Object.assign(new EventTarget(), { height: 900 })
    window.visualViewport = viewport
    const resize = (height) => {
      viewport.height = height
      viewport.dispatchEvent(new Event('resize'))
    }
    return { show: () => resize(540), hide: () => resize(900) }
  }

  const byText = (selector, text) =>
    all(selector).find((el) => el.textContent.trim().includes(text))

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    state.phone.value = true
    state.boot.value = null
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
  })

  describe('AppBar', () => {
    it('shows the title with its count and context, and the bell', async () => {
      state.boot.value = { avisos: true }
      await mount(AppBar, { title: 'Vencido', count: 9, context: 'Cobranza' })
      const title = root.querySelector('[data-appbar-title]')
      expect(title.textContent).toContain('Vencido')
      expect(title.textContent).toContain('(9)')
      expect(root.textContent).toContain('Cobranza')
      expect(root.querySelector('[data-bell]')).not.toBeNull()
    })
    it('leaves the bell out when Avisos is off or the bar opts out', async () => {
      await mount(AppBar, { title: 'Compras' })
      expect(root.querySelector('[data-bell]')).toBeNull()
      app.unmount()
      state.boot.value = { avisos: true }
      await mount(AppBar, { title: 'Compras', bell: false })
      expect(root.querySelector('[data-bell]')).toBeNull()
    })
    it('goes up to the parent list', async () => {
      await mount(AppBar, { title: 'CellCity', back: '/compras' })
      const back = root.querySelector('[data-appbar-back]')
      expect(back.tagName).toBe('A')
      expect(back.getAttribute('href')).toBe('/compras')
      expect(back.getAttribute('aria-label')).toBe('Back')
    })
    // F16-2: a drill-down record (stack false) keeps arrow and title on one row
    // while the title has room, and takes the title's own row before it would
    // collapse to «Ga…» beside four icons.
    it.each([
      [true, 144, false],
      [false, 144, false],
      [false, 48, true],
    ])(
      'at 305px (stack %s, icons %ipx) the title stays beside the arrow: %s',
      async (stack, icons, beside) => {
        const width = vi
          .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
          .mockReturnValue(305)
        const offset = vi
          .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
          .mockReturnValue(icons)
        await mount(AppBar, {
          title: 'Samsung Galaxy A54 de prueba',
          back: '/productos',
          stack,
        })
        await flush()
        const title = root.querySelector('[data-appbar-title]')
        const row = root.querySelector('[data-appbar-back]').parentElement
        const sameRow = row.contains(title)
        expect(Boolean(sameRow)).toBe(beside)
        width.mockRestore()
        offset.mockRestore()
      },
    )
    // Beside a back arrow the title, its count and its chevron share the
    // row only on one line; otherwise they take their own row.
    it.each([
      ['Costo cambió', 107, false],
      ['Pendiente', undefined, true],
    ])(
      'at 412px beside three icons, «%s» (%s) stays beside the arrow: %s',
      async (title, count, beside) => {
        const width = vi
          .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
          .mockReturnValue(412)
        const offset = vi
          .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
          .mockReturnValue(144)
        try {
          await mount(AppBar, {
            title,
            count,
            back: '/productos',
            picker: true,
          })
          await flush()
          const heading = root.querySelector('[data-appbar-title]')
          const row = root.querySelector('[data-appbar-back]').parentElement
          expect(row.contains(heading)).toBe(beside)
        } finally {
          width.mockRestore()
          offset.mockRestore()
        }
      },
    )
    it('measures the title as it renders, not by its letters', async () => {
      const width = vi
        .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
        .mockReturnValue(305)
      const offset = vi
        .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
        .mockReturnValue(0)
      const rects = Range.prototype.getClientRects
      // «Avisos del asistente» is 163 px at the bar's 22 px; twenty letters
      // would guess 230 px, past the 217 px beside the arrow.
      Range.prototype.getClientRects = () => [{ width: 163 }]
      try {
        await mount(AppBar, { title: 'Avisos del asistente', back: true })
        await flush()
        const heading = root.querySelector('[data-appbar-title]')
        const row = root.querySelector('[data-appbar-back]').parentElement
        expect(row.contains(heading)).toBe(true)
      } finally {
        Range.prototype.getClientRects = rects
        width.mockRestore()
        offset.mockRestore()
      }
    })
    // A record whose name is its hero passes no title.
    it('a bar with no title, context or count never gives the title a row', async () => {
      const width = vi
        .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
        .mockReturnValue(305)
      const offset = vi
        .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
        .mockReturnValue(144)
      try {
        await mount(AppBar, { title: '', back: '/contactos' })
        await flush()
        const row = root.querySelector('[data-appbar-back]').parentElement
        expect(row.contains(root.querySelector('[data-appbar-title]'))).toBe(
          true,
        )
        expect(root.querySelector('[data-appbar]').children).toHaveLength(1)
      } finally {
        width.mockRestore()
        offset.mockRestore()
      }
    })
    it('back: true walks history, or goes home without one', async () => {
      const { events } = await mount(AppBar, { title: 'Pendiente', back: true })
      root.querySelector('[data-appbar-back]').click()
      await flush()
      expect(events.map((e) => e[0])).toContain('back')
      expect(router.currentRoute.value.path).toBe('/')
    })
    it('back: true with no router entry goes back to the page it came from', async () => {
      Object.defineProperty(document, 'referrer', {
        value: `${location.origin}/desk`,
        configurable: true,
      })
      Object.defineProperty(window.history, 'length', {
        value: 3,
        configurable: true,
      })
      const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
      await mount(AppBar, { title: 'Impresión', back: true })
      const push = vi.spyOn(router, 'push')
      root.querySelector('[data-appbar-back]').click()
      await flush()
      expect(back).toHaveBeenCalledOnce()
      expect(push).not.toHaveBeenCalled()
      back.mockRestore()
      delete document.referrer
      delete window.history.length
    })
    it('a title with scopes opens the list sheet and switches list', async () => {
      const { events, bound } = await mount(AppBar, {
        title: 'Vencido',
        scope: 'vencido',
        scopes: [
          { value: 'vencido', label: 'Vencido', count: 9 },
          { value: 'semana', label: 'Esta semana', count: 4 },
        ],
      })
      const picker = root.querySelector('[aria-haspopup="dialog"]')
      expect(picker.getAttribute('aria-expanded')).toBe('false')
      picker.click()
      await flush()
      const dialog = document.querySelector('[role="dialog"]')
      expect(dialog).not.toBeNull()
      expect(dialog.textContent).toContain('Choose a list')
      expect(
        byText('[role="dialog"] button', 'Vencido').getAttribute(
          'aria-current',
        ),
      ).toBe('true')
      byText('[role="dialog"] button', 'Esta semana').click()
      await flush()
      expect(events).toContainEqual(['update:scope', 'semana'])
      expect(bound.scope).toBe('semana')
    })
    it('search opens in the bar, types and closes clearing it', async () => {
      const { events, bound } = await mount(AppBar, {
        title: 'Compras',
        searchable: true,
        searchLabel: 'Buscar compras',
      })
      root.querySelector('[data-appbar-search-open]').click()
      await flush()
      const input = root.querySelector('[data-appbar-search]')
      expect(input.getAttribute('aria-label')).toBe('Buscar compras')
      input.value = 'cell'
      input.dispatchEvent(new Event('input'))
      await flush()
      expect(bound.search).toBe('cell')
      root.querySelector('[aria-label="Close search"]').click()
      await flush()
      expect(events).toContainEqual(['update:searchOpen', false])
      expect(bound.search).toBe('')
    })
    it('selection mode counts and offers clear and select-all', async () => {
      const { events } = await mount(AppBar, {
        title: 'Compras',
        selecting: true,
        selectedCount: 3,
      })
      expect(root.textContent).toContain('3 selected')
      root.querySelector('[aria-label="Select the visible page"]').click()
      root.querySelector('[aria-label="Clear selection"]').click()
      expect(events.map((e) => e[0])).toEqual(['select-all', 'clear-selection'])
    })
    it("a record's island follows the name from 768 px; other bars keep their actions at the edge", async () => {
      const actions = {
        actions: () => h('button', { 'data-reach': '' }, 'Llamar'),
      }
      await mount(
        AppBar,
        { title: 'Publico en General', back: true, island: true, bell: false },
        actions,
      )
      const title = root.querySelector('[data-appbar-title]').closest('.flex-1')
      const row = root.querySelector('[data-appbar-island]')
      // Sized to the name from md up, and the spare width after the icons.
      expect(title.classList).toContain('md:flex-initial')
      expect(row.classList).toContain('md:mr-auto')
      expect(row.querySelector('[data-reach]')).not.toBeNull()
      // The phone classes are the same as any bar's: the island stays at the edge there.
      expect(title.classList).toContain('flex-1')
      app.unmount()
      root.remove()
      await mount(
        AppBar,
        { title: 'Compras', back: true, bell: false },
        actions,
      )
      expect(root.querySelector('[data-appbar-island]')).toBeNull()
      expect(
        root.querySelector('[data-appbar-title]').closest('.flex-1').classList,
      ).not.toContain('md:flex-initial')
      expect(root.querySelector('.md\\:mr-auto')).toBeNull()
    })
  })

  describe('the search panel: typing, the keyboard, the list scrolling', () => {
    let now = 10_000
    beforeEach(() => {
      vi.spyOn(document, 'hasFocus').mockReturnValue(true)
      vi.spyOn(Date, 'now').mockImplementation(() => now)
    })
    afterEach(() => {
      vi.restoreAllMocks()
      delete window.visualViewport
    })
    // A tap: the pointer lands before the click, as on a phone.
    const tap = (el) => {
      el.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      el.click()
    }
    const type = (input, value) => {
      input.value = value
      input.dispatchEvent(new Event('input'))
    }
    // A list beside the bar; scroll events never bubble, the document's capture listener sees them.
    const list = () => {
      const el = document.createElement('div')
      document.body.appendChild(el)
      let top = 0
      Object.defineProperty(el, 'scrollTop', {
        get: () => top,
        configurable: true,
      })
      return {
        el,
        to(y) {
          top = y
          el.dispatchEvent(new Event('scroll'))
        },
      }
    }
    const panel = () => root.querySelector('[data-appbar-search-panel]')
    const toggle = () => root.querySelector('[data-appbar-panel-toggle]')
    const activeChip = () => root.querySelector('[data-active-chip]')
    const slots = {
      'search-panel': () =>
        h('div', [h('button', { type: 'button', 'data-chip': '' }, 'Pagadas')]),
      active: () => h('span', { 'data-active-chip': '' }, 'Pagadas'),
    }

    it('ends an empty search when the keyboard goes away', async () => {
      const kb = keyboard()
      const { events } = await mount(
        AppBar,
        { title: 'Compras', searchable: true, searchOpen: true },
        slots,
      )
      expect(panel()).not.toBeNull()
      expect(toggle()).toBeNull()
      expect(document.activeElement).toBe(
        root.querySelector('[data-appbar-search]'),
      )
      kb.show()
      kb.hide()
      await flush()
      expect(events).toContainEqual(['update:searchOpen', false])
    })

    it('typing folds the panel so the results show live; the filters button unfolds it; an empty field shows it again', async () => {
      keyboard()
      const { bound } = await mount(
        AppBar,
        { title: 'Compras', searchable: true, searchOpen: true },
        slots,
      )
      const input = root.querySelector('[data-appbar-search]')
      type(input, 'c')
      await flush()
      expect(bound.search).toBe('c')
      expect(panel()).toBeNull()
      // What narrows the list stays in sight while the panel is folded.
      expect(activeChip()).not.toBeNull()
      expect(toggle().getAttribute('aria-pressed')).toBe('false')
      tap(toggle())
      await flush()
      expect(panel()).not.toBeNull()
      expect(toggle().getAttribute('aria-pressed')).toBe('true')
      expect(document.activeElement).not.toBe(input)
      tap(toggle())
      await flush()
      expect(panel()).toBeNull()
      expect(document.activeElement).toBe(input)
      tap(root.querySelector('[aria-label="Clear search"]'))
      await flush()
      expect(bound.search).toBe('')
      expect(panel()).not.toBeNull()
      expect(toggle()).toBeNull()
    })

    it('opens folded over a query; the keyboard going away folds an unfolded one and keeps the query', async () => {
      const kb = keyboard()
      const { events } = await mount(
        AppBar,
        {
          title: 'Compras',
          searchable: true,
          searchOpen: true,
          search: 'cell',
        },
        slots,
      )
      expect(panel()).toBeNull()
      expect(activeChip()).not.toBeNull()
      tap(toggle())
      await flush()
      expect(panel()).not.toBeNull()
      const input = root.querySelector('[data-appbar-search]')
      input.focus()
      kb.show()
      kb.hide()
      await flush()
      expect(panel()).toBeNull()
      expect(input.value).toBe('cell')
      expect(events).not.toContainEqual(['update:searchOpen', false])
      expect(events).not.toContainEqual(['update:search', ''])
    })

    it('keeps the panel through a tap on a chip and folds it when the focus leaves the bar', async () => {
      keyboard()
      await mount(
        AppBar,
        {
          title: 'Compras',
          searchable: true,
          searchOpen: true,
          search: 'cell',
        },
        slots,
      )
      tap(toggle())
      await flush()
      const input = root.querySelector('[data-appbar-search]')
      input.focus()
      root
        .querySelector('[data-chip]')
        .dispatchEvent(new Event('pointerdown', { bubbles: true }))
      input.blur()
      await flush()
      expect(panel()).not.toBeNull()
      // Later, the field loses its focus to the list (iOS «Done», a tap outside).
      input.focus()
      now += 5_000
      input.blur()
      await flush()
      expect(panel()).toBeNull()
    })

    it('a bar without a panel keeps its search through the keyboard going', async () => {
      const kb = keyboard()
      const { events } = await mount(AppBar, {
        title: 'Compras',
        searchable: true,
        searchOpen: true,
      })
      kb.show()
      kb.hide()
      await flush()
      expect(events).not.toContainEqual(['update:searchOpen', false])
    })

    it('SearchPanel: typing folds it, the filters button unfolds it, the keyboard going folds it behind the button', async () => {
      const kb = keyboard()
      const { bound } = await mount(
        SearchPanel,
        { placeholder: 'Buscar contactos', open: false, query: '' },
        {
          default: () => h('button', { type: 'button' }, 'Clientes'),
          active: () => h('span', { 'data-active-chip': '' }, 'Clientes'),
        },
      )
      const input = root.querySelector('[data-list-search]')
      const sp = () => root.querySelector('[data-testid="search-panel"]')
      const spToggle = () =>
        root.querySelector('[data-testid="search-panel-toggle"]')
      input.focus()
      await flush()
      expect(bound.open).toBe(true)
      expect(sp()).not.toBeNull()
      expect(spToggle()).toBeNull()
      expect(
        root.querySelector('[data-testid="search-panel-done"]'),
      ).not.toBeNull()
      type(input, 'ana')
      await flush()
      expect(bound.query).toBe('ana')
      expect(sp()).toBeNull()
      expect(activeChip()).not.toBeNull()
      expect(spToggle().getAttribute('aria-pressed')).toBe('false')
      expect(root.querySelector('[data-testid="search-panel-done"]')).toBeNull()
      tap(spToggle())
      await flush()
      expect(sp()).not.toBeNull()
      input.focus()
      kb.show()
      kb.hide()
      await flush()
      expect(bound.open).toBe(true)
      expect(sp()).toBeNull()
      expect(spToggle().getAttribute('aria-pressed')).toBe('false')
      expect(bound.query).toBe('ana')
      expect(input.value).toBe('ana')
      // Nothing typed: the keyboard going closes it.
      type(input, '')
      await flush()
      expect(sp()).not.toBeNull()
      input.focus()
      kb.show()
      kb.hide()
      await flush()
      expect(bound.open).toBe(false)
    })

    it('scrolling the list folds the panel: an empty search ends, a query stays behind the filters button', async () => {
      keyboard()
      const { events } = await mount(
        AppBar,
        { title: 'Compras', searchable: true, searchOpen: true },
        slots,
      )
      const results = list()
      // The panel's own first moments never count, nor a nudge, nor the panel's own scroll.
      results.to(10)
      results.to(200)
      await flush()
      expect(panel()).not.toBeNull()
      now += 1_000
      results.to(200)
      results.to(210)
      await flush()
      expect(panel()).not.toBeNull()
      panel().dispatchEvent(new Event('scroll'))
      await flush()
      expect(panel()).not.toBeNull()
      results.to(260)
      await flush()
      expect(events).toContainEqual(['update:searchOpen', false])
    })

    it('scrolling under an unfolded query folds it and keeps the query', async () => {
      keyboard()
      const { events } = await mount(
        AppBar,
        {
          title: 'Compras',
          searchable: true,
          searchOpen: true,
          search: 'cell',
        },
        slots,
      )
      tap(toggle())
      await flush()
      expect(panel()).not.toBeNull()
      const results = list()
      now += 1_000
      results.to(0)
      results.to(40)
      await flush()
      expect(panel()).toBeNull()
      expect(toggle().getAttribute('aria-pressed')).toBe('false')
      expect(root.querySelector('[data-appbar-search]').value).toBe('cell')
      expect(events).not.toContainEqual(['update:searchOpen', false])
      expect(events).not.toContainEqual(['update:search', ''])
      // Unfolded again, the next scroll folds it again.
      tap(toggle())
      await flush()
      now += 1_000
      results.to(40)
      results.to(100)
      await flush()
      expect(panel()).toBeNull()
    })

    it('SearchPanel: scrolling the list closes an empty one and folds one with a query', async () => {
      keyboard()
      const { bound } = await mount(
        SearchPanel,
        { placeholder: 'Buscar contactos', open: false, query: '' },
        {
          default: () => h('button', { type: 'button' }, 'Clientes'),
          active: () => h('span', { 'data-active-chip': '' }, 'Clientes'),
        },
      )
      const input = root.querySelector('[data-list-search]')
      const sp = () => root.querySelector('[data-testid="search-panel"]')
      const spToggle = () =>
        root.querySelector('[data-testid="search-panel-toggle"]')
      input.focus()
      await flush()
      expect(sp()).not.toBeNull()
      const results = list()
      now += 1_000
      results.to(0)
      results.to(60)
      await flush()
      expect(bound.open).toBe(false)
      expect(sp()).toBeNull()
      input.focus()
      type(input, 'ana')
      await flush()
      tap(spToggle())
      await flush()
      expect(sp()).not.toBeNull()
      now += 1_000
      results.to(60)
      results.to(120)
      await flush()
      expect(bound.open).toBe(true)
      expect(sp()).toBeNull()
      expect(spToggle().getAttribute('aria-pressed')).toBe('false')
      expect(bound.query).toBe('ana')
      expect(activeChip()).not.toBeNull()
    })
  })

  describe('one search per screen: the list search docks into the command bar', () => {
    // The shell's command bar as the crm renders it: the panel row over the
    // bar, then the bar with its tools slot.
    let targets
    const searchedAll = []
    beforeEach(() => {
      searchedAll.length = 0
      targets = document.createElement('div')
      targets.innerHTML =
        '<div id="shell-page-panel"></div><div data-bar><div id="shell-page-tools"></div></div>'
      document.body.appendChild(targets)
      searchDock.value = true
      configureUi({ searchAll: (words) => searchedAll.push(words) })
    })
    afterEach(() => {
      searchDock.value = false
      configureUi({ searchAll: null })
      targets.remove()
    })
    const type = (input, value) => {
      input.value = value
      input.dispatchEvent(new Event('input'))
    }
    const tools = () => document.getElementById('shell-page-tools')
    const over = () => document.getElementById('shell-page-panel')

    it("AppBar: the field is the bar's pill, no search at the top; it opens the search, narrows the list and goes wider with the same words", async () => {
      const before = pageToolsDocked.value
      const { bound } = await mount(
        AppBar,
        {
          title: 'Cajas',
          searchable: true,
          searchLabel: 'Buscar caja',
          search: '',
          searchOpen: false,
        },
        {
          'search-panel': () =>
            h('button', { type: 'button', 'data-chip': '' }, 'Abiertas'),
          active: () => h('span', { 'data-active-chip': '' }, 'Abiertas'),
        },
      )
      expect(root.querySelector('[data-appbar-search-open]')).toBeNull()
      expect(root.querySelector('[data-appbar-search]')).toBeNull()
      const input = tools().querySelector('[data-appbar-search]')
      expect(input.getAttribute('placeholder')).toBe('Buscar caja')
      expect(pageToolsDocked.value).toBe(before + 1)
      input.dispatchEvent(new Event('focus'))
      await flush()
      expect(bound.searchOpen).toBe(true)
      // The page's panel rises over the bar, with the way to everything.
      expect(over().querySelector('[data-chip]')).not.toBeNull()
      expect(
        over().querySelector('[data-appbar-search-all]').textContent,
      ).toContain('Search everywhere')
      type(input, 'centro')
      await flush()
      expect(bound.search).toBe('centro')
      // Typing folds the panel so the list shows; the title stays at the top.
      expect(over().querySelector('[data-chip]')).toBeNull()
      expect(root.querySelector('[data-appbar-title]').textContent).toContain(
        'Cajas',
      )
      expect(root.querySelector('[data-active-chip]')).not.toBeNull()
      const wide = over().querySelector('[data-appbar-search-all]')
      expect(wide.textContent).toContain('Search «centro» everywhere')
      wide.click()
      expect(searchedAll).toEqual(['centro'])
      app.unmount()
      app = null
      expect(pageToolsDocked.value).toBe(before)
    })

    it('AppBar: without the dock (desktop, a record with its own bar) the search stays at the top', async () => {
      searchDock.value = false
      await mount(AppBar, {
        title: 'Cajas',
        searchable: true,
        search: '',
        searchOpen: false,
      })
      expect(root.querySelector('[data-appbar-search-open]')).not.toBeNull()
      expect(tools().children.length).toBe(0)
    })

    it('SearchPanel: the pill docks, the top keeps only what narrows the list, and the row over the bar goes wider', async () => {
      const { bound } = await mount(
        SearchPanel,
        { placeholder: 'Buscar contactos', open: false, query: '' },
        {
          default: () =>
            h('button', { type: 'button', 'data-chip': '' }, 'Clientes'),
          active: () => h('span', { 'data-active-chip': '' }, 'Clientes'),
        },
      )
      expect(root.querySelector('[data-list-search]')).toBeNull()
      expect(root.querySelector('[data-active-chip]')).not.toBeNull()
      const input = tools().querySelector('[data-list-search]')
      input.dispatchEvent(new Event('focus'))
      await flush()
      expect(bound.open).toBe(true)
      expect(over().querySelector('[data-chip]')).not.toBeNull()
      type(input, 'ana')
      await flush()
      expect(bound.query).toBe('ana')
      expect(over().querySelector('[data-chip]')).toBeNull()
      over().querySelector('[data-testid="search-panel-everywhere"]').click()
      expect(searchedAll).toEqual(['ana'])
    })

    it('a page opened lying down finds the bar the turn brings: its search, its tools and its button', async () => {
      targets.remove()
      searchDock.value = false
      const button = document.createElement('div')
      button.id = 'shell-primary-action'
      targets.querySelector('[data-bar]').append(button)
      await mount({
        render: () => [
          h(SearchPanel, { placeholder: 'Buscar', open: false, query: '' }),
          h(ToolDock, null, {
            bar: () => h('button', { type: 'button', 'data-tool': '' }),
          }),
          h(Fab, { label: 'Nueva', 'data-new': '' }),
        ],
      })
      const parts = ['[data-list-search]', '[data-tool]', '[data-new]']
      const inBar = () =>
        parts.filter((one) => targets.querySelector(`[data-bar] ${one}`))
      expect(document.querySelectorAll(parts.join()).length).toBe(3)
      expect(inBar()).toEqual([])
      try {
        // upright: the shell draws its bar and says so in the same breath
        document.body.append(targets)
        searchDock.value = true
        primaryDock.value = true
        await flush()
        expect(inBar()).toEqual(parts)
        // and lying down again, each goes back to its place on the page
        searchDock.value = false
        primaryDock.value = false
        await flush()
        expect(inBar()).toEqual([])
        expect(document.querySelectorAll(parts.join()).length).toBe(3)
      } finally {
        primaryDock.value = false
      }
    })

    it('SearchPanel :dock="false" (a search in a sheet) stays where it is', async () => {
      await mount(SearchPanel, {
        placeholder: 'Buscar',
        open: false,
        query: '',
        dock: false,
      })
      expect(root.querySelector('[data-list-search]')).not.toBeNull()
      expect(tools().children.length).toBe(0)
    })

    it('SearchPanel without a panel (a plain list search): typing offers «Listo», never a filters button that shows nothing', async () => {
      const { bound } = await mount(SearchPanel, {
        placeholder: 'Buscar pacientes',
        open: false,
        query: '',
      })
      const input = tools().querySelector('[data-list-search]')
      input.dispatchEvent(new Event('focus'))
      type(input, 'ana')
      await flush()
      expect(bound.open).toBe(true)
      expect(
        tools().querySelector('[data-testid="search-panel-toggle"]'),
      ).toBeNull()
      tools().querySelector('[data-testid="search-panel-done"]').click()
      await flush()
      expect(bound.open).toBe(false)
      expect(bound.query).toBe('ana')
    })

    it('without a search across everything the row over the bar never shows', async () => {
      configureUi({ searchAll: null })
      await mount(SearchPanel, {
        placeholder: 'Buscar',
        open: true,
        query: 'ana',
      })
      expect(
        over().querySelector('[data-testid="search-panel-everywhere"]'),
      ).toBeNull()
    })

    it('SearchPanel & AppBar: searchDockActive stays on while a docked query or panel is active, so typed text keeps the whole bar after blur', async () => {
      const before = searchDockActive.value
      const { bound } = await mount(
        SearchPanel,
        { placeholder: 'Buscar productos', open: false, query: '' },
        {
          default: () =>
            h('button', { type: 'button', 'data-chip': '' }, 'Con stock'),
        },
      )
      expect(searchDockActive.value).toBe(before)
      const input = tools().querySelector('[data-list-search]')
      input.dispatchEvent(new Event('focus'))
      await flush()
      expect(searchDockActive.value).toBe(before + 1)
      type(input, 'funda iphone')
      await flush()
      // Blurring (keyboard hidden / list scrolled) leaves the query active.
      input.dispatchEvent(new Event('blur'))
      await flush()
      expect(searchDockActive.value).toBe(before + 1)
      // Clearing and closing returns the bar to its idle icons.
      type(input, '')
      await flush()
      tools().querySelector('[data-testid="search-panel-done"]').click()
      await flush()
      expect(bound.open).toBe(false)
      expect(searchDockActive.value).toBe(before)
      // Unmounting with an active query cleans up.
      type(input, 'cable')
      await flush()
      expect(searchDockActive.value).toBe(before + 1)
      app.unmount()
      app = null
      expect(searchDockActive.value).toBe(before)

      // Same contract for AppBar searchable.
      const bar = await mount(
        AppBar,
        {
          title: 'Precios',
          searchable: true,
          search: 'funda',
          searchOpen: false,
        },
        {
          'search-panel': () =>
            h('button', { type: 'button', 'data-chip': '' }, 'Sin precio'),
        },
      )
      expect(searchDockActive.value).toBe(before + 1)
      bar.bound.search = ''
      await flush()
      expect(searchDockActive.value).toBe(before)
      bar.bound.searchOpen = true
      await flush()
      expect(searchDockActive.value).toBe(before + 1)
      app.unmount()
      app = null
      expect(searchDockActive.value).toBe(before)
    })
  })

  describe('BottomSheet', () => {
    it('opens as a titled dialog with its actions', async () => {
      await mount(
        BottomSheet,
        { open: true, title: 'Registrar pago', subtitle: 'Vence hoy' },
        {
          default: () => h('p', 'Monto'),
          actions: () => h('button', 'Guardar'),
        },
      )
      const dialog = document.querySelector('[role="dialog"]')
      expect(dialog.textContent).toContain('Registrar pago')
      expect(dialog.textContent).toContain('Vence hoy')
      expect(
        dialog.querySelector('[data-ui-sheet-actions]').textContent,
      ).toContain('Guardar')
    })
    it('Escape closes it unless it is not dismissible', async () => {
      const { events } = await mount(BottomSheet, { open: true, title: 'A' })
      document
        .querySelector('[role="dialog"]')
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        )
      await flush()
      expect(events).toContainEqual(['update:open', false])
      app.unmount()
      document.body.innerHTML = ''
      const guarded = await mount(BottomSheet, {
        open: true,
        title: 'B',
        dismissible: false,
      })
      document
        .querySelector('[role="dialog"]')
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        )
      await flush()
      expect(guarded.events).toEqual([])
    })
    it('the phone back button closes it; closing in the UI drops its entry', async () => {
      const { bound, events } = await mount(BottomSheet, {
        open: true,
        title: 'A',
      })
      expect(window.history.state?.uiSheet).toMatch(/^ui-sheet-/)
      // Back: the browser leaves the sheet's entry, then fires popstate.
      window.history.replaceState({}, '')
      window.dispatchEvent(new PopStateEvent('popstate', { state: {} }))
      await flush()
      expect(events).toContainEqual(['update:open', false])
      expect(bound.open).toBe(false)

      bound.open = true
      await flush()
      expect(window.history.state?.uiSheet).toMatch(/^ui-sheet-/)
      const back = vi.spyOn(window.history, 'back')
      bound.open = false
      await flush()
      expect(back).toHaveBeenCalledTimes(1)
      back.mockRestore()
    })
    it('is a centred dialog with a close button on wide screens', async () => {
      state.phone.value = false
      await mount(BottomSheet, { open: true, title: 'A' })
      const dialog = document.querySelector('[role="dialog"]')
      expect(dialog.querySelector('[aria-label="Close"]')).not.toBeNull()
      // Back closes it on a tablet or a phone in landscape too.
      expect(window.history.state?.uiSheet).toMatch(/^ui-sheet-/)
      // No v-model:fullscreen, no full screen.
      expect(dialog.querySelector('[aria-label="Full screen"]')).toBeNull()
    })
    it('v-model:fullscreen: on a wide screen a button beside the close fills the screen and back', async () => {
      state.phone.value = false
      const { bound, events } = await mount(BottomSheet, {
        open: true,
        title: 'A',
        fullscreen: false,
      })
      const dialog = document.querySelector('[role="dialog"]')
      expect(dialog.hasAttribute('data-fullscreen')).toBe(false)
      dialog.querySelector('[aria-label="Full screen"]').click()
      await flush()
      expect(events).toContainEqual(['update:fullscreen', true])
      expect(dialog.hasAttribute('data-fullscreen')).toBe(true)
      dialog.querySelector('[aria-label="Exit full screen"]').click()
      await flush()
      expect(bound.fullscreen).toBe(false)
      expect(dialog.hasAttribute('data-fullscreen')).toBe(false)
    })
    it('v-model:fullscreen: on a phone the handle always offers it, even for short content', async () => {
      const { bound } = await mount(BottomSheet, {
        open: true,
        ariaLabel: 'Chat',
        fullscreen: false,
      })
      const dialog = document.querySelector('[role="dialog"]')
      const handle = dialog.querySelector('[data-ui-sheet-handle]')
      expect(handle.getAttribute('aria-label')).toBe('Full screen')
      handle.click()
      await flush()
      expect(bound.fullscreen).toBe(true)
      expect(dialog.hasAttribute('data-fullscreen')).toBe(true)
      expect(handle.getAttribute('aria-label')).toBe('Exit full screen')
      // The parent keeps the choice: the next open starts full screen.
      bound.open = false
      await flush()
      bound.open = true
      await flush()
      expect(
        document
          .querySelector('[role="dialog"]')
          .hasAttribute('data-fullscreen'),
      ).toBe(true)
      expect(bound.fullscreen).toBe(true)
    })
    it('a phone sheet with short content and no v-model:fullscreen has no handle button', async () => {
      await mount(BottomSheet, { open: true, ariaLabel: 'Chat' })
      expect(document.querySelector('[data-ui-sheet-handle]')).toBeNull()
    })
  })

  describe('Segmented', () => {
    const options = [
      { value: 'lista', label: 'Lista' },
      { value: 'semana', label: 'Semana' },
      { value: 'mes', label: 'Mes' },
    ]
    it('is a radio group with one checked segment', async () => {
      const { bound } = await mount(Segmented, {
        modelValue: 'lista',
        options,
        label: 'Vista',
      })
      const tabs = all('[role="radio"]')
      expect(
        root.querySelector('[role="radiogroup"]').getAttribute('aria-label'),
      ).toBe('Vista')
      expect(tabs.map((t) => t.getAttribute('aria-checked'))).toEqual([
        'true',
        'false',
        'false',
      ])
      tabs[2].click()
      await flush()
      expect(bound.modelValue).toBe('mes')
      root
        .querySelector('[role="radiogroup"]')
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
        )
      await flush()
      expect(bound.modelValue).toBe('lista')
    })
  })

  describe('FilterChips', () => {
    const chips = [
      { value: 'todas', label: 'Todas', count: 31 },
      { value: '31-60', label: '31–60 días', count: 2 },
    ]
    it('single choice: pressed state, choose and clear again', async () => {
      const { bound } = await mount(FilterChips, { modelValue: 'todas', chips })
      const chip = (v) => root.querySelector(`[data-chip="${v}"]`)
      expect(chip('todas').getAttribute('aria-pressed')).toBe('true')
      expect(chip('31-60').textContent).toContain('2')
      chip('31-60').click()
      await flush()
      expect(bound.modelValue).toBe('31-60')
      chip('31-60').click()
      await flush()
      expect(bound.modelValue).toBe('')
    })
    it('multiple choice toggles values', async () => {
      const { bound } = await mount(FilterChips, {
        modelValue: [],
        chips,
        multiple: true,
      })
      root.querySelector('[data-chip="todas"]').click()
      await flush()
      root.querySelector('[data-chip="31-60"]').click()
      await flush()
      expect(bound.modelValue).toEqual(['todas', '31-60'])
      root.querySelector('[data-chip="todas"]').click()
      await flush()
      expect(bound.modelValue).toEqual(['31-60'])
    })
    it('the «Filtros» chip counts and opens the sheet', async () => {
      const { events } = await mount(
        FilterChips,
        { modelValue: 'todas', chips, filtersCount: 2 },
        { filters: () => h('p', 'Responsable') },
      )
      const filters = root.querySelector('[data-ui-filters-chip]')
      expect(filters.getAttribute('aria-label')).toBe('2 filters on')
      filters.click()
      await flush()
      const dialog = document.querySelector('[role="dialog"]')
      expect(dialog.textContent).toContain('Responsable')
      byText('[role="dialog"] button', 'Clear filters').click()
      byText('[role="dialog"] button', 'Show results').click()
      await flush()
      expect(events.map((e) => e[0])).toEqual([
        'clear-filters',
        'apply-filters',
      ])
    })
    it('the chip that is on scrolls into the row, past the end fade (PM, S1.3 shots)', async () => {
      const rect = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function () {
          if (this.getAttribute('role') === 'group')
            return { left: 0, right: 300 }
          if (this.dataset?.chip === '31-60') return { left: 320, right: 420 }
          return { left: 0, right: 0 }
        })
      await mount(FilterChips, { modelValue: '31-60', chips })
      await flush()
      expect(root.querySelector('[role="group"]').scrollLeft).toBe(160)
      rect.mockRestore()
    })
    it('no «Filtros» chip without a filters slot', async () => {
      await mount(FilterChips, { modelValue: '', chips })
      expect(root.querySelector('[data-ui-filters-chip]')).toBeNull()
    }) // The way back to everything is never the chip past the edge of the row.
    for (const inline of [false, true])
      it(`«Todas» ('') leads, wherever the list put it${inline ? ' (search panel)' : ''}`, async () => {
        await mount(FilterChips, {
          modelValue: 'por-pagar',
          inline,
          chips: [
            { value: 'por-pagar', label: 'Por pagar' },
            { value: 'pagadas', label: 'Pagadas' },
            { value: '', label: 'Todas' },
          ],
        })
        const order = [...root.querySelectorAll('[data-chip]')].map(
          (chip) => chip.dataset.chip,
        )
        expect(order).toEqual(['', 'por-pagar', 'pagadas'])
      })
  })

  describe('ChipGroup', () => {
    it('«Todos» leads and is never folded behind «+N más»', async () => {
      const options = [
        ...Array.from({ length: 9 }, (_, n) => ({
          value: `t${n}`,
          label: `Tienda ${n}`,
        })),
        { value: '', label: 'Todos' },
      ]
      await mount(ChipGroup, { modelValue: 't1', options, max: 8 })
      const labels = [...root.querySelectorAll('button')].map((b) =>
        b.textContent.trim(),
      )
      expect(labels[0]).toBe('Todos')
      expect(labels).toHaveLength(9)
      expect(labels.at(-1)).toMatch(/2/)
    })
    it('a setting row: a disabled option takes no tap, and allowEmpty false keeps one on', async () => {
      const options = [
        { value: 'wa', label: 'WhatsApp' },
        { value: 'tg', label: 'Telegram sin vincular', disabled: true },
      ]
      const many = await mount(ChipGroup, {
        modelValue: ['wa'],
        options,
        multiple: true,
        allowEmpty: false,
      })
      const [wa, tg] = root.querySelectorAll('button')
      expect(tg.disabled).toBe(true)
      wa.click()
      await flush()
      expect(many.bound.modelValue).toEqual(['wa'])
      app.unmount()
      const single = await mount(ChipGroup, {
        modelValue: 'wa',
        options,
        allowEmpty: false,
      })
      root.querySelector('button').click()
      await flush()
      expect(single.bound.modelValue).toBe('wa')
      app.unmount()
      // A search panel's row still clears on a second tap.
      const filter = await mount(ChipGroup, { modelValue: 'wa', options })
      root.querySelector('button').click()
      await flush()
      expect(filter.bound.modelValue).toBe('')
    })
  })

  describe('ListRow', () => {
    it('is a link with `to`, a button with a click, plain otherwise', async () => {
      await mount(ListRow, { title: 'XMovil', to: '/gastos/x' })
      expect(root.querySelector('[data-ui-list-row]').tagName).toBe('A')
      app.unmount()
      const clicked = vi.fn()
      await mount(ListRow, { title: 'XMovil', onClick: clicked })
      const row = root.querySelector('[data-ui-list-row]')
      expect(row.tagName).toBe('BUTTON')
      row.click()
      expect(clicked).toHaveBeenCalledTimes(1)
      app.unmount()
      await mount(ListRow, { title: 'XMovil' })
      expect(root.querySelector('[data-ui-list-row]').tagName).toBe('DIV')
    })
    it('shows initials, the secondary line and trailing meta', async () => {
      await mount(ListRow, {
        title: 'Karla Martínez',
        subtitle: '+52 667 323 8069',
        meta: 'hace 17 min',
        avatar: 'Karla Martínez',
      })
      expect(root.textContent).toContain('KM')
      expect(root.textContent).toContain('+52 667 323 8069')
      expect(root.textContent).toContain('hace 17 min')
    })
  })

  describe('the rest', () => {
    it('EmptyState offers its action', async () => {
      const { events } = await mount(EmptyState, {
        title: 'No tienes pendientes',
        action: 'Nuevo pendiente',
      })
      expect(root.querySelector('[data-pane-state="empty"]')).not.toBeNull()
      byText('button', 'Nuevo pendiente').click()
      expect(events).toContainEqual(['action', undefined])
    })
    it('Fab is a labelled button or link', async () => {
      await mount(Fab, { label: 'Nuevo pendiente' })
      const fab = root.querySelector('[data-ui-fab]')
      expect(fab.tagName).toBe('BUTTON')
      expect(fab.getAttribute('aria-label')).toBe('Nuevo pendiente')
      app.unmount()
      await mount(Fab, { label: 'Nueva compra', to: '/compras/nueva' })
      expect(root.querySelector('[data-ui-fab]').getAttribute('href')).toBe(
        '/compras/nueva',
      )
    })
    it('KpiTile: label over value; the whole tile links', async () => {
      await mount(KpiTile, {
        label: 'Por cobrar',
        value: '$1,400.00',
        to: '/cobranza',
      })
      const tile = root.querySelector('[data-ui-kpi]')
      expect(tile.tagName).toBe('A')
      expect(tile.textContent).toMatch(/Por cobrar\s*\$1,400\.00/)
    })
    it('StatusChip speaks es-MX and carries its tone', async () => {
      await mount(StatusChip, { status: 'No Answer', kind: 'call' })
      const chip = root.querySelector('[data-ui-status]')
      expect(chip.textContent.trim()).toBe('Sin respuesta')
      expect(chip.dataset.tone).toBe('warning')
    })
    it('PageHeader: a heading, its subtitle and actions', async () => {
      await mount(
        PageHeader,
        { title: 'Productos', subtitle: 'Por surtir', count: 24 },
        { actions: () => h('button', 'Dar de alta') },
      )
      expect(root.querySelector('h2').textContent).toContain('Productos')
      expect(root.textContent).toContain('Por surtir')
      expect(
        root.querySelector('[data-ui-page-actions]').textContent,
      ).toContain('Dar de alta')
    })

    // No layout runs here, so this holds the classes the browser needs to move
    // the actions under the title instead of squeezing it to nothing.
    it('PageHeader: many actions go under the title, which keeps its width', async () => {
      await mount(
        PageHeader,
        { title: 'Hoy trabajan' },
        { actions: () => Array.from({ length: 9 }, () => h('button', 'Ir')) },
      )
      const header = root.querySelector('[data-ui-page-header]')
      const title = root.querySelector('[data-ui-page-title]').parentElement
      const actions = root.querySelector('[data-ui-page-actions]')
      expect(header.classList).toContain('sm:flex-wrap')
      expect(title.className).toMatch(/(^| )sm:min-w-\[min\(\d+rem,100%\)\]/)
      expect(actions.classList).toContain('flex-wrap')
      expect(actions.className).not.toMatch(/flex-none|shrink-0/)
    })
  })

  describe('BottomSheet without a visible title', () => {
    it('still names the dialog for screen readers', async () => {
      await mount(BottomSheet, { open: true, ariaLabel: 'Pregúntale a Muelle' })
      const dialog = document.querySelector('[role="dialog"]')
      const id = dialog.getAttribute('aria-labelledby')
      expect(document.getElementById(id).textContent.trim()).toBe(
        'Pregúntale a Muelle',
      )
    })
  })

  describe('@muelle/ui without a host translation', () => {
    it('speaks es-MX on a Spanish page and English elsewhere', () => {
      const saved = globalThis.__
      delete globalThis.__
      try {
        document.documentElement.lang = 'es-MX'
        expect(t('Search')).toBe('Buscar')
        expect(t('{0} selected', [3])).toBe('3 seleccionados')
        document.documentElement.lang = 'en'
        expect(t('{0} selected', [3])).toBe('3 selected')
      } finally {
        globalThis.__ = saved
        document.documentElement.lang = ''
      }
    })

    it("an app's own words (configureUi words) name a kit word its way, in any language", () => {
      const saved = globalThis.__
      delete globalThis.__
      configureUi({
        words: { 'Search «{0}» everywhere': 'Buscar «{0}» en artículos' },
      })
      try {
        document.documentElement.lang = 'es-MX'
        expect(t('Search «{0}» everywhere', ['funda'])).toBe(
          'Buscar «funda» en artículos',
        )
        expect(t('Search everywhere')).toBe('Buscar en todas partes')
      } finally {
        configureUi({ words: null })
        globalThis.__ = saved
        document.documentElement.lang = ''
      }
    })
  })
})

// Three patterns that break it may only become fewer: a small heading per
// block (h2/h3 at text-sm/text-xs), a grey hint line (a <p> at text-xs in a
// grey ink), and frappe-ui's FormControl inside a BottomSheet (the kit's
// Field is the filled field). The baseline is what this scan counted when it
// landed (lookRatchet.baseline.json, written by `UPDATE_RATCHET=1 vitest run
// tests/unit/muelleUi.test.js`), never typed by hand; lower it the same way
// after a sweep.
describe('lookRatchet', () => {
  beforeAll(() => useStubs('lookRatchet'))

  const here = dirname(fileURLToPath(import.meta.url))

  const SRC = resolve(here, '../../src')

  const BASELINE = resolve(here, 'lookRatchet.baseline.json')

  function vueFiles(dir) {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      if (statSync(path).isDirectory())
        return ['vendor', 'framework-ui'].includes(name) ? [] : vueFiles(path)
      return name.endsWith('.vue') ? [path] : []
    })
  }

  const SMALL_HEADING = /<h[23]\b[^>]*class="[^"]*\btext-(?:sm|xs)\b[^"]*"/g

  const GREY_HINT =
    /<p\b[^>]*class="[^"]*\btext-xs\b[^"]*\btext-ink-gray-[4-6]\b[^"]*"|<p\b[^>]*class="[^"]*\btext-ink-gray-[4-6]\b[^"]*\btext-xs\b[^"]*"/g

  function scan() {
    const counts = { smallHeadings: 0, greyHints: 0, formControlInSheets: 0 }
    for (const file of vueFiles(SRC)) {
      const text = readFileSync(file, 'utf8')
      const template = text.slice(0, text.lastIndexOf('</template>') + 1)
      counts.smallHeadings += (template.match(SMALL_HEADING) || []).length
      counts.greyHints += (template.match(GREY_HINT) || []).length
      if (/<BottomSheet\b/.test(template))
        counts.formControlInSheets += (
          template.match(/<FormControl\b/g) || []
        ).length
    }
    return counts
  }

  describe('the look ratchet', () => {
    it('small headings, grey hint lines and FormControl in sheets only go down', () => {
      const now = scan()
      if (process.env.UPDATE_RATCHET === '1')
        writeFileSync(BASELINE, `${JSON.stringify(now, null, 2)}\n`)
      const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'))
      for (const key of Object.keys(baseline))
        expect(
          now[key],
          `${key}: ${now[key]} > ${baseline[key]} in ${relative(here, SRC)}; use a view chip, a ListGroup or the kit's Field instead`,
        ).toBeLessThanOrEqual(baseline[key])
    })
  })
})

describe('labelContrastGuard', () => {
  beforeAll(() => useStubs('labelContrastGuard'))

  // A text colour is measured against what it sits on, in light and in dark
  // mode, from the installed frappe-ui token table:
  //   - a class string naming one bg-surface-* fill and one text colour is
  //     measured against that fill;
  //   - a chromatic text colour (red, amber, blue …) in a class string with no
  //     fill is measured against surface-base, the page and card background.
  // frappe-ui 1.0 turned chromatic ink steps 1-4 into tints and dropped the
  // white -1 step, so names written for the older scale read near 2:1. Under
  // FLOOR in either mode fails, naming the nearest class that reads TARGET in
  // both modes. Variant classes (hover:, focus:, …) are not measured; dark:
  // text overrides are.
  const FLOOR = 3

  const TARGET = 4.5

  // A pair kept below the floor on purpose: file (relative to src), the pair as
  // the failure prints it, a reason, an expiry date and who approved it. An
  // entry that is past its date or names no approver fails.
  const EXCEPTIONS = []

  const root = path.resolve(__dirname, '../../src')

  const TOKENS = path.resolve(
    __dirname,
    '../../node_modules/frappe-ui/tailwind/tokens.js',
  )

  const NAME = '[a-z]+(?:-[a-z]+)*(?:-\\d+)?'

  const FILL = new RegExp(`(?<![\\w:-])bg-surface-(${NAME})(?![\\w-])`, 'g')

  const TEXT = new RegExp(`(?<![\\w:-])text-(white|ink-${NAME})(?![\\w-])`, 'g')

  const DARK_TEXT = new RegExp(
    `(?<![\\w-])dark:text-(white|ink-${NAME})(?![\\w-])`,
  )

  const SEGMENT = /'[^']*'|"[^"]*"|`[^`]*`/g

  function luminance(value) {
    const m = String(value).match(/oklch\(([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/)
    if (!m) return null
    const l = m[2] ? Number(m[1]) / 100 : Number(m[1])
    const hue = (Number(m[4]) * Math.PI) / 180
    const a = Number(m[3]) * Math.cos(hue)
    const b = Number(m[3]) * Math.sin(hue)
    const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
    const unit = (x) => Math.min(1, Math.max(0, x))
    const r = unit(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S)
    const g = unit(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S)
    const bl = unit(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S)
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }

  const ratio = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)

  function sourceFiles(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name)
      if (entry.isDirectory()) sourceFiles(p, out)
      else if (
        /\.(vue|js|ts)$/.test(entry.name) &&
        !/\.(test|spec)\./.test(entry.name)
      )
        out.push(p)
    }
    return out
  }

  function palette(tokens) {
    const lum = {}
    for (const mode of ['light', 'dark']) {
      lum[mode] = { ink: { white: 1 }, surface: {} }
      for (const [name, value] of Object.entries(tokens[mode].ink))
        lum[mode].ink[`ink-${name}`] = luminance(value)
      for (const [name, value] of Object.entries(tokens[mode].surface))
        lum[mode].surface[name] = luminance(value)
    }
    const pair = (fill, light, dark = light) => {
      const values = [
        lum.light.surface[fill],
        lum.light.ink[light],
        lum.dark.surface[fill],
        lum.dark.ink[dark],
      ]
      if (values.some((v) => v == null)) return null
      return [ratio(values[0], values[1]), ratio(values[2], values[3])]
    }
    return { lum, pair }
  }

  const family = (text) => text.match(/^ink-([a-z]+)-\d+$/)?.[1] ?? null

  const chromatic = (text) => ![null, 'gray'].includes(family(text))

  const step = (name) => Number(name.match(/-(\d+)$/)?.[1])

  const shown = ([light, dark]) => `${light.toFixed(1)} / ${dark.toFixed(1)}`

  const nearest = (names, current) =>
    names
      .filter((n) => !Number.isNaN(step(n)))
      .sort((a, b) => Math.abs(step(a) - current) - Math.abs(step(b) - current))

  // What to write instead: the nearest text class that reads TARGET on the fill
  // in both modes (same family and closest step first, then white and
  // ink-base), else the nearest that clears FLOOR; for white or ink-base text,
  // also the nearest step of the same fill that carries it.
  function remedies({ lum, pair }, fill, text) {
    const pick = (options, measure) => {
      for (const floor of [TARGET, FLOOR]) {
        const hit = options.find(
          (o) => Math.min(...(measure(o) ?? [0])) >= floor,
        )
        if (hit) return hit
      }
      return null
    }
    const out = []
    const fam = family(text)
    const inks = Object.keys(lum.light.ink)
    const candidates = [
      ...(fam
        ? nearest(
            inks.filter((n) => family(n) === fam),
            step(text),
          )
        : []),
      'white',
      'ink-base',
    ]
    const textFix = pick(candidates, (c) => pair(fill, c))
    if (textFix) out.push(`text-${textFix} (${shown(pair(fill, textFix))})`)
    const hue = fill.match(/^([a-z]+)-\d+$/)?.[1]
    if (hue && !fam) {
      const fills = Object.keys(lum.light.surface).filter((n) =>
        n.startsWith(`${hue}-`),
      )
      const fillFix = pick(nearest(fills, step(fill)), (f) => pair(f, text))
      if (fillFix)
        out.push(`bg-surface-${fillFix} (${shown(pair(fillFix, text))})`)
    }
    return out.length
      ? out.join(' or ')
      : `another fill: no text colour reads on bg-surface-${fill} in both modes`
  }

  function findings(tokens, files) {
    const pal = palette(tokens)
    const found = []
    for (const file of files) {
      const rel = path.relative(root, file)
      const lines = fs.readFileSync(file, 'utf8').split('\n')
      for (const [i, line] of lines.entries()) {
        if (!line.includes('text-')) continue
        for (const [segment] of line.matchAll(SEGMENT)) {
          const fills = [...segment.matchAll(FILL)].map((m) => m[1])
          const texts = [...segment.matchAll(TEXT)].map((m) => m[1])
          if (texts.length !== 1 || fills.length > 1) continue
          const [text] = texts
          if (!fills.length && !chromatic(text)) continue
          const fill = fills[0] ?? 'base'
          const dark = segment.match(DARK_TEXT)?.[1] ?? text
          const r = pal.pair(fill, text, dark)
          if (!r || Math.min(...r) >= FLOOR) continue
          const on = fills.length ? `bg-surface-${fill}` : 'surface-base'
          const darkPart = dark === text ? '' : ` dark:text-${dark}`
          const label = `text-${text}${darkPart} on ${on}`
          found.push({
            file: rel,
            pair: label,
            message: `${rel}:${i + 1} ${label} reads ${shown(r)} (light / dark, floor ${FLOOR}:1); write ${remedies(pal, fill, text)}`,
          })
        }
      }
    }
    return found
  }

  const today = () => new Date().toISOString().slice(0, 10)

  const valid = (e) => e.approvedBy && e.reason && e.expires >= today()

  describe('text colours', () => {
    it('read at least 3:1 on their fill in light and dark mode', async () => {
      const { semanticColors } = await import(
        /* @vite-ignore */ pathToFileURL(TOKENS).href
      )
      const excused = (f) =>
        EXCEPTIONS.some(
          (e) => valid(e) && e.file === f.file && e.pair === f.pair,
        )
      const unread = findings(semanticColors, sourceFiles(root))
        .filter((f) => !excused(f))
        .map((f) => f.message)
      expect(unread).toEqual([])
    })

    it('keep their exceptions reasoned, approved and unexpired', () => {
      const stale = EXCEPTIONS.filter((e) => !valid(e)).map(
        (e) =>
          `${e.file} ${e.pair}: needs a reason, an approver and a future expiry`,
      )
      expect(stale).toEqual([])
    })
  })
})

describe('tabsIndexGuard', () => {
  beforeAll(() => useStubs('tabsIndexGuard'))

  // frappe-ui 1.0.2 Tabs selects a trigger and mounts its panel by each item's
  // `value`, with no positional fallback. Items that carry only name/label leave
  // every panel unmounted. utils/tabs.js indexTabs gives each item the value the
  // v-model holds, so a file that renders Tabs has to map its items through it.
  const root = path.resolve(__dirname, '../../src')

  const RENDERS_TABS = /<Tabs[\s>]|\bh\(\s*Tabs\b/

  const USES_INDEX_TABS = /\bindexTabs\(/

  function sourceFiles(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name)
      if (entry.isDirectory()) sourceFiles(p, out)
      else if (
        /\.(vue|js|ts)$/.test(entry.name) &&
        !/\.(test|spec)\./.test(entry.name)
      )
        out.push(p)
    }
    return out
  }

  function tabsWithoutIndexTabs(text) {
    return RENDERS_TABS.test(text) && !USES_INDEX_TABS.test(text)
  }

  describe('frappe-ui Tabs items', () => {
    it('come from indexTabs in every file that renders Tabs', () => {
      const missing = []
      for (const file of sourceFiles(root)) {
        if (tabsWithoutIndexTabs(fs.readFileSync(file, 'utf8')))
          missing.push(
            `${path.relative(root, file)} renders <Tabs> without indexTabs: return indexTabs(items) from the computed bound to :tabs (import { indexTabs } from '@/utils/tabs'), so each item carries the value its v-model selects`,
          )
      }
      expect(missing).toEqual([])
    })
  })
})

// Funnel bars take theme token backgrounds from the status colour, whatever
// form it arrives in, with a neutral fallback (components/doco/FunnelView).
describe('statusColors', () => {
  beforeAll(() => useStubs('statusColors'))

  // the CRM Deal Status `color` Select options
  const OPTIONS = [
    'black',
    'gray',
    'blue',
    'green',
    'red',
    'pink',
    'orange',
    'amber',
    'yellow',
    'cyan',
    'teal',
    'violet',
    'purple',
  ]

  describe('statusColorName', () => {
    it('reads raw names and the statuses store text classes alike', () => {
      for (const name of OPTIONS) {
        expect(statusColorName(name)).toBe(name)
        expect(statusColorName(parseColor(name))).toBe(name)
      }
      expect(statusColorName('text-ink-blue-9')).toBe('blue')
    })

    it('is empty for anything else', () => {
      for (const bad of [
        '',
        null,
        undefined,
        42,
        '#ff0000',
        'var(--surface-gray-4)',
        'magenta',
        '!text-magenta-600',
      ])
        expect(statusColorName(bad)).toBe('')
    })
  })

  describe('funnelColorClasses', () => {
    it('maps every status colour to surface token backgrounds', () => {
      for (const name of OPTIONS) {
        const { bar, dot } = funnelColorClasses(parseColor(name))
        expect(bar).toMatch(/^bg-surface-[a-z]+-\d+$/)
        expect(dot).toMatch(/^bg-surface-[a-z]+-\d+$/)
      }
      expect(funnelColorClasses('red')).toEqual({
        bar: 'bg-surface-red-3',
        dot: 'bg-surface-red-7',
      })
      expect(funnelColorClasses('!text-green-700').bar).toBe(
        'bg-surface-green-3',
      )
    })

    it('falls back to neutral tokens, never a hex', () => {
      expect(funnelColorClasses('')).toEqual(NEUTRAL_FUNNEL_COLORS)
      expect(funnelColorClasses('#25d366')).toEqual(NEUTRAL_FUNNEL_COLORS)
      expect(funnelColorClasses(undefined)).toEqual(NEUTRAL_FUNNEL_COLORS)
    })
  })

  describe('pipelineStageOptions colour', () => {
    const statuses = [{ name: 'Nuevo', color: '!text-blue-600' }]
    it('carries the stage colour, else the status row colour', () => {
      const pipelines = [
        {
          name: 'P',
          stages: [
            { name: 'Nuevo', color: '' },
            { name: 'Ganado', color: 'green' },
          ],
        },
      ]
      expect(
        pipelineStageOptions(pipelines, 'P', statuses).map((s) => s.color),
      ).toEqual(['!text-blue-600', 'green'])
      expect(pipelineStageOptions([], '', statuses)[0].color).toBe(
        '!text-blue-600',
      )
    })
  })

  describe('FunnelView', () => {
    const apps = []
    afterEach(() => apps.splice(0).forEach((a) => a.unmount()))

    it('paints bars with token classes, not an inline background', async () => {
      const el = document.createElement('div')
      document.body.appendChild(el)
      const app = createApp({
        render: () =>
          h(FunnelView, {
            groups: [
              { value: 'Nuevo', label: 'Nuevo', color: '!text-red-600' },
              { value: 'Otro', label: 'Otro' },
            ],
            counts: { Nuevo: { count: 4 }, Otro: { count: 2 } },
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      apps.push(app)
      await nextTick()
      expect(el.querySelector('.bg-surface-red-3')).not.toBeNull()
      expect(el.querySelector('.bg-surface-red-7')).not.toBeNull()
      expect(el.querySelector('.bg-surface-gray-3')).not.toBeNull()
      expect(el.innerHTML).not.toMatch(/background:/)
    })
  })
})

describe('toastSheetClearance', () => {
  beforeAll(() => useStubs('toastSheetClearance'))

  // A toast on a phone covered an open bottom sheet's «Cancelar» and «Guardar»
  // for its few seconds. While a sheet with actions is open the toasts rise
  // above the action bar: one row is 68px (12 + 44 + 12), each stacked row
  // adds 52px.
  const here = dirname(fileURLToPath(import.meta.url))

  const css = readFileSync(resolve(here, '../../src/index.css'), 'utf8')

  const sheet = readFileSync(
    resolve(here, '../../src/components/ui/BottomSheet.vue'),
    'utf8',
  )

  function offset(selector) {
    const flat = css.replace(/\s+/g, ' ')
    const at = flat.indexOf(
      `${selector} [data-sonner-toaster][data-y-position='bottom'] {`,
    )
    expect(at, selector).toBeGreaterThan(-1)
    const body = flat.slice(at, flat.indexOf('}', at))
    return Number(body.match(/bottom: calc\((\d+)px/)?.[1])
  }

  describe('toasts and an open sheet', () => {
    it('the sheet still marks its action bar the way the rule reads it', () => {
      expect(sheet).toContain('data-ui-sheet-actions')
    })

    it('rise above one, two or three rows of actions', () => {
      const rows = (n) => 12 + n * 44 + (n - 1) * 8 + 12
      expect(offset('body:has([data-ui-sheet-actions])')).toBeGreaterThan(
        rows(1),
      )
      expect(
        offset('body:has([data-ui-sheet-actions] > :nth-child(2))'),
      ).toBeGreaterThan(rows(2))
      expect(
        offset('body:has([data-ui-sheet-actions] > :nth-child(3))'),
      ).toBeGreaterThan(rows(3))
    })
  })
})

// «Saltar con letras»: with the switch on, `f` tags everything that can be
// pressed, typing a tag presses it, and a tag also shows the element's own key.
describe('letterHints', () => {
  beforeAll(() => useStubs('letterHints'))

  // jsdom has no layout: each element says its box in data-rect="left,top,w,h".
  const rectOf = (el) => {
    const [left, top, width, height] = (el.dataset.rect || '0,0,0,0')
      .split(',')
      .map(Number)
    return {
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
    }
  }

  const geometry = {
    rectOf,
    reachable: (box) => !box.closest('[data-covered]'),
    width: 1280,
    height: 900,
  }

  let root

  function page(html) {
    root = document.createElement('main')
    root.innerHTML = html
    document.body.append(root)
    return root
  }

  const key = (k, init = {}, target = document.body) => {
    const event = new KeyboardEvent('keydown', {
      key: k,
      bubbles: true,
      cancelable: true,
      ...init,
    })
    target.dispatchEvent(event)
    return event
  }

  const typeLabel = (label) => {
    for (const letter of label) onHintKey(key(letter))
  }

  beforeEach(() => {
    letterHintsOn.value = true
  })

  afterEach(() => {
    hideHints()
    root?.remove()
    letterHintsOn.value = false
    vi.restoreAllMocks()
  })

  describe('tags', () => {
    it('are all one length, so none starts another', () => {
      expect(hintLabels(3)).toEqual(['s', 'a', 'd'])
      expect(hintLabels(HINT_LETTERS.length)).toHaveLength(HINT_LETTERS.length)
      const many = hintLabels(40)
      expect(new Set(many).size).toBe(40)
      expect(many.every((label) => label.length === 2)).toBe(true)
      expect(hintLabels(0)).toEqual([])
    })
  })

  describe('what gets a tag', () => {
    it('everything on screen that can be pressed, in reading order; not what is off, hidden or covered', () => {
      page(`
      <button id="b2" data-rect="200,100,80,40">Dos</button>
      <button id="b1" data-rect="10,100,80,40">Uno</button>
      <button id="off" disabled data-rect="10,200,80,40">Apagado</button>
      <div aria-hidden="true"><button id="hidden" data-rect="10,300,80,40">x</button></div>
      <div data-covered><button id="under" data-rect="10,400,80,40">Bajo la hoja</button></div>
      <button id="away" data-rect="10,2000,80,40">Más abajo</button>
      <label id="lbl" data-rect="10,500,200,40"><input type="checkbox" class="sr-only" id="chk" data-rect="10,500,1,1" /> Revisado</label>
      <a href="#x" id="link" data-rect="10,600,120,40"><button id="inner" data-rect="10,600,120,40">Dentro</button></a>
    `)
      const ids = hintTargets(document, geometry).map((t) => t.el.id)
      expect(ids).toEqual(['b1', 'b2', 'chk', 'inner'])
      // The visually hidden checkbox is tagged at its label.
      const chk = hintTargets(document, geometry).find((t) => t.el.id === 'chk')
      expect(chk.box.id).toBe('lbl')
    })

    it('shows the element’s own key: data-shortcut, the rail’s go-to, the list search, aria-keyshortcuts', () => {
      page(`
      <button id="a" data-shortcut="a">Acciones</button>
      <a id="hoy" data-module="hoy">Hoy</a>
      <button id="k" aria-keyshortcuts="Control+K Control+G">Buscar</button>
      <button id="dot" aria-keyshortcuts=".">⋯</button>
      <div data-list-search><input id="q" /></div>
      <button id="plain">Nada</button>
    `)
      const of = (id) => shortcutOf(document.getElementById(id))
      expect(of('a')).toBe('A')
      expect(of('hoy')).toBe('G → H')
      expect(of('k')).toBe('Ctrl+K')
      expect(of('dot')).toBe('.')
      expect(of('plain')).toBe('')
      // `/` only where the page answers its search.
      expect(of('q')).toBe('')
      const remove = registerPageKeys({ keys: { search: () => {} } })
      expect(of('q')).toBe('/')
      remove()
    })
  })

  describe('jumping', () => {
    it('f puts the tags up, typing one presses it, Esc and Backspace work', () => {
      page(`
      <button id="b1" data-rect="10,10,80,40">Uno</button>
      <button id="b2" data-rect="10,60,80,40">Dos</button>
      <input id="campo" value="12" data-rect="10,110,200,40" />
    `)
      const clicks = vi.fn()
      document.getElementById('b2').addEventListener('click', clicks)
      expect(showHints({ geometry })).toBe(true)
      expect(hintsShown.value.map((h) => h.label)).toEqual(['s', 'a', 'd'])
      expect(
        document.querySelectorAll('[data-letter-hints] .letter-hint'),
      ).toHaveLength(3)
      // A letter that is no tag changes nothing; Esc takes the tags away.
      onHintKey(key('z'))
      expect(hintsShown.value).toHaveLength(3)
      onHintKey(key('Escape'))
      expect(hintsShown.value).toEqual([])
      expect(document.querySelector('[data-letter-hints]')).toBeNull()

      showHints({ geometry })
      const label = hintsShown.value.find((h) => h.el.id === 'b2').label
      typeLabel(label)
      expect(clicks).toHaveBeenCalledTimes(1)
      expect(document.querySelector('[data-letter-hints]')).toBeNull()

      // A field takes the focus, its text selected.
      showHints({ geometry })
      typeLabel(hintsShown.value.find((h) => h.el.id === 'campo').label)
      expect(document.activeElement.id).toBe('campo')
    })

    it('with many targets the tags have two letters; Backspace undoes one', () => {
      page(
        Array.from(
          { length: 20 },
          (_, i) =>
            `<button id="b${i}" data-rect="10,${i * 42},80,40">${i}</button>`,
        ).join(''),
      )
      showHints({ geometry })
      const target = hintsShown.value[17]
      expect(target.label).toHaveLength(2)
      const clicks = vi.fn()
      target.el.addEventListener('click', clicks)
      onHintKey(key(target.label[0]))
      const visible = () =>
        [...document.querySelectorAll('.letter-hint')].filter((t) => !t.hidden)
          .length
      const after = visible()
      expect(after).toBeLessThan(20)
      onHintKey(key('Backspace'))
      expect(visible()).toBe(20)
      typeLabel(target.label)
      expect(clicks).toHaveBeenCalledTimes(1)
    })

    it('Shift+F opens a link in another tab', () => {
      page(`<a id="l" href="/crm/hoy" data-rect="10,10,80,40">Hoy</a>`)
      const open = vi.spyOn(window, 'open').mockImplementation(() => null)
      showHints({ newTab: true, geometry })
      typeLabel(hintsShown.value[0].label)
      expect(open).toHaveBeenCalledWith(
        expect.stringContaining('/crm/hoy'),
        '_blank',
        'noopener',
      )
    })

    it('a key with Ctrl or ⌘ leaves the tags and keeps its own meaning', () => {
      page(`<button data-rect="10,10,80,40">Uno</button>`)
      showHints({ geometry })
      const event = key('k', { ctrlKey: true })
      expect(onHintKey(event)).toBe(false)
      expect(event.defaultPrevented).toBe(false)
      expect(hintsShown.value).toEqual([])
    })
  })

  describe('the switch and the f key', () => {
    it('f does nothing while the switch is off, in a field, or with a modifier', () => {
      page(`<input id="campo" /><button id="b">Uno</button>`)
      letterHintsOn.value = false
      expect(onHintTrigger(key('f'))).toBe(false)
      letterHintsOn.value = true
      expect(
        onHintTrigger(key('f', {}, document.getElementById('campo'))),
      ).toBe(false)
      expect(onHintTrigger(key('f', { ctrlKey: true }))).toBe(false)
    })

    it('is remembered per person in this browser, and starts off', () => {
      expect(localStorage.getItem(userScopedKey('muelle.letterHints'))).toBe(
        'on',
      )
      letterHintsOn.value = false
      return nextTick().then(() =>
        expect(
          localStorage.getItem(userScopedKey('muelle.letterHints')),
        ).toBeNull(),
      )
    })

    it('while on, f is the letters’ before a page’s own f (Compras’ «Registrar factura»)', async () => {
      const bill = vi.fn()
      const host = document.createElement('div')
      document.body.append(host)
      const app = createApp({
        setup() {
          useLetterHints()
          useShellKeyboard({
            openPalette: vi.fn(),
            openHelp: vi.fn(),
            modules: ref([]),
            router: { push: vi.fn() },
          })
          registerPageKeys({
            extra: [
              {
                id: 'compras.bill',
                keys: ['f'],
                description: "Register the supplier's bill",
                run: bill,
              },
            ],
          })
        },
        render: () => null,
      })
      app.mount(host)
      await nextTick()
      letterHintsOn.value = false
      key('f')
      expect(bill).toHaveBeenCalledTimes(1)
      letterHintsOn.value = true
      key('f')
      expect(bill).toHaveBeenCalledTimes(1)
      // The sheet lists the letters and not the page's f.
      const rows = shellCheatSheet({ modules: [] }).flatMap((s) =>
        s.rows.map((r) => r.id),
      )
      expect(rows).toEqual(expect.arrayContaining(['letters', 'letters.tab']))
      expect(rows).not.toContain('compras.bill')
      letterHintsOn.value = false
      const off = shellCheatSheet({ modules: [] }).flatMap((s) =>
        s.rows.map((r) => r.id),
      )
      expect(off).not.toContain('letters')
      expect(off).toContain('compras.bill')
      app.unmount()
      host.remove()
    })
  })
})

describe('linkControlOnce', async () => {
  beforeAll(() => useStubs('linkControlOnce'))

  const { default: Link } = await import('@/components/Controls/Link.vue')

  describe('Link control', () => {
    it('asks once at mount', async () => {
      vi.useFakeTimers()
      globalThis.__ = (s) => s
      const host = document.createElement('div')
      const app = createApp({
        render: () =>
          h(Link, { doctype: 'User', filters: { name: ['in', ['a', 'b']] } }),
      })
      app.mount(host)
      await nextTick()
      await vi.advanceTimersByTimeAsync(1000)
      expect(reloads).toHaveLength(1)
      app.unmount()
      vi.useRealTimers()
    })
  })
})

describe('menuGroupOptions', () => {
  beforeAll(() => useStubs('menuGroupOptions'))

  // frappe-ui 1.0 menus read a group's rows from `options`; a `{ group, items }`
  // group renders nothing and the menu says «No options».
  const src = resolve(dirname(fileURLToPath(import.meta.url)), '../../src')

  // own components whose groups really are `items`
  const OWN_SHAPES = new Set([
    'components/frappe-ui/Autocomplete.vue',
    'vendor/muelle-shell/contracts/palette.ts',
  ])

  const GROUP_WITH_ITEMS = /\bgroup:[^\n]*\n(?:\s*hideLabel:[^\n]*\n)?\s*items:/

  function* sources(dir) {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) yield* sources(path)
      else if (/\.(vue|js|ts)$/.test(name)) yield path
    }
  }

  describe('menu groups', () => {
    it('give frappe-ui menus their rows as options, never items', () => {
      const offenders = []
      for (const path of sources(src)) {
        const rel = relative(src, path)
        if (OWN_SHAPES.has(rel)) continue
        if (GROUP_WITH_ITEMS.test(readFileSync(path, 'utf8')))
          offenders.push(rel)
      }
      expect(offenders).toEqual([])
    })
  })
})

// The bolt's menu on wider screens (AccionesMenu) opens toward the side that
// has room: a record's bolt follows its name, so a short name puts it next to
// the rail, where a menu hung from its right edge left the page.
describe('menuPlace', () => {
  beforeAll(() => useStubs('menuPlace'))

  const page = { left: 60, right: 1500 }

  describe('menuPlace', () => {
    it('hangs from the right edge of the bolt when the menu fits on its left', () => {
      expect(menuPlace({ left: 1400, right: 1448 }, page)).toEqual({
        right: '0px',
        transformOrigin: 'top right',
      })
    })

    it('opens to the right of a bolt that sits next to the rail', () => {
      expect(menuPlace({ left: 294, right: 342 }, page)).toEqual({
        left: '0px',
        transformOrigin: '24px top',
      })
    })

    it('is pushed back inside a page narrower than both sides', () => {
      // A pane of 400: neither edge of the bolt leaves 320 of room.
      const place = menuPlace(
        { left: 250, right: 298 },
        { left: 100, right: 500 },
      )
      // 500 − 8 − 320 = 172: the menu's left edge, 78 left of the bolt's.
      expect(place.left).toBe('-78px')
      expect(place.transformOrigin).toBe('102px top')
    })

    it('narrows to a pane that cannot hold its width', () => {
      const place = menuPlace(
        { left: 150, right: 198 },
        { left: 0, right: 300 },
      )
      expect(place.width).toBe('284px')
      expect(place.left).toBe('-142px')
    })

    it('keeps its usual place where nothing is laid out', () => {
      expect(menuPlace()).toEqual({
        right: '0px',
        transformOrigin: 'top right',
      })
      expect(menuPlace({ left: 0, right: 0 }, { left: 0, right: 0 })).toEqual({
        right: '0px',
        transformOrigin: 'top right',
      })
    })
  })
})

// Opening a conversation scrolls its message list to the latest message and
// nothing else: scrollIntoView also scrolled the shell's page and the document,
// which lifted the whole Bandeja off the screen.
describe('scrollWithin', () => {
  beforeAll(() => useStubs('scrollWithin'))

  afterEach(() => {
    document.body.replaceChildren()
  })

  function box(el, { top, height, scrollHeight = height, scrollTop = 0 }) {
    el.getBoundingClientRect = () => ({ top, height, bottom: top + height })
    Object.defineProperty(el, 'clientHeight', {
      value: height,
      configurable: true,
    })
    Object.defineProperty(el, 'scrollHeight', {
      value: scrollHeight,
      configurable: true,
    })
    el.scrollTop = scrollTop
    el.scrollTo = vi.fn()
    return el
  }

  // page (scrolls) > list (scrolls) > message
  function layout() {
    const page = document.createElement('div')
    page.style.overflowY = 'auto'
    const list = document.createElement('div')
    list.style.overflowY = 'auto'
    const message = document.createElement('div')
    list.append(message)
    page.append(list)
    document.body.append(page)
    box(page, { top: 0, height: 800, scrollHeight: 1200 })
    box(list, { top: 300, height: 200, scrollHeight: 1000, scrollTop: 100 })
    // 700 px down the list's content: 300 + 700 - 100 on screen
    message.getBoundingClientRect = () => ({
      top: 900,
      height: 60,
      bottom: 960,
    })
    message.scrollIntoView = vi.fn()
    return { page, list, message }
  }

  describe('scrollWithin', () => {
    it('scrolls the message list to the latest message, never the page', () => {
      const { page, list, message } = layout()
      expect(scrollParent(message)).toBe(list)
      expect(scrollWithin(message, { block: 'end' })).toBe(true)
      // the message's bottom (700 + 60) at the list's bottom (200 tall)
      expect(list.scrollTo).toHaveBeenCalledWith({
        top: 560,
        behavior: 'smooth',
      })
      expect(page.scrollTo).not.toHaveBeenCalled()
      expect(message.scrollIntoView).not.toHaveBeenCalled()
    })

    it('puts a quoted message at the top of the list', () => {
      const { list, message } = layout()
      scrollWithin(message)
      expect(list.scrollTo).toHaveBeenCalledWith({
        top: 700,
        behavior: 'smooth',
      })
    })

    it('keeps a section clear of a sticky bar with its scroll margin', () => {
      const { list, message } = layout()
      message.style.scrollMarginTop = '64px'
      scrollWithin(message)
      expect(list.scrollTo).toHaveBeenCalledWith({
        top: 636,
        behavior: 'smooth',
      })
    })

    it('centres a row another page sent the worker to', () => {
      const { page, list, message } = layout()
      scrollWithin(message, { block: 'center', behavior: 'auto' })
      // 700 down, minus half of what the list shows around the 60 px row
      expect(list.scrollTo).toHaveBeenCalledWith({ top: 630, behavior: 'auto' })
      expect(page.scrollTo).not.toHaveBeenCalled()
    })

    it('moves the list only as far as a refusal under its row needs, and not when it shows', () => {
      const { page, list, message } = layout()
      // 700 + 60 down, the list shows 100–300: its bottom at the list's bottom
      expect(scrollWithin(message, { block: 'nearest' })).toBe(true)
      expect(list.scrollTo).toHaveBeenCalledWith({
        top: 560,
        behavior: 'smooth',
      })
      expect(page.scrollTo).not.toHaveBeenCalled()
      // above what the list shows: its top at the list's top
      list.scrollTop = 800
      list.scrollTo.mockClear()
      message.getBoundingClientRect = () => ({ top: 200, height: 60 })
      scrollWithin(message, { block: 'nearest' })
      expect(list.scrollTo).toHaveBeenCalledWith({
        top: 700,
        behavior: 'smooth',
      })
      // already in view: nothing moves
      list.scrollTop = 600
      list.scrollTo.mockClear()
      message.getBoundingClientRect = () => ({ top: 400, height: 60 })
      expect(scrollWithin(message, { block: 'nearest' })).toBe(false)
      expect(list.scrollTo).not.toHaveBeenCalled()
    })

    it('leaves everything in place when the list has nothing to scroll', () => {
      const { page, list, message } = layout()
      Object.defineProperty(list, 'scrollHeight', { value: 200 })
      Object.defineProperty(page, 'scrollHeight', { value: 800 })
      expect(scrollWithin(message, { block: 'end' })).toBe(false)
      expect(list.scrollTo).not.toHaveBeenCalled()
      expect(page.scrollTo).not.toHaveBeenCalled()
    })
  })
})

// components/ui/sheetHistory.js with BottomSheet on a real web history:
// back closes the top sheet without a router navigation, closing then
// navigating keeps the navigation, a link inside a sheet replaces its entry,
// and swapping sheets keeps the new one open.
describe('sheetHistory', () => {
  beforeAll(() => useStubs('sheetHistory'))

  let app, root, router, guards

  const sheets = reactive({ a: false, b: false })

  const wait = async (ms = 30) => {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, ms))
    await nextTick()
  }

  const backAndWait = async () => {
    window.history.back()
    await wait(60)
  }

  async function mountPage() {
    router = createRouter({
      history: createWebHistory('/crm'),
      routes: [
        { path: '/a', component: { render: () => null } },
        { path: '/b', component: { render: () => null } },
      ],
    })
    guards = 0
    router.beforeEach(() => {
      guards += 1
    })
    router.push('/a')
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () => [
        h(BottomSheet2, {
          open: sheets.a,
          title: 'A',
          'onUpdate:open': (v) => (sheets.a = v),
        }),
        h(BottomSheet2, {
          open: sheets.b,
          title: 'B',
          'onUpdate:open': (v) => (sheets.b = v),
        }),
      ],
    })
    app.use(router)
    app.config.globalProperties.__ = (text) => text
    app.mount(root)
    await wait()
    guards = 0
  }

  beforeEach(async () => {
    window.__ = (text) => text
    sheets.a = false
    sheets.b = false
    await mountPage()
  })

  afterEach(async () => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
    _resetSheetHistory()
    await wait()
  })

  describe('sheet history', () => {
    it('back closes the sheet and runs no router navigation', async () => {
      sheets.a = true
      await wait()
      expect(window.history.state?.uiSheet).toBeTruthy()
      await backAndWait()
      expect(sheets.a).toBe(false)
      expect(router.currentRoute.value.path).toBe('/a')
      expect(guards).toBe(0)
      expect(window.history.state?.uiSheet).toBeUndefined()
    })

    it('back closes only the top sheet', async () => {
      sheets.a = true
      await wait()
      sheets.b = true
      await wait()
      await backAndWait()
      expect([sheets.a, sheets.b]).toEqual([true, false])
      await backAndWait()
      expect([sheets.a, sheets.b]).toEqual([false, false])
      expect(guards).toBe(0)
    })

    it('closing in the UI and then navigating keeps the navigation', async () => {
      sheets.a = true
      await wait()
      sheets.a = false
      await nextTick()
      router.push('/b')
      await wait(80)
      expect(router.currentRoute.value.path).toBe('/b')
      expect(window.location.pathname).toBe('/crm/b')
      await backAndWait()
      expect(router.currentRoute.value.path).toBe('/a')
      expect(window.history.state?.uiSheet).toBeUndefined()
    })

    it('a link inside an open sheet replaces its entry', async () => {
      sheets.a = true
      await wait()
      await router.push('/b')
      await wait()
      expect(sheets.a).toBe(false)
      expect(_openSheets()).toEqual([])
      await backAndWait()
      // One back reaches the page, not a dead sheet entry.
      expect(router.currentRoute.value.path).toBe('/a')
      expect(window.history.state?.uiSheet).toBeUndefined()
    })

    it('swapping sheets in one handler keeps the new one open', async () => {
      sheets.a = true
      await wait()
      sheets.a = false
      sheets.b = true
      await wait(80)
      expect(sheets.b).toBe(true)
      expect(_openSheets()).toHaveLength(1)
      expect(window.history.state?.uiSheet).toBeTruthy()
      await backAndWait()
      expect(sheets.b).toBe(false)
      expect(window.history.state?.uiSheet).toBeUndefined()
      expect(router.currentRoute.value.path).toBe('/a')
    })
  })
})
