// The queue of Precios por tandas: one batch on top, the next ones ready. A
// decision answers at once (the batch leaves, the counters move); its save
// waits its turn behind the others, and what the server refuses comes back as
// a batch of its own with the reason. Nothing here draws.
import { computed, reactive, ref, shallowRef } from 'vue'
import { sendUntilAnswered, useTapWrites } from '@/composables/useTapWrites'
import { outcomeUnknown, problemOf } from '@/composables/useProductos'
import { preciosTandasApi, requestId } from '@/composables/usePrecios'
import {
  cuantos,
  filtrosDe,
  freno,
  masAlMes,
  poner,
  vivas,
} from '@/utils/tandas'

export const RACHA_MS = 12000 // a decision this soon after the last keeps the streak
const CERCA = 4 // batches whose products are asked before their turn
const PEDIR = 6
const DE_NUEVO = [1000, 3000] // a lost answer asks again with the same id

let serie = 0

/** A batch as the server sent it → the one the screen changes. */
export function abierta(tanda) {
  const lineas = (tanda.lineas || []).map((linea) => ({
    ...linea,
    fuera: false,
    sugerido: linea.precio,
  }))
  return reactive({
    ...tanda,
    lineas,
    // «una tanda» again after a refusal or an undo is another card
    llave: `${tanda.id}-${++serie}`,
    lista: Boolean(tanda.lineas),
    tocada: false,
    pide: null,
  })
}

