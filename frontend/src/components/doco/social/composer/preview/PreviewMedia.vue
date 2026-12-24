<!--
  PreviewMedia — one picture or video of a post, filling the frame its preview gives it. A
  video stands on its cover second, the frame the network shows before it plays. Says the
  file's own shape (`ratio`, width over height) as soon as it is known. A reel with a photo
  chosen as its cover shows that photo.
-->
<template>
  <img
    v-if="video && row.poster"
    :src="row.poster"
    class="size-full"
    :class="fit"
    :alt="__('Portada del reel')"
    decoding="async"
    data-testid="preview-cover"
  />
  <video
    v-else-if="video && src"
    ref="player"
    :src="src"
    class="size-full"
    :class="fit"
    muted
    playsinline
    preload="metadata"
    :aria-label="row.alt_text || __('Video de la publicación')"
    @loadedmetadata="onVideo"
    @error="broken.push(src)"
  />
  <img
    v-else-if="src"
    :src="src"
    class="size-full"
    :class="fit"
    :alt="row.alt_text || __('Foto de la publicación')"
    decoding="async"
    @load="say($event.target.naturalWidth, $event.target.naturalHeight)"
  />
  <span
    v-else
    class="flex size-full items-center justify-center p-1 text-center text-[0.75rem]"
    >{{ missing }}</span
  >
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { videos } from '@/composables/socialVideo'
import { isVideo } from './networks'

const props = defineProps({
  /** A media row: { media_file, media_type, cover_second, poster, alt_text }. */
  row: { type: Object, default: () => ({}) },
  /** 'object-cover' crops to the frame, 'object-contain' leaves blank space. */
  fit: { type: String, default: 'object-cover' },
})
const emit = defineEmits(['ratio'])

const video = computed(() => isVideo(props.row))
// A clip of this visit shows from the moment it is picked, before its upload ends.
const sources = computed(() =>
  [videos[props.row.video]?.preview, props.row.media_file].filter(Boolean),
)
const broken = ref([]) // what this browser could not show, by URL
const src = computed(
  () => sources.value.find((url) => !broken.value.includes(url)) || '',
)
const missing = computed(() => {
  if (!video.value) return __('Falta la foto')
  if (sources.value.length) return __('Este navegador no puede reproducirlo')
  return props.row.video
    ? __('Se verá aquí cuando esté listo')
    : __('Falta el video')
})

const player = ref(null)
const say = (width, height) => {
  if (width && height) emit('ratio', width / height)
}
// Past zero, or iOS paints nothing until the video plays.
const toCover = () => {
  if (player.value)
    player.value.currentTime = Math.max(0.01, props.row.cover_second || 0)
}
function onVideo(event) {
  const { videoWidth: width, videoHeight: height } = event.target
  // Chrome plays the sound of a phone's HEVC and shows no picture.
  if (width === 0) return broken.value.push(src.value)
  say(width, height)
  toCover()
}
watch(() => props.row?.cover_second, toCover)
</script>
