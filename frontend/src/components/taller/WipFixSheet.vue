<template>
  <!-- «Piezas en el taller»: a unit in the workshop's WIP warehouse that no
       order holds is linked to an order (a repair order takes it as a part
       «ya en el taller» its technician confirms; a deal or a sale holds it),
       or goes back to a store and its cajón. Taller checks everything again
       (taller.api.wip): who may write the order, the units nobody holds. -->
  <BottomSheet
    v-model:open="open"
    :title="mode === 'cajon' ? 'Regresar a la tienda' : 'Ligar a una orden'"
    :subtitle="subtitle"
    :dismissible="!saving"
  >
    <div class="space-y-4 pt-2" data-wip-fix>
      <Segmented
        v-if="modes.length > 1"
        v-model="mode"
        :options="modes"
        label="Qué hacer con la pieza"
      />

      <div v-if="max > 1" class="flex items-center gap-3">
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 disabled:opacity-40"
          aria-label="Una menos"
          :disabled="saving || !(amount > 1)"
          @click="step(-1)"
        >
          <span class="lucide-minus size-5" aria-hidden="true" />
        </button>
        <input
          v-model="typed"
          type="text"
          inputmode="decimal"
          aria-label="Piezas"
          class="num h-12 w-20 min-w-0 rounded-full border border-outline-gray-2 bg-surface-base text-center text-xl font-semibold text-ink-gray-9 focus:border-outline-gray-4 focus:outline-none"
          :disabled="saving"
          data-wip-qty
          @focus="$event.target.select()"
        />
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 disabled:opacity-40"
          aria-label="Una más"
          :disabled="saving || amount >= max"
          @click="step(1)"
        >
          <span class="lucide-plus size-5" aria-hidden="true" />
        </button>
        <span class="text-sm text-ink-gray-6"
          >de <span class="num">{{ qtyText(max) }}</span> sin orden</span
        >
      </div>

      <template v-if="mode === 'ligar'">
        <Field
          v-model="query"
          type="search"
          label="Orden, cliente o equipo"
          autocomplete="off"
          data-wip-buscar
        />
        <ul
          v-if="orders.length"
          role="radiogroup"
          aria-label="Orden"
          class="overflow-hidden rounded-7 bg-surface-gray-1"
        >
          <li v-for="row in orders" :key="`${row.doctype}:${row.name}`">
            <ListRow
              role="radio"
              :aria-checked="picked(row) ? 'true' : 'false'"
              :title="row.name"
              :subtitle="
                [row.kind, row.title, row.status].filter(Boolean).join(' · ')
              "
              :selected="picked(row)"
              data-wip-orden
              @click="order = row"
            >
              <template #leading><RadioDot :on="picked(row)" /></template>
            </ListRow>
          </li>
        </ul>
        <p
          v-else-if="searched && query.trim().length >= 2 && !searching"
          class="text-sm text-ink-gray-6"
        >
          No encontré una orden abierta con «{{ query.trim() }}».
        </p>
        <Field v-model="note" label="Nota (opcional)" maxlength="200" />
      </template>

      <template v-else>
        <ChipGroup
          v-if="stores.length > 1"
          v-model="target"
          label="Tienda"
          :options="stores.map((s) => ({ value: s.name, label: s.label }))"
          :clear-value="target"
          testid="wip-tienda"
        />
        <p
          v-else-if="!stores.length && loadedStores"
          class="text-sm text-ink-gray-6"
        >
          No tienes una tienda donde guardar piezas. Pide al encargado acceso a
          una.
        </p>
        <template v-if="target">
          <Field
            v-model="cajonQuery"
            type="search"
            label="Cajón"
            autocomplete="off"
            data-wip-cajon-buscar
          />
          <ul
            role="radiogroup"
            aria-label="Cajón"
            class="overflow-hidden rounded-7 bg-surface-gray-1"
          >
            <li>
              <ListRow
                role="radio"
                :aria-checked="!cajon ? 'true' : 'false'"
                title="Sin cajón"
                subtitle="Se guarda en la tienda; lo acomodas después"
                :selected="!cajon"
                @click="cajon = ''"
              >
                <template #leading><RadioDot :on="!cajon" /></template>
              </ListRow>
            </li>
            <li v-for="row in cajones" :key="row.name">
              <ListRow
                role="radio"
                :aria-checked="cajon === row.name ? 'true' : 'false'"
                :title="row.label"
                :subtitle="row.path.join(' › ')"
                :selected="cajon === row.name"
                data-wip-cajon
                @click="cajon = row.name"
              >
                <template #leading
                  ><RadioDot :on="cajon === row.name"
                /></template>
                <template v-if="row.here" #trailing>
                  <StatusChip label="Ya vive aquí" tone="info" />
                </template>
              </ListRow>
            </li>
          </ul>
        </template>
      </template>

      <p v-if="problem" role="status" class="text-sm text-ink-gray-7">
        {{ problem }}
      </p>
      <p v-else class="text-sm text-ink-gray-6" data-wip-efecto>
        {{ effect }}
      </p>
      <p
        v-if="error"
        role="alert"
        class="text-sm text-ink-red-7"
        data-wip-error
      >
        {{ error }}
      </p>
    </div>
    <template #actions>
      <Button
        class="min-h-12 w-full"
        variant="solid"
        :label="mode === 'cajon' ? 'Regresar' : 'Ligar'"
        :disabled="Boolean(problem)"
        :loading="saving"
        data-wip-guardar
        @click="save"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import {
  BottomSheet,
  ChipGroup,
  Field,
  ListRow,
  Segmented,
  StatusChip,
} from '@/components/ui'
import RadioDot from '@/components/documentos/RadioDot.vue'
import { comprasApi, requestId } from '@/composables/useCompras'
import { errorText } from '@/utils/errorText'
import { API, fixProblem, fixQty, qtyText } from '@/utils/piezasTaller'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  // { warehouse, warehouse_label, item, item_name, orphan, uom }
  piece: { type: Object, default: null },
  // 'ligar' | 'cajon': the one the person tapped
  start: { type: String, default: 'ligar' },
  // { link, bin }: what this person may do (the server checks again)
  can: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['done'])

