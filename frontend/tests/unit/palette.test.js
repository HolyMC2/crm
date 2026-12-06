import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  _resetPaletteReach,
  hasStoredReach,
  kindTerm,
  loadPaletteReach,
  namesIt,
  PALETTE_REACH_TTL_MS,
  REACH_FIT,
  reachRanked,
  reachRankedAs,
} from '@/utils/paletteReach'
import { parsePaletteQuery } from '@/vendor/muelle-shell/contracts'
import { calculate, createCalculatorProvider } from '@/utils/paletteCalc'
import {
  buildItems,
  fillHole,
  findHoles,
  matchTier,
  menuKeyAction,
  parseSlash,
  rankItems,
  slugify,
  stripSlash,
  templateLabel,
  textToHtml,
  useSlashMenu,
} from '@/composables/slashCommands'
import { createApp, h } from 'vue'
import SlashCommandMenu from '@/components/Composer/SlashCommandMenu.vue'
import { createValues, fold, parseQuickAdd } from '@/utils/quickAdd'
import {
  chipForIntent,
  INTENT_CHIPS,
  MIN_CONFIDENCE,
  passesConfidence,
} from '@/utils/intentActions'
import { readFileSync } from 'node:fs'
import {
  paramsProblem,
  parseParams,
  templateVarCount,
} from '@/utils/templateParams'

const state = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', () => ({ call: (...args) => state.call(...args) }))

