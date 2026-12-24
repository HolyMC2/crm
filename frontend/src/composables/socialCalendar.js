// Shared data core + pure formatters for the Social content calendar. Extracted from
// the former monolith (W6 B0) and grown with the B1 "calendar juice": pillar colors,
// per-channel status dots, client-side filters, month/week/list views, season ribbons
// and optimistic drag-reschedule. `useSocialCalendar()` is the reactive data layer
// shared by the page shell + CalendarGrid; the named exports are pure
// helpers the grid renders with.
import { ref, computed, watch } from 'vue'
import { createResource, call as frappeCall, toast } from 'frappe-ui'
import { readCrops, sentCrops } from '@/composables/socialFrame'
import { errorText } from '@/utils/errorText'
import { tenantLocale } from '@/utils/tenantFormat'

// Monday-first weekday header labels.
export const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

export const KIND_EMOJI = {
  Producto: '🛒',
  Servicio: '🛠',
  Temporada: '🎉',
  Noticia: '📣',
  Testimonio: '💬',
  Aviso: 'ℹ️',
}

// ── pillar (post_kind) color map — frappe-ui semantic tokens ──
// The espresso v2 accent ink targets were chosen value-exact in LIGHT only (the
// dark half of the coloured ramps was never derived — cookbook 2.6 leaves it
// UNKNOWN). Measured against the v1 bundle, every chip here lost dark contrast:
//
//   chip         light           dark                    after
//   Producto     3.82 -> 3.74    5.94 -> 4.54            6.74 dark
//   Servicio     5.05 -> 4.02    4.95 -> 2.32            7.01 / 6.35
//   Noticia      3.75 -> 3.79    3.86 -> 2.34            4.81 dark
//   Testimonio   3.70 -> 3.84    5.33 -> 3.73            4.54 / 6.70
//
// The accent ink ramp INVERTS in dark (low index = light), so the value-exact
// light target is the wrong instrument for dark. Index 8 lands nearest the v1
// dark value; lower overshoots to ~13:1 near-white and loses the tinted look.
//
// Servicio regressed in BOTH themes, so it takes a plain ink-violet-8.
// Testimonio takes a plain ink-green-8 to match W2-crm's 905ef701 — the
// surface-green-2 + ink-green-* pairing is the one shared across both buckets,
// so a dark:-only fix here would render the same chip differently depending on
// which worker owned the file.
// Producto and Noticia regressed in dark ONLY (their light was already sub-AA on
// doco-dev — frappe-ui's own chip convention, cookbook 12.4), and no single
// index clears 4.5 in both without over-darkening light well past the ruling, so
// those stay dark: overrides.
// Temporada already carries its own dark: pair and is correct.
export const PILLARS = [
  {
    kind: 'Producto',
    emoji: '🛒',
    chip: 'bg-surface-blue-2 text-ink-blue-9',
  },
  {
    kind: 'Servicio',
    emoji: '🛠',
    chip: 'bg-surface-violet-2 text-ink-violet-8',
  },
  {
    kind: 'Temporada',
    emoji: '🎉',
    chip: 'bg-surface-amber-2 text-ink-amber-9 dark:bg-amber-300/20 dark:text-amber-200',
  },
  {
    kind: 'Noticia',
    emoji: '📣',
    chip: 'bg-surface-red-2 text-ink-red-7',
  },
  {
    kind: 'Testimonio',
    emoji: '💬',
    chip: 'bg-surface-green-2 text-ink-green-8',
  },
  { kind: 'Aviso', emoji: 'ℹ️', chip: 'bg-surface-gray-3 text-ink-gray-7' },
]
const PILLAR_MAP = Object.fromEntries(PILLARS.map((p) => [p.kind, p.chip]))
// Unclassified → the neutral default (matches the old status chip default).
export function pillarChip(kind) {
  return PILLAR_MAP[kind] || 'bg-surface-gray-2 text-ink-gray-6'
}

// ── per-channel status dots — raw palette + explicit dark: pairs (vivid fills) ──
export const STATUS_DOT = {
  Published: 'bg-green-500 dark:bg-green-400',
  Scheduled: 'bg-blue-500 dark:bg-blue-400',
  Publishing: 'bg-blue-500 dark:bg-blue-400',
  Failed: 'bg-red-500 dark:bg-red-400',
  Skipped: 'bg-gray-400 dark:bg-gray-500',
  Pending: 'bg-gray-300 dark:bg-gray-600',
}
export function statusDot(s) {
  return STATUS_DOT[s] || 'bg-gray-300 dark:bg-gray-600'
}

