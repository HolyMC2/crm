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
        class="flex min-h-11 items-center gap-1 text-sm text-ink-gray-7 hover:text-ink-gray-9 sm:min-h-8"
        data-testid="inbox-return"
        @click="goToReturn(router, returnTo)"
      >
        <LucideArrowLeft class="h-4 w-4" />
        {{ __('Back to {0}', [returnLabel]) }}
      </button>
    </div>
    <!-- Phone: the shared Segmented, each segment as wide as its words so none
         breaks at 305px. An open conversation takes the whole screen, as a
         WhatsApp chat does. -->
    <div
      v-if="
        addonAvailable &&
        isMobile &&
        (space !== 'activity' || mobileView === 'list')
      "
      class="flex-none border-b border-outline-gray-1 px-4 py-2"
    >
      <Segmented
        :model-value="space"
        :options="phoneSpaces"
        fit="content"
        :label="__('Espacios de la bandeja')"
        @update:model-value="selectWorkspace"
      />
    </div>
    <nav
      v-else-if="addonAvailable && !isMobile"
      class="flex flex-none gap-4 border-b border-outline-gray-1 px-4 text-sm sm:py-3"
      :aria-label="__('Espacios de la bandeja')"
    >
      <button
        type="button"
        class="min-h-11 sm:min-h-0"
        :aria-pressed="space === 'conversations'"
        :disabled="pending"
        :class="space === 'conversations' ? 'font-semibold underline' : ''"
        @click="selectWorkspace('conversations')"
      >
        {{ __('Conversations') }}
      </button>
      <button
        type="button"
        class="min-h-11 sm:min-h-0"
        :aria-pressed="space === 'activity'"
        :disabled="pending"
        :class="space === 'activity' ? 'font-semibold underline' : ''"
        @click="selectWorkspace('activity')"
      >
        {{ __('Deals and activity') }}
      </button>
      <button
        type="button"
        class="min-h-11 sm:min-h-0"
        data-testid="inbox-review"
        :aria-pressed="space === 'review'"
        :disabled="pending"
        :class="space === 'review' ? 'font-semibold underline' : ''"
        @click="selectWorkspace('review')"
      >
        {{ __('To approve') }}
      </button>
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
import { safeReturn } from '@/composables/useCompras'
import { goToReturn } from '@/utils/atencion'
import { inboxSpace, inboxSpaceQuery } from '@/utils/inboxSpaces'
import { openInboxSettings } from '@/components/Inbox/inboxSettings'
import InboxShape from '@/components/doco/inbox/InboxShape.vue'
import PaneState from '@/components/ui/PaneState.vue'
import { Segmented } from '@/components/ui'
import LucideArrowLeft from '~icons/lucide/arrow-left'
const phoneSpaces = [
  { value: 'conversations', label: __('Chats') },
  { value: 'activity', label: __('Actividad') },
  { value: 'review', label: __('Por aprobar') },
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
// «Por aprobar»: WhatsApp messages waiting for a person's approval are a filter
// of the Inbox, not a separate list. The standalone page stays for Pendientes ›
// Por aprobar links.
const WhatsAppReviewQueue = defineAsyncComponent({
  loader: () => import('@/pages/WhatsAppQueue.vue'),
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
const returnTo = computed(() => safeReturn(route.query.return_to))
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
