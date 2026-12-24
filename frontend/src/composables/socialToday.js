// «Te toca» in Redes: what needs this person now, read in one call with its counts.
// Server: doco_marketing api/social_today.py.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { errorText } from '@/utils/errorText'

export const TODAY = 'doco_marketing.api.social_today.'

/** Each group's words and icon; `danger` when something did not go out. */
export const GROUPS = {
  fallo: {
    label: () => __('No salió en alguna red'),
    icon: 'lucide-circle-alert',
    danger: true,
  },
  agotada: {
    label: () => __('Se agotó el producto'),
    icon: 'lucide-package-x',
    danger: true,
  },
  revisar: { label: () => __('Por revisar'), icon: 'lucide-eye' },
  mano: { label: () => __('Publicar a mano'), icon: 'lucide-smartphone' },
  aprobar: { label: () => __('Por aprobar'), icon: 'lucide-hourglass' },
  comentario: {
    label: () => __('Comentarios sin contestar'),
    icon: 'lucide-message-circle',
  },
  vacio: {
    label: () => __('Días sin nada planeado'),
    icon: 'lucide-calendar-plus',
  },
}

// Back on the page after this long, what it says may no longer be so.
const STALE_MS = 60000

/** What the server says needs this person in `shop` ('' is every branch they reach). */
export function useSocialToday(shop) {
  const data = ref(null)
  const loading = ref(false)
  const problem = ref('')
  // Decided here, and still in a read that left before the server knew.
  const settled = ref(new Set())
  let asked = 0
  let readAt = 0

  async function load() {
    const mine = ++asked
    loading.value = true
    try {
      const answer = await call(`${TODAY}get_today`, {
        shop: shop.value || undefined,
      })
      if (mine !== asked) return
      data.value = answer
      problem.value = ''
      readAt = Date.now()
    } catch (error) {
      if (mine === asked)
        problem.value = errorText(error, __('No se pudo leer lo que te toca.'))
    } finally {
      if (mine === asked) loading.value = false
    }
  }
  watch(shop, load, { immediate: true })

  function onVisible() {
    if (
      document.visibilityState === 'visible' &&
      Date.now() - readAt > STALE_MS
    )
      load()
  }
  document.addEventListener('visibilitychange', onVisible)
  onBeforeUnmount(() =>
    document.removeEventListener('visibilitychange', onVisible),
  )

  const groups = computed(() =>
    (data.value?.groups || [])
      .filter((group) => GROUPS[group.key])
      .map((group) => {
        const rows = group.rows.filter((row) => !settled.value.has(row.name))
        return {
          ...group,
          rows,
          count: group.count - (group.rows.length - rows.length),
        }
      })
      .filter((group) => group.count > 0),
  )
  const count = computed(() =>
    groups.value.reduce((sum, group) => sum + group.count, 0),
  )

  /** The row leaves at once (it was dealt with), or comes back (it was not). */
  function settle(name, done = true) {
    const next = new Set(settled.value)
    if (done) next.add(name)
    else next.delete(name)
    settled.value = next
  }

  /** The server took it: read again, and from then on the read alone says. */
  async function refresh(name) {
    await load()
    if (name && !problem.value) settle(name, false)
  }

  /** A decision on a post, as it is asked, answered or refused (socialDecide's `paint`). */
  function paint(post) {
    if (post.channels) return refresh(post.name)
    settle(post.name, !['Draft', 'Pending Approval'].includes(post.status))
  }

  return {
    data,
    loading,
    problem,
    groups,
    count,
    can: computed(() => data.value?.can || {}),
    off: computed(() => data.value?.off || []),
    load,
    settle,
    refresh,
    paint,
  }
}
