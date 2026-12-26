import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { call } from 'frappe-ui'
import '@/uiHost'
import ConversacionesMuelle from '@/components/perfil/ConversacionesMuelle.vue'
import { assistantOn } from '@/components/assistant/assistantDoor'

vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['call', 'getConfig', 'setConfig'])),
  call: vi.fn(),
}))

const API = 'doco.docoutils.assistant.calidad.'
const flush = async () => {
  for (let i = 0; i < 6; i += 1) await nextTick()
}

describe('«Muelle puede leer lo que le pido al asistente»', () => {
  let app
  let root
  const mount = async () => {
    root = document.createElement('div')
    app = createApp({ render: () => h(ConversacionesMuelle) })
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
  }
  const toggle = () => root.querySelector('[role="switch"]')

  beforeEach(() => {
    call.mockReset()
    assistantOn.value = true
  })
  afterEach(() => {
    app?.unmount()
    assistantOn.value = null
  })

  it('starts off, and the person turns it on and off', async () => {
    call
      .mockResolvedValueOnce({ shares: false, last_reading: null })
      .mockResolvedValueOnce({
        shares: true,
        last_reading: '2026-12-23 09:40:00',
      })
      .mockResolvedValueOnce({ shares: false, last_reading: null })
    await mount()
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    toggle().click()
    await flush()
    expect(call).toHaveBeenLastCalledWith(`${API}set_mine`, { on: 1 })
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    expect(root.textContent).toContain('Last read on')
    toggle().click()
    await flush()
    expect(call).toHaveBeenLastCalledWith(`${API}set_mine`, { on: 0 })
    expect(toggle().getAttribute('aria-checked')).toBe('false')
  })

  it('a refusal puts it back and says so', async () => {
    call
      .mockResolvedValueOnce({ shares: false, last_reading: null })
      .mockRejectedValueOnce(new Error('sin red'))
    await mount()
    toggle().click()
    await flush()
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    expect(root.querySelector('[role="alert"]')).not.toBeNull()
  })

  it('shows nothing without the assistant or on a site that has no such door', async () => {
    assistantOn.value = false
    await mount()
    expect(call).not.toHaveBeenCalled()
    expect(toggle()).toBeNull()
    app.unmount()
    assistantOn.value = true
    call.mockRejectedValueOnce(new Error('404'))
    await mount()
    expect(toggle()).toBeNull()
  })
})