const mode = ref(props.start)
const typed = ref('1')
const query = ref('')
const orders = ref([])
const order = ref(null)
const searching = ref(false)
const searched = ref(false)
const note = ref('')
const stores = ref([])
const loadedStores = ref(false)
let loadingStores = false
const target = ref('')
const cajonQuery = ref('')
const cajones = ref([])
const cajon = ref('')
const saving = ref(false)
const error = ref('')
let key = requestId()
let searchTimer = 0
let cajonTimer = 0
let searchTicket = 0
let cajonTicket = 0

const modes = computed(() =>
  [
    props.can?.link && { value: 'ligar', label: 'Ligar a orden' },
    props.can?.bin && { value: 'cajon', label: 'A la tienda' },
  ].filter(Boolean),
)
const max = computed(() => Number(props.piece?.orphan) || 0)
const amount = computed(() => fixQty(typed.value, max.value))
const subtitle = computed(() =>
  props.piece
    ? `${props.piece.item_name || props.piece.item} · ${props.piece.warehouse_label || props.piece.warehouse}`
    : '',
)
const storeLabel = computed(
  () => stores.value.find((s) => s.name === target.value)?.label || '',
)
const cajonLabel = computed(
  () => cajones.value.find((c) => c.name === cajon.value)?.label || '',
)
const problem = computed(() =>
  fixProblem({
    mode: mode.value,
    qty: amount.value,
    max: max.value,
    order: order.value,
    target: target.value,
  }),
)
const effect = computed(() => {
  const n = qtyText(amount.value)
  if (mode.value === 'cajon')
    return `${n} regresa a ${storeLabel.value}${cajonLabel.value ? `, cajón ${cajonLabel.value}` : ''}.`
  if (order.value?.doctype === 'Repair Order')
    return `${n} pasa a ${order.value.name} como «ya en el taller»: el técnico la confirma y no se cobra sola.`
  return `${n} queda a nombre de ${order.value?.name}.`
})

