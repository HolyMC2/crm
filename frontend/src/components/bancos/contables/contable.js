// What the accounting pages share: how a change reads, what a failed read
// says, and the file a page hands over.
import { errorText } from '@/components/bancos/bancos'

/** «+23.5%», «−8.0%»; past ten times over the figure says nothing more. */
export function deltaText(pct) {
  if (pct === null || pct === undefined || !Number.isFinite(Number(pct)))
    return ''
  const n = Number(pct)
  if (Math.abs(n) >= 1000) return n > 0 ? '>+999%' : '<−999%'
  const text = `${Math.abs(n).toFixed(1)}%`
  return n > 0 ? `+${text}` : n < 0 ? `−${text}` : text
}

/**
 * A change is good or bad only where the figure has a side: `good` is 1 when
 * more is better (income, profit), -1 when less is (cost, expense), 0 neither.
 */
export function deltaTone(pct, good = 0) {
  const n = Number(pct)
  if (!good || !Number.isFinite(n) || n === 0) return 'text-ink-gray-6'
  return n * good > 0 ? 'text-ink-green-7' : 'text-ink-red-7'
}

/** A failed read as the pane's state: refused, or something to try again. */
export function readProblem(error) {
  const denied =
    error?.exc_type === 'PermissionError' || Number(error?.status) === 403
  return { state: denied ? 'denied' : 'error', message: errorText(error) }
}

/** Hands the server's CSV over as a file; the mark lets Excel read accents. */
export function downloadCsv(file, fallbackName) {
  if (!file?.csv) return
  const url = URL.createObjectURL(
    new Blob([`\uFEFF${file.csv}`], { type: 'text/csv;charset=utf-8;' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = file.filename || fallbackName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
