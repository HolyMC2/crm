<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import { BottomSheet, Field } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { autoApi, errorText } from './automatizaciones'

// The Aprobaciones designer (Frappe Workflow), from pickers only: the states
// a document goes through, who edits it in each, and the steps between them
// with the puesto that takes each one and an optional field = value
// condition. «Probar» says, per puesto, who moves what, and how many
// existing documents would take a state when it is saved.
const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({ doctype: { type: String, default: '' } })
const emit = defineEmits(['saved'])

const DOCUMENTO = [
  { value: 'borrador', label: 'Borrador' },
  { value: 'confirmado', label: 'Confirmado' },
  { value: 'cancelado', label: 'Cancelado' },
]
const state = reactive({
  doctype: '',
  nombre: '',
  estados: [],
  transiciones: [],
})
const tipos = ref([])
const opciones = ref(null)
const preview = ref(null)
const busy = ref(false)
const error = ref('')

const roles = computed(() =>
  (opciones.value?.roles || []).map((r) => ({ value: r.role, label: r.label })),
)
const estadosOpciones = computed(() =>
  state.estados
    .filter((s) => s.nombre.trim())
    .map((s) => ({ value: s.nombre.trim(), label: s.nombre.trim() })),
)
const documentos = computed(() =>
  opciones.value?.confirmable ? DOCUMENTO : DOCUMENTO.slice(0, 1),
)
const listo = computed(
  () =>
    state.doctype &&
    state.estados.filter((s) => s.nombre.trim() && s.edita).length >= 2 &&
    state.transiciones.length &&
    state.transiciones.every((t) => t.de && t.a && t.accion.trim() && t.rol),
)

async function elegirTipo(doctype) {
  state.doctype = doctype
  opciones.value = null
  preview.value = null
  error.value = ''
  if (!doctype) return
  try {
    opciones.value = await autoApi('opciones_aprobacion', { doctype })
    const current = opciones.value.datos
    state.nombre = current?.nombre || ''
    state.estados = current?.estados?.map((s) => ({ ...s })) || [
      { nombre: '', documento: 'borrador', edita: '' },
      { nombre: '', documento: 'borrador', edita: '' },
    ]
    state.transiciones = current?.transiciones?.map((t) => ({
      ...t,
      condicion: t.condicion || null,
    })) || [{ de: '', accion: '', a: '', rol: '', condicion: null, propio: 1 }]
    if (opciones.value.flujo && !current)
      error.value =
        'El flujo de este documento se hizo con código en el escritorio; aquí no se cambia.'
  } catch (failure) {
    error.value = errorText(failure)
  }
}

function datos() {
  return {
    doctype: state.doctype,
    nombre: state.nombre.trim() || undefined,
    estados: state.estados
      .filter((s) => s.nombre.trim())
      .map((s) => ({ ...s, nombre: s.nombre.trim() })),
    transiciones: state.transiciones.map((t) => ({
      ...t,
      accion: t.accion.trim(),
      condicion: t.condicion?.campo ? t.condicion : null,
    })),
  }
}

