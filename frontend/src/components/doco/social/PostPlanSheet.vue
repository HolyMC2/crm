<!--
  PostPlanSheet — «Mover a…» and «Duplicar» for one post of the Social calendar, on any
  screen. Moving offers the best hours of the post's branch (the ones «Sugerir hora»
  reads), Hoy, Mañana or any day and hour, and refuses what a drag refuses: a blocked
  day, a slot gone by, a post already published or handed to Meta. Duplicating makes a
  draft with no date in each branch picked, among the ones this person works in.
-->
<template>
  <BottomSheet
    :open="open"
    :title="post?.title || __('Publicación')"
    :subtitle="subtitle"
    :dismissible="!busy"
    @update:open="emit('update:open', $event)"
  >
    <template v-if="post && !block" #header>
      <Segmented
        v-model="tab"
        :options="[
          { value: 'move', label: __('Mover a…') },
          { value: 'copy', label: __('Duplicar') },
        ]"
        :label="__('Mover o duplicar')"
      />
    </template>

    <div v-if="tab === 'move'" class="space-y-3" data-testid="plan-move">
      <ChipGroup
        v-if="best.length"
        :model-value="when"
        :options="best"
        :allow-empty="false"
        :label="__('Mejor hora')"
        testid="plan-best"
        @update:model-value="pick"
      />
      <DateField
        :model-value="when"
        mode="datetime"
        required
        :label="__('Día y hora')"
        @update:model-value="onField"
      />
    </div>
    <div v-else class="space-y-3" data-testid="plan-copy">
      <p v-if="block" class="text-base text-ink-gray-7">{{ block }}</p>
      <ChipGroup
        v-if="shopOptions.length > 1"
        v-model="chosen"
        multiple
        :options="branches"
        :label="__('Sucursales')"
        testid="plan-branch"
      />
    </div>

    <template #actions>
      <!-- beside the button it holds back: on a small phone the fields scroll under it -->
      <p v-if="said" role="alert" class="text-sm text-ink-red-7">{{ said }}</p>
      <Button
        v-if="tab === 'move'"
        variant="solid"
        size="lg"
        class="min-h-12"
        :disabled="!canGo"
        data-testid="plan-go"
        @click="go"
      >
        {{ moveLabel }}
      </Button>
      <Button
        v-else
        variant="solid"
        size="lg"
        class="min-h-12"
        :disabled="!targets.length"
        :loading="busy"
        data-testid="plan-duplicate"
        @click="copy"
      >
        {{ copyLabel }}
      </Button>
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  ChipGroup,
  DateField,
  Segmented,
} from '@/components/ui'
import {
  hourOf,
  isAhead,
  moveBlock,
  moveWords,
  slotOn,
  whenWords,
  ymd,
} from '@/composables/socialCalendar'
import { useSuggestTime } from '@/composables/useSuggestTime'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  open: { type: Boolean, default: false },
  post: { type: Object, default: null },
  /** The branches this person works in: [{ name, shop_name }]. */
  shopOptions: { type: Array, default: () => [] },
  /** (post, shops) → the drafts made; a refusal rejects. */
  duplicate: { type: Function, required: true },
})
const emit = defineEmits(['update:open', 'move', 'duplicated'])

const tab = ref('move')
const when = ref('')
const picked = ref([])
const busy = ref(false)
const refusal = ref('')
const blocked = ref(new Set())
const { suggestions, fetchSuggestions } = useSuggestTime()

const block = computed(() => (props.post ? moveBlock(props.post) : ''))
const shopName = (name) =>
  props.shopOptions.find((s) => s.name === name)?.shop_name || ''
const subtitle = computed(() => {
  if (!props.post) return ''
  const at = props.post.scheduled_time
  const date = at ? whenWords(at) : __('sin fecha')
  const place = props.shopOptions.length > 1 ? shopName(props.post.shop) : ''
  const words = [place, date].filter(Boolean).join(', ')
  return words[0].toUpperCase() + words.slice(1)
})

