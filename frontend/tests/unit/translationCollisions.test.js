import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseAst } from 'vite'
import {
  FIRST_ROUTE,
  firstChunks,
  missingFirstRoute,
  stringLiterals,
} from '../../scripts/translation-keys.mjs'
import {
  afterWholeDictionary,
  applyNewer,
  dictionaryStore,
  FIRST_ROUTE_NAMES,
  fullSource,
  keptVersions,
  linkedVersion,
  loadWholeDictionary,
  MAX_WAIT_MS,
  mountWhenTranslated,
  translationsReady,
  whenWholeDictionary,
  wholeDictionaryFor,
} from '@/utils/translationsReady'
import { gateRoute } from '@/utils/crmCapabilities'
import {
  callEnd,
  missingKeys,
  translationCalls,
} from '../../scripts/verify-translation-keys.mjs'
import { createApp, h, nextTick, ref } from 'vue'
import { getConfig, setConfig } from 'frappe-ui'
import translationPlugin, {
  dictionaryRevision,
  noteMisses,
  takeMisses,
} from '@/translation'
import { translateSelectOptions } from '@/utils/fieldTransforms'
import {
  looksEnglish,
  parsePo,
  translationCalls as translationCalls2,
} from './helpers/spanishCopy.js'
import {
  listQzPrinters,
  printLabelPdfViaQz,
  QZ_UNAVAILABLE,
  QzError,
} from '@/services/doco/qzTray'
import {
  backendName,
  failedNote,
  fallbackNote,
} from '@/services/doco/printListener'
import { directProblem } from '@/composables/etiquetasDirecto'
import { liveCallStatus, statusLabelMap } from '@/utils/callStatus'
import { getCallLogDetail } from '@/utils/callLog'
import {
  communicationStatusLabel,
  slaBadge,
  slaListCell,
  slaOutcome,
  slaResponseLabel,
} from '@/utils/sla'
import {
  pageShortcuts,
  registerPageKeys,
  registerPageShortcuts,
  shellAssistant,
  shellCheatSheet,
  useShellKeyboard,
} from '@/composables/shellKeyboard'
import { PAGE_KEYS, useFormKeys, useListKeys } from '@/composables/pageKeys'
import { powerListPageKeys } from '@/utils/powerList'
import {
  otherRulesLine,
  problemOf,
  projectionLine,
} from '@/composables/useProductos'

const qz = vi.hoisted(() => ({
  websocket: {
    isActive: vi.fn(() => false),
    connect: vi.fn(async () => {
      throw new Error('refused')
    }),
    setClosedCallbacks: vi.fn(),
  },
  security: {
    setCertificatePromise: vi.fn(),
    setSignatureAlgorithm: vi.fn(),
    setSignaturePromise: vi.fn(),
  },
  printers: { find: vi.fn(async () => []) },
  configs: { create: vi.fn() },
  print: vi.fn(async () => {}),
}))

vi.mock('frappe-ui', async () => {
  const { getConfig, setConfig } = await import(
    '../../node_modules/frappe-ui/src/utils/config.ts'
  )
  const { dayjs, dayjsLocal } = await import(
    '../../node_modules/frappe-ui/src/utils/dayjs.ts'
  )
  return { getConfig, setConfig, dayjs, dayjsLocal, call: vi.fn(), toast: {} }
})

vi.mock('qz-tray', () => ({ default: qz }))

vi.mock('@/composables/useTimelinePreferences', () => ({
  timestampCell: vi.fn(),
}))

vi.mock('@/stores/meta', () => ({
  getMeta: () => ({
    getFormattedPercent: vi.fn(),
    getFormattedFloat: vi.fn(),
    getFormattedCurrency: vi.fn(),
  }),
}))

// Shell S1.4: one English msgid can need two Spanish words («Lines» is
// «Partidas» in Resultados and «Renglones» in Captura). Such calls carry a
// context: __('Lines', null, 'Captura') looks up «Lines:Captura» (Frappe's
// gettext key) and falls back to the bare msgid when es.po has no
// `msgctxt "Captura"` entry — silently showing the other word. So:
// 1. every literal context used in the frontend has its es.po entry;
// 2. the bare msgids known to collide keep the reviewed Spanish.
describe('translationCollisions', () => {
  const here = dirname(fileURLToPath(import.meta.url))

  const SRC = resolve(here, '../../src')

  const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')

  const unescape = (text) => text.replace(/\\(.)/g, '$1')

  const bare = new Map()

  const withContext = new Map()

  // Line by line: entries are not always separated by a blank line.
  const QUOTED = /^(msgctxt|msgid|msgstr) "((?:[^"\\]|\\.)*)"$/

  let entry = {}

  for (const line of po.split('\n')) {
    const m = line.match(QUOTED)
    if (!m) continue
    if (m[1] !== 'msgstr') {
      if (m[1] === 'msgctxt' || entry.done) entry = {}
      entry[m[1]] = unescape(m[2])
      continue
    }
    entry.done = true
    if (!entry.msgid) continue
    if (entry.msgctxt !== undefined)
      withContext.set(`${entry.msgid}:${entry.msgctxt}`, m[2])
    else bare.set(entry.msgid, m[2])
  }

  function files(dir) {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      if (statSync(path).isDirectory())
        return name === 'vendor' ? [] : files(path)
      return /\.(vue|js|ts|jsx)$/.test(name) ? [path] : []
    })
  }

  // __('Lines', null, 'Captura') and shellT-free calls with a literal context.
  const CALL =
    /\b__\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*(?:null|undefined|\[[^\]]*\]|[\w.$]+)\s*,\s*(['"])((?:\\.|(?!\3).)*)\3\s*\)/g

  describe('translation collisions (S1.4)', () => {
    it('every literal __() context has its msgctxt entry in es.po', () => {
      const missing = []
      for (const file of files(SRC)) {
        const src = readFileSync(file, 'utf8')
        for (const m of src.matchAll(CALL)) {
          const key = `${unescape(m[2])}:${unescape(m[4])}`
          if (!withContext.get(key))
            missing.push(`${relative(SRC, file)} → ${key}`)
        }
      }
      expect(missing).toEqual([])
    })

    it('msgids another app translates differently are never called bare', () => {
      // Frappe merges every app's catalog: a bare «Resume» became «Currículum».
      const ALWAYS_WITH_CONTEXT = ['Resume']
      // Archivos owns ConnectorCard; its context hunk is with ARC.
      const PENDING = new Set([
        'components/archivos/conectores/ConnectorCard.vue',
      ])
      const bareCalls = []
      for (const file of files(SRC)) {
        const path = relative(SRC, file)
        if (PENDING.has(path)) continue
        const src = readFileSync(file, 'utf8')
        for (const msgid of ALWAYS_WITH_CONTEXT)
          if (new RegExp(`\\b__\\(\\s*['"]${msgid}['"]\\s*\\)`).test(src))
            bareCalls.push(`${path} → ${msgid}`)
      }
      expect(bareCalls).toEqual([])
    })

    it('bare msgids that collide keep the reviewed Spanish', () => {
      // «Collapse» was «Colapso» (a breakdown) on the sidebar's toggle.
      expect(bare.get('Collapse')).toBe('Contraer')
      // «Resume» means «Reanudar» here, but other apps' catalogs answer the
      // bare msgid with «Currículum» at runtime: callers carry a context.
      expect(withContext.get('Resume:Commercial document')).toBe('Reanudar')
      expect(bare.get('Lines')).toBe('Partidas')
      expect(withContext.get('Lines:Captura')).toBe('Renglones')
      expect(withContext.get('Lines:Resultados')).toBe('Partidas')
      expect(withContext.get('Collapse:Bottom sheet')).toBe('Contraer')
    })
  })
})

