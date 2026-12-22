// A customer's WhatsApp call in Muelle: the state every page shares
// (telephony/whatsappCall.js) and the card that shows it.
import { createApp, h, nextTick, reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({ answers: {}, calls: [] }))
const audio = vi.hoisted(() => ({
  offer: vi.fn(async () => 'v=0 ours'),
  answer: vi.fn(async () => 'v=0 ours'),
  accept: vi.fn(async () => {}),
  speak: vi.fn(),
  streams: () => ['mic', 'customer'],
  close: vi.fn(),
}))
const openAudio = vi.hoisted(() => vi.fn())
const recorder = vi.hoisted(() => ({
  stop: vi.fn(async () => new Blob(['x'])),
}))
const recordCall = vi.hoisted(() => vi.fn(() => recorder))
const ringing = vi.hoisted(() => ({ on: false }))
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    toast,
    call: vi.fn(async (method, args) => {
      const name = method.split('.').pop()
      server.calls.push([name, args])
      const answer = server.answers[name]
      if (answer instanceof Error) throw answer
      return typeof answer === 'function' ? answer(args) : answer
    }),
    Button: {
      props: ['label', 'loading', 'href'],
      setup: (props) => () =>
        h(props.href ? 'a' : 'button', { href: props.href }, props.label),
    },
  }
})
vi.mock('@/telephony/callAudio', () => ({ openAudio }))
vi.mock('@/telephony/callRecorder', () => ({ recordCall }))
vi.mock('@/telephony/ringtone', () => ({
  startRinging: () => (ringing.on = true),
  stopRinging: () => (ringing.on = false),
}))

globalThis.__ = (text, values = []) =>
  text.replace(/{(\d)}/g, (_match, index) => values[index])

const phone = await import('@/telephony/whatsappCall')
const { default: CallCard } = await import(
  '@/components/Telephony/CallCard.vue'
)
const { live, onEvent } = phone

const ANA = {
  kind: 'ringing',
  call_id: 'w1',
  number: '+526671112233',
  name: 'Ana',
  sdp: 'v=0 hers',
}
const LUIS = { ...ANA, call_id: 'w2', number: '+526674445566', name: 'Luis' }
const sent = (name) =>
  server.calls.filter(([method]) => method === name).map(([, args]) => args)
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve()
  await nextTick()
}

let app, host, listeners, shown
function mount({ narrow = false } = {}) {
  host = document.createElement('div')
  document.body.append(host)
  shown = reactive({ phone: narrow })
  listeners = {}
  app = createApp({ render: () => h(CallCard, shown) })
  app.config.globalProperties.__ = globalThis.__
  app.config.globalProperties.$socket = {
    on: (event, heard) => (listeners[event] = heard),
    off: vi.fn(),
  }
  app.component('RouterLink', {
    props: ['to'],
    setup:
      (props, { slots }) =>
      () =>
        h('a', { 'data-to': props.to }, slots.default()),
  })
  app.mount(host)
}
const card = () => document.querySelector('[data-call-card]')
const press = async (what) => {
  document.querySelector(`[data-call-${what}]`).click()
  await flush()
}

