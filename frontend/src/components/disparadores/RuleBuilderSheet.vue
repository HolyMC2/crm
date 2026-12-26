<template>
  <BottomSheet
    v-model:open="open"
    :title="isEditing ? __('Edit rule') : __('New rule')"
    :subtitle="subtitle"
    :dismissible="!saving"
    fullscreenable
  >
    <div class="space-y-4 pb-2">
      <Segmented
        v-model="step"
        :options="stepOptions"
        :label="__('Rule step')"
        fit="content"
      />

      <!-- Live 7-day dry-run preview badge before saving -->
      <section
        class="space-y-2 rounded-6 bg-[var(--muelle-surface-container-low)] p-3"
        aria-live="polite"
        data-dry-run-preview
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex min-w-0 flex-1 items-center gap-2">
            <span
              class="lucide-sparkles size-4 flex-none text-[var(--muelle-on-surface-variant)]"
              aria-hidden="true"
            />
            <p class="min-w-0 break-words text-sm font-medium text-ink-gray-9">
              <template v-if="previewLoading">
                {{ __('Testing against the last 7 days…') }}
              </template>
              <template v-else-if="previewError">
                {{ previewError }}
              </template>
              <template v-else-if="preview">
                {{ dryRunBadge }}
              </template>
              <template v-else>
                {{ __('Preview how often it would have fired this week') }}
              </template>
            </p>
          </div>
          <Button
            variant="subtle"
            size="md"
            class="min-h-11"
            :label="__('Test now')"
            :loading="previewLoading"
            data-dry-run-refresh
            @click="runPreview"
          />
        </div>

        <ul
          v-if="preview?.samples?.length"
          class="space-y-1.5 border-t border-outline-gray-1 pt-2"
          data-dry-run-samples
        >
          <li
            v-for="sample in preview.samples"
            :key="`${sample.doctype}:${sample.name}`"
            class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm"
          >
            <span class="min-w-0 break-words font-medium text-ink-gray-9">
              {{ sample.title || sample.party || sample.name }}
            </span>
            <span
              class="flex flex-none items-center gap-2 tabular-nums text-ink-gray-6"
            >
              <span
                v-if="sample.amount !== null && sample.amount !== undefined"
              >
                {{ formatSampleAmount(sample.amount, sample.currency) }}
              </span>
              <span v-if="sample.date">{{
                formatSampleDate(sample.date)
              }}</span>
            </span>
          </li>
        </ul>
      </section>

      <!-- Step 1: Cuándo -->
      <section
        v-show="step === 'cuando'"
        class="space-y-3"
        data-step-panel="cuando"
      >
        <Field
          v-model="draft.label"
          :label="__('Rule name')"
          :placeholder="__('For example: Big sale alert')"
          required
          data-rule-label
        />
        <Field
          v-model="draft.evento_clave"
          type="select"
          :label="__('When this happens')"
          :options="eventSelectOptions"
          required
          data-rule-event
        />
        <div class="flex justify-end">
          <Button
            variant="subtle"
            size="lg"
            class="min-h-11"
            :label="__('Next: If it matches')"
            @click="step = 'si'"
          />
        </div>
      </section>

      <!-- Step 2: Si cumple -->
      <section
        v-if="mountedSteps.si"
        v-show="step === 'si'"
        class="space-y-3"
        data-step-panel="si"
      >
        <div
          v-if="!draft.condiciones.length"
          class="rounded-6 bg-[var(--muelle-surface-container-low)] p-3 text-sm text-ink-gray-7"
        >
          {{ __('No filters: runs every time this event happens.') }}
        </div>

        <ul v-else class="space-y-2.5">
          <li
            v-for="(cond, index) in draft.condiciones"
            :key="index"
            class="space-y-2 rounded-6 bg-[var(--muelle-surface-container-low)] p-3"
            data-condition-row
          >
            <div class="flex items-center justify-between gap-2">
              <span
                class="text-xs font-medium text-[var(--muelle-on-surface-variant)]"
              >
                {{ __('Condition {0}', [index + 1]) }}
              </span>
              <button
                type="button"
                class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
                :aria-label="__('Remove condition')"
                @click="removeCondition(index)"
              >
                <span class="lucide-x size-4" aria-hidden="true" />
              </button>
            </div>
            <div class="grid gap-2 sm:grid-cols-2">
              <Field
                v-model="cond.field"
                type="select"
                :label="__('Field')"
                :options="fieldSelectOptions"
              />
              <Field
                v-model="cond.op"
                type="select"
                :label="__('Condition')"
                :options="operatorOptions"
              />
            </div>
            <Field
              v-if="cond.op !== 'empty' && cond.op !== 'not_empty'"
              v-model="cond.value"
              :type="fieldInputType(cond.field)"
              :currency="
                fieldInputType(cond.field) === 'money' ? shopCurrency : ''
              "
              :label="__('Value')"
              :placeholder="__('Write the value')"
            />
          </li>
        </ul>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="subtle"
            size="lg"
            class="min-h-11"
            icon-left="lucide-plus"
            :label="__('Add condition')"
            :disabled="draft.condiciones.length >= 10"
            data-add-condition
            @click="addCondition"
          />
          <Button
            variant="subtle"
            size="lg"
            class="min-h-11"
            :label="__('Next: What it does')"
            @click="step = 'haz'"
          />
        </div>
      </section>

      <!-- Step 3: Qué hace -->
      <section
        v-if="mountedSteps.haz"
        v-show="step === 'haz'"
        class="space-y-3"
        data-step-panel="haz"
      >
        <ul class="space-y-3">
          <li
            v-for="(action, index) in draft.acciones"
            :key="index"
            class="space-y-2.5 rounded-6 bg-[var(--muelle-surface-container-low)] p-3"
            data-action-row
          >
            <div class="flex items-center justify-between gap-2">
              <span
                class="text-xs font-medium text-[var(--muelle-on-surface-variant)]"
              >
                {{ __('Action {0}', [index + 1]) }}
              </span>
              <button
                v-if="draft.acciones.length > 1"
                type="button"
                class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
                :aria-label="__('Remove action')"
                @click="removeAction(index)"
              >
                <span class="lucide-x size-4" aria-hidden="true" />
              </button>
            </div>

            <Field
              :model-value="action.tool"
              type="select"
              :label="__('Action')"
              :options="actionSelectOptions"
              data-action-tool
              @update:model-value="(val) => onActionToolChange(index, val)"
            />

            <p
              v-if="actionMetaByTool[action.tool]?.description"
              class="break-words text-sm text-ink-gray-7"
            >
              {{ actionMetaByTool[action.tool].description }}
            </p>

            <div
              v-for="param in actionMetaByTool[action.tool]?.params || []"
              :key="param.key"
              class="space-y-1.5"
            >
              <Field
                v-if="param.key === 'destino' && webhookOptions.length"
                v-model="action.params[param.key]"
                type="select"
                :label="param.label"
                :options="webhookOptions"
              />
              <Field
                v-else-if="param.type === 'select'"
                v-model="action.params[param.key]"
                type="select"
                :label="param.label"
                :options="
                  actionParamOptionsByKey[`${action.tool}:${param.key}`] || []
                "
              />
              <Field
                v-else
                v-model="action.params[param.key]"
                :type="param.type === 'textarea' ? 'textarea' : 'text'"
                :label="param.label"
                :rows="2"
              />
              <div
                v-if="
                  param.type === 'textarea' ||
                  param.key === 'titulo' ||
                  param.key === 'resumen'
                "
                class="flex flex-wrap items-center gap-1.5"
              >
                <span class="text-xs text-ink-gray-6">{{
                  __('Insert data:')
                }}</span>
                <button
                  v-for="field in quickInsertFields"
                  :key="field.key"
                  type="button"
                  class="press inline-flex min-h-9 items-center rounded-full bg-[var(--muelle-secondary-container)] px-3 text-xs font-medium text-[var(--muelle-on-secondary-container)]"
                  @click="insertToken(index, param.key, field.key)"
                >
                  + {{ field.label }}
                </button>
              </div>
            </div>
          </li>
        </ul>

        <Button
          variant="subtle"
          size="lg"
          class="min-h-11"
          icon-left="lucide-plus"
          :label="__('Add action')"
          :disabled="draft.acciones.length >= 5"
          @click="addAction"
        />

        <!-- Money / outbound safety pill & execution mode -->
        <div
          class="space-y-3 rounded-6 p-3"
          :class="
            moneyOrOutbound
              ? 'bg-[var(--muelle-status-orange-bg)] text-[var(--muelle-status-orange-ink)]'
              : 'bg-[var(--muelle-surface-container-low)] text-ink-gray-9'
          "
          data-safety-panel
        >
          <div class="flex flex-wrap items-center gap-2">
            <StatusChip
              :label="
                effectiveMode === MODE_APPROVAL_CARD
                  ? __('Proposes approval card')
                  : __('Automatic · up to {0}/day', [clampedCap])
              "
              :tone="effectiveMode === MODE_APPROVAL_CARD ? 'warning' : 'info'"
              data-safety-pill
            />
          </div>
          <p class="break-words text-sm">
            <template
              v-if="moneyOrOutbound && effectiveMode === MODE_APPROVAL_CARD"
            >
              {{
                __(
                  'This action touches money or sends outside. It creates a card in Review before running.',
                )
              }}
            </template>
            <template v-else-if="moneyOrOutbound">
              {{
                __(
                  'Automatic execution enabled for an external or money action, capped at {0} times per day.',
                  [clampedCap],
                )
              }}
            </template>
            <template v-else>
              {{
                __('Runs internally for your team up to {0} times per day.', [
                  clampedCap,
                ])
              }}
            </template>
          </p>

          <Switch
            v-if="moneyOrOutbound"
            v-model="autoAllowed"
            :label="__('Allow automatic execution')"
            :description="__('Requires a daily limit between 1 and 200.')"
            data-auto-toggle
          />
          <Field
            v-else
            v-model="draft.modo_ejecucion"
            type="select"
            :label="__('Execution mode')"
            :options="modeOptions"
          />

          <Field
            v-model="draft.tope_diario"
            type="number"
            :label="__('Daily limit (1 to 200)')"
            min="1"
            max="200"
            data-daily-cap
          />
        </div>
      </section>

      <p v-if="formError" role="alert" class="text-sm text-ink-red-7">
        {{ formError }}
      </p>
    </div>

    <template #actions>
      <Button
        variant="solid"
        size="lg"
        class="min-h-12 w-full"
        :label="__('Save rule')"
        :loading="saving"
        data-save-rule
        @click="submit"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  BottomSheet,
  Button,
  Field,
  Segmented,
  StatusChip,
  Switch,
} from '@/components/ui'
import { tenantCurrency } from '@/utils/tenantFormat'
import {
  MODE_APPROVAL_CARD,
  MODE_AUTO,
  buildRuleDraft,
  clampDailyCap,
  dryRunRule,
  dryRunSummaryText,
  effectiveExecutionMode,
  errorText,
  eventMetaFor,
  formatSampleAmount,
  formatSampleDate,
  hasMoneyOrOutboundAction,
  serializeRuleSpec,
} from './reglasApi'

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  initial: { type: Object, default: null },
  catalog: { type: Object, required: true },
  saving: Boolean,
})

