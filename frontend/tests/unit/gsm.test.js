// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  normalizeView,
  priceWithMarkup,
  publishReceipt,
  rowPrice,
  rowSubtitle,
  selectable,
  stateChip,
  VIEWS,
  viewTitle,
} from '@/composables/useGsmCatalogo'
import {
  checkReceipt,
  guessKind,
  inView,
  kindLabel,
  KINDS,
  normalizeView as normalizeView2,
  rowSubtitle as rowSubtitle2,
  stateChip as stateChip2,
  suggestTitle,
  VIEWS as VIEWS2,
} from '@/composables/useGsmFuentes'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call']),
)

describe('gsmCatalogo', () => {
  const row = (over = {}) => ({
    offering: 'Tyrone-2849',
    title: 'GSMA Blacklist Status Check',
    group: 'Generic Checks',
    delivery_time: '1-5 Min',
    state: 'sin_publicar',
    sellable: true,
    suggested: '3',
    price: null,
    excluded: null,
    blocked: null,
    ...over,
  })

  describe('Servidor GSM › Catálogo', () => {
    it('leads with «Todas» and opens on what is not on sale yet', () => {
      expect(VIEWS[0].value).toBe('todas')
      expect(normalizeView('')).toBe('sin_publicar')
      expect(normalizeView('en_venta')).toBe('en_venta')
      expect(normalizeView('x')).toBe('sin_publicar')
      expect(viewTitle('excluidos')).toBe('Never sold')
    })

    it('shows the price on sale, else what it would sell for, never a price it cannot have', () => {
      expect(rowPrice(row({ state: 'en_venta', price: '5' }), 'MXN')).toMatch(
        /5/,
      )
      expect(rowPrice(row(), 'MXN')).toMatch(/3/)
      expect(rowPrice(row({ sellable: false, state: 'excluido' }), 'MXN')).toBe(
        '',
      )
    })

    it('says why a service can never be sold instead of its group', () => {
      expect(rowSubtitle(row())).toBe('Generic Checks, 1-5 Min')
      expect(rowSubtitle(row({ excluded: 'Quita iCloud sin el dueño' }))).toBe(
        'Quita iCloud sin el dueño',
      )
      expect(rowSubtitle(row({ blocked: 'Servicio gratuito' }))).toBe(
        'Servicio gratuito',
      )
    })

    it('picks only what can go on sale', () => {
      expect(selectable(row())).toBe(true)
      expect(selectable(row({ state: 'en_venta' }))).toBe(false)
      expect(selectable(row({ sellable: false, state: 'excluido' }))).toBe(
        false,
      )
    })

    it('rounds the marked-up price up to whole pesos like the server', () => {
      expect(priceWithMarkup('1.68', 25)).toBe(3)
      expect(priceWithMarkup(40, 25)).toBe(50)
      expect(priceWithMarkup(0, 25)).toBeNull()
      expect(priceWithMarkup(10, -1)).toBeNull()
    })

    it('reads the publish answer as one line plus what stayed out', () => {
      expect(
        publishReceipt({
          published: [{ offering: 'a' }, { offering: 'b', already: true }],
        }).line,
      ).toBe('1 on sale')
      const r = publishReceipt({
        published: [{ offering: 'a' }],
        skipped: [{ offering: 'c', reason: 'x' }],
      })
      expect(r.line).toBe('1 on sale, 1 left out')
      expect(r.skipped).toHaveLength(1)
    })

    it('colours a state, never a selection', () => {
      expect(stateChip('en_venta').tone).toBe('success')
      expect(stateChip('excluido').tone).toBe('danger')
      expect(stateChip('sin_publicar').tone).toBe('neutral')
    })
  })
})

describe('gsmFuentes', () => {
  const row = (over = {}) => ({
    name: 'a1',
    title: 'Z3X Team',
    kind: 'telegram',
    url: 'https://t.me/z3x_news',
    enabled: true,
    on_site: true,
    state: 'ok',
    last_ok: null,
    error: '',
    count: 0,
    ...over,
  })

  describe('Servidor GSM › Fuentes de novedades', () => {
    it('leads with «Todas» and falls back to it', () => {
      expect(VIEWS2[0].value).toBe('todas')
      expect(normalizeView2('nope')).toBe('todas')
      expect(normalizeView2('con_fallas')).toBe('con_fallas')
    })

    it('filters the views', () => {
      const rows = [
        row(),
        row({ name: 'b', enabled: false, state: 'off' }),
        row({ name: 'c', state: 'failing' }),
      ]
      expect(rows.filter((r) => inView(r, 'todas'))).toHaveLength(3)
      expect(
        rows.filter((r) => inView(r, 'activas')).map((r) => r.name),
      ).toEqual(['a1', 'c'])
      expect(
        rows.filter((r) => inView(r, 'con_fallas')).map((r) => r.name),
      ).toEqual(['c'])
    })

    it('guesses the kind from the pasted link, like the server', () => {
      expect(guessKind('https://t.me/z3x_news')).toBe('telegram')
      expect(guessKind('@GriffinUnlocker')).toBe('telegram')
      expect(guessKind('https://octoplusbox.com/en/news/', '/en/news/')).toBe(
        'page',
      )
      expect(guessKind('https://chimeratool.com/es/rss')).toBe('feed')
      expect(KINDS.map((k) => k.value)).toEqual(['feed', 'telegram', 'page'])
    })

    it('suggests a name from the channel or the site', () => {
      expect(suggestTitle('https://t.me/s/z3x_news')).toBe('z3x_news')
      expect(suggestTitle('@GriffinUnlocker')).toBe('GriffinUnlocker')
      expect(suggestTitle('https://www.chimeratool.com/es/rss')).toBe(
        'chimeratool.com',
      )
      expect(suggestTitle('no es un enlace')).toBe('')
    })

    it('says how each source is doing in words, the failure first', () => {
      expect(stateChip2('failing')).toEqual({
        label: 'Failing',
        tone: 'danger',
      })
      expect(stateChip2('ok').tone).toBe('success')
      expect(
        rowSubtitle2(
          row({ state: 'failing', error: 't.me respondió 404.', count: 3 }),
        ),
      ).toBe(`${kindLabel('telegram')} · t.me respondió 404. · 3 items`)
      expect(rowSubtitle2(row({ count: 1, on_site: false }))).toBe(
        `${kindLabel('telegram')} · 1 item · team only`,
      )
    })

    it('reads the result of a save or a check', () => {
      expect(checkReceipt({ ok: true, new: 3 })).toEqual({
        ok: true,
        line: 'Read: 3 new items',
      })
      expect(checkReceipt({ ok: true, new: 0, unchanged: true }).line).toBe(
        'Read: nothing new',
      )
      expect(
        checkReceipt({ ok: false, error: 'La dirección no es pública.' }),
      ).toEqual({
        ok: false,
        line: 'La dirección no es pública.',
      })
    })
  })
})
