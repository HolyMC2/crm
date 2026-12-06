<template>
  <!-- The rooms door beside the bell: shown only while rooms are on and the
       person is in at least one; its count is the rooms with something new. -->
  <RouterLink
    v-if="visible"
    to="/salas"
    class="press relative flex flex-none items-center justify-center rounded-full"
    :class="
      bar
        ? [
            'size-7',
            active
              ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
              : 'text-ink-gray-7 hover:bg-surface-gray-2',
          ]
        : 'size-11 text-ink-gray-7 hover:bg-surface-gray-2'
    "
    :aria-label="label"
    title="Salas"
    :aria-current="active ? 'page' : undefined"
    data-testid="salas-door"
  >
    <span
      :class="['lucide-messages-square flex-none', bar ? 'size-4' : 'size-5']"
      aria-hidden="true"
    />
    <span
      v-if="count"
      class="num pointer-events-none absolute min-w-4 rounded-full bg-[var(--muelle-accent)] px-1 text-center text-[10px] font-semibold leading-4 text-[var(--muelle-accent-ink)]"
      :class="bar ? '-right-1 -top-0.5' : 'right-0.5 top-0.5'"
      aria-hidden="true"
      data-testid="salas-door-count"
      >{{ count }}</span
    >
  </RouterLink>
</template>
<script setup>
import { computed, getCurrentInstance, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { countLabel, salas, salasOn, startSalasLive } from '@/salas/live'

defineProps({
  /** In the desktop's top bar: the small icon. */
  bar: Boolean,
})
const route = useRoute()
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket

const visible = computed(() => salasOn() && salas.loaded && salas.open > 0)
const count = computed(() => countLabel(salas.rooms))
const active = computed(() => String(route?.path || '').startsWith('/salas'))
const label = computed(() =>
  salas.rooms
    ? `Salas, ${salas.rooms === 1 ? '1 con mensajes nuevos' : `${salas.rooms} con mensajes nuevos`}`
    : 'Salas',
)

onMounted(() => startSalasLive(socket))
</script>
