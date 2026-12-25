<template>
  <div class="p-5 space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-2xl-semibold">{{ __('Sales pipelines') }}</h2>
      <Button
        :label="__('New pipeline')"
        :disabled="saving"
        class="min-h-11"
        @click="newPipeline"
      />
    </div>
    <p class="text-sm text-ink-gray-6">
      {{
        __(
          'Choose stages, probability and access for each sales process. Archive stages to keep historical records readable.',
        )
      }}
    </p>
    <a href="/app/crm-deal-status" class="text-sm underline">{{
      __('Manage stage names and outcomes in the full system')
    }}</a>
    <section
      class="rounded-6 border p-4 space-y-3"
      aria-labelledby="shop-sales-pipeline-title"
    >
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="space-y-1">
          <h3 id="shop-sales-pipeline-title" class="text-base font-semibold">
            {{ __('Shop sales pipeline') }}
          </h3>
          <p class="text-sm text-ink-gray-6">
            {{
              __(
                'Use the six sales stages (Nuevo, Contactado, Cotizado, Negociación, Ganado, Perdido) as default for new deals, and move existing deals after reviewing the preview.',
              )
            }}
          </p>
        </div>
        <span
          v-if="shopStatus"
          class="text-sm font-medium"
          :class="
            shopStatus.exists && shopStatus.is_default
              ? 'text-ink-green-6'
              : 'text-ink-gray-7'
          "
        >
          {{ shopStatusLabel }}
        </span>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="!shopStatus?.exists || !shopStatus?.is_default"
          variant="solid"
          class="min-h-11"
          :label="
            shopStatus?.exists
              ? __('Set sales pipeline as default')
              : __('Adopt and set as default')
          "
          :loading="adoptingShopSales"
          :disabled="applyingBackfill"
          @click="adoptShopSales"
        />
        <Button
          variant="subtle"
          class="min-h-11"
          :label="__('Preview deal move')"
          :loading="loadingShopPreview"
          :disabled="adoptingShopSales || applyingBackfill"
          @click="loadShopPreview"
        />
      </div>
      <div
        v-if="shopError"
        role="alert"
        class="rounded-4 border p-3 text-sm space-y-2"
      >
        <p class="text-ink-red-6">{{ shopError }}</p>
        <p v-if="shopNextStep" class="text-ink-gray-7">{{ shopNextStep }}</p>
        <div class="flex flex-wrap gap-3">
          <a
            v-if="shopStageConflict"
            href="/app/crm-deal-status"
            class="underline text-ink-gray-8"
          >
            {{ __('Manage stage names and outcomes in the full system') }}
          </a>
          <Button
            v-if="backfillReceipt && backfillReceipt.remaining > 0"
            :label="__('Continue remaining batches')"
            :loading="applyingBackfill"
            @click="runBackfillBatches(false)"
          />
        </div>
      </div>
      <div v-if="shopPreview" class="rounded-4 border p-3 text-sm space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="font-medium">
            {{
              __('{0} deals found · {1} ready to move', [
                shopPreview.deals,
                shopPreviewReady,
              ])
            }}
          </p>
          <p v-if="shopPreview.blocked_count" class="text-ink-red-6">
            {{
              __('{0} deals need attention before moving', [
                shopPreview.blocked_count,
              ])
            }}
          </p>
        </div>
        <p
          v-if="shopPreview.expected_from_repair_quotes?.deals"
          class="text-ink-gray-6"
        >
          {{
            __(
              '{0} deals without an amount will take the quoted amount from their repair order.',
              [shopPreview.expected_from_repair_quotes.deals],
            )
          }}
        </p>
        <div v-if="shopPreviewStages.length" class="flex flex-wrap gap-2">
          <span
            v-for="[stage, count] in shopPreviewStages"
            :key="stage"
            class="rounded-4 border px-2 py-1 text-xs text-ink-gray-8"
          >
            {{ stageLabel(stage) }}: {{ count }}
          </span>
        </div>
        <div v-if="shopPreview.mappings?.length" class="space-y-2">
          <p class="font-medium">{{ __('Stage mapping preview') }}</p>
          <ul class="space-y-2">
            <li
              v-for="row in shopPreview.mappings"
              :key="`${row.from}-${row.to}`"
              class="rounded-4 border p-2 space-y-1"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {{ stageLabel(row.from) || __('No stage') }} →
                  <strong>{{ stageLabel(row.to) }}</strong>
                </span>
                <span class="font-medium">
                  {{ __('{0} deals', [row.count]) }}
                </span>
              </div>
              <p v-if="row.lost_reason" class="text-sm text-ink-gray-7">
                {{ __('Lost reason: {0}', [row.lost_reason]) }}
              </p>
              <p
                v-if="sampleLabels(row).length"
                class="text-sm text-ink-gray-7"
              >
                {{ __('Sample deals: {0}', [sampleLabels(row).join(', ')]) }}
              </p>
            </li>
          </ul>
        </div>
        <p class="text-sm text-ink-gray-7">
          {{
            __(
              'Moving deals keeps their names, links, repair orders, stage history and last updated date.',
            )
          }}
        </p>
        <div
          v-if="shopPreview.next_step"
          class="rounded-4 border p-2 space-y-2 text-ink-gray-8"
        >
          <p>{{ shopPreview.next_step }}</p>
          <Button
            v-if="!shopPreview.pipeline_exists"
            variant="solid"
            :label="__('Adopt and set as default')"
            :loading="adoptingShopSales"
            @click="adoptShopSales"
          />
        </div>
        <div
          v-if="shopPreview.pipeline_exists"
          class="flex flex-wrap items-center gap-3 pt-1"
        >
          <Button
            v-if="shopPreviewReady > 0"
            variant="solid"
            class="min-h-11"
            :label="__('Move deals in batches')"
            :loading="applyingBackfill"
            :disabled="adoptingShopSales"
            @click="runBackfillBatches(true)"
          />
          <p v-else class="text-ink-gray-7">
            {{ __('All existing deals are already on the sales pipeline.') }}
          </p>
          <p v-if="batchProgress" role="status" class="text-ink-gray-7">
            {{ batchProgress }}
          </p>
        </div>
      </div>
      <div
        v-if="backfillReceipt"
        role="status"
        class="rounded-4 border p-3 text-sm space-y-2"
      >
        <p class="font-medium text-ink-green-6">
          {{
            __('Move receipt: {0} deals moved in {1} batches', [
              backfillReceipt.moved,
              backfillReceipt.batches,
            ])
          }}
        </p>
        <div v-if="receiptStages.length" class="flex flex-wrap gap-2">
          <span
            v-for="[stage, count] in receiptStages"
            :key="stage"
            class="rounded-4 border px-2 py-1 text-xs text-ink-gray-8"
          >
            {{ stageLabel(stage) }}: {{ count }}
          </span>
        </div>
        <p v-if="backfillReceipt.skipped_blocked" class="text-ink-red-6">
          {{
            __(
              '{0} deals were skipped because they need a valid stage or lost reason.',
              [backfillReceipt.skipped_blocked],
            )
          }}
        </p>
        <p v-if="backfillReceipt.remaining > 0" class="text-ink-gray-7">
          {{ __('{0} deals remaining.', [backfillReceipt.remaining]) }}
        </p>
      </div>
    </section>
    <div class="flex flex-wrap gap-2">
      <Button
        v-for="pipeline in pipelines.data || []"
        :key="pipeline.name"
        :label="
          pipelineLabel(pipeline) +
          (pipeline.archived ? ' · ' + __('Archived') : '')
        "
        :variant="draft?.name === pipeline.name ? 'solid' : 'subtle'"
        :disabled="saving"
        class="min-h-11"
        @click="load(pipeline.name)"
      />
    </div>
    <div v-if="error" role="alert" class="text-sm">
      <p class="text-ink-red-5">{{ error }}</p>
      <Button
        :label="__('Reload settings')"
        class="mt-2 min-h-11"
        :loading="pipelines.loading || editor.loading"
        @click="retryOptions"
      />
    </div>
    <p v-if="loading" role="status">{{ __('Loading pipeline…') }}</p>
    <fieldset
      v-if="draft"
      :disabled="saving || loading"
      class="min-w-0 space-y-5"
    >
      <div class="grid gap-4 sm:grid-cols-2">
        <FormControl
          v-model="draft.pipeline_name"
          :label="__('Pipeline name')"
        />
        <FormControl
          v-model="draft.sales_company"
          :label="__('Company scope (optional)')"
        />
        <Link
          v-model="draft.currency"
          doctype="Currency"
          :label="__('Default currency')"
        />
        <FormControl
          v-model="draft.probability_policy"
          type="select"
          :label="__('Probability policy')"
          :options="[
            { label: __('By stage'), value: 'Stage' },
            { label: __('Manual'), value: 'Manual' },
            { label: __('Keep previous'), value: 'Legacy' },
          ]"
        />
        <FormControl
          v-model="draft.is_default"
          type="checkbox"
          :label="__('Default for this company scope')"
        />
        <FormControl
          v-model="draft.archived"
          type="checkbox"
          :label="__('Archived')"
        />
      </div>
      <p class="text-sm text-ink-gray-6">
        {{
          __(
            "By stage uses each stage's probability. Manual keeps the probability typed on each deal. Keep previous keeps the values deals already had and uses the stage value for new deals without one. Won is 100%; Lost is 0%.",
          )
        }}
      </p>
      <fieldset class="rounded-6 border p-3">
        <legend class="px-1 text-sm font-medium">
          {{ __('Permitted roles — empty allows all CRM sales roles') }}
        </legend>
        <div class="grid gap-2 sm:grid-cols-2">
          <label
            v-for="role in editor.data?.roles || []"
            :key="role"
            class="flex min-h-11 items-center gap-2 text-sm"
          >
            <input
              type="checkbox"
              :checked="draft.roles.some((row) => row.role === role)"
              @change="toggleRole(role, $event.target.checked)"
            />{{ role }}
          </label>
        </div>
      </fieldset>
      <div
        v-for="(stage, index) in draft.stages"
        :key="index"
        class="rounded-6 border p-4 space-y-3"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-medium">
            {{ __('Stage') }} {{ index + 1 }} ·
            {{ stage.outcome || stageType(stage.status) }}
          </h3>
          <div class="flex gap-2">
            <Button
              :label="__('Move up')"
              :disabled="index === 0"
              @click="move(index, -1)"
            />
            <Button
              :label="__('Move down')"
              :disabled="index === draft.stages.length - 1"
              @click="move(index, 1)"
            />
            <Button
              v-if="!stage.persisted"
              :label="__('Remove')"
              @click="draft.stages.splice(index, 1)"
            />
          </div>
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <FormControl
            v-model="stage.status"
            type="select"
            :label="__('Stage')"
            :disabled="stage.persisted"
            :options="[
              { label: __('Select stage'), value: '' },
              ...(editor.data?.stages || []).map((s) => ({
                label: stageLabel(s.name),
                value: s.name,
              })),
            ]"
          />
          <FormControl
            v-model="stage.probability"
            type="number"
            min="0"
            max="100"
            :label="__('Probability (%)')"
          />
          <FormControl
            v-model="stage.archived"
            type="checkbox"
            :label="__('Archived — keep existing records')"
          />
        </div>
        <details>
          <summary class="cursor-pointer py-2 text-sm font-medium">
            {{ __('Stage requirements and transitions') }}
          </summary>
          <div class="grid gap-4 py-3 sm:grid-cols-2">
            <label class="text-sm"
              >{{ __('Required fields') }}
              <select
                multiple
                class="mt-2 block w-full rounded-4 border bg-surface-base p-2"
                :value="splitFields(stage.required_fields)"
                @change="stage.required_fields = values($event).join(', ')"
              >
                <option
                  v-for="field in editor.data?.fields || []"
                  :key="field.name"
                  :value="field.name"
                >
                  {{ __(field.label) }}
                </option>
              </select>
            </label>
            <label class="text-sm"
              >{{ __('Allowed previous stages (empty allows all)') }}
              <select
                multiple
                class="mt-2 block w-full rounded-4 border bg-surface-base p-2"
                :value="splitLines(stage.allowed_from)"
                @change="stage.allowed_from = values($event).join('\n')"
              >
                <option
                  v-for="other in draft.stages.filter((s) => s.status)"
                  :key="other.status"
                  :value="other.status"
                >
                  {{ stageLabel(other.status) }}
                </option>
              </select>
            </label>
            <label class="text-sm"
              >{{
                __('Roles allowed to enter (empty allows all permitted roles)')
              }}
              <select
                multiple
                class="mt-2 block w-full rounded-4 border bg-surface-base p-2"
                :value="splitLines(stage.transition_roles)"
                @change="stage.transition_roles = values($event).join('\n')"
              >
                <option
                  v-for="role in editor.data?.roles || []"
                  :key="role"
                  :value="role"
                >
                  {{ role }}
                </option>
              </select>
            </label>
          </div>
        </details>
      </div>
      <div class="flex flex-wrap gap-3">
        <Button
          :label="__('Add stage')"
          @click="
            draft.stages.push({ status: '', probability: 0, archived: 0 })
          "
        />
        <Button
          variant="solid"
          :label="__('Save pipeline')"
          :loading="saving"
          @click="save"
        />
        <a
          v-if="draft.name"
          class="self-center text-sm underline"
          :href="`/app/crm-pipeline/${encodeURIComponent(draft.name)}`"
          >{{ __('Open in full system') }}</a
        >
      </div>
    </fieldset>
    <details class="border-t pt-4">
      <summary class="cursor-pointer text-sm">
        {{ __('Compatibility mapping preview') }}
      </summary>
      <Button
        class="mt-3"
        :label="__('Preview existing records')"
        @click="preview.submit()"
      />
      <div v-if="preview.data" class="mt-3 text-sm space-y-1">
        <p
          v-for="(count, doctype) in preview.data.records_to_map"
          :key="doctype"
        >
          {{ __(doctype) }}: {{ count }} {{ __('records without a pipeline') }}
        </p>
        <p>
          {{ __('Missing historical stages') }}:
          {{ preview.data.unmapped_statuses.length }}
        </p>
        <p>
          {{
            __(
              'Mapping preserves stages, repair links, activity history and existing values.',
            )
          }}
        </p>
      </div>
    </details>
  </div>
