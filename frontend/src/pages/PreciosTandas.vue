<template>
  <!-- Productos › Precios (/crm/productos/precios): the shop's prices as a run
       of batches to accept, edit or skip, and one field to ask for others. The
       table with its lists, filters, rules, quotes and history is one tap away
       (PreciosTabla), on the same document or products. On a phone the card
       takes the screen between a slim head and the dock; on a desk, the queue
       at the left and the batch as a table. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-surface-base"
    data-precios-tandas
  >
    <TandaCola
      v-if="isWide && mazo"
      class="w-80 flex-none pt-4"
      :tandas="cola.visibles.value"
      :actual="actual?.llave || ''"
      :moneda="moneda"
      @traer="cola.traer"
    />
    <section
      class="relative mx-auto flex min-h-0 min-w-0 flex-1 flex-col"
      :class="isWide ? 'max-w-5xl' : 'max-w-3xl'"
    >
      <header
        class="flex flex-none items-end gap-1 pl-1 pr-2 pt-[max(env(safe-area-inset-top),0.5rem)] sm:pl-4 sm:pr-4 sm:pt-4"
      >
        <button
          type="button"
          class="press grid size-11 flex-none place-items-center rounded-full text-ink-gray-8"
          :aria-label="`Volver a ${volverA}`"
          :title="`Volver a ${volverA}`"
          data-tandas-atras
          @click="atras"
        >
          <span class="lucide-arrow-left size-6" aria-hidden="true" />
        </button>
        <h1
          class="title-face min-w-0 flex-1 truncate pb-1.5 text-[min(1.75rem,8vw)] font-semibold leading-tight text-ink-gray-9"
        >
          Precios
        </h1>
        <button
          v-if="mazo"
          type="button"
          class="press min-h-11 flex-none rounded-6 px-2 text-right leading-tight"
          :aria-label="`Tandas hechas. ${resumen}`"
          title="Tandas hechas"
          aria-haspopup="dialog"
          data-tandas-marcador
          @click="abrirHechas"
        >
          <b
            ref="contador"
            class="num block text-2xl font-bold leading-none text-ink-green-7"
            data-tandas-contador
          />
          <small
            class="block whitespace-nowrap text-[0.8125rem] text-[var(--muelle-on-surface-variant)] large-text:sr-only"
            >{{ debajo
            }}<span v-if="conDinero" class="max-[359px]:hidden"
              >, {{ cuantos(cola.precios.value, 'precio') }}</span
            ></small
          >
        </button>
        <button
          v-if="arranque?.listo"
          type="button"
          class="press grid size-11 flex-none place-items-center rounded-full text-ink-gray-8"
          aria-label="Tabla"
          title="Tabla"
          data-tandas-tabla
          @click="verTabla"
        >
          <span class="lucide-table size-5.5" aria-hidden="true" />
        </button>
      </header>

      <EmptyState
        v-if="estado"
        class="mx-auto my-8 max-w-md px-4"
        :state="estado.state"
        :title="estado.title"
        :message="estado.message"
        :action="estado.action"
        @action="estado.run"
      />
      <template v-else>
        <!-- the pace: one bar per decision while it lasts -->
        <div
          class="mx-4 mt-2 flex flex-none gap-[3px] sm:mx-5"
          aria-hidden="true"
          data-tandas-racha
        >
          <i
            v-for="n in 10"
            :key="n"
            class="h-[5px] flex-1 rounded-full transition-colors duration-200 motion-reduce:transition-none"
            :class="
              n <= racha ? 'bg-[var(--ink-green-7)]' : 'bg-surface-gray-2'
            "
          />
        </div>
        <div class="flex min-h-14 flex-none flex-col justify-center">
          <TandaEntendido
            v-if="pedido"
            class="py-1"
            :pedido="pedido"
            @salir="cola.salirDelPedido"
            @cambiar="cambiarFicha"
            @quitar="quitarFicha"
            @regla="(regla) => otraVez(regla)"
            @pedir="pedir"
          />
          <div v-else class="flex min-w-0 items-center">
            <p
              v-if="origen"
              class="flex-none pl-4 pr-1 text-[0.9375rem] text-ink-gray-9 sm:pl-5"
              data-tandas-origen
            >
              {{ origen }}
            </p>
            <FilterChips
              v-if="!cola.cargando.value"
              class="min-w-0 flex-1"
              :model-value="cola.filtro.value"
              label="Qué revisar"
              :chips="cola.filtros.value"
              :deselectable="false"
              @update:model-value="(valor) => cola.filtrar(valor || '')"
            />
          </div>
        </div>
        <p
          v-if="arranque && !arranque.puede"
          class="mx-4 mb-2 flex-none rounded-6 bg-surface-gray-1 p-3 text-sm text-ink-gray-7"
          data-tandas-solo-ver
        >
          {{ readOnlyNote(arranque.arranque) }}
        </p>

        <div class="relative flex min-h-0 flex-1 px-4 sm:px-5">
          <div
            v-if="cola.cargando.value"
            class="skel flex-1 rounded-8"
            role="status"
            aria-label="Buscando qué precios revisar"
          />
          <TandaMazo
            v-else-if="actual"
            ref="mazoRef"
            :tandas="cola.visibles.value"
            :final="cola.final.value"
            :moneda="moneda"
            :iva="arranque.iva"
            :ancha="!phone"
            :ocupado="pad.abierto"
            :acepta="() => arranque.puede && cola.vaSola(actual)"
            :dice="{ right: igual ? 'Sigue igual' : 'Aceptar', left: 'Saltar' }"
            @tocar="cerrarPad"
            @aceptar="aceptar"
            @saltar="saltar"
            @precio="(precio) => cola.mover(actual, precio)"
            @escribir="(linea) => abrirPad(linea)"
            @sacar="(linea) => cola.sacar(actual, linea)"
          />
          <TandaFin
            v-else-if="arranque?.listo"
            :hechos="hechosAhora"
            :tiempo="tiempo"
            :mas="sumaAhora"
            :record="arranque.hoy?.record || 0"
            :quedan="quedanFuera"
            :moneda="moneda"
            @seguir="seguir"
            @tabla="verTabla"
          />
          <!-- why it waits: over the card, so nothing under the thumb moves -->
          <p
            v-if="actual?.pide"
            class="pointer-events-none absolute inset-x-6 bottom-3 z-20 rounded-6 bg-surface-amber-1 px-4 py-3 text-center text-base font-semibold text-ink-amber-8 shadow-md"
            role="alert"
            data-tandas-pregunta
          >
            {{ pregunta(actual.pide, cola.reglas.value.salto) }}
          </p>
        </div>

        <!-- One line at the thumb: a refusal, an undo that could not be. -->
        <p
          v-if="aviso"
          class="ui-inverse mx-4 mt-2 flex min-h-12 flex-none items-center gap-2 rounded-5 pl-4 pr-1 text-[0.9375rem]"
          role="alert"
          data-tandas-aviso
        >
          <span class="min-w-0 flex-1 py-1">{{ aviso.dice }}</span>
          <button
            v-if="aviso.otra"
            type="button"
            class="press min-h-11 flex-none rounded-4 px-3 font-semibold"
            @click="otroIntento"
          >
            {{ aviso.otra.dice }}
          </button>
          <button
            type="button"
            class="press grid size-11 flex-none place-items-center rounded-full"
            aria-label="Cerrar aviso"
            @click="cola.aviso.value = null"
          >
            <span class="lucide-x size-5" aria-hidden="true" />
          </button>
        </p>

        <div
          v-if="mazo"
          class="flex flex-none items-center gap-2.5 px-4 pb-2 pt-3 large-text:flex-wrap sm:px-5"
          role="toolbar"
          aria-label="Qué hacer con la tanda"
          data-tandas-dock
        >
          <button
            v-if="actual"
            type="button"
            class="press grid size-15 flex-none place-items-center rounded-full bg-surface-red-1 text-ink-red-7"
            aria-label="Saltar"
            title="Saltar"
            aria-keyshortcuts="ArrowLeft"
            data-tandas-saltar
            @click="saltar(false)"
          >
            <span class="lucide-x size-6" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="press grid size-12 flex-none place-items-center rounded-full bg-surface-gray-2 text-ink-gray-9 disabled:opacity-40"
            aria-label="Deshacer"
            title="Deshacer"
            aria-keyshortcuts="z"
            :disabled="!cola.hechos.value.length"
            data-tandas-deshacer
            @click="deshacer"
          >
            <span class="lucide-undo-2 size-5.5" aria-hidden="true" />
          </button>
          <template v-if="actual">
            <button
              v-if="actual.pide && sobran"
              type="button"
              class="press min-h-15 min-w-0 flex-1 rounded-full bg-[var(--muelle-secondary-container)] px-3 large-text:basis-1/2 font-semibold leading-tight text-[var(--muelle-on-secondary-container)]"
              data-tandas-dejar
              @click="dejar"
            >
              Dejar fuera
            </button>
            <button
              type="button"
              class="press flex min-h-15 min-w-0 flex-[2] items-center large-text:order-first large-text:basis-full justify-center gap-2 rounded-full px-4 text-[1.0625rem] font-semibold leading-tight disabled:opacity-40"
              :class="
                actual.pide
                  ? 'bg-surface-amber-1 text-ink-amber-8 ring-2 ring-inset ring-[var(--ink-amber-8)]'
                  : 'bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
              "
              :disabled="!arranque.puede || !sePuede"
              aria-keyshortcuts="Enter"
              data-tandas-aceptar
              @click="aceptar(false)"
            >
              <span class="lucide-check size-5 flex-none" aria-hidden="true" />
              <span class="min-w-0">{{ boton }}</span>
            </button>
          </template>
          <span v-else class="flex-1" />
        </div>
        <TandaPide
          v-if="mazo"
          ref="pideRef"
          class="flex-none pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-1"
          :ejemplos="arranque.ejemplos"
          :leyendo="cola.leyendo.value"
          @pedir="pedir"
        />
        <TandaTeclado
          ref="padRef"
          :abierto="pad.abierto"
          :titulo="pad.linea ? pad.linea.nombre : actual?.titulo || ''"
          :antes="pad.linea ? pad.linea.precio : numeros.precio"
          :costo="pad.linea ? pad.linea.costo : numeros.costo"
          :iva="arranque?.iva || 0"
          :final="cola.final.value"
          :moneda="moneda"
          :varios="Boolean(pad.linea) && (actual?.lineas.length || 0) > 1"
          :empieza="pad.empieza"
          @listo="ponerPrecio"
          @todos="ponerATodos"
          @cerrar="cerrarPad"
        />
        <p class="sr-only" role="status">{{ dicho }}</p>
      </template>
    </section>

    <TandaHechas
      v-if="hechasMontada"
      v-model:open="hechasAbierta"
      :lista="cola.lista.value"
      :hoy="arranque?.arranque?.today || ''"
      :record="arranque?.hoy?.record || 0"
      @cambio="cola.cargar(undefined, { quieto: true })"
    />
    <TandaFicha
      v-if="fichaMontada"
      v-model:open="fichaAbierta"
      :ficha="ficha"
      :consulta="pedido?.consulta || {}"
      :moneda="moneda"
      @cambio="otraVez"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { EmptyState, FilterChips } from '@/components/ui'
