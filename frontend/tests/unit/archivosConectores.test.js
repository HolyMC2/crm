import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  OTHER_SERVER,
  TOKEN_MASK,
  agoLabel,
  backfillAction,
  blockedReason,
  capacity,
  changedMaps,
  chooseProvider,
  connectorMethod,
  deliveryLabel,
  durationLabel,
  eitherOf,
  formFromConnector,
  formProblems,
  formatWhen,
  needsSupport,
  healthLabel,
  healthTheme,
  monthsLabel,
  ocrReadable,
  ocrStep,
  parseIds,
  percent,
  providerLabel,
  providerOf,
  queueLabel,
  relativeTime,
  ruleText,
  saveValues,
  senderProblem,
  serverNote,
  timeline,
  versionLabel,
  viaLabel,
  viaTheme,
} from '../../src/utils/archivosConectores'
import ArchivoOcrAction from '../../src/components/archivos/ArchivoOcrAction.vue'
import ConnectorForm from '../../src/components/archivos/conectores/ConnectorForm.vue'
import ArchivosConectores from '../../src/pages/ArchivosConectores.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'Badge',
    'Button',
    'FormControl',
    'LoadingIndicator',
    'toast',
  ]),
)

const NOW = new Date('2026-10-15T12:00:00')
const here = dirname(fileURLToPath(import.meta.url))

// overview.mail_providers as doco's mailbox.providers() sends it.
const server = (host, kind = '', region = '') => ({
  url: `imaps://${host}:993`,
  host,
  kind,
  region,
})
const PROVIDERS = [
  {
    key: 'gmail',
    label: 'Gmail',
    servers: [server('imap.gmail.com')],
    blocked: '',
  },
  {
    key: 'outlook',
    label: 'Outlook / Office 365',
    servers: [],
    blocked: 'oauth',
  },
  {
    key: 'yahoo',
    label: 'Yahoo',
    servers: [server('imap.mail.yahoo.com')],
    blocked: '',
  },
  {
    key: 'icloud',
    label: 'iCloud',
    servers: [server('imap.mail.me.com')],
    blocked: '',
  },
  {
    key: 'zoho',
    label: 'Zoho Mail',
    servers: [
      server('imap.zoho.com', 'personal'),
      server('imappro.zoho.com', 'domain'),
      server('imap.zoho.eu', 'personal', 'eu'),
      server('imappro.zoho.eu', 'domain', 'eu'),
    ],
    blocked: '',
  },
]

describe('health and time', () => {
  it('names each health state with its colour', () => {
    expect([healthLabel('ok'), healthTheme('ok')]).toEqual([
      'Working normally',
      'green',
    ])
    expect(healthTheme('late')).toBe('orange')
    expect(healthTheme('error')).toBe('red')
    expect(healthTheme('paused')).toBe('gray')
    expect(healthTheme('waiting')).toBe('gray')
    expect(healthLabel('nonsense')).toBe(healthLabel('waiting'))
  })
  it('says how long ago in plain words', () => {
    expect(agoLabel(20)).toBe('just now')
    expect(agoLabel(5 * 60 + 3)).toBe('5 min ago')
    expect(agoLabel(3 * 3600)).toBe('3 h ago')
    expect(agoLabel(2 * 86400 + 5)).toBe('about 2 days ago')
    expect(agoLabel(86400 + 5)).toBe('about 1 day ago')
    expect(agoLabel(null)).toBe('')
    expect(relativeTime('2026-10-15 11:55:00', NOW)).toBe('5 min ago')
    expect(relativeTime('', NOW)).toBe('')
    expect(relativeTime('not a date', NOW)).toBe('')
    expect(durationLabel(600)).toBe('10 min')
    expect(durationLabel(-1)).toBe('')
  })
  it('lists only the timestamps a connector has', () => {
    const rows = timeline(
      {
        last_checked: '2026-10-15 11:58:00',
        last_success: '2026-10-15 11:00:00',
        last_error_at: null,
      },
      NOW,
    )
    expect(rows.map((r) => r.label)).toEqual([
      'Last checked 2 min ago',
      'Last success 1 h ago',
    ])
  })
  it('shows version, delivery and queue in one line each', () => {
    expect(
      versionLabel({
        connector_type: 'Paperless',
        remote_version: 'v3.0.5',
        api_version: 10,
      }),
    ).toBe('Paperless 3.0.5 · API 10')
    expect(
      versionLabel({ connector_type: 'Mailbox', remote_version: '1' }),
    ).toBe('')
    expect(
      deliveryLabel({
        connector_type: 'Paperless',
        health: { poll_minutes: 10 },
      }),
    ).toBe('Checks every 10 min')
    expect(
      deliveryLabel(
        {
          connector_type: 'Paperless',
          last_webhook_at: '2026-10-15 11:50:00',
          health: { poll_minutes: 10, webhook: true },
        },
        NOW,
      ),
    ).toBe('Paperless notified Muelle 10 min ago; also checks every 10 min')
    expect(
      deliveryLabel({
        connector_type: 'Paperless',
        health: { poll_minutes: 10, webhook: true },
      }),
    ).toContain('none received yet')
    expect(queueLabel({ pending: 0, failed: 0 })).toBe('')
    expect(
      queueLabel({ pending: 3, oldest_pending_seconds: 120, failed: 1 }),
    ).toBe('3 pending, oldest 2 min ago · 1 failed')
  })
  it('reads filter ids from the stored JSON, ignoring junk', () => {
    expect(parseIds('[3, "4", 3, -1, "x"]')).toEqual([3, 4])
    expect(parseIds('not json')).toEqual([])
    expect(parseIds(null)).toEqual([])
    expect(parseIds([7])).toEqual([7])
  })
})

