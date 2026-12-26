import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  hostedModules,
  isNeutralModule,
  moduleKeyFor,
} from '../../src/composables/muelleShell.js'
import {
  backTarget,
  companyField,
  createDraftStore,
  draftKey,
  draftNotice,
  historyLine,
  isDirty,
  listQuery,
  listState,
  locale as manualLocale,
  lugarOf,
  memoryBackend,
  metaLine,
  newArticleCompany,
  placeActionUrl,
  placeAvailability,
  problemOf as manualProblemOf,
  resolveLugar,
  savedNotice,
  saveLabel,
  statusBadge,
  vistasFor,
} from '../../src/composables/useManual.js'
import { problemOf as baseProblemOf } from '../../src/utils/errorText.js'
import { problemOf as comprasProblemOf } from '../../src/composables/useCompras.js'
import { problemOf as cobranzaProblemOf } from '../../src/composables/useCobranza.js'
import { problemOf as boardProblemOf } from '../../src/tableros/board.js'
import { problemOf as sheetProblemOf } from '../../src/hojas/hoja.js'
import { createManualProvider } from '../../src/utils/manualPalette.js'
import { recoveryModule } from '../../src/utils/shellRoutes.js'
import {
  readReturn,
  SHELL_MODULES,
} from '../../src/vendor/muelle-shell/contracts'
import { semanticColors } from 'frappe-ui/tailwind/tokens'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import ManualEditor from '@/pages/ManualEditor.vue'
import HistorySheet from '@/components/manual/HistorySheet.vue'
import ManualArticulo from '@/pages/ManualArticulo.vue'
import { readersLine } from '@/composables/useManual'
import TemplatesSheet from '@/components/manual/TemplatesSheet.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'Badge',
    'Button',
    'FormControl',
    'call',
  ]),
)

vi.mock('frappe-ui/experimental', async (importOriginal) => ({
  ...(await importOriginal()),
  // The rich editor is not under test: a plain textarea stands in for it.
  TextEditor: defineComponent({
    props: { content: { type: String, default: '' } },
    emits: ['change'],
    setup(props, { emit }) {
      return () =>
        h('textarea', {
          'data-testid': 'body-stub',
          value: props.content,
          onInput: (event) => emit('change', event.target.value),
        })
    },
  }),
}))

vi.mock('@/components/editor/config', () => ({ uploadFile: vi.fn() }))

