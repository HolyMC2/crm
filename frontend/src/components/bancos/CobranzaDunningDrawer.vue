<template>
  <!-- One person's overdue invoices: the reminder ready to send by hand, and
       the payment split over the invoices, left as a draft. Nothing is sent or
       posted by itself. -->
  <BottomSheet
    :open="open"
    :title="tercero?.party_name || ''"
    :subtitle="sheetSubtitle"
    :dismissible="!busyPayment"
    layer="bancos-seguimiento-cobranza"
    @update:open="(value) => emit('update:open', value)"
  >
    <div v-if="tercero" class="space-y-4 pb-2" data-testid="cobranza-drawer">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusChip
          :label="tercero.nivel_label"
          :tone="LEVEL[tercero.nivel] || 'neutral'"
          data-testid="drawer-nivel-badge"
        />
        <span
          class="min-w-0 break-words text-base text-[var(--muelle-on-surface-variant)]"
          data-testid="drawer-reminder-history"
          >{{ history }}</span
        >
      </div>

      <Segmented
        v-model="activeTab"
        :options="tabs"
        :label="__('What to do', null, 'Planeación')"
        data-testid="drawer-tabs"
      />

      <div
        v-if="activeTab === 'recordatorio'"
        class="space-y-3"
        data-testid="drawer-panel-recordatorio"
      >
        <Field
          v-if="invoices.length > 1"
          v-model="selectedInvoiceName"
          type="select"
          :options="invoiceOptions"
          :label="__('About the invoice', null, 'Planeación')"
          data-testid="drawer-invoice-select"
        />
        <ChipGroup
          v-model="canal"
          :options="CHANNELS"
          :allow-empty="false"
          testid="drawer-canal"
        />
        <p
          v-if="reminderError"
          role="alert"
          class="text-base text-ink-red-7"
          data-testid="drawer-reminder-error"
        >
          {{ reminderError }}
        </p>
        <EmptyState
          v-else-if="loadingReminder || !reminderDraft"
          state="loading"
          :title="__('Writing the reminder…', null, 'Planeación')"
        />
        <template v-else>
          <div
            class="rounded-6 bg-surface-gray-2 px-4 py-3 text-base text-ink-gray-9"
            data-testid="drawer-reminder-preview"
          >
            <p
              v-if="canal === 'email' && reminderDraft.asunto"
              class="mb-2 font-medium"
            >
              {{ reminderDraft.asunto }}
            </p>
            <p class="whitespace-pre-line break-words">
              {{ reminderDraft.mensaje }}
            </p>
          </div>
          <Field
            v-model="paymentUrl"
            type="url"
            :label="__('Payment link, if you have one', null, 'Planeación')"
            data-testid="drawer-payment-url"
            @change="loadReminderDraft(false)"
          />
          <button
            type="button"
            class="press -ml-2 flex min-h-11 items-center gap-2 rounded-full px-2 text-base font-medium text-ink-gray-8"
            data-testid="drawer-log-reminder-btn"
            @click="registerReminderAttempt"
          >
            <span class="lucide-check size-5" aria-hidden="true" />
            {{ __('I already reminded them', null, 'Planeación') }}
          </button>
          <p
            v-if="reminderSavedNotice"
            role="status"
            class="text-base text-ink-green-8"
            data-testid="drawer-reminder-saved"
          >
            {{ reminderSavedNotice }}
          </p>
        </template>
      </div>

      <form
        v-else
        class="space-y-3"
        data-testid="drawer-panel-pago"
        @submit.prevent="createDraftPayment"
      >
        <div class="flex items-center gap-2">
          <Field
            v-model="paidAmountInput"
            class="min-w-0 flex-1"
            type="money"
            :currency="currency"
            :label="
              tipo === 'cxp'
                ? __('You pay', null, 'Planeación')
                : __('They paid', null, 'Planeación')
            "
            data-testid="drawer-paid-amount"
          />
          <button
            type="button"
            :class="chipClass(false)"
            data-testid="drawer-fill-total"
            @click="fillSelectedTotal"
          >
            {{ __('All of it', null, 'Planeación') }}
          </button>
        </div>
        <Field
          v-if="modosPago.length"
          v-model="modeOfPayment"
          type="select"
          :options="modes"
          :label="__('How', null, 'Planeación')"
          data-testid="drawer-mode-select"
        />
        <ChipGroup
          v-if="invoices.length > 1"
          :model-value="splitMode"
          :options="SPLITS"
          :allow-empty="false"
          testid="drawer-mode"
          @update:model-value="setSplit"
        />
        <ul class="num">
          <li
            v-for="inv in previewRows"
            :key="inv.name"
            class="border-b border-outline-gray-1 py-2.5"
            data-testid="drawer-invoice-item"
          >
            <label class="flex min-h-11 items-center gap-3">
              <input
                v-if="invoices.length > 1"
                type="checkbox"
                :checked="selectedNames.includes(inv.name)"
                class="size-5 flex-none rounded-4 border-outline-gray-3"
                :data-testid="`drawer-invoice-check-${inv.name}`"
                @change="toggleInvoice(inv.name)"
              />
              <span class="min-w-0 flex-1">
                <span class="block text-base text-ink-gray-9">{{
                  __(
                    'Due {0}, {1} days ago',
                    [day(inv.due_date), inv.days_overdue],
                    'Planeación',
                  )
                }}</span>
                <span
                  class="block break-words text-sm text-[var(--muelle-on-surface-variant)]"
                  >{{ inv.name }}</span
                >
              </span>
              <span class="flex-none text-right">
                <span class="block text-base font-medium text-ink-gray-9">{{
                  money(inv.outstanding_amount)
                }}</span>
                <span
                  v-if="inv.allocated_amount"
                  class="block text-sm text-[var(--muelle-on-surface-variant)]"
                  :data-testid="`drawer-fifo-alloc-${inv.name}`"
                  >{{
                    inv.remaining_after
                      ? __(
                          '{0} now, {1} left',
                          [
                            money(inv.allocated_amount),
                            money(inv.remaining_after),
                          ],
                          'Planeación',
                        )
                      : __(
                          '{0} now, paid off',
                          [money(inv.allocated_amount)],
                          'Planeación',
                        )
                  }}</span
                >
              </span>
            </label>
            <Field
              v-if="splitMode === 'manual' && selectedNames.includes(inv.name)"
              class="mt-1 sm:w-60"
              :model-value="manualAmounts[inv.name] ?? ''"
              type="money"
              :currency="currency"
              :label="__('To this one', null, 'Planeación')"
              :data-testid="`drawer-manual-input-${inv.name}`"
              @update:model-value="setManualAmount(inv.name, $event)"
            />
          </li>
        </ul>
        <p
          v-if="unallocatedAmount"
          class="num text-base text-ink-amber-8"
          data-testid="drawer-allocation-summary"
        >
          {{
            __(
              '{0} goes to no invoice: it stays in their favour.',
              [money(unallocatedAmount)],
              'Planeación',
            )
          }}
        </p>
        <p
          v-if="validationWarning || paymentError"
          role="alert"
          class="text-base text-ink-red-7"
          :data-testid="
            paymentError ? 'drawer-payment-error' : 'drawer-payment-warning'
          "
        >
          {{ paymentError || validationWarning }}
        </p>
        <RouterLink
          v-if="createdDraft"
          :to="documentRoute('Payment Entry', createdDraft.payment_entry)"
          class="press flex min-h-11 items-center justify-between gap-3 rounded-6 bg-surface-green-1 px-4 py-2 text-base text-ink-green-8"
          data-testid="drawer-payment-success"
        >
          <span>{{
            __(
              'Draft {0} for {1} is waiting for review',
              [
                createdDraft.payment_entry,
                money(createdDraft.paid_amount ?? parsedPaidAmount),
              ],
              'Planeación',
            )
          }}</span>
          <span
            class="lucide-chevron-right size-5 flex-none"
            aria-hidden="true"
          />
        </RouterLink>
      </form>
    </div>
    <template #actions>
      <template v-if="activeTab === 'recordatorio'">
        <Button
          size="lg"
          class="min-h-11 w-full"
          :label="
            copied
              ? __('Copied', null, 'Planeación')
              : __('Copy the message', null, 'Planeación')
          "
          :disabled="!reminderDraft"
          data-testid="drawer-copy-btn"
          @click="copyReminderMessage"
        />
        <a
          v-if="reminderDraft"
          :href="reminderDraft.deep_link"
          target="_blank"
          rel="noopener noreferrer"
          :class="['press w-full', BTN.filled]"
          data-testid="drawer-open-link"
          @click="registerReminderAttempt"
        >
          {{
            canal === 'whatsapp'
              ? __('Open in WhatsApp', null, 'Planeación')
              : __('Open in email', null, 'Planeación')
          }}
        </a>
      </template>
      <Button
        v-else-if="!createdDraft"
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :label="
          parsedPaidAmount
            ? __('Create the draft payment', null, 'Planeación')
            : __('Write the amount', null, 'Planeación')
        "
        :disabled="!canSubmitPayment"
        :loading="busyPayment"
        data-testid="drawer-create-payment-btn"
        @click="createDraftPayment"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { RouterLink } from 'vue-router'
