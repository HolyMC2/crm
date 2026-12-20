<template>
  <!-- A record's workflow buttons (Shell D12, Frappe Workflow): the state in
       words, «Aprobar» filled and the rest tonal, one confirm sheet, the new
       state in Spanish. Nothing shows when the record has no workflow. A step
       answers at the tap: the sheet closes on the next state, whose actions
       come with the server's bar (their row keeps its place when some follow);
       a step that confirms or cancels the document keeps its state until the
       server says. A refusal puts the state back with its reason. -->
  <section
    v-if="data && (data.acciones.length || data.motivo || data.estado)"
    class="space-y-2"
    aria-label="Aprobación"
    :aria-busy="paso ? 'true' : null"
    data-transiciones
  >
    <p v-if="data.estado" class="text-sm text-ink-gray-7">
      Estado: <span class="font-medium text-ink-gray-9">{{ data.estado }}</span>
    </p>
    <div
      v-if="acciones.length || guarda"
      class="flex min-h-12 flex-wrap gap-2"
      data-transiciones-acciones
    >
      <button
        v-for="accion in acciones"
        :key="accion.accion"
        type="button"
        :class="accion.tono === 'filled' ? BTN.filled : BTN.tonal"
        :data-transicion="accion.accion"
        @click="pedir(accion)"
      >
        {{ accion.label }}
      </button>
    </div>
    <p v-else-if="data.motivo" class="text-sm text-ink-gray-6">
      {{ data.motivo }}
    </p>
    <ConfirmSheet
      :open="Boolean(elegida)"
      :copy="copia"
      :error="error"
      @update:open="(value) => !value && cerrar()"
      @confirm="aplicar"
    />
  </section>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import ConfirmSheet from '@/components/documentos/ConfirmSheet.vue'
import { useTapWrites } from '@/composables/useTapWrites'
import { documentRoute } from '@/documentos/registry'
import { BTN } from '@/documentos/tools'
import { saidNo } from '@/utils/errorText'
import {
  autoApi,
  copiaTransicion,
  errorText,
  ordenAcciones,
} from './automatizaciones'

// A lost answer goes again with the same request (its id and the state it was
// shown in) after these waits; the server answers a repeat with its first answer.
const RESEND_MS = [1500, 4000]

const props = defineProps({
  doctype: { type: String, required: true },
  name: { type: String, required: true },
  /** The record's title for the confirm sentence («Cliente prueba»). */
  title: { type: String, default: '' },
})
// paso: the state shown at the tap ({ value, label }); done: the server's
// answer ({ accion, estado, registro }); refused: put the state back
// ({ moved }: the record changed under the step, read it again).
const emit = defineEmits(['paso', 'done', 'refused'])

const data = ref(null)
const error = ref('')
const elegida = ref(null)
// The step on its way: { doctype, name, titulo, opcion, desde, intento,
// request_id, antes } (shallow: the write compares it with the step it holds).
const paso = shallowRef(null)
// A step whose answer was lost keeps its request id for the next try of the
// same action from the same state on the same record: { intento, request_id }.
let otraVez = null
const writes = useTapWrites()
const router = useRouter()
// The page left while a step was on its way: its answer still reaches the
// worker, as a toast that names the record.
let gone = false
onBeforeUnmount(() => {
  gone = true
})

const acciones = computed(() => ordenAcciones(data.value?.acciones || []))
// The action row keeps its place while a step is on its way when more may
// follow it, or when the step waits for the server to show its state.
const guarda = computed(() => {
  const opcion = paso.value?.opcion
  return Boolean(opcion && (opcion.confirma || opcion.sigue !== false))
})
const copia = computed(() => copiaTransicion(elegida.value, props.title))

async function leer(doctype, name) {
  try {
    return await autoApi('transiciones', { doctype, name })
  } catch {
    return null
  }
}

let seq = 0
async function load() {
  const mine = ++seq
  // No workflow bar is better than a broken record: the record shows its own errors.
  const result = await leer(props.doctype, props.name)
  if (mine === seq) data.value = result
}

function pedir(accion) {
  error.value = ''
  elegida.value = accion
}

function cerrar() {
  elegida.value = null
  error.value = ''
}

// The record the step was tapped on is still the one on screen.
const aqui = (step) =>
  !gone && step.doctype === props.doctype && step.name === props.name
// Away from it (the page left, another record open) a sentence names it,
// and a failure offers the way back to it.
const suyo = (step, sentence) => `«${step.titulo}»: ${sentence}`
function fallaFuera(step, sentence) {
  const to = documentRoute(step.doctype, step.name)
  toast.error(
    suyo(step, sentence),
    to && router
      ? { action: { label: 'Abrir', onClick: () => router.push(to) } }
      : undefined,
  )
}
const yaPaso = (estado) => `Este documento ya pasó a «${estado}».`