// Post-level status filter vocabulary + es-MX labels (chip() gives their colors).
// Cancelado is NOT a calendar status anymore — the backend excludes it from
// get_calendar (still in Desk/reports); STATUS_LABEL/chip keep it for other surfaces.
export const STATUSES = [
  'Draft',
  'Pending Approval',
  'Scheduled',
  'Publishing',
  'Published',
  'Partially Published',
  'Failed',
]
export const STATUS_LABEL = {
  Draft: 'Borrador',
  'Pending Approval': 'Por aprobar',
  Scheduled: 'Programada',
  Publishing: 'Publicando',
  Published: 'Publicada',
  'Partially Published': 'Parcial',
  Failed: 'Falló',
  Cancelado: 'Cancelada',
}
export const CHANNEL_FAMILIES = [
  { key: 'FB', emoji: '🟦', label: 'Facebook' },
  { key: 'IG', emoji: '🟪', label: 'Instagram' },
  { key: 'TikTok', emoji: '🎵', label: 'TikTok' },
]

/** The family a channel name belongs to («IG Reel» → IG), or null. */
export function channelFamily(ch) {
  const name = String(ch || '')
  return CHANNEL_FAMILIES.find((f) => name.startsWith(f.key)) || null
}

/** «Reel de Instagram», «Historia de Facebook»: a channel in the worker's words. */
export function channelName(ch) {
  const network = channelFamily(ch)?.label
  if (!network) return String(ch || '')
  if (String(ch).endsWith('Reel')) return __('Reel de {0}', [network])
  return String(ch).endsWith('Story')
    ? __('Historia de {0}', [network])
    : network
}

export const channelEmoji = (ch) => channelFamily(ch)?.emoji || '•'

function chanName(c) {
  return c && c.channel != null ? c.channel : c // A2 rows are {channel,status}; tolerate a bare string
}

export function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function chip(status) {
  return (
    {
      Draft: 'bg-surface-gray-2 text-ink-gray-6',
      'Pending Approval':
        'bg-surface-amber-1 text-ink-amber-9 dark:bg-amber-300/15 dark:text-amber-200',
      Scheduled: 'bg-surface-blue-2 text-ink-blue-9',
      Publishing: 'bg-surface-blue-2 text-ink-blue-9',
      Published: 'bg-surface-green-2 text-ink-green-8',
      'Partially Published':
        'bg-surface-amber-1 text-ink-amber-9 dark:bg-amber-300/15 dark:text-amber-200',
      Failed: 'bg-surface-red-1 text-ink-red-8',
      Cancelado: 'bg-surface-gray-2 text-ink-gray-6 line-through',
    }[status] || 'bg-surface-gray-2 text-ink-gray-6'
  )
}

export function chanIcons(chs) {
  // A2's get_calendar returns channels as {channel, status} dicts (was bare strings).
  // Read c.channel so the FB/IG emoji still resolve. `?? c` tolerates a legacy string.
  const has = (p) => (chs || []).some((c) => (c.channel ?? c).startsWith(p))
  return CHANNEL_FAMILIES.map((f) => (has(f.key) ? f.emoji : '')).join('')
}

// One badge per channel: family emoji + a status-colored dot (B1). Preserves the dict.
export function channelBadges(chs) {
  return (chs || []).map((c) => {
    const ch = chanName(c) || ''
    const status = c && c.status != null ? c.status : ''
    return {
      channel: ch,
      status,
      emoji: channelEmoji(ch),
      dot: statusDot(status),
    }
  })
}

export function chLabel(ch) {
  const family = channelFamily(ch)?.key
  if (family === 'TikTok') return __('Ver en TikTok')
  return family === 'IG' ? __('Ver en Instagram') : __('Ver en Facebook')
}

export function toDtLocal(dt) {
  return dt ? dt.replace(' ', 'T').slice(0, 16) : ''
}
export function fromDtLocal(v) {
  return v ? v.replace('T', ' ') + ':00' : null
}

// A pristine composer form.
export function blankForm() {
  return {
    name: '',
    title: '',
    shop: '',
    channels: [],
    captions: {},
    media: [],
    scheduled_time: '',
    cta_type: 'WhatsApp',
    cta_link: '',
    status: '',
    channelStates: [],
  }
}

