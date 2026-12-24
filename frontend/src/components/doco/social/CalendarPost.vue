<!--
  CalendarPost — one post in the Social calendar: `row` in the list (44 px, for a
  thumb), `cell` in a day of the grid, `tray` among the drafts with no date. The
  post opens it; «⋯» beside it moves it or duplicates it, the way a phone has
  instead of dragging. CalendarGrid answers its keys through `data-post`.
-->
<template>
  <div
    class="group relative flex min-w-0 items-center font-medium"
    :class="[
      pillarChip(post.post_kind),
      row ? 'rounded-5' : 'rounded-4',
      post.status === 'Cancelado' ? 'line-through opacity-60' : '',
    ]"
  >
    <button
      type="button"
      class="min-w-0 flex-1 text-left"
      :class="
        row
          ? 'state-layer min-h-11 rounded-5 py-1 pl-3 text-sm'
          : tray
            ? 'rounded-4 py-1 pl-2 text-[0.71875rem]'
            : 'truncate rounded-4 px-1 py-0.5 text-[0.65625rem]'
      "
      :data-post="post.name"
      :draggable="draggable && canMove(post)"
      :title="hint"
      :aria-keyshortcuts="
        draggable && canMove(post) ? 'M Shift+ArrowRight Shift+ArrowLeft' : 'M'
      "
      @click.stop="emit('open', post)"
      @dragstart="emit('lift', post)"
      @dragend="emit('drop')"
    >
      <span class="block truncate">
        <span class="mr-0.5 inline-flex items-center gap-px align-middle">
          <span v-if="post.evergreen" :title="__('Evergreen (rotable)')"
            >♻</span
          >
          <span
            v-if="post.recycled_from"
            class="opacity-60"
            :title="__('Reciclado')"
            >↺</span
          >
          <span
            v-for="cb in channelBadges(post.channels)"
            :key="cb.channel"
            class="inline-flex items-center"
            :title="cb.channel + ' · ' + cb.status"
          >
            <span>{{ cb.emoji }}</span>
            <span
              class="ml-px inline-block size-1.5 shrink-0 rounded-full"
              :class="cb.dot"
            />
          </span> </span
        ><span v-if="hourOf(post.scheduled_time)" class="mr-1 tabular-nums">{{
          hourOf(post.scheduled_time)
        }}</span
        >{{ post.title || post.name }}
      </span>
      <span v-if="branch && !cell" class="block truncate text-xs font-normal">{{
        branch
      }}</span>
    </button>
    <button
      type="button"
      class="press flex flex-none items-center justify-center rounded-full"
      :class="
        row
          ? 'size-11'
          : tray
            ? 'mx-0.5 size-6'
            : 'absolute inset-y-0 right-0 w-5 bg-inherit opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100'
      "
      :aria-label="__('Mover o duplicar {0}', [post.title || post.name])"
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
import {
  STATUS_LABEL,
  canMove,
  channelBadges,
  hourOf,
  pillarChip,
} from '@/composables/socialCalendar'

const props = defineProps({
  post: { type: Object, required: true },
  shape: { type: String, default: 'cell' }, // row | cell | tray
  /** The branch's name, when the calendar shows more than one. */
  branch: { type: String, default: '' },
  /** There are days on screen to carry it to. */
  draggable: { type: Boolean, default: false },
})
const emit = defineEmits(['open', 'plan', 'lift', 'drop'])

const row = computed(() => props.shape === 'row')
const tray = computed(() => props.shape === 'tray')
const cell = computed(() => props.shape === 'cell')
const hint = computed(() =>
  [
    props.post.title || props.post.name,
    STATUS_LABEL[props.post.status] || props.post.status,
    props.branch,
    props.draggable && canMove(props.post)
      ? __('arrastra, o usa Shift y las flechas, para moverla de día')
      : '',
  ]
    .filter(Boolean)
    .join(', '),
)
</script>
