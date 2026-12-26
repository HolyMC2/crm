/* eslint-disable vue/one-component-per-file -- Test-local UI boundary doubles. */
// A chat reads as WhatsApp's: its words by WhatsApp's rules (and none of them
// lost), its days and runs, a bubble without photo or name, and a field whose
// round button records or sends. What is written for the team never waits in the
// field that answers the customer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive, ref } from 'vue'

const api = vi.hoisted(() => ({ me: 'karla@doco.mx' }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Button',
    'Dialog',
    'Dropdown',
    'TextInput',
    'Textarea',
    'Tooltip',
    'call',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getConfig',
    'setConfig',
    'toast',
  ])),
  call: vi.fn(async () => null),
  createResource: () => ({
    data: null,
    loading: false,
    fetch: vi.fn(),
    reload: vi.fn(),
    submit: vi.fn(),
  }),
}))
vi.mock('@/stores/users', () => ({
  usersStore: () => ({
    users: { data: null },
    getUser: (name) =>
      ({
        'karla@doco.mx': { name: 'karla@doco.mx', full_name: 'Karla Medina' },
        'luis@doco.mx': { name: 'luis@doco.mx', full_name: 'Luis Ontiveros' },
      })[name || api.me],
  }),
}))
vi.mock('@framework/ui', () => ({ useTelemetry: () => ({ capture() {} }) }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: {} }),
  useRouter: () => ({
    push() {},
    back() {},
    beforeEach: () => () => {},
    currentRoute: { value: { fullPath: '/', query: {} } },
  }),
}))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true), isNarrow: ref(true), isWide: ref(false) }
})
vi.mock('@/composables/muelleShell', async () => {
  const { ref } = await import('vue')
  return { shellBoot: ref({ locale: 'es-MX', time_zone: 'America/Mazatlan' }) }
})
vi.mock('@/composables/inbox', async () => {
  const { ref } = await import('vue')
  return {
    notifyTyping: () => {},
    aiEnabled: ref(true),
    composerDraft: ref(null),
    hasTaller: ref(false),
    tallerPhotosRequest: ref(null),
    threadTools: ref([]),
    openThreadTool: vi.fn(),
  }
})
vi.mock('@/utils/crmCapabilities', async () => {
  const { ref } = await import('vue')
  return { addonAvailable: ref(true) }
})
vi.mock('@/composables/outbox', async (importOriginal) => ({
  ...(await importOriginal()),
  loadOutboxSheet: vi.fn(async () => {}),
}))
vi.mock('@/components/IconPicker.vue', () => ({
  default: { render: () => null },
}))
import WhatsAppArea from '@/components/Activities/WhatsAppArea.vue'
import WhatsAppBox from '@/components/Activities/WhatsAppBox.vue'
import ChatAttachSheet from '@/components/chat/ChatAttachSheet.vue'
import { chatDays, byDirection } from '@/utils/chatDays'
import { onlyEmoji, whatsappHtml, whatsappPlain } from '@/utils/whatsappText'
import { conversationKey, pendingSends } from '@/composables/threadSends'

const flush = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
const text = (html) => {
  const box = document.createElement('div')
  box.innerHTML = html
  return box.textContent
}

