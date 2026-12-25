<template>
  <!-- «Pregúntale a Muelle»: one surface for every door (shell-program/design/
       ASSISTANT.md). On a phone it is a modal bottom sheet over the screen the
       worker is on (ui/BottomSheet: back, swipe down, Esc and the scrim
       close it); on a desktop of 1280px or more it docks as a 400px right panel
       while #muelle-content keeps at least 760px, and otherwise opens as a
       400px side sheet over the page's right edge (shadow-md, no scrim) so the
       page does not reflow. Never a floating bubble. Full screen on a phone is
       the same sheet grown to the screen; on the desktop the panel's maximize
       opens the workspace (AssistantWorkspace: conversations, the chat, side
       panels). -->
  <aside
    v-if="desktop && assistant.open && !assistant.full"
    ref="panel"
    class="flex h-full w-[400px] max-w-full flex-col border-l border-outline-gray-1 bg-surface-base"
    :class="
      inlineDock ? 'flex-none' : 'absolute inset-y-0 right-0 z-30 shadow-md'
    "
    data-shell-layer="assistant"
    data-testid="assistant-dock"
    :data-assistant-docked="inlineDock ? '' : undefined"
    :data-assistant-overlay="sideSheet ? '' : undefined"
    :aria-label="__('Ask Muelle')"
  >
    <AssistantPanel docked @close="closeAssistant" @navigate="onNavigate" />
  </aside>
  <AssistantWorkspace v-else-if="desktop && assistant.full && assistant.open" />
  <BottomSheet
    v-else-if="!desktop"
    v-model:fullscreen="assistant.full"
    :open="assistant.open"
    :aria-label="__('Ask Muelle')"
    layer="assistant"
    @update:open="(open) => !open && closeAssistant()"
  >
    <template #header>
      <AssistantHeader :closable="isMobile" @close="closeAssistant" />
    </template>
    <div ref="panel" data-testid="assistant-sheet">
      <AssistantAgenda
        v-if="sessions.view === 'agenda'"
        @navigate="onNavigate"
      />
      <AssistantCanvas v-else-if="sessions.view === 'canvas'" />
      <AssistantOpenWork
        v-else-if="sessions.view === 'open'"
        @navigate="onNavigate"
      />
      <AssistantConversations
        v-else-if="sessions.view !== 'chat'"
        @navigate="onNavigate"
      />
      <AssistantLog v-else @navigate="onNavigate" />
    </div>
    <template
      v-if="sessions.view === 'chat' || sessions.view === 'canvas'"
      #footer
    >
      <AssistantComposer />
    </template>
  </BottomSheet>
  <!-- «/btw»: the side sheet over the conversation, on every size -->
  <AssistantBtw v-if="btw.mounted" />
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
import { useRoute } from 'vue-router'
import { useMediaQuery } from '@vueuse/core'
import { registerPageKeys } from '@/composables/shellKeyboard'
import { moduleKeyFor, shellModules } from '@/composables/muelleShell'
import { shellTitle } from '@/utils/shellTitle'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import { isMobile } from '@/composables/breakpoint'
import AssistantComposer from './AssistantComposer.vue'
import AssistantConversations from './AssistantConversations.vue'
import AssistantHeader from './AssistantHeader.vue'
import AssistantLog from './AssistantLog.vue'
import AssistantOpenWork from './AssistantOpenWork.vue'
import AssistantPanel from './AssistantPanel.vue'
import { sessions } from './assistantSessions'
import { btw } from './assistantBtw'
import {
  assistant,
  assistantEnabled,
  bindSocket,
  closeAssistant,
  loadStatus,
  screenContext,
} from './useAssistant'

// the agenda and the Lienzo load on their first open
const AssistantAgenda = defineAsyncComponent(
  () => import('./AssistantAgenda.vue'),
)
const AssistantCanvas = defineAsyncComponent(
  () => import('./AssistantCanvas.vue'),
)
const AssistantWorkspace = defineAsyncComponent(
  () => import('./AssistantWorkspace.vue'),
)
const AssistantBtw = defineAsyncComponent(() => import('./AssistantBtw.vue'))

const props = defineProps({
  /** Whether #muelle-content keeps enough width (>= 760 px) to dock beside it. */
  canDock: { type: Boolean, default: true },
})

// The desktop panel width the contract names (ASSISTANT.md «wider than 1280px»).
// When #muelle-content would drop below 760 px (measured by MuelleShell), the
// same 400 px panel opens over the page's right edge with no scrim instead.
const desktop = useMediaQuery('(min-width: 1280px)')
const inlineDock = computed(() => desktop.value && props.canDock)
const sideSheet = computed(() => desktop.value && !props.canDock)
const route = useRoute()
const panel = ref(null)

const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
onMounted(() => {
  loadStatus().then(() => assistantEnabled.value && bindSocket(socket))
})

// The sheet is about the screen under it; a new screen brings back its chip.
const liveContext = computed(() => {
  const module = shellModules.value.find((m) => m.key === moduleKeyFor(route))
  return screenContext(route, shellTitle(route, module))
})
watch(
  liveContext,
  (context, previous) => {
    assistant.context = context
    if (context.route !== previous?.route) assistant.contextOn = true
  },
  { immediate: true },
)

// ⌘J / Ctrl+J is the shell's (shellKeyboard.js shellAssistant, set by
// MuelleShell). Esc closes the dock or side sheet when the focus is in it.
registerPageKeys({
  root: panel,
  keys: () =>
    assistant.open && desktop.value && !assistant.full
      ? { close: closeAssistant }
      : {},
})

// On a phone the record opens full screen; the conversation waits. On a
// desktop the full screen goes back to the panel beside/over the record.
function onNavigate() {
  if (!desktop.value) closeAssistant()
  else assistant.full = false
}

// A screen opened from outside the assistant (⌘K, the rail, back) shows:
// the full screen steps down to the dock beside it, or on a phone to the
// sheet's usual height over it.
watch(
  () => route.path,
  () => {
    if (assistant.full) assistant.full = false
  },
)
</script>
<style>
/* doco's floating «Ayuda» launcher sits bottom right, over the dock's send
   button; while the dock is open «Ayuda» stays in the rail's Más. */
body:has([data-testid='assistant-dock']) #muelle-support-workflow,
body:has([data-ui-sheet][data-shell-layer='assistant'][data-fullscreen])
  #muelle-support-workflow {
  display: none !important;
}
</style>
