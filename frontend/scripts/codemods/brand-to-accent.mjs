#!/usr/bin/env node
// `--brand*` → the shop's accent (`--muelle-accent*`), the last alias of the
// tokens migration. Three mechanical rewrites:
//
//   filled   a tag whose class list says `text-white` and whose next attribute
//            is `style="background: var(--brand)"` becomes
//            `bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]` in the
//            class list, with the style attribute gone. White is not the ink
//            of every accent: the default one is #ededed in dark mode.
//   soft     var(--brand-soft) → var(--muelle-accent-soft)
//   accent   var(--brand) and var(--brand-strong) → var(--muelle-accent)
//
// What it cannot decide it prints: a rewritten line that still pairs the
// accent with white text needs its ink set by hand.
//
// Usage: node scripts/codemods/brand-to-accent.mjs [--dry] [dir...]
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const dry = args.includes('--dry')
const roots = args.filter((a) => !a.startsWith('--'))
if (!roots.length) roots.push('src')

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(p)
    else if (/\.(vue|js|ts|css)$/.test(p)) yield p
  }
}

const FILLED =
  /class="([^"]*?)\btext-white\b([^"]*)"(\s+)style="background: var\(--brand\)"/g
const FILL = 'bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'

export function rewrite(source) {
  let filled = 0
  let renamed = 0
  const out = source
    .replace(FILLED, (_, before, after) => {
      filled += 1
      return `class="${before}${FILL}${after}"`
    })
    .replace(/var\(--brand-soft\)/g, () => {
      renamed += 1
      return 'var(--muelle-accent-soft)'
    })
    .replace(/var\(--brand(-strong)?\)/g, () => {
      renamed += 1
      return 'var(--muelle-accent)'
    })
  return { out, filled, renamed }
}

const isMain = process.argv[1] === new URL(import.meta.url).pathname
if (isMain) {
  let files = 0
  let filled = 0
  let renamed = 0
  for (const root of roots) {
    for (const file of walk(root)) {
      const source = fs.readFileSync(file, 'utf8')
      if (!source.includes('--brand')) continue
      const result = rewrite(source)
      if (result.out === source) continue
      files += 1
      filled += result.filled
      renamed += result.renamed
      if (!dry) fs.writeFileSync(file, result.out)
      const before = source.split('\n')
      result.out.split('\n').forEach((line, i) => {
        if (line === before[i] || !/muelle-accent\)(?!\])/.test(line)) return
        const near = result.out
          .split('\n')
          .slice(Math.max(0, i - 3), i + 1)
          .join(' ')
        if (/text-white|#fff\b/.test(near))
          console.log(`review ink: ${file}:${i + 1}`)
      })
    }
  }
  console.log(
    `${dry ? 'would rewrite' : 'rewrote'} ${files} files: ${filled} filled, ${renamed} renamed`,
  )
}
