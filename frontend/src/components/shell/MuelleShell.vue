<template>
  <div
    class="flex h-[100dvh] min-w-0 flex-col overflow-hidden bg-surface-base text-ink-gray-9"
    :data-cramped="keyboardCramps ? '' : undefined"
  >
    <a
      href="#muelle-content"
      class="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-4 focus:bg-surface-base focus:p-3"
      >{{ __('Skip to content') }}</a
    >
    <!-- From 640 px the system's row runs across the top, Mac-style: the shop,
         what needs the worker's eye, Avisos and the clock with today's widgets. -->
    <ShellTopBar
      v-if="!phone"
      v-show="!keyboardCramps"
      :avisos="railPlaces.some((place) => place.key === 'avisos')"
      :ventas="ventasEnabled"
      :active="activeKey"
    />
    <div ref="shellRow" class="relative flex min-h-0 min-w-0 flex-1">
      <ShellRail
        v-if="!phone"
        :modules="railPlaces"
        :hidden="shellLayout.hidden"
        :unavailable="unavailableModules"
        :active="litKey"
        @palette="openPalette('all')"
        @assistant="askMuelle"
      />
      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <!-- One compact row on phone. It slides away while the worker scrolls
           down and comes back on the first scroll up; drill-down records
           (deal, inbox thread) bring their own identity row instead, and pages
           with `meta.ownPhoneHeader` (the Agenda's calendar app bar) their own.
           While a bar tap opens a place, the bar names that place. -->
        <!-- The phone's top bar is the shared AppBar. Drill-down records (a
           Cobranza or Compras record, Producto, Equipo's vacation sheet) take
           a back arrow to their list, from meta.listParent. -->
        <AppBar
          v-if="
            phone && !drillDown && (barPending || !route.meta.ownPhoneHeader)
          "
          data-testid="shell-header"
          :back="backTo"
          :title="barTitle"
          :stack="!backTo"
          :bell-active="activeKey === 'avisos'"
          class="transition-[margin] duration-200 ease-out motion-reduce:transition-none"
          :style="headerHidden ? { marginTop: `-${HEADER_HEIGHT}px` } : null"
        >
          <template #title>
            <!-- Ventas pages may teleport their own header (breadcrumbs + actions)
               here; while none arrives the route's title stands in for it.
               pl-3 lines its first crumb up with the title (16px at 412, measured). -->
            <div
              v-if="activeKey === 'ventas'"
              id="app-header"
              class="min-w-0 flex-1 pl-3 [&:not(:has(*))]:hidden"
            />
            <h1
              data-testid="shell-title"
              class="title-face min-w-0 flex-1 self-center font-semibold leading-tight [#app-header:has(*)+&]:hidden"
              :class="
                backTo
                  ? 'truncate pl-1 pr-2 text-xl'
                  : 'line-clamp-2 break-words px-3 text-3xl max-[359px]:text-2xl'
              "
            >
              {{ barTitle }}
            </h1>
          </template>
          <!-- The top bar names the place and holds the bell. Global search,
             scan, the camera, the assistant and the page's create action sit
             in the command bar above the bottom nav, where the thumb is; a
             record with its own bottom bar has no command bar, so its search
             comes back up here. -->
          <template #actions>
            <!-- A docked list search's own menu (ui/SearchPanel #trailing). -->
            <div
              id="shell-header-actions"
              class="flex items-center empty:hidden"
            />
            <button
              v-if="route.meta.ownBottomBar"
              type="button"
              class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
              :aria-label="__('Search')"
              :title="searchHint"
              :aria-keyshortcuts="searchKeys"
              data-testid="shell-search-top"
              @click="openPalette('all')"
            >
              <span class="lucide-search size-6" aria-hidden="true" />
            </button>
            <LiveSign />
          </template>
        </AppBar>
        <ExpandTransition>
          <div
            v-if="noSignal"
            role="status"
            class="shrink-0 bg-surface-amber-1 px-4 py-2 text-sm text-ink-amber-8"
          >
            {{
              __(
                'Offline — you see what was last loaded; your changes stay as a draft.',
              )
            }}
          </div>
        </ExpandTransition>
        <OutboxStrip v-if="phone" />
        <RecibidoStrip v-if="sharedHere && shellBoot" />
        <!-- Mi cuenta's one notice, from the plan summary in the boot: an invoice
           past due or a suspension within days. Not on Mi cuenta itself, nor
           the trial's on Hoy, whose trial card says it. -->
        <ExpandTransition>
          <div
            v-if="cuentaNotice"
            role="status"
            class="flex shrink-0 items-center gap-2 bg-surface-amber-1 pl-4 pr-1 text-sm text-ink-amber-8"
            data-testid="shell-cuenta-aviso"
          >
            <span
              class="lucide-triangle-alert size-4 flex-none"
              aria-hidden="true"
            />
            <RouterLink
              :to="cuentaNotice.to"
              class="flex min-h-11 min-w-0 flex-1 items-center py-1.5 font-medium"
            >
              <span class="min-w-0"
                >{{ cuentaNotice.text }}
                <span class="whitespace-nowrap underline">{{
                  cuentaNotice.cta
                }}</span></span
              >
            </RouterLink>
            <button
              type="button"
              class="press flex size-11 flex-none items-center justify-center rounded-full active:bg-surface-amber-2"
              :aria-label="__('Hide until next time', null, 'Cuenta')"
              :title="__('Hide until next time', null, 'Cuenta')"
              @click="dismissNotice"
            >
              <span class="lucide-x size-4" aria-hidden="true" />
            </button>
          </div>
        </ExpandTransition>
        <div
          v-if="shellLoading && !shellBoot"
          v-show="!appShown"
          role="status"
          class="flex flex-1 items-center justify-center p-6 text-sm text-ink-gray-6"
        >
          {{ __('Opening Muelle…') }}
        </div>
        <!-- Every route but the recovery screen (which says it itself): the
           saved boot stays, so a Ventas or account page would otherwise open
           on calls that all fail. -->
        <SessionEnded
          v-else-if="sessionEnded && !route.meta.recovery"
          v-show="!appShown"
          class="min-h-0 flex-1 overflow-y-auto"
          :back="route.fullPath"
        />
        <RefusalPane
          v-else-if="blocked"
          v-show="!appShown"
          class="min-h-0 flex-1 overflow-y-auto"
          :module="activeKey"
          :label="blockedLabel"
          :state="blockedState"
          :reason="blocked.reason"
          :detail="blocked.detail"
          :asks-access="blockedAsksAccess"
          :retry="blocked.retry ? retryBlocked : null"
          :resolve="blocked.resolve"
          :landing="landing"
        />
        <main
          v-else
          v-show="!appShown"
          id="muelle-content"
          ref="contentPane"
          class="relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
          @scroll.capture.passive="onContentScroll"
        >
          <slot />
          <!-- A bar tap answers at once: the place's skeleton covers the page
             being left (kept as it was, in case the navigation is refused)
             until the new page is in (shellBarTap). -->
          <div
            v-if="barPending"
            class="absolute inset-0 z-40 space-y-2 overflow-hidden bg-surface-base px-4 pt-3"
            role="status"
            aria-busy="true"
            data-testid="shell-pending"
          >
            <span class="sr-only">{{ __('Loading...') }}</span>
            <div
              v-for="row in 7"
              :key="row"
              class="h-14 animate-pulse rounded-6 bg-surface-gray-2 motion-reduce:animate-none"
            />
          </div>
        </main>
        <!-- Apps opened from the rail (appStrip) take this place while one is
           on screen; the page above stays mounted, as the worker left it. -->
        <AppFrames v-if="!phone && openApps.length" v-show="appShown" />
        <!-- Phone command bar, the thumb's row: global search, ask Muelle, scan
           a code, scan a paper, and the page's one create action (ui/Fab teleports into
           #shell-primary-action while this bar is mounted, so it never floats
           over the last rows of a list). It hides with the nav (keyboard,
           drill-down panes, records with their own bottom bar) but stays
           mounted, so the teleport target never goes away under a page.
           It is one tonal block with the nav under it (the container role),
           with no rule above either. -->
        <!-- A list's search panel and its «Buscar … en todo Muelle» rise here,
           over the bar (ui/AppBar, ui/SearchPanel docked). -->
        <div
          v-if="phone"
          v-show="commandBarVisible"
          id="shell-page-panel"
          class="relative z-10"
        />
        <!-- The bar measures the room its docked action has (watchDockRoom):
             a word that does not fit docks as its icon instead of being cut. -->
        <div
          v-if="phone"
          v-show="commandBarVisible"
          ref="commandBar"
          class="relative z-10 flex shrink-0 items-center gap-1 bg-[var(--muelle-surface-container)] pb-0.5 pl-3 pr-2 pt-2"
          data-testid="shell-command-bar"
          :data-typing="barTyping ? '' : undefined"
          :data-searching="barExpanded ? '' : undefined"
          @focusin="barFocusIn"
          @focusout="barFocusOut"
        >
          <!-- One search per screen (Marco 2026-11-23): a list's own search
             docks here (#shell-page-tools) and narrows the list as it types,
             with «Buscar … en todo Muelle» over the bar; elsewhere the bar's
             search is the palette (⌘K «Buscar o ir a…»): find a record, go
             to a place or run an action. -->
          <div
            id="shell-page-tools"
            class="flex min-w-0 flex-1 items-center gap-1 empty:hidden"
          />
          <!-- A record's next step docked with its word (ui/Fab dock="extended")
             takes the room: the search keeps only its icon. -->
          <button
            v-if="!pageToolsDocked"
            type="button"
            class="press flex h-12 items-center gap-2 rounded-full bg-[var(--muelle-surface-container-highest)] text-left text-[0.9375rem] text-[var(--muelle-on-surface-variant)]"
            :class="
              primaryDockExtended
                ? 'w-12 flex-none justify-center'
                : 'min-w-0 flex-1 pl-4 pr-[18px]'
            "
            :aria-label="__('Search or go to…')"
            :title="searchHint"
            :aria-keyshortcuts="searchKeys"
            data-testid="shell-search"
            @click="openPalette('all')"
          >
            <span class="lucide-search size-5 flex-none" aria-hidden="true" />
            <template v-if="!primaryDockExtended">
              <span class="min-w-0 truncate max-[359px]:hidden">{{
                __('Search or go to…')
              }}</span>
              <span class="min-w-0 truncate min-[360px]:hidden">{{
                __('Search')
              }}</span>
            </template>
          </button>
          <!-- «Pregúntale a Muelle» (E7) beside it, an icon, only once
             shell_api.status said yes. -->
          <button
            v-if="assistantOn"
            v-show="!barExpanded"
            type="button"
            :class="COMMAND_ICON"
            class="touch-none select-none"
            :aria-label="askLabel"
            :title="askLabel"
            data-testid="shell-assistant"
            @pointerdown.passive="warmAssistant"
            v-on="askHold"
          >
            <span class="lucide-sparkles size-6" aria-hidden="true" />
          </button>
          <!-- «Escanear»: the shell reads the code itself (scanDoor.js) and opens
             its product, or creates it; without Productos, Escáner's picker. -->
          <button
            v-if="scanInline && !backTo"
            v-show="!barExpanded"
            type="button"
            :class="COMMAND_ICON"
            :aria-label="__('Scan a code')"
            :title="__('Scan a code')"
            data-testid="shell-scan"
            @pointerenter="loadScanSheet"
            @focus="loadScanSheet"
            @click="openScan()"
          >
            <span class="lucide-scan-barcode size-6" aria-hidden="true" />
          </button>
          <a
            v-else-if="scanHref && !backTo"
            v-show="!barExpanded"
            :href="scanHref"
            :class="COMMAND_ICON"
            :aria-label="__('Scan a code')"
            :title="__('Scan a code')"
            data-testid="shell-scan"
          >
            <span class="lucide-scan-barcode size-6" aria-hidden="true" />
          </a>
          <!-- «Escanear documento» (Shell D7): the camera reads a paper into the
             books capture engine; the sheet is a lazy chunk (cameraDoor.js).
             Under 360px the door is in Más and the palette. -->
          <!-- With a list's search docked the paper camera gives the pill its
             room; it stays in Más and the palette. -->
          <button
            v-if="!backTo && shellBoot && !pageToolsDocked"
            type="button"
            :class="[COMMAND_ICON, 'max-[359px]:hidden']"
            :aria-label="__('Scan document')"
            :title="__('Scan document')"
            data-testid="shell-camera"
            @pointerenter="loadCameraSheet"
            @focus="loadCameraSheet"
            @click="openCamera()"
          >
            <span class="lucide-camera size-6" aria-hidden="true" />
          </button>
          <div
            v-show="!barExpanded"
            id="shell-primary-action"
            class="flex flex-none empty:hidden"
          />
        </div>
        <!-- A customer's WhatsApp call rings here, whatever page is open. -->
        <CallCard v-if="shellBoot?.whatsapp_calls" :phone="phone" />
        <ShellBottomNav
          v-if="phone && navVisible"
          :slots="barSlots"
          :modules="shellModules"
          :active="activeKey"
          @more="moreOpen = true"
        />
      </div>
      <!-- «Pregúntale a Muelle» (SHELL-S2): a sheet on phone, a docked panel
         beside the page on a desktop where `#muelle-content` keeps 760 px, or
         a right-edge side sheet with no scrim when the page would be narrower.
         Staff only; it loads when a door first opens it (assistantDoor.js). -->
      <AssistantSheet
        v-if="shellBoot && assistantWanted"
        :can-dock="assistantCanDock"
      />
      <VoiceNoteBar v-if="voice.state" />
      <CameraSheet v-if="camera.wanted" />
      <ScanSheet v-if="scan.wanted" />
      <MuelleHelpSheet v-if="helpSheet.wanted" />
      <OutboxDialog v-if="outboxSheet.wanted" />
      <MoreSheet
        v-if="moreOpen"
        v-model="moreOpen"
        :modules="shellModules"
        :boot="shellBoot"
      />
      <CommandPalette
        v-if="paletteOpen"
        v-model="paletteOpen"
        v-model:mode="paletteMode"
        :focus-key="paletteFocus"
        :text="paletteText"
      />
      <ShortcutSheet v-if="shortcutSheet.open" />
      <LayoutSheet v-if="layoutSheet" :mode="layoutSheet.mode" />
      <SectionsSheet v-if="sectionsSheet" :options="sectionsSheet" />
    </div>
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isMobile } from '@/composables/breakpoint'
import { scrollWithin } from '@/utils/scrollWithin'
import {
  keyboardCramps,
  keyboardOpen,
  watchKeyboard,
} from '@/composables/keyboard'
import { mobileView } from '@/composables/mobileView'
import {
  firstModuleRoute,
  layoutSheet,
  loadShell,
  moduleKeyFor,
  navSlots,
  sectionsSheet,
  shellBoot,
  shellError,
  shellLayout,
  shellLoading,
  shellModules,
  unavailableModules,
} from '@/composables/muelleShell'
import {
  openShortcutSheet,
  searchEntryHint,
  shellAssistant,
  shellCreate,
  shortcutSheet,
  useShellKeyboard,
} from '@/composables/shellKeyboard'
import { useDialogKeys } from '@/composables/dialogKeys'
import { useLetterHints } from '@/composables/letterHints'
import { usePresence } from '@/composables/presence'
import {
  canDockAssistant,
  scanPickHref,
  siblingHref,
  toggleRail,
  useRailCountsPoll,
} from '@/composables/shellRail'
import { loadCapabilities } from '@/utils/crmCapabilities'
import { createTargetFor } from '@/utils/shellCreate'
import { applyShellAppearance } from '@/utils/shellAppearance'
import { moduleRefusal } from '@/utils/shellRoutes'
import { sessionEnded } from '@/utils/sessionGuard'
import { shellTitle } from '@/utils/shellTitle'
import {
  assistantOn,
  assistantWanted,
  loadAssistant,
  bootAssistantStatus,
  loadAssistantStatus,
  loadVoiceNoteBar,
  warmAssistant,
  warmAssistantFiles,
} from '@/components/assistant/assistantDoor'
import { askLabel, askMuelleButton } from '@/components/assistant/askMuelle'
import { voice } from '@/components/assistant/voiceNote'
import { moduleEnabled, moduleMeta } from '@/vendor/muelle-shell/contracts'
import { warmListsAfterFirstRoute } from '@/utils/listWarmup'
import {
  afterFirstRoute,
  warmAfterFirstRoute,
  warmBarChunks,
} from '@/utils/prefetch'
import { afterWholeDictionary } from '@/utils/translationsReady'
import { noteVisit } from '@/utils/visited'
import {
  camera,
  loadCameraSheet,
  openCamera,
} from '@/components/captura/cameraDoor'
import { loadScanSheet, openScan, scan } from '@/components/escaneo/scanDoor'
import { helpSheet, loadHelpSheet } from './helpDoor'
import { loadOutboxSheet, outboxSheet } from '@/composables/outbox'
import {
  primaryDock,
  primaryDockExtended,
  watchDockRoom,
} from '@/components/ui/primaryDock'
import {
  pageToolsDocked,
  searchDock,
  searchDockActive,
} from '@/components/ui/toolDock'
import { paletteRequest } from '@/composables/paletteDoor'
import { pageTitle } from '@/composables/pageTitle'
import { barPending } from '@/composables/shellBarTap'
import AppBar from '@/components/ui/AppBar.vue'
import ExpandTransition from '@/components/ui/ExpandTransition.vue'
import { currentApp, openApps, showShell } from '@/composables/appStrip'
import AppFrames from './AppFrames.vue'
import ShellRail from './ShellRail.vue'
import ShellBottomNav from './ShellBottomNav.vue'
import OutboxStrip from './OutboxStrip.vue'
import SessionEnded from './SessionEnded.vue'
import LiveSign from './LiveSign.vue'
import ShellTopBar from './ShellTopBar.vue'
import { noSignal, withSignal } from '@/utils/signal'
import { dismissNotice, shellNotice } from './cuentaDoor'

