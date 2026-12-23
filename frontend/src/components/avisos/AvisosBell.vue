<template>
  <div class="flex-none">
    <!-- The desktop's top bar: the 400px panel opens at the right. -->
    <div
      v-if="bar"
      class="pointer-events-none absolute left-0 top-0 h-full w-full [&>*]:pointer-events-auto"
    >
      <!-- Ventas adds its calendar reminders to the same panel. -->
      <VentasNotifications
        v-if="ventas && (notificationsReady || avisosPanelOpen)"
      />
      <AvisosPanel v-else v-model:open="avisosPanelOpen" />
    </div>
    <button
      class="press relative flex flex-none items-center justify-center rounded-full"
      :class="[
        bar ? (label ? 'h-7 gap-1 px-1.5' : 'size-7') : 'size-11',
        bar && avisosPanelOpen
          ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
          : 'text-ink-gray-7',
      ]"
      :aria-label="ariaLabel"
      :title="bar ? __('Avisos') : undefined"
      :aria-current="active ? 'page' : undefined"
      @click="open"
    >
      <span
        :class="['lucide-bell flex-none', bar ? 'size-4' : 'size-5']"
        aria-hidden="true"
      />
      <span
        v-if="label"
        :class="[
          countBadge(avisosBadge, { ring: !bar }),
          bar ? '' : 'absolute -right-0.5 top-0.5',
        ]"
        aria-hidden="true"
        >{{ label }}</span
      >
    </button>
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  getCurrentInstance,
  onMounted,
  ref,
  watch,
} from 'vue'
import { useRouter } from 'vue-router'
import AvisosPanel from '@/components/avisos/AvisosPanel.vue'
import { shellBoot } from '@/composables/muelleShell'
import { countBadge } from '@/composables/shellRail'
import { afterFirstRoute } from '@/utils/prefetch'
import { afterWholeDictionary } from '@/utils/translationsReady'
import {
  avisosBadge,
  avisosPanelOpen,
  badgeLabel,
  startAvisosLive,
} from '@/composables/useAvisos'

// The Avisos entry of the shell: the desktop top bar's bell with the
// slide-over, the phone header's bell that opens the /avisos page.
const props = defineProps({
  /** In the desktop's top bar (ShellTopBar): a small icon, the panel at the right. */
  bar: Boolean,
  ventas: Boolean,
  active: Boolean,
})
const VentasNotifications = defineAsyncComponent(
  afterWholeDictionary(() => import('@/components/Notifications.vue')),
)
// Ventas' panel (calendar reminders) mounts after the first page is up, or at
// once when the bell is opened sooner.
const notificationsReady = ref(false)

const router = useRouter()
if (props.ventas)
  afterFirstRoute(router, () => (notificationsReady.value = true))
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
const label = computed(() => badgeLabel(avisosBadge.value))
const ariaLabel = computed(() =>
  label.value
    ? __('Avisos, {0} to review', [label.value])
    : __('Avisos, nothing new'),
)

function open() {
  if (!props.bar) {
    router.push('/avisos')
    return
  }
  avisosPanelOpen.value = !avisosPanelOpen.value
}

// The boot carries the first count; live updates refresh it afterwards.
watch(
  () => shellBoot.value?.modules?.avisos?.badge,
  (badge) => {
    if (badge) avisosBadge.value = badge
  },
  { immediate: true },
)
onMounted(() => startAvisosLive(socket))
</script>