describe('whatsappHtml', () => {
  it('keeps an hour and a price that end in a full stop: they are not a list', () => {
    const says =
      'La fecha prometida es el jueves 24 de diciembre a las 11:00. Hoy abrimos hasta las 8 p. m.'
    expect(text(whatsappHtml(says))).toBe(says)
    expect(whatsappHtml('Queda en 850. Va?')).toBe('Queda en 850. Va?')
  })

  it('leaves a dash inside a sentence and an underscore inside a word alone', () => {
    for (const says of [
      'iPhone 13 - azul - 128 GB',
      'foto_del_equipo_final',
      '2*3*4 = 24',
      'entre ~5 y ~6',
    ])
      expect(whatsappHtml(says)).toBe(says)
  })

  it('reads WhatsApp’s own marks', () => {
    expect(whatsappHtml('Tu *Galaxy A31* está _lista_ ~mañana~ hoy')).toBe(
      'Tu <b>Galaxy A31</b> está <i>lista</i> <s>mañana</s> hoy',
    )
    expect(whatsappHtml('*a* *b*')).toBe('<b>a</b> <b>b</b>')
    expect(whatsappHtml('usa `*123#` y ```a\nb```')).toBe(
      'usa <code>*123#</code> y <code>a<br>b</code>',
    )
    expect(whatsappHtml('> dijo esto\nsí\n- uno\n* dos\n3. tres')).toBe(
      '<blockquote>dijo esto</blockquote>sí<br>• uno<br>• dos<br>3. tres',
    )
  })

  it('opens a link whole, its underscores and all, and drops what could run', () => {
    const html = whatsappHtml('Mira https://doco.mx/a_b_c?x=1. www.muelle.mx')
    const box = document.createElement('div')
    box.innerHTML = html
    const [one, two] = box.querySelectorAll('a')
    expect(one.getAttribute('href')).toBe('https://doco.mx/a_b_c?x=1')
    expect(one.getAttribute('target')).toBe('_blank')
    expect(one.getAttribute('rel')).toContain('noopener')
    expect(two.getAttribute('href')).toBe('https://www.muelle.mx')
    expect(box.textContent).toBe(
      'Mira https://doco.mx/a_b_c?x=1. www.muelle.mx',
    )
    expect(whatsappHtml('<img src=x onerror=alert(1)>hola')).not.toContain(
      'onerror',
    )
  })

  it('a channel without the marks keeps them as typed', () => {
    expect(whatsappHtml('*hola*\n- uno', { marks: false })).toBe(
      '*hola*<br>- uno',
    )
  })

  it('copies the words alone, and knows a message of emoji', () => {
    expect(whatsappPlain('Hola &amp; adiós\nsí')).toBe('Hola & adiós\nsí')
    expect([onlyEmoji('👍'), onlyEmoji('❤️ 🙏🏽'), onlyEmoji('👍 va')]).toEqual([
      true,
      true,
      false,
    ])
    expect(onlyEmoji('123')).toBe(false)
    expect(whatsappHtml(null)).toBe('')
  })
})

describe('chatDays', () => {
  it('splits a thread by day and marks who opens each run', () => {
    const m = (type, creation, more) => ({ type, creation, ...more })
    const days = chatDays([
      m('Incoming', '2026-12-23 17:18:00'),
      m('Incoming', '2026-12-23 17:18:40'),
      m('Outgoing', '2026-12-23 17:19:00'),
      m('Outgoing', '2026-12-24 08:05:00'),
      { _kind: 'comment', creation: '2026-12-24 08:06:00' },
      m('Outgoing', undefined),
    ])
    expect(days.map((d) => d.day)).toEqual(['2026-12-23', '2026-12-24'])
    expect(days.map((d) => d.items.map((i) => i.first))).toEqual([
      [true, false, true],
      [true, true, true],
    ])
  })

  it('puts Messenger’s instants on the shop’s day', () => {
    const days = chatDays(
      [
        // 23:30 of the 23rd in Mazatlán
        { direction: 'in', timestamp: '2026-12-24T06:30:00.000Z' },
        { direction: 'out', timestamp: '2026-12-24 09:00:00' },
      ],
      byDirection,
    )
    expect(days.map((d) => d.day)).toEqual(['2026-12-23', '2026-12-24'])
  })
})

let app, root
function mount(component, props) {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp(defineComponent({ setup: () => () => h(component, props) }))
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  return flush()
}
afterEach(() => {
  app?.unmount()
  root?.remove()
  app = root = null
  document.body.innerHTML = ''
})
const row = (name, type, message, more = {}) => ({
  name,
  type,
  message,
  creation: '2026-12-23 17:17:00',
  content_type: 'text',
  message_type: 'Manual',
  status: type === 'Outgoing' ? 'read' : '',
  message_id: `wamid.${name}`,
  ...more,
})

