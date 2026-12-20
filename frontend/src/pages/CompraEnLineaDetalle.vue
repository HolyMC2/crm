<template>
  <!-- One online purchase. Its facts come from Mercado Pago as they are; a
       purchase to register is one of three: goods for the shop (the catalog's
       items or new ones, where it arrives, the repairs and deals it is for:
       one paid bill linked to the purchase, so it is never booked twice), an
       expense, or set aside. Each tap shows the card it applies first; the
       receipt keeps «Deshacer». -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      :back="backTo"
      :back-label="__('Online purchases', null, 'EnLinea')"
      :context="__('Online purchases', null, 'EnLinea')"
      :title="title"
    />
    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-10">
      <div class="mx-auto w-full max-w-3xl space-y-6 px-4 pt-2">
        <EmptyState
          v-if="guard"
          role="alert"
          state="error"
          :title="guard.title"
          :message="guard.detail"
          :action="__('Retry', null, 'Compras')"
          @action="load"
        />
        <EmptyState
          v-else-if="!reading"
          role="status"
          state="loading"
          :title="__('Loading the purchase…', null, 'EnLinea')"
        />
        <template v-else>
          <section :aria-label="__('Purchase', null, 'EnLinea')">
            <div class="flex items-center gap-2">
              <StatusChip
                :label="settled ? chip.label : __('Saving…', null, 'EnLinea')"
                :tone="settled ? chip.tone : 'neutral'"
                data-en-linea-estado
              />
              <span class="text-sm text-ink-gray-6">{{
                reading.compra_mp
              }}</span>
            </div>
            <dl
              class="mt-3 grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-base"
            >
              <dt class="text-ink-gray-6">
                {{ __('Total', null, 'EnLinea') }}
              </dt>
              <dd class="num text-ink-gray-9">
                {{ money(reading.total, reading.moneda) }}
              </dd>
              <dt class="text-ink-gray-6">{{ __('Date', null, 'EnLinea') }}</dt>
              <dd class="text-ink-gray-9">{{ reading.fecha }}</dd>
              <dt class="text-ink-gray-6">
                {{ __('Paid with', null, 'EnLinea') }}
              </dt>
              <dd class="text-ink-gray-9">{{ reading.pago?.medio }}</dd>
              <template v-if="reading.vendedor">
                <dt class="text-ink-gray-6">
                  {{ __('Seller', null, 'EnLinea') }}
                </dt>
                <dd class="text-ink-gray-9">{{ reading.vendedor }}</dd>
              </template>
              <template v-if="reading.pedido">
                <dt class="text-ink-gray-6">
                  {{ __('Order', null, 'EnLinea') }}
                </dt>
                <dd class="num text-ink-gray-9">{{ reading.pedido }}</dd>
              </template>
              <template v-if="reading.factura">
                <dt class="text-ink-gray-6">
                  {{ __('Bill', null, 'EnLinea') }}
                </dt>
                <dd>
                  <RouterLink
                    class="text-ink-gray-9 underline"
                    :to="{
                      name: 'GastoFactura',
                      params: { name: reading.factura },
                    }"
                    data-en-linea-factura
                  >
                    {{ reading.factura }}
                  </RouterLink>
                  <p
                    v-if="!reading.factura_confirmada"
                    class="text-sm text-ink-gray-6"
                  >
                    {{
                      __(
                        'Register it when it arrives: that brings it into the store.',
                        null,
                        'EnLinea',
                      )
                    }}
                  </p>
                </dd>
              </template>
              <template v-if="reading.ya_registrada_en">
                <dt class="text-ink-gray-6">
                  {{ __('Registered in', null, 'EnLinea') }}
                </dt>
                <dd class="text-ink-gray-9">{{ reading.ya_registrada_en }}</dd>
              </template>
            </dl>
            <ul
              v-if="reading.articulos?.length"
              class="mt-3 divide-y divide-outline-gray-1"
            >
              <li
                v-for="(a, i) in reading.articulos"
                :key="i"
                class="flex gap-3 py-2"
              >
                <span class="min-w-0 flex-1 text-base text-ink-gray-8">{{
                  a.nombre
                }}</span>
                <span class="num flex-none text-ink-gray-7"
                  >{{ a.cantidad }} ×
                  {{ money(a.precio, reading.moneda) }}</span
                >
              </li>
            </ul>
            <p
              v-else-if="reading.sin_leer"
              class="mt-3 text-sm text-ink-gray-7"
            >
              {{
                __(
                  'Mercado Libre has not given its items yet. «Bring purchases» on the list reads them now.',
                  null,
                  'EnLinea',
                )
              }}
            </p>
          </section>

          <section
            v-if="toRegister"
            class="space-y-4"
            :aria-label="__('Register it', null, 'EnLinea')"
          >
            <Segmented
              v-model="mode"
              :options="modes"
              :label="__('What it is', null, 'EnLinea')"
              fit="content"
            />

            <!-- Goods for the shop -->
            <div
              v-if="mode === 'tienda'"
              class="space-y-4"
              data-en-linea-tienda
            >
              <div
                v-for="(l, i) in form.lineas"
                :key="i"
                class="space-y-2 border-t border-outline-gray-1 pt-3"
              >
                <p class="text-sm text-ink-gray-6">{{ l.descripcion }}</p>
                <ComprasPicker
                  v-if="!l.nuevo"
                  v-model="l.articulo"
                  :display="l.articuloLabel"
                  :label="__('Catalog item', null, 'EnLinea')"
                  :placeholder="__('Search the catalog', null, 'EnLinea')"
                  :load="(q) => comprasApi('items', { search: q })"
                  :hint="
                    l.articulo
                      ? ''
                      : __('Not in the catalog yet.', null, 'EnLinea')
                  "
                  @pick="(o) => (l.articuloLabel = o.label)"
                />
                <template v-else>
                  <label class="block text-sm text-ink-gray-7">
                    {{ __('New item name', null, 'EnLinea') }}
                    <input
                      v-model="l.nombre"
                      class="compra-campo mt-1 w-full"
                      type="text"
                      maxlength="140"
                    />
                  </label>
                  <ComprasPicker
                    v-model="l.grupo"
                    :display="l.grupo"
                    :label="__('Item group', null, 'EnLinea')"
                    :load="(q) => enLineaApi('item_groups', { search: q })"
                    :codes="false"
                  />
                </template>
                <div class="flex flex-wrap items-end gap-3">
                  <label class="flex flex-col text-sm text-ink-gray-7">
                    {{ __('Quantity', null, 'EnLinea') }}
                    <input
                      v-model.number="l.cantidad"
                      class="compra-campo num mt-1 w-24"
                      type="number"
                      min="1"
                      step="1"
                    />
                  </label>
                  <span class="num pb-2 text-ink-gray-7">{{
                    money(l.precio, reading.moneda)
                  }}</span>
                  <button
                    type="button"
                    :class="['press ml-auto', BTN.text]"
                    @click="toggleNew(l)"
                  >
                    {{
                      l.nuevo
                        ? __('Pick from the catalog', null, 'EnLinea')
                        : __('It is a new item', null, 'EnLinea')
                    }}
                  </button>
                </div>
                <div class="space-y-2" data-en-linea-reparaciones>
                  <ComprasPicker
                    :label="__('For repairs', null, 'EnLinea')"
                    :placeholder="__('Search an open repair', null, 'EnLinea')"
                    :load="(q) => enLineaApi('repairs', { search: q })"
                    clear-on-pick
                    @pick="(o) => addTo(l.reparaciones, o)"
                  />
                  <ChipList
                    :items="l.reparaciones"
                    @remove="(r) => l.reparaciones.splice(r, 1)"
                  />
                  <ChipList
                    :items="suggestionsFor(l)"
                    suggested
                    @add="(o) => addTo(l.reparaciones, o)"
                  />
                </div>
              </div>
              <ComprasPicker
                v-model="form.almacen"
                :display="form.almacenLabel"
                :label="__('Arrives at', null, 'EnLinea')"
                :placeholder="__('The store it goes to', null, 'EnLinea')"
                :load="
                  (q) =>
                    comprasApi('warehouses', {
                      company: reading.empresa,
                      search: q,
                    })
                "
                :codes="false"
                @pick="(o) => (form.almacenLabel = o.label)"
              />
              <div class="space-y-2">
                <ComprasPicker
                  :label="__('For deals', null, 'EnLinea')"
                  :placeholder="__('Search a deal', null, 'EnLinea')"
                  :load="(q) => enLineaApi('deals', { search: q })"
                  :codes="false"
                  clear-on-pick
                  @pick="(o) => addTo(form.tratos, o)"
                />
                <ChipList
                  :items="form.tratos"
                  @remove="(i) => form.tratos.splice(i, 1)"
                />
              </div>
              <button
                type="button"
                :class="['press w-full sm:w-auto', BTN.filled]"
                :disabled="busy || !form.lineas.length"
                data-en-linea-revisar
                @click="
                  review(
                    'registrar_compra_en_linea',
                    shopArgs(reading, form),
                    __('Register purchase', null, 'EnLinea'),
                  )
                "
              >
                {{ __('Review and register', null, 'EnLinea') }}
              </button>
            </div>

            <!-- An expense -->
            <div
              v-else-if="mode === 'gasto'"
              class="space-y-4"
              data-en-linea-gasto
            >
              <ComprasPicker
                v-model="gasto.cuenta"
                :display="gasto.label"
                :label="__('Expense account', null, 'EnLinea')"
                :placeholder="__('Search an account', null, 'EnLinea')"
                :hint="
                  __(
                    'Empty: the one in the Mercado Pago settings.',
                    null,
                    'EnLinea',
                  )
                "
                :load="(q) => enLineaApi('accounts', { search: q })"
                :codes="false"
                @pick="(o) => (gasto.label = o.label)"
              />
              <button
                type="button"
                :class="['press w-full sm:w-auto', BTN.filled]"
                :disabled="busy"
                @click="
                  review(
                    'gasto_mercado_pago',
                    {
                      compras: [
                        {
                          compra: reading.compra_mp,
                          cuenta: gasto.cuenta || undefined,
                        },
                      ],
                    },
                    __('Register expense', null, 'EnLinea'),
                  )
                "
              >
                {{ __('Review and register', null, 'EnLinea') }}
              </button>
              <!-- A charge that repeats (Meli+, an app): a subscription books
                   this one and every next one by itself, tied to its bank
                   line and its CFDI (Gastos › Suscripciones). -->
              <button
                type="button"
                :class="['press w-full sm:w-auto', BTN.tonal]"
                :disabled="busy"
                data-en-linea-suscripcion
                @click="
                  review(
                    'suscripcion',
                    {
                      compra: reading.compra_mp,
                      cuenta: gasto.cuenta || undefined,
                    },
                    __('Make it a subscription', null, 'EnLinea'),
                  )
                "
              >
                {{ __('It repeats: make it a subscription', null, 'EnLinea') }}
              </button>
            </div>

            <!-- Set aside -->
            <div v-else class="space-y-4" data-en-linea-apartar>
              <label class="block text-sm text-ink-gray-7">
                {{ __('Why it is not registered', null, 'EnLinea') }}
                <input
                  v-model="aparte"
                  class="compra-campo mt-1 w-full"
                  type="text"
                  maxlength="140"
                  :placeholder="__('Personal, refunded…', null, 'EnLinea')"
                />
              </label>
              <button
                type="button"
                :class="['press w-full sm:w-auto', BTN.tonal]"
                :disabled="busy"
                @click="
                  review(
                    'gasto_mercado_pago',
                    {
                      compras: [
                        {
                          compra: reading.compra_mp,
                          apartar: true,
                          nota: aparte || undefined,
                        },
                      ],
                    },
                    __('Set aside', null, 'EnLinea'),
                  )
                "
              >
                {{ __('Set aside', null, 'EnLinea') }}
              </button>
            </div>
          </section>

          <section
            v-if="done"
            role="status"
            class="space-y-2 border-t border-outline-gray-1 pt-3"
            data-en-linea-recibo
          >
            <!-- applying: the card's lines as they go, until its receipt -->
            <ul
              v-if="stage === 'aplicando'"
              class="space-y-1 text-sm text-ink-gray-8"
            >
              <li v-for="line in done.lines" :key="line.n">
                {{ line.label }}
              </li>
            </ul>
            <p v-else class="whitespace-pre-line text-sm text-ink-gray-8">
              {{ done.receipt }}
            </p>
            <p v-if="undoProblem" role="alert" class="text-sm text-ink-red-7">
              {{ undoProblem }}
            </p>
            <button
              v-if="done.action && stage === 'aplicada'"
              type="button"
              :class="['press', BTN.text]"
              data-en-linea-deshacer
              @click="undo"
            >
              {{ __('Undo', null, 'EnLinea') }}
            </button>
          </section>
        </template>
      </div>
    </div>

    <BottomSheet
      :open="sheet.open"
      :title="__('Check before registering', null, 'EnLinea')"
      :dismissible="!busy"
      @close="sheet.open = false"
    >
      <ul class="divide-y divide-outline-gray-1 px-4" data-en-linea-tarjeta>
        <li v-for="line in sheet.lines" :key="line.n" class="py-2">
          <p
            :class="[
              'text-base',
              line.error ? 'text-ink-gray-5 line-through' : 'text-ink-gray-9',
            ]"
          >
            {{ line.label }}
          </p>
          <p v-if="line.error" class="text-sm text-ink-red-7">
            {{ line.error }}
          </p>
        </li>
      </ul>
      <p
        v-if="sheet.problem"
        role="alert"
        class="px-4 pt-2 text-sm text-ink-red-7"
      >
        {{ sheet.problem }}
      </p>
      <template #actions>
        <button
          type="button"
          :class="['press', BTN.text]"
          :disabled="busy"
          @click="sheet.open = false"
        >
          {{ __('Cancel', null, 'Compras') }}
        </button>
        <button
          type="button"
          :class="['press', BTN.filled]"
          :disabled="busy || !acceptableCount(sheet.lines)"
          data-en-linea-aplicar
          @click="apply"
        >
          {{ sheet.verb }}
        </button>
      </template>
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, defineComponent, h, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { toast } from 'frappe-ui'
import { useTapWrites } from '@/composables/useTapWrites'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  Segmented,
  StatusChip,
} from '@/components/ui'
import ComprasPicker from '@/components/compras/ComprasPicker.vue'
import { chipClass } from '@/components/ui/chipClass'
import { BTN } from '@/documentos/tools'
import {
  comprasApi,
  money,
  outcomeUnknown,
  problemOf,
  requestId,
} from '@/composables/useCompras'
import {
  acceptableCount,
  applyUntilAnswered,
  enLineaApi,
  formFrom,
  previewCard,
  shopArgs,
  stateChip,
  suggestionsFor,
  undoAction,
} from '@/composables/useComprasEnLinea'

