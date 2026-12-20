<template>
  <!-- «Devolver al proveedor»: what goes back from this bill, line by line (how
       many, or which serials), and why. ERPNext's own return of the bill is made
       and read back: the debit note, what is left owed and in the store. It
       closes at the tap (the page sends it); a refusal opens it again as
       typed (`kept`), with why. -->
  <BottomSheet
    :open="open"
    :title="__('Return to the supplier')"
    :subtitle="party"
    @update:open="(v) => emit('update:open', v)"
  >
    <div class="space-y-4 pb-2" data-testid="return-sheet">
      <p v-if="loading" role="status" class="text-base text-ink-gray-6">
        {{ __('Loading…') }}
      </p>
      <p
        v-else-if="options && !options.allowed"
        role="alert"
        class="text-base text-ink-gray-8"
      >
        {{ options.reason }}
      </p>
      <template v-else-if="options">
        <p v-if="!options.lines.length" class="text-base text-ink-gray-7">
          {{ __('Nothing on this bill is left to return.') }}
        </p>
        <ul class="divide-y divide-outline-gray-1">
          <li
            v-for="line in options.lines"
            :key="line.row"
            class="space-y-2 py-3"
            :data-return-line="line.item"
          >
            <p class="break-words text-base text-ink-gray-9">
              {{ line.item_name }}
            </p>
            <p class="text-sm text-ink-gray-6">
              {{
                __('{0} left to return · {1} in the store', [
                  line.left,
                  line.on_hand,
                ])
              }}
            </p>
            <div v-if="line.serial" class="flex flex-wrap gap-1.5">
              <button
                v-for="serial in line.serials"
                :key="serial"
                type="button"
                :aria-pressed="picked(line, serial)"
                :class="['press', chipClass(picked(line, serial))]"
                @click="toggle(line, serial)"
              >
                {{ serial }}
              </button>
            </div>
            <Field
              v-else
              v-model="picks[line.row].qty"
              type="number"
              :label="__('How many go back')"
            />
          </li>
        </ul>
        <Field
          v-if="options.lines.length"
          v-model="reason"
          :label="__('Why they go back')"
        />
      </template>
    </div>
    <template #actions>
      <!-- in the foot, so a sheet that comes back refused shows why at once -->
      <p
        v-if="problem"
        role="alert"
        class="text-sm text-ink-red-7"
        data-return-problem
      >
        {{ problem }}
      </p>
      <button
        type="button"
        :class="['press', BTN.text]"
        @click="emit('update:open', false)"
      >
        {{ __('Cancel', null, 'Gastos') }}
      </button>
      <button
        v-if="options?.allowed && options.lines.length"
        type="button"
        :class="['press', BTN.filled]"
        data-return-send
        @click="send"
      >
        {{ __('Return') }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { reactive, ref, watch } from 'vue'
import { BottomSheet, Field } from '@/components/ui'
import { chipClass } from '@/components/ui/chipClass'
import { BTN } from '@/documentos/tools'
import { problemOf } from '@/composables/useGastos'
import {
  facturaApi,
  returnLines,
  returnProblem,
} from '@/composables/useFacturaCompra'

const props = defineProps({
  open: { type: Boolean, default: false },
  name: { type: String, required: true },
  party: { type: String, default: '' },
  // A refused return: { options, picks, reason, problem, rid } (rid while its answer is unknown).
  kept: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'send'])
const options = ref(null)
const loading = ref(false)
const problem = ref('')
const reason = ref('')
const picks = reactive({})

function picked(line, serial) {
  return (picks[line.row]?.serials || []).includes(serial)
}
function toggle(line, serial) {
  const list = picks[line.row].serials
  const at = list.indexOf(serial)
  if (at >= 0) list.splice(at, 1)
  else list.push(serial)
}
function setPicks(from = {}) {
  for (const key of Object.keys(picks)) delete picks[key]
  for (const line of options.value?.lines || [])
    picks[line.row] = {
      qty: from[line.row]?.qty ?? '',
      serials: [...(from[line.row]?.serials || [])],
    }
}

watch(
  () => props.open,
  async (value) => {
    if (!value) return
    problem.value = ''
    if (props.kept) {
      options.value = props.kept.options
      setPicks(props.kept.picks)
      reason.value = props.kept.reason || ''
      problem.value = props.kept.problem || ''
      return
    }
    loading.value = true
    reason.value = ''
    try {
      options.value = await facturaApi('return_options', { name: props.name })
      setPicks()
    } catch (error) {
      options.value = null
      problem.value = problemOf(error).detail
    } finally {
      loading.value = false
    }
  },
  { immediate: true },
)

// The page sends it: the sheet closes at the tap. The same return asked again
// after a lost answer carries its request id, so it is booked once.
function send() {
  problem.value = returnProblem(options.value.lines, picks)
  if (problem.value) return
  const lines = returnLines(options.value.lines, picks)
  const kept = props.kept
  const same =
    kept?.rid &&
    kept.reason === reason.value &&
    JSON.stringify(returnLines(kept.options.lines, kept.picks)) ===
      JSON.stringify(lines)
  emit('send', {
    lines,
    reason: reason.value,
    typed: {
      options: options.value,
      picks: JSON.parse(JSON.stringify(picks)),
      reason: reason.value,
    },
    rid: same ? kept.rid : null,
  })
  emit('update:open', false)
}
</script>
