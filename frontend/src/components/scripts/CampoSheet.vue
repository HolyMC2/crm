<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import { BottomSheet, Field } from '@/components/ui'
import AjustesLink from '@/components/ajustes/AjustesLink.vue'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import { BTN } from '@/documentos/tools'
import { errorText, scriptsApi } from './scripts'

// A custom field of the business's own, added or changed through the change
// pipeline (crm.api.scripts crear_campo / editar_campo / borrar_campo), and
// one property of any field (cambiar_propiedad: a Property Setter). Every
// save is a change in Ajustes › Cambios del sistema with its «Deshacer».
const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  // 'crear', 'editar' (a custom field: `campo` is its detail) or 'propiedad'
  modo: { type: String, default: 'crear' },
  campo: { type: Object, default: null },
})
const emit = defineEmits(['saved'])

const TIPOS = [
  { value: 'Data', label: 'Texto' },
  { value: 'Small Text', label: 'Texto largo' },
  { value: 'Int', label: 'Número entero' },
  { value: 'Float', label: 'Número' },
  { value: 'Currency', label: 'Importe' },
  { value: 'Percent', label: 'Porcentaje' },
  { value: 'Date', label: 'Fecha' },
  { value: 'Datetime', label: 'Fecha y hora' },
  { value: 'Check', label: 'Casilla' },
  { value: 'Select', label: 'Opciones' },
  { value: 'Link', label: 'Enlace a otro registro' },
  { value: 'Phone', label: 'Teléfono' },
  { value: 'Attach', label: 'Archivo' },
  { value: 'Attach Image', label: 'Imagen' },
  { value: 'Section Break', label: 'Sección' },
]

const form = reactive({
  doctype: '',
  etiqueta: '',
  tipo: 'Data',
  opciones: '',
  despues_de: '',
  obligatorio: false,
  en_lista: false,
  descripcion: '',
  oculto: false,
  campo: '',
  propiedad: '',
  valor: '',
})
const opciones = ref(null)
const busy = ref(false)
const error = ref('')
const borrando = ref(false)

const campos = computed(() =>
  (opciones.value?.campos || [])
    .filter((c) => c.label)
    .map((c) => ({ value: c.fieldname, label: c.label })),
)
const propiedades = computed(() =>
  (opciones.value?.propiedades || []).map((p) => ({
    value: p.propiedad,
    label: p.label,
  })),
)
const propiedadTipo = computed(
  () =>
    opciones.value?.propiedades?.find((p) => p.propiedad === form.propiedad)
      ?.tipo || 'Data',
)
const titulo = computed(
  () =>
    ({
      crear: 'Nuevo campo',
      editar: 'Campo',
      propiedad: 'Ajustar un campo',
    })[props.modo],
)
const listo = computed(() => {
  if (props.modo === 'crear') return form.doctype && form.etiqueta.trim()
  if (props.modo === 'propiedad')
    return form.doctype && form.campo && form.propiedad
  return true
})

async function cargarOpciones(doctype) {
  opciones.value = null
  if (!doctype) return
  try {
    opciones.value = await scriptsApi('opciones_campo', { doctype })
  } catch (failure) {
    error.value = errorText(failure)
  }
}

watch(
  () => form.doctype,
  (value) => cargarOpciones(value),
)
watch(
  () => [form.campo, form.propiedad],
  () => {
    const field = opciones.value?.campos?.find(
      (c) => c.fieldname === form.campo,
    )
    const value = field?.valores?.[form.propiedad]
    form.valor = value === null || value === undefined ? '' : value
  },
)

