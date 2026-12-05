// An es-MX tenant reads print failures, call states and SLA badges in
// Spanish: each word goes through the app's dictionary (here built from
// crm/locale/es.po, as the server ships it), and the files that showed English
// keep no raw English for a person to read.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  looksEnglish,
  parsePo,
  translationCalls,
} from './helpers/spanishCopy.js'

const qz = vi.hoisted(() => ({
  websocket: {
    isActive: vi.fn(() => false),
    connect: vi.fn(async () => {
      throw new Error('refused')
    }),
    setClosedCallbacks: vi.fn(),
  },
  security: {
    setCertificatePromise: vi.fn(),
    setSignatureAlgorithm: vi.fn(),
    setSignaturePromise: vi.fn(),
  },
  printers: { find: vi.fn(async () => []) },
  configs: { create: vi.fn() },
  print: vi.fn(async () => {}),
}))
vi.mock('qz-tray', () => ({ default: qz }))

import {
  QZ_UNAVAILABLE,
  QzError,
  listQzPrinters,
  printLabelPdfViaQz,
} from '@/services/doco/qzTray'
import {
  backendName,
  failedNote,
  fallbackNote,
} from '@/services/doco/printListener'
import { directProblem } from '@/composables/etiquetasDirecto'
import { liveCallStatus, statusLabelMap } from '@/utils/callStatus'
import {
  communicationStatusLabel,
  slaBadge,
  slaOutcome,
  slaResponseLabel,
} from '@/utils/sla'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = resolve(here, '../../src')
const catalog = parsePo(
  readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8'),
)

