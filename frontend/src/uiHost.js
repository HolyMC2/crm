// components/ui is the vendored @muelle/ui kit (muelle/workspace/packages/ui).
// This wires it to the crm once: its status words, its phone breakpoint and
// the Avisos bell. Translation needs nothing: the kit uses window.__.
import { defineAsyncComponent } from 'vue'
import { configureUi } from '@/components/ui/host'
import { statusLabel, statusTone } from '@/utils/display'
import { isMobile } from '@/composables/breakpoint'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'
import { shellBoot } from '@/composables/muelleShell'
import { openPaletteWith } from '@/composables/paletteDoor'

configureUi({
  statusLabel,
  statusTone,
  isMobile,
  // The Avisos bell, with the rooms door beside it when rooms are on. From
  // 640 px the shell's top bar has both (ShellTopBar), so a page's own bar
  // does not say them again.
  bell: defineAsyncComponent(() => import('@/components/salas/ShellBell.vue')),
  showBell: () => isMobile.value && moduleEnabled(shellBoot.value, 'avisos'),
  // A docked list search goes wider through the palette (⌘K «Buscar o ir a…»).
  searchAll: openPaletteWith,
})