export function useTandas({
  api = preciosTandasApi,
  ahora = () => performance.now(),
} = {}) {
  const cargando = ref(true)
  const problema = ref('')
  const arranque = shallowRef(null) // what `inicio` said of the shop and the person
  const cola = ref([]) // the queue, or the answer of a request while there is one
  const guardada = shallowRef(null) // the queue that waits behind a request
  const filtro = ref('')
  const pedido = ref(null) // what was understood, while its batches are up
  const leyendo = ref(false)
  const aviso = ref(null) // one line: a refusal, an undo that could not be
  const mas = ref(0)
  const precios = ref(0)
  const racha = ref(0)
  const mejorRacha = ref(0)
  const hechos = ref([]) // this visit's decisions, for «Deshacer»
  const empezo = ref(0)
  const termino = ref(0)
  const decididos = new Set()
  const writes = useTapWrites()
  const guardando = ref(0)
  let origen = {}

  const visibles = computed(() =>
    filtro.value
      ? cola.value.filter((tanda) => tanda.tipo === filtro.value)
      : cola.value,
  )
  const actual = computed(() => visibles.value[0] || null)
  const filtros = computed(() => filtrosDe(cola.value))
  const quedan = computed(() =>
    cola.value.reduce((suma, tanda) => suma + tanda.n, 0),
  )
  /** Products that wait behind the request on screen. */
  const esperan = computed(() =>
    (guardada.value?.cola || []).reduce((suma, tanda) => suma + tanda.n, 0),
  )
  const reglas = computed(() => ({
    iva: arranque.value?.iva || 0,
    salto: arranque.value?.salto || 30,
  }))
  const final = computed(
    () => pedido.value?.final || arranque.value?.final || { clave: 'entero' },
  )
  const lista = computed(
    () => pedido.value?.lista || arranque.value?.lista || '',
  )

  /** Open the queue, a document's products or some codes. `quieto`: no spinner, what is on screen stays until the answer. */
  async function cargar(args = origen, { quieto = false } = {}) {
    origen = args
    if (!quieto) cargando.value = true
    problema.value = ''
    try {
      const respuesta = await api('inicio', args)
      arranque.value = respuesta
      if (!respuesta?.listo) return
      cola.value = respuesta.tandas.map(abierta)
      if (!writes.queued) marcar(respuesta.hoy)
      preparar()
    } catch (error) {
      if (!quieto || !cola.value.length)
        problema.value = problemOf(error).detail
    } finally {
      cargando.value = false
    }
  }
  function marcar(hoy) {
    if (!hoy) return
    precios.value = hoy.precios
    mas.value = hoy.mas ?? 0
    if (arranque.value) arranque.value = { ...arranque.value, hoy }
  }

  // The products of the next batches, before their turn: the tap never waits.
  const pedidas = new Set()
  async function preparar() {
    const faltan = visibles.value
      .slice(0, PEDIR)
      .filter((tanda) => !tanda.lista && !pedidas.has(tanda.id))
    const urge = visibles.value.slice(0, CERCA).some((tanda) => !tanda.lista)
    if (!faltan.length || !urge) return
    const ids = faltan.map((tanda) => tanda.id)
    ids.forEach((id) => pedidas.add(id))
    try {
      const respuesta = await api('lineas', {
        ids: JSON.stringify(ids),
        price_list: lista.value,
      })
      const enteras = respuesta?.tandas || {}
      for (const tanda of faltan)
        if (enteras[tanda.id]) llenar(tanda, enteras[tanda.id])
      // the shop moved and its batches are others now: read them again
      if (faltan.some((tanda) => !enteras[tanda.id])) await renovar()
    } catch {
      // asked again when the card comes up
    } finally {
      ids.forEach((id) => pedidas.delete(id))
    }
  }
  /** The queue read again behind the batch on top, which stays as the person has it. */
  async function renovar() {
    const arriba = actual.value?.lista ? actual.value : null
    if (pedido.value) return pedir({ consulta: pedido.value.consulta })
    await cargar(origen, { quieto: true })
    if (!arriba) return
    const suyos = new Set(arriba.lineas.map((linea) => linea.codigo))
    cola.value = [
      arriba,
      ...cola.value.filter(
        (tanda) => !tanda.lineas.some((linea) => suyos.has(linea.codigo)),
      ),
    ]
  }
  function llenar(tanda, entera) {
    tanda.lineas = entera.lineas
      .filter((linea) => !decididos.has(linea.codigo))
      .map((linea) => ({ ...linea, fuera: false, sugerido: linea.precio }))
    tanda.n = tanda.lineas.length
    tanda.lista = true
    if (!tanda.n) quitar(tanda)
  }
  function quitar(tanda) {
    cola.value = cola.value.filter((otra) => otra !== tanda)
  }

  let turno = 0
  /** Words, or the chips as the person left them (`consulta`): their batches take the queue's place. */
  async function pedir({ texto = '', consulta = null }) {
    const mio = ++turno
    leyendo.value = true
    aviso.value = null
    try {
      const respuesta = await api('pedir', {
        texto,
        consulta: consulta ? JSON.stringify(consulta) : undefined,
        price_list: arranque.value?.lista || '',
      })
      if (mio !== turno) return null
      guardada.value ||= { cola: cola.value, filtro: filtro.value }
      pedido.value = { texto, ...respuesta }
      if (respuesta.entendido) {
        filtro.value = ''
        cola.value = respuesta.tandas.map(abierta)
        preparar()
      }
      return respuesta
    } catch (error) {
      if (mio === turno)
        aviso.value = { tono: 'mal', dice: problemOf(error).detail }
      return null
    } finally {
      if (mio === turno) leyendo.value = false
    }
  }
  /** Back to the queue that waited, without what was decided meanwhile. */
  function salirDelPedido() {
    turno++
    leyendo.value = false
    pedido.value = null
    const antes = guardada.value
    guardada.value = null
    if (!antes) return
    filtro.value = antes.filtro
    cola.value = antes.cola.filter((tanda) => {
      if (!tanda.lista) return true
      tanda.lineas = tanda.lineas.filter(
        (linea) => !decididos.has(linea.codigo),
      )
      tanda.n = tanda.lineas.length
      return tanda.n > 0
    })
    preparar()
  }

  function filtrar(valor) {
    filtro.value = valor
    preparar()
  }
  /** The batch the person picked from the queue goes on top. */
  function traer(llave) {
    const tanda = cola.value.find((otra) => otra.llave === llave)
    if (!tanda) return
    cola.value = [tanda, ...cola.value.filter((otra) => otra !== tanda)]
    preparar()
  }
  function mover(tanda, precio) {
    poner(tanda, precio, final.value)
    tanda.pide = null
  }
  /** One product's own price: it stays in the batch, on purpose. */
  function poner1(tanda, linea, precio) {
    linea.precio = precio
    linea.fuera = false
    linea.raro = ''
    linea.motivo = ''
    tanda.tocada = true
    tanda.pide = null
  }
  function todosA(tanda, precio) {
    for (const linea of tanda.lineas)
      if (!linea.fuera) Object.assign(linea, { precio, raro: '' })
    tanda.tocada = true
    tanda.pide = null
  }
  function sacar(tanda, linea) {
    linea.fuera = !linea.fuera
    tanda.pide = null
  }

  /** Whether a release to the right would accept it, asking nothing (a drag reads this many times; it changes nothing). */
  function vaSola(tanda) {
    if (!tanda?.lista) return false
    const suyas = vivas(tanda)
    if (!suyas.length || suyas.some((linea) => !linea.precio)) return false
    const dichos = new Set(tanda.dichos || [])
    if (tanda.pide) dichos.add(tanda.pide.clave)
    return !freno(tanda, reglas.value, dichos)
  }
  /** Whether the batch can go now; when it cannot, it says what it asks (`tanda.pide`). */
  function puede(tanda) {
    const suyas = vivas(tanda)
    if (!tanda.lista || !suyas.length || suyas.some((linea) => !linea.precio))
      return false
    const dichos = (tanda.dichos ||= new Set())
    if (tanda.pide) dichos.add(tanda.pide.clave)
    tanda.pide = freno(tanda, reglas.value, dichos)
    return !tanda.pide
  }
  /** What stopped the batch stays out of it; true when something is left to accept. */
  function dejarFuera(tanda) {
    for (const linea of tanda.pide?.lineas || []) linea.fuera = true
    tanda.pide = null
    return vivas(tanda).length > 0
  }

  function anotar(accion) {
    const momento = ahora()
    empezo.value ||= momento
    const seguido = momento - termino.value < RACHA_MS && termino.value > 0
    accion.segundos = seguido ? Math.round((momento - termino.value) / 1000) : 0
    accion.racha = racha.value
    if (accion.que === 'aceptar')
      racha.value = seguido || !termino.value ? racha.value + 1 : 1
    mejorRacha.value = Math.max(mejorRacha.value, racha.value)
    termino.value = momento
    hechos.value.push(accion)
  }

  /** Skip the batch: it goes to the end of this visit, nothing is saved. */
  function saltar(tanda = actual.value) {
    if (!tanda) return
    anotar({ que: 'saltar', tanda, en: cola.value.indexOf(tanda) })
    quitar(tanda)
    preparar()
  }

  /** Accept the batch: it leaves now, its save follows. Returns what it adds a month. */
  function aceptar(tanda = actual.value) {
    if (!tanda || !puede(tanda)) return null
    const lineas = vivas(tanda)
    const suma = arranque.value?.ve_costos
      ? lineas.reduce((total, linea) => total + masAlMes(linea), 0)
      : 0
    const accion = {
      que: 'aceptar',
      tanda,
      en: cola.value.indexOf(tanda),
      n: lineas.length,
      suma,
      estado: 'espera',
      nombre: null,
    }
    anotar(accion)
    lineas.forEach((linea) => decididos.add(linea.codigo))
    precios.value += lineas.length
    mas.value += suma
    quitar(tanda)
    preparar()
    guardar(accion, lineas)
    return suma
  }

  function guardar(accion, lineas) {
    const cuerpo = {
      request_id: requestId(),
      price_list: lista.value,
      lineas: JSON.stringify(
        lineas.map((linea) => ({
          codigo: linea.codigo,
          precio: linea.precio,
          revision: linea.revision || null,
          igual: Boolean(linea.hoy && linea.precio === linea.hoy),
          dudaba:
            accion.tanda.fuerza === 'debil' && linea.precio === linea.sugerido,
        })),
      ),
      tanda: JSON.stringify({
        titulo: accion.tanda.titulo,
        tipo: accion.tanda.tipo,
        segundos: accion.segundos,
      }),
      confirma: JSON.stringify([
        ...(accion.tanda.dichos || []),
        ...(accion.tanda.tocada ? ['duda'] : []),
      ]),
    }
    guardando.value++
    writes.run(
      async () => {
        try {
          if (accion.estado === 'cancelada') return
          accion.estado = 'saliendo'
          const respuesta = await sendUntilAnswered(
            () => api('aceptar', cuerpo),
            {
              lost: outcomeUnknown,
              waits: DE_NUEVO,
            },
          )
          accion.estado = 'guardada'
          accion.nombre = respuesta.tanda
          if (respuesta.rechazados) regresan(accion, lineas, respuesta)
          else if (writes.queued <= 1) marcar(respuesta.hoy)
        } catch (error) {
          accion.estado = 'fallo'
          const motivo = problemOf(error).detail
          regresan(accion, lineas, {
            resultados: lineas.map((linea) => ({
              item: linea.codigo,
              reason: motivo,
            })),
          })
        } finally {
          guardando.value--
        }
      },
      { settle: false },
    )
  }

  // Only what was refused comes back, right after the batch on top, with why.
  function regresan(accion, lineas, respuesta) {
    const malas = new Map(
      (respuesta.resultados || []).map((fila) => [fila.item, fila]),
    )
    const suyas = lineas
      .filter((linea) => malas.has(linea.codigo))
      .map((linea) => {
        const ahora = respuesta.ahora?.[linea.codigo]
        return {
          ...linea,
          motivo: malas.get(linea.codigo).reason,
          raro: '',
          fuera: false,
          ...(ahora ? { hoy: ahora.precio, revision: ahora.revision } : {}),
        }
      })
    if (!suyas.length) return
    for (const linea of suyas) decididos.delete(linea.codigo)
    precios.value -= suyas.length
    if (arranque.value?.ve_costos)
      mas.value -= suyas.reduce((total, linea) => total + masAlMes(linea), 0)
    accion.n -= suyas.length
    const n = suyas.length
    const vuelve = abierta({
      ...accion.tanda,
      titulo:
        n === 1 ? suyas[0].nombre : accion.tanda.titulo.replace(/^\d+/, n),
      de: 'No se guardó',
      por: suyas[0].motivo,
      n,
      lineas: suyas,
    })
    vuelve.lineas.forEach((linea, i) => (linea.motivo = suyas[i].motivo))
    const [arriba, ...resto] = cola.value
    cola.value = arriba ? [arriba, vuelve, ...resto] : [vuelve]
    aviso.value = {
      tono: 'mal',
      dice: `${cuantos(n)} no se ${n === 1 ? 'guardó' : 'guardaron'}. ${n === 1 ? 'Vuelve' : 'Vuelven'} enseguida.`,
    }
  }

  /** The last decision of this visit back on top; a saved one is undone on the server, in its turn. */
  function deshacer() {
    const accion = hechos.value.pop()
    if (!accion) return null
    const { tanda } = accion
    racha.value = accion.racha
    tanda.pide = null
    tanda.dichos = new Set()
    if (accion.que === 'aceptar') {
      for (const linea of vivas(tanda)) decididos.delete(linea.codigo)
      precios.value -= accion.n
      mas.value -= accion.suma
      if (accion.estado === 'espera') accion.estado = 'cancelada'
      else regresarGuardada(accion)
    }
    const de = cola.value
    if (filtro.value && tanda.tipo !== filtro.value) filtro.value = ''
    cola.value = [tanda, ...de.filter((otra) => otra !== tanda)]
    return { tanda, que: accion.que }
  }
  function regresarGuardada(accion) {
    guardando.value++
    writes.run(
      async () => {
        try {
          if (!accion.nombre) return
          const respuesta = await deshacerTanda(accion.nombre)
          if (!respuesta.deshecha) {
            aviso.value = {
              tono: 'mal',
              dice: noSeDeshizo(respuesta),
              otra: respuesta.quedan
                ? {
                    dice: `Deshacer ${respuesta.quedan === 1 ? 'el otro' : `los otros ${respuesta.quedan}`}`,
                    hace: () => deshacerTanda(accion.nombre, true),
                  }
                : null,
            }
            return
          }
          for (const linea of accion.tanda.lineas) {
            // an undone price has another revision: accepting again carries it
            const ahora = respuesta.ahora?.[linea.codigo]
            if (ahora)
              Object.assign(linea, {
                hoy: ahora.precio,
                revision: ahora.revision,
              })
          }
          marcar(respuesta.hoy)
        } catch (error) {
          aviso.value = { tono: 'mal', dice: problemOf(error).detail }
        } finally {
          guardando.value--
        }
      },
      { settle: false },
    )
  }
  async function deshacerTanda(nombre, losDemas = false) {
    const id = requestId()
    return sendUntilAnswered(
      () =>
        api('deshacer', {
          request_id: id,
          tanda: nombre,
          los_demas: losDemas ? 1 : 0,
        }),
      { lost: outcomeUnknown, waits: DE_NUEVO },
    )
  }

  return {
    cargando,
    problema,
    arranque,
    cola,
    visibles,
    actual,
    filtro,
    filtros,
    quedan,
    esperan,
    pedido,
    leyendo,
    aviso,
    mas,
    precios,
    racha,
    mejorRacha,
    hechos,
    empezo,
    termino,
    guardando,
    reglas,
    final,
    lista,
    cargar,
    preparar,
    pedir,
    salirDelPedido,
    filtrar,
    traer,
    mover,
    poner1,
    todosA,
    sacar,
    puede,
    vaSola,
    dejarFuera,
    saltar,
    aceptar,
    deshacer,
    deshacerTanda,
  }
}

/** Why a batch could not go back, with the first names. */
export function noSeDeshizo(respuesta) {
  const nombres = (respuesta.cambiaron || []).map((fila) => fila.nombre)
  const [uno] = nombres
  if (nombres.length <= 1)
    return `${uno || 'Un precio'} cambió después; no moví nada.`
  return `${uno} y ${nombres.length - 1} más cambiaron después; no moví nada.`
}
