<!--
  NetworkIcon — a network's mark in the ink of its text: the shell's own Instagram and
  TikTok icons, and Facebook's drawn in the same line (the shell's one is a blue disc,
  and here colour says a state).
-->
<template>
  <component
    :is="ICONS[network]"
    v-if="ICONS[network]"
    class="size-4 flex-none"
    :data-network="network"
    aria-hidden="true"
  />
</template>

<script setup>
import { computed, h } from 'vue'
import InstagramIcon from '@/components/Icons/InstagramIcon.vue'
import TikTokIcon from '@/components/Icons/TikTokIcon.vue'
import { channelFamily } from '@/composables/socialCalendar'

const FacebookMark = {
  render: () =>
    h(
      'svg',
      {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.5,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      },
      h('path', {
        d: 'M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z',
      }),
    ),
}
const ICONS = { FB: FacebookMark, IG: InstagramIcon, TikTok: TikTokIcon }

const props = defineProps({
  /** A channel («IG Reel») or a network («IG»). */
  channel: { type: String, required: true },
})
const network = computed(() => channelFamily(props.channel)?.key || '')
</script>