import { reducedMotion } from '@/components/ui/swipe.js'
import TandaEntendido from '@/components/precios/tandas/TandaEntendido.vue'
import TandaFin from '@/components/precios/tandas/TandaFin.vue'
import TandaMazo from '@/components/precios/tandas/TandaMazo.vue'
import TandaPide from '@/components/precios/tandas/TandaPide.vue'
import TandaTeclado from '@/components/precios/tandas/TandaTeclado.vue'
import { isMobile as phone, isWide } from '@/composables/breakpoint'
import { useTandas } from '@/composables/useTandas'
import { readOnlyNote, sourceName, startFrom } from '@/composables/usePrecios'
import { safeReturn } from '@/composables/useProductos'
import { tenantCurrency } from '@/utils/tenantFormat'
import {
  cara,
  cuantos,
  mover,
  pesos,
  pregunta,
  reloj,
  respuesta,
  sigueIgual,
  verbo,
  vivas,
} from '@/utils/tandas'

const TandaCola = defineAsyncComponent(
  () => import('@/components/precios/tandas/TandaCola.vue'),
)
const TandaHechas = defineAsyncComponent(
  () => import('@/components/precios/tandas/TandaHechas.vue'),
)
const TandaFicha = defineAsyncComponent(
  () => import('@/components/precios/tandas/TandaFicha.vue'),
)

