<template>
  <section
    ref="root"
    class="flex min-h-0 min-w-0 flex-col border-r border-outline-gray-1"
    aria-label="Conversaciones de clientes"
  >
    <!-- One row of chips for the views, «Todas» first. One account's list is
         a filter: it, the order, the label, availability and the manager's
         links wait in the «Filtros» sheet. -->
    <div class="border-b border-outline-gray-1 py-1">
      <FilterChips
        :model-value="view"
        :chips="VIEWS"
        :deselectable="false"
        label="Vista de conversaciones"
        :filters-count="filtersOn"
        @update:model-value="pickView"
        @clear-filters="clearFilters"
      >
        <template v-if="hasSheet" #filters="{ close }">
          <div class="space-y-4" data-queue-filters>
            <Segmented
              v-if="view !== 'account'"
              :model-value="sort"
              :options="SORTS"
              label="Orden de la lista"
              @update:model-value="!disabled && $emit('sort', $event)"
            />
            <ChipGroup
              v-if="view !== 'account' && labels.length"
              label="Etiqueta"
              :options="labelChips"
              :model-value="label"
              testid="queue-label"
              @update:model-value="pickLabel"
            />
            <div
              v-if="availability"
              class="flex items-center justify-between gap-2 text-sm"
            >
              <p class="min-w-0">
                <span class="block font-medium"
                  >Recibir conversaciones nuevas</span
                >
                <span class="block text-ink-gray-6">{{
                  availabilityLine
                }}</span>
              </p>
              <AjustesSwitch
                :model-value="availability.receives_new"
                label="Recibir conversaciones nuevas"
                :disabled="disabled || availabilityBusy"
                @update:model-value="$emit('availability', $event)"
              />
            </div>
            <section v-if="accounts.length" aria-label="Cuenta del canal">
              <p class="mb-0.5 text-xs font-medium text-ink-gray-6">
                Cuenta del canal
              </p>
              <div class="-mx-4">
                <ListRow
                  v-for="item in accounts"
                  :key="accountKey(item)"
                  :title="`${item.provider} · ${item.label}`"
                  :subtitle="accountDetail(item)"
                  :selected="accountOn(item)"
                  :aria-pressed="String(accountOn(item))"
                  :data-testid="`queue-account-${accountKey(item)}`"
                  @click="pickAccount(item), close()"
                />
              </div>
            </section>
            <div v-if="canManage" class="-mx-4">
              <ListRow
                icon="lucide-chart-column"
                title="Desempeño del equipo"
                @click="!disabled && (close(), $emit('performance'))"
              />
              <ListRow
                icon="lucide-settings"
                title="Ajustes de la bandeja"
                @click="close(), openInboxSettings()"
              />
            </div>
          </div>
        </template>
      </FilterChips>
      <!-- Off is the state to notice: it stays in sight with its way back on. -->
      <div
        v-if="availability && !availability.receives_new"
        class="flex items-center justify-between gap-2 px-4 pb-2 pt-1 text-xs"
        data-queue-paused
      >
        <p class="min-w-0 text-ink-gray-6">{{ availabilityLine }}</p>
        <AjustesSwitch
          :model-value="false"
          label="Recibir conversaciones nuevas"
          :disabled="disabled || availabilityBusy"
          @update:model-value="$emit('availability', $event)"
        />
      </div>
      <!-- No view chip is on in an account's list: this line names it. -->
      <p
        v-if="account && view === 'account'"
        class="px-4 pb-1 text-xs text-ink-gray-6 [overflow-wrap:anywhere]"
        data-queue-account
      >
        {{ accountName(account) }}
      </p>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto px-2">
      <p v-if="!threads.length && !loading" class="p-4 text-sm text-ink-gray-5">
        {{
          (sort === 'waiting' && view !== 'account' && EMPTY.waiting) ||
          EMPTY[view] ||
          EMPTY.account
        }}
      </p>
      <QueueRow
        v-for="thread in threads"
        :key="thread.name || thread.peer_id"
        data-key-row
        :data-row-current="
          (selected === thread.name && thread.name) || undefined
        "
        :disabled="disabled"
        :title="threadTitle(thread)"
        :name="personName(thread.display_name)"
        :subtitle="
          thread.preview ||
          (thread.materialized
            ? thread.human_owner || 'Sin responsable'
            : 'Abrir historial de esta cuenta')
        "
        :meta="chatWhen(thread.last_message_at)"
        :channel="thread.provider"
        :selected="!!thread.name && selected === thread.name"
        @click="$emit('select', thread)"
      >
        <template
          v-if="
            (thread.waiting_since && view !== 'account') ||
            thread.snoozed_until ||
            thread.labels?.length
          "
          #chip
        >
          <span
            v-if="thread.waiting_since && view !== 'account'"
            class="num flex-none text-xs"
            :class="waitTone(thread.waiting_since)"
            >Espera {{ waited(thread.waiting_since) }}</span
          >
          <span
            v-if="thread.snoozed_until"
            class="flex-none rounded-4 bg-surface-gray-3 px-1.5 py-0.5 text-xs"
            :title="`Pospuesta hasta ${when(thread.snoozed_until)}`"
            >Pospuesta</span
          >
          <span
            v-if="thread.labels?.length"
            class="max-w-[45%] flex-none truncate rounded-4 border px-1.5 py-0.5 text-xs"
            :class="labelClass(thread.labels[0])"
            :title="thread.labels.join(', ')"
            >{{ thread.labels[0]
            }}<template v-if="thread.labels.length > 1">
              +{{ thread.labels.length - 1 }}</template
            ></span
          >
        </template>
      </QueueRow>
      <button
        v-if="more"
        type="button"
        class="w-full p-3 text-sm underline"
        :disabled="loading || disabled"
        @click="$emit('more')"
      >
        Cargar más conversaciones
      </button>
      <p v-if="loading" class="p-3 text-sm" role="status">Cargando…</p>
    </div>
  </section>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import ChipGroup from '@/components/ui/ChipGroup.vue'
