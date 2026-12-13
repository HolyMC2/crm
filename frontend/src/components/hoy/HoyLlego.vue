<template>
  <!-- «Hoy llegó» (doco assistant/ronda/entradas): what came in since
       yesterday (mail by bucket, bank notices, statements, CFDI, files), the
       same block the morning brief carries, and what waits for a tap with the
       same cards: «Hacerlo» runs the card as this person, the alarm puts it off
       until tomorrow's brief. Shown only where the person has something here. -->
  <HoySection
    v-if="view || loading"
    id="llego"
    :title="__('What came in today')"
    icon="lucide-inbox"
    :count="view?.cards.length ? String(view.cards.length) : ''"
    :more="{ label: __('Settings'), to: '/asistente/avisos' }"
    :skeleton="loading && !view"
    :skeleton-rows="2"
    data-hoy-llego
  >
    <ul v-if="view?.lines.length" :aria-label="__('What came in today')">
      <li v-for="line in view.lines" :key="line.key">
        <component
          :is="line.to ? RouterLink : 'a'"
          :to="line.to || undefined"
          :href="line.to ? undefined : line.href || undefined"
          class="flex min-h-12 items-center gap-3 px-4 py-1.5 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-blue-link sm:px-5"
          :data-hoy-llego-linea="line.key"
        >
          <span
            :class="line.icon"
            class="size-5 shrink-0 text-ink-gray-6"
            aria-hidden="true"
          />
          <span
            class="min-w-0 flex-1 text-base text-ink-gray-9 [text-wrap:pretty]"
            >{{ line.text }}</span
          >
          <span
            class="lucide-chevron-right size-4 shrink-0 text-ink-gray-5"
            aria-hidden="true"
          />
        </component>
      </li>
    </ul>
    <ul
      v-if="view?.cards.length"
      :aria-label="__('Waiting for you')"
      class="mt-1 border-t border-outline-gray-1 pt-1"
    >
      <li
        v-for="card in view.cards"
        :key="card.name"
        class="flex items-center"
        :data-hoy-llego-tarjeta="card.name"
      >
        <component
          :is="card.to ? RouterLink : card.href ? 'a' : 'div'"
          :to="card.to || undefined"
          :href="card.to ? undefined : card.href || undefined"
          class="flex min-h-12 min-w-0 flex-1 flex-col justify-center px-4 py-1.5 hover:bg-surface-gray-1 sm:px-5"
        >
          <span class="block text-base text-ink-gray-9 [text-wrap:pretty]">
            <span
              v-if="card.urgent"
              class="lucide-circle-alert mr-1 inline-block size-4 align-[-2px] text-ink-red-6"
              :aria-label="__('Urgent')"
            />{{ card.title }}</span
          >
          <span
            v-if="card.detail"
            class="line-clamp-2 block text-sm text-ink-gray-6"
            >{{ card.detail }}</span
          >
        </component>
        <Button
          variant="subtle"
          class="mr-1 min-h-11 shrink-0"
          :label="card.action || __('Seen')"
          :loading="busy.has(card.name)"
          data-hoy-llego-hacer
          @click="act(card)"
        />
        <button
          type="button"
          class="press state-layer mr-3 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-gray-7 sm:mr-4"
          :aria-label="__('Tomorrow')"
          :title="__('Tomorrow')"
          :disabled="busy.has(card.name)"
          data-hoy-llego-manana
          @click="later(card)"
        >
          <span class="lucide-alarm-clock size-5" aria-hidden="true" />
        </button>
      </li>
    </ul>
  </HoySection>
</template>
<script setup>
import { onMounted, reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import HoySection from '@/components/hoy/HoySection.vue'
import { hasApp, loadCapabilities } from '@/utils/crmCapabilities'
import { errorText } from '@/utils/errorText'
import { HOY_LLEGO_METHOD, hoyLlegoView } from '@/utils/hoyLlego'

const props = defineProps({
  initial: { type: Object, default: undefined },
  pending: { type: Boolean, default: false },
})
// A card the worker answered: the page reads Hoy again, so its copies drop it.
const emit = defineEmits(['changed'])

const view = ref(null)
const loading = ref(false)
const busy = reactive(new Set())
let loaded = false

watch(
  () => props.initial,
  (val) => {
    if (val !== undefined) {
      loaded = true
      view.value = hoyLlegoView(val)
    }
  },
  { immediate: true },
)

async function load() {
  loaded = true
  // a fresh load may still be asking which apps the site runs
  await loadCapabilities()
  if (!hasApp('doco')) return
  loading.value = true
  try {
    view.value = hoyLlegoView(await call(HOY_LLEGO_METHOD))
  } catch {
    // Hoy stays whole without this card; the brief still arrives in the chat
    view.value = null
  } finally {
    loading.value = false
  }
}
watch(
  () => props.pending,
  (waiting) => {
    if (!waiting && !loaded && props.initial === undefined) load()
  },
)
onMounted(() => {
  if (!props.pending && !loaded && props.initial === undefined) load()
})
defineExpose({ load })

async function run(card, method) {
  if (busy.has(card.name) || !method) return
  busy.add(card.name)
  try {
    const answer = await call(method, { name: card.name })
    if (answer?.ok === false) toast.error(answer.message)
    else toast.success(answer?.message || __('Done'))
    await load()
    emit('changed')
  } catch (error) {
    toast.error(
      errorText(error, __('That did not go through. Refresh and retry.')),
    )
  } finally {
    busy.delete(card.name)
  }
}
const act = (card) => run(card, view.value?.hacer)
const later = (card) => run(card, view.value?.manana)
</script>
