// Printing shipping labels: remembered per computer and per label size,
// separate from the sticker printer. PDF through QZ on desktop, shared PDF on
// phones, ZPL only when the person marked that printer as ZPL, and never a void
// label.
import { printDirect, directProblem } from '@/composables/etiquetasDirecto'
import { enviosApi } from './api'

const STORAGE_PREFIX = 'muelle:envios:impresora:'

export function labelSizeKey(job) {
  const w = Math.round(Number(job?.width_mm || 0))
  const h = Math.round(Number(job?.height_mm || 0))
  return w > 0 && h > 0 ? `${w}x${h}` : 'default'
}

export function savedShippingPrinter(sizeKey = 'default') {
  try {
    const raw = globalThis.localStorage?.getItem(`${STORAGE_PREFIX}${sizeKey}`)
    if (!raw) return { name: '', zpl: false }
    const parsed = JSON.parse(raw)
    return {
      name: String(parsed?.name || ''),
      zpl: Boolean(parsed?.zpl),
    }
  } catch {
    return { name: '', zpl: false }
  }
}

export function rememberShippingPrinter(
  sizeKey = 'default',
  { name = '', zpl = false } = {},
) {
  try {
    const key = `${STORAGE_PREFIX}${sizeKey}`
    if (!name) {
      globalThis.localStorage?.removeItem(key)
      return
    }
    globalThis.localStorage?.setItem(
      key,
      JSON.stringify({ name: String(name), zpl: Boolean(zpl) }),
    )
  } catch {
    // Private browsing or blocked storage: print still works without memory.
  }
}

export function base64ToBlob(base64, mime = 'application/pdf') {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

async function shareOrOpenPdf(job) {
  const blob = base64ToBlob(job.content, 'application/pdf')
  const filename = `${job.shipment || 'label'}.pdf`
  const file =
    typeof File === 'function'
      ? new File([blob], filename, { type: 'application/pdf' })
      : null
  if (
    file &&
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    await navigator.share({ files: [file], title: filename })
    return { ok: true }
  }
  const url = URL.createObjectURL(blob)
  globalThis.open?.(url, '_blank', 'noopener')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return { ok: true }
}

async function printOneJob(job, { phone = false, printer = null } = {}) {
  if (job.void) {
    return {
      ok: false,
      reason: __('A void label cannot be printed.', null, 'Envios'),
    }
  }
  const sizeKey = labelSizeKey(job)
  const chosen = printer ?? savedShippingPrinter(sizeKey)
  const fmt = String(job.format || 'PDF').toUpperCase()
  if (!phone && chosen?.name) {
    if (fmt === 'ZPL') {
      if (!chosen.zpl) {
        return {
          ok: false,
          reason: __(
            'Mark this printer as ZPL to print ZPL labels.',
            null,
            'Envios',
          ),
        }
      }
      try {
        const { printRawViaQz } = await import('@/services/doco/qzTray')
        await printRawViaQz(atob(job.content), {
          printerName: chosen.name,
          jobName: job.shipment || 'Envio',
        })
        return { ok: true }
      } catch (error) {
        return { ok: false, reason: directProblem(error, chosen.name) }
      }
    }
    return printDirect(job.content, {
      printer: chosen.name,
      layout: {
        w_mm: Number(job.width_mm) || 102,
        h_mm: Number(job.height_mm) || 152,
      },
      title: job.shipment || 'Envio',
    })
  }
  if (fmt === 'ZPL') {
    return {
      ok: false,
      reason: __(
        'ZPL labels need a printer marked as ZPL on a computer.',
        null,
        'Envios',
      ),
    }
  }
  return shareOrOpenPdf(job)
}

/** Fetches printable label files, prints or shares them, and marks what printed. */
export async function printLabels(
  shipments,
  { phone = false, printer = null } = {},
) {
  const names = Array.isArray(shipments) ? shipments : [shipments]
  const answer = await enviosApi('print_jobs', { shipments: names })
  const jobs = (answer?.jobs || []).filter((job) => !job.void && job.content)
  if (!jobs.length) {
    return {
      ok: false,
      printed: [],
      missing: answer?.missing || [],
      reason: __('There is no ready label to print.', null, 'Envios'),
    }
  }
  const printed = []
  for (const job of jobs) {
    const out = await printOneJob(job, { phone, printer })
    if (!out.ok) {
      return {
        ok: false,
        printed,
        missing: answer?.missing || [],
        reason: out.reason,
      }
    }
    printed.push({ shipment: job.shipment, sha256: job.sha256 })
  }
  if (printed.length) {
    await enviosApi('mark_printed', { printed }).catch(() => {})
  }
  return { ok: true, printed, missing: answer?.missing || [], reason: '' }
}