// The palette reach's match rule (Shell E7, DE9): the closest name first,
// abbreviations, one slip forgiven when nothing answers as typed, and the
// copy this browser keeps between visits.
describe('paletteReach', () => {
  const types = [
    ['Bank Account', 'Cuenta bancaria'],
    ['Books Assistant Settings', 'Books Assistant Settings'],
    ['Employee', 'Empleado'],
    ['Employee Advance', 'Anticipo de empleado'],
    ['Employee Checkin', 'Registro de entrada del empleado'],
    ['Marital Status', 'Estado civil'],
    ['Brand', 'Marca'],
    ['Payment Entry', 'Pago contable'],
    ['Price List', 'Lista de precios'],
    ['Role Profile', 'Perfil de rol'],
    ['Sales Invoice', 'Factura de venta'],
    ['Shift & Attendance', 'Turnos y asistencia'],
    ['Stock Settings', 'Configuración de inventario'],
    ['Unemployment Claim', 'Solicitud de desempleo'],
  ].map(([doctype, label]) => ({ doctype, label }))

  let lists

  beforeEach(async () => {
    localStorage.clear()
    _resetPaletteReach()
    state.call.mockReset()
    state.call.mockResolvedValue({ lists: types, tags: ['urgente', 'vip'] })
    lists = (await loadPaletteReach()).lists
  })

  afterEach(() => localStorage.clear())

  const found = (text) =>
    reachRanked(lists, text).map(({ row, fit }) => [row.doctype, fit])

  const names = (text) => found(text).map(([doctype]) => doctype)

  describe('reachRanked: the closest name first', () => {
    it('the name itself, then the names it starts, then the ones that mention it', () => {
      expect(found('employee')).toEqual([
        ['Employee', REACH_FIT.exact],
        ['Employee Advance', REACH_FIT.start],
        ['Employee Checkin', REACH_FIT.start],
      ])
      expect(found('employ').at(-1)).toEqual([
        'Unemployment Claim',
        REACH_FIT.inside,
      ])
      // By the Spanish label too, accents aside; the label mentions it as a word.
      expect(found('empleado')).toEqual([
        ['Employee', REACH_FIT.exact],
        ['Employee Advance', REACH_FIT.words],
        ['Employee Checkin', REACH_FIT.words],
      ])
    })

    it('every word, in any order, each starting a word: «settings books», «sal inv»', () => {
      expect(found('settings books')).toEqual([
        ['Books Assistant Settings', REACH_FIT.words],
      ])
      expect(found('sal inv')).toEqual([['Sales Invoice', REACH_FIT.words]])
      expect(found('assistant')).toEqual([
        ['Books Assistant Settings', REACH_FIT.words],
      ])
      // Punctuation is not a word: «shift attendance» is the whole name.
      expect(found('shift attendance')).toEqual([
        ['Shift & Attendance', REACH_FIT.exact],
      ])
    })

    it('initials find the name: «bas», «si»', () => {
      expect(names('bas')).toEqual(['Books Assistant Settings'])
      expect(found('si')[0]).toEqual(['Sales Invoice', REACH_FIT.words])
      // Initials are the whole name's: «ba» is not Books Assistant Settings.
      expect(names('ba')).toEqual(['Bank Account'])
    })

    it('at the same fit the shortest name the term was found in leads', () => {
      expect(names('settings')).toEqual([
        'Stock Settings',
        'Books Assistant Settings',
      ])
    })
  })

  describe('reachRanked: an abbreviation spells the name word by word', () => {
    it('each piece is the start of its word or its consonants: «slsinv», «pymtent», «factven»', () => {
      for (const [typed, doctype] of [
        ['slsinv', 'Sales Invoice'],
        ['sinv', 'Sales Invoice'],
        ['salinv', 'Sales Invoice'],
        ['sls inv', 'Sales Invoice'],
        ['pymtent', 'Payment Entry'],
        ['stksett', 'Stock Settings'],
        ['basset', 'Books Assistant Settings'],
        ['empadv', 'Employee Advance'],
        // The Spanish label, without its «de».
        ['factven', 'Sales Invoice'],
        ['listprec', 'Price List'],
      ])
        expect(found(typed), typed).toEqual([[doctype, REACH_FIT.short]])
    })

    it('never letters that merely appear in order, a word left out, or a small word spelled', () => {
      // «emplado» has the letters of «empleado», not its start nor its
      // consonants: it is no abbreviation, only a slip away.
      expect(found('emplado').map(([, fit]) => fit)).toEqual([
        REACH_FIT.near,
        REACH_FIT.near,
        REACH_FIT.near,
      ])
      // Books Assistant Settings has three words: «bkset» names two.
      expect(found('bkset')).toEqual([])
      // «pedro» is not Pe(rfil) d(e) ro(l).
      expect(found('pedro')).toEqual([])
      // Under four letters only whole initials count.
      expect(found('sin')).toEqual([])
    })

    it('sits after every row that answers as typed and before a slip', () => {
      expect(REACH_FIT.inside).toBeLessThan(REACH_FIT.short)
      expect(REACH_FIT.short).toBeLessThan(REACH_FIT.near)
      expect(namesIt(REACH_FIT.short, 'slsinv')).toBe(false)
    })
  })

  describe('a last word that names the kind of row', () => {
    it('kindTerm takes it off: «customer list», «almacén árbol», «stock ledger report»', () => {
      expect(kindTerm('sales invoice list', 'list')).toBe('sales invoice')
      expect(kindTerm('factura de venta lista', 'list')).toBe(
        'factura de venta',
      )
      expect(kindTerm('Almacén Árbol', 'tree')).toBe('almacen')
      expect(kindTerm('stock ledger report', 'report')).toBe('stock ledger')
      expect(kindTerm('stock dashboard', 'dashboard')).toBe('stock')
      // The word alone, or another kind's word, is just the term.
      expect(kindTerm('list', 'list')).toBe('')
      expect(kindTerm('sales invoice list', 'report')).toBe('')
    })

    it('reachRankedAs keeps a name that ends in the word («Price List») and falls back to the rest', () => {
      const price = reachRankedAs(lists, 'price list', 'list')
      expect(price.term).toBe('price list')
      expect(price.found[0].row.doctype).toBe('Price List')
      const invoice = reachRankedAs(lists, 'sales invoice list', 'list')
      expect(invoice.term).toBe('sales invoice')
      expect(invoice.found.map(({ row }) => row.doctype)).toEqual([
        'Sales Invoice',
      ])
      expect(reachRankedAs(lists, 'zzz list', 'list').found).toEqual([])
    })
  })

  describe('the reach is kept in this browser between visits', () => {
    const now = 1_700_000_000_000
    const second = { lists: [{ doctype: 'Warehouse', label: 'Almacén' }] }

    it('a new page answers from the kept copy at once and reads again only when it is old', async () => {
      // beforeEach read it once and kept it.
      expect(state.call).toHaveBeenCalledTimes(1)
      expect(hasStoredReach()).toBe(true)
      _resetPaletteReach()
      state.call.mockClear()
      // Still fresh: no request at all.
      const kept = await loadPaletteReach()
      expect(kept.lists.map((row) => row.doctype)).toContain('Employee')
      expect(kept.tags.map((row) => row.tag)).toEqual(['urgente', 'vip'])
      expect(state.call).not.toHaveBeenCalled()
    })

    it('an old copy answers while the new read runs, then the new one does', async () => {
      _resetPaletteReach()
      state.call.mockClear()
      let arrive
      state.call.mockReturnValueOnce(
        new Promise((resolve) => {
          arrive = resolve
        }),
      )
      const later = Date.now() + PALETTE_REACH_TTL_MS + 1
      const old = await loadPaletteReach({ now: later })
      expect(old.lists.map((row) => row.doctype)).toContain('Employee')
      expect(state.call).toHaveBeenCalledTimes(1)
      // Another keystroke while it runs asks nothing more.
      await loadPaletteReach({ now: later + 50 })
      expect(state.call).toHaveBeenCalledTimes(1)
      arrive(second)
      await Promise.resolve()
      await Promise.resolve()
      const fresh = await loadPaletteReach({ now: later + 100 })
      expect(fresh.lists.map((row) => row.doctype)).toEqual(['Warehouse'])
      expect(state.call).toHaveBeenCalledTimes(1)
    })

    it('a failed read keeps what there is and the next search asks again', async () => {
      _resetPaletteReach()
      state.call.mockClear()
      state.call.mockRejectedValueOnce(new Error('offline'))
      const later = Date.now() + PALETTE_REACH_TTL_MS + 1
      const kept = await loadPaletteReach({ now: later })
      expect(kept.lists.length).toBeGreaterThan(0)
      await Promise.resolve()
      await Promise.resolve()
      state.call.mockResolvedValueOnce(second)
      await loadPaletteReach({ now: later + 10 })
      expect(state.call).toHaveBeenCalledTimes(2)
    })

    it('with nothing kept the search waits for the read; unreadable storage is no copy', async () => {
      localStorage.clear()
      _resetPaletteReach()
      expect(hasStoredReach()).toBe(false)
      state.call.mockClear()
      state.call.mockResolvedValueOnce(second)
      const read = await loadPaletteReach({ now })
      expect(read.lists.map((row) => row.doctype)).toEqual(['Warehouse'])
      localStorage.clear()
      _resetPaletteReach()
      for (const key of Object.keys(localStorage)) localStorage.removeItem(key)
      localStorage.setItem('muelle:palette-reach:junk', '{not json')
      expect(hasStoredReach()).toBe(false)
    })

    it('an empty query finds nothing', () => {
      expect(found('')).toEqual([])
      expect(found('   ')).toEqual([])
    })
  })

  describe('reachRanked: one slip forgiven when nothing answers as typed', () => {
    it('a letter missing, extra, wrong or swapped in a long word', () => {
      for (const typo of [
        'asistant', // missing
        'asssistant', // extra
        'assistent', // wrong
        'assitsant', // swapped
      ])
        expect(found(typo), typo).toEqual([
          ['Books Assistant Settings', REACH_FIT.near],
        ])
      expect(names('boks asistant')).toEqual(['Books Assistant Settings'])
      expect(names('slaes invoice')).toEqual(['Sales Invoice'])
      expect(names('setings stock')).toEqual(['Stock Settings'])
    })

    it('never when a row answers as typed', () => {
      // «marital» is there; «Marca» one slip from «marita» is not offered.
      expect(found('marital')).toEqual([['Marital Status', REACH_FIT.start]])
    })

    it('a short word is not guessed at: «maria» is a name, not «Marca» or «Marital»', () => {
      expect(found('maria')).toEqual([])
      expect(found('marka')).toEqual([])
      // With a long word to hold on to, a short one may slip too.
      expect(names('boks assistant')).toEqual(['Books Assistant Settings'])
    })

    it('never a slip in the first letter, nor in the last one typed', () => {
      expect(found('zettings')).toEqual([])
      // «employex» is «employe» plus a different ending, not a typo of Employee.
      expect(found('employex')).toEqual([])
      // Two slips are another word.
      expect(found('asistnat')).toEqual([])
    })
  })

  describe('namesIt: the term is the row’s name, or four letters of its start', () => {
    it('exact always; a start from four letters; never a mention', () => {
      expect(namesIt(REACH_FIT.exact, 'pos')).toBe(true)
      expect(namesIt(REACH_FIT.start, 'empl')).toBe(true)
      expect(namesIt(REACH_FIT.start, 'emp')).toBe(false)
      expect(namesIt(REACH_FIT.words, 'assistant')).toBe(false)
      expect(namesIt(REACH_FIT.inside, 'employ')).toBe(false)
      expect(namesIt(REACH_FIT.near, 'asistant')).toBe(false)
    })
  })
})

