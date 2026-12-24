<!--
  VideoSubtitles — the subtitles of the post's video: the server hears the clip, a person
  corrects what it understood, phrase by phrase, and a copy of the video comes back with
  them on. The clip without them is kept, so they can be corrected again or taken off.
  Server: doco_marketing api/social_media.py (hear_video, subtitle_video).
-->
<template>
  <div v-if="shown" data-testid="subtitles">
    <p
      v-if="info.burnt"
      class="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-ink-gray-9"
    >
      <span class="lucide-captions size-4 flex-none" aria-hidden="true" />
      {{ __('Con subtítulos') }}
    </p>
    <p
      v-else-if="info.state === 'Listening'"
      class="flex items-center gap-1.5 text-[0.8125rem] text-ink-gray-8"
      role="status"
    >
      <span
        class="lucide-loader-circle size-4 flex-none animate-spin motion-reduce:animate-none"
        aria-hidden="true"
      />
      {{ __('Escuchando el video…') }}
    </p>
    <p
      v-if="wrong || (info.state === 'Failed' && !info.burnt)"
      class="text-[0.8125rem] text-ink-red-7"
      role="alert"
    >
      {{ wrong || info.error }}
    </p>
    <div
      v-if="info.state !== 'Listening'"
      class="flex flex-wrap items-center gap-1"
      :class="info.burnt ? '-ml-2.5' : 'mt-1'"
    >
      <button
        v-if="info.burnt || info.state === 'Heard'"
        type="button"
        :class="info.burnt ? PLAIN : TONAL"
        data-testid="subtitles-open"
        @click="open"
      >
        {{ info.burnt ? __('Corregir') : __('Revisar subtítulos') }}
      </button>
      <button
        v-else
        type="button"
        :class="TONAL"
        :disabled="busy"
        data-testid="subtitles-hear"
        @click="hear"
      >
        {{
          info.state === 'Failed' ? __('Reintentar') : __('Agregar subtítulos')
        }}
      </button>
      <button
        v-if="info.burnt"
        type="button"
        :class="PLAIN"
        data-testid="subtitles-remove"
        @click="$emit('swap', { video: info.source, media_file: '' })"
      >
        {{ __('Quitar') }}
      </button>
    </div>

    <BottomSheet v-model:open="editing" :title="__('Subtítulos')">
      <ul class="space-y-2 pb-2">
        <li v-for="(p, i) in phrases" :key="i" class="flex items-start gap-2">
          <button
            type="button"
            class="press num flex h-11 min-w-16 flex-none items-center gap-1 rounded-full px-2.5 text-[0.75rem] text-ink-gray-8"
            :aria-label="__('Oír desde {0}', [clock(p.start)])"
            :data-testid="`subtitle-play-${i}`"
            @click="play(i)"
          >
            <span
              class="size-4 flex-none"
              :class="playing === i ? 'lucide-pause' : 'lucide-play'"
              aria-hidden="true"
            />
            {{ clock(p.start) }}
          </button>
          <textarea
            v-model="p.text"
            :rows="Math.max(1, Math.ceil(p.text.length / 34))"
            maxlength="400"
            class="min-h-11 min-w-0 flex-1 resize-none rounded-6 border-0 bg-surface-gray-4 px-3 py-2.5 text-[0.875rem] leading-snug text-ink-gray-9"
            :class="!p.text.trim() && 'opacity-60'"
            :placeholder="__('No sale')"
            :aria-label="__('Frase de {0}', [clock(p.start)])"
            :data-testid="`subtitle-${i}`"
          />
        </li>
      </ul>
      <video
        ref="player"
        :src="sound"
        class="hidden"
        playsinline
        preload="metadata"
        @timeupdate="onTime"
        @ended="playing = -1"
      />
      <template #actions>
        <p
          v-if="wrong"
          role="alert"
          class="basis-full text-[0.8125rem] text-ink-red-7"
        >
          {{ wrong }}
        </p>
        <Button
          variant="ghost"
          class="min-h-11"
          :label="__('Cancelar')"
          @click="editing = false"
        />
        <Button
          variant="solid"
          class="min-h-11"
          :label="__('Poner subtítulos')"
          :loading="busy"
          :disabled="!phrases.some((p) => p.text.trim())"
          data-testid="subtitles-save"
          @click="save"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BottomSheet, Button } from '@/components/ui'
import {
  hearVideo,
  refreshVideos,
  subtitleVideo,
  videos,
} from '@/composables/socialVideo'
import { errorText } from '@/utils/errorText'
import { pollWhileVisible } from '@/utils/visiblePolling'

const FOLLOW_MS = 3000
const TONAL =
  'press min-h-10 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-[0.8125rem] font-semibold text-[var(--muelle-on-secondary-container)] disabled:opacity-50'
const PLAIN =
  'press min-h-10 rounded-full px-2.5 text-[0.75rem] font-semibold text-ink-gray-8'

const props = defineProps({
  /** The name of the post's video. */
  name: { type: String, required: true },
  clock: { type: Function, required: true },
})
/** `swap`: another video takes its place in the post, the one with subtitles or the one without. */
const emit = defineEmits(['swap'])

const video = computed(() => videos[props.name])
const info = computed(() => video.value?.subtitles || {})
const shown = computed(
  () =>
    video.value?.state === 'Ready' &&
    (info.value.can || info.value.burnt || Boolean(info.value.state)),
)

const busy = ref(false)
const wrong = ref('')
async function ask(work, fallback) {
  busy.value = true
  wrong.value = ''
  try {
    return await work()
  } catch (error) {
    wrong.value = errorText(error, fallback)
  } finally {
    busy.value = false
  }
}
const hear = () =>
  ask(() => hearVideo(props.name), __('No se pudo escuchar el video.'))

let stop = null
watch(
  () => info.value.state === 'Listening',
  (listening) => {
    stop?.()
    stop = listening
      ? pollWhileVisible(
          () => refreshVideos([props.name]).catch(() => {}),
          FOLLOW_MS,
        )
      : null
  },
  { immediate: true },
)
onBeforeUnmount(() => stop?.())

const editing = ref(false)
const phrases = ref([])
function open() {
  wrong.value = ''
  phrases.value = info.value.phrases.map((p) => ({ ...p }))
  editing.value = true
}
async function save() {
  const made = await ask(
    () => subtitleVideo(props.name, phrases.value),
    __('No se pudieron poner los subtítulos.'),
  )
  if (!made) return
  editing.value = false
  emit('swap', { video: made.name, media_file: made.url || '' })
}

// The clip's own sound, to check a phrase against what was said.
const player = ref(null)
const playing = ref(-1)
const sound = computed(() =>
  editing.value ? video.value?.url || video.value?.preview || '' : '',
)
function play(i) {
  const el = player.value
  if (!el) return
  if (playing.value === i) {
    el.pause()
    playing.value = -1
    return
  }
  el.currentTime = phrases.value[i].start
  playing.value = i
  el.play?.()?.catch?.(() => (playing.value = -1))
}
function onTime() {
  const phrase = phrases.value[playing.value]
  if (phrase && player.value.currentTime >= phrase.end) {
    player.value.pause()
    playing.value = -1
  }
}
watch(editing, (on) => {
  if (!on) playing.value = -1
})
</script>
