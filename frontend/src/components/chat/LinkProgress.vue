<!-- Under a link the shop sent (a quote's page, a charge): what the customer did with
     it, each step with its check, amounts as the server tells them. -->
<template>
  <p
    v-if="words"
    class="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 border-t border-current/15 pt-1.5 text-[0.8125rem] leading-snug"
    data-testid="link-progress"
  >
    <span
      v-for="s in words.steps"
      :key="s.key"
      class="inline-flex items-center gap-1 font-medium"
      :data-paso="s.key"
    >
      <span class="lucide-check size-3.5 flex-none" aria-hidden="true" />
      {{ s.label }}
    </span>
    <span
      v-if="words.said"
      :class="
        words.tone === 'bad'
          ? 'font-medium text-[var(--chat-ink)]'
          : 'text-[var(--meta)]'
      "
      >{{ words.said }}</span
    >
  </p>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { globalStore } from '@/stores/global'
import {
  followLink,
  progressOf,
  progressWords,
  refreshLinks,
} from './linkProgress'

const props = defineProps({
  deal: { type: String, required: true },
  link: { type: String, required: true },
})
const words = computed(() => progressWords(progressOf(props.link)))

let stop = null
watch(
  () => [props.deal, props.link],
  ([deal, link]) => {
    stop?.()
    stop = followLink(deal, link)
  },
  { immediate: true },
)

const { $socket } = globalStore()
const onMoney = (data) => {
  if (data?.deal === props.deal && data?.channel === 'erp')
    refreshLinks(props.deal)
}
const onBack = () => {
  if (document.visibilityState === 'visible') refreshLinks(props.deal)
}
onMounted(() => {
  $socket?.on('doco_marketing:thread_update', onMoney)
  document.addEventListener('visibilitychange', onBack)
})
onBeforeUnmount(() => {
  stop?.()
  $socket?.off('doco_marketing:thread_update', onMoney)
  document.removeEventListener('visibilitychange', onBack)
})
</script>