describe('the thread', () => {
  const metas = () =>
    [...root.querySelectorAll('[data-testid="chat-meta"]')].map((el) =>
      el.textContent.replace(/\s+/g, ' ').trim(),
    )

  it('has no photo or name beside a message; a teammate’s name opens their run, mine never shows', async () => {
    await mount(WhatsAppArea, {
      modelValue: { reload() {} },
      messages: [
        row('W1', 'Incoming', 'Precio?', { from_name: 'Andrés' }),
        row('W2', 'Outgoing', '800', { doco_actor_user: 'luis@doco.mx' }),
        row('W3', 'Outgoing', 'hay', { doco_actor_user: 'luis@doco.mx' }),
        row('W4', 'Incoming', 'Va'),
        row('W5', 'Outgoing', 'Te la aparto', { doco_actor_user: api.me }),
      ],
    })
    expect(root.querySelector('[id^="W"] img')).toBeNull()
    expect(root.textContent).not.toContain('Andrés')
    const said = metas()
    expect(said[1]).toMatch(/^Luis ?5:17/)
    expect(said[2]).toMatch(/^5:17/)
    expect(said[4]).toMatch(/^5:17/)
    // the hour alone: the day is on its pill
    expect(said.join(' ')).not.toMatch(/dic/)
    expect(root.querySelectorAll('[data-testid="chat-day"]')).toHaveLength(1)
    expect(
      [...root.querySelectorAll('.chat-bubble')].map((b) =>
        b.hasAttribute('data-first'),
      ),
    ).toEqual([true, true, false, true, true])
  })

  it('says in sight why a message did not arrive, and names what only WhatsApp shows', async () => {
    await mount(WhatsAppArea, {
      modelValue: { reload() {} },
      messages: [
        row('W1', 'Outgoing', 'Hola', {
          status: 'failed',
          failure_reason: '131047 · Re-engagement message',
        }),
        row('W2', 'Incoming', '', { content_type: 'location' }),
      ],
    })
    expect(
      root.querySelector('[data-testid="send-refused"]').textContent,
    ).toContain('131047')
    expect(root.textContent).toContain('Este mensaje solo se ve en WhatsApp')
  })
})