// translation.js over es.po: `message:context` first, then the bare message.
function spanish(message, replace, context = null) {
  const text =
    (context && catalog.get(`${context}\u0004${message}`)) ||
    catalog.get(`\u0004${message}`) ||
    message
  return text.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

const english = globalThis.__
const sysdefaults = window.sysdefaults
beforeAll(() => {
  globalThis.__ = spanish
  window.__ = spanish
  window.sysdefaults = {
    ...sysdefaults,
    date_format: 'dd-mm-yyyy',
    time_format: 'HH:mm:ss',
  }
})
afterAll(() => {
  globalThis.__ = english
  window.__ = english
  window.sysdefaults = sysdefaults
})

const QZ_CLOSED =
  'Muelle QZ no está abierto en este equipo. Ábrelo y vuelve a intentar.'

describe('print failures', () => {
  it('say QZ is closed in Spanish and keep a code to classify', async () => {
    const error = await listQzPrinters().catch((e) => e)
    expect(error).toBeInstanceOf(QzError)
    expect(error.code).toBe(QZ_UNAVAILABLE)
    expect(error.message).toBe(QZ_CLOSED)
    expect(directProblem(error, 'M110S')).toContain(
      'Muelle QZ no está abierto en este equipo.',
    )
  })

  it('name what is missing before printing', async () => {
    await expect(
      printLabelPdfViaQz('', { printerName: 'M110S', widthMm: 1, heightMm: 1 }),
    ).rejects.toThrow('No hay nada que imprimir.')
    await expect(
      printLabelPdfViaQz('JVBERi0x', {
        printerName: '',
        widthMm: 1,
        heightMm: 1,
      }),
    ).rejects.toThrow('No hay impresora elegida para Muelle QZ en este equipo.')
  })

  it('leave a Spanish note on the print job when a backend fails', () => {
    expect(backendName('browser_normal')).toBe('el navegador')
    expect(
      fallbackNote('browser_qz', new QzError(QZ_UNAVAILABLE), 'browser_normal'),
    ).toBe(
      'No se pudo imprimir con Muelle QZ: Muelle QZ no está abierto en este equipo. Ábrelo y vuelve a intentar. Se imprimió con el navegador.',
    )
    expect(
      failedNote(
        'browser_qz',
        new QzError('qz_no_printer'),
        'browser_normal',
        new Error('timeout'),
      ),
    ).toBe(
      'No se pudo imprimir con Muelle QZ: No hay impresora elegida para Muelle QZ en este equipo. Con el navegador tampoco: timeout',
    )
  })
})

describe('call states', () => {
  it('read as a call: sonando, contestada, en curso', () => {
    expect(statusLabelMap.Ringing).toBe('Sonando')
    expect(statusLabelMap.Completed).toBe('Contestada')
    expect(statusLabelMap['In Progress']).toBe('En curso')
    expect(statusLabelMap.Canceled).toBe('Cancelada')
    expect(statusLabelMap['No Answer']).toBe('Llamada perdida')
  })

  it("show the softphone's live line in Spanish", () => {
    expect(liveCallStatus('Calling...')).toBe('Llamando...')
    expect(liveCallStatus('In progress')).toBe('En curso')
    expect(liveCallStatus('No answer')).toBe('No contestó')
    expect(liveCallStatus('Call ended')).toBe('Llamada terminada')
    expect(liveCallStatus('Incoming call')).toBe('Llamada entrante')
    expect(liveCallStatus(undefined)).toBe('')
    expect(liveCallStatus('toString')).toBe('')
  })
})

describe('the SLA badge', () => {
  const NOW = new Date('2026-12-05T12:00:00')

  it('says a closed SLA was met or missed, and how long the answer took', () => {
    expect(slaOutcome('Fulfilled')).toBe('Cumplido')
    expect(slaOutcome('Failed')).toBe('Vencido')
    const met = {
      sla_status: 'Fulfilled',
      first_response_time: 3600,
      first_responded_on: '2026-12-05 10:00:00',
    }
    expect(slaBadge(met, { now: NOW, withTime: true })).toMatchObject({
      label: 'Cumplido en 1h 0m 0s',
      color: 'green',
    })
    expect(slaBadge(met, { now: NOW }).label).toBe('Cumplido')
    expect(
      slaBadge(
        { sla_status: 'Failed', first_response_time: 90 },
        { now: NOW, withTime: true },
      ),
    ).toMatchObject({ label: 'Vencido, respondido en 1m 30s', color: 'red' })
    expect(slaBadge({ sla_status: 'Failed' }, { now: NOW })).toMatchObject({
      label: 'Vencido',
      tooltip: 'Vencido',
    })
  })

  it('counts down to a due answer, in less than a minute either way', () => {
    const due = (seconds) => ({
      sla_status: 'First Response Due',
      response_by: new Date(NOW.getTime() + seconds * 1000).toISOString(),
    })
    expect(slaBadge(due(30), { now: NOW })).toMatchObject({
      label: 'En menos de un minuto',
      color: 'orange',
    })
    expect(slaBadge(due(-30), { now: NOW })).toMatchObject({
      label: 'Hace menos de un minuto',
      color: 'red',
    })
    expect(slaBadge({ sla_status: '' })).toBeNull()
  })

  it('names the response and the conversation status', () => {
    expect(slaResponseLabel({})).toBe('Primera respuesta')
    expect(
      slaResponseLabel({
        sla_status: 'Rolling Response Due',
        first_responded_on: '2026-12-05 09:00:00',
        last_responded_on: '2026-12-05 11:00:00',
      }),
    ).toBe('Siguiente respuesta')
    expect(communicationStatusLabel('Open')).toBe('Abierta')
    expect(communicationStatusLabel('Replied')).toBe('Respondida')
    expect(communicationStatusLabel('Esperando cliente')).toBe(
      'Esperando cliente',
    )
  })
})

describe('the files that showed English', () => {
  const read = (path) => readFileSync(resolve(SRC, path), 'utf8')

  it('throw no raw English error a person can read', () => {
    // An Error built from a literal message or a template literal. silentPrint's
    // readiness checks fail inside the module (logged, then it prints anyway);
    // what silentPrint() itself rejects with reaches the print job.
    const silent = read('services/doco/silentPrint.ts')
    for (const [path, source] of [
      ['services/doco/qzTray.ts', read('services/doco/qzTray.ts')],
      [
        'services/doco/printListener.ts',
        read('services/doco/printListener.ts'),
      ],
      [
        'silentPrint()',
        silent.slice(silent.indexOf('export function silentPrint(')),
      ],
    ])
      expect(source.match(/new Error\(\s*['"`]/g), path).toBeNull()
    expect(silent).not.toMatch(/>Print view unavailable</)
  })

  it('translate a live call state and an SLA through their helpers', () => {
    expect(read('components/Telephony/ExotelCallUI.vue')).not.toMatch(
      /__\(callStatus\)/,
    )
    const sla = read('components/SLASection.vue')
    expect(sla).not.toMatch(/' in '/)
    expect(sla).not.toMatch(/__\(s\.(label|tooltipText)\)/)
    for (const page of ['pages/Deals.vue', 'pages/Leads.vue'])
      expect(read(page), page).toMatch(/slaBadge\(/)
    expect(read('components/Modals/CallLogDetailModal.vue')).not.toMatch(
      /' Call'|\? 'Lead' : 'Deal'/,
    )
  })

  it('give every word they translate a Spanish msgstr', () => {
    const missing = []
    for (const path of [
      'services/doco/qzTray.ts',
      'services/doco/printListener.ts',
      'services/doco/silentPrint.ts',
      'utils/callStatus.js',
      'utils/sla.js',
      'composables/push.js',
    ])
      for (const { msgid, context, template } of translationCalls(read(path)))
        if (
          !template &&
          looksEnglish(msgid) &&
          !catalog.get(`${context}\u0004${msgid}`) &&
          !catalog.get(`\u0004${msgid}`)
        )
          missing.push(`${path} → ${msgid}${context ? ` [${context}]` : ''}`)
    expect(missing).toEqual([])
  })
})
