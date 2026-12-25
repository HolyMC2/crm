<template>
  <!-- Monthly points budget status + simulator & cap editor inside
       Fidelidad › Points. Safe off-by-default (tope = 0 means no cap). -->
  <section
    v-if="summary || error"
    class="rounded-7 border border-outline-gray-2 bg-surface-base p-3"
    data-testid="fidelidad-tope"
  >
    <p v-if="error" role="alert" class="text-sm text-ink-red-7">
      {{ error }}
    </p>
    <template v-else-if="summary">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-medium text-ink-gray-6">
            {{ __('Monthly points cap', null, SIM_CTX) }}
          </p>
          <p
            v-if="summary.active"
            class="num text-base font-semibold text-ink-gray-9"
            data-testid="fidelidad-tope-cifra"
          >
            {{
              __(
                '{0} of {1} this month',
                [summary.spentLabel, summary.capLabel],
                SIM_CTX,
              )
            }}
          </p>
          <p
            v-else
            class="text-sm text-ink-gray-7"
            data-testid="fidelidad-tope-sin"
          >
            {{ __('No monthly cap set', null, SIM_CTX) }}
            <span v-if="summary.spent > 0" class="num text-ink-gray-6">
              · {{ __('{0} issued this month', [summary.spentLabel], SIM_CTX) }}
            </span>
          </p>
        </div>
        <button
          type="button"
          class="press min-h-10 flex-none rounded-full bg-surface-gray-2 px-3 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-3"
          data-testid="fidelidad-tope-abrir"
          @click="openSheet"
        >
          {{
            summary.active
              ? __('Adjust', null, SIM_CTX)
              : __('Simulate and set cap', null, SIM_CTX)
          }}
        </button>
      </div>

      <div
        v-if="summary.active"
        class="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-gray-2"
        role="progressbar"
        :aria-valuenow="summary.percent"
        aria-valuemin="0"
        aria-valuemax="100"
      >
        <div
          class="h-full rounded-full transition-all"
          :class="summary.paused ? 'bg-surface-amber-5' : 'bg-surface-green-5'"
          :style="{ width: `${summary.percent}%` }"
        />
      </div>

      <p
        v-if="summary.paused"
        role="status"
        class="mt-2 rounded-6 bg-surface-amber-1 px-3 py-2 text-sm text-ink-amber-9"
        data-testid="fidelidad-tope-detenido"
      >
        {{
          __(
            'Monthly cap reached: new sales pause earning points until next month. Points already earned can still be redeemed.',
            null,
            SIM_CTX,
          )
        }}
      </p>
    </template>

    <BottomSheet
      v-if="mounted"
      :open="sheetOpen"
      :title="__('Program cost and monthly cap', null, SIM_CTX)"
      :dismissible="!saving"
      @update:open="(v) => !v && closeSheet()"
    >
      <div class="space-y-4" data-testid="fidelidad-tope-sheet">
        <div class="space-y-1.5">
          <div class="flex items-baseline justify-between gap-2">
            <label
              for="fidelidad-entran"
              class="text-sm font-medium text-ink-gray-8"
            >
              {{ __('Customers who give their phone number', null, SIM_CTX) }}
            </label>
            <span class="num text-base font-semibold text-ink-gray-9">
              {{ participation }} %
            </span>
          </div>
          <input
            id="fidelidad-entran"
            v-model.number="participation"
            type="range"
            min="10"
            max="90"
            step="5"
            class="h-10 w-full accent-ink-gray-9"
            data-testid="fidelidad-sim-entran"
          />
          <p v-if="simSummary" class="text-xs text-ink-gray-6">
            {{
              __(
                'Today {0} % of your tickets have a customer phone number.',
                [simSummary.phoneShare],
                SIM_CTX,
              )
            }}
          </p>
        </div>

        <div class="space-y-1.5">
          <label
            for="fidelidad-tope-valor"
            class="block text-sm font-medium text-ink-gray-8"
          >
            {{ __('Monthly cap (0 for no cap)', null, SIM_CTX) }}
          </label>
          <div class="flex items-center gap-2">
            <input
              id="fidelidad-tope-valor"
              v-model.number="capInput"
              type="number"
              inputmode="decimal"
              min="0"
              step="100"
              :disabled="!canEdit || saving"
              class="min-h-11 w-40 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums disabled:opacity-60"
              data-testid="fidelidad-sim-tope"
            />
            <span class="text-sm text-ink-gray-6">{{ currency }}</span>
          </div>
          <p class="text-xs text-ink-gray-6">
            {{
              __(
                'Once reached, new sales stop earning points until the next month. Earned points stay valid.',
                null,
                SIM_CTX,
              )
            }}
          </p>
        </div>

        <div
          v-if="simLoading && !simSummary"
          class="h-20 animate-pulse rounded-6 bg-surface-gray-2"
        />
        <p v-else-if="simError" role="alert" class="text-sm text-ink-red-7">
          {{ simError }}
        </p>
        <div
          v-else-if="simSummary"
          class="space-y-2 rounded-6 bg-surface-gray-1 p-3"
          data-testid="fidelidad-sim-resultado"
        >
          <div class="grid grid-cols-3 gap-2">
            <div>
              <p class="text-xs text-ink-gray-6">
                {{ __('Estimated monthly cost', null, SIM_CTX) }}
              </p>
              <p
                class="num text-base font-semibold"
                :class="
                  simSummary.overCap ? 'text-ink-amber-9' : 'text-ink-gray-9'
                "
              >
                {{ simSummary.costLabel }}
              </p>
            </div>
            <div>
              <p class="text-xs text-ink-gray-6">
                {{ __('Share of sales', null, SIM_CTX) }}
              </p>
              <p class="num text-base font-semibold text-ink-gray-9">
                {{ simSummary.salesShare }}
              </p>
            </div>
            <div>
              <p class="text-xs text-ink-gray-6">
                {{ __('Monthly points', null, SIM_CTX) }}
              </p>
              <p class="num text-base font-semibold text-ink-gray-9">
                {{ simSummary.points }}
              </p>
            </div>
          </div>
          <p
            v-if="simSummary.overCap"
            class="rounded-6 bg-surface-amber-1 px-3 py-2 text-sm text-ink-amber-9"
            data-testid="fidelidad-sim-dia"
          >
            {{
              __(
                'At this pace it reaches your cap around day {0} of the month.',
                [simSummary.capDay],
                SIM_CTX,
              )
            }}
          </p>
        </div>

        <p v-if="!canEdit" class="text-sm text-ink-gray-6" role="note">
          {{
            __(
              'An accounts manager or system manager can change the monthly cap.',
              null,
              SIM_CTX,
            )
          }}
        </p>
        <p v-if="saveError" role="alert" class="text-sm text-ink-red-7">
          {{ saveError }}
        </p>
      </div>
      <template v-if="canEdit" #actions>
        <div class="flex flex-wrap items-center justify-end gap-2">
          <button
            v-if="summary?.active"
            type="button"
            class="press min-h-11 rounded-full bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-3"
            :disabled="saving"
            data-testid="fidelidad-tope-quitar"
            @click="saveCap(0)"
          >
            {{ __('Remove cap', null, SIM_CTX) }}
          </button>
          <button
            type="button"
            :class="BTN.filled"
            class="press"
            :disabled="saving"
            data-testid="fidelidad-tope-guardar"
            @click="saveCap(capInput)"
          >
            {{ __('Save monthly cap', null, SIM_CTX) }}
          </button>
        </div>
      </template>
    </BottomSheet>
  </section>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { toast } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { errorText } from '@/documentos/api'
