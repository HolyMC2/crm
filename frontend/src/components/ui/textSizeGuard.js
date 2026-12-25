// Vendored from muelle/workspace/packages/ui@0.9.0 (79217bbcadd2). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory.
// Text is sized in rem, so that it follows the size each person chose in their phone (textScale.js). This refuses a
// size in px, at commit and at land: node textSizeGuard.js <file or folder>…
// What is not read on a person's screen keeps its px and says which of these it is, on its line or the one above:
//   text-size: px (paper)     a ticket or a label, printed
//   text-size: px (barcode)   what a reader reads
//   text-size: px (canvas)    drawn into a picture of a fixed size
//   text-size: px (email)     a message read in another program
// `text-size: px in this file (paper)` in a file's first lines speaks for all of it.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'

const WHY = '\\((?:paper|barcode|canvas|email)\\)'
const HERE = new RegExp(`text-size: px ${WHY}`)
const WHOLE = new RegExp(`text-size: px in this file ${WHY}`)
const KINDS = new Set(['.vue', '.js', '.ts', '.jsx', '.tsx', '.css', '.scss'])
const PX = [
  [/(?<![\w-])(?:text|leading)-\[(\d*\.?\d+)px\]/g, (px, found) => found.replace(/\[.*/, `[${px / 16}rem]`)],
  [/(?<![\w-])(?:font-size|line-height):\s*(\d*\.?\d+)px/g, (px, found) => found.replace(/[\d.]+px$/, `${px / 16}rem`)],
  [/(?<![\w-])font:[^;{}\n]*?(\d*\.?\d+)px/g, (px) => `font: … ${px / 16}rem`],
  [/(?<![\w-])fontSize:\s*['"`](\d*\.?\d+)px/g, (px) => `fontSize: '${px / 16}rem'`],
]

export function pxSizes(text) {
  const lines = text.split('\n')
  if (lines.slice(0, 15).some((line) => WHOLE.test(line))) return []
  return lines.flatMap((line, i) =>
    HERE.test(line) || HERE.test(lines[i - 1] ?? '')
      ? []
      : PX.flatMap(([pattern, write]) =>
          [...line.matchAll(pattern)].filter((m) => Number(m[1]) > 0).map((m) => ({ line: i + 1, found: m[0], write: write(Number(m[1]), m[0]) })),
        ),
  )
}

const files = (at) =>
  statSync(at).isDirectory()
    ? readdirSync(at).filter((name) => name !== 'node_modules').flatMap((name) => files(join(at, name)))
    : KINDS.has(extname(at)) ? [at] : []

if (process.argv[1]?.endsWith('textSizeGuard.js')) {
  const wrong = process.argv.slice(2).flatMap(files).flatMap((file) => pxSizes(readFileSync(file, 'utf8')).map((one) => ({ file, ...one })))
  for (const { file, line, found, write } of wrong) console.error(`${file}:${line}: «${found}» does not follow the phone's text size: write «${write}»`)
  if (wrong.length) {
    console.error(`${wrong.length} text sizes in px. For paper, a barcode, a canvas or an e-mail, say so: ${process.argv[1]}`)
    process.exit(1)
  }
}