describe('manual', () => {
  const boot = (modules = {}) => ({ modules })

  const on = (capabilities = { read: true }) => ({
    enabled: true,
    capabilities,
  })

  const article = {
    name: 'a1b2c3',
    title: 'Política de garantías y devoluciones',
  }

  describe('Manual de la tienda boot', () => {
    it('is its own module and boots without the sales runtime', () => {
      expect(isNeutralModule('manual')).toBe(true)
      expect(hostedModules.find((m) => m.key === 'manual')?.to).toBe('/manual')
      expect(moduleKeyFor({ path: '/manual/a1b2c3', meta: {} })).toBe('manual')
      expect(recoveryModule('/manual/a1b2c3/editar')).toBe('manual')
    })

    it('contracts keep every key and go key unique', () => {
      const keys = SHELL_MODULES.map((m) => m.key)
      expect(new Set(keys).size).toBe(keys.length)
      const go = SHELL_MODULES.map((m) => m.go).filter(Boolean)
      expect(new Set(go).size).toBe(go.length)
      const manual = SHELL_MODULES.find((m) => m.key === 'manual')
      expect(manual).toMatchObject({
        label: 'Manual de la tienda',
        basePath: '/manual',
        go: 'm',
      })
      // Never «Manual» alone in the shell.
      expect(SHELL_MODULES.some((m) => m.label === 'Manual')).toBe(false)
    })
  })

  describe('the place action', () => {
    const garantia = {
      key: 'garantias.nueva',
      action: 'Abrir garantía',
      path: '/crm/garantias?create=1',
      module: 'garantias',
      capability: 'create',
      installed: true,
    }

    it('opens the place with a way back to the article, label at most 40', () => {
      const url = placeActionUrl(garantia, article)
      expect(url.startsWith('/crm/garantias?')).toBe(true)
      const back = readReturn(url.split('?')[1])
      expect(back.to).toBe('/crm/manual/a1b2c3')
      expect(back.label.length).toBeLessThanOrEqual(40)
      expect(back.label.startsWith('Política de garantías')).toBe(true)
      expect(new URLSearchParams(url.split('?')[1]).get('create')).toBe('1')
    })

    it('refuses a path outside the Muelle apps', () => {
      for (const path of [
        'https://evil.invalid/x',
        '//evil.invalid/crm/x',
        '/app/sales-invoice',
        '/crm/../app',
        '',
      ])
        expect(placeActionUrl({ ...garantia, path }, article)).toBeNull()
    })

    it('an unavailable place gives the reason and a request to copy', () => {
      const off = placeAvailability(
        garantia,
        boot({ garantias: { enabled: false } }),
      )
      expect(off.available).toBe(false)
      expect(off.reason).toMatch(/Garantías/)
      expect(off.request).toMatch(/Garantías/)
      const noCreate = placeAvailability(
        garantia,
        boot({ garantias: on({ read: true, create: false }) }),
      )
      expect(noCreate.available).toBe(false)
      expect(noCreate.reason).toBeTruthy()
      expect(
        placeAvailability(
          garantia,
          boot({ garantias: on({ read: true, create: true }) }),
        ).available,
      ).toBe(true)
      const caja = {
        key: 'caja',
        label: 'Caja',
        action: 'Ir a Caja',
        path: '/posapp/',
        installed: false,
        reason: 'Caja no está instalada en este sistema.',
      }
      const missing = placeAvailability(caja, boot({}))
      expect(missing.available).toBe(false)
      expect(missing.reason).toBe('Caja no está instalada en este sistema.')
      expect(missing.request).toMatch(/Caja/)
      expect(
        placeAvailability({ ...caja, installed: true, allowed: true }, boot({}))
          .available,
      ).toBe(true)
    })
  })

  describe('list URL state', () => {
    it('restores q, categoria and vista and drops defaults', () => {
      const state = listState(
        { q: 'garant', categoria: 'Caja', vista: 'borradores' },
        true,
      )
      expect(state).toEqual({
        q: 'garant',
        categoria: 'Caja',
        vista: 'borradores',
      })
      expect(listQuery(state)).toEqual({
        q: 'garant',
        categoria: 'Caja',
        vista: 'borradores',
      })
      expect(listQuery(listState({}, true))).toEqual({})
      expect(listState(listQuery(state), true)).toEqual(state)
    })

    it('a reader never lands on drafts or retired', () => {
      expect(listState({ vista: 'borradores' }, false).vista).toBe('publicados')
      expect(listState({ vista: 'retirados' }, true).vista).toBe('retirados')
      expect(vistasFor(false).map((v) => v.value)).toEqual(['publicados'])
      expect(vistasFor(true).map((v) => v.value)).toEqual([
        'publicados',
        'borradores',
        'retirados',
      ])
    })

    it('rows say category and how fresh, badges only where they help', () => {
      const now = Date.parse('2026-10-14T12:00:00')
      expect(
        metaLine({ category: 'Caja', modified: '2026-10-11 12:00:00' }, now),
      ).toBe('Caja · updated hace 3 días')
      expect(statusBadge({ status: 'Borrador' }, true)?.label).toBe('Borrador')
      expect(statusBadge({ status: 'Borrador' }, false)).toBeNull()
      expect(
        statusBadge(
          { status: 'Publicado', published_on: '2026-10-12 09:00:00' },
          false,
          now,
        )?.label,
      ).toBe('New')
      expect(
        statusBadge(
          { status: 'Publicado', published_on: '2026-09-01 09:00:00' },
          false,
          now,
        ),
      ).toBeNull()
    })
  })

  describe('?lugar= resolution', () => {
    it('none, one opens it, several filter the list', () => {
      expect(resolveLugar([])).toEqual({ kind: 'none' })
      expect(resolveLugar([{ name: 'x' }])).toEqual({ kind: 'one', name: 'x' })
      expect(resolveLugar([{ name: 'x' }, { name: 'y' }])).toEqual({
        kind: 'many',
      })
    })
  })

  describe('editor drafts', () => {
    const base = { title: 'Cierre', body: '<p>a</p>', audience: [] }

    it('is dirty only when something changed', () => {
      expect(isDirty({ ...base }, base)).toBe(false)
      expect(isDirty({ ...base, title: 'Cierre de caja' }, base)).toBe(true)
      expect(isDirty({ ...base, audience: ['Cajero'] }, base)).toBe(true)
    })

    it('keeps typing in a draft and offers it back with its age', async () => {
      const store = createDraftStore(memoryBackend())
      const key = draftKey({ site: 's', user: 'ana@x', name: '' })
      expect(key).toBe('s:ana@x:manual:Shop Manual Article:new')
      await store.save(key, { ...base, title: 'A medias' }, base.modified)
      const stored = await store.load(key)
      expect(stored.form.title).toBe('A medias')
      const notice = draftNotice(
        stored,
        { modified: undefined },
        stored.at + 12 * 60000,
      )
      expect(notice).toMatch(/12/)
      await store.clear(key)
      expect(await store.load(key)).toBeNull()
    })

    it('warns when the draft started from an older version', async () => {
      const store = createDraftStore(memoryBackend())
      await store.save('k', { title: 'x' }, '2026-10-01 10:00:00')
      const stored = await store.load('k')
      expect(
        draftNotice(
          stored,
          { modified: '2026-10-02 10:00:00' },
          stored.at + 60000,
        ),
      ).toMatch(/older|anterior/i)
    })
  })

  describe('palette', () => {
    const rows = Array.from({ length: 6 }, (_, i) => ({
      name: `art-${i}`,
      title: `Garantía ${i}`,
      category: i % 2 ? 'Garantías' : 'Caja',
      modified: '2026-10-12 10:00:00',
    }))

    it('groups records, caps them at five and links the whole list', async () => {
      const api = vi.fn().mockResolvedValue({
        rows,
        has_more: true,
        categories: ['Caja', 'Garantías'],
      })
      const provider = createManualProvider({
        boot: { value: boot({ manual: on({ read: true, write: false }) }) },
        api,
      })
      expect(provider.label).toBe('Manual de la tienda')
      const items = await provider.search(
        { kind: 'text', text: 'garant', scope: 'all' },
        new AbortController().signal,
      )
      const records = items.filter((i) => i.group === 'registros')
      expect(records).toHaveLength(5)
      expect(records[0].href).toBe('/manual/art-0')
      const all = items.find((i) => i.id === 'manual.all')
      expect(all.group).toBe('ir_a')
      expect(all.href).toBe('/manual?q=garant')
      expect(items.some((i) => i.id === 'manual.categoria.Garantías')).toBe(
        true,
      )
      // Readers get no «Nuevo artículo».
      expect(items.some((i) => i.group === 'acciones')).toBe(false)
    })

    it('editors get «Nuevo artículo»; off module answers nothing', async () => {
      const api = vi.fn().mockResolvedValue({ rows: [], categories: [] })
      const editor = createManualProvider({
        boot: { value: boot({ manual: on({ read: true, write: true }) }) },
        api,
      })
      const items = await editor.search(
        { kind: 'text', text: 'nuevo art', scope: 'all' },
        new AbortController().signal,
      )
      expect(items.find((i) => i.group === 'acciones')?.href).toBe(
        '/manual/nuevo',
      )
      const off = createManualProvider({
        boot: { value: boot({ manual: { enabled: false } }) },
        api,
      })
      expect(
        await off.search(
          { kind: 'text', text: 'x', scope: 'all' },
          new AbortController().signal,
        ),
      ).toEqual([])
      expect(
        await editor.search(
          { kind: 'empty', text: '', scope: 'all' },
          new AbortController().signal,
        ),
      ).toEqual([])
    })
  })

  describe('article body in the browser', () => {
    it('cleans the served body once more before rendering', async () => {
      const { articleHtml } = await import('../../src/utils/manualHtml.js')
      const html = articleHtml(
        '<p>Cuenta</p><img src="x" onerror="alert(1)"><script>alert(2)</script>' +
          '<a href="javascript:alert(3)">tres</a>' +
          '<p style="background-image:url(https://evil.invalid/t.png)">cuatro</p>' +
          '<a href="https://example.com" target="_blank">cinco</a>',
      )
      expect(html).toContain('Cuenta')
      expect(html).not.toMatch(/onerror|<script|alert\(2\)|javascript:|url\(/i)
      expect(html).toMatch(
        /<a href="https:\/\/example.com" target="_blank" rel="noopener noreferrer">/,
      )
    })

    it('drops the review payloads: no redress classes, no same-origin /api/ requests', async () => {
      const { articleHtml } = await import('../../src/utils/manualHtml.js')
      const html = articleHtml(
        '<a href="https://evil.example/login" class="fixed inset-0 z-50 opacity-0">seis</a>' +
          '<img src="/api/method/frappe.desk.form.assign_to.add?doctype=ToDo&name=x">' +
          '<img src="/API/method/logout"><img src="/./api/method/logout">' +
          '<img src="/%61pi/method/logout"><img src="//evil.example/x.png">' +
          '<img src="https://evil.example/pixel.png"><img src="/app/x.png">' +
          '<a href="/api/method/logout">ocho</a>' +
          '<a href="' +
          location.origin +
          '/api/method/logout">nueve</a>' +
          '<p id="navbar" style="position:fixed;inset:0;z-index:50;text-align:center">siete</p>' +
          '<img src="/private/files/mostrador.png?fid=abc"><img src="/files/logo.png">' +
          '<a href="/crm/garantias">diez</a>',
      )
      expect(html).not.toMatch(
        /\sclass=|\sid=|position|z-index|\/api\/|%61pi|evil\.example\/(x|pixel)|\/app\/x/i,
      )
      expect(html).toContain('text-align')
      expect(html).toContain('href="https://evil.example/login"')
      expect(html).toContain('src="/private/files/mostrador.png?fid=abc"')
      expect(html).toContain('src="/files/logo.png"')
      expect(html).toContain('href="/crm/garantias"')
    })
  })

  describe('review fix round 1 helpers', () => {
    it('?lugar= sends only a key the catalog knows (F2)', () => {
      const places = [{ key: 'garantias.nueva', action: 'Abrir garantía' }]
      expect(lugarOf({ lugar: 'garantias.nueva' }, places)).toMatchObject({
        key: 'garantias.nueva',
        send: 'garantias.nueva',
        unknown: false,
      })
      const moved = lugarOf({ lugar: 'caja.movida' }, places)
      expect(moved).toMatchObject({
        key: 'caja.movida',
        send: '',
        unknown: true,
      })
      expect(moved.place).toBeNull()
      expect(lugarOf({}, places)).toMatchObject({
        key: '',
        send: '',
        unknown: false,
      })
    })

    it('a retired article saves as «Guardar cambios», not a draft (F7)', () => {
      expect(saveLabel('Borrador')).toBe('Save draft')
      expect(saveLabel('Publicado')).toBe('Save changes')
      expect(saveLabel('Retirado')).toBe('Save changes')
      expect(savedNotice('Publicado')).toBe('Changes published.')
      expect(savedNotice('Retirado')).toBe('Changes saved.')
      expect(savedNotice('Borrador')).toBe('Draft saved.')
    })

    it('history names only the labelled fields (HIST-1)', () => {
      expect(
        historyLine({
          fields: ['audience', 'body', 'plain_text', 'template_key'],
        }),
      ).toBe('Changed: Who reads it, Article')
      expect(historyLine({ fields: [], created: true })).toBe(
        'Created the article',
      )
      expect(historyLine({ fields: ['plain_text'] })).not.toMatch(/plain_text/)
    })

    it('the editor always says which company the article is for (SCOPE-1)', () => {
      // A restricted editor with one company: no picker, «Para: A».
      const one = {
        companies: [],
        company_required: true,
        default_company: 'A',
      }
      expect(companyField(one, '')).toEqual({ options: null, label: 'A' })
      expect(newArticleCompany(one)).toBe('A')
      // An owner of two companies may still write for both.
      const owner = { companies: ['A', 'B'], company_required: false }
      expect(companyField(owner, '').options.map((o) => o.value)).toEqual([
        '',
        'A',
        'B',
      ])
      expect(newArticleCompany(owner)).toBe('')
      // A restricted editor of two (of three) companies picks one of them.
      const two = { companies: ['A', 'B'], company_required: true }
      expect(companyField(two, 'A').options.map((o) => o.value)).toEqual([
        'A',
        'B',
      ])
      // A single-company owner reads the shop's name.
      expect(companyField({ companies: [], company: 'Tienda' }, '')).toEqual({
        options: null,
        label: 'Tienda',
      })
    })

    it('the palette never asks for the editor counts (F3)', async () => {
      const api = vi.fn().mockResolvedValue({ rows: [], categories: [] })
      const provider = createManualProvider({
        boot: { value: boot({ manual: on({ read: true, write: true }) }) },
        api,
      })
      await provider.search(
        { kind: 'text', text: 'caja', scope: 'all' },
        new AbortController().signal,
      )
      expect(api).toHaveBeenCalledWith(
        'list_articles',
        expect.objectContaining({ q: 'caja', palette: 1 }),
      )
    })
  })

  describe('shop words in the catalog (COPY-1, design §2)', () => {
    it('every Spanish row of the manual says «manual de la tienda», never «manual» alone', () => {
      const root = path.resolve(__dirname, '../..')
      const sources = [
        'src/pages/Manual.vue',
        'src/pages/ManualArticulo.vue',
        'src/pages/ManualEditor.vue',
        'src/composables/useManual.js',
        'src/utils/manualPalette.js',
        ...fs
          .readdirSync(path.join(root, 'src/components/manual'))
          .map((file) => `src/components/manual/${file}`),
      ]
      const used = new Set()
      const call = /(?:__|\btr)\(\s*(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g
      for (const file of sources)
        for (const match of fs
          .readFileSync(path.join(root, file), 'utf8')
          .matchAll(call))
          used.add(match[2].replace(/\\'/g, "'"))
      const po = fs.readFileSync(path.join(root, '../crm/locale/es.po'), 'utf8')
      const rows = new Map()
      for (const block of po.split(/\n\n+/)) {
        const id = /^msgid "((?:[^"\\]|\\.)*)"/m.exec(block)
        const str = /^msgstr "((?:[^"\\]|\\.)*)"/m.exec(block)
        if (id && str) rows.set(id[1], str[1])
      }
      const bare = [...used]
        .filter((id) => rows.has(id))
        .map((id) => [id, rows.get(id)])
        // «manual de la tienda», «manual de tu tienda» or «Tu tienda … su manual» (design §2).
        .filter(
          ([, es]) =>
            /\bmanual\b/i.test(es) &&
            !/manual de (la|tu) tienda|tienda\b.*\bsu manual\b/i.test(es),
        )
      expect(bare).toEqual([])
      expect(rows.get('See all in the shop manual: «{0}»')).toBe(
        'Ver todo en el manual de la tienda: «{0}»',
      )
    })
  })

  describe('the way back', () => {
    it('names the shell module when the caller sent no label', () => {
      expect(backTarget({ return_to: '/crm/garantias' })).toMatchObject({
        to: '/crm/garantias',
        label: 'Garantías',
      })
      expect(
        backTarget({ return_to: '/crm/hoy', return_label: 'Mi día' }).label,
      ).toBe('Mi día')
      expect(backTarget({ return_to: 'https://evil.invalid/' })).toBeNull()
    })
  })

  describe('who changed an article', () => {
    it('names the person, and the built-in admin as «Sistema»', async () => {
      const { updatedLine, personName } = await import(
        '@/composables/useManual'
      )
      expect(personName('Ana López')).toBe('Ana López')
      expect(personName('Administrator')).toBe('System')
      expect(personName('Guest')).toBe('System')
      expect(personName('')).toBe('')
      const line = updatedLine(
        { modified: '2026-10-17 10:00:00', modified_by: 'Administrator' },
        'es-MX',
      )
      expect(line).toContain('System')
      expect(line).not.toContain('Administrator')
    })
  })
})

