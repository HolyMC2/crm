<template>
  <BottomSheet
    :open="open"
    :title="sheetTitle"
    :dismissible="!saving"
    @update:open="(v) => !v && close()"
  >
    <div class="space-y-4" data-testid="shop-settings-sheet">
      <div v-if="loading" role="status" class="space-y-3">
        <div class="h-14 animate-pulse rounded-6 bg-surface-gray-2" />
        <div class="h-14 animate-pulse rounded-6 bg-surface-gray-2" />
        <div class="h-24 animate-pulse rounded-6 bg-surface-gray-2" />
      </div>

      <div
        v-else-if="loadError"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-testid="shop-settings-load-error"
      >
        <p>{{ loadError }}</p>
        <Button class="mt-2 min-h-11" :label="__('Retry')" @click="load" />
      </div>

      <div
        v-else-if="!shops.length"
        class="rounded-6 bg-surface-gray-1 p-4 text-sm text-ink-gray-7"
        data-testid="shop-settings-empty"
      >
        {{ __('There are no active shops available for your user.') }}
      </div>

      <template v-else-if="selectedShop">
        <Field
          v-if="shops.length > 1"
          :model-value="selectedId"
          type="select"
          :label="__('Shop')"
          :options="shopOptions"
          data-testid="shop-settings-shop"
          @update:model-value="selectShop"
        />

        <Field
          v-model="draft.monthly_sales_target"
          type="money"
          :currency="shopCurrency"
          :label="__('Monthly sales goal')"
          :disabled="!selectedShop.can_edit || saving"
          :error="goalError"
          :data-autofocus="focusGoal ? '' : undefined"
          data-testid="shop-settings-goal"
          @update:model-value="clearErrors"
        />

        <Field
          v-model="draft.default_price_list"
          type="select"
          :label="__('Price list')"
          :options="priceListOptions"
          :disabled="!selectedShop.can_edit_admin || saving"
          data-testid="shop-settings-price-list"
        />

        <div v-if="companyProfiles.length" class="space-y-1.5">
          <p class="px-1 text-sm font-medium text-ink-gray-7">
            {{ __('Linked registers') }}
          </p>
          <ListGroup data-testid="shop-settings-profiles">
            <div
              v-for="profile in companyProfiles"
              :key="profile.name"
              class="px-4 py-2"
            >
              <Switch
                :model-value="draft.pos_profiles.includes(profile.name)"
                :label="profile.name"
                :description="profileDescription(profile)"
                :disabled="
                  !selectedShop.can_edit_admin ||
                  saving ||
                  Boolean(otherOwner(profile))
                "
                :data-testid="`shop-profile-${profile.name}`"
                @update:model-value="(on) => toggleProfile(profile.name, on)"
              />
            </div>
          </ListGroup>
        </div>

        <div class="space-y-1.5">
          <p class="px-1 text-sm font-medium text-ink-gray-7">
            {{ __('Active shop switches') }}
          </p>
          <ListGroup data-testid="shop-settings-switches">
            <div v-for="item in switchDefs" :key="item.key" class="px-4 py-2">
              <Switch
                :model-value="Boolean(draft.switches[item.key])"
                :label="item.label"
                :description="item.description"
                :disabled="switchDisabled(item.key)"
                :data-testid="`shop-switch-${item.key}`"
                @update:model-value="
                  (v) => (draft.switches[item.key] = Boolean(v))
                "
              />
            </div>
          </ListGroup>
        </div>

        <p
          v-if="!selectedShop.can_edit"
          role="status"
          class="rounded-6 bg-surface-gray-1 p-3 text-sm text-ink-gray-7"
          data-testid="shop-settings-readonly"
        >
          {{
            __(
              'You can view these settings, but only the shop manager or owner can change them.',
            )
          }}
        </p>

        <p
          v-if="saveError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-testid="shop-settings-error"
        >
          {{ saveError }}
        </p>
      </template>
    </div>

    <template #actions>
      <Button
        variant="ghost"
        class="min-h-11"
        :label="__('Cancel')"
        :disabled="saving"
        @click="close"
      />
      <Button
        v-if="selectedShop?.can_edit"
        variant="solid"
        class="min-h-11"
        :label="__('Save changes')"
        :loading="saving"
        :disabled="loading || Boolean(loadError)"
        data-dialog-submit
        data-testid="shop-settings-save"
        @click="save"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { Button, toast } from 'frappe-ui'
