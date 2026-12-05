<template>
  <!-- «¿Cuánto gana?»: how a person is paid, how much and every how long, any
       commission and where it is usually paid from. The parent draws the
       actions (a sheet's foot) and calls `save`. Pay the reader may not see
       never reaches the form: the row comes back without it. -->
  <div class="space-y-4" data-testid="sueldo-form">
    <p v-if="state === 'loading'" role="status" class="py-4 text-base">
      {{ __('Loading…', null, 'Equipo') }}
    </p>
    <p
      v-else-if="state === 'hidden'"
      class="py-4 text-base text-ink-gray-7"
      data-testid="sueldo-oculto"
    >
      {{ __("You can't see this person's pay.", null, 'Equipo') }}
    </p>
    <div v-else-if="state === 'error'" role="alert" class="space-y-2 py-2">
      <p class="text-base text-ink-red-7">{{ problem }}</p>
      <button
        type="button"
        :class="['press', BTN.tonal]"
        data-testid="sueldo-reintentar"
        @click="read"
      >
        {{ __('Try again', null, 'Equipo') }}
      </button>
    </div>
    <template v-else>
      <div>
        <ChipGroup
          :model-value="draft.base"
          :label="__('How they are paid', null, 'Equipo')"
          :options="bases"
          :clear-value="null"
          testid="sueldo-base"
          @update:model-value="pickBase"
        />
        <p
          v-if="errors.base"
          role="alert"
          class="mt-1 text-sm text-ink-red-7"
          data-testid="sueldo-error-base"
        >
          {{ errors.base }}
        </p>
      </div>
      <template
        v-if="
          draft.base &&
          draft.base !== SUELDO_COMISION &&
          draft.base !== SUELDO_SIN_ANOTAR
        "
      >
        <Field
          v-model="draft.monto"
          type="money"
          :currency="currency"
          :label="
            draft.base === SUELDO_POR_DIA
              ? __('How much per day', null, 'Equipo')
              : __('How much they earn', null, 'Equipo')
          "
          :error="errors.monto"
          :disabled="busy"
          data-autofocus
          data-testid="sueldo-monto"
          @update:model-value="errors.monto = ''"
        />
        <div v-if="draft.base === SUELDO_FIJO">
          <ChipGroup
            :model-value="draft.unidad"
            :label="__('Every', null, 'Equipo')"
            :options="unidades"
            :clear-value="null"
            testid="sueldo-unidad"
            @update:model-value="pickUnidad"
          />
          <p
            v-if="errors.unidad"
            role="alert"
            class="mt-1 text-sm text-ink-red-7"
            data-testid="sueldo-error-unidad"
          >
            {{ errors.unidad }}
          </p>
        </div>
        <div class="flex min-h-14 items-center gap-3">
          <label
            :for="switchId"
            class="min-w-0 flex-1 text-base text-ink-gray-9"
          >
            {{ __('Also earns commission', null, 'Equipo') }}
          </label>
          <AjustesSwitch
            :id="switchId"
            v-model="draft.comision"
            :label="__('Also earns commission', null, 'Equipo')"
            :disabled="busy"
            data-testid="sueldo-comision"
          />
        </div>
      </template>
      <ChipGroup
        v-if="origenes.length > 1 && draft.base !== SUELDO_SIN_ANOTAR"
        :model-value="draft.origen"
        :label="__('Where it is usually paid from', null, 'Equipo')"
        :options="origenes"
        clear-value=""
        testid="sueldo-origen"
        @update:model-value="(value) => (draft.origen = value || '')"
      />
      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-testid="sueldo-problema"
      >
        {{ problem }}
      </p>
    </template>
  </div>
</template>
<script setup>
import { computed, reactive, ref, useId, watch } from 'vue'
import { ChipGroup, Field } from '@/components/ui'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import { BTN } from '@/documentos/tools'
import {
  SET_SUELDO,
  SUELDO_BASES,
  SUELDO_COMISION,
  SUELDO_DIA,
  SUELDO_FIJO,
  SUELDO_POR_DIA,
  SUELDO_SIN_ANOTAR,
  SUELDO_UNIDADES,
  equipoApi,
  outcomeUnknown,
  problemOf,
  sueldoDraft,
  sueldoOrigenes,
  sueldoPlan,
  sueldosLeer,
} from '@/composables/useEquipo'

const props = defineProps({
  /** The Employee whose pay this is. */
  employee: { type: String, required: true },
  /** doco.nomina ajustes_get's answer: the options and the company's defaults. */
  ajustes: { type: Object, default: null },
  /** The pay already read (sueldoOf); without it the form reads it. */
  pago: { type: Object, default: undefined },
})
const emit = defineEmits(['saved', 'update:busy', 'update:ready'])

const switchId = useId()
// loading → ready, or hidden (no access to pay) or error (the read failed).
const state = ref('loading')
const busy = ref(false)
const problem = ref('')
const errors = reactive({ base: '', monto: '', unidad: '' })
const draft = reactive({
  base: '',
  monto: '',
  unidad: '',
  comision: false,
  origen: '',
})
const known = ref(null)

const currency = computed(() => window.sysdefaults?.currency || '')
const labelled = (values, options) =>
  values.map((value) => ({
    value,
    label: options?.find((o) => o.value === value)?.label || value,
  }))
// «Sin anotar» clears a pay already written (doco's «solo anoto»: Muelle
// counts nothing for them); a person without one has nothing to clear.
const bases = computed(() => {
  const list = labelled(SUELDO_BASES, props.ajustes?.options?.pago_base)
  if (!known.value?.base) return list
  return [
    ...list,
    {
      value: SUELDO_SIN_ANOTAR,
      label: window.__('Not written down', null, 'Equipo'),
    },
  ]
})
const unidades = computed(() =>
  labelled(SUELDO_UNIDADES, props.ajustes?.options?.pago_unidad),
)
const origenes = computed(() =>
  sueldoOrigenes(props.ajustes, known.value?.origen || ''),
)

watch(busy, (value) => emit('update:busy', value))
watch(state, (value) => emit('update:ready', value === 'ready'), {
  immediate: true,
})

function fill(pago) {
  known.value = pago
  Object.assign(draft, sueldoDraft(pago, props.ajustes))
  Object.assign(errors, { base: '', monto: '', unidad: '' })
  problem.value = ''
  state.value = pago ? 'ready' : 'hidden'
}

async function read() {
  if (props.pago !== undefined) return fill(props.pago)
  state.value = 'loading'
  problem.value = ''
  try {
    const found = await sueldosLeer([props.employee], equipoApi)
    fill(found[props.employee] || null)
  } catch (error) {
    problem.value = problemOf(error).detail
    state.value = 'error'
  }
}
watch(() => [props.employee, props.pago], read, { immediate: true })

function pickBase(value) {
  if (!value || busy.value) return
  draft.base = value
  if (value === SUELDO_POR_DIA) draft.unidad = SUELDO_DIA
  else if (value === SUELDO_FIJO && draft.unidad === SUELDO_DIA)
    draft.unidad = sueldoDraft({ base: SUELDO_FIJO }, props.ajustes).unidad
  if (value === SUELDO_COMISION || value === SUELDO_SIN_ANOTAR)
    draft.comision = false
  Object.assign(errors, { base: '', monto: '', unidad: '' })
}
function pickUnidad(value) {
  if (!value || busy.value) return
  draft.unidad = value
  errors.unidad = ''
}

/** Send the form to set_sueldo; resolves with the server's answer, or null. */
async function save() {
  if (state.value !== 'ready' || busy.value) return null
  const plan = sueldoPlan(draft)
  Object.assign(errors, { base: '', monto: '', unidad: '' }, plan.errors)
  if (!plan.values) return null
  busy.value = true
  problem.value = ''
  try {
    const answer = await equipoApi(SET_SUELDO, {
      employee: props.employee,
      values: plan.values,
    })
    emit('saved', answer)
    return answer
  } catch (error) {
    const found = problemOf(error)
    problem.value = outcomeUnknown(error)
      ? window.__(
          'We could not tell whether it saved. Try again.',
          null,
          'Equipo',
        )
      : found.detail || found.title
    return null
  } finally {
    busy.value = false
  }
}

defineExpose({ save })
</script>
