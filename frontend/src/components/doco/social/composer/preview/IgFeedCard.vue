<!--
  IgFeedCard — a post as the Instagram app shows it in the feed: the frame of its first
  picture, the rest of the carousel cropped to it, and the text up to «más».
-->
<template>
  <article
    class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base shadow-sm"
  >
    <header class="flex items-center gap-2.5 px-3 py-2.5">
      <span
        class="flex size-8 flex-none items-center justify-center rounded-full bg-surface-gray-3 text-[0.8125rem] font-semibold text-ink-gray-8"
        aria-hidden="true"
        >{{ name.slice(0, 1).toUpperCase() }}</span
      >
      <span
        class="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold text-ink-gray-9"
        >{{ name }}</span
      >
      <span
        class="lucide-more-horizontal size-5 text-ink-gray-9"
        aria-hidden="true"
      />
    </header>

    <div class="relative">
      <div
        ref="track"
        class="flex snap-x snap-mandatory overflow-x-auto bg-surface-gray-2 text-ink-gray-7 [scrollbar-width:none]"
        :style="{ aspectRatio: ratio }"
        :tabindex="media.length > 1 ? 0 : undefined"
        :aria-label="
          media.length > 1 ? __('{0} fotos', [media.length]) : undefined
        "
        :role="media.length > 1 ? 'group' : undefined"
        data-testid="ig-frame"
        @scroll.passive="onScroll"
        @click="next"
      >
        <div
          v-for="(m, i) in media.length ? media : [{}]"
          :key="i"
          class="size-full flex-none snap-start"
        >
          <PreviewMedia :row="m" @ratio="i === 0 && $emit('ratio', $event)" />
        </div>
      </div>
      <span
        v-if="media.length > 1"
        class="num absolute right-3 top-3 rounded-full bg-black/60 px-2 py-0.5 text-[0.75rem] text-white"
        >{{ at + 1 }}/{{ media.length }}</span
      >
    </div>

    <div
      class="flex items-center gap-4 px-3 pt-2.5 text-ink-gray-9"
      aria-hidden="true"
    >
      <span class="lucide-heart size-5" />
      <span class="lucide-message-circle size-5" />
      <span class="lucide-send size-5" />
      <span class="lucide-bookmark ml-auto size-5" />
    </div>
    <p
      class="whitespace-pre-wrap px-3 pb-1 pt-2 text-[0.8125rem] leading-snug text-ink-gray-9 [overflow-wrap:anywhere]"
      data-testid="preview-text"
    >
      <span class="font-semibold">{{ name }}</span>
      {{ text.text
      }}<span v-if="text.cut" class="text-ink-gray-6">… {{ __('más') }}</span>
    </p>
    <p class="px-3 pb-3 text-[0.75rem] text-ink-gray-6">{{ timeLabel }}</p>
  </article>
</template>

<script setup>
import { ref } from 'vue'
import PreviewMedia from './PreviewMedia.vue'

const props = defineProps({
  name: { type: String, required: true },
  /** { text, cut } */
  text: { type: Object, required: true },
  media: { type: Array, default: () => [] },
  /** The frame, width over height. */
  ratio: { type: Number, default: 1 },
  timeLabel: { type: String, default: '' },
})
defineEmits(['ratio'])

const track = ref(null)
const at = ref(0)
function onScroll() {
  const { scrollLeft, clientWidth } = track.value
  if (clientWidth) at.value = Math.round(scrollLeft / clientWidth)
}
// A mouse has no swipe: a click goes to the next picture and, after the last, to the first.
function next() {
  const { length } = props.media
  if (length > 1)
    track.value.scrollTo({
      left: ((at.value + 1) % length) * track.value.clientWidth,
    })
}
</script>
