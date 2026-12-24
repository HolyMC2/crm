import { computed, onScopeDispose, ref, toValue } from 'vue'
import { errorText } from '@/documentos/api'
import { impresionApi } from '@/components/impresion/api'

const EVERY = 900
const UNTIL = 4 * 60 * 1000
const LATE = 'Muelle tardó demasiado. Inténtalo otra vez.'

/**
 * «Cambiar con Muelle»: what the owner asks of a print format, in plain words, and
 * the page as it would look. Nothing is saved until `save`; every change can be
 * stepped back, so asking costs nothing.
 * @param target () => ({ doctype, name, formato, start }): the record it is drawn
 *   on, the format it starts from, and `{ html, css }` when an editor holds them unsaved
 */
export function useChangeFormat(target) {
  // each change with the page it left: the last one is what is on screen
  const steps = ref([])
  const working = ref('')
  const said = ref('')
  const error = ref('')
  const saving = ref(false)
  const draft = computed(() => steps.value.at(-1) || null)
  let turn = 0
  let timer = null

  function stop() {
    turn++
    clearTimeout(timer)
    working.value = ''
  }
  onScopeDispose(stop)

  const wait = () =>
    new Promise((resolve) => {
      timer = setTimeout(resolve, EVERY)
    })

  /** Ask for a change; true when the page moved. */
  async function ask(words) {
    const text = String(words || '').trim()
    if (!text || working.value) return false
    const mine = ++turn
    const { doctype, name, formato, start } = toValue(target)
    const from = draft.value || start || {}
    working.value = 'cambiando'
    error.value = ''
    try {
      const { id } = await impresionApi('pedir', {
        doctype,
        name,
        formato: formato || undefined,
        instruccion: text,
        html: from.html,
        css: from.css,
        antes: JSON.stringify(
          steps.value.map((s) => ({ pidio: s.pidio, hizo: s.mensaje })),
        ),
      })
      const end = Date.now() + UNTIL
      while (mine === turn) {
        const now = await impresionApi('como_va', { id })
        if (mine !== turn) return false
        if (now.estado === 'error') {
          error.value = now.mensaje
          return false
        }
        if (now.estado === 'listo') {
          said.value = now.mensaje
          if (now.cambio) steps.value.push({ ...now, pidio: text })
          return Boolean(now.cambio)
        }
        working.value = now.estado
        if (Date.now() > end) {
          error.value = LATE
          return false
        }
        await wait()
      }
    } catch (e) {
      if (mine === turn) error.value = errorText(e)
    } finally {
      if (mine === turn) working.value = ''
    }
    return false
  }

  function undo() {
    steps.value.pop()
    said.value = draft.value?.mensaje || ''
    error.value = ''
  }
  function discard() {
    stop()
    steps.value = []
    said.value = ''
    error.value = ''
  }

  /** Save what is on screen: over the shop's own format, or as a new one named `nombre`. → { name, label } or null. */
  async function save({ nombre = '', siempre = false } = {}) {
    const page = draft.value
    if (!page || saving.value) return null
    const { doctype } = toValue(target)
    saving.value = true
    error.value = ''
    try {
      const out = nombre
        ? await impresionApi('guardar_como', {
            doctype,
            nuevo_nombre: nombre,
            html: page.html,
            css: page.css,
            siempre: siempre ? 1 : 0,
          })
        : await impresionApi('guardar', {
            name: page.base,
            html: page.html,
            css: page.css,
            modified: page.modified,
          })
      discard()
      return { name: out.name, label: out.label || out.name }
    } catch (e) {
      error.value = errorText(e)
      return null
    } finally {
      saving.value = false
    }
  }

  return {
    ask,
    discard,
    draft,
    error,
    said,
    save,
    saving,
    steps,
    undo,
    working,
  }
}