describe('the composer', () => {
  const doc = reactive({ name: 'DEAL-1', mobile_no: '521555' })
  const box = () => root.querySelector('textarea')
  const round = () => root.querySelector('[data-testid="composer-send"]')
  const write = async (words) => {
    box().value = words
    box().dispatchEvent(new Event('input'))
    await nextTick()
  }
  beforeEach(() => {
    vi.stubGlobal(
      'MediaRecorder',
      class {
        static isTypeSupported = (m) => m === 'audio/mp4'
      },
    )
  })
  afterEach(() => vi.unstubAllGlobals())
  const open = (props = {}) =>
    mount(WhatsAppBox, {
      doctype: 'CRM Deal',
      modelValue: doc,
      whatsapp: reactive({ reload() {}, attach: '', content_type: 'text' }),
      reply: {},
      ...props,
    })

  it('records with nothing written and sends once there is', async () => {
    await open()
    expect(round().getAttribute('aria-label')).toBe('Grabar nota de voz')
    await write('Hola')
    expect(round().getAttribute('aria-label')).toBe('Enviar')
    round().click()
    await nextTick()
    expect(
      pendingSends(conversationKey('CRM Deal', 'DEAL-1')).map((b) => b.message),
    ).toEqual(['Hola'])
    expect(box().value).toBe('')
  })

  it('a second tap on «Enviar» does not start a recording', async () => {
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [] }))
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    await open()
    await write('Hola')
    round().click()
    await nextTick()
    round().click()
    await flush()
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  it('a note’s words never stay in the field that answers the customer', async () => {
    const { isMobile } = await import('@/composables/breakpoint')
    isMobile.value = false
    try {
      await open()
      await write('Ya está lista')
      root.querySelector('[data-testid="composer-note"]').click()
      await nextTick()
      expect(box().value).toBe('')
      await write('Es muy regateador')
      root.querySelector('[data-testid="composer-to-reply"]').click()
      await nextTick()
      expect(box().value).toBe('Ya está lista')
    } finally {
      isMobile.value = true
    }
  })

  it('has one star, and it says each thing Muelle can do here', async () => {
    const inbox = await import('@/composables/inbox')
    inbox.threadTools.value = [
      { key: 'resumir', label: 'Resumir el chat', icon: 'lucide-align-left' },
      {
        key: 'pedir:cotizar',
        label: 'Cotizar lo que pide',
        icon: 'lucide-receipt',
        does: true,
      },
    ]
    try {
      await open()
      expect(root.querySelectorAll('.lucide-sparkles')).toHaveLength(1)
      root.querySelector('[data-testid="chat-muelle"]').click()
      await flush()
      const sheet = document.querySelector('[data-ui-sheet]')
      expect(
        [...sheet.querySelectorAll('section')].map((g) => [
          g.getAttribute('aria-label'),
          ...[...g.querySelectorAll('button')].map((b) => b.textContent.trim()),
        ]),
      ).toEqual([
        ['Este chat', 'Sugerir respuestas cortas', 'Resumir el chat'],
        ['Que Muelle lo haga', 'Cotizar lo que pide'],
      ])
      sheet.querySelectorAll('section button')[2].click()
      await vi.waitFor(() =>
        expect(inbox.openThreadTool).toHaveBeenCalledWith('pedir:cotizar'),
      )
    } finally {
      inbox.threadTools.value = []
    }
  })

  it('past WhatsApp’s 24 h it says so and opens the templates; inside them it says nothing', async () => {
    const at = (hours) => {
      const d = new Date(Date.now() - hours * 3600e3)
      const p = (n) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:00`
    }
    const says = (hours, from = '521555') => ({
      whatsapp: reactive({
        reload() {},
        attach: '',
        content_type: 'text',
        data: [{ type: 'Incoming', from, creation: at(hours) }],
      }),
    })
    const picked = vi.fn()
    await open({ ...says(30), onOpenTemplates: picked })
    expect(
      root.querySelector('[data-testid="composer-window"]').textContent,
    ).toContain('24 h')
    root.querySelector('[data-testid="composer-window-template"]').click()
    expect(picked).toHaveBeenCalledOnce()
    app.unmount()
    await open(says(2))
    expect(root.querySelector('[data-testid="composer-window"]')).toBeNull()
  })

  it('offers no team note where there is no record to keep it', async () => {
    const { isMobile } = await import('@/composables/breakpoint')
    isMobile.value = false
    try {
      await open({ doctype: '', replyOnly: true })
      expect(root.querySelector('[data-testid="composer-note"]')).toBeNull()
    } finally {
      isMobile.value = true
    }
  })
})

describe('the phone’s «Adjuntar»', () => {
  async function sheetWith(options) {
    const told = []
    const isOpen = ref(true)
    root = document.createElement('div')
    document.body.append(root)
    app = createApp(
      defineComponent({
        setup: () => () =>
          h(ChatAttachSheet, {
            open: isOpen.value,
            'onUpdate:open': (v) => (
              told.push(`open ${v}`), (isOpen.value = v)
            ),
            options: options(told),
          }),
      }),
    )
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
    const tile = (name) =>
      [...document.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === name)
        .click()
    return { told, tile }
  }

  it('opens the browser’s picker inside the tap', async () => {
    const { told, tile } = await sheetWith((told) => [
      {
        label: 'Cámara',
        icon: 'lucide-camera',
        file: true,
        onClick: () => told.push('camera'),
      },
    ])
    tile('Cámara')
    expect(told).toEqual(['camera', 'open false'])
  })

  it('what takes the field or opens over it waits for the sheet to go', async () => {
    const { told, tile } = await sheetWith((told) => [
      {
        label: 'Respuestas',
        icon: 'lucide-message-square-text',
        onClick: () => told.push('replies'),
      },
    ])
    tile('Respuestas')
    expect(told).toEqual(['open false'])
    await vi.waitFor(() => expect(told).toEqual(['open false', 'replies']))
  })
})