// The build lists the strings it can translate (scripts/translation-keys.mjs) and
// the verifier fails the build when a __() key in the sources is not listed
// (scripts/verify-translation-keys.mjs). These pin both halves.
describe('translationKeys', () => {
  const messages = (source) =>
    translationCalls(source).keys.map((k) => k.message)

  describe('stringLiterals', () => {
    it('collects quoted and expression-free template strings, compiled templates included', () => {
      const code =
        'const a = "Hoy"; const b = \'Pendientes\'; const c = `Avisos`; const d = `${x} días`;' +
        ' function render(){ return _toDisplayString(_ctx.__("Guardar")) }'
      const literals = stringLiterals(parseAst(code))
      for (const key of ['Hoy', 'Pendientes', 'Avisos', ' días', 'Guardar']) {
        expect(literals.has(key)).toBe(true)
      }
      expect(literals.has('')).toBe(false)
    })

    it('reads every part of a template literal and nested strings', () => {
      const literals = stringLiterals(
        parseAst('f(`Total ${n} de ${g("Ventas")} hoy`, { label: "Cobrar" })'),
      )
      for (const key of ['Total ', ' de ', ' hoy', 'Ventas', 'Cobrar']) {
        expect(literals.has(key)).toBe(true)
      }
    })

    it('throws on code it cannot parse, so the plugin can report the module', () => {
      expect(() =>
        stringLiterals(parseAst('const a = "unterminated')),
      ).toThrow()
    })
  })

  describe('firstChunks', () => {
    const root = '/app/frontend'
    const chunk = (fileName, extra = {}) => ({
      type: 'chunk',
      fileName,
      imports: [],
      isEntry: false,
      facadeModuleId: null,
      ...extra,
    })
    const bundle = {
      'index.js': chunk('index.js', { isEntry: true, imports: ['vue.js'] }),
      'vue.js': chunk('vue.js'),
      'Hoy.js': chunk('Hoy.js', {
        facadeModuleId: `${root}/src/pages/Hoy.vue`,
        imports: ['HoySection.js', 'vue.js'],
      }),
      'HoySection.js': chunk('HoySection.js', { imports: ['shared.js'] }),
      'shared.js': chunk('shared.js'),
      'Deal360.js': chunk('Deal360.js', {
        facadeModuleId: `${root}/src/pages/Deal360.vue`,
        imports: ['shared.js', 'deal.js'],
      }),
      'deal.js': chunk('deal.js'),
      // A dynamic entry sharing its chunk has no facade module (MuelleShell).
      'Shell.js': chunk('Shell.js', {
        moduleIds: [
          `${root}/src/components/shell/ShellRail.vue`,
          `${root}/src/components/shell/MuelleShell.vue`,
        ],
      }),
      'style.css': { type: 'asset', fileName: 'style.css' },
    }

    it('is the entry, the first route chunks and what they import statically', () => {
      const files = firstChunks(bundle, root)
        .map((c) => c.fileName)
        .sort()
      expect(files).toEqual([
        'Hoy.js',
        'HoySection.js',
        'Shell.js',
        'index.js',
        'shared.js',
        'vue.js',
      ])
    })

    it('leaves out every other route, even one that shares a chunk', () => {
      const files = firstChunks(bundle, root).map((c) => c.fileName)
      expect(files).not.toContain('Deal360.js')
      expect(files).not.toContain('deal.js')
    })

    it('names the landing page and the shell', () => {
      expect(FIRST_ROUTE).toContain('src/pages/Hoy.vue')
      expect(FIRST_ROUTE).toContain('src/components/shell/MuelleShell.vue')
    })

    it('names the module of no chunk, so the build can fail on a rename', () => {
      const chunks = firstChunks(bundle, root)
      expect(
        missingFirstRoute(chunks, root, [
          'src/pages/Hoy.vue',
          'src/components/shell/MuelleShell.vue',
        ]),
      ).toEqual([])
      expect(
        missingFirstRoute(chunks, root, [
          'src/pages/Hoy.vue',
          'src/pages/HoyRenamed.vue',
        ]),
      ).toEqual(['src/pages/HoyRenamed.vue'])
    })
  })

  describe('the first route, named three times', () => {
    const frontend = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

    it('every FIRST_ROUTE module exists', () => {
      for (const path of FIRST_ROUTE)
        expect(existsSync(resolve(frontend, path)), path).toBe(true)
    })

    it('the route a worker lands on is one the first part covers', () => {
      expect(FIRST_ROUTE_NAMES.has('Home')).toBe(true)
      expect(FIRST_ROUTE_NAMES.has(gateRoute({ name: 'Home' }).name)).toBe(true)
    })

    it('crm.py links the first part on the landing paths only', () => {
      const source = readFileSync(
        resolve(frontend, '../crm/www/crm.py'),
        'utf8',
      )
      expect(source).toContain('FIRST_ROUTE_PATHS = ("/crm", "/crm/hoy")')
    })
  })

  describe('translationCalls', () => {
    it('reads every quoting style and the context argument', () => {
      const { keys } = translationCalls(
        `__('Save'); __("Open"); __(\`Close\`); __('Open', null, 'Compras'); globalThis.__('Member'); my__('Not a call')`,
      )
      expect(keys).toEqual([
        { message: 'Save', context: null },
        { message: 'Open', context: null },
        { message: 'Close', context: null },
        { message: 'Open', context: 'Compras' },
        { message: 'Member', context: null },
      ])
    })

    it('skips runtime messages and the empty string', () => {
      expect(messages("__(row.status); __(`${n} items`); __('')")).toEqual([])
    })

    it('ignores calls written in comments', () => {
      const source = [
        "// __('Line comment')",
        "/* __('Block comment') */",
        "<!-- __('Template comment') -->",
        'const accept = "image/*"; __(\'After glob\')',
        "const url = 'https://x'; __('After url')",
      ].join('\n')
      expect(messages(source)).toEqual(['After glob', 'After url'])
    })

    it('finds the end of a call past brackets and strings in its arguments', () => {
      const source = "__('Open', { a: [1, ')'], b: `}${f('(')}` }, 'Ctx') + x"
      expect(callEnd(source, 2)).toBe(source.length - 4)
      expect(translationCalls(source).keys).toEqual([
        { message: 'Open', context: 'Ctx' },
      ])
      expect(callEnd("__('never closed'", 2)).toBe(-1)
    })

    it('reads a call split over lines, as templates write them', () => {
      const { keys } = translationCalls(
        "{{\n  __(\n    'Pagar',\n    null,\n    'Cobranza',\n  )\n}}",
      )
      expect(keys).toEqual([{ message: 'Pagar', context: 'Cobranza' }])
    })

    it('falls back to the first token when the call is not plain JavaScript', () => {
      expect(messages("__('Typed' as string)")).toEqual(['Typed'])
    })
  })

  describe('missingKeys', () => {
    const sources = {
      'src/pages/Hoy.vue':
        "<template>{{ __('Hoy') }} {{ __('Abrir', null, 'Avisos') }}</template>",
      'src/utils/x.js': "__('Sin pendientes')",
      'node_modules/frappe-ui/x.js': "__('Library')",
      'src/style.css': "__('Not source')",
    }
    const read = (module) => sources[module] ?? null

    it('passes when every key and context is listed', () => {
      const listing = {
        modules: Object.keys(sources),
        literals: ['Hoy', 'Abrir', 'Avisos', 'Sin pendientes'],
      }
      expect(missingKeys(listing, read)).toEqual({
        missing: [],
        calls: 3,
        files: 2,
      })
    })

    it('fails when the build drops a key or a context', () => {
      const listing = {
        modules: Object.keys(sources),
        literals: ['Hoy', 'Abrir'],
      }
      expect(missingKeys(listing, read).missing).toEqual([
        { module: 'src/pages/Hoy.vue', key: 'Abrir:Avisos' },
        { module: 'src/utils/x.js', key: 'Sin pendientes' },
      ])
    })
  })
})

