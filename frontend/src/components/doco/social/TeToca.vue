<!--
  TeToca — what needs this person now in Redes, one line per kind with its count, the
  first one open on its first card. The rest of a kind waits as lines under it: a tap
  brings any of them to the front. Everything is dealt with here; with nothing to do it
  draws nothing, and the calendar takes its room.
-->
<template>
  <div
    v-if="waiting"
    class="px-2 py-2"
    role="status"
    :aria-label="__('Cargando…')"
  >
    <div
      class="h-24 animate-pulse rounded-6 bg-surface-gray-1 motion-reduce:animate-none"
    />
  </div>
  <div
    v-else-if="problem"
    role="alert"
    class="flex items-center gap-2 px-4 py-2 text-base text-ink-red-7"
  >
    <span class="flex-1">{{ problem }}</span>
    <Button size="lg" :label="__('Reintentar')" @click="emit('retry')" />
  </div>
  <section
    v-else-if="groups.length"
    :aria-label="__('Te toca')"
    data-testid="te-toca"
  >
    <div class="flex min-h-11 items-center gap-2 px-4">
      <h2 class="title-face text-xl font-semibold text-ink-gray-9">
        {{ __('Te toca') }}
      </h2>
      <span class="num text-lg text-ink-gray-7" data-testid="te-toca-count">{{
        count
      }}</span>
    </div>
    <div class="flex flex-col gap-0.5 px-2">
      <div
        v-for="group in groups"
        :key="group.key"
        class="overflow-hidden rounded-6 bg-surface-gray-1"
        :data-group="group.key"
      >
        <button
          type="button"
          class="state-layer flex min-h-12 w-full items-center gap-3 px-3 text-left"
          :aria-expanded="String(open === group.key)"
          @click="toggle(group.key)"
        >
          <span
            :class="[
              GROUPS[group.key].icon,
              GROUPS[group.key].danger ? 'text-ink-red-8' : 'text-ink-gray-7',
              'size-5 flex-none',
            ]"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 text-base font-medium text-ink-gray-9">{{
            GROUPS[group.key].label()
          }}</span>
          <span class="num text-base text-ink-gray-8">{{ group.count }}</span>
          <span
            class="lucide-chevron-down size-5 flex-none text-ink-gray-7 transition-transform duration-200 motion-reduce:transition-none"
            :class="open === group.key ? 'rotate-180' : ''"
            aria-hidden="true"
          />
        </button>
        <ExpandTransition>
          <div v-if="open === group.key">
            <div
              v-if="group.key === 'vacio'"
              class="flex flex-wrap gap-x-2 px-3 pb-2"
            >
              <button
                v-for="row in group.rows"
                :key="row.day"
                type="button"
                :class="chipClass(false)"
                :aria-label="
                  __('Nueva publicación el {0}', [dayWords(row.day)])
                "
                :data-testid="`empty-${row.day}`"
                @click="emit('open-new', { key: row.day })"
              >
                <span class="lucide-plus size-4 flex-none" aria-hidden="true" />
                {{ capital(dayWords(row.day)) }}
              </button>
            </div>
            <template v-else>
              <template v-for="row in shown(group)" :key="row.name">
                <template v-if="row.name === front(group)">
                  <CommentCard
                    v-if="group.key === 'comentario'"
                    class="px-4 pb-4 pt-1"
                    :row="row"
                    :can="{ mention: true, comment: true }"
                    :branch="branchOf(row)"
                    @done="emit('answered', row)"
                    @open-post="(name) => emit('open', { name })"
                  />
                  <TeTocaPost
                    v-else
                    :row="row"
                    :group="group.key"
                    :branch="branchOf(row)"
                    :manager="manager"
                    :refusal="refusals[row.name]"
                    @open="emit('open', row)"
                    @plan="emit('plan', row)"
                    @approve="emit('approve', row)"
                    @reject="emit('reject', row)"
                    @changed="emit('changed', row)"
                    @replaced="emit('replaced', row)"
                  />
                </template>
                <button
                  v-else
                  type="button"
                  class="state-layer flex min-h-12 w-full items-center gap-3 px-4 py-1.5 text-left"
                  :data-waiting="row.name"
                  @click="bring(group, row)"
                >
                  <span class="min-w-0 flex-1">
                    <span
                      class="block truncate text-base font-medium text-ink-gray-9"
                      >{{ titleOf(group, row) }}</span
                    >
                    <span class="block truncate text-sm text-ink-gray-7">{{
                      underOf(group, row)
                    }}</span>
                  </span>
                </button>
              </template>
              <button
                v-if="group.count > shown(group).length"
                type="button"
                class="press mx-2 mb-1 min-h-11 rounded-full px-3 text-base font-medium text-ink-gray-8"
                data-testid="te-toca-more"
                @click="more(group)"
              >
                {{ __('+{0} más', [group.count - shown(group).length]) }}
              </button>
            </template>
          </div>
        </ExpandTransition>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { Button, ExpandTransition, chipClass } from '@/components/ui'
