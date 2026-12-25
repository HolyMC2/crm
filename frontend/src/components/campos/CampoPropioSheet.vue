<template>
  <BottomSheet
    :open="open"
    :title="sheetTitle"
    :subtitle="doctypeLabel"
    :dismissible="!saving"
    layer="campo-propio"
    @update:open="(value) => !value && emit('close')"
  >
    <form
      id="campo-propio-form"
      class="space-y-4 pt-1"
      data-campo-propio-form
      @submit.prevent="submit"
    >
      <Field
        v-model="draft.label"
        :label="__('Field name', null, 'Campos propios')"
        :placeholder="__('For example: Warranty IMEI', null, 'Campos propios')"
        :error="errors.label"
        :disabled="saving"
        required
        maxlength="60"
        data-campo-label
      />

      <div class="space-y-2">
        <span
          class="block text-xs font-medium text-[var(--muelle-on-surface-variant)]"
        >
          {{ __('Data type', null, 'Campos propios') }}
        </span>
        <div
          role="radiogroup"
          :aria-label="__('Data type', null, 'Campos propios')"
          class="flex flex-wrap gap-2"
          data-campo-tipos
        >
          <button
            v-for="item in fieldtypes"
            :key="item.value"
            type="button"
            role="radio"
            :aria-checked="String(draft.fieldtype === item.value)"
            :disabled="saving || !canPickType(item.value)"
            :data-campo-tipo="item.value"
            class="press inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors disabled:opacity-45"
            :class="
              draft.fieldtype === item.value
                ? 'border-[var(--muelle-accent)] bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'border-outline-gray-2 bg-surface-base text-ink-gray-8'
            "
            @click="pickType(item.value)"
          >
            <span
              :class="[iconOf(item.value), 'size-4 flex-none']"
              aria-hidden="true"
            />
            <span>{{ item.label }}</span>
          </button>
        </div>
        <p
          v-if="isEdit"
          class="text-xs text-[var(--muelle-on-surface-variant)]"
        >
          {{
            __(
              'To protect saved values, changing to an incompatible type is blocked.',
              null,
              'Campos propios',
            )
          }}
        </p>
      </div>

      <div v-if="draft.fieldtype === 'Select'" class="space-y-2">
        <Field
          v-model="draft.optionsText"
          type="textarea"
          :rows="4"
          :label="__('List options (one per line)', null, 'Campos propios')"
          :placeholder="__('Intact\nBroken\nMissing', null, 'Campos propios')"
          :error="errors.options"
          :disabled="saving"
          data-campo-opciones
        />
      </div>

      <div
        class="space-y-1 rounded-7 border border-outline-gray-1 bg-[var(--muelle-surface-container-low)] p-3"
        data-campo-ubicacion
      >
        <p
          class="pb-1 text-xs font-medium text-[var(--muelle-on-surface-variant)]"
        >
          {{ __('Where to show it', null, 'Campos propios') }}
        </p>
        <Switch
          v-model="draft.en_ficha"
          :label="__('On the record', null, 'Campos propios')"
          :description="
            __(
              'Visible and editable when opening this record',
              null,
              'Campos propios',
            )
          "
          :disabled="saving"
          data-campo-flag="en_ficha"
        />
        <Switch
          v-model="draft.en_lista"
          :label="__('In lists and filters', null, 'Campos propios')"
          :description="
            __('Available as a column and quick filter', null, 'Campos propios')
          "
          :disabled="saving"
          data-campo-flag="en_lista"
        />
        <Switch
          v-if="draft.fieldtype !== 'Attach Image'"
          v-model="draft.en_ticket"
          :label="__('On tickets and PDF', null, 'Campos propios')"
          :description="
            __(
              'Printed automatically on 80 mm receipts and PDFs',
              null,
              'Campos propios',
            )
          "
          :disabled="saving"
          data-campo-flag="en_ticket"
        />
        <Switch
          v-model="draft.en_mensajes"
          :label="__('In customer messages', null, 'Campos propios')"
          :description="
            __(
              'Ready to include in WhatsApp or email templates',
              null,
              'Campos propios',
            )
          "
          :disabled="saving"
          data-campo-flag="en_mensajes"
        />
      </div>

      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
        data-campo-error
      >
        {{ problem }}
      </p>

      <div
        v-if="isEdit && !field?.archived"
        class="border-t border-outline-gray-1 pt-3"
      >
        <button
          v-if="!confirmArchive"
          type="button"
          class="press inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-medium text-ink-red-7"
          :disabled="saving"
          data-campo-archivar-pedir
          @click="confirmArchive = true"
        >
          <span class="lucide-archive size-4" aria-hidden="true" />
          {{ __('Archive this field', null, 'Campos propios') }}
        </button>
        <div
          v-else
          class="space-y-2 rounded-6 bg-surface-red-1 p-3"
          data-campo-archivar-confirmar-box
        >
          <p class="text-sm text-ink-red-7">
            {{
              __(
                'Saved data is never deleted. The field is only hidden and can be reactivated later.',
                null,
                'Campos propios',
              )
            }}
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="press inline-flex min-h-11 items-center justify-center rounded-full bg-surface-base px-4 text-sm font-medium text-ink-gray-9"
              :disabled="saving"
              @click="confirmArchive = false"
            >
              {{ __('Cancel', null, 'Campos propios') }}
            </button>
            <button
              type="button"
              class="press inline-flex min-h-11 items-center justify-center rounded-full bg-surface-red-7 px-4 text-sm font-semibold text-white"
              :disabled="saving"
              data-campo-archivar-confirmar
              @click="emit('archive', field)"
            >
              {{ __('Confirm archive', null, 'Campos propios') }}
            </button>
          </div>
        </div>
      </div>
    </form>

    <template #actions>
      <button
        type="submit"
        form="campo-propio-form"
        class="press flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--muelle-accent)] px-5 py-2.5 text-base font-semibold text-[var(--muelle-accent-ink)] disabled:opacity-50"
        :disabled="saving"
        data-campo-guardar
      >
        <span v-if="saving">{{ __('Saving…', null, 'Campos propios') }}</span>
        <span v-else>{{ __('Save field', null, 'Campos propios') }}</span>
      </button>
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { BottomSheet, Field, Switch } from '@/components/ui'
import { FIELDTYPE_ICONS } from '@/composables/useCamposPropios'