// The shell's sheets are not in the dictionary's first part: on a cold load
// each one opens once the whole set is in (utils/translationsReady.js).
// Pressed with no signal, it opens when the signal returns (utils/signal.js).
const lazySheet = (load) =>
  defineAsyncComponent(afterWholeDictionary(withSignal(load)))
const MoreSheet = lazySheet(() => import('./MoreSheet.vue'))
const loadPalette = () => import('./CommandPalette.vue')
const CommandPalette = lazySheet(loadPalette)
const ShortcutSheet = lazySheet(() => import('./ShortcutSheet.vue'))
const LayoutSheet = lazySheet(() => import('./LayoutSheet.vue'))
const SectionsSheet = lazySheet(() => import('./SectionsSheet.vue'))
const OutboxDialog = lazySheet(loadOutboxSheet)
const RecibidoStrip = lazySheet(
  () => import('@/components/recibido/RecibidoStrip.vue'),
)
const AssistantSheet = lazySheet(
  () => import('@/components/assistant/AssistantSheet.vue'),
)
const VoiceNoteBar = defineAsyncComponent(withSignal(loadVoiceNoteBar))
const CameraSheet = lazySheet(loadCameraSheet)
// A refused module's pane, with every module's words: loaded only when one is.
const RefusalPane = lazySheet(() => import('./RefusalPane.vue'))
const ScanSheet = lazySheet(loadScanSheet)
const CallCard = lazySheet(() => import('@/components/Telephony/CallCard.vue'))
const MuelleHelpSheet = lazySheet(loadHelpSheet)

