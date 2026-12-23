<template>
  <!-- An inspection in a few taps: the product (picked or scanned), how it came
       out, when it was checked and against which document. It stays a draft. -->
  <BottomSheet
    :open="open"
    :title="__('New inspection', null, CTX)"
    data-draft-sheet
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="flex flex-col gap-3">
      <p
        v-if="error"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-draft-error
      >
        {{ error }}
      </p>
      <div class="flex items-center gap-2">
        <CampoRegistro
          v-model="form.item_code"
          class="min-w-0 flex-1"
          doctype="Item"
          autofocus
          :shown="itemName"
          :filters="{ disabled: 0, is_stock_item: 1 }"
          :label="__('Product', null, CTX)"
          data-draft-item
        />
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full bg-surface-gray-3 text-ink-gray-8"
          :aria-label="__('Scan the product', null, CTX)"
          :title="__('Scan the product', null, CTX)"
          data-draft-scan
          @pointerenter="loadScanSheet"
          @click="scan"
        >
          <span class="lucide-scan-barcode size-5" aria-hidden="true" />
        </button>
      </div>
      <Segmented
        v-model="form.status"
        :options="[
          { value: 'Accepted', label: __('Approved', null, CTX) },
          { value: 'Rejected', label: __('Rejected', null, CTX) },
        ]"
        :label="__('Result', null, CTX)"
        data-draft-status
      />
      <!-- A rejection says why at once; notes on what passed can wait. -->
      <Field
        v-model="form.remarks"
        :class="form.status === 'Rejected' ? '' : 'order-last'"
        type="textarea"
        :rows="2"
        :label="
          form.status === 'Rejected'
            ? __('What is wrong with it', null, CTX)
            : __('Notes', null, CTX)
        "
        data-draft-remarks
      />
      <ChipGroup
        :model-value="form.inspection_type"
        :label="__('When it was checked', null, CTX)"
        :options="stages"
        :allow-empty="false"
        testid="etapa-nueva"
        @update:model-value="setStage"
      />
      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Field
          :model-value="form.reference_type"
          type="select"
          :label="__('Against which document', null, CTX)"
          :options="referencesFor(form.inspection_type)"
          data-draft-ref-type
          @update:model-value="setReference"
        />
        <CampoRegistro
          :key="form.reference_type"
          v-model="form.reference_name"
          :doctype="form.reference_type"
          :filters="referenceFilters"
          :label="__('Its number', null, CTX)"
          data-draft-ref-name
        />
      </div>
      <CampoRegistro
        v-if="lots"
        v-model="form.batch_no"
        doctype="Batch"
        :filters="form.item_code ? { item: form.item_code } : {}"
        :label="__('Lot, if it has one', null, CTX)"
        data-draft-batch
      />
    </div>
    <template #actions>
      <Button
        :label="__('Cancel', null, CTX)"
        variant="ghost"
        size="lg"
        class="min-h-11 w-full"
        @click="emit('update:open', false)"
      />
      <Button
        :label="missing || __('Save as a draft', null, CTX)"
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :disabled="!!missing"
        data-submit-draft
        @click="save"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  ChipGroup,
  Field,
  Segmented,
} from '@/components/ui'
import { loadScanSheet, openScan } from '@/components/escaneo/scanDoor'
import { errorText } from '@/utils/errorText'
import CampoRegistro from './CampoRegistro.vue'
import { CTX, recordTo } from './profundo'
import { linesOf, referencesFor, stageWords } from './calidad'

const props = defineProps({
  open: { type: Boolean, default: false },
  /** What it opens with: { item_code, batch_no }. */
  prefill: { type: Object, default: () => ({}) },
  /** The shop works with lots, and makes things. */
  lots: { type: Boolean, default: true },
  makes: { type: Boolean, default: true },
})
const emit = defineEmits(['update:open', 'saving', 'saved', 'refused'])
const router = useRouter()

const error = ref('')
const form = reactive({
  item_code: '',
  status: 'Accepted',
  inspection_type: 'Incoming',
  reference_type: 'Purchase Receipt',
  reference_name: '',
  batch_no: '',
  remarks: '',
})
// The product reads by its name; its key is what is saved.
const itemName = ref('')
watch(
  () => form.item_code,
  async (code) => {
    itemName.value =
      code && code === props.prefill.item_code
        ? props.prefill.item_name || ''
        : ''
    if (!code || itemName.value) return
    const found = await call('frappe.client.get_value', {
      doctype: 'Item',
      filters: { name: code },
      fieldname: 'item_name',
    }).catch(() => null)
    if (form.item_code === code) itemName.value = found?.item_name || ''
  },
)
const stages = computed(() =>
  stageWords().filter((one) => props.makes || one.value !== 'In Process'),
)
const referenceFilters = computed(() => {
  const lines = linesOf(form.reference_type)
  const open = [[form.reference_type, 'docstatus', '<', 2]]
  return lines && form.item_code
    ? [...open, [lines, 'item_code', '=', form.item_code]]
    : open
})
// The document is part of an inspection: ERPNext refuses one without it.
const missing = computed(() => {
  if (!form.item_code) return __('Choose the product', null, CTX)
  if (!form.reference_name) return __('Choose the document', null, CTX)
  return ''
})

function setReference(doctype) {
  form.reference_type = doctype
  form.reference_name = ''
}
function setStage(stage) {
  form.inspection_type = stage
  setReference(referencesFor(stage)[0].value)
}

let sent = false
watch(
  () => props.open,
  (open) => {
    if (open && !sent) {
      error.value = ''
      setStage('Incoming')
      Object.assign(form, {
        item_code: props.prefill.item_code || '',
        batch_no: props.prefill.batch_no || '',
        status: 'Accepted',
        remarks: '',
      })
    }
    sent = false
  },
  { immediate: true },
)

function scan() {
  openScan({
    doctype: 'Quality Inspection',
    onItem: (item) => {
      if (item?.item_code) form.item_code = item.item_code
    },
  })
}

// The list shows it at the tap; a refusal opens the sheet again as it was.
async function save() {
  if (missing.value) return
  const draft = { ...form, remarks: form.remarks.trim() }
  error.value = ''
  emit('saving', { ...draft, item_name: itemName.value })
  emit('update:open', false)
  try {
    const answer = await call(
      'doco.workspaces.calidad_lotes.registrar_inspeccion_borrador',
      draft,
    )
    emit('saved', answer)
    const to = recordTo('Quality Inspection', answer.name)
    toast.success(
      __('Inspection in draft', null, CTX),
      to
        ? {
            action: {
              label: __('Open', null, CTX),
              onClick: () => router.push(to),
            },
          }
        : undefined,
    )
  } catch (failure) {
    emit('refused')
    const reason = errorText(failure, __('It was not saved.', null, CTX))
    if (props.open) {
      toast.error(reason)
      return
    }
    sent = true
    error.value = reason
    emit('update:open', true)
  }
}
</script>