// ── composer round-trip helpers (SocialComposer) ──
// Keep channel-targeting rows (Desk-only feature) + alt text so a save doesn't
// clobber what the server holds.
export function mapComposerMedia(doc) {
  return (doc.media || []).map((m) => ({
    media_file: m.media_file,
    media_type: m.media_type || 'Image',
    alt_text: m.alt_text || '',
    video: m.video || '',
    cover_second: m.cover_second || 0,
    to_story: m.to_story ? 1 : 0,
    in_carousel: m.in_carousel ? 1 : 0,
    crops: readCrops(m.crops),
    channels: (m.channels || []).map((t) => ({
      social_channel: t.social_channel,
    })),
  }))
}

// The save_post payload for a plain form object; only author-editable fields travel.
export function buildPayload(form, status) {
  return {
    name: form.name || undefined,
    title: form.title,
    shop: form.shop || undefined,
    status,
    source: 'Manual',
    scheduled_time: fromDtLocal(form.scheduled_time),
    cta_type: form.cta_type,
    cta_link: form.cta_type === 'None' ? '' : form.cta_link,
    first_comment: form.first_comment || '',
    manual_publish: form.manual_publish ? 1 : 0,
    channels: form.channels.map((c) => ({
      channel: c,
      caption: form.captions[c] || '',
    })),
    media: form.media.map((m, i) => ({
      media_file: m.media_file,
      seq: i,
      alt_text: m.alt_text || '',
      video: m.video || undefined,
      cover_second: m.cover_second || 0,
      to_story: m.to_story ? 1 : 0,
      in_carousel: m.in_carousel ? 1 : 0,
      crops: sentCrops(m.crops),
      channels: m.channels || [],
    })),
    // «Más opciones»: absent until somebody touches it, and the server keeps what it has.
    options: form.options || undefined,
  }
}

// ── a post on another day ──
/** «19:30» of a stored naive datetime ('' without one), with no Date in between. */
export const hourOf = (when) => (when || '').slice(11, 16)
const clock = (d) =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

/** Why a post keeps its date, '' when it may move: what the server refuses, said before the try. */
export function moveBlock(post) {
  if (['Published', 'Partially Published', 'Cancelado'].includes(post?.status))
    return __('Ya salió: su fecha no cambia.')
  const handed = (post?.channels || []).some((c) =>
    ['Published', 'Scheduled'].includes(c?.status),
  )
  return handed
    ? __(
        'Esta publicación ya fue entregada a Meta y no se puede reprogramar aquí.',
      )
    : ''
}

/**
 * The slot a post takes on `dayKey`: the hour it had, 10:00 when it had none. An
 * hour already gone today becomes the next half hour, 30 minutes away at least;
 * '' when today has none left.
 */
export function slotOn(dayKey, hour = '', now = new Date()) {
  const own = hour || '10:00'
  if (dayKey !== ymd(now) || own > clock(now)) return `${dayKey} ${own}:00`
  const soon = new Date(now.getTime() + 30 * 60000)
  soon.setMinutes(Math.ceil(soon.getMinutes() / 30) * 30, 0, 0)
  return ymd(soon) === dayKey ? `${dayKey} ${clock(soon)}:00` : ''
}

/** It has a place on another day: its date is still ours to change. */
export const canMove = (post) => !moveBlock(post)

/** The slot has not gone by. */
export const isAhead = (when, now = new Date()) =>
  (when || '').slice(0, 16) > `${ymd(now)} ${clock(now)}`

function nearDay(when, now) {
  const day = (when || '').slice(0, 10)
  if (day === ymd(now)) return __('hoy')
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return day === ymd(next) ? __('mañana') : ''
}

/** «hoy», «mañana», «sáb 26 de dic». */
export function dayWords(when, now = new Date()) {
  const [y, m, d] = when.slice(0, 10).split('-').map(Number)
  return (
    nearDay(when, now) ||
    new Date(y, m - 1, d)
      .toLocaleDateString(tenantLocale(), {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      })
      .replace(',', '')
  )
}

/** «hoy, 16:00», «sáb 26 de dic, 19:00». */
export const whenWords = (when, now = new Date()) =>
  `${dayWords(when, now)}, ${hourOf(when)}`

/** «Mover a hoy, 16:00», «Mover al sáb 26 de dic, 19:00». */
export function moveWords(when, now = new Date()) {
  const words = [whenWords(when, now)]
  return nearDay(when, now)
    ? __('Mover a {0}', words)
    : __('Mover al {0}', words)
}

