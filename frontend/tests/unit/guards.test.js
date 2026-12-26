// @vitest-environment node
// Rules about the /crm source that no behaviour spec can see, read once from
// src/ and checked here (AGENTS.md «Rules and what enforces them»). A failure
// names the file and line to change. The whole-SPA es-MX scan of literal
// __() / tr() / shellT() calls is spanishCatalog.test.js; the es-MX part here
// holds what that scan cannot see.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it, vi } from 'vitest'
import { errorText } from '@/utils/errorText'
import {
  looksEnglish,
  parsePo,
  translationCalls,
} from './helpers/spanishCopy.js'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call', 'toast']),
)

const here = dirname(fileURLToPath(import.meta.url))
const SRC = resolve(here, '../../src')
const PO = resolve(here, '../../../crm/locale/es.po')

// Every file under src/ once, as { rel, dirs, text }; `dirs` are the folder
// names on its path, so a rule can skip vendored trees wherever they sit.
const texts = new Map()
function walk(dir, dirs = []) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return walk(path, [...dirs, entry.name])
    return [{ path, rel: relative(SRC, path), dirs, name: entry.name }]
  })
}
const ALL = walk(SRC)
const textOf = (file) => {
  if (!texts.has(file.path))
    texts.set(file.path, readFileSync(file.path, 'utf8'))
  return texts.get(file.path)
}
const isSpec = (file) => /\.(test|spec)\./.test(file.name)
const code = (file) => /\.(vue|js|ts)$/.test(file.name) && !isSpec(file)
const read = (rel) => readFileSync(resolve(SRC, rel), 'utf8')

describe('the specs wait for what they assert, not for a guess of how long it takes', () => {
  // «Sleep 30 ms, then look» passes on an idle host and reds somebody else's
  // land on a loaded one. Wait on the thing itself (`vi.waitFor`), or move the
  // clock (`vi.useFakeTimers`). The specs that still sleep are counted here:
  // lower FIXED_WAITS when one goes.
  const FIXED_WAITS = 74
  const SLEEP =
    /setTimeout\(\s*(?:r|res|resolve|done)\w*,\s*([1-9]\d*)\s*\)|\bwait\(\s*([1-9]\d*)\s*\)/g

  it('no spec adds a sleep of 5 ms or more', () => {
    const sleeps = walk(resolve(here, '..')).flatMap((f) =>
      [...textOf(f).matchAll(SLEEP)]
        .filter((m) => Number(m[1] || m[2]) >= 5)
        .map(
          (m) => `${f.name}:${textOf(f).slice(0, m.index).split('\n').length}`,
        ),
    )
    expect(
      sleeps.length,
      `use vi.waitFor or fake timers instead of a fixed wait: ${sleeps.join(' ')}`,
    ).toBeLessThanOrEqual(FIXED_WAITS)
  })
})

