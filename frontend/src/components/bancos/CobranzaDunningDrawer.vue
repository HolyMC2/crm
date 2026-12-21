<template>
  <!-- Panel lateral / hoja inferior de seguimiento de cobranza:
       vista previa de aviso escalonado (WhatsApp / correo) y aplicación
       parcial de pago multi-factura en borrador (sin envío automático). -->
  <BottomSheet
    :open="open"
    :title="tercero?.party_name || 'Seguimiento de cobranza'"
    :subtitle="sheetSubtitle"
    :dismissible="!busyPayment"
    layer="bancos-seguimiento-cobranza"
    @update:open="(value) => emit('update:open', value)"
  >
    <div v-if="tercero" class="space-y-4" data-testid="cobranza-drawer">
      <!-- Nivel de aviso y contacto -->
      <section
        class="rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3.5"
        aria-label="Resumen de atraso y contacto"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span
            class="inline-flex items-center rounded-4 px-2.5 py-1 text-xs font-semibold"
            :class="levelBadgeClass(tercero.nivel)"
            data-testid="drawer-nivel-badge"
          >
            {{ tercero.nivel_label }}
          </span>
          <span class="text-sm font-semibold tabular-nums text-ink-gray-9">
            {{ money(tercero.total_overdue) }}
          </span>
        </div>

        <div
          class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-gray-7"
        >
          <span>
            Atraso máximo:
            <strong class="font-medium text-ink-gray-9">
              {{ tercero.max_days_overdue }}
              {{ tercero.max_days_overdue === 1 ? 'día' : 'días' }}
            </strong>
          </span>
          <span v-if="tercero.mobile">Tel: {{ tercero.mobile }}</span>
          <span v-if="tercero.email">Correo: {{ tercero.email }}</span>
          <span v-if="!tercero.mobile && !tercero.email">
            Sin teléfono ni correo registrado
          </span>
        </div>

        <!-- Historial de avisos -->
        <div
          class="mt-2.5 border-t border-outline-gray-2 pt-2 text-xs text-ink-gray-7"
          data-testid="drawer-reminder-history"
        >
          <template v-if="latestReminder">
            Último aviso preparado:
            <strong class="font-medium text-ink-gray-9">
              {{ channelLabel(latestReminder.canal) }} ·
              {{ latestReminder.nivel_label || latestReminder.nivel }}
            </strong>
            ({{ formatDateTime(latestReminder.at) }})
          </template>
          <template v-else>
            Sin avisos registrados todavía para esta cartera.
          </template>
        </div>
      </section>

      <!-- Selector de pestaña: Recordatorio vs Aplicar pago -->
      <div
        role="tablist"
        aria-label="Acciones de seguimiento"
        class="grid grid-cols-2 gap-1 rounded-6 bg-surface-gray-2 p-1"
      >
        <button
          type="button"
          role="tab"
          :aria-selected="String(activeTab === 'recordatorio')"
          class="min-h-10 rounded-5 px-3 py-1.5 text-sm font-medium transition-colors"
          :class="
            activeTab === 'recordatorio'
              ? 'bg-surface-base text-ink-gray-9 shadow-sm'
              : 'text-ink-gray-7 hover:text-ink-gray-9'
          "
          data-testid="drawer-tab-recordatorio"
          @click="activeTab = 'recordatorio'"
        >
          Recordatorio
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="String(activeTab === 'pago')"
          class="min-h-10 rounded-5 px-3 py-1.5 text-sm font-medium transition-colors"
          :class="
            activeTab === 'pago'
              ? 'bg-surface-base text-ink-gray-9 shadow-sm'
              : 'text-ink-gray-7 hover:text-ink-gray-9'
          "
          data-testid="drawer-tab-pago"
          @click="activeTab = 'pago'"
        >
          {{ tipo === 'cxp' ? 'Aplicar pago' : 'Aplicar cobro' }}
        </button>
      </div>

      <!-- Pestaña 1: Recordatorio en borrador (WhatsApp / Correo) -->
      <section
        v-if="activeTab === 'recordatorio'"
        class="space-y-3"
        data-testid="drawer-panel-recordatorio"
      >
        <div v-if="invoices.length > 1" class="space-y-1">
          <label
            for="drawer-invoice-select"
            class="block text-xs font-medium text-ink-gray-7"
          >
            Factura para el aviso
          </label>
          <select
            id="drawer-invoice-select"
            v-model="selectedInvoiceName"
            class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-sm text-ink-gray-9 focus:border-outline-gray-5 focus:outline-none"
            data-testid="drawer-invoice-select"
          >
            <option v-for="inv in invoices" :key="inv.name" :value="inv.name">
              {{ inv.name }} · {{ money(inv.outstanding_amount) }} ({{
                inv.days_overdue
              }}d)
            </option>
          </select>
        </div>

        <div class="space-y-1">
          <span class="block text-xs font-medium text-ink-gray-7">
            Canal de envío manual
          </span>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              class="min-h-10 rounded-6 border px-3 py-2 text-sm font-medium transition-colors"
              :class="
                canal === 'whatsapp'
                  ? 'border-outline-gray-7 bg-surface-gray-7 text-ink-base'
                  : 'border-outline-gray-2 bg-surface-base text-ink-gray-8 hover:bg-surface-gray-1'
              "
              data-testid="drawer-canal-whatsapp"
              @click="canal = 'whatsapp'"
            >
              WhatsApp
            </button>
            <button
              type="button"
              class="min-h-10 rounded-6 border px-3 py-2 text-sm font-medium transition-colors"
              :class="
                canal === 'email'
                  ? 'border-outline-gray-7 bg-surface-gray-7 text-ink-base'
                  : 'border-outline-gray-2 bg-surface-base text-ink-gray-8 hover:bg-surface-gray-1'
              "
              data-testid="drawer-canal-email"
              @click="canal = 'email'"
            >
              Correo electrónico
            </button>
          </div>
        </div>

        <div class="space-y-1">
          <label
            for="drawer-payment-url"
            class="block text-xs font-medium text-ink-gray-7"
          >
            Enlace de pago (opcional)
          </label>
          <div class="flex gap-2">
            <input
              id="drawer-payment-url"
              v-model="paymentUrl"
              type="url"
              placeholder="https://pagos.tu-tienda.com/..."
              class="min-h-10 min-w-0 flex-1 rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm text-ink-gray-9 focus:border-outline-gray-5 focus:outline-none"
              data-testid="drawer-payment-url"
              @change="loadReminderDraft(false)"
            />
            <button
              type="button"
              class="min-h-10 flex-none rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-1.5 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-2"
              data-testid="drawer-refresh-draft"
              @click="loadReminderDraft(false, true)"
            >
              Actualizar
            </button>
          </div>
        </div>

        <p
          v-if="reminderError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-8"
          data-testid="drawer-reminder-error"
        >
          {{ reminderError }}
        </p>

        <div
          v-else-if="loadingReminder"
          role="status"
          class="h-28 animate-pulse rounded-6 bg-surface-gray-2"
        />

        <div
          v-else-if="reminderDraft"
          class="space-y-2 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3.5"
          data-testid="drawer-reminder-preview"
        >
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-base font-semibold text-ink-gray-9">
              Vista previa del borrador
            </h3>
            <span class="text-xs font-medium text-ink-gray-7">
              {{ reminderDraft.nivel_label }}
            </span>
          </div>
          <p
            v-if="canal === 'email' && reminderDraft.asunto"
            class="text-xs font-semibold text-ink-gray-8"
          >
            Asunto: {{ reminderDraft.asunto }}
          </p>
          <p
            class="whitespace-pre-line rounded-6 border border-outline-gray-2 bg-surface-base p-3 text-sm text-ink-gray-9"
          >
            {{ reminderDraft.mensaje }}
          </p>
          <p class="text-xs text-ink-gray-7">
            Solo borrador: nada se envía de forma automática sin tu
            confirmación.
          </p>

          <div class="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              class="min-h-10 flex-1 rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-2"
              data-testid="drawer-copy-btn"
              @click="copyReminderMessage"
            >
              {{ copied ? 'Mensaje copiado' : 'Copiar mensaje' }}
            </button>
            <a
              :href="reminderDraft.deep_link"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-h-10 flex-1 items-center justify-center rounded-6 bg-surface-gray-7 px-3 py-2 text-sm font-medium text-ink-base hover:bg-surface-gray-8"
              data-testid="drawer-open-link"
              @click="registerReminderAttempt"
            >
              {{ canal === 'whatsapp' ? 'Abrir WhatsApp' : 'Abrir correo' }}
            </a>
          </div>
          <button
            type="button"
            class="min-h-9 w-full rounded-6 text-xs font-medium text-ink-gray-7 underline hover:text-ink-gray-9"
            data-testid="drawer-log-reminder-btn"
            @click="registerReminderAttempt"
          >
            Guardar marca de aviso en historial
          </button>
          <p
            v-if="reminderSavedNotice"
            role="status"
            class="text-xs font-medium text-ink-green-7"
            data-testid="drawer-reminder-saved"
          >
            {{ reminderSavedNotice }}
          </p>
        </div>
      </section>

      <!-- Pestaña 2: Aplicación parcial multi-factura en borrador -->
      <section v-else class="space-y-3" data-testid="drawer-panel-pago">
        <div
          class="flex items-center justify-between gap-2 rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-xs text-ink-gray-7"
        >
          <span>
            Moneda del pago:
            <strong class="font-semibold text-ink-gray-9">
              {{ currency }}
            </strong>
          </span>
          <span>Borrador sin contabilizar</span>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <label
              for="drawer-paid-amount"
              class="block text-xs font-medium text-ink-gray-7"
            >
              {{ tipo === 'cxp' ? 'Monto a pagar' : 'Monto recibido' }}
            </label>
            <div class="flex gap-1.5">
              <input
                id="drawer-paid-amount"
                v-model="paidAmountInput"
                type="number"
                min="0"
                step="any"
                inputmode="decimal"
                placeholder="0.00"
                class="min-h-10 min-w-0 flex-1 rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-right text-sm tabular-nums text-ink-gray-9 focus:border-outline-gray-5 focus:outline-none"
                data-testid="drawer-paid-amount"
              />
              <button
                type="button"
                class="min-h-10 flex-none rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-2.5 text-xs font-medium text-ink-gray-9 hover:bg-surface-gray-2"
                data-testid="drawer-fill-total"
                @click="fillSelectedTotal"
              >
                Total
              </button>
            </div>
          </div>

          <div v-if="modosPago.length" class="space-y-1">
            <label
              for="drawer-mode-select"
              class="block text-xs font-medium text-ink-gray-7"
            >
              Forma de pago
            </label>
            <select
              id="drawer-mode-select"
              v-model="modeOfPayment"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-sm text-ink-gray-9 focus:border-outline-gray-5 focus:outline-none"
              data-testid="drawer-mode-select"
            >
              <option value="">Cuenta predeterminada</option>
              <option
                v-for="mode in modosPago"
                :key="mode.name || mode"
                :value="mode.name || mode"
              >
                {{ mode.name || mode }}
              </option>
            </select>
          </div>
        </div>

        <!-- Modo de reparto: Automático (más antigua primero) vs Manual -->
        <div class="grid grid-cols-2 gap-2" data-testid="drawer-split-mode">
          <button
            type="button"
            class="min-h-10 rounded-6 border px-2.5 py-1.5 text-xs font-medium transition-colors"
            :class="
              splitMode === 'fifo'
                ? 'border-outline-gray-7 bg-surface-gray-7 text-ink-base'
                : 'border-outline-gray-2 bg-surface-base text-ink-gray-8 hover:bg-surface-gray-1'
            "
            data-testid="drawer-mode-fifo"
            @click="splitMode = 'fifo'"
          >
            Más antigua primero
          </button>
          <button
            type="button"
            class="min-h-10 rounded-6 border px-2.5 py-1.5 text-xs font-medium transition-colors"
            :class="
              splitMode === 'manual'
                ? 'border-outline-gray-7 bg-surface-gray-7 text-ink-base'
                : 'border-outline-gray-2 bg-surface-base text-ink-gray-8 hover:bg-surface-gray-1'
            "
            data-testid="drawer-mode-manual"
            @click="enableManualMode"
          >
            Montos manuales
          </button>
        </div>

        <!-- Lista de facturas seleccionables con vista previa de saldo residual -->
        <ul
          class="divide-y divide-outline-gray-1 overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
        >
          <li
            v-for="inv in previewRows"
            :key="inv.name"
            class="space-y-2 px-3 py-2.5"
            data-testid="drawer-invoice-item"
          >
            <div class="flex items-start justify-between gap-2">
              <label class="flex min-w-0 items-start gap-2.5">
                <input
                  type="checkbox"
                  :checked="selectedNames.includes(inv.name)"
                  class="mt-1 size-4 rounded border-outline-gray-3"
                  :data-testid="`drawer-invoice-check-${inv.name}`"
                  @change="toggleInvoice(inv.name)"
                />
                <span class="min-w-0">
                  <span class="block text-sm font-semibold text-ink-gray-9">
                    {{ inv.name }}
                  </span>
                  <span class="block text-xs text-ink-gray-7">
                    Venció {{ formatDateShort(inv.due_date) }} ·
                    {{ inv.days_overdue }}d de atraso
                  </span>
                </span>
              </label>
              <div class="text-right text-xs tabular-nums">
                <span class="block font-semibold text-ink-gray-9">
                  {{ money(inv.outstanding_amount) }}
                </span>
                <span class="block text-ink-gray-7">
                  Restante: {{ money(inv.remaining_after) }}
                </span>
              </div>
            </div>

            <div
              v-if="selectedNames.includes(inv.name)"
              class="flex items-center justify-between gap-2 pl-6 text-xs"
            >
              <span class="text-ink-gray-7">Monto aplicado</span>
              <input
                v-if="splitMode === 'manual'"
                :value="manualAmounts[inv.name] ?? ''"
                type="number"
                min="0"
                :max="inv.outstanding_amount"
                step="any"
                inputmode="decimal"
                :aria-label="`Monto para ${inv.name}`"
                class="min-h-9 w-32 rounded-5 border border-outline-gray-2 bg-surface-gray-1 px-2 py-1 text-right text-sm tabular-nums text-ink-gray-9 focus:border-outline-gray-5 focus:outline-none"
                :data-testid="`drawer-manual-input-${inv.name}`"
                @input="setManualAmount(inv.name, $event.target.value)"
              />
              <strong
                v-else
                class="font-semibold tabular-nums text-ink-green-7"
                :data-testid="`drawer-fifo-alloc-${inv.name}`"
              >
                {{ money(inv.allocated_amount) }}
              </strong>
            </div>
          </li>
        </ul>

        <!-- Resumen en vivo de aplicado vs saldo sin aplicar -->
        <div
          class="space-y-1 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 text-sm tabular-nums"
          data-testid="drawer-allocation-summary"
        >
          <div class="flex justify-between text-ink-gray-7">
            <span>Total capturado</span>
            <strong class="font-semibold text-ink-gray-9">
              {{ money(parsedPaidAmount) }}
            </strong>
          </div>
          <div class="flex justify-between text-ink-gray-7">
            <span>Aplicado a facturas</span>
            <strong class="font-semibold text-ink-green-7">
              {{ money(totalAllocated) }}
            </strong>
          </div>
          <div class="flex justify-between text-ink-gray-7">
            <span>Sin aplicar (saldo a favor)</span>
            <strong class="font-semibold text-ink-gray-9">
              {{ money(unallocatedAmount) }}
            </strong>
          </div>
        </div>

        <p
          v-if="validationWarning"
          role="alert"
          class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
          data-testid="drawer-payment-warning"
        >
          {{ validationWarning }}
        </p>

        <p
          v-if="paymentError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-8"
          data-testid="drawer-payment-error"
        >
          {{ paymentError }}
        </p>

        <div
          v-if="createdDraft"
          role="status"
          class="rounded-6 bg-surface-green-1 p-3 text-sm text-ink-green-8"
          data-testid="drawer-payment-success"
        >
          <p class="font-semibold">
            Borrador {{ createdDraft.payment_entry }} creado
          </p>
          <p class="mt-0.5 text-xs">
            Aplicado: {{ money(createdDraft.allocated_amount) }} · Sin aplicar:
            {{ money(createdDraft.unallocated_amount) }}. Revísalo en
            Contabilidad para validarlo.
          </p>
        </div>

        <button
          type="button"
          class="press min-h-11 w-full rounded-6 bg-surface-gray-7 px-4 py-2.5 text-sm font-semibold text-ink-base hover:bg-surface-gray-8 disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="!canSubmitPayment"
          data-testid="drawer-create-payment-btn"
          @click="createDraftPayment"
        >
          {{ busyPayment ? 'Creando borrador…' : 'Crear borrador de pago' }}
        </button>
      </section>
    </div>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import {
  formatCurrency,
  formatLocaleDate,
  tenantCurrency,
} from '@/utils/tenantFormat'
import { errorText } from '@/utils/errorText'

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

