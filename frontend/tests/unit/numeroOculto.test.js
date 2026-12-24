import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

// A WhatsApp customer who hides their number goes by the id Meta gives the shop:
// their chat is told apart by it, and it is never drawn as a phone.
const server = vi.hoisted(() => ({ call: null, error: null }))
vi.mock('frappe-ui', () => {
  server.call = vi.fn(async () => ({}))
  server.error = vi.fn()
  return { call: server.call, toast: { error: server.error } }
})

import AskNumber from '@/components/WhatsApp/AskNumber.vue'
import { formatPhone } from '@/composables/crmFormat'
import { clearedTarget, orphanTitle } from '@/utils/inboxOrphans'
import { displayPhone } from '@/utils/reviewCardFormat'
import { isUserId, orphanId, peerKey, wroteIt } from '@/utils/whatsappPeer'

const SHEENA = 'US.13491208655302741918'

describe('who a chat is with', () => {
  it('tells a user id from a number', () => {
    expect(isUserId(SHEENA)).toBe(true)
    expect(isUserId('US.ENT.11815799212886844830')).toBe(true)
    for (const other of ['5216691234567', '+52 669 123 4567', '', null])
      expect(isUserId(other)).toBe(false)
  })

  it('never takes the end of an id for the end of a number', () => {
    expect(peerKey('5216691234567')).toBe(peerKey('+52 669 123 4567'))
    expect(peerKey('US.6691234567')).not.toBe(peerKey('6691234567'))
  })

  it('knows their messages, for the time left to answer', () => {
    const hidden = { from: '', wa_user_id: SHEENA }
    const known = { from: '5216691234567', wa_user_id: 'MX.7' }
    expect([hidden, known].map((m) => wroteIt(m, SHEENA))).toEqual([
      true,
      false,
    ])
    expect([hidden, known].map((m) => wroteIt(m, '526691234567'))).toEqual([
      false,
      true,
    ])
    // no number chosen: every customer message of the record counts
    expect([hidden, known].every((m) => wroteIt(m, ''))).toBe(true)
  })

  it('opens the chat by the number, else by the id', () => {
    expect(orphanId({ phone: '5216691234567' })).toBe('5216691234567')
    expect(orphanId({ phone: null, user_id: SHEENA })).toBe(SHEENA)
    expect(orphanId({ last_channel: 'messenger', psid: '24' })).toBe('24')
    expect(
      clearedTarget({ unassigned: true, phone: null, user_id: SHEENA }),
    ).toEqual({ kind: 'orphan', id: SHEENA, channel: 'whatsapp' })
  })
})

describe('what the screen says', () => {
  it('names them by their WhatsApp name, and never writes the id', () => {
    const row = { phone: null, user_id: SHEENA }
    expect(orphanTitle({ ...row, contact_name: 'Sheena' })).toBe('Sheena')
    for (const text of [
      orphanTitle(row),
      formatPhone(SHEENA),
      displayPhone(SHEENA),
    ]) {
      expect(text).toBe('Hidden number')
    }
  })
})

describe('«Pedir su número»', () => {
  let app, host
  const mount = (customer) => {
    host = document.createElement('div')
    app = createApp({ render: () => h(AskNumber, { customer }) })
    app.config.globalProperties.__ = (text) => text
    app.mount(host)
    return host.querySelector('button')
  }
  beforeEach(() => {
    server.call.mockReset().mockResolvedValue({})
    server.error.mockReset()
  })
  afterEach(() => app.unmount())
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve))
    await nextTick()
  }

  it('is not offered for a customer whose number we have', () => {
    expect(mount('5216691234567')).toBeNull()
  })

  it('asks once and says it was asked, also after leaving the chat', async () => {
    const button = mount('US.1')
    button.click()
    await settle()
    const [method, args] = server.call.mock.calls[0]
    expect(method).toBe('crm.api.whatsapp_number.ask')
    expect(args.customer).toBe('US.1')
    expect(button.disabled).toBe(true)
    expect(button.textContent).toContain('Number requested')
    app.unmount()
    expect(mount('US.1').disabled).toBe(true)
    expect(server.call).toHaveBeenCalledTimes(1)
  })

  it('a refusal says why, and trying again is the same question', async () => {
    server.call.mockRejectedValueOnce(
      Object.assign(new Error('x'), { messages: ['Ana atiende'] }),
    )
    const button = mount('US.2')
    button.click()
    await settle()
    expect(server.error).toHaveBeenCalledWith('Ana atiende')
    expect(button.disabled).toBe(false)
    button.click()
    await settle()
    const ids = server.call.mock.calls.map(([, args]) => args.request_id)
    expect(ids[0]).toBe(ids[1])
  })
})
