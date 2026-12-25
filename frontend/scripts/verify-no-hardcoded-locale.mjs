#!/usr/bin/env node
// No code in src/ names a currency or a locale: amounts and dates read the
// shop's own (src/utils/tenantFormat.js). Fails on `MXN`, `es-MX` or `es_MX`
// anywhere outside a comment: a string, a template, an identifier. Fails too on
// `Intl.*(undefined, …)`, which formats in the phone's language instead of the
// shop's («MX$1,500.00» on a phone set to English).
//
// ALLOWED and PHONE_ALLOWED list the files that do it on purpose, each with its
// reason and the exact number of lines that do. A new line there fails too.
//
//   node scripts/verify-no-hardcoded-locale.mjs            # the whole of src/
//   node scripts/verify-no-hardcoded-locale.mjs <file>...  # these files

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(root, 'src')

export const BANNED = /(?<![A-Za-z0-9_])(?:MXN|es[-_]MX)(?![A-Za-z0-9_])/

/** A formatter given no locale: the runtime picks the phone's. */
export const PHONE_LOCALE =
  /(?<![A-Za-z0-9_$.])Intl\.[A-Za-z]+\(\s*undefined(?![A-Za-z0-9_$])/

export const ALLOWED = [
  {
    path: 'components/archivos/fiscalFormat.js',
    lines: 2,
    reason:
      'A CFDI is a Mexican fiscal document in any shop: it reads in es-MX and the SAT national currency is its default.',
  },
  {
    path: 'components/cuenta/billingCurrency.js',
    lines: 1,
    reason:
      "Muelle's own price list is in Mexican pesos; Boat's account answers carry no currency.",
  },
  {
    path: 'components/ui/dateField.js',
    lines: 1,
    reason:
      'Vendored @muelle/ui kit (byte-checked): the weekday of DateField is fixed in the package.',
  },
]

const STILL_PHONE =
  "Still formats in the phone's language; moves to tenantFormat when this screen is next edited, and the count only shrinks."

export const PHONE_ALLOWED = [
  {
    path: 'components/ui/Field.vue',
    lines: 1,
    reason:
      "Vendored @muelle/ui kit (byte-checked): the money field reads what the worker types in the phone's own digits.",
  },
  {
    path: 'components/Reports/reportFilters.js',
    lines: 1,
    reason:
      "Reads today's year, month and day as Latin digits in the shop's time zone; no words reach the screen.",
  },
  {
    path: 'components/shell/ShellTopBar.vue',
    lines: 1,
    reason:
      "The fallback when the runtime refuses the shop's locale or time zone.",
  },
  {
    path: 'components/efectivo/efectivo.js',
    lines: 1,
    reason: "The fallback when the runtime refuses the record's currency.",
  },
  {
    path: 'salas/when.js',
    lines: 1,
    reason: "The fallback when the runtime refuses the shop's language tag.",
  },
  { path: 'components/shell/LiveSign.vue', lines: 1, reason: STILL_PHONE },
  { path: 'composables/resultadosTicket.js', lines: 1, reason: STILL_PHONE },
  { path: 'pages/Decidir.vue', lines: 1, reason: STILL_PHONE },
  { path: 'pages/Encuesta.vue', lines: 1, reason: STILL_PHONE },
  { path: 'pages/Encuestas.vue', lines: 1, reason: STILL_PHONE },
  { path: 'utils/repairOrders.js', lines: 2, reason: STILL_PHONE },
]

const RULES = [
  { pattern: BANNED, allowed: ALLOWED },
  { pattern: PHONE_LOCALE, allowed: PHONE_ALLOWED },
]

/** The text with every comment blanked (line breaks kept), so strings and code are what is left. */
export function stripComments(text) {
  let out = ''
  let i = 0
  let quote = ''
  const blank = (chunk) => chunk.replace(/[^\n]/g, ' ')
  while (i < text.length) {
    const char = text[i]
    const two = text.slice(i, i + 2)
    if (quote) {
      out += char
      if (char === '\\') {
        out += text[i + 1] ?? ''
        i += 2
        continue
      }
      if (char === quote || (char === '\n' && quote !== '`')) quote = ''
      i += 1
      continue
    }
    if (two === '//' && text[i - 1] !== ':') {
      const end = text.indexOf('\n', i)
      const stop = end === -1 ? text.length : end
      out += blank(text.slice(i, stop))
      i = stop
      continue
    }
    if (two === '/*' || text.startsWith('<!--', i)) {
      const close = two === '/*' ? '*/' : '-->'
      const end = text.indexOf(close, i + 2)
      const stop = end === -1 ? text.length : end + close.length
      out += blank(text.slice(i, stop))
      i = stop
      continue
    }
    if (char === "'" || char === '"' || char === '`') quote = char
    out += char
    i += 1
  }
  return out
}

/** [{ line, text }] for every line of `text` where `pattern` matches outside a comment (a match may span lines: it counts on the line it starts). */
export function scan(text, pattern = BANNED) {
  if (pattern === BANNED && !BANNED.test(text)) return []
  if (
    pattern === PHONE_LOCALE &&
    (!text.includes('Intl.') || !text.includes('undefined'))
  )
    return []
  const code = stripComments(text)
  const every = new RegExp(pattern.source, 'g')
  const lines = new Set()
  for (const match of code.matchAll(every))
    lines.add(code.slice(0, match.index).split('\n').length)
  if (!lines.size) return []
  const original = text.split('\n')
  return [...lines].map((line) => ({ line, text: original[line - 1].trim() }))
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(js|jsx|ts|tsx|vue|mjs)$/.test(entry.name)) out.push(full)
  }
  return out
}

/** Problems as printable lines; empty when the tree is clean. */
export function check(files, read = (file) => fs.readFileSync(file, 'utf8')) {
  const problems = []
  for (const file of files) {
    const rel = path.relative(SRC, file).split(path.sep).join('/')
    const text = read(file)
    for (const rule of RULES) {
      const hits = scan(text, rule.pattern)
      const allowed = rule.allowed.find((entry) => entry.path === rel)
      if (allowed && hits.length <= allowed.lines) continue
      for (const hit of hits) {
        problems.push(
          `src/${rel}:${hit.line}: ${hit.text}` +
            (allowed
              ? `  (this file may do it on ${allowed.lines} line(s))`
              : ''),
        )
      }
    }
  }
  return problems
}

function main(args) {
  const files = args.length
    ? args
        .map((file) => path.resolve(file))
        .filter((file) => fs.existsSync(file))
    : walk(SRC)
  const problems = check(
    files.filter((file) => file.startsWith(SRC + path.sep)),
  )
  if (!problems.length) {
    console.log(`no hardcoded currency or locale in ${files.length} file(s)`)
    return 0
  }
  console.error(problems.join('\n'))
  console.error(
    `\n${problems.length} line(s) name a currency or a locale, or format in the phone's. Read the shop's instead:\n` +
      "  import { tenantCurrency, tenantLocale, formatCurrency, formatNumber, formatLocaleDate } from '@/utils/tenantFormat'\n" +
      'A record in another currency passes its own code. A real exception goes in ALLOWED or PHONE_ALLOWED of this script, with its reason.',
  )
  return 1
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exit(main(process.argv.slice(2)))
}
