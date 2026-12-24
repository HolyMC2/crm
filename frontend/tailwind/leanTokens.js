import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cssVariables } from 'frappe-ui/tailwind/tokens'

// frappe-ui's preset declares its whole palette on :root and again for dark:
// 696 variables, twelve hues with every step, of which the app reads a third.
// This PostCSS step runs after Tailwind and leaves in the global stylesheet
// the ones something reads. It also drops the fallback of `var(--x, …)` when
// the same sheet declares --x on :root, where it is never reached.
//
// A name counts as read when a source mentions it, comments included. A name
// composed at runtime (`--ink-${hue}-7`) keeps every variable it can make, so
// write out the parts you know. A name composed whole (`--${name}`) cannot be
// seen. scripts/verify-bundle-budget.mjs reads the finished build the same way
// and fails when a file asks for a variable that is not there.

const FRONTEND = dirname(dirname(fileURLToPath(import.meta.url)))
const FRAPPE_UI = dirname(
  dirname(createRequire(import.meta.url).resolve('frappe-ui/tailwind/tokens')),
)
const SOURCES = [
  join(FRONTEND, 'index.html'),
  join(FRONTEND, 'src'),
  join(FRAPPE_UI, 'src'),
  join(FRAPPE_UI, 'experimental'),
  join(FRAPPE_UI, 'icons'),
]
const READABLE = /\.(vue|[jt]sx?|css|html)$/
const NOT_SHIPPED =
  /^(node_modules|docs|stories)$|\.(story|stories|playground|cy|test|spec)\./

export const TOKENS = new Set([
  ...Object.keys(cssVariables.light),
  ...Object.keys(cssVariables.dark),
])

/** Read by scripts other apps load into the page: doco's Equipo sheet (useEquipo.js `loadSheet`). */
export const GUEST_TOKENS = [
  '--green-400',
  '--green-700',
  '--red-400',
  '--red-600',
]

const MENTION = /--[a-z][\w-]*(?:\$\{[^}]*\}[\w-]*)*(?:['"`]\s*\+)?/g
const COMPOSED = /\$\{[^}]*\}|['"`]\s*\+$/

/** The frappe-ui variables a text names, or can make with a name it composes. */
export function tokensIn(text) {
  const found = new Set()
  const shapes = new Set()
  for (const [mention] of text.matchAll(MENTION)) {
    if (TOKENS.has(mention)) found.add(mention)
    else if (COMPOSED.test(mention))
      shapes.add(
        mention
          .replace(/\$\{[^}]*\}/g, '[\\w-]*')
          .replace(/['"`]\s*\+$/, '[\\w-]*'),
      )
  }
  for (const shape of shapes) {
    const whole = new RegExp(`^${shape}$`)
    for (const token of TOKENS) if (whole.test(token)) found.add(token)
  }
  return found
}

function* filesIn(path) {
  if (!statSync(path).isDirectory()) return yield path
  for (const name of readdirSync(path)) {
    if (NOT_SHIPPED.test(name)) continue
    const child = join(path, name)
    if (statSync(child).isDirectory()) yield* filesIn(child)
    else if (READABLE.test(name)) yield child
  }
}

const seen = new Map()
function tokensOf(file) {
  const { mtimeMs } = statSync(file)
  const kept = seen.get(file)
  if (kept?.mtimeMs === mtimeMs) return kept.tokens
  const tokens = tokensIn(readFileSync(file, 'utf8'))
  seen.set(file, { mtimeMs, tokens })
  return tokens
}

/** `var(--x, fallback)` → `var(--x)` for the names in `declared`. */
export function withoutFallbacks(value, declared) {
  let out = ''
  let at = 0
  for (;;) {
    const start = value.indexOf('var(', at)
    if (start < 0) return out + value.slice(at)
    const name = /^var\(\s*(--[\w-]+)\s*,/.exec(value.slice(start))?.[1]
    if (!declared.has(name)) {
      out += value.slice(at, start + 4)
      at = start + 4
      continue
    }
    let end = start + 4
    for (let depth = 1; depth && end < value.length; end++) {
      if (value[end] === '(') depth++
      if (value[end] === ')') depth--
    }
    out += `${value.slice(at, start)}var(${name})`
    at = end
  }
}

export function leanTokens({ sources = SOURCES, guests = GUEST_TOKENS } = {}) {
  return {
    postcssPlugin: 'lean-tokens',
    OnceExit(root, { result }) {
      const onRoot = new Set()
      const values = new Map()
      const read = new Set(guests)
      const ownFiles = new Set()
      root.walkDecls((decl) => {
        ownFiles.add(decl.source?.input.file)
        if (!TOKENS.has(decl.prop)) {
          for (const token of tokensIn(decl.value)) read.add(token)
          return
        }
        if (decl.parent.selectors?.includes(':root')) onRoot.add(decl.prop)
        if (!values.has(decl.prop)) values.set(decl.prop, [])
        values.get(decl.prop).push(decl.value)
      })
      if (!onRoot.size) return

      // The sheet's own files are read above, compiled: a declaration there is
      // not a reader.
      for (const source of sources)
        for (const file of filesIn(source))
          if (!ownFiles.has(file))
            for (const token of tokensOf(file)) read.add(token)
      // Tailwind watches the scripts and components; the other sheets are ours.
      result.messages.push({
        type: 'dir-dependency',
        plugin: 'lean-tokens',
        dir: join(FRONTEND, 'src'),
        glob: '**/*.css',
        parent: result.opts.from,
      })
      // A variable that is read reads the ones in its own value.
      for (const token of read)
        for (const value of values.get(token) || [])
          for (const next of tokensIn(value)) read.add(next)

      root.walkDecls((decl) => {
        if (TOKENS.has(decl.prop) && !read.has(decl.prop)) {
          const rule = decl.parent
          decl.remove()
          if (!rule.nodes.length) rule.remove()
        } else if (decl.value.includes('var('))
          decl.value = withoutFallbacks(decl.value, onRoot)
      })
    },
  }
}
leanTokens.postcss = true
