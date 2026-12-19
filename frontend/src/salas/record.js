// A record page tells its island which record it shows, so the Sala door
// (components/salas/SalaDoor.vue) needs no props from each page: useRecordKit
// and DocumentoRecord provide it, RecordIsland reads it.
import { inject, provide, toValue } from 'vue'

const SALA_RECORD = Symbol('salaRecord')

/** `doctype`, `name` and `title` (what the page's bar reads): strings, refs or getters. */
export function provideSalaRecord(doctype, name, title = '') {
  provide(SALA_RECORD, {
    doctype: () => String(toValue(doctype) || ''),
    name: () => String(toValue(name) || ''),
    title: () => String(toValue(title) || ''),
  })
}

export function useSalaRecord() {
  return inject(SALA_RECORD, null)
}