describe('translationsReady', () => {
  const SRC = '/api/method/crm.www.crm.translations?v=abc'

  function addScript(src = SRC) {
    const script = document.createElement('script')
    script.setAttribute('src', src)
    document.body.appendChild(script)
    return script
  }

  beforeEach(() => {
    vi.useFakeTimers()
    delete window.translated_messages
    delete window.translated_messages_first
    document.body.innerHTML = ''
  })

  afterEach(() => {
    vi.useRealTimers()
    delete window.translated_messages
    delete window.translated_messages_first
  })

  describe('the mount waits for the dictionary script', () => {
    it('nothing to wait for without the script on the page', () => {
      expect(translationsReady()).toBeNull()
    })

    it('nothing to wait for once the script has run', () => {
      addScript()
      window.translated_messages = { Hoy: 'Today' }
      expect(translationsReady()).toBeNull()
    })

    it('settles when the script runs', async () => {
      const script = addScript()
      const settled = vi.fn()
      const wait = translationsReady()
      wait.then(settled)
      await Promise.resolve()
      expect(settled).not.toHaveBeenCalled()
      script.dispatchEvent(new Event('load'))
      await wait
      expect(settled).toHaveBeenCalledOnce()
    })

    it('settles when the script fails: the shell shows, in the source language', async () => {
      const script = addScript()
      const wait = translationsReady()
      script.dispatchEvent(new Event('error'))
      await expect(wait).resolves.toBeUndefined()
    })

    it('never waits past the cap', async () => {
      addScript()
      const settled = vi.fn()
      translationsReady().then(settled)
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS - 1)
      expect(settled).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toHaveBeenCalledOnce()
    })

    it('mounts at once when there is nothing to wait for, after the script otherwise', async () => {
      const mount = vi.fn(() => 'app')
      expect(mountWhenTranslated(mount)).toBe('app')
      expect(mount).toHaveBeenCalledOnce()

      const script = addScript()
      const later = vi.fn()
      const result = mountWhenTranslated(later)
      expect(later).not.toHaveBeenCalled()
      script.dispatchEvent(new Event('load'))
      await result
      expect(later).toHaveBeenCalledOnce()
    })
  })

  const OLD = 'a'.repeat(16)

  const NEW = 'b'.repeat(16)

  const versioned = (version) =>
    `/api/method/crm.www.crm.translations?v=${version}`

  function fakeStore(entry, { failGet = false, failSet = false } = {}) {
    return {
      get: vi.fn(() =>
        failGet ? Promise.reject(new Error('no idb')) : Promise.resolve(entry),
      ),
      set: vi.fn(() =>
        failSet ? Promise.reject(new Error('quota')) : Promise.resolve(),
      ),
    }
  }

  // The script runs: it sets the global, then fires load.
  function run(script, messages) {
    window.translated_messages = messages
    script.dispatchEvent(new Event('load'))
  }

  describe('a dictionary this browser kept spares the wait after a deploy', () => {
    beforeEach(() => {
      vi.stubGlobal('requestIdleCallback', (fn) => setTimeout(fn, 0))
    })
    afterEach(() => vi.unstubAllGlobals())

    const fakeVersions = (noted = {}) => ({
      get: vi.fn((key) => noted[key] ?? null),
      set: vi.fn((key, version) => (noted[key] = version)),
    })
    const options = (store, onNewer = vi.fn(), versions = fakeVersions()) => ({
      store,
      onNewer,
      versions,
      lang: 'es-MX',
      site: 'tienda.example',
    })

    it('reads the version the page links, and only a built set', () => {
      addScript(versioned(NEW))
      expect(linkedVersion()).toBe(NEW)
      document.body.innerHTML = ''
      addScript(versioned(''))
      expect(linkedVersion()).toBe('')
      document.body.innerHTML = ''
      addScript(
        '/api/method/crm.www.crm.translations?v={{ translations_version }}',
      )
      expect(linkedVersion()).toBe('')
    })

    it('mounts at once with the kept one, repaints with the new one and keeps it', async () => {
      const script = addScript(versioned(NEW))
      const kept = { Hoy: 'Hoy (anterior)' }
      const store = fakeStore({ version: OLD, messages: kept })
      const opts = options(store)
      const mount = vi.fn()
      const result = mountWhenTranslated(mount, opts)
      await vi.advanceTimersByTimeAsync(0)
      expect(store.get).toHaveBeenCalledWith('tienda.example|es-MX')
      expect(mount).toHaveBeenCalledOnce()
      expect(window.translated_messages).toBe(kept)

      const fresh = { Hoy: 'Hoy' }
      run(script, fresh)
      await result
      expect(mount).toHaveBeenCalledOnce()
      expect(opts.onNewer).toHaveBeenCalledWith(fresh)
      await vi.advanceTimersByTimeAsync(0)
      expect(store.set).toHaveBeenCalledWith('tienda.example|es-MX', {
        version: NEW,
        messages: fresh,
      })
      expect(opts.versions.set).toHaveBeenCalledWith(
        'tienda.example|es-MX',
        NEW,
      )
    })

    it('the noted version is the linked one: IndexedDB is not read', async () => {
      const script = addScript(versioned(NEW))
      const store = fakeStore({ version: NEW, messages: { Hoy: 'Hoy' } })
      const versions = fakeVersions({ 'tienda.example|es-MX': NEW })
      const opts = options(store, vi.fn(), versions)
      const mount = vi.fn()
      const result = mountWhenTranslated(mount, opts)
      await vi.advanceTimersByTimeAsync(0)
      expect(store.get).not.toHaveBeenCalled()
      expect(mount).not.toHaveBeenCalled()
      run(script, { Hoy: 'Hoy' })
      await result
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).toHaveBeenCalledOnce()
      expect(opts.onNewer).not.toHaveBeenCalled()
      expect(store.set).not.toHaveBeenCalled()
    })

    it('an older noted version still reads the kept dictionary', async () => {
      addScript(versioned(NEW))
      const kept = { Hoy: 'Hoy (anterior)' }
      const store = fakeStore({ version: OLD, messages: kept })
      const versions = fakeVersions({ 'tienda.example|es-MX': OLD })
      const mount = vi.fn()
      mountWhenTranslated(mount, options(store, vi.fn(), versions))
      await vi.advanceTimersByTimeAsync(0)
      expect(store.get).toHaveBeenCalledOnce()
      expect(mount).toHaveBeenCalledOnce()
      expect(window.translated_messages).toBe(kept)
    })

    it('the version note lives in localStorage and never throws', () => {
      const memory = new Map()
      const storage = {
        getItem: (k) => memory.get(k) ?? null,
        setItem: (k, v) => memory.set(k, v),
      }
      const versions = keptVersions(storage)
      expect(versions.get('s|es')).toBeNull()
      versions.set('s|es', NEW)
      expect(versions.get('s|es')).toBe(NEW)
      const broken = keptVersions({
        getItem: () => {
          throw new Error('blocked')
        },
        setItem: () => {
          throw new Error('quota')
        },
      })
      expect(broken.get('s|es')).toBeNull()
      expect(() => broken.set('s|es', NEW)).not.toThrow()
      expect(keptVersions(undefined).get('s|es')).toBeNull()
    })

    it('the kept one is this version: no repaint and no write', async () => {
      const script = addScript(versioned(NEW))
      const store = fakeStore({ version: NEW, messages: { Hoy: 'Hoy' } })
      const opts = options(store)
      const mount = vi.fn()
      mountWhenTranslated(mount, opts)
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).toHaveBeenCalledOnce()
      run(script, { Hoy: 'Hoy' })
      await vi.advanceTimersByTimeAsync(0)
      expect(opts.onNewer).not.toHaveBeenCalled()
      expect(store.set).not.toHaveBeenCalled()
    })

    it('nothing kept: waits for the script, then keeps it for the next load', async () => {
      const script = addScript(versioned(NEW))
      const store = fakeStore(null)
      const opts = options(store)
      const mount = vi.fn()
      const result = mountWhenTranslated(mount, opts)
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).not.toHaveBeenCalled()
      const fresh = { Hoy: 'Hoy' }
      run(script, fresh)
      await result
      expect(mount).toHaveBeenCalledOnce()
      expect(opts.onNewer).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(0)
      expect(store.set).toHaveBeenCalledWith('tienda.example|es-MX', {
        version: NEW,
        messages: fresh,
      })
    })

    it('the script before the kept one: it wins and nothing repaints', async () => {
      const script = addScript(versioned(NEW))
      let answer
      const store = {
        get: vi.fn(() => new Promise((resolve) => (answer = resolve))),
        set: vi.fn(() => Promise.resolve()),
      }
      const opts = options(store)
      const mount = vi.fn()
      const result = mountWhenTranslated(mount, opts)
      const fresh = { Hoy: 'Hoy' }
      run(script, fresh)
      await result
      answer({ version: OLD, messages: { Hoy: 'viejo' } })
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).toHaveBeenCalledOnce()
      expect(window.translated_messages).toBe(fresh)
      expect(opts.onNewer).not.toHaveBeenCalled()
    })

    it('a page without a built version neither reads nor keeps', async () => {
      const script = addScript(versioned(''))
      const store = fakeStore({ version: OLD, messages: { Hoy: 'viejo' } })
      const mount = vi.fn()
      const result = mountWhenTranslated(mount, options(store))
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).not.toHaveBeenCalled()
      run(script, { Hoy: 'Hoy' })
      await result
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).toHaveBeenCalledOnce()
      expect(store.get).not.toHaveBeenCalled()
      expect(store.set).not.toHaveBeenCalled()
    })

    it('a store that fails costs only the head start', async () => {
      const script = addScript(versioned(NEW))
      const store = fakeStore(null, { failGet: true, failSet: true })
      const mount = vi.fn()
      const result = mountWhenTranslated(mount, options(store))
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).not.toHaveBeenCalled()
      run(script, { Hoy: 'Hoy' })
      await result
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).toHaveBeenCalledOnce()
      expect(store.set).toHaveBeenCalledOnce()
    })

    it('ignores a kept entry that is not a built set', async () => {
      addScript(versioned(NEW))
      const store = fakeStore({ version: '', messages: { Hoy: 'viejo' } })
      const mount = vi.fn()
      mountWhenTranslated(mount, options(store))
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).not.toHaveBeenCalled()
      expect(window.translated_messages).toBeUndefined()
    })

    it('without IndexedDB the store refuses, and the page waits as before', async () => {
      await expect(dictionaryStore(undefined).get('x')).rejects.toThrow()
    })

    it('a mounted screen repaints in the newer words', async () => {
      setConfig('translatedMessages', { Today: 'Hoy (anterior)' })
      const root = document.createElement('div')
      document.body.appendChild(root)
      const app = createApp({ render: () => h('p', window.__('Today')) })
      app.use(translationPlugin)
      app.mount(root)
      expect(root.textContent).toBe('Hoy (anterior)')
      applyNewer({ Today: 'Hoy' })
      await nextTick()
      expect(root.textContent).toBe('Hoy')
      app.unmount()
    })

    it('a newer dictionary becomes the config and moves the revision renders read', () => {
      const before = dictionaryRevision.value
      const fresh = { Hoy: 'Hoy' }
      applyNewer(fresh)
      expect(getConfig('translatedMessages')).toBe(fresh)
      expect(dictionaryRevision.value).toBe(before + 1)
    })
  })

  const FIRST = 'c'.repeat(16)

  describe('the landing route mounts with the first part, the whole set follows', () => {
    beforeEach(() => {
      vi.stubGlobal('requestIdleCallback', (fn) => setTimeout(fn, 0))
    })
    afterEach(() => vi.unstubAllGlobals())

    // The page's script is the first part; data-full names the whole set.
    function addFirst(full = `v=${NEW}`) {
      const script = addScript(
        `/api/method/crm.www.crm.translations?part=first&v=${FIRST}`,
      )
      script.setAttribute('data-full', full)
      return script
    }
    function runFirst(script, messages) {
      window.translated_messages_first = messages
      script.dispatchEvent(new Event('load'))
    }
    // loadScript stands in for the <script> the module appends.
    function fakeLoader() {
      const element = document.createElement('i')
      const loadScript = vi.fn(() => element)
      const run = (messages) => {
        window.translated_messages = messages
        element.dispatchEvent(new Event('load'))
      }
      return { loadScript, run, element }
    }
    const versionsNoting = (noted = {}) => ({
      get: vi.fn((key) => noted[key] ?? null),
      set: vi.fn((key, version) => (noted[key] = version)),
    })
    const opts = (extra = {}) => ({
      store: fakeStore(null),
      versions: versionsNoting(),
      onNewer: vi.fn(),
      lang: 'es-MX',
      site: 'tienda.example',
      ...extra,
    })

    it('reads the whole set from data-full, and only a versioned one', () => {
      addFirst()
      expect(fullSource()).toBe(`/api/method/crm.www.crm.translations?v=${NEW}`)
      expect(linkedVersion()).toBe(NEW)
      document.body.innerHTML = ''
      addFirst('{{ translations_full_query }}')
      expect(fullSource()).toBe('')
      expect(linkedVersion()).toBe('')
      document.body.innerHTML = ''
      addScript(versioned(NEW))
      expect(fullSource()).toBe('')
    })

    it('mounts with the first part and loads the whole set only when asked', async () => {
      const script = addFirst()
      const loader = fakeLoader()
      const o = opts({ loadScript: loader.loadScript })
      const mount = vi.fn()
      const result = mountWhenTranslated(mount, o)
      const first = { Hoy: 'Hoy' }
      runFirst(script, first)
      await result
      expect(mount).toHaveBeenCalledOnce()
      expect(window.translated_messages).toBe(first)
      expect(loader.loadScript).not.toHaveBeenCalled()

      const loading = loadWholeDictionary()
      expect(loader.loadScript).toHaveBeenCalledWith(
        `/api/method/crm.www.crm.translations?v=${NEW}`,
      )
      expect(loadWholeDictionary()).toBe(loading)
      const whole = { Hoy: 'Hoy', Tratos: 'Tratos' }
      loader.run(whole)
      await loading
      expect(o.onNewer).toHaveBeenCalledOnce()
      expect(o.onNewer.mock.calls[0][0]).toBe(whole)
      // The keys renders missed in the first part: the repaint needs one.
      expect(o.onNewer.mock.calls[0][1]).toBeInstanceOf(Set)
      await vi.advanceTimersByTimeAsync(0)
      expect(o.store.set).toHaveBeenCalledWith('tienda.example|es-MX', {
        version: NEW,
        messages: whole,
      })
      expect(loadWholeDictionary()).toBeNull()
    })

    it('a route the first part covers never waits; another waits for the whole set', async () => {
      const script = addFirst()
      const loader = fakeLoader()
      mountWhenTranslated(vi.fn(), opts({ loadScript: loader.loadScript }))
      runFirst(script, { Hoy: 'Hoy' })
      expect(wholeDictionaryFor({ name: 'Hoy' })).toBeUndefined()
      const guard = wholeDictionaryFor({ name: 'Deals' })
      expect(guard).toBeInstanceOf(Promise)
      expect(loader.loadScript).toHaveBeenCalledOnce()
      const settled = vi.fn()
      guard.then(settled)
      await Promise.resolve()
      expect(settled).not.toHaveBeenCalled()
      loader.run({ Hoy: 'Hoy', Tratos: 'Tratos' })
      await guard
      expect(settled).toHaveBeenCalledWith(undefined)
      expect(wholeDictionaryFor({ name: 'Deals' })).toBeUndefined()
    })

    it('a whole set that never arrives holds a navigation no longer than the cap', async () => {
      const script = addFirst()
      const loader = fakeLoader()
      mountWhenTranslated(vi.fn(), opts({ loadScript: loader.loadScript }))
      runFirst(script, { Hoy: 'Hoy' })
      const settled = vi.fn()
      wholeDictionaryFor({ name: 'Inbox' }).then(settled)
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS - 1)
      expect(settled).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toHaveBeenCalledOnce()
    })

    it('a kept whole set mounts at once and the first part does not replace it', async () => {
      const script = addFirst()
      const loader = fakeLoader()
      const kept = { Hoy: 'Hoy (anterior)', Tratos: 'Tratos' }
      const o = opts({
        loadScript: loader.loadScript,
        store: fakeStore({ version: OLD, messages: kept }),
      })
      const mount = vi.fn()
      mountWhenTranslated(mount, o)
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).toHaveBeenCalledOnce()
      runFirst(script, { Hoy: 'Hoy' })
      expect(window.translated_messages).toBe(kept)
      const whole = { Hoy: 'Hoy', Tratos: 'Tratos' }
      const loading = loadWholeDictionary()
      loader.run(whole)
      await loading
      expect(o.onNewer).toHaveBeenCalledWith(whole)
    })

    it('a kept set of this very version mounts and nothing repaints', async () => {
      const script = addFirst()
      const loader = fakeLoader()
      const kept = { Hoy: 'Hoy', Tratos: 'Tratos' }
      const o = opts({
        loadScript: loader.loadScript,
        store: fakeStore({ version: NEW, messages: kept }),
      })
      mountWhenTranslated(vi.fn(), o)
      await vi.advanceTimersByTimeAsync(0)
      runFirst(script, { Hoy: 'Hoy' })
      const loading = loadWholeDictionary()
      loader.run({ ...kept })
      await loading
      await vi.advanceTimersByTimeAsync(0)
      expect(o.onNewer).not.toHaveBeenCalled()
      expect(o.store.set).not.toHaveBeenCalled()
    })

    it('a first part that fails starts the whole set at once', async () => {
      const script = addFirst()
      const loader = fakeLoader()
      const mount = vi.fn()
      const result = mountWhenTranslated(
        mount,
        opts({ loadScript: loader.loadScript }),
      )
      script.dispatchEvent(new Event('error'))
      await result
      expect(mount).toHaveBeenCalledOnce()
      expect(loader.loadScript).toHaveBeenCalledOnce()
    })

    it('a first part that already ran is adopted without waiting, and the whole set follows', () => {
      addFirst()
      const first = { Hoy: 'Hoy' }
      window.translated_messages_first = first
      const loader = fakeLoader()
      const mount = vi.fn(() => 'app')
      expect(
        mountWhenTranslated(mount, opts({ loadScript: loader.loadScript })),
      ).toBe('app')
      expect(window.translated_messages).toBe(first)
      expect(wholeDictionaryFor({ name: 'Deals' })).toBeInstanceOf(Promise)
      expect(loader.loadScript).toHaveBeenCalledOnce()
    })

    it('a page with one script keeps the guard idle', () => {
      addScript(versioned(NEW))
      mountWhenTranslated(vi.fn(), opts())
      expect(wholeDictionaryFor({ name: 'Deals' })).toBeUndefined()
      expect(loadWholeDictionary()).toBeNull()
      expect(whenWholeDictionary()).toBeNull()
    })

    it('Home, which the router sends to Hoy, never waits', () => {
      const script = addFirst()
      mountWhenTranslated(
        vi.fn(),
        opts({ loadScript: fakeLoader().loadScript }),
      )
      runFirst(script, { Hoy: 'Hoy' })
      expect(FIRST_ROUTE_NAMES.has('Home')).toBe(true)
      expect(wholeDictionaryFor({ name: 'Home' })).toBeUndefined()
    })

    it('a sheet the first screen loads on a tap evaluates after the whole set', async () => {
      const script = addFirst()
      const loader = fakeLoader()
      mountWhenTranslated(vi.fn(), opts({ loadScript: loader.loadScript }))
      runFirst(script, { Hoy: 'Hoy' })
      const sheet = { default: 'ScanSheet' }
      const load = vi.fn(() => Promise.resolve(sheet))
      const opened = vi.fn()
      afterWholeDictionary(load)().then(opened)
      await vi.advanceTimersByTimeAsync(0)
      expect(loader.loadScript).toHaveBeenCalledOnce()
      expect(load).not.toHaveBeenCalled()
      loader.run({ Hoy: 'Hoy', 'Add product': 'Agregar producto' })
      await vi.advanceTimersByTimeAsync(0)
      expect(load).toHaveBeenCalledOnce()
      expect(opened).toHaveBeenCalledWith(sheet)
      // Once it is in, a sheet loads at once.
      const again = vi.fn(() => Promise.resolve(sheet))
      await afterWholeDictionary(again)()
      expect(again).toHaveBeenCalledOnce()
    })

    it('a sheet whose whole set never comes opens after the cap, in English', async () => {
      const script = addFirst()
      mountWhenTranslated(
        vi.fn(),
        opts({ loadScript: fakeLoader().loadScript }),
      )
      runFirst(script, { Hoy: 'Hoy' })
      const load = vi.fn(() => Promise.resolve({}))
      afterWholeDictionary(load)()
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS - 1)
      expect(load).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(load).toHaveBeenCalledOnce()
    })

    it('with a kept whole set shown, no route and no sheet waits for the new one', async () => {
      const script = addFirst()
      const loader = fakeLoader()
      mountWhenTranslated(
        vi.fn(),
        opts({
          loadScript: loader.loadScript,
          store: fakeStore({ version: OLD, messages: { Hoy: 'Hoy' } }),
        }),
      )
      await vi.advanceTimersByTimeAsync(0)
      runFirst(script, { Hoy: 'Hoy' })
      expect(wholeDictionaryFor({ name: 'Deals' })).toBeUndefined()
      expect(whenWholeDictionary()).toBeNull()
      const load = vi.fn(() => Promise.resolve({}))
      await afterWholeDictionary(load)()
      expect(load).toHaveBeenCalledOnce()
      expect(loader.loadScript).not.toHaveBeenCalled()
    })

    it('a kept whole set that answers after the first part mounted still replaces it', async () => {
      const script = addFirst()
      const loader = fakeLoader()
      let answer
      const kept = { Hoy: 'Hoy', Tratos: 'Tratos (anterior)' }
      const store = {
        get: vi.fn(() => new Promise((resolve) => (answer = resolve))),
        set: vi.fn(() => Promise.resolve()),
      }
      const o = opts({ loadScript: loader.loadScript, store })
      const mount = vi.fn()
      mountWhenTranslated(mount, o)
      runFirst(script, { Hoy: 'Hoy' })
      await vi.advanceTimersByTimeAsync(0)
      expect(mount).toHaveBeenCalledOnce()
      expect(whenWholeDictionary()).toBeInstanceOf(Promise)
      answer({ version: OLD, messages: kept })
      await vi.advanceTimersByTimeAsync(0)
      expect(window.translated_messages).toBe(kept)
      expect(o.onNewer.mock.calls[0][0]).toBe(kept)
      expect(whenWholeDictionary()).toBeNull()
      // The new set still replaces it when it arrives.
      const whole = { Hoy: 'Hoy', Tratos: 'Tratos' }
      const loading = loadWholeDictionary()
      loader.run(whole)
      await loading
      expect(o.onNewer).toHaveBeenLastCalledWith(whole)
    })
  })

  describe('the whole set repaints only what the first part missed', () => {
    const stub = { global: globalThis.__, window: window.__ }
    beforeEach(() => {
      const app = { config: { globalProperties: {} } }
      translationPlugin(app)
      globalThis.__ = window.__ = app.config.globalProperties.__
    })
    afterEach(() => {
      takeMisses()
      globalThis.__ = stub.global
      window.__ = stub.window
    })

    it('notes the keys a render does not find, with and without context', () => {
      setConfig('translatedMessages', {
        Hoy: 'Hoy',
        'Lines:Captura': 'Renglones',
      })
      noteMisses()
      window.__('Hoy')
      window.__('Lines', null, 'Captura')
      window.__('Mark done')
      window.__('Next', null, 'Pendientes')
      expect([...takeMisses()].sort()).toEqual([
        'Mark done',
        'Next',
        'Next:Pendientes',
      ])
      expect(takeMisses()).toBeNull()
    })

    it('skips the repaint when the whole set translates none of them', () => {
      const before = dictionaryRevision.value
      const whole = { Hoy: 'Hoy', Tratos: 'Tratos' }
      applyNewer(whole, new Set(['Acme SA de CV']))
      expect(getConfig('translatedMessages')).toBe(whole)
      expect(dictionaryRevision.value).toBe(before)
      applyNewer(whole, new Set())
      expect(dictionaryRevision.value).toBe(before)
    })

    it('repaints when the whole set translates one', () => {
      const before = dictionaryRevision.value
      applyNewer({ 'Mark done': 'Marcar hecho' }, new Set(['x', 'Mark done']))
      expect(dictionaryRevision.value).toBe(before + 1)
    })

    it('a table a module keeps translates when it renders', async () => {
      vi.doMock('@/stores/meta', () => ({ getMeta: () => ({}) }))
      vi.doMock('@/composables/useTimelinePreferences', () => ({
        timestampCell: () => '',
      }))
      vi.doMock('@/utils', () => ({ formatDate: (d) => d }))
      const { statusLabelMap } = await import('@/utils/callLog')
      setConfig('translatedMessages', {})
      expect(statusLabelMap['No Answer']).toBe('Missed Call')
      setConfig('translatedMessages', { 'Missed Call': 'Llamada perdida' })
      expect(statusLabelMap['No Answer']).toBe('Llamada perdida')
      expect(statusLabelMap.Busy).toBe('Declined')
      vi.doUnmock('@/stores/meta')
      vi.doUnmock('@/composables/useTimelinePreferences')
      vi.doUnmock('@/utils')
    })
  })
})

