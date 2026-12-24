<!--
  ComposerPane — the page's right pane while a post is open in it, in the place of a
  dialog: the calendar beside it stays in use, so it dims nothing and holds no focus. Esc
  closes it from inside, and the focus goes back to where it was opened from.
-->
<template>
  <section
    v-if="open"
    ref="pane"
    tabindex="-1"
    class="h-full min-h-0 outline-none"
    :aria-label="__('Publicación')"
    data-testid="composer-pane"
    @keydown.esc="onEsc"
  >
    <slot />
  </section>
</template>

<script setup>
import { nextTick, ref, watch } from 'vue'

const open = defineModel('open', { type: Boolean, default: false })
const pane = ref(null)
let from = null

watch(
  open,
  async (on) => {
    if (on) {
      from = document.activeElement
      await nextTick()
      pane.value?.focus({ preventScroll: true })
    } else if (from?.isConnected) from.focus({ preventScroll: true })
  },
  { immediate: true },
)

// A menu or a field inside that answered Esc itself keeps the pane open.
function onEsc(event) {
  if (event.defaultPrevented) return
  event.stopPropagation()
  open.value = false
}
</script>