import {
  BottomSheet,
  Button,
  ChipGroup,
  EmptyState,
  Field,
  Segmented,
  StatusChip,
  chipClass,
} from '@/components/ui'
import { amountOf } from '@/components/bancos/planeacion/activos'
import { day } from '@/components/bancos/planeacion/lectura'
import { documentRoute } from '@/documentos/registry'
import { BTN } from '@/documentos/tools'
import { formatCurrency, tenantCurrency } from '@/utils/tenantFormat'
import { errorText } from '@/utils/errorText'

const CHANNELS = [
  { value: 'whatsapp', label: __('WhatsApp', null, 'Planeación') },
  { value: 'email', label: __('Email', null, 'Planeación') },
]
const SPLITS = [
  { value: 'fifo', label: __('Oldest first', null, 'Planeación') },
  { value: 'manual', label: __('I split it', null, 'Planeación') },
]
const LEVEL = { nivel_2: 'warning', nivel_3: 'danger', nivel_4: 'danger' }

const REMINDER_ENDPOINT =
  'doco.workspaces.cobranza_dunning.preparar_recordatorio_cobro'
const PAYMENT_ENDPOINT =
  'doco.workspaces.cobranza_dunning.aplicar_cobro_parcial_borrador'

const props = defineProps({
  open: { type: Boolean, default: false },
  company: { type: String, default: '' },
  tipo: { type: String, default: 'cxc' },
  tercero: { type: Object, default: null },
  initialInvoice: { type: Object, default: null },
  modosPago: { type: Array, default: () => [] },
  canCreatePayment: { type: Boolean, default: true },
})