</template>
<script setup>
import { computed, ref } from 'vue'
import {
  useSettingsDraft,
  settingsErrorMessage,
} from '@/composables/settingsSession'
import { Button, FormControl, createResource, call, toast } from 'frappe-ui'
import Link from '@/components/Controls/Link.vue'
import { pipelineLabel, stageLabel } from '@/utils/stageLabel'
import { errorText, isDenied } from '@/utils/errorText'
import {
  emptyReceipt,
  isStageConflictMessage,
  mergeBatchReceipt,
  sampleLabels,
} from '@/utils/shopSalesAdopt'
const draft = ref(null)
const error = ref('')
const saving = ref(false)
const loading = ref(false)
const baseline = ref('null')
const shopStatus = ref(null)
const shopPreview = ref(null)
const shopError = ref('')
const shopNextStep = ref('')
const shopStageConflict = ref(false)
const adoptingShopSales = ref(false)
const loadingShopPreview = ref(false)
const applyingBackfill = ref(false)
const batchProgress = ref('')
const backfillReceipt = ref(null)
let loadVersion = 0
const dirty = computed(() => JSON.stringify(draft.value) !== baseline.value)
const shopStatusLabel = computed(() => {
  if (!shopStatus.value?.exists) return __('Not adopted yet')
  if (shopStatus.value.is_default) return __('Active and default')
  return __('Created, not default')
})
const shopPreviewReady = computed(() => {
  if (!shopPreview.value) return 0
  if (typeof shopPreview.value.ready === 'number')
    return shopPreview.value.ready
  return Math.max(
    0,
    (shopPreview.value.deals || 0) - (shopPreview.value.blocked_count || 0),
  )
})
const shopPreviewStages = computed(() =>
  Object.entries(shopPreview.value?.to_stage || {}).filter(
    ([, count]) => Number(count) > 0,
  ),
)
const receiptStages = computed(() =>
  Object.entries(backfillReceipt.value?.to_stage || {}).filter(
    ([, count]) => Number(count) > 0,
  ),
)
useSettingsDraft({ dirty, pending: saving })
function canReplaceDraft() {
  return (
    !saving.value &&
    (!dirty.value || window.confirm(__('Discard this unsaved pipeline draft?')))
  )
}
function acceptDraft(data) {
  data.stages.forEach((stage) => {
    stage.persisted = true
  })
  draft.value = data
  baseline.value = JSON.stringify(data)
}
function recordShopError(err, fallback) {
  const denied = isDenied(err)
  shopError.value = denied
    ? __(
        'Only the shop owner or system administrator can change this pipeline.',
      )
    : errorText(err, fallback)
  shopStageConflict.value = !denied && isStageConflictMessage(shopError.value)
  shopNextStep.value = denied
    ? __('Ask the shop owner to adopt the sales pipeline from Settings.')
    : shopStageConflict.value
      ? __('Rename the conflicting stage first, then try adopting again.')
      : ''
}
const shopStatusResource = createResource({
  url: 'crm.pipeline.api.get_shop_sales_status',
  auto: true,
  onSuccess: (data) => {
    if (data && typeof data === 'object') shopStatus.value = data
  },
  onError: (e) => {
    if (isDenied(e)) recordShopError(e, '')
  },
})
async function refreshShopStatus() {
  try {
    const data = await call('crm.pipeline.api.get_shop_sales_status')
    if (data && typeof data === 'object') shopStatus.value = data
  } catch (e) {
    recordShopError(
      e,
      __('Could not read the sales pipeline state. Try again.'),
    )
  }
}
async function adoptShopSales() {
  if (adoptingShopSales.value || applyingBackfill.value) return
  adoptingShopSales.value = true
  shopError.value = ''
  shopNextStep.value = ''
  shopStageConflict.value = false
  try {
    const res = await call('crm.pipeline.api.adopt_shop_sales_pipeline', {
      make_default: 1,
    })
    shopStatus.value = {
      pipeline: res.pipeline,
      pipeline_name: res.pipeline_name || 'Ventas',
      exists: true,
      is_default: Boolean(res.is_default),
      archived: false,
      stages: res.stages || [],
    }
    toast.success(__('Sales pipeline adopted as default'))
    await pipelines.reload()
    if (shopPreview.value) await loadShopPreview()
  } catch (e) {
    recordShopError(
      e,
      __(
        'Could not adopt the sales pipeline. Review the stages and try again.',
      ),
    )
  } finally {
    adoptingShopSales.value = false
  }
}
async function loadShopPreview() {
  if (loadingShopPreview.value || applyingBackfill.value) return
  loadingShopPreview.value = true
  shopError.value = ''
  shopNextStep.value = ''
  shopStageConflict.value = false
  try {
    const data = await call('crm.pipeline.api.preview_shop_sales_backfill', {
      samples: 5,
      include_repair_quotes: 1,
    })
    shopPreview.value = data
    shopStatus.value = {
      ...(shopStatus.value || {}),
      pipeline: data.pipeline,
      exists: Boolean(data.pipeline_exists),
      is_default: Boolean(data.pipeline_is_default),
    }
  } catch (e) {
    recordShopError(e, __('Could not load the deal move preview. Try again.'))
  } finally {
    loadingShopPreview.value = false
  }
}
async function runBackfillBatches(askConfirm) {
  if (applyingBackfill.value || adoptingShopSales.value) return
  if (
    askConfirm &&
    !window.confirm(
      __(
        'Move {0} deals onto the Ventas sales pipeline? History and dates stay intact.',
        [shopPreviewReady.value],
      ),
    )
  )
    return
  applyingBackfill.value = true
  shopError.value = ''
  shopNextStep.value = ''
  shopStageConflict.value = false
  if (askConfirm) backfillReceipt.value = emptyReceipt()
  const batchSize = shopPreview.value?.batch_size || 200
  try {
    for (let step = 0; step < 500; step++) {
      const res = await call('crm.pipeline.api.apply_shop_sales_backfill', {
        batch_size: batchSize,
        include_repair_quotes: 1,
      })
      backfillReceipt.value = mergeBatchReceipt(backfillReceipt.value, res)
      if (res.done || !res.moved) break
      batchProgress.value = __('Moved {0} deals ({1} remaining)…', [
        backfillReceipt.value.moved,
        backfillReceipt.value.remaining,
      ])
    }
    batchProgress.value = ''
    toast.success(__('Deals moved to the sales pipeline'))
    await Promise.allSettled([pipelines.reload(), loadShopPreview()])
  } catch (e) {
    batchProgress.value = ''
    recordShopError(
      e,
      __(
        'Moving deals stopped before finishing. Already moved deals were saved; continue when ready.',
      ),
    )
  } finally {
    applyingBackfill.value = false
  }
}
const pipelines = createResource({
  url: 'crm.pipeline.api.get_pipelines',
  params: { include_archived: true },
  auto: true,
  onError: (e) => {
    error.value = settingsErrorMessage(e)
  },
})
const editor = createResource({
  url: 'crm.pipeline.api.get_pipeline_editor_options',
  auto: true,
  onError: (e) => {
    error.value = settingsErrorMessage(e)
  },
})
const preview = createResource({
  url: 'crm.pipeline.api.preview_pipeline_mapping',
  onError: (e) => {
    error.value = settingsErrorMessage(e)
  },
})
async function retryOptions() {
  error.value = ''
  const results = await Promise.allSettled([
    pipelines.reload(),
    editor.reload(),
    shopStatusResource.reload
      ? shopStatusResource.reload()
      : refreshShopStatus(),
  ])
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) error.value = settingsErrorMessage(failed.reason)
}
function newPipeline() {
  if (!canReplaceDraft()) return
  loadVersion += 1
  loading.value = false
  error.value = ''
  draft.value = {
    pipeline_name: '',
    sales_company: '',
    currency: '',
    probability_policy: 'Stage',
    is_default: 0,
    archived: 0,
    roles: [],
    stages: [{ status: '', probability: 0, archived: 0 }],
  }
}
async function load(name) {
  if (!canReplaceDraft()) return
  const version = ++loadVersion
  loading.value = true
  error.value = ''
  try {
    const data = await call('crm.pipeline.api.get_pipeline_settings', { name })
    if (version === loadVersion) acceptDraft(data)
  } catch (e) {
    if (version === loadVersion) error.value = settingsErrorMessage(e)
  } finally {
    if (version === loadVersion) loading.value = false
  }
}
async function save() {
  if (saving.value || loading.value) return
  saving.value = true
  error.value = ''
  try {
    const result = await call('crm.pipeline.api.save_pipeline', {
      data: draft.value,
    })
    acceptDraft(result)
    toast.success(__('Pipeline saved'))
    await pipelines.reload()
  } catch (e) {
    error.value = e.messages?.join(' ') || settingsErrorMessage(e)
  } finally {
    saving.value = false
  }
}
function toggleRole(role, checked) {
  draft.value.roles = draft.value.roles.filter((r) => r.role !== role)
  if (checked) draft.value.roles.push({ role })
}
function move(index, offset) {
  const rows = draft.value.stages
  ;[rows[index], rows[index + offset]] = [rows[index + offset], rows[index]]
}
function stageType(name) {
  return editor.data?.stages?.find((s) => s.name === name)?.type || ''
}
function values(event) {
  return Array.from(event.target.selectedOptions, (option) => option.value)
}
function splitFields(value) {
  return (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}
function splitLines(value) {
  return (value || '').split('\n').filter(Boolean)
}
</script>
