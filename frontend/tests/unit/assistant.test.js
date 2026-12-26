import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  chipsFor,
  firstRecordLink,
  inlineParts,
  looksLikeQuestion,
  mergeHistory,
  newClientId,
  normalizeRow,
  proseBlocks,
  proseOf,
  questionText,
  shellPathFor,
  splitButtons,
  textParts,
  visibleMessages,
  withoutLink,
} from '@/components/assistant/assistantText'
import {
  _resetAssistant,
  assistant,
  attachFiles,
  attachmentsPreparing,
  choose,
  loadHistory,
  onMessage,
  openAssistant,
  prefetchHistory,
  removeAttachment,
  screenContext,
  send,
  SILENCE_MS,
  tap,
  useAssistantContext,
} from '@/components/assistant/useAssistant'
import { readCachedList, writeCachedList } from '@/utils/listCache'
import { createAssistantProvider } from '@/components/assistant/assistantPalette'
import ActionCard from '@/components/assistant/ActionCard.vue'
import AssistantLog from '@/components/assistant/AssistantLog.vue'
import SuggestionLine from '@/components/assistant/SuggestionLine.vue'
import AssistantSheet from '@/components/assistant/AssistantSheet.vue'
import {
  chartOf,
  chartProps,
  formatLabel,
  formatValue,
  tableOf,
} from '@/components/assistant/assistantChart'
import {
  ASSISTANT_FILE_ACCEPT,
  DEFAULT_MAX_UPLOAD,
  fileKind,
  maxUpload,
} from '@/components/assistant/assistantFiles'
import {
  recordedName,
  recordedSize,
  recordingType,
  videoBits,
  VideoNotPrepared,
} from '@/components/assistant/assistantVideo'
import AgentActionSummary from '@/components/doco/inbox/AgentActionSummary.vue'
import {
  agentReason,
  consultaReason,
  holdDone,
  holdLines,
  isHold,
  linkLine,
} from '@/components/doco/inbox/agentDraft'
import { useStubs } from './helpers/mockSwitch.js'

const mocks = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      assistant: () => ({
        call: mocks.call,
        BottomSheet: { render: () => null },
      }),
      assistantChart: () => ({ call: mocks.call }),
      assistantMedia: () => ({ call: mocks2.call }),
    },
    importOriginal,
  ),
)

// The sheet's frame is S1's (tested there); here only its slots matter.
vi.mock('@/components/ui/BottomSheet.vue', () => ({
  default: {
    props: ['open', 'fullscreen'],
    setup:
      (props, { slots }) =>
      () =>
        h(
          'div',
          {
            'data-testid': 'sheet-frame',
            'data-fullscreen': props.fullscreen || undefined,
          },
          [slots.header?.(), slots.default?.(), slots.footer?.()],
        ),
  },
}))

// echarts does not draw in jsdom: each chart prints what it was asked to draw.
vi.mock('frappe-ui/charts', () => {
  const stub = (name) => ({
    props: [
      'data',
      'x',
      'y',
      'category',
      'value',
      'title',
      'subtitle',
      'stacked',
    ],
    setup: (props) => () =>
      h('div', {
        'data-chart': name,
        'data-title': props.title,
        'data-points': props.data?.length,
        'data-stacked': props.stacked ? '1' : undefined,
      }),
  })
  return {
    BarChart: stub('bar'),
    DonutChart: stub('donut'),
    LineChart: stub('line'),
  }
})

const mocks2 = vi.hoisted(() => ({ call: vi.fn(), prepare: vi.fn() }))

vi.mock('@/components/assistant/assistantVideo', async (importOriginal) => ({
  ...(await importOriginal()),
  prepareVideo: mocks2.prepare,
}))

