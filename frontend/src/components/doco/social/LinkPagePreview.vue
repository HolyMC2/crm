<!--
  LinkPagePreview — the page of links as a phone shows it, scaled to the space it
  gets. The server draws it; its frame runs nothing and opens nothing. The next
  drawing waits behind the one on screen until it is ready, so a change never
  flashes white.
-->
<template>
  <div
    ref="box"
    class="relative overflow-hidden rounded-6 border border-outline-gray-2 bg-surface-base"
    data-testid="link-preview"
  >
    <iframe
      v-for="(drawing, index) in drawings"
      :key="drawing.id"
      :srcdoc="drawing.html"
      sandbox=""
      :title="__('Así se ve')"
      class="absolute left-0 top-0 border-0"
      :class="index ? 'invisible' : ''"
      :style="{
        width: `${PHONE}px`,
        height: `${size.height / scale}px`,
        transform: `scale(${scale})`,
        transformOrigin: '0 0',
      }"
      @load="ready(drawing.id)"
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'

const props = defineProps({ html: { type: String, default: '' } })

const PHONE = 390
const box = ref(null)
const size = reactive({ width: PHONE, height: 640 })
const scale = computed(() => (size.width || PHONE) / PHONE)

const drawings = ref([])
let id = 0
watch(
  () => props.html,
  (html) => {
    if (!html) return (drawings.value = [])
    drawings.value = [...drawings.value.slice(0, 1), { id: ++id, html }]
  },
  { immediate: true },
)
function ready(done) {
  drawings.value = drawings.value.filter((drawing) => drawing.id >= done)
}

let watcher = null
onMounted(() => {
  if (typeof ResizeObserver === 'undefined') return
  watcher = new ResizeObserver(([entry]) => {
    size.width = entry.contentRect.width
    size.height = entry.contentRect.height
  })
  watcher.observe(box.value)
})
onBeforeUnmount(() => watcher?.disconnect())
</script>