import { BottomSheet, Field, ListGroup, Switch } from '@/components/ui'
import {
  listShopSettings,
  saveShopSettings,
} from '@/composables/useShopContext'
import { errorText } from '@/utils/errorText'
import { tenantCurrency } from '@/utils/tenantFormat'

const ADMIN_SWITCHES = new Set(['show_cost_to_managers_only'])

const props = defineProps({
  open: { type: Boolean, default: false },
  /** Preferred shop name/key when opening the sheet. */
  shopId: { type: String, default: '' },
  /** Focus the monthly sales goal input right away (e.g. opened from Resultados). */
  focusGoal: { type: Boolean, default: false },
  /** Optional preloaded payload from `list_shops`. */
  initialData: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'saved'])

const loading = ref(false)
const saving = ref(false)
const loadError = ref('')
const saveError = ref('')
const goalError = ref('')
const data = ref(null)
const selectedId = ref('')

const draft = reactive({
  monthly_sales_target: '',
  default_price_list: '',
  pos_profiles: [],
  switches: {
    enable_etiquetas: true,
    enable_financiamiento: false,
    enable_liquidaciones: false,
    show_cost_to_managers_only: true,
  },
})

const shops = computed(() => data.value?.shops || [])
const selectedShop = computed(
  () => shops.value.find((s) => s.name === selectedId.value) || null,
)
const shopCurrency = computed(
  () => selectedShop.value?.currency || tenantCurrency(),
)
const sheetTitle = computed(() =>
  props.focusGoal ? __('Monthly sales goal') : __('Shop settings'),
)

const shopOptions = computed(() =>
  shops.value.map((s) => ({ value: s.name, label: s.label })),
)

const priceListOptions = computed(() => {
  const lists = data.value?.price_lists || []
  const current = draft.default_price_list
  const unique =
    current && !lists.includes(current) ? [current, ...lists] : lists
  return [
    { value: '', label: __('Use business default') },
    ...unique.map((name) => ({ value: name, label: name })),
  ]
})

const companyProfiles = computed(() => {
  const all = data.value?.pos_profiles || []
  const company = selectedShop.value?.company
  if (!company) return all
  return all.filter((p) => !p.company || p.company === company)
})

const switchDefs = computed(() => [
  {
    key: 'enable_etiquetas',
    label: __('Labels'),
    description: __('Print product and price labels for this shop.'),
  },
  {
    key: 'enable_financiamiento',
    label: __('Credit sales'),
    description: __('Allow credit provider sales at the register.'),
  },
  {
    key: 'enable_liquidaciones',
    label: __('Credit settlements'),
    description: __('Track settlements with credit providers.'),
  },
  {
    key: 'show_cost_to_managers_only',
    label: __('Show cost to shop managers only'),
    description: __('Hide item cost from staff without manager authority.'),
  },
])

function otherOwner(profile) {
  const owner = profile.assigned_shop
  if (!owner || owner === selectedId.value) return ''
  return shops.value.find((s) => s.name === owner)?.label || owner
}

function profileDescription(profile) {
  const other = otherOwner(profile)
  if (other) return __('Assigned to {0}', [other])
  return profile.warehouse || ''
}

function switchDisabled(key) {
  if (!selectedShop.value || saving.value) return true
  if (ADMIN_SWITCHES.has(key)) return !selectedShop.value.can_edit_admin
  return !selectedShop.value.can_edit
}

function clearErrors() {
  goalError.value = ''
  saveError.value = ''
}