// The palette's calculator (the awesomebar's): what is a sum, and its result.
describe('paletteCalc', () => {
  beforeEach(() => {
    globalThis.__ = (text) => text
  })

  describe('calculate', () => {
    it.each([
      ['2+2', 4],
      ['1250*1.16', 1450],
      ['1,250.50 + 49.50', 1300],
      ['(100 + 20) / 4', 30],
      ['10 - 2 * 3', 4],
      ['-5 + 8', 3],
      ['2^10', 1024],
      ['2 x 3', 6],
      ['9 ÷ 3', 3],
      ['0.1 + 0.2', 0.3],
      ['=42', 42],
      ['= 3 * (2 + 1)', 9],
    ])('%s = %s', (text, value) => {
      expect(calculate(text)).toBe(value)
    })

    it('a percentage is hundredths, and of what came before when added or taken away', () => {
      expect(calculate('200 * 16%')).toBe(32)
      expect(calculate('1250 + 16%')).toBe(1450)
      expect(calculate('1000 - 10%')).toBe(900)
      expect(calculate('50%')).toBe(0.5)
      // A percentage inside a product is plain hundredths.
      expect(calculate('100 + 50% * 10')).toBe(105)
    })

    it.each([
      'juan',
      '42',
      '6691234567',
      '2026-11-10',
      '10/11/2026',
      'ACC-SINV-2026-00058',
      '1,25 + 3',
      '2 +',
      '(2 + 3',
      '5 / 0',
      '10 % 3',
      '',
      '+',
    ])('«%s» is not a sum', (text) => {
      expect(calculate(text)).toBeNull()
    })
  })

  describe('the calculator row', () => {
    const rows = (raw) =>
      createCalculatorProvider().search(parsePaletteQuery(raw))

    it('shows the result and copies it on ↵', async () => {
      expect(await rows('1250*1.16')).toEqual([
        {
          id: 'calculadora',
          group: 'acciones',
          title: '1250*1.16 = 1,450',
          subtitle: 'Copy the result',
          icon: 'lucide-calculator',
          action: 'copy',
          args: { text: '1450' },
          lead: true,
        },
      ])
      expect((await rows('=7/2'))[0].title).toBe('7/2 = 3.5')
    })

    it('a phone or a date typed in the palette is not worked out', async () => {
      expect(await rows('669-123-4567')).toEqual([])
      expect(await rows('2026-11-10')).toEqual([])
      expect(await rows('')).toEqual([])
      expect(await rows('pantalla 12')).toEqual([])
    })
  })
})

