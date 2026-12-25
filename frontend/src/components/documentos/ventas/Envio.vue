<template>
  <!-- «Envío» card on sales & purchase documents: draws nothing where the app
       is missing, shipping is off, or the person has no shipping role. -->
  <section
    v-if="visible"
    class="px-4"
    aria-labelledby="doc-envio"
    data-testid="documento-envio"
  >
    <div class="rounded-6 bg-surface-gray-1 p-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 id="doc-envio" class="text-base font-semibold text-ink-gray-9">
          {{ __('Shipping', null, 'Envios') }}
        </h2>
        <Button
          class="min-h-11 flex-none"
          :label="
            rows.length
              ? __('See shipping', null, 'Envios')
              : __('Get the label', null, 'Envios')
          "
          data-envio-abrir-hoja
          @click="openSheet()"
        />
      </div>

      <ul v-if="rows.length" class="divide-y divide-outline-gray-1">
        <li
          v-for="row in rows"
          :key="row.shipment"
          class="flex items-center justify-between gap-2 py-2"
          :data-envio-card-row="row.shipment"
        >
          <RouterLink
            :to="{ name: 'EnvioPaquete', params: { name: row.shipment } }"
            class="min-w-0 flex-1"
          >
            <span class="flex flex-wrap items-center gap-2">
              <span class="text-base font-medium text-ink-gray-9">{{
                carrierOf(row) || titleOf(row)
              }}</span>
              <StatusChip
                :label="stateOf(row).label"
                :tone="stateOf(row).tone"
              />
            </span>
            <span
              v-if="amountText(row)"
              class="num block text-sm text-[var(--muelle-on-surface-variant)]"
              >{{ amountText(row) }}</span
            >
          </RouterLink>
          <Button
            v-if="row.actions?.includes('print')"
            variant="ghost"
            class="min-h-11 flex-none"
            :label="__('Print label', null, 'Envios')"
            @click="printRow(row)"
          />
        </li>
      </ul>
      <p v-if="printError" role="alert" class="text-sm text-ink-red-7">
        {{ printError }}
      </p>
    </div>

    <EnvioSheet
      v-if="sheetMounted"
      v-model:open="sheetOpen"
      :doctype="docType"
      :name="docName"
      :shipment="activeShipment"
      @changed="onChanged"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Button, StatusChip } from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { hasApp } from '@/utils/crmCapabilities'
import { errorText } from '@/utils/errorText'
import { APP, enviosApi, shippingChoices } from '@/components/envios/api'
import { printLabels } from '@/components/envios/impresion'
import {
  amountText,
  carrierOf,
  stateOf,
  titleOf,
} from '@/components/envios/palabras'

const EnvioSheet = defineAsyncComponent(
  () => import('@/components/envios/EnvioSheet.vue'),
)

const props = defineProps({
  record: { type: Object, required: true },
  doctype: { type: String, default: '' },
  name: { type: String, default: '' },
})

const docType = computed(() => props.doctype || props.record?.doctype || '')
const docName = computed(() => props.name || props.record?.name || '')

const enabled = ref(false)
const rows = ref([])
const sheetMounted = ref(false)
const sheetOpen = ref(false)
const activeShipment = ref('')
const printError = ref('')

const visible = computed(
  () =>
    hasApp(APP) &&
    Boolean(docType.value && docName.value) &&
    (enabled.value || rows.value.length > 0),
)

async function load() {
  if (!hasApp(APP) || !docType.value || !docName.value) {
    enabled.value = false
    rows.value = []
    return
  }
  try {
    const info = await shippingChoices()
    enabled.value = Boolean(info?.enabled)
    if (!enabled.value) {
      rows.value = []
      return
    }
    const key = `${docType.value}/${docName.value}`
    const found = await enviosApi('for_sources', {
      sources: [{ doctype: docType.value, name: docName.value }],
    })
    rows.value = found?.[key] || []
  } catch {
    enabled.value = false
    rows.value = []
  }
}

function openSheet(shipment = '') {
  activeShipment.value = shipment
  sheetMounted.value = true
  sheetOpen.value = true
}

function onChanged(row) {
  if (!row?.shipment) return
  const at = rows.value.findIndex((r) => r.shipment === row.shipment)
  if (at < 0) rows.value = [row, ...rows.value]
  else
    rows.value = rows.value.map((r) => (r.shipment === row.shipment ? row : r))
}

async function printRow(row) {
  printError.value = ''
  try {
    const out = await printLabels([row.shipment], { phone: isPhone.value })
    if (!out.ok) printError.value = out.reason
  } catch (error) {
    printError.value = errorText(
      error,
      __('The label could not be printed.', null, 'Envios'),
    )
  }
}

watch(() => [docType.value, docName.value, props.record?.modified], load, {
  immediate: true,
})
</script>
