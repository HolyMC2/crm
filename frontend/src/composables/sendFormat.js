import { computed, ref, toValue, watch } from 'vue'
import { docApi } from '@/documentos/api'
import { curateFormats } from '@/documentos/tools'
import { userScopedKey } from '@/utils/storageKeys'

const KEPT = 'muelle:formato-al-enviar'

function kept(doctype) {
  try {
    return JSON.parse(localStorage.getItem(userScopedKey(KEPT)) || '{}')[
      doctype
    ]
  } catch {
    return ''
  }
}
function keep(doctype, format) {
  try {
    const all = JSON.parse(localStorage.getItem(userScopedKey(KEPT)) || '{}')
    localStorage.setItem(
      userScopedKey(KEPT),
      JSON.stringify({ ...all, [doctype]: format }),
    )
  } catch {
    // private mode: the choice lasts for this screen
  }
}

/**
 * The print format a document is seen and sent in. It starts on the last one this
 * person chose for that kind of document, else the shop's own (`usual`, told by the
 * server). The formats meant for a customer come first; the shop's others wait in
 * `more`, so none it made is out of reach.
 * @param doctype what is sent (a value, a ref or a getter); '' asks for nothing
 * @param usual the format it goes out in when nobody chooses (else the list's default)
 */
export function useSendFormat(doctype, usual) {
  const listed = ref([])
  const found = ref([])
  const picked = ref('')
  const wide = ref(false)
  let asked = 0

  async function load(type) {
    const mine = ++asked
    listed.value = []
    found.value = []
    picked.value = ''
    wide.value = false
    if (!type) return
    try {
      const [all, { PRINT }] = await Promise.all([
        docApi('print_formats', { doctype: type }),
        import('@/documentos/profiles/_ventas'),
      ])
      if (mine !== asked || !Array.isArray(all)) return
      found.value = all
      listed.value = curateFormats(all, PRINT[type] || null)
      const last = kept(type)
      if (last && all.some((f) => f.name === last)) picked.value = last
    } catch {
      // who may not print it sends it as it always went
    }
  }
  watch(() => toValue(doctype), load, { immediate: true })

  const format = computed(
    () =>
      picked.value ||
      toValue(usual) ||
      listed.value.find((f) => f.default)?.name ||
      '',
  )
  // what is in use is always in sight, also when it is one of the others
  const formats = computed(() => {
    const names = new Set(listed.value.map((f) => f.name))
    const others = found.value.filter((f) => !names.has(f.name))
    return [
      ...listed.value,
      ...(wide.value ? others : others.filter((f) => f.name === format.value)),
    ]
  })
  const more = computed(() => found.value.length - formats.value.length)
  const label = computed(() => {
    const one = found.value.find((f) => f.name === format.value)
    const said = formats.value.find((f) => f.name === format.value) || one
    return said?.label === 'Standard' ? 'Estándar' : said?.label || ''
  })
  function pick(name) {
    if (!name) return
    picked.value = name
    keep(toValue(doctype), name)
  }
  /** A format the shop just made (`{ name, label }`): in the list, and the one in use. */
  function added(made) {
    if (!found.value.some((f) => f.name === made.name))
      found.value = [...found.value, made]
    pick(made.name)
  }
  return {
    added,
    format,
    formats,
    label,
    more,
    pick,
    showAll: () => (wide.value = true),
  }
}
