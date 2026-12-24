// The shop's page of links: one of its pages at a time, arranged in place.
// Each change is kept at once and the answer brings the page drawn, so what the
// owner sees beside the list is the page a customer opens.
import { computed, ref } from 'vue'
import { call as frappeCall, toast } from 'frappe-ui'
import { errorText } from '@/utils/errorText'

const API = 'doco_marketing.api.link_page'

export const LINK_ICONS = {
  whatsapp: 'lucide-message-circle',
  store: 'lucide-store',
  products: 'lucide-shopping-bag',
  branches: 'lucide-building-2',
  location: 'lucide-map-pin',
  call: 'lucide-phone',
  hours: 'lucide-clock',
}

/** A map of an address or of a point; never of a business's name, whose listing may be old. */
export const mapSearch = (...words) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    words.filter(Boolean).join(', '),
  )}`

/** What the server keeps of a link: its place, whether it shows and, for the shop's own, its words and address. */
export const kept = ({ key, label, url, hidden, custom }) =>
  custom
    ? { key, label, url, hidden: hidden ? 1 : 0, custom: true }
    : { key, hidden: hidden ? 1 : 0 }

// Eight letters and digits: the server keeps the link's count under it.
const newKey = () =>
  Array.from({ length: 8 }, () =>
    Math.floor(Math.random() * 36).toString(36),
  ).join('')

export function useLinkPage() {
  const pages = ref([])
  const shop = ref('')
  const page = ref(null)
  const loading = ref(false)
  const problem = ref('')
  const saving = ref(false)
  // The page as the server last answered it.
  let known = null
  let ticket = 0

  async function read(name) {
    const mine = ++ticket
    shop.value = name
    saving.value = false
    loading.value = true
    problem.value = ''
    try {
      const answer = await frappeCall(`${API}.get_page`, { shop: name })
      if (mine === ticket) page.value = known = answer
    } catch (error) {
      if (mine !== ticket) return
      page.value = null
      problem.value = errorText(error, __('No se pudo abrir la página.'))
    } finally {
      if (mine === ticket) loading.value = false
    }
  }

  async function open(name = '') {
    problem.value = ''
    try {
      pages.value = await frappeCall(`${API}.get_pages`)
    } catch (error) {
      problem.value = errorText(error, __('No se pudo abrir la página.'))
      return
    }
    await read(pages.value.some((p) => p.shop === name) ? name : '')
  }

  // One save at a time, in the order the changes were made: two at once could
  // leave the older arrangement on the server.
  let line = Promise.resolve()
  const last = {}

  /** Show `change` now and keep it; a refusal puts the screen back as the server has it. True when it was kept. */
  function keep(change, facts) {
    const at = shop.value
    const mine = (last[at] = (last[at] || 0) + 1)
    const wanted = (page.value = { ...page.value, ...change })
    const here = () => shop.value === at && last[at] === mine
    saving.value = true
    const turn = line.then(async () => {
      // A newer change carries this one too.
      if (last[at] !== mine && !facts) return true
      try {
        const answer = await frappeCall(`${API}.save_page`, {
          shop: at,
          links: JSON.stringify(wanted.links.map(kept)),
          enabled: wanted.enabled ? 1 : 0,
          ...(facts ? { facts: JSON.stringify(facts) } : {}),
        })
        if (shop.value === at) known = answer
        if (here()) page.value = answer
        pages.value = pages.value.map((p) =>
          p.shop === at ? { ...p, on: answer.enabled } : p,
        )
        return true
      } catch (error) {
        toast.error(errorText(error, __('No se pudo guardar.')))
        if (here()) page.value = known
        return false
      } finally {
        if (here()) saving.value = false
      }
    })
    line = turn
    return turn
  }

  const links = computed(() => page.value?.links || [])
  const change = (key, values) =>
    links.value.map((link) =>
      link.key === key ? { ...link, ...values } : link,
    )

  return {
    pages,
    shop,
    page,
    links,
    loading,
    problem,
    saving,
    open,
    read,
    turn: (on) => keep({ enabled: on }),
    order: (keys) =>
      keep({
        links: keys.map((key) => links.value.find((l) => l.key === key)),
      }),
    toggle: (key) =>
      keep({
        links: change(key, {
          hidden: !links.value.find((l) => l.key === key)?.hidden,
        }),
      }),
    remove: (key) =>
      keep({ links: links.value.filter((link) => link.key !== key) }),
    edit: (key, values) => keep({ links: change(key, values) }),
    add: (values) =>
      keep({
        links: [
          ...links.value,
          { key: newKey(), hidden: 0, custom: true, ...values },
        ],
      }),
    /** What only the shop knows ({ call, location, map… }), on the branch's own record. */
    fill: (facts) => keep({}, facts),
    qr: () => frappeCall(`${API}.get_qr`, { shop: shop.value }),
  }
}

/** The numbers of the pages the person may read in `query` ({shop, start, end}). */
export const linkNumbers = ({ shop, start, end }) =>
  frappeCall(`${API}.get_numbers`, { ...(shop ? { shop } : {}), start, end })
