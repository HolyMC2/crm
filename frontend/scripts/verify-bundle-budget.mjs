// Bundle budgets. Fails the build (and CI's frontend build job) on a regression.
//  1. First load: the entry chunk with its static
//     imports ≤ 180 KB gzip, the global stylesheet ≤ 72 KB gzip.
//  2. Daily routes (CRM program SPEC §4): what a daily route statically loads
//     before it can paint — the entry, the shell, the Ventas frame where the
//     route has one, and the page — ≤ 60 script files and ≤ 2.5 MB of JS.
//     Admin screens (forms, automations, score rules, social, campaigns,
//     webshop, workload) never load on a daily route.
//  3. Browser floor (vite.config.js BROWSERS): no stylesheet has a media query
//     in range syntax (`width>=640px`), which Safari before 16.4 and Chrome
//     before 104 never match.
//  4. Colour variables: the global stylesheet carries only the frappe-ui ones
//     something reads (tailwind/leanTokens.js). Every one a built file names,
//     or can make with a name it composes, is in it.
// `node scripts/verify-bundle-budget.mjs [outDir] [--report]` prints every
// route; a failure names the route and the files that grew it.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { GUEST_TOKENS, tokensIn } from '../tailwind/leanTokens.js'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const report = args.includes('--report')
const outArg = args.find((arg) => !arg.startsWith('--'))
const output = outArg
  ? resolve(outArg)
  : resolve(here, '../../crm/public/frontend')

// CSS may grow for the shell's look and motion; entry JS stays where it is,
// because the feeling of speed is the first paint.
export const BUDGET = { js: 180 * 1024, css: 72 * 1024 }
export const ROUTE_BUDGET = { files: 60, bytes: 2.5 * 1024 * 1024 }
// Components a route mounts at once: MuelleShell (App), and on Ventas
// routes CrmRuntime + VentasFrame around the page.
const SHELL = ['MuelleShell']
const VENTAS = [...SHELL, 'CrmRuntime', 'VentasFrame']
export const DAILY_ROUTES = {
  '/crm/hoy': [...SHELL, 'Hoy'],
  '/crm/pendientes': [...SHELL, 'Pendientes'],
  '/crm/contactos': [...SHELL, 'Contactos'],
  '/crm/deals': [...VENTAS, 'DealsView'],
  '/crm/prospectos': [...VENTAS, 'Prospectos'],
  '/crm/inbox': [...VENTAS, 'Inbox'],
  '/crm/dashboard': [...VENTAS, 'Dashboard'],
  // Documentos (Shell SPEC §6 DD12): the hub, a list and a record.
  '/crm/documentos': [...SHELL, 'DocumentosHub'],
  '/crm/documentos/facturas': [...SHELL, 'DocumentosSplit'],
  '/crm/documentos/facturas/:name': [...SHELL, 'DocumentosSplit'],
  '/crm/documentos/facturas/nuevo': [...SHELL, 'DocumentoNuevo'],
}
export const ADMIN_SCREENS = [
  'Forms',
  'FormBuilder',
  'AutomationWorkspace',
  'ScoreRules',
  'SocialCalendar',
  'SocialEvergreen',
  'SocialMentions',
  'Campaigns',
  'CampaignDetail',
  'Webshop',
  'WorkloadView',
]

const STATIC_IMPORT =
  /(?:^|[;\s}])import\s*(?:[\w*{}\s,$]+from\s*)?["']\.\/([^"']+\.js)["']/g

export function staticGraph(dir, entries) {
  const seen = new Set()
  const stack = [...entries]
  while (stack.length) {
    const file = stack.pop()
    if (seen.has(file)) continue
    seen.add(file)
    const source = readFileSync(join(dir, file), 'utf8')
    for (const [, next] of source.matchAll(STATIC_IMPORT))
      stack.push(join(dirname(file), next))
  }
  return [...seen]
}

/** This build's files: build-files.json when the output retains old builds. */
export function currentFiles(dir) {
  const ledger = join(dir, 'build-files.json')
  if (existsSync(ledger)) return JSON.parse(readFileSync(ledger, 'utf8')).files
  return readdirSync(join(dir, 'assets')).map((name) => `assets/${name}`)
}

export function chunkFor(files, component) {
  const pattern = new RegExp(`^assets/${component}-[\\w-]{8}\\.js$`)
  return files.find((file) => pattern.test(file))
}

