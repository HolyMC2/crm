import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import ActionCard from '@/components/assistant/ActionCard.vue'
import {
  extractRollbackToken,
  parsePowerPreview,
  stripRollbackTokenProse,
} from '@/components/assistant/powerCompilerCard'

const SAMPLE_TOKEN = `poder-undo:${'a'.repeat(64)}`

const MULTIPART_DOCO_CARD = {
  id: 'agr:RUN-99:p1:a',
  summary: 'Configurar poder · 3 líneas',
  detail: [
    '• 1. Dato propio «IMEI de garantía» (Texto) en Orden de taller',
    '↳ Visible: En ficha, En lista, En ticket · Ver en /crm/negocio/campos',
    '• 2. Regla «Orden sin mover 3 días»: Cuando: Cuando una orden de taller lleva días sin moverse · Si: Días sin movimiento es mayor o igual que 3 · Haz: Crear pendiente («Revisar orden de {{party}}»)',
    '↳ Habría disparado 4 veces esta semana (REP-001, REP-002) · Ejecuta automático (tope 10/día) · Ver en /crm/disparadores',
    '• 3. Botón rápido «Marcar listo y avisar» en Orden de taller · Haz: Dejar nota en el registro',
    '↳ Ejecuta en 1 toque · Ver en /crm/disparadores',
  ].join('\n'),
  confirm: 'agr:RUN-99:p1:a',
  change: 'agr:RUN-99:p1:r',
}

