<template>
  <!-- A new asset: what it is, what it cost, when, and how long it lasts. The
       category comes with the item; the method and the pace only under «Otro». -->
  <BottomSheet
    v-model:open="open"
    :title="__('New asset', null, 'Planeación')"
    :dismissible="!saving"
    layer="bancos-nuevo-activo"
  >
    <form class="space-y-3 pb-2" @submit.prevent="save">
      <Field
        v-model="form.name"
        :label="__('What it is', null, 'Planeación')"
        required
        data-autofocus
        data-testid="input-asset-name"
      />
      <Field
        v-if="items.length"
        :model-value="form.item"
        type="select"
        :options="items"
        :placeholder="__('Choose the item', null, 'Planeación')"
        :label="__('Item', null, 'Planeación')"
        data-testid="input-asset-item"
        @update:model-value="pickItem"
      />
      <Field
        v-else
        v-model="form.item"
        :label="__('Item code', null, 'Planeación')"
        data-testid="input-asset-item"
      />
      <Field
        v-if="!categoryOfItem"
        v-model="form.category"
        :type="categories.length ? 'select' : 'text'"
        :options="categories"
        :placeholder="
          categories.length ? __('Choose the category', null, 'Planeación') : ''
        "
        :label="__('Category', null, 'Planeación')"
        data-testid="input-asset-category"
      />
      <Field
        v-model="form.cost"
        type="money"
        :currency="currency"
        :label="__('What it cost', null, 'Planeación')"
        data-testid="input-asset-amount"
      />
      <div>
        <p class="mb-0.5 text-xs font-medium text-ink-gray-6">
          {{ __('Bought and in use since', null, 'Planeación') }}
        </p>
        <DateField
          v-model="form.bought"
          required
          :label="__('Bought and in use since', null, 'Planeación')"
          data-testid="input-asset-purchase-date"
        />
      </div>
      <Field
        v-if="places.length > 1"
        v-model="form.place"
        type="select"
        :options="places"
        :label="__('Where it is', null, 'Planeación')"
        data-testid="input-asset-location"
      />
      <ChipGroup
        v-model="form.life"
        :allow-empty="false"
        :options="LIVES()"
        :clear-value="null"
        :label="__('How long it lasts', null, 'Planeación')"
        testid="asset-life"
      />
      <template v-if="form.life === 0">
        <div>
          <p class="mb-0.5 text-xs font-medium text-ink-gray-6">
            {{ __('In use since', null, 'Planeación') }}
          </p>
          <DateField
            v-model="form.used"
            :label="__('In use since', null, 'Planeación')"
            data-testid="input-asset-use-date"
          />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <Field
            v-model="form.times"
            type="number"
            min="1"
            :label="__('Depreciations', null, 'Planeación')"
            data-testid="input-asset-periods"
          />
          <Field
            v-model="form.every"
            type="number"
            min="1"
            :label="__('Months between them', null, 'Planeación')"
            data-testid="input-asset-frequency"
          />
        </div>
        <ChipGroup
          v-model="form.method"
          :allow-empty="false"
          :options="METHODS()"
          :clear-value="null"
          :label="__('How it loses value', null, 'Planeación')"
          testid="asset-method"
        />
      </template>
      <p
        v-if="monthly"
        class="num text-base text-[var(--muelle-on-surface-variant)]"
        data-testid="asset-monthly"
      >
        {{
          __(
            'It will cost {0} a month',
            [whole(monthly, currency)],
            'Planeación',
          )
        }}
      </p>
      <p
        v-if="problem"
        role="alert"
        class="text-base text-ink-red-7"
        data-testid="asset-form-error"
      >
        {{ problem }}
      </p>
    </form>
    <template #actions>
      <Button
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :label="__('Save asset', null, 'Planeación')"
        :loading="saving"
        data-testid="btn-confirm-asset"
        @click="save"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import {
  BottomSheet,
  Button,
  ChipGroup,
  DateField,
  Field,
} from '@/components/ui'
import { newRequestId } from '@/composables/useTapWrites'
import { LIVES, METHODS, amountOf } from './activos'
import { planApi, whole, why } from './lectura'

const props = defineProps({
  // listar_activos' answer: its items, categories, locations and today
  data: { type: Object, default: null },
  currency: { type: String, default: '' },
})
const emit = defineEmits(['saved'])
const open = defineModel('open', { type: Boolean, default: false })
const api = planApi('activos_monedas')

const form = reactive({})
const saving = ref(false)
const problem = ref('')
let requestId = ''

const option = (name) => ({ value: name, label: name })
const items = computed(() =>
  (props.data?.items || []).map((item) => ({
    value: item.item_code,
    label: item.item_name,
  })),
)
const categories = computed(() => (props.data?.categories || []).map(option))
const places = computed(() => (props.data?.locations || []).map(option))
const categoryOfItem = computed(
  () =>
    props.data?.items?.find((item) => item.item_code === form.item)
      ?.asset_category || '',
)
const pace = computed(() =>
  form.life
    ? { times: form.life, every: 1, method: 'Straight Line' }
    : {
        times: Number(form.times) || 0,
        every: Number(form.every) || 0,
        method: form.method,
      },
)
const monthly = computed(() => {
  const { times, every, method } = pace.value
  return method === 'Straight Line' && times && every
    ? amountOf(form.cost) / (times * every)
    : 0
})

function pickItem(code) {
  form.item = code
  const item = props.data?.items?.find((row) => row.item_code === code)
  if (!form.name?.trim()) form.name = item?.item_name || ''
}

function missing() {
  if (!form.name.trim())
    return __('Write what the asset is.', null, 'Planeación')
  if (!form.item.trim() || !(categoryOfItem.value || form.category.trim()))
    return __('Choose its item and its category.', null, 'Planeación')
  if (amountOf(form.cost) <= 0)
    return __('Write what it cost.', null, 'Planeación')
  if (!form.bought) return __('Say when it was bought.', null, 'Planeación')
  if (pace.value.times < 1 || pace.value.every < 1)
    return __('Say how long it lasts.', null, 'Planeación')
  return ''
}
async function save() {
  problem.value = missing()
  if (problem.value) return
  saving.value = true
  try {
    const answer = await api('crear_activo', {
      company: props.data.company,
      asset_name: form.name.trim(),
      asset_category: categoryOfItem.value || form.category.trim(),
      item_code: form.item.trim(),
      gross_purchase_amount: amountOf(form.cost),
      purchase_date: form.bought,
      available_for_use_date: (!form.life && form.used) || form.bought,
      location: form.place,
      depreciation_method: pace.value.method,
      total_number_of_depreciations: pace.value.times,
      frequency_of_depreciation: pace.value.every,
      request_id: requestId,
    })
    open.value = false
    emit('saved', answer?.asset_name || form.name.trim())
  } catch (error) {
    problem.value = why(error)
  } finally {
    saving.value = false
  }
}

watch(
  open,
  (now) => {
    if (!now) return
    requestId = newRequestId()
    problem.value = ''
    Object.assign(form, {
      name: '',
      item: '',
      category: '',
      cost: '',
      bought: props.data?.as_of_date || '',
      used: '',
      place: props.data?.locations?.[0] || '',
      life: 36,
      times: 36,
      every: 1,
      method: 'Straight Line',
    })
  },
  { immediate: true },
)
</script>
