<template>
  <!-- Inventario › Envíos › Paquete (/crm/inventario/envios/:name): one parcel's
       label, tracking steps, boxes, money, linked orders, failed channel notices
       and every action the server allows. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-envio-paquete
  >
    <AppBar
      :back="{ name: 'EnviosBandeja' }"
      :back-label="__('Shipping', null, 'Envios')"
      :title="row ? titleOf(row) : __('Shipping', null, 'Envios')"
      :bell="isPhone"
    />

    <div class="min-h-0 flex-1 overflow-y-auto pb-28">
      <EmptyState
        v-if="failure"
        v-bind="failure"
        data-envio-paquete-error
        @action="load"
      />
      <EmptyState
        v-else-if="loading && !row"
        state="loading"
        :title="__('Loading shipment…', null, 'Envios')"
      />

      <div
        v-else-if="row"
        class="mx-auto w-full max-w-3xl space-y-5 px-4 pt-2 sm:px-6"
      >
        <!-- Summary & state -->
        <div class="space-y-2">
          <div class="flex flex-wrap items-center gap-2">
            <StatusChip
              :label="stateOf(row).label"
              :tone="stateOf(row).tone"
              data-envio-paquete-estado
            />
            <span
              v-if="amountText(row)"
              class="num text-base font-medium text-ink-gray-9"
              data-envio-paquete-monto
              >{{ amountText(row) }}</span
            >
          </div>
          <p class="text-base text-ink-gray-9">
            {{ [whereOf(row), carrierOf(row)].filter(Boolean).join(' · ') }}
          </p>
          <p
            v-if="row.message"
            class="text-sm text-ink-amber-8"
            data-envio-paquete-mensaje
          >
            {{ row.message }}
          </p>
          <p v-if="actionError" role="alert" class="text-sm text-ink-red-7">
            {{ actionError }}
          </p>
        </div>

        <!-- Primary & allowed actions -->
        <div class="flex flex-wrap gap-2" data-envio-paquete-acciones>
          <Button
            v-if="primaryAction"
            variant="solid"
            class="min-h-11"
            :loading="busy === primaryAction"
            :label="actionLabel(primaryAction)"
            :data-envio-paquete-accion="primaryAction"
            @click="runAction(primaryAction)"
          />
          <Button
            v-for="act in secondaryActions"
            :key="act"
            class="min-h-11"
            :loading="busy === act"
            :label="actionLabel(act)"
            :data-envio-paquete-accion="act"
            @click="runAction(act)"
          />
        </div>

        <!-- Inline confirmation for cancel or another_parcel reason -->
        <div
          v-if="confirmCancel"
          class="rounded-6 bg-surface-gray-1 p-4 space-y-3"
          data-envio-confirmar-cancelar
        >
          <p class="text-base text-ink-gray-9">
            {{ __('Cancel this shipment and void its label?', null, 'Envios') }}
          </p>
          <div class="flex gap-2">
            <Button
              variant="solid"
              class="min-h-11"
              :loading="busy === 'cancel'"
              :label="__('Cancel shipment', null, 'Envios')"
              data-envio-cancelar-si
              @click="doCancel"
            />
            <Button
              class="min-h-11"
              :label="__('Back', null, 'Envios')"
              @click="confirmCancel = false"
            />
          </div>
        </div>

        <div
          v-if="anotherMode"
          class="rounded-6 bg-surface-gray-1 p-4 space-y-3"
          data-envio-otro-paquete
        >
          <Field
            v-model="anotherReason"
            :label="__('Reason for another parcel', null, 'Envios')"
            data-envio-otro-motivo
          />
          <div class="flex gap-2">
            <Button
              variant="solid"
              class="min-h-11"
              :loading="busy === 'another_parcel'"
              :label="__('Send another parcel', null, 'Envios')"
              data-envio-otro-crear
              @click="doAnotherParcel"
            />
            <Button
              class="min-h-11"
              :label="__('Back', null, 'Envios')"
              @click="anotherMode = false"
            />
          </div>
        </div>

        <!-- Progress steps -->
        <ol v-if="steps" class="grid grid-cols-5 gap-2" data-envio-pasos>
          <li
            v-for="step in steps"
            :key="step.key"
            class="rounded-4 px-2 py-2 text-center text-sm"
            :class="
              step.current
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)] font-medium'
                : step.done
                  ? 'bg-surface-gray-2 text-ink-gray-9'
                  : 'bg-surface-gray-1 text-[var(--muelle-on-surface-variant)]'
            "
          >
            {{ step.label }}
          </li>
        </ol>

        <!-- Labels -->
        <ListGroup v-if="detail?.labels?.length" tag="ul" data-envio-etiquetas>
          <li
            v-for="lbl in detail.labels"
            :key="`${lbl.sha256}-${lbl.version}`"
            class="flex items-center justify-between gap-2 px-4 py-3"
            :data-envio-etiqueta="lbl.sha256"
          >
            <div class="min-w-0 flex-1">
              <span class="block text-base text-ink-gray-9">
                {{ lbl.format }} · v{{ lbl.version }}
              </span>
              <span
                class="block text-sm text-[var(--muelle-on-surface-variant)]"
              >
                {{
                  lbl.void
                    ? __('Void', null, 'Envios')
                    : lbl.printed_at
                      ? __(
                          'Printed {0}',
                          [momentText(lbl.printed_at)],
                          'Envios',
                        )
                      : __('Ready to print', null, 'Envios')
                }}
              </span>
            </div>
            <Button
              v-if="!lbl.void && lbl.ready"
              class="min-h-11 flex-none"
              :label="__('Print label', null, 'Envios')"
              @click="doPrint"
            />
          </li>
        </ListGroup>

        <!-- Parcels -->
        <ListGroup v-if="detail?.parcels?.length" tag="ul" data-envio-paquetes>
          <li
            v-for="box in detail.parcels"
            :key="box.ref"
            class="flex items-center justify-between gap-2 px-4 py-3"
          >
            <div class="min-w-0 flex-1">
              <span class="block text-base font-medium text-ink-gray-9">
                {{ box.tracking_number || box.ref }}
              </span>
              <span
                class="num block text-sm text-[var(--muelle-on-surface-variant)]"
              >
                {{ box.length }}×{{ box.width }}×{{ box.height }}
                {{ box.size_unit }} · {{ box.weight }} {{ box.weight_unit }}
              </span>
            </div>
            <a
              v-if="box.tracking_url"
              :href="box.tracking_url"
              target="_blank"
              rel="noopener"
              class="min-h-11 inline-flex items-center text-sm font-medium text-ink-gray-9"
            >
              {{ __('Track', null, 'Envios') }}
            </a>
          </li>
        </ListGroup>

        <!-- Failed marketplace notices -->
        <ListGroup v-if="detail?.notices?.length" tag="ul" data-envio-avisos>
          <li
            v-for="notice in detail.notices"
            :key="notice.notice || notice.name"
            class="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            :data-envio-aviso="notice.notice || notice.name"
          >
            <div class="min-w-0 flex-1">
              <span class="block text-base text-ink-gray-9">{{
                notice.event || notice.channel
              }}</span>
              <span
                class="block text-sm text-[var(--muelle-on-surface-variant)]"
                >{{ notice.error || notice.message }}</span
              >
            </div>
            <div class="flex gap-2">
              <Button
                class="min-h-11"
                :label="__('Retry', null, 'Envios')"
                :data-envio-aviso-reintentar="notice.notice || notice.name"
                @click="retryNotice(notice.notice || notice.name)"
              />
              <Button
                variant="ghost"
                class="min-h-11"
                :label="__('Dismiss', null, 'Envios')"
                :data-envio-aviso-descartar="notice.notice || notice.name"
                @click="dismissNotice(notice.notice || notice.name)"
              />
            </div>
          </li>
        </ListGroup>

        <!-- Charges -->
        <ListGroup v-if="detail?.charges?.length" tag="ul" data-envio-cargos>
          <li
            v-for="(charge, idx) in detail.charges"
            :key="idx"
            class="flex items-center justify-between gap-2 px-4 py-3"
          >
            <span class="text-base text-ink-gray-9">{{
              charge.note || charge.kind
            }}</span>
            <span class="num text-base text-ink-gray-9">{{
              formatMoney(charge.amount, charge.currency)
            }}</span>
          </li>
        </ListGroup>

        <!-- Linked orders -->
        <ListGroup v-if="row.orders?.length" tag="ul" data-envio-pedidos>
          <li
            v-for="ord in row.orders"
            :key="ord.order_id || ord.name"
            class="px-4 py-3 text-base text-ink-gray-9"
          >
            {{ ord.name || ord.order_id }}
          </li>
        </ListGroup>

        <!-- Tracking history -->
        <ListGroup v-if="detail?.history?.length" tag="ul" data-envio-historial>
          <li v-for="(ev, idx) in detail.history" :key="idx" class="px-4 py-3">
            <span class="block text-base text-ink-gray-9">{{
              ev.text || ev.status
            }}</span>
            <span class="block text-sm text-[var(--muelle-on-surface-variant)]">
              {{ [ev.place, momentText(ev.at)].filter(Boolean).join(' · ') }}
            </span>
          </li>
        </ListGroup>
      </div>
    </div>

    <EnvioSheet
      v-if="sheetMounted"
      v-model:open="sheetOpen"
      :shipment="shipmentName"
      @changed="load"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AppBar,
  Button,
  EmptyState,
  Field,
  ListGroup,
  StatusChip,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { newRequestId } from '@/composables/useTapWrites'
import { formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { readFailure } from '@/utils/readFailure'
import { enviosApi } from '@/components/envios/api'
import { printLabels } from '@/components/envios/impresion'
import { momentText, nextDay, shopDate } from '@/components/envios/momentos'
import {
  actionLabel,
  amountText,
  carrierOf,
  nextOf,
  stateOf,
  stepsOf,
  titleOf,
  whereOf,
} from '@/components/envios/palabras'

const EnvioSheet = defineAsyncComponent(
  () => import('@/components/envios/EnvioSheet.vue'),
)

const route = useRoute()
const router = useRouter()

const loading = ref(false)
const failure = ref(null)
const data = ref(null)
const busy = ref('')
const actionError = ref('')
const confirmCancel = ref(false)
const anotherMode = ref(false)
const anotherReason = ref('')
const sheetMounted = ref(false)
const sheetOpen = ref(false)

const shipmentName = computed(() => String(route.params.name || ''))
const row = computed(() => data.value?.shipments?.[0] || null)
const detail = computed(() => data.value?.detail || null)
const steps = computed(() => (row.value ? stepsOf(row.value) : null))
const primaryAction = computed(() => (row.value ? nextOf(row.value) : ''))
const secondaryActions = computed(() =>
  (row.value?.actions || []).filter(
    (act) =>
      act !== primaryAction.value && act !== 'save_address' && actionLabel(act),
  ),
)

async function load() {
  if (!shipmentName.value) return
  loading.value = true
  failure.value = null
  actionError.value = ''
  try {
    data.value = await enviosApi('draft', { shipment: shipmentName.value })
  } catch (error) {
    failure.value = readFailure(error)
  } finally {
    loading.value = false
  }
}

async function doPrint() {
  busy.value = 'print'
  actionError.value = ''
  try {
    const out = await printLabels([shipmentName.value], {
      phone: isPhone.value,
    })
    if (!out.ok) actionError.value = out.reason
    else load()
  } catch (error) {
    actionError.value = errorText(
      error,
      __('The label could not be printed.', null, 'Envios'),
    )
  } finally {
    busy.value = ''
  }
}

async function doCancel() {
  busy.value = 'cancel'
  actionError.value = ''
  try {
    const answer = await enviosApi('cancel', {
      shipment: shipmentName.value,
      request_id: newRequestId(),
    })
    if (answer?.result === 'refused') actionError.value = answer.message
    else {
      confirmCancel.value = false
      load()
    }
  } catch (error) {
    actionError.value = errorText(error)
  } finally {
    busy.value = ''
  }
}

async function doAnotherParcel() {
  busy.value = 'another_parcel'
  actionError.value = ''
  try {
    const answer = await enviosApi('another_parcel', {
      shipment: shipmentName.value,
      reason: anotherReason.value.trim(),
      request_id: newRequestId(),
    })
    if (answer?.result === 'refused') actionError.value = answer.message
    else if (answer?.shipment) {
      anotherMode.value = false
      anotherReason.value = ''
      router.push({ name: 'EnvioPaquete', params: { name: answer.shipment } })
    }
  } catch (error) {
    actionError.value = errorText(error)
  } finally {
    busy.value = ''
  }
}

async function runAction(act) {
  actionError.value = ''
  if (
    act === 'quote' ||
    act === 'resolve' ||
    act === 'watch' ||
    act === 'register'
  ) {
    sheetMounted.value = true
    sheetOpen.value = true
    return
  }
  if (act === 'print') return doPrint()
  if (act === 'cancel') {
    confirmCancel.value = true
    return
  }
  if (act === 'another_parcel') {
    anotherMode.value = true
    return
  }
  busy.value = act
  try {
    if (act === 'return') {
      const answer = await enviosApi('make_return', {
        shipment: shipmentName.value,
        request_id: newRequestId(),
      })
      if (answer?.result === 'refused') actionError.value = answer.message
      else if (answer?.shipment)
        router.push({ name: 'EnvioPaquete', params: { name: answer.shipment } })
    } else if (act === 'pickup') {
      const answer = await enviosApi('pickup', {
        shipments: [shipmentName.value],
        window: {
          date: nextDay(shopDate()),
          from_time: '09:00',
          to_time: '18:00',
        },
        request_id: newRequestId(),
      })
      if (answer?.result === 'refused') actionError.value = answer.message
      else load()
    } else if (act === 'manifest') {
      const answer = await enviosApi('manifest', {
        shipments: [shipmentName.value],
        request_id: newRequestId(),
      })
      if (answer?.result === 'refused') actionError.value = answer.message
      else load()
    }
  } catch (error) {
    actionError.value = errorText(error)
  } finally {
    busy.value = ''
  }
}

async function retryNotice(notice) {
  actionError.value = ''
  try {
    const answer = await enviosApi('retry_notice', {
      shipment: shipmentName.value,
      notice,
    })
    if (answer?.result === 'refused') actionError.value = answer.message
    else load()
  } catch (error) {
    actionError.value = errorText(error)
  }
}

async function dismissNotice(notice) {
  actionError.value = ''
  try {
    const answer = await enviosApi('dismiss_notice', {
      shipment: shipmentName.value,
      notice,
    })
    if (answer?.result === 'refused') actionError.value = answer.message
    else load()
  } catch (error) {
    actionError.value = errorText(error)
  }
}

watch(shipmentName, load)
onMounted(load)
</script>