// Manual de la tienda, review fix round 1: the editor's leave guard after a new
// article's first save (F1) and the sheets' panel and history copy, mounted with a
// mocked doco.manual transport.
describe('manualEditor', () => {
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const Stub = (name) => defineComponent({ name, render: () => h('p', name) })

  const article = (extra = {}) => ({
    name: 'art1',
    title: 'Cierre de caja',
    category: '',
    summary: '',
    body: '<p>x</p>',
    status: 'Borrador',
    modified: '2026-10-14 10:00:00.000001',
    company: null,
    audience: [],
    place: null,
    history: [],
    can_edit: true,
    ...extra,
  })

  let app

  let root

  let answers

  beforeEach(() => {
    answers = {
      'crm.api.manual.get_capabilities': {
        enabled: true,
        capabilities: { read: true, write: true },
        places: [],
        companies: [],
      },
      'doco.manual.api.list_articles': { rows: [], categories: [] },
      'doco.manual.api.save_article': article(),
    }
    globalThis.fetch = vi.fn(async (url) => {
      const method = String(url).replace('/api/method/', '')
      return {
        ok: true,
        status: 200,
        json: async () => ({ message: answers[method] }),
      }
    })
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  async function mountEditor(start) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/manual', name: 'Manual', component: Stub('Manual') },
        { path: '/manual/nuevo', name: 'ManualNuevo', component: ManualEditor },
        {
          path: '/manual/:name/editar',
          name: 'ManualEditar',
          component: ManualEditor,
          props: true,
        },
        {
          path: '/manual/:name',
          name: 'ManualArticulo',
          component: Stub('Articulo'),
          props: true,
        },
      ],
    })
    router.push(start)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(RouterView) })
    app.use(router)
    app.config.globalProperties.__ = window.__ || globalThis.__
    app.mount(root)
    await flush()
    return router
  }

  function type(selector, value) {
    const input = root.querySelector(selector)
    input.value = value
    input.dispatchEvent(new Event('input'))
  }

  describe('editor leave guard (F1)', () => {
    it('still asks before leaving after a new article’s first save', async () => {
      const router = await mountEditor('/manual/nuevo')
      type('input[maxlength="140"]', 'Cierre de caja')
      await flush()
      root.querySelector('[data-testid="manual-save"]').click()
      await flush()
      expect(router.currentRoute.value.name).toBe('ManualEditar')
      expect(router.currentRoute.value.params.name).toBe('art1')
      // Typing after the first save, then leaving.
      type('input[maxlength="140"]', 'Cierre de caja (cambio)')
      await flush()
      window.confirm = vi.fn(() => false)
      await router.push('/manual')
      expect(window.confirm).toHaveBeenCalledTimes(1)
      expect(router.currentRoute.value.name).toBe('ManualEditar')
      // Saying yes leaves.
      window.confirm = vi.fn(() => true)
      await router.push('/manual')
      expect(router.currentRoute.value.name).toBe('Manual')
    })

    it('leaves without asking when nothing changed', async () => {
      const router = await mountEditor('/manual/nuevo')
      window.confirm = vi.fn(() => false)
      await router.push('/manual')
      expect(window.confirm).not.toHaveBeenCalled()
      expect(router.currentRoute.value.name).toBe('Manual')
    })
  })

  describe('history sheet (UX-1, F6, HIST-1)', () => {
    // The surface tokens frappe-ui's Tailwind preset actually generates.
    const surfaces = new Set(Object.keys(semanticColors.light.surface))

    async function mountSheet(history) {
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () => h(HistorySheet, { history, title: 'Cierre' }),
      })
      app.config.globalProperties.__ = window.__ || globalThis.__
      app.mount(root)
      await flush()
      return document.querySelector('[data-testid="manual-sheet"]')
    }

    it('the panel has a real background, says «last 10 changes» and no hidden field', async () => {
      const panel = await mountSheet([
        {
          who: 'Ana',
          when: '2026-10-14 10:00:00',
          fields: ['audience', 'body', 'plain_text'],
        },
      ])
      const backgrounds = [...panel.classList].filter((c) =>
        c.startsWith('bg-surface-'),
      )
      expect(backgrounds.length).toBeGreaterThan(0)
      for (const name of backgrounds)
        expect(surfaces.has(name.slice('bg-surface-'.length))).toBe(true)
      expect(panel.textContent).toMatch(/last 10 changes/)
      expect(panel.textContent).toContain('Who reads it')
      expect(panel.textContent).not.toContain('plain_text')
    })

    it('every manual component uses generated surface tokens only', () => {
      const dir = path.resolve(__dirname, '../../src/components/manual')
      const used = new Set()
      for (const file of fs.readdirSync(dir))
        for (const match of fs
          .readFileSync(path.join(dir, file), 'utf8')
          .matchAll(/\bbg-surface-([a-z0-9-]+)/g))
          used.add(match[1])
      expect([...used].filter((name) => !surfaces.has(name))).toEqual([])
    })
  })
})