import FilterChips from '@/components/ui/FilterChips.vue'
import ListRow from '@/components/ui/ListRow.vue'
import Segmented from '@/components/ui/Segmented.vue'
import { useListKeys } from '@/composables/pageKeys'
import { formatDateTime, parseServerDate } from '@/utils/display'
import QueueRow from '@/components/doco/inbox/QueueRow.vue'
import { formatPhone, personName } from '@/composables/crmFormat'
import { chatWhen } from '@/utils/chatDays'
import { labelColorClass } from './labelColors'
import { openInboxSettings } from './inboxSettings'

// Webchat and API inbox channels have opaque 64-character ids; their label is the name.
const labelOnly = (item) => ['Webchat', 'API'].includes(item?.provider)

const VIEWS = [
  { value: 'all', label: 'Todas' },
  { value: 'mine', label: 'Mías' },
  { value: 'unassigned', label: 'Sin asignar' },
  { value: 'snoozed', label: 'Pospuestas' },
  { value: 'media', label: 'Medios sin atender' },
]
const SORTS = [
  { value: 'recent', label: 'Recientes' },
  { value: 'waiting', label: 'Esperan más' },
]
const EMPTY = {
  account: 'No hay conversaciones visibles en esta cuenta.',
  mine: 'No tienes conversaciones abiertas. Revisa «Sin asignar» para tomar una.',
  unassigned: 'No hay conversaciones esperando responsable.',
  all: 'No hay conversaciones abiertas que puedas ver.',
  snoozed: 'No hay conversaciones pospuestas.',
  media: 'Nadie espera por una foto o un archivo.',
  waiting: 'Nadie espera respuesta en esta vista.',
}