const emit = defineEmits(['update:open', 'reminder-logged', 'payment-created'])

const activeTab = ref('recordatorio')
const selectedInvoiceName = ref('')
const canal = ref('whatsapp')
const paymentUrl = ref('')
const loadingReminder = ref(false)
const reminderError = ref('')
const reminderDraft = ref(null)
const copied = ref(false)
const reminderSavedNotice = ref('')
const localLastReminder = ref(null)

const paidAmountInput = ref('')
const splitMode = ref('fifo')
const modeOfPayment = ref('')
const selectedNames = ref([])
const manualAmounts = reactive({})
const busyPayment = ref(false)
const paymentError = ref('')
const createdDraft = ref(null)

const invoices = computed(() => props.tercero?.facturas || [])
const currency = computed(() => props.tercero?.currency || tenantCurrency())

const sheetSubtitle = computed(() =>
  props.tercero
    ? __(
        '{0}, the oldest {1} days overdue',
        [money(props.tercero.total_overdue), props.tercero.max_days_overdue],
        'Planeación',
      )
    : '',
)
const tabs = computed(() => [
  { value: 'recordatorio', label: __('Remind', null, 'Planeación') },
  {
    value: 'pago',
    label:
      props.tipo === 'cxp'
        ? __('Pay', null, 'Planeación')
        : __('Take payment', null, 'Planeación'),
  },
])
const invoiceOptions = computed(() =>
  invoices.value.map((inv) => ({
    value: inv.name,
    label: `${money(inv.outstanding_amount)}, ${day(inv.due_date)}, ${inv.name}`,
  })),
)
const modes = computed(() => [
  { value: '', label: __('The usual account', null, 'Planeación') },
  ...props.modosPago.map((mode) => ({
    value: mode.name || mode,
    label: mode.name || mode,
  })),
])

const latestReminder = computed(() => {
  if (localLastReminder.value) return localLastReminder.value
  const currentInv = invoices.value.find(
    (inv) => inv.name === selectedInvoiceName.value,
  )
  return currentInv?.last_reminder || props.tercero?.last_reminder || null
})