// The picked repairs and deals: removable chips (the bin is the chip's ×).
// `suggested`: the other open repairs of the device the reading saw, outlined
// chips a tap adds.
const ChipList = defineComponent({
  props: {
    items: { type: Array, required: true },
    suggested: { type: Boolean, default: false },
  },
  emits: ['remove', 'add'],
  setup(props, { emit }) {
    const icon = (name) =>
      h('span', { class: `${name} size-3.5`, 'aria-hidden': 'true' })
    return () =>
      props.items.length
        ? h(
            'div',
            { class: 'flex flex-wrap gap-1.5' },
            props.items.map((item, i) =>
              h(
                'button',
                {
                  type: 'button',
                  class: ['press', chipClass(!props.suggested)],
                  'aria-label': `${props.suggested ? __('Add', null, 'EnLinea') : __('Remove', null, 'EnLinea')} ${item.label}`,
                  onClick: () =>
                    props.suggested ? emit('add', item) : emit('remove', i),
                },
                props.suggested
                  ? [icon('lucide-plus'), item.label]
                  : [item.label, icon('lucide-x')],
              ),
            ),
          )
        : null
  },
})

const route = useRoute()
const reading = ref(null)
const guard = ref(null)
const busy = ref(false)
const mode = ref('tienda')
const form = reactive(formFrom(null))
const gasto = reactive({ cuenta: '', label: '' })
const aparte = ref('')
const done = ref(null)
const sheet = reactive({
  open: false,
  lines: [],
  tool: '',
  args: null,
  verb: '',
  rid: '',
  problem: '',
})

