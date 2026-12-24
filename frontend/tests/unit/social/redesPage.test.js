// Redes in one surface: the address says the view, every tool has its door in «+» or the
// bolt for who may use it, and a post being written is not lost to the next one. The views
// and the composer are stubs; the page, its calendar data and «Te toca» are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const state = vi.hoisted(() => ({
  calls: [],
  manager: true,
  shops: [],
  mobile: null,
  resources: [],
  composer: { opened: [], unsaved: false },
  confirm: null,
}))

vi.mock('frappe-ui', async () => {
  const { reactive } = await import('vue')
  return {
    call: async (method, args) => {
      state.calls.push([method, args])
      if (method.endsWith('get_today'))
        return {
          groups: [],
          can: { manage: state.manager, set_up: state.manager },
          off: ['IG'],
        }
      return null
    },
    createResource: (options) => {
      const resource = reactive({
        data: options.url.endsWith('get_shops')
          ? { is_manager: state.manager, shops: state.shops }
          : null,
        loading: false,
        error: null,
        reload: vi.fn(),
        options,
      })
      state.resources.push(resource)
      return resource
    },
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
    FileUploadHandler: class {},
  }
})
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  state.mobile = ref(false)
  return { isMobile: state.mobile }
})
vi.mock('@/composables/settings', async () => {
  const { ref } = await import('vue')
  return { activeSettingsPage: ref(''), showSettings: ref(false) }
})
vi.mock('@/composables/shellKeyboard', () => ({
  registerPageShortcuts: vi.fn(),
}))
vi.mock('@/utils/dialogs', () => ({
  confirmDialog: (options) => (state.confirm = options),
  inputDialog: vi.fn(),
}))
vi.mock('@/components/documentos/AccionesMenu.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['groups'],
      emits: ['pick'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'div',
            props.groups.flatMap((g) =>
              g.items.map((item) =>
                h(
                  'button',
                  {
                    'data-accion': item.key,
                    onClick: () => emit('pick', { key: item.key }),
                  },
                  item.label,
                ),
              ),
            ),
          ),
    },
  }
})
const view = vi.hoisted(() => (name) => async () => {
  const { h } = await import('vue')
  return {
    // a view loads on demand, and Vue takes a loaded module by this mark
    __esModule: true,
    default: {
      name,
      props: ['shop', 'ahead', 'off'],
      setup: (props) => () =>
        h('div', { 'data-view': name, 'data-shop': props.shop }),
    },
  }
})
vi.mock('@/components/doco/social/CalendarGrid.vue', view('grid'))
vi.mock('@/components/doco/social/CommentsPanel.vue', view('comentarios'))
vi.mock('@/components/doco/social/LibraryPanel.vue', view('biblioteca'))
vi.mock('@/components/doco/social/MetricsPanel.vue', view('resultados'))
vi.mock('@/components/doco/social/DraftSheet.vue', view('ia'))
vi.mock('@/components/doco/social/TallerDailySheet.vue', view('diaria'))
vi.mock('@/components/doco/social/RecurringSheet.vue', view('repiten'))
vi.mock('@/components/doco/social/BranchSheet.vue', view('sucursales'))
vi.mock('@/components/doco/social/LinkPageSheet.vue', view('enlaces'))
vi.mock('@/components/doco/social/PostPlanSheet.vue', view('mover'))
vi.mock('@/components/doco/social/SocialComposer.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['off', 'pane'],
      setup: (props, { expose }) => {
        expose({
          openNew: (day) => state.composer.opened.push(['new', day?.key]),
          openEdit: async (post) =>
            state.composer.opened.push(['edit', post.name]),
          unsaved: () => state.composer.unsaved,
        })
        return () => h('div', { 'data-composer': props.off.join() })
      },
    },
  }
})

import SocialCalendar from '@/pages/SocialCalendar.vue'

const PATH = '/social/:vista(calendario|comentarios|biblioteca|resultados)?'
let app
let host
let router
async function settle() {
  for (let i = 0; i < 10; i++) await nextTick()
}
async function open(path = '/social') {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: PATH, name: 'Social', component: SocialCalendar },
      { path: '/inquiries', component: { render: () => null } },
    ],
  })
  await router.push(path)
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(SocialCalendar) })
  app.use(router)
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  await settle()
}
const shown = () => host.querySelector('[data-view]')?.dataset.view
const doors = () =>
  [...host.querySelectorAll('[data-accion]')].map((b) => b.dataset.accion)
