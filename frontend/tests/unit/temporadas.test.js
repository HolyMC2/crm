// Ventas › Temporadas: the shop's seasons and how far ahead they are suggested
// (composables/useTemporadas.js, pages/Temporadas.vue). Pure helpers first, then
// the page against a mocked doco_marketing.api.seasons: the list, a shop without
// seasons, the sheet's save as the server stores it, the lead time, a reader.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const state = vi.hoisted(() => ({ calls: [], answers: {} }))
vi.mock('frappe-ui', () => ({
  call: async (method, args) => {
    state.calls.push([method, args])
    const answer = state.answers[method.split('.').pop()]
    if (answer instanceof Error) throw answer
    return typeof answer === 'function' ? answer(args) : answer
  },
  toast: { success: () => {}, error: () => {} },
}))
vi.mock('@/documentos/tools', () => ({
  BTN: { filled: 'filled', text: 'text', tonal: 'tonal', danger: 'danger' },
}))
vi.mock('@/composables/useCompras', () => ({
  problemOf: (error) => ({ kind: 'error', detail: String(error?.message) }),
}))
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: { props: ['title'], setup: (p) => () => h('h1', p.title) },
    ListGroup: {
      setup:
        (_p, { slots }) =>
        () =>
          h('div', slots.default?.()),
    },
    EmptyState: {
      props: ['title', 'message', 'action'],
      emits: ['action'],
      setup:
        (p, { emit }) =>
        () =>
          h('div', { 'data-empty': '' }, [
            h('p', p.title),
            h('p', p.message),
            p.action
              ? h(
                  'button',
                  { 'data-empty-action': '', onClick: () => emit('action') },
                  p.action,
                )
              : null,
          ]),
    },
    ListRow: {
      props: ['title', 'subtitle'],
      setup:
        (p, { slots, attrs }) =>
        () =>
          h('button', { onClick: attrs.onClick, 'data-row': '' }, [
            h('span', p.title),
            h('span', p.subtitle),
            slots.trailing?.(),
          ]),
    },
    StatusChip: { props: ['label'], setup: (p) => () => h('span', p.label) },
    Fab: {
      props: ['label'],
      setup:
        (p, { attrs }) =>
        () =>
          h('button', { 'data-fab': '', onClick: attrs.onClick }, p.label),
    },
    Field: {
      props: ['modelValue', 'label', 'type', 'options'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h('input', {
            ...attrs,
            'aria-label': p.label,
            value: p.modelValue,
            onInput: (e) => emit('update:modelValue', e.target.value),
          }),
    },
    Switch: {
      props: ['modelValue', 'label'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h('button', {
            ...attrs,
            type: 'button',
            role: 'switch',
            'aria-checked': String(Boolean(p.modelValue)),
            onClick: () => emit('update:modelValue', !p.modelValue),
          }),
    },
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('section', { 'data-sheet': '' }, [
                h('h2', p.title),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})

globalThis.__ ??= (text, args = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, index) => args[index] ?? '')

const T = await import('@/composables/useTemporadas')

const NAVIDAD = {
  name: 'Navidad',
  season_name: 'Navidad',
  emoji: '🎄',
  starts_mmdd: '12-01',
  ends_mmdd: '12-25',
  hashtags: '#Navidad',
  visual_hints: 'luces',
  enabled: 1,
}

describe('useTemporadas', () => {
  it('reads a window as days and months in the reader’s language', () => {
    expect(T.windowText('12-01', '12-25', 'es-MX')).toMatch(
      /^1 dic\.? – 25 dic\.?$/,
    )
    expect(T.windowText('12-26', '01-06', 'es-MX')).toMatch(
      /^26 dic\.? – 6 ene\.?$/,
    )
    expect(T.windowText('12-01', '12-25', 'en-US')).toBe('Dec 1 – Dec 25')
    expect(T.windowText('02-29', '03-01', 'en-US')).toBe('Feb 29 – Mar 1')
  })

  it('splits and joins month-day, refusing a day the month never has', () => {
    expect(T.splitMmdd('5-1')).toEqual({ month: '05', day: '01' })
    expect(T.splitMmdd('diciembre')).toEqual({ month: '', day: '' })
    expect(T.joinMmdd('2', '29')).toBe('02-29')
    expect(T.joinMmdd('02', '30')).toBe('')
    expect(T.joinMmdd('04', '31')).toBe('')
    expect(T.joinMmdd('', '10')).toBe('')
    expect(T.fitDay('02', '31')).toBe('')
    expect(T.fitDay('03', '31')).toBe('31')
    expect(T.dayOptions('02')).toHaveLength(29)
    expect(T.dayOptions('')).toHaveLength(31)
  })

  it('names the twelve months in the reader’s language', () => {
    const months = T.monthOptions('es-MX')
    expect(months).toHaveLength(12)
    expect(months[0]).toEqual({ value: '01', label: 'Enero' })
    expect(T.monthOptions('en-US')[11].label).toBe('December')
  })

  it('a row reads its emoji and name, then its window and hashtags', () => {
    expect(T.rowTitle(NAVIDAD)).toBe('🎄 Navidad')
    expect(T.rowSubtitle(NAVIDAD, 'en-US')).toBe('Dec 1 – Dec 25, #Navidad')
    expect(T.rowSubtitle({ ...NAVIDAD, hashtags: '' }, 'en-US')).toBe(
      'Dec 1 – Dec 25',
    )
  })

  it('offers the lead-time choices and keeps the stored value among them', () => {
    const page = { lead_choices: [7, 14, 21, 30, 45], lead_days: 10 }
    expect(T.leadOptions(page).map((o) => o.value)).toEqual([
      7, 10, 14, 21, 30, 45,
    ])
    expect(T.leadOptions(page)[0].label).toBe('7 days')
  })

  it('the sheet says what is missing before it saves', () => {
    const form = T.formFor(null)
    expect(form.enabled).toBe(true)
    expect(T.formProblem(form)).toBe('Give the season a name.')
    Object.assign(form, { season_name: 'Día del Padre', startMonth: '06' })
    expect(T.formProblem(form)).toBe('Pick the day it starts.')
    Object.assign(form, { startDay: '05', endMonth: '06', endDay: '31' })
    expect(T.formProblem(form)).toBe('Pick the day it ends.')
    form.endDay = '21'
    expect(T.formProblem(form)).toBe('')
    expect(T.seasonPayload(form)).toEqual({
      season_name: 'Día del Padre',
      emoji: '',
      starts_mmdd: '06-05',
      ends_mmdd: '06-21',
      hashtags: '',
      visual_hints: '',
      enabled: 1,
    })
  })

  it('a stored season fills the sheet as it is', () => {
    const form = T.formFor({ ...NAVIDAD, enabled: 0 })
    expect(form).toMatchObject({
      open: true,
      name: 'Navidad',
      startMonth: '12',
      startDay: '01',
      endMonth: '12',
      endDay: '25',
      enabled: false,
    })
    expect(T.seasonPayload(form).enabled).toBe(0)
  })
})

const here = dirname(fileURLToPath(import.meta.url))
const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')

describe('Temporadas speaks es-MX', () => {
  it('names the Ventas entry and the page in Spanish', () => {
    expect(po).toMatch(/\nmsgid "Seasons"\nmsgstr "Temporadas"/)
    expect(po).toMatch(
      /msgctxt "Temporadas"\nmsgid "Suggest them ahead"\nmsgstr "Sugerirlas con anticipación"/,
    )
  })
})

const HALLOWEEN = {
  ...NAVIDAD,
  name: 'Halloween',
  season_name: 'Halloween',
  emoji: '🎃',
  starts_mmdd: '10-15',
  ends_mmdd: '10-31',
  hashtags: '',
  enabled: 0,
}
const PAGE = {
  seasons: [NAVIDAD, HALLOWEEN],
  lead_days: 14,
  lead_choices: [7, 14, 21, 30, 45],
  lead_min: 1,
  lead_max: 90,
  can_create: true,
  can_write: true,
  can_delete: true,
  can_set_lead: true,
  country: 'Mexico',
}

let app
let host
const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
async function mountPage(page = PAGE) {
  state.answers.get_page = structuredClone(page)
  const { default: Temporadas } = await import('@/pages/Temporadas.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(Temporadas) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  await flush()
}
const $ = (sel) => host.querySelector(sel)
const $$ = (sel) => [...host.querySelectorAll(sel)]
async function type(sel, value) {
  const el = $(sel)
  el.value = value
  el.dispatchEvent(new Event('input'))
  await nextTick()
}
const submit = async () => {
  $('#temporada-form').dispatchEvent(new Event('submit', { cancelable: true }))
  await flush()
}

describe('Temporadas page', () => {
  beforeEach(() => {
    state.calls.length = 0
    state.answers = {}
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  it('lists the seasons in the order the server gives, the switched-off one marked', async () => {
    await mountPage()
    expect(state.calls[0][0]).toBe('doco_marketing.api.seasons.get_page')
    const rows = $$('[data-temporada]')
    expect(rows.map((r) => r.dataset.temporada)).toEqual([
      'Navidad',
      'Halloween',
    ])
    expect(rows[1].textContent).toContain('Off')
    expect(rows[0].textContent).not.toContain('Off')
    expect(rows[0].textContent).toContain('#Navidad')
  })

  it('a shop without seasons is offered to add one', async () => {
    await mountPage({ ...PAGE, seasons: [] })
    expect($('[data-empty]').textContent).toContain('No seasons yet')
    $('[data-empty-action]').click()
    await flush()
    expect($('[data-sheet]').textContent).toContain('New season')
  })

  it('a new season is saved as the server stores it, and the list shows it', async () => {
    const saved = {
      ...NAVIDAD,
      name: 'Día del Padre',
      season_name: 'Día del Padre',
      starts_mmdd: '06-05',
      ends_mmdd: '06-21',
    }
    state.answers.save_season = () => ({
      ...structuredClone(PAGE),
      seasons: [saved, NAVIDAD, HALLOWEEN],
    })
    await mountPage()
    $('[data-fab]').click()
    await flush()
    await type('[data-temporada-nombre]', 'Día del Padre')
    await type('[data-temporada-inicia-mes]', '06')
    await type('[data-temporada-inicia-dia]', '05')
    await type('[data-temporada-termina-mes]', '06')
    await submit()
    expect($('[data-temporada-problema]').textContent).toContain(
      'Pick the day it ends.',
    )
    expect(state.calls.some(([m]) => m.endsWith('save_season'))).toBe(false)
    await type('[data-temporada-termina-dia]', '21')
    await submit()
    const [method, args] = state.calls.at(-1)
    expect(method).toBe('doco_marketing.api.seasons.save_season')
    expect(args).toEqual({
      season: {
        season_name: 'Día del Padre',
        emoji: '',
        starts_mmdd: '06-05',
        ends_mmdd: '06-21',
        hashtags: '',
        visual_hints: '',
        enabled: 1,
      },
      name: undefined,
    })
    expect($('[data-sheet]')).toBeNull()
    expect($$('[data-temporada]').map((r) => r.dataset.temporada)).toContain(
      'Día del Padre',
    )
  })

  it('a row opens its season and a change keeps its name', async () => {
    state.answers.save_season = () => structuredClone(PAGE)
    await mountPage()
    $$('[data-row]')[0].click()
    await flush()
    expect($('[data-temporada-nombre]').value).toBe('Navidad')
    $('[data-temporada-activa]').click()
    await nextTick()
    await submit()
    const [, args] = state.calls.at(-1)
    expect(args.name).toBe('Navidad')
    expect(args.season.enabled).toBe(0)
  })

  it('a tapped lead time is saved and the page shows what the server kept', async () => {
    state.answers.set_lead_days = ({ days }) => ({
      ...structuredClone(PAGE),
      lead_days: days,
    })
    await mountPage()
    $('[data-testid="temporadas-anticipacion-21"]').click()
    await flush()
    expect(state.calls.at(-1)).toEqual([
      'doco_marketing.api.seasons.set_lead_days',
      { days: 21 },
    ])
    expect(
      $('[data-testid="temporadas-anticipacion-21"]').getAttribute(
        'aria-pressed',
      ),
    ).toBe('true')
  })

  it('only the owner changes the lead time; the others read why', async () => {
    await mountPage({ ...PAGE, can_set_lead: false })
    expect($('[data-testid="temporadas-anticipacion-21"]').disabled).toBe(true)
    expect($('[data-temporadas-anticipacion-dueno]')).not.toBeNull()
  })

  it('a reader without write rights sees the season but no save', async () => {
    await mountPage({
      ...PAGE,
      can_write: false,
      can_create: false,
      can_delete: false,
    })
    expect($('[data-fab]')).toBeNull()
    $$('[data-row]')[0].click()
    await flush()
    expect($('[data-temporada-guardar]')).toBeNull()
    expect($('[data-sheet]').textContent).toContain(
      'Only a marketing manager changes the seasons.',
    )
  })
})