const emit = defineEmits(['save'])

const step = ref('cuando')
const mountedSteps = reactive({ cuando: true, si: false, haz: false })
const draft = ref(buildRuleDraft(props.initial, props.catalog))
const preview = ref(null)
const previewLoading = ref(false)
const previewError = ref('')
const formError = ref('')
let previewTimer = null
let prewarmHandle = null
let previewSeq = 0

const shopCurrency = computed(() => tenantCurrency())
const isEditing = computed(() => Boolean(draft.value?.name))
const subtitle = computed(
  () => eventMetaFor(draft.value.evento_clave, props.catalog)?.label || '',
)

const stepOptions = computed(() => [
  { value: 'cuando', label: __('When') },
  { value: 'si', label: __('If it matches') },
  { value: 'haz', label: __('What it does') },
])

const eventSelectOptions = computed(() =>
  (props.catalog?.events || []).map((ev) => ({
    value: ev.key,
    label: ev.label,
  })),
)

const currentEventFields = computed(
  () => eventMetaFor(draft.value.evento_clave, props.catalog)?.fields || [],
)

const quickInsertFields = computed(() => currentEventFields.value.slice(0, 5))

const actionMetaByTool = computed(() => {
  const out = {}
  for (const action of props.catalog?.actions || []) {
    if (action?.tool) out[action.tool] = action
  }
  return out
})