function hydrateDraft(shop) {
  clearErrors()
  if (!shop) return
  draft.monthly_sales_target =
    shop.monthly_sales_target > 0 ? String(shop.monthly_sales_target) : ''
  draft.default_price_list = shop.default_price_list || ''
  draft.pos_profiles = [...(shop.pos_profiles || [])]
  draft.switches = {
    enable_etiquetas: Boolean(shop.switches?.enable_etiquetas),
    enable_financiamiento: Boolean(shop.switches?.enable_financiamiento),
    enable_liquidaciones: Boolean(shop.switches?.enable_liquidaciones),
    show_cost_to_managers_only: Boolean(
      shop.switches?.show_cost_to_managers_only,
    ),
  }
}

function pickInitialShop(list, preferred) {
  if (!list.length) return ''
  if (preferred) {
    const exact = list.find((s) => s.name === preferred)
    if (exact) return exact.name
    const byLabel = list.find(
      (s) => s.label.toLowerCase() === preferred.toLowerCase(),
    )
    if (byLabel) return byLabel.name
  }
  const active = data.value?.active_shop
  if (active && active !== '__all__' && list.some((s) => s.name === active))
    return active
  return list[0].name
}

function selectShop(id) {
  selectedId.value = id
  hydrateDraft(selectedShop.value)
}

function toggleProfile(name, enabled) {
  if (enabled) {
    if (!draft.pos_profiles.includes(name)) draft.pos_profiles.push(name)
  } else {
    draft.pos_profiles = draft.pos_profiles.filter((item) => item !== name)
  }
}

function parseGoalInput(raw) {
  const cleaned = String(raw ?? '')
    .replace(/,/g, '')
    .trim()
  if (!cleaned) return { ok: true, value: 0 }
  const amount = Number(cleaned)
  if (!Number.isFinite(amount) || amount < 0) {
    return {
      ok: false,
      message: __('Monthly sales goal must be zero or a positive amount.'),
    }
  }
  return { ok: true, value: Math.round(amount * 100) / 100 }
}

async function load() {
  loading.value = true
  loadError.value = ''
  clearErrors()
  try {
    data.value = props.initialData || (await listShopSettings())
    selectedId.value = pickInitialShop(shops.value, props.shopId)
    hydrateDraft(selectedShop.value)
  } catch (error) {
    loadError.value = errorText(
      error,
      __('Shop settings could not be loaded. Try again.'),
    )
  } finally {
    loading.value = false
  }
}

async function save() {
  if (saving.value || !selectedShop.value?.can_edit) return
  clearErrors()
  const parsed = parseGoalInput(draft.monthly_sales_target)
  if (!parsed.ok) {
    goalError.value = parsed.message
    return
  }

  const switches = {
    enable_etiquetas: Boolean(draft.switches.enable_etiquetas),
    enable_financiamiento: Boolean(draft.switches.enable_financiamiento),
    enable_liquidaciones: Boolean(draft.switches.enable_liquidaciones),
  }
  const payload = {
    monthly_sales_target: parsed.value,
    switches,
  }
  if (selectedShop.value.can_edit_admin) {
    payload.default_price_list = draft.default_price_list || ''
    payload.pos_profiles = [...draft.pos_profiles]
    switches.show_cost_to_managers_only = Boolean(
      draft.switches.show_cost_to_managers_only,
    )
  }

  saving.value = true
  try {
    const out = await saveShopSettings(selectedShop.value.name, payload)
    data.value = out
    hydrateDraft(selectedShop.value)
    toast.success(__('Shop settings saved.'))
    emit('saved', out)
    emit('update:open', false)
  } catch (error) {
    saveError.value = errorText(
      error,
      __('Shop settings could not be saved. Try again.'),
    )
  } finally {
    saving.value = false
  }
}

function close() {
  if (saving.value) return
  emit('update:open', false)
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) load()
  },
  { immediate: true },
)
</script>
