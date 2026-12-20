<template>
  <!-- A record's workflow buttons (Shell D12, Frappe Workflow): the state in
       words, «Aprobar» filled and the rest tonal, one confirm sheet, the new
       state in Spanish. Nothing shows when the record has no workflow. A step
       answers at the tap: the sheet closes on the next state, whose actions
       come with the server's bar; a refusal puts the state back with its reason. -->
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
    <div v-if="acciones.length" class="flex flex-wrap gap-2">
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
import { computed, ref, shallowRef, watch } from 'vue'
import { toast } from 'frappe-ui'
import ConfirmSheet from '@/components/documentos/ConfirmSheet.vue'
import { useTapWrites } from '@/composables/useTapWrites'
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
// The step on its way: { doctype, name, opcion, desde, request_id, antes }
// (shallow: the write compares it with the step it holds).
const paso = shallowRef(null)
// A step whose answer was lost keeps its request id for the next try.
let otraVez = null
const writes = useTapWrites()

const acciones = computed(() => ordenAcciones(data.value?.acciones || []))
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

const aqui = (step) =>
  step.doctype === props.doctype && step.name === props.name

function aplicar() {
  const opcion = elegida.value
  const antes = data.value
  if (!opcion || !antes || paso.value) return
  const desde = antes.clave ?? null
  const again =
    otraVez?.accion === opcion.accion && otraVez.desde === desde
      ? otraVez.request_id
      : null
  otraVez = null
  const step = {
    doctype: props.doctype,
    name: props.name,
    opcion,
    desde,
    request_id: again || writes.requestId(),
    antes,
  }
  cerrar()
  paso.value = step
  // a read still on its way paints nothing over the step
  seq++
  // the old state's actions no longer apply; the next state's come with its answer
  data.value = {
    ...antes,
    estado: opcion.siguiente || antes.estado,
    clave: opcion.a ?? antes.clave,
    acciones: [],
    motivo: null,
  }
  emit(
    'paso',
    opcion.a ? { value: opcion.a, label: opcion.siguiente || opcion.a } : null,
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
  toast.success(answer?.mensaje || 'Listo.')
  if (!aqui(step)) return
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
  if (!aqui(step)) return toast.error(sentence)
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
// anything is shown as refused.
async function perdido(step, failure) {
  const now = aqui(step) ? await leer(step.doctype, step.name) : null
  if (!aqui(step)) return toast.error(errorText(failure))
  terminar(step)
  const { opcion, desde } = step
  if (now && opcion.a && now.clave === opcion.a && now.clave !== desde) {
    data.value = now
    toast.success(`Listo: quedó en «${now.estado}».`)
    return emit('done', {
      accion: opcion.accion,
      estado: now.estado,
      registro: null,
    })
  }
  data.value = now || step.antes
  if (now && now.clave !== desde) {
    toast.error(`Este documento ya pasó a «${now.estado}».`)
    return emit('refused', { moved: true })
  }
  emit('refused', { moved: false })
  otraVez = { accion: opcion.accion, desde, request_id: step.request_id }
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