describe('capacity and the initial import', () => {
  it('summarises the monthly capacity, or nothing without a limit', () => {
    expect(capacity({ monthly_limit: 0 })).toBe(null)
    const cap = capacity({ monthly_limit: 500, used_this_month: 125 })
    expect(cap).toMatchObject({ left: 375, percent: 25, full: false })
    expect(cap.label).toBe('125 of 500 documents used this month')
    expect(capacity({ monthly_limit: 10, used_this_month: 12 }).full).toBe(true)
    expect(percent(5, 0)).toBe(0)
    expect(percent(150, 100)).toBe(100)
  })
  it('keeps «Start import» disabled until a fresh dry run exists', () => {
    const none = backfillAction({ state: 'Idle', report: null }, NOW)
    expect(none).toMatchObject({ action: 'start', disabled: true })
    expect(none.reason).toContain('First try without importing')
    const old = backfillAction(
      { state: 'Ready', report: { at: '2026-10-13 10:00:00' } },
      NOW,
    )
    expect(old.disabled).toBe(true)
    expect(old.reason).toContain('more than a day old')
    const fresh = backfillAction(
      { state: 'Ready', report: { at: '2026-10-15 11:00:00' } },
      NOW,
    )
    expect(fresh).toMatchObject({
      action: 'start',
      label: 'Start import',
      disabled: false,
    })
    expect(
      backfillAction(
        {
          state: 'Paused',
          resumable: true,
          report: { at: '2026-10-15 11:00:00' },
        },
        NOW,
      ).label,
    ).toBe('Resume import')
    expect(backfillAction({ state: 'Running' }, NOW).action).toBe(null)
  })
  it('says whether the import fits this month', () => {
    expect(monthsLabel({ fits_this_month: true })).toContain('Fits')
    expect(monthsLabel({ fits_this_month: false, months: 3 })).toBe(
      'Needs about 3 months of your plan capacity',
    )
    expect(monthsLabel({ fits_this_month: false, months: null })).toContain(
      'no monthly capacity',
    )
  })
})

describe('mappings', () => {
  it('labels where a mapping came from', () => {
    expect(viaLabel('RFC')).toBe('Automatic by RFC')
    expect(viaLabel('Name')).toBe('By name')
    expect(viaLabel('Guess')).toBe('Suggested')
    expect(viaTheme('Manual')).toBe('gray')
    expect(viaLabel('')).toBe('')
  })
  it('sends only changed rows and skips empty catalog rows', () => {
    const saved = [
      {
        map_type: 'Correspondent',
        remote_id: 1,
        remote_name: 'CFE',
        party_type: 'Supplier',
        party: 'CFE',
      },
      {
        map_type: 'Document Type',
        remote_id: 2,
        remote_name: 'Factura',
        document_kind: 'Invoice',
      },
    ]
    const rows = [
      { ...saved[0] },
      { ...saved[1], document_kind: 'Receipt' },
      {
        map_type: 'Correspondent',
        remote_id: 3,
        remote_name: 'Nuevo',
        party_type: '',
        party: '',
      },
      {
        map_type: 'Correspondent',
        remote_id: 4,
        remote_name: 'Telmex',
        party_type: 'Supplier',
        party: ' Telmex ',
      },
    ]
    expect(changedMaps(rows, saved)).toEqual([
      {
        map_type: 'Document Type',
        remote_id: 2,
        remote_name: 'Factura',
        document_kind: 'Receipt',
      },
      {
        map_type: 'Correspondent',
        remote_id: 4,
        remote_name: 'Telmex',
        party_type: 'Supplier',
        party: 'Telmex',
      },
    ])
  })
})

