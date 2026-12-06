<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import { BottomSheet, Field } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { autoApi, chipClass, errorText } from './automatizaciones'

// «Nuevo webhook» / its edit (Frappe Webhook): a record type, when it sends,
// a fixed https address, the fields it sends picked from the list and an
// optional field = value condition. The address is checked on the server
// (public, not Muelle's or another shop's) and approved as a destination with
// the save; the secret and the headers are typed only here, never in a chat.
const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({ webhook: { type: String, default: '' } })
const emit = defineEmits(['saved'])

const state = reactive({
  doctype: '',
  evento: '',
  url: '',
  campos: [],
  condicion: null,
})
const tipos = ref([])
const opciones = ref(null)
const preview = ref(null)
const busy = ref(false)
const error = ref('')
const secreto = ref('')
const encabezados = ref([])
const conClave = ref(false)

const listo = computed(
  () =>
    state.doctype &&
    state.evento &&
    /^https:\/\/[^\s/?#@]+/.test(state.url) &&
    state.campos.length,
)
const tiposOpciones = computed(() =>
  tipos.value.map((t) => ({ value: t.doctype, label: t.label })),
)
const condicionCampo = computed(() =>
  (opciones.value?.condiciones || []).find(
    (c) => c.fieldname === state.condicion?.campo,
  ),
)

async function cargarTipos() {
  try {
    tipos.value = (await autoApi('tipos')) || []
  } catch (failure) {
    error.value = errorText(failure)
  }
}

async function elegirTipo(doctype) {
  state.doctype = doctype
  opciones.value = null
  preview.value = null
  if (!doctype) return
  try {
    opciones.value = await autoApi('opciones_webhook', { doctype })
  } catch (failure) {
    error.value = errorText(failure)
  }
}

function toggleCampo(fieldname) {
  state.campos = state.campos.includes(fieldname)
    ? state.campos.filter((f) => f !== fieldname)
    : [...state.campos, fieldname]
  preview.value = null
}

function datos() {
  return {
    doctype: state.doctype,
    evento: state.evento,
    url: state.url.trim(),
    campos: state.campos,
    condicion: state.condicion?.campo ? state.condicion : null,
  }
}

async function probar() {
  busy.value = true
  error.value = ''
  try {
    preview.value = await autoApi('probar_webhook', { datos: datos() })
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}

async function guardar() {
  busy.value = true
  error.value = ''
  try {
    const row = await autoApi('guardar_webhook', {
      datos: datos(),
      name: props.webhook || undefined,
    })
    if (secreto.value || encabezados.value.length) {
      await autoApi('secreto_webhook', {
        name: row.name,
        secreto: secreto.value || undefined,
        encabezados: encabezados.value.filter((h) => h.clave),
      })
    }
    toast.success('Webhook guardado.')
    emit('saved', row)
    open.value = false
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}

async function cargar() {
  await cargarTipos()
  if (!props.webhook) return
  try {
    const data = await autoApi('webhook', { name: props.webhook })
    conClave.value = Boolean(data.fila?.con_clave)
    if (!data.datos) {
      error.value =
        'Este webhook se hizo con código en el escritorio; aquí solo se enciende o se apaga.'
      return
    }
    await elegirTipo(data.datos.doctype)
    Object.assign(state, {
      evento: data.datos.evento,
      url: data.datos.url,
      campos: data.datos.campos || [],
      condicion: data.datos.condicion,
    })
  } catch (failure) {
    error.value = errorText(failure)
  }
}

watch(
  open,
  (value) => {
    if (value) cargar()
  },
  { immediate: true },
)
</script>
<template>
  <BottomSheet
    v-model:open="open"
    :title="webhook ? 'Webhook' : 'Nuevo webhook'"
    :dismissible="!busy"
  >
    <div class="space-y-3" data-webhook-sheet>
      <Field
        :model-value="state.doctype"
        type="select"
        label="Documento"
        placeholder="Elige"
        :options="tiposOpciones"
        @update:model-value="elegirTipo"
      />
      <div
        v-if="opciones"
        class="flex flex-wrap gap-2"
        role="radiogroup"
        aria-label="Cuándo"
      >
        <button
          v-for="e in opciones.eventos"
          :key="e.value"
          type="button"
          role="radio"
          :aria-checked="state.evento === e.value ? 'true' : 'false'"
          :class="chipClass(state.evento === e.value)"
          class="press"
          @click="state.evento = e.value"
        >
          {{ e.label }}
        </button>
      </div>
      <Field
        v-model="state.url"
        label="Dirección (https://…)"
        type="url"
        inputmode="url"
        autocomplete="off"
      />
      <div
        v-if="opciones"
        class="flex flex-wrap gap-2"
        aria-label="Lo que manda"
      >
        <button
          v-for="c in opciones.campos"
          :key="c.fieldname"
          type="button"
          :aria-pressed="state.campos.includes(c.fieldname) ? 'true' : 'false'"
          :class="chipClass(state.campos.includes(c.fieldname))"
          class="press"
          @click="toggleCampo(c.fieldname)"
        >
          {{ c.label }}
        </button>
      </div>
      <div v-if="opciones" class="grid grid-cols-2 gap-2">
        <Field
          :model-value="state.condicion?.campo || ''"
          type="select"
          label="Solo si"
          placeholder="Siempre"
          :options="
            [{ value: '', label: 'Siempre' }].concat(
              opciones.condiciones.map((c) => ({
                value: c.fieldname,
                label: c.label,
              })),
            )
          "
          @update:model-value="
            (v) => (state.condicion = v ? { campo: v, valor: '' } : null)
          "
        />
        <Field
          v-if="state.condicion"
          v-model="state.condicion.valor"
          :type="condicionCampo?.options?.length ? 'select' : 'text'"
          :options="condicionCampo?.options || []"
          label="es"
        />
      </div>
      <div
        v-if="preview"
        class="rounded-6 bg-surface-gray-1 p-3 text-base"
        data-webhook-preview
      >
        <p class="text-ink-gray-7">
          {{
            preview.registro
              ? `Con ${preview.registro} mandaría:`
              : 'Todavía no hay documentos con qué armarlo.'
          }}
        </p>
        <pre
          v-if="preview.datos"
          class="mt-1 whitespace-pre-wrap break-words font-mono text-sm text-ink-gray-8"
          >{{ JSON.stringify(preview.datos, null, 2) }}</pre
        >
      </div>
      <Field
        v-model="secreto"
        type="password"
        autocomplete="new-password"
        :label="conClave ? 'Clave para firmar (guardada)' : 'Clave para firmar'"
      />
      <div
        v-for="(h, i) in encabezados"
        :key="i"
        class="grid grid-cols-[1fr_1fr_auto] gap-2"
      >
        <Field v-model="h.clave" label="Encabezado" />
        <Field v-model="h.valor" type="password" label="Valor" />
        <button
          type="button"
          class="press self-center rounded-full p-2"
          :aria-label="`Quitar ${h.clave || 'encabezado'}`"
          :title="`Quitar ${h.clave || 'encabezado'}`"
          @click="encabezados.splice(i, 1)"
        >
          <span class="lucide-x size-5" aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        :class="BTN.text"
        @click="encabezados.push({ clave: '', valor: '' })"
      >
        <span class="lucide-plus size-5" aria-hidden="true" />
        Encabezado
      </button>
      <p v-if="error" class="text-sm text-ink-red-6">{{ error }}</p>
    </div>
    <template #actions>
      <button
        type="button"
        :class="BTN.tonal"
        :disabled="!listo || busy"
        data-probar-webhook
        @click="probar"
      >
        Probar
      </button>
      <button
        type="button"
        :class="BTN.filled"
        :disabled="!listo || busy"
        data-guardar-webhook
        @click="guardar"
      >
        Guardar webhook
      </button>
    </template>
  </BottomSheet>
</template>
