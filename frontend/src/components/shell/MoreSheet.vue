<template>
  <BottomSheet
    :open="modelValue"
    layer="more"
    :aria-label="__('More')"
    @update:open="(open) => !open && close()"
  >
    <template #header>
      <!-- Who is signed in: the sheet's first line, not a button. -->
      <div class="flex items-center gap-3 pb-2">
        <span
          class="flex size-10 flex-none items-center justify-center overflow-hidden rounded-full bg-surface-gray-3 text-sm font-semibold"
        >
          <img
            v-if="user.image"
            :src="user.image"
            alt=""
            class="size-full object-cover"
          />
          <span v-else>{{ initials }}</span>
        </span>
        <div class="min-w-0 flex-1">
          <div class="truncate font-semibold">
            {{ user.full_name || user.name }}
          </div>
          <div v-if="user.puesto" class="truncate text-sm text-ink-gray-6">
            {{ user.puesto }}
          </div>
        </div>
      </div>
      <!-- The person's own pages, one tap from Más on every width: everyone's
           profile and, for the owner or a «Mi Plan» delegate, the account. -->
      <div class="flex gap-2 pb-2">
        <RouterLink
          to="/perfil"
          :class="PILL"
          data-testid="more-perfil"
          @click="close"
        >
          <span class="lucide-user-round size-5" aria-hidden="true" />
          {{ __('My profile') }}
        </RouterLink>
        <RouterLink
          v-if="cuentaOpen"
          to="/cuenta"
          :class="PILL"
          data-testid="more-cuenta"
          @click="close"
        >
          <span class="lucide-credit-card size-5" aria-hidden="true" />
          {{ __('My account') }}
        </RouterLink>
      </div>
      <p
        v-if="planLine"
        class="pb-2 text-sm text-ink-gray-6"
        data-testid="more-cuenta-line"
      >
        {{ planLine }}
      </p>
    </template>

    <div class="space-y-6 pb-2">
      <!-- Door 2 of «Pregúntale a Muelle» (SHELL-S2, design/ASSISTANT.md):
           one full-width tonal row at the top, only when the assistant is on. -->
      <button
        v-if="assistantEnabled"
        type="button"
        class="flex min-h-12 w-full items-center gap-3 rounded-7 bg-surface-gray-2 px-4 text-left text-base-medium"
        data-testid="more-assistant"
        @click="askMuelle"
      >
        <span class="lucide-sparkles size-5" aria-hidden="true" />
        {{ __('Ask Muelle') }}
      </button>
      <!-- «Escanear documento» (Shell D7): the camera into the capture engine. -->
      <button
        type="button"
        class="flex min-h-12 w-full items-center gap-3 rounded-7 bg-surface-gray-2 px-4 text-left text-base-medium"
        data-testid="more-camera"
        @pointerenter="loadCameraSheet"
        @click="scanDocument"
      >
        <span class="lucide-camera size-5" aria-hidden="true" />
        {{ __('Scan document') }}
      </button>

      <!-- The bar's modules are not repeated here: only what the bar leaves out.
           Correo (Shell D12) and Tableros are for everyone: Frappe shows each
           worker only the mail and the numbers they may read. -->
      <section aria-labelledby="more-modules">
        <!-- «Personalizar» sits with the places it arranges. -->
        <div class="flex items-center gap-2 pb-1">
          <h2
            id="more-modules"
            class="flex-1 text-sm font-semibold text-ink-gray-7"
          >
            {{ __('Modules') }}
          </h2>
          <button
            type="button"
            class="press -mr-1 flex min-h-11 items-center gap-1.5 rounded-6 px-2 text-sm text-ink-gray-7 hover:bg-surface-gray-2"
            data-testid="more-customize"
            @click="customize('mine')"
          >
            <span class="lucide-layout-list size-4" aria-hidden="true" />
            {{ __('Customize') }}
          </button>
        </div>
        <div class="grid grid-cols-3 gap-2">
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
              class="num absolute right-1.5 top-1.5 h-[18px] min-w-[18px] rounded-full px-1 text-center text-[11px] font-semibold leading-[18px]"
              :class="
                tileCount(module).urgent
                  ? 'bg-surface-red-7 text-white'
                  : 'bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
              "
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
            Correo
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
            Salas
            <span
              v-if="salas.rooms"
              class="num absolute right-1.5 top-1.5 h-[18px] min-w-[18px] rounded-full bg-[var(--muelle-accent)] px-1 text-center text-[11px] font-semibold leading-[18px] text-[var(--muelle-accent-ink)]"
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
            Tableros
          </RouterLink>
          <!-- Hojas (doco docs/HOJAS.md): every desk user's live spreadsheets. -->
          <RouterLink
            to="/hojas"
            :class="TILE"
            data-testid="more-hojas"
            @click="close"
          >
            <span class="lucide-sheet size-5" aria-hidden="true" />
            Hojas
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
          class="pb-2 text-base font-semibold text-ink-gray-7"
        >
          Contabilidad
        </h2>
        <div class="grid grid-cols-3 gap-2">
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

      <!-- Escáner and the other apps: the stock tools next to the modules. -->
      <section v-if="siblings.length" aria-labelledby="more-apps">
        <h2 id="more-apps" class="pb-2 text-sm font-semibold text-ink-gray-7">
          {{ __('Other apps') }}
        </h2>
        <div class="grid grid-cols-3 gap-2">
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
            class="grid grid-cols-3 gap-2 pt-2"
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
          <div v-if="showSettings" id="more-settings" class="space-y-1">
            <VentasSections v-if="ventas" part="rest" @navigate="close" />

            <!-- The owner sets how each puesto's bar and Más start. -->
            <button
              v-if="user.arranges_team"
              type="button"
              :class="ROW"
              data-testid="more-team-layout"
              @click="customize('team')"
            >
              <span
                class="lucide-users size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              {{ __('Bar by puesto') }}
            </button>

            <div class="flex min-h-11 items-center gap-2.5 px-1 py-1">
              <span
                class="lucide-palette size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              <span class="flex-1 text-sm">{{ __('Theme') }}</span>
              <div class="flex gap-1" role="group" :aria-label="__('Theme')">
                <button
                  v-for="choice in THEME_CHOICES"
                  :key="choice.value"
                  type="button"
                  class="flex size-11 items-center justify-center rounded-6"
                  :class="theme === choice.value ? 'bg-surface-gray-3' : ''"
                  :aria-label="__(choice.label)"
                  :aria-pressed="theme === choice.value"
                  @click="setTheme(choice.value)"
                >
                  <span :class="[choice.icon, 'size-4']" aria-hidden="true" />
                </button>
              </div>
            </div>

            <!-- Where Muelle opens (was Hoy's footer): a setting, so it lives here. -->
            <div
              class="flex min-h-11 flex-wrap items-center gap-x-2.5 gap-y-1 px-1 py-1"
            >
              <span
                class="lucide-door-open size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              <label for="more-landing" class="flex-1 text-sm">{{
                __('Open Muelle on')
              }}</label>
              <select
                id="more-landing"
                class="h-11 w-full basis-full rounded-6 border-0 bg-surface-gray-2 pl-3 pr-8 text-sm"
                :value="landing"
                data-testid="more-landing"
                @change="chooseLanding($event.target.value)"
              >
                <option
                  v-for="option in landingChoices"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select>
            </div>

            <button
              v-if="helpAvailable"
              type="button"
              :class="ROW"
              data-testid="more-help"
              @click="openHelp"
            >
              <span
                class="lucide-circle-help size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              {{ __('Help') }}
            </button>
            <button
              v-if="ventas"
              type="button"
              :class="ROW"
              @click="openSettings"
            >
              <span
                class="lucide-settings size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              {{ __('Ventas settings') }}
            </button>
            <!-- «Ajustes del negocio»: every switch the owner may change, in one place. -->
            <RouterLink
              v-if="user.is_admin || user.nav_role === 'dueno'"
              to="/negocio"
              :class="ROW"
              data-testid="more-negocio"
              @click="close"
            >
              <span
                class="lucide-sliders-horizontal size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              {{ __('Business settings') }}
            </RouterLink>
            <!-- Shell D12: the owner's print formats; scripts only at a desk. -->
            <RouterLink
              v-if="user.is_admin"
              to="/impresion"
              :class="ROW"
              data-testid="more-impresion"
              @click="close"
            >
              <span
                class="lucide-file-text size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              Formatos de impresión
            </RouterLink>
            <RouterLink
              v-if="user.is_admin && isWide"
              to="/scripts"
              :class="ROW"
              data-testid="more-scripts"
              @click="close"
            >
              <span
                class="lucide-code size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              Scripts
            </RouterLink>
            <!-- Shell Wave D (DD8): team recipes on business events, for managers. -->
            <RouterLink
              v-if="user.is_admin || user.nav_role === 'dueno'"
              to="/disparadores"
              :class="ROW"
              data-testid="more-disparadores"
              @click="close"
            >
              <span
                class="lucide-zap size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              Disparadores
            </RouterLink>
            <!-- S50: the business's stores, who runs each, the store switches. -->
            <RouterLink
              v-if="user.is_admin || user.nav_role === 'dueno'"
              to="/tiendas"
              :class="ROW"
              data-testid="more-tiendas"
              @click="close"
            >
              <span
                class="lucide-store size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              {{ __('Stores') }}
            </RouterLink>
            <!-- Shell Wave D (DD17): the assistant's tools, flags edited by the owner. -->
            <RouterLink
              v-if="user.is_admin || user.nav_role === 'dueno'"
              to="/asistente/herramientas"
              :class="ROW"
              data-testid="more-herramientas"
              @click="close"
            >
              <span
                class="lucide-sliders-horizontal size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              Herramientas del asistente
            </RouterLink>
            <!-- doco assistant/ronda: what Muelle tells each person first. -->
            <RouterLink
              v-if="assistantEnabled || user.is_admin"
              to="/asistente/avisos"
              :class="ROW"
              data-testid="more-avisos-asistente"
              @click="close"
            >
              <span
                class="lucide-bell-ring size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              {{ __('Assistant notices') }}
            </RouterLink>
            <!-- doco entrega: how each person of the team is reached. -->
            <RouterLink
              v-if="user.is_admin || user.nav_role === 'dueno'"
              to="/negocio/avisos"
              :class="ROW"
              data-testid="more-avisos-equipo"
              @click="close"
            >
              <span
                class="lucide-bell size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              {{ __('Team notices') }}
            </RouterLink>
            <!-- S46: the customer agent on the shop's channels. -->
            <RouterLink
              v-if="user.is_admin || user.nav_role === 'dueno'"
              to="/asistente/clientes"
              :class="ROW"
              data-testid="more-asistente-clientes"
              @click="close"
            >
              <span
                class="lucide-messages-square size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              Asistente para clientes
            </RouterLink>
            <button
              v-if="installAvailable"
              type="button"
              :class="ROW"
              @click="installApp"
            >
              <span
                class="lucide-download size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              {{ __('Install app') }}
            </button>
            <!-- SPEC §6.3: Desk opens only from a wide screen; a phone keeps the
             shell (its settings sit under Configuración). -->
            <a v-if="user.is_admin && isWide" href="/desk" :class="ROW">
              <span
                class="lucide-layout-grid size-4 text-ink-gray-6"
                aria-hidden="true"
              />
              {{ __('Administration') }}
            </a>
          </div>
        </ExpandTransition>
        <button
          type="button"
          :class="[ROW, 'text-ink-red-8']"
          @click="session.logout.submit()"
        >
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
import {
  moduleKeyFor,
  openLayoutSheet,
  openSalesSettings,
  shellBoot,
  shellLayout,
} from '@/composables/muelleShell'
import {
  moduleCount,
  placeHref,
  railCounts,
  scanPickHref,
  siblingHref,
} from '@/composables/shellRail'
import { installApp, installAvailable } from '@/composables/shellInstall'
import { installLinkPrefetch } from '@/utils/speculate'
import { THEME_CHOICES, useShellTheme } from '@/composables/shellTheme'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'
import { BottomSheet, ExpandTransition } from '@/components/ui'
import { isWide } from '@/composables/breakpoint'
import { loadCameraSheet, openCamera } from '@/components/captura/cameraDoor'
import { cuentaLine, cuentaOpen } from './cuentaDoor'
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
const initials = computed(() => {
  const parts = String(user.value.full_name || user.value.name || '?')
    .trim()
    .split(/\s+/)
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || '?'
})
// Más holds what the bar does not, in the worker's order (Personalizar).
const extraModules = computed(() =>
  shellLayout.value.more.filter((place) => !place.app),
)
const accountantTools = computed(() => shellLayout.value.accountantTools || [])
const tileCount = (module) => moduleCount(module, railCounts.value)
// Sibling SPAs open with the way back to the page the worker left.
const route = useRoute()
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
// «Ayuda» comes from doco's support launcher when the site has it; on phone
// the shell hides the floating pill and offers it here.
const helpAvailable = typeof window.docoSupport?.openHelp === 'function'
function openHelp() {
  close()
  window.docoSupport.openHelp()
}
const router = useRouter()
function openSettings() {
  close()
  openSalesSettings(router)
}

// One tile style for modules and apps; one row style for settings.
const TILE =
  'flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-7 bg-surface-gray-1 px-1 text-center text-sm leading-tight'
const ROW =
  'flex min-h-11 w-full items-center gap-2.5 rounded-6 px-1 text-left text-sm'
const PILL =
  'press flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-surface-gray-2 px-3 text-base-medium text-ink-gray-8'
</script>