describe('an interval that reads from the server rests while the tab is hidden', () => {
  // A hidden tab has nobody to show an answer to. An interval either only
  // repaints the screen (a clock, a ticker: listed here with why) or it names
  // the tab's visibility (`pollWhileVisible`, `visibilityState`, `document.hidden`).
  // A new setInterval that is neither fails with its file.
  const LOCAL = {
    'pages/Hoja.vue': 'clock repaint',
    'pages/Hoy.vue': 'clock repaint',
    'pages/Agenda.vue': 'clock repaint',
    'pages/Cuenta.vue': 'layout settle after a scroll, 8 s at most',
    'components/Inbox/ConversationQueue.vue': 'clock repaint',
    'components/Activities/MessengerArea.vue': 'clock repaint',
    'components/Activities/WhatsAppBox.vue': 'voice-note recording timer',
    'components/dinero/RevisarTransferenciaSheet.vue': 'clock repaint',
    'components/ui/DecideCard.vue': 'countdown repaint',
    'components/assistant/AssistantWork.vue': 'working-phrase animation',
    'components/CountUpTimer.vue': 'call timer repaint',
    'components/doco/inbox/UnassignedWorkspace.vue': 'clock repaint',
    'components/doco/inbox/ThreadSummary.vue': 'clock repaint',
    'services/doco/silentPrint.ts': 'waits 200 ms for a print window to draw',
    'components/assistant/voiceNote.js': 'voice-note recording timer',
    'telephony/ringtone.js': 'the ring of an incoming call',
    'components/Telephony/CallCard.vue': 'call timer repaint',
  }
  const intervals = ALL.filter(
    (f) => code(f) && !f.dirs.includes('vendor'),
  ).filter((f) => /\bsetInterval\(/.test(textOf(f)))
  const gated = (text) =>
    /pollWhileVisible|visibilityState|document\.hidden/.test(text)

  it('every setInterval is a local clock or names the tab visibility', () => {
    const open = intervals
      .filter((f) => !LOCAL[f.rel.split('\\').join('/')] && !gated(textOf(f)))
      .map((f) => f.rel)
    expect(open).toEqual([])
  })

  it('keeps no stale entry in the local-clock list', () => {
    const files = new Set(intervals.map((f) => f.rel.split('\\').join('/')))
    expect(Object.keys(LOCAL).filter((rel) => !files.has(rel))).toEqual([])
  })

  it('a local-clock entry does not poll the server', () => {
    for (const rel of Object.keys(LOCAL)) {
      const text = read(rel)
      expect(text, rel).not.toMatch(
        /setInterval\([^)]*\b(call|fetch|createResource)\b/,
      )
    }
  })
})

describe('the production build', () => {
  const config = readFileSync(resolve(here, '../../vite.config.js'), 'utf8')

  it('writes source maps only when asked (CRM_SOURCEMAP=1)', () => {
    expect(config).toMatch(/sourcemap:\s*process\.env\.CRM_SOURCEMAP === '1'/)
    expect(config).not.toMatch(/sourcemap:\s*true/)
  })

  it('keeps the previous builds for open tabs (never empties the output)', () => {
    expect(config).toMatch(/emptyOutDir:\s*false/)
    expect(config).toMatch(/retainPreviousBuilds\(\)/)
  })
})

describe('checkboxes keep --radius-1', () => {
  // `rounded-4` is 8px in the frappe-ui 1.0 radius scale: on a 16-20px
  // checkbox it paints a circle that reads as a radio button. `src/index.css`
  // pins those checkboxes to `--radius-1` by class name; this keeps the pins in
  // step with the classes the inputs use.
  it('pins every numbered radius a checkbox uses', () => {
    const steps = new Map()
    for (const file of ALL.filter((f) => f.name.endsWith('.vue')))
      for (const tag of textOf(file).match(/<input\b[^>]*>/gs) || []) {
        if (!/type=["']checkbox["']/.test(tag)) continue
        for (const [, step] of tag.matchAll(/\brounded-(\d)\b/g))
          if (!steps.has(step)) steps.set(step, file.rel)
      }
    expect(steps.size).toBeGreaterThan(0)
    const css = read('index.css')
    for (const [step, example] of steps)
      expect(
        css,
        `index.css guard for rounded-${step} (used by ${example})`,
      ).toMatch(
        new RegExp(
          `input\\[type='checkbox'\\]\\.rounded-${step}\\s*\\{\\s*border-radius: var\\(--radius-1\\)`,
        ),
      )
  })
})

describe('colour utilities', () => {
  // A utility that names a colour token frappe-ui does not define compiles to
  // nothing: `text-ink-white` on a dark fill is then dark text on a dark fill.
  // Every `surface-*`, `ink-*` and `outline-*` utility names a token of the
  // installed frappe-ui (1.0 renamed white → base, modal → elevation-2,
  // cards → elevation-1, selected → elevation-3, menu-bar → sidebar).
  const UTILITY =
    /(?<![\w-])(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|divide|outline|fill|stroke|from|via|to|placeholder|caret|accent|decoration|shadow)-(surface|ink|outline)-([a-z]+(?:-[a-z]+)*(?:-\d+)?)(?![\w-])/g

  it('name a token the installed frappe-ui defines', async () => {
    // The package does not export its token table, so it is read from the file.
    const tokens = resolve(
      here,
      '../../node_modules/frappe-ui/tailwind/tokens.js',
    )
    const { semanticColors } = await import(
      /* @vite-ignore */ pathToFileURL(tokens).href
    )
    const defined = Object.fromEntries(
      Object.entries(semanticColors.light).map(([category, entries]) => [
        category,
        new Set(Object.keys(entries)),
      ]),
    )
    expect(defined.ink.has('base')).toBe(true)
    const unknown = []
    for (const file of ALL.filter(
      (f) => /\.(vue|js|ts|css)$/.test(f.name) && !isSpec(f),
    ))
      for (const [i, line] of textOf(file).split('\n').entries()) {
        if (
          !line.includes('-surface-') &&
          !line.includes('-ink-') &&
          !line.includes('-outline-')
        )
          continue
        for (const [utility, category, name] of line.matchAll(UTILITY))
          if (!defined[category].has(name))
            unknown.push(`${file.rel}:${i + 1} ${utility}`)
      }
    expect(unknown).toEqual([])
  })
})

describe('the shop accent', () => {
  // One name for the shop's colour (`--muelle-accent*`), so a recolour reaches
  // every screen, and its own ink on a fill: white is not the ink of every
  // accent (the default one is #ededed in dark mode).
  const SOURCES = ALL.filter(
    (f) => /\.(vue|js|ts|css)$/.test(f.name) && !isSpec(f),
  )

  it('is never the retired --brand alias', () => {
    const hits = []
    for (const file of SOURCES)
      for (const [i, line] of textOf(file).split('\n').entries())
        if (line.includes('--brand')) hits.push(`${file.rel}:${i + 1}`)
    expect(hits).toEqual([])
  })

  it('carries --muelle-accent-ink on a fill, never white', () => {
    const FILL = /(?<![\w:-])bg-\[var\(--muelle-accent\)\]/
    const hits = []
    for (const file of SOURCES)
      for (const [list] of textOf(file).matchAll(/(["'`])(?:(?!\1)[^\n])*\1/g))
        if (FILL.test(list) && /(?<![\w:-])text-white(?![\w-])/.test(list))
          hits.push(`${file.rel} ${list.slice(0, 80)}`)
    expect(hits).toEqual([])
  })
})

describe('a row that wraps a <Dropdown> answers Enter with .self', () => {
  // frappe-ui 1.0 renders the Dropdown trigger as reka's DropdownMenuTrigger,
  // which opens the menu on Enter keydown and lets the event bubble: a row that
  // also answers `@keydown.enter` would open its record on top of the menu.
  const isElement = (node) => node.type === 1
  const wrapsDropdown = (node) =>
    (node.children || []).some(
      (child) =>
        isElement(child) && (child.tag === 'Dropdown' || wrapsDropdown(child)),
    )
  const modifierNames = (prop) =>
    (prop.modifiers || []).map((m) => (typeof m === 'string' ? m : m.content))
  function enterHandlers(node, rel, out) {
    if (isElement(node))
      for (const prop of node.props || []) {
        if (prop.type !== 7 || prop.name !== 'on') continue
        if (prop.arg?.content !== 'keydown') continue
        const modifiers = modifierNames(prop)
        if (!modifiers.includes('enter')) continue
        if (modifiers.includes('self') || modifiers.includes('stop')) continue
        if (wrapsDropdown(node))
          out.push(
            `${rel}:${prop.loc.start.line} <${node.tag} @keydown.${modifiers.join('.')}>`,
          )
      }
    for (const child of node.children || []) enterHandlers(child, rel, out)
  }

  it('keeps every Enter handler around a <Dropdown> on .self', () => {
    const out = []
    let hosts = 0
    // Only a template that names <Dropdown can wrap one: the rest skip the parse.
    for (const file of ALL.filter(
      (f) => f.name.endsWith('.vue') && textOf(f).includes('<Dropdown'),
    )) {
      const ast = parse(textOf(file), { filename: file.path }).descriptor
        .template?.ast
      if (!ast) continue
      if (wrapsDropdown(ast)) hosts += 1
      enterHandlers(ast, file.rel, out)
    }
    expect(hosts).toBeGreaterThan(0)
    expect(out, out.join('\n')).toEqual([])
  })
})

describe('the «all» chip leads its row', () => {
  // «Todas» leads every row of views: the row scrolls past the screen's edge
  // on a phone, and the way back to everything must never be the chip out of
  // sight. The kit puts the '' chip first by itself (muelleUiKit.test.js);
  // this finds the lists that spell «all» another way — in an object array, an
  // ordered key list paired with a label map, or a ternary label over keys.
  const ALL_WORDS = 'Todas|Todos|Todo|All'
  const ALL_CALL = `(?:__\\(|t\\(|_\\()?\\s*['"](${ALL_WORDS})['"]`
  const ALL_CHIP = new RegExp(
    `\\b(label|title|text|name)\\s*:\\s*${ALL_CALL}`,
    'g',
  )
  const ALL_MAP_KEY = new RegExp(
    `(?:['"]([a-zA-Z0-9_-]+)['"]|\\b([a-zA-Z_][\\w-]*))\\s*:\\s*(?:(?:__\\(|t\\(|_\\()\\s*['"](${ALL_WORDS})['"]|['"](Todas|Todos|All)['"])`,
    'g',
  )
  const TERNARY_ALL = new RegExp(
    `\\b(?:label|title|text|name)\\s*:[\\s\\S]{0,160}?\\b([a-zA-Z_]\\w*)\\s*===\\s*['"]([^'"]+)['"]\\s*\\?\\s*${ALL_CALL}`,
    'g',
  )
  const KEY_ARRAY =
    /\b(?:const|let|var)\s+([A-Za-z_]\w*)\s*=\s*(?:Object\.freeze\(\s*)?\[([^\]]+)\]/g
  const INLINE_MAP = /\[([^\]]+)\]\s*\.map\s*\(\s*\(?\s*([A-Za-z_]\w*)\b/g
  const STRING_ITEM = /^['"]([^'"]+)['"]$/
  const FIELD_NAMES = new Set(['label', 'title', 'text', 'name', 'status'])
  // Comments blanked to spaces (newlines kept), so a comment between two
  // options does not read as one more option and lines still count right.
  const withoutComments = (text) =>
    text
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
      .replace(
        /(^|[^:'"\\])\/\/[^\n]*/gm,
        (c, lead) => lead + ' '.repeat(c.length - lead.length),
      )
  const stringItems = (body) => {
    const parts = body
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    if (parts.length < 2) return null
    const keys = []
    for (const part of parts) {
      const match = part.match(STRING_ITEM)
      if (!match) return null
      keys.push(match[1])
    }
    return keys
  }
  /** Every «all» option that is an array element (or key in a mapped key list) and not the first one. */
  function trailingAlls(text) {
    const s = withoutComments(text)
    const out = []
    const lineAt = (index) => s.slice(0, index).split('\n').length
    for (const m of s.matchAll(ALL_CHIP)) {
      let i = m.index
      for (let depth = 0; i >= 0; i--) {
        if (s[i] === '}') depth++
        else if (s[i] === '{') {
          if (depth === 0) break
          depth--
        }
      }
      if (i < 0) continue
      let p = i - 1
      while (p >= 0 && /\s/.test(s[p])) p--
      // `[ {…all}` leads; `( {…all})` or `= {…}` is not an element of a row
      if (s[p] !== ',') continue
      out.push({ line: lineAt(m.index), label: m[2] })
    }
    // Keys named «all» through a label map (`all: t('All')`) or a ternary (`s === 'mine' ? __('All') : …`).
    const allKeys = new Map()
    for (const m of s.matchAll(ALL_MAP_KEY)) {
      const key = m[1] || m[2]
      const label = m[3] || m[4]
      if (!FIELD_NAMES.has(key)) allKeys.set(key, label)
    }
    for (const m of s.matchAll(TERNARY_ALL)) allKeys.set(m[2], m[3])
    if (allKeys.size) {
      for (const m of s.matchAll(KEY_ARRAY)) {
        const keys = stringItems(m[2])
        if (!keys) continue
        for (const key of keys.slice(1))
          if (allKeys.has(key))
            out.push({ line: lineAt(m.index), label: allKeys.get(key) })
      }
      for (const m of s.matchAll(INLINE_MAP)) {
        const keys = stringItems(m[1])
        if (!keys) continue
        const param = m[2]
        const slice = s.slice(m.index, m.index + 320)
        for (const t of slice.matchAll(TERNARY_ALL))
          if (t[1] === param && keys.slice(1).includes(t[2]))
            out.push({ line: lineAt(m.index), label: t[3] })
      }
    }
    return out
  }

  it('finds an «all» option placed after the others, and none in the shell', () => {
    expect(
      trailingAlls(`const A = [
  { value: 'x', label: 'Por pagar' },
  // the rest
  { value: '', label: 'Todas', filters: null },
]`),
    ).toEqual([{ line: 4, label: 'Todas' }])
    expect(
      trailingAlls(`const SCOPES = Object.freeze(['open', 'hold', 'done', 'all'])
const label = (s) => ({ open: t('In progress'), all: t('All') }[s])`),
    ).toEqual([{ line: 1, label: 'All' }])
    expect(
      trailingAlls(`const SCOPES = Object.freeze(['all', 'open', 'hold', 'done'])
const label = (s) => ({ all: t('All'), open: t('In progress') }[s])`),
    ).toEqual([])
    expect(
      trailingAlls(`const ISLAND = ['hoy', 'upcoming', 'assigned', 'mine']
const opts = ISLAND.map((segment) => ({
  value: segment,
  label: segment === 'mine' ? __('All', null, 'Pendientes') : segment,
}))`),
    ).toEqual([{ line: 1, label: 'All' }])
    expect(
      trailingAlls(`const ISLAND = ['mine', 'hoy', 'upcoming', 'assigned']
const opts = ISLAND.map((segment) => ({
  value: segment,
  label: segment === 'mine' ? __('All', null, 'Pendientes') : segment,
}))`),
    ).toEqual([])
    expect(
      trailingAlls(`['hoy', 'mine'].map((s) => ({
  value: s,
  label: s === 'mine' ? __('All') : s,
}))`),
    ).toEqual([{ line: 1, label: 'All' }])
    expect(
      trailingAlls(`const A = [
  // everything
  { value: '', label: __('All') },
  { value: 'x', label: 'Hoy' },
]
const any = () => ({ label: __('All'), value: '' })`),
    ).toEqual([])
    const found = []
    for (const file of ALL.filter(
      (f) =>
        code(f) && !f.dirs.some((d) => ['vendor', 'node_modules'].includes(d)),
    )) {
      const text = textOf(file)
      if (!/(Todas|Todos|Todo|All)['"]/.test(text)) continue
      for (const hit of trailingAlls(text))
        found.push(`${file.rel}:${hit.line} «${hit.label}»`)
    }
    expect(found, 'move these to the front of their list').toEqual([])
  })
})

describe('errorText', () => {
  // What frappe-ui rejects with: `message` is the request, `messages` is what
  // the server said.
  const callFailure = (excType, messages) =>
    Object.assign(new Error(`crm.api.doc.set_lost ${excType}`), {
      exc_type: excType,
      messages,
    })

  it('shows every distinct server sentence, as text', () => {
    expect(
      errorText(
        callFailure('ValidationError', ['Falta el motivo.']),
        'No se pudo guardar.',
      ),
    ).toBe('Falta el motivo.')
    const failure = callFailure('ValidationError', ['Uno.', 'Dos.', 'Uno.'])
    expect(errorText(failure, 'x')).toBe('Uno. Dos.')
    expect(errorText(failure, 'x', '\n')).toBe('Uno.\nDos.')
    expect(
      errorText(
        callFailure('ValidationError', [
          '<strong>Precio</strong> inválido<br>Revisa &amp; reintenta',
        ]),
        'x',
      ),
    ).toBe('Precio inválido Revisa & reintenta')
  })

  it('shows the fallback when the server gave no sentence, never the request', () => {
    expect(
      errorText(
        callFailure('TypeError', ['Internal Server Error']),
        'Otra vez.',
      ),
    ).toBe('Otra vez.')
    expect(errorText(callFailure('TypeError', []), 'Otra vez.')).toBe(
      'Otra vez.',
    )
    expect(
      errorText(
        {
          exc_type: 'PermissionError',
          message: '/api/method/x PermissionError',
        },
        'Sin permiso.',
      ),
    ).toBe('Sin permiso.')
    // never an exception class or a traceback
    expect(errorText({ message: 'ValidationError' }, 'Otra vez.')).toBe(
      'Otra vez.',
    )
    expect(
      errorText({ messages: ['Traceback (most recent call last): …'] }, 'x'),
    ).toBe('x')
  })

  it('keeps a sentence our own code raised', () => {
    expect(
      errorText(
        Object.assign(new Error('Solo tus propios pendientes.'), {
          exc_type: 'PermissionError',
        }),
        'x',
      ),
    ).toBe('Solo tus propios pendientes.')
    expect(errorText(new Error('La foto pesa demasiado'), 'x')).toBe(
      'La foto pesa demasiado',
    )
    expect(errorText('Sin cámara', 'x')).toBe('Sin cámara')
  })

  it('shows the fallback for a request that never left the browser', () => {
    expect(errorText(new TypeError('Failed to fetch'), 'Sin conexión.')).toBe(
      'Sin conexión.',
    )
    expect(errorText(new Error('NetworkError when fetching'), 'x')).toBe('x')
    expect(errorText(new SyntaxError('Unexpected token < in JSON'), 'x')).toBe(
      'x',
    )
    expect(errorText(null, 'x')).toBe('x')
    expect(errorText(undefined)).toBe('')
  })

  // The error's own `message` is the request text. These files read it to
  // classify a failure or to wrap a library that is not Frappe; none prints it.
  const READS_MESSAGE = new Set([
    'utils/errorText.js',
    'components/Reports/MarketingData.js', // classifies
    'utils/inquiries.js', // classifies
    'utils/contactos.js', // classifies
    'components/assistant/assistantAgenda.js', // classifies
    'components/Telephony/TwilioCallUI.vue', // the Twilio SDK's errors
    'components/cuenta/TarjetaSheet.vue', // Stripe.js's own sentences about the card
    'components/productos/LabelDialog.vue', // an Error the file raises itself
    'composables/telemetry.js', // window error events
    // Objects our own code builds, with a sentence in `message`:
    'components/Inquiries/InquiryDetail.vue',
    'components/impresion/PrintPreview.vue',
    'components/Settings/AssignmentRules/AssignmentRuleView.vue',
    'components/Forms/channels/WhatsAppFlowCard.vue',
    'components/doco/forms/DocoFormRenderer.vue',
  ])
  const RAW_READ = /\b(?:e|err|error|ex)\??\.message\b/
  // A line that tests the message or compares it is classifying, not printing.
  const CLASSIFIES = /\.test\(|===|!==/

  it('is how a failed call reaches the screen, never the raw message', () => {
    const offenders = []
    for (const file of ALL.filter(code)) {
      const rel = file.rel
      if (
        rel.startsWith('vendor/') ||
        rel.startsWith('components/ui/') ||
        READS_MESSAGE.has(rel)
      )
        continue
      for (const [i, line] of textOf(file).split('\n').entries())
        if (
          RAW_READ.test(line) &&
          !CLASSIFIES.test(line) &&
          !/console\.(error|warn|log)/.test(line)
        )
          offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`)
    }
    // Print with errorText(e, fallback) from '@/utils/errorText'.
    expect(offenders).toEqual([])
  })
})

describe('open-drawer cash guard on document actions', () => {
  const ACT_CALL = /\bdocApi\s*\(\s*['"]act['"]/
  // Only the shared cash-guarded confirm composable and Control de efectivo's
  // own authorization step may call docApi('act') directly.
  const ALLOWED_ACT_CALLERS = new Set([
    'documentos/useCashConfirm.js',
    'components/efectivo/steps.js',
  ])

  it('every docApi("act") caller goes through useCashConfirm', () => {
    const offenders = []
    for (const file of ALL.filter(code)) {
      if (ALLOWED_ACT_CALLERS.has(file.rel)) continue
      if (ACT_CALL.test(textOf(file))) offenders.push(file.rel)
    }
    expect(offenders).toEqual([])
  })
})

describe('guarded status changes share one canonical path', () => {
  const SILENT_ENDPOINT = /doco_marketing\.api\.inbox\.set_status/
  const RAW_GUARDED_CHECK = /\bGUARDED_STATUSES\.includes\s*\(/

  it('only utils/statusGuard.js calls doco_marketing.api.inbox.set_status', () => {
    const offenders = []
    for (const file of ALL.filter(code)) {
      if (file.rel === 'utils/statusGuard.js') continue
      if (SILENT_ENDPOINT.test(textOf(file))) offenders.push(file.rel)
    }
    expect(offenders).toEqual([])
  })

  it('no caller checks GUARDED_STATUSES.includes directly instead of isGuardedStatus', () => {
    const offenders = []
    for (const file of ALL.filter(code)) {
      if (file.rel === 'utils/statusGuard.js') continue
      if (RAW_GUARDED_CHECK.test(textOf(file))) offenders.push(file.rel)
    }
    expect(offenders).toEqual([])
  })

  it('desktop and mobile Deal/Lead record pages all wire the silent status escape', () => {
    for (const rel of [
      'pages/Deal.vue',
      'pages/Lead.vue',
      'pages/MobileDeal.vue',
      'pages/MobileLead.vue',
    ]) {
      const src = read(rel)
      expect(src, rel).toContain('triggerStatusChangeSilent')
      expect(src, rel).toContain('setStatusSilent')
    }
  })

  it('guardStatusChange only mentions «Cambiar SIN avisar» when onSilent is provided', () => {
    const src = read('utils/statusGuard.js')
    expect(src).toMatch(/const message = onSilent\s*\?/)
    expect(src).toContain('export function isGuardedStatus(')
    expect(src).toContain('export function setStatusSilent(')
  })
})

describe('Playwright suites configure a phone viewport project', () => {
  it('the playwright config defines a 390x844 mobile-chromium project', () => {
    for (const rel of ['../../../playwright.config.ts']) {
      const cfg = readFileSync(resolve(here, rel), 'utf8')
      expect(cfg, rel).toMatch(/name:\s*['"]mobile-chromium['"]/)
      expect(cfg, rel).toMatch(/width:\s*390/)
      expect(cfg, rel).toMatch(/height:\s*844/)
      expect(cfg, rel).toMatch(/isMobile:\s*true/)
      expect(cfg, rel).toMatch(/hasTouch:\s*true/)
    }
  })
})

describe('es-MX copy the whole-SPA scan cannot see', () => {
  const po = parsePo(readFileSync(PO, 'utf8'))
  const msgstr = (msgid, context = '') => po.get(`${context}\u0004${msgid}`)

  it('translates the labels the shell passes to __() at render time', () => {
    // navModel's `label: '…'` (shellPalette's VENTAS_PLACES derive from them);
    // translation.js falls back from `msgid:context` to the bare msgid.
    const missing = []
    for (const rel of [
      'composables/navModel.js',
      'composables/ventasNav.js',
      'utils/shellPalette.js',
    ])
      for (const m of read(rel).matchAll(/^\s*label: '((?:[^'\\]|\\.)*)'/gm)) {
        const label = m[1].replace(/\\(.)/g, '$1')
        if (looksEnglish(label) && !msgstr(label))
          missing.push(`${rel} → ${label}`)
      }
    // With a context, shellT() takes only the contextual entry (no fallback).
    for (const file of ALL.filter((f) => code(f) && !f.dirs.includes('vendor')))
      for (const call of translationCalls(textOf(file)))
        if (
          call.fn === 'shellT' &&
          call.context &&
          !call.context.startsWith('?') &&
          !call.template &&
          looksEnglish(call.msgid) &&
          !msgstr(call.msgid, call.context)
        )
          missing.push(`${file.rel} → ${call.msgid} [${call.context}]`)
    expect(missing, 'add these to crm/locale/es.po').toEqual([])
  })

  // Words chosen on purpose, where another entry for the same English exists
  // or a plain translation would read wrong. `calls` names a file that must
  // ask for the entry under its context.
  it.each([
    {
      msgid: 'Questions',
      context: 'Form builder',
      reads: /^Campos$/,
      calls: ['pages/FormBuilder.vue', "__('Questions', null, 'Form builder')"],
    },
    {
      msgid: 'Add a question',
      context: 'Form builder',
      reads: /^Agregar un campo$/,
      calls: [
        'components/Forms/FormCanvas.vue',
        "__('Add a question', null, 'Form builder')",
      ],
    },
    // the Facebook lead form keeps its «Preguntas»
    { msgid: 'Questions', reads: /^Preguntas$/ },
    { msgid: 'Hours worked', reads: /^Horas trabajadas$/ },
    {
      msgid:
        'Days and hours worked, vacations and open advances per person, before paying. Nothing here changes payroll.',
      reads: /^Días y horas trabajadas/,
    },
    {
      msgid:
        'To see the team you need access to employee records. Ask whoever runs the shop to give it to you.',
      context: 'Equipo',
      reads: /^Para ver al equipo/,
      never: /HR User/,
    },
    {
      msgid:
        'Vacation days by law for each year of service. Each person gets this year’s days; nothing is assigned backwards.',
      reads: /^Días de vacaciones que da la ley/,
      never: /LFT|art\.|\(/,
    },
    { msgid: 'Forms and surveys', reads: /^Formularios y encuestas$/ },
    { msgid: 'Settings', context: 'Encuestas', reads: /^Ajustes$/ },
    {
      msgid: 'No answers yet in this period.',
      context: 'Encuestas',
      reads: /^Todavía no hay respuestas en este periodo\.$/,
    },
    { msgid: 'Mine', context: 'Garantías', reads: /^Míos$/ },
    // QuickAdd example names a role, never a shop's person
    {
      msgid: 'Add a pendiente: «Call the supplier tomorrow 5 pm»',
      reads: /^Añadir pendiente: «Llamar al proveedor mañana 5 pm»$/,
      never: /\bOlga\b/i,
      calls: [
        'components/pendientes/QuickAdd.vue',
        "__('Add a pendiente: «Call the supplier tomorrow 5 pm»')",
      ],
    },
  ])(
    '«$msgid» [$context] reads as chosen',
    ({ msgid, context, reads, never, calls }) => {
      const text = msgstr(msgid, context)
      expect(text, msgid).toMatch(reads)
      if (never) expect(text).not.toMatch(never)
      if (calls) expect(read(calls[0])).toContain(calls[1])
    },
  )

  // Mi cuenta and Mi perfil translate through their module's `t` (context
  // «Cuenta», «Perfil»), which spanishCatalog does not read.
  const LITERAL = `'((?:[^'\\\\]|\\\\.)*)'`
  const unescape = (text) =>
    text.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c))
  function strings(source) {
    const found = new Set()
    for (const pattern of [
      new RegExp(`(?<![\\w.])__\\(\\s*${LITERAL}`, 'g'),
      new RegExp(`(?<![\\w.])t\\(\\s*${LITERAL}`, 'g'),
    ])
      for (const m of source.matchAll(pattern)) found.add(unescape(m[1]))
    for (const m of source.matchAll(
      new RegExp(`plural\\(\\s*[^,]+,\\s*${LITERAL}\\s*,\\s*${LITERAL}`, 'gs'),
    )) {
      found.add(unescape(m[1]))
      found.add(unescape(m[2]))
    }
    return found
  }
  const filesIn = (dir) =>
    readdirSync(resolve(SRC, dir)).map((name) => `${dir}/${name}`)
  const CUENTA = [
    ...filesIn('components/cuenta'),
    'pages/Cuenta.vue',
    'components/shell/cuentaDoor.js',
  ]
  const PERFIL = [...filesIn('components/perfil'), 'pages/Perfil.vue']

  it.each([
    ['Cuenta', CUENTA],
    ['Perfil', PERFIL],
  ])('every string of Mi %s has its Spanish entry', (context, files) => {
    const missing = []
    for (const file of files)
      for (const msgid of strings(read(file)))
        if (!msgstr(msgid, context) && !msgstr(msgid))
          missing.push(`${file} → ${msgid}`)
    expect(missing).toEqual([])
  })

  it('QuickAdd never names a shop person in its placeholder or copy', () => {
    const src = read('components/pendientes/QuickAdd.vue')
    expect(src).not.toMatch(/\bOlga\b/i)
    expect(src).toContain(
      "__('Add a pendiente: «Call the supplier tomorrow 5 pm»')",
    )
  })

  it('no price in Mi cuenta says «+ IVA» (Muelle’s prices include it)', () => {
    for (const file of CUENTA) expect(read(file), file).not.toMatch(/\+\s*IVA/)
    for (const [key, value] of po)
      if (key.startsWith('Cuenta\u0004'))
        expect(value, key).not.toMatch(/\+\s*IVA/)
  })

  it('the copy reader tells English from Spanish and reads es.po and calls', () => {
    expect(looksEnglish('Send an Email')).toBe(true)
    expect(looksEnglish('Lost Reason is required')).toBe(true)
    expect(looksEnglish('Score')).toBe(true)
    for (const spanish of [
      'Nuevo trato',
      'Sin respuesta',
      'Teléfono',
      'WhatsApp',
      'Total',
    ])
      expect(looksEnglish(spanish), spanish).toBe(false)
    // entries also when no blank line separates them
    expect([
      ...parsePo(
        'msgid "A"\nmsgstr "a"\n#: x\nmsgctxt "K"\nmsgid "B"\nmsgstr ""\n"b\\n"\n\nmsgid "C"\nmsgstr ""\n',
      ),
    ]).toEqual([
      ['\u0004A', 'a'],
      ['K\u0004B', 'b\n'],
      ['\u0004C', ''],
    ])
    expect(
      translationCalls(
        `__('A'); __("B's", [x(1, 2)], 'Ctx'); shellT('C', [], CTX); const CTX = 'K'; tr(\`\${n} D\`)`,
      ).map(({ msgid, context, template }) => [msgid, context, template]),
    ).toEqual([
      ['A', '', false],
      ["B's", 'Ctx', false],
      ['C', 'K', false],
      ['${n} D', '', true],
    ])
  })
})

describe('no hardcoded currency or locale', () => {
  const load = () =>
    import(
      pathToFileURL(
        resolve(here, '../../scripts/verify-no-hardcoded-locale.mjs'),
      ).href
    )

  it('src/ names none outside the listed exceptions', async () => {
    const { check } = await load()
    const files = ALL.filter((file) =>
      /\.(js|jsx|ts|tsx|vue|mjs)$/.test(file.name),
    ).map((file) => file.path)
    expect(files.length).toBeGreaterThan(500)
    expect(check(files)).toEqual([])
  })

  it('a literal fails in a string, a template and an identifier; a comment does not', async () => {
    const { scan, check } = await load()
    const currency = ['M', 'X', 'N'].join('')
    const locale = ['es', 'MX'].join('-')
    const seeded = [
      `const a = '${currency}'`,
      `// ${locale} in a comment`,
      `const b = n.toLocaleString("${locale}")`,
      `/* ${currency}`,
      `   ${locale} */`,
      `const c = \`<html lang="${locale.replace('-', '_')}">\``,
      `const d = FACES.${currency}`,
      `const url = 'https://example.com/' + '${currency}'`,
      `<!-- ${currency} -->`,
      `const format${currency} = amount_mxn`,
    ].join('\n')
    expect(scan(seeded).map((hit) => hit.line)).toEqual([1, 3, 6, 7, 8])
    const file = join(SRC, 'pages/Seeded.vue')
    expect(check([file], () => seeded)).toHaveLength(5)
    expect(check([file], () => `// ${currency}\n`)).toEqual([])
  })

  it("a formatter given no locale fails, split over lines too; the shop's locale or a comment does not", async () => {
    const { PHONE_LOCALE, scan, check } = await load()
    const seeded = [
      'const a = new Intl.NumberFormat(undefined, { style: "currency" })',
      '// Intl.DateTimeFormat(undefined) in a comment',
      'const b = new Intl.DateTimeFormat(',
      '  undefined,',
      '  { month: "short" },',
      ')',
      'const c = new Intl.NumberFormat(tenantLocale())',
      'const d = myIntl.NumberFormat(undefined)',
    ].join('\n')
    expect(scan(seeded, PHONE_LOCALE).map((hit) => hit.line)).toEqual([1, 3])
    const file = join(SRC, 'pages/Seeded.vue')
    expect(check([file], () => seeded)).toHaveLength(2)
  })

  it('an exception may not grow', async () => {
    const { ALLOWED, PHONE_ALLOWED, check } = await load()
    const currency = ['M', 'X', 'N'].join('')
    for (const [list, line] of [
      [ALLOWED, `const more = '${currency}'\n`],
      [PHONE_ALLOWED, 'const more = new Intl.NumberFormat(undefined)\n'],
    ]) {
      for (const entry of list) {
        expect(entry.reason.length).toBeGreaterThan(20)
        const file = join(SRC, entry.path)
        expect(check([file], () => line.repeat(entry.lines))).toEqual([])
        expect(check([file], () => line.repeat(entry.lines + 1))).toHaveLength(
          entry.lines + 1,
        )
      }
    }
  })
})