async function guardar() {
  busy.value = true
  error.value = ''
  try {
    let out
    if (props.modo === 'crear') {
      out = await scriptsApi('crear_campo', {
        datos: {
          doctype: form.doctype,
          etiqueta: form.etiqueta.trim(),
          tipo: form.tipo,
          opciones: form.opciones || undefined,
          despues_de: form.despues_de || undefined,
          obligatorio: form.obligatorio ? 1 : 0,
          en_lista: form.en_lista ? 1 : 0,
          descripcion: form.descripcion || undefined,
        },
      })
    } else if (props.modo === 'editar') {
      out = await scriptsApi('editar_campo', {
        name: props.campo.name,
        cambios: {
          etiqueta: form.etiqueta.trim(),
          descripcion: form.descripcion,
          oculto: form.oculto ? 1 : 0,
          obligatorio: form.obligatorio ? 1 : 0,
          en_lista: form.en_lista ? 1 : 0,
          ...(form.opciones ? { opciones: form.opciones } : {}),
        },
      })
    } else {
      out = await scriptsApi('cambiar_propiedad', {
        doctype: form.doctype,
        campo: form.campo,
        propiedad: form.propiedad,
        valor:
          propiedadTipo.value === 'Check' ? (form.valor ? 1 : 0) : form.valor,
      })
    }
    toast.success('Guardado. Lo deshaces en Cambios del sistema.')
    emit('saved', out)
    open.value = false
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}

async function borrar() {
  if (!borrando.value) {
    borrando.value = true
    return
  }
  busy.value = true
  try {
    await scriptsApi('borrar_campo', { name: props.campo.name })
    toast.success('Campo quitado; sus datos se quedan.')
    emit('saved', null)
    open.value = false
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
    borrando.value = false
  }
}

watch(
  open,
  (value) => {
    if (!value) return
    error.value = ''
    borrando.value = false
    if (props.modo === 'editar' && props.campo) {
      const prop = (key) =>
        props.campo.propiedades?.find((p) => p.campo === key)?.valor
      Object.assign(form, {
        etiqueta: props.campo.titulo || '',
        descripcion: prop('description') || '',
        oculto: prop('hidden') === '1',
        obligatorio: prop('reqd') === '1',
        en_lista: prop('in_list_view') === '1',
        opciones: prop('options') || '',
      })
    }
  },
  { immediate: true },
)
</script>
<template>
  <BottomSheet v-model:open="open" :title="titulo" :dismissible="!busy">
    <div class="space-y-3" :data-campo-sheet="modo">
      <AjustesLink
        v-if="modo !== 'editar'"
        id="campo-doctype"
        v-model="form.doctype"
        doctype="DocType"
        label="Tipo de documento"
        required
      />
      <template v-if="modo === 'propiedad'">
        <Field
          v-model="form.campo"
          type="select"
          label="Campo"
          placeholder="Elige"
          :options="campos"
        />
        <Field
          v-model="form.propiedad"
          type="select"
          label="Qué cambia"
          placeholder="Elige"
          :options="propiedades"
        />
        <label
          v-if="form.propiedad && propiedadTipo === 'Check'"
          class="flex min-h-11 items-center gap-3 text-base text-ink-gray-8"
        >
          <AjustesSwitch
            :model-value="Boolean(Number(form.valor))"
            label="Valor"
            @update:model-value="(v) => (form.valor = v ? 1 : 0)"
          />
          {{ Number(form.valor) ? 'Sí' : 'No' }}
        </label>
        <Field
          v-else-if="form.propiedad"
          v-model="form.valor"
          :type="propiedadTipo === 'Small Text' ? 'textarea' : 'text'"
          label="Valor"
        />
      </template>
      <template v-else>
        <Field v-model="form.etiqueta" label="Nombre del campo" />
        <Field
          v-if="modo === 'crear'"
          v-model="form.tipo"
          type="select"
          label="Tipo"
          :options="TIPOS"
        />
        <Field
          v-if="modo === 'crear' && form.tipo === 'Link'"
          v-model="form.opciones"
          label="Apunta a (tipo de documento)"
        />
        <Field
          v-if="
            form.tipo === 'Select' ||
            (modo === 'editar' && campo?.aplica?.includes('opciones'))
          "
          v-model="form.opciones"
          type="textarea"
          label="Opciones, una por línea"
        />
        <Field
          v-if="modo === 'crear' && campos.length"
          v-model="form.despues_de"
          type="select"
          label="Después de"
          placeholder="Al final"
          :options="campos"
        />
        <Field v-model="form.descripcion" label="Ayuda" />
        <label
          class="flex min-h-11 items-center gap-3 text-base text-ink-gray-8"
        >
          <AjustesSwitch v-model="form.obligatorio" label="Obligatorio" />
          Obligatorio
        </label>
        <label
          class="flex min-h-11 items-center gap-3 text-base text-ink-gray-8"
        >
          <AjustesSwitch v-model="form.en_lista" label="En la lista" />
          En la lista
        </label>
        <label
          v-if="modo === 'editar'"
          class="flex min-h-11 items-center gap-3 text-base text-ink-gray-8"
        >
          <AjustesSwitch v-model="form.oculto" label="Oculto" />
          Oculto
        </label>
      </template>
      <p v-if="error" role="alert" class="text-sm text-ink-red-6">
        {{ error }}
      </p>
    </div>
    <template #actions>
      <button
        v-if="modo === 'editar'"
        type="button"
        :class="borrando ? BTN.danger : BTN.text"
        :disabled="busy"
        data-campo-borrar
        @click="borrar"
      >
        {{ borrando ? 'Quitar' : 'Quitar…' }}
      </button>
      <button
        type="button"
        :class="BTN.filled"
        :disabled="!listo || busy"
        data-campo-guardar
        @click="guardar"
      >
        {{ modo === 'crear' ? 'Agregar campo' : 'Guardar' }}
      </button>
    </template>
  </BottomSheet>
</template>
