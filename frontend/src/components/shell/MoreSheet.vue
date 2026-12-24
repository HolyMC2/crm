<template>
  <BottomSheet
    :open="modelValue"
    layer="more"
    :aria-label="__('More')"
    @update:open="(open) => !open && close()"
  >
    <!-- Who is signed in and, at its end, the door that arranges the places. -->
    <template #header>
      <div class="flex items-center gap-3 pb-2">
        <PersonAvatar
          :name="user.full_name || user.name || ''"
          :image="user.image || ''"
        />
        <div class="min-w-0 flex-1">
          <div class="truncate font-semibold">
            {{ user.full_name || user.name }}
          </div>
          <div
            v-if="user.puesto || planLine"
            class="flex flex-wrap gap-x-3 text-sm leading-tight text-ink-gray-6"
          >
            <span v-if="user.puesto">{{ user.puesto }}</span>
            <span v-if="planLine" data-testid="more-cuenta-line">{{
              planLine
            }}</span>
          </div>
        </div>
        <button
          type="button"
          class="press -mr-2 flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Customize')"
          :title="__('Customize')"
          data-testid="more-customize"
          @click="customize('mine')"
        >
          <span class="lucide-layout-list size-5" aria-hidden="true" />
        </button>
      </div>
    </template>

    <!-- Every link to a place here answers as the bar's tabs do. -->
    <div
      class="space-y-4 pb-2"
      @click.capture="(event) => openLinkPlace(event, router)"
    >
      <!-- What the person reaches for on any day: their two pages, the
           assistant and the camera, which takes the whole row when it is odd. -->
      <div
        class="grid grid-cols-2 gap-2 large-text:grid-cols-[repeat(auto-fit,minmax(7rem,1fr))]"
      >
        <RouterLink
          to="/perfil"
          :class="PILL"
          data-testid="more-perfil"
          @click="close"
        >
          <span class="lucide-user-round size-5 flex-none" aria-hidden="true" />
          {{ __('My profile') }}
        </RouterLink>
        <RouterLink
          v-if="cuentaOpen"
          to="/cuenta"
          :class="PILL"
          data-testid="more-cuenta"
          @click="close"
        >
          <span
            class="lucide-credit-card size-5 flex-none"
            aria-hidden="true"
          />
          {{ __('My account') }}
        </RouterLink>
        <!-- Door 2 of «Pregúntale a Muelle» (SHELL-S2, design/ASSISTANT.md),
             only when the assistant is on. -->
        <button
          v-if="assistantEnabled"
          type="button"
          :class="PILL"
          data-testid="more-assistant"
          @click="askMuelle"
        >
          <span class="lucide-sparkles size-5 flex-none" aria-hidden="true" />
          {{ __('Ask Muelle') }}
        </button>
        <!-- «Escanear documento» (Shell D7): the camera into the capture engine. -->
        <button
          type="button"
          :class="[PILL, !cuentaOpen === !assistantEnabled ? '' : 'col-span-2']"
          data-testid="more-camera"
          @pointerenter="loadCameraSheet"
          @click="scanDocument"
        >
          <span class="lucide-camera size-5 flex-none" aria-hidden="true" />
          {{ __('Scan document') }}
        </button>
      </div>

      <!-- The places, then the other apps, in one grid. The bar's modules are
           not repeated here: only what the bar leaves out. Correo (Shell D12)
           and Tableros are for everyone: Frappe shows each worker only the
           mail and the numbers they may read. -->
      <section :aria-label="__('Modules')">
        <div
          class="grid grid-cols-3 gap-2 large-text:grid-cols-[repeat(auto-fit,minmax(4.5rem,1fr))]"
        >
          <RouterLink
            v-for="module in extraModules"
            :key="module.key"
            :to="module.to"
            :class="[TILE, 'relative']"
            @click="close"
          >
            <span :class="[module.icon, 'size-5']" aria-hidden="true" />
            {{ module.label }}
            <!-- What waits there, as on the desktop rail («Más» adds these up). -->
            <span
              v-if="tileCount(module)"
              :class="[countBadge(tileCount(module)), TILE_COUNT]"
              data-more-count
              ><span class="sr-only">· </span>{{ tileCount(module).text }}</span
            >
          </RouterLink>
          <RouterLink
            to="/correo"
            :class="TILE"
            data-testid="more-correo"
            @click="close"
          >
            <span class="lucide-mail size-5" aria-hidden="true" />
            {{ __('Mail') }}
          </RouterLink>
          <!-- Salas (crm.salas): the rooms on records, where the shop turned them on. -->
          <RouterLink
            v-if="salasOn()"
            to="/salas"
            :class="[TILE, 'relative']"
            data-testid="more-salas"
            @click="close"
          >
            <span class="lucide-messages-square size-5" aria-hidden="true" />
            {{ __('Rooms') }}
            <span
              v-if="salas.rooms"
              :class="[countBadge(), TILE_COUNT]"
              data-more-count
              ><span class="sr-only">· </span
              >{{ countLabel(salas.rooms) }}</span
            >
          </RouterLink>
          <!-- Tableros (doco docs/TABLEROS.md): every desk user's own boards. -->
          <RouterLink
            to="/tableros"
            :class="TILE"
            data-testid="more-tableros"
            @click="close"
          >
            <span class="lucide-layout-dashboard size-5" aria-hidden="true" />
            {{ __('Dashboards') }}
          </RouterLink>
          <!-- Hojas (doco docs/HOJAS.md): every desk user's live spreadsheets. -->
          <RouterLink
            to="/hojas"
            :class="TILE"
            data-testid="more-hojas"
            @click="close"
          >
            <span class="lucide-sheet size-5" aria-hidden="true" />
            {{ __('Sheets') }}
          </RouterLink>
          <!-- What other apps offer outside this SPA (boot.places), e.g.
               doco's Asistencia on the Desk: a link with the way back. -->
          <a
            v-for="place in places"
            :key="place.key"
            :href="place.href"
            :data-place="place.key"
            :class="TILE"
          >
            <span :class="[place.icon, 'size-5']" aria-hidden="true" />
            {{ place.label }}
          </a>
          <!-- Escáner and the other apps, which leave with the way back. -->
          <a
            v-for="app in siblings"
            :key="app.key"
            :href="app.href"
            :data-sibling="app.key"
            :class="TILE"
          >
            <span :class="[app.icon, 'size-5']" aria-hidden="true" />
            {{ app.label }}
          </a>
        </div>
      </section>

      <!-- Accountant Lens / Modo Contador power tools (on any tier). -->
      <section
        v-if="accountantTools.length"
        aria-labelledby="more-accountant-tools"
        data-testid="more-accountant-tools"
      >
        <h2
          id="more-accountant-tools"
          class="pb-2 text-sm font-semibold text-ink-gray-7"
        >
          {{ __('Accounting') }}
        </h2>
        <div
          class="grid grid-cols-3 gap-2 large-text:grid-cols-[repeat(auto-fit,minmax(4.5rem,1fr))]"
        >
          <RouterLink
            v-for="tool in accountantTools"
            :key="tool.key"
            :to="tool.to"
            :data-accountant-tool="tool.key"
            :class="TILE"
            @click="close"
          >
            <span :class="[tool.icon, 'size-5']" aria-hidden="true" />
            {{ tool.label }}
          </RouterLink>
        </div>
      </section>

      <!-- What the worker hid (Personalizar) stays one tap away here. -->
      <section v-if="hiddenPlaces.length">
        <button
          type="button"
          :class="ROW"
          :aria-expanded="showHidden"
          aria-controls="more-hidden"
          data-testid="more-hidden"
          @click="showHidden = !showHidden"
        >
          <span
            class="lucide-eye-off size-4 text-ink-gray-6"
            aria-hidden="true"
          />
          <span class="flex-1">{{ __('Hidden places') }}</span>
          <span class="num text-ink-gray-6">{{ hiddenPlaces.length }}</span>
          <span
            class="lucide-chevron-down size-4 text-ink-gray-6 transition-transform motion-reduce:transition-none"
            :class="showHidden ? 'rotate-180' : ''"
            aria-hidden="true"
          />
        </button>
        <ExpandTransition>
          <div
            v-if="showHidden"
            id="more-hidden"
            class="grid grid-cols-3 gap-2 large-text:grid-cols-[repeat(auto-fit,minmax(4.5rem,1fr))] pt-2"
          >
            <component
              :is="place.app ? 'a' : RouterLink"
              v-for="place in hiddenPlaces"
              :key="place.key"
              v-bind="place.app ? { href: place.href } : { to: place.to }"
              :data-sibling="place.app ? place.key : undefined"
              :class="TILE"
              @click="close"
            >
              <span :class="[place.icon, 'size-5']" aria-hidden="true" />
              {{ place.label }}
            </component>
          </div>
        </ExpandTransition>
      </section>

      <!-- Ventas on a phone: the daily lists. The rest sits under Configuración. -->
      <VentasSections v-if="ventas" part="daily" @navigate="close" />

      <!-- The rarely used block folds, so Más opens on the places; it
           remembers being open. «Salir» stays outside the fold. -->
      <section class="space-y-1">
        <button
          type="button"
          :class="[ROW, 'font-semibold text-ink-gray-7']"
          :aria-expanded="showSettings"
          aria-controls="more-settings"
          data-testid="more-settings"
          @click="toggleSettings"
        >
          <span
            class="lucide-settings size-4 text-ink-gray-6"
            aria-hidden="true"
          />
          <span class="flex-1">{{ __('Settings') }}</span>
          <span
            class="lucide-chevron-down size-4 text-ink-gray-6 transition-transform motion-reduce:transition-none"
            :class="showSettings ? 'rotate-180' : ''"
            aria-hidden="true"
          />
        </button>
        <ExpandTransition>
          <div v-if="showSettings" id="more-settings" class="space-y-3 pb-1">
            <!-- The same pages as the account menu on a computer
                 (settingsDoors.js), then what the sheet opens itself. -->
            <div class="grid grid-cols-2 gap-1">
              <SettingsDoors
                :doors="doors"
                :item-class="DOOR"
                prefix="more"
                @done="close"
              />
              <!-- The owner sets how each puesto's bar and Más start. -->
              <button
                v-if="user.arranges_team"
                type="button"
                :class="DOOR"
                data-testid="more-team-layout"
                @click="customize('team')"
              >
                <span
                  class="lucide-users size-4 flex-none text-ink-gray-6"
                  aria-hidden="true"
                />
                {{ __('Bar by puesto') }}
              </button>
              <button
                type="button"
                :class="DOOR"
                data-testid="more-help"
                @pointerenter="loadHelpSheet"
                @click="openHelp"
              >
                <span
                  class="lucide-circle-help size-4 flex-none text-ink-gray-6"
                  aria-hidden="true"
                />
                {{ __('Help') }}
              </button>
              <button
                v-if="installAvailable"
                type="button"
                :class="DOOR"
                @click="installApp"
              >
                <span
                  class="lucide-download size-4 flex-none text-ink-gray-6"
                  aria-hidden="true"
                />
                {{ __('Install app') }}
              </button>
            </div>

            <Segmented
              :model-value="theme"
              :options="themes"
              :label="__('Theme')"
              @update:model-value="setTheme"
            />

            <!-- Where Muelle opens (was Hoy's footer): a setting, so it lives here. -->
            <Field
              type="select"
              :label="__('Open Muelle on')"
              :model-value="landing"
              :options="landingChoices"
              data-testid="more-landing"
              @update:model-value="chooseLanding"
            />

            <VentasSections v-if="ventas" part="rest" @navigate="close" />
          </div>
        </ExpandTransition>
        <button type="button" :class="[ROW, 'text-ink-red-8']" @click="leave">
          <span class="lucide-log-out size-4" aria-hidden="true" />
          {{ __('Sign out') }}
        </button>
      </section>
    </div>
  </BottomSheet>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  ref,
  resolveComponent,
} from 'vue'
import { useShellLayer } from '@/composables/shellKeyboard'
import { toast } from 'frappe-ui'
import { landingOptions, saveLanding } from '@/composables/useHoy'
import {
  assistantEnabled,
  loadStatus,
  openAssistant,
} from '@/components/assistant/useAssistant'
import { useRoute, useRouter } from 'vue-router'
import { sessionStore } from '@/stores/session'
import { signOut } from '@/composables/outbox'
import {
  moduleKeyFor,
  openLayoutSheet,
  shellBoot,
  shellLayout,
} from '@/composables/muelleShell'
import {
  countBadge,
  moduleCount,
  placeHref,
  railCounts,
  scanPickHref,
  siblingHref,
} from '@/composables/shellRail'
import { openLinkPlace } from '@/composables/shellBarTap'
import { installApp, installAvailable } from '@/composables/shellInstall'
import { installLinkPrefetch } from '@/utils/speculate'
import { THEME_CHOICES, useShellTheme } from '@/composables/shellTheme'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'
import {
  BottomSheet,
  ExpandTransition,
  Field,
  Segmented,
} from '@/components/ui'
import { loadCameraSheet, openCamera } from '@/components/captura/cameraDoor'
import { cuentaLine, cuentaOpen } from './cuentaDoor'
import { loadHelpSheet, openHelpSheet } from './helpDoor'
import { settingsDoors } from './settingsDoors'
import PersonAvatar from './PersonAvatar.vue'
import SettingsDoors from './SettingsDoors.vue'
import { countLabel, salas, salasOn } from '@/salas/live'