describe('the edit form', () => {
  it('sends the token only when a new one was typed', () => {
    const conn = {
      name: 'DCON-2026-00001',
      connector_type: 'Paperless',
      base_url: 'https://p.example.mx',
      remote_owner: 3,
      source_tag: 0,
      has_token: true,
      filter_document_types: '[4]',
      page_size: 25,
    }
    const form = formFromConnector(conn)
    expect(saveValues(form)).not.toHaveProperty('api_token')
    form.api_token = TOKEN_MASK
    expect(saveValues(form)).not.toHaveProperty('api_token')
    form.api_token = 'abc'
    const values = saveValues(form)
    expect(values).toMatchObject({
      name: 'DCON-2026-00001',
      api_token: 'abc',
      filter_document_types: [4],
      remote_owner: 3,
    })
    expect(values).not.toHaveProperty('enabled')
    expect(values).not.toHaveProperty('mail_rules')
  })
  it('sends mailbox fields and rules for a new mailbox, turned on', () => {
    const form = formFromConnector(null, 'Mailbox')
    expect(form.mail_rules).toHaveLength(1)
    Object.assign(form, {
      base_url: 'imaps://imap.gmail.com:993',
      remote_account: 'facturas@acme.mx',
      api_token: 'app-pass',
    })
    form.mail_rules[0].sender = '@proveedor.mx'
    expect(formProblems(form)).toEqual({})
    const values = saveValues(form)
    expect(values).toMatchObject({ connector_type: 'Mailbox', enabled: 1 })
    expect(values.mail_rules[0]).toEqual({
      enabled: 1,
      sender: '@proveedor.mx',
      subject: '',
      attachment_types: 'xml,pdf',
      visibility: 'Company',
    })
    expect(values).not.toHaveProperty('remote_owner')
  })
  it('flags what the server would refuse before saving', () => {
    const p = formProblems(formFromConnector(null, 'Paperless'))
    expect(Object.keys(p).sort()).toEqual([
      'api_token',
      'base_url',
      'remote_owner',
    ])
    expect(senderProblem('juan@')).not.toBe('')
    expect(senderProblem('@acme.mx')).toBe('')
    expect(senderProblem('')).toBe('')
  })
  it('describes a mail rule in one line', () => {
    expect(
      ruleText({
        enabled: 1,
        sender: '@cfe.mx',
        subject: 'Factura',
        attachment_types: 'xml,pdf',
        visibility: 'Company',
      }),
    ).toBe(
      'From @cfe.mx · subject contains «Factura» · xml, pdf · for everyone in the company',
    )
    expect(ruleText({ enabled: 0, attachment_types: 'pdf' })).toBe(
      'Off: Any sender · pdf · for everyone in the company',
    )
  })
})