const backTo = computed(() => {
  const back = route.query.return_to
  return typeof back === 'string' && back.startsWith('/crm/')
    ? back.slice(4)
    : { name: 'CompraEnLinea' }
})
const title = computed(
  () =>
    reading.value?.articulos?.[0]?.nombre ||
    __('Online purchase', null, 'EnLinea'),
)
const chip = computed(() => stateChip(reading.value?.estado_compra))
const toRegister = computed(
  () =>
    reading.value?.estado_compra === 'por revisar' &&
    !reading.value?.sin_leer &&
    settled.value &&
    stage.value !== 'aplicada',
)
const modes = computed(() => [
  { value: 'tienda', label: __('For the shop', null, 'EnLinea') },
  { value: 'gasto', label: __('An expense', null, 'EnLinea') },
  { value: 'apartar', label: __('Set aside', null, 'EnLinea') },
])

// An answer for a purchase the page no longer shows paints nothing.
let ticket = 0
// quiet: the read after a card applied or undone, over what is on screen
async function load({ quiet = false } = {}) {
  const mine = ++ticket
  if (!quiet) guard.value = null
  const from = writes.readFrom()
  try {
    const got = await enLineaApi('purchase', { name: route.params.name })
    if (mine !== ticket || (quiet && !writes.isFresh(from))) return
    reading.value = got
    settled.value = true
    // the read after a card keeps what the worker filled in: a refused card
    // reopens over the same form
    if (!quiet) {
      Object.assign(form, formFrom(got))
      form.lineas.forEach((l) => (l.nuevo = !l.articulo))
    }
  } catch (error) {
    if (mine !== ticket) return
    // the read after a card did not come: the last read stands
    if (quiet) {
      settled.value = true
      return
    }
    const p = problemOf(error)
    guard.value = {
      title: __('Could not open the purchase', null, 'EnLinea'),
      detail: p.detail,
    }
  }
}