// `/` composer palette: root-token parsing, item building from the command
// catalog, ranking and the keyboard contract (Enter-to-send must survive
// whenever the menu is closed). Contract: docs/COMPOSER_COMMANDS.md.
describe('slashCommands', () => {
  const CATALOG = {
    channel: 'whatsapp',
    commands: [
      {
        key: 'cotizacion',
        aliases: ['cot', 'quote', 'quotation'],
        label: 'Enviar cotización',
        kind: 'document',
        doctype: 'Quotation',
        available: true,
        count: 2,
      },
      {
        key: 'pedido',
        aliases: ['ped', 'orden-venta', 'so'],
        label: 'Enviar orden de venta',
        kind: 'document',
        doctype: 'Sales Order',
        available: false,
        reason: 'Sin órdenes de venta en este trato',
        count: 0,
      },
      {
        key: 'reparacion',
        aliases: ['ord', 'ro', 'orden'],
        label: 'Enviar orden de reparación',
        kind: 'document',
        doctype: 'Repair Order',
        available: true,
        count: 1,
      },
      {
        key: 'adeudo',
        aliases: ['ade', 'saldo', 'deuda', 'debe'],
        label: 'Enviar adeudo',
        kind: 'document',
        doctype: 'Adeudo',
        available: true,
      },
      {
        key: 'plantilla',
        aliases: ['tpl', 'template'],
        label: 'Plantillas',
        kind: 'templates',
        available: true,
      },
      {
        key: 'guardar',
        aliases: ['save'],
        label: 'Guardar como plantilla',
        kind: 'save_template',
        available: true,
      },
    ],
    templates: [
      {
        id: 'CR-0001',
        kind: 'reply',
        title: 'Horario',
        shortcut: 'horario',
        channel: 'Any',
        body: 'Abrimos de 10 a 7, {{cliente}}',
      },
      {
        id: 'CR-0002',
        kind: 'reply',
        title: 'Solo correo',
        shortcut: 'correo',
        channel: 'Email',
        body: 'Te escribo por correo',
      },
      {
        id: 'welcome_msg',
        kind: 'whatsapp',
        title: 'welcome_msg',
        shortcut: '',
        body: 'Hola {{1}}',
      },
    ],
  }

  describe('parseSlash', () => {
    it('detects a root token while the caret is inside it', () => {
      expect(parseSlash('/cot', 4)).toEqual({ query: 'cot', start: 0, end: 4 })
      expect(parseSlash('/cot', 2)).toEqual({ query: 'cot', start: 0, end: 4 })
      expect(parseSlash('/', 1)).toEqual({ query: '', start: 0, end: 1 })
    })

    it('allows leading whitespace', () => {
      expect(parseSlash('  /ped', 6)).toEqual({
        query: 'ped',
        start: 2,
        end: 6,
      })
    })

    it('closes once the caret leaves the token', () => {
      expect(parseSlash('/cat fundas', 11)).toBeNull()
      expect(parseSlash('/cot', 0)).toBeNull()
    })

    it('ignores a slash that is not at the root', () => {
      expect(parseSlash('hola /cot', 9)).toBeNull()
      expect(parseSlash('', 0)).toBeNull()
      expect(parseSlash(null, 0)).toBeNull()
    })

    it('defaults the caret to the end of the text', () => {
      expect(parseSlash('/ade')?.query).toBe('ade')
    })

    it('stripSlash removes only the token', () => {
      const text = '/cat fundas rojas'
      expect(stripSlash(text, { start: 0, end: 4 })).toBe('fundas rojas')
      expect(stripSlash('/cot', parseSlash('/cot', 4))).toBe('')
    })
  })

  describe('slugify', () => {
    it('lowercases, strips accents and dashes the rest', () => {
      expect(slugify('Horario de Atención')).toBe('horario-de-atencion')
      expect(slugify('  ¡Promo 2x1!  ')).toBe('promo-2x1')
    })
  })

  describe('buildItems', () => {
    it('flattens commands, templates and quick replies with their types', () => {
      const items = buildItems(
        CATALOG,
        [{ label: 'Gracias', text: 'Gracias por tu compra' }],
        'whatsapp',
      )
      const byId = Object.fromEntries(items.map((i) => [i.id, i]))
      expect(byId['cmd:cotizacion']).toMatchObject({
        type: 'command',
        shortcut: 'cotizacion',
        available: true,
        payload: { kind: 'document', doctype: 'Quotation' },
      })
      expect(byId['cmd:cotizacion'].keywords).toContain('cot')
      expect(byId['cmd:pedido']).toMatchObject({
        available: false,
        reason: 'Sin órdenes de venta en este trato',
      })
      expect(byId['tpl:CR-0001']).toMatchObject({
        type: 'template',
        shortcut: 'horario',
      })
      expect(byId['meta:welcome_msg']).toMatchObject({
        type: 'meta',
        label: 'Welcome msg', // its stored name, read as words
      })
      expect(byId['quick:0']).toMatchObject({
        type: 'quick',
        payload: { text: 'Gracias por tu compra' },
      })
    })

    it('always includes /cat, even when the catalog failed', () => {
      const items = buildItems(
        null,
        [{ label: 'Hola', text: 'Hola!' }],
        'whatsapp',
      )
      expect(items.map((i) => i.id)).toEqual(['cmd:cat', 'quick:0'])
      expect(items[0]).toMatchObject({
        shortcut: 'cat',
        payload: { kind: 'catalog' },
      })
    })

    it('can leave /cat out (email)', () => {
      const items = buildItems(null, [], 'email', { catalogCommand: false })
      expect(items).toEqual([])
    })

    it('filters templates by channel; Meta templates only on WhatsApp', () => {
      const wa = buildItems(CATALOG, [], 'whatsapp').map((i) => i.id)
      expect(wa).toContain('tpl:CR-0001')
      expect(wa).not.toContain('tpl:CR-0002')
      const email = buildItems(CATALOG, [], 'email').map((i) => i.id)
      expect(email).toContain('tpl:CR-0002')
      expect(email).not.toContain('meta:welcome_msg')
      const msgr = buildItems(CATALOG, [], 'messenger').map((i) => i.id)
      expect(msgr).not.toContain('meta:welcome_msg')
    })

    it('drops a quick reply whose text is already a template', () => {
      const items = buildItems(
        CATALOG,
        [{ label: 'Horario', text: 'Abrimos de 10 a 7, {{cliente}}' }],
        'whatsapp',
      )
      expect(items.filter((i) => i.type === 'quick')).toHaveLength(0)
    })
  })

  describe('rankItems', () => {
    const items = buildItems(
      CATALOG,
      [{ label: 'Ordenar pedido', text: 'Tu pedido está en camino' }],
      'whatsapp',
    )
    const ids = (q) => rankItems(items, q).map((i) => i.id)

    it('keeps catalog order for an empty query, unavailable last', () => {
      const r = ids('')
      expect(r[0]).toBe('cmd:cotizacion')
      expect(r[r.length - 1]).toBe('cmd:pedido')
      expect(r).toHaveLength(items.length)
    })

    it('exact alias beats alias prefix, which beats label words', () => {
      // "ord": exact alias of reparacion, prefix of pedido's orden-venta (but
      // pedido is unavailable), label-word prefix of the quick reply.
      const r = ids('ord')
      expect(r[0]).toBe('cmd:reparacion')
      expect(r.indexOf('quick:0')).toBeGreaterThan(0)
      expect(r[r.length - 1]).toBe('cmd:pedido')
    })

    it('prefix on shortcut first', () => {
      expect(ids('cot')[0]).toBe('cmd:cotizacion')
      expect(ids('ho')[0]).toBe('tpl:CR-0001')
      expect(ids('ade')[0]).toBe('cmd:adeudo')
      expect(ids('saldo')[0]).toBe('cmd:adeudo')
    })

    it('ignores accents and case', () => {
      expect(ids('REPARACIÓN')[0]).toBe('cmd:reparacion')
    })

    it('falls back to subsequence fuzzy matching', () => {
      expect(
        matchTier(
          items.find((i) => i.id === 'cmd:guardar'),
          'gdr',
        ),
      ).toBe(3)
      expect(ids('gdr')).toContain('cmd:guardar')
    })

    it('drops non-matching items', () => {
      expect(ids('zzz')).toEqual([])
    })

    it('is stable within a tier', () => {
      const same = [
        {
          id: 'a',
          label: 'Uno',
          shortcut: 'xa',
          keywords: [],
          available: true,
        },
        {
          id: 'b',
          label: 'Dos',
          shortcut: 'xb',
          keywords: [],
          available: true,
        },
        {
          id: 'c',
          label: 'Tres',
          shortcut: 'xc',
          keywords: [],
          available: true,
        },
      ]
      expect(rankItems(same, 'x').map((i) => i.id)).toEqual(['a', 'b', 'c'])
    })
  })

  describe('menuKeyAction', () => {
    const ev = (key, extra = {}) => ({ key, ...extra })

    it('does nothing while the menu is closed (Enter-to-send survives)', () => {
      for (const key of ['Enter', 'ArrowDown', 'Tab', 'Escape'])
        expect(
          menuKeyAction(ev(key), { open: false, count: 3, activeIndex: 0 })
            .handled,
        ).toBe(false)
    })

    it('moves with wraparound', () => {
      const s = { open: true, count: 3, activeIndex: 2 }
      expect(menuKeyAction(ev('ArrowDown'), s).activeIndex).toBe(0)
      expect(
        menuKeyAction(ev('ArrowUp'), { ...s, activeIndex: 0 }).activeIndex,
      ).toBe(2)
    })

    it('Enter and Tab pick, Escape closes', () => {
      const s = { open: true, count: 2, activeIndex: 1 }
      expect(menuKeyAction(ev('Enter'), s)).toMatchObject({
        handled: true,
        action: 'pick',
      })
      expect(menuKeyAction(ev('Tab'), s).action).toBe('pick')
      expect(menuKeyAction(ev('Escape'), s).action).toBe('close')
    })

    it('Shift+Enter stays a newline, and an empty menu lets Enter send', () => {
      const s = { open: true, count: 2, activeIndex: 0 }
      expect(menuKeyAction(ev('Enter', { shiftKey: true }), s).handled).toBe(
        false,
      )
      expect(
        menuKeyAction(ev('Enter'), { open: true, count: 0, activeIndex: 0 })
          .handled,
      ).toBe(false)
    })

    it('ignores IME composition', () => {
      expect(
        menuKeyAction(ev('Enter', { isComposing: true }), {
          open: true,
          count: 2,
          activeIndex: 0,
        }).handled,
      ).toBe(false)
    })
  })

  describe('useSlashMenu', () => {
    function setup() {
      const onPick = vi.fn()
      const items = buildItems(CATALOG, [], 'whatsapp')
      const menu = useSlashMenu({ source: () => items, onPick })
      return { menu, onPick }
    }
    const key = (k, extra = {}) => ({
      key: k,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      ...extra,
    })

    it('opens on a root token and closes when it goes away', () => {
      const { menu } = setup()
      menu.update('/co', 3)
      expect(menu.open.value).toBe(true)
      expect(menu.query.value).toBe('co')
      expect(menu.ranked.value[0].id).toBe('cmd:cotizacion')
      menu.update('hola', 4)
      expect(menu.open.value).toBe(false)
    })

    it('arrow keys move, Enter picks the active item with the parsed token', () => {
      const { menu, onPick } = setup()
      menu.update('/', 1)
      const down = key('ArrowDown')
      expect(menu.onKeydown(down)).toBe(true)
      expect(down.preventDefault).toHaveBeenCalled()
      expect(menu.activeIndex.value).toBe(1)
      const enter = key('Enter')
      expect(menu.onKeydown(enter)).toBe(true)
      expect(onPick).toHaveBeenCalledWith(menu.ranked.value[1], {
        query: '',
        start: 0,
        end: 1,
      })
    })

    it('Escape closes; a closed menu never swallows Enter', () => {
      const { menu, onPick } = setup()
      menu.update('/cot', 4)
      expect(menu.onKeydown(key('Escape'))).toBe(true)
      expect(menu.open.value).toBe(false)
      const enter = key('Enter')
      expect(menu.onKeydown(enter)).toBe(false)
      expect(enter.preventDefault).not.toHaveBeenCalled()
      expect(onPick).not.toHaveBeenCalled()
    })

    it('resets the highlight when the query changes', () => {
      const { menu } = setup()
      menu.update('/', 1)
      menu.onKeydown(key('ArrowDown'))
      menu.update('/a', 2)
      expect(menu.activeIndex.value).toBe(0)
    })

    it('templates scope lists only templates and quick replies', () => {
      const { menu } = setup()
      menu.update('/', 1)
      menu.scope.value = 'templates'
      expect(
        menu.ranked.value.every((i) =>
          ['template', 'meta', 'quick'].includes(i.type),
        ),
      ).toBe(true)
      menu.close()
      expect(menu.scope.value).toBe('')
    })
  })

  describe('template holes', () => {
    it('finds each {{hole}} once', () => {
      expect(
        findHoles('Hola {{cliente}}, total {{ total }} {{cliente}}'),
      ).toEqual([
        { key: 'cliente', label: 'cliente', value: null },
        { key: 'total', label: 'total', value: null },
      ])
    })

    it('fills every occurrence, literally', () => {
      expect(fillHole('{{a}} y {{ a }}', 'a', '$1,200.00')).toBe(
        '$1,200.00 y $1,200.00',
      )
    })

    it('textToHtml escapes and keeps line breaks', () => {
      expect(textToHtml('<b>hola</b>\n& adiós')).toBe(
        '&lt;b&gt;hola&lt;/b&gt;<br>&amp; adiós',
      )
    })
  })

  describe('templateLabel', () => {
    it('reads a WhatsApp template key as words and leaves a title alone', () => {
      expect(templateLabel('volvio_stock-es_MX')).toBe('Volvio stock')
      expect(templateLabel('equipo_listo-')).toBe('Equipo listo')
      expect(templateLabel('hello_world')).toBe('Hello world')
      expect(templateLabel('Horario de atención')).toBe('Horario de atención')
    })
  })
})