// Manual de la tienda, lane 2 (D5, restore): an editor asks the team to read a
// published article and sees who read it; a reader closes the ask with «Leído»;
// an editor brings back an older version from the history sheet. Mounted with a
// mocked doco.manual transport that records each POST.
describe('manualReading', () => {
  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const Stub = (name) => defineComponent({ name, render: () => h('p', name) })

  const article = (extra = {}) => ({
    name: 'art1',
    title: 'Cierre de caja',
    category: 'Caja',
    summary: '',
    body: '<p>x</p>',
    status: 'Publicado',
    modified: '2026-10-25 10:00:00.000001',
    company: null,
    audience: [],
    place: null,
    history: [],
    can_edit: true,
    reading: { asked: false },
    readers: { asked: 0, read: 0, waiting: [] },
    ...extra,
  })

  let app

  let root

  let answers

  let failures

  let calls

  beforeEach(() => {
    calls = []
    failures = {}
    answers = { 'doco.manual.api.get_article': article() }
    globalThis.fetch = vi.fn(async (url, init) => {
      const method = String(url).replace('/api/method/', '')
      calls.push({ method, args: JSON.parse(init?.body || '{}') })
      if (failures[method]) {
        const fail = failures[method]
        return {
          ok: false,
          status: fail.status || 409,
          json: async () => fail.body || {},
        }
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ message: answers[method] }),
      }
    })
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  async function mountArticle() {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/manual', name: 'Manual', component: Stub('Manual') },
        {
          path: '/manual/:name/editar',
          name: 'ManualEditar',
          component: Stub('Editar'),
          props: true,
        },
        {
          path: '/manual/:name',
          name: 'ManualArticulo',
          component: ManualArticulo,
          props: true,
        },
      ],
    })
    router.push('/manual/art1')
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(RouterView) })
    app.use(router)
    app.config.globalProperties.__ = window.__ || globalThis.__
    app.mount(root)
    await flush()
  }

  const find = (id) => document.querySelector(`[data-testid="${id}"]`)

  const posted = (name) =>
    calls.filter((c) => c.method === `doco.manual.api.${name}`)

  describe('«Pedir que lo lean» (D5)', () => {
    it('an editor asks the team to read a published article and is told how many were asked', async () => {
      await mountArticle()
      answers['doco.manual.api.ask_to_read'] = {
        ...article({
          readers: { asked: 3, read: 0, waiting: ['Ana', 'Beto', 'Caro'] },
        }),
        asked_now: 3,
      }
      find('manual-ask-read').click()
      await flush()
      expect(posted('ask_to_read').at(-1).args).toEqual({ name: 'art1' })
      expect(find('manual-article-notice').textContent).toContain('3')
      expect(find('manual-readers').textContent).toContain('Read by 0 of 3')
      expect(find('manual-readers').textContent).toContain('Ana, Beto, Caro')
    })

    it('says so when everyone was already asked', async () => {
      await mountArticle()
      answers['doco.manual.api.ask_to_read'] = { ...article(), asked_now: 0 }
      find('manual-ask-read').click()
      await flush()
      expect(find('manual-article-notice').textContent).toMatch(/already/)
    })

    it('is only for an editor and only on a published article', async () => {
      answers['doco.manual.api.get_article'] = article({ status: 'Borrador' })
      await mountArticle()
      expect(find('manual-ask-read')).toBeNull()
      app.unmount()
      root.remove()
      answers['doco.manual.api.get_article'] = article({
        can_edit: false,
        readers: null,
      })
      await mountArticle()
      expect(find('manual-ask-read')).toBeNull()
      expect(find('manual-readers')).toBeNull()
    })

    it('the readers line counts who read it and names who is still waiting', () => {
      expect(readersLine({ asked: 0, read: 0, waiting: [] })).toBe('')
      expect(readersLine({ asked: 2, read: 2, waiting: [] })).toBe(
        'Read by 2 of 2',
      )
      expect(readersLine({ asked: 3, read: 1, waiting: ['Ana', 'Beto'] })).toBe(
        'Read by 1 of 3 · Waiting: Ana, Beto',
      )
    })
  })

  describe('«Leído» (D5)', () => {
    it('a reader who was asked taps «Read» and the ask goes away', async () => {
      answers['doco.manual.api.get_article'] = article({
        can_edit: false,
        readers: null,
        reading: { asked: true },
      })
      await mountArticle()
      expect(find('manual-read-ask')).not.toBeNull()
      answers['doco.manual.api.mark_read'] = article({
        can_edit: false,
        readers: null,
        reading: { asked: false },
      })
      find('manual-mark-read').click()
      await flush()
      expect(posted('mark_read').at(-1).args).toEqual({ name: 'art1' })
      expect(find('manual-read-ask')).toBeNull()
      expect(find('manual-article-notice')).not.toBeNull()
    })

    it('nobody asked: no banner', async () => {
      await mountArticle()
      expect(find('manual-read-ask')).toBeNull()
    })
  })

  describe('restore a version from the history (D4)', () => {
    const history = [
      { name: 'v3', who: 'Ana', when: '2026-10-25 09:00:00', fields: ['body'] },
      {
        name: 'v2',
        who: 'Ana',
        when: '2026-10-24 09:00:00',
        fields: ['title'],
      },
      { name: 'v1', who: 'Beto', when: '2026-10-23 09:00:00', created: true },
    ]

    it('every row but the newest can be restored; the restore is a new save', async () => {
      answers['doco.manual.api.get_article'] = article({ history })
      await mountArticle()
      find('manual-history').click()
      await flush()
      const buttons = document.querySelectorAll(
        '[data-testid="manual-restore"]',
      )
      expect(buttons.length).toBe(2)
      answers['doco.manual.api.restore_version'] = article({
        title: 'Cierre de caja (antes)',
        modified: '2026-10-25 11:00:00.000001',
      })
      buttons[0].click()
      await flush()
      const args = posted('restore_version').at(-1).args
      expect(args).toMatchObject({
        name: 'art1',
        version: 'v2',
        modified: '2026-10-25 10:00:00.000001',
      })
      expect(args.request_id).toBeTruthy()
      expect(find('manual-sheet')).toBeNull()
      expect(document.querySelector('h1').textContent).toContain('(antes)')
      expect(find('manual-article-notice').textContent).toMatch(/Restored/)
    })

    it('the sheet offers no restore unless the page allows it', async () => {
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () => h(HistorySheet, { history, title: 'Cierre' }),
      })
      app.config.globalProperties.__ = window.__ || globalThis.__
      app.mount(root)
      await flush()
      expect(find('manual-history-list')).not.toBeNull()
      expect(find('manual-restore')).toBeNull()
    })
  })

  describe('conflict wording on publish', () => {
    it('a 409 on «Publicar» says the article changed, not a purchase', async () => {
      answers['doco.manual.api.get_article'] = article({ status: 'Borrador' })
      failures['doco.manual.api.publish'] = {
        status: 409,
        body: {
          exc_type: 'TimestampMismatchError',
          _server_messages: JSON.stringify([
            JSON.stringify({
              message: 'El artículo cambió en otra ventana.',
            }),
          ]),
        },
      }
      await mountArticle()
      find('manual-publish').click()
      await flush()
      const alert = root.querySelector('[role="alert"]')
      expect(alert).not.toBeNull()
      expect(alert.textContent).toContain('Someone else changed this article')
      expect(alert.textContent).not.toContain('purchase')
    })

    it('each module names its own record on conflict and manual locale follows the shop', () => {
      const conflict = { status: 409, exc_type: 'TimestampMismatchError' }
      expect(baseProblemOf(conflict).title).toBe(
        'Someone else changed this record',
      )
      expect(manualProblemOf(conflict).title).toBe(
        'Someone else changed this article',
      )
      expect(boardProblemOf(conflict).title).toBe(
        'Someone else changed this board',
      )
      expect(sheetProblemOf(conflict).title).toBe(
        'Someone else changed this sheet',
      )
      expect(comprasProblemOf(conflict).title).toBe(
        'Someone else changed this purchase',
      )
      expect(cobranzaProblemOf(conflict).title).toBe(
        'Someone else is working on this invoice',
      )

      const prevCountry = window.country_code
      const prevLang = document.documentElement.lang
      try {
        window.country_code = 'MX'
        document.documentElement.lang = 'en-US'
        expect(manualLocale()).toBe('es-MX')
      } finally {
        window.country_code = prevCountry
        document.documentElement.lang = prevLang
      }
    })
  })
})

