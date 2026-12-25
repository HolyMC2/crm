import { tenantLocale } from '@/utils/tenantFormat'

// The «⋯» tools of a record (Shell SPEC §6 DD5): which tools show, in what
// order, and why one is off. Pure, so the sheet stays a thin view and tests
// can read the rules. Permissions come from the server (`record.actions`,
// Frappe permissions and docstatus); a refused tool keeps its reason. A label
// says what the tool does: a row's second line (`hint`) is only a state or the
// reason it is off, never a gloss.

/** The tools sheet entries for a record, in order. */
export function toolsFor(
  record,
  { wide = false, avisame = false, camera = false, extra = [] } = {},
) {
  if (!record) return []
  const a = record.actions || {}
  const docstatus = record.header?.docstatus ?? record.doc?.docstatus ?? 0
  const submittable = !!record.submittable
  const tool = (key, label, icon, opts = {}) => {
    const action = opts.action ? a[opts.action] : null
    return {
      key,
      label,
      icon,
      allowed: action ? !!action.allowed : true,
      reason: action && !action.allowed ? action.reason || '' : '',
      danger: !!opts.danger,
    }
  }
  const out = [
    tool('assign', 'Asignar', 'lucide-user-plus', { action: 'assign' }),
    tool('comment', 'Comentar', 'lucide-message-square', {
      action: 'comment',
    }),
    tool('tag', 'Etiquetar', 'lucide-tag'),
    tool('attach', 'Adjuntar', 'lucide-paperclip', { action: 'attach' }),
    ...(camera
      ? [tool('camera', 'Tomar foto', 'lucide-camera', { action: 'attach' })]
      : []),
    tool('share', 'Compartir', 'lucide-square-arrow-out-up-right'),
    tool('team', 'Compartir con tu equipo', 'lucide-users'),
    tool('print', 'Imprimir o PDF', 'lucide-file-text', { action: 'print' }),
  ]
  if (avisame) out.push(tool('avisame', 'Avísame…', 'lucide-bell-ring'))
  for (const entry of extra || []) if (entry?.key) out.push({ ...entry })
  out.push(
    tool('duplicate', 'Duplicar', 'lucide-copy', { action: 'duplicate' }),
    tool('link', 'Copiar enlace', 'lucide-link'),
  )
  if (submittable && docstatus === 1)
    out.push(
      tool('cancel', 'Cancelar', 'lucide-circle-x', {
        action: 'cancel',
        danger: true,
      }),
    )
  if (submittable && docstatus === 2)
    out.push(
      tool('amend', 'Modificar', 'lucide-file-pen-line', { action: 'amend' }),
    )
  if (docstatus !== 1)
    out.push(
      tool('delete', 'Eliminar', 'lucide-trash-2', {
        action: 'delete',
        danger: true,
      }),
    )
  if (wide)
    out.push(tool('desk', 'Abrir en escritorio', 'lucide-external-link'))
  return out
}