const route = useRoute()
const router = useRouter()
const cola = useTandas()
const { arranque, actual, pedido, racha, aviso } = cola
const moneda = computed(() => arranque.value?.moneda || tenantCurrency())
const mazo = computed(() => Boolean(arranque.value?.listo))
const numeros = computed(() =>
  actual.value ? cara(actual.value, arranque.value?.iva) : {},
)
const igual = computed(() => sigueIgual(actual.value))

const estado = computed(() => {
  if (cola.problema.value)
    return {
      state: 'error',
      title: 'No pude abrir Precios',
      message: cola.problema.value,
      action: 'Volver a intentar',
      run: () => cola.cargar(),
    }
  const inicio = arranque.value?.arranque
  if (!inicio || arranque.value.listo) return null
  if (!inicio.enabled)
    return {
      state: 'denied',
      title: 'No puedes ver precios',
      message: inicio.reason,
      action: 'Volver a Productos',
      run: () => router.push({ name: 'Productos' }),
    }
  return {
    state: 'empty',
    title: 'No hay listas de precios de venta',
    message:
      inicio.price_setup?.reason ||
      'Pide al encargado que configure la lista de precios de tu tienda.',
    action: 'Volver a Productos',
    run: () => router.push({ name: 'Productos' }),
  }
})
const vuelve = computed(() => safeReturn(route.query.return_to))
const volverA = computed(
  () => String(route.query.return_label || '').trim() || 'Productos',
)
function atras() {
  const a = vuelve.value
  if (a?.startsWith('/crm/')) router.push(a.slice('/crm'.length))
  else if (a) window.location.assign(a)
  else router.push({ name: 'Productos' })
}
/** The same prices as a table: the same document, products or list. */
function verTabla() {
  router.push({ name: 'PreciosTabla', query: route.query })
}
const origen = computed(() => {
  const de = arranque.value?.origen
  if (!de) return ''
  if (!de.doctype) return cuantos(de.products)
  return `${sourceName(de.doctype)}${de.party ? ` de ${de.party}` : ''}`
})
function argumentos() {
  const de = startFrom(route.query)
  return {
    price_list: String(route.query.lista || ''),
    ...(de.kind === 'source' ? { doctype: de.doctype, name: de.name } : {}),
    ...(de.kind === 'codes' ? { items: JSON.stringify(de.codes) } : {}),
  }
}
async function entrar() {
  await cola.cargar(argumentos())
  const dicho = String(route.query.pide || '').trim()
  if (dicho && arranque.value?.listo) pedir(dicho)
}