const route = useRoute(),
  router = useRouter()
const phone = isMobile
// 48 px, as the docked create action beside them; the kit's state layer
// (.press) is their hover and press on the bar's tone.
const COMMAND_ICON =
  'press flex size-12 flex-none items-center justify-center rounded-full text-[var(--muelle-on-surface-variant)]'
// ui/Fab docks into the command bar while the phone shell shows one.
watch(phone, (value) => (primaryDock.value = Boolean(value)), {
  immediate: true,
})
onBeforeUnmount(() => (primaryDock.value = false))
const shellRow = ref(null)
const contentPane = ref(null)
const assistantCanDock = ref(true)
let stopContentSize = null
watch(
  contentPane,
  (el) => {
    stopContentSize?.()
    stopContentSize = null
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = (entries) => {
      const width =
        entries?.[0]?.contentRect?.width ??
        el.getBoundingClientRect?.().width ??
        el.clientWidth ??
        0
      if (!width) return
      const docked = Boolean(
        shellRow.value?.querySelector('[data-assistant-docked]'),
      )
      assistantCanDock.value = canDockAssistant({
        contentWidth: width,
        docked,
      })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    stopContentSize = () => observer.disconnect()
  },
  { flush: 'post' },
)
onBeforeUnmount(() => stopContentSize?.())
const commandBar = ref(null)
let stopDockRoom = null
watch(
  commandBar,
  (bar) => {
    stopDockRoom?.()
    stopDockRoom = bar ? watchDockRoom(bar) : null
  },
  { flush: 'post' },
)
onBeforeUnmount(() => stopDockRoom?.())
const paletteOpen = ref(false),
  paletteMode = ref('all'),
  paletteText = ref(''),
  paletteFocus = ref(0),
  moreOpen = ref(false)
const activeKey = computed(() => moduleKeyFor(route))
// «Al día» belongs to Pendientes and has a place of its own on the rail.
const litKey = computed(() =>
  railPlaces.value.some((place) => place.key === route.meta.place)
    ? route.meta.place
    : activeKey.value,
)
// One fact in one place: Mi cuenta says it itself, and on Hoy the trial card
// already asks for «Activar».
const cuentaNotice = computed(() => {
  const notice = shellNotice.value
  if (!notice || activeKey.value === 'cuenta') return null
  return activeKey.value === 'hoy' && notice.kind === 'trial' ? null : notice
})
// An app from the rail is on screen (desktop only). Going to another page
// comes back to the shell; a hidden page that only rewrites its query (a
// filter, a refresh) leaves the app on screen.
const appShown = computed(() => !phone.value && !!currentApp.value)
watch(() => route.path, showShell)
// A record page opened here is one of the palette's Recientes (utils/visited).
watch(() => route.path, noteVisit, { immediate: true })
const activeModule = computed(() =>
  shellModules.value.find((module) => module.key === activeKey.value),
)
// The bar's apps leave with the way back to this page.
const barSlots = computed(() =>
  navSlots.value.map((place) =>
    place.app
      ? {
          ...place,
          href: siblingHref(place, route.fullPath, activeModule.value?.label),
        }
      : place,
  ),
)
// The rail in the worker's order: the bar's places, then Más; Avisos stays
// the bell at its foot and the hidden ones wait behind its «Más» menu.
const railPlaces = computed(() => [
  ...shellLayout.value.bar,
  ...shellLayout.value.more,
  ...shellModules.value.filter((module) => module.key === 'avisos'),
])
const ventasEnabled = computed(() => moduleEnabled(shellBoot.value, 'ventas'))
// The refusal answers for the module the route belongs to, never another one.
const blocked = computed(() =>
  moduleRefusal(route, activeKey.value, {
    boot: shellBoot.value,
    error: shellError.value,
  }),
)
// A drill-down record names its list in meta.listParent; its back arrow goes to
// the module's list page (the route the bottom bar or «Más» opens).
// A record opened from a filtered list carries it in `list` (Compras, Gastos,
// Documentos): the arrow goes back to that list with its filters.
const backTo = computed(() => {
  if (barPending.value || !route.meta.listParent) return false
  const list = route.query.list
  if (typeof list === 'string' && /^\/[a-z]/.test(list) && !list.includes('//'))
    return list
  return activeModule.value?.to || true
})
// A module that failed to load is not a permission matter, unless the server
// says it was: then asking for access still applies.
const blockedAsksAccess = computed(
  () => !blocked.value?.code || blocked.value.code === 'permission',
)
// The boot closes the module to this worker: a denial. A boot that could not
// load (or a module that failed on the server) is a failure to open it.
const blockedState = computed(() =>
  blockedAsksAccess.value && !shellError.value ? 'denied' : 'error',
)
// The account pages are no module: they answer with their own title.
const blockedLabel = computed(
  () => moduleMeta(activeKey.value)?.label || headerTitle.value || '',
)
// Meanwhile the worker keeps working in the first module they do have.
const landing = computed(() =>
  firstModuleRoute(shellBoot.value, activeKey.value),
)

// Drill-down panes (inbox thread, deal 360) own the phone screen; the
// on-screen keyboard also hides the bar.
const drillDown = computed(
  () =>
    /^\/(inbox|(ventas\/)?deal\/)/.test(route.path) &&
    mobileView.value !== 'list',
)
// A record with its own bottom action bar (route meta.ownBottomBar, e.g. a
// Cobranza customer's Caja · Pago · Promesa · Llamada) takes the nav's place:
// one bottom bar, and the AppBar's back arrow leads out.
const navVisible = computed(
  () => !keyboardOpen.value && !drillDown.value && !route.meta.ownBottomBar,
)
// The command bar holds the list's own search (ui/AppBar, ui/SearchPanel
// dock there, toolDock searchDock): one search per screen, at the thumb.
// While its field has the focus the bar stays over the keyboard, the field
// takes the whole row, and the nav under it steps aside as for any field.
const barRoom = computed(
  () => phone.value && !drillDown.value && !route.meta.ownBottomBar,
)
watch(barRoom, (value) => (searchDock.value = Boolean(value)), {
  immediate: true,
})
onBeforeUnmount(() => (searchDock.value = false))
const barTyping = ref(false)
// While a docked search is focused, open or holds a query, it takes the whole
// command bar so typed text stays readable even after the field blurs.
const barExpanded = computed(
  () => barTyping.value || searchDockActive.value > 0,
)
function barFocusIn(event) {
  barTyping.value = event.target?.matches?.('input, textarea') || false
}
function barFocusOut(event) {
  const bar = event.currentTarget
  if (!bar?.contains(event.relatedTarget)) barTyping.value = false
}
const commandBarVisible = computed(
  () => barRoom.value && (!keyboardOpen.value || barTyping.value),
)

// Phone header hides on scroll down and returns on scroll up. Only vertical
// scrolls of the page's own scrollers count (chip rows scroll sideways).
const HEADER_HEIGHT = 64
const headerHidden = ref(false)
const lastScroll = new WeakMap()
function onContentScroll(event) {
  const el = event.target
  if (!phone.value || !(el instanceof Element)) return
  const top = el.scrollTop
  const height = el.clientHeight
  const previous = lastScroll.get(el) ?? { top: 0, height }
  lastScroll.set(el, { top, height })
  if (top === previous.top) return
  // The header sliding resizes the list and the browser moves its scroll to
  // fit; that is not the worker scrolling. Reading it as a scroll up brought
  // the header back, which shrank the list again: the screen shook.
  if (height !== previous.height) return
  if (top <= HEADER_HEIGHT) headerHidden.value = false
  else if (top - previous.top > 6)
    headerHidden.value = headerHidden.value || keepsScrolling(el)
  else if (previous.top - top > 6) headerHidden.value = false
}
// A list only a little taller than the screen keeps its header: with the
// header gone it grows by the header's height and could no longer stay
// scrolled past it.
function keepsScrolling(el) {
  return el.scrollHeight - el.clientHeight > 2 * HEADER_HEIGHT
}
watch(
  () => route.path,
  () => (headerHidden.value = false),
)

// The blocked module's retry: true once a fresh boot opens it.
async function retryBlocked() {
  await loadShell({ refresh: true })
  return !blocked.value
}

// ⌘K / ⌘G open the palette in that mode; in an open palette they switch the
// mode (the text stays) and the same key again refocuses the input.
function openPalette(mode, text = '') {
  paletteMode.value = mode
  paletteText.value = text
  if (paletteOpen.value) paletteFocus.value += 1
  else paletteOpen.value = true
}
// A docked list search's «Buscar … en todo Muelle» (composables/paletteDoor).
watch(paletteRequest, (request) => {
  if (request) openPalette('all', request.text)
})
function openHelp() {
  paletteOpen.value = false
  openShortcutSheet()
}
const { label: searchHint, aria: searchKeys } = searchEntryHint()
const scanHref = computed(() =>
  scanPickHref(route.fullPath, activeModule.value?.label),
)
// A scan opens a product, so the shell reads codes itself wherever the worker
// has Productos; anyone else keeps Escáner's picker.
const scanInline = computed(() => moduleEnabled(shellBoot.value, 'productos'))
// `[` shows or hides the app names of the desktop rail (phone has no rail).
function toggleSidebar() {
  if (phone.value) return false
  toggleRail()
}
useShellKeyboard({
  openPalette,
  openHelp,
  modules: shellModules,
  router,
  toggleSidebar,
})
// What waits in each module: one read for the rail, the phone's bar and Más.
useRailCountsPoll()
// Every dialog and sheet: Enter and Ctrl+Enter press its filled button.
useDialogKeys()
// «Saltar con letras»: `f` tags everything that can be pressed (switch in Alt+H).
useLetterHints({ router })
// A mention reaches someone looking at Muelle on screen, not on their phone (doco entrega).
usePresence()
// «Pregúntale a Muelle» doors (E7): the boot asks shell_api.status once, so
// the rail item, the AppBar icon and ⌘J show or act only for a worker who has
// the assistant; nothing else of it loads until a door opens it. The last
// answer shows them at once and the check waits for the first screen. The key
// checks that answer before it closes any layer.
watch(
  shellBoot,
  (booted) => {
    if (!booted) return
    bootAssistantStatus(router)
    warmAssistantFiles(router)
  },
  { immediate: true },
)
// What another app shared («Recibido») and is still on this phone is offered
// again, and its clip goes on going up. Most devices never kept any.
const sharedHere = ref(false)
afterFirstRoute(
  router,
  async () => {
    const kept = await window.indexedDB?.databases?.().catch(() => [])
    sharedHere.value = Boolean(
      kept?.some(({ name }) => name === 'muelle-recibido'),
    )
  },
  { delay: 1500 },
)
// The worker's main lists are read once in idle time after the first route,
// so their first open this session paints at once (utils/listWarmup.js), and
// their pages' code is fetched then too, on a phone as well (utils/prefetch.js).
watch(
  shellBoot,
  (booted) => {
    if (!booted) return
    warmListsAfterFirstRoute(
      router,
      () => navSlots.value.map((slot) => slot.key),
      () => activeKey.value,
    )
    warmBarChunks(router, () => navSlots.value)
  },
  { immediate: true },
)
// ⌘K opens at once: the palette's module loads in idle time after the first
// route (a phone or a slow line loads it on the first open, utils/prefetch).
warmAfterFirstRoute(router, loadPalette)
function askMuelle() {
  loadAssistant().then((module) => module.openAssistant())
}
const askHold = askMuelleButton(askMuelle)
let assistantModule = null
const assistantKey = {
  get listed() {
    return assistantOn.value === true
  },
  ready: () => loadAssistantStatus().then((status) => Boolean(status?.enabled)),
  isOpen: () => Boolean(assistantModule?.assistant.open),
  toggle: () =>
    loadAssistant()
      .then((module) => {
        assistantModule = module
        return module.toggleAssistant()
      })
      .then(() => {
        const { assistant, assistantEnabled } = assistantModule
        if (
          assistant.status &&
          !assistantEnabled.value &&
          shellAssistant.value === assistantKey
        )
          shellAssistant.value = null
      }),
}
shellAssistant.value = assistantKey
onBeforeUnmount(() => {
  if (shellAssistant.value === assistantKey) shellAssistant.value = null
})
// Every route names itself through meta.title (English source, es-MX catalog).
const headerTitle = computed(() => shellTitle(route, activeModule.value))
// A bar tap names the place it opens before the place is in.
const pendingTitle = computed(
  () =>
    barPending.value &&
    shellTitle(router.resolve(barPending.value.to), barPending.value),
)
// The bar shows the page's own title when it set one (Hoy's greeting).
const barTitle = computed(
  () =>
    pendingTitle.value ||
    (!backTo.value && pageTitle.value) ||
    headerTitle.value,
)
// «c» creates in the module the worker is in: the palette's create action for
// it. A page with its own create (a dialog on the list) answers first.
watch(
  () => createTargetFor(shellBoot.value, activeKey.value),
  (target) => {
    shellCreate.value = target && {
      id: target.id,
      run: () => router.push(target.href),
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => (shellCreate.value = null))
watch(
  headerTitle,
  (title) => {
    document.title = [title, 'Muelle'].filter(Boolean).join(' · ')
  },
  { immediate: true },
)
watch(
  () => shellBoot.value?.palette,
  (palette) => applyShellAppearance(palette),
  { immediate: true },
)
// Ask for the boot during setup: from onMounted the routed page would already
// have mounted (children mount first), fired its requests, then unmounted for
// «Opening Muelle…» and mounted again. Not a forced refresh: the entry asks
// for the boot as it starts (main.js), and a boot that call already brought
// is this page load's; a saved copy from an earlier load still refreshes.
loadShell().catch(() => {})
// Doors that need another app (Contador) read it on every page, not only Ventas'.
loadCapabilities()
onMounted(watchKeyboard)
// With so little room left, the field goes to the top of what it scrolls in:
// what it finds shows right under it.
watch(keyboardCramps, async (cramped) => {
  if (!cramped) return
  await nextTick()
  const field = document.activeElement
  if (field?.matches('input, textarea'))
    scrollWithin(field, { block: 'start', behavior: 'instant' })
})
</script>
<style>
/* Pages lay out on their own width (e.g. Hoy's two columns) rather than the
   viewport's, so the rail or a docked assistant never crushes them. */
#muelle-content {
  container-type: inline-size;
  container-name: page;
}
/* doco injects a floating «Ayuda» launcher (support_workflow.js). The shell
   has its own doors: the bug at the foot of the desktop rail and «Ayuda» in
   the phone's Más sheet, so the pill never floats over a page. */
#muelle-support-workflow {
  display: none !important;
}
</style>