// Who they are reachable by and what was last said to them.
const history = computed(() => {
  const last = latestReminder.value
  if (last)
    return last.canal
      ? __(
          'Reminded {0} by {1}',
          [day(last.at), channelLabel(last.canal)],
          'Planeación',
        )
      : __('Reminded {0}', [day(last.at)], 'Planeación')
  if (!props.tercero?.mobile && !props.tercero?.email)
    return __('Without a phone or an email', null, 'Planeación')
  return __('Not reminded yet', null, 'Planeación')
})

const parsedPaidAmount = computed(
  () => Math.round(amountOf(paidAmountInput.value) * 100) / 100,
)

const previewRows = computed(() => {
  const selectedSet = new Set(selectedNames.value)
  let remaining = parsedPaidAmount.value
  return invoices.value.map((inv) => {
    const outstanding =
      Math.round((Number(inv.outstanding_amount) || 0) * 100) / 100
    let allocated = 0
    if (selectedSet.has(inv.name)) {
      if (splitMode.value === 'fifo') {
        allocated =
          remaining > 0.005
            ? Math.round(Math.min(remaining, outstanding) * 100) / 100
            : 0
        remaining = Math.round(Math.max(0, remaining - allocated) * 100) / 100
      } else {
        const raw = amountOf(manualAmounts[inv.name])
        allocated =
          Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0
      }
    }
    return {
      ...inv,
      outstanding_amount: outstanding,
      allocated_amount: allocated,
      remaining_after:
        Math.round(Math.max(0, outstanding - allocated) * 100) / 100,
    }
  })
})

const totalAllocated = computed(() => {
  const sum = previewRows.value.reduce(
    (acc, row) => acc + row.allocated_amount,
    0,
  )
  return Math.round(sum * 100) / 100
})

const unallocatedAmount = computed(
  () =>
    Math.round(
      Math.max(0, parsedPaidAmount.value - totalAllocated.value) * 100,
    ) / 100,
)

const validationWarning = computed(() => {
  if (!props.canCreatePayment) {
    return __(
      'Your role does not create payments: ask whoever keeps the books.',
      null,
      'Planeación',
    )
  }
  if (selectedNames.value.length === 0) {
    return __('Pick at least one invoice.', null, 'Planeación')
  }
  if (parsedPaidAmount.value <= 0) {
    return ''
  }
  if (splitMode.value === 'manual') {
    const overInvoice = previewRows.value.find(
      (row) =>
        selectedNames.value.includes(row.name) &&
        row.allocated_amount > row.outstanding_amount + 0.005,
    )
    if (overInvoice) {
      return __('{0} gets more than it owes.', [overInvoice.name], 'Planeación')
    }
    if (totalAllocated.value > parsedPaidAmount.value + 0.005) {
      return __('You split more than the amount.', null, 'Planeación')
    }
  }
  return ''
})

const canSubmitPayment = computed(
  () =>
    !busyPayment.value &&
    props.canCreatePayment &&
    parsedPaidAmount.value > 0 &&
    totalAllocated.value > 0 &&
    !validationWarning.value,
)

function money(value) {
  return formatCurrency(value, currency.value)
}

function channelLabel(value) {
  return CHANNELS.find((row) => row.value === value)?.label || value
}

function toggleInvoice(name) {
  if (selectedNames.value.includes(name)) {
    selectedNames.value = selectedNames.value.filter((item) => item !== name)
  } else {
    selectedNames.value = [...selectedNames.value, name]
  }
}

function setManualAmount(name, value) {
  manualAmounts[name] = value
}

// Splitting by hand starts from what «oldest first» gave each one.
function setSplit(next) {
  if (next === 'manual')
    for (const row of previewRows.value)
      if (selectedNames.value.includes(row.name))
        manualAmounts[row.name] =
          row.allocated_amount > 0 ? String(row.allocated_amount) : ''
  splitMode.value = next
}

function fillSelectedTotal() {
  const selectedSet = new Set(selectedNames.value)
  const total = invoices.value
    .filter((inv) => selectedSet.has(inv.name))
    .reduce((acc, inv) => acc + (Number(inv.outstanding_amount) || 0), 0)
  paidAmountInput.value = String(Math.round(total * 100) / 100)
}