/** Desk's form URL (only «Abrir en escritorio» at ≥1024 uses it). */
export function deskUrl(doctype, name) {
  const slug = String(doctype || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
  return `/app/${slug}/${encodeURIComponent(name)}`
}

/** A profile's say on the print-format picker (Shell D2): `only` keeps just those formats (when at least one of them exists), `hide` drops internal ones, `labels` and `hints` give Spanish names and a line, `first` is the default and goes on top. */
export function curateFormats(formats, curate) {
  const list = Array.isArray(formats) ? formats : []
  if (!curate) return list
  const { hide = [], labels = {}, hints = {}, standIn = {} } = curate
  const present = new Set(list.map((f) => f.name))
  const replaced = {}
  for (const [missing, standing] of Object.entries(standIn))
    if (!present.has(missing) && present.has(standing))
      replaced[standing] = missing
  const swap = (name) =>
    Object.keys(replaced).find((s) => replaced[s] === name) || name
  const only = curate.only?.map(swap)
  const first = curate.first && swap(curate.first)
  // The owner's default (Desk, «Formatos de impresión» or «Cambiar con Muelle»: the
  // Property Setter `default_print_format`, `owner_default` from the server) wins over
  // the profile's `first`, and `only` never leaves it out; else `first` (Shell D12).
  const owner = list.find((f) => f.owner_default)?.name
  let out = list.filter((f) => !hide.includes(f.name))
  if (only?.length) {
    // in the profile's order, which is the order they are offered in
    const kept = only
      .map((name) => out.find((f) => f.name === name))
      .filter(Boolean)
    const theirs = out.filter((f) => f.name === owner && !kept.includes(f))
    if (kept.length) out = [...theirs, ...kept]
  }
  out = out.map((f) => ({
    ...f,
    label: labels[f.name] || labels[replaced[f.name]] || f.label,
    hint: hints[f.name] || hints[replaced[f.name]] || f.hint || '',
  }))
  const top =
    (owner && out.find((f) => f.name === owner)) ||
    (first && out.find((f) => f.name === first))
  if (top) {
    out = [top, ...out.filter((f) => f !== top)].map((f) => ({
      ...f,
      default: f === top,
    }))
  } else if (out.length && !out.some((f) => f.default)) {
    out[0] = { ...out[0], default: true }
  }
  return out
}

/** The PDF of a record in one print format, in the language of the shop's country. */
export function pdfUrl(doctype, name, format = '') {
  const params = new URLSearchParams({ doctype, name })
  const language = tenantLocale()
  if (language) params.set('language', language)
  if (format) params.set('format', format)
  return `/api/method/frappe.utils.print_format.download_pdf?${params}`
}

/** The record's shell link, absolute, for «Copiar enlace» and «Compartir». */
export function shellUrl(path, origin = globalThis.location?.origin || '') {
  return `${origin}/crm${path.startsWith('/') ? path : `/${path}`}`
}

// What a cancelled document leaves standing, in the words of its family.
const PURCHASE_DOCTYPES = new Set([
  'Material Request',
  'Request for Quotation',
  'Supplier Quotation',
  'Purchase Order',
  'Purchase Receipt',
  'Purchase Invoice',
])
const SALES_DOCTYPES = new Set([
  'Quotation',
  'Sales Order',
  'Delivery Note',
  'Sales Invoice',
  'POS Invoice',
])
function cancelNote(doctype) {
  if (PURCHASE_DOCTYPES.has(doctype))
    return 'Lo que salió de él (recepciones, pagos) se cancela aparte.'
  if (SALES_DOCTYPES.has(doctype))
    return 'Lo que salió de él (entregas, cobros) se cancela aparte.'
  return 'Lo que se creó a partir de él se cancela aparte.'
}

/** «Confirmar», «Cancelar», «Eliminar»: what each asks before it acts. */
export function confirmCopy(
  kind,
  { noun = 'el documento', title = '', doctype = '' } = {},
) {
  const who = title ? ` de ${title}` : ''
  if (kind === 'submit')
    return {
      title: `¿Confirmar ${noun}${who}?`,
      message:
        'Ya confirmado no se puede editar; para corregirlo hay que cancelarlo y modificarlo.',
      confirm: 'Confirmar',
      tone: 'primary',
    }
  if (kind === 'cancel')
    return {
      title: `¿Cancelar ${noun}${who}?`,
      message: `Deja de contar en tus números. ${cancelNote(doctype)}`,
      confirm: 'Cancelar documento',
      back: 'No cancelar',
      tone: 'danger',
    }
  if (kind === 'delete')
    return {
      title: `¿Eliminar ${noun}${who}?`,
      message: 'El borrador se borra para siempre.',
      confirm: 'Eliminar',
      tone: 'danger',
    }
  return null
}

// Button styles of the documentos sheets, on native buttons and links: the
// kit Button's looks (components/ui/Button.vue) at 48 px targets. One filled
// action, the rest tonal (the secondary container) or text; every variant
// presses, and a disabled one takes the kit's disabled inks instead of a fade.
const PILL =
  'press inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 text-base-medium transition-colors'
const OFF = 'disabled:bg-surface-gray-2 disabled:text-ink-gray-5'
export const BTN = Object.freeze({
  filled: `${PILL} bg-surface-gray-10 text-ink-base ${OFF}`,
  danger: `${PILL} bg-surface-red-7 text-ink-base dark:text-ink-red-9 ${OFF}`,
  tonal: `${PILL} bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)] ${OFF}`,
  text: 'press inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-4 text-base-medium text-ink-gray-8 transition-colors disabled:text-ink-gray-5',
})

// A list row (ListRow) that is off: the kit's disabled ink on its name and
// its leading disc, never a fade; its reason keeps the secondary ink.
export const ROW_OFF =
  '[&>[aria-hidden]]:text-ink-gray-5 [&_[data-ui-list-row-title]]:text-ink-gray-5'

/** Copy text; true when it worked (clipboard API, then a hidden textarea). */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      area.remove()
      return ok
    } catch {
      return false
    }
  }
}