// The «/» menu carries the composer's «Edit quick replies» in its footer, now
// that the saved replies no longer sit as chips over the composer.
describe('slashMenuManage', () => {
  const cleanups = []

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  function mount(props) {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(SlashCommandMenu, props) })
    app.config.globalProperties.__ = (s, args) =>
      String(s).replace(/\{(\d)\}/g, (_, i) => args?.[i] ?? '')
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    return el
  }

  const item = {
    id: 'quick:0',
    type: 'quick',
    label: 'Horario',
    hint: 'Abrimos de 10 a 7.',
    keywords: ['horario'],
    shortcut: '',
    payload: { label: 'Horario', text: 'Abrimos de 10 a 7.' },
    available: true,
    reason: '',
  }

  describe('«/» menu footer action', () => {
    it('offers the composer’s action and reports the tap', () => {
      const onManage = vi.fn()
      const el = mount({
        items: [item],
        manageLabel: 'Edit quick replies',
        onManage,
      })
      const action = el.querySelector('[data-testid="slash-manage"]')
      expect(action.textContent.trim()).toBe('Edit quick replies')
      action.click()
      expect(onManage).toHaveBeenCalledOnce()
    })

    it('shows no action where the composer gives none', () => {
      const el = mount({ items: [item] })
      expect(el.querySelector('[data-testid="slash-manage"]')).toBeNull()
    })
  })
})

