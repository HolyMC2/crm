<template>
  <!-- The shop's discount rules: what each takes off, on what, and for whom.
       A rule opens its record, where it is turned on, changed or ended. -->
  <div class="space-y-3" data-precios-reglas>
    <EmptyState
      v-if="problem && !data"
      role="alert"
      state="error"
      :title="__('The discounts did not load', null, 'Ventas recurrentes')"
      :message="problem"
      :action="__('Try again', null, 'Ventas recurrentes')"
      @action="load"
    />
    <EmptyState
      v-else-if="!data"
      state="loading"
      :title="__('Loading discounts…', null, 'Ventas recurrentes')"
    />
    <EmptyState
      v-else-if="!rules.length"
      :title="__('No discounts yet', null, 'Ventas recurrentes')"
      :message="
        __(
          'A lower price by quantity or for a kind of customer goes here.',
          null,
          'Ventas recurrentes',
        )
      "
      :action="
        data.permissions?.can_create_rule
          ? __('New discount', null, 'Ventas recurrentes')
          : ''
      "
      @action="openNew"
    />
    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <FilterChips
          class="-mx-4 min-w-0 flex-1"
          :model-value="state"
          :chips="stateChips"
          :label="__('Discounts', null, 'Ventas recurrentes')"
          @update:model-value="(value) => (state = value || '')"
        />
        <Button
          v-if="data.permissions?.can_create_rule && !phone"
          icon-left="lucide-plus"
          :label="__('New discount', null, 'Ventas recurrentes')"
          data-regla-nueva
          @click="openNew"
        />
      </div>
      <EmptyState
        v-if="!shown.length"
        :title="__('Nothing here', null, 'Ventas recurrentes')"
        :action="state ? __('See all', null, 'Ventas recurrentes') : ''"
        @action="state = ''"
      />
      <ListGroup v-else tag="ul">
        <li v-for="rule in shown.slice(0, visible)" :key="rule.name">
          <ListRow
            :title="rule.title"
            :meta="worth(rule, data.currency)"
            :to="documentRoute('Pricing Rule', rule.name, { boot: shellBoot })"
            :data-rule="rule.name"
          >
            <template #subtitle>
              <span class="block truncate">{{ target(rule) }}</span>
              <span v-if="terms(rule)" class="block truncate">{{
                terms(rule)
              }}</span>
            </template>
            <template #trailing>
              <span
                class="text-sm"
                :class="
                  rule.status_key === 'active'
                    ? 'text-ink-green-8'
                    : 'text-ink-gray-6'
                "
                >{{ stateWord(rule.status_key) }}</span
              >
            </template>
          </ListRow>
        </li>
      </ListGroup>
      <div v-if="shown.length > visible" class="flex justify-center">
        <Button
          :label="
            __('See {0} more', [shown.length - visible], 'Ventas recurrentes')
          "
          @click="visible += STEP"
        />
      </div>
    </template>
    <Fab
      v-if="data?.permissions?.can_create_rule && rules.length && phone"
      :label="__('New discount', null, 'Ventas recurrentes')"
      data-regla-nueva
      @click="openNew"
    />
    <ReglaSheet
      v-if="used"
      v-model:open="sheetOpen"
      :problem="saveProblem"
      @save="save"
    />
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import {
  Button,
  EmptyState,
  Fab,
  FilterChips,
  ListGroup,
  ListRow,
} from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import { useLiveList } from '@/composables/liveList'
import { shellBoot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { errorText } from '@/utils/errorText'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import { chips, stateWord, target, terms, worth } from './reglas'

const ReglaSheet = defineAsyncComponent(() => import('./ReglaSheet.vue'))

const props = defineProps({
  search: { type: String, default: '' },
  /** The company whose rules show; '' is the worker's own. */
  company: { type: String, default: '' },
})
const emit = defineEmits(['companies'])
const API = 'doco.workspaces.ventas_precios_ciclo.'
const STEP = 30

const data = ref(null)
const problem = ref('')
const state = ref('')
const visible = ref(STEP)

const rules = computed(() => data.value?.pricing_rules || [])
const stateChips = computed(() => chips(rules.value, state.value))
const shown = computed(() =>
  rules.value.filter(
    (rule) =>
      (!state.value || rule.status_key === state.value) &&
      matchTokens(
        props.search,
        rule.title,
        rule.item_or_group,
        ...(rule.target_names || []),
        rule.customer,
        rule.customer_group,
      ),
  ),
)
watch([state, () => props.search], () => (visible.value = STEP))

let ticket = 0
async function load() {
  const mine = ++ticket
  problem.value = ''
  try {
    const got = await call(
      `${API}listar_listas_y_reglas_precio`,
      props.company ? { company: props.company } : {},
    )
    if (mine !== ticket) return
    data.value = got
    emit('companies', {
      list: got?.companies || [],
      company: got?.company || '',
    })
  } catch (error) {
    if (mine !== ticket) return
    problem.value = errorText(
      error,
      __('The server did not answer.', null, 'Ventas recurrentes'),
    )
    if (data.value) toast.error(problem.value)
  }
}
watch(
  () => props.company,
  (value) => {
    if (value && value !== data.value?.company) load()
  },
)
useLiveList(
  () => (data.value ? 'Pricing Rule' : ''),
  () => load(),
)

const used = ref(false)
const sheetOpen = ref(false)
const saveProblem = ref('')
function openNew() {
  saveProblem.value = ''
  used.value = true
  sheetOpen.value = true
}
// It is saved off: nothing changes at the till until someone turns it on.
async function save(rule) {
  sheetOpen.value = false
  saveProblem.value = ''
  const saving = toast.success(
    __('Saving «{0}»…', [rule.titulo], 'Ventas recurrentes'),
  )
  try {
    await call(`${API}guardar_regla_precio_borrador`, {
      ...rule,
      company: data.value?.company || '',
    })
    toast.dismiss(saving)
    toast.success(
      __(
        '«{0}» saved. Turn it on when you are ready.',
        [rule.titulo],
        'Ventas recurrentes',
      ),
    )
    load()
  } catch (error) {
    toast.dismiss(saving)
    saveProblem.value = errorText(
      error,
      __('The discount was not saved. Try again.', null, 'Ventas recurrentes'),
    )
    sheetOpen.value = true
  }
}

onMounted(load)
</script>