export function routeLoad(dir, entry, files, components) {
  const chunks = components.map((name) => {
    const chunk = chunkFor(files, name)
    if (!chunk)
      throw new Error(`no chunk for ${name}: renamed? update DAILY_ROUTES`)
    return chunk
  })
  const js = staticGraph(dir, [entry, ...chunks]).filter((f) =>
    f.endsWith('.js'),
  )
  const bytes = js.reduce(
    (sum, file) => sum + statSync(join(dir, file)).size,
    0,
  )
  const admin = js.filter((file) =>
    ADMIN_SCREENS.some((name) =>
      new RegExp(`^assets/${name}-[\\w-]{8}\\.js$`).test(file),
    ),
  )
  return { files: js, bytes, admin }
}

/** The `@media` preludes of a stylesheet that compare with `<` or `>`. */
export function rangeMediaQueries(css) {
  return [...css.matchAll(/@media[^{]*[<>][^{]*/g)].map((m) => m[0].trim())
}

/** The frappe-ui variables a text or another app's script asks for that `sheet` does not declare. */
export function missingTokens(sheet, text = '', declared = null) {
  const known =
    declared ||
    new Set([...sheet.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name))
  return [...GUEST_TOKENS, ...tokensIn(text)].filter(
    (token) => !known.has(token),
  )
}

function main() {
  const html = readFileSync(join(output, 'index.html'), 'utf8')
  const gz = (file) =>
    gzipSync(readFileSync(join(output, file)), { level: 9 }).length
  const entry = html.match(/assets\/index-[\w-]+\.js/)?.[0]
  const styles = [...html.matchAll(/assets\/[\w.-]+\.css/g)].map((m) => m[0])
  if (!entry) throw new Error('CRM build has no entry chunk in index.html')
  const js = staticGraph(output, [entry]).reduce(
    (sum, file) => sum + gz(file),
    0,
  )
  const css = styles.reduce((sum, file) => sum + gz(file), 0)
  const kb = (n) => `${(n / 1024).toFixed(1)} KB`
  const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`
  const failures = []
  if (js > BUDGET.js)
    failures.push(`entry JS ${kb(js)} gzip > ${kb(BUDGET.js)}`)
  if (css > BUDGET.css) failures.push(`CSS ${kb(css)} gzip > ${kb(BUDGET.css)}`)

  const files = currentFiles(output)
  for (const file of files.filter((name) => name.endsWith('.css'))) {
    const ranges = rangeMediaQueries(readFileSync(join(output, file), 'utf8'))
    if (ranges.length)
      failures.push(
        `${file} has ${ranges.length} media queries in range syntax (${ranges.slice(0, 2).join(', ')}); keep build.target at BROWSERS`,
      )
  }
  const sheet = styles
    .map((file) => readFileSync(join(output, file), 'utf8'))
    .join('')
  const declared = new Set(
    [...sheet.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name),
  )
  for (const file of files.filter((name) => /\.(js|css)$/.test(name))) {
    const missing = missingTokens(
      sheet,
      readFileSync(join(output, file), 'utf8'),
      declared,
    )
    if (missing.length)
      failures.push(
        `${file} reads ${missing.length} frappe-ui variables the stylesheet dropped (${missing.slice(0, 3).join(', ')}); tailwind/leanTokens.js did not see where`,
      )
  }
  const lines = []
  for (const [route, components] of Object.entries(DAILY_ROUTES)) {
    let load
    try {
      load = routeLoad(output, entry, files, components)
    } catch (error) {
      failures.push(`${route}: ${error.message}`)
      continue
    }
    lines.push(
      `${route.padEnd(16)} ${String(load.files.length).padStart(3)} files ${mb(load.bytes)}`,
    )
    if (load.files.length > ROUTE_BUDGET.files)
      failures.push(
        `${route} loads ${load.files.length} script files > ${ROUTE_BUDGET.files}`,
      )
    if (load.bytes > ROUTE_BUDGET.bytes) {
      const biggest = load.files
        .map((file) => [file, statSync(join(output, file)).size])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([file, size]) => `${file} ${kb(size)}`)
      failures.push(
        `${route} loads ${mb(load.bytes)} JS > ${mb(ROUTE_BUDGET.bytes)} (largest: ${biggest.join(', ')})`,
      )
    }
    if (load.admin.length)
      failures.push(
        `${route} statically loads admin screens: ${load.admin.join(', ')}`,
      )
  }
  if (report || failures.length) console.log(lines.join('\n'))
  if (failures.length) {
    console.error(`CRM bundle budget exceeded:\n  ${failures.join('\n  ')}`)
    process.exit(1)
  }
  console.log(
    `CRM bundle budget: entry JS ${kb(js)}, CSS ${kb(css)} (gzip); ${Object.keys(DAILY_ROUTES).length} daily routes within ${ROUTE_BUDGET.files} files / ${mb(ROUTE_BUDGET.bytes)}`,
  )
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main()
