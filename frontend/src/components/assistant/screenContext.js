// Which screen the assistant is about. A page on top registers what it shows
// (useAssistantContext) and screenContext() folds the newest one into the
// turn's context. Kept apart from useAssistant so a record page can report its
// record without pulling the assistant bundle in: this module only needs Vue.
import { getCurrentInstance, onBeforeUnmount, shallowRef } from 'vue'

const pageContexts = shallowRef([])

/** A page tells the assistant what it shows: `getter()` returns `{ doctype, name, title, filters, report }` (the route is added by the sheet). */
export function useAssistantContext(getter) {
  const entry = { getter }
  pageContexts.value = [...pageContexts.value, entry]
  const remove = () => {
    pageContexts.value = pageContexts.value.filter((e) => e !== entry)
  }
  if (getCurrentInstance()) onBeforeUnmount(remove)
  return remove
}

/** The screen on top, as its getter reports it now ({} when none or when it errors). */
export function currentPageContext() {
  try {
    return pageContexts.value.at(-1)?.getter?.() || {}
  } catch {
    return {}
  }
}

/** Tests and a conversation reset. */
export function resetPageContexts() {
  pageContexts.value = []
}