function movedWords(when, now = new Date()) {
  if (!when) return __('Quedó sin fecha')
  const words = [whenWords(when, now)]
  return nearDay(when, now)
    ? __('Movida a {0}', words)
    : __('Movida al {0}', words)
}

/**
 * The day a keyboard step lands on: `step` days at a time from `from`, past the
 * ones that take no post, inside the visible `keys`; null at their edge. A post
 * with no day there starts on the first one that takes it.
 */
export function stepDay(keys, from, step, takes) {
  let at = keys.indexOf(from)
  if (at < 0) return keys.find(takes) || null
  for (at += step; at >= 0 && at < keys.length; at += step)
    if (takes(keys[at])) return keys[at]
  return null
}

const PLANNER = 'doco_marketing.api.social_planner.'
const CAL_VIEW_KEY = 'social:calView'
function readLS(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback
  } catch {
    return fallback
  }
}
function writeLS(key, val) {
  try {
    localStorage.setItem(key, val)
  } catch {
    /* private mode / SSR — non-fatal */
  }
}

function startOfWeek(d) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)) // back up to Monday
  return x
}

export function useSocialCalendar() {
  const calView = ref(readLS(CAL_VIEW_KEY, 'month')) // 'month' | 'week' | 'list'
  watch(calView, (v) => writeLS(CAL_VIEW_KEY, v))
  const todayKey = ymd(new Date())

  const cursor = ref(new Date()) // a day anchor (month views pin it to the 1st)
  function shift(dir) {
    if (calView.value === 'week') {
      const d = new Date(cursor.value)
      d.setDate(d.getDate() + dir * 7)
      cursor.value = d
    } else {
      cursor.value = new Date(
        cursor.value.getFullYear(),
        cursor.value.getMonth() + dir,
        1,
      )
    }
  }
  const gridStart = computed(() => {
    if (calView.value === 'week') return startOfWeek(cursor.value)
    return startOfWeek(
      new Date(cursor.value.getFullYear(), cursor.value.getMonth(), 1),
    )
  })
  const gridLen = computed(() => (calView.value === 'week' ? 7 : 42))
  const days = computed(() => {
    const start = gridStart.value
    const focusMonth = cursor.value.getMonth()
    const out = []
    for (let i = 0; i < gridLen.value; i++) {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      out.push({
        key: ymd(d),
        n: d.getDate(),
        // week view has no "other month" dimming; month/list dim the pad days.
        inMonth: calView.value === 'week' ? true : d.getMonth() === focusMonth,
        isToday: ymd(d) === todayKey,
        date: d,
      })
    }
    return out
  })
  const rangeLabel = computed(() => {
    if (calView.value === 'week') {
      const a = days.value[0].date,
        b = days.value[6].date
      const fmt = (x, o) => x.toLocaleDateString(tenantLocale(), o)
      return a.getMonth() === b.getMonth()
        ? `${a.getDate()}–${b.getDate()} ${fmt(b, { month: 'short', year: 'numeric' })}`
        : `${fmt(a, { day: 'numeric', month: 'short' })} – ${fmt(b, { day: 'numeric', month: 'short', year: 'numeric' })}`
    }
    return new Date(
      cursor.value.getFullYear(),
      cursor.value.getMonth(),
      1,
    ).toLocaleDateString(tenantLocale(), { month: 'long', year: 'numeric' })
  })
  // Only re-fetch when the fetched window actually changes (month↔list share a range).
  const rangeKey = computed(
    () => `${days.value[0].key}|${days.value[days.value.length - 1].key}`,
  )

  const shop = ref('') // '' = all shops (manager); resolved to the lone shop for an employee

  const cal = createResource({
    url: 'doco_marketing.api.social.get_calendar',
    makeParams: () => ({
      start: days.value[0].key,
      end: days.value[days.value.length - 1].key + ' 23:59:59',
      shop: shop.value || undefined,
    }),
    auto: true,
  })
  // season ribbons (B1) — clipped spans over the visible window
  const seasonsRes = createResource({
    url: 'doco_marketing.api.social.get_seasons',
    makeParams: () => ({
      start: days.value[0].key,
      end: days.value[days.value.length - 1].key,
    }),
    auto: true,
  })
  watch(rangeKey, () => {
    cal.reload()
    seasonsRes.reload()
  })

  // calendar or métricas (MetricsPanel reads its own board)
  const view = ref('calendar')
  function showMetrics() {
    view.value = 'metrics'
  }

  const filterKinds = ref([])
  const filterStatuses = ref([])
  const filterFamilies = ref([])
  function toggleFilter(dim, val) {
    const r = {
      kind: filterKinds,
      status: filterStatuses,
      family: filterFamilies,
    }[dim]
    if (!r) return
    const i = r.value.indexOf(val)
    if (i >= 0) r.value.splice(i, 1)
    else r.value.push(val)
  }
  function clearFilters() {
    filterKinds.value = []
    filterStatuses.value = []
    filterFamilies.value = []
  }
  const activeFilterCount = computed(
    () =>
      filterKinds.value.length +
      filterStatuses.value.length +
      filterFamilies.value.length,
  )
  function postFamilies(p) {
    const out = new Set()
    for (const c of p.channels || []) {
      const family = channelFamily(chanName(c))
      if (family) out.add(family.key)
    }
    return out
  }
  function matchesFilters(p) {
    if (
      filterKinds.value.length &&
      !filterKinds.value.includes(p.post_kind || '')
    )
      return false
    if (filterStatuses.value.length && !filterStatuses.value.includes(p.status))
      return false
    if (filterFamilies.value.length) {
      const fams = postFamilies(p)
      if (!filterFamilies.value.some((f) => fams.has(f))) return false
    }
    return true
  }
  // Counts are over the whole loaded window (so a chip's count doesn't drop to 0 the
  // moment you select it) — the classic multi-facet filter behavior.
  const filterCounts = computed(() => {
    const all = [...(cal.data?.scheduled || []), ...(cal.data?.drafts || [])]
    const kinds = {},
      statuses = {},
      families = Object.fromEntries(CHANNEL_FAMILIES.map((f) => [f.key, 0]))
    for (const p of all) {
      const k = p.post_kind || ''
      kinds[k] = (kinds[k] || 0) + 1
      statuses[p.status] = (statuses[p.status] || 0) + 1
      for (const key of postFamilies(p)) families[key]++
    }
    return { kinds, statuses, families }
  })

  const filteredScheduled = computed(() =>
    (cal.data?.scheduled || []).filter(matchesFilters),
  )
  const visibleDrafts = computed(() =>
    (cal.data?.drafts || []).filter(matchesFilters),
  )

  const postsByDay = computed(() => {
    const m = {}
    for (const p of filteredScheduled.value) {
      if (!p.scheduled_time) continue
      // Bucket by the DATE STRING (site-tz naive, as the backend stores it) — NOT a
      // browser-local Date — so a post always lands on its stored day regardless of
      // the operator's browser timezone (frontend-3). Deployment is single-tz (MX).
      const k = p.scheduled_time.slice(0, 10)
      ;(m[k] = m[k] || []).push(p)
    }
    // stable in-day order: by time — naive-string compare, same no-Date rule as above
    for (const k in m)
      m[k].sort((a, b) =>
        (a.scheduled_time || '').localeCompare(b.scheduled_time || ''),
      )
    return m
  })

  const channelsRes = createResource({
    url: 'doco_marketing.api.social.get_channels',
    auto: true,
  })
  const channels = computed(
    () =>
      channelsRes.data || [
        'FB Feed',
        'FB Reel',
        'FB Story',
        'IG Feed',
        'IG Reel',
        'IG Story',
      ],
  )

  // shop selector data (D4): managers get every enabled shop + the 'Todas' option; an
  // employee is auto-pinned to their (single) branch so filters + composer are concrete.
  const shopsRes = createResource({
    url: 'doco_marketing.api.social.get_shops',
    auto: true,
  })
  const isManager = computed(() => !!shopsRes.data?.is_manager)
  const shopOptions = computed(() => shopsRes.data?.shops || [])
  const shopLabel = (name) =>
    shopOptions.value.find((s) => s.name === name)?.shop_name || name
  watch(
    shopOptions,
    (opts) => {
      if (!isManager.value && opts.length && !shop.value)
        shop.value = opts[0].name
    },
    { immediate: true },
  )
  function onShopChange() {
    cal.reload()
  }

  // pending-approval posts across the loaded window + unscheduled tray
  const pendingPosts = computed(() => {
    const all = [...(cal.data?.scheduled || []), ...(cal.data?.drafts || [])]
    return all.filter((p) => p.status === 'Pending Approval')
  })

  // agenda (list view): only the range's days that have posts (plus hoy as an anchor)
  const agendaDays = computed(() =>
    days.value
      .filter(
        (d) =>
          d.inMonth && ((postsByDay.value[d.key] || []).length || d.isToday),
      )
      .map((d) => ({
        ...d,
        label: new Date(d.date || d.key).toLocaleDateString(tenantLocale(), {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        }),
      })),
  )

  // season ribbons: dayKey → [{...span, isStart}] for the grid strips
  const seasonByDay = computed(() => {
    const m = {}
    for (const s of seasonsRes.data || []) {
      for (const d of days.value) {
        if (d.key >= s.start && d.key <= s.end) {
          ;(m[d.key] = m[d.key] || []).push({
            ...s,
            isStart: d.key === s.start,
          })
        }
      }
    }
    return m
  })

  /** A drop on a day, by mouse or keyboard: the post keeps its hour. */
  async function reschedulePost(post, dayKey) {
    if (!post || dayKey < todayKey) return false
    if ((post.scheduled_time || '').slice(0, 10) === dayKey) return false
    const when = slotOn(dayKey, hourOf(post.scheduled_time))
    if (when) return movePost(post, when)
    toast.error(__('Hoy ya no queda tiempo para publicar. Elige otro día.'))
    return false
  }

  /** The post at `when` (null: a draft back to no date), on the screen at once; a refusal puts it back and says why. */
  async function movePost(post, when, { undo = true } = {}) {
    const before = post.scheduled_time || null
    const { name, status } = post
    post.scheduled_time = when
    place({ name, scheduled_time: when })
    try {
      const row = await frappeCall(PLANNER + 'move', {
        name,
        scheduled_time: when,
      })
      if (row?.name) place(row)
      const back = before
        ? isAhead(before)
        : ['Draft', 'Pending Approval'].includes(status)
      toast.success(
        movedWords(when),
        undo && back
          ? {
              action: {
                label: __('Undo'),
                onClick: () => movePost(post, before, { undo: false }),
              },
            }
          : undefined,
      )
      return true
    } catch (e) {
      post.scheduled_time = before
      place({ name, scheduled_time: before })
      toast.error(errorText(e, __('No se pudo mover')))
      return false
    }
  }

  /** A draft of the post in each branch of `shops`; the ones this view shows join its drafts. */
  async function duplicatePost(post, shops) {
    const made = await frappeCall(PLANNER + 'duplicate', {
      name: post.name,
      shops: JSON.stringify(shops),
    })
    const here = made.filter((row) => !shop.value || row.shop === shop.value)
    if (cal.data) cal.data.drafts = [...here, ...(cal.data.drafts || [])]
    return made
  }

  /** `post`'s fields over the calendar's copy, in the list its date puts it in. */
  function place(post) {
    if (!cal.data) return
    paintPost(post)
    const { scheduled = [], drafts = [] } = cal.data
    const row = [...scheduled, ...drafts].find((r) => r.name === post.name)
    if (!row) return
    const listed = scheduled.includes(row)
    if (listed === Boolean(row.scheduled_time)) return
    const without = (list) => list.filter((r) => r.name !== row.name)
    cal.data.scheduled = listed ? without(scheduled) : [...scheduled, row]
    cal.data.drafts = listed ? [row, ...drafts] : without(drafts)
  }

  /** A decision on a post painted in place (the composer's tap, then the server's answer): its fields over the calendar's copy, with no read. */
  function paintPost(post) {
    if (!post?.name || !cal.data) return
    for (const list of ['scheduled', 'drafts', 'mine'])
      for (const row of cal.data[list] || [])
        if (row.name === post.name) Object.assign(row, post)
  }

  return {
    // view + range
    calView,
    cursor,
    days,
    rangeLabel,
    shift,
    todayKey,
    // top-level view
    view,
    showMetrics,
    // calendar data (filtered)
    cal,
    postsByDay,
    pendingPosts,
    agendaDays,
    visibleDrafts,
    reschedulePost,
    movePost,
    duplicatePost,
    paintPost,
    seasonByDay,
    // filters
    filterKinds,
    filterStatuses,
    filterFamilies,
    toggleFilter,
    clearFilters,
    activeFilterCount,
    filterCounts,
    // channels + shops
    channels,
    isManager,
    shopOptions,
    shopLabel,
    shop,
    onShopChange,
  }
}
