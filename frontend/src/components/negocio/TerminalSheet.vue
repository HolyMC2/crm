<template>
  <!-- Pair a reader (its maker, its serial, its register) or rename one that is
       paired. The maker and the serial are what the reader is, so an edit does
       not offer them: a new serial would be another reader. -->
  <BottomSheet
    v-model:open="open"
    :title="
      term
        ? term.label
        : maker
          ? __('Pair {0}', [makerLabel(maker)], 'Conexiones')
          : __('Pair a terminal', null, 'Conexiones')
    "
    :subtitle="term ? readerLine(term) : ''"
    :dismissible="!saving"
    layer="negocio-terminal"
    data-terminales-hoja
  >
    <form class="space-y-3 pb-2" @submit.prevent="save">
      <template v-if="!term">
        <ChipGroup
          v-if="makers.length > 1"
          v-model="form.provider"
          :options="
            makers.map((row) => ({ value: row.key, label: makerLabel(row) }))
          "
          :allow-empty="false"
          :label="__('Which one do you have?', null, 'Conexiones')"
          testid="form-provider"
        />
        <div class="flex items-center gap-2">
          <Field
            v-model="form.serial"
            class="min-w-0 flex-1"
            :label="__('Serial number, on its back', null, 'Conexiones')"
            :placeholder="hint"
            autocapitalize="characters"
            autocomplete="off"
            data-autofocus
            data-form-serial
          />
          <button
            type="button"
            class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-8"
            :aria-label="__('Scan its serial', null, 'Conexiones')"
            :title="__('Scan its serial', null, 'Conexiones')"
            data-form-escanear
            @click="emit('scan', form.provider)"
          >
            <span class="lucide-scan-barcode size-6" aria-hidden="true" />
          </button>
        </div>
      </template>
      <Field
        v-if="registers.length > (term ? 0 : 2)"
        v-model="form.register"
        type="select"
        :options="registers"
        :label="
          term
            ? __('Use it at another register too', null, 'Conexiones')
            : __('Register', null, 'Conexiones')
        "
        data-form-pos-profile
      />
      <Field
        v-model="form.label"
        :label="__('Name at the register', null, 'Conexiones')"
        :placeholder="term ? '' : suggested"
        data-form-label
      />
      <Field
        v-if="modes.length && !term?.mode_of_payment"
        v-model="form.mode"
        type="select"
        :options="modes"
        :label="__('Its sales are recorded as', null, 'Conexiones')"
        data-form-mode-of-payment
      />
      <p
        v-if="problem"
        role="alert"
        class="text-base text-ink-red-7"
        data-form-error
      >
        {{ problem }}
      </p>
    </form>
    <template #actions>
      <Button
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :label="
          term
            ? __('Save changes', null, 'Conexiones')
            : __('Pair', null, 'Conexiones')
        "
        :loading="saving"
        data-form-submit
        @click="save"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { BottomSheet, Button, ChipGroup, Field } from '@/components/ui'
import { newRequestId } from '@/composables/useTapWrites'
import { errorText } from '@/utils/errorText'
import {
  makerLabel,
  readerLine,
  registersOf,
  suggestedName,
} from './terminales'

const props = defineProps({
  // listar_terminales_configuradas' answer
  page: { type: Object, default: null },
  // the reader to edit, null to pair one
  term: { type: Object, default: null },
  // what the pairing starts with: { provider, serial }
  start: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['saved', 'scan'])
const open = defineModel('open', { type: Boolean, default: false })

const form = reactive({
  provider: '',
  serial: '',
  label: '',
  register: '',
  mode: '',
})
const saving = ref(false)
const problem = ref('')
let requestId = ''

const makers = computed(() =>
  (props.page?.providers || []).filter((row) => row.available !== false),
)
const maker = computed(() =>
  makers.value.find((row) => row.key === form.provider),
)
// The server writes «Ej. …» before its example.
const hint = computed(() =>
  String(maker.value?.serial_hint || '').replace(/^Ej\.\s*/u, ''),
)
const registers = computed(() => {
  const own = props.term ? registersOf(props.term) : []
  const free = (props.page?.pos_profiles || []).filter(
    (name) => !own.includes(name),
  )
  if (!free.length) return []
  return [
    {
      value: '',
      label: props.term
        ? __('No other', null, 'Conexiones')
        : __('Not yet', null, 'Conexiones'),
    },
    ...free.map((name) => ({ value: name, label: name })),
  ]
})
const modes = computed(() => {
  const list = props.page?.modes_of_payment || []
  if (!list.length) return []
  return [
    { value: '', label: __('Decide later', null, 'Conexiones') },
    ...list.map((name) => ({ value: name, label: name })),
  ]
})
const suggested = computed(() =>
  suggestedName(maker.value, form.register, props.page?.terminals || []),
)

async function save() {
  const serial = props.term?.device_serial || form.serial.trim()
  problem.value = serial
    ? ''
    : __('Write the serial number of the terminal.', null, 'Conexiones')
  if (problem.value) return
  saving.value = true
  try {
    const answer = await call(
      'payment_terminals.api.pairing.emparejar_terminal',
      {
        provider: props.term?.provider || form.provider,
        device_serial: serial,
        label:
          form.label.trim() ||
          (props.term ? props.term.label : suggested.value),
        pos_profile: form.register,
        mode_of_payment: form.mode,
        request_id: requestId,
      },
    )
    open.value = false
    emit('saved', answer?.terminal || null, !props.term)
  } catch (error) {
    problem.value = errorText(
      error,
      __('It could not be saved. Try again.', null, 'Conexiones'),
    )
  } finally {
    saving.value = false
  }
}

// One register is the register; the maker's usual way to pay when the shop has it.
function preset() {
  const profiles = props.page?.pos_profiles || []
  form.provider = props.start.provider || makers.value[0]?.key || ''
  form.serial = props.start.serial || ''
  form.label = props.term?.label || ''
  form.register = !props.term && profiles.length === 1 ? profiles[0] : ''
  pickMode()
}
function pickMode() {
  const usual = maker.value?.default_mode_of_payment
  form.mode =
    !props.term && (props.page?.modes_of_payment || []).includes(usual)
      ? usual
      : ''
}
watch(() => form.provider, pickMode)
watch(
  open,
  (now) => {
    if (!now) return
    requestId = newRequestId()
    problem.value = ''
    preset()
  },
  { immediate: true },
)
</script>