function toggleNew(line) {
  line.nuevo = !line.nuevo
  if (line.nuevo) {
    line.articulo = ''
    line.articuloLabel = ''
  }
}
function addTo(list, option) {
  if (option && !list.some((x) => x.value === option.value)) list.push(option)
}

async function review(tool, args, verb) {
  busy.value = true
  sheet.problem = ''
  try {
    const card = await previewCard(tool, args)
    Object.assign(sheet, {
      open: true,
      lines: card.lines || [],
      tool,
      args,
      verb,
      rid: requestId(),
    })
  } catch (error) {
    toast.error(problemOf(error).detail)
  } finally {
    busy.value = false
  }
}
// «Aplicar»: the sheet closes at the tap and the purchase shows the card's lines
// «guardando» while the card is applied behind with its request id (a resend
// after a lost answer answers the receipt it made). What the purchase became
// (a bill, paid or not, an expense, set aside) shows only from the server: the
// receipt, then one read of the purchase. A card that applied nothing says why
// in its receipt and leaves the purchase to register. A refusal opens the card
// again with the reason; an answer still lost after the resends is decided by a
// read of the purchase first. «Deshacer» goes the same way.
const stage = ref('')
// the purchase on screen is the server's since the last card: its chip says
// «Guardando…» from the tap until the read after the card shows what it became
const settled = ref(true)
const undoProblem = ref('')
const APPLIED = ['Aplicada', 'Parcial']
const writes = useTapWrites({
  settle: () => route.name === 'CompraEnLineaDetalle' && load({ quiet: true }),
})
// A card's answer for a purchase the worker has left: a refusal still says why
// (with what the purchase was called); what went through shows when it is opened.
function elsewhere(name, what, error) {
  if (route.params.name === name) return false
  if (error) toast.error(__('{0}: {1}', [what, problemOf(error).detail]))
  return true
}
// The purchase as the server has it now, or null when it cannot be read either.
async function readNow(name) {
  try {
    return await enLineaApi('purchase', { name })
  } catch {
    return null
  }
}
function apply() {
  const card = { ...sheet, lines: [...sheet.lines] }
  const name = route.params.name
  const what = title.value
  sheet.open = false
  sheet.problem = ''
  undoProblem.value = ''
  stage.value = 'aplicando'
  settled.value = false
  done.value = { lines: card.lines.filter((l) => !l.error) }
  writes.run(async () => {
    try {
      const result = await applyUntilAnswered(card.tool, card.args, card.rid)
      if (elsewhere(name, what)) return
      stage.value = APPLIED.includes(result?.state) ? 'aplicada' : ''
      done.value = result
    } catch (error) {
      const now = outcomeUnknown(error) ? await readNow(name) : null
      const went = now && now.estado_compra !== 'por revisar'
      if (elsewhere(name, what, went ? null : error)) return
      stage.value = ''
      settled.value = true
      done.value = null
      if (went) {
        // the card went through: the purchase says what it became
        reading.value = now
        return
      }
      Object.assign(sheet, card, {
        open: true,
        problem: problemOf(error).detail,
      })
    }
  })
}
function undo() {
  const applied = done.value
  const name = route.params.name
  const what = title.value
  undoProblem.value = ''
  stage.value = 'deshaciendo'
  settled.value = false
  writes.run(async () => {
    try {
      const result = await undoAction(applied.action)
      if (elsewhere(name, what)) return
      stage.value = ''
      done.value = { receipt: result.receipt }
    } catch (error) {
      if (elsewhere(name, what, error)) return
      stage.value = 'aplicada'
      settled.value = true
      undoProblem.value = problemOf(error).detail
    }
  })
}

// Another purchase opened on this page (a notice, the assistant) reads that
// one; leaving for another page reads nothing.
watch(
  () => route.name === 'CompraEnLineaDetalle' && route.params.name,
  (name, was) => {
    if (!name) return
    if (was) {
      // a card of the last purchase asks no read of this one: its full read
      // below brings this purchase's form
      writes.reset()
      reading.value = null
      done.value = null
      stage.value = ''
      settled.value = true
      undoProblem.value = ''
      sheet.open = false
    }
    load()
  },
  { immediate: true },
)
</script>
<style scoped>
/* The shell's filled field (Compra nueva's), 44 px on a phone, 40 on a desk. */
.compra-campo {
  height: 2.75rem;
  border: 1px solid transparent;
  border-radius: 0.5rem;
  background: var(--surface-gray-2);
  padding: 0 0.75rem;
  font-size: 1rem;
  color: var(--ink-gray-9);
}
@media (min-width: 640px) {
  .compra-campo {
    height: 2.5rem;
  }
}
.compra-campo:focus {
  outline: none;
  border-color: var(--outline-gray-4);
  background: var(--surface-base, transparent);
}
</style>
