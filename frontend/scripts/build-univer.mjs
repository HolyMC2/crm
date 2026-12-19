// The sheet editor (src/hojas/univer.js: Univer and the React its UI uses) as its
// own bundle in crm/public/univer, built with esbuild before the Vite build. Split:
// Univer's ~80 hyphenation dictionaries stay chunks of their own, loaded only for
// text that needs them, so a sheet opens on ~7 MB (1.7 MB gzip) instead of 12.
// Univer is thousands of modules; inside Vite's chunking it runs the build out of
// memory, and only the Hoja page needs it. Hoja.vue reads manifest.json for the
// hashed file names and loads the bundle when a sheet opens.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))
const outdir = resolve(here, '../../crm/public/univer')
const entrySrc = resolve(here, '../src/hojas/univer.js')
const lockfile = resolve(here, '../yarn.lock')

// Cache the esbuild Univer bundle by (script + entry + yarn.lock) hash so unchanged builds
// across CI and `lab dev-refresh crm` copy the prebuilt chunks in ~50 ms instead of re-bundling.
const cacheRoot =
  process.env.CRM_UNIVER_CACHE ||
  resolve(process.env.XDG_CACHE_HOME || resolve(homedir(), '.cache'), 'muelle-ci-local/crm/univer')
let cacheDir = ''
if (process.env.CRM_UNIVER_NO_CACHE !== '1' && existsSync(lockfile)) {
  const hash = createHash('sha256')
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .update(readFileSync(entrySrc))
    .update(readFileSync(lockfile))
    .digest('hex')
    .slice(0, 16)
  cacheDir = resolve(cacheRoot, hash)
  if (existsSync(resolve(cacheDir, 'manifest.json'))) {
    rmSync(outdir, { recursive: true, force: true })
    mkdirSync(outdir, { recursive: true })
    cpSync(cacheDir, outdir, { recursive: true })
    const manifest = JSON.parse(readFileSync(resolve(outdir, 'manifest.json'), 'utf8'))
    process.stdout.write(`sheet editor (cached): ${manifest.js} ${manifest.css}\n`)
    process.exit(0)
  }
}

rmSync(outdir, { recursive: true, force: true })
mkdirSync(outdir, { recursive: true })

const result = await build({
  entryPoints: [entrySrc],
  bundle: true,
  format: 'esm',
  splitting: true,
  platform: 'browser',
  target: ['es2020'],
  minify: true,
  outdir,
  entryNames: 'hoja-editor-[hash]',
  chunkNames: 'c-[hash]',
  legalComments: 'external',
  metafile: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
})

const outputs = Object.entries(result.metafile.outputs)
const [entryFile, entry] = outputs.find(
  ([file, o]) => o.entryPoint && basename(file).startsWith('hoja-editor-'),
)
const manifest = {
  js: basename(entryFile),
  css: entry.cssBundle ? basename(entry.cssBundle) : '',
  // what the entry loads before it runs, for <link rel=modulepreload>
  preload: entry.imports
    .filter((i) => i.kind === 'import-statement')
    .map((i) => basename(i.path)),
}
writeFileSync(resolve(outdir, 'manifest.json'), JSON.stringify(manifest))
if (cacheDir) {
  try {
    mkdirSync(cacheRoot, { recursive: true })
    const tmp = `${cacheDir}.${process.pid}`
    rmSync(tmp, { recursive: true, force: true })
    cpSync(outdir, tmp, { recursive: true })
    if (!existsSync(resolve(cacheDir, 'manifest.json'))) {
      renameSync(tmp, cacheDir)
    } else {
      rmSync(tmp, { recursive: true, force: true })
    }
  } catch (err) {
    process.stderr.write(`sheet editor cache note: ${err.message}\n`)
  }
}
process.stdout.write(`sheet editor: ${manifest.js} ${manifest.css}\n`)
