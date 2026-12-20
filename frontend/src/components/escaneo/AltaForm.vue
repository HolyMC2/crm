<template>
  <!-- A code nobody has yet, inside the scan sheet. Who keeps the catalog
       gives it a name (pre-filled from the shop's code list or the shared
       catalog), a group, a unit and its prices; everyone else asks for it to
       be added. The sheet's foot holds the buttons (`form` = formId). -->
  <div class="flex flex-col gap-3" data-scan-alta>
    <div>
      <p class="font-mono text-base text-ink-gray-9" data-scan-alta-code>
        {{ prefill.barcode }}
      </p>
      <p class="text-sm text-ink-gray-6" data-scan-alta-source>
        {{ sourceLine }}
      </p>
    </div>

    <form
      v-if="prefill.can_create"
      :id="formId"
      class="flex flex-col gap-3"
      @submit.prevent="create"
    >
      <FormControl
        v-model="name"
        type="text"
        autocomplete="off"
        class="[&_input]:min-h-11 sm:[&_input]:min-h-8"
        :label="__('Name', null, CTX)"
        :placeholder="__('What it is called on the shelf', null, CTX)"
        data-scan-alta-name
      />
      <div class="grid grid-cols-2 gap-3">
        <FormControl
          v-model="group"
          type="select"
          class="min-w-0 [&_select]:min-h-11 sm:[&_select]:min-h-8"
          :label="__('Group', null, CTX)"
          :options="groupOptions"
          data-scan-alta-group
        />
        <FormControl
          v-model="uom"
          type="select"
          class="min-w-0 [&_select]:min-h-11 sm:[&_select]:min-h-8"
          :label="__('Unit', null, CTX)"
          :options="uomOptions"
          data-scan-alta-uom
        />
        <FormControl
          v-model="selling"
          type="text"
          inputmode="decimal"
          class="min-w-0 [&_input]:min-h-11 sm:[&_input]:min-h-8"
          :label="__('Sale price', null, CTX)"
          data-scan-alta-selling
        />
        <FormControl
          v-model="buying"
          type="text"
          inputmode="decimal"
          class="min-w-0 [&_input]:min-h-11 sm:[&_input]:min-h-8"
          :label="__('Cost', null, CTX)"
          data-scan-alta-buying
        />
      </div>
      <p v-if="hint" class="text-sm text-ink-gray-6">{{ hint }}</p>
    </form>

    <form
      v-else
      :id="formId"
      class="flex flex-col gap-3"
      @submit.prevent="request"
    >
      <p class="text-base text-ink-gray-8" data-scan-alta-request>
        {{
          known
            ? __(
                '{0} is not in your catalog yet. Whoever keeps the catalog will see your request.',
                [known],
                CTX,
              )
            : __(
                'This product is not in your catalog yet. Whoever keeps the catalog will see your request.',
                null,
                CTX,
              )
        }}
      </p>
      <FormControl
        v-model="note"
        type="text"
        autocomplete="off"
        class="[&_input]:min-h-11 sm:[&_input]:min-h-8"
        :label="__('Note (optional)', null, CTX)"
      />
    </form>

    <p
      v-if="problem"
      ref="problemLine"
      role="alert"
      class="text-sm text-ink-red-6"
      data-scan-alta-problem
    >
      {{ problem }}
    </p>
  </div>
</template>
<script setup>
import { computed, onMounted, ref } from 'vue'
import { FormControl } from 'frappe-ui'
import { scrollWithin } from '@/utils/scrollWithin'
import { masterNames, priceValue, suggestedName } from './escaneo'

const CTX = 'Escaneo'
const props = defineProps({
  // resolve_scan's (or prefill_for_barcode's) prefill
  prefill: { type: Object, required: true },
  // The document the code is for (purchasing staff create on a purchase).
  doctype: { type: String, default: '' },
  formId: { type: String, default: 'scan-alta' },
  hint: { type: String, default: '' },
  // A create or request Doco refused, back as typed with its reason.
  draft: { type: Object, default: null },
  refusal: { type: String, default: '' },
})
// The sheet sends at the tap: `create` with the create's arguments, `request`
// with the note; each carries the fields as typed, to come back on a refusal.
const emit = defineEmits(['create', 'request'])

const SOURCES = {
  item: () => __('Already in your catalog', null, CTX),
  reference: () => __("From your shop's code list", null, CTX),
  central: () => __('From the shared product catalog', null, CTX),
  none: () => __('No data for this code: type the name', null, CTX),
}
const sourceLine = computed(() => {
  const line = (SOURCES[props.prefill.found_in] || SOURCES.none)()
  return props.prefill.brand ? `${line}, ${props.prefill.brand}` : line
})
const known = computed(() => suggestedName(props.prefill))

const typed = props.draft || {}
const name = ref(typed.name ?? known.value)
const group = ref(typed.group ?? (props.prefill.item_group || ''))
const uom = ref(typed.uom ?? (props.prefill.stock_uom || ''))
const selling = ref(typed.selling ?? '')
const buying = ref(typed.buying ?? '')
const note = ref(typed.note ?? '')
const problem = ref(props.refusal)
const problemLine = ref(null)
const groups = ref([])
const uoms = ref([])

const withCurrent = (names, current) =>
  [...new Set([current, ...names].filter(Boolean))].map((value) => ({
    label: value,
    value,
  }))
const groupOptions = computed(() => withCurrent(groups.value, group.value))
const uomOptions = computed(() => withCurrent(uoms.value, uom.value))
const ready = computed(() =>
  props.prefill.can_create ? Boolean(name.value.trim()) : true,
)

onMounted(async () => {
  // Back with Doco's reason: in sight above the sheet's buttons, even on a small phone.
  if (problem.value)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (problemLine.value)
          scrollWithin(problemLine.value, {
            block: 'nearest',
            behavior: 'auto',
          })
      }),
    )
  if (!props.prefill.can_create) return
  try {
    const [g, u] = await Promise.all([
      masterNames('Item Group', { is_group: 0 }),
      masterNames('UOM', { enabled: 1 }),
    ])
    groups.value = g
    uoms.value = u
  } catch {
    // The defaults doco proposed stay the only choice.
  }
})

function fields() {
  return {
    name: name.value,
    group: group.value,
    uom: uom.value,
    selling: selling.value,
    buying: buying.value,
    note: note.value,
  }
}

function create() {
  if (!ready.value) return
  problem.value = ''
  emit('create', {
    args: {
      barcode: props.prefill.barcode,
      item_name: name.value.trim(),
      item_group: group.value || null,
      stock_uom: uom.value || null,
      brand: props.prefill.brand || null,
      selling_price: priceValue(selling.value),
      buying_price: priceValue(buying.value),
      ...(props.doctype ? { ctx: { doctype: props.doctype } } : {}),
    },
    draft: fields(),
  })
}

function request() {
  problem.value = ''
  emit('request', { note: note.value.trim(), draft: fields() })
}

defineExpose({ ready, create, request })
</script>