describe('mail services', () => {
  it('knows the service of a server address', () => {
    expect(providerOf('imaps://imap.gmail.com:993', PROVIDERS)).toBe('gmail')
    expect(providerOf(' IMAPS://imap.gmail.com/ ', PROVIDERS)).toBe('gmail')
    expect(providerOf('imaps://imappro.zoho.eu', PROVIDERS)).toBe('zoho')
    expect(providerOf('imaps://mail.acme.mx:993', PROVIDERS)).toBe(OTHER_SERVER)
    expect(providerOf('imap://imap.gmail.com', PROVIDERS)).toBe(OTHER_SERVER)
    expect(providerOf('', PROVIDERS)).toBe('')
    expect(providerLabel('imaps://imap.mail.me.com:993', PROVIDERS)).toBe(
      'iCloud',
    )
    expect(providerLabel('imaps://mail.acme.mx:993', PROVIDERS)).toBe('')
  })
  it('sets each server of a service with several apart', () => {
    expect(serverNote(server('imappro.zoho.eu', 'domain', 'eu'))).toBe(
      'Europe · Paid plan, own domain',
    )
    expect(serverNote(server('imap.zoho.com', 'personal'))).toBe(
      'Personal account or free plan',
    )
    expect(serverNote(server('imap.zoho.jp', 'personal', 'jp'))).toBe(
      'Japan · Personal account or free plan',
    )
    expect(serverNote(server('imap.gmail.com'))).toBe('')
  })
  it('fills the server from the service picked', () => {
    const form = formFromConnector(null, 'Mailbox', PROVIDERS)
    expect(form.provider).toBe('')
    expect(formProblems(form, PROVIDERS).base_url).toBe(
      'Choose where the invoices arrive',
    )
    chooseProvider(form, 'gmail', PROVIDERS)
    expect(form.base_url).toBe('imaps://imap.gmail.com:993')
    expect(formProblems(form, PROVIDERS)).not.toHaveProperty('base_url')
    // Zoho has several: none until one is picked, then a Zoho one is kept.
    chooseProvider(form, 'zoho', PROVIDERS)
    expect(form.base_url).toBe('')
    expect(formProblems(form, PROVIDERS).base_url).toBe('Choose the server')
    form.base_url = 'imaps://imappro.zoho.com:993'
    chooseProvider(form, 'zoho', PROVIDERS)
    expect(form.base_url).toBe('imaps://imappro.zoho.com:993')
    // «Other server» starts empty, and keeps an address of the company's own.
    chooseProvider(form, OTHER_SERVER, PROVIDERS)
    expect(form.base_url).toBe('')
    expect(formProblems(form, PROVIDERS).base_url).toBe(
      'Write the mail server address',
    )
    form.base_url = 'imaps://mail.acme.mx:993'
    chooseProvider(form, OTHER_SERVER, PROVIDERS)
    expect(form.base_url).toBe('imaps://mail.acme.mx:993')
  })
  it('offers only the servers of its own the site allows, else asks support', () => {
    const OWN = ['imaps://mail.acme.mx:993']
    const form = formFromConnector(null, 'Mailbox', PROVIDERS, null, OWN)
    chooseProvider(form, 'gmail', PROVIDERS, OWN)
    chooseProvider(form, OTHER_SERVER, PROVIDERS, OWN)
    expect(form.base_url).toBe('imaps://mail.acme.mx:993')
    expect(needsSupport(form, PROVIDERS, OWN)).toBe(false)
    form.base_url = ''
    expect(formProblems(form, PROVIDERS, OWN).base_url).toBe(
      'Choose the server',
    )
    // None allowed: support allows it first, whatever is typed.
    form.base_url = 'imaps://mail.acme.mx:993'
    expect(needsSupport(form, PROVIDERS, [])).toBe(true)
    expect(formProblems(form, PROVIDERS, []).base_url).toContain(
      'Muelle support allows a mail server of your own',
    )
    // An older server sends no list: the address is typed as before.
    expect(needsSupport(form, PROVIDERS, null)).toBe(false)
    expect(formProblems(form, PROVIDERS, null)).not.toHaveProperty('base_url')
  })
  it('says why Outlook cannot be read and what to use', () => {
    const form = formFromConnector(null, 'Mailbox', PROVIDERS)
    chooseProvider(form, 'outlook', PROVIDERS)
    const why = formProblems(form, PROVIDERS).base_url
    expect(why).toContain('Outlook / Office 365 only lets apps in')
    expect(why).toBe(blockedReason(PROVIDERS[1], PROVIDERS))
    expect(blockedReason(PROVIDERS[1], PROVIDERS, 'es')).toContain(
      'Gmail, Yahoo, iCloud o Zoho Mail',
    )
    expect(blockedReason(PROVIDERS[0], PROVIDERS)).toBe('')
  })
  it('opens a new mailbox with what a link chose, and an edit with its service', () => {
    const form = formFromConnector(null, 'Mailbox', PROVIDERS, {
      provider: 'zoho',
      server: 'imaps://imappro.zoho.com:993',
      account: ' facturas@acme.mx ',
    })
    expect([form.provider, form.base_url, form.remote_account]).toEqual([
      'zoho',
      'imaps://imappro.zoho.com:993',
      'facturas@acme.mx',
    ])
    const unknown = formFromConnector(null, 'Mailbox', PROVIDERS, {
      provider: 'aol',
    })
    expect([unknown.provider, unknown.base_url]).toEqual(['', ''])
    const saved = formFromConnector(
      {
        name: 'DCON-1',
        connector_type: 'Mailbox',
        base_url: 'imaps://imap.mail.yahoo.com:993',
      },
      'Mailbox',
      PROVIDERS,
    )
    expect(saved.provider).toBe('yahoo')
    // Without the services (an older server), the address is typed as before.
    expect(formFromConnector(null, 'Mailbox').provider).toBe('')
    expect(formProblems(formFromConnector(null, 'Mailbox')).base_url).toBe(
      'Write the mail server address',
    )
  })
})

describe('OCR', () => {
  it('names each task state', () => {
    expect(ocrStep({ state: 'Queued' }).label).toBe('Sending to the archive…')
    expect(ocrStep({ state: 'Submitted' }).label).toBe('Reading text…')
    expect(ocrStep({ state: 'Complete' }).tone).toBe('done')
    expect(ocrStep({ state: 'Failed', error_message: 'Sin red' })).toEqual({
      tone: 'error',
      label: 'Sin red',
    })
    expect(ocrStep(null)).toBe(null)
    expect(ocrReadable('application/pdf')).toBe(true)
    expect(ocrReadable('text/plain')).toBe(false)
  })
})

