import { reactive } from 'vue'

// A product whose create is still on its way. The screen that asked for it
// opens the product at the tap under a stand-in key: Producto shows the typed
// name over its loading shape until Doco answers, then the real product takes
// the stand-in's place in the history. A refusal goes back to the screen that
// asked, which takes its draft and Doco's reason with takeRefusal().
const PREFIX = 'nuevo-'
const onTheWay = reactive(new Map())
const refusals = new Map()

/** What Producto shows for a stand-in key while its create runs ({ item_name }), else null. */
export function productOnTheWay(item) {
  return onTheWay.get(String(item || ''))?.seed || null
}

/** A refused (or unanswered) create the screen `form` gets back as typed. */
export function keepRefusal(form, refusal) {
  refusals.set(form, refusal)
}

/** The refusal kept for `form`, once. */
export function takeRefusal(form) {
  const found = refusals.get(form) || null
  refusals.delete(form)
  return found
}

function standIn() {
  const id =
    globalThis.crypto?.randomUUID?.().slice(0, 8) ||
    Math.random().toString(36).slice(2, 10)
  return `${PREFIX}${id}`
}

/**
 * Opens the product at the tap while `create()` makes it (`create` resolves
 * with { name }). `seed` is what the product shows meanwhile, `query` rides
 * along to the real product, `push` keeps the asking page in the history.
 * `refused(error, stayed)` runs when the create fails; `stayed` says the
 * worker still looks at the stand-in, so the caller may take them back.
 * Resolves with the create's answer, or null after a refusal.
 */
export function openOnTheWay(
  router,
  { seed, create, query = {}, push = false, refused },
) {
  const key = standIn()
  onTheWay.set(key, { seed })
  const here = () => {
    const now = router.currentRoute.value
    return now.name === 'Producto' && now.params.item === key
  }
  const done = () => onTheWay.delete(key)
  const arrived = router[push ? 'push' : 'replace']({
    name: 'Producto',
    params: { item: key },
    query,
  }).catch(() => {})
  return Promise.resolve()
    .then(create)
    .then(
      async (created) => {
        await arrived
        if (here())
          await router
            .replace({
              name: 'Producto',
              params: { item: created.name },
              query: router.currentRoute.value.query,
            })
            .catch(() => {})
        done()
        return created
      },
      async (error) => {
        await arrived
        const stayed = here()
        try {
          await refused?.(error, stayed)
        } finally {
          done()
        }
        return null
      },
    )
}