const mazoRef = ref(null)
const sePuede = computed(() => {
  const suyas = vivas(actual.value)
  return (
    actual.value?.lista &&
    suyas.length > 0 &&
    (suyas.every((linea) => linea.precio) || !numeros.value.precio)
  )
})
const sobran = computed(
  () => (actual.value?.pide?.lineas.length || 0) < vivas(actual.value).length,
)
const boton = computed(() => {
  const tanda = actual.value
  if (!tanda) return ''
  if (tanda.lista && !numeros.value.precio) return 'Ponerles precio'
  return tanda.pide ? respuesta(tanda) : verbo(tanda)
})
/** `volo`: the finger already took the card out. */
function aceptar(volo = false) {
  const tanda = actual.value
  if (!tanda || !arranque.value?.puede) return
  cerrarPad()
  if (tanda.lista && !numeros.value.precio) return abrirPad(null)
  if (!cola.puede(tanda)) return
  if (!volo) mazoRef.value?.sacar('right')
  const n = vivas(tanda).length
  const suma = cola.aceptar(tanda)
  if (suma === null) return
  navigator.vibrate?.(8)
  if (suma) volar(suma)
  contar()
  dicho.value = `${cuantos(n)}. Van ${cuantos(cola.precios.value, 'precio')}.`
}
function saltar(volo = false) {
  if (!actual.value) return
  cerrarPad()
  if (!volo) mazoRef.value?.sacar('left')
  cola.saltar()
}
function dejar() {
  if (cola.dejarFuera(actual.value)) aceptar()
}
async function deshacer() {
  cerrarPad()
  const hecho = cola.deshacer()
  if (!hecho) return
  contar()
  dicho.value = `Regresó ${hecho.tanda.titulo}`
  await nextTick()
  mazoRef.value?.traer(hecho.tanda, hecho.que === 'aceptar' ? 'right' : 'left')
}
async function otroIntento() {
  const { otra } = aviso.value
  aviso.value = null
  await otra.hace()
  cola.cargar(undefined, { quieto: true })
}

