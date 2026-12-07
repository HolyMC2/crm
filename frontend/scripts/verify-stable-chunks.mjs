import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Page chunks keep their file names across builds, so phones keep them cached
// after a deploy. That holds while only the entry names the chunk with the
// route table (the `app` group in vite.config.js): the table lists every
// page's file, so it takes a new name whenever any page changes, and every
// chunk that names it would take a new name with it.
const here = dirname(fileURLToPath(import.meta.url))
const output = process.argv[2]
  ? resolve(process.argv[2])
  : resolve(here, '../../crm/public/frontend')

const html = readFileSync(join(output, 'index.html'), 'utf8')
const entry = html.match(/assets\/index-[\w-]+\.js/)?.[0]
assert(entry, 'CRM build has no entry chunk in index.html')
const scripts = JSON.parse(
  readFileSync(join(output, 'build-files.json'), 'utf8'),
).files.filter((file) => file.endsWith('.js'))
const app = scripts.filter((file) => /^assets\/app-[\w-]+\.js$/.test(file))
assert.equal(
  app.length,
  1,
  `expected one app chunk (main.js and router.js), found ${app.length}`,
)
const appName = app[0].slice('assets/'.length)
const naming = scripts.filter(
  (file) =>
    file !== entry &&
    file !== app[0] &&
    readFileSync(join(output, file), 'utf8').includes(appName),
)
assert.deepEqual(
  naming,
  [],
  `these chunks name the route table's chunk ${appName}; read the router through ` +
    `utils/appRouter.js instead of importing '@/router', or every page is renamed on each build`,
)
console.log(
  `CRM stable chunks: only the entry names ${appName} (${scripts.length} scripts)`,
)
