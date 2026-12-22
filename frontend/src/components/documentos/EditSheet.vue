<template>
  <!-- Editar a draft in a sheet (D1.2): the profile's fields (or the required
       and list fields), the items, one «Guardar». Frappe validates on save;
       its message shows here, and nothing the worker typed is lost. With
       `at-tap` «Guardar» closes it at once and the page saves behind (`save`);
       a refusal opens it again as typed with Frappe's message (`restore`). -->
  <BottomSheet
    :open="open"
    :title="title"
    :subtitle="subtitle"
    :dismissible="!saving"
    @update:open="close"
  >
    <EmptyState v-if="loadError" state="error" :message="loadError" />
    <p v-else-if="!form" class="py-6 text-base text-ink-gray-6">Cargando…</p>
    <EditForm
      v-else
      v-model:changes="changes"
      v-model:rows="rows"
      :fields="form.fields"
      :items="form.items"
      :doc="record.doc"
      :more="moreFields || []"
    />
    <template #actions>
      <p v-if="error" role="alert" class="text-base text-ink-red-7">
        {{ error }}
      </p>
      <button
        type="button"
        :class="BTN.filled"
        :disabled="saving || !form || !dirty"
        data-testid="documentos-edit-save"
        @click="save"
      >
        {{ saving ? 'Guardando…' : 'Guardar' }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { BottomSheet, EmptyState } from '@/components/ui'
import EditForm from './EditForm.vue'
import { docApi, errorText } from '@/documentos/api'
import {
  missingRequired,
  relabel,
  rowsChanged,
  rowsForSave,
  wantedFields,
} from '@/documentos/form'
import { BTN } from '@/documentos/tools'

const props = defineProps({
  open: { type: Boolean, default: false },
  record: { type: Object, required: true },
  // profile.editFields: the fields this document asks for, in order
  editFields: { type: Array, default: null },
  // profile.moreFields / fieldLabels: «Más datos» and the worker's words
  moreFields: { type: Array, default: null },
  fieldLabels: { type: Object, default: null },
  title: { type: String, default: 'Editar borrador' },
  subtitle: { type: String, default: '' },
  // The page saves (`save` with what was typed) and shows it at the tap;
  // without it the sheet saves and waits (`saved`).
  atTap: { type: Boolean, default: false },
  // A save refused behind the page: what was typed and why ({ changes, rows, error }).
  restore: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'save', 'saved'])

const form = ref(null)
const changes = ref({})
const rows = ref([])
const saving = ref(false)
const error = ref('')
const loadError = ref('')
let formOf = ''

const startRows = computed(() => props.record.items?.rows || [])
const dirty = computed(
  () =>
    Object.keys(changes.value).length > 0 ||
    rowsChanged(startRows.value, rows.value),
)

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    const kept = props.restore
    error.value = kept?.error || ''
    loadError.value = ''
    changes.value = kept ? { ...kept.changes } : {}
    rows.value = (kept?.rows || startRows.value).map((r) => ({ ...r }))
    // The shape is the doctype's: a sheet opened again keeps the one it read.
    if (form.value && formOf === props.record.doctype) return
    formOf = props.record.doctype
    try {
      form.value = relabel(
        await docApi('form', {
          doctype: props.record.doctype,
          fields: wantedFields({
            editFields: props.editFields,
            moreFields: props.moreFields,
          }),
        }),
        props.fieldLabels,
      )
    } catch (e) {
      loadError.value = errorText(e)
    }
  },
  { immediate: true },
)

function close(value) {
  if (!saving.value) emit('update:open', value)
}

async function save() {
  const missing = missingRequired(
    form.value.fields,
    changes.value,
    props.record.doc,
  )
  if (missing.length) {
    error.value = `Falta: ${missing.join(', ')}.`
    return
  }
  error.value = ''
  const values = { ...changes.value }
  const moved = !!form.value.items && rowsChanged(startRows.value, rows.value)
  if (moved) values[form.value.items.fieldname] = rowsForSave(rows.value)
  if (props.atTap) {
    emit('save', {
      values,
      changes: { ...changes.value },
      rows: moved ? rows.value.map((r) => ({ ...r })) : null,
    })
    emit('update:open', false)
    return
  }
  saving.value = true
  try {
    await docApi('save', {
      doctype: props.record.doctype,
      name: props.record.name,
      values,
      modified: props.record.modified,
    })
    emit('saved')
    emit('update:open', false)
  } catch (e) {
    error.value = errorText(e)
  } finally {
    saving.value = false
  }
}
</script>