// Pressing a sibling app (data-sibling) starts fetching its page.
installLinkPrefetch()

const props = defineProps({
  modelValue: Boolean,
  modules: { type: Array, default: () => [] },
  boot: Object,
})
const emit = defineEmits(['update:modelValue'])
const VentasSections = defineAsyncComponent(
  () => import('./VentasSections.vue'),
)
const session = sessionStore()
const { theme, setTheme } = useShellTheme()
const themes = THEME_CHOICES.map((choice) => ({
  value: choice.value,
  label: __(choice.label),
  icon: choice.icon,
}))
const showHidden = ref(false)
// «Configuración» folded or open, per browser.
const SETTINGS_OPEN = 'muelle.more.settings'
function readSettingsOpen() {
  try {
    return localStorage.getItem(SETTINGS_OPEN) === '1'
  } catch {
    return false
  }
}
const showSettings = ref(readSettingsOpen())
function toggleSettings() {
  showSettings.value = !showSettings.value
  try {
    localStorage.setItem(SETTINGS_OPEN, showSettings.value ? '1' : '0')
  } catch {
    // private mode: the choice lasts for this sheet
  }
}
const RouterLink = resolveComponent('RouterLink')
const user = computed(() => props.boot?.user || {})
const ventas = computed(() => moduleEnabled(props.boot, 'ventas'))
const planLine = computed(() =>
  cuentaOpen.value ? cuentaLine(props.boot?.account) : '',
)
// «Abrir Muelle en»: Automático, Hoy, or one of my modules. A saved module I
// no longer have reads as Automático (the server falls back the same way).
const landingChoices = computed(() => landingOptions(props.modules))
const savedLanding = ref(props.boot?.landing || '')
const landing = computed(() =>
  landingChoices.value.some((option) => option.value === savedLanding.value)
    ? savedLanding.value
    : '',
)
async function chooseLanding(value) {
  const previous = savedLanding.value
  savedLanding.value = value
  try {
    await saveLanding(value)
    if (shellBoot.value) shellBoot.value.landing = value
    toast.success(
      value
        ? __('Muelle will open on {0}.', [
            landingChoices.value.find((option) => option.value === value)
              ?.label || value,
          ])
        : __('Muelle will open where your puesto works.'),
    )
  } catch (error) {
    savedLanding.value = previous
    toast.error(
      error?.messages?.[0] || __('Could not save your choice. Retry.'),
    )
  }
}
const doors = computed(() => settingsDoors(props.boot))
// Más holds what the bar does not, in the worker's order (Personalizar).
const extraModules = computed(() =>
  shellLayout.value.more.filter((place) => !place.app),
)
const accountantTools = computed(() => shellLayout.value.accountantTools || [])
const tileCount = (module) => moduleCount(module, railCounts.value)
// Sibling SPAs open with the way back to the page the worker left.
const route = useRoute()
const router = useRouter()
const moduleLabel = computed(
  () =>
    props.modules.find((module) => module.key === moduleKeyFor(route))?.label,
)
// Escáner opens as the app (the warehouse's own screens) wherever the shell
// reads codes itself; without Productos it stays the bar's picker.
function withHref(app) {
  return {
    ...app,
    href:
      app.key === 'scan' && !moduleEnabled(props.boot, 'productos')
        ? scanPickHref(route.fullPath, moduleLabel.value)
        : siblingHref(app, route.fullPath, moduleLabel.value),
  }
}
const siblings = computed(() =>
  shellLayout.value.more.filter((place) => place.app).map(withHref),
)
const places = computed(() =>
  (props.boot?.places || []).map((place) => ({
    ...place,
    href: placeHref(place, route.fullPath, moduleLabel.value),
  })),
)
const hiddenPlaces = computed(() =>
  shellLayout.value.hidden.map((place) =>
    place.app ? withHref(place) : place,
  ),
)
function customize(mode) {
  close()
  openLayoutSheet(mode)
}
function close() {
  emit('update:modelValue', false)
}
function leave() {
  close()
  signOut(() => session.logout.submit())
}
// The shell's layer keys: Tab cycles inside the sheet and Esc answers from
// wherever the focus went (the sheet's element is the one with the layer name).
const dialog = ref(null)
useShellLayer(dialog, {
  onKeydown(event) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  },
})
onMounted(() =>
  nextTick(() => {
    dialog.value = document.querySelector('[data-shell-layer="more"]')
  }),
)
// The assistant's door shows once its status says it is on (cached call).
loadStatus()
function askMuelle() {
  close()
  openAssistant()
}
function scanDocument() {
  close()
  openCamera()
}
function openHelp() {
  close()
  openHelpSheet()
}

// One tile for modules and apps, one door for settings, one row for the folds.
const TILE =
  'flex min-h-18 flex-col items-center justify-center gap-1.5 rounded-7 bg-surface-gray-1 px-1 text-center text-sm leading-tight'
const TILE_COUNT = 'absolute right-1.5 top-1.5'
const DOOR =
  'press flex min-h-11 items-center gap-2.5 rounded-6 bg-surface-gray-1 px-2.5 py-1 text-left text-sm leading-tight'
const ROW =
  'flex min-h-11 w-full items-center gap-2.5 rounded-6 px-1 text-left text-sm'
const PILL =
  'press flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-full bg-surface-gray-2 px-3 text-left text-sm font-medium leading-tight text-ink-gray-8'
</script>