import CommentCard from '@/components/doco/social/CommentCard.vue'
import TeTocaPost from '@/components/doco/social/TeTocaPost.vue'
import { isMobile } from '@/composables/breakpoint'
import { dayWords, postTitle, whenWords } from '@/composables/socialCalendar'
import { GROUPS } from '@/composables/socialToday'

const props = defineProps({
  /** useSocialToday().groups */
  groups: { type: Array, default: () => [] },
  count: { type: Number, default: 0 },
  /** Nothing read yet. */
  waiting: { type: Boolean, default: false },
  problem: { type: String, default: '' },
  manager: { type: Boolean, default: false },
  /** (shop) → its name, while several branches are on screen; null otherwise. */
  shopLabel: { type: Function, default: null },
  /** { post: why its decision did not go through } */
  refusals: { type: Object, default: () => ({}) },
})
const emit = defineEmits([
  'open',
  'open-new',
  'plan',
  'approve',
  'reject',
  'answered',
  'changed',
  'replaced',
  'see-comments',
  'see-calendar',
  'retry',
])

const branchOf = (row) => (props.shopLabel ? props.shopLabel(row.shop) : '')
const capital = (words) => words.charAt(0).toLocaleUpperCase() + words.slice(1)

// The first kind opens by itself until the person says otherwise: '' keeps them all shut.
// On a phone the empty days are right under it, each with its «+».
const chosen = ref(null)
const first = computed(() => {
  const key = props.groups[0]?.key
  return key === 'vacio' && isMobile.value ? '' : key
})
const open = computed(() =>
  chosen.value === '' || props.groups.some((g) => g.key === chosen.value)
    ? chosen.value
    : first.value,
)
function toggle(key) {
  chosen.value = open.value === key ? '' : key
}

// Each kind's card in front, and how many lines it shows under it.
const fronts = ref({})
const front = (group) =>
  group.rows.some((row) => row.name === fronts.value[group.key])
    ? fronts.value[group.key]
    : group.rows[0]?.name
function bring(group, row) {
  fronts.value = { ...fronts.value, [group.key]: row.name }
}
const FEW = 3
const unfolded = ref({})
const shown = (group) =>
  unfolded.value[group.key] ? group.rows : group.rows.slice(0, FEW)
// The server brings the first dozen; whoever has more goes to their own view.
function more(group) {
  if (!unfolded.value[group.key] && group.rows.length > FEW)
    unfolded.value = { ...unfolded.value, [group.key]: true }
  else emit(group.key === 'comentario' ? 'see-comments' : 'see-calendar', group)
}

function titleOf(group, row) {
  if (group.key !== 'comentario') return postTitle(row)
  return row.text || row.author || __('Sin texto')
}
function underOf(group, row) {
  const when = row.scheduled_time
    ? whenWords(row.scheduled_time)
    : __('sin fecha')
  return [group.key === 'comentario' ? row.author : when, branchOf(row)]
    .filter(Boolean)
    .join(', ')
}
</script>