async function flush(n = 8) {
  for (let i = 0; i < n; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
function stubFetch(handler) {
  const fn = vi.fn(async (url, init) => {
    const method = String(url).split('.').pop()
    const body = JSON.parse(init.body || '{}')
    const [ok, message, status = ok ? 200 : 417] = handler(method, body)
    return { ok, status, json: async () => (ok ? { message } : message) }
  })
  vi.stubGlobal('fetch', fn)
  return fn
}
function serverError(text) {
  return {
    exc_type: 'ValidationError',
    _server_messages: JSON.stringify([JSON.stringify({ message: text })]),
  }
}

describe('«Read text (OCR)»', () => {
  let app, root
  async function mount(props, listeners = {}) {
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({
      render: () => h(ArchivoOcrAction, { ...props, ...listeners }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
  }
  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const base = {
    document: 'DOC-1',
    available: true,
    guard: null,
    task: null,
    has_text: false,
    extracted_text: '',
  }

  it('shows the guard in grey when OCR is not available', async () => {
    stubFetch(() => [
      true,
      { ...base, available: false, guard: 'Un administrador debe conectar…' },
    ])
    await mount({ document: 'DOC-1' })
    expect(root.textContent).toContain('Un administrador debe conectar…')
    expect(root.querySelector('button')).toBe(null)
  })
  it('offers to read again when the document has text', async () => {
    stubFetch(() => [true, { ...base, has_text: true, extracted_text: 'x' }])
    await mount({ document: 'DOC-1' })
    expect(root.textContent).toContain('Read text again (OCR)')
  })
  it('does not call the server for files that are text already', async () => {
    const fetchMock = stubFetch(() => [true, base])
    await mount({ document: 'DOC-1', mediaType: 'text/csv' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('requests, follows the task every 5 s and emits the text', async () => {
    vi.useFakeTimers()
    let calls = 0
    const fetchMock = stubFetch((method) => {
      if (method === 'request_ocr')
        return [true, { ...base, task: { name: 'T1', state: 'Queued' } }]
      calls += 1
      if (calls === 1) return [true, base]
      if (calls === 2)
        return [true, { ...base, task: { name: 'T1', state: 'Submitted' } }]
      return [
        true,
        {
          ...base,
          has_text: true,
          extracted_text: 'Total 116.00',
          task: { name: 'T1', state: 'Complete' },
        },
      ]
    })
    const onText = vi.fn()
    await mount({ document: 'DOC-1' }, { onText })
    root.querySelector('button').click()
    await flush()
    expect(root.textContent).toContain('Sending to the archive…')
    await vi.advanceTimersByTimeAsync(5000)
    await flush()
    expect(root.textContent).toContain('Reading text…')
    await vi.advanceTimersByTimeAsync(5000)
    await flush()
    expect(root.textContent).toContain('Text ready')
    expect(onText).toHaveBeenCalledWith('Total 116.00')
    const methods = fetchMock.mock.calls.map((c) =>
      String(c[0]).split('.').pop(),
    )
    expect(methods).toEqual([
      'ocr_status',
      'request_ocr',
      'ocr_status',
      'ocr_status',
    ])
  })
  it('shows a failure with its message and a retry', async () => {
    stubFetch(() => [
      true,
      {
        ...base,
        task: {
          name: 'T1',
          state: 'Failed',
          error_message: 'Paperless no responde',
        },
      },
    ])
    await mount({ document: 'DOC-1' })
    expect(root.textContent).toContain('Paperless no responde')
    expect(root.querySelector('button').textContent).toContain('Try again')
  })
})

describe('connection form', () => {
  let app, root
  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })
  it('shows the server refusal next to the form', async () => {
    const fetchMock = stubFetch(() => [
      false,
      serverError('Indica la cuenta de correo que se leerá.'),
    ])
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({
      render: () =>
        h(ConnectorForm, {
          company: 'ACME',
          connector: {
            name: 'DCON-2026-00002',
            connector_type: 'Mailbox',
            base_url: 'imaps://imap.gmail.com:993',
            remote_account: 'f@acme.mx',
            has_token: true,
            mail_rules: [
              {
                enabled: 1,
                sender: '@cfe.mx',
                subject: '',
                attachment_types: 'xml,pdf',
                visibility: 'Company',
              },
            ],
          },
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
    root.querySelector('form').dispatchEvent(new Event('submit'))
    await flush()
    expect(root.querySelector('[role="alert"]').textContent).toContain(
      'Indica la cuenta de correo que se leerá.',
    )
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.company).toBe('ACME')
    expect(body.values).not.toHaveProperty('api_token')
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      `/api/method/${connectorMethod('save')}`,
    )
  })
})

describe('the mail service picker', () => {
  let app, root
  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })
  async function mountForm(props = {}) {
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({
      render: () =>
        h(ConnectorForm, {
          company: 'ACME',
          type: 'Mailbox',
          providers: PROVIDERS,
          ...props,
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
  }
  function chip(key) {
    return root.querySelector(`[data-testid="mail-provider-${key}"]`)
  }
  it('saves the server of the service picked', async () => {
    const fetchMock = stubFetch(() => [true, { name: 'DCON-9' }])
    await mountForm()
    expect(root.textContent).toContain('Where the invoices arrive')
    expect(chip('otro').textContent).toContain('Other server')
    // Only «Other server» asks for an address.
    expect(root.querySelector('input[inputmode="url"]')).toBeNull()
    chip('gmail').click()
    await flush()
    expect(chip('gmail').getAttribute('aria-pressed')).toBe('true')
    const inputs = root.querySelectorAll('input')
    const account = [...inputs].find((i) => i.type === 'email')
    account.value = 'facturas@acme.mx'
    account.dispatchEvent(new Event('input'))
    const secret = [...inputs].find((i) => i.type === 'password')
    secret.value = 'app-pass'
    secret.dispatchEvent(new Event('input'))
    await flush()
    root.querySelector('form').dispatchEvent(new Event('submit'))
    await flush()
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.values.base_url).toBe('imaps://imap.gmail.com:993')
    expect(body.values.remote_account).toBe('facturas@acme.mx')
  })
  it('asks which Zoho server, and types a server of its own', async () => {
    await mountForm()
    chip('zoho').click()
    await flush()
    expect(root.textContent).toContain('Choose the server')
    chip('otro').click()
    await flush()
    expect(root.textContent).not.toContain('Choose the server')
    expect(root.querySelector('input[inputmode="url"]')).not.toBeNull()
  })
  it('picks a server of its own the site allows', async () => {
    const fetchMock = stubFetch(() => [true, { name: 'DCON-9' }])
    await mountForm({ otherServers: ['imaps://mail.acme.mx:993'] })
    chip('otro').click()
    await flush()
    expect(root.querySelector('input[inputmode="url"]')).toBeNull()
    // The only one allowed is chosen.
    expect(root.textContent).toContain('imaps://mail.acme.mx:993')
    const inputs = root.querySelectorAll('input')
    const account = [...inputs].find((i) => i.type === 'email')
    account.value = 'facturas@acme.mx'
    account.dispatchEvent(new Event('input'))
    const secret = [...inputs].find((i) => i.type === 'password')
    secret.value = 'app-pass'
    secret.dispatchEvent(new Event('input'))
    await flush()
    root.querySelector('form').dispatchEvent(new Event('submit'))
    await flush()
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.values.base_url).toBe('imaps://mail.acme.mx:993')
  })
  it('sends a server of its own to support when the site allows none', async () => {
    const fetchMock = stubFetch(() => [true, {}])
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await mountForm({ otherServers: [] })
    chip('otro').click()
    await flush()
    const address = root.querySelector('input[inputmode="url"]')
    address.value = 'imaps://mail.acme.mx:993'
    address.dispatchEvent(new Event('input'))
    await flush()
    expect(root.textContent).toContain(
      'Muelle support allows a mail server of your own',
    )
    expect(root.querySelector('input[type="email"]')).toBeNull()
    const buttons = [...root.querySelectorAll('button')]
    expect(
      buttons.find((b) => b.textContent.includes('Save connection')).disabled,
    ).toBe(true)
    buttons
      .find((b) => b.textContent.includes('Copy message for support'))
      .click()
    await flush()
    expect(writeText).toHaveBeenCalledWith(
      'Please allow our mail server imaps://mail.acme.mx:993 for the invoice mailbox in Archivos.',
    )
    root.querySelector('form').dispatchEvent(new Event('submit'))
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('stops at Outlook with why, and saves nothing', async () => {
    const fetchMock = stubFetch(() => [true, {}])
    await mountForm()
    chip('outlook').click()
    await flush()
    expect(root.querySelector('[role="alert"]').textContent).toContain(
      'Outlook / Office 365 only lets apps in',
    )
    expect(root.querySelector('input[type="email"]')).toBeNull()
    const save = [...root.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Save connection'),
    )
    expect(save.disabled).toBe(true)
    root.querySelector('form').dispatchEvent(new Event('submit'))
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the connections page', () => {
  let app, root
  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })
  let pageRouter
  async function mountPage(
    overview,
    path = '/archivos/conectores?company=ACME',
  ) {
    const fetchMock = stubFetch(() => [true, overview])
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/archivos',
          name: 'Archivos',
          component: { render: () => null },
        },
        {
          path: '/archivos/conectores',
          name: 'ArchivosConectores',
          component: ArchivosConectores,
        },
      ],
    })
    router.push(path)
    await router.isReady()
    pageRouter = router
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ render: () => h(ArchivosConectores) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(root)
    await flush(12)
    return fetchMock
  }
  const overview = {
    companies: ['ACME'],
    company: 'ACME',
    can_configure: true,
    automation_enabled: true,
    stopped: false,
    monthly_limit: 500,
    used_this_month: 500,
    types: ['Paperless', 'Mailbox'],
    kinds: ['Unknown', 'Invoice'],
    connectors: [
      {
        name: 'DCON-2026-00001',
        title: 'Archivo',
        company: 'ACME',
        connector_type: 'Paperless',
        enabled: 1,
        base_url: 'https://p.example.mx',
        remote_version: '3.0.5',
        api_version: 10,
        can_manage: true,
        health: {
          status: 'error',
          hint: 'La última consulta falló.',
          pending: 2,
          failed: 0,
          poll_minutes: 10,
          webhook: false,
        },
        backfill: { state: 'Idle', percent: 0, report: null },
      },
    ],
  }
  it('shows health, capacity and keeps the company on the way back', async () => {
    const fetchMock = await mountPage(overview)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      company: 'ACME',
    })
    const text = root.textContent
    expect(text).toContain('Connections')
    expect(text).not.toContain('Where Archivos brings documents')
    expect(text).toContain('Not working')
    expect(text).toContain('La última consulta falló.')
    expect(text).toContain('Paperless 3.0.5 · API 10')
    expect(text).toContain('500 of 500 documents used this month')
    expect(text).toContain('The monthly capacity is used up')
    expect(text).toContain('See what came in, in Archivos')
    const back = root.querySelector('a')
    expect(back.getAttribute('href')).toBe('/archivos?company=ACME')
    // Cards sit in one tonal ListGroup with no border on the article, and the
    // narrow-screen indent lives on the badge wrapper, not inside the pill.
    const group = root.querySelector('[data-ui-list-group]')
    expect(group).not.toBeNull()
    const card = group.querySelector('article')
    expect(card.className).not.toContain('border')
    const badgeWrap = card.querySelector('.pl-13')
    expect(badgeWrap).not.toBeNull()
    expect(badgeWrap.textContent).toContain('Not working')
    expect(badgeWrap.firstElementChild.className).not.toContain('pl-13')
  })
  it('explains the guards with a next step', async () => {
    await mountPage({
      ...overview,
      can_configure: false,
      automation_enabled: false,
      connectors: [],
    })
    const text = root.textContent
    expect(text).toContain('is not part of the plans yet')
    expect(text).not.toContain('Open my plan')
    // The guard says why and leads on: tell Muelle, or go back to the files.
    expect(text).toContain('Copy message for support')
    expect(text).toContain('Back to Archivos')
    expect(text).toContain('Only an administrator can set up connections')
    expect(text).toContain('Copy request for an administrator')
    expect(text).not.toContain('New connection')
  })
  it('says the plan once and leaves the cards without dead buttons', async () => {
    await mountPage({
      ...overview,
      automation_enabled: false,
      connectors: [
        {
          ...overview.connectors[0],
          health: {
            status: 'unlicensed',
            hint: 'Activa Documentos en tu plan.',
            pending: 0,
            failed: 0,
            poll_minutes: 10,
            webhook: false,
          },
        },
      ],
    })
    const text = root.textContent
    expect(text.split('is not part of the plans yet').length - 1).toBe(1)
    expect(text).toContain('Back to Archivos')
    expect(text).not.toContain('See what came in, in Archivos')
    expect(text).not.toContain('Activa Documentos en tu plan.')
    expect(text).not.toContain('Test connection')
    expect(text).not.toContain('Check now')
    expect(text).not.toContain('Not in your plan')
    expect(root.querySelectorAll('button').length).toBeLessThan(3)
  })
  it('formats connector dates and lists in the shop locale, not window.lang', () => {
    const prevCountry = window.country_code
    const prevLang = window.lang
    const prevHtml = document.documentElement.lang
    try {
      window.country_code = 'MX'
      window.lang = 'en'
      document.documentElement.lang = 'en-US'
      expect(eitherOf(['Gmail', 'Yahoo'])).toBe('Gmail o Yahoo')
      expect(formatWhen('2026-03-03 10:00:00')).toBe(
        formatWhen('2026-03-03 10:00:00', 'es-MX'),
      )
    } finally {
      window.country_code = prevCountry
      window.lang = prevLang
      document.documentElement.lang = prevHtml
    }
  })
  it('opens the new mailbox a link asked for, with its service chosen', async () => {
    await mountPage(
      { ...overview, mail_providers: PROVIDERS },
      '/archivos/conectores?company=ACME&nueva=correo&proveedor=zoho' +
        '&servidor=imaps%3A%2F%2Fimappro.zoho.com%3A993&cuenta=f%40acme.mx',
    )
    expect(root.textContent).toContain('New: Invoice mailbox')
    expect(
      root
        .querySelector('[data-testid="mail-provider-zoho"]')
        .getAttribute('aria-pressed'),
    ).toBe('true')
    expect(root.textContent).toContain('imappro.zoho.com')
    expect(root.querySelector('input[type="email"]').value).toBe('f@acme.mx')
  })
  it('opens a link that arrives while the page is open', async () => {
    await mountPage({ ...overview, mail_providers: PROVIDERS })
    expect(root.querySelector('[data-testid="mail-provider-gmail"]')).toBeNull()
    await pageRouter.push(
      '/archivos/conectores?company=ACME&nueva=correo&proveedor=gmail',
    )
    await flush(6)
    expect(
      root
        .querySelector('[data-testid="mail-provider-gmail"]')
        .getAttribute('aria-pressed'),
    ).toBe('true')
    // Another link to the open form sets its choice again.
    await pageRouter.push(
      '/archivos/conectores?company=ACME&nueva=correo&proveedor=yahoo&cuenta=y%40acme.mx',
    )
    await flush(6)
    expect(
      root
        .querySelector('[data-testid="mail-provider-yahoo"]')
        .getAttribute('aria-pressed'),
    ).toBe('true')
    expect(root.querySelector('input[type="email"]').value).toBe('y@acme.mx')
  })
  it('names the service of a connected mailbox on its card', async () => {
    await mountPage({
      ...overview,
      mail_providers: PROVIDERS,
      connectors: [
        {
          ...overview.connectors[0],
          name: 'DCON-2026-00003',
          title: 'Facturas',
          connector_type: 'Mailbox',
          base_url: 'imaps://imap.gmail.com:993',
          remote_account: 'f@acme.mx',
          mail_folder: 'INBOX',
          backfill: null,
        },
      ],
    })
    expect(root.textContent).toContain('Gmail · f@acme.mx · folder INBOX')
  })
  it('offers both types when nothing is connected yet', async () => {
    await mountPage({ ...overview, connectors: [] })
    expect(root.textContent).toContain('Nothing connected yet')
    expect(root.textContent).toContain('Paperless archive')
    expect(root.textContent).toContain('Invoice mailbox')
  })
})

describe('Spanish catalog', () => {
  it('has an es entry for every string of the connections page and OCR action', () => {
    const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
    const catalog = new Map()
    for (const m of po.matchAll(
      /^msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"/gm,
    ))
      catalog.set(m[1], m[2])
    const strings = []
    for (const file of [
      '../../src/pages/ArchivosConectores.vue',
      '../../src/components/archivos/ArchivoOcrAction.vue',
      '../../src/components/archivos/conectores/ConnectorCard.vue',
      '../../src/components/archivos/conectores/ConnectorForm.vue',
      '../../src/components/archivos/conectores/MailRulesEditor.vue',
      '../../src/components/archivos/conectores/RemotePicker.vue',
      '../../src/components/archivos/conectores/BackfillPanel.vue',
      '../../src/components/archivos/conectores/MappingsPanel.vue',
      '../../src/components/archivos/conectores/SetupPanel.vue',
    ]) {
      const source = readFileSync(resolve(here, file), 'utf8')
      strings.push(
        ...[...source.matchAll(/__\(\s*(['"])((?:(?!\1).)+)\1/gs)].map(
          (m) => m[2],
        ),
      )
    }
    const helpers = readFileSync(
      resolve(here, '../../src/utils/archivosConectores.js'),
      'utf8',
    )
    // Label tables and tr() calls in the helpers.
    strings.push(
      ...[...helpers.matchAll(/\btr\(\s*(['"])((?:(?!\1).)+)\1/gs)].map(
        (m) => m[2],
      ),
      ...[
        ...helpers.matchAll(
          /^\s+\w+: \[\s*'([^']+)',\s*'(?:gray|green|orange|red|blue|archive|mail)'/gm,
        ),
      ].map((m) => m[1]),
      ...[...helpers.matchAll(/\['\w+', '([^']+\{0\}[^']*)'\]/g)].map(
        (m) => m[1],
      ),
    )
    expect(strings.length).toBeGreaterThan(150)
    const missing = [...new Set(strings)].filter((text) => !catalog.get(text))
    expect(missing).toEqual([])
  })
})
