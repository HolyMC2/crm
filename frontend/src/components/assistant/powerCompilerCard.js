// Pure parser for Owner Bot Power Compiler approval cards (zero Vue, zero network).
// Recognizes both explicit `card.power` payloads and the plain-Spanish lines emitted
// by doco's `configurar_poder` tool (`format_card_text` / `splitButtons`).

export const ROLLBACK_TOKEN_RE = /\bpoder-undo:[0-9a-f]{64}\b/i

const ROLLBACK_PROSE_PATTERNS = [
  /(?:\s*[·•,|–—-]\s*)?(?:deshacer(?:_poder_token)?|comprobante(?:\s+para\s+deshacer)?|token(?:\s+de\s+deshacer)?)\s*[:=]\s*`?poder-undo:[0-9a-f]{64}`?/gi,
  /(?:\s*[·•,|–—-]\s*)?\(?\s*`?poder-undo:[0-9a-f]{64}`?\s*\)?/gi,
  /(?:\s*[·•,|–—-]\s*)?\bdeshacer_poder_token\b(?:\s*\([^)]*\))?/gi,
  /(?:\s*[·•,|–—-]\s*)?(?:deshacer(?:_poder_token)?|comprobante|token)\s*[:=]\s*`?PDR-[A-Z0-9_-]{6,}`?/gi,
]

const CAMPO_LINE_RE =
  /^(?:[•⊘⚠]\s*)?(?:\d+\.\s*)?Dato propio\s+«([^»]+)»\s*\(([^)]+)\)\s+en\s+(.+?)$/i
const REGLA_LINE_RE = /^(?:[•⊘⚠]\s*)?(?:\d+\.\s*)?Regla\s+«([^»]+)»:\s*(.+)$/i
const BOTON_LINE_RE =
  /^(?:[•⊘⚠]\s*)?(?:\d+\.\s*)?Bot[oó]n r[aá]pido\s+«([^»]+)»\s+en\s+(.+)$/i
const DRY_RUN_RE =
  /Habr[ií]a disparado\s+(\d+)\s+vec(?:es|z)|Habr[ií]a disparado\s+(\d+)\s+vez\s+esta\s+semana/i
const DRY_RUN_FULL_RE =
  /Habr[ií]a disparado\s+(\d+)\s+(?:vez|veces)\s+esta\s+semana/i
const DEEP_LINK_RE =
  /\/crm(\/(?:negocio\/campos|disparadores)(?:\?[^\s·,)]*)?)/g

/** Extract a validated `poder-undo:<64-hex>` token from a receipt object or string. */
export function extractRollbackToken(source) {
  if (!source) return ''
  if (typeof source === 'string') {
    const match = source.match(ROLLBACK_TOKEN_RE)
    return match ? match[0].toLowerCase() : ''
  }
  if (typeof source === 'object') {
    for (const candidate of [
      source.rollbackToken,
      source.rollback_token,
      source.token,
      source.text,
    ]) {
      const found = extractRollbackToken(candidate)
      if (found) return found
    }
  }
  return ''
}

/**
 * Strip raw rollback token prose (`· Deshacer: poder-undo:<64hex>`,
 * `deshacer_poder_token`, etc.) from bot receipt text before displaying it.
 */
export function stripRollbackTokenProse(text) {
  const raw = String(text || '')
  if (!raw) return ''
  const out = []
  for (const line of raw.split('\n')) {
    let next = line
    for (const rx of ROLLBACK_PROSE_PATTERNS) {
      next = next.replace(rx, '')
    }
    if (next !== line) {
      next = next.replace(/\s*[·•,|–—:-]+\s*$/u, '').trimEnd()
      if (!next.trim()) continue
    }
    out.push(next)
  }
  return out.join('\n').trim()
}

function stripLeadingMarker(line) {
  return String(line || '')
    .replace(/^\s*(?:↳|[•⊘⚠-])\s*/, '')
    .trim()
}

function cleanDeepLinkSuffix(text) {
  return String(text || '')
    .replace(/\s*·\s*Ver en\s+\/crm\/[^\s·]+/gi, '')
    .replace(/\s*·\s*\/crm\/[^\s·]+/gi, '')
    .trim()
}