function picked(row) {
  return order.value?.doctype === row.doctype && order.value?.name === row.name
}
function step(delta) {
  const next = Math.min(Math.max((amount.value || 0) + delta, 1), max.value)
  typed.value = qtyText(next)
}

watch(open, (now) => {
  if (!now) return
  mode.value = modes.value.some((m) => m.value === props.start)
    ? props.start
    : modes.value[0]?.value || 'ligar'
  typed.value = qtyText(Math.min(1, max.value) || 1)
  query.value = ''
  orders.value = []
  order.value = null
  searched.value = false
  note.value = ''
  cajon.value = ''
  cajonQuery.value = ''
  error.value = ''
  key = requestId()
  // The stores are the WIP warehouse's company's: read again for each piece.
  stores.value = []
  target.value = ''
  loadedStores.value = false
  if (mode.value === 'cajon') loadStores()
})
watch(mode, (now) => {
  error.value = ''
  if (now === 'cajon' && !loadedStores.value) loadStores()
})

watch(query, (text) => {
  window.clearTimeout(searchTimer)
  if (String(text).trim().length < 2) {
    orders.value = []
    searched.value = false
    return
  }
  searchTimer = window.setTimeout(() => search(text.trim()), 250)
})
async function search(text) {
  const mine = ++searchTicket
  searching.value = true
  try {
    const rows = await comprasApi(`${API}.buscar_orden`, { q: text })
    if (mine !== searchTicket) return
    orders.value = rows || []
    searched.value = true
  } catch (e) {
    if (mine === searchTicket)
      error.value = errorText(e, 'No pude buscar las órdenes.')
  } finally {
    if (mine === searchTicket) searching.value = false
  }
}

async function loadStores() {
  if (!props.piece || loadingStores) return
  loadingStores = true
  try {
    const out = await comprasApi(`${API}.tiendas`, {
      warehouse: props.piece.warehouse,
    })
    stores.value = out?.stores || []
    target.value =
      out?.default || (stores.value.length === 1 ? stores.value[0].name : '')
  } catch (e) {
    error.value = errorText(e, 'No pude leer las tiendas.')
  } finally {
    loadedStores.value = true
    loadingStores = false
  }
}
watch([target, cajonQuery], () => {
  window.clearTimeout(cajonTimer)
  if (!target.value) {
    cajones.value = []
    return
  }
  cajonTimer = window.setTimeout(loadCajones, 250)
})
async function loadCajones() {
  const mine = ++cajonTicket
  try {
    const rows = await comprasApi(`${API}.cajones`, {
      warehouse: target.value,
      item: props.piece?.item,
      q: cajonQuery.value.trim(),
    })
    if (mine !== cajonTicket) return
    cajones.value = rows || []
    if (cajon.value && !cajones.value.some((c) => c.name === cajon.value))
      cajon.value = ''
    if (!cajon.value) {
      const here = cajones.value.find((c) => c.here)
      if (here) cajon.value = here.name
    }
  } catch (e) {
    if (mine === cajonTicket)
      error.value = errorText(e, 'No pude leer los cajones.')
  }
}

async function save() {
  if (problem.value || saving.value || !props.piece) return
  saving.value = true
  error.value = ''
  try {
    const base = {
      warehouse: props.piece.warehouse,
      item: props.piece.item,
      qty: amount.value,
      request_id: key,
    }
    const out =
      mode.value === 'cajon'
        ? await comprasApi(`${API}.regresar`, {
            ...base,
            target: target.value,
            ubicacion: cajon.value || null,
          })
        : await comprasApi(`${API}.ligar`, {
            ...base,
            reference_doctype: order.value.doctype,
            reference_name: order.value.name,
            note: note.value.trim() || null,
          })
    emit('done', { mode: mode.value, result: out, message: effect.value })
    open.value = false
  } catch (e) {
    error.value = errorText(e, 'No se pudo. Revisa y vuelve a intentar.')
  } finally {
    saving.value = false
  }
}
onBeforeUnmount(() => {
  window.clearTimeout(searchTimer)
  window.clearTimeout(cajonTimer)
})
</script>