describe('assistant', () => {
  beforeAll(() => useStubs('assistant'))

  const API = 'doco.docoutils.assistant.shell_api'

  const staff = { enabled: true, role: 'staff', chat_id: 'desk:ana@tienda.mx' }

  function answer(method, args) {
    if (method === `${API}.status`) return Promise.resolve(staff)
    if (method === `${API}.history`) return Promise.resolve([])
    return Promise.resolve({ ok: true })
  }

  beforeEach(() => {
    _resetAssistant()
    mocks.call.mockReset()
    mocks.call.mockImplementation(answer)
    sessionStorage.clear()
  })

  function mount(component, props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
    })
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(el)
    return { el, app }
  }

  describe('what a reply says', () => {
    it('turns run approvals into cards with their line, and keeps choices apart', () => {
      const message = {
        text: '⏸ El agente propone y espera tu decisión:\n1. Crear Seguimiento para AARON mañana 10:00\nAl aprobar se guardan los cambios mostrados.',
        buttons: [
          [
            { text: '⚡ Aprobar 1', callback_data: 'agr:RUN-1:p1:a' },
            { text: '❌ Rechazar 1', callback_data: 'agr:RUN-1:p1:r' },
          ],
          [{ text: 'Ver más', callback_data: 'more:1' }],
        ],
      }
      const { cards, choices } = splitButtons(message)
      expect(cards).toEqual([
        {
          id: 'agr:RUN-1:p1:a',
          summary: 'Crear Seguimiento para AARON mañana 10:00',
          detail: null,
          confirm: 'agr:RUN-1:p1:a',
          change: 'agr:RUN-1:p1:r',
        },
      ])
      expect(choices).toEqual([{ label: 'Ver más', data: 'more:1' }])
      // the numbered line lives on the card only, and so does doco's frame
      expect(proseOf(message, cards)).toBe('')
      expect(
        proseOf(
          { ...message, text: `${message.text}\nLo ves en Pendientes.` },
          cards,
        ),
      ).toBe('Lo ves en Pendientes.')
    })

    it("puts an approval's indented detail on its card: what will change", () => {
      // doco action_cards.render_pending + collab_actions.preview (crear_pendiente)
      const message = {
        text: [
          '⏸ El agente propone y espera tu decisión:',
          '1. ✅ Pendiente personal',
          '   «Llamar a este cliente» sobre Customer S2c · para 2026-10-19 10:00',
          'Al aprobar se guardan los cambios mostrados.',
        ].join('\n'),
        buttons: [
          [
            { text: '⚡ Aprobar 1', callback_data: 'agr:RUN-2:p9:a' },
            { text: '❌ Rechazar 1', callback_data: 'agr:RUN-2:p9:r' },
          ],
        ],
      }
      const { cards } = splitButtons(message)
      expect(cards[0]).toMatchObject({
        summary: 'Pendiente personal',
        detail:
          '«Llamar a este cliente» sobre Customer S2c · para 2026-10-19 10:00',
      })
      // the card asks and saves: doco's frame around it is not repeated
      expect(proseOf(message, cards)).toBe('')
    })

    it('opens links of this site written as http:// behind the https proxy', () => {
      const host = globalThis.location.host
      expect(shellPathFor(`http://${host}/crm/pendientes/todo/q3f`)).toBe(
        '/pendientes/todo/q3f',
      )
    })

    it("joins a round finding's «Mañana» and «No me avises» to its card", () => {
      // doco assistant/ronda/entrega.with_cards + tarjetas.row_for
      const message = {
        text: [
          '☀️ Buenos días, Marco · lo de hoy (jue 26 nov)',
          'Hoy lo urgente es la tarjeta.',
          '',
          '1. El pago de AMEX ****1007 vence el 28 nov: $8,450.00',
          '   Corte del 16 nov: $8,450.00',
          '   Por qué: Si no se paga a tiempo, la tarjeta cobra intereses.',
          '   Al tocar «Anotar el pago»: Te deja un pendiente.',
          '',
          '2. 3 movimientos del banco sin explicar ($1,200.00)',
          '   El más viejo es del 20 nov (6 días)',
        ].join('\n'),
        buttons: [
          [
            { text: '⚡ Anotar el pago 1', callback_data: 'agr:AGR-1:p1:a' },
            { text: '⏰ Mañana 1', callback_data: 'rda:m:HLZ-1' },
            { text: '🔕 No me avises 1', callback_data: 'rda:n:HLZ-1' },
          ],
          [
            { text: '👍 Ya lo vi 2', callback_data: 'rda:v:HLZ-2' },
            { text: '⏰ Mañana 2', callback_data: 'rda:m:HLZ-2' },
            { text: '🔕 No me avises 2', callback_data: 'rda:n:HLZ-2' },
          ],
        ],
      }
      const { cards, choices } = splitButtons(message)
      expect(choices).toEqual([])
      expect(
        cards.map((c) => [
          c.summary,
          c.confirm,
          c.later,
          c.mute,
          c.confirmLabel,
        ]),
      ).toEqual([
        [
          'El pago de AMEX ****1007 vence el 28 nov: $8,450.00',
          'agr:AGR-1:p1:a',
          'rda:m:HLZ-1',
          'rda:n:HLZ-1',
          'Anotar el pago',
        ],
        [
          '3 movimientos del banco sin explicar ($1,200.00)',
          'rda:v:HLZ-2',
          'rda:m:HLZ-2',
          'rda:n:HLZ-2',
          'Ya lo vi',
        ],
      ])
      expect(cards[0].detail).toContain('Por qué: Si no se paga a tiempo')
      // the cards carry their lines: the prose keeps the greeting and the judgment
      expect(proseOf(message, cards)).toBe(
        'Buenos días, Marco · lo de hoy (jue 26 nov)\nHoy lo urgente es la tarjeta.',
      )
    })

    it('a finding offers its own taps: take it, approve and discard a draft, start a restocking', () => {
      const { cards } = splitButtons({
        text: [
          '1. Cliente 1 espera respuesta desde hace 50 min',
          '   La meta de la bandeja es contestar en 15 min',
          '2. El acuse para Ana espera aprobación desde hace 2 h',
          '3. Faltan 17 de Distribuidora A · lista del 10 nov (25 d)',
        ].join('\n'),
        buttons: [
          [
            { text: '⚡ Tomarla 1', callback_data: 'rda:t:HLZ-1' },
            { text: '⏰ Mañana 1', callback_data: 'rda:m:HLZ-1' },
            { text: '🔕 No me avises 1', callback_data: 'rda:n:HLZ-1' },
          ],
          [
            { text: '⚡ Aprobar y enviar 2', callback_data: 'rda:a:HLZ-2' },
            { text: '✖ Descartar 2', callback_data: 'rda:d:HLZ-2' },
            { text: '⏰ Mañana 2', callback_data: 'rda:m:HLZ-2' },
            { text: '🔕 No me avises 2', callback_data: 'rda:n:HLZ-2' },
          ],
          [
            { text: '▶ Empezar 3', callback_data: 'rda:e:HLZ-3' },
            { text: '⏰ Mañana 3', callback_data: 'rda:m:HLZ-3' },
            { text: '🔕 No me avises 3', callback_data: 'rda:n:HLZ-3' },
          ],
        ],
      })
      expect(
        cards.map((c) => [
          c.confirm,
          c.confirmLabel,
          c.discard,
          c.discardLabel,
        ]),
      ).toEqual([
        ['rda:t:HLZ-1', 'Tomarla', null, null],
        ['rda:a:HLZ-2', 'Aprobar y enviar', 'rda:d:HLZ-2', 'Descartar'],
        ['rda:e:HLZ-3', 'Empezar', null, null],
      ])
    })

    it('reads a parked proposal (act:) as a card with its own label', () => {
      const { cards } = splitButtons({
        text: 'Listo',
        buttons: [
          [
            {
              text: '⚡ Registrar la luz · $450.00',
              callback_data: 'act:cabc',
            },
          ],
        ],
      })
      expect(cards[0]).toMatchObject({
        summary: 'Registrar la luz · $450.00',
        confirm: 'act:cabc',
        change: null,
      })
    })

    it('opens Desk links of shell records in the shell, never a Desk dead end', () => {
      expect(shellPathFor('/app/contact/CONT-0001')).toBe(
        '/contactos/contact/CONT-0001',
      )
      expect(shellPathFor('https://muelle.invalid/app/todo/abc')).toBe(
        '/pendientes/todo/abc',
      )
      expect(shellPathFor('/app/crm-deal/CRM-DEAL-1')).toBe('/deal/CRM-DEAL-1')
      expect(shellPathFor('/crm/hoy')).toBe('/hoy')
      expect(shellPathFor('/app/journal-entry/JE-1')).toBeNull()
      expect(shellPathFor('https://evil.example/app/contact/x')).toBeNull()
      const parts = textParts('Listo: /app/todo/T-9. Gracias')
      expect(parts).toEqual([
        { text: 'Listo: ' },
        {
          href: '/app/todo/T-9',
          label: '/app/todo/T-9',
          to: '/pendientes/todo/T-9',
        },
        { text: '. Gracias' },
      ])
    })

    it('reads a Markdown link as one link named by its text, no brackets left', () => {
      expect(
        textParts(
          '[CRM-DEAL-2026-00694](/app/crm-deal/CRM-DEAL-2026-00694) — aesebaa',
        ),
      ).toEqual([
        {
          href: '/app/crm-deal/CRM-DEAL-2026-00694',
          label: 'CRM-DEAL-2026-00694',
          named: true,
          to: '/deal/CRM-DEAL-2026-00694',
        },
        { text: ' — aesebaa' },
      ])
      expect(
        textParts(
          '- [ACC-JV-2026-00032](https://muelle.invalid/app/journal-entry/ACC-JV-2026-00032) · Renta',
        ),
      ).toEqual([
        { text: '- ' },
        {
          href: 'https://muelle.invalid/app/journal-entry/ACC-JV-2026-00032',
          label: 'ACC-JV-2026-00032',
          named: true,
        },
        { text: ' · Renta' },
      ])
      // bold around the link keeps the link
      expect(inlineParts('**[T-9](/app/todo/T-9)** listo')[0]).toMatchObject({
        label: 'T-9',
        to: '/pendientes/todo/T-9',
      })
      expect(firstRecordLink('Quedó: [T-9](/app/todo/T-9).')?.to).toBe(
        '/pendientes/todo/T-9',
      )
    })

    it('offers the chips of the screen', () => {
      expect(
        chipsFor({ doctype: 'Contact', name: 'C1' }).map((c) => c.label),
      ).toEqual([
        'Summary',
        'What do they owe?',
        'Schedule a follow-up',
        'Draft a message',
      ])
      expect(chipsFor({ route: '/crm/hoy' }).map((c) => c.label)).toEqual([
        'What do I do first?',
      ])
      expect(
        chipsFor({ route: '/crm/contactos', doctype: 'Contact' })[0].fill,
      ).toBe(true)
      expect(chipsFor({ route: '/crm/agenda' })).toEqual([])
    })

    it('offers the record chips that fit its doctype', () => {
      const labels = (doctype) =>
        chipsFor({ doctype, name: 'X1' }).map((c) => c.label)
      // a pendiente owes nothing and gets no message (SHELL-S2c walk)
      expect(labels('ToDo')).toEqual(['Summary'])
      expect(labels('CRM Task')).toEqual(['Summary'])
      expect(labels('Item')).toEqual(['Summary'])
      expect(labels('Sales Invoice')).toEqual([
        'Summary',
        'Schedule a follow-up',
      ])
      expect(labels('Supplier')).toEqual([
        'Summary',
        'Schedule a follow-up',
        'Draft a message',
      ])
      expect(chipsFor({ doctype: 'Supplier', name: 'S1' }).at(-1).prompt).toBe(
        'Draft a message for this contact.',
      )
      expect(chipsFor({ doctype: 'Customer', name: 'C1' }).at(-1).prompt).toBe(
        'Draft a message for this customer.',
      )
    })

    it('a receipt says «Abrir» once: the reply drops the link its card opens', () => {
      const href = 'http://lab.test/app/todo/T-9'
      expect(
        withoutLink(`Pendiente creado · para el 19 oct.\n${href}`, href),
      ).toBe('Pendiente creado · para el 19 oct.')
      expect(withoutLink(`Listo, quedó guardado. ${href}.`, href)).toBe(
        'Listo, quedó guardado.',
      )
      expect(
        withoutLink(`Ábrelo aquí: [Abrir](${href})\nAlgo más.`, href),
      ).toBe('Ábrelo aquí\nAlgo más.')
      expect(withoutLink('Sin liga.', href)).toBe('Sin liga.')
    })

    it('knows a question from a search', () => {
      for (const q of [
        '¿Cuánto me debe Aaron?',
        'que hago primero',
        '?ventas de hoy',
        'muéstrame lo que vence esta semana por favor',
      ])
        expect(looksLikeQuestion(q)).toBe(true)
      for (const q of ['aaron', 'PUR-ORD-0001', '6671234567', ''])
        expect(looksLikeQuestion(q)).toBe(false)
      expect(questionText('?ventas de hoy')).toBe('ventas de hoy')
    })

    it('marks an answer doco cannot replay as an earlier answer', () => {
      const stale = normalizeRow({
        kind: 'bot',
        mid: 'm1',
        message:
          'Este resultado necesita una consulta nueva con tu acceso actual. Tu mensaje y borrador se conservan.',
      })
      expect(stale.stale).toBe(true)
      expect(
        normalizeRow({ kind: 'bot', mid: 'm2', message: 'Hola' }).stale,
      ).toBe(false)
      expect(
        normalizeRow({
          kind: 'user',
          message: 'Este resultado necesita una consulta nueva',
        }).stale,
      ).toBe(false)
    })

    it('reads a model outage as one line, with the raw provider error too', () => {
      const row = (message) => normalizeRow({ kind: 'bot', mid: 'x', message })
      expect(
        row(
          '⚠️ El asistente inteligente no está disponible en este momento por un problema del servicio de IA; ya avisamos a Muelle.',
        ).down,
      ).toBe(true)
      expect(
        row(
          'No pude completar la consulta: LLM provider unavailable: provider=openai_compat, status=None, request_id=None.',
        ).down,
      ).toBe(true)
      expect(row('Tienes 3 pendientes.').down).toBe(false)
    })

    it("reads the model's Markdown as bold, lists and tables, not asterisks and pipes", () => {
      expect(inlineParts('Vence **hoy**: $1,500')).toEqual([
        { text: 'Vence ' },
        { text: 'hoy', strong: true },
        { text: ': $1,500' },
      ])
      expect(inlineParts('2 ** 3 y **')).toEqual([{ text: '2 ** 3 y **' }])
      expect(inlineParts('lo puso como *Refacciones S26*, pero 2*3*4')).toEqual(
        [
          { text: 'lo puso como ' },
          { text: 'Refacciones S26', em: true },
          { text: ', pero 2*3*4' },
        ],
      )
      const blocks = proseBlocks(
        [
          '### Pagos vencidos',
          'Lo primero:',
          '1. **XMovil:** $9,969',
          '- Refacciones: $1,500',
          '',
          '| Cotización | Total |',
          '|---|---:|',
          '| SAL-QTN-6 | $1,100 |',
          '| SAL-QTN-5 | $1,850 |',
          'Dime cuál.',
        ].join('\n'),
      )
      expect(blocks.map((b) => b.type)).toEqual([
        'h',
        'p',
        'li',
        'li',
        'table',
        'p',
      ])
      expect(blocks[2]).toEqual({
        type: 'li',
        marker: '1.',
        nested: false,
        parts: [{ text: 'XMovil:', strong: true }, { text: ' $9,969' }],
      })
      expect(blocks[3].marker).toBe('•')
      expect(blocks[3].nested).toBe(false)
      expect(proseBlocks('2. ¿Cómo?\n   - Cita')[1]).toMatchObject({
        type: 'li',
        nested: true,
      })
      expect(blocks[4].head).toEqual([
        [{ text: 'Cotización' }],
        [{ text: 'Total' }],
      ])
      expect(blocks[4].rows).toEqual([
        [[{ text: 'SAL-QTN-6' }], [{ text: '$1,100' }]],
        [[{ text: 'SAL-QTN-5' }], [{ text: '$1,850' }]],
      ])
      // a Desk link without a shell screen reads as its record name
      expect(
        inlineParts('Ver http://x.invalid/desk/captura-contable/CAP-7'),
      ).toEqual([
        { text: 'Ver ' },
        {
          href: 'http://x.invalid/desk/captura-contable/CAP-7',
          label: 'CAP-7',
        },
      ])
      // another page of the site reads «Abrir», another site its name
      expect(textParts('Lista completa: /app/primeros-pasos')[1]).toEqual({
        href: '/app/primeros-pasos',
        label: 'Open',
      })
      expect(
        textParts('Detalle: https://www.sat.gob.mx/tramites/factura?x=1')[1],
      ).toEqual({
        href: 'https://www.sat.gob.mx/tramites/factura?x=1',
        label: 'sat.gob.mx',
      })
    })

    it('drops an outage line once a later answer came, with its question', () => {
      const row = (kind, message, mid) => normalizeRow({ kind, message, mid })
      const down =
        'El asistente inteligente no está disponible en este momento.'
      const old = [
        row('user', '¿Facturas del RFC?', 'u1'),
        row('bot', down, 'b1'),
        row('user', '¿Qué hago primero hoy?', 'u2'),
        row('bot', 'Consultando…', 'p2'),
        row('bot', 'Lo primero: cobrar.', 'b2'),
      ]
      expect(visibleMessages(old).map((m) => m.id)).toEqual(['u2', 'b2'])
      const now = [row('user', 'Hola', 'u3'), row('bot', down, 'b3')]
      expect(visibleMessages(now).map((m) => m.id)).toEqual(['u3', 'b3'])
    })

    it('makes client ids api.say accepts', () => {
      expect(newClientId()).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
    })
  })

  describe('the conversation', () => {
    it('sends the screen with the question, then shows the reply in place', async () => {
      await openAssistant()
      assistant.context = {
        route: '/crm/contactos/contact/C1',
        doctype: 'Contact',
        name: 'C1',
        title: 'Aaron',
      }
      await send('¿Qué debe?')
      const say = mocks.call.mock.calls.find(([m]) => m === `${API}.say`)
      expect(say[1].text).toBe('¿Qué debe?')
      expect(JSON.parse(say[1].context)).toMatchObject({
        doctype: 'Contact',
        name: 'C1',
      })
      expect(say[1].client_id).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
      expect(assistant.thinking).toBe(true)

      onMessage({
        chat_id: staff.chat_id,
        mid: 'm1',
        text: 'Buscando en ventas…',
        buttons: [],
      })
      expect(assistant.thinking).toBe(true)
      expect(assistant.progress).toBe('Buscando en ventas…')
      onMessage({
        chat_id: staff.chat_id,
        mid: 'm1',
        edit: true,
        text: 'Le debe $775 desde marzo.',
        buttons: [],
      })
      expect(assistant.thinking).toBe(false)
      expect(assistant.messages.filter((m) => m.role === 'bot')).toHaveLength(1)
      expect(assistant.messages.at(-1).text).toBe('Le debe $775 desde marzo.')
      // another person's chat never lands here
      onMessage({ chat_id: 'desk:otro@tienda.mx', mid: 'x', text: 'no' })
      expect(assistant.messages.at(-1).text).toBe('Le debe $775 desde marzo.')
    })

    it('without the chip, only the route goes', async () => {
      await openAssistant()
      assistant.context = {
        route: '/crm/hoy',
        doctype: 'Contact',
        name: 'C1',
        title: 'x',
      }
      assistant.contextOn = false
      await send('hola')
      const say = mocks.call.mock.calls.find(([m]) => m === `${API}.say`)
      expect(JSON.parse(say[1].context)).toEqual({ route: '/crm/hoy' })
    })

    it('a confirmed card gets the next reply as its receipt', async () => {
      await openAssistant()
      await tap('agr:RUN-1:p1:a', 'agr:RUN-1:p1:a')
      expect(mocks.call).toHaveBeenCalledWith(`${API}.callback`, {
        data: 'agr:RUN-1:p1:a',
      })
      // an approval writes: «Aplicando…» until Muelle's reply about it
      expect(assistant.cards['agr:RUN-1:p1:a']).toBe('sending')
      // the agent's own words may come first; the card waits for the link
      onMessage({ chat_id: staff.chat_id, mid: 'n1', text: 'Quedó ligado.' })
      expect(assistant.cards['agr:RUN-1:p1:a']).toBe('confirmed')
      expect(assistant.awaitingReceipt).toBe('agr:RUN-1:p1:a')
      onMessage({
        chat_id: staff.chat_id,
        mid: 'r1',
        text: 'Listo: /app/todo/T-9',
      })
      expect(assistant.messages.at(-1).receiptOf).toBe('agr:RUN-1:p1:a')
      expect(assistant.awaitingReceipt).toBe(null)
      await tap('agr:RUN-1:p2:r', 'agr:RUN-1:p2:r')
      expect(assistant.cards['agr:RUN-1:p2:r']).toBe('changed')
    })

    it('a confirmed card whose write failed says it was not applied, not «Hecho»', async () => {
      await openAssistant()
      await tap('agr:RUN-2:p1:a', 'agr:RUN-2:p1:a')
      onMessage({
        chat_id: staff.chat_id,
        mid: 'f1',
        text: '⚠ No se aplicó: Falta la tienda o almacén.',
        receipt: 'failed',
      })
      expect(assistant.cards['agr:RUN-2:p1:a']).toBe('notApplied')
      expect(assistant.messages.at(-1).receiptOf).toBe('agr:RUN-2:p1:a')
      expect(assistant.awaitingReceipt).toBe(null)
      const { el } = mount(ActionCard, {
        card: { summary: 'Requisición', confirm: 'a' },
        state: 'notApplied',
      })
      await nextTick()
      expect(el.querySelector('[data-decide-guard]').textContent.trim()).toBe(
        'Not applied',
      )
      // the server already decided the card: no button to tap again
      expect(el.querySelector('[data-decide="yes"]')).toBeNull()
    })

    it('a reload of the history keeps the answers this page saw live', async () => {
      await openAssistant()
      onMessage({
        chat_id: staff.chat_id,
        mid: 'c1',
        text: '1. ✅ Pendiente personal',
        buttons: [[{ text: '⚡ Aprobar 1', callback_data: 'agr:R:p:a' }]],
      })
      mocks.call.mockImplementation((method) =>
        method === `${API}.history`
          ? Promise.resolve([
              {
                kind: 'bot',
                mid: 'c1',
                message:
                  'Este resultado necesita una consulta nueva con tu acceso actual.',
              },
            ])
          : answer(method),
      )
      const { loadHistory } = await import(
        '@/components/assistant/useAssistant'
      )
      await loadHistory()
      expect(assistant.messages).toHaveLength(1)
      expect(assistant.messages[0].buttons).toHaveLength(1)
      expect(assistant.messages[0].stale).toBeFalsy()
    })

    it('a reload keeps a live card the history leaves out, and its receipt', () => {
      const live = [
        { id: 'u1', mid: 'u1', role: 'user', text: 'Mañana a las 10' },
        {
          id: 'c1',
          mid: 'c1',
          role: 'bot',
          text: '1. Pendiente',
          buttons: [[{}]],
        },
        {
          id: 'r1',
          mid: 'r1',
          role: 'bot',
          text: 'Creado /app/todo/T',
          receiptOf: 'agr:R:p:a',
        },
      ]
      const rows = [
        { id: 'u1', mid: 'u1', role: 'user', text: 'Mañana a las 10' },
        { id: 'n1', mid: 'n1', role: 'bot', text: 'Listo, dejé el pendiente' },
        { id: 'r1', mid: 'r1', role: 'bot', text: 'Creado /app/todo/T' },
      ]
      const merged = mergeHistory(rows, live)
      expect(merged.map((m) => m.mid)).toEqual(['u1', 'c1', 'n1', 'r1'])
      expect(merged[3].receiptOf).toBe('agr:R:p:a')
    })

    it('a failed send says so and keeps the text', async () => {
      await openAssistant()
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.say`
          ? Promise.reject(
              Object.assign(
                new Error('El asistente está apagado en este sitio.'),
                { status: 417, exc_type: 'ValidationError' },
              ),
            )
          : answer(method, args),
      )
      await send('hola')
      expect(assistant.messages.at(-1)).toMatchObject({
        text: 'hola',
        failed: true,
      })
      expect(assistant.error).toBe('El asistente está apagado en este sitio.')
      expect(assistant.thinking).toBe(false)
    })

    it('does not open for someone without the assistant', async () => {
      mocks.call.mockResolvedValue({ enabled: false })
      expect(await openAssistant()).toBe(false)
      expect(assistant.open).toBe(false)
    })

    it('a page names its record; a page without one still gives its route', () => {
      const route = { fullPath: '/hoy' }
      expect(screenContext(route, 'Hoy')).toEqual({
        route: '/crm/hoy',
        doctype: '',
        name: '',
        title: 'Hoy',
        filters: {},
      })
      const remove = useAssistantContext(() => ({
        doctype: 'Contact',
        name: 'C1',
        title: 'Aaron',
        filters: { status: 'Abierto', x: 1 },
      }))
      expect(screenContext(route, 'Contactos')).toMatchObject({
        doctype: 'Contact',
        name: 'C1',
        title: 'Aaron',
        filters: { status: 'Abierto' },
      })
      remove()
      expect(screenContext(route, 'Hoy').doctype).toBe('')
    })

    it('a report on the screen goes with its rows, bounded; a bad kind sends none', () => {
      const route = { fullPath: '/equipo' }
      const rows = Array.from({ length: 40 }, (_, i) => ({
        persona: `P${i}`,
        listas: i,
      }))
      const remove = useAssistantContext(() => ({
        report: {
          kind: 'listas_por_tecnico',
          title: 'Listas por técnico',
          params: { desde: '2026-11-29', hasta: '2026-12-05' },
          rows,
        },
      }))
      const report = screenContext(route, 'Equipo').report
      expect(report).toMatchObject({
        kind: 'listas_por_tecnico',
        title: 'Listas por técnico',
        params: { desde: '2026-11-29', hasta: '2026-12-05' },
        detail: [],
      })
      expect(report.rows).toHaveLength(30)
      remove()
      const bad = useAssistantContext(() => ({
        report: { kind: 'Drop Table;' },
      }))
      expect(screenContext(route, 'Equipo').report).toBeUndefined()
      bad()
    })
  })

  describe('the palette door', () => {
    it('offers «Preguntar a Muelle» for a question, and nothing for a search', async () => {
      const provider = createAssistantProvider()
      const items = await provider.search({
        raw: '¿cuánto vendí hoy?',
        text: '¿cuánto vendí hoy?',
        kind: 'text',
        scope: 'all',
      })
      expect(items).toEqual([
        expect.objectContaining({
          group: 'acciones',
          action: 'assistant',
          args: { text: '¿cuánto vendí hoy?' },
        }),
      ])
      expect(
        await provider.search({
          raw: 'aaron',
          text: 'aaron',
          kind: 'text',
          scope: 'all',
        }),
      ).toEqual([])
    })

    it('stays silent for someone without the assistant', async () => {
      mocks.call.mockResolvedValue({ enabled: false })
      const provider = createAssistantProvider()
      expect(
        await provider.search({ raw: '¿qué hago?', text: '¿qué hago?' }),
      ).toEqual([])
    })
  })

  describe('the ⌘J door', () => {
    it("is the shell's: the sheet itself does not listen for ⌘J", async () => {
      const { app } = mount(AssistantSheet)
      await openAssistant()
      await nextTick()
      expect(assistant.open).toBe(true)
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'j',
          ctrlKey: true,
          bubbles: true,
        }),
      )
      await nextTick()
      // Only shellKeyboard's shellAssistant (MuelleShell) toggles it now.
      expect(assistant.open).toBe(true)
      app.unmount()
    })
  })

  describe('full screen', () => {
    it('the dock grows to the workspace, which goes back to the dock', async () => {
      const matchMedia = window.matchMedia
      window.matchMedia = (media) => ({
        media,
        matches: media === '(min-width: 1280px)',
        addEventListener() {},
        removeEventListener() {},
      })
      const { el, app } = mount(AssistantSheet)
      await openAssistant()
      await nextTick()
      expect(
        document.querySelector('[data-testid="assistant-dock"]'),
      ).not.toBeNull()
      expect(el.querySelector('[data-testid="sheet-frame"]')).toBeNull()

      document.querySelector('[data-testid="assistant-fullscreen"]').click()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-testid="assistant-workspace"]'),
        ).not.toBeNull(),
      )
      expect(assistant.full).toBe(true)
      expect(
        document.querySelector('[data-testid="assistant-dock"]'),
      ).toBeNull()
      // the phone's full-screen sheet is not used on a desktop
      expect(el.querySelector('[data-testid="sheet-frame"]')).toBeNull()
      document.querySelector('[data-testid="assistant-minimize"]').click()
      await nextTick()
      expect(
        document.querySelector('[data-testid="assistant-dock"]'),
      ).not.toBeNull()
      app.unmount()
      window.matchMedia = matchMedia
    })

    it('renders as a right-edge side sheet without scrim when canDock is false on desktop, and still maximizes', async () => {
      const matchMedia = window.matchMedia
      window.matchMedia = (media) => ({
        media,
        matches: media === '(min-width: 1280px)',
        addEventListener() {},
        removeEventListener() {},
      })
      const { el, app } = mount(AssistantSheet, { canDock: false })
      await openAssistant()
      await nextTick()
      const panel = document.querySelector('[data-testid="assistant-dock"]')
      expect(panel).not.toBeNull()
      expect(panel.hasAttribute('data-assistant-overlay')).toBe(true)
      expect(panel.hasAttribute('data-assistant-docked')).toBe(false)
      expect(panel.className).toContain('shadow-md')
      expect(panel.className).toContain('absolute')
      expect(panel.className).toContain('right-0')
      expect(el.querySelector('[data-testid="sheet-frame"]')).toBeNull()

      document.querySelector('[data-testid="assistant-fullscreen"]').click()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-testid="assistant-workspace"]'),
        ).not.toBeNull(),
      )
      document.querySelector('[data-testid="assistant-minimize"]').click()
      await nextTick()
      const back = document.querySelector('[data-testid="assistant-dock"]')
      expect(back?.hasAttribute('data-assistant-overlay')).toBe(true)
      app.unmount()
      window.matchMedia = matchMedia
    })
  })

  describe('cards and suggestions', () => {
    it('a card asks before it changes anything', async () => {
      const onConfirm = vi.fn()
      const card = {
        id: 'a',
        summary: 'Seguimiento mañana 10:00',
        confirm: 'a',
        change: 'r',
      }
      const onNo = vi.fn()
      const { el } = mount(ActionCard, { card, onConfirm, onNo })
      expect(el.textContent).toContain('Seguimiento mañana 10:00')
      el.querySelector('[data-decide="yes"]').click()
      expect(onConfirm).toHaveBeenCalledWith(card)
      // «No» declines; «Cambiar» (edit) is its own button
      el.querySelector('[data-decide="no"]').click()
      expect(onNo).toHaveBeenCalledWith(card)
      expect(el.querySelector('[data-decide="edit"]').textContent.trim()).toBe(
        'Change it',
      )
      const onNavigate = vi.fn()
      const receipt = mount(ActionCard, {
        card,
        state: 'confirmed',
        receipt: { to: '/pendientes/todo/T-9' },
        onNavigate,
      })
      await nextTick()
      expect(receipt.el.querySelector('[data-decide="yes"]')).toBeNull()
      receipt.el.querySelector('[data-decide="open"]').click()
      expect(onNavigate).toHaveBeenCalled()
    })

    it('a finding: its detail, its own tap, «Mañana» and «No me avises»', async () => {
      const onConfirm = vi.fn()
      const onLater = vi.fn()
      const onMute = vi.fn()
      const card = {
        id: 'agr:R:p1:a',
        summary: 'El pago de AMEX vence el 28 nov: $8,450.00',
        detail: 'Corte del 16 nov: $8,450.00\nPor qué: cobra intereses.',
        confirm: 'agr:R:p1:a',
        confirmLabel: 'Anotar el pago',
        change: null,
        later: 'rda:m:H',
        mute: 'rda:n:H',
        finding: true,
      }
      const { el } = mount(ActionCard, { card, onConfirm, onLater, onMute })
      await nextTick()
      expect(el.querySelector('[data-decide-why]').textContent).toContain(
        'Por qué: cobra intereses.',
      )
      el.querySelector('[data-decide="yes"]').click()
      expect(onConfirm).toHaveBeenCalledWith(card)
      expect(el.querySelector('[data-decide="yes"]').textContent).toContain(
        'Anotar el pago',
      )
      el.querySelector('[data-decide="later"]').click()
      el.querySelector('[data-decide="mute"]').click()
      expect([onLater.mock.calls.length, onMute.mock.calls.length]).toEqual([
        1, 1,
      ])
    })

    it('a card answers at the tap, before doco does', async () => {
      await openAssistant()
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.callback`
          ? new Promise(() => {})
          : answer(method, args),
      )
      onMessage({
        chat_id: staff.chat_id,
        mid: 'h1',
        text: 'Ana Ruiz no ha contestado la cotización de fundas',
        buttons: [
          [
            { text: '⚡ Tomarla', callback_data: 'rda:t:M5' },
            { text: '⏰ Mañana', callback_data: 'rda:m:M5' },
            { text: '🔕 No me avises', callback_data: 'rda:n:M5' },
          ],
        ],
      })
      const { el, app } = mount(AssistantLog, {})
      await nextTick()
      el.querySelector('[data-decide="later"]').click()
      await nextTick()
      expect(el.querySelector('[data-decide-card]').dataset.state).toBe('no')
      expect(el.textContent).toContain('Noted.')
      app.unmount()
    })

    it('callbacks go out one after another, in the order tapped', async () => {
      await openAssistant()
      const held = []
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.callback`
          ? new Promise((resolve) => held.push(() => resolve({ ok: true })))
          : answer(method, args),
      )
      const sent = () =>
        mocks.call.mock.calls
          .filter(([method]) => method === `${API}.callback`)
          .map(([, args]) => args.data)
      const later = tap('rda:m:M1', 'rda:t:M1')
      const mute = tap('rda:n:M2', 'rda:t:M2')
      // both cards say what doco will answer before it does
      expect(assistant.cards['rda:t:M1']).toBe('changed')
      expect(assistant.cards['rda:t:M2']).toBe('changed')
      await vi.waitFor(() => expect(sent()).toEqual(['rda:m:M1']))
      held.shift()()
      expect(await later).toBe(true)
      await vi.waitFor(() => expect(sent()).toEqual(['rda:m:M1', 'rda:n:M2']))
      held.shift()()
      expect(await mute).toBe(true)
    })

    it('a tap that may move money or reach someone shows «Aplicando…» until Muelle replies', async () => {
      await openAssistant()
      // «Aprobar y enviar» on a finding: a message goes to a customer
      await tap('rda:a:M3', 'rda:a:M3')
      expect(assistant.cards['rda:a:M3']).toBe('sending')
      onMessage({ chat_id: staff.chat_id, mid: 'p1', text: 'Enviando…' })
      expect(assistant.cards['rda:a:M3']).toBe('sending')
      onMessage({
        chat_id: staff.chat_id,
        mid: 'r1',
        text: '✅ «Ana Ruiz»: enviado.',
      })
      expect(assistant.cards['rda:a:M3']).toBe('changed')
      // a parked expense whose write failed never reads done
      await tap('act:c123', 'act:c123')
      expect(assistant.cards['act:c123']).toBe('sending')
      onMessage({
        chat_id: staff.chat_id,
        mid: 'r2',
        text: '⚠ No se aplicó: falta la cuenta.',
        receipt: 'failed',
      })
      expect(assistant.cards['act:c123']).toBe('notApplied')
    })

    it('a money or send tap whose answer was lost keeps «Aplicando…» until Muelle says what happened', async () => {
      await openAssistant()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const lost = () => Promise.reject(new Error('Failed to fetch'))
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.callback` ? lost() : answer(method, args),
      )
      // no answer, no status: doco may have the tap, so nothing says refused
      expect(await tap('agr:RUN-2:p1:a', 'agr:RUN-2:p1:a')).toBe(null)
      expect(assistant.cards['agr:RUN-2:p1:a']).toBe('sending')
      expect(assistant.error).toBe('')
      onMessage({ chat_id: staff.chat_id, mid: 'l1', text: 'Aplicando…' })
      expect(assistant.cards['agr:RUN-2:p1:a']).toBe('sending')
      onMessage({ chat_id: staff.chat_id, mid: 'l2', text: 'Quedó ligado.' })
      expect(assistant.cards['agr:RUN-2:p1:a']).toBe('confirmed')

      // the reply came while the socket was away: the history read settles it
      await tap('rda:a:M6', 'rda:a:M6')
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.history`
          ? Promise.resolve([
              { kind: 'bot', mid: 'l3', message: '✅ «Ana Ruiz»: enviado.' },
            ])
          : answer(method, args),
      )
      await loadHistory()
      expect(assistant.cards['rda:a:M6']).toBe('changed')

      // nothing ever came: the buttons come back, a tap again does nothing twice
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.callback` ? lost() : answer(method, args),
      )
      await tap('act:c124', 'act:c124')
      expect(assistant.cards['act:c124']).toBe('sending')
      await vi.advanceTimersByTimeAsync(SILENCE_MS)
      expect(assistant.cards['act:c124']).toBe('failed')
      expect(assistant.awaitingReceipt).toBe(null)
      // a 4xx is doco's reasoned no: refused at once
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.callback`
          ? Promise.reject(
              Object.assign(new Error('Esa propuesta ya no existe.'), {
                status: 417,
              }),
            )
          : answer(method, args),
      )
      expect(await tap('agr:RUN-3:p1:a', 'agr:RUN-3:p1:a')).toBe(false)
      expect(assistant.cards['agr:RUN-3:p1:a']).toBe('failed')
      vi.useRealTimers()
    })

    it("a reply that comes before the callback's own answer settles the card at once", async () => {
      await openAssistant()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let answerCallback
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.callback`
          ? new Promise((resolve) => (answerCallback = resolve))
          : answer(method, args),
      )
      const approved = tap('agr:RUN-4:p1:a', 'agr:RUN-4:p1:a')
      await vi.waitFor(() => expect(answerCallback).toBeTypeOf('function'))
      onMessage({
        chat_id: staff.chat_id,
        mid: 'q1',
        text: '✅ Listo: [Seguimiento SEG-0009](/app/crm-task/SEG-0009)',
      })
      answerCallback({ ok: true })
      expect(await approved).toBe(true)
      expect(assistant.cards['agr:RUN-4:p1:a']).toBe('confirmed')
      expect(assistant.messages.find((m) => m.mid === 'q1').receiptOf).toBe(
        'agr:RUN-4:p1:a',
      )
      expect(assistant.awaitingReceipt).toBe(null)
      // nothing left to wait for: no thinking line, no «taking longer»
      expect(assistant.thinking).toBe(false)
      await vi.advanceTimersByTimeAsync(SILENCE_MS)
      expect(assistant.error).toBe('')

      // a reply an earlier card on «Aplicando…» took is not this one's
      answerCallback = null
      const first = tap('rda:a:M7', 'rda:a:M7')
      await vi.waitFor(() => expect(answerCallback).toBeTypeOf('function'))
      answerCallback({ ok: true })
      await first
      expect(assistant.cards['rda:a:M7']).toBe('sending')
      answerCallback = null
      const second = tap('rda:p:M8', 'rda:p:M8')
      await vi.waitFor(() => expect(answerCallback).toBeTypeOf('function'))
      onMessage({ chat_id: staff.chat_id, mid: 'q2', text: '✅ Enviado.' })
      expect(assistant.cards['rda:a:M7']).toBe('changed')
      answerCallback({ ok: true })
      await second
      expect(assistant.cards['rda:p:M8']).toBe('sending')
      expect(assistant.thinking).toBe(true)
      onMessage({
        chat_id: staff.chat_id,
        mid: 'q3',
        text: '📎 Pedí el comprobante.',
      })
      expect(assistant.cards['rda:p:M8']).toBe('changed')
      vi.useRealTimers()
    })

    it("replies go to taps in order: one card's reply never settles another", async () => {
      await openAssistant()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const held = []
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.callback`
          ? new Promise((resolve) => held.push(() => resolve({ ok: true })))
          : answer(method, args),
      )
      onMessage({
        chat_id: staff.chat_id,
        mid: 'card-5',
        text: 'Dos propuestas',
        buttons: [
          [
            { text: 'Sí', callback_data: 'agr:RUN-5:p1:a' },
            { text: 'Sí', callback_data: 'agr:RUN-5:p2:a' },
          ],
        ],
      })
      // «Mañana» answers at the tap; «Sí» on another card waits for its own reply
      const later = tap('rda:m:M9', 'rda:t:M9')
      await vi.waitFor(() => expect(held).toHaveLength(1))
      held.shift()()
      expect(await later).toBe(true)
      const approved = tap('agr:RUN-5:p1:a', 'agr:RUN-5:p1:a')
      await vi.waitFor(() => expect(held).toHaveLength(1))
      // the first card's «Anotado» lands while the approval is on its way
      onMessage({
        chat_id: staff.chat_id,
        mid: 's1',
        text: '⏰ Te lo vuelvo a decir mañana a las 09:00: «Fundas».',
      })
      held.shift()()
      expect(await approved).toBe(true)
      expect(assistant.cards['agr:RUN-5:p1:a']).toBe('sending')
      expect(
        assistant.messages.find((m) => m.mid === 's1').receiptOf,
      ).toBeUndefined()
      expect(assistant.thinking).toBe(true)
      // a card repainted with its other proposals open is not the reply
      onMessage({
        chat_id: staff.chat_id,
        mid: 'card-5',
        edit: true,
        text: 'Una propuesta',
        buttons: [[{ text: 'Sí', callback_data: 'agr:RUN-5:p2:a' }]],
      })
      expect(assistant.cards['agr:RUN-5:p1:a']).toBe('sending')
      // its own receipt settles it
      onMessage({
        chat_id: staff.chat_id,
        mid: 's2',
        text: '✅ Listo: [Seguimiento SEG-0010](/app/crm-task/SEG-0010)',
      })
      expect(assistant.cards['agr:RUN-5:p1:a']).toBe('confirmed')
      expect(assistant.messages.find((m) => m.mid === 's2').receiptOf).toBe(
        'agr:RUN-5:p1:a',
      )
      expect(assistant.thinking).toBe(false)

      // two approvals in a row: each waits for its own receipt
      const one = tap('act:c201', 'act:c201')
      await vi.waitFor(() => expect(held).toHaveLength(1))
      held.shift()()
      await one
      const two = tap('act:c202', 'act:c202')
      await vi.waitFor(() => expect(held).toHaveLength(1))
      held.shift()()
      await two
      expect(assistant.cards['act:c201']).toBe('sending')
      expect(assistant.cards['act:c202']).toBe('sending')
      onMessage({
        chat_id: staff.chat_id,
        mid: 's3',
        text: '✅ Gasto registrado: [ACC-PAY-1](/app/payment-entry/ACC-PAY-1)',
      })
      expect(assistant.cards['act:c201']).toBe('confirmed')
      expect(assistant.cards['act:c202']).toBe('sending')
      expect(assistant.thinking).toBe(true)
      onMessage({
        chat_id: staff.chat_id,
        mid: 's4',
        text: '⚠ No se aplicó: falta la cuenta.',
        receipt: 'failed',
      })
      expect(assistant.cards['act:c202']).toBe('notApplied')
      vi.useRealTimers()
    })

    it('a reply that comes before a lost answer settles the card', async () => {
      await openAssistant()
      let lose
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.callback`
          ? new Promise((resolve, reject) => (lose = reject))
          : answer(method, args),
      )
      const approved = tap('agr:RUN-6:p1:a', 'agr:RUN-6:p1:a')
      await vi.waitFor(() => expect(lose).toBeTypeOf('function'))
      onMessage({
        chat_id: staff.chat_id,
        mid: 't1',
        text: '✅ Listo: [Seguimiento SEG-0011](/app/crm-task/SEG-0011)',
      })
      lose(new Error('Failed to fetch'))
      expect(await approved).toBe(true)
      expect(assistant.cards['agr:RUN-6:p1:a']).toBe('confirmed')
      expect(assistant.messages.find((m) => m.mid === 't1').receiptOf).toBe(
        'agr:RUN-6:p1:a',
      )
      expect(assistant.thinking).toBe(false)
    })

    it('a refused tap brings its buttons back with the reason', async () => {
      await openAssistant()
      let refuse
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.callback`
          ? new Promise((resolve, reject) => (refuse = reject))
          : answer(method, args),
      )
      const card = {
        id: 'rda:t:M4',
        summary: 'Ana Ruiz no ha contestado',
        confirm: 'rda:t:M4',
        confirmLabel: 'Tomarla',
        change: null,
        later: 'rda:m:M4',
        mute: 'rda:n:M4',
        finding: true,
      }
      const pending = tap(card.later, card.id)
      expect(assistant.cards[card.id]).toBe('changed')
      await vi.waitFor(() => expect(refuse).toBeTypeOf('function'))
      refuse(Object.assign(new Error('Ese aviso ya no está.'), { status: 417 }))
      expect(await pending).toBe(false)
      expect(assistant.cards[card.id]).toBe('failed')
      expect(assistant.error).toContain('Ese aviso ya no está.')
      const { el, app } = mount(ActionCard, { card, state: 'failed' })
      await nextTick()
      expect(el.querySelector('[data-decide="later"]').disabled).toBe(false)
      expect(el.querySelector('[role="alert"]').textContent).toContain(
        'It was not applied. Try again.',
      )
      app.unmount()
    })

    it('a receipt shows «Abrir» once, on its card; without the card the reply keeps it', async () => {
      const card = {
        role: 'bot',
        id: 'b1',
        text: 'El agente propone y espera tu decisión:\n1. Pendiente personal\n   «Llamar» · para 19 oct',
        buttons: [
          [
            { text: 'Aprobar 1', callback_data: 'agr:R:p1:a' },
            { text: 'Rechazar 1', callback_data: 'agr:R:p1:r' },
          ],
        ],
      }
      const receipt = {
        role: 'bot',
        id: 'b2',
        text: 'Pendiente personal creado · para el 19 oct.\n/app/todo/T-9',
        receiptOf: 'agr:R:p1:a',
      }
      assistant.messages = [card, receipt]
      assistant.cards = { 'agr:R:p1:a': 'confirmed' }
      const { el, app } = mount(AssistantLog, {})
      await nextTick()
      const opens = () =>
        [...el.querySelectorAll('a, button')].filter((a) =>
          ['Open', 'Open it'].includes(a.textContent.trim()),
        )
      expect(opens()).toHaveLength(1)
      expect(el.querySelector('[data-decide="open"]')).not.toBe(null)
      expect(el.textContent).toContain('Pendiente personal creado')
      // a reload whose history edited the card away: the reply keeps its link
      assistant.messages = [{ ...card, buttons: [] }, receipt]
      await nextTick()
      expect(el.querySelector('[data-decide="open"]')).toBe(null)
      expect(opens()).toHaveLength(1)
      app.unmount()
    })

    it('an answered choice closes its message, live and after a reload', async () => {
      await openAssistant()
      onMessage({
        chat_id: staff.chat_id,
        mid: 'q1',
        text: '¿Lo confirmo? Póliza ACC-JV-1',
        buttons: [
          [
            { text: '✅ Sí, validar', callback_data: 'ntc:y:JV:ACC-JV-1' },
            { text: 'Cancelar', callback_data: 'ntc:n' },
          ],
        ],
      })
      const { el, app } = mount(AssistantLog, {})
      await nextTick()
      expect(
        el.querySelectorAll('[data-testid="assistant-choice"]'),
      ).toHaveLength(2)
      el.querySelector('[data-testid="assistant-choice"]').click()
      await nextTick()
      // closed at once, the option as its state, the message id with the tap
      expect(el.querySelector('[data-testid="assistant-choice"]')).toBe(null)
      expect(
        el.querySelector('[data-testid="assistant-answered"]').textContent,
      ).toContain('Sí, validar')
      await vi.waitFor(() =>
        expect(mocks.call).toHaveBeenCalledWith(`${API}.callback`, {
          data: 'ntc:y:JV:ACC-JV-1',
          mid: 'q1',
        }),
      )
      // doco's own close arrives as an edit: the turn the tap started keeps working
      expect(assistant.thinking).toBe(true)
      onMessage({
        chat_id: staff.chat_id,
        mid: 'q1',
        edit: true,
        text: '¿Lo confirmo? Póliza ACC-JV-1',
        buttons: [],
        answered: '✅ Sí, validar',
      })
      expect(assistant.thinking).toBe(true)
      expect(assistant.messages.find((m) => m.mid === 'q1').answered).toBe(
        '✅ Sí, validar',
      )
      // a reload reads the closed message from history
      expect(
        normalizeRow({
          kind: 'bot',
          mid: 'q1',
          message: 'x',
          answered: 'Cancelar',
        }).answered,
      ).toBe('Cancelar')
      app.unmount()
    })

    it('a refused choice opens its message again', async () => {
      await openAssistant()
      onMessage({
        chat_id: staff.chat_id,
        mid: 'q2',
        text: '¿Lo pospongo?',
        buttons: [[{ text: 'Posponer 3 días', callback_data: 'ntc:z:JV:X' }]],
      })
      mocks.call.mockImplementation((method) =>
        method === `${API}.callback`
          ? Promise.reject(new Error('Sin conexión'))
          : Promise.resolve({}),
      )
      const message = assistant.messages.find((m) => m.mid === 'q2')
      const ok = await choose(message, {
        label: 'Posponer 3 días',
        data: 'ntc:z:JV:X',
      })
      expect(ok).toBe(false)
      expect(assistant.messages.find((m) => m.mid === 'q2').answered).toBe(null)
    })

    it('a suggestion asks when tapped and stays dismissed', async () => {
      const props = {
        id: 'contact:C1:debe',
        reason: 'Le debe $775 desde marzo',
        verb: 'Cobrar',
        prompt: '¿Cómo le cobro a Aaron?',
      }
      const { el } = mount(SuggestionLine, props)
      await vi.waitFor(() =>
        expect(
          el.querySelector('[data-testid="assistant-suggestion"]'),
        ).not.toBeNull(),
      )
      el.querySelector('[data-testid="assistant-suggestion"] button').click()
      await vi.waitFor(() =>
        expect(mocks.call).toHaveBeenCalledWith(
          `${API}.say`,
          expect.objectContaining({ text: '¿Cómo le cobro a Aaron?' }),
        ),
      )
      el.querySelector('[data-testid="assistant-suggestion-dismiss"]').click()
      await nextTick()
      expect(
        el.querySelector('[data-testid="assistant-suggestion"]'),
      ).toBeNull()
      const again = mount(SuggestionLine, props)
      await nextTick()
      expect(
        again.el.querySelector('[data-testid="assistant-suggestion"]'),
      ).toBeNull()
    })

    it('renders clean 1-tap Undo pill and strips raw rollback token prose after reload', async () => {
      const token = `poder-undo:${'b'.repeat(64)}`
      assistant.loaded = true
      // Persisted history row after reload: no in-memory `receiptOf` or `assistant.cards`.
      assistant.messages = [
        {
          id: 'hist-receipt-1',
          mid: 'hist-receipt-1',
          role: 'bot',
          text: [
            'Listo.',
            `• Dato propio «Folio de garantía» (Texto) en Producto · /crm/negocio/campos?registro=Item · Deshacer: ${token}`,
          ].join('\n'),
          buttons: [],
        },
      ]

      const { el, app } = mount(AssistantLog, { docked: true })
      await nextTick()

      // Raw 64-hex token must never leak into displayed prose.
      expect(el.textContent).not.toContain(token)
      expect(el.textContent).not.toContain('poder-undo:')
      expect(el.textContent).toContain('Folio de garantía')

      // Clean 1-tap Undo pill renders reliably with >=44px touch target (`min-h-11`).
      const undoBtn = el.querySelector(
        '[data-testid="assistant-power-undo-btn"]',
      )
      expect(undoBtn).not.toBeNull()
      expect(undoBtn.className).toContain('min-h-11')

      mocks.call.mockResolvedValueOnce({ ok: true, already_undone: false })
      undoBtn.click()
      await vi.waitFor(() => {
        expect(
          el.querySelector('[data-testid="assistant-power-undone"]'),
        ).not.toBeNull()
      })
      expect(mocks.call).toHaveBeenCalledWith(
        'doco.docoutils.assistant.automation.poder_compilador_api.deshacer_poder_token',
        { token },
      )
      expect(
        el.querySelector('[data-testid="assistant-power-undo-btn"]'),
      ).toBeNull()

      app.unmount()
      el.remove()
    })

    it('avoids duplicate Undo pill when live confirmed ActionCard owns the token while still stripping prose', async () => {
      const token = `poder-undo:${'c'.repeat(64)}`
      const cardId = 'agr:RUN-77:p1:a'
      assistant.loaded = true
      assistant.cards = { [cardId]: 'confirmed' }
      assistant.messages = [
        {
          id: 'live-card-1',
          mid: 'live-card-1',
          role: 'bot',
          text: [
            'Configurar poder · 1 línea',
            '• 1. Dato propio «Folio de garantía» (Texto) en Producto',
            '↳ Visible: En ficha · Ver en /crm/negocio/campos?registro=Item',
          ].join('\n'),
          buttons: [
            [
              { text: '⚡ Aprobar', callback_data: cardId },
              { text: '❌ Rechazar', callback_data: 'agr:RUN-77:p1:r' },
            ],
          ],
        },
        {
          id: 'live-receipt-1',
          mid: 'live-receipt-1',
          role: 'bot',
          receiptOf: cardId,
          text: `• Dato propio «Folio de garantía» (Texto) en Producto · /crm/negocio/campos?registro=Item · Deshacer: ${token}`,
          buttons: [],
        },
      ]

      const { el, app } = mount(AssistantLog, { docked: true })
      await nextTick()

      // Raw token stripped from prose.
      expect(el.textContent).not.toContain(token)
      // Card's own Undo button is present, and standalone receipt pill is NOT duplicated.
      expect(el.querySelector('[data-decide="undo"]')).not.toBeNull()
      expect(
        el.querySelector('[data-testid="assistant-power-undo-btn"]'),
      ).toBeNull()

      app.unmount()
      el.remove()
    })
  })

  describe('the suggestion rules', async () => {
    const { hoySuggestion, contactoSuggestion } = await import(
      '@/components/assistant/suggestions'
    )
    it('Hoy: the oldest overdue pendiente, else a deal without a next step, else nothing', () => {
      const data = {
        pendientes: {
          available: true,
          overdue: {
            rows: [
              {
                doctype: 'ToDo',
                name: 'T2',
                date: '2026-10-10',
                description: '<p>Llamar a Ana</p>',
              },
              {
                doctype: 'ToDo',
                name: 'T1',
                date: '2026-03-02',
                description: 'Cobrar a Aaron',
              },
            ],
          },
        },
        seguimiento: {
          available: true,
          rows: [{ name: 'D1', title: 'Galaxy A54' }],
        },
      }
      const s = hoySuggestion(data)
      expect(s.reason).toBe('Overdue since 2 de marzo: Cobrar a Aaron')
      expect(s.verb).toBe('Resolve')
      expect(s.prompt).toContain('Cobrar a Aaron')
      data.pendientes.overdue.rows = []
      expect(hoySuggestion(data).reason).toBe('«Galaxy A54» has no next step')
      expect(
        hoySuggestion({
          pendientes: { available: false },
          seguimiento: { available: true, rows: [] },
        }),
      ).toBeNull()
    })

    it('Contacto: only an overdue balance is a reason', () => {
      const owed = {
        customer: 'C1',
        currency: 'MXN',
        overdue_amount: 775,
        invoices: [
          { overdue_days: 0, next_due: '2026-11-01' },
          { overdue_days: 200, next_due: '2026-03-15' },
        ],
      }
      const s = contactoSuggestion('Aaron Telez', owed)
      expect(s.reason).toMatch(/^Owes \$775(\.00)? since 15 de marzo$/)
      expect(s.verb).toBe('Collect')
      expect(s.prompt).toContain('Aaron Telez')
      expect(
        contactoSuggestion('Aaron', { ...owed, overdue_amount: 0 }),
      ).toBeNull()
      expect(contactoSuggestion('Aaron', null)).toBeNull()
    })
  })

  describe('the sheet opens fast', () => {
    const rows = [
      { kind: 'user', mid: 'u1', message: '¿Cuánto vendimos hoy?' },
      { kind: 'bot', mid: 'b1', message: 'Hoy van 12,400.' },
    ]
    const historyCalls = () =>
      mocks.call.mock.calls.filter(([m]) => m === `${API}.history`)

    it('paints the last conversation while the read runs, then the server replaces it', async () => {
      writeCachedList('assistant:history', rows)
      let reply
      mocks.call.mockImplementation((method) =>
        method === `${API}.history`
          ? new Promise((done) => (reply = done))
          : answer(method),
      )
      const loading = loadHistory()
      expect(assistant.messages.map((m) => m.mid)).toEqual(['u1', 'b1'])
      expect(assistant.messages.every((m) => m.cached)).toBe(true)
      expect(assistant.loaded).toBe(false)
      const fresh = [
        ...rows,
        { kind: 'bot', mid: 'b2', message: 'Y 3 cobros.' },
      ]
      reply(fresh)
      await loading
      expect(assistant.messages.map((m) => m.mid)).toEqual(['u1', 'b1', 'b2'])
      expect(assistant.messages.some((m) => m.cached)).toBe(false)
      expect(assistant.loaded).toBe(true)
      expect(readCachedList('assistant:history')).toEqual(fresh)
    })

    it('a door asks once before the click, and the open uses that answer', async () => {
      mocks.call.mockImplementation((method) =>
        method === `${API}.history` ? Promise.resolve(rows) : answer(method),
      )
      prefetchHistory()
      prefetchHistory()
      expect(historyCalls()).toHaveLength(1)
      await loadHistory()
      expect(historyCalls()).toHaveLength(1)
      expect(assistant.messages.map((m) => m.mid)).toEqual(['u1', 'b1'])
      // once loaded, a hover asks nothing
      prefetchHistory()
      expect(historyCalls()).toHaveLength(1)
    })

    it('a new conversation forgets the painted copy', async () => {
      writeCachedList('assistant:history', rows)
      const { retireConversation } = await import(
        '@/components/assistant/useAssistant'
      )
      retireConversation()
      expect(readCachedList('assistant:history')).toBeNull()
    })
  })
})

describe('assistantChart', () => {
  beforeAll(() => useStubs('assistantChart'))

  // The answer prod sent for «Dame una gráfica de las ventas del mes», cut to three
  // days.
  const report = {
    id: '9c85a7902ccfdec6e077',
    lane: 'analytics',
    title: 'Ventas',
    subtitle: '2026-10-01 → 2026-10-03',
    spec: { doctype: 'Sales Invoice', group_by: 'day', currency: 'MXN' },
    insights: ['El 1 de octubre fue el mejor día.'],
    stats: [{ label: 'Total', value: '$12,520.00' }],
    table: {
      columns: ['Día', 'Facturas', 'Total facturado'],
      rows: [
        ['2026-10-01', '4', '$6,620.00'],
        ['2026-10-02', '2', '$2,225.00'],
        ['2026-10-03', '3', '$3,675.00'],
      ],
    },
    chart: {
      kind: 'line',
      title: 'Total facturado',
      subtitle: '2026-10-01 → 2026-10-03',
      labels: ['2026-10-01', '2026-10-02', '2026-10-03'],
      series: [{ name: 'Total facturado', values: [6620, 2225, 3675] }],
      format: 'money',
    },
  }

  const reportText =
    '**Ventas por día**\n2026-10-01 → 2026-10-03\n• 2026-10-01: $6,620.00 MXN\n• 2026-10-02: $2,225.00 MXN\n• 2026-10-03: $3,675.00 MXN'

  beforeEach(() => {
    _resetAssistant()
    mocks.call.mockReset()
    mocks.call.mockResolvedValue([])
  })

  function mount(component, props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
    })
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(el)
    return { el, app }
  }

  describe('the chart an answer carries', () => {
    it('reads the contract and refuses what it cannot draw', () => {
      const chart = chartOf(report)
      expect(chart).toMatchObject({
        kind: 'line',
        title: 'Total facturado',
        labels: ['2026-10-01', '2026-10-02', '2026-10-03'],
        format: 'money',
        currency: 'MXN',
      })
      expect(chartOf(null)).toBeNull()
      expect(
        chartOf({ chart: { kind: 'line', labels: [], series: [] } }),
      ).toBeNull()
      // a series one value short is not drawn
      expect(
        chartOf({ chart: { labels: ['a', 'b'], series: [{ values: [1] }] } }),
      ).toBeNull()
      expect(
        chartOf({ chart: { labels: ['a'], series: [{ values: ['x'] }] } }),
      ).toBeNull()
    })

    it('takes the older shapes the Desk bubble takes', () => {
      expect(
        chartOf({
          chart: { type: 'pie', labels: ['A'], values: [3], label: 'Ventas' },
        }),
      ).toMatchObject({
        kind: 'donut',
        title: 'Ventas',
        series: [{ name: 'Ventas', values: [3] }],
      })
      expect(
        chartOf({
          chart: {
            type: 'percentage',
            labels: ['A'],
            series: [{ values: [1] }],
          },
        }).kind,
      ).toBe('stacked')
      expect(
        chartOf({
          chart: { kind: 'radar', labels: ['A'], series: [{ values: [1] }] },
        }).kind,
      ).toBe('bar')
    })

    it('maps each kind to its frappe-ui chart', () => {
      const line = chartProps(chartOf(report))
      expect(line.component).toBe('line')
      expect(line.props.data[0]).toEqual({ label: '2026-10-01', s0: 6620 })
      expect(line.props.y).toEqual(['s0'])
      expect(line.props.seriesConfig.s0.label).toBe('Total facturado')
      expect(line.props.yAxis.format(12500)).toBe('$12.5 mil')
      expect(line.props.seriesConfig.s0.format(12500)).toBe('$12,500.00')
      const stacked = chartProps(
        chartOf({
          chart: {
            kind: 'stacked',
            labels: ['Lun'],
            series: [
              { name: 'Contado', values: [1] },
              { name: 'Crédito', values: [2] },
            ],
          },
        }),
      )
      expect(stacked).toMatchObject({
        component: 'bar',
        props: { stacked: true, y: ['s0', 's1'] },
      })
      const donut = chartProps(
        chartOf({
          chart: {
            kind: 'donut',
            labels: ['A', 'B'],
            series: [{ values: [1, 2] }],
          },
        }),
      )
      expect(donut).toMatchObject({
        component: 'donut',
        props: { category: 'label', value: 's0' },
      })
      // twelve slices: the eight largest and one «Otros» with the rest
      const ring = chartProps(
        chartOf({
          chart: {
            kind: 'donut',
            labels: 'ABCDEFGHIJKL'.split(''),
            series: [
              {
                name: 'Ventas',
                values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
              },
            ],
          },
        }),
      ).props
      expect(ring.data.map((r) => r.label)).toEqual([...'LKJIHGFE', 'Others'])
      expect(ring.data.at(-1).s0).toBe(10)
      expect(ring.centerLabel).toBe('Ventas')
    })

    it('names days and months in Spanish, other labels as they come', () => {
      expect(formatLabel('2026-10-05')).toBe('5 oct')
      expect(formatLabel('2026-10')).toMatch(/^oct\.? 2026$/)
      expect(formatLabel('Pantalla SM A20')).toBe('Pantalla SM A20')
      expect(chartProps(chartOf(report)).props.xAxis).toMatchObject({
        type: 'category',
      })
    })

    it('prints values the way the table does', () => {
      const money = chartOf(report)
      expect(formatValue(6620, money)).toBe('$6,620.00')
      expect(formatValue(12, { format: 'int' })).toBe('12')
      expect(formatValue(8.54, { format: 'pct' })).toBe('8.5 %')
    })

    it("keeps the answer's table, else builds one row per label", () => {
      const chart = chartOf(report)
      expect(tableOf(report, chart).columns).toEqual([
        'Día',
        'Facturas',
        'Total facturado',
      ])
      expect(tableOf({}, chart)).toEqual({
        columns: ['Period', 'Total facturado'],
        rows: [
          ['2026-10-01', '$6,620.00'],
          ['2026-10-02', '$2,225.00'],
          ['2026-10-03', '$3,675.00'],
        ],
      })
    })
  })

  describe('the log draws it', () => {
    it('a history row keeps its answer', () => {
      expect(
        normalizeRow({
          kind: 'bot',
          mid: 'm1',
          message: reportText,
          answer: report,
        }).answer,
      ).toBe(report)
      expect(
        normalizeRow({ kind: 'user', message: 'hola', answer: report }).answer,
      ).toBeNull()
    })

    it('a report shows its chart, its findings and its values, not the list', async () => {
      onMessage({ mid: 'm1', text: reportText, answer: report })
      const { el, app } = mount(AssistantLog, {})
      await vi.waitFor(() =>
        expect(el.querySelector('[data-chart="line"]')).not.toBeNull(),
      )
      const chart = el.querySelector('[data-chart="line"]')
      expect(chart.dataset.title).toBe('Total facturado')
      expect(chart.dataset.points).toBe('3')
      expect(el.textContent).toContain('El 1 de octubre fue el mejor día.')
      expect(el.querySelector('dd').textContent.trim()).toBe('$12,520.00')
      expect(el.textContent).toContain('View chart values')
      expect(el.textContent).not.toContain('• 2026-10-01')
      const cells = [
        ...el.querySelectorAll('[data-testid="assistant-chart"] td'),
      ]
      expect(cells.map((c) => c.textContent.trim()).slice(0, 3)).toEqual([
        '2026-10-01',
        '4',
        '$6,620.00',
      ])
      app.unmount()
    })

    it("a chart the model drew keeps the model's words above it", async () => {
      const drawn = { chart: { ...report.chart, kind: 'bar' } }
      assistant.messages = [
        {
          role: 'bot',
          id: 'b1',
          text: 'Aquí está la gráfica de este mes.',
          answer: drawn,
        },
      ]
      const { el, app } = mount(AssistantLog, {})
      await vi.waitFor(() =>
        expect(el.querySelector('[data-chart="bar"]')).not.toBeNull(),
      )
      expect(el.textContent).toContain('Aquí está la gráfica de este mes.')
      // a chart the model drew has no stored answer to put on a board
      expect(el.querySelector('[data-testid="add-to-board"]')).toBeNull()
      app.unmount()
    })

    it('a stored chart answer can go on a board', async () => {
      onMessage({ mid: 'm1', text: reportText, answer: report })
      const { el, app } = mount(AssistantLog, {})
      await vi.waitFor(() =>
        expect(el.querySelector('[data-chart="line"]')).not.toBeNull(),
      )
      const add = el.querySelector('[data-testid="add-to-board"]')
      expect(add.textContent.trim()).toBe('Agregar a un tablero')
      app.unmount()
    })

    it('an answer without a chart draws none', async () => {
      assistant.messages = [
        {
          role: 'bot',
          id: 'b1',
          text: 'Vendiste $1,300.00 hoy.',
          answer: { spec: {} },
        },
      ]
      const { el, app } = mount(AssistantLog, {})
      await nextTick()
      expect(el.textContent).toContain('Vendiste $1,300.00 hoy.')
      expect(el.querySelector('[data-testid="assistant-chart"]')).toBeNull()
      app.unmount()
    })
  })
})

describe('assistantMedia', () => {
  beforeAll(() => useStubs('assistantMedia'))

  let restoreTranslate
  beforeAll(() => {
    restoreTranslate = globalThis.__
    globalThis.__ = (text, args = []) =>
      String(text).replace(/\{(\d+)\}/g, (_, i) => args[i])
  })
  afterAll(() => {
    globalThis.__ = restoreTranslate
  })

  const MB = 1024 * 1024

  function sized(name, type, bytes) {
    const file = new File(['x'], name, { type })
    Object.defineProperty(file, 'size', { value: bytes })
    return file
  }

  function settle() {
    return new Promise((resolve) => setTimeout(resolve, 0))
  }

  describe('audio and video files', () => {
    it('the picker offers audios and videos beside photos and documents', () => {
      const types = ASSISTANT_FILE_ACCEPT.split(',')
      for (const type of [
        'audio/*',
        '.ogg',
        '.opus',
        '.m4a',
        '.mp3',
        'video/*',
        '.mp4',
        '.mov',
        '.webm',
        '.avif',
        '.tiff',
      ])
        expect(types).toContain(type)
    })

    it('knows a voice note and a video by type, else by name', () => {
      expect(fileKind({ name: 'nota.ogg', type: 'audio/ogg' })).toBe('audio')
      // a phone may hand over a WhatsApp voice note with no type
      expect(fileKind({ name: 'PTT-20261202-WA0003.opus', type: '' })).toBe(
        'audio',
      )
      expect(fileKind({ name: 'falla.mov', type: 'video/quicktime' })).toBe(
        'video',
      )
      expect(fileKind({ name: 'memo.m4a', type: 'video/mp4' })).toBe('audio')
      expect(fileKind({ name: 'grabacion.webm', type: '' })).toBe('video')
      expect(fileKind({ name: 'placa.jpg', type: 'image/jpeg' })).toBe('image')
      expect(fileKind({ name: 'pedido.xlsx', type: '' })).toBe('file')
    })

    it('reads the site upload size from the status, Frappe’s 10 MB when it is not there', () => {
      expect(maxUpload({ max_upload: 25 * MB })).toBe(25 * MB)
      expect(maxUpload({})).toBe(DEFAULT_MAX_UPLOAD)
      expect(maxUpload(null)).toBe(10 * MB)
    })
  })

  describe('making a video small enough', () => {
    it('spends the room on the picture after the sound, within sane bounds', () => {
      // 10 MB over 60 s: about 1.1 Mbit/s for the picture
      expect(videoBits(10 * MB, 60)).toBeGreaterThan(1_000_000)
      expect(videoBits(10 * MB, 60)).toBeLessThan(1_200_000)
      expect(videoBits(10 * MB, 4)).toBe(2_500_000)
      expect(videoBits(1 * MB, 60)).toBe(250_000)
    })

    it('records at 1280 px with room for detail, 960 px when tight, never larger', () => {
      expect(recordedSize(1920, 1080, 2_000_000)).toEqual({
        width: 1280,
        height: 720,
      })
      expect(recordedSize(1080, 1920, 900_000)).toEqual({
        width: 540,
        height: 960,
      })
      expect(recordedSize(640, 360, 2_000_000)).toEqual({
        width: 640,
        height: 360,
      })
    })

    it('names the recording after the clip, in the type it became', () => {
      expect(recordedName('IMG_0042.MOV', 'video/webm;codecs=vp8,opus')).toBe(
        'IMG_0042.webm',
      )
      expect(recordedName('falla.mp4', 'video/mp4')).toBe('falla.mp4')
    })

    it('records WebM where the browser can, MP4 where it only has that, none without MediaRecorder', () => {
      const chrome = { isTypeSupported: (t) => t.startsWith('video/webm') }
      const safari = { isTypeSupported: (t) => t.startsWith('video/mp4') }
      expect(recordingType(chrome)).toBe('video/webm;codecs=vp8,opus')
      expect(recordingType(safari)).toBe('video/mp4;codecs=avc1,mp4a')
      expect(recordingType(undefined)).toBe('')
    })
  })

  describe('the composer with audios and videos', () => {
    beforeEach(() => {
      _resetAssistant()
      mocks2.prepare.mockReset()
      URL.createObjectURL = vi.fn(() => 'blob:x')
      URL.revokeObjectURL = vi.fn()
      assistant.status = {
        enabled: true,
        can_attach: true,
        max_upload: 10 * MB,
      }
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('a voice note and a short clip wait like any file, with no work to do', () => {
      attachFiles([
        sized('nota.ogg', 'audio/ogg', 80_000),
        sized('toque.mp4', 'video/mp4', 4 * MB),
      ])
      expect(
        assistant.attachments.map((f) => [f.name, f.kind, f.preparing]),
      ).toEqual([
        ['nota.ogg', 'audio', false],
        ['toque.mp4', 'video', false],
      ])
      expect(mocks2.prepare).not.toHaveBeenCalled()
      expect(attachmentsPreparing()).toBe(false)
    })

    it('a file over the site size is refused before it uploads, and says the limit', () => {
      attachFiles([
        sized('catalogo.pdf', 'application/pdf', 14 * MB),
        sized('foto.jpg', 'image/jpeg', 200_000),
      ])
      expect(assistant.attachments.map((f) => f.name)).toEqual(['foto.jpg'])
      expect(assistant.error).toBe(
        '«catalogo.pdf» weighs 14.0 MB. Muelle takes files up to 10.0 MB.',
      )
    })

    it('a long clip is made smaller while it waits, and the message waits for it', async () => {
      let finish
      mocks2.prepare.mockImplementation((file, { maxBytes, onProgress }) => {
        expect(maxBytes).toBe(10 * MB)
        onProgress(0.4)
        return new Promise((resolve) => (finish = resolve))
      })
      attachFiles([sized('IMG_0042.MOV', 'video/quicktime', 48 * MB)])
      await settle()
      const [file] = assistant.attachments
      expect(file.preparing).toBe(true)
      expect(file.progress).toBe(0.4)
      expect(attachmentsPreparing()).toBe(true)
      finish({
        file: sized('IMG_0042.webm', 'video/webm', 7 * MB),
        seconds: 60,
        trimmed: true,
      })
      await settle()
      expect(assistant.attachments[0]).toMatchObject({
        name: 'IMG_0042.webm',
        size: 7 * MB,
        type: 'video/webm',
        preparing: false,
        trimmed: true,
      })
      expect(attachmentsPreparing()).toBe(false)
    })

    it('a clip this phone cannot make smaller leaves and says what to send', async () => {
      mocks2.prepare.mockRejectedValue(new VideoNotPrepared('unsupported'))
      attachFiles([sized('falla.mp4', 'video/mp4', 30 * MB)])
      await settle()
      await settle()
      expect(assistant.attachments).toEqual([])
      expect(assistant.error).toBe(
        'This browser cannot make the video smaller. Send a clip under 10.0 MB or a photo of the moment that matters.',
      )
    })

    it('taking the clip off stops the work on it', async () => {
      let signal
      mocks2.prepare.mockImplementation((file, options) => {
        signal = options.signal
        return new Promise((_, reject) =>
          options.signal.addEventListener('abort', () =>
            reject(new VideoNotPrepared('aborted')),
          ),
        )
      })
      attachFiles([sized('falla.mp4', 'video/mp4', 30 * MB)])
      await settle()
      removeAttachment(assistant.attachments[0])
      await settle()
      expect(signal.aborted).toBe(true)
      expect(assistant.attachments).toEqual([])
      expect(assistant.error).toBe('')
    })
  })
})

describe('agentDraft', () => {
  beforeAll(() => useStubs('agentDraft'))

  const hold = {
    source: 'customer_hold:apartado',
    action: {
      kind: 'apartado',
      item: 'BLU G53',
      option: 'Negro 128GB',
      qty: 1,
      price: '$3,499.00',
      customer_name: 'Ana',
      pickup_when: 'mañana',
    },
  }

  function mount(row) {
    const root = document.createElement('div')
    createApp({ render: () => h(AgentActionSummary, { row }) }).mount(root)
    return root
  }

  const link = {
    source: 'customer_agent',
    trigger: 'agent:payment_link',
    action: {
      kind: 'payment_link',
      amount: '$500.00',
      folio: 'RO-00731',
      invoice: 'SINV-1',
    },
  }

  describe('agent drafts in Por aprobar', () => {
    it('says why the reply waits', () => {
      expect(agentReason('agent:ungrounded:$700')).toContain('$700')
      expect(agentReason('agent:promise')).toBe(
        'Asistente: promete algo al cliente',
      )
      expect(agentReason('agent:borrador')).toBe('Asistente para clientes')
      expect(agentReason('agent:payment_link')).toBe(
        'Asistente: lleva un enlace de pago',
      )
      expect(agentReason('agent:hold')).toBe(
        'Asistente: el cliente pide apartar',
      )
    })

    it('reads a hold as what, its price and for whom', () => {
      expect(isHold(hold)).toBe(true)
      expect(isHold(link)).toBe(false)
      expect(holdLines(hold.action)).toEqual({
        what: '1 × BLU G53 (Negro 128GB)',
        price: '$3,499.00',
        who: 'Para Ana, pasa mañana',
      })
      expect(holdLines({ ...hold.action, pickup_when: '' }).who).toBe(
        'Para Ana',
      )
    })

    it('says that approving a reply also sends the payment link', () => {
      expect(linkLine(link.action)).toBe(
        'Se agrega el enlace de pago por $500.00 (RO-00731)',
      )
      expect(linkLine(hold.action)).toBe('')
    })

    it('tells the manager the folio, and when the customer did not hear it', () => {
      expect(holdDone({ order: 'SO-1', notified: true })).toEqual({
        ok: true,
        text: 'Apartado SO-1',
      })
      const failed = holdDone({ order: 'SO-1', notified: false })
      expect(failed.ok).toBe(false)
      expect(failed.text).toContain('escríbele por el chat')
    })

    it('shows the hold above the text and the link line on a reply', () => {
      const card = mount(hold)
      expect(
        card.querySelector('[data-testid="hold-summary"]').textContent,
      ).toContain('1 × BLU G53 (Negro 128GB)')
      expect(card.textContent).toContain('Para Ana, pasa mañana')
      const reply = mount(link)
      expect(
        reply.querySelector('[data-testid="link-summary"]').textContent,
      ).toContain('$500.00')
      const plain = mount({ source: 'customer_agent', action: null })
      expect(plain.innerHTML).not.toContain('hold-summary')
    })
  })

  describe('technician answers in «Por aprobar»', () => {
    it('says what the technician answered', async () => {
      const { consultaReason, isConsulta } = await import(
        '@/components/doco/inbox/agentDraft'
      )
      expect(isConsulta({ source: 'taller_consulta' })).toBe(true)
      expect(isConsulta({ source: 'customer_agent' })).toBe(false)
      expect(consultaReason('consulta:diagnostico')).toBe(
        'Respuesta del técnico al cliente: no funcionó, pasa a diagnóstico',
      )
      expect(consultaReason('consulta:sigue')).toBe(
        'Respuesta del técnico al cliente',
      )
    })
  })

  describe('what the guard found', () => {
    it('names it on the agent draft and on the technician answer', () => {
      expect(agentReason('agent:reservado:«UnlockTool», IMEI')).toBe(
        'Asistente: menciona «UnlockTool», IMEI; revísala antes de mandarla',
      )
      expect(consultaReason('consulta:listo:reservado:«Perfeccel»')).toBe(
        'Respuesta del técnico: menciona «Perfeccel»; revísala antes de mandarla',
      )
      expect(consultaReason('consulta:listo')).toBe(
        'Respuesta del técnico al cliente: ya está listo',
      )
    })
  })
})