function aplicar() {
  const opcion = elegida.value
  const antes = data.value
  if (!opcion || !antes || paso.value) return
  const desde = antes.clave ?? null
  const intento = JSON.stringify([
    props.doctype,
    props.name,
    opcion.accion,
    desde,
  ])
  const again = otraVez?.intento === intento ? otraVez.request_id : null
  otraVez = null
  const step = {
    doctype: props.doctype,
    name: props.name,
    titulo: props.title || props.name,
    opcion,
    desde,
    intento,
    request_id: again || writes.requestId(),
    antes,
  }
  cerrar()
  paso.value = step
  // a read still on its way paints nothing over the step
  seq++
  // the old state's actions no longer apply; the next state's come with its
  // answer. A step that confirms or cancels the document posts it (and may
  // stamp or send): its state shows when the server says so.
  const muestra = !opcion.confirma
  data.value = {
    ...antes,
    estado: (muestra && opcion.siguiente) || antes.estado,
    clave: muestra ? opcion.a ?? antes.clave : antes.clave,
    acciones: [],
    motivo: muestra && opcion.sigue === false ? opcion.motivo || null : null,
  }
  emit(
    'paso',
    muestra && opcion.a
      ? { value: opcion.a, label: opcion.siguiente || opcion.a }
      : null,
  )
  writes.run(() => enviar(step), { settle: false })
}

async function enviar(step) {
  let lost = false
  for (let attempt = 0; ; attempt++) {
    try {
      const answer = await autoApi('aplicar_transicion', {
        doctype: step.doctype,
        name: step.name,
        accion: step.opcion.accion,
        desde: step.desde,
        request_id: step.request_id,
      })
      return listo(step, answer)
    } catch (failure) {
      if (!saidNo(failure)) {
        lost = true
        if (attempt < RESEND_MS.length) {
          await new Promise((resolve) =>
            setTimeout(resolve, RESEND_MS[attempt]),
          )
          continue
        }
      }
      return lost ? perdido(step, failure) : rechazado(step, failure)
    }
  }
}

function terminar(step) {
  if (paso.value === step) paso.value = null
  seq++
}

function listo(step, answer) {
  if (!aqui(step))
    return toast.success(
      answer?.estado
        ? `«${step.titulo}» quedó en «${answer.estado}».`
        : suyo(step, 'Listo.'),
    )
  toast.success(answer?.mensaje || 'Listo.')
  terminar(step)
  if (answer?.barra) data.value = answer.barra
  else load()
  emit('done', {
    accion: step.opcion.accion,
    estado: answer?.estado || null,
    registro: answer?.registro || null,
  })
}

async function rechazado(step, failure) {
  const sentence = errorText(failure)
  if (!aqui(step)) return fallaFuera(step, sentence)
  // the state moved under the step: what it is now, never the old copy
  if (failure?.exc_type === 'TimestampMismatchError') {
    toast.error(sentence)
    emit('refused', { moved: true })
    const now = await leer(step.doctype, step.name)
    if (!aqui(step)) return
    terminar(step)
    data.value = now
    return
  }
  terminar(step)
  data.value = step.antes
  emit('refused', { moved: false })
  elegida.value = step.opcion
  error.value = sentence
}

// No answer came: the bar read again says whether the step landed before
// anything is shown as refused, on the record or away from it.
async function perdido(step, failure) {
  const now = await leer(step.doctype, step.name)
  const { opcion, desde } = step
  const landed =
    now && opcion.a && now.clave === opcion.a && now.clave !== desde
  const moved = now && now.clave !== desde
  if (!landed && !moved)
    otraVez = { intento: step.intento, request_id: step.request_id }
  if (!aqui(step)) {
    if (landed)
      return toast.success(`«${step.titulo}» quedó en «${now.estado}».`)
    return fallaFuera(step, moved ? yaPaso(now.estado) : errorText(failure))
  }
  terminar(step)
  if (landed) {
    data.value = now
    toast.success(`Listo: quedó en «${now.estado}».`)
    return emit('done', {
      accion: opcion.accion,
      estado: now.estado,
      registro: null,
    })
  }
  data.value = now || step.antes
  if (moved) {
    toast.error(yaPaso(now.estado))
    return emit('refused', { moved: true })
  }
  emit('refused', { moved: false })
  if (now && !now.acciones.some((a) => a.accion === opcion.accion))
    return toast.error(errorText(failure))
  elegida.value = opcion
  error.value = errorText(failure)
}

watch(
  () => [props.doctype, props.name],
  () => {
    paso.value = null
    cerrar()
    load()
  },
  { immediate: true },
)
defineExpose({ reload: load })
</script>
