import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { Button, Dialog } from 'frappe-ui'
import AboutModal from '@/components/Modals/AboutModal.vue'
import { afterFirstRoute } from '@/utils/prefetch'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ADMIN_SCREENS,
  chunkFor,
  currentFiles,
  DAILY_ROUTES,
  rangeMediaQueries,
  ROUTE_BUDGET,
  routeLoad,
} from '../../scripts/verify-bundle-budget.mjs'
import { recoverChunk, resetChunkRecoveryForTests } from '@/utils/silentUpdate'
import { _resetSignal, ahead, opensLater, withSignal } from '@/utils/signal'
import { refused } from '@/composables/muelleShell'
import {
  dayDiff,
  displayName,
  formatDate,
  formatDateTime,
  formatDue,
  formatMoney,
  formatMoneyCompact,
  formatQty,
  formatTime,
  initials,
  kindLabel,
  looksLikeId,
  parseServerDate,
  personName,
  relativeTime,
  statusLabel,
  statusTone,
  unitLabel,
} from '@/utils/display'
import { debounce, highlightSegments } from '@/utils/searchHighlight'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'Button',
    'Dialog',
    'call',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

describe('aboutModal', () => {
  // A `bare` Dialog renders no header and no X (frappe-ui 1.0.2); AboutModal has
  // to bring its own close control. GlobalModals mounts it on showAboutModal
  // (composables/modals.js), which no shell control sets, so this is the only
  // place the control is exercised.
  let app

  let root

  async function settle() {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
  })

  describe('AboutModal', () => {
    it('is bare and closes from its own labelled X', async () => {
      const show = ref(true)
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({
        render: () =>
          h(AboutModal, {
            modelValue: show.value,
            'onUpdate:modelValue': (v) => (show.value = v),
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.component('Button', Button)
      app.component('Dialog', Dialog)
      app.mount(root)
      await settle()
      const dialog = document.body.querySelector('[role="dialog"]')
      expect(dialog).toBeTruthy()
      expect(dialog.textContent).toContain('Built on Frappe CRM.')
      const closes = dialog.querySelectorAll('[aria-label="Close"]')
      expect(closes.length).toBe(1)
      closes[0].click()
      await settle()
      expect(show.value).toBe(false)
    })
  })
})

describe('afterFirstRoute', () => {
  // SPEC §4: warm-ups (icon sprite, form widgets, calling SDKs) never run during
  // the first route's load.
  afterEach(() => vi.useRealTimers())

  describe('afterFirstRoute', () => {
    it('waits for the first route, then the delay, then an idle slot', async () => {
      vi.useFakeTimers()
      let ready
      const router = { isReady: () => new Promise((r) => (ready = r)) }
      const work = vi.fn()
      afterFirstRoute(router, work, { delay: 1000 })
      await vi.advanceTimersByTimeAsync(5000)
      expect(work).not.toHaveBeenCalled()
      ready()
      await vi.advanceTimersByTimeAsync(999)
      expect(work).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(10000)
      expect(work).toHaveBeenCalledTimes(1)
    })

    it('still runs when the first navigation failed', async () => {
      vi.useFakeTimers()
      const work = vi.fn()
      afterFirstRoute(
        { isReady: () => Promise.reject(new Error('chunk')) },
        work,
        {
          delay: 10,
        },
      )
      await vi.advanceTimersByTimeAsync(10000)
      expect(work).toHaveBeenCalledTimes(1)
    })

    it('runs anyway when the first navigation never settles', async () => {
      vi.useFakeTimers()
      const work = vi.fn()
      afterFirstRoute({ isReady: () => new Promise(() => {}) }, work, {
        delay: 10,
        maxWait: 1000,
      })
      await vi.advanceTimersByTimeAsync(5000)
      expect(work).toHaveBeenCalledTimes(1)
    })
  })
})

describe('bundleBudget', () => {
  // SPEC §4: a daily route statically loads ≤ 60 scripts / ≤ 2.5 MB and never an
  // admin screen; the build (and CI's Production Build) fails otherwise.
  let dir

  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))

  function build(files) {
    dir = mkdtempSync(join(tmpdir(), 'crm-budget-'))
    mkdirSync(join(dir, 'assets'))
    for (const [name, source] of Object.entries(files))
      writeFileSync(join(dir, 'assets', name), source)
    return dir
  }

  describe('bundle budget', () => {
    it('follows static imports, not dynamic ones', () => {
      const out = build({
        'index-AAAAAAAA.js': 'import{a}from"./shared-BBBBBBBB.js";',
        'shared-BBBBBBBB.js': 'export const a=1',
        'Hoy-CCCCCCCC.js':
          'import"./shared-BBBBBBBB.js";const m=()=>import("./Forms-DDDDDDDD.js")',
        'Forms-DDDDDDDD.js': 'export default 1',
      })
      const load = routeLoad(
        out,
        'assets/index-AAAAAAAA.js',
        currentFiles(out),
        ['Hoy'],
      )
      expect(load.files.sort()).toEqual([
        'assets/Hoy-CCCCCCCC.js',
        'assets/index-AAAAAAAA.js',
        'assets/shared-BBBBBBBB.js',
      ])
      expect(load.admin).toEqual([])
    })

    it('names an admin screen pulled statically into a daily route', () => {
      const out = build({
        'index-AAAAAAAA.js': '',
        'Hoy-CCCCCCCC.js': 'import"./Forms-DDDDDDDD.js";',
        'Forms-DDDDDDDD.js': '',
        'FormsHelp-EEEEEEEE.js': '',
      })
      const load = routeLoad(
        out,
        'assets/index-AAAAAAAA.js',
        currentFiles(out),
        ['Hoy'],
      )
      expect(load.admin).toEqual(['assets/Forms-DDDDDDDD.js'])
      expect(chunkFor(currentFiles(out), 'Forms')).toBe(
        'assets/Forms-DDDDDDDD.js',
      )
    })

    it('only counts this build when old builds are kept beside it', () => {
      const out = build({ 'Hoy-OLDOLDOL.js': '', 'Hoy-NEWNEWNE.js': '' })
      writeFileSync(
        join(out, 'build-files.json'),
        JSON.stringify({ files: ['assets/Hoy-NEWNEWNE.js'] }),
      )
      expect(chunkFor(currentFiles(out), 'Hoy')).toBe('assets/Hoy-NEWNEWNE.js')
    })

    it('a renamed page fails loudly instead of passing unmeasured', () => {
      const out = build({ 'index-AAAAAAAA.js': '' })
      expect(() =>
        routeLoad(out, 'assets/index-AAAAAAAA.js', currentFiles(out), ['Hoy']),
      ).toThrow(/no chunk for Hoy/)
    })

    it('covers the daily routes with the SPEC budget', () => {
      expect(Object.keys(DAILY_ROUTES)).toEqual(
        expect.arrayContaining([
          '/crm/hoy',
          '/crm/deals',
          '/crm/inbox',
          '/crm/contactos',
          '/crm/prospectos',
          '/crm/documentos',
          '/crm/documentos/facturas',
        ]),
      )
      expect(ROUTE_BUDGET).toEqual({ files: 60, bytes: 2.5 * 1024 * 1024 })
      expect(ADMIN_SCREENS).toContain('FormBuilder')
    })
  })

  describe('browser floor', () => {
    it('flags media queries in range syntax', () => {
      const css =
        '@media (width>=640px){.sm\\:flex{display:flex}}' +
        '@media (640px<=width<=767px){.a{color:red}}' +
        '@media (height < 500px){.b{color:red}}'
      expect(rangeMediaQueries(css)).toEqual([
        '@media (width>=640px)',
        '@media (640px<=width<=767px)',
        '@media (height < 500px)',
      ])
    })

    it('passes min-width and max-width queries and child selectors', () => {
      const css =
        '@media (min-width:640px){.a>.b{display:flex}}' +
        '@media not all and (max-width:767px){.c>*{margin:0}}' +
        '.d>.e{color:red}'
      expect(rangeMediaQueries(css)).toEqual([])
    })
  })
})

describe('chunkRecovery', () => {
  // A chunk that vanished in a deploy: reload the same route when safe, else
  // tell the worker why their action did nothing (D5). Never a silent no-op.
  afterEach(() => resetChunkRecoveryForTests())

  // `outcome`: what the kit's watcher found (vendor/muelle-shell/live-sync).
  const watcher = (outcome) => ({ recoverChunk: vi.fn(async () => outcome) })
  let reachable = true
  beforeEach(() => {
    reachable = true
    _resetSignal()
    vi.stubGlobal('fetch', async () => {
      if (!reachable) throw new TypeError('Failed to fetch')
      return { status: 200 }
    })
  })
  afterEach(() => {
    _resetSignal()
    vi.unstubAllGlobals()
  })

  describe('recoverChunk', () => {
    it('reloads silently on the target route when the swap is safe', async () => {
      const w = watcher('reload')
      const notify = vi.fn()
      expect(await recoverChunk(w, '/crm/deals/D-1', { notify })).toBe('reload')
      expect(w.recoverChunk).toHaveBeenCalledWith('/crm/deals/D-1')
      expect(notify).not.toHaveBeenCalled()
      // the second report of the same failure does not restart anything
      expect(await recoverChunk(w, '/crm/deals', { notify })).toBe('reload')
      expect(w.recoverChunk).toHaveBeenCalledTimes(1)
    })

    it('offers «Recargar» on the same route when the swap is blocked', async () => {
      const w = watcher('later')
      const notify = vi.fn()
      expect(await recoverChunk(w, '/crm/deals?view=mine', { notify })).toBe(
        'prompt',
      )
      expect(notify).toHaveBeenCalledWith('/crm/deals?view=mine')
    })

    it('one failure reported twice prompts once, with the first target', async () => {
      const w = watcher('later')
      const notify = vi.fn()
      await Promise.all([
        recoverChunk(w, '/crm/deals/D-1', { notify }),
        recoverChunk(w, '/crm/deals', { notify }),
      ])
      await recoverChunk(w, '/crm/deals', { notify })
      expect(notify).toHaveBeenCalledTimes(1)
      expect(w.recoverChunk).toHaveBeenCalledTimes(1)
    })

    it('no signal under a browser that says it is online: says so, offers no reload, and opens the page when it returns', async () => {
      vi.useFakeTimers()
      const w = watcher('later')
      const [notify, offline, again] = [vi.fn(), vi.fn(), vi.fn()]
      reachable = false
      expect(navigator.onLine).toBe(true)
      expect(
        await recoverChunk(w, '/crm/deals', { notify, offline, again }),
      ).toBe('no-signal')
      expect(offline).toHaveBeenCalledTimes(1)
      expect(notify).not.toHaveBeenCalled()
      expect(w.recoverChunk).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(60000)
      expect(again).not.toHaveBeenCalled()
      reachable = true
      await vi.advanceTimersByTimeAsync(31000)
      expect(again).toHaveBeenCalledTimes(1)
      vi.useRealTimers()
    })

    it('a file loaded ahead of any press says nothing with no signal; one that was pressed for does', async () => {
      reachable = false
      const w = watcher('later')
      const offline = vi.fn()
      const failure = async (load) => {
        let failed
        await load(async () => {
          throw (failed = new TypeError('Failed to fetch'))
        })
        return failed
      }
      const early = await failure(ahead)
      const asked = { offline, pressed: true }
      await recoverChunk(w, '/crm/hoy', { ...asked, error: early })
      // nor does one the page loads by itself, with no press before it
      const own = await failure((load) => load().catch(() => {}))
      await recoverChunk(w, '/crm/hoy', { error: own, offline })
      expect(offline).not.toHaveBeenCalled()
      const pressed = await failure((load) => load().catch(() => {}))
      await recoverChunk(w, '/crm/hoy', { ...asked, error: pressed })
      expect(offline).toHaveBeenCalledTimes(1)
      expect(offline).toHaveBeenCalledWith(false)
      // told once: the browser's second report of the same failure adds nothing
      await recoverChunk(w, '/crm/hoy', { ...asked, error: pressed })
      expect(offline).toHaveBeenCalledTimes(1)
    })

    it('what was pressed with no signal opens by itself when it returns; a file the server lost still fails', async () => {
      vi.useFakeTimers()
      reachable = false
      const load = vi.fn(async () => {
        if (!reachable) throw new TypeError('Failed to fetch')
        return 'the sheet'
      })
      const opening = withSignal(load)()
      await vi.advanceTimersByTimeAsync(0)
      expect(opensLater()).toBe(true)
      reachable = true
      await vi.advanceTimersByTimeAsync(31000)
      expect(await opening).toBe('the sheet')
      expect(load).toHaveBeenCalledTimes(2)
      expect(opensLater()).toBe(false)
      vi.useRealTimers()
      const gone = vi.fn(async () => {
        throw new TypeError('404')
      })
      await expect(withSignal(gone)()).rejects.toThrow('404')
      expect(gone).toHaveBeenCalledTimes(2)
    })
  })

  describe('shell boot errors', () => {
    it('only a refusal counts as no permission; a deploy blip does not', () => {
      expect(refused({ status: 403 })).toBe(true)
      expect(refused({ exc_type: 'PermissionError' })).toBe(true)
      expect(refused({ status: 502 })).toBe(false)
      expect(refused(new TypeError('Failed to fetch'))).toBe(false)
    })
  })
})

// utils/display.js: what a worker reads instead of what the database stores
// (Shell SPEC §2.2.7): names not IDs, es-MX dates, units, money, statuses.
describe('display', () => {
  const NOW = new Date(2026, 9, 17, 12, 30)

  describe('looksLikeId', () => {
    it.each([
      'PUR-ORD-2026-00025',
      'ACC-PINV-2025-00016',
      'CRM-DEAL-2025-00086',
      'MAT-MR-2026-00005',
      'EMP-CKIN-11-2026-000017',
      'RO-00157',
      'MKCAMP-000003',
      'PRJ-0001',
      '8e5fb043-9d66-4f2a-9c1e-0123456789ab',
      'a1b2c3d4e5',
      'f3e8a90c12',
    ])('%s is an ID', (value) => expect(looksLikeId(value)).toBe(true))
    it.each([
      'XMovil',
      'AARON ENRIQUE TELEZ CHAVEZ',
      'Refacciones Ficticias S26',
      'Honor X6',
      'Pantalla',
      'IPHONE-13',
      'RTX-4090',
      'LOTE-2026',
      'COVID-19',
      '6691234567',
      'juanperez1',
      '',
    ])('%s is a name', (value) => expect(looksLikeId(value)).toBe(false))
  })

  describe('displayName', () => {
    it('uses the doctype name field before the ID', () => {
      expect(
        displayName(
          { name: 'PUR-ORD-2026-00025', supplier_name: 'CellCity' },
          'Purchase Order',
        ),
      ).toBe('CellCity')
      expect(
        displayName(
          { name: 'CRM-DEAL-2025-00086', organization: 'Taller Luna' },
          'CRM Deal',
        ),
      ).toBe('Taller Luna')
    })
    it('falls back to the kind word, never the ID or an email', () => {
      expect(displayName({ name: 'CRM-DEAL-2025-00086' }, 'CRM Deal')).toBe(
        'Trato',
      )
      expect(displayName({ name: 'x', title: 'jeydi@gmail.com' }, 'ToDo')).toBe(
        'x',
      )
      expect(displayName({ name: 'a1b2c3d4e5' })).toBe('Sin nombre')
      expect(
        displayName({ name: 'x', lead_name: '6691234567' }, 'CRM Lead'),
      ).toBe('6691234567')
      expect(displayName('RO-00157', 'Repair Order')).toBe('Reparación')
      expect(displayName('XMovil')).toBe('XMovil')
    })
    it('strips HTML from server text', () => {
      expect(
        displayName({ description: '<p>Llamar a  <b>Ana</b></p>' }, 'ToDo'),
      ).toBe('Llamar a Ana')
    })
    it('kindLabel names the doctype', () => {
      expect(kindLabel('Purchase Invoice')).toBe('Factura de proveedor')
      expect(kindLabel('Unknown')).toBe('')
    })
  })

  describe('personName', () => {
    it('prefers the known full name, never the email', () => {
      expect(
        personName('jeydici01@gmail.com', {
          'jeydici01@gmail.com': 'Jeydi Cruz',
        }),
      ).toBe('Jeydi Cruz')
      expect(personName('karla.martinez@doco.mx')).toBe('Karla Martinez')
      expect(personName('jeydici01@gmail.com')).toBe('Jeydici')
      expect(personName('Administrator')).toBe('Administrador')
    })
    it('initials', () => {
      expect(initials('Karla Martínez López')).toBe('KL')
      expect(initials('Aarón')).toBe('A')
      expect(initials('')).toBe('')
    })
  })

  describe('dates', () => {
    it('reads a date-only value as a local day, not UTC midnight', () => {
      const d = parseServerDate('2026-10-17')
      expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([
        2026, 9, 17,
      ])
    })
    it('reads a naive server timestamp, microseconds included', () => {
      const d = parseServerDate('2026-10-17 12:11:24.941958')
      expect([d.getHours(), d.getMinutes(), d.getSeconds()]).toEqual([
        12, 11, 24,
      ])
    })
    it('converts from the site zone when given', () => {
      const d = parseServerDate('2026-10-17 12:00:00', {
        timeZone: 'America/Mazatlan',
      })
      expect(d.toISOString()).toBe('2026-10-17T19:00:00.000Z')
    })
    it('formats days relative when close, short es-MX otherwise', () => {
      expect(formatDate('2026-10-17', { now: NOW })).toBe('hoy')
      expect(formatDate('2026-10-16', { now: NOW })).toBe('ayer')
      expect(formatDate('2026-10-18', { now: NOW })).toBe('mañana')
      expect(formatDate('2026-10-24', { now: NOW })).toBe('24 oct')
      expect(formatDate('2025-10-17', { now: NOW })).toBe('17 oct 2025')
      expect(formatDate('', { now: NOW })).toBe('')
    })
    it('never shows ISO or seconds', () => {
      expect(formatTime('2026-10-17 09:05:59')).toBe('09:05')
      expect(formatDateTime('2026-10-17 12:11:24.941958', { now: NOW })).toBe(
        'hoy 12:11',
      )
      expect(formatDateTime('2026-10-10 08:00:00', { now: NOW })).toMatch(
        /^10 oct 08:00$/,
      )
    })
    it('relativeTime', () => {
      const ago = (min) => new Date(NOW.getTime() - min * 60000)
      expect(relativeTime(ago(0), { now: NOW })).toBe('ahora')
      expect(relativeTime(ago(17), { now: NOW })).toBe('hace 17 min')
      expect(relativeTime(ago(180), { now: NOW })).toBe('hace 3 h')
      expect(relativeTime('2026-10-16 09:00:00', { now: NOW })).toBe('ayer')
      expect(relativeTime('2026-10-13', { now: NOW })).toBe('hace 4 días')
      expect(relativeTime('2026-10-20', { now: NOW })).toBe('en 3 días')
      expect(relativeTime('2026-08-01', { now: NOW })).toBe('1 ago')
    })
    it('formatDue marks overdue on the item', () => {
      expect(formatDue('2026-10-17', { now: NOW })).toEqual({
        label: 'Vence hoy',
        overdue: false,
        today: true,
      })
      expect(formatDue('2026-10-14', { now: NOW }).label).toBe(
        'Venció hace 3 días',
      )
      expect(formatDue('2026-10-14', { now: NOW }).overdue).toBe(true)
      expect(formatDue('2026-10-16', { now: NOW }).label).toBe('Venció ayer')
      expect(formatDue('2026-10-30', { now: NOW }).label).toBe('Vence 30 oct')
      expect(formatDue(null).label).toBe('')
      expect(dayDiff(new Date(2026, 9, 18, 0, 5), NOW)).toBe(1)
    })
  })

  describe('units and money', () => {
    it('never shows «Nos»', () => {
      expect(unitLabel('Nos')).toBe('pza')
      expect(unitLabel('Nos', 3)).toBe('pzas')
      expect(unitLabel('Unit', 1)).toBe('pza')
      expect(unitLabel('Box', 2)).toBe('cajas')
      expect(unitLabel('Kg', 2)).toBe('kg')
      expect(unitLabel('Rollo')).toBe('Rollo')
      expect(formatQty(3, 'Nos')).toBe('3 pzas')
      expect(formatQty(1.5, 'Kg')).toBe('1.5 kg')
    })
    it('money in es-MX', () => {
      expect(formatMoney(1400)).toBe('$1,400.00')
      expect(formatMoney(-743.8)).toBe('-$743.80')
      expect(formatMoney(1400, 'MXN', { decimals: 0 })).toBe('$1,400')
      expect(formatMoney(12, 'USD')).toBe('USD 12.00')
      expect(formatMoney(null)).toBe('—')
      expect(formatMoney('')).toBe('—')
      expect(formatMoneyCompact(1500)).toBe('$1,500')
      expect(formatMoneyCompact(69800)).toBe('$69.8 mil')
      expect(formatMoneyCompact(2300000)).toBe('$2.3 M')
      expect(formatMoneyCompact(999950)).toBe('$1 M')
      expect(formatMoney(-0.004)).toBe('$0.00')
    })
  })

  describe('status labels', () => {
    it('es-MX words with a tone', () => {
      expect(statusLabel('Completed')).toBe('Completada')
      expect(statusLabel('Overdue')).toBe('Vencida')
      expect(statusTone('Overdue')).toBe('danger')
      expect(statusLabel('Draft')).toBe('Borrador')
      expect(statusLabel('Paid')).toBe('Pagada')
      expect(statusLabel('To Receive and Bill')).toBe('Por recibir y facturar')
      expect(statusLabel('IN')).toBe('Entrada')
      expect(statusLabel('OUT')).toBe('Salida')
      expect(statusLabel('Partial Success')).toBe('Lista en parte')
    })
    it('depends on what it describes', () => {
      expect(statusLabel('Completed', 'call')).toBe('Contestada')
      expect(statusLabel('No Answer', 'call')).toBe('Sin respuesta')
      expect(statusLabel('Busy', 'call')).toBe('Ocupado')
      expect(statusLabel('Completed', 'campaign')).toBe('Terminada')
      expect(statusLabel('Draft', 'campaign')).toBe('Borrador')
    })
    it('passes unknown or Spanish values through', () => {
      expect(statusLabel('Negociación')).toBe('Negociación')
      expect(statusTone('Negociación')).toBe('neutral')
      expect(statusLabel('')).toBe('')
    })
  })
})

// GlobalSearch pure logic: the snippet-highlight splitter and the input debounce.
// Both are side-effect-free, so no module mocks / fresh-import dance is needed here.
describe('globalSearch', () => {
  describe('highlightSegments', () => {
    it('splits around the match and flags only the match segment', () => {
      const segs = highlightSegments('necesito una pantalla', 'pantalla')
      expect(segs).toEqual([
        { text: 'necesito una ', match: false },
        { text: 'pantalla', match: true },
      ])
    })

    it('is case-insensitive but preserves the ORIGINAL casing of the text', () => {
      const segs = highlightSegments('Cambio de PANTALLA hoy', 'pantalla')
      const match = segs.find((s) => s.match)
      expect(match.text).toBe('PANTALLA') // original case kept, not the query case
    })

    it('highlights every occurrence', () => {
      const segs = highlightSegments('abc abc abc', 'abc')
      expect(segs.filter((s) => s.match)).toHaveLength(3)
    })

    it('treats the query literally — regex metacharacters do not blow up', () => {
      const segs = highlightSegments('precio a.b final', 'a.b')
      expect(segs.some((s) => s.match && s.text === 'a.b')).toBe(true)
      // a literal-dot query must NOT match "axb" (proves it is not a RegExp)
      expect(highlightSegments('axb', 'a.b').some((s) => s.match)).toBe(false)
    })

    it('returns a single non-match segment when there is no query', () => {
      expect(highlightSegments('hola', '')).toEqual([
        { text: 'hola', match: false },
      ])
      expect(highlightSegments('hola', '   ')).toEqual([
        { text: 'hola', match: false },
      ])
    })

    it('returns a single non-match segment when the query is absent from the text', () => {
      expect(highlightSegments('hola mundo', 'zzz')).toEqual([
        { text: 'hola mundo', match: false },
      ])
    })

    it('returns [] for empty/nullish text', () => {
      expect(highlightSegments('', 'x')).toEqual([])
      expect(highlightSegments(null, 'x')).toEqual([])
      expect(highlightSegments(undefined, undefined)).toEqual([])
    })

    it('is lossless — joining segment text reconstructs the original', () => {
      const text = 'El cliente pidió una MICA y otra mica para su iphone'
      const joined = highlightSegments(text, 'mica')
        .map((s) => s.text)
        .join('')
      expect(joined).toBe(text)
    })
  })

  describe('debounce', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('coalesces a burst into a single trailing call', () => {
      const fn = vi.fn()
      const d = debounce(fn, 300)
      d()
      d()
      d()
      expect(fn).toHaveBeenCalledTimes(0)
      vi.advanceTimersByTime(299)
      expect(fn).toHaveBeenCalledTimes(0)
      vi.advanceTimersByTime(1)
      expect(fn).toHaveBeenCalledTimes(1)
    })

    it('invokes with the arguments of the LAST call in the burst', () => {
      const fn = vi.fn()
      const d = debounce(fn, 300)
      d('a')
      d('b')
      d('c')
      vi.advanceTimersByTime(300)
      expect(fn).toHaveBeenCalledWith('c')
      expect(fn).toHaveBeenCalledTimes(1)
    })

    it('cancel() drops a pending run', () => {
      const fn = vi.fn()
      const d = debounce(fn, 300)
      d('x')
      d.cancel()
      vi.advanceTimersByTime(1000)
      expect(fn).toHaveBeenCalledTimes(0)
    })

    it('fires again for a separate burst after the window', () => {
      const fn = vi.fn()
      const d = debounce(fn, 300)
      d('one')
      vi.advanceTimersByTime(300)
      d('two')
      vi.advanceTimersByTime(300)
      expect(fn).toHaveBeenCalledTimes(2)
      expect(fn).toHaveBeenNthCalledWith(1, 'one')
      expect(fn).toHaveBeenNthCalledWith(2, 'two')
    })
  })
})