// ── moving ──
let touched = false
watch(
  () => props.open,
  (open) => open && start(),
  { immediate: true },
)
function start() {
  const post = props.post
  if (!post) return
  tab.value = block.value ? 'copy' : 'move'
  when.value = isAhead(post.scheduled_time) ? post.scheduled_time : ''
  picked.value = []
  refusal.value = ''
  suggestions.value = []
  touched = false
  if (!block.value) readDays(post)
}

// The best hours and the blocked days help to choose; without them the day is
// still picked by hand and the server has the last word.
async function readDays(post) {
  const today = new Date()
  const ahead = new Date(today.getFullYear() + 1, today.getMonth(), 1)
  const [hours, days] = await Promise.allSettled([
    fetchSuggestions(post.shop || undefined),
    call('doco_marketing.api.social.get_blackouts', {
      start: ymd(today),
      end: ymd(ahead),
    }),
  ])
  if (props.post?.name !== post.name) return
  if (days.status === 'fulfilled') blocked.value = new Set(days.value || [])
  if (!touched && !when.value && hours.value?.length)
    when.value = hours.value[0].when
}

const best = computed(() =>
  suggestions.value.map((s) => {
    const words = whenWords(s.when)
    return {
      value: s.when,
      label: words[0].toUpperCase() + words.slice(1),
      title: s.reason,
    }
  }),
)

function pick(value) {
  touched = true
  when.value = value
}
// Another day keeps the hour (Hoy moves one already gone to the next). An hour
// typed before any day stays as typed; the field sends 00:00 when it has none.
function onField(value) {
  touched = true
  const day = value.slice(0, 10)
  const hour = hourOf(when.value || props.post.scheduled_time)
  const typed = !when.value && hourOf(value) !== '00:00'
  when.value =
    typed || day === when.value.slice(0, 10)
      ? value
      : slotOn(day, hour) || value
}

const problem = computed(() => {
  if (!when.value) return ''
  if (blocked.value.has(when.value.slice(0, 10)))
    return __('Ese día está bloqueado para publicar. Elige otro.')
  return isAhead(when.value) ? '' : __('Esa hora ya pasó. Elige otra.')
})
const said = computed(() =>
  tab.value === 'move' ? problem.value : refusal.value,
)
const same = computed(
  () =>
    when.value.slice(0, 16) === (props.post?.scheduled_time || '').slice(0, 16),
)
const canGo = computed(() => !!when.value && !problem.value && !same.value)
const moveLabel = computed(() => {
  if (!when.value) return __('Elige un día')
  return same.value ? __('Elige otro día u hora') : moveWords(when.value)
})
function go() {
  emit('move', { post: props.post, when: when.value })
  emit('update:open', false)
}

// ── duplicating ──
const ALL = ''
const every = computed(() => props.shopOptions.map((s) => s.name))
const targets = computed(() => {
  if (every.value.length > 1) return picked.value
  return every.value.length ? every.value : [props.post?.shop]
})
const allPicked = computed(() => picked.value.length === every.value.length)
const branches = computed(() => {
  const own = props.post?.shop
  const rest = props.shopOptions.filter((s) => s.name !== own)
  return [
    { value: ALL, label: __('Todas') },
    ...(rest.length < every.value.length
      ? [{ value: own, label: __('Esta misma') }]
      : []),
    ...rest.map((s) => ({ value: s.name, label: s.shop_name })),
  ]
})
// «Todas» is on while every branch is: tapping it takes them all or none.
const chosen = computed({
  get: () => (allPicked.value ? [ALL, ...picked.value] : picked.value),
  set(next) {
    const all = next.includes(ALL)
    if (all === allPicked.value) picked.value = next.filter((v) => v !== ALL)
    else picked.value = all ? every.value : []
  },
})
const copyLabel = computed(() => {
  const n = targets.value.length
  if (!n) return __('Elige una sucursal')
  if (n > 1) return __('Duplicar en {0} sucursales', [n])
  const name = every.value.length > 1 && shopName(targets.value[0])
  return name ? __('Duplicar en {0}', [name]) : __('Duplicar')
})
async function copy() {
  busy.value = true
  refusal.value = ''
  try {
    emit('duplicated', await props.duplicate(props.post, targets.value))
    emit('update:open', false)
  } catch (e) {
    refusal.value = errorText(e, __('No se pudo duplicar'))
  } finally {
    busy.value = false
  }
}
</script>