describe('quickAdd', () => {
  // 2026-10-28 is a Wednesday (the shop's civil day comes from the server).
  const today = '2026-10-28'

  const people = [
    { user: 'olga@tienda.test', name: 'Olga Martínez' },
    { user: 'ana@tienda.test', name: 'Ana Ruiz', me: true },
  ]

  const parse = (text, extra = {}) =>
    parseQuickAdd(text, { today, people, ...extra })

  describe('quick add in es-MX words', () => {
    it('reads the day, the time and the person out of one line', () => {
      const got = parse('Llamar a Olga mañana 5pm @Olga')
      expect(got).toMatchObject({
        title: 'Llamar a Olga',
        date: '2026-10-29',
        time: '17:00',
        person: { user: 'olga@tienda.test', name: 'Olga Martínez' },
      })
      expect(got.tokens.map((token) => token.kind)).toEqual([
        'date',
        'time',
        'person',
      ])
    })

    it('reads «viernes 10» as the next Friday the 10th, else Friday at 10', () => {
      // No Friday the 10th in the next two months: Friday at 10:00.
      expect(parse('Pagar renta viernes 10')).toMatchObject({
        title: 'Pagar renta',
        date: '2026-10-30',
        time: '10:00',
      })
      // Friday 2026-12-11 exists within two months.
      expect(parse('Cerrar mes viernes 11')).toMatchObject({
        title: 'Cerrar mes',
        date: '2026-12-11',
        time: '',
      })
      expect(parse('Pedir fundas el viernes').date).toBe('2026-10-30')
      expect(parse('Pedir fundas el miércoles').date).toBe(today)
    })

    it('reads repeats, and «cada lunes» starts on the next Monday', () => {
      expect(parse('Revisar caja cada lunes')).toMatchObject({
        title: 'Revisar caja',
        repeat: 'Weekly',
        date: '2026-11-02',
      })
      expect(parse('Barrer todos los días')).toMatchObject({
        title: 'Barrer',
        repeat: 'Daily',
        date: today,
      })
      // A day the line names wins over the repeat's first weekday.
      expect(parse('Llamar a Olga mañana 5pm @Olga cada lunes')).toMatchObject({
        title: 'Llamar a Olga',
        date: '2026-10-29',
        time: '17:00',
        repeat: 'Weekly',
      })
      expect(parse('Corte de caja de lunes a viernes').repeat).toBe('Weekdays')
      expect(parse('Contestar WhatsApp cada turno').repeat).toBe('Shift days')
      expect(parse('Barrer la tienda cada turno').title).toBe(
        'Barrer la tienda',
      )
      expect(parse('Pagar luz cada mes').repeat).toBe('Monthly')
    })

    it('reads calendar days and offsets', () => {
      expect(parse('Inventario el 15').date).toBe('2026-11-15')
      expect(parse('Inventario el 30').date).toBe('2026-10-30')
      expect(parse('Cita 3 de nov a las 4')).toMatchObject({
        title: 'Cita',
        date: '2026-11-03',
        time: '16:00',
      })
      expect(parse('Entrega 5/11').date).toBe('2026-11-05')
      expect(parse('Pagar pasado mañana').date).toBe('2026-10-30')
      expect(parse('Volver a llamar en 3 días').date).toBe('2026-10-31')
      expect(parse('Revisar la próxima semana').date).toBe('2026-11-02')
      expect(parse('Conciliar fin de mes').date).toBe('2026-10-31')
    })

    it('reads times; a time alone means today', () => {
      expect(parse('Junta a las 10:30')).toMatchObject({
        title: 'Junta',
        date: today,
        time: '10:30',
      })
      expect(parse('Café en la mañana')).toMatchObject({
        title: 'Café',
        date: today,
        time: '09:00',
      })
      expect(parse('Llamar mañana en la tarde')).toMatchObject({
        title: 'Llamar',
        date: '2026-10-29',
        time: '16:00',
      })
      expect(parse('Abrir 8 am').time).toBe('08:00')
      expect(parse('Cerrar 21:00 hrs').time).toBe('21:00')
    })

    it('reads priority words', () => {
      expect(parse('Enviar cotización !alta')).toMatchObject({
        title: 'Enviar cotización',
        priority: 'High',
      })
      expect(parse('Urgente revisar terminal').priority).toBe('High')
      expect(parse('Ordenar bodega !baja').priority).toBe('Low')
    })

    it('leaves plain words alone and keeps removed chips as words', () => {
      expect(parse('Barrer la entrada')).toMatchObject({
        title: 'Barrer la entrada',
        date: '',
        time: '',
        person: null,
        tokens: [],
      })
      expect(parse('Comprar pan mañana', { ignore: ['manana'] })).toMatchObject(
        {
          title: 'Comprar pan mañana',
          date: '',
        },
      )
      // «hoyo» is not «hoy»; «Martes» inside a word is not a day.
      expect(parse('Tapar el hoyo').date).toBe('')
    })

    it('names an unknown @person so the chip can ask who it is', () => {
      expect(parse('@Desconocido revisar vitrina')).toMatchObject({
        title: 'revisar vitrina',
        mention: 'Desconocido',
        person: null,
      })
    })

    it('folds accents one character for one', () => {
      expect(fold('Mañana Miércoles')).toBe('manana miercoles')
      expect(fold('Mañana').length).toBe('Mañana'.length)
    })

    it('sends the server only what it parsed, never myself as the assignee', () => {
      expect(
        createValues(parse('Llamar mañana 5pm @Olga'), {
          me: 'ana@tienda.test',
        }),
      ).toEqual({
        description: 'Llamar',
        date: '2026-10-29',
        time: '17:00',
        priority: 'Medium',
        repeat: '',
        assigned_to: 'olga@tienda.test',
      })
      expect(
        createValues(parse('Contar caja @Ana'), { me: 'ana@tienda.test' })
          .assigned_to,
      ).toBe('')
    })
  })
})