import { fidelidadApi } from '@/composables/fidelidad'
import { tenantCurrency } from '@/utils/tenantFormat'
import { SIM_CTX, capSummary, programSimulationSummary } from './simulador'

const props = defineProps({
  company: { type: String, default: '' },
  currency: { type: String, default: tenantCurrency },
  program: { type: Object, default: null },
})

const status = ref(null)
const error = ref('')
const mounted = ref(false)
const sheetOpen = ref(false)
const participation = ref(45)
const capInput = ref(0)
const sim = ref(null)
const simLoading = ref(false)
const simError = ref('')
const saving = ref(false)
const saveError = ref('')

const summary = computed(() => capSummary(status.value, props.currency))
const canEdit = computed(() => Boolean(status.value?.can_edit))
const simSummary = computed(() =>
  programSimulationSummary(
    sim.value,
    Number(capInput.value) || 0,
    props.currency,
  ),
)

let loadSeq = 0
async function loadStatus() {
  const mine = ++loadSeq
  error.value = ''
  try {
    const out = await fidelidadApi('como_va_el_programa', {
      company: props.company || '',
    })
    if (mine === loadSeq) status.value = out || null
  } catch (failure) {
    if (mine === loadSeq) error.value = errorText(failure)
  }
}
watch(() => props.company, loadStatus, { immediate: true })

let simSeq = 0
async function runSimulation() {
  const perPoint = Number(props.program?.collection_factor) || 0
  const worth = Number(props.program?.conversion_factor) || 0
  if (perPoint <= 0 || worth <= 0) return
  const mine = ++simSeq
  simLoading.value = true
  simError.value = ''
  try {
    const out = await fidelidadApi('simular_programa', {
      por_punto: perPoint,
      vale: worth,
      tope_al_mes: Math.max(0, Number(capInput.value) || 0),
      entran: participation.value / 100,
      company: props.company || '',
    })
    if (mine === simSeq) sim.value = out || null
  } catch (failure) {
    if (mine === simSeq) simError.value = errorText(failure)
  } finally {
    if (mine === simSeq) simLoading.value = false
  }
}
const debouncedSimulate = useDebounceFn(runSimulation, 250)

function openSheet() {
  mounted.value = true
  capInput.value = Number(status.value?.tope) || 0
  saveError.value = ''
  sheetOpen.value = true
  runSimulation()
}
function closeSheet() {
  if (!saving.value) sheetOpen.value = false
}

watch([participation, capInput], () => {
  if (sheetOpen.value) debouncedSimulate()
})

async function saveCap(value) {
  saving.value = true
  saveError.value = ''
  try {
    const next = Math.max(0, Number(value) || 0)
    const out = await fidelidadApi('guardar_tope', {
      tope_al_mes: next,
      company: props.company || '',
    })
    status.value = out || status.value
    capInput.value = Number(out?.tope ?? next)
    toast.success(
      next > 0
        ? __('Monthly cap saved.', null, SIM_CTX)
        : __('Monthly cap removed.', null, SIM_CTX),
    )
    sheetOpen.value = false
  } catch (failure) {
    saveError.value = errorText(failure)
  } finally {
    saving.value = false
  }
}
</script>
