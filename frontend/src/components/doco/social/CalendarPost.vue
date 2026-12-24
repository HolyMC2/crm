<!--
  CalendarPost — one post in the Redes calendar: `row` in a list (for a thumb), `cell` in
  a day of the grid, `tray` among the drafts with no date. An icon says its state, one mark
  per network where it goes, and only what needs somebody takes a colour. The post opens
  it; «⋯» beside it moves it or duplicates it, the way a phone has instead of dragging.
  CalendarGrid answers its keys through `data-post`.
-->
<template>
  <div
    class="group relative flex min-w-0 items-stretch text-ink-gray-9"
    :class="
      row
        ? 'rounded-5 bg-surface-gray-1'
        : [
            'rounded-4 bg-surface-gray-3',
            tray ? 'w-48 max-w-full' : '',
            opened ? 'ring-2 ring-[var(--muelle-accent)]' : '',
          ]
    "
  >
    <button
      type="button"
      class="state-layer flex min-w-0 flex-1 text-left"
      :class="
        row
          ? 'min-h-14 items-center gap-3 rounded-5 py-1.5 pl-3'
          : 'flex-col rounded-4 px-1.5 py-1'
      "
      :data-post="post.name"
      :draggable="draggable && canMove(post)"
      :title="row ? undefined : hint"
      :aria-label="hint"
      :aria-keyshortcuts="
        draggable && canMove(post) ? 'M Shift+ArrowRight Shift+ArrowLeft' : 'M'
      "
      @click.stop="emit('open', post)"
      @dragstart="emit('lift', post)"
      @dragend="emit('drop')"
    >
      <template v-if="row">
        <span
          :class="[state.icon, state.ink, 'size-5 flex-none']"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="line-clamp-2 break-words text-base font-medium">{{
            postTitle(post)
          }}</span>
          <span
            class="flex min-w-0 items-center gap-1.5 text-sm text-ink-gray-7"
          >
            <span v-if="hour" class="num">{{ hour }}</span>
            <NetworkIcons :channels="post.channels" />
            <span
              v-for="mark in marks"
              :key="mark.icon"
              :class="[mark.icon, 'size-3.5 flex-none']"
              :title="mark.title"
              aria-hidden="true"
            />
            <span class="truncate" :class="needs ? state.ink : ''">{{
              [needs || !hour ? state.label : '', branch, post.post_kind]
                .filter(Boolean)
                .join(', ')
            }}</span>
          </span>
        </span>
      </template>
      <template v-else>
        <span
          class="flex w-full min-w-0 items-center gap-1 text-[0.6875rem] leading-4 text-ink-gray-8"
        >
          <span
            :class="[state.icon, state.ink, 'size-3 flex-none']"
            aria-hidden="true"
          />
          <span v-if="hour" class="num">{{ hour }}</span>
          <span v-else-if="branch" class="truncate">{{ branch }}</span>
          <span
            v-for="mark in marks"
            :key="mark.icon"
            :class="[mark.icon, 'post-networks size-3 flex-none']"
            :title="mark.title"
            aria-hidden="true"
          />
          <NetworkIcons
            :channels="post.channels"
            small
            class="post-networks ml-auto"
          />
        </span>
        <span
          class="post-title w-full truncate text-xs font-medium leading-4 [@media(pointer:coarse)]:pr-4"
          >{{ postTitle(post) }}</span
        >
      </template>
    </button>
    <button
      type="button"
      class="press flex flex-none items-center justify-center rounded-full text-ink-gray-7"
      :class="
        row
          ? 'size-11 self-center'
          : tray
            ? 'size-7 self-center'
            : 'absolute bottom-0 right-0 size-5 bg-surface-gray-3 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100'
      "
      :aria-label="__('Mover o duplicar {0}', [postTitle(post)])"
      :title="__('Mover o duplicar')"
      data-testid="post-plan"
      @click.stop="emit('plan', post)"
    >
      <span
        class="lucide-ellipsis"
        :class="row ? 'size-5' : 'size-3.5'"
        aria-hidden="true"
      />
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import NetworkIcons from '@/components/doco/social/NetworkIcons.vue'
import {
  canMove,
  hourOf,
  networksOf,
  postState,
  postTitle,
} from '@/composables/socialCalendar'

const props = defineProps({
  post: { type: Object, required: true },
  shape: { type: String, default: 'cell' }, // row | cell | tray
  /** The branch's name, when the calendar shows more than one. */
  branch: { type: String, default: '' },
  /** There are days on screen to carry it to. */
  draggable: { type: Boolean, default: false },
  /** It is the one open beside the calendar. */
  opened: { type: Boolean, default: false },
})
const emit = defineEmits(['open', 'plan', 'lift', 'drop'])

const row = computed(() => props.shape === 'row')
const tray = computed(() => props.shape === 'tray')
const hour = computed(() => hourOf(props.post.scheduled_time))
const state = computed(() => postState(props.post))
// A post on its way, or out, says it with its icon alone.
const needs = computed(
  () => !['Scheduled', 'Published'].includes(props.post.status) || held.value,
)
const held = computed(() => state.value.icon === 'lucide-package-x')
const marks = computed(() =>
  [
    props.post.evergreen && {
      icon: 'lucide-library',
      title: __('En la biblioteca'),
    },
    props.post.recycled_from && {
      icon: 'lucide-repeat',
      title: __('Hecha con otra de la biblioteca'),
    },
  ].filter(Boolean),
)
const hint = computed(() =>
  [
    postTitle(props.post),
    hour.value,
    state.value.label,
    ...networksOf(props.post.channels).map((n) => n.title),
    props.post.post_kind,
    ...marks.value.map((mark) => mark.title),
    props.branch,
    props.draggable && canMove(props.post)
      ? __('arrastra, o usa Shift y las flechas, para moverla de día')
      : '',
  ]
    .filter(Boolean)
    .join(', '),
)
</script>