// Intent → action-chip mapping (IntentChips.vue, spec 5.3). Pure logic — no
// frappe-ui mock, so the vitest-4 spy-results trap (see outbox.test.js) is
// irrelevant here. Covers the confidence gate + the intent→chip resolution.
describe('intentActions', () => {
  describe('passesConfidence', () => {
    it('accepts a number at or above the threshold', () => {
      expect(passesConfidence(MIN_CONFIDENCE)).toBe(true)
      expect(passesConfidence(0.6)).toBe(true)
      expect(passesConfidence(1)).toBe(true)
    })

    it('rejects below the threshold', () => {
      expect(passesConfidence(0.59)).toBe(false)
      expect(passesConfidence(0)).toBe(false)
    })

    it('fails closed on non-numbers', () => {
      expect(passesConfidence(null)).toBe(false)
      expect(passesConfidence(undefined)).toBe(false)
      expect(passesConfidence('0.9')).toBe(false)
      expect(passesConfidence(NaN)).toBe(false)
      expect(passesConfidence(Infinity)).toBe(false)
    })
  })

  describe('chipForIntent', () => {
    it('maps each known intent to its icon + event', () => {
      expect(chipForIntent('pago', 0.9)).toMatchObject({
        icon: '💳',
        event: 'cobrar',
      })
      expect(chipForIntent('factura', 0.9)).toMatchObject({
        icon: '🧾',
        event: 'factura',
      })
      expect(chipForIntent('cotizar_reparacion', 0.9)).toMatchObject({
        icon: '🔧',
        event: 'taller',
      })
      expect(chipForIntent('precio', 0.9)).toMatchObject({
        icon: '🏷',
        event: 'catalogo',
      })
    })

    it('renders nothing below the confidence threshold', () => {
      expect(chipForIntent('pago', 0.59)).toBeNull()
      expect(chipForIntent('factura', 0)).toBeNull()
    })

    it('renders nothing for otro / unknown / null intents', () => {
      expect(chipForIntent('otro', 0.99)).toBeNull()
      expect(chipForIntent('reclamo', 0.99)).toBeNull()
      expect(chipForIntent(null, 0.99)).toBeNull()
      expect(chipForIntent(undefined, 0.99)).toBeNull()
    })

    it('uses the static default label when no backend label is given', () => {
      expect(chipForIntent('precio', 0.9).label).toBe('Ver catálogo')
      expect(chipForIntent('precio', 0.9, '').label).toBe('Ver catálogo')
      expect(chipForIntent('precio', 0.9, '   ').label).toBe('Ver catálogo')
    })

    it('prefers a non-empty backend label over the default', () => {
      expect(chipForIntent('precio', 0.9, 'Ver precio').label).toBe(
        'Ver precio',
      )
      expect(chipForIntent('factura', 0.9, 'Quiere factura').label).toBe(
        'Quiere factura',
      )
    })

    it('ignores a non-string label and falls back to the default', () => {
      expect(chipForIntent('pago', 0.9, 123).label).toBe('Cobrar')
      expect(chipForIntent('pago', 0.9, null).label).toBe('Cobrar')
    })

    it('every mapped chip has icon, event and a default label', () => {
      for (const [intent, chip] of Object.entries(INTENT_CHIPS)) {
        expect(chip.icon).toBeTruthy()
        expect(chip.event).toBeTruthy()
        expect(chip.label).toBeTruthy()
        // and it resolves through chipForIntent at high confidence
        expect(chipForIntent(intent, 0.95)).not.toBeNull()
      }
    })
  })
})

