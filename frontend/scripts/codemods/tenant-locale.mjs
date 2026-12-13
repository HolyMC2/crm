#!/usr/bin/env node
// Replace the currency and locale literals with the shop's own
// (src/utils/tenantFormat.js). Mechanical only; read every changed file after:
//
//   'MXN'                         → tenantCurrency()
//   default: 'MXN'  (a prop)      → default: tenantCurrency
//   'es-MX'                       → tenantLocale()
//   LOCALE from '@/utils/display' → tenantLocale()
//
// A call at module level runs before the dev boot is on the page: the script
// lists those lines so they are made lazy by hand. Vendored code is skipped.
//
// Usage (from frontend/):
//   node scripts/codemods/tenant-locale.mjs          # list what would change
//   node scripts/codemods/tenant-locale.mjs --write

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const src = path.join(root, 'src')
const write = process.argv.includes('--write')
const SKIP = [
  'vendor/',
  'components/ui/',
  'framework-ui/',
  'utils/tenantFormat.js',
]
const MODULE = '@/utils/tenantFormat'

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(js|ts|vue)$/.test(entry.name)) out.push(full)
  }
  return out
}

const isComment = (line) => /^\s*(\/\/|\/\*|\*|<!--)/.test(line)

function transform(text) {
  const used = new Set()
  const hasDisplayLocale =
    /import\s*\{[^}]*\bLOCALE\b[^}]*\}\s*from\s*['"]@\/utils\/display['"]/.test(
      text,
    )
  let out = text
  if (hasDisplayLocale) {
    out = out.replace(
      /import\s*\{([^}]*)\}\s*from\s*(['"])@\/utils\/display\2\n?/,
      (whole, names, quote) => {
        const kept = names
          .split(',')
          .map((name) => name.trim())
          .filter((name) => name && name !== 'LOCALE')
        return kept.length
          ? `import { ${kept.join(', ')} } from ${quote}@/utils/display${quote}\n`
          : ''
      },
    )
  }
  out = out
    .split('\n')
    .map((line) => {
      if (isComment(line)) return line
      let next = line
      if (hasDisplayLocale && /\bLOCALE\b/.test(next)) {
        next = next.replace(/\bLOCALE\b/g, 'tenantLocale()')
      }
      next = next
        .replace(/default:\s*(['"`])MXN\1/g, 'default: tenantCurrency')
        .replace(/(['"`])MXN\1/g, 'tenantCurrency()')
        .replace(/(['"`])es-MX\1/g, 'tenantLocale()')
      if (/\btenantCurrency\b/.test(next)) used.add('tenantCurrency')
      if (/\btenantLocale\b/.test(next)) used.add('tenantLocale')
      return next
    })
    .join('\n')
  if (out === text) return null
  return addImport(out, [...used].sort())
}

function addImport(text, names) {
  if (!names.length) return text
  const line = `import { ${names.join(', ')} } from '${MODULE}'`
  if (text.includes(`from '${MODULE}'`)) {
    throw new Error('already imports tenantFormat: merge by hand')
  }
  const lines = text.split('\n')
  let last = -1
  let open = false
  for (const [index, row] of lines.entries()) {
    if (/^import\s/.test(row))
      open =
        !/from\s+['"][^'"]+['"]\s*;?\s*$/.test(row) &&
        !/^import\s+['"]/.test(row)
    if (/^import\s/.test(row) && !open) last = index
    else if (open && /from\s+['"][^'"]+['"]\s*;?\s*$/.test(row)) {
      open = false
      last = index
    }
  }
  if (last >= 0) {
    lines.splice(last + 1, 0, line)
    return lines.join('\n')
  }
  const setup = lines.findIndex((row) => /^<script\b/.test(row))
  if (setup >= 0) lines.splice(setup + 1, 0, line)
  else lines.unshift(line, '')
  return lines.join('\n')
}

/** Lines that call the shop's values while the module loads (depth 0, outside a function). */
function moduleLevel(text) {
  const hits = []
  let depth = 0
  const script = !/<script\b/.test(text)
  let inScript = script
  for (const [index, line] of text.split('\n').entries()) {
    if (/^<script\b/.test(line)) inScript = true
    else if (/^<\/script>/.test(line)) inScript = false
    if (!inScript) continue
    const code = line.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '')
    if (
      depth === 0 &&
      /\btenant(Locale|Currency)\(\)/.test(code) &&
      !/=>|\bfunction\b/.test(code)
    ) {
      hits.push(`${index + 1}: ${line.trim()}`)
    }
    for (const char of code) {
      if (char === '{' || char === '(' || char === '[') depth += 1
      else if (char === '}' || char === ')' || char === ']') depth -= 1
    }
  }
  return hits
}

let changed = 0
for (const file of walk(src)) {
  const rel = path.relative(src, file)
  if (SKIP.some((prefix) => rel.startsWith(prefix))) continue
  const text = fs.readFileSync(file, 'utf8')
  let next
  try {
    next = transform(text)
  } catch (error) {
    console.log(`MANUAL  ${rel}: ${error.message}`)
    continue
  }
  if (next === null) continue
  changed += 1
  console.log(`${write ? 'wrote' : 'would'}  ${rel}`)
  for (const hit of moduleLevel(next)) console.log(`   module level ${hit}`)
  if (write) fs.writeFileSync(file, next)
}
console.log(`${changed} file(s)`)
