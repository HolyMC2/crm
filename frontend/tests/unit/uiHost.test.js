// One bell on screen: a phone's is in the page's own bar, a wider screen's in the
// shell's top bar (ShellTopBar), never in both.
import { afterEach, expect, it, vi } from 'vitest'
import { shellBoot } from '@/composables/muelleShell'
import { uiBell } from '@/components/ui/host'
import { isMobile } from '@/composables/breakpoint'
import '@/uiHost'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call']),
)

vi.mock('@/composables/breakpoint', async () => ({
  isMobile: (await import('vue')).ref(true),
}))

afterEach(() => (shellBoot.value = null))

it.each([
  ['a phone', true, true, true],
  ['a tablet or a computer', false, true, false],
  ['a phone of who has no Avisos', true, false, false],
])('%s', (_who, phone, avisos, shown) => {
  isMobile.value = phone
  shellBoot.value = { modules: { avisos: { enabled: avisos } } }
  expect(Boolean(uiBell())).toBe(shown)
})