const COMPATIBLE_NEXT = {
  Data: new Set(['Data', 'Select']),
  Int: new Set(['Int', 'Float']),
  Float: new Set(['Float']),
  Date: new Set(['Date']),
  Select: new Set(['Select', 'Data']),
  Check: new Set(['Check']),
  'Attach Image': new Set(['Attach Image']),
}

const props = defineProps({
  open: { type: Boolean, default: false },
  doctype: { type: String, required: true },
  doctypeLabel: { type: String, default: '' },
  fieldtypes: { type: Array, default: () => [] },
  field: { type: Object, default: null },
  saving: { type: Boolean, default: false },
  problem: { type: String, default: '' },
})

const emit = defineEmits(['close', 'save', 'archive'])

const isEdit = computed(() => Boolean(props.field?.fieldname))
const sheetTitle = computed(() =>
  isEdit.value
    ? __('Edit field', null, 'Campos propios')
    : __('Add custom field', null, 'Campos propios'),
)

const draft = reactive({
  label: '',
  fieldtype: 'Data',
  optionsText: '',
  en_ficha: true,
  en_lista: false,
  en_ticket: false,
  en_mensajes: false,
})
const errors = reactive({ label: '', options: '' })
const confirmArchive = ref(false)

function resetFromProps() {
  errors.label = ''
  errors.options = ''
  confirmArchive.value = false
  if (props.field) {
    draft.label = props.field.label || ''
    draft.fieldtype = props.field.fieldtype || 'Data'
    draft.optionsText = (props.field.options || []).join('\n')
    draft.en_ficha = props.field.en_ficha !== false
    draft.en_lista = Boolean(props.field.en_lista)
    draft.en_ticket = Boolean(props.field.en_ticket)
    draft.en_mensajes = Boolean(props.field.en_mensajes)
  } else {
    draft.label = ''
    draft.fieldtype = 'Data'
    draft.optionsText = ''
    draft.en_ficha = true
    draft.en_lista = false
    draft.en_ticket = false
    draft.en_mensajes = false
  }
}

watch(
  () => [props.open, props.field?.fieldname],
  ([isOpen]) => {
    if (isOpen) resetFromProps()
  },
  { immediate: true },
)

function iconOf(type) {
  return FIELDTYPE_ICONS[type] || 'lucide-type'
}

function canPickType(value) {
  if (!isEdit.value) return true
  const allowed = COMPATIBLE_NEXT[props.field?.fieldtype]
  return !allowed || allowed.has(value)
}

function pickType(value) {
  if (!canPickType(value)) return
  draft.fieldtype = value
  if (value === 'Attach Image') draft.en_ticket = false
}

function submit() {
  errors.label = ''
  errors.options = ''
  const label = draft.label.trim()
  if (!label) {
    errors.label = __('Write a name for this field.', null, 'Campos propios')
    return
  }
  let options = []
  if (draft.fieldtype === 'Select') {
    options = draft.optionsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    if (!options.length) {
      errors.options = __(
        'Add at least one option for the list.',
        null,
        'Campos propios',
      )
      return
    }
  }
  emit('save', {
    ...(props.field?.name ? { name: props.field.name } : {}),
    ...(props.field?.fieldname ? { fieldname: props.field.fieldname } : {}),
    doctype: props.doctype,
    label,
    fieldtype: draft.fieldtype,
    options,
    en_ficha: draft.en_ficha,
    en_lista: draft.en_lista,
    en_ticket: draft.fieldtype === 'Attach Image' ? false : draft.en_ticket,
    en_mensajes: draft.en_mensajes,
  })
}
</script>