const actionParamOptionsByKey = computed(() => {
  const out = {}
  for (const action of props.catalog?.actions || []) {
    for (const param of action?.params || []) {
      if (param?.type !== 'select') continue
      out[`${action.tool}:${param.key}`] = (param.options || []).map((v) => ({
        value: v,
        label: priorityLabel(v),
      }))
    }
  }
  return out
})

const fieldSelectOptions = computed(() =>
  currentEventFields.value.map((f) => ({
    value: f.key,
    label: f.custom ? `${f.label} (${__('Own field')})` : f.label,
  })),
)

const operatorOptions = computed(() =>
  (props.catalog?.operators || []).map((op) => ({
    value: op.value,
    label: op.label,
  })),
)

const actionSelectOptions = computed(() =>
  (props.catalog?.actions || []).map((a) => ({
    value: a.tool,
    label: a.label,
  })),
)

const webhookOptions = computed(() =>
  (props.catalog?.webhooks || []).map((w) => ({
    value: w.url || w.name,
    label: w.label || w.url,
  })),
)

const modeOptions = computed(() => [
  { value: MODE_AUTO, label: __('Run automatically') },
  { value: MODE_APPROVAL_CARD, label: __('Propose card in Review') },
])

const moneyOrOutbound = computed(() =>
  hasMoneyOrOutboundAction(draft.value.acciones, props.catalog),
)
const clampedCap = computed(() => clampDailyCap(draft.value.tope_diario))
const effectiveMode = computed(() =>
  effectiveExecutionMode(draft.value, props.catalog),
)