let reminderSeq = 0
let lastDraftKey = ''
async function loadReminderDraft(registrarIntento = false, force = false) {
  if (!props.open || !selectedInvoiceName.value) return
  const draftKey = `${selectedInvoiceName.value}|${canal.value}|${paymentUrl.value.trim()}`
  if (!registrarIntento && !force && draftKey === lastDraftKey) return
  lastDraftKey = draftKey
  const mine = ++reminderSeq
  loadingReminder.value = !registrarIntento
  reminderError.value = ''
  if (!registrarIntento) reminderSavedNotice.value = ''
  try {
    const currentInv = invoices.value.find(
      (inv) => inv.name === selectedInvoiceName.value,
    )
    const result = await call(REMINDER_ENDPOINT, {
      invoice_name: selectedInvoiceName.value,
      canal: canal.value,
      payment_url: paymentUrl.value.trim(),
      registrar_intento: registrarIntento ? 1 : 0,
      doctype: currentInv?.doctype || '',
    })
    if (mine === reminderSeq) {
      reminderDraft.value = result
      if (result?.last_reminder) {
        localLastReminder.value = result.last_reminder
      }
      if (registrarIntento && result?.intento_registrado) {
        reminderSavedNotice.value = __(
          'Saved in its history',
          null,
          'Planeación',
        )
        emit('reminder-logged', result)
      }
    }
  } catch (err) {
    if (mine === reminderSeq) {
      lastDraftKey = ''
      reminderError.value = errorText(
        err,
        __('The reminder could not be written. Try again.', null, 'Planeación'),
      )
    }
  } finally {
    if (mine === reminderSeq) loadingReminder.value = false
  }
}

async function copyReminderMessage() {
  const text = reminderDraft.value?.mensaje
  if (!text) return
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
    }
    copied.value = true
    window.setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch {
    copied.value = false
  }
}

async function registerReminderAttempt() {
  await loadReminderDraft(true)
}

async function createDraftPayment() {
  if (!canSubmitPayment.value || !props.tercero) return
  busyPayment.value = true
  paymentError.value = ''
  createdDraft.value = null
  try {
    const useExplicit =
      splitMode.value === 'manual' ||
      selectedNames.value.length < invoices.value.length
    const allocationsPayload = useExplicit
      ? previewRows.value
          .filter(
            (row) =>
              selectedNames.value.includes(row.name) &&
              row.allocated_amount > 0,
          )
          .map((row) => ({
            reference_name: row.name,
            allocated_amount: row.allocated_amount,
          }))
      : null

    const result = await call(PAYMENT_ENDPOINT, {
      party_type: props.tercero.party_type,
      party: props.tercero.party,
      paid_amount: parsedPaidAmount.value,
      currency: currency.value,
      allocations: allocationsPayload,
      company: props.company,
      mode_of_payment: modeOfPayment.value,
    })
    createdDraft.value = result
    emit('payment-created', result)
  } catch (err) {
    paymentError.value = errorText(
      err,
      __('The payment could not be created. Try again.', null, 'Planeación'),
    )
  } finally {
    busyPayment.value = false
  }
}

watch(
  () => [props.open, props.tercero, props.initialInvoice],
  ([isOpen]) => {
    if (!isOpen || !props.tercero) {
      lastDraftKey = ''
      return
    }
    lastDraftKey = ''
    activeTab.value = props.tipo === 'cxp' ? 'pago' : 'recordatorio'
    canal.value = props.tercero.mobile
      ? 'whatsapp'
      : props.tercero.email
        ? 'email'
        : 'whatsapp'
    paymentUrl.value = ''
    reminderError.value = ''
    reminderSavedNotice.value = ''
    localLastReminder.value = null
    copied.value = false
    paymentError.value = ''
    createdDraft.value = null
    splitMode.value = 'fifo'
    modeOfPayment.value = ''

    const list = props.tercero.facturas || []
    selectedNames.value = list.map((inv) => inv.name)
    for (const key of Object.keys(manualAmounts)) delete manualAmounts[key]

    const defaultInv =
      props.initialInvoice &&
      list.some((i) => i.name === props.initialInvoice.name)
        ? props.initialInvoice
        : list[0]
    selectedInvoiceName.value = defaultInv?.name || ''
    paidAmountInput.value = defaultInv
      ? String(
          Math.round((Number(defaultInv.outstanding_amount) || 0) * 100) / 100,
        )
      : ''

    if (selectedInvoiceName.value) {
      loadReminderDraft(false, true)
    }
  },
  { immediate: true },
)

watch([selectedInvoiceName, canal], () => {
  if (props.open && selectedInvoiceName.value) {
    loadReminderDraft(false)
  }
})
</script>
