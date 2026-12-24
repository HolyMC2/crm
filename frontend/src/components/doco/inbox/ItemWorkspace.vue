<template>
  <div
    class="scb min-h-0 flex-1 overflow-y-auto bg-surface-base"
    data-testid="item-workspace"
  >
    <div v-if="doctype !== 'CRM Deal' || !enabled" class="p-6">
      <h2 class="text-base font-semibold">{{ __('Artículos y ventas') }}</h2>
      <p class="mt-2 text-sm text-ink-gray-6">
        {{
          doctype !== 'CRM Deal'
            ? __(
                'Convierte este prospecto en un trato para guardar artículos, cotizaciones y órdenes de venta.',
              )
            : __(
                'Activa el panel de documentos de venta en Marketing Settings para trabajar con artículos y ventas.',
              )
        }}
      </p>
      <Button class="mt-4" @click="$emit('catalog')">{{
        __('Consultar catálogo')
      }}</Button>
    </div>
    <template v-else>
      <!-- the tab already names this page: its actions come first -->
      <header
        class="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-3 pt-3 sm:px-5 sm:pt-4"
      >
        <Button
          :disabled="!data?.can_write"
          variant="solid"
          size="lg"
          class="max-sm:flex-1"
          :icon-left="LucidePlus"
          @click="openPicker"
          >{{ __('Agregar artículos') }}</Button
        >
        <a
          v-if="intakeHref"
          :href="intakeHref"
          class="press inline-flex min-h-10 items-center gap-1.5 rounded-full bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-9"
        >
          <span class="lucide-wrench size-4" aria-hidden="true" />
          {{ __('Nueva reparación') }}</a
        >
      </header>
      <div
        v-if="error"
        role="alert"
        class="mx-3 mt-3 rounded-6 bg-surface-red-2 p-3 text-sm text-ink-red-8 sm:mx-5"
      >
        {{ error }}
      </div>
      <div
        v-if="notice"
        role="status"
        class="mx-3 mt-3 rounded-6 bg-surface-gray-2 p-3 text-sm text-ink-gray-8 sm:mx-5"
      >
        {{ notice }}
      </div>
      <div
        v-if="loading && !data"
        role="status"
        class="mx-auto flex max-w-5xl flex-col gap-2 p-3 sm:p-5"
      >
        <span class="sr-only">{{
          __('Cargando artículos y documentos…')
        }}</span>
        <span class="skel block h-40 rounded-7" />
        <span class="skel block h-20 rounded-7" />
      </div>
      <div
        v-if="data"
        class="mx-auto flex max-w-5xl flex-col gap-5 p-3 pb-6 sm:p-5"
      >
        <section :aria-label="__('Artículos vinculados')">
          <div class="mb-2 flex items-center gap-1">
            <select
              v-if="salesDocuments.length"
              v-model="selectedKey"
              aria-label="Documento de artículos"
              class="min-h-10 min-w-0 max-w-full truncate rounded-full border-0 bg-surface-gray-2 py-1.5 pl-4 pr-9 text-sm font-medium text-ink-gray-9 max-sm:flex-1"
            >
              <option
                v-for="doc in salesDocuments"
                :key="key(doc)"
                :value="key(doc)"
              >
                {{ label(doc.doctype) }} · {{ doc.name }} · {{ status(doc) }}
              </option>
            </select>
            <Button
              class="ml-auto flex-none"
              variant="ghost"
              size="lg"
              :disabled="loading"
              :icon="LucideRefreshCw"
              :aria-label="__('Actualizar ventas')"
              @click="refresh"
            />
          </div>
          <p
            v-if="!salesDocuments.length && !shown"
            class="rounded-7 bg-surface-gray-1 px-4 py-8 text-center text-sm text-ink-gray-6"
          >
            {{
              __(
                'Agrega artículos para crear una cotización guardada en este trato.',
              )
            }}
          </p>
          <div v-else class="overflow-hidden rounded-7 bg-surface-gray-1">
            <!-- a table on a desk; on a phone each line is two rows of its own:
                 what it is and its amount, then how many and at what price -->
            <table class="block w-full text-left text-sm sm:table">
              <thead
                class="hidden text-xs text-ink-gray-6 sm:table-header-group"
              >
                <tr>
                  <th class="px-4 py-2.5 font-medium">{{ __('Artículo') }}</th>
                  <th class="px-3 py-2.5 text-center font-medium">
                    {{ __('Cantidad') }}
                  </th>
                  <th class="px-3 py-2.5 text-right font-medium">
                    {{ __('Precio') }}
                  </th>
                  <th class="px-4 py-2.5 text-right font-medium">
                    {{ __('Importe') }}
                  </th>
                  <th v-if="editable" class="w-10">
                    <span class="sr-only">{{ __('Quitar') }}</span>
                  </th>
                </tr>
              </thead>
              <tbody
                class="block divide-y divide-outline-gray-1 sm:table-row-group"
              >
                <tr v-if="detailLoading" class="block sm:table-row">
                  <td
                    :colspan="editable ? 5 : 4"
                    class="block p-4 sm:table-cell"
                  >
                    <span class="sr-only">{{ __('Cargando artículos…') }}</span>
                    <span class="skel block h-10 rounded-5" />
                  </td>
                </tr>
                <template v-else
                  ><tr
                    v-for="line in shown?.lines || []"
                    :key="line.name"
                    class="grid grid-cols-[1fr_auto] items-center gap-x-3 px-4 py-3 sm:table-row sm:p-0"
                    :data-item-line="line.name"
                  >
                    <td class="min-w-0 sm:px-4 sm:py-3">
                      <a
                        :href="desk('Item', line.item_code)"
                        target="_blank"
                        rel="noopener"
                        class="font-medium leading-snug text-ink-gray-9 hover:underline"
                        >{{ line.item_name || line.item_code }}</a
                      >
                      <div class="num mt-0.5 text-xs text-ink-gray-6">
                        {{ line.item_code
                        }}<span v-if="line.discount_percentage"
                          >, {{ line.discount_percentage }}%
                          {{ __('descuento') }}</span
                        >
                      </div>
                      <p
                        v-if="refusals[line.name]"
                        role="alert"
                        class="mt-1 text-xs text-ink-red-7"
                        data-item-line-reason
                      >
                        {{ refusals[line.name] }}
                      </p>
                    </td>
                    <td
                      class="mt-2 flex items-center gap-2 max-sm:order-3 sm:mt-0 sm:table-cell sm:px-3 sm:py-2 sm:text-center"
                    >
                      <span
                        v-if="editable"
                        class="inline-flex items-center rounded-full bg-surface-gray-3"
                      >
                        <button
                          type="button"
                          :class="step"
                          :disabled="
                            locked || unsaved(line) || Number(line.qty) <= 1
                          "
                          :aria-label="__('Uno menos') + ' ' + line.item_name"
                          data-qty-less
                          @click="stepQuantity(line, -1)"
                        >
                          <span
                            class="lucide-minus size-4"
                            aria-hidden="true"
                          />
                        </button>
                        <input
                          :value="line.qty"
                          type="number"
                          inputmode="decimal"
                          min="0.001"
                          max="999"
                          step="any"
                          :disabled="locked || unsaved(line)"
                          :aria-label="__('Cantidad') + ' ' + line.item_name"
                          class="num h-9 w-11 border-0 bg-transparent p-0 text-center text-sm font-semibold text-ink-gray-9 [appearance:textfield] focus:ring-0 [&::-webkit-inner-spin-button]:appearance-none"
                          @focus="$event.target.select()"
                          @change="updateQuantity(line, $event)"
                        />
                        <button
                          type="button"
                          :class="step"
                          :disabled="
                            locked || unsaved(line) || Number(line.qty) >= 999
                          "
                          :aria-label="__('Uno más') + ' ' + line.item_name"
                          data-qty-more
                          @click="stepQuantity(line, 1)"
                        >
                          <span class="lucide-plus size-4" aria-hidden="true" />
                        </button> </span
                      ><span v-else class="num">{{ line.qty }}</span>
                      <span class="text-xs text-ink-gray-6 sm:ml-1.5">{{
                        unitLabel(line.uom, line.qty)
                      }}</span>
                      <!-- a phone reads the price beside how many -->
                      <span class="num text-xs text-ink-gray-6 sm:hidden"
                        >× {{ money(line.rate, shown.currency) }}</span
                      >
                    </td>
                    <td
                      class="num hidden whitespace-nowrap px-3 py-3 text-right sm:table-cell"
                    >
                      {{ money(line.rate, shown.currency) }}
                    </td>
                    <td
                      class="num self-start whitespace-nowrap text-right font-semibold max-sm:order-2 sm:px-4 sm:py-3"
                      :class="line.pending ? 'text-ink-gray-6' : undefined"
                      :aria-busy="line.pending ? 'true' : undefined"
                      data-item-line-amount
                    >
                      {{ money(line.amount, shown.currency) }}
                    </td>
                    <td
                      v-if="editable"
                      class="mt-2 justify-self-end max-sm:order-4 sm:mt-0 sm:px-2"
                    >
                      <Button
                        variant="ghost"
                        :icon="LucideX"
                        :disabled="locked || unsaved(line)"
                        :aria-label="__('Quitar') + ' ' + line.item_name"
                        @click="removeLine(line)"
                      />
                    </td></tr
                ></template>
              </tbody>
              <tfoot
                v-if="shown && !detailLoading"
                class="block bg-surface-gray-2 sm:table-footer-group"
              >
                <tr class="flex items-center justify-between sm:table-row">
                  <td colspan="3" class="px-4 py-3 text-sm text-ink-gray-7">
                    {{ __('Total con impuestos') }}
                  </td>
                  <td
                    class="num whitespace-nowrap px-4 py-3 text-right text-lg font-semibold text-ink-gray-9"
                    :class="shown.pending ? '!text-ink-gray-6' : undefined"
                    :aria-busy="shown.pending ? 'true' : undefined"
                    data-item-total
                  >
                    {{ money(shown.total, shown.currency) }}
                  </td>
                  <td v-if="editable" class="max-sm:hidden" />
                </tr>
              </tfoot>
            </table>
          </div>
          <div
            v-if="selectedDoc"
            class="mt-3 flex flex-wrap items-center gap-2"
          >
            <Button
              v-if="
                selectedDoc.doctype === 'Quotation' &&
                selectedDoc.docstatus !== 2 &&
                data.can_write
              "
              :disabled="!!acting || detailLoading || !shown?.lines.length"
              @click="openOrder"
              >{{ __('Crear orden de venta') }}</Button
            >
            <Button
              v-if="
                selectedDoc.doctype === 'Sales Order' &&
                data.can_write &&
                data.can_invoice
              "
              :disabled="!!acting || selectedDoc.docstatus !== 1"
              :loading="acting === 'invoice'"
              @click="invoice"
              >{{ __('Crear factura · borrador') }}</Button
            >
            <Button
              v-if="
                selectedDoc.doctype === 'Sales Order' &&
                selectedDoc.docstatus === 0 &&
                data.can_write
              "
              variant="solid"
              :disabled="!!acting"
              :loading="acting === 'confirm'"
              @click="confirmOrder"
              >{{ __('Confirm order') }}</Button
            >
            <!-- the next steps (issue, collect, return) live in the shared panel -->
            <Button variant="subtle" @click="$emit('documents')">{{
              __('See documents and next steps')
            }}</Button>
          </div>
          <p
            v-if="actionError && !orderConfirm"
            role="alert"
            class="mt-2 text-sm text-ink-red-7"
            data-item-action-reason
          >
            {{ actionError }}
          </p>
        </section>

        <section :aria-label="__('Estadísticas de ventas')">
          <!-- this deal, or everything the customer bought -->
          <Segmented
            v-if="data.customers.length"
            v-model="scope"
            class="mb-2 sm:max-w-md"
            :label="__('Alcance de estadísticas')"
            :options="[
              { value: 'deal', label: __('Este trato') },
              { value: 'customer', label: __('Todo el cliente') },
            ]"
          />
          <div
            v-for="g in totals"
            :key="g.company + g.currency"
            class="mb-2 last:mb-0"
          >
            <!-- the company and currency only when there is more than one to tell apart -->
            <p
              v-if="totals.length > 1"
              class="mb-1 px-1 text-xs text-ink-gray-6"
            >
              {{ g.company }}, {{ g.currency }}
            </p>
            <dl
              class="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
              :title="counted"
            >
              <div
                v-for="metric in metrics"
                :key="metric.key"
                class="rounded-7 bg-surface-gray-1 px-4 py-3"
              >
                <dt class="text-xs text-ink-gray-6">{{ metric.label }}</dt>
                <dd
                  class="num mt-0.5 text-lg font-semibold"
                  :class="
                    metric.key === 'outstanding' && g.outstanding > 0
                      ? 'text-ink-red-7'
                      : 'text-ink-gray-9'
                  "
                >
                  {{
                    metric.key === 'count'
                      ? g.count
                      : money(g[metric.key], g.currency)
                  }}
                </dd>
              </div>
            </dl>
          </div>
          <p
            v-if="!totals.length"
            class="rounded-7 bg-surface-gray-1 px-4 py-3 text-sm text-ink-gray-6"
          >
            {{ __('Sin facturas confirmadas en este alcance.') }}
          </p>
          <p
            v-if="scope === 'deal' && repairAdvance > 0"
            class="mt-2 px-1 text-sm text-ink-gray-7"
          >
            {{
              __(
                'Anticipo recibido en reparaciones de este trato: {0}. Un anticipo no es una factura.',
                [money(repairAdvance, repairCurrency)],
              )
            }}
          </p>
          <p
            v-if="scope === 'customer' && data.customer_history_restricted"
            class="mt-2 px-1 text-xs text-ink-amber-9"
          >
            {{
              __(
                'Tu rol no permite consultar todo el historial de facturación.',
              )
            }}
          </p>
        </section>

        <section :aria-label="__('Historial del trato')">
          <div class="mb-1 flex items-center gap-1">
            <FilterChips
              class="-ml-4 min-w-0 flex-1"
              :label="__('Tipo de documento')"
              :chips="historyChips"
              :model-value="typeFilter"
              @update:model-value="(dt) => (typeFilter = dt)"
            />
            <button
              type="button"
              class="press flex size-10 flex-none items-center justify-center rounded-full text-ink-gray-7"
              :title="
                oldest
                  ? __('Más antiguos primero')
                  : __('Más recientes primero')
              "
              :aria-label="
                oldest
                  ? __('Más antiguos primero')
                  : __('Más recientes primero')
              "
              data-history-order
              @click="oldest = !oldest"
            >
              <span
                :class="
                  oldest
                    ? 'lucide-arrow-up-narrow-wide'
                    : 'lucide-arrow-down-wide-narrow'
                "
                class="size-5"
                aria-hidden="true"
              />
            </button>
          </div>
          <ListGroup tag="ol">
            <li v-for="doc in visibleHistory" :key="key(doc)">
              <ListRow
                :icon="docIcon(doc.doctype)"
                strong
                :title="label(doc.doctype)"
                v-bind="docDoor(doc)"
                :selected="isSale(doc) && key(doc) === selectedKey"
              >
                <template #subtitle>
                  <span class="num">{{ doc.name }}</span
                  ><template v-if="doc.device_model"
                    >, {{ doc.device_model }}</template
                  >
                  <span class="block">
                    {{ formatDate(doc.date, { relative: false }) }}
                    <template v-if="doc.doctype === 'Repair Order'">
                      <span v-if="Number(doc.quote_amount)" class="num"
                        >{{ __('Cotización') }}
                        {{ money(doc.quote_amount, doc.ro_currency) }}</span
                      >
                      <span v-if="Number(doc.advance_amount)" class="num">
                        {{ __('Anticipo recibido') }}
                        {{ money(doc.advance_amount, doc.ro_currency) }}</span
                      >
                    </template>
                  </span>
                </template>
                <template #trailing>
                  <span
                    v-if="doc.currency"
                    class="num whitespace-nowrap text-md font-semibold text-ink-gray-9"
                    >{{ money(doc.grand_total, doc.currency) }}</span
                  >
                  <StatusChip :label="status(doc)" tone="neutral" />
                </template>
              </ListRow>
            </li>
            <li>
              <ListRow
                icon="lucide-link"
                :title="__('Vincular documento')"
                :disabled="!data.can_write"
                class="disabled:opacity-50"
                @click="openLink"
              />
            </li>
          </ListGroup>
          <p
            v-if="!visibleHistory.length"
            class="rounded-7 bg-surface-gray-1 px-4 py-6 text-center text-sm text-ink-gray-6"
          >
            {{ __('Sin documentos en este filtro.') }}
          </p>
          <Button
            v-if="filteredHistory.length > historyLimit"
            class="mt-3"
            @click="historyLimit += 30"
            >{{ __('Mostrar más') }} ({{
              filteredHistory.length - historyLimit
            }})</Button
          >
        </section>
      </div>
    </template>
    <WorkspaceItemPicker
      v-model="pickerOpen"
      :save-error="pickerError"
      :restore="pickerRestore"
      :quote-codes="quoteCodes"
      @add="addItems"
    />
    <Dialog v-model="orderConfirm" :title="__('Crear orden de venta')" size="sm"
      ><template #default
        ><p class="text-sm text-ink-gray-7">
          {{
            __(
              'Se confirmará esta cotización y se creará una orden de venta en borrador. La cotización dejará de ser editable.',
            )
          }}
        </p>
        <div class="mt-4 flex justify-end gap-2">
          <Button
            :disabled="acting === 'order'"
            @click="orderConfirm = false"
            >{{ __('Cancelar') }}</Button
          >
          <p v-if="actionError" role="alert" class="text-sm text-ink-red-7">
            {{ actionError }}
          </p>
          <Button
            variant="solid"
            :loading="acting === 'order'"
            @click="createOrder"
            >{{ __('Confirmar y crear orden') }}</Button
          >
        </div></template
      ></Dialog
    >
    <Dialog
      v-model="linkOpen"
      :title="__('Vincular documento existente')"
      size="2xl"
      ><template #default
        ><p class="mb-3 text-sm text-ink-gray-6">
          {{
            __(
              'Borradores del mismo cliente que todavía no pertenecen a otro trato.',
            )
          }}
        </p>
        <form class="mb-3 flex flex-wrap gap-2" @submit.prevent="searchLinks">
          <select
            v-model="linkType"
            aria-label="Tipo a vincular"
            class="rounded-4 border border-outline-gray-2 bg-surface-base text-sm"
            @change="searchLinks"
          >
            <option value="Sales Order">{{ __('Orden de venta') }}</option>
            <option value="Sales Invoice">{{ __('Factura') }}</option></select
          ><span class="relative min-w-0 flex-1"
            ><input
              v-model="linkQuery"
              type="search"
              enterkeyhint="search"
              aria-label="Número de documento"
              :placeholder="__('Número de documento')"
              class="w-full rounded-4 border border-outline-gray-2 bg-surface-base pr-8 text-sm"
              @input="searchLinksSoon" /><LucideLoaderCircle
              v-if="linkLoading"
              class="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-ink-gray-5"
              aria-hidden="true"
          /></span>
        </form>
        <p v-if="linkError" role="alert" class="mb-3 text-sm text-ink-red-7">
          {{ linkError }}
        </p>
        <div class="max-h-80 overflow-auto divide-y divide-outline-gray-1">
          <div
            v-for="doc in linkResults"
            :key="doc.name"
            class="flex items-center justify-between gap-3 py-3 text-sm"
          >
            <div>
              <p class="font-medium">{{ doc.name }}</p>
              <p class="text-xs text-ink-gray-5">
                {{ doc.customer }} · {{ doc.company }}
              </p>
            </div>
            <Button
              :disabled="!!linking || linkLoading"
              :loading="linking === doc.name"
              @click="linkDoc(doc)"
              >{{ __('Vincular') }}</Button
            >
          </div>
        </div>
        <p
          v-if="!linkResults.length && !linkLoading"
          class="py-3 text-sm text-ink-gray-5"
        >
          {{
            __(
              'Sin borradores disponibles. El trato necesita un cliente ERP vinculado.',
            )
          }}
        </p></template
      ></Dialog
    >
  </div>