const autoAllowed = computed({
  get: () =>
    Boolean(
      draft.value.confirm_auto && draft.value.modo_ejecucion === MODE_AUTO,
    ),
  set: (value) => {
    draft.value.confirm_auto = Boolean(value)
    draft.value.modo_ejecucion = value ? MODE_AUTO : MODE_APPROVAL_CARD
  },
})

const dryRunBadge = computed(() =>
  preview.value ? dryRunSummaryText(preview.value.match_count, __) : '',
)

function fieldInputType(fieldKey) {
  const field = currentEventFields.value.find((f) => f.key === fieldKey)
  if (!field) return 'text'
  if (field.type === 'money') return 'money'
  if (field.type === 'number') return 'number'
  if (field.type === 'date') return 'date'
  return 'text'
}

function priorityLabel(value) {
  if (value === 'High') return __('High')
  if (value === 'Low') return __('Low')
  return __('Medium')
}

function addCondition() {
  const defaultField = currentEventFields.value[0]?.key || 'amount'
  draft.value.condiciones.push({ field: defaultField, op: '>', value: '' })
}

function removeCondition(index) {
  draft.value.condiciones.splice(index, 1)
  schedulePreview()
}

function addAction() {
  const firstTool = props.catalog?.actions?.[0]?.tool || 'avisar_equipo'
  draft.value.acciones.push({ tool: firstTool, params: {} })
}

