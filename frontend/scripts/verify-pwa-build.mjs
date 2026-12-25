import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const output = process.argv[2]
  ? resolve(process.argv[2])
  : resolve(here, '../../crm/public/frontend')
const worker = readFileSync(join(output, 'sw.js'), 'utf8')
// The worker's scope (/assets/crm/frontend/) never controls a /crm page, so a
// precache is only a download on every first visit and deploy (F22). Only
// the web manifest, which vite-plugin-pwa always adds, may stay.
const precached = [...worker.matchAll(/\burl\s*:\s*["']([^"']+)["']/g)]
  .map((m) => m[1])
  .filter((url) => url !== 'manifest.webmanifest')
assert.deepEqual(precached, [], 'CRM service worker precaches files')
// The output also keeps previous builds' chunks for open tabs
// (retain-builds.mjs); build-files.json names this build's.
const current = JSON.parse(
  readFileSync(join(output, 'build-files.json'), 'utf8'),
)
const assets = current.files
  .filter((file) => /\.(?:css|js)$/.test(file))
  .map((file) => file.replace(/^assets\//, ''))
assert(assets.length > 0, 'CRM build has no JavaScript or CSS assets')
for (const name of assets)
  assert(
    statSync(join(output, 'assets', name)).isFile(),
    `Missing asset: ${name}`,
  )
const html = readFileSync(join(output, 'index.html'), 'utf8')
for (const [, file] of html.matchAll(
  /(?:src|href)="\/assets\/crm\/frontend\/([^"?#]+)"/g,
)) {
  assert(
    statSync(join(output, file)).isFile(),
    `Missing HTML dependency: ${file}`,
  )
}
assert(worker.includes('push-sw.js'), 'CRM push handler is missing')
// «Compartir › Muelle»: the manifest's address is the one the worker answers,
// inside the worker's own scope. Out of it, the POST would reach the server.
const manifest = JSON.parse(
  readFileSync(join(output, 'manifest.webmanifest'), 'utf8'),
)
const share = manifest.share_target?.action || ''
assert(
  share.startsWith('/assets/crm/frontend/'),
  `The share target is outside the worker's scope: ${share}`,
)
assert(worker.includes('recibido-sw.js'), 'CRM share handler is missing')
// A phone that installed Muelle keeps the entry it read in the manifest: a type
// or a field that goes away is a share that stops arriving there.
const { params } = manifest.share_target
assert.deepEqual(
  [params.title, params.text, params.url, params.files[0].name],
  ['title', 'text', 'url', 'files'],
  'The share target renamed a field',
)
for (const type of [
  'image/*',
  'video/*',
  'application/pdf',
  '.pdf',
  'text/xml',
  'application/xml',
  '.xml',
])
  assert(
    params.files[0].accept.includes(type),
    `The share target no longer takes ${type}`,
  )
assert(
  readFileSync(join(output, 'recibido-sw.js'), 'utf8').includes(`'${share}'`),
  `The worker does not answer the share target ${share}`,
)
console.log(
  `CRM PWA verified: ${assets.length} JavaScript/CSS assets, nothing precached`,
)