beforeEach(() => {
  server.calls = []
  server.answers = { ringing: { calls: [], record: false } }
  openAudio.mockImplementation(async () => audio)
})
afterEach(async () => {
  vi.useFakeTimers()
  live.waiting = []
  if (live.phase) phone.putAway()
  vi.useRealTimers()
  app?.unmount()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('a customer calls', () => {
  it('rings on any page with the customer, and answering connects the audio', async () => {
    server.answers.get_contact_by_phone_number = {
      name: 'C1',
      full_name: 'Ana López',
      deal: 'D 1',
    }
    mount()
    listeners.crm_whatsapp_call(ANA)
    await flush()
    expect(ringing.on).toBe(true)
    expect(card().textContent).toContain('Ana López')
    expect(card().querySelector('[data-to]').dataset.to).toBe('/deals/D%201')
    await press('answer')
    expect(audio.answer).toHaveBeenCalledWith('v=0 hers')
    expect(sent('answer')).toEqual([{ call_id: 'w1', sdp: 'v=0 ours' }])
    expect(card().dataset.phase).toBe('talking')
    expect(audio.speak).toHaveBeenLastCalledWith(true)
    expect(ringing.on).toBe(false)
  })

  it('stops ringing here when someone else answers or the customer gives up', async () => {
    mount()
    onEvent(ANA)
    onEvent({ kind: 'taken', call_id: 'w1', by: 'Tere' })
    await flush()
    expect(card()).toBeNull()
    onEvent(LUIS)
    onEvent({ kind: 'ended', call_id: 'w2' })
    await flush()
    expect(card()).toBeNull()
    expect(ringing.on).toBe(false)
  })

  it('declining tells the server and shows the next call that still rings', async () => {
    mount()
    onEvent(ANA)
    onEvent(LUIS)
    await flush()
    expect(card().textContent).toContain('1 waiting')
    await press('decline')
    expect(sent('decline')).toEqual([{ call_id: 'w1' }])
    expect(card().textContent).toContain('Luis')
    onEvent({ kind: 'ended', call_id: 'w2' })
  })

  it('a refused microphone keeps the call ringing and says what to do', async () => {
    openAudio.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'))
    mount()
    onEvent(ANA)
    await flush()
    await press('answer')
    expect(card().dataset.phase).toBe('ringing')
    expect(card().querySelector('[role=alert]').textContent).toContain(
      'microphone',
    )
    expect(sent('answer')).toEqual([])
  })

  it('a call that ended while the microphone opened is not answered', async () => {
    let open
    openAudio.mockImplementationOnce(
      () => new Promise((resolve) => (open = resolve)),
    )
    onEvent(ANA)
    const answering = phone.answer()
    onEvent({ kind: 'ended', call_id: 'w1' })
    open(audio)
    await answering
    expect(sent('answer')).toEqual([])
    expect(audio.close).toHaveBeenCalled()
    expect(live.phase).toBe('')
  })

  it('a tab opened from the notice reads what rings, once per call', async () => {
    server.answers.ringing = { calls: [ANA], record: false }
    mount()
    await flush()
    expect(card().dataset.phase).toBe('ringing')
    onEvent(ANA)
    expect(live.waiting).toEqual([])
  })
})

describe('back from a lost connection', () => {
  it('a call that stopped ringing meanwhile leaves the screen', async () => {
    mount()
    await flush()
    onEvent(ANA)
    server.answers.ringing = { calls: [LUIS], record: false }
    window.dispatchEvent(new CustomEvent('socket:reconnected'))
    await flush()
    expect(live.callId).toBe('w2')
    expect(live.waiting).toEqual([])
  })
})

describe('talking', () => {
  async function talking(options) {
    mount(options)
    await flush()
    onEvent(ANA)
    await flush()
    await press('answer')
  }

  it('mutes and hangs up at once, and says so to the server', async () => {
    await talking()
    await press('mute')
    expect(audio.speak).toHaveBeenLastCalledWith(false)
    expect(
      card().querySelector('[data-call-mute]').getAttribute('aria-pressed'),
    ).toBe('true')
    await press('hang-up')
    expect(card().dataset.phase).toBe('ended')
    expect(sent('hang_up')).toEqual([{ call_id: 'w1' }])
    expect(audio.close).toHaveBeenCalledTimes(1)
  })

  it('on a phone it moves into the page, so the worker keeps using Muelle', async () => {
    await talking({ narrow: true })
    expect(host.contains(card())).toBe(true)
  })

  it('records both sides only when the shop asked for it', async () => {
    const save = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true })
    await talking()
    expect(recordCall).not.toHaveBeenCalled()
    onEvent({ kind: 'ended', call_id: 'w1' })
    phone.putAway()
    server.answers.ringing = { calls: [], record: true }
    await phone.catchUp()
    onEvent(LUIS)
    await phone.answer()
    expect(recordCall).toHaveBeenCalledWith(['mic', 'customer'])
    onEvent({ kind: 'ended', call_id: 'w2' })
    await flush()
    expect(save.mock.calls[0][0]).toContain('save_recording')
    expect(save.mock.calls[0][1].body.get('call_id')).toBe('w2')
    server.answers.ringing = { calls: [], record: false }
    await phone.catchUp()
    save.mockRestore()
  })
})

describe('the shop calls', () => {
  it('connects when the customer answers, even if that news came first', async () => {
    let place
    server.answers.place = () => new Promise((resolve) => (place = resolve))
    const dialling = phone.dial('+526671112233', 'Ana')
    await flush()
    onEvent({ kind: 'audio', call_id: 'w9', sdp: 'v=0 hers' })
    onEvent({ kind: 'status', call_id: 'w9', status: 'In Progress' })
    expect(live.phase).toBe('calling')
    place({ call_id: 'w9', sdp: '' })
    await dialling
    await flush()
    expect(audio.accept).toHaveBeenCalledWith('v=0 hers')
    expect(live.phase).toBe('talking')
  })

  it('without permission it offers to ask in the chat, or the phone', async () => {
    server.answers.place = {
      reason: 'permission_needed',
      message: 'No.',
      can_ask: true,
    }
    mount()
    await phone.dial('+526671112233', 'Ana')
    await flush()
    expect(card().dataset.phase).toBe('refused')
    expect(card().querySelector('[data-call-phone]').getAttribute('href')).toBe(
      'tel:+526671112233',
    )
    await press('ask')
    expect(sent('ask')[0].number).toBe('+526671112233')
    expect(card()).toBeNull()
  })

  it('hanging up before the call has a name still ends it', async () => {
    let place
    server.answers.place = () => new Promise((resolve) => (place = resolve))
    const dialling = phone.dial('+526671112233')
    await flush()
    phone.hangUp()
    place({ call_id: 'w8', sdp: '' })
    await dialling
    expect(sent('hang_up')).toEqual([{ call_id: 'w8' }])
  })

  it('connects without the socket: while it dials it asks how the call goes', async () => {
    vi.useFakeTimers()
    server.answers.place = { call_id: 'w7', sdp: '' }
    server.answers.progress = { status: 'Ringing', sdp: 'v=0 hers' }
    await phone.dial('+526671112233')
    await vi.advanceTimersByTimeAsync(2100)
    expect(audio.accept).toHaveBeenCalledWith('v=0 hers')
    expect(live.phase).toBe('calling')
    server.answers.progress = { status: 'In Progress', sdp: 'v=0 hers' }
    await vi.advanceTimersByTimeAsync(2100)
    expect(live.phase).toBe('talking')
    expect(audio.accept).toHaveBeenCalledTimes(1)
    const asked = sent('progress').length
    await vi.advanceTimersByTimeAsync(10000)
    expect(sent('progress')).toHaveLength(asked)
    vi.useRealTimers()
  })

  it('never starts a second call over one in progress', async () => {
    onEvent(ANA)
    await phone.dial('+526674445566')
    expect(sent('place')).toEqual([])
    expect(live.callId).toBe('w1')
  })
})