function removeAction(index) {
  draft.value.acciones.splice(index, 1)
}

function onActionToolChange(index, tool) {
  draft.value.acciones[index] = { tool, params: {} }
  if (hasMoneyOrOutboundAction(draft.value.acciones, props.catalog)) {
    draft.value.confirm_auto = false
    draft.value.modo_ejecucion = MODE_APPROVAL_CARD
  }
}

function insertToken(actionIndex, paramKey, fieldKey) {
  const action = draft.value.acciones[actionIndex]
  if (!action) return
  const current = String(action.params[paramKey] || '')
  const token = `{{${fieldKey}}}`
  action.params[paramKey] = current ? `${current} ${token}` : token
}

function clearPreviewTimer() {
  if (previewTimer) {
    clearTimeout(previewTimer)
    previewTimer = null
  }
}

async function runPreview() {
  clearPreviewTimer()
  const spec = serializeRuleSpec(
    {
      ...draft.value,
      label: draft.value.label || __('Preview'),
    },
    props.catalog,
  )
  if (!spec.evento_clave || !spec.acciones.length) return
  const seq = ++previewSeq
  previewLoading.value = true
  previewError.value = ''
  try {
    const res = await dryRunRule(spec, 7)
    if (seq === previewSeq) preview.value = res
  } catch (failure) {
    if (seq === previewSeq) {
      previewError.value = errorText(
        failure,
        __('Could not run the 7-day preview.'),
      )
    }
  } finally {
    if (seq === previewSeq) previewLoading.value = false
  }
}

function schedulePreview() {
  clearPreviewTimer()
  if (!open.value) return
  previewTimer = setTimeout(() => {
    previewTimer = null
    runPreview()
  }, 300)
}

function clearPrewarm() {
  if (prewarmHandle === null) return
  if (typeof cancelAnimationFrame === 'function')
    cancelAnimationFrame(prewarmHandle)
  else clearTimeout(prewarmHandle)
  prewarmHandle = null
}

function schedulePrewarm() {
  clearPrewarm()
  if (mountedSteps.si && mountedSteps.haz) return
  const warm = () => {
    prewarmHandle = null
    if (!open.value) return
    mountedSteps.si = true
    mountedSteps.haz = true
  }
  if (typeof requestAnimationFrame === 'function')
    prewarmHandle = requestAnimationFrame(warm)
  else prewarmHandle = setTimeout(warm, 0)
}

watch(step, (nextStep) => {
  if (nextStep && !mountedSteps[nextStep]) mountedSteps[nextStep] = true
})

watch(
  () => [open.value, props.initial],
  ([isOpen]) => {
    if (!isOpen) {
      clearPreviewTimer()
      clearPrewarm()
      return
    }
    step.value = 'cuando'
    draft.value = buildRuleDraft(props.initial, props.catalog)
    formError.value = ''
    preview.value = null
    previewError.value = ''
    runPreview()
    schedulePrewarm()
  },
  { immediate: true },
)

watch(
  () =>
    open.value
      ? [draft.value.evento_clave, JSON.stringify(draft.value.condiciones)]
      : null,
  (val) => {
    if (val && open.value) schedulePreview()
  },
)

onBeforeUnmount(() => {
  clearPreviewTimer()
  clearPrewarm()
})

function submit() {
  formError.value = ''
  const spec = serializeRuleSpec(draft.value, props.catalog)
  if (!spec.label) {
    formError.value = __('Write a clear name for the rule.')
    step.value = 'cuando'
    return
  }
  if (!spec.acciones.length) {
    formError.value = __('Add at least one action.')
    step.value = 'haz'
    return
  }
  emit('save', spec)
}
</script>
