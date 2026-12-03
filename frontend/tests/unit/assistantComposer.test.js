import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const mocks = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({ call: mocks.call }))
globalThis.__ = (text) => text

import AssistantComposer from '@/components/assistant/AssistantComposer.vue'
import {
  _resetAssistant,
  assistant,
  attachFiles,
} from '@/components/assistant/useAssistant'

const SAY = 'doco.docoutils.assistant.shell_api.say'

function mount() {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp({ render: () => h(AssistantComposer) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(el)
  return { el, app }
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

// A paste or a drag as the browser fires it on the assistant: an event that
// bubbles and carries its files (and its text) like a ClipboardEvent's
// clipboardData or a DragEvent's dataTransfer.
function fire(target, type, { files = [], text = '' } = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  const data = {
    files,
    types: [
      ...(text ? ['text/plain'] : []),
      ...(files.length ? ['Files'] : []),
    ],
    getData: (kind) => (kind === 'text/plain' ? text : ''),
    dropEffect: 'none',
  }
  Object.defineProperty(
    event,
    type === 'paste' ? 'clipboardData' : 'dataTransfer',
    {
      value: data,
    },
  )
  target.dispatchEvent(event)
  return event
}

function shot(name = 'image.png') {
  return new File(['png'], name, { type: 'image/png' })
}

// the composer inside an assistant layer (the dock, the sheet, the workspace)
function mountInLayer() {
  const layer = document.createElement('section')
  layer.dataset.shellLayer = 'assistant'
  const log = document.createElement('button')
  layer.appendChild(log)
  const el = document.createElement('div')
  layer.appendChild(el)
  document.body.appendChild(layer)
  const app = createApp({ render: () => h(AssistantComposer) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(el)
  return { el: layer, app, log }
}

describe('the composer', () => {
  let mounted

  beforeEach(() => {
    _resetAssistant()
    mocks.call.mockReset()
    mocks.call.mockResolvedValue({ ok: true })
  })

  afterEach(() => {
    mounted?.app.unmount()
    mounted?.el.remove()
    mounted = null
    vi.unstubAllGlobals()
  })

  it('takes the photo, PDF and XML types the Desk takes, for the owner', () => {
    assistant.status = { enabled: true, can_attach: true }
    mounted = mount()
    const picker = mounted.el.querySelector('[data-testid="assistant-file"]')
    expect(picker.getAttribute('accept')).toContain('image/*')
    expect(picker.getAttribute('accept')).toContain('.xml')
    expect(picker.getAttribute('accept')).toContain('.xlsx')
    // the phone's gallery lets the owner pick several photos at once
    expect(picker.multiple).toBe(true)

    const pick = vi.spyOn(picker, 'click').mockImplementation(() => {})
    mounted.el.querySelector('[data-testid="assistant-attach"]').click()

    expect(pick).toHaveBeenCalledTimes(1)
    expect(assistant.error).toBe('')
  })

  it('tells someone who may not attach why the clip does nothing, and what to do', () => {
    assistant.status = { enabled: true, can_attach: false }
    mounted = mount()
    const picker = mounted.el.querySelector('[data-testid="assistant-file"]')
    const pick = vi.spyOn(picker, 'click').mockImplementation(() => {})

    mounted.el.querySelector('[data-testid="assistant-attach"]').click()

    expect(pick).not.toHaveBeenCalled()
    expect(assistant.error).toMatch(/Only the owner can send files/)
    expect(assistant.error).toMatch(/Type what the file says/)
  })

  it('keeps send off until there is a note or a file', async () => {
    assistant.status = { enabled: true, can_attach: true }
    mounted = mount()
    const send = mounted.el.querySelector('[data-testid="assistant-send"]')
    expect(send.disabled).toBe(true)

    attachFiles([new File(['x'], 'print.jpg', { type: 'image/jpeg' })])
    await nextTick()

    expect(send.disabled).toBe(false)
    expect(
      mounted.el.querySelector('[data-testid="assistant-attachment"]'),
    ).not.toBeNull()
  })

  it('shows each picked file and takes one off with its ×', async () => {
    assistant.status = { enabled: true, can_attach: true }
    mounted = mount()
    attachFiles([
      new File(['x'], 'pedido.jpg', { type: 'image/jpeg' }),
      new File(['y'], 'envio.jpg', { type: 'image/jpeg' }),
      new File(['z'], 'pago.pdf', { type: 'application/pdf' }),
    ])
    await nextTick()

    const chips = () =>
      Array.from(
        mounted.el.querySelectorAll('[data-testid="assistant-attachment"]'),
      ).map((chip) => chip.getAttribute('title'))
    expect(chips()).toEqual(['pedido.jpg', 'envio.jpg', 'pago.pdf'])

    mounted.el
      .querySelectorAll('[data-testid="assistant-attachment-remove"]')[1]
      .click()
    await nextTick()
    expect(chips()).toEqual(['pedido.jpg', 'pago.pdf'])
  })

  it('with five files waiting, «+» says a message is full instead of opening the picker', async () => {
    assistant.status = { enabled: true, can_attach: true }
    mounted = mount()
    attachFiles(
      Array.from({ length: 5 }, (_, i) => new File(['x'], `f${i}.jpg`)),
    )
    await nextTick()
    const picker = mounted.el.querySelector('[data-testid="assistant-file"]')
    const pick = vi.spyOn(picker, 'click').mockImplementation(() => {})

    mounted.el.querySelector('[data-testid="assistant-attach"]').click()

    expect(pick).not.toHaveBeenCalled()
    expect(assistant.error).toMatch(/A message takes up to/)
  })

  it('a pasted screenshot waits in the composer with the note, not sent yet', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:shot')
    assistant.status = { enabled: true, can_attach: true }
    mounted = mount()
    assistant.draft = 'Este es el error'
    const input = mounted.el.querySelector('[data-testid="assistant-input"]')

    const event = fire(input, 'paste', { files: [shot()] })
    await nextTick()

    expect(event.defaultPrevented).toBe(true)
    expect(assistant.attachments.map((f) => f.name)).toEqual(['image.png'])
    expect(assistant.draft).toBe('Este es el error')
    expect(mocks.call).not.toHaveBeenCalled()
    expect(
      mounted.el.querySelector('[data-testid="assistant-attachment"]'),
    ).not.toBeNull()
  })

  it('several pastes add up, as several picks do', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:shot')
    assistant.status = { enabled: true, can_attach: true }
    mounted = mount()
    const input = mounted.el.querySelector('[data-testid="assistant-input"]')
    fire(input, 'paste', { files: [shot('a.png')] })
    fire(input, 'paste', { files: [shot('b.png')] })
    expect(assistant.attachments.map((f) => f.name)).toEqual(['a.png', 'b.png'])
  })

  it('text pastes as text, and cells copied with their picture stay text', () => {
    assistant.status = { enabled: true, can_attach: true }
    mounted = mount()
    const input = mounted.el.querySelector('[data-testid="assistant-input"]')

    expect(fire(input, 'paste', { text: 'hola' }).defaultPrevented).toBe(false)
    expect(
      fire(input, 'paste', { files: [shot()], text: 'Pantalla\t450' })
        .defaultPrevented,
    ).toBe(false)
    expect(assistant.attachments).toEqual([])
  })

  it("a paste on the conversation above also attaches, a card's own field keeps its paste", () => {
    URL.createObjectURL = vi.fn(() => 'blob:shot')
    assistant.status = { enabled: true, can_attach: true }
    mounted = mountInLayer()
    fire(mounted.log, 'paste', { files: [shot()] })
    expect(assistant.attachments).toHaveLength(1)

    const field = document.createElement('input')
    mounted.el.appendChild(field)
    expect(fire(field, 'paste', { files: [shot()] }).defaultPrevented).toBe(
      false,
    )
    expect(assistant.attachments).toHaveLength(1)
  })

  it('a screenshot pasted by someone without the clip gets the reason, not an upload', () => {
    assistant.status = { enabled: true, can_attach: false }
    mounted = mount()
    const input = mounted.el.querySelector('[data-testid="assistant-input"]')

    expect(fire(input, 'paste', { files: [shot()] }).defaultPrevented).toBe(
      true,
    )
    expect(assistant.attachments).toEqual([])
    expect(assistant.error).toMatch(/Only the owner can send files/)
  })

  it('files dropped anywhere on the assistant wait in the composer', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    assistant.status = { enabled: true, can_attach: true }
    mounted = mountInLayer()
    const files = [
      shot('pedido.png'),
      new File(['%PDF'], 'factura.pdf', { type: 'application/pdf' }),
    ]

    fire(mounted.log, 'dragenter', { files })
    await nextTick()
    expect(
      mounted.el.querySelector('[data-testid="assistant-drop"]'),
    ).not.toBeNull()
    expect(fire(mounted.log, 'dragover', { files }).defaultPrevented).toBe(true)

    const drop = fire(mounted.log, 'drop', { files })
    await nextTick()

    expect(drop.defaultPrevented).toBe(true)
    expect(assistant.attachments.map((f) => f.name)).toEqual([
      'pedido.png',
      'factura.pdf',
    ])
    expect(
      mounted.el.querySelector('[data-testid="assistant-drop"]'),
    ).toBeNull()
  })

  it('a drag that leaves takes its promise with it', async () => {
    assistant.status = { enabled: true, can_attach: true }
    mounted = mountInLayer()
    const files = [shot()]
    fire(mounted.log, 'dragenter', { files })
    fire(mounted.el, 'dragenter', { files })
    fire(mounted.log, 'dragleave', { files })
    await nextTick()
    expect(
      mounted.el.querySelector('[data-testid="assistant-drop"]'),
    ).not.toBeNull()
    fire(mounted.el, 'dragleave', { files })
    await nextTick()
    expect(
      mounted.el.querySelector('[data-testid="assistant-drop"]'),
    ).toBeNull()
  })

  it('a drop from someone without the clip makes no promise and says why', async () => {
    assistant.status = { enabled: true, can_attach: false }
    mounted = mountInLayer()
    const files = [shot()]
    fire(mounted.log, 'dragenter', { files })
    await nextTick()
    expect(
      mounted.el.querySelector('[data-testid="assistant-drop"]'),
    ).toBeNull()

    expect(fire(mounted.log, 'drop', { files }).defaultPrevented).toBe(true)
    expect(assistant.attachments).toEqual([])
    expect(assistant.error).toMatch(/Only the owner can send files/)
  })

  it('sends the picked files with the note in one message and clears the composer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_, init) => {
        const name = init.body.get('file').name
        return {
          ok: true,
          json: async () => ({
            message: { name: `F-${name}`, file_url: `/private/files/${name}` },
          }),
        }
      }),
    )
    assistant.status = { enabled: true, can_attach: true }
    mounted = mount()
    attachFiles([
      new File(['<cfdi/>'], 'factura.xml', { type: 'text/xml' }),
      new File(['x'], 'ticket.jpg', { type: 'image/jpeg' }),
    ])
    assistant.draft = 'Regístrala como gasto'
    await nextTick()

    mounted.el.querySelector('[data-testid="assistant-send"]').click()
    await flush()
    await flush()

    expect(fetch).toHaveBeenCalledTimes(2)
    const says = mocks.call.mock.calls.filter(([method]) => method === SAY)
    expect(says).toHaveLength(1)
    expect(says[0][1].text).toBe('Regístrala como gasto')
    expect(JSON.parse(says[0][1].attachments).map((f) => f.file_id)).toEqual([
      'F-factura.xml',
      'F-ticket.jpg',
    ])
    expect(assistant.draft).toBe('')
    expect(assistant.attachments).toEqual([])
  })
})