// Manual de la tienda «Empezar con plantillas»: the starter cards come grouped by
// category, in the server's order; «Elegir todas» / «Quitar todas» choose a whole
// group, and only the chosen keys are sent. Mounted with a mocked doco.manual
// transport that records each POST.
describe('manualTemplates', () => {
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const TEMPLATES = [
    {
      key: 'equipo.reglas_oro',
      title: 'Las 7 reglas de oro',
      summary: '',
      category: 'Empieza aquí',
    },
    {
      key: 'equipo.nunca',
      title: 'Lo que nunca se hace',
      summary: '',
      category: 'Empieza aquí',
    },
    {
      key: 'mostrador.mica',
      title: 'Poner una mica',
      summary: '',
      category: 'Mostrador',
    },
    {
      key: 'guia.etiquetas',
      title: 'Imprimir etiquetas',
      summary: '',
      category: 'Guías de Muelle',
    },
  ]

  let app

  let root

  let calls

  let done

  beforeEach(() => {
    calls = []
    done = vi.fn()
    globalThis.fetch = vi.fn(async (url, init) => {
      calls.push({
        method: String(url).replace('/api/method/', ''),
        args: JSON.parse(init?.body || '{}'),
      })
      return {
        ok: true,
        status: 200,
        json: async () => ({ message: { created: ['a'], existing: [] } }),
      }
    })
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () =>
        h(TemplatesSheet, { templates: TEMPLATES, boot: {}, onDone: done }),
    })
    app.config.globalProperties.__ = window.__ || globalThis.__
    app.mount(root)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  const groups = () =>
    [...document.querySelectorAll('[data-group]')].map((node) => ({
      name: node.getAttribute('data-group'),
      keys: [...node.querySelectorAll('[data-template]')].map((input) =>
        input.getAttribute('data-template'),
      ),
    }))

  const group = (name) => document.querySelector(`[data-group="${name}"]`)

  const chosen = () =>
    [...document.querySelectorAll('[data-template]')]
      .filter((input) => input.checked)
      .map((input) => input.getAttribute('data-template'))

  describe('Empezar con plantillas', () => {
    it('lists the cards by category in the server’s order', async () => {
      await flush()
      expect(groups()).toEqual([
        { name: 'Empieza aquí', keys: ['equipo.reglas_oro', 'equipo.nunca'] },
        { name: 'Mostrador', keys: ['mostrador.mica'] },
        { name: 'Guías de Muelle', keys: ['guia.etiquetas'] },
      ])
      expect(chosen()).toHaveLength(4)
    })

    it('a group button takes a whole category out and puts it back', async () => {
      await flush()
      const button = group('Empieza aquí').querySelector(
        '[data-testid="manual-templates-group"]',
      )
      button.click()
      await flush()
      expect(chosen()).toEqual(['mostrador.mica', 'guia.etiquetas'])
      button.click()
      await flush()
      expect(chosen()).toEqual(
        expect.arrayContaining(TEMPLATES.map((t) => t.key)),
      )
    })

    it('sends only the chosen keys', async () => {
      await flush()
      group('Empieza aquí')
        .querySelector('[data-testid="manual-templates-group"]')
        .click()
      await flush()
      document.querySelector('[data-testid="manual-templates-create"]').click()
      await flush()
      const call = calls.find(
        (c) => c.method === 'doco.manual.api.use_templates',
      )
      expect(call.args.keys).toEqual(['mostrador.mica', 'guia.etiquetas'])
      expect(done).toHaveBeenCalled()
    })
  })
})
