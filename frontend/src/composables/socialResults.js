// The results of Redes: the period, the board the server answers and its file.
// The server decides who receives amounts; here a board without `money` has
// none to show, so nothing on the screen speaks of them.
import { computed, reactive, ref, watch } from 'vue'
import { call as frappeCall } from 'frappe-ui'
import { channelFamily, ymd } from '@/composables/socialCalendar'
import { errorText } from '@/utils/errorText'
import {
  formatCurrency,
  formatLocaleDate,
  formatNumber,
} from '@/utils/tenantFormat'

const API = 'doco_marketing.api.social_reports'
const FALLBACK = 'No se pudieron leer los resultados. Inténtalo de nuevo.'

export const PERIODS = ['7', '30', 'mes', 'mes_anterior', 'fechas']

/** {start, end} of a period, both days in it, counted back from `today`. */
export function periodRange(period, today = new Date()) {
  const y = today.getFullYear()
  const m = today.getMonth()
  if (period === 'mes')
    return { start: ymd(new Date(y, m, 1)), end: ymd(today) }
  if (period === 'mes_anterior')
    return { start: ymd(new Date(y, m - 1, 1)), end: ymd(new Date(y, m, 0)) }
  const back = Number(period) - 1
  return { start: ymd(new Date(y, m, today.getDate() - back)), end: ymd(today) }
}

/** A day the server sent, in the shop's words («12 dic»). */
export function dayWords(value, options = { day: 'numeric', month: 'short' }) {
  const [y, m, d] = String(value || '')
    .slice(0, 10)
    .split('-')
    .map(Number)
  return y ? formatLocaleDate(new Date(y, m - 1, d), options) : ''
}

/** «1,540», or «—» for what nobody measured. */
export function countText(value) {
  return value === null || value === undefined ? '—' : formatNumber(value)
}

/** The money of a row, one amount per currency; «—» where a sale cannot be told. */
export function soldText(row, format = formatCurrency) {
  if (!row || row.sales === null || row.sales === undefined) return '—'
  const amounts = row.amounts || []
  // Sales the account cannot open have no amount to show, and that is not $0.
  if (!amounts.length) return row.unseen ? '—' : format(0)
  return amounts.map((a) => format(a.amount, a.currency)).join(' + ')
}

const total = (row) =>
  (row.amounts || []).reduce((sum, a) => sum + (Number(a.amount) || 0), 0)

/** The rows by one number («sold» is their money), the biggest first and the unmeasured last; without one, as they came. */
export function orderBy(rows, metric) {
  if (!metric) return rows || []
  const value = (row) => (metric === 'sold' ? total(row) : row[metric] ?? -1)
  return [...(rows || [])].sort((a, b) => value(b) - value(a))
}

/** The networks a post went out on, each once: «Facebook, Instagram». */
export function networkWords(channels) {
  const names = (channels || []).map((c) => channelFamily(c.channel)?.label)
  return [...new Set(names.filter(Boolean))].join(', ')
}

const params = (args) =>
  Object.fromEntries(
    Object.entries(args).filter(
      ([, v]) => v !== '' && v !== null && v !== undefined,
    ),
  )

/** The board for `shop` (a ref; '' = every branch), read again when the branch, the period or the days change. */
export function useSocialResults(shop) {
  const state = reactive({ period: '30', start: '', end: '', days: 30 })
  const board = ref(null)
  const loading = ref(false)
  const problem = ref('')
  let ticket = 0

  const range = computed(() =>
    state.period === 'fechas'
      ? { start: state.start, end: state.end }
      : periodRange(state.period),
  )
  const query = computed(() => ({
    shop: shop.value || '',
    ...range.value,
    days: state.days,
  }))

  async function load() {
    if (!query.value.start || !query.value.end) return
    const mine = ++ticket
    loading.value = true
    problem.value = ''
    try {
      const answer = await frappeCall(`${API}.get_results`, params(query.value))
      if (mine === ticket) board.value = answer
    } catch (error) {
      if (mine !== ticket) return
      // Another branch's or another period's numbers never stay under a question that failed.
      board.value = null
      problem.value = errorText(error, __(FALLBACK))
    } finally {
      if (mine === ticket) loading.value = false
    }
  }

  function pickPeriod(period) {
    if (period === 'fechas' && state.period !== 'fechas')
      Object.assign(state, range.value)
    state.period = period
  }

  watch(query, load, { immediate: true, deep: true })

  return { state, board, loading, problem, range, query, load, pickPeriod }
}

/** The sentences of a refusal, out of Frappe's doubly encoded list. */
function serverMessages(data) {
  try {
    return JSON.parse(data._server_messages || '[]').map(
      (m) => JSON.parse(m).message,
    )
  } catch {
    return []
  }
}

/** The board's file as the browser holds it; the server leaves the money out unless it is asked for and allowed. */
export async function resultsFile(query, kind, amounts = false) {
  const search = new URLSearchParams(
    params({ ...query, kind, amounts: amounts ? 1 : 0 }),
  )
  const response = await fetch(`/api/method/${API}.get_results_file?${search}`)
  const type = response.headers.get('content-type') || ''
  if (!response.ok || type.includes('json')) {
    const data = await response.json().catch(() => ({}))
    const messages = serverMessages(data)
    throw Object.assign(new Error('get_results_file'), { messages })
  }
  const named = /filename\*?="?(?:UTF-8'')?([^";]+)"?/i.exec(
    response.headers.get('content-disposition') || '',
  )?.[1]
  const pdf = kind === 'pdf'
  return new File(
    [await response.blob()],
    named ? decodeURIComponent(named) : `resultados.${pdf ? 'pdf' : 'csv'}`,
    { type: pdf ? 'application/pdf' : 'text/csv' },
  )
}

/** Hand a file over: the phone's share sheet where it takes files, else a download. */
export async function handOver(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name })
      return 'shared'
    } catch (error) {
      if (error?.name === 'AbortError') return 'closed'
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return 'saved'
}