const pad = reactive({ abierto: false, linea: null, empieza: '' })
const padRef = ref(null)
let foco = null
function abrirPad(linea, empieza = '') {
  if (!arranque.value?.puede) return
  foco = document.activeElement
  Object.assign(pad, { abierto: true, linea, empieza })
}
function cerrarPad() {
  if (!pad.abierto) return
  pad.abierto = false
  foco?.focus?.({ preventScroll: true })
  foco = null
}
function ponerPrecio(precio) {
  const tanda = actual.value
  if (pad.linea) cola.poner1(tanda, pad.linea, precio)
  else if (numeros.value.precio) cola.mover(tanda, precio)
  else cola.todosA(tanda, precio)
  cerrarPad()
}
function ponerATodos(precio) {
  cola.todosA(actual.value, precio)
  cerrarPad()
}

const pideRef = ref(null)
function pedir(texto) {
  cerrarPad()
  return cola.pedir({ texto })
}
function otraVez(cambio) {
  return cola.pedir({ consulta: { ...pedido.value.consulta, ...cambio } })
}
const ficha = ref(null)
const fichaAbierta = ref(false)
const fichaMontada = ref(false)
function cambiarFicha(cual) {
  if (!cual.tipo) return
  ficha.value = cual
  fichaMontada.value = fichaAbierta.value = true
}
function quitarFicha(cual) {
  otraVez(
    cual.clave === 'regla'
      ? { regla: 'sugerir', valor: null }
      : { [cual.clave]: typeof cual.valor === 'string' ? '' : null },
  )
}