/** Compartir: the PDF itself when the phone can share files (WhatsApp, correo), else the link through the share sheet, else the link copied. */
export async function shareDocument({
  doctype,
  name,
  title,
  url,
  format = '',
  letterhead = true,
}) {
  const nav = globalThis.navigator
  try {
    if (nav?.canShare && typeof File !== 'undefined') {
      const href =
        pdfUrl(doctype, name, format) + (letterhead ? '' : '&no_letterhead=1')
      const res = await fetch(href, {
        credentials: 'same-origin',
      })
      if (res.ok) {
        const blob = await res.blob()
        const file = new File([blob], `${title || name}.pdf`, {
          type: 'application/pdf',
        })
        if (nav.canShare({ files: [file] })) {
          await nav.share({ files: [file], title: title || name })
          return 'shared'
        }
      }
    }
    if (nav?.share) {
      await nav.share({ title: title || name, url })
      return 'shared'
    }
  } catch (e) {
    if (e?.name === 'AbortError') return 'cancelled'
  }
  return (await copyText(url)) ? 'copied' : 'failed'
}

/** A link for someone else (the customer's invoicing link): the phone's share sheet with a line of text, else the link copied. */
export async function shareLink({ title, text, url }) {
  const nav = globalThis.navigator
  if (nav?.share) {
    try {
      await nav.share({ title, text, url })
      return 'shared'
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled'
    }
  }
  return (await copyText(url)) ? 'copied' : 'failed'
}

/** Adjuntar: upload one file to the record (private by default). */
export async function uploadAttachment({
  doctype,
  name,
  file,
  isPrivate = true,
}) {
  const form = new FormData()
  form.append('file', file, file.name)
  form.append('is_private', isPrivate ? '1' : '0')
  form.append('folder', 'Home/Attachments')
  form.append('doctype', doctype)
  form.append('docname', name)
  const headers = { Accept: 'application/json' }
  const token = globalThis.window?.csrf_token
  if (token && token !== '{{ csrf_token }}')
    headers['X-Frappe-CSRF-Token'] = token
  const res = await fetch('/api/method/upload_file', {
    method: 'POST',
    body: form,
    headers,
    credentials: 'same-origin',
  })
  if (!res.ok) {
    let message = ''
    try {
      const body = await res.json()
      message = JSON.parse(
        JSON.parse(body._server_messages || '[]')[0] || '{}',
      ).message
    } catch {
      // the generic sentence below
    }
    throw Object.assign(
      new Error(
        message ||
          (res.status === 413
            ? 'El archivo es demasiado grande.'
            : 'No se pudo subir el archivo. Inténtalo de nuevo.'),
      ),
      { status: res.status },
    )
  }
  return (await res.json()).message
}
