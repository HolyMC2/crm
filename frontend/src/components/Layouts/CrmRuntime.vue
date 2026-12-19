<template>
  <NotPermitted v-if="$route.name === 'Not Permitted'" />
  <Layout v-else-if="session.isLoggedIn" class="isolate">
    <DesktopOnly v-if="$route.meta.desktopOnly && isNarrow" />
    <!-- enter-only: the old page leaves at once, so a tap never waits -->
    <router-view v-else v-slot="{ Component, route }">
      <Transition name="route">
        <component :is="Component" :key="routeKey(route)" />
      </Transition>
    </router-view>
  </Layout>
  <Settings v-if="session.isLoggedIn && showSettings" />
  <Dialogs />
  <DoctypeModals />
  <EventNotificationPopup v-if="eventAlerts.length" />
</template>

<script setup>
import DoctypeModals from '@/components/Modals/DoctypeModals.vue'

import { routeKey } from '@/utils/routeKey'
import { Dialogs } from '@/utils/dialogs'
import { sessionStore } from '@/stores/session'
import { setConfig, useColorScheme } from 'frappe-ui'
import { defineAsyncComponent, nextTick, onMounted, provide, watch } from 'vue'
import { useStorage } from '@vueuse/core'
import { useRoute, useRouter } from 'vue-router'
import { syncBrandFavicon } from '@/stores/settings'
import { prefetchHotChunks } from '@/utils/prefetch'
import { initTelemetry } from '@/composables/telemetry'
import { showSettings } from '@/composables/settings'
import { isNarrow } from '@/composables/breakpoint'
// Only for the not-permitted route; most pages never show it.
const NotPermitted = defineAsyncComponent(
  () => import('@/pages/NotPermitted.vue'),
)
// Shell D3: a desk-only set-up screen below 768px says «Ábrelo en una
// computadora» instead.
const DesktopOnly = defineAsyncComponent(() =>
  import('@/components/shell/DesktopOnly.vue').then((m) => m.default),
)
const Settings = defineAsyncComponent(
  () => import('@/components/Settings/Settings.vue'),
)
// The event reminder popup stays out of the first load: it mounts when a
// reminder is stored (data/notifications.js keeps them in localStorage).
const EventNotificationPopup = defineAsyncComponent(() =>
  import('@/components/EventNotificationPopup.vue').then((m) => m.default),
)

const session = sessionStore()
provide('session', session)

const eventAlerts = useStorage('eventNotificationAlerts', [])

const route = useRoute()
const router = useRouter()
watch(
  () => route.fullPath,
  () => nextTick(syncBrandFavicon),
  { flush: 'post' },
)

// Apply the persisted theme at boot (useColorScheme's ref starts at 'light' and nothing
// else re-applies a stored 'dark'/'system' choice — the mobile toggle needs this).
const { setColorScheme } = useColorScheme()
setColorScheme(localStorage.getItem('theme') || 'light')

// The Muelle shell owns the rail / phone nav; Ventas adds its sidebar and
// page header (DocoNavRail, MobileTabBar and the drawer are retired).
const Layout = defineAsyncComponent(
  () => import('@/components/shell/VentasFrame.vue'),
)

setConfig('systemTimezone', window.timezone?.system || null)
setConfig('localTimezone', window.timezone?.user || null)
setConfig('translatedMessages', window.translated_messages || {})

onMounted(() => {
  prefetchHotChunks(router)
  initTelemetry()
})
</script>
