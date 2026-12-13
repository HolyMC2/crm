#!/usr/bin/env node
// No code in src/ names a currency or a locale: amounts and dates read the
// shop's own (src/utils/tenantFormat.js). Fails on `MXN`, `es-MX` or `es_MX`
// anywhere outside a comment: a string, a template, an identifier.
//
// ALLOWED lists the files that name one on purpose, each with its reason and
// the exact number of lines that do. A new literal there fails too.
//
//   node scripts/verify-no-hardcoded-locale.mjs            # the whole of src/
//   node scripts/verify-no-hardcoded-locale.mjs <file>...  # these files

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(root, 'src')

export const BANNED = /(?<![A-Za-z0-9_])(?:MXN|es[-_]MX)(?![A-Za-z0-9_])/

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

/** [{ line, text }] for every line of `text` that names a currency or a locale outside a comment. */
export function scan(text) {
  const original = text.split('\n')
  return stripComments(text)
    .split('\n')
    .map((code, index) => ({ line: index + 1, code, text: original[index] }))
    .filter((row) => BANNED.test(row.code))
    .map(({ line, text: source }) => ({ line, text: source.trim() }))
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
    const hits = scan(read(file))
    const allowed = ALLOWED.find((entry) => entry.path === rel)
    if (allowed && hits.length <= allowed.lines) continue
    for (const hit of hits) {
      problems.push(
        `src/${rel}:${hit.line}: ${hit.text}` +
          (allowed
            ? `  (this file may name it on ${allowed.lines} line(s))`
            : ''),
      )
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
    `\n${problems.length} line(s) name a currency or a locale. Read the shop's instead:\n` +
      "  import { tenantCurrency, tenantLocale, formatCurrency, formatNumber, formatLocaleDate } from '@/utils/tenantFormat'\n" +
      'A record in another currency passes its own code. A real exception goes in ALLOWED of this script, with its reason.',
  )
  return 1
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exit(main(process.argv.slice(2)))
}