</template>

<script setup>
import { errorText, lost } from '@/utils/errorText'
import {
  computed,
  onBeforeUnmount,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { Button, Dialog, call, toast } from 'frappe-ui'
import LucideLoaderCircle from '~icons/lucide/loader-circle'
import { formatMoney } from '@/composables/crmFormat'
import { reloadSalesSummary } from '@/composables/salesDocs'
import { newRequestId, useTapWrites } from '@/composables/useTapWrites'
import { addedIn, keptIn, quoteOnScreen } from '@/utils/quoteLines'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { tallerIntakeHref, tallerOrderHref } from '@/utils/repairOrders'
import { useRoute } from 'vue-router'
import WorkspaceItemPicker from './WorkspaceItemPicker.vue'
import LucideRefreshCw from '~icons/lucide/refresh-cw'
import LucidePlus from '~icons/lucide/plus'
import LucideX from '~icons/lucide/x'
import LucideLink from '~icons/lucide/link'
import { formatDate, unitLabel } from '@/utils/display'
import {
  FilterChips,
  ListGroup,
  ListRow,
  Segmented,
  StatusChip,
} from '@/components/ui'

const props = defineProps({
  deal: String,
  doctype: String,
  enabled: Boolean,
  hasTaller: Boolean,
})
defineEmits(['catalog', 'documents'])
const route = useRoute()
const intakeHref = computed(() =>
  props.hasTaller && data.value?.can_write
    ? tallerIntakeHref(props.deal, route.fullPath)
    : null,
)
const data = ref(null),
  detail = ref(null),
  error = ref(''),
  notice = ref('')
const loading = ref(false),
  detailLoading = ref(false)
const pickerOpen = ref(false),
  orderConfirm = ref(false)
// The quote's line writes still saving, in tap order, and why a refused one came back.
const ops = shallowRef([]),
  refusals = reactive({})
// Quote writes that ended refused, or lost and not kept: «Crear orden de venta»
// tapped before one of them ended does not run on lines the worker did not see.
let failedWrites = 0
// The document step whose button spins ('order', 'confirm', 'invoice') and its refusal.
const acting = ref(''),
  actionError = ref('')
// A refused «Guardar en cotización» reopens the picker as chosen, with the reason.
const pickerError = ref(''),
  pickerRestore = ref(null)
const linking = ref('')
const selectedKey = ref(''),
  // A deal's summary counts the deal's own documents; the customer's whole
  // history (other deals' invoices) is an explicit opt-in, never the default.
  scope = ref('deal'),
  typeFilter = ref(''),
  oldest = ref(false),
  historyLimit = ref(30)
const linkOpen = ref(false),
  linkType = ref('Sales Order'),
  linkQuery = ref(''),
  linkResults = ref([]),
  linkLoading = ref(false),
  linkError = ref('')
let alive = true,
  readInside = false,
  detailRead = null,
  request = 0,
  detailRequest = 0,
  linkRequest = 0
const api = (method, params = {}) =>
  call(`doco_marketing.api.item_workspace.${method}`, {
    deal: props.deal,
    ...params,
  })
const quoteApi = (method, params) =>
  call(`doco_marketing.api.sales_docs.${method}`, {
    deal: props.deal,
    ...params,
  })
const key = (d) => `${d.doctype}:${d.name}`
const isSale = (d) =>
  ['Quotation', 'Sales Order', 'Sales Invoice', 'POS Invoice'].includes(
    d.doctype,
  )
const label = (dt) =>
  ({
    Quotation: __('Cotización'),
    'Sales Order': __('Orden de venta'),
    'Sales Invoice': __('Factura'),
    'POS Invoice': __('Venta POS'),
    'Payment Entry': __('Pago'),
    'Repair Order': __('Reparación'),
  })[dt] || dt
const status = (d) =>
  d.docstatus === 2
    ? __('Cancelado')
    : d.docstatus === 0 && d.doctype !== 'Repair Order'
      ? __('Borrador')
      : __(d.status || 'Confirmado')
const desk = (dt, name) =>
  `/app/${dt.toLowerCase().replaceAll(' ', '-')}/${encodeURIComponent(name)}`
const money = (value, currency) => formatMoney(Number(value || 0), currency)
const message = (e) =>
  errorText(e, __('No se pudo completar la operación.'), '\n')
const counted = __(
  'Importes de facturas confirmadas, netos de devoluciones. Cotizaciones y órdenes no suman ventas.',
)
const step =
  'press flex size-9 items-center justify-center rounded-full text-ink-gray-8 disabled:opacity-40'
const metrics = [
  { key: 'invoiced', label: __('Facturado') },
  { key: 'paid', label: __('Pagado') },
  { key: 'outstanding', label: __('Saldo pendiente') },
  { key: 'count', label: __('Facturas') },
]
const totals = computed(
  () =>
    (scope.value === 'customer'
      ? data.value?.customer_totals
      : data.value?.totals) || [],
)
const repairOrders = computed(
  () => data.value?.documents.filter((d) => d.doctype === 'Repair Order') || [],
)
const repairAdvance = computed(() =>
  repairOrders.value.reduce((sum, d) => sum + Number(d.advance_amount || 0), 0),
)
const repairCurrency = computed(
  () => repairOrders.value.find((d) => d.ro_currency)?.ro_currency,
)
const salesDocuments = computed(
  () => data.value?.documents.filter(isSale) || [],
)
const selectedDoc = computed(() =>
  salesDocuments.value.find((d) => key(d) === selectedKey.value),
)
const draftDoc = computed(() =>
  data.value?.documents.find(
    (d) => d.doctype === 'Quotation' && d.docstatus === 0,
  ),
)
// The lines on screen: the document's last answer with the line writes still
// saving laid over it; a first add shows its quote before the server made it.
const shown = computed(() => {
  const base = detail.value
  if (base?.doctype === 'Quotation' && base.docstatus === 0)
    return quoteOnScreen(base, ops.value)
  const adds = ops.value.filter((op) => op.kind === 'add')
  if (!adds.length || draftDoc.value) return base
  return quoteOnScreen(
    {
      name: '',
      doctype: 'Quotation',
      docstatus: 0,
      currency: adds[0].currency || totals.value[0]?.currency,
      total: 0,
      lines: [],
    },
    adds,
  )
})
const editable = computed(
  () =>
    data.value?.can_write &&
    shown.value?.doctype === 'Quotation' &&
    shown.value?.docstatus === 0,
)
// Creating the order closes the draft: no line edit meanwhile.
const locked = computed(() => acting.value === 'order')
// A line an add has not saved yet has no row to edit.
const unsaved = (line) => line.name.startsWith('+')
// The open draft's item codes: the picker counts its lines against the quote cap.
const quoteCodes = computed(() =>
  editable.value ? shown.value.lines.map((line) => line.item_code) : [],
)
// Line writes close together share one read of the workspace after them.
const SETTLE_MS = 800
const writes = useTapWrites({ settle: settleRead, settleMs: SETTLE_MS })
const documentTypes = computed(() => [
  ...new Set(data.value?.documents.map((d) => d.doctype) || []),
])
const historyChips = computed(() => [
  { value: '', label: __('Todos'), count: data.value?.documents.length },
  ...documentTypes.value.map((dt) => ({ value: dt, label: label(dt) })),
])
// Literal icon classes: one built at runtime is never generated.
const DOC_ICONS = {
  Quotation: 'lucide-file-text',
  'Sales Order': 'lucide-clipboard-list',
  'Sales Invoice': 'lucide-receipt',
  'POS Invoice': 'lucide-store',
  'Payment Entry': 'lucide-banknote',
  'Repair Order': 'lucide-wrench',
}
const docIcon = (dt) => DOC_ICONS[dt] || 'lucide-file'
// A sale shows its lines up here; the rest opens where it is worked.
function docDoor(doc) {
  if (isSale(doc)) return { onClick: () => selectDocument(doc) }
  if (doc.doctype === 'Repair Order') return { href: tallerOrderHref(doc.name) }
  return {
    href: desk(doc.doctype, doc.name),
    target: '_blank',
    rel: 'noopener',
  }
}
const filteredHistory = computed(() => {
  const rows = (data.value?.documents || []).filter(
    (d) => !typeFilter.value || d.doctype === typeFilter.value,
  )
  return oldest.value ? [...rows].reverse() : rows
})
const visibleHistory = computed(() =>
  filteredHistory.value.slice(0, historyLimit.value),
)

function pickKey(documents, want = '') {
  const pick = (k) => k && documents.some((d) => key(d) === k) && k
  const next =
    documents.find((d) => d.doctype === 'Quotation' && d.docstatus === 0) ||
    documents.find(isSale)
  return pick(want) || pick(selectedKey.value) || (next ? key(next) : '')
}
// `quiet`: what is on screen stays while it reads (the read after a run of writes);
// `inside`: a read inside a write of the queue, fresh by its place in it;
// `want`: the document to show once the read has it (one a step just made).
async function refresh({ quiet = false, inside = false, want = '' } = {}) {
  if (!props.enabled || props.doctype !== 'CRM Deal') return
  const id = ++request
  const from = writes.readFrom()
  if (!quiet) {
    loading.value = true
    error.value = ''
  }
  try {
    const result = await api('get_workspace')
    if (!alive || id !== request) return
    // a write that ended or started meanwhile has its own read after its run
    if (!inside && !writes.isFresh(from)) return
    data.value = result
    if (!result.customers.length) scope.value = 'deal'
    const nextKey = pickKey(result.documents, want)
    if (selectedKey.value !== nextKey) {
      readInside = inside
      selectedKey.value = nextKey
      readInside = false
      await detailRead
    }
    // the read after a run of line writes asks the lines only for an add's unit
    else if (!quiet || shown.value?.lines.some((l) => !l.uom))
      await loadDetail({ again: true, inside })
  } catch (e) {
    if (alive && id === request && !quiet) error.value = message(e)
  } finally {
    if (alive && id === request && !quiet) loading.value = false
  }
}
function settleRead() {
  reloadSalesSummary(props.deal)
  return refresh({ quiet: true })
}
// The selected document's lines. The same document read again keeps its lines
// on screen meanwhile; one a write just answered for is not read again.
async function loadDetail({ again = false, inside = false } = {}) {
  const doc = selectedDoc.value,
    id = ++detailRequest
  const same = !!detail.value && key(detail.value) === selectedKey.value
  if (same && !again) return
  if (!same) detail.value = null
  detailLoading.value = !!doc && !same
  if (!doc) return
  const from = writes.readFrom()
  try {
    const result = await api('get_document_items', {
      doctype: doc.doctype,
      name: doc.name,
    })
    if (alive && id === detailRequest && (inside || writes.isFresh(from)))
      detail.value = result
  } catch (e) {
    if (alive && id === detailRequest) error.value = message(e)
  } finally {
    if (alive && id === detailRequest) detailLoading.value = false
  }
}
// A quote write's answer is the quote: it takes the place of the lines on screen.
function takeQuote(out) {
  const before =
    detail.value?.doctype === 'Quotation' && detail.value.name === out.quotation
      ? detail.value
      : null
  const units = new Map((before?.lines || []).map((l) => [l.name, l.uom]))
  detail.value = {
    name: out.quotation,
    doctype: 'Quotation',
    docstatus: out.docstatus,
    currency: out.currency,
    total: out.total,
    lines: out.lines.map((l) => ({ ...l, uom: units.get(l.name) || '' })),
  }
  // the history row shows the server's total at once too
  if (data.value?.documents.some((d) => key(d) === key(detail.value)))
    data.value = {
      ...data.value,
      documents: data.value.documents.map((d) =>
        key(d) === key(detail.value) ? { ...d, grand_total: out.total } : d,
      ),
    }
  selectedKey.value = key(detail.value)
}
// The last line's removal deleted the draft.
function dropQuote(name) {
  detail.value = null
  data.value = {
    ...data.value,
    documents: data.value.documents.filter(
      (d) => !(d.doctype === 'Quotation' && d.name === name),
    ),
  }
  selectedKey.value = pickKey(data.value.documents)
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// One line write in the queue: the line and the total answer at the tap; a refusal
// brings the line back with the reason; a lost answer asks the quote itself first.
function queueLine(op, request) {
  const quotation = shown.value.name
  ops.value = [...ops.value, op]
  delete refusals[op.row]
  return writes.run(async () => {
    try {
      const out = await request(quotation)
      if (!alive) return
      if (out?.deleted) return dropQuote(quotation)
      takeQuote(out)
      // an earlier write on this line that came back refused is behind this one
      delete refusals[op.row]
    } catch (e) {
      let reason = message(e)
      if (lost(e)) {
        reason = __('No connection')
        try {
          const now = await api('get_document_items', {
            doctype: 'Quotation',
            name: quotation,
          })
          if (alive && key(now) === selectedKey.value) detail.value = now
          if (keptIn(now, op)) return
        } catch {
          // the read after the run says what the server kept
        }
      }
      failedWrites++
      if (alive) refusals[op.row] = reason
      else toast.error(reason)
    } finally {
      ops.value = ops.value.filter((o) => o !== op)
    }
  })
}
// The picker shows only its own save errors.
function openPicker() {
  pickerError.value = ''
  pickerRestore.value = null
  pickerOpen.value = true
}
// The request id of a refused add, sent again with the same choice.
let addTicket = null
// «Guardar en cotización»: the picker closes and the lines show at the tap. The add
// carries a request id, so a retry after a lost answer adds nothing twice.
function addItems(items, details = {}) {
  const choice = JSON.stringify(items)
  const id = addTicket?.choice === choice ? addTicket.id : newRequestId()
  addTicket = null
  pickerOpen.value = false
  notice.value = ''
  const op = {
    kind: 'add',
    id,
    currency: Object.values(details)[0]?.currency,
    items: items.map((item) => ({
      ...item,
      item_name: details[item.item_code]?.item_name,
      rate: details[item.item_code]?.price,
    })),
  }
  // the lines go to the deal's draft quote: it is the one on screen
  if (draftDoc.value && selectedKey.value !== key(draftDoc.value))
    selectedKey.value = key(draftDoc.value)
  ops.value = [...ops.value, op]
  return writes.run(async () => {
    const send = () =>
      quoteApi('add_items_to_quotation', {
        items: choice,
        request_id: id,
      })
    // the draft as the server last answered, once the writes before this one ended
    const before = draftLines()
    try {
      let out
      try {
        out = await send()
      } catch (e) {
        if (!lost(e)) throw e
        // the same id again: the server answers a kept add with its first result
        await pause(1000)
        out = await send()
      }
      if (!alive) return
      takeQuote(out)
      if (out.warnings?.length) notice.value = out.warnings.join('\n')
    } catch (e) {
      // no answer twice: the draft read again says whether the lines are on it
      if (lost(e) && before !== undefined && (await addLanded(before, items)))
        return
      const reason = lost(e) ? __('No connection') : message(e)
      failedWrites++
      addTicket = { id, choice }
      if (!alive) return toast.error(reason)
      pickerRestore.value = { items, details }
      pickerError.value = reason
      pickerOpen.value = true
    } finally {
      ops.value = ops.value.filter((o) => o !== op)
    }
  })
}
// The deal's draft as last read (null with no draft; undefined when its lines are not on screen).
function draftLines() {
  const draft = draftDoc.value
  if (!draft) return null
  const base = detail.value
  return base?.doctype === 'Quotation' && base.name === draft.name
    ? base
    : undefined
}
// After a lost add: the deal's draft read again. When it holds the chosen lines it
// takes the screen and the picker stays closed.
async function addLanded(before, items) {
  try {
    let workspace = null
    let name = draftDoc.value?.name
    if (!name) {
      workspace = await api('get_workspace')
      name = workspace.documents.find(
        (d) => d.doctype === 'Quotation' && d.docstatus === 0,
      )?.name
      if (!name) return false
    }
    const now = await api('get_document_items', { doctype: 'Quotation', name })
    if (!addedIn(before, now, items)) return false
    if (!alive) return true
    if (workspace) data.value = workspace
    detail.value = now
    selectedKey.value = key(now)
    return true
  } catch {
    // no read either: the picker comes back with its choice
    return false
  }
}
// «−» and «+»: one more or one less, over the taps still saving.
function stepQuantity(line, by) {
  const target = { value: Math.max(1, Math.min(999, Number(line.qty) + by)) }
  return updateQuantity(line, { target })
}
function updateQuantity(line, event) {
  const qty = Number(event.target.value)
  if (!Number.isFinite(qty) || qty <= 0 || qty > 999) {
    event.target.value = line.qty
    refusals[line.name] = __(
      'La cantidad debe ser mayor que cero y no superar 999.',
    )
    return
  }
  if (qty === Number(line.qty)) return
  return queueLine(
    { kind: 'patch', row: line.name, patch: { qty } },
    (quotation) =>
      quoteApi('update_quotation_line', {
        quotation,
        row_name: line.name,
        qty,
      }),
  )
}
function removeLine(line) {
  return queueLine({ kind: 'remove', row: line.name }, (quotation) =>
    quoteApi('remove_quotation_line', { quotation, row_name: line.name }),
  )
}
// A step's request id, kept while its answer is lost: the server answers it once.
const tickets = new Map()
function ticketId(ticket) {
  if (!tickets.has(ticket)) tickets.set(ticket, newRequestId())
  return tickets.get(ticket)
}
// A step that makes or confirms a document: its own button spins until the
// server answers and the workspace shows it, behind the line writes queued before.
// `onLines`: a step on the draft's lines does not go when one of those writes did
// not save. `ticket`: the step's request id stays for a re-tap after a lost answer.
function docStep(kind, request, done, { onLines = false, ticket = '' } = {}) {
  if (acting.value) return
  const seen = failedWrites
  acting.value = kind
  actionError.value = ''
  notice.value = ''
  return writes.run(
    async () => {
      try {
        if (onLines && failedWrites !== seen) {
          const reason = __(
            'No se creó la orden: una línea no se guardó. Revísala y vuelve a intentarlo.',
          )
          if (!alive) return toast.error(reason)
          orderConfirm.value = false
          actionError.value = reason
          return
        }
        const out = await request()
        tickets.delete(ticket)
        if (!alive) return
        const want = done(out)
        reloadSalesSummary(props.deal)
        await refresh({ quiet: true, inside: true, want })
      } catch (e) {
        if (!lost(e)) tickets.delete(ticket)
        const reason = lost(e) ? __('No connection') : message(e)
        if (!alive) return toast.error(reason)
        actionError.value = reason
        // what the server kept, if it kept anything
        if (lost(e)) await refresh({ quiet: true, inside: true })
      } finally {
        if (alive) acting.value = ''
      }
    },
    { settle: false },
  )
}
function openOrder() {
  actionError.value = ''
  orderConfirm.value = true
}
function createOrder() {
  const quotation = selectedDoc.value.name
  return docStep(
    'order',
    () => quoteApi('accept_quotation', { quotation }),
    (out) => {
      orderConfirm.value = false
      notice.value = __('Orden de venta disponible:') + ' ' + out.sales_order
      return `Sales Order:${out.sales_order}`
    },
    { onLines: true },
  )
}
function confirmOrder() {
  const order = selectedDoc.value
  const ticket = `confirm:${order.name}`
  return docStep(
    'confirm',
    () =>
      quoteApi('confirm_sales_order', {
        sales_order: order.name,
        modified: order.modified || null,
        request_id: ticketId(ticket),
      }),
    () => {
      notice.value = __('Order {0} confirmed. Next: create the invoice.', [
        order.name,
      ])
      return key(order)
    },
    { ticket },
  )
}
function invoice() {
  const order = selectedDoc.value.name
  const ticket = `invoice:${order}`
  return docStep(
    'invoice',
    () =>
      api('create_invoice', {
        sales_order: order,
        request_id: ticketId(ticket),
      }),
    (out) => {
      notice.value = __('Factura en borrador:') + ' ' + out.name
      return `Sales Invoice:${out.name}`
    },
    { ticket },
  )
}
function selectDocument(doc) {
  selectedKey.value = key(doc)
}
function openLink() {
  linkOpen.value = true
  searchLinks()
}
let linkTyping = 0
function searchLinksSoon() {
  clearTimeout(linkTyping)
  linkTyping = setTimeout(searchLinks, 250)
}
async function searchLinks() {
  const id = ++linkRequest
  linkLoading.value = true
  linkError.value = ''
  linkResults.value = []
  try {
    const result = await api('find_linkable_documents', {
      doctype: linkType.value,
      query: linkQuery.value,
    })
    if (alive && id === linkRequest) linkResults.value = result
  } catch (e) {
    if (alive && id === linkRequest) linkError.value = message(e)
  } finally {
    if (alive && id === linkRequest) linkLoading.value = false
  }
}
// «Vincular»: its own button spins until the document is on the deal; the id
// goes again with a retry after a lost answer, so the server links it once.
function linkDoc(doc) {
  if (linking.value) return
  const doctype = linkType.value
  const id = newRequestId()
  linking.value = doc.name
  linkError.value = ''
  const send = () =>
    api('link_document', { doctype, name: doc.name, request_id: id })
  return writes.run(
    async () => {
      try {
        try {
          await send()
        } catch (e) {
          if (!lost(e)) throw e
          await pause(1000)
          await send()
        }
        if (!alive) return
        linkOpen.value = false
        notice.value = __('Documento vinculado.')
        reloadSalesSummary(props.deal)
        await refresh({
          quiet: true,
          inside: true,
          want: `${doctype}:${doc.name}`,
        })
      } catch (e) {
        const reason = lost(e) ? __('No connection') : message(e)
        if (!alive) return toast.error(reason)
        linkError.value = reason
      } finally {
        if (alive) linking.value = ''
      }
    },
    { settle: false },
  )
}
// A new selection reads its lines at once (a read inside a write says so).
watch(selectedKey, () => (detailRead = loadDetail({ inside: readInside })), {
  flush: 'sync',
})
watch(
  () => props.enabled,
  () => refresh(),
  { immediate: true },
)
// Repair Orders created in taller Intake appear here once the operator is back.
useReloadOnReturn(() => props.hasTaller && refresh())
onBeforeUnmount(() => {
  clearTimeout(linkTyping)
  alive = false
  request++
  detailRequest++
  linkRequest++
})
// The Bandeja keeps this pane mounted and refreshes it quietly on return.
defineExpose({ refresh })
</script>
