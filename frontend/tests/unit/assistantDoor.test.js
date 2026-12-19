import { beforeEach, describe, expect, it, vi } from 'vitest'

const call = vi.hoisted(() => vi.fn())
vi.mock('frappe-ui', () => ({ call }))
// warmAssistant fetches the sheet's code; its contents are the sheet's tests'
vi.mock('@/components/assistant/AssistantSheet.vue', () => ({ default: {} }))

import {
  STATUS_FRESH_MS,
  _resetAssistantDoor,
  assistantOn,
  bootAssistantStatus,
  loadAssistantStatus,
  warmAssistant,
} from '@/components/assistant/assistantDoor'
import { _resetAssistant } from '@/components/assistant/useAssistant'
import { readCachedList, writeCachedList } from '@/utils/listCache'

const router = { isReady: () => Promise.resolve() }
const flush = () => new Promise((done) => setTimeout(done))
/** A saved answer from an earlier session, older than the freshness window. */
function saveOld(status) {
  writeCachedList('assistant:status', status)
  vi.setSystemTime(Date.now() + STATUS_FRESH_MS + 1000)
}

beforeEach(() => {
  // currentScope() reads the page boot's scope and the user cookie.
  window.site_name = 'muelle.test'
  window.shell_scope = 'abc123'
  document.cookie = 'user_id=ana%40example.test'
  localStorage.clear()
  _resetAssistantDoor()
  call.mockReset()
  vi.useRealTimers()
})

describe('the assistant doors show from the last answer', () => {
  it('a first visit asks once the first screen has its data and keeps the answer', async () => {
    vi.useFakeTimers()
    call.mockResolvedValue({ enabled: true, surface: 'sheet' })
    bootAssistantStatus(router)
    expect(assistantOn.value).toBeNull()
    expect(call).not.toHaveBeenCalled()
    await vi.runAllTimersAsync()
    expect(call).toHaveBeenCalledTimes(1)
    expect(assistantOn.value).toBe(true)
    expect(readCachedList('assistant:status')).toEqual({
      enabled: true,
      surface: 'sheet',
    })
  })

  it('with an answer saved the doors show now and the check waits for the first screen', async () => {
    vi.useFakeTimers()
    saveOld({ enabled: true })
    call.mockResolvedValue({ enabled: false })
    bootAssistantStatus(router)
    expect(assistantOn.value).toBe(true)
    expect(call).not.toHaveBeenCalled()
    await vi.runAllTimersAsync()
    expect(call).toHaveBeenCalledTimes(1)
    expect(assistantOn.value).toBe(false)
    expect(readCachedList('assistant:status')).toEqual({ enabled: false })
  })

  it('an answer younger than the freshness window is not checked again', async () => {
    vi.useFakeTimers()
    writeCachedList('assistant:status', { enabled: true })
    vi.setSystemTime(Date.now() + STATUS_FRESH_MS - 1000)
    bootAssistantStatus(router)
    expect(assistantOn.value).toBe(true)
    await vi.runAllTimersAsync()
    expect(call).not.toHaveBeenCalled()
  })

  it('a door before the check asks once; the check reuses its answer', async () => {
    vi.useFakeTimers()
    saveOld({ enabled: true })
    call.mockResolvedValue({ enabled: true })
    bootAssistantStatus(router)
    await loadAssistantStatus()
    await vi.runAllTimersAsync()
    expect(call).toHaveBeenCalledTimes(1)
  })

  // Más asked shell_api.status again on its first open after a reload
  // (36 ms and 52 queries), though the boot had trusted the saved answer.
  it('a door after a reload answers from a copy younger than the freshness window', async () => {
    vi.useFakeTimers()
    writeCachedList('assistant:status', { enabled: true, chat_id: 'c1' })
    bootAssistantStatus(router)
    expect(await loadAssistantStatus()).toEqual({
      enabled: true,
      chat_id: 'c1',
    })
    expect(await loadAssistantStatus()).toEqual({
      enabled: true,
      chat_id: 'c1',
    })
    await vi.runAllTimersAsync()
    expect(call).not.toHaveBeenCalled()
    call.mockResolvedValue({ enabled: false })
    expect(await loadAssistantStatus({ refresh: true })).toEqual({
      enabled: false,
    })
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('offline keeps the last answer; a refusal hides the doors and drops it', async () => {
    vi.useFakeTimers()
    saveOld({ enabled: true })
    call.mockRejectedValueOnce(new Error('offline'))
    await loadAssistantStatus()
    expect(assistantOn.value).toBe(true)

    call.mockRejectedValueOnce(
      Object.assign(new Error('no'), { exc_type: 'PermissionError' }),
    )
    await loadAssistantStatus({ refresh: true })
    expect(assistantOn.value).toBe(false)
    expect(readCachedList('assistant:status')).toBeNull()
  })
})

describe('a door warms the assistant before the click', () => {
  const HISTORY = 'doco.docoutils.assistant.shell_api.history'
  const asked = () => call.mock.calls.filter(([m]) => m === HISTORY).length

  it('asks for the conversation once on hover, and not while the doors are off', async () => {
    _resetAssistant()
    call.mockResolvedValue([])
    warmAssistant()
    await flush()
    expect(asked()).toBe(0)
    assistantOn.value = true
    warmAssistant()
    warmAssistant()
    await flush()
    await flush()
    expect(asked()).toBe(1)
  })
})
