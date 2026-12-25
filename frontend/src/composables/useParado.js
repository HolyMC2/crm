// «Mover lo parado»: the board and each decision. A decision shows on the tap
// and travels behind; what the server refuses comes back to the deck with its
// reason. The server is doco.parados.
import { computed, reactive, ref } from 'vue'
import { problemOf, productosApi, requestId } from '@/composables/useProductos'
import { filtros, paraEnviar, sinCambios } from '@/utils/parado'

const API = 'doco.parados.api.'

export function useParado({ avisa = () => {} } = {}) {
  const tablero = ref(null)
  const problema = ref(null)
  const cargando = ref(false)
  const filtro = ref('')
  const cola = ref([])
  const hechas = ref([]) // the last decisions, newest last: { j, clase, espera, name }
  const enviando = ref(0)
  const cambios = reactive({})
  const llenas = new Map()

  const llama = (method, args = {}) => productosApi(API + method, args)

  async function cargar({ callado = false } = {}) {
    if (!callado) cargando.value = true
    try {
      const nuevo = await llama('tablero')
      problema.value = null
      tablero.value = nuevo
      const decididas = new Set(
        hechas.value.filter((h) => !h.deshecha).map((h) => h.j.clave),
      )
      cola.value = (nuevo.jugadas || []).filter((j) => !decididas.has(j.clave))
      llenas.clear()
    } catch (error) {
      if (!callado || !tablero.value) problema.value = problemOf(error)
    } finally {
      cargando.value = false
    }
  }

  const visibles = computed(() =>
    filtro.value
      ? cola.value.filter((j) => j.clase === filtro.value)
      : cola.value,
  )
  const chips = computed(() =>
    filtros({ ...tablero.value, jugadas: cola.value }),
  )
  const cambiosDe = (j) => (cambios[j.clave] ||= sinCambios())
  const cambia = (j, nuevos) => {
    cambios[j.clave] = nuevos
  }

  const verTodas = () => {
    filtro.value = ''
  }

  /** The whole list of a play that came with its first lines. */
  async function completar(j) {
    if (!j?.mas || llenas.has(j.clave)) return
    llenas.set(j.clave, true)
    try {
      const entera = await llama('ver', { clave: j.clave })
      j.lineas = entera.lineas
      j.mas = 0
    } catch {
      llenas.delete(j.clave)
    }
  }

  function sale(j, si) {
    const en = cola.value.indexOf(j)
    cola.value = cola.value.filter((x) => x !== j)
    const hecha = reactive({ j, si, en, name: '', deshecha: false, falla: '' })
    hechas.value.push(hecha)
    return hecha
  }

  function vuelve(hecha) {
    hecha.deshecha = true
    if (!cola.value.includes(hecha.j)) cola.value = [hecha.j, ...cola.value]
    if (filtro.value && filtro.value !== hecha.j.clase) filtro.value = ''
  }

  async function manda(hecha, method, args) {
    enviando.value += 1
    try {
      const dicho = await llama(method, args)
      hecha.name = dicho.name
      if (hecha.si && tablero.value) {
        tablero.value.en_marcha = [dicho, ...(tablero.value.en_marcha || [])]
        tablero.value.en_juego =
          (tablero.value.en_juego || 0) + (dicho.parado || 0)
        if (dicho.caidas?.length)
          avisa(
            dicho.caidas.length === 1
              ? `Quedó fuera ${dicho.caidas[0]}: cambió desde que la viste.`
              : `Quedaron fuera ${dicho.caidas.length} productos que cambiaron.`,
          )
      }
      return dicho
    } catch (error) {
      const p = problemOf(error)
      hecha.falla = p.detail || p.title
      vuelve(hecha)
      avisa(hecha.falla, 'error')
      return null
    } finally {
      enviando.value -= 1
    }
  }

  function aceptar(j) {
    const hecha = sale(j, true)
    hecha.espera = manda(hecha, 'empezar', {
      request_id: requestId(),
      clave: j.clave,
      cambios: JSON.stringify(paraEnviar(j, cambiosDe(j))),
    })
    return hecha
  }

  function saltar(j) {
    const hecha = sale(j, false)
    hecha.espera = manda(hecha, 'saltar', {
      request_id: requestId(),
      clave: j.clave,
    })
    return hecha
  }

  const ultima = computed(() => hechas.value.findLast((h) => !h.deshecha))

  /** Take back the last decision: the card returns now, the server follows. */
  async function deshacer() {
    const hecha = ultima.value
    if (!hecha) return
    vuelve(hecha)
    await hecha.espera
    if (!hecha.name) return
    try {
      if (hecha.si) {
        const { quedan } = await llama('deshacer', {
          request_id: requestId(),
          name: hecha.name,
        })
        quita(hecha.name)
        if (quedan) avisa(`${quedan} precios ya habían cambiado y se quedaron.`)
      } else await llama('regresar', { name: hecha.name })
    } catch (error) {
      hecha.deshecha = false
      cola.value = cola.value.filter((x) => x !== hecha.j)
      avisa(problemOf(error).detail || problemOf(error).title, 'error')
    }
  }

  function quita(name) {
    const fila = tablero.value?.en_marcha?.find((m) => m.name === name)
    if (!fila) return
    tablero.value.en_marcha = tablero.value.en_marcha.filter((m) => m !== fila)
    tablero.value.en_juego = Math.max(
      0,
      (tablero.value.en_juego || 0) - (fila.parado || 0),
    )
  }

  async function pedir(texto) {
    const dicho = await llama('pedir', { texto })
    if (dicho.jugada) {
      cola.value = [
        dicho.jugada,
        ...cola.value.filter((j) => j.clave !== dicho.jugada.clave),
      ]
      filtro.value = ''
    }
    return dicho
  }

  async function detener(j) {
    const cerrada = await llama('detener', {
      request_id: requestId(),
      name: j.name,
    })
    quita(j.name)
    tablero.value.terminadas = [cerrada, ...(tablero.value.terminadas || [])]
    cargar({ callado: true })
    return cerrada
  }

  /** Take back a running play from its sheet: the shop stays as before it. */
  async function quitarla(j) {
    const dicho = await llama('deshacer', {
      request_id: requestId(),
      name: j.name,
    })
    quita(j.name)
    cargar({ callado: true })
    return dicho
  }

  async function extender(j, dias) {
    const nueva = await llama('extender', {
      request_id: requestId(),
      name: j.name,
      dias,
    })
    tablero.value.en_marcha = tablero.value.en_marcha.map((m) =>
      m.name === j.name ? { ...m, ...nueva } : m,
    )
    return nueva
  }

  const abrir = (name) => llama('abrir', { name })
  const publicar = (name) =>
    llama('publicar', { request_id: requestId(), name })

  async function aclararCosto(raro, costo) {
    const antes = tablero.value.raros
    tablero.value.raros = antes.filter((r) => r !== raro)
    try {
      await llama('aclarar_costo', {
        request_id: requestId(),
        codigo: raro.codigo,
        costo,
      })
    } catch (error) {
      tablero.value.raros = antes
      avisa(problemOf(error).detail || problemOf(error).title, 'error')
    }
  }

  async function guardarAjustes(valores) {
    tablero.value.ajustes = await llama('guardar_ajustes', {
      valores: JSON.stringify(valores),
    })
    await cargar({ callado: true })
  }

  return {
    tablero,
    problema,
    cargando,
    enviando,
    filtro,
    chips,
    cola,
    visibles,
    ultima,
    hechas,
    cambiosDe,
    cambia,
    verTodas,
    completar,
    cargar,
    aceptar,
    saltar,
    deshacer,
    pedir,
    detener,
    quitarla,
    extender,
    abrir,
    publicar,
    aclararCosto,
    guardarAjustes,
  }
}