describe('translationsScript', () => {
  const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')

  const main = readFileSync(resolve(__dirname, '../../src/main.js'), 'utf8')

  describe('the language dictionary is its own script, loaded beside the app', () => {
    it('a classic deferred script fetches it from the whitelisted endpoint, versioned', () => {
      // The query is ?v=<payload hash> (crm/shell_dictionary.py), or on the
      // landing route ?part=first&v=<its hash> with data-full naming the whole
      // set (crm/www/crm.py): those URLs are immutable.
      expect(html).toMatch(
        /<script\s+defer\s+src="\/api\/method\/crm\.www\.crm\.translations\?\{\{ translations_query \}\}"\s+data-full="\{\{ translations_full_query \}\}"\s*><\/script>/,
      )
    })

    it('a route the first part does not cover waits for the whole set', () => {
      // beforeEach: the wait comes before the route's chunk loads and evaluates
      // (beforeResolve runs after it).
      expect(main).toMatch(/router\.beforeEach\(wholeDictionaryFor\)/)
      expect(main).not.toMatch(/router\.beforeResolve\(wholeDictionaryFor\)/)
      expect(
        main.indexOf('router.beforeEach(wholeDictionaryFor)'),
      ).toBeLessThan(main.indexOf('app.use(router)'))
      expect(main).toMatch(
        /router\.isReady\(\)\)\.then\(loadWhole, loadWhole\)/,
      )
    })

    it('it comes after the module entry, so the entry evaluates while it downloads', () => {
      const script = html.indexOf('crm.www.crm.translations')
      const entry = html.indexOf('src="/src/main.js"')
      expect(script).toBeGreaterThan(-1)
      expect(entry).toBeGreaterThan(-1)
      expect(script).toBeGreaterThan(entry)
    })

    it('the entry mounts only once the dictionary is in (App.vue reads it at setup)', () => {
      expect(main).toMatch(
        /mountWhenTranslated\(\(\) => app\.mount\('#app'\)\)/,
      )
      expect(main).not.toMatch(/^\s*app\.mount\('#app'\)/m)
    })
  })
})