const contador = ref(null)
const dicho = ref('')
const conDinero = computed(
  () => arranque.value?.ve_costos && Math.round(cola.mas.value) !== 0,
)
const valorContador = computed(() =>
  conDinero.value ? cola.mas.value : cola.precios.value,
)
const debajo = computed(() => {
  const n = cola.precios.value
  if (conDinero.value) return 'más al mes'
  return n === 1 ? 'precio hoy' : 'precios hoy'
})
const resumen = computed(() =>
  conDinero.value
    ? `${pesos(cola.mas.value, moneda.value)} más al mes, ${cuantos(cola.precios.value, 'precio')} hoy`
    : `${cuantos(cola.precios.value, 'precio')} hoy`,
)
let enPantalla = 0
let cuadro = 0
const escribir = (valor) => {
  enPantalla = valor
  if (contador.value)
    contador.value.textContent = conDinero.value
      ? pesos(Math.round(valor), moneda.value)
      : String(Math.round(valor))
}
/** The counter runs to its number; only its text changes per frame. */
function contar() {
  cancelAnimationFrame(cuadro)
  const hasta = valorContador.value
  const desde = enPantalla
  if (reducedMotion() || desde === hasta) return escribir(hasta)
  const empezo = performance.now()
  const paso = (ahora) => {
    const k = Math.min(1, (ahora - empezo) / 450)
    escribir(desde + (hasta - desde) * (1 - (1 - k) ** 3))
    if (k < 1) cuadro = requestAnimationFrame(paso)
  }
  cuadro = requestAnimationFrame(paso)
}
watch([valorContador, contador, conDinero], () => contar(), { flush: 'post' })
/** What a batch adds flies from the card to the counter. */
function volar(suma) {
  if (reducedMotion() || !contador.value?.animate) return
  const caja = contador.value.getBoundingClientRect()
  const nota = document.createElement('div')
  nota.className =
    'num pointer-events-none fixed z-50 text-4xl font-bold text-ink-green-7'
  nota.textContent = `${suma > 0 ? '+' : ''}${pesos(Math.round(suma), moneda.value)}`
  nota.setAttribute('aria-hidden', 'true')
  const x = window.innerWidth / 2
  const y = window.innerHeight * 0.45
  Object.assign(nota.style, { left: `${x}px`, top: `${y}px` })
  document.body.append(nota)
  const dx = caja.left + caja.width / 2 - x
  const dy = caja.top + caja.height / 2 - y
  nota
    .animate(
      [
        { transform: 'translate(-50%, 0) scale(0.7)', opacity: 0 },
        {
          transform: 'translate(-50%, -10px) scale(1)',
          opacity: 1,
          offset: 0.25,
        },
        {
          transform: `translate(calc(-50% + ${dx}px), ${dy}px) scale(0.5)`,
          opacity: 0,
        },
      ],
      { duration: 700, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
    )
    .finished.catch(() => {})
    .then(() => nota.remove())
}

const aceptadas = computed(() =>
  cola.hechos.value.filter((accion) => accion.que === 'aceptar'),
)
const hechosAhora = computed(() =>
  aceptadas.value.reduce((suma, accion) => suma + accion.n, 0),
)
const sumaAhora = computed(() =>
  aceptadas.value.reduce((suma, accion) => suma + accion.suma, 0),
)
const tiempo = computed(() =>
  aceptadas.value.length > 1
    ? reloj(cola.termino.value - cola.empezo.value)
    : '',
)
const quedanFuera = computed(() => cola.quedan.value || cola.esperan.value)
function seguir() {
  if (pedido.value) cola.salirDelPedido()
  else cola.filtrar('')
}
// a request that ends gives the queue back by itself
watch(
  () =>
    Boolean(
      pedido.value?.entendido && !cola.cola.value.length && pedido.value.n,
    ),
  (acabo) => acabo && cola.salirDelPedido(),
)

const hechasAbierta = ref(false)
const hechasMontada = ref(false)
function abrirHechas() {
  hechasMontada.value = hechasAbierta.value = true
}

// 1 to 4 pick a likely price at once; a second digit soon after says it was
// the start of a price («149»), and the pad opens with what was typed.
let digito = { que: '', cuando: 0 }
function alTeclear(event) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey)
    return
  if (hechasAbierta.value || fichaAbierta.value || !mazo.value) return
  if (event.target?.closest?.('input, textarea, select, [contenteditable]'))
    return
  if (pad.abierto) {
    if (event.key === 'Enter' && event.target?.closest?.('[data-tecla]')) return
    if (padRef.value?.tecla(event)) event.preventDefault()
    return
  }
  const { key } = event
  const boton_ = event.target?.closest?.('button, a')
  if (key === '/') {
    event.preventDefault()
    return pideRef.value?.enfocar()
  }
  if (key === 'z' || key === 'Z') return deshacer()
  if (!actual.value) return
  // Enter on a focused control is that control's
  if (key === 'Enter' && !boton_) return aceptar()
  if (key === 'ArrowRight') return aceptar()
  if (key === 'ArrowLeft') return saltar()
  if ((key === 'ArrowUp' || key === 'ArrowDown') && numeros.value.precio) {
    event.preventDefault()
    return cola.mover(
      actual.value,
      mover(numeros.value.precio, key === 'ArrowUp' ? 1 : -1, cola.final.value),
    )
  }
  if (!/^\d$/.test(key)) return
  const seguido = event.timeStamp - digito.cuando < 900 ? digito.que : ''
  digito = { que: seguido + key, cuando: event.timeStamp }
  const opcion = actual.value.opciones?.[Number(key) - 1]
  if (!seguido && opcion) return cola.mover(actual.value, opcion)
  digito = { que: '', cuando: 0 }
  abrirPad(null, seguido + key)
}
function alSalir(event) {
  if (cola.guardando.value) event.preventDefault()
}
onMounted(() => {
  window.addEventListener('keydown', alTeclear)
  window.addEventListener('beforeunload', alSalir)
  entrar()
})
onBeforeUnmount(() => {
  cancelAnimationFrame(cuadro)
  window.removeEventListener('keydown', alTeclear)
  window.removeEventListener('beforeunload', alSalir)
})
watch(
  () => [route.query.desde, route.query.codigos, route.query.lista],
  () => route.name === 'Precios' && entrar(),
)
</script>