const pick = async (key) => {
  host.querySelector(`[data-accion="${key}"]`).click()
  await settle()
}

beforeEach(() => {
  Object.assign(state, {
    calls: [],
    manager: true,
    resources: [],
    confirm: null,
    composer: { opened: [], unsaved: false },
    shops: [
      { name: 'S-A', shop_name: 'Centro' },
      { name: 'S-B', shop_name: 'Norte' },
    ],
  })
  state.mobile.value = false
})
afterEach(() => {
  app?.unmount()
  host?.remove()
})

describe('the views', () => {
  it('the address says which one is on, and the page stays between them', async () => {
    await open('/social/comentarios')
    await vi.waitFor(() => expect(shown()).toBe('comentarios'))
    const page = host.querySelector('[data-testid="redes"]')
    const tab = [...host.querySelectorAll('[role="radio"]')].find((b) =>
      b.textContent.includes('Resultados'),
    )
    tab.click()
    await vi.waitFor(() => expect(shown()).toBe('resultados'))
    expect(router.currentRoute.value.path).toBe('/social/resultados')
    expect(host.querySelector('[data-testid="redes"]')).toBe(page)
  })

  it('one branch for all of them', async () => {
    await open('/social/comentarios')
    const select = host.querySelector('[data-testid="shop-select"]')
    select.value = 'S-B'
    select.dispatchEvent(new Event('change'))
    await settle()
    await vi.waitFor(() =>
      expect(host.querySelector('[data-view]').dataset.shop).toBe('S-B'),
    )
    expect(state.calls.at(-1)).toEqual([
      'doco_marketing.api.social_today.get_today',
      { shop: 'S-B' },
    ])
  })
})

describe('the doors', () => {
  const FOR_ALL = ['consulta', 'meta']
  const WRITTEN = ['ia', 'catalogo', 'todas']
  const SET_UP = ['repiten', 'diaria', 'sucursales', 'enlaces', 'ajustes']

  it('a manager has every tool the old header had, and the ones only the Desk had', async () => {
    await open()
    expect(doors()).toEqual([...WRITTEN, ...FOR_ALL, ...SET_UP])
    expect(host.querySelector('[data-testid="new-post"]')).not.toBeNull()
    for (const key of ['ia', 'diaria', 'repiten', 'sucursales', 'enlaces']) {
      await pick(key)
      await vi.waitFor(() =>
        expect(host.querySelector(`[data-view="${key}"]`), key).not.toBeNull(),
      )
    }
  })

  it('an employee of one branch gets no door the server would close', async () => {
    state.manager = false
    state.shops = state.shops.slice(0, 1)
    await open()
    expect(doors()).toEqual(FOR_ALL)
    expect(host.querySelector('[data-testid="shop-select"]')).toBeNull()
  })

  it('on a phone what makes a post is in «+», and the branch in the bolt', async () => {
    state.mobile.value = true
    await open()
    expect(doors()).toEqual(['sucursal', ...FOR_ALL, ...SET_UP])
    host.querySelector('[data-ui-fab]').click()
    await settle()
    expect(
      [...host.querySelectorAll('[data-ui-fab-item]')].map(
        (b) => b.dataset.uiFabItem,
      ),
    ).toEqual(['nueva', ...WRITTEN])
  })
})

describe('a post', () => {
  it('?post= opens it once and leaves the address clean', async () => {
    await open('/social?post=SP-7')
    await vi.waitFor(() =>
      expect(state.composer.opened).toEqual([['edit', 'SP-7']]),
    )
    expect(router.currentRoute.value.fullPath).toBe('/social')
  })

  it('what was being written is asked about before another takes its place', async () => {
    await open()
    state.composer.unsaved = true
    host.querySelector('[data-testid="new-post"]').click()
    await settle()
    expect(state.composer.opened).toEqual([])
    state.confirm.onCancel()
    await settle()
    expect(state.composer.opened).toEqual([])
    host.querySelector('[data-testid="new-post"]').click()
    await settle()
    state.confirm.onConfirm()
    await settle()
    expect(state.composer.opened).toEqual([['new', undefined]])
  })

  it('the composer hears which networks the site has turned off', async () => {
    await open()
    expect(host.querySelector('[data-composer]').dataset.composer).toBe('IG')
  })
})
