<template>
  <div class="relative">
    <button
      ref="trigger"
      class="mt-1 flex items-center"
      :class="
        expanded
          ? 'h-11 w-full gap-2.5 rounded-6 px-1.5 text-left hover:bg-surface-gray-2'
          : 'size-10 justify-center rounded-full'
      "
      :aria-label="__('Account menu')"
      :aria-expanded="open"
      aria-haspopup="menu"
      data-testid="rail-account"
      @click="toggle"
    >
      <PersonAvatar
        :name="user.full_name || user.name || ''"
        :image="user.image || ''"
        size="sm"
      />
      <span v-if="expanded" class="min-w-0 flex-1" aria-hidden="true">
        <span class="block truncate text-sm font-medium text-ink-gray-9">{{
          user.full_name || user.name
        }}</span>
        <span
          v-if="user.puesto"
          class="block truncate text-xs text-ink-gray-6"
          >{{ user.puesto }}</span
        >
      </span>
    </button>
    <div v-if="open" class="fixed inset-0 z-40" @click="open = false" />
    <!-- It grows from the account row at the rail's foot. Whoever runs the
         shop gets a second column: every settings page one click away. -->
    <Transition name="pop">
      <div
        v-if="open"
        ref="menu"
        role="menu"
        class="fixed bottom-3 z-50 flex max-h-[80dvh] origin-bottom-left overflow-y-auto rounded-7 border border-outline-gray-2 bg-surface-base shadow-xl"
        :style="{
          left: `${railWidth + 4}px`,
          maxWidth: `calc(100vw - ${railWidth + 12}px)`,
        }"
      >
        <div class="w-64 flex-none py-1.5">
          <div class="px-3.5 pb-2.5 pt-1.5">
            <div class="truncate text-sm font-semibold">
              {{ user.full_name || user.name }}
            </div>
            <div v-if="user.puesto" class="truncate text-xs text-ink-gray-6">
              {{ user.puesto }}
            </div>
          </div>
          <!-- The person's own pages: everyone's profile, the owner's account. -->
          <RouterLink
            role="menuitem"
            to="/perfil"
            :class="ITEM"
            data-testid="menu-perfil"
            @click="open = false"
          >
            <span :class="['lucide-user-round', ICON]" aria-hidden="true" />
            {{ __('My profile') }}
          </RouterLink>
          <RouterLink
            v-if="cuentaOpen"
            role="menuitem"
            to="/cuenta"
            :class="ITEM"
            data-testid="menu-cuenta"
            @click="open = false"
          >
            <span :class="['lucide-credit-card', ICON]" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block">{{ __('My account') }}</span>
              <span
                v-if="planLine"
                class="block truncate text-xs text-ink-gray-6"
                >{{ planLine }}</span
              >
            </span>
          </RouterLink>
          <div class="flex items-center gap-2.5 py-0.5 pl-3.5 pr-2 text-sm">
            <span :class="['lucide-palette', ICON]" aria-hidden="true" />
            <span class="flex-1" aria-hidden="true">{{ __('Theme') }}</span>
            <div class="flex gap-0.5" role="group" :aria-label="__('Theme')">
              <button
                v-for="choice in THEME_CHOICES"
                :key="choice.value"
                role="menuitemradio"
                :aria-checked="theme === choice.value"
                :aria-label="__(choice.label)"
                :title="__(choice.label)"
                class="press flex size-8 items-center justify-center rounded-full"
                :class="
                  theme === choice.value
                    ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                    : 'text-ink-gray-7'
                "
                @click="setTheme(choice.value)"
              >
                <span :class="[choice.icon, 'size-4']" aria-hidden="true" />
              </button>
            </div>
          </div>
          <button
            role="menuitem"
            :class="ITEM"
            data-testid="menu-shortcuts"
            :aria-keyshortcuts="ariaKeys('alt+h')"
            @click="showShortcuts"
          >
            <span :class="['lucide-keyboard', ICON]" aria-hidden="true" />
            <span class="flex-1">{{ shellT('Keyboard shortcuts') }}</span>
            <kbd
              class="rounded-4 border border-outline-gray-2 px-1 font-sans text-xs text-ink-gray-6"
              >{{ keyLabel('alt+h') }}</kbd
            >
          </button>
          <button
            role="menuitem"
            :class="ITEM"
            data-testid="menu-help"
            @pointerenter="loadHelpSheet"
            @focus="loadHelpSheet"
            @click="openHelp"
          >
            <span :class="['lucide-circle-help', ICON]" aria-hidden="true" />
            {{ __('Help & support') }}
          </button>
          <button
            v-if="installAvailable"
            role="menuitem"
            :class="ITEM"
            @click="install"
          >
            <span :class="['lucide-download', ICON]" aria-hidden="true" />
            {{ __('Install app') }}
          </button>
          <!-- A door or two (a seller's) stay in the one column. -->
          <SettingsDoors
            v-if="!beside"
            v-bind="DOORS"
            :doors="doors"
            @done="open = false"
          />
          <button
            role="menuitem"
            :class="[ITEM, 'text-ink-red-8']"
            @click="leave"
          >
            <span class="lucide-log-out size-4" aria-hidden="true" />
            {{ __('Sign out') }}
          </button>
        </div>
        <div
          v-if="beside"
          role="group"
          class="w-60 min-w-0 border-l border-outline-gray-1 py-1.5"
          :aria-label="__('Settings')"
          data-testid="menu-settings"
        >
          <SettingsDoors v-bind="DOORS" :doors="doors" @done="open = false" />
        </div>
      </div>
    </Transition>
  </div>
</template>
<script setup>
import { computed, nextTick, ref } from 'vue'
import { sessionStore } from '@/stores/session'
import { signOut } from '@/composables/outbox'
import { shellBoot } from '@/composables/muelleShell'
import { installApp, installAvailable } from '@/composables/shellInstall'
import { THEME_CHOICES, useShellTheme } from '@/composables/shellTheme'
import { railWidth } from '@/composables/shellRail'
import { cuentaLine, cuentaOpen } from './cuentaDoor'
import { loadHelpSheet, openHelpSheet } from './helpDoor'
import { settingsDoors } from './settingsDoors'
import PersonAvatar from './PersonAvatar.vue'
import SettingsDoors from './SettingsDoors.vue'
import {
  ariaKeys,
  keyLabel,
  openShortcutSheet,
  shellT,
  tabbables,
  useShellLayer,
} from '@/composables/shellKeyboard'

defineProps({ expanded: Boolean })
const session = sessionStore()
const { theme, setTheme } = useShellTheme()
const open = ref(false)
const trigger = ref(null)
const menu = ref(null)
const user = computed(() => shellBoot.value?.user || {})
// More than a few settings pages stand beside the person's own rows.
const doors = computed(() => settingsDoors(shellBoot.value))
const beside = computed(() => doors.value.length > 3)
const planLine = computed(() => cuentaLine(shellBoot.value?.account))
// Open, the first entry takes the focus and Tab stays in the menu; Esc from
// anywhere closes it and returns to the account button.
function toggle() {
  if (open.value) return close()
  open.value = true
  nextTick(() => tabbables(menu.value)[0]?.focus())
}
function close() {
  open.value = false
  trigger.value?.focus()
}
useShellLayer(menu, {
  open: () => open.value,
  onKeydown(event) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  },
})
// Esc in the sheet returns to the account button, the menu is gone by then.
function showShortcuts() {
  open.value = false
  openShortcutSheet(trigger.value)
}
function openHelp() {
  open.value = false
  openHelpSheet()
}
function install() {
  open.value = false
  installApp()
}
function leave() {
  open.value = false
  signOut(() => session.logout.submit())
}

const ITEM =
  'state-layer flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm'
const ICON = 'size-4 flex-none text-ink-gray-6'
const DOORS = Object.freeze({
  itemClass: ITEM,
  prefix: 'menu',
  role: 'menuitem',
})
</script>