const sheetSubtitle = computed(() => {
  if (!props.tercero) return ''
  const count = invoices.value.length
  const label = count === 1 ? '1 factura vencida' : `${count} facturas vencidas`
  return `${props.tipo === 'cxp' ? 'Por pagar' : 'Por cobrar'} · ${label}`
})

const latestReminder = computed(() => {
  if (localLastReminder.value) return localLastReminder.value
  const currentInv = invoices.value.find(
    (inv) => inv.name === selectedInvoiceName.value,
  )
  return currentInv?.last_reminder || props.tercero?.last_reminder || null
})

const parsedPaidAmount = computed(() => {
  const n = Number(paidAmountInput.value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.round(n * 100) / 100
})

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
        const raw = Number(manualAmounts[inv.name])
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
    return 'No tienes permiso para crear borradores de pago.'
  }
  if (selectedNames.value.length === 0) {
    return 'Selecciona al menos una factura para aplicar el pago.'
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
      return `El monto asignado a ${overInvoice.name} supera su saldo pendiente.`
    }
    if (totalAllocated.value > parsedPaidAmount.value + 0.005) {
      return 'La suma asignada supera el monto capturado.'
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

function formatDateShort(iso) {
  if (!iso) return ''
  return formatLocaleDate(`${String(iso).slice(0, 10)}T12:00:00`, {
    day: 'numeric',
    month: 'short',
  })
}

function formatDateTime(raw) {
  if (!raw) return ''
  return formatDateShort(String(raw).slice(0, 10))
}

function channelLabel(value) {
  return value === 'email' ? 'Correo' : 'WhatsApp'
}

function levelBadgeClass(nivel) {
  if (nivel === 'nivel_4') return 'bg-surface-red-2 text-ink-red-8'
  if (nivel === 'nivel_3') return 'bg-surface-red-1 text-ink-red-8'
  if (nivel === 'nivel_2') return 'bg-surface-amber-1 text-ink-amber-8'
  return 'bg-surface-blue-1 text-ink-blue-7'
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

function enableManualMode() {
  for (const row of previewRows.value) {
    if (selectedNames.value.includes(row.name)) {
      manualAmounts[row.name] =
        row.allocated_amount > 0 ? String(row.allocated_amount) : ''
    }
  }
  splitMode.value = 'manual'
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
        reminderSavedNotice.value = 'Aviso guardado en el historial.'
        emit('reminder-logged', result)
      }
    }
  } catch (err) {
    if (mine === reminderSeq) {
      lastDraftKey = ''
      reminderError.value = errorText(
        err,
        'No pudimos preparar el borrador de recordatorio.',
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
    paymentError.value = errorText(err, 'No pudimos crear el borrador de pago.')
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