describe('Power Compiler approval card', () => {
  const mounted = []

  afterEach(() => {
    while (mounted.length) {
      const { app, el } = mounted.pop()
      app.unmount()
      el.remove()
    }
  })

  function mountCard(props, { width = 390 } = {}) {
    const el = document.createElement('div')
    el.style.width = `${width}px`
    document.body.appendChild(el)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/negocio/campos', component: { render: () => null } },
        { path: '/disparadores', component: { render: () => null } },
        { path: '/:p(.*)*', component: { render: () => null } },
      ],
    })
    const pushSpy = vi.spyOn(router, 'push')
    const events = {
      confirm: vi.fn(),
      no: vi.fn(),
      navigate: vi.fn(),
      undo: vi.fn(),
    }
    const app = createApp({
      render: () =>
        h(ActionCard, {
          ...props,
          onConfirm: events.confirm,
          onNo: events.no,
          onNavigate: events.navigate,
          onUndo: events.undo,
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(el)
    mounted.push({ app, el })
    return { el, router, pushSpy, events }
  }

  it('parses multi-part doco approval card text into fields, rules, buttons, dry-run and deep links', () => {
    const preview = parsePowerPreview(MULTIPART_DOCO_CARD)
    expect(preview).not.toBeNull()
    expect(preview.summary).toBe('Configurar poder')
    expect(preview.items).toHaveLength(3)

    expect(preview.items[0]).toMatchObject({
      kind: 'campo',
      title: 'IMEI de garantía',
      meta: 'Texto · Orden de taller',
      placement: 'En ficha, En lista, En ticket',
      to: '/negocio/campos',
      href: '/crm/negocio/campos',
    })

    expect(preview.items[1]).toMatchObject({
      kind: 'regla',
      title: 'Orden sin mover 3 días',
      cuando: 'Cuando una orden de taller lleva días sin moverse',
      si: 'Días sin movimiento es mayor o igual que 3',
      haz: 'Crear pendiente («Revisar orden de {{party}}»)',
      dryRunCount: 4,
      dryRunChip: 'Habría disparado 4 veces esta semana',
      safetyNote: 'Ejecuta automático (tope 10/día)',
      to: '/disparadores',
      href: '/crm/disparadores',
    })

    expect(preview.items[2]).toMatchObject({
      kind: 'boton',
      title: 'Marcar listo y avisar',
      meta: 'Orden de taller',
      haz: 'Dejar nota en el registro',
      safetyNote: 'Ejecuta en 1 toque',
      to: '/disparadores',
    })

    expect(preview.deepLinks.map((l) => l.href)).toEqual([
      '/crm/negocio/campos',
      '/crm/disparadores',
    ])
  })

  it('returns null for ordinary non-power action cards', () => {
    expect(
      parsePowerPreview({
        id: 'agr:RUN-1:p1:a',
        summary: 'Pendiente personal',
        detail: '«Llamar a cliente» sobre Customer C-1',
        confirm: 'agr:RUN-1:p1:a',
        change: 'agr:RUN-1:p1:r',
      }),
    ).toBeNull()
  })

  it('extracts valid rollback tokens and ignores malformed ones', () => {
    expect(
      extractRollbackToken(
        `Listo · /crm/disparadores · Deshacer: ${SAMPLE_TOKEN}`,
      ),
    ).toBe(SAMPLE_TOKEN)
    expect(extractRollbackToken({ rollbackToken: SAMPLE_TOKEN })).toBe(
      SAMPLE_TOKEN,
    )
    expect(extractRollbackToken('poder-undo:not-a-valid-hex')).toBe('')
    expect(extractRollbackToken(null)).toBe('')
  })

  it.each([
    { label: 'phone (360px)', width: 360 },
    { label: 'desktop (1440px)', width: 1440 },
  ])(
    'renders Field badge, Rule Cuando/Si/Haz, Button badge, dry-run chip and ≥44px deep links on $label',
    async ({ width }) => {
      const { el, pushSpy, events } = mountCard(
        { card: MULTIPART_DOCO_CARD },
        { width },
      )
      await nextTick()

      expect(
        el.querySelector('[data-testid="power-compiler-preview"]'),
      ).not.toBeNull()
      expect(
        el.querySelector('[data-testid="power-badge-campo"]'),
      ).not.toBeNull()
      expect(
        el.querySelector('[data-testid="power-badge-regla"]'),
      ).not.toBeNull()
      expect(
        el.querySelector('[data-testid="power-badge-boton"]'),
      ).not.toBeNull()

      const ruleSummary = el.querySelector('[data-testid="power-rule-summary"]')
      expect(ruleSummary?.textContent).toContain(
        'Cuando una orden de taller lleva días sin moverse',
      )
      expect(ruleSummary?.textContent).toContain(
        'Días sin movimiento es mayor o igual que 3',
      )
      expect(ruleSummary?.textContent).toContain(
        'Crear pendiente («Revisar orden de {{party}}»)',
      )

      const dryChip = el.querySelector('[data-testid="power-dry-run-chip"]')
      expect(dryChip?.textContent?.trim()).toBe(
        'Habría disparado 4 veces esta semana',
      )

      const links = [...el.querySelectorAll('[data-testid="power-deep-link"]')]
      expect(links).toHaveLength(2)
      expect(links.map((a) => a.getAttribute('href'))).toEqual([
        '/crm/negocio/campos',
        '/crm/disparadores',
      ])
      // Every deep link keeps ≥ 44px touch target (`min-h-11`).
      for (const link of links) {
        expect(link.className).toContain('min-h-11')
      }

      links[0].click()
      await nextTick()
      expect(events.navigate).toHaveBeenCalledTimes(1)
      expect(pushSpy).toHaveBeenCalledWith('/negocio/campos')

      links[1].click()
      await nextTick()
      expect(pushSpy).toHaveBeenCalledWith('/disparadores')
    },
  )

  it('wires 1-tap Undo callback on confirmed cards carrying a rollback token', async () => {
    const { el, events } = mountCard({
      card: MULTIPART_DOCO_CARD,
      state: 'confirmed',
      receipt: {
        text: 'Configuración aplicada',
        rollbackToken: SAMPLE_TOKEN,
        to: '/disparadores',
      },
    })
    await nextTick()

    const undoBtn = el.querySelector('[data-decide="undo"]')
    expect(undoBtn).not.toBeNull()
    undoBtn.click()
    await nextTick()

    expect(events.undo).toHaveBeenCalledTimes(1)
    expect(events.undo).toHaveBeenCalledWith({
      card: MULTIPART_DOCO_CARD,
      token: SAMPLE_TOKEN,
    })
  })

  it('hides Undo once undone and surfaces undoError when rollback fails', async () => {
    const { el: undoneEl } = mountCard({
      card: MULTIPART_DOCO_CARD,
      state: 'confirmed',
      receipt: { rollbackToken: SAMPLE_TOKEN },
      undoState: 'undone',
    })
    await nextTick()
    expect(undoneEl.querySelector('[data-decide="undo"]')).toBeNull()

    const { el: errEl } = mountCard({
      card: MULTIPART_DOCO_CARD,
      state: 'confirmed',
      receipt: { rollbackToken: SAMPLE_TOKEN },
      undoError: 'No se pudo deshacer.',
    })
    await nextTick()
    expect(
      errEl
        .querySelector('[data-testid="assistant-card-undo-error"]')
        ?.textContent?.trim(),
    ).toBe('No se pudo deshacer.')
  })

  it('supports explicit structured card.power payloads with singular dry-run chip', async () => {
    const structuredCard = {
      id: 'agr:RUN-100:p2:a',
      summary: 'Nueva regla',
      confirm: 'agr:RUN-100:p2:a',
      change: 'agr:RUN-100:p2:r',
      power: {
        summary: 'Regla de ventas grandes',
        items: [
          {
            kind: 'regla',
            title: 'Venta mayor a $5,000',
            cuando: 'Cuando se cierra una venta',
            si: 'Monto de la venta es mayor que 5000',
            haz: 'Enviar aviso al equipo',
            dryRunCount: 1,
          },
        ],
      },
    }
    const { el } = mountCard({ card: structuredCard })
    await nextTick()
    expect(
      el
        .querySelector('[data-testid="power-dry-run-chip"]')
        ?.textContent?.trim(),
    ).toBe('Habría disparado 1 vez esta semana')
  })

  it('strips raw rollback token prose while keeping clean receipt lines and deep links', () => {
    const raw = [
      'Listo.',
      `• Dato propio «Folio de garantía» (Texto) en Producto · /crm/negocio/campos?registro=Item · Deshacer: ${SAMPLE_TOKEN}`,
      `• Regla «Aviso venta» · /crm/disparadores · deshacer_poder_token: ${SAMPLE_TOKEN}`,
      `Deshacer: ${SAMPLE_TOKEN}`,
    ].join('\n')

    const cleaned = stripRollbackTokenProse(raw)
    expect(cleaned).not.toContain(SAMPLE_TOKEN)
    expect(cleaned).not.toContain('poder-undo:')
    expect(cleaned).not.toContain('deshacer_poder_token')
    expect(cleaned).toContain('/crm/negocio/campos?registro=Item')
    expect(cleaned).toContain('/crm/disparadores')
    expect(cleaned).toContain('Listo.')
  })

  it('preserves ?registro=<doctype> on /crm/negocio/campos deep links without duplicating bare links', async () => {
    const cardWithRegistro = {
      id: 'agr:RUN-101:p1:a',
      summary: 'Configurar poder · 1 línea',
      detail: [
        '• 1. Dato propio «Folio de garantía» (Texto) en Producto',
        '↳ Visible: En ficha, En lista · Ver en /crm/negocio/campos?registro=Item',
      ].join('\n'),
      confirm: 'agr:RUN-101:p1:a',
      change: 'agr:RUN-101:p1:r',
    }
    const preview = parsePowerPreview(cardWithRegistro)
    expect(preview).not.toBeNull()
    expect(preview.items[0].to).toBe('/negocio/campos?registro=Item')
    expect(preview.items[0].href).toBe('/crm/negocio/campos?registro=Item')
    expect(preview.deepLinks.map((l) => l.href)).toEqual([
      '/crm/negocio/campos?registro=Item',
    ])

    const { el, pushSpy } = mountCard({ card: cardWithRegistro })
    await nextTick()
    const links = [...el.querySelectorAll('[data-testid="power-deep-link"]')]
    expect(links).toHaveLength(1)
    expect(links[0].getAttribute('href')).toBe(
      '/crm/negocio/campos?registro=Item',
    )
    links[0].click()
    await nextTick()
    expect(pushSpy).toHaveBeenCalledWith('/negocio/campos?registro=Item')
  })
})
