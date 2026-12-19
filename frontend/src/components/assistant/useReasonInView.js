// A refused tap's reason is read where it shows: under the row it is about, or
// under the list. The list holding it scrolls only as far as it takes, never the
// page (scrollWithin).
import { nextTick, ref, watch } from 'vue'
import { scrollWithin } from '@/utils/scrollWithin'

/** `reason()`: the refusal's text. The returned ref goes on the view's element; the line that says the reason carries `data-reason`. */
export function useReasonInView(reason) {
  const view = ref(null)
  watch(reason, (text) => {
    if (!text) return
    nextTick(() => {
      const line = view.value?.querySelector?.('[data-reason]')
      if (line) scrollWithin(line, { block: 'nearest' })
    })
  })
  return view
}