function parseRuleParts(rest) {
  const segments = String(rest || '')
    .split(/\s*·\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
  let cuando = ''
  let si = ''
  let haz = ''
  for (const seg of segments) {
    if (/^Cuando:/i.test(seg)) cuando = seg.replace(/^Cuando:\s*/i, '').trim()
    else if (/^Si:/i.test(seg)) si = seg.replace(/^Si:\s*/i, '').trim()
    else if (/^Haz:/i.test(seg)) haz = seg.replace(/^Haz:\s*/i, '').trim()
  }
  return { cuando, si, haz }
}

function parseButtonParts(rest) {
  const segments = String(rest || '')
    .split(/\s*·\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
  const doctypeLabel = segments[0] || ''
  let si = ''
  let haz = ''
  for (const seg of segments.slice(1)) {
    if (/^Si:/i.test(seg)) si = seg.replace(/^Si:\s*/i, '').trim()
    else if (/^Haz:/i.test(seg)) haz = seg.replace(/^Haz:\s*/i, '').trim()
  }
  return { doctypeLabel, si, haz }
}

function normalizeStructuredItem(raw, idx) {
  const kind = String(raw?.kind || '').toLowerCase()
  if (!['campo', 'regla', 'boton'].includes(kind)) return null
  const isCampo = kind === 'campo'
  const rawLink = raw.to || raw.deep_link || raw.deepLink || raw.href || ''
  const to = rawLink
    ? String(rawLink).replace(/^\/crm(?=\/)/, '')
    : isCampo
      ? '/negocio/campos'
      : '/disparadores'
  const href = `/crm${to}`
  const dryRunCount =
    raw.dryRunCount ?? raw.dry_run_matched ?? (kind === 'regla' ? 0 : null)
  const dryRunChip =
    raw.dryRunChip ||
    raw.dry_run_chip ||
    (kind === 'regla' && dryRunCount != null
      ? `Habría disparado ${dryRunCount} ${dryRunCount === 1 ? 'vez' : 'veces'} esta semana`
      : '')
  return {
    id: String(raw.id || `${kind}-${idx}`),
    kind,
    badge:
      raw.badge ||
      (kind === 'campo'
        ? 'Dato propio'
        : kind === 'regla'
          ? 'Regla'
          : 'Botón rápido'),
    title: String(raw.title || '').trim(),
    meta:
      String(raw.meta || '').trim() ||
      [
        raw.fieldtype_label || raw.fieldtypeLabel,
        raw.doctype_label || raw.doctypeLabel,
      ]
        .filter(Boolean)
        .join(' · '),
    placement: String(raw.placement || '').trim(),
    cuando: String(raw.cuando || '').trim(),
    si: String(raw.si || '').trim(),
    haz: String(raw.haz || '').trim(),
    dryRunCount: dryRunCount == null ? null : Number(dryRunCount),
    dryRunChip,
    safetyNote: String(raw.safetyNote || raw.safety_note || '').trim(),
    to,
    href,
  }
}

function buildDeepLinks(items, extraLinks = []) {
  const links = []
  const seen = new Set()
  const push = (to, label) => {
    const cleanTo = String(to || '').replace(/^\/crm(?=\/)/, '')
    if (!cleanTo || seen.has(cleanTo)) return
    seen.add(cleanTo)
    links.push({
      to: cleanTo,
      href: `/crm${cleanTo}`,
      label,
    })
  }
  const hasSpecificCampos =
    items.some(
      (i) => i.kind === 'campo' && String(i.to || '').includes('/campos?'),
    ) ||
    extraLinks.some((l) => String(l?.to || l?.href || '').includes('/campos?'))
  for (const item of items) {
    if (item.kind === 'campo') {
      const target = item.to || '/negocio/campos'
      if (!target.includes('?') && hasSpecificCampos) continue
      push(target, 'Datos propios')
    } else {
      push(item.to || '/disparadores', 'Disparadores')
    }
  }
  for (const link of extraLinks) {
    const to = String(link?.to || link?.href || '').replace(/^\/crm(?=\/)/, '')
    if (!to) continue
    if (to === '/negocio/campos' && hasSpecificCampos) continue
    push(
      to,
      link.label || (to.includes('/campos') ? 'Datos propios' : 'Disparadores'),
    )
  }
  return links
}

function attachPrueba(item, rawPrueba) {
  const linkMatch = String(rawPrueba || '').match(
    /\/crm(\/(?:negocio\/campos|disparadores)(?:\?[^\s·,)]*)?)/i,
  )
  if (linkMatch) {
    item.to = linkMatch[1]
    item.href = `/crm${linkMatch[1]}`
  }
  const clean = cleanDeepLinkSuffix(stripLeadingMarker(rawPrueba))
  if (!clean) return
  if (item.kind === 'campo') {
    item.placement = clean.replace(/^Visible:\s*/i, '').trim()
    return
  }
  const dryMatch = clean.match(DRY_RUN_FULL_RE) || clean.match(DRY_RUN_RE)
  if (dryMatch) {
    const count = Number(dryMatch[1] ?? dryMatch[2] ?? 0)
    item.dryRunCount = count
    item.dryRunChip = `Habría disparado ${count} ${count === 1 ? 'vez' : 'veces'} esta semana`
  }
  const safetySegments = clean
    .split(/\s*·\s*/)
    .map((s) => s.trim())
    .filter((s) => s && !DRY_RUN_FULL_RE.test(s) && !DRY_RUN_RE.test(s))
  if (safetySegments.length) item.safetyNote = safetySegments.join(' · ')
}

/**
 * Parse a chat approval card into a structured Power Compiler preview, or null if
 * the card is an ordinary action card.
 */
export function parsePowerPreview(card) {
  if (!card || typeof card !== 'object') return null

  // 1. Explicit structured `card.power` payload (preferred when supplied directly).
  if (
    card.power &&
    Array.isArray(card.power.items) &&
    card.power.items.length
  ) {
    const items = card.power.items.map(normalizeStructuredItem).filter(Boolean)
    if (!items.length) return null
    return {
      summary: String(card.power.summary || card.summary || '').trim(),
      items,
      deepLinks: buildDeepLinks(
        items,
        card.power.deepLinks || card.power.deep_links || [],
      ),
    }
  }

  // 2. Parse formatted text produced by doco's `configurar_poder` tool.
  const rawLines = [
    ...String(card.summary || '').split('\n'),
    ...String(card.detail || '').split('\n'),
  ]
    .map((l) => l.trim())
    .filter(Boolean)

  if (!rawLines.length) return null

  const items = []
  let current = null
  const extraLinks = []

  for (const line of rawLines) {
    for (const match of line.matchAll(DEEP_LINK_RE)) {
      extraLinks.push({ to: match[1] })
    }
    const campo = line.match(CAMPO_LINE_RE)
    if (campo) {
      current = normalizeStructuredItem(
        {
          kind: 'campo',
          title: campo[1],
          fieldtypeLabel: campo[2],
          doctypeLabel: cleanDeepLinkSuffix(campo[3]),
        },
        items.length,
      )
      items.push(current)
      continue
    }
    const regla = line.match(REGLA_LINE_RE)
    if (regla) {
      const parts = parseRuleParts(cleanDeepLinkSuffix(regla[2]))
      current = normalizeStructuredItem(
        {
          kind: 'regla',
          title: regla[1],
          ...parts,
          dryRunCount: null,
          dryRunChip: '',
        },
        items.length,
      )
      items.push(current)
      continue
    }
    const boton = line.match(BOTON_LINE_RE)
    if (boton) {
      const parts = parseButtonParts(cleanDeepLinkSuffix(boton[2]))
      current = normalizeStructuredItem(
        {
          kind: 'boton',
          title: boton[1],
          doctypeLabel: parts.doctypeLabel,
          si: parts.si,
          haz: parts.haz,
        },
        items.length,
      )
      items.push(current)
      continue
    }
    if (
      current &&
      /^(?:↳|Visible:|Habr[ií]a disparado|Propone tarjeta|Ejecuta)/i.test(line)
    ) {
      attachPrueba(current, line)
    }
  }

  if (!items.length) return null

  const headLine = String(card.summary || '')
    .split('\n')[0]
    .replace(/\s*·\s*\d+\s+l[ií]neas?\s*$/i, '')
    .trim()

  return {
    summary: headLine || 'Configurar poder',
    items,
    deepLinks: buildDeepLinks(items, extraLinks),
  }
}
