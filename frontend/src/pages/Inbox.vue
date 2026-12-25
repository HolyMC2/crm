<template>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col">
    <!-- The caller's way back (Hoy, an Encuestas answer…). On a phone the open
         conversation's header carries it instead, so the screen has one back. -->
    <div
      v-if="returnTo && (!isMobile || mobileView === 'list')"
      class="flex flex-none items-center border-b border-outline-gray-1 px-3 py-1 sm:px-4"
    >
      <button
        type="button"
        class="press flex min-h-11 items-center gap-1 rounded-6 pr-2 text-sm text-ink-gray-7 sm:min-h-8"
        data-testid="inbox-return"
        @click="goToReturn(router, returnTo)"
      >
        <LucideArrowLeft class="h-4 w-4" />
        {{ __('Back to {0}', [returnLabel]) }}
      </button>
    </div>
    <!-- The shared Segmented at every width with the same three spaces. An open
         conversation on a phone takes the whole screen, as a WhatsApp chat does. -->
    <nav
      v-if="
        addonAvailable &&
        (!isMobile || space !== 'activity' || mobileView === 'list')
      "
      class="flex-none border-b border-outline-gray-1 px-4 py-2"
      :class="pending ? 'pointer-events-none opacity-60' : ''"
      :aria-label="__('Inbox spaces')"
      :aria-disabled="pending ? 'true' : undefined"
      :data-pending="pending ? 'true' : undefined"
    >
      <div :class="isMobile ? '' : 'inline-block'">
        <Segmented
          :model-value="space"
          :options="spaces"
          fit="content"
          :label="__('Inbox spaces')"
          @update:model-value="selectWorkspace"
        />
      </div>
    </nav>
    <WhatsAppReviewQueue v-if="space === 'review'" />
    <ConversationLegacyWorkspace v-else-if="space === 'activity'" />
    <ConversationWorkspace v-else @pending="pending = $event" />
  </div>
</template>
<script>
import { addonAvailable, loadCapabilities } from '@/utils/crmCapabilities'
import { whenIdle } from '@/utils/idleWarm'
import { ahead } from '@/utils/signal'
// The bar warms this page's chunk (utils/prefetch warmBarChunks). What it opens inside
// (the Ventas frame) and on («Negocios y actividad») are chunks of their own: this asks
// for them too, so a first tap waits for its data only.
const loadActivity = () =>
  import('@/components/Inbox/ConversationLegacyWorkspace.vue')
whenIdle(() =>
  // A failure is the page's to show when it opens: the navigation asks again.
  ahead(async () => {
    await (await import('@/components/Layouts/CrmRuntime.vue')).loadFrame()
    await loadCapabilities()
    if (addonAvailable.value) await loadActivity()
  }),
)
</script>
<script setup>
import { computed, defineAsyncComponent, h, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isMobile } from '@/composables/breakpoint'
import { mobileView } from '@/composables/mobileView'
import {
  RETURN_PREFIXES_WITH_DESK,
  safeReturn,
} from '@/vendor/muelle-shell/contracts'
import { goToReturn } from '@/utils/atencion'
import { inboxSpace, inboxSpaceQuery } from '@/utils/inboxSpaces'
import { openInboxSettings } from '@/components/Inbox/inboxSettings'
import InboxShape from '@/components/doco/inbox/InboxShape.vue'
import { PaneState, Segmented } from '@/components/ui'
import LucideArrowLeft from '~icons/lucide/arrow-left'

const spaces = [
  { value: 'conversations', label: __('Chats') },
  { value: 'activity', label: __('Activity') },
  { value: 'review', label: __('To approve') },
]
// While its code loads the page has its shape at once, and offers a reload if the
// chunk cannot be fetched, never a blank pane. A link to one conversation opens on a
// phone as that conversation, not as the list: there it says it is loading.
const ConversationLegacyWorkspace = defineAsyncComponent({
  loader: loadActivity,
  loadingComponent: {
    render: () =>
      isMobile.value && route.query.deal
        ? h(PaneState, { state: 'loading' })
        : h(InboxShape),
  },
  errorComponent: {
    render: () => h(PaneState, { state: 'error', reload: true }),
  },
  delay: 0,
})
// «Conversaciones» loads only when it is the open space, like the other two
// (bundle budget, SPEC §4: the inbox opened on «Negocios y actividad» fetched
// it and its order/messenger/archivos helpers anyway).
const ConversationWorkspace = defineAsyncComponent({
  loader: () => import('@/components/Inbox/ConversationWorkspace.vue'),
  loadingComponent: { render: () => h(PaneState, { state: 'loading' }) },
  errorComponent: {
    render: () => h(PaneState, { state: 'error', reload: true }),
  },
  delay: 200,
})
// «Por aprobar»: WhatsApp messages waiting for a person's approval are a space
// of the Inbox, mounted bare without the standalone page's toolbar.
const WhatsAppReviewQueue = defineAsyncComponent({
  loader: () => import('@/components/Inbox/ReviewQueue.vue'),
  loadingComponent: { render: () => h(PaneState, { state: 'loading' }) },
  errorComponent: {
    render: () => h(PaneState, { state: 'error', reload: true }),
  },
  delay: 200,
})
const route = useRoute(),
  router = useRouter()
const pending = ref(false)
// A link that names a section of the inbox's settings (the round's «Ajustes»
// for reading payment proofs: ?ajustes=lectura) opens it over the inbox.
if (typeof route.query.ajustes === 'string' && route.query.ajustes) {
  openInboxSettings(route.query.ajustes)
}
const returnTo = computed(() =>
  safeReturn(route.query.return_to, RETURN_PREFIXES_WITH_DESK),
)
const returnLabel = computed(() =>
  typeof route.query.return_label === 'string' && route.query.return_label
    ? route.query.return_label.slice(0, 40)
    : __('previous screen'),
)
// Default space is "Negocios y actividad". The native conversation queue
// opens only when asked for (?workspace=conversations) or when a
// conversation deep link is present.
const space = computed(() => inboxSpace(route.query, addonAvailable.value))
function selectWorkspace(next) {
  if (pending.value) return
  router.replace({ query: inboxSpaceQuery(route.query, next) })
}
</script>