// Select options are a doctype's English words (CRM Task status «Todo»): the
// form shows them in Spanish and still stores the option itself.
describe('translateSelectOptions', () => {
  const here = dirname(fileURLToPath(import.meta.url))

  const identity = globalThis.__

  const CATALOG = { Todo: 'Por hacer', Backlog: 'Sin planear', Low: 'Baja' }

  beforeEach(() => {
    globalThis.__ = (text) => CATALOG[text] || text
  })

  afterEach(() => {
    globalThis.__ = identity
  })

  describe('translateSelectOptions', () => {
    it('labels each option in Spanish and keeps the stored value', () => {
      expect(
        translateSelectOptions([
          { label: 'Backlog', value: 'Backlog' },
          { label: 'Todo', value: 'Todo' },
          { label: 'Hecho a mano', value: 'Hecho a mano' },
        ]),
      ).toEqual([
        { label: 'Sin planear', value: 'Backlog' },
        { label: 'Por hacer', value: 'Todo' },
        { label: 'Hecho a mano', value: 'Hecho a mano' },
      ])
    })
    it('keeps the blank option and plain strings selectable', () => {
      expect(translateSelectOptions([{ label: '', value: '' }, 'Low'])).toEqual(
        [
          { label: '', value: '' },
          { label: 'Baja', value: 'Low' },
        ],
      )
      expect(translateSelectOptions('Low\nHigh')).toBe('Low\nHigh')
    })
  })

  describe('CRM Task status catalog', () => {
    const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
    const entries = [
      ...po.matchAll(
        /^(msgctxt "(.*)"\n)?msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"/gm,
      ),
    ].map((m) => ({ context: m[2] || '', id: m[3], text: m[4] }))
    it('reads every task status in Spanish', () => {
      for (const status of [
        'Backlog',
        'Todo',
        'In Progress',
        'Done',
        'Canceled',
      ])
        expect(
          entries.find((e) => e.id === status && !e.context)?.text,
          status,
        ).toBeTruthy()
      expect(entries.find((e) => e.id === 'Todo' && !e.context).text).toBe(
        'Por hacer',
      )
    })
    it('no screen asks the catalog for the Spanish word «Todo» (all)', () => {
      const src = resolve(here, '../../src')
      const asking = readdirSync(src, { recursive: true })
        .filter((file) => /\.(vue|js|ts)$/.test(file))
        .filter((file) =>
          /__\(\s*['"]Todo['"]/.test(readFileSync(resolve(src, file), 'utf8')),
        )
      expect(asking).toEqual([])
      expect(
        entries.find((e) => e.id === 'All' && e.context === 'Workload')?.text,
      ).toBe('Todo')
    })
  })
})

// An es-MX tenant reads print failures, call states and SLA badges in
// Spanish: each word goes through the app's dictionary (here built from
// crm/locale/es.po, as the server ships it), and the files that showed English
// keep no raw English for a person to read.
describe('printCallSlaSpanish', () => {
  const here = dirname(fileURLToPath(import.meta.url))

  const SRC = resolve(here, '../../src')

  const catalog = parsePo(
    readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8'),
  )

  // translation.js over es.po: `message:context` first, then the bare message.
  function spanish(message, replace, context = null) {
    const text =
      (context && catalog.get(`${context}\u0004${message}`)) ||
      catalog.get(`\u0004${message}`) ||
      message
    return text.replace(/{(\d+)}/g, (match, n) =>
      replace?.[n] !== undefined ? replace[n] : match,
    )
  }

  const english = globalThis.__

  const sysdefaults = window.sysdefaults

  beforeAll(() => {
    globalThis.__ = spanish
    window.__ = spanish
    window.sysdefaults = {
      ...sysdefaults,
      date_format: 'dd-mm-yyyy',
      time_format: 'HH:mm:ss',
    }
  })

  afterAll(() => {
    globalThis.__ = english
    window.__ = english
    window.sysdefaults = sysdefaults
  })

  // ViewControls.applyFilter: a tap on a list cell filters by this value.
  const filterValue = (item) => item.name ?? item.label ?? item

  const QZ_CLOSED =
    'Muelle QZ no está abierto en este equipo. Ábrelo y vuelve a intentar.'

  describe('print failures', () => {
    it('say QZ is closed in Spanish and keep a code to classify', async () => {
      const error = await listQzPrinters().catch((e) => e)
      expect(error).toBeInstanceOf(QzError)
      expect(error.code).toBe(QZ_UNAVAILABLE)
      expect(error.message).toBe(QZ_CLOSED)
      expect(directProblem(error, 'M110S')).toContain(
        'Muelle QZ no está abierto en este equipo.',
      )
    })

    it('name what is missing before printing', async () => {
      await expect(
        printLabelPdfViaQz('', {
          printerName: 'M110S',
          widthMm: 1,
          heightMm: 1,
        }),
      ).rejects.toThrow('No hay nada que imprimir.')
      await expect(
        printLabelPdfViaQz('JVBERi0x', {
          printerName: '',
          widthMm: 1,
          heightMm: 1,
        }),
      ).rejects.toThrow(
        'No hay impresora elegida para Muelle QZ en este equipo.',
      )
    })

    it('leave a Spanish note on the print job when a backend fails', () => {
      expect(backendName('browser_normal')).toBe('el navegador')
      expect(
        fallbackNote(
          'browser_qz',
          new QzError(QZ_UNAVAILABLE),
          'browser_normal',
        ),
      ).toBe(
        'No se pudo imprimir con Muelle QZ: Muelle QZ no está abierto en este equipo. Ábrelo y vuelve a intentar. Se imprimió con el navegador.',
      )
      expect(
        failedNote(
          'browser_qz',
          new QzError('qz_no_printer'),
          'browser_normal',
          new Error('timeout'),
        ),
      ).toBe(
        'No se pudo imprimir con Muelle QZ: No hay impresora elegida para Muelle QZ en este equipo. Con el navegador tampoco: timeout',
      )
      // The browser's own wording for a dropped request is not a reason.
      expect(
        fallbackNote(
          'browser_qz',
          new TypeError('Failed to fetch'),
          'browser_normal',
        ),
      ).toBe(
        'No se pudo imprimir con Muelle QZ: Algo salió mal. Se imprimió con el navegador.',
      )
    })
  })

  describe('call states', () => {
    it('read as a call: sonando, contestada, en curso', () => {
      expect(statusLabelMap.Ringing).toBe('Sonando')
      expect(statusLabelMap.Completed).toBe('Contestada')
      expect(statusLabelMap['In Progress']).toBe('En curso')
      expect(statusLabelMap.Canceled).toBe('Cancelada')
      expect(statusLabelMap['No Answer']).toBe('Llamada perdida')
    })

    it('show the call log cells in Spanish and filter by the stored value', () => {
      const type = getCallLogDetail('type', { type: 'Incoming' })
      expect(type.label).toBe('Llamada entrante')
      expect(filterValue(type)).toBe('Incoming')
      expect(filterValue(getCallLogDetail('type', { type: 'Outgoing' }))).toBe(
        'Outgoing',
      )
      const status = getCallLogDetail('status', { status: 'Ringing' })
      expect(status.label).toBe('Sonando')
      expect(filterValue(status)).toBe('Ringing')
    })

    it("show the softphone's live line in Spanish", () => {
      expect(liveCallStatus('Calling...')).toBe('Llamando...')
      expect(liveCallStatus('In progress')).toBe('En curso')
      expect(liveCallStatus('No answer')).toBe('No contestó')
      expect(liveCallStatus('Call ended')).toBe('Llamada terminada')
      expect(liveCallStatus('Incoming call')).toBe('Llamada entrante')
      expect(liveCallStatus(undefined)).toBe('')
      expect(liveCallStatus('toString')).toBe('')
    })
  })

  describe('the SLA badge', () => {
    const NOW = new Date('2026-12-05T12:00:00')

    it('says a closed SLA was met or missed, and how long the answer took', () => {
      expect(slaOutcome('Fulfilled')).toBe('Cumplido')
      expect(slaOutcome('Failed')).toBe('Vencido')
      const met = {
        sla_status: 'Fulfilled',
        first_response_time: 3600,
        first_responded_on: '2026-12-05 10:00:00',
      }
      expect(slaBadge(met, { now: NOW, withTime: true })).toMatchObject({
        label: 'Cumplido en 1h 0m 0s',
        color: 'green',
      })
      expect(slaBadge(met, { now: NOW }).label).toBe('Cumplido')
      expect(
        slaBadge(
          { sla_status: 'Failed', first_response_time: 90 },
          { now: NOW, withTime: true },
        ),
      ).toMatchObject({ label: 'Vencido, respondido en 1m 30s', color: 'red' })
      expect(slaBadge({ sla_status: 'Failed' }, { now: NOW })).toMatchObject({
        label: 'Vencido',
        tooltip: 'Vencido',
      })
    })

    it('counts down to a due answer, in less than a minute either way', () => {
      const due = (seconds) => ({
        sla_status: 'First Response Due',
        response_by: new Date(NOW.getTime() + seconds * 1000).toISOString(),
      })
      expect(slaBadge(due(30), { now: NOW })).toMatchObject({
        label: 'En menos de un minuto',
        color: 'orange',
      })
      expect(slaBadge(due(-30), { now: NOW })).toMatchObject({
        label: 'Hace menos de un minuto',
        color: 'red',
      })
      expect(slaBadge({ sla_status: '' })).toBeNull()
    })

    describe('with the site and the worker in different timezones', () => {
      beforeAll(() => {
        setConfig('systemTimezone', 'America/Mexico_City')
        setConfig('localTimezone', 'America/Mazatlan')
      })
      afterAll(() => {
        setConfig('systemTimezone', null)
        setConfig('localTimezone', null)
      })

      // 10:30 in Mexico City is 16:30 UTC, 09:30 in Mazatlán.
      const AT_DEADLINE = new Date('2026-12-05T16:30:00Z')
      const ONE_HOUR_LATER = new Date('2026-12-05T17:30:00Z')
      const due = { sla_status: 'First Response Due' }

      it("reads the deadline in the site's timezone", () => {
        expect(
          slaBadge(
            { ...due, response_by: '2026-12-05 10:30:30' },
            { now: AT_DEADLINE },
          ),
        ).toMatchObject({ label: 'En menos de un minuto', color: 'orange' })
        const late = slaBadge(
          { ...due, response_by: '2026-12-05 10:30:00' },
          { now: ONE_HOUR_LATER },
        )
        expect(late.color).toBe('red')
        expect(late.label).not.toMatch(/menos de un minuto/)
      })
    })

    it('names the response and the conversation status', () => {
      expect(slaResponseLabel({})).toBe('Primera respuesta')
      expect(
        slaResponseLabel({
          sla_status: 'Rolling Response Due',
          first_responded_on: '2026-12-05 09:00:00',
          last_responded_on: '2026-12-05 11:00:00',
        }),
      ).toBe('Siguiente respuesta')
      expect(communicationStatusLabel('Open')).toBe('Abierta')
      expect(communicationStatusLabel('Replied')).toBe('Respondida')
      expect(communicationStatusLabel('Esperando cliente')).toBe(
        'Esperando cliente',
      )
    })
  })

  describe('the SLA list cell', () => {
    const NOW = new Date('2026-12-05T12:00:00')

    it('shows the words and filters by the stored status', () => {
      const failed = slaListCell(
        {
          sla_status: 'Failed',
          first_responded_on: '2026-12-05 10:00:00',
        },
        { now: NOW },
      )
      expect(failed).toMatchObject({ value: 'Vencido', color: 'red' })
      expect(filterValue(failed)).toBe('Failed')
      const met = slaListCell({ sla_status: 'Fulfilled' }, { now: NOW })
      expect(met).toMatchObject({ value: 'Cumplido', color: 'green' })
      expect(filterValue(met)).toBe('Fulfilled')
      const open = slaListCell(
        {
          sla_status: 'First Response Due',
          response_by: new Date(NOW.getTime() + 30_000).toISOString(),
        },
        { now: NOW },
      )
      expect(open.value).toBe('En menos de un minuto')
      expect(filterValue(open)).toBe('First Response Due')
      expect(slaListCell({})).toMatchObject({ value: '', color: 'orange' })
    })

    it('is what a tap on the Leads and Deals badge filters with', () => {
      const read = (path) => readFileSync(resolve(SRC, path), 'utf8')
      expect(read('components/ViewControls.vue')).toMatch(
        /let value = item\.name \?\? item\.label \?\? item/,
      )
    })
  })

  describe('the files that showed English', () => {
    const read = (path) => readFileSync(resolve(SRC, path), 'utf8')

    it('throw no raw English error a person can read', () => {
      // An Error built from a literal message or a template literal. silentPrint's
      // readiness checks fail inside the module (logged, then it prints anyway);
      // what silentPrint() itself rejects with reaches the print job.
      const silent = read('services/doco/silentPrint.ts')
      for (const [path, source] of [
        ['services/doco/qzTray.ts', read('services/doco/qzTray.ts')],
        [
          'services/doco/printListener.ts',
          read('services/doco/printListener.ts'),
        ],
        [
          'silentPrint()',
          silent.slice(silent.indexOf('export function silentPrint(')),
        ],
      ])
        expect(source.match(/new Error\(\s*['"`]/g), path).toBeNull()
      expect(silent).not.toMatch(/>Print view unavailable</)
    })

    it('translate a live call state and an SLA through their helpers', () => {
      expect(read('components/Telephony/ExotelCallUI.vue')).not.toMatch(
        /__\(callStatus\)/,
      )
      const sla = read('components/SLASection.vue')
      expect(sla).not.toMatch(/' in '/)
      expect(sla).not.toMatch(/__\(s\.(label|tooltipText)\)/)
      for (const page of ['pages/Deals.vue', 'pages/Leads.vue'])
        expect(read(page), page).toMatch(/slaListCell\(/)
      expect(read('components/Modals/CallLogDetailModal.vue')).not.toMatch(
        /' Call'|\? 'Lead' : 'Deal'/,
      )
    })

    it('give every word they translate a Spanish msgstr', () => {
      const missing = []
      for (const path of [
        'services/doco/qzTray.ts',
        'services/doco/printListener.ts',
        'services/doco/silentPrint.ts',
        'utils/callStatus.js',
        'utils/sla.js',
        'composables/push.js',
      ])
        for (const { msgid, context, template } of translationCalls2(
          read(path),
        ))
          if (
            !template &&
            looksEnglish(msgid) &&
            !catalog.get(`${context}\u0004${msgid}`) &&
            !catalog.get(`\u0004${msgid}`)
          )
            missing.push(`${path} → ${msgid}${context ? ` [${context}]` : ''}`)
      expect(missing).toEqual([])
    })
  })
})

// Keyboard standard H3b: every shell page answers exactly the list/form keys
// it declares, and the Alt+H sheet («En esta página») lists exactly those.
describe('pageKeys', () => {
  const LIST_FIXTURE = `
  <input data-list-search aria-label="Buscar" />
  <button id="elsewhere">Otra acción</button>
  <ul>
    ${[1, 2, 3, 4]
      .map(
        (n) => `<li data-key-row id="row${n}">
          <input type="checkbox" data-row-check aria-label="Seleccionar ${n}" />
          <a href="#r${n}" data-row-link>Registro ${n}</a>
          <button class="row-action">Llamar ${n}</button>
        </li>`,
      )
      .join('')}
  </ul>`

  let app, host, content, opened, spies

  const press = (init, target = document.activeElement || document.body) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    )

  const rowOf = () => document.activeElement?.closest?.('[data-key-row]')?.id

  const checked = () =>
    [...content.querySelectorAll('[data-row-check]')].map((c) => c.checked)

  function mountPage(register) {
    content = document.createElement('main')
    content.id = 'muelle-content'
    content.innerHTML = LIST_FIXTURE
    document.body.append(content)
    opened = []
    content.querySelectorAll('[data-row-link]').forEach((link) =>
      link.addEventListener('click', (event) => {
        event.preventDefault()
        opened.push(link.getAttribute('href'))
      }),
    )
    host = document.createElement('div')
    document.body.append(host)
    app = createApp({
      setup() {
        useShellKeyboard({
          openPalette: vi.fn(),
          openHelp: vi.fn(),
          modules: ref([]),
          router: { push: vi.fn() },
        })
        register()
        return () => h('span')
      },
    })
    app.mount(host)
  }

  beforeEach(() => {
    globalThis.__ = (text, args) =>
      args ? text.replace(/{(\d+)}/g, (_, i) => args[i]) : text
    spies = { create: vi.fn(), close: vi.fn(), edit: vi.fn() }
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    content?.remove()
  })

  // The page sheet rows (list/form keys) and «Crear», for a worker whose shell
  // has no module create target: only what the page answers. «[» (the rail) is
  // a shell row on every page.
  function sheetIds() {
    return shellCheatSheet({ shell: { create: false } })
      .flatMap((section) => section.rows.map((row) => row.id))
      .filter(
        (id) =>
          !['help', 'palette', 'records', 'sidebar', 'dialog.confirm'].includes(
            id,
          ),
      )
  }

  const isList = (page) => !['deal', 'documento', 'producto'].includes(page)

  describe('every page context: the sheet lists exactly the keys it answers', () => {
    for (const [page, ids] of Object.entries(PAGE_KEYS)) {
      it(`${page}: ${ids.join(' ')}`, async () => {
        mountPage(() => {
          if (!isList(page)) {
            useFormKeys({ page, edit: spies.edit, close: spies.close })
            return
          }
          useListKeys({
            page,
            search: ids.includes('search'),
            rows: ids.includes('row.next'),
            open: ids.includes('row.open'),
            select: ids.includes('select.toggle'),
            create: ids.includes('create') ? spies.create : undefined,
            close: ids.includes('close') ? spies.close : undefined,
          })
        })
        await nextTick()
        // Declared == answered == listed (Esc is a universal row on every page).
        expect([...pageShortcuts.value.ids].sort()).toEqual([...ids].sort())
        const listed = sheetIds()
        for (const id of ids) expect(listed).toContain(id)
        for (const id of listed)
          expect(id === 'close' || ids.includes(id)).toBe(true)

        // And each listed key does what its row says.
        if (ids.includes('search')) {
          press({ key: '/' }, document.body)
          expect(document.activeElement.matches('[data-list-search]')).toBe(
            true,
          )
          // `/` types inside the field; Ctrl+Shift+K works while typing.
          document.activeElement.blur()
          content.querySelector('#elsewhere').focus()
          press({ key: 'K', ctrlKey: true, shiftKey: true })
          expect(document.activeElement.matches('[data-list-search]')).toBe(
            true,
          )
          if (ids.includes('close'))
            spies.close.mockImplementationOnce(() => false)
          // Esc in the search hands the keyboard back to the list.
          press({ key: 'Escape' })
          expect(document.activeElement).toBe(document.body)
        }
        if (ids.includes('row.next')) {
          press({ key: 'j' }, document.body)
          expect(rowOf()).toBe('row1')
          press({ key: 'j' })
          press({ key: 'ArrowDown' })
          expect(rowOf()).toBe('row3')
          press({ key: 'k' })
          press({ key: 'ArrowUp' })
          expect(rowOf()).toBe('row1')
        }
        if (ids.includes('row.open')) {
          content.querySelector('#row2 [data-row-link]').focus()
          press({ key: 'Enter' })
          expect(opened).toEqual(['#r2'])
          // Enter on a row's own button keeps the button's meaning.
          content.querySelector('#row2 .row-action').focus()
          press({ key: 'Enter' })
          expect(opened).toEqual(['#r2'])
        }
        if (ids.includes('select.toggle')) {
          content.querySelector('#row1 [data-row-link]').focus()
          press({ key: 'x' })
          expect(checked()).toEqual([true, false, false, false])
          press({ key: 'j' })
          press({ key: 'j' })
          press({ key: 'X', shiftKey: true })
          expect(checked()).toEqual([true, true, true, false])
          press({ key: 'a', ctrlKey: true })
          expect(checked()).toEqual([true, true, true, true])
        }
        if (ids.includes('create')) {
          press({ key: 'c' }, document.body)
          expect(spies.create).toHaveBeenCalledTimes(1)
        }
        if (ids.includes('edit')) {
          press({ key: 'e' }, document.body)
          expect(spies.edit).toHaveBeenCalledTimes(1)
        }
        if (ids.includes('close')) {
          spies.close.mockClear()
          press({ key: 'Escape' }, document.body)
          expect(spies.close).toHaveBeenCalledTimes(1)
        }
        // Keys a page does not answer keep their native meaning.
        const keys = {
          'select.toggle': { key: 'x' },
          create: { key: 'c' },
          edit: { key: 'e' },
        }
        for (const [id, init] of Object.entries(keys)) {
          if (ids.includes(id)) continue
          const event = new KeyboardEvent('keydown', {
            bubbles: true,
            cancelable: true,
            ...init,
          })
          document.body.dispatchEvent(event)
          expect(event.defaultPrevented).toBe(false)
        }
      })
    }
  })

  describe('page keys and the shell', () => {
    it('a page refuses handlers that differ from its PAGE_KEYS row', () => {
      expect(() =>
        mountPage(() => useListKeys({ page: 'hoy', search: true, rows: true })),
      ).toThrow(/hoy answers/)
    })

    it('`when` keeps a key out of the sheet and unanswered while not allowed', async () => {
      const allowed = ref(false)
      mountPage(() =>
        useListKeys({
          page: 'pendientes',
          search: true,
          rows: true,
          open: true,
          create: spies.create,
          when: { create: () => allowed.value },
        }),
      )
      expect(pageShortcuts.value.ids).not.toContain('create')
      press({ key: 'c' }, document.body)
      expect(spies.create).not.toHaveBeenCalled()
      allowed.value = true
      expect(pageShortcuts.value.ids).toContain('create')
      expect(sheetIds()).toContain('create')
      press({ key: 'c' }, document.body)
      expect(spies.create).toHaveBeenCalledTimes(1)
    })

    it('no list key fires under a dialog, and leaving the page removes its rows', async () => {
      mountPage(() =>
        useListKeys({ page: 'avisos', search: true, rows: true, open: true }),
      )
      const dialog = document.createElement('div')
      dialog.setAttribute('aria-modal', 'true')
      document.body.append(dialog)
      press({ key: 'j' }, document.body)
      expect(rowOf()).toBeUndefined()
      dialog.remove()
      press({ key: 'j' }, document.body)
      expect(rowOf()).toBe('row1')
      app.unmount()
      app = null
      expect(pageShortcuts.value.ids).toEqual([])
    })

    it('back on the list, j starts at the row the worker opened', () => {
      mountPage(() =>
        useListKeys({ page: 'avisos', search: true, rows: true, open: true }),
      )
      content.querySelector('#row3').setAttribute('data-row-current', '')
      press({ key: 'j' }, document.body)
      expect(rowOf()).toBe('row3')
    })

    it('a power list answering its own keys is listed, never called by the shell', () => {
      // Cobranza/Compras/Gastos/Garantías: usePowerList keeps its own listener.
      const own = vi.fn()
      mountPage(() => registerPageShortcuts('list'))
      window.addEventListener('keydown', own)
      expect(pageShortcuts.value.contexts).toEqual(['list'])
      expect(sheetIds()).toContain('row.next')
      const event = new KeyboardEvent('keydown', {
        key: 'j',
        bubbles: true,
        cancelable: true,
      })
      document.body.dispatchEvent(event)
      expect(own).toHaveBeenCalledTimes(1)
      expect(event.defaultPrevented).toBe(false)
      expect(rowOf()).toBeUndefined()
      window.removeEventListener('keydown', own)
    })
  })

  describe('⌘J: the shell answers for the assistant', () => {
    afterEach(() => {
      shellAssistant.value = null
      document
        .querySelectorAll('[data-test-sheet]')
        .forEach((el) => el.remove())
    })
    const assistantRows = () =>
      shellCheatSheet({})
        .flatMap((section) => section.rows.map((row) => row.id))
        .filter((id) => id === 'assistant')

    it('opens it from anywhere, also while typing; Alt+H lists it only while it is on', () => {
      mountPage(() => {})
      expect(assistantRows()).toEqual([])
      const ctrlJ = { key: 'j', ctrlKey: true }
      press(ctrlJ, document.body) // off: nothing answers
      let open = false
      const toggle = vi.fn(() => (open = !open))
      shellAssistant.value = { isOpen: () => open, toggle }
      expect(assistantRows()).toEqual(['assistant'])
      content.querySelector('[data-list-search]').focus()
      press(ctrlJ)
      expect(toggle).toHaveBeenCalledTimes(1)
      expect(open).toBe(true)
      press(ctrlJ, document.body) // ⌘J again closes it
      expect(open).toBe(false)
    })

    it('over another sheet: that sheet closes (its own Esc) and the assistant opens', () => {
      mountPage(() => {})
      let open = false
      const toggle = vi.fn(() => (open = !open))
      shellAssistant.value = { isOpen: () => open, toggle }
      const sheet = document.createElement('div')
      sheet.setAttribute('aria-modal', 'true')
      sheet.setAttribute('data-test-sheet', '')
      const field = document.createElement('input')
      sheet.append(field)
      document.body.append(sheet)
      const escapes = vi.fn()
      sheet.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          escapes()
          sheet.remove()
        }
      })
      field.focus()
      press({ key: 'j', ctrlKey: true })
      expect(escapes).toHaveBeenCalledTimes(1)
      expect(open).toBe(true)
      // With the assistant's own sheet open, ⌘J only closes it.
      const own = document.createElement('div')
      own.setAttribute('aria-modal', 'true')
      own.setAttribute('data-shell-layer', 'assistant')
      own.setAttribute('data-test-sheet', '')
      document.body.append(own)
      press({ key: 'j', ctrlKey: true }, document.body)
      expect(open).toBe(false)
      expect(own.isConnected).toBe(true)
    })
  })

  describe('every shell page is wired to its PAGE_KEYS row', () => {
    const src = (file) =>
      readFileSync(resolve(__dirname, '../../src', file), 'utf8')
    const WIRING = {
      hoy: ['pages/Hoy.vue', 'components/hoy/HoyTask.vue'],
      contactos: ['pages/Contactos.vue'],
      ventas: ['pages/DealsView.vue'],
      deal: ['pages/Deal360.vue'],
      pendientes: [
        'pages/Pendientes.vue',
        'components/pendientes/PendienteRow.vue',
      ],
      archivos: [
        'pages/Archivos.vue',
        'components/archivos/ArchivosBrowser.vue',
      ],
      avisos: ['pages/Avisos.vue', 'components/avisos/AvisosList.vue'],
      workload: ['components/Workload/WorkloadQueue.vue'],
      inbox: ['components/doco/inbox/LegacyConversationQueue.vue'],
      'inbox-conversations': ['components/Inbox/ConversationQueue.vue'],
      documentos: ['pages/DocumentosList.vue'],
      documento: ['pages/DocumentoRecord.vue'],
      producto: ['pages/Producto.vue'],
    }
    it('lists every page once', () => {
      expect(Object.keys(WIRING).sort()).toEqual(Object.keys(PAGE_KEYS).sort())
    })
    for (const [page, files] of Object.entries(WIRING)) {
      it(`${page}: registers its row and marks what its keys need`, () => {
        const code = files.map(src).join('\n')
        expect(code).toContain(`page: '${page}'`)
        const ids = PAGE_KEYS[page]
        if (ids.includes('row.next')) expect(code).toContain('data-key-row')
        if (ids.includes('select.toggle'))
          expect(code).toContain('data-row-check')
        if (ids.includes('search')) expect(code).toContain('data-list-search')
        // No page keeps a keydown listener of its own for these keys.
        expect(code).not.toMatch(/addEventListener\('keydown'/)
      })
    }
    it('Agenda answers «c» through the shell and skips a key the shell took', () => {
      const code = src('pages/Agenda.vue')
      expect(code).toContain('registerPageKeys(')
      expect(code).toMatch(
        /function onKey\(event\) {\s*if \(\s*event\.defaultPrevented/,
      )
    })
    it('power lists keep their own listener and declare exactly what it answers', () => {
      for (const file of [
        'composables/usePowerList.js',
        'pages/Cobranza.vue',
      ]) {
        expect(src(file)).toMatch(/registerPageKeys\(\s*powerListPageKeys\(/)
        expect(src(file)).not.toContain("registerPageShortcuts('list'")
      }
      // usePowerList passes the page's bulk-action switch through.
      expect(src('composables/usePowerList.js')).toMatch(
        /powerListPageKeys\(\{\s*focusSearch,\s*selectable,/,
      )
    })
  })

  describe('power lists (Cobranza, Compras, Gastos, Garantías) in Alt+H', () => {
    it('list j/k/Enter, selection only with a bulk action, never Ctrl+Enter; the shell answers the search', async () => {
      const selectable = ref(true)
      const focusSearch = vi.fn(() =>
        content.querySelector('[data-list-search]').focus(),
      )
      mountPage(() =>
        registerPageKeys(
          powerListPageKeys({
            focusSearch,
            selectable: () => selectable.value,
            shortcuts: () => [
              {
                id: 'cobranza.pay',
                keys: ['$'],
                description: 'Record payment',
              },
            ],
          }),
        ),
      )
      await nextTick()
      expect([...pageShortcuts.value.ids].sort()).toEqual(
        [
          'row.next',
          'row.prev',
          'row.open',
          'search',
          'select.toggle',
          'select.range',
          'select.page',
        ].sort(),
      )
      const listed = sheetIds()
      expect(listed).not.toContain('row.split')
      expect(listed).toContain('cobranza.pay')
      selectable.value = false
      await nextTick()
      expect(sheetIds()).not.toContain('select.toggle')
      expect(sheetIds()).not.toContain('select.page')
      // Ctrl+Shift+K works while typing, as the sheet's «search» row says.
      const other = document.createElement('input')
      content.append(other)
      other.focus()
      press({ key: 'K', ctrlKey: true, shiftKey: true })
      expect(focusSearch).toHaveBeenCalledTimes(1)
      expect(document.activeElement.matches('[data-list-search]')).toBe(true)
    })

    it('a paused or guarded list lists and answers nothing', async () => {
      const focusSearch = vi.fn()
      mountPage(() =>
        registerPageKeys(
          powerListPageKeys({ focusSearch, enabled: () => false }),
        ),
      )
      await nextTick()
      expect(pageShortcuts.value.ids).toEqual([])
      press({ key: '/' }, document.body)
      expect(focusSearch).not.toHaveBeenCalled()
    })
  })
})

// The «Mínimos por tienda» lines read in Spanish as the catalog says them (the
// literal strings of the Productos pages are spanishCatalog.test.js's).
describe('productosSpanish', () => {
  const here = dirname(fileURLToPath(import.meta.url))

  const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')

  const spanish = new Map()

  for (const m of po.matchAll(
    /^(?:msgctxt "((?:[^"\\]|\\.)*)"\n)?msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)+)"/gm,
  )) {
    const key = `${m[1] || ''}\u0004${m[2].replace(/\\"/g, '"')}`
    spanish.set(key, m[3].replace(/\\"/g, '"'))
  }

  // As the shell translates (src/translation.js): the context's entry first,
  // then the plain one.
  function es(message, replace, context = null) {
    const found =
      (context && spanish.get(`${context}\u0004${message}`)) ||
      spanish.get(`\u0004${message}`) ||
      message
    return found.replace(/{(\d+)}/g, (match, n) =>
      replace?.[n] !== undefined ? replace[n] : match,
    )
  }

  const shell = globalThis.__

  afterEach(() => {
    globalThis.__ = shell
  })

  describe('Productos speaks Spanish', () => {
    it('says a store’s minimum, its projection and its other rules in Spanish', () => {
      globalThis.__ = es
      const centro = {
        warehouse: 'Centro - T',
        label: 'Centro',
        actual_qty: 2,
        projected_qty: 6,
        reorder_level: 5,
        reorder_qty: 10,
        request_type: 'Purchase',
        other_rows: [
          { request_type: 'Transfer', reorder_level: 3, reorder_qty: 6 },
        ],
      }
      expect(projectionLine(centro)).toBe(
        'Quedan 6 contando lo reservado y lo que viene en camino.',
      )
      expect(otherRulesLine(centro)).toBe(
        'Esta tienda también tiene otras reglas: Traslado (mín. 3, pedir 6).',
      )
      expect(
        otherRulesLine({
          other_rows: [
            { request_type: 'Purchase', reorder_level: 1, reorder_qty: 2 },
            {
              request_type: 'Material Issue',
              reorder_level: 1,
              reorder_qty: 2,
            },
            { request_type: 'Manufacture', reorder_level: 1, reorder_qty: 2 },
            {
              request_type: 'Customer Provided',
              reorder_level: 1,
              reorder_qty: 2,
            },
          ],
        }),
      ).toBe(
        'Esta tienda también tiene otras reglas: Compra (mín. 1, pedir 2), Salida de material (mín. 1, pedir 2), Fabricación (mín. 1, pedir 2), Customer Provided (mín. 1, pedir 2).',
      )
      // MinimoSheet: the story without the worker's own watch, and the
      // question before «Quitar mínimo» when other rules go with it.
      expect(
        es(
          'When there are fewer than {0} in {1}, I suggest ordering {2}. To get an alert, turn on «Alert me» in this store.',
          ['5', 'Centro', '10'],
          'Productos',
        ),
      ).toBe(
        'Cuando haya menos de 5 en Centro, sugiero pedir 10. Para que te avise, pon «Avísame» en esta tienda.',
      )
      expect(
        es(
          'Remove the minimum of {0}? These go too: {1}. I stop suggesting orders there.',
          ['Centro', 'Traslado (mín. 3, pedir 6)'],
          'Productos',
        ),
      ).toBe(
        '¿Quitar el mínimo de Centro? También se quitan: Traslado (mín. 3, pedir 6). Dejo de sugerir pedidos ahí.',
      )
      // A save whose answer never came.
      expect(problemOf({ offline: true, message: 'Sin conexión.' }).title).toBe(
        'No sabemos si se guardó',
      )
    })
  })
})