async function probar() {
  busy.value = true
  error.value = ''
  try {
    preview.value = await autoApi('probar_aprobacion', { datos: datos() })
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
    const out = await autoApi('guardar_aprobacion', { datos: datos() })
    toast.success('Flujo de aprobación guardado.')
    emit('saved', out)
    open.value = false
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}

watch(
  open,
  async (value) => {
    if (!value) return
    try {
      tipos.value = ((await autoApi('tipos')) || []).map((t) => ({
        value: t.doctype,
        label: t.label,
      }))
    } catch (failure) {
      error.value = errorText(failure)
    }
    if (props.doctype) elegirTipo(props.doctype)
  },
  { immediate: true },
)
watch(
  () => JSON.stringify(state),
  () => (preview.value = null),
)
</script>
<template>
  <BottomSheet
    v-model:open="open"
    :title="doctype ? 'Flujo de aprobación' : 'Nuevo flujo de aprobación'"
    :dismissible="!busy"
  >
    <div class="space-y-3" data-aprobacion-sheet>
      <Field
        :model-value="state.doctype"
        type="select"
        label="Documento"
        placeholder="Elige"
        :options="tipos"
        :disabled="Boolean(doctype)"
        @update:model-value="elegirTipo"
      />
      <template v-if="opciones">
        <Field v-model="state.nombre" label="Nombre del flujo" />
        <p class="pt-1 text-base-medium text-ink-gray-9">Estados</p>
        <div
          v-for="(s, i) in state.estados"
          :key="`e${i}`"
          class="grid grid-cols-[1fr_auto] gap-2 rounded-7 bg-surface-gray-1 p-2 sm:grid-cols-[2fr_1fr_1fr_auto]"
          :data-estado="i"
        >
          <Field v-model="s.nombre" label="Estado" class="col-span-1" />
          <Field
            v-model="s.documento"
            type="select"
            label="Documento"
            :options="documentos"
          />
          <Field
            v-model="s.edita"
            type="select"
            label="Lo cambia"
            placeholder="Elige"
            :options="roles"
          />
          <button
            type="button"
            class="press self-center rounded-full p-2"
            :aria-label="`Quitar ${s.nombre || 'estado'}`"
            :title="`Quitar ${s.nombre || 'estado'}`"
            :disabled="state.estados.length <= 2"
            @click="state.estados.splice(i, 1)"
          >
            <span class="lucide-x size-5" aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          :class="BTN.text"
          @click="
            state.estados.push({ nombre: '', documento: 'borrador', edita: '' })
          "
        >
          <span class="lucide-plus size-5" aria-hidden="true" />
          Estado
        </button>
        <p class="pt-1 text-base-medium text-ink-gray-9">Pasos</p>
        <div
          v-for="(t, i) in state.transiciones"
          :key="`t${i}`"
          class="grid grid-cols-2 gap-2 rounded-7 bg-surface-gray-1 p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]"
          :data-paso="i"
        >
          <Field
            v-model="t.de"
            type="select"
            label="De"
            placeholder="Elige"
            :options="estadosOpciones"
          />
          <Field v-model="t.accion" label="Acción" />
          <Field
            v-model="t.a"
            type="select"
            label="A"
            placeholder="Elige"
            :options="estadosOpciones"
          />
          <Field
            v-model="t.rol"
            type="select"
            label="Lo hace"
            placeholder="Elige"
            :options="roles"
          />
          <button
            type="button"
            class="press self-center rounded-full p-2"
            :aria-label="`Quitar el paso ${t.accion || i + 1}`"
            :title="`Quitar el paso ${t.accion || i + 1}`"
            :disabled="state.transiciones.length <= 1"
            @click="state.transiciones.splice(i, 1)"
          >
            <span class="lucide-x size-5" aria-hidden="true" />
          </button>
          <Field
            :model-value="t.condicion?.campo || ''"
            type="select"
            label="Solo si"
            :options="
              [{ value: '', label: 'Siempre' }].concat(
                opciones.condiciones.map((c) => ({
                  value: c.fieldname,
                  label: c.label,
                })),
              )
            "
            @update:model-value="
              (v) => (t.condicion = v ? { campo: v, valor: '' } : null)
            "
          />
          <Field v-if="t.condicion" v-model="t.condicion.valor" label="es" />
        </div>
        <button
          type="button"
          :class="BTN.text"
          @click="
            state.transiciones.push({
              de: '',
              accion: '',
              a: '',
              rol: '',
              condicion: null,
              propio: 1,
            })
          "
        >
          <span class="lucide-plus size-5" aria-hidden="true" />
          Paso
        </button>
        <div
          v-if="preview"
          class="space-y-1 rounded-6 bg-surface-gray-1 p-3 text-base"
          data-aprobacion-preview
        >
          <p v-for="r in preview.por_rol" :key="r.rol" class="text-ink-gray-8">
            <span class="font-medium">{{ r.rol }}</span
            >: {{ r.pasos.join(', ') }}
          </p>
          <p
            v-for="d in preview.documentos"
            :key="d.estado"
            class="text-ink-gray-7"
          >
            {{ d.texto }}
          </p>
          <p v-if="!preview.documentos.length" class="text-ink-gray-7">
            Ningún documento existente cambia de estado.
          </p>
        </div>
      </template>
      <p v-if="error" class="text-sm text-ink-red-6">{{ error }}</p>
    </div>
    <template #actions>
      <button
        type="button"
        :class="BTN.tonal"
        :disabled="!listo || busy"
        @click="probar"
      >
        Probar
      </button>
      <button
        type="button"
        :class="BTN.filled"
        :disabled="!listo || busy"
        data-guardar-aprobacion
        @click="guardar"
      >
        Guardar flujo
      </button>
    </template>
  </BottomSheet>
</template>