// Local formatting is CI's formatting: the Prettier this package installs is
// the one the pre-commit hook pins, so `yarn format` never disagrees with CI.
describe('toolPins', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

  describe('tool pins', () => {
    it('pins the same Prettier as the pre-commit hook', () => {
      const hook = read('../../../.pre-commit-config.yaml').match(
        /prettier@(\d+\.\d+\.\d+)/,
      )
      const pkg = JSON.parse(read('../../package.json'))
      expect(hook?.[1]).toBeTruthy()
      expect(pkg.devDependencies.prettier).toBe(hook[1])
    })
  })
})

// Campaign-step template variable helpers. Pure logic — no frappe-ui mock.
describe('templateParams', () => {
  const KEYS = ['nombre', 'folio', 'negocio']

  describe('templateVarCount', () => {
    it('counts distinct placeholders', () => {
      expect(templateVarCount('Hola {{1}}, folio {{2}}. {{ 1 }}')).toBe(2)
    })
    it('is zero for plain or empty bodies', () => {
      expect(templateVarCount('Hola')).toBe(0)
      expect(templateVarCount(null)).toBe(0)
    })
  })

  describe('paramsProblem', () => {
    it('accepts an exact mapping', () => {
      expect(paramsProblem('{{1}} {{2}}', 'nombre, folio', KEYS)).toBeNull()
    })
    it('accepts no mapping for a zero-variable template', () => {
      expect(paramsProblem('Hola', '', KEYS)).toBeNull()
    })
    it('reports count mismatches', () => {
      expect(paramsProblem('{{1}} {{2}}', 'nombre', KEYS)).toEqual({
        need: 2,
        have: 1,
      })
    })
    it('reports unknown keys', () => {
      expect(paramsProblem('{{1}}', 'apodo', KEYS)).toEqual({
        unknown: ['apodo'],
      })
    })
    it('parses comma lists', () => {
      expect(parseParams(' a, ,b ')).toEqual(['a', 'b'])
    })
  })
})
