// Vendored from muelle/workspace/packages/shell-contracts@0.23.0 (89af18adf5b2). DO NOT EDIT:
// change the package, then run its scripts/vendor.mjs against this directory.
// Friendly token search: the rule behind the shell's search boxes, its search
// dialogs (K and G) and long dropdowns. Order-independent, accent-blind, and
// each word may match inside a field ("pan sm a04" finds "PAN BLANCO SM A04").
// A query between slashes is a regular expression ("/a0[45]/", "/^pantalla .* ori$/"),
// accents and capitals aside. The one copy for the shell and @muelle/form-vue
// (0.15.0). KEEP IN SYNC with taller/frontend/src/utils/search.ts (matchTokens),
// doco/docoutils/search.py and crm/utils/buscar.py: same stopwords, same folding,
// same slashes.

const STOP = new Set([
  'para', 'de', 'del', 'la', 'el', 'los', 'las', 'y', 'con', 'a', 'en',
  'un', 'una', 'por', 'sin',
])

const PATTERN = /^\s*\/(.+)\/\s*$/su
// A pattern longer than this is read as words: a search box is not a parser.
const PATTERN_MAX = 120

/** Lowercase + strip diacritics so "batería" ≈ "bateria". */
export function normalize(s: string | null | undefined): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
}

/** The regular expression a query between slashes stands for ("/a0[45]/"), capitals and accents aside; null for words or a pattern that does not compile. */
export function searchPattern(query: string | null | undefined): RegExp | null {
  const body = String(query || '').match(PATTERN)?.[1]
  if (body === undefined || body.length > PATTERN_MAX) return null
  try {
    return new RegExp(body.normalize('NFD').replace(/\p{M}/gu, ''), 'iu')
  } catch {
    return null
  }
}

/** Query → search words (stopwords dropped, capped). Falls back to the raw
 *  words when the query is only stopwords. */
export function tokens(query: string): string[] {
  const raw = normalize(query).trim().split(/[\s,;/]+/).filter(Boolean)
  const kept = raw.filter((w) => !STOP.has(w))
  return (kept.length ? kept : raw).slice(0, 8)
}

/** True when every query word appears in at least one field, or a pattern between slashes matches one. Empty query matches everything. */
export function matchTokens(query: string, ...fields: (string | null | undefined)[]): boolean {
  const pattern = searchPattern(query)
  if (pattern) return fields.some((field) => pattern.test(normalize(field)))
  const toks = tokens(query)
  if (!toks.length) return true
  const hay = fields.map(normalize)
  return toks.every((tok) => hay.some((h) => h.includes(tok)))
}