const props = defineProps({
  accounts: { type: Array, default: () => [] },
  account: { type: Object, default: null },
  threads: { type: Array, default: () => [] },
  selected: { type: String, default: null },
  view: { type: String, default: 'account' },
  label: { type: String, default: '' },
  labels: { type: Array, default: () => [] },
  canManage: Boolean,
  loading: Boolean,
  disabled: Boolean,
  more: Boolean,
  sort: { type: String, default: 'recent' },
  /** { receives_new, open } while automatic assignment is on, else null. */
  availability: { type: Object, default: null },
  availabilityBusy: Boolean,
  /** The inbox's reply goal in minutes; 0 when none is set. */
  goalMinutes: { type: Number, default: 0 },
})
const emit = defineEmits([
  'account',
  'select',
  'more',
  'view',
  'performance',
  'sort',
  'availability',
])
const labelClass = (name) =>
  labelColorClass(props.labels.find((l) => l.name === name)?.color)
const when = (value) => formatDateTime(value)
const threadTitle = (thread) => {
  const name = personName(thread.display_name)
  if (name) return name
  const number = thread.display_name || thread.peer_id
  // a webchat's id is not a phone
  return /^\+?\d{10,15}$/.test(number) ? formatPhone(number) : number
}
// The wait figures move with the clock, one tick a minute.
const now = ref(Date.now())
let clock
onMounted(() => (clock = setInterval(() => (now.value = Date.now()), 60000)))
onBeforeUnmount(() => clearInterval(clock))
const minutesSince = (value) =>
  Math.max(0, Math.floor((now.value - parseServerDate(value)) / 60000))
function waited(value) {
  const minutes = minutesSince(value)
  if (minutes < 60) return `${minutes} min`
  if (minutes < 1440)
    return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
  return `${Math.floor(minutes / 1440)} d`
}
// Red only on a wait past the goal; amber in its last quarter.
function waitTone(value) {
  const goal = props.goalMinutes
  if (!goal) return ''
  const minutes = minutesSince(value)
  if (minutes >= goal) return 'font-semibold text-ink-red-7'
  return minutes >= goal * 0.75 ? 'text-ink-amber-9' : ''
}
// Keyboard standard: j/k walk the threads, Enter opens one.
const root = ref(null)
useListKeys({ page: 'inbox-conversations', root, rows: true, open: true })
const accountKey = (a) => (a ? `${a.provider}:${a.account_id}` : '')
function pickView(view) {
  if (!props.disabled) emit('view', view, props.label)
}
// The id tells two accounts of one name apart; a webchat's is not readable.
const accountDetail = (item) =>
  [labelOnly(item) ? '' : item.account_id, item.active ? '' : 'Inactiva']
    .filter(Boolean)
    .join(' · ')
const accountName = (item) =>
  [`${item.provider} · ${item.label}`, accountDetail(item)]
    .filter(Boolean)
    .join(' · ')
const accountOn = (item) =>
  props.view === 'account' && accountKey(item) === accountKey(props.account)
// A second tap on the account that is on goes back to every conversation.
function pickAccount(item) {
  if (props.disabled) return
  if (accountOn(item)) emit('view', 'all', '')
  else emit('account', item)
}
const labelChips = computed(() => [
  { value: '', label: 'Todas las etiquetas' },
  ...props.labels.map((item) => ({ value: item.name, label: item.name })),
])
function pickLabel(name) {
  if (!props.disabled) emit('view', props.view, name || '')
}
const availabilityLine = computed(() =>
  props.availability?.receives_new
    ? `Te llegan por turno. Tienes ${props.availability.open} abiertas.`
    : 'No te llegan nuevas; las tuyas siguen aquí.',
)
const queueView = computed(() => props.view !== 'account')
const hasSheet = computed(
  () =>
    props.accounts.length > 0 ||
    queueView.value ||
    !!props.availability ||
    props.canManage,
)
// What moves the list away from everything, newest first: one account's
// list, or an order and a label.
const filtersOn = computed(() =>
  queueView.value
    ? (props.sort === 'waiting' ? 1 : 0) + (props.label ? 1 : 0)
    : 1,
)
function clearFilters() {
  if (props.disabled) return
  if (!queueView.value) return emit('view', 'all', '')
  if (props.sort !== 'recent') emit('sort', 'recent')
  if (props.label) emit('view', props.view, '')
}
</script>
