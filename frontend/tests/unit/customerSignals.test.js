// «Escribiendo…» and «Visto» for the customer: one request per conversation and
// kind within its spacing, none from a hidden tab or without a conversation, and a
// switch the shop has off stays quiet for a while instead of asking per keystroke.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const call = vi.hoisted(() => vi.fn())
vi.mock('frappe-ui', () => ({ call: (...args) => call(...args) }))
import {
  OFF_FOR,
  READ_EVERY,
  TYPING_EVERY,
  resetCustomerSignals,
  sendCustomerSignal,
} from '@/composables/customerSignals'

const flush = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve()
}
const conv = { conversation: 'a'.repeat(64) }
const thread = {
  reference_doctype: 'CRM Deal',
  reference_name: 'CRM-DEAL-0001',
  phone: '5216691234567',
}

beforeEach(() => {
  resetCustomerSignals()
  call.mockReset()
  call.mockResolvedValue({ queued: true })
})
afterEach(() => {
  Object.defineProperty(document, 'hidden', {
    value: false,
    configurable: true,
  })
})

describe('sendCustomerSignal', () => {
  it('sends the kind with the conversation or the thread', async () => {
    expect(sendCustomerSignal('typing', conv, 1000)).toBe(true)
    expect(sendCustomerSignal('read', thread, 1000)).toBe(true)
    await flush()
    expect(call.mock.calls).toEqual([
      ['crm.api.conversation_signals.signal', { kind: 'typing', ...conv }],
      ['crm.api.conversation_signals.signal', { kind: 'read', ...thread }],
    ])
  })

  it('spaces typing and read per conversation', () => {
    expect(sendCustomerSignal('typing', conv, 1000)).toBe(true)
    expect(sendCustomerSignal('typing', conv, 1000 + TYPING_EVERY - 1)).toBe(
      false,
    )
    expect(sendCustomerSignal('typing', thread, 1001)).toBe(true)
    expect(sendCustomerSignal('typing', conv, 1000 + TYPING_EVERY)).toBe(true)
    expect(sendCustomerSignal('read', conv, 1000)).toBe(true)
    expect(sendCustomerSignal('read', conv, 1000 + READ_EVERY - 1)).toBe(false)
  })

  it('sends nothing without a conversation, for another kind, or from a hidden tab', () => {
    expect(sendCustomerSignal('typing', null)).toBe(false)
    expect(sendCustomerSignal('typing', { ...thread, phone: '' })).toBe(false)
    expect(sendCustomerSignal('note', conv)).toBe(false)
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    })
    expect(sendCustomerSignal('read', conv)).toBe(false)
    expect(call).not.toHaveBeenCalled()
  })

  it('stays quiet for a while once the shop has it off', async () => {
    call.mockResolvedValue({ queued: false, reason: 'off' })
    const start = Date.now()
    expect(sendCustomerSignal('typing', conv, start)).toBe(true)
    await flush()
    expect(sendCustomerSignal('typing', thread, start + TYPING_EVERY)).toBe(
      false,
    )
    expect(sendCustomerSignal('read', conv, start)).toBe(true)
    expect(sendCustomerSignal('typing', thread, Date.now() + OFF_FOR + 1)).toBe(
      true,
    )
  })

  it('never surfaces a failed request', async () => {
    call.mockRejectedValue(new Error('offline'))
    expect(sendCustomerSignal('read', conv)).toBe(true)
    await flush()
  })
})
