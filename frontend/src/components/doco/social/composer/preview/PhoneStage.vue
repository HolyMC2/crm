<!--
  PhoneStage — a reel or a story full screen, under the texts and buttons the app draws over
  it. «Zonas tapadas» shades the part Meta says to keep free of text and logos.
-->
<template>
  <div>
    <div
      class="relative mx-auto aspect-[9/16] w-full max-w-[17rem] overflow-hidden rounded-7 bg-black text-white"
      data-testid="phone-stage"
    >
      <PreviewMedia :row="row" fit="object-contain" />
      <div
        class="pointer-events-none absolute inset-0"
        :style="{ background: SCRIM }"
      />

      <!-- story: whose it is above, the reply below -->
      <template v-if="story">
        <div class="absolute inset-x-2 top-2">
          <div class="h-0.5 rounded-full bg-white/60" />
          <div class="mt-2 flex items-center gap-2 text-[0.75rem]">
            <span :class="AVATAR" aria-hidden="true">{{ initial }}</span>
            <span class="min-w-0 truncate font-semibold">{{ name }}</span>
            <span
              class="lucide-more-horizontal ml-auto size-5 flex-none"
              aria-hidden="true"
            />
            <span class="lucide-x size-5 flex-none" aria-hidden="true" />
          </div>
        </div>
        <div
          class="absolute inset-x-3 bottom-3 flex items-center gap-3 text-[0.75rem]"
          aria-hidden="true"
        >
          <span class="flex-1 rounded-full border border-white/70 px-3 py-2">{{
            __('Enviar mensaje')
          }}</span>
          <span class="lucide-heart size-5" />
          <span class="lucide-send size-5" />
        </div>
      </template>

      <!-- reel: the buttons up the right side, whose it is and its text below -->
      <template v-else>
        <div
          class="absolute inset-x-3 top-3 flex items-center justify-between text-[0.875rem] font-semibold"
          aria-hidden="true"
        >
          Reels
          <span class="lucide-camera size-5" />
        </div>
        <div
          class="absolute bottom-16 right-2.5 flex flex-col items-center gap-4"
          aria-hidden="true"
        >
          <span
            class="size-6"
            :class="facebook ? 'lucide-thumbs-up' : 'lucide-heart'"
          />
          <span class="lucide-message-circle size-6" />
          <span class="lucide-send size-6" />
          <span class="lucide-more-horizontal size-6" />
        </div>
        <div class="absolute bottom-4 left-3 right-12 text-[0.75rem]">
          <div class="flex items-center gap-2">
            <span :class="AVATAR" aria-hidden="true">{{ initial }}</span>
            <span class="min-w-0 truncate font-semibold">{{ name }}</span>
          </div>
          <p
            v-if="text.text"
            class="mt-1.5 leading-snug [overflow-wrap:anywhere]"
            data-testid="preview-text"
          >
            {{ text.text }}<span v-if="text.cut">… {{ __('más') }}</span>
          </p>
          <p v-if="song" class="mt-1.5 flex items-center gap-1.5">
            <span class="lucide-music size-3 flex-none" aria-hidden="true" />
            <span class="min-w-0 truncate">{{ song }}</span>
          </p>
        </div>
      </template>

      <div v-if="shaded" data-testid="covered">
        <div
          v-for="(box, i) in BOXES"
          :key="i"
          class="absolute"
          :style="{ ...box, background: HATCH }"
        />
      </div>
    </div>
    <div class="mt-1 flex justify-center">
      <button
        type="button"
        :class="chipClass(shaded)"
        :aria-pressed="shaded"
        data-testid="covered-toggle"
        @click="shaded = !shaded"
      >
        {{ __('Zonas tapadas') }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { chipClass } from '@/components/ui'
import PreviewMedia from './PreviewMedia.vue'
import { COVERED } from './networks'

const props = defineProps({
  channel: { type: String, required: true },
  name: { type: String, required: true },
  /** { text, cut } */
  text: { type: Object, required: true },
  row: { type: Object, default: () => ({}) },
  song: { type: String, default: '' },
})

const AVATAR =
  'flex size-7 flex-none items-center justify-center rounded-full bg-white/25 font-semibold'
// The shade both apps lay under their own words, so white reads on any picture.
const SCRIM =
  'linear-gradient(rgb(0 0 0 / .45), transparent 18%, transparent 62%, rgb(0 0 0 / .6))'
const HATCH =
  'repeating-linear-gradient(45deg, rgb(220 38 38 / .55) 0 6px, rgb(220 38 38 / .3) 6px 12px)'
const { top, bottom, side } = COVERED
const between = { top: `${top}%`, bottom: `${bottom}%`, width: `${side}%` }
const BOXES = [
  { top: 0, left: 0, right: 0, height: `${top}%` },
  { bottom: 0, left: 0, right: 0, height: `${bottom}%` },
  { ...between, left: 0 },
  { ...between, right: 0 },
]

const shaded = ref(false)
const story = computed(() => props.channel.endsWith('Story'))
const facebook = computed(() => props.channel.startsWith('FB'))
const initial = computed(() => props.name.slice(0, 1).toUpperCase())
</script>
