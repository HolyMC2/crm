import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  accountAlerts,
  activationView,
  healthRows,
  planView,
  siteStatus,
  trialTitle,
  usageRows,
  verdict,
} from '@/components/cuenta/cuenta'
import {
  accountNotice,
  cuentaLine,
  dismissNotice,
  shellNotice,
} from '@/components/shell/cuentaDoor'
import { createPagos } from '@/components/cuenta/pagos'
import CuentaResumen from '@/components/cuenta/CuentaResumen.vue'
import ActivarSheet from '@/components/cuenta/ActivarSheet.vue'
import Cuenta from '@/pages/Cuenta.vue'
import { shellBoot } from '@/composables/muelleShell'
import { continuarCards, TRIAL_SOURCE, trialCard } from '@/composables/useHoy'
import {
  cycleChoices,
  cycleNote,
  planCards,
  sameChoice,
} from '@/components/cuenta/activarPlan'
import CuentaTienda from '@/components/cuenta/CuentaTienda.vue'
import {
  storageAction,
  storageCard,
  storageQuoteView,
  storageTitle,
} from '@/components/cuenta/almacenamiento'
import { findingRows } from '@/components/cuenta/salud'
import {
  codeDigits,
  codeGap,
  contactsView,
  createContacts,
  emailBreaks,
  emailGap,
} from '@/components/cuenta/contactos'
import {
  createExport,
  exportView,
  FAST_POLL_FOR_MS,
  POLL_MS,
  REALTIME_EVENT,
  SLOW_POLL_MS,
} from '@/components/cuenta/exportar'
import {
  incidentRows,
  lastedText,
  sinceText,
} from '@/components/cuenta/incidentes'
import ExportarDatos from '@/components/cuenta/ExportarDatos.vue'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  call: vi.fn(),
  // «Una copia de tus datos» reads doco's export status with Resumen.
  exportStatus: vi.fn(async () => ({ export: null, can_request: true })),
}))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuenta: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state.call(...args),
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      cuentaActivarPlan: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(),
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      cuentaAlmacenamiento: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(async () => ({
            user: { name: 'owner@example.test' },
            modules: {},
            account: { cuenta: true, plan: null },
          })),
          toast: {
            success: (...args) => state3.toast(...args),
            error: vi.fn(),
          },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      cuentaContactos: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state4.call(...args),
          toast: {
            success: (...args) => state4.toast(...args),
            error: vi.fn(),
          },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme'],
            emits: ['click'],
            setup:
              (props, { emit, slots }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  [slots.prefix?.(), props.label],
                ),
          },
        }
      },
      cuentaExtras: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(),
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled || props.loading,
                    // frappe-ui draws its spinner inside a loading button.
                    'data-spinner': props.loading ? '' : undefined,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuenta: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        slots.default?.(),
                        slots.actions?.(),
                      ],
                    )
                  : null,
          },
        }
      },
      cuentaActivarPlan: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        slots.default?.(),
                        slots.actions?.(),
                      ],
                    )
                  : null,
          },
        }
      },
      cuentaAlmacenamiento: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        slots.default?.(),
                        slots.actions?.(),
                      ],
                    )
                  : null,
          },
        }
      },
      cuentaContactos: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        slots.default?.(),
                        slots.actions?.(),
                      ],
                    )
                  : null,
          },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/cuenta/api', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuenta: () => ({
        read: (...args) => state.read(...args),
        mutate: (...args) => state.mutate(...args),
        seam: vi.fn(),
        exportStatus: (...args) => state.exportStatus(...args),
        requestExport: vi.fn(),
        exportDownloadPath: (name) => `/zip/${name}`,
      }),
      cuentaAlmacenamiento: async (importOriginal) => ({
        ...(await importOriginal()),
        read: (...args) => state3.read(...args),
        mutate: (...args) => state3.mutate(...args),
        seam: (...args) => state3.seam(...args),
      }),
      cuentaContactos: async (importOriginal) => ({
        ...(await importOriginal()),
        read: (...args) => state4.read(...args),
        mutate: (...args) => state4.mutate(...args),
        seam: (...args) => state4.seam(...args),
      }),
      cuentaExtras: async (importOriginal) => ({
        ...(await importOriginal()),
        seam: (...args) => state5.seam(...args),
        exportStatus: (...args) => state5.exportStatus(...args),
        requestExport: (...args) => state5.requestExport(...args),
      }),
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({ read: vi.fn(), mutate: vi.fn() }))

const state3 = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  seam: vi.fn(),
  toast: vi.fn(),
}))

const state4 = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  seam: vi.fn(),
  call: vi.fn(),
  toast: vi.fn(),
}))

const state5 = vi.hoisted(() => ({
  seam: vi.fn(),
  exportStatus: vi.fn(),
  requestExport: vi.fn(),
}))

// Mi cuenta (/crm/cuenta) as the owner sees it: the plan and its verdict, the
// trial strip and «Activar», notices with their next step, the meters and the
// site's health; the activation sheet's amount (Boat's quote, IVA included, or
// the plan price), the shell's doors and its one notice, and Hoy's trial card.
describe('cuenta', () => {
  beforeAll(() => useStubs('cuenta'))

  const READY = {
    status: 'ready',
    next_action: 'activate',
    authoritative: true,
    site_status: 'Active',
    is_trial: true,
    invoices: {},
  }

  function trialBoot(overrides = {}) {
    return {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 1 },
      meters: {
        billing: {
          is_trial: true,
          trial_days_left: 5,
          trial_end_date: '2026-11-16',
          monthly_price_mxn: 499,
          next_charge_date: '2026-11-16',
        },
        storage: {
          used: 2.4,
          allowance: 15,
          unit: 'GB-month',
          db_gb: 0.5,
          disk_gb: 1.9,
        },
        cfdi: { used: 90, monthly_cap: 100, remaining: 10 },
        seats: { max_users: 5, max_sucursales: 3 },
        emails_sent: 12,
        whatsapp_msgs: 1400,
        health: {
          last_backup_at: '2026-11-11 03:00:00',
          ssl_days_left: 40,
          last_health_check: '2026-11-11 09:30:00',
        },
      },
      seats_local: {
        users_used: 3,
        users_cap: 5,
        sucursales_used: 1,
        sucursales_cap: 3,
      },
      invoices: [],
      payment_state: READY,
      ...overrides,
    }
  }

  const NOW = new Date(2026, 10, 11, 10, 0)

  describe('the Resumen in the owner’s words', () => {
    it('names the plan, the trial and what IVA includes', () => {
      const plan = planView(trialBoot())
      expect(plan.title).toBe('Plan {0}'.replace('{0}', 'Pro'))
      expect(plan.isTrial).toBe(true)
      expect(plan.daysLeft).toBe(5)
      const paid = planView(
        trialBoot({
          site: { status: 'Active', plan: 'basico', is_trial: 0 },
          meters: {
            billing: {
              is_trial: false,
              monthly_price_mxn: 299,
              next_charge_date: '2026-12-01',
            },
          },
        }),
      )
      expect(paid.title).toBe('Plan Básico')
      expect(paid.next).toMatch(/\$299\.00 IVA included/)
      expect(paid.next).not.toMatch(/\+ IVA/)
    })

    it('puts what interrupts selling first, each with its next step', () => {
      const alerts = accountAlerts(
        trialBoot({
          site: { status: 'Degraded', plan: 'pro' },
          invoices: [
            { name: 'A', status: 'Overdue' },
            { name: 'B', status: 'Sent' },
          ],
          meters: {
            ...trialBoot().meters,
            saldo: { balance_mxn: 0, status: 'empty' },
          },
        }),
      )
      // The overdue invoice and the one to pay are one notice that opens Facturación.
      expect(alerts.map((a) => [a.level, a.act])).toEqual([
        ['bad', 'support'],
        ['bad', 'pay'],
        ['bad', 'topup'],
      ])
      expect(alerts[0].text).toBe(
        'The site has technical faults. If something does not work for you, write to us.',
      )
      expect([alerts[1].text, alerts[1].cta]).toEqual([
        'You have 2 invoices to pay, 1 overdue.',
        'See invoices',
      ])
      expect(verdict(alerts)).toEqual({
        tone: 'bad',
        text: 'Needs action today',
      })
      expect(verdict([])).toEqual({ tone: 'ok', text: 'All in order' })
    })

    it('a trial three days from its end asks for «Activar»', () => {
      const boot = trialBoot()
      boot.meters.billing.trial_days_left = 2
      expect(accountAlerts(boot).map((a) => a.act)).toEqual(['activate'])
    })

    it('one notice for the invoices: overdue alone, to pay alone, or both counted', () => {
      const notice = (invoices) =>
        accountAlerts(trialBoot({ invoices })).filter((a) => a.act === 'pay')
      expect(
        notice([
          { name: 'A', status: 'Overdue' },
          { name: 'B', status: 'Failed' },
        ]).map((a) => [a.level, a.text, a.cta]),
      ).toEqual([
        [
          'bad',
          'You have 2 overdue invoices. Pay them so you keep the service.',
          'See invoices',
        ],
      ])
      expect(
        notice([{ name: 'B', status: 'Sent' }]).map((a) => [a.level, a.text]),
      ).toEqual([['warn', 'You have an invoice to pay.']])
      expect(
        notice([
          { name: 'A', status: 'Overdue' },
          { name: 'B', status: 'Overdue' },
          { name: 'C', status: 'Unpaid' },
        ]).map((a) => a.text),
      ).toEqual(['You have 3 invoices to pay, 2 overdue.'])
    })

    it('a trial past its end, before the suspension, has ended: not «ends today»', () => {
      const boot = trialBoot()
      boot.meters.billing.trial_days_left = 0
      boot.meters.billing.trial_end_date = '2026-11-10'
      const plan = planView(boot, NOW)
      expect(plan.trialOver).toBe(true)
      // The trial strip says it; the plan line says what activating costs.
      expect(plan.next).toBe(
        'Once activated: {0} a month, IVA included'.replace('{0}', '$499.00'),
      )
      expect(trialTitle(plan.daysLeft, plan.trialOver)).toBe('Your trial ended')
      boot.meters.billing.trial_end_date = '2026-11-11'
      expect(planView(boot, NOW).trialOver).toBe(false)
      expect(trialTitle(0)).toBe('Your trial ends today')
    })

    it('an active site and a calm verdict are grey; colour is for what needs doing', () => {
      expect(siteStatus('Active')).toEqual({ label: 'Active', tone: 'neutral' })
      expect(siteStatus('Suspended').tone).toBe('danger')
    })

    it('reads the meters the way Mi plan does', () => {
      const rows = usageRows(trialBoot())
      expect(rows.map((r) => [r.label, r.value, r.pct, r.warn])).toEqual([
        ['Storage', '2.4 / 15 GB', 16, false],
        ['CFDI stamps', '90 / 100', 90, true],
        ['Active users', '3 / 5', 60, false],
        ['Registers and branches', '1 / 3', 33, false],
        ['System emails', '12', null, false],
        ['WhatsApp messages', '1,400', null, false],
      ])
      expect(rows[0].sub).toBe('Database 0.5 GB, files 1.9 GB')
      expect(rows[1].sub).toBe('{0} left this month'.replace('{0}', '10'))
    })

    it('says when the last backup and check ran, and warns on an old one', () => {
      const rows = healthRows(trialBoot(), NOW)
      expect(rows.map((r) => [r.label, r.value, r.warn])).toEqual([
        ['Last backup', 'hoy', false],
        ['Security certificate', 'Renews in 40 days', false],
        ['Last check', 'hoy 09:30', false],
      ])
      const old = trialBoot()
      old.meters.health.last_backup_at = '2026-11-05 03:00:00'
      expect(healthRows(old, NOW)[0].warn).toBe(true)
      old.meters.health.ssl_days_left = 1
      expect(healthRows(old, NOW)[1].value).toBe('Renews in 1 day')
      expect(accountAlerts(old).map((a) => a.text)).toContain(
        'The security certificate renews by itself; it expires in 1 day.',
      )
    })

    it('charges Boat’s quote, or the plan price when there is none', () => {
      const quote = {
        ok: true,
        amount_mxn: 579.84,
        lines: [
          { label: 'Plan Pro', amount_mxn: 499 },
          { label: 'IVA', amount_mxn: 80.84 },
        ],
      }
      const exact = activationView(quote, planView(trialBoot()))
      expect(exact.amount).toBe('$579.84')
      expect(exact.lines.map((l) => [l.label, l.amount])).toEqual([
        ['Plan Pro', '$499.00'],
        ['IVA', '$80.84'],
      ])
      expect(exact.note).toBe('IVA included')
      const fallback = activationView(null, planView(trialBoot()))
      expect([fallback.amount, fallback.lines, fallback.note]).toEqual([
        '$499.00',
        [],
        'a month, IVA included',
      ])
    })

    it('a suspension for debt asks for the payment once; a trial’s for activating', () => {
      const debt = trialBoot({
        site: { status: 'Suspended', plan: 'pro', is_trial: 0 },
        invoices: [{ name: 'A', status: 'Overdue', amount_mxn: 499 }],
      })
      debt.meters.billing = { is_trial: false }
      expect(accountAlerts(debt).map((a) => [a.act, a.text])).toEqual([
        [
          'pay',
          'The site is suspended for an overdue invoice. Pay it to reactivate it.',
        ],
      ])
      const trial = trialBoot({ site: { status: 'Suspended', plan: 'pro' } })
      expect(accountAlerts(trial)[0]).toMatchObject({
        act: '',
        text: 'Your trial ended and the site is suspended. Activate your plan to use it again.',
      })
    })

    it('an empty wallet speaks up only for what it pays', () => {
      const idle = trialBoot()
      delete idle.meters.cfdi
      idle.meters.saldo = { balance_mxn: 0, status: 'empty' }
      expect(accountAlerts(idle).some((a) => a.act === 'topup')).toBe(false)
      const airtime = trialBoot()
      airtime.meters.saldo = {
        balance_mxn: 0,
        status: 'empty',
        recarga_count_month: 4,
      }
      expect(accountAlerts(airtime).find((a) => a.act === 'topup').text).toBe(
        'The wallet is at zero and it pays for the stamps beyond your package and the airtime you sell. Top it up so they do not stop.',
      )
    })

    it('an Anual plan charges its annual fee; a month without it is the next invoice', () => {
      const boot = trialBoot({
        site: { status: 'Active', plan: 'pro', is_trial: 0 },
      })
      boot.meters.billing = {
        is_trial: false,
        billing_cycle: 'Anual',
        monthly_price_mxn: 499,
        annual_price_mxn: 4990,
        next_plan_fee_mxn: 4990,
        next_charge_date: '2027-01-01',
      }
      expect(planView(boot).next).toMatch(/annual fee \$4,990\.00 IVA included/)
      boot.meters.billing.next_plan_fee_mxn = 0
      expect(planView(boot).next).toMatch(/^Next invoice /)
      const plan = planView(boot)
      expect(activationView(null, plan).amount).toBe('$4,990.00')
      expect(activationView(null, plan).note).toBe('a year, IVA included')
    })

    it('the quote says what it covers, and a zero quote charges nothing', () => {
      const plan = planView(trialBoot())
      const monthly = activationView(
        {
          ok: true,
          amount_mxn: 499,
          lines: [{ label: 'Plan Pro', amount_mxn: 499, kind: 'base_fee' }],
          period: { start: '2026-11-01', end: '2026-11-30' },
        },
        plan,
      )
      expect(monthly.covers).toMatch(/^Covers 1.+30 de noviembre\.$/)
      const annual = activationView(
        {
          ok: true,
          amount_mxn: 4990,
          billing_cycle: 'Anual',
          lines: [
            {
              label: 'Plan Pro — anualidad',
              amount_mxn: 4990,
              kind: 'base_fee',
            },
          ],
          period: { start: '2026-11-01', end: '2026-11-30' },
        },
        plan,
      )
      expect(annual.covers).toBe('The annual fee covers 12 months.')
      const free = activationView({ ok: true, amount_mxn: 0, lines: [] }, plan)
      expect(free.free).toBe(true)
      // A malformed line is no quote: the plan price shows instead.
      const broken = activationView(
        { ok: true, amount_mxn: 10, lines: [{ label: 1, amount_mxn: 2 }] },
        plan,
      )
      expect(broken.exact).toBe(false)
    })
  })

  describe('the shell’s doors and notice', () => {
    const owner = (plan) => ({ cuenta: true, plan })
    beforeEach(() => sessionStorage.clear())

    it('a line under «Mi cuenta» for the trial or what is overdue', () => {
      expect(cuentaLine(owner({ is_trial: true, trial_days_left: 5 }))).toBe(
        'Trial: {0} days left'.replace('{0}', '5'),
      )
      expect(cuentaLine(owner({ overdue_count: 2 }))).toBe(
        '{0} invoices are overdue'.replace('{0}', '2'),
      )
      expect(cuentaLine({ cuenta: false, plan: { overdue_count: 2 } })).toBe('')
      // One day is one day; past its end the trial has ended.
      expect(cuentaLine(owner({ is_trial: true, trial_days_left: 1 }))).toBe(
        'Trial: 1 day left',
      )
      expect(
        cuentaLine(
          owner({ is_trial: true, trial_days_left: 0, trial_over: true }),
        ),
      ).toBe('Your trial ended')
    })

    it('speaks up for an overdue invoice or a suspension within days', () => {
      expect(
        accountNotice(owner({ overdue_count: 1, overdue_amount: 499 })),
      ).toEqual({
        key: 'overdue:1:499',
        kind: 'overdue',
        text: 'You have an overdue invoice. Pay it so you keep the service.',
        to: '/cuenta?tab=facturacion',
        cta: 'See invoices',
      })
      const trial = accountNotice(
        owner({
          is_trial: true,
          trial_days_left: 2,
          suspend_days_left: 3,
          suspend_at: 'x',
        }),
      )
      // Straight to the activation sheet, one tap.
      expect([trial.kind, trial.text, trial.to, trial.cta]).toEqual([
        'trial',
        'Your trial ends in 2 days. Activate your plan so you keep the service.',
        '/cuenta?activar=1',
        'Activate',
      ])
      expect(
        accountNotice(
          owner({
            is_trial: true,
            trial_days_left: 0,
            trial_over: true,
            suspend_days_left: 0,
            suspend_at: 'x',
          }),
        ).text,
      ).toBe('Your trial ended. Activate your plan so you keep the service.')
      expect(
        accountNotice(owner({ suspend_days_left: 1, suspend_at: 'z' })).text,
      ).toBe('Your site is suspended tomorrow. Check your account to avoid it.')
      expect(
        accountNotice(owner({ suspend_days_left: 1, suspend_at: 'z' })).cta,
      ).toBe('See my account')
      expect(
        accountNotice(owner({ suspend_days_left: 0, suspend_at: 'y' })).text,
      ).toBe('Your site is suspended today. Check your account to avoid it.')
      expect(
        accountNotice(
          owner({ is_trial: true, trial_days_left: 9, suspend_days_left: 10 }),
        ),
      ).toBeNull()
      expect(accountNotice({ cuenta: false, plan: null })).toBeNull()
    })

    it('a dismissed notice stays hidden this session until a new one arrives', () => {
      shellBoot.value = {
        account: owner({ overdue_count: 1, overdue_amount: 499 }),
      }
      expect(shellNotice.value?.key).toBe('overdue:1:499')
      dismissNotice()
      expect(shellNotice.value).toBeNull()
      shellBoot.value = {
        account: owner({ overdue_count: 2, overdue_amount: 998 }),
      }
      expect(shellNotice.value?.key).toBe('overdue:2:998')
      shellBoot.value = null
    })
  })

  describe('Hoy’s trial card', () => {
    const continuar = {
      available: true,
      items: [],
      sources: [
        {
          key: TRIAL_SOURCE,
          label: 'Tu prueba termina en 5 días',
          detail: 'Activa tu plan para seguir vendiendo sin interrupciones.',
          count: 1,
          url: '/crm/cuenta?activar=1',
          rows: [],
        },
      ],
    }
    it('takes its own place above the day and opens the activation sheet', () => {
      const card = trialCard(continuar)
      expect(card.title).toBe('Tu prueba termina en 5 días')
      expect(card.to).toMatch(/^\/cuenta\?activar=1&return_to=/)
      expect(continuarCards(continuar)).toEqual([])
      expect(trialCard({ sources: [] })).toBeNull()
    })
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  function mount(component, props = {}, router) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const events = []
    app = createApp({
      render: () =>
        h(component, { ...props, onAct: (key) => events.push(key) }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    if (router) app.use(router)
    app.mount(root)
    return events
  }

  const button = (text) =>
    [...document.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  beforeEach(() => {
    state.read.mockReset()
    state.mutate.mockReset()
    state.call.mockReset()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    shellBoot.value = null
  })

  function readyDoor(boot = trialBoot()) {
    const door = createPagos({
      read: (...args) => state.read(...args),
      mutate: (...args) => state.mutate(...args),
      navigate: vi.fn(),
    })
    door.boot.value = boot
    door.loading.value = false
    door.resolvePaymentState(boot.payment_state)
    return door
  }

  describe('CuentaResumen', () => {
    // The page reads the trial against today: pin today to the fixtures' NOW.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(NOW)
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('shows the plan, the trial strip and the meters; «Activar» asks for the sheet', async () => {
      const door = readyDoor()
      const events = mount(CuentaResumen, {
        door,
        actions: ['activate', 'pay'],
      })
      await flush()
      expect(
        root.querySelector('[data-testid="cuenta-plan"]').textContent,
      ).toContain('Plan Pro')
      expect(
        root.querySelector('[data-testid="cuenta-prueba"]').textContent,
      ).toContain('Your trial ends in 5 days')
      // Five days of trial with nothing overdue: nothing interrupts selling yet.
      expect(
        root.querySelector('[data-testid="cuenta-verdict"]').textContent,
      ).toContain('All in order')
      const uso = root.querySelector('[data-testid="cuenta-uso"]').textContent
      expect(uso).toContain('CFDI stamps')
      expect(uso).toContain('90 / 100')
      expect(
        root.querySelector('[data-testid="cuenta-sitio"]').textContent,
      ).toContain('Last backup')
      button('Activate').click()
      expect(events).toEqual(['activate'])
    })

    it('an overdue invoice is a notice whose «Ver facturas» asks for Facturación; no wallet, no wallet row', async () => {
      const boot = trialBoot({
        site: { status: 'Active', plan: 'pro', is_trial: 0 },
        invoices: [{ name: 'INV-1', status: 'Overdue', amount_mxn: 499 }],
      })
      boot.meters.billing = { is_trial: false, monthly_price_mxn: 499 }
      const events = mount(CuentaResumen, {
        door: readyDoor(boot),
        actions: ['pay'],
      })
      await flush()
      expect(root.querySelector('[data-testid="cuenta-prueba"]')).toBeNull()
      expect(root.querySelector('[data-testid="cuenta-monedero"]')).toBeNull()
      const avisos = root.querySelector('[data-testid="cuenta-avisos"]')
      expect(avisos.textContent).toContain('You have an overdue invoice.')
      button('See invoices').click()
      expect(events).toEqual(['pay'])
    })

    it('a payment hold locks «Recargar», never the way to the invoices', async () => {
      const boot = trialBoot({
        site: { status: 'Active', plan: 'pro', is_trial: 0 },
        invoices: [{ name: 'INV-1', status: 'Overdue', amount_mxn: 499 }],
        payment_state: { ...READY, reason: 'invalid_payment_state' },
      })
      boot.meters.billing = { is_trial: false, monthly_price_mxn: 499 }
      boot.meters.saldo = { balance_mxn: 1250.5, status: 'healthy' }
      const door = readyDoor(boot)
      expect(door.paymentActionsBlocked()).toBe(true)
      const events = mount(CuentaResumen, { door, actions: ['pay', 'topup'] })
      await flush()
      expect(button('See invoices').disabled).toBe(false)
      expect(button('Top up').disabled).toBe(true)
      button('See invoices').click()
      expect(events).toEqual(['pay'])
    })

    it('an empty wallet says why with one «Recargar», not a second one on its row', async () => {
      const boot = trialBoot()
      boot.meters.saldo = {
        balance_mxn: 0,
        status: 'empty',
        recarga_last_at: '2026-11-10 17:00:00',
      }
      const events = mount(CuentaResumen, {
        door: readyDoor(boot),
        actions: ['topup'],
      })
      await flush()
      expect(
        root.querySelector('[data-testid="cuenta-avisos"]').textContent,
      ).toContain('The wallet is at zero')
      const topups = [...root.querySelectorAll('button')].filter(
        (b) => b.textContent.trim() === 'Top up',
      )
      expect(topups).toHaveLength(1)
      expect(
        root.querySelector('[data-testid="cuenta-monedero"] button'),
      ).toBeNull()
      topups[0].click()
      expect(events).toEqual(['topup'])
    })

    it('a next step the page cannot open yet keeps its sentence without a button', async () => {
      const boot = trialBoot()
      boot.meters.cfdi = { used: 100, monthly_cap: 100, remaining: 0 }
      mount(CuentaResumen, { door: readyDoor(boot), actions: ['activate'] })
      await flush()
      expect(root.textContent).toContain(
        'You reached this month’s stamp limit.',
      )
      expect(button('See plans')).toBeUndefined()
    })
  })

  describe('ActivarSheet', () => {
    it('reads back Boat’s quote and «Pagar» activates, returning to Mi cuenta', async () => {
      state.read.mockImplementation(async (fn) =>
        fn === 'activation_quote'
          ? {
              ok: true,
              amount_mxn: 579.84,
              lines: [{ label: 'Plan Pro', amount_mxn: 579.84 }],
            }
          : { ok: true, cards: [{ brand: 'Visa', last4: '4242' }] },
      )
      state.mutate.mockResolvedValue({ checkout_url: 'https://pay.test/c' })
      const door = readyDoor()
      await door.openActivation()
      mount(ActivarSheet, { door, open: true })
      await flush()
      const sheet = root.querySelector('[data-testid="cuenta-activacion"]')
      expect(root.querySelector('h2').textContent).toBe('Activate plan Pro')
      expect(
        sheet.querySelector('[data-testid="activar-monto"]').textContent,
      ).toBe('$579.84')
      expect(sheet.textContent).toContain('IVA included')
      expect(sheet.textContent).toContain('Visa ···· 4242')
      expect(sheet.textContent).not.toContain('+ IVA')
      // A saved card makes a choice: the card or the processor's page.
      expect(sheet.querySelectorAll('input[type="radio"]')).toHaveLength(2)
      root.querySelector('[data-testid="activar-pagar"]').click()
      await flush()
      expect(state.mutate).toHaveBeenCalledWith('activate_plan', {
        use_saved_card: 0,
        panel: 'cuenta',
      })
    })

    it('without a quote the plan price shows, IVA included, and no lines', async () => {
      state.read.mockImplementation(async (fn) =>
        fn === 'activation_quote'
          ? { ok: false, reason: 'unavailable' }
          : { cards: [] },
      )
      const door = readyDoor()
      await door.openActivation()
      mount(ActivarSheet, { door, open: true })
      await flush()
      expect(
        root.querySelector('[data-testid="activar-monto"]').textContent,
      ).toBe('$499.00')
      expect(root.textContent).toContain('a month, IVA included')
      expect(root.querySelector('[data-testid="activar-lineas"]')).toBeNull()
      // No saved card: nothing to choose, one line says how the payment goes.
      expect(root.querySelector('input[type="radio"]')).toBeNull()
      expect(
        root.querySelector('[data-testid="activar-como"]').textContent,
      ).toContain('You pay on the payment processor’s secure page')
    })

    it('an open session offers only its continuation and says why', async () => {
      state.read.mockResolvedValue({ cards: [] })
      const door = readyDoor()
      door.resolvePaymentState({
        ...READY,
        status: 'checkout',
        next_action: 'continue_checkout',
        checkout_url: 'https://pay.test/open',
        checkout_session: {
          status: 'open',
          payment_status: 'unpaid',
          capture_safe: true,
        },
      })
      door.activationOpen.value = true
      mount(ActivarSheet, { door, open: true })
      await flush()
      expect(root.querySelector('[data-testid="activar-pagar"]')).toBeNull()
      expect(
        root.querySelector('[data-testid="activar-continuar"]'),
      ).not.toBeNull()
      expect(root.textContent).toContain('Continue the same payment')
      expect(button('Check status')).toBeDefined()
    })
  })

  describe('the Cuenta page', () => {
    async function page(path, account) {
      shellBoot.value = { user: { name: 'owner@example.test' }, account }
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/cuenta', component: Cuenta, meta: { app: 'cuenta' } },
          { path: '/hoy', component: { render: () => null } },
        ],
      })
      await router.push(path)
      await router.isReady()
      mount({ render: () => h(Cuenta) }, {}, router)
      await flush()
      return router
    }

    it('a person without the permission reads who to ask, and no plan is read', async () => {
      await page('/cuenta', { cuenta: false, available: true, plan: null })
      expect(root.textContent).toContain('The shop’s plan is for the owner')
      expect(button('Ask for access')).toBeDefined()
      expect(state.read).not.toHaveBeenCalled()
    })

    it('a pull on the guard that cannot check the permission says so', async () => {
      await page('/cuenta', { cuenta: false, available: true, plan: null })
      const { toast } = await import('frappe-ui')
      toast.error.mockClear()
      shellBoot.value = null
      state.call.mockRejectedValue(new Error('Sin conexión'))
      const scroller = root.firstElementChild
      const touch = (type, y) => {
        const point = {
          identifier: 1,
          target: scroller,
          clientX: 20,
          clientY: y,
        }
        scroller.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            touches: type === 'touchend' ? [] : [point],
            changedTouches: [point],
          }),
        )
      }
      touch('touchstart', 100)
      touch('touchmove', 300)
      touch('touchend', 300)
      await flush()
      expect(state.call).toHaveBeenCalled()
      expect(toast.error).toHaveBeenCalledTimes(1)
    })

    it('a site without an account says so', async () => {
      await page('/cuenta', undefined)
      expect(root.textContent).toContain(
        'My account is not available on this site',
      )
    })

    it('a site without a platform link says it has no plan, not that the owner lacks it', async () => {
      await page('/cuenta', { cuenta: false, available: false, plan: null })
      expect(root.textContent).toContain(
        'My account is not available on this site',
      )
      expect(root.textContent).not.toContain('Ask for access')
      expect(state.read).not.toHaveBeenCalled()
    })

    it('Hoy’s «Activar» opens the activation sheet once the plan is read', async () => {
      state.call.mockResolvedValue({
        user: { name: 'owner@example.test' },
        modules: {},
        account: { cuenta: true, plan: null },
      })
      state.read.mockImplementation(async (fn) =>
        fn === 'bootstrap'
          ? trialBoot()
          : fn === 'activation_quote'
            ? { ok: false }
            : { cards: [] },
      )
      const router = await page('/cuenta?activar=1', {
        cuenta: true,
        plan: null,
      })
      await flush()
      expect(state.read).toHaveBeenCalledWith('bootstrap', { require_fresh: 1 })
      const sheet = document.querySelector('[data-testid="cuenta-activacion"]')
      expect(sheet).not.toBeNull()
      expect(
        document.querySelector('h2[id="cuenta-plan"]').textContent,
      ).toContain('Plan Pro')
      // The plan was read: the shell's boot follows the fresh summary.
      expect(state.call).toHaveBeenCalledWith('crm.api.shell.boot', {
        fresh: 1,
      })
      button('Cancel').click()
      await flush()
      expect(router.currentRoute.value.query.activar).toBeUndefined()
    })

    it('Hoy’s «Activar» on a plan already paid opens nothing and drops the link', async () => {
      state.call.mockResolvedValue({
        user: { name: 'owner@example.test' },
        modules: {},
        account: { cuenta: true, plan: null },
      })
      const paid = trialBoot({
        site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
        payment_state: { ...READY, is_trial: false, next_action: null },
      })
      paid.meters.billing = { is_trial: false, monthly_price_mxn: 499 }
      state.read.mockImplementation(async (fn) =>
        fn === 'bootstrap' ? paid : { ok: false, cards: [] },
      )
      const router = await page('/cuenta?activar=1', {
        cuenta: true,
        plan: null,
      })
      await flush()
      expect(
        document.querySelector('[data-testid="cuenta-activacion"]'),
      ).toBeNull()
      expect(state.read).not.toHaveBeenCalledWith(
        'activation_quote',
        expect.anything(),
      )
      expect(router.currentRoute.value.query.activar).toBeUndefined()
      expect(
        root.querySelector('[data-testid="cuenta-plan"]').textContent,
      ).toContain('Plan Pro')
    })

    async function until(selector) {
      for (let i = 0; i < 100; i++) {
        const found = document.querySelector(selector)
        if (found) return found
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      return null
    }
    function answers(boot) {
      state.call.mockResolvedValue({
        user: { name: 'owner@example.test' },
        modules: {},
        account: { cuenta: true, plan: null },
      })
      state.read.mockImplementation(async (fn) =>
        fn === 'bootstrap'
          ? boot
          : fn === 'wallet_txns'
            ? []
            : fn === 'activation_quote'
              ? { ok: false }
              : { ok: true, cards: [] },
      )
    }

    it('three sections; ?tab=facturacion opens the invoices', async () => {
      answers(
        trialBoot({
          site: { status: 'Active', plan: 'pro', is_trial: 0 },
          invoices: [
            {
              name: 'INV-1',
              status: 'Overdue',
              amount_mxn: 499,
              period_start: '2026-10-01',
            },
          ],
        }),
      )
      await page('/cuenta?tab=facturacion', { cuenta: true, plan: null })
      const tabs = [...root.querySelectorAll('[role="radio"]')].map((b) =>
        b.textContent.trim(),
      )
      expect(tabs).toEqual(['Summary', 'Billing', 'Plan'])
      const due = await until('[data-testid="cuenta-por-pagar"]')
      expect(due.textContent).toContain('Octubre 2026')
      expect(root.querySelector('[data-testid="cuenta-plan"]')).toBeNull()
    })

    it('an overdue notice’s «Pagar» opens Facturación, where the invoice’s «Pagar» waits', async () => {
      answers(
        trialBoot({
          site: { status: 'Active', plan: 'pro', is_trial: 0 },
          invoices: [
            {
              name: 'INV-1',
              status: 'Overdue',
              amount_mxn: 499,
              period_start: '2026-10-01',
            },
          ],
        }),
      )
      const router = await page('/cuenta', { cuenta: true, plan: null })
      root.querySelector('[data-testid="cuenta-avisos"] button').click()
      await flush()
      expect(router.currentRoute.value.query.tab).toBe('facturacion')
      expect((await until('[data-testid="factura-pagar"]')).textContent).toBe(
        'Pay $499.00',
      )
    })

    it('Boat’s top-up link (?recargar=1) opens «Recargar» once the plan is read', async () => {
      const boot = trialBoot()
      boot.meters.saldo = { balance_mxn: 80, status: 'low' }
      answers(boot)
      const router = await page('/cuenta?recargar=1', {
        cuenta: true,
        plan: null,
      })
      const sheet = await until('[data-testid="cuenta-recarga"]')
      expect(sheet).not.toBeNull()
      button('Cancel').click()
      await flush()
      expect(router.currentRoute.value.query.recargar).toBeUndefined()
    })

    it('Diseño del sitio’s «Elegir mi dirección» (?seccion=direccion) opens Tienda on the store’s address', async () => {
      answers(trialBoot())
      const ids = vi.spyOn(document, 'getElementById')
      const router = await page('/cuenta?tab=tienda&seccion=direccion', {
        cuenta: true,
        plan: null,
      })
      await flush()
      expect(router.currentRoute.value.query.tab).toBe('tienda')
      expect(router.currentRoute.value.query.seccion).toBeUndefined()
      expect(ids).toHaveBeenCalledWith('cuenta-direccion')
      ids.mockRestore()
    })

    it('a link to an add-on (?seccion=addons&servicio=cfdi) opens Plan on it and leaves the address clean', async () => {
      const boot = trialBoot()
      boot.store = {
        current_plan: 'pro',
        plans: [],
        addons: [
          {
            service_key: 'cfdi_timbres',
            service_name: 'CFDI',
            unit_price_mxn: 149,
            pricing_mode: 'flat',
            meter_unit: 'month',
            active: false,
            status: 'disponible',
          },
        ],
      }
      answers(boot)
      const ids = vi.spyOn(document, 'getElementById')
      const router = await page('/cuenta?seccion=addons&servicio=cfdi', {
        cuenta: true,
        plan: null,
      })
      expect(await until('[data-testid="cuenta-confirmar"]')).not.toBeNull()
      expect(router.currentRoute.value.query).toEqual({ tab: 'tienda' })
      expect(ids).toHaveBeenCalledWith('cuenta-complementos')
      ids.mockRestore()
      expect(
        document
          .querySelector('[data-testid="complemento-cfdi_timbres"]')
          .closest('li')
          .hasAttribute('data-fresh'),
      ).toBe(true)
      expect(state.mutate).not.toHaveBeenCalled()
    })

    it('a link that arrives while the page is open is followed too', async () => {
      answers(trialBoot())
      const router = await page('/cuenta?tab=resumen', {
        cuenta: true,
        plan: null,
      })
      const ids = vi.spyOn(document, 'getElementById')
      await router.push('/cuenta?seccion=addons&servicio=cfdi')
      await flush()
      expect(router.currentRoute.value.query).toEqual({ tab: 'tienda' })
      expect(ids).toHaveBeenCalledWith('cuenta-complementos')
      ids.mockRestore()
      expect(state.mutate).not.toHaveBeenCalled()
    })

    it('a plan the platform cannot answer offers «Revisar estado» and help', async () => {
      state.read.mockRejectedValue(new Error('down'))
      await page('/cuenta', { cuenta: true, plan: null })
      expect(
        root.querySelector('[data-testid="cuenta-sin-conexion"]'),
      ).not.toBeNull()
      expect(button('Check status')).toBeDefined()
      expect(button('Ask support for help')).toBeDefined()
    })
  })
})

// «Activar plan» with the plan and cycle chosen inside the sheet (Boat's
// capability «activation_choice»): without it the sheet is today's; with it the
// owner reads Boat's plans, picks one and Mensual or Anual, every move asks Boat
// for the total again, and «Pagar $X» sends the choice with the total on screen.
// A total Boat no longer backs comes back as a new quote, nothing charged.
describe('cuentaActivarPlan', () => {
  beforeAll(() => useStubs('cuentaActivarPlan'))

  const READY = {
    status: 'ready',
    next_action: 'activate',
    authoritative: true,
    site_status: 'Active',
    is_trial: true,
    invoices: {},
  }

  const OPTIONS = [
    {
      plan: 'Basico',
      plan_name: 'Básico',
      current: true,
      monthly_price_mxn: 299,
      yearly_price_mxn: 2990,
      yearly_saving_mxn: 598,
      users: 2,
      cajas: 1,
      storage_gb: 5,
      apps: [],
      available: true,
      message: null,
    },
    {
      plan: 'Pro',
      plan_name: 'Pro',
      current: false,
      monthly_price_mxn: 499,
      yearly_price_mxn: 4990,
      yearly_saving_mxn: 998,
      users: 5,
      cajas: 3,
      storage_gb: 15,
      apps: ['Taller'],
      available: true,
      message: null,
    },
    {
      plan: 'Esencial',
      plan_name: 'Esencial',
      current: false,
      monthly_price_mxn: 199,
      yearly_price_mxn: null,
      yearly_saving_mxn: null,
      users: 1,
      cajas: 1,
      storage_gb: 2,
      apps: [],
      available: false,
      message: 'Tienes 2 usuarios activos y el plan Esencial permite 1.',
    },
  ]

  const PRICES = {
    'Basico|Mensual': 448,
    'Pro|Mensual': 648,
    'Pro|Anual': 5139,
  }

  function quoteFor(plan = 'Basico', cycle = 'Mensual', extra = {}) {
    const amount = PRICES[`${plan}|${cycle}`]
    return {
      ok: true,
      amount_mxn: amount,
      lines: [
        {
          label:
            cycle === 'Anual' ? `Plan ${plan} — anualidad` : `Plan ${plan}`,
          amount_mxn: amount - 149,
          kind: 'base_fee',
        },
        { label: 'Servicio Tienda en línea', amount_mxn: 149, kind: 'addon' },
      ],
      period: { start: '2026-11-01', end: '2026-11-30' },
      billing_cycle: cycle,
      choice: { plan, plan_name: plan, billing_cycle: cycle, pending: false },
      options: OPTIONS,
      ...extra,
    }
  }

  function boot(capabilities = ['activation_choice']) {
    return {
      site: { name: 'shop', status: 'Active', plan: 'Basico', is_trial: 1 },
      meters: {
        billing: { is_trial: true, monthly_price_mxn: 299, trial_days_left: 5 },
      },
      capabilities,
      payment_state: READY,
    }
  }

  let app, root

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  function mount(door) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(ActivarSheet, { door, open: true }) })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
  }

  const pay = () => root.querySelector('[data-testid="activar-pagar"]')

  const radio = (plan) =>
    root.querySelector(`[data-plan="${plan}"] input[type="radio"]`)

  const segment = (label) =>
    [...root.querySelectorAll('[role="radio"]')].find(
      (b) => b.textContent.trim() === label,
    )

  function door(capabilities) {
    const d = createPagos({
      read: (...args) => state2.read(...args),
      mutate: (...args) => state2.mutate(...args),
      navigate: vi.fn(),
    })
    d.boot.value = boot(capabilities)
    d.loading.value = false
    d.resolvePaymentState(READY)
    return d
  }

  function boatQuotes() {
    state2.read.mockImplementation(async (fn, params) => {
      if (fn === 'payment_methods') return { cards: [] }
      if (fn !== 'activation_quote') return {}
      return params?.plan
        ? quoteFor(params.plan, params.billing_cycle)
        : quoteFor()
    })
  }

  beforeEach(() => {
    state2.read.mockReset()
    state2.mutate.mockReset()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  describe('the plan cards and the cycle, in the owner’s words', () => {
    it('reads Boat’s plans with what each includes and why one does not fit', () => {
      const cards = planCards(OPTIONS, { plan: 'Pro', cycle: 'Mensual' })
      expect(cards.map((c) => [c.name, c.price, c.per, c.selected])).toEqual([
        ['Básico', '$299.00', 'a month, IVA included', false],
        ['Pro', '$499.00', 'a month, IVA included', true],
        ['Esencial', '$199.00', 'a month, IVA included', false],
      ])
      expect(cards[1].includes).toBe('5 users, 3 registers and 15 GB')
      expect(cards[1].apps).toBe('Includes Taller')
      expect(cards[0].current).toBe(true)
      expect(cards[2].available).toBe(false)
      expect(cards[2].reason).toBe(
        'Tienes 2 usuarios activos y el plan Esencial permite 1.',
      )
      expect(planCards(null, null)).toEqual([])
    })

    it('offers yearly only where Boat prices it, with its saving', () => {
      expect(cycleChoices(OPTIONS[1]).map((c) => c.value)).toEqual([
        'Mensual',
        'Anual',
      ])
      expect(cycleChoices(OPTIONS[2])).toEqual([])
      expect(cycleNote(OPTIONS[1], 'Anual')).toBe(
        '$4,990.00 a year, IVA included. You save $998.00 compared with paying monthly.',
      )
      expect(cycleNote(OPTIONS[1], 'Mensual')).toBe(
        'Paying yearly: $4,990.00, IVA included; you save $998.00.',
      )
      expect(
        cycleNote({ ...OPTIONS[1], yearly_saving_mxn: 0 }, 'Mensual'),
      ).toBe('Paying yearly: $4,990.00, IVA included.')
      expect(cycleNote(OPTIONS[2], 'Mensual')).toBe(
        'This plan is paid monthly only.',
      )
      expect(
        sameChoice(
          { plan: 'Pro', cycle: 'Anual' },
          { plan: 'Pro', cycle: 'Anual' },
        ),
      ).toBe(true)
      expect(sameChoice({ plan: 'Pro', cycle: 'Anual' }, null)).toBe(false)
    })
  })

  describe('ActivarSheet without «activation_choice»', () => {
    it('is today’s sheet: one quote read, no cards, «Pay» sends no choice', async () => {
      state2.read.mockImplementation(async (fn) =>
        fn === 'activation_quote'
          ? {
              ok: true,
              amount_mxn: 448,
              lines: [{ label: 'Plan Basico', amount_mxn: 448 }],
            }
          : { cards: [] },
      )
      state2.mutate.mockResolvedValue({ checkout_url: 'https://pay.test/c' })
      const d = door([])
      await d.openActivation()
      mount(d)
      await flush()
      expect(state2.read).toHaveBeenCalledWith('activation_quote')
      expect(
        state2.read.mock.calls.find(([fn]) => fn === 'activation_quote'),
      ).toHaveLength(1)
      expect(root.querySelector('[data-testid="activar-planes"]')).toBeNull()
      expect(pay().textContent).toBe('Pay')
      pay().click()
      await flush()
      expect(state2.mutate).toHaveBeenCalledWith('activate_plan', {
        use_saved_card: 0,
        panel: 'cuenta',
      })
    })
  })

  describe('ActivarSheet with «activation_choice»', () => {
    it('opens on the trial’s plan, then Pro, then yearly, and pays that total', async () => {
      boatQuotes()
      state2.mutate.mockResolvedValue({ checkout_url: 'https://pay.test/c' })
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      expect(state2.read).toHaveBeenCalledWith('activation_quote', {
        choose: 1,
      })
      expect(root.querySelector('h2').textContent).toBe('Activate plan Básico')
      expect(radio('Basico').checked).toBe(true)
      expect(radio('Esencial').disabled).toBe(true)
      // Every card's price says IVA; a plan that does not fit reads muted.
      for (const price of root.querySelectorAll(
        '[data-testid="activar-plan-precio"]',
      ))
        expect(price.textContent).toContain('a month, IVA included')
      const esencial = root.querySelector('[data-plan="Esencial"]')
      expect(esencial.getAttribute('aria-disabled')).toBe('true')
      expect(esencial.className).toContain('border-dashed')
      expect(esencial.querySelector('.text-ink-gray-5').textContent).toBe(
        'Esencial',
      )
      expect(
        root.querySelector('[data-plan="Pro"]').getAttribute('aria-disabled'),
      ).toBeNull()
      expect(root.textContent).toContain(
        'Tienes 2 usuarios activos y el plan Esencial permite 1.',
      )
      expect(pay().textContent).toBe('Pay $448.00')

      radio('Pro').click()
      await flush()
      expect(state2.read).toHaveBeenCalledWith('activation_quote', {
        plan: 'Pro',
        billing_cycle: 'Mensual',
        choose: 1,
      })
      expect(root.querySelector('h2').textContent).toBe('Activate plan Pro')
      expect(pay().textContent).toBe('Pay $648.00')

      segment('Yearly').click()
      await flush()
      expect(state2.read).toHaveBeenCalledWith('activation_quote', {
        plan: 'Pro',
        billing_cycle: 'Anual',
        choose: 1,
      })
      expect(
        root.querySelector('[data-testid="activar-monto"]').textContent,
      ).toBe('$5,139.00')
      expect(root.textContent).toContain('IVA included')
      expect(root.textContent).toContain('The annual fee covers 12 months')
      expect(
        root.querySelector('[data-testid="activar-ciclo-nota"]').textContent,
      ).toContain('You save $998.00')
      expect(pay().textContent).toBe('Pay $5,139.00')

      pay().click()
      await flush()
      expect(state2.mutate).toHaveBeenCalledWith('activate_plan', {
        use_saved_card: 0,
        panel: 'cuenta',
        plan: 'Pro',
        billing_cycle: 'Anual',
        amount_mxn: '5139',
      })
      expect(d.boot.value).toBeTruthy()
    })

    it('a moved total comes back as the new quote and nothing is charged', async () => {
      boatQuotes()
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      state2.mutate.mockResolvedValue({
        ok: false,
        reason: 'quote_changed',
        code: 'quote_changed',
        message: 'El importe cambió. Revisa el nuevo total antes de pagar.',
        quote: {
          ...quoteFor(),
          amount_mxn: 460,
          lines: [{ label: 'Plan Basico', amount_mxn: 460 }],
        },
      })
      pay().click()
      await flush()
      expect(root.textContent).toContain(
        'El importe cambió. Revisa el nuevo total antes de pagar.',
      )
      expect(pay().textContent).toBe('Pay $460.00')
      expect(pay().disabled).toBe(false)
      expect(d.activationLocked.value).toBe(false)
    })

    it('a plan Boat refuses says Boat’s words and keeps «Pay» off', async () => {
      state2.read.mockImplementation(async (fn, params) => {
        if (fn === 'payment_methods') return { cards: [] }
        if (params?.plan === 'Pro')
          return {
            ok: false,
            reason: 'capacity',
            message: 'Este cambio necesita más capacidad en tu servidor.',
            options: OPTIONS,
          }
        return quoteFor()
      })
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      radio('Pro').click()
      await flush()
      expect(
        root.querySelector('[data-testid="activar-eleccion-aviso"]')
          .textContent,
      ).toContain('Este cambio necesita más capacidad en tu servidor.')
      expect(root.querySelector('[data-testid="activar-monto"]')).toBeNull()
      expect(pay().disabled).toBe(true)
      pay().click()
      await flush()
      expect(state2.mutate).not.toHaveBeenCalled()
    })

    it('only the answer to the latest choice counts', async () => {
      let releasePro
      state2.read.mockImplementation(async (fn, params) => {
        if (fn === 'payment_methods') return { cards: [] }
        if (params?.plan === 'Pro' && params.billing_cycle === 'Mensual')
          return new Promise((resolve) => {
            releasePro = () => resolve(quoteFor('Pro', 'Mensual'))
          })
        return params?.plan
          ? quoteFor(params.plan, params.billing_cycle)
          : quoteFor()
      })
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      radio('Pro').click()
      await flush()
      d.choosePlan('Basico')
      await flush()
      releasePro()
      await flush()
      expect(d.activationChoice.value).toEqual({
        plan: 'Basico',
        cycle: 'Mensual',
      })
      expect(pay().textContent).toBe('Pay $448.00')
    })

    it('an open payment for the earlier choice continues it, another choice pays anew', async () => {
      state2.read.mockImplementation(async (fn, params) => {
        if (fn === 'payment_methods') return { cards: [] }
        return params?.plan
          ? quoteFor(params.plan, params.billing_cycle)
          : quoteFor('Pro', 'Mensual', {
              choice: {
                plan: 'Pro',
                plan_name: 'Pro',
                billing_cycle: 'Mensual',
                pending: true,
              },
            })
      })
      state2.mutate.mockResolvedValue({ checkout_url: 'https://pay.test/new' })
      const d = door()
      d.resolvePaymentState({
        ...READY,
        status: 'checkout',
        next_action: 'continue_checkout',
        checkout_url: 'https://pay.test/open',
        checkout_session: {
          status: 'open',
          payment_status: 'unpaid',
          capture_safe: true,
        },
      })
      await d.openActivation()
      mount(d)
      await flush()
      expect(
        root.querySelector('[data-testid="activar-continuar"]'),
      ).not.toBeNull()
      expect(pay()).toBeNull()
      expect(root.querySelector('[data-testid="activar-cambio"]')).toBeNull()
      segment('Yearly').click()
      await flush()
      expect(root.querySelector('[data-testid="activar-continuar"]')).toBeNull()
      expect(pay().disabled).toBe(false)
      // One sentence about the open page, none of the lock's buttons, and the
      // way to pay free again.
      const cambio = root.querySelector('[data-testid="activar-cambio"]')
      expect(cambio.textContent).toContain(
        'we close the payment left open for your earlier choice; nothing is charged twice',
      )
      expect(pay().getAttribute('aria-describedby')).toBe(
        'cuenta-activar-cambio',
      )
      expect(root.querySelector('#cuenta-activar-motivo')).toBeNull()
      expect(root.textContent).not.toContain('Continue the same payment')
      const labels = [...root.querySelectorAll('button')].map((b) =>
        b.textContent.trim(),
      )
      expect(labels).not.toContain('Check status')
      expect(labels).not.toContain('Check the payment with support')
      pay().click()
      await flush()
      expect(state2.mutate).toHaveBeenCalledWith(
        'activate_plan',
        expect.objectContaining({
          plan: 'Pro',
          billing_cycle: 'Anual',
          amount_mxn: '5139',
        }),
      )
    })

    it('a page just opened for one choice is never continued for another', async () => {
      boatQuotes()
      state2.mutate.mockResolvedValue({ checkout_url: 'https://pay.test/pro' })
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      radio('Pro').click()
      await flush()
      pay().click()
      await flush()
      // Back from the processor's page without paying: it continues Pro mensual.
      expect(
        root.querySelector('[data-testid="activar-continuar"]'),
      ).not.toBeNull()
      expect(root.querySelector('[data-testid="activar-cambio"]')).toBeNull()
      segment('Yearly').click()
      await flush()
      // Pro anual is a new choice: no «Continue» to the Pro mensual page, the
      // sentence about closing it, and «Pay» the new total.
      expect(root.querySelector('[data-testid="activar-continuar"]')).toBeNull()
      expect(
        root.querySelector('[data-testid="activar-cambio"]'),
      ).not.toBeNull()
      expect(pay().textContent).toBe('Pay $5,139.00')
      expect(pay().disabled).toBe(false)
      state2.mutate.mockClear()
      pay().click()
      await flush()
      expect(state2.mutate).toHaveBeenCalledWith(
        'activate_plan',
        expect.objectContaining({
          plan: 'Pro',
          billing_cycle: 'Anual',
          amount_mxn: '5139',
        }),
      )
    })

    it('a saved card can pay the new choice while the earlier one’s page is open', async () => {
      state2.read.mockImplementation(async (fn, params) => {
        if (fn === 'payment_methods')
          return { cards: [{ id: 'card-1', brand: 'Visa', last4: '4242' }] }
        return params?.plan
          ? quoteFor(params.plan, params.billing_cycle)
          : quoteFor('Pro', 'Mensual', {
              choice: {
                plan: 'Pro',
                plan_name: 'Pro',
                billing_cycle: 'Mensual',
                pending: true,
              },
            })
      })
      state2.mutate.mockResolvedValue({ converted: true, ok: true })
      const d = door()
      d.resolvePaymentState({
        ...READY,
        status: 'checkout',
        next_action: 'continue_checkout',
        checkout_url: 'https://pay.test/open',
        checkout_session: {
          status: 'open',
          payment_status: 'unpaid',
          capture_safe: true,
        },
      })
      await d.openActivation()
      mount(d)
      await flush()
      const saved = root.querySelector('input[value="saved"]')
      expect(saved.disabled).toBe(true)
      segment('Yearly').click()
      await flush()
      expect(saved.disabled).toBe(false)
      saved.click()
      await flush()
      pay().click()
      await flush()
      expect(state2.mutate).toHaveBeenCalledWith(
        'activate_plan',
        expect.objectContaining({ use_saved_card: 1, billing_cycle: 'Anual' }),
      )
    })

    it('paid with the saved card, the sheet closes and says the plan and cycle once', async () => {
      let converted = false
      state2.read.mockImplementation(async (fn, params) => {
        if (fn === 'payment_methods')
          return { cards: [{ id: 'card-1', brand: 'Visa', last4: '4242' }] }
        if (fn === 'bootstrap')
          return converted
            ? {
                ...boot([]),
                site: { name: 'shop', status: 'Active', plan: 'Pro' },
                meters: {
                  billing: { is_trial: false, billing_cycle: 'Anual' },
                },
                payment_state: { ...READY, is_trial: false },
              }
            : boot()
        return params?.plan
          ? quoteFor(params.plan, params.billing_cycle)
          : quoteFor()
      })
      state2.mutate.mockImplementation(async () => {
        converted = true
        return { ok: true, converted: true }
      })
      const { toast } = await import('frappe-ui')
      toast.success.mockClear()
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      radio('Pro').click()
      await flush()
      segment('Yearly').click()
      await flush()
      root.querySelector('input[value="saved"]').click()
      await flush()
      pay().click()
      await flush()
      expect(state2.mutate).toHaveBeenCalledWith(
        'activate_plan',
        expect.objectContaining({
          use_saved_card: 1,
          plan: 'Pro',
          billing_cycle: 'Anual',
          amount_mxn: '5139',
        }),
      )
      expect(d.activationOpen.value).toBe(false)
      expect(d.activated.value).toBe('Your plan Pro is active, paid yearly.')
      expect(toast.success).toHaveBeenCalledTimes(1)
      expect(toast.success).toHaveBeenCalledWith(
        'Your plan Pro is active, paid yearly.',
      )
    })

    it('a payment that did not convert leaves the sheet open and says nothing', async () => {
      boatQuotes()
      state2.mutate.mockResolvedValue({ ok: true, converted: true })
      const { toast } = await import('frappe-ui')
      toast.success.mockClear()
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      // Boat's account still reads a trial (the read failed or lags): no claim.
      state2.read.mockImplementation(async (fn) =>
        fn === 'bootstrap' ? boot() : quoteFor(),
      )
      pay().click()
      await flush()
      expect(d.activationOpen.value).toBe(true)
      expect(d.activated.value).toBe('')
      expect(toast.success).not.toHaveBeenCalled()
    })

    it('a first read that fails offers «Volver a intentar» and reads again', async () => {
      let fail = true
      state2.read.mockImplementation(async (fn, params) => {
        if (fn === 'payment_methods') return { cards: [] }
        if (fail) throw new Error('timeout')
        return params?.plan
          ? quoteFor(params.plan, params.billing_cycle)
          : quoteFor()
      })
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      expect(root.querySelector('[data-testid="activar-planes"]')).toBeNull()
      expect(
        root.querySelector('[data-testid="activar-eleccion-aviso"]')
          .textContent,
      ).toContain('We could not work out the amount.')
      expect(pay().disabled).toBe(true)
      fail = false
      root.querySelector('[data-testid="activar-reintentar"]').click()
      await flush()
      expect(state2.read).toHaveBeenLastCalledWith('activation_quote', {
        choose: 1,
      })
      expect(
        root.querySelector('[data-testid="activar-reintentar"]'),
      ).toBeNull()
      expect(
        root.querySelector('[data-testid="activar-planes"]'),
      ).not.toBeNull()
      expect(pay().textContent).toBe('Pay $448.00')
    })

    it('a failed read for the chosen card retries that same choice', async () => {
      let failPro = true
      state2.read.mockImplementation(async (fn, params) => {
        if (fn === 'payment_methods') return { cards: [] }
        if (params?.plan === 'Pro' && failPro) return { ok: false }
        return params?.plan
          ? quoteFor(params.plan, params.billing_cycle)
          : quoteFor()
      })
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      radio('Pro').click()
      await flush()
      expect(pay().disabled).toBe(true)
      // Tapping the same card again changes nothing; the button reads again.
      radio('Pro').click()
      await flush()
      expect(
        state2.read.mock.calls.filter(([, p]) => p?.plan === 'Pro'),
      ).toHaveLength(1)
      failPro = false
      root.querySelector('[data-testid="activar-reintentar"]').click()
      await flush()
      expect(state2.read).toHaveBeenLastCalledWith('activation_quote', {
        plan: 'Pro',
        billing_cycle: 'Mensual',
        choose: 1,
      })
      expect(pay().textContent).toBe('Pay $648.00')
    })

    it('a refusal Boat means is said without «Volver a intentar»', async () => {
      state2.read.mockImplementation(async (fn, params) => {
        if (fn === 'payment_methods') return { cards: [] }
        if (params?.plan === 'Pro')
          return {
            ok: false,
            reason: 'capacity',
            message: 'Este cambio necesita más capacidad en tu servidor.',
            options: OPTIONS,
          }
        return quoteFor()
      })
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      radio('Pro').click()
      await flush()
      expect(
        root.querySelector('[data-testid="activar-reintentar"]'),
      ).toBeNull()
    })

    it('switched off while open, the sheet becomes today’s without asking to reload', async () => {
      boatQuotes()
      const d = door()
      await d.openActivation()
      mount(d)
      await flush()
      state2.mutate.mockResolvedValue({
        ok: false,
        reason: 'disabled',
        code: 'disabled',
        message: 'Elegir el plan al activar aún no está disponible.',
      })
      state2.read.mockImplementation(async (fn) => {
        if (fn === 'bootstrap') return boot([])
        if (fn === 'payment_methods') return { cards: [] }
        if (fn === 'activation_quote')
          return {
            ok: true,
            amount_mxn: 448,
            lines: [{ label: 'Plan Basico', amount_mxn: 448 }],
          }
        return {}
      })
      pay().click()
      await flush()
      expect(state2.read).toHaveBeenCalledWith('bootstrap', {
        require_fresh: 1,
      })
      expect(state2.read).toHaveBeenLastCalledWith('activation_quote')
      expect(root.querySelector('[data-testid="activar-planes"]')).toBeNull()
      expect(root.textContent).not.toContain('Elegir el plan al activar')
      expect(pay().textContent).toBe('Pay')
      expect(pay().disabled).toBe(false)
    })
  })
})

// Mi cuenta › Tienda › Almacenamiento (Boat capability «storage_blocks»): the
// card reads Boat's space, its block and price; «Agregar 10 GB» is two taps
// (the button, then «Confirmar» over Boat's quote for the count on screen);
// «Comprar más espacio» under Resumen's meter (or in «Salud de tu sistema»)
// opens that same sheet on one more block, so buying is that tap and
// «Confirmar», once (a later visit to Tienda opens nothing), and only where
// Boat can sell a block (else «Ver planes»); a price Boat does not sell says so
// and offers nothing more, while space already bought can still be lowered; a
// reduction says the day it lands and costs nothing today. Without the
// capability Tienda shows no storage block and asks Boat nothing new.
describe('cuentaAlmacenamiento', () => {
  beforeAll(() => useStubs('cuentaAlmacenamiento'))

  const NOW = new Date(2026, 10, 16, 10, 0)

  // Boat's answer: its catalog's block and price, never figures of ours.
  const SPACE = {
    ok: true,
    changed: false,
    used_gb: 4.6,
    allowance_gb: 5,
    included_gb: 5,
    extra_gb: 0,
    blocks: 0,
    monthly_mxn: 0,
    offer: {
      available: true,
      block_gb: 10,
      block_price_mxn: 49,
      max_blocks: 10,
    },
    scheduled: null,
    message: 'Tienes 4.6 de 5 GB.',
  }

  const QUOTE = {
    ...SPACE,
    changed: true,
    direction: 'increase',
    blocks_target: 1,
    extra_target_gb: 10,
    allowance_target_gb: 15,
    monthly_target_mxn: 49,
    monthly_delta_mxn: 49,
    charge_now_mxn: 24.5,
    charge_on: 'next_invoice',
    effective_date: '2026-11-16',
    decrease_effective_date: null,
    keeps_until: null,
  }

  // 20 GB extra, a reduction to 10 GB extra on 1 December.
  const LATER = {
    ...SPACE,
    allowance_gb: 25,
    extra_gb: 20,
    blocks: 2,
    scheduled: {
      extra_gb: 10,
      effective_date: '2026-12-01',
      keeps_until: '2026-11-30',
      lands_now: false,
      waits: null,
    },
  }

  const STORE = {
    current_plan: 'pro',
    requested_plan: null,
    plans: [{ name: 'pro', plan_name: 'Pro', monthly_price_mxn: 499 }],
    addons: [],
  }

  let app, root

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function find(selector) {
    for (let i = 0; i < 600; i++) {
      const found = document.querySelector(selector)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return null
  }

  beforeEach(() => {
    state3.read.mockReset()
    state3.mutate.mockReset()
    state3.seam.mockReset()
    state3.toast.mockReset()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  // Boat's bootstrap: with «storage_blocks» it says whether a block can be bought.
  function boot(capabilities, overrides = {}) {
    return {
      ...(capabilities?.includes('storage_blocks')
        ? { storage_blocks: { can_add: true } }
        : {}),
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: {
        billing: { is_trial: false, monthly_price_mxn: 499 },
        storage: {
          used: 4.6,
          allowance: 5,
          unit: 'GB',
          db_gb: 1,
          disk_gb: 3.6,
        },
      },
      invoices: [],
      store: STORE,
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      ...(capabilities ? { capabilities } : {}),
      ...overrides,
    }
  }

  function readyDoor(data) {
    const pagos = createPagos({
      read: (...args) => state3.read(...args),
      mutate: (...args) => state3.mutate(...args),
      navigate: vi.fn(),
      openSupport: () => true,
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = data
    pagos.loading.value = false
    pagos.resolvePaymentState(data.payment_state)
    return pagos
  }

  function mountTienda(pagos, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () => h(CuentaTienda, { door: pagos, debounceMs: 0, ...props }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
  }

  function seams({ space = SPACE, quote = QUOTE, done = null } = {}) {
    state3.seam.mockImplementation(async (method, payload) => {
      if (method === 'storage_quote' && payload.blocks === undefined)
        return space
      if (method === 'storage_quote')
        return typeof quote === 'function' ? quote(payload) : quote
      if (method === 'set_storage')
        return done || { ...quote, ok: true, consent: 'PC-1', applied: true }
      return null
    })
  }

  describe('the card and the sheet in the owner’s words', () => {
    it('«Tienes 4.6 de 5 GB» and Boat’s block and price, IVA included', () => {
      const card = storageCard(SPACE, NOW)
      expect(card.text).toBe('You have 4.6 of 5 GB')
      expect(card.detail).toBe('Your plan includes 5 GB')
      expect(card.offer).toBe('+10 GB for $49.00 a month, IVA included')
      expect(card.warn).toBe(true)
      expect([card.canAdd, card.canRemove, card.canUndo]).toEqual([
        true,
        false,
        false,
      ])
      const later = storageCard(LATER, NOW)
      expect(later.detail).toBe('Your plan includes 5 GB, plus 20 GB extra')
      // The day it lands, as the sheet and Historial say it («desde el 1 de diciembre»).
      expect(later.scheduled).toBe('Goes down to 15 GB on 1 de diciembre')
      expect([later.planned, later.canUndo]).toEqual([1, true])
    })

    it('the card reads the date against the clock it is given', () => {
      vi.useFakeTimers()
      try {
        vi.setSystemTime(new Date(2027, 0, 5, 10, 0))
        expect(storageCard(LATER, NOW).scheduled).toBe(
          'Goes down to 15 GB on 1 de diciembre',
        )
        expect(storageCard(LATER).scheduled).toBe(
          'Goes down to 15 GB on 1 de diciembre de 2026',
        )
      } finally {
        vi.useRealTimers()
      }
    })

    it('a price Boat does not sell offers nothing and says so', () => {
      const card = storageCard({
        ...SPACE,
        blocks: undefined,
        offer: {
          available: false,
          message: 'Más espacio aún no está disponible.',
        },
      })
      expect(card.offer).toBe('')
      expect(card.unavailable).toContain('aún no está disponible')
      expect([card.canAdd, card.canRemove]).toEqual([false, false])
      // A bigger plan is the way to more space meanwhile.
      expect(card.seePlans).toBe(true)
      expect(storageCard(SPACE).seePlans).toBe(false)
      // Without Boat's sentence the card says it in its own words, no promise.
      expect(
        storageCard({ ...SPACE, offer: { available: false } }).unavailable,
      ).toBe('More space is not available yet.')
      // Space already bought can still be lowered or kept while nothing is sold.
      const held = storageCard(
        {
          ...SPACE,
          allowance_gb: 25,
          extra_gb: 20,
          blocks: 2,
          block_gb: 10,
          offer: { available: false, message: 'x' },
          scheduled: LATER.scheduled,
        },
        NOW,
      )
      expect([held.canAdd, held.canRemove, held.canUndo]).toEqual([
        false,
        true,
        true,
      ])
      expect([held.blockGb, held.maxBlocks, held.planned]).toEqual([10, 2, 1])
      // A zero price is not an offer either.
      expect(
        storageCard({ ...SPACE, offer: { ...SPACE.offer, block_price_mxn: 0 } })
          .canAdd,
      ).toBe(false)
    })

    it('titles, verbs and the quote: today’s charge, from then, the consent', () => {
      expect(storageTitle(10, 0, 2)).toBe('Add 20 GB')
      expect(storageTitle(10, 2, 1)).toBe('Remove 10 GB')
      expect(storageTitle(10, 2, 0, 1)).toBe('Go down to 0 GB extra')
      expect(storageTitle(10, 2, 2, 1)).toBe('Cancel the scheduled reduction')
      expect(storageAction(QUOTE, NOW)).toEqual({
        label: 'Add 10 GB',
        done: 'You added 10 GB',
      })
      const view = storageQuoteView(QUOTE, NOW)
      expect([view.amount, view.per]).toEqual([
        '$24.50',
        'Added to your next invoice for the rest of this month, IVA included',
      ])
      expect(view.lines).toEqual([
        'More space applies today: 15 GB in total.',
        'Your extra space: $49.00 a month, IVA included',
      ])
      expect(view.consent).toContain('you agree to pay $49.00 a month')
      const down = {
        ...QUOTE,
        allowance_gb: 25,
        extra_gb: 20,
        direction: 'decrease',
        blocks_target: 1,
        extra_target_gb: 10,
        allowance_target_gb: 15,
        monthly_target_mxn: 49,
        monthly_delta_mxn: -49,
        charge_now_mxn: 0,
        charge_on: null,
        decrease_effective_date: '2026-12-01',
        keeps_until: '2026-11-30',
      }
      expect(storageAction(down, NOW)).toEqual({
        label: 'Schedule the reduction',
        done: 'Reduction scheduled',
      })
      const downView = storageQuoteView(down, NOW)
      expect(downView.nothingToday).toBe(true)
      expect(downView.lines).toEqual([
        'You keep 25 GB until 30 de noviembre; from 1 de diciembre you have 15 GB.',
        'You save $49.00 a month, IVA included',
      ])
      expect(downView.consent).toBe('')
    })

    it('«Salud de tu sistema» at 80 % buys space where Boat sells a block', () => {
      const finding = [{ kind: 'storage_high', act: 'plans', pct: 83 }]
      const rows = (data) =>
        findingRows(finding, data).map((r) => [r.act, r.cta])
      expect(rows({ capabilities: [] })).toEqual([['plans', 'See plans']])
      // Nothing on sale (an unpriced ladder) or already the most blocks: plans.
      expect(
        rows({
          capabilities: ['storage_blocks'],
          storage_blocks: { can_add: false },
        }),
      ).toEqual([['plans', 'See plans']])
      expect(rows({ capabilities: ['storage_blocks'] })).toEqual([
        ['plans', 'See plans'],
      ])
      expect(
        rows({
          capabilities: ['storage_blocks'],
          storage_blocks: { can_add: true },
        }),
      ).toEqual([['storage', 'Get more space']])
    })
  })

  describe('Tienda › Almacenamiento', () => {
    it('is not there without the capability, and Boat is not asked', async () => {
      // The block is an async chunk: load it first, so its absence is the gate's
      // doing and not a chunk still on its way (the same wait shows it with the
      // capability).
      await import('@/components/cuenta/Almacenamiento.vue')
      seams()
      state3.read.mockResolvedValue(boot(['storage_blocks']))
      mountTienda(readyDoor(boot(['storage_blocks'])))
      await flush()
      expect(
        root.querySelector('[data-testid="cuenta-almacenamiento"]'),
      ).not.toBeNull()
      expect(state3.seam).toHaveBeenCalledWith('storage_quote', {})
      app.unmount()
      root.remove()
      state3.seam.mockClear()
      mountTienda(readyDoor(boot([])))
      await flush()
      expect(
        root.querySelector('[data-testid="cuenta-almacenamiento"]'),
      ).toBeNull()
      expect(state3.seam).not.toHaveBeenCalled()
    })

    it('a request where no block can be bought shows the plans instead', async () => {
      seams({
        space: { ...SPACE, extra_gb: 100, blocks: 10, allowance_gb: 105 },
      })
      state3.read.mockResolvedValue(boot(['storage_blocks']))
      const acts = []
      const handled = vi.fn()
      mountTienda(readyDoor(boot(['storage_blocks'])), {
        openStorage: 1,
        onAct: (key) => acts.push(key),
        onStorageHandled: handled,
      })
      await find('[data-testid="almacenamiento-uso"]')
      await flush()
      expect(acts).toEqual(['plans'])
      expect(handled).toHaveBeenCalledTimes(1)
      expect(
        document.querySelector('[data-testid="almacenamiento-cambio"]'),
      ).toBeNull()
      expect(
        state3.seam.mock.calls.some(([, p]) => p.blocks !== undefined),
      ).toBe(false)
    })

    it('«Agregar 10 GB» then «Agregar 10 GB» in the sheet buys one block once', async () => {
      seams()
      state3.read.mockResolvedValue(boot(['storage_blocks']))
      mountTienda(readyDoor(boot(['storage_blocks'])))
      const card = await find('[data-testid="almacenamiento-uso"]')
      await flush()
      expect(state3.seam).toHaveBeenCalledWith('storage_quote', {})
      expect(card.textContent).toContain('You have 4.6 of 5 GB')
      expect(root.textContent).toContain(
        '+10 GB for $49.00 a month, IVA included',
      )
      root.querySelector('[data-testid="almacenamiento-agregar"]').click()
      const sheet = await find('[data-testid="almacenamiento-cambio"]')
      await flush()
      expect(state3.seam).toHaveBeenCalledWith('storage_quote', { blocks: 1 })
      expect(sheet.textContent).toContain('$24.50')
      expect(sheet.textContent).toContain('15 GB in total')
      expect(
        document.querySelector('[data-testid="almacenamiento-consentimiento"]')
          .textContent,
      ).toContain('$49.00 a month, IVA included')
      const confirm = document.querySelector(
        '[data-testid="almacenamiento-confirmar"]',
      )
      expect(confirm.textContent).toBe('Add 10 GB')
      confirm.click()
      await flush()
      const sets = state3.seam.mock.calls.filter(([m]) => m === 'set_storage')
      expect(sets).toHaveLength(1)
      expect(sets[0][1].blocks).toBe(1)
      expect(typeof sets[0][1].idempotency_key).toBe('string')
      expect(sets[0][1].idempotency_key.length).toBeGreaterThan(8)
      expect(state3.toast).toHaveBeenCalledWith('You added 10 GB')
    })

    it('a quote for an older tap never confirms the count on screen', async () => {
      seams({
        quote: (payload) => ({ ...QUOTE, blocks_target: payload.blocks - 1 }),
      })
      state3.read.mockResolvedValue(boot(['storage_blocks']))
      mountTienda(readyDoor(boot(['storage_blocks'])))
      await find('[data-testid="almacenamiento-agregar"]')
      await flush()
      root.querySelector('[data-testid="almacenamiento-agregar"]').click()
      await find('[data-testid="almacenamiento-cambio"]')
      await flush()
      expect(
        document.querySelector('[data-testid="almacenamiento-confirmar"]')
          .disabled,
      ).toBe(true)
    })

    it('Boat’s refusal of a reduction says why and changes nothing', async () => {
      seams({
        space: { ...SPACE, allowance_gb: 25, extra_gb: 20, blocks: 2 },
        quote: {
          ok: false,
          reason: 'storage_in_use',
          message:
            'Usas 18 GB y tu espacio bajaría a 15 GB. Libera 3 GB o quita menos espacio.',
          next: null,
        },
      })
      state3.read.mockResolvedValue(boot(['storage_blocks']))
      mountTienda(readyDoor(boot(['storage_blocks'])))
      await find('[data-testid="almacenamiento-quitar"]')
      await flush()
      root.querySelector('[data-testid="almacenamiento-quitar"]').click()
      const refused = await find('[data-testid="almacenamiento-cambio-negado"]')
      await flush()
      expect(refused.textContent).toContain('Libera 3 GB')
      expect(
        document.querySelector('[data-testid="almacenamiento-confirmar"]')
          .disabled,
      ).toBe(true)
      expect(state3.seam.mock.calls.some(([m]) => m === 'set_storage')).toBe(
        false,
      )
    })

    it('a price Boat does not sell shows its sentence and «Ver planes»', async () => {
      seams({
        space: {
          ...SPACE,
          offer: {
            available: false,
            message: 'Más espacio aún no está disponible.',
          },
        },
      })
      state3.read.mockResolvedValue(boot(['storage_blocks']))
      const acts = []
      mountTienda(readyDoor(boot(['storage_blocks'])), {
        onAct: (key) => acts.push(key),
      })
      const unavailable = await find(
        '[data-testid="almacenamiento-no-disponible"]',
      )
      await flush()
      expect(unavailable.textContent).toContain('aún no está disponible')
      expect(
        root.querySelector('[data-testid="almacenamiento-agregar"]'),
      ).toBeNull()
      root.querySelector('[data-testid="almacenamiento-planes"]').click()
      await flush()
      expect(acts).toEqual(['plans'])
      expect(state3.seam.mock.calls.some(([m]) => m === 'set_storage')).toBe(
        false,
      )
    })

    it('Boat’s seam switched off hides the block', async () => {
      seams({ space: { ok: false, reason: 'disabled', message: 'x' } })
      state3.read.mockResolvedValue(boot(['storage_blocks']))
      mountTienda(readyDoor(boot(['storage_blocks'])))
      await flush()
      await flush()
      expect(
        root.querySelector('[data-testid="cuenta-almacenamiento"]'),
      ).toBeNull()
    })
  })

  describe('the Cuenta page', () => {
    it('«Comprar más espacio» under Resumen’s meter opens the sheet on one more block: two taps', async () => {
      shellBoot.value = {
        user: { name: 'owner@example.test' },
        account: { cuenta: true, plan: null },
      }
      state3.read.mockImplementation(async (fn) =>
        fn === 'bootstrap' ? boot(['storage_blocks']) : null,
      )
      seams()
      Element.prototype.scrollIntoView = function () {}
      try {
        const router = createRouter({
          history: createMemoryHistory(),
          routes: [
            { path: '/cuenta', component: Cuenta, meta: { app: 'cuenta' } },
          ],
        })
        await router.push('/cuenta')
        await router.isReady()
        root = document.createElement('div')
        document.body.appendChild(root)
        app = createApp({ render: () => h(Cuenta) })
        app.config.globalProperties.__ = (...args) => window.__(...args)
        app.use(router)
        app.mount(root)
        const more = await find('[data-testid="cuenta-uso-espacio"]')
        await flush()
        expect(more.textContent).toBe('Get more space')
        more.click()
        const confirm = await find('[data-testid="almacenamiento-confirmar"]')
        for (let i = 0; i < 40 && confirm.disabled; i++) await flush()
        expect(router.currentRoute.value.query.tab).toBe('tienda')
        expect(state3.seam).toHaveBeenCalledWith('storage_quote', { blocks: 1 })
        expect(confirm.textContent).toBe('Add 10 GB')
        confirm.click()
        await flush()
        expect(
          state3.seam.mock.calls.filter(([m]) => m === 'set_storage'),
        ).toHaveLength(1)
      } finally {
        delete Element.prototype.scrollIntoView
      }
    })

    it('the sheet opens once: back in Tienda later it stays closed', async () => {
      shellBoot.value = {
        user: { name: 'owner@example.test' },
        account: { cuenta: true, plan: null },
      }
      state3.read.mockImplementation(async (fn) =>
        fn === 'bootstrap' ? boot(['storage_blocks']) : null,
      )
      seams()
      Element.prototype.scrollIntoView = function () {}
      try {
        const router = createRouter({
          history: createMemoryHistory(),
          routes: [
            { path: '/cuenta', component: Cuenta, meta: { app: 'cuenta' } },
          ],
        })
        await router.push('/cuenta')
        await router.isReady()
        root = document.createElement('div')
        document.body.appendChild(root)
        app = createApp({ render: () => h(Cuenta) })
        app.config.globalProperties.__ = (...args) => window.__(...args)
        app.use(router)
        app.mount(root)
        const asks = () =>
          state3.seam.mock.calls.filter(
            ([m, p]) => m === 'storage_quote' && p.blocks === 1,
          ).length
        ;(await find('[data-testid="cuenta-uso-espacio"]')).click()
        await find('[data-testid="almacenamiento-cambio"]')
        await flush()
        expect(asks()).toBe(1)
        const cancel = [...document.querySelectorAll('button')].find(
          (b) => b.textContent === 'Cancel',
        )
        cancel.click()
        await flush()
        expect(
          document.querySelector('[data-testid="almacenamiento-cambio"]'),
        ).toBeNull()
        await router.replace({ query: { tab: 'resumen' } })
        await find('[data-testid="cuenta-uso-espacio"]')
        await flush()
        await router.replace({ query: { tab: 'tienda' } })
        await find('[data-testid="almacenamiento-uso"]')
        await flush()
        await flush()
        expect(
          document.querySelector('[data-testid="almacenamiento-cambio"]'),
        ).toBeNull()
        expect(asks()).toBe(1)
      } finally {
        delete Element.prototype.scrollIntoView
      }
    })

    it('Resumen offers no purchase where Boat sells no block', async () => {
      shellBoot.value = {
        user: { name: 'owner@example.test' },
        account: { cuenta: true, plan: null },
      }
      state3.read.mockImplementation(async (fn) =>
        fn === 'bootstrap'
          ? boot(['storage_blocks'], { storage_blocks: { can_add: false } })
          : null,
      )
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/cuenta', component: Cuenta, meta: { app: 'cuenta' } },
        ],
      })
      await router.push('/cuenta')
      await router.isReady()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(Cuenta) })
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.use(router)
      app.mount(root)
      await find('[data-testid="cuenta-uso"]')
      await flush()
      expect(
        root.querySelector('[data-testid="cuenta-uso-espacio"]'),
      ).toBeNull()
    })

    it('without the capability Resumen offers no storage step', async () => {
      shellBoot.value = {
        user: { name: 'owner@example.test' },
        account: { cuenta: true, plan: null },
      }
      state3.read.mockImplementation(async (fn) =>
        fn === 'bootstrap' ? boot([]) : null,
      )
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/cuenta', component: Cuenta, meta: { app: 'cuenta' } },
        ],
      })
      await router.push('/cuenta')
      await router.isReady()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(Cuenta) })
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.use(router)
      app.mount(root)
      await find('[data-testid="cuenta-uso"]')
      await flush()
      expect(
        root.querySelector('[data-testid="cuenta-uso-espacio"]'),
      ).toBeNull()
    })
  })
})

// Mi cuenta › «Contactos» (capability «contacts»): who else receives Muelle's
// emails, by kind. The tab shows only where Boat lists the capability; it says
// the owner's address receives everything, lists each kind's addresses with
// where they stand, adds one with the code Boat mails to it (four taps from
// the tab: «Agregar correo», the address, «Enviar código», the code and
// «Confirmar»), removes one with the bin and «Borrar» in place, and pauses
// billing or technical notices for the contacts. Every call is a contacts_*
// seam through miplan.call; Boat's refusals show in its own words.
describe('cuentaContactos', () => {
  beforeAll(() => useStubs('cuentaContactos'))

  const OWNER = 'duena@acme.mx'

  const CONTADOR = 'contador@despacho.mx'

  const GERENTE = 'gerente@acme.mx'

  function answer({
    billing = [],
    technical = [],
    account = [],
    off = [],
  } = {}) {
    const kind = (key, contacts) => ({
      key,
      optional: key !== 'account',
      enabled: !off.includes(key),
      contacts,
    })
    return {
      ok: true,
      owner_email: OWNER,
      max_per_category: 3,
      code_minutes: 15,
      categories: [
        kind('billing', billing),
        kind('technical', technical),
        kind('account', account),
      ],
    }
  }

  const verified = (email) => ({ email, verified: true, code_active: false })

  const waiting = (email) => ({ email, verified: false, code_active: true })

  const expired = (email) => ({ email, verified: false, code_active: false })

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function find(selector) {
    for (let i = 0; i < 600; i++) {
      const found = document.querySelector(selector)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return null
  }

  const button = (text, scope = document) =>
    [...scope.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  function type(input, value) {
    input.value = value
    input.dispatchEvent(new Event('input'))
  }

  function boot(capabilities) {
    return {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: { billing: { is_trial: false, monthly_price_mxn: 499 } },
      store: { addons: [] },
      invoices: [],
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      ...(capabilities ? { capabilities } : {}),
    }
  }

  let app, root

  beforeEach(() => {
    for (const fn of Object.values(state4)) fn.mockReset()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    shellBoot.value = null
  })

  async function page(path, data) {
    shellBoot.value = {
      user: { name: OWNER },
      modules: {},
      account: { cuenta: true, plan: null },
    }
    state4.call.mockResolvedValue(shellBoot.value)
    state4.read.mockImplementation(async (fn) =>
      fn === 'bootstrap'
        ? data
        : fn === 'payment_methods'
          ? { ok: true, cards: [] }
          : [],
    )
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/cuenta', component: Cuenta }],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(Cuenta) })
    app.use(router)
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    await flush()
    return router
  }

  const tabs = () =>
    [...root.querySelectorAll('[role="radio"]')].map((b) =>
      b.textContent.trim(),
    )

  const rowsOf = (key) =>
    [...root.querySelectorAll(`[data-testid="contactos-filas-${key}"] li`)].map(
      (li) => li.querySelector('p').textContent.trim(),
    )

  describe('the contacts view', () => {
    it('reads Boat’s three kinds in the owner’s words, with each address’s state', () => {
      const view = contactsView(
        answer({
          billing: [verified(CONTADOR), waiting('caja@acme.mx')],
          technical: [expired(GERENTE)],
          off: ['technical'],
        }),
      )
      expect(view.owner).toBe(OWNER)
      expect(view.categories.map((k) => [k.key, k.title, k.enabled])).toEqual([
        ['billing', 'Billing', true],
        ['technical', 'Technical notices', false],
        ['account', 'Account', true],
      ])
      expect(
        view.categories[0].contacts.map((row) => [row.email, row.state]),
      ).toEqual([
        [CONTADOR, 'Receives these notices'],
        ['caja@acme.mx', 'Waiting for the code'],
      ])
      expect(view.categories[1].contacts[0].state).toBe(
        'Its code no longer works',
      )
      // A verified address of a kind switched off reads as paused.
      expect(
        contactsView(
          answer({ billing: [verified(CONTADOR)], off: ['billing'] }),
        ).categories[0].contacts[0].state,
      ).toBe('Paused')
      expect(view.categories[2].optional).toBe(false)
      expect(contactsView({ ok: false, reason: 'disabled' })).toBeNull()
    })

    it('a kind is full at Boat’s limit', () => {
      const view = contactsView(
        answer({ billing: ['a@b.mx', 'c@d.mx', 'e@f.mx'].map(verified) }),
      )
      expect(view.categories[0].full).toBe(true)
      expect(view.categories[1].full).toBe(false)
    })

    it('the forms ask for a whole address, not the owner’s, and six digits', () => {
      expect(emailGap('')).toBe('Type the email.')
      expect(emailGap('contador@')).toBe(
        'Check the email: it looks incomplete.',
      )
      expect(emailGap(`${CONTADOR}, ${GERENTE}`)).toBe(
        'Check the email: it looks incomplete.',
      )
      expect(emailGap(' Duena@Acme.mx ', OWNER)).toBe(
        'That is your email: it already receives everything.',
      )
      expect(emailGap(CONTADOR, OWNER)).toBe('')
      expect(codeDigits('12 34-56 7')).toBe('123456')
      expect(codeGap('12345')).toBe('Type the 6-digit code.')
      expect(codeGap('123 456')).toBe('')
    })

    it('an address breaks after «@» or «.», never inside a name', () => {
      expect(emailBreaks('pagos@despacho-ruiz.com.mx')).toEqual([
        'pagos@',
        'despacho-ruiz.',
        'com.',
        'mx',
      ])
      expect(emailBreaks('pagos@despacho-ruiz.com.mx').join('')).toBe(
        'pagos@despacho-ruiz.com.mx',
      )
      expect(emailBreaks('')).toEqual([])
    })
  })

  describe('the contacts store', () => {
    it('each change is its contacts_* seam and Boat’s list replaces the shown one', async () => {
      const seam = vi.fn(async (method) =>
        method === 'contacts_get'
          ? answer()
          : answer({ billing: [waiting(CONTADOR)] }),
      )
      const contacts = createContacts({ seam })
      await contacts.load()
      expect(seam).toHaveBeenLastCalledWith('contacts_get', {})
      expect((await contacts.add('billing', ' Contador@Despacho.mx ')).ok).toBe(
        true,
      )
      expect(seam).toHaveBeenLastCalledWith('contacts_add', {
        category: 'billing',
        email: CONTADOR,
      })
      expect(contacts.answer.value.categories[0].contacts).toHaveLength(1)
      await contacts.verify('billing', CONTADOR, '123 456')
      expect(seam).toHaveBeenLastCalledWith('contacts_verify', {
        category: 'billing',
        email: CONTADOR,
        code: '123456',
      })
      await contacts.toggle('technical', false)
      expect(seam).toHaveBeenLastCalledWith('contacts_toggle', {
        category: 'technical',
        enabled: 0,
      })
      await contacts.remove('billing', CONTADOR)
      expect(seam).toHaveBeenLastCalledWith('contacts_remove', {
        category: 'billing',
        email: CONTADOR,
      })
    })

    it('a refusal keeps the list and says Boat’s sentence', async () => {
      const seam = vi.fn(async (method) =>
        method === 'contacts_get'
          ? answer({ billing: [verified(CONTADOR)] })
          : {
              ok: false,
              reason: 'full',
              message: 'Ya hay 3 correos en estos avisos.',
            },
      )
      const contacts = createContacts({ seam })
      await contacts.load()
      const result = await contacts.add('billing', GERENTE)
      expect(result).toMatchObject({
        ok: false,
        text: 'Ya hay 3 correos en estos avisos.',
      })
      expect(contacts.answer.value.categories[0].contacts).toHaveLength(1)
    })

    it('a read that answers after a change is dropped', async () => {
      let release
      const seam = vi.fn((method) =>
        method === 'contacts_get'
          ? new Promise((resolve) => (release = () => resolve(answer())))
          : Promise.resolve(answer({ billing: [waiting(CONTADOR)] })),
      )
      const contacts = createContacts({ seam })
      const reading = contacts.load()
      await contacts.add('billing', CONTADOR)
      release()
      await reading
      expect(contacts.answer.value.categories[0].contacts).toHaveLength(1)
    })
  })

  describe('Mi cuenta › Contactos', () => {
    it('no tab without the capability', async () => {
      await page('/cuenta?tab=contactos', boot(['history']))
      expect(tabs()).toEqual(['Summary', 'Billing', 'Plan', 'History'])
      expect(root.querySelector('[data-testid="cuenta-contactos"]')).toBeNull()
      expect(state4.seam).not.toHaveBeenCalledWith('contacts_get', {})
    })

    it('lists each kind, says the owner receives everything, and pauses a kind', async () => {
      state4.seam.mockImplementation(async (method, payload) => {
        if (method === 'contacts_get')
          return answer({
            billing: [verified(CONTADOR)],
            technical: [waiting(GERENTE)],
          })
        if (method === 'contacts_toggle')
          return answer({
            billing: [verified(CONTADOR)],
            technical: [waiting(GERENTE)],
            off: payload.enabled ? [] : [payload.category],
          })
        return { ok: false, reason: 'disabled' }
      })
      await page('/cuenta?tab=contactos', boot(['contacts', 'history']))
      expect(tabs()).toEqual([
        'Summary',
        'Billing',
        'Plan',
        'Contacts',
        'History',
      ])
      await find('[data-testid="contactos-billing"]')
      expect(
        root
          .querySelector('[data-testid="contactos-dueno"]')
          .textContent.trim(),
      ).toBe(`You receive all of them at ${OWNER}.`)
      expect(rowsOf('billing')).toEqual([CONTADOR])
      expect(rowsOf('technical')).toEqual([GERENTE])
      expect(
        root.querySelector('[data-testid="contactos-account"]').textContent,
      ).toContain('Only you receive these.')
      // Account notices cannot be paused; billing can.
      expect(
        root.querySelector('[data-testid="contactos-switch-account"]'),
      ).toBeNull()
      const sw = root.querySelector('[data-testid="contactos-switch-billing"]')
      expect(sw.getAttribute('aria-checked')).toBe('true')
      // The switch says what it does beside it: the contacts, not the owner.
      expect(
        root.querySelector(`label[for="${sw.id}"]`).textContent.trim(),
      ).toBe('Send to these contacts too')
      expect(sw.getAttribute('aria-label')).toBe(
        'Billing: send to these contacts too',
      )
      sw.click()
      await flush()
      expect(state4.seam).toHaveBeenLastCalledWith('contacts_toggle', {
        category: 'billing',
        enabled: 0,
      })
      expect(
        root
          .querySelector('[data-testid="contactos-switch-billing"]')
          .getAttribute('aria-checked'),
      ).toBe('false')
      expect(
        root.querySelector('[data-testid="contactos-pausa-billing"]'),
      ).not.toBeNull()
      expect(rowsOf('billing')).toEqual([CONTADOR])
    })

    it('adds an accountant: the address, the code Boat mailed, and the row receives', async () => {
      let list = answer()
      state4.seam.mockImplementation(async (method, payload) => {
        if (method === 'contacts_get') return list
        if (method === 'contacts_add') {
          list = answer({ billing: [waiting(payload.email)] })
          return { ...list, sent: true }
        }
        if (method === 'contacts_verify') {
          if (payload.code !== '123456')
            return {
              ok: false,
              reason: 'wrong_code',
              message: 'El código no es correcto. Revísalo e intenta de nuevo.',
              attempts_left: 4,
            }
          list = answer({ billing: [verified(payload.email)] })
          return { ...list, verified: true, changed: true }
        }
        return { ok: false, reason: 'disabled' }
      })
      await page('/cuenta?tab=contactos', boot(['contacts']))
      ;(await find('[data-testid="contactos-agregar-billing"]')).click()
      const dialog = await find('[role="dialog"]')
      expect(dialog.getAttribute('aria-label')).toBe('Add an email to Billing')
      const save = () =>
        root.ownerDocument.querySelector('[data-testid="contacto-guardar"]')
      expect(save().textContent.trim()).toBe('Send code')
      expect(save().disabled).toBe(true)
      type(await find('[data-testid="contacto-correo"]'), OWNER)
      await flush()
      expect(save().disabled).toBe(true)
      expect(dialog.textContent).toContain(
        'That is your email: it already receives everything.',
      )
      type(document.querySelector('[data-testid="contacto-correo"]'), CONTADOR)
      await flush()
      save().click()
      await flush()
      expect(state4.seam).toHaveBeenCalledWith('contacts_add', {
        category: 'billing',
        email: CONTADOR,
      })
      expect(
        document.querySelector('[data-testid="contacto-enviado"]').textContent,
      ).toContain(`We sent a code to ${CONTADOR}. It expires in 15 minutes.`)
      expect(rowsOf('billing')).toEqual([CONTADOR])
      expect(save().textContent.trim()).toBe('Confirm')
      type(document.querySelector('[data-testid="contacto-codigo"]'), '654 321')
      await flush()
      save().click()
      await flush()
      expect(
        document.querySelector('[data-testid="contacto-error"]').textContent,
      ).toContain('El código no es correcto.')
      expect(document.querySelector('#cuenta-contacto-falta')).toBeNull()
      type(document.querySelector('[data-testid="contacto-codigo"]'), '12')
      await flush()
      expect(
        document.querySelector('[data-testid="contacto-error"]'),
      ).toBeNull()
      expect(
        document.querySelector('#cuenta-contacto-falta').textContent.trim(),
      ).toBe('Type the 6-digit code.')
      type(document.querySelector('[data-testid="contacto-codigo"]'), '123456')
      await flush()
      save().click()
      await flush()
      expect(state4.seam).toHaveBeenLastCalledWith('contacts_verify', {
        category: 'billing',
        email: CONTADOR,
        code: '123456',
      })
      expect(state4.toast).toHaveBeenCalledWith(
        `${CONTADOR} now receives these notices`,
      )
      expect(document.querySelector('[role="dialog"]')).toBeNull()
      expect(
        root.querySelector('[data-testid="contactos-filas-billing"]')
          .textContent,
      ).toContain('Receives these notices')
    })

    it('a contact confirmed while its kind is paused is told it receives nothing yet', async () => {
      let list = answer({ billing: [waiting(CONTADOR)], off: ['billing'] })
      state4.seam.mockImplementation(async (method, payload) => {
        if (method === 'contacts_get') return list
        if (method === 'contacts_verify') {
          list = answer({
            billing: [verified(payload.email)],
            off: ['billing'],
          })
          return { ...list, verified: true, changed: true }
        }
        return { ok: false, reason: 'disabled' }
      })
      await page('/cuenta?tab=contactos', boot(['contacts']))
      ;(await find('[data-testid="contacto-codigo-abrir"]')).click()
      expect((await find('[role="dialog"]')).getAttribute('aria-label')).toBe(
        'Confirm an email for Billing',
      )
      type(await find('[data-testid="contacto-codigo"]'), '123456')
      await flush()
      document.querySelector('[data-testid="contacto-guardar"]').click()
      await flush()
      expect(state4.seam).toHaveBeenLastCalledWith('contacts_verify', {
        category: 'billing',
        email: CONTADOR,
        code: '123456',
      })
      expect(state4.toast).toHaveBeenCalledWith(
        `${CONTADOR} is confirmed. These notices are paused: it receives nothing until you turn them back on.`,
      )
      expect(state4.toast).not.toHaveBeenCalledWith(
        `${CONTADOR} now receives these notices`,
      )
      expect(
        root.querySelector('[data-testid="contactos-filas-billing"]')
          .textContent,
      ).toContain('Paused')
    })

    it('a row whose code no longer works asks Boat for a new one as the sheet opens', async () => {
      state4.seam.mockImplementation(async (method, payload) => {
        if (method === 'contacts_get')
          return answer({ technical: [expired(GERENTE)] })
        if (method === 'contacts_add')
          return {
            ...answer({ technical: [waiting(payload.email)] }),
            sent: true,
          }
        return { ok: false, reason: 'disabled' }
      })
      await page('/cuenta?tab=contactos', boot(['contacts']))
      const open = await find('[data-testid="contacto-codigo-abrir"]')
      expect(open.textContent.trim()).toBe('Send a new code')
      open.click()
      await flush()
      expect(state4.seam).toHaveBeenCalledWith('contacts_add', {
        category: 'technical',
        email: GERENTE,
      })
      expect(
        document.querySelector('[data-testid="contacto-codigo"]'),
      ).not.toBe(null)
    })

    it('«Ya enviamos un código» moves to the code instead of an error', async () => {
      state4.seam.mockImplementation(async (method) => {
        if (method === 'contacts_get') return answer()
        if (method === 'contacts_add')
          return {
            ok: false,
            reason: 'wait',
            message: 'Ya enviamos un código a ese correo. Espera un minuto.',
            retry_in: 40,
          }
        return { ok: false, reason: 'disabled' }
      })
      await page('/cuenta?tab=contactos', boot(['contacts']))
      ;(await find('[data-testid="contactos-agregar-account"]')).click()
      type(await find('[data-testid="contacto-correo"]'), GERENTE)
      await flush()
      document.querySelector('[data-testid="contacto-guardar"]').click()
      await flush()
      expect(
        document.querySelector('[data-testid="contacto-enviado"]').textContent,
      ).toContain('Ya enviamos un código a ese correo.')
      expect(
        document.querySelector('[data-testid="contacto-error"]'),
      ).toBeNull()
    })

    it('removes with the bin and «Borrar» in place, and a full kind says why it has no add', async () => {
      let list = answer({
        billing: ['a@despacho.mx', 'b@despacho.mx', CONTADOR].map(verified),
      })
      state4.seam.mockImplementation(async (method, payload) => {
        if (method === 'contacts_get') return list
        if (method === 'contacts_remove') {
          list = answer({
            billing: ['a@despacho.mx', 'b@despacho.mx'].map(verified),
          })
          return { ...list, changed: payload.email === CONTADOR }
        }
        return { ok: false, reason: 'disabled' }
      })
      await page('/cuenta?tab=contactos', boot(['contacts']))
      await find('[data-testid="contactos-filas-billing"]')
      expect(
        root.querySelector('[data-testid="contactos-agregar-billing"]'),
      ).toBeNull()
      expect(
        root.querySelector('[data-testid="contactos-billing"]').textContent,
      ).toContain('Up to 3 emails here. Remove one to add another.')
      const bins = [...root.querySelectorAll('[data-testid="contacto-borrar"]')]
      expect(bins.map((b) => b.getAttribute('aria-label'))).toEqual([
        'Remove a@despacho.mx',
        'Remove b@despacho.mx',
        `Remove ${CONTADOR}`,
      ])
      bins[2].click()
      await flush()
      expect(state4.seam).not.toHaveBeenCalledWith(
        'contacts_remove',
        expect.anything(),
      )
      const confirm = root.querySelector('[data-testid="contacto-borrar-si"]')
      expect(confirm.textContent.trim()).toBe('Delete')
      confirm.click()
      await flush()
      expect(state4.seam).toHaveBeenLastCalledWith('contacts_remove', {
        category: 'billing',
        email: CONTADOR,
      })
      expect(rowsOf('billing')).toEqual(['a@despacho.mx', 'b@despacho.mx'])
      expect(state4.toast).toHaveBeenCalledWith(
        `${CONTADOR} no longer receives these notices`,
      )
      expect(
        root.querySelector('[data-testid="contactos-agregar-billing"]'),
      ).not.toBeNull()
    })

    it('a refused read says Boat’s sentence and offers to try again', async () => {
      state4.seam.mockResolvedValue({
        ok: false,
        reason: 'disabled',
        message: 'Los contactos para tus avisos todavía no están disponibles.',
      })
      await page('/cuenta?tab=contactos', boot(['contacts']))
      const alert = await find(
        '[data-testid="cuenta-contactos"] [role="alert"]',
      )
      expect(alert.textContent).toContain(
        'Los contactos para tus avisos todavía no están disponibles.',
      )
      expect(button('Try again', alert)).toBeTruthy()
    })
  })
})

// Mi cuenta › Resumen's last blocks. «Una copia de tus datos» over doco's
// data_export: «Pedir mis datos», «Preparando…» (asked again every few seconds,
// and at once on doco's realtime event), «Descargar (zip)» with its size and
// until when; the daily limit's sentence beside the button it disables. A Muelle
// outage (capability «incidents», my_incidents through miplan.call): Boat's
// title, since when in the site's clock, «Ya quedó» once fixed, and nothing of
// what Boat may add. «Tus reportes a soporte» opens doco's «Mis reportes» where
// the shell has it.
describe('cuentaExtras', () => {
  beforeAll(() => useStubs('cuentaExtras'))

  const READY = {
    name: 'EXP-0007',
    status: 'Lista',
    running: false,
    ready: true,
    expired: false,
    failed: false,
    size_label: '2.4 MB',
    expires_label: '18 de noviembre de 2026, 14:30',
  }

  const RUNNING = {
    name: 'EXP-0008',
    status: 'En proceso',
    running: true,
    ready: false,
  }

  const LIMIT =
    'Puedes pedir 3 exportaciones al día. La siguiente puede empezar el 12 de noviembre de 2026, 09:10.'

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  function fakeTimers() {
    const pending = new Map()
    let next = 1
    return {
      pending,
      set: (fn, ms) => {
        pending.set(next, { fn, ms })
        return next++
      },
      clear: (id) => pending.delete(id),
      async fire() {
        const [[id, { fn }]] = [...pending]
        pending.delete(id)
        fn()
        await flush()
      },
    }
  }

  beforeEach(() => {
    state5.seam.mockReset()
    state5.exportStatus.mockReset()
    state5.requestExport.mockReset()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  describe('exportView', () => {
    it('reads each state in the owner’s words, with the download only when ready', () => {
      expect(exportView({ export: null, can_request: true })).toMatchObject({
        state: 'none',
        canAsk: true,
        askLabel: 'Ask for my data',
        download: '',
      })
      const ready = exportView({ export: READY, can_request: true })
      expect(ready.state).toBe('ready')
      expect(ready.line).toBe(
        'Ready: 2.4 MB. You can download it until 18 de noviembre de 2026, 14:30.',
      )
      expect(ready.download).toBe(
        '/api/method/doco.docoutils.data_export.download?export=EXP-0007',
      )
      expect(ready.askLabel).toBe('Ask for a new copy')
      const running = exportView({ export: RUNNING, can_request: false })
      expect(running).toMatchObject({ state: 'running', canAsk: false })
      expect(running.refusal).toBe('')
      expect(
        exportView({
          export: { failed: true, error: 'La preparación se detuvo.' },
          can_request: true,
        }).line,
      ).toBe('La preparación se detuvo.')
      expect(
        exportView({ export: { expired: true }, can_request: true }).state,
      ).toBe('expired')
    })

    it('the daily limit closes «Pedir mis datos» and says when the next one can start', () => {
      const view = exportView({
        export: READY,
        can_request: false,
        refusal: LIMIT,
      })
      expect(view.canAsk).toBe(false)
      expect(view.refusal).toBe(LIMIT)
      // A ready copy still downloads.
      expect(view.download).toContain('EXP-0007')
    })
  })

  describe('createExport', () => {
    it('asks every few seconds while it runs, less after two minutes, and stops once ready', async () => {
      const timers = fakeTimers()
      let clock = 0
      state5.exportStatus.mockResolvedValue({ export: RUNNING })
      const exp = createExport({ timers, now: () => clock })
      await exp.load()
      expect(exp.view.value.state).toBe('running')
      expect([...timers.pending.values()][0].ms).toBe(POLL_MS)
      clock = FAST_POLL_FOR_MS + 1
      await timers.fire()
      expect(state5.exportStatus).toHaveBeenCalledTimes(2)
      expect([...timers.pending.values()][0].ms).toBe(SLOW_POLL_MS)
      state5.exportStatus.mockResolvedValue({
        export: READY,
        can_request: true,
      })
      await timers.fire()
      expect(exp.view.value.state).toBe('ready')
      expect(timers.pending.size).toBe(0)
      exp.dispose()
    })

    it('doco’s realtime event reads the status at once; dispose unbinds it', async () => {
      const handlers = {}
      const unbind = vi.fn()
      state5.exportStatus.mockResolvedValue({ export: RUNNING })
      const exp = createExport({
        timers: fakeTimers(),
        listen: (event, fn) => {
          handlers[event] = fn
          return unbind
        },
      })
      await exp.load()
      state5.exportStatus.mockResolvedValue({
        export: READY,
        can_request: true,
      })
      handlers[REALTIME_EVENT]({ status: 'Lista' })
      await flush()
      expect(exp.view.value.state).toBe('ready')
      exp.dispose()
      expect(unbind).toHaveBeenCalledTimes(1)
    })

    it('a refused request keeps the server’s sentence; a read in flight never undoes a request', async () => {
      const timers = fakeTimers()
      state5.exportStatus.mockResolvedValue({ export: null, can_request: true })
      const exp = createExport({ timers })
      await exp.load()
      state5.requestExport.mockRejectedValue(
        Object.assign(new Error('doco.docoutils.data_export.request_export'), {
          exc_type: 'RateLimitExceededError',
          messages: [LIMIT],
        }),
      )
      state5.exportStatus.mockResolvedValue({
        export: null,
        can_request: false,
        refusal: LIMIT,
      })
      await exp.ask()
      expect(exp.askError.value).toBe(LIMIT)
      expect(exp.view.value.canAsk).toBe(false)

      // A slow read started before the request answered lands after it: dropped.
      let slow
      state5.exportStatus.mockImplementationOnce(
        () => new Promise((resolve) => (slow = resolve)),
      )
      const stale = exp.load()
      state5.requestExport.mockResolvedValue({ export: RUNNING })
      state5.exportStatus.mockResolvedValue({ export: RUNNING })
      await exp.ask()
      slow({ export: null, can_request: true })
      await stale
      expect(exp.view.value.state).toBe('running')
      exp.dispose()
    })

    it('start() shows a copy being prepared or ready, and asks only when none is', async () => {
      state5.exportStatus.mockResolvedValue({
        export: READY,
        can_request: true,
      })
      const ready = createExport({ timers: fakeTimers() })
      await ready.start()
      expect(state5.requestExport).not.toHaveBeenCalled()
      const save = vi.fn()
      const download = createExport({ timers: fakeTimers(), save })
      await download.load()
      download.download()
      expect(save).toHaveBeenCalledWith(
        '/api/method/doco.docoutils.data_export.download?export=EXP-0007',
      )

      state5.exportStatus.mockResolvedValue({ export: null, can_request: true })
      state5.requestExport.mockResolvedValue({ export: RUNNING })
      const none = createExport({ timers: fakeTimers() })
      await none.start()
      expect(state5.requestExport).toHaveBeenCalledTimes(1)

      state5.exportStatus.mockResolvedValue({
        export: null,
        can_request: false,
        refusal: LIMIT,
      })
      const limited = createExport({ timers: fakeTimers() })
      await limited.start()
      expect(state5.requestExport).toHaveBeenCalledTimes(1)
    })
  })

  describe('incident notices', () => {
    const NOW = new Date(Date.UTC(2026, 10, 11, 20, 0))

    it('says since when in the site’s clock, whatever the browser’s zone', () => {
      expect(sinceText('2026-11-11T11:58:00-07:00', NOW)).toBe('Since 11:58')
      expect(sinceText('2026-11-11T01:05:00-07:00', NOW)).toBe('Since 1:05')
      expect(sinceText('2026-11-10T23:50:00-07:00', NOW)).toBe(
        'Since 10 de noviembre at 23:50',
      )
      // Cancún is an hour ahead: 14:00 there is still the 11th.
      expect(sinceText('2026-11-11T09:05:00-05:00', NOW)).toBe('Since 9:05')
      expect(sinceText('', NOW)).toBe('')
    })

    it('says how long a fixed one lasted', () => {
      const start = '2026-11-11T11:58:00-07:00'
      expect(lastedText(start, '2026-11-11T12:13:00-07:00')).toBe(
        'It lasted about 15 minutes.',
      )
      expect(lastedText(start, '2026-11-11T13:58:00-07:00')).toBe(
        'It lasted about 2 hours.',
      )
      expect(lastedText(start, '2026-11-11T12:58:20-07:00')).toBe(
        'It lasted about an hour.',
      )
      expect(lastedText(start, start)).toBe('It lasted less than a minute.')
    })

    it('reads only Boat’s title, detail, state and times; a refusal shows nothing', () => {
      const rows = incidentRows(
        {
          ok: true,
          incidents: [
            {
              id: 'a1b2',
              kind: 'outage',
              title: 'Tu sistema no abre',
              detail: 'Tu sistema no abre o no termina de cargar.',
              status: 'open',
              started_at: '2026-11-11T11:58:00-07:00',
              resolved_at: null,
              host: 'cell-9.internal',
              alertname: 'MuelleCellDown',
            },
            {
              id: 'c3d4',
              kind: 'degraded',
              title: 'Tu sistema está lento',
              detail: 'Tu sistema responde más lento de lo normal.',
              status: 'resolved',
              started_at: '2026-11-11T08:00:00-07:00',
              resolved_at: '2026-11-11T08:40:00-07:00',
            },
          ],
        },
        NOW,
      )
      expect(rows).toEqual([
        {
          id: 'a1b2',
          kind: 'outage',
          open: true,
          title: 'Tu sistema no abre',
          when: 'Since 11:58',
          detail:
            'Tu sistema no abre o no termina de cargar. You do not need to do anything; we tell you when it is fixed.',
        },
        {
          id: 'c3d4',
          kind: 'degraded',
          open: false,
          title: 'Tu sistema está lento',
          when: 'Fixed: your system works normally again. It lasted about 40 minutes.',
          detail: '',
        },
      ])
      expect(JSON.stringify(rows)).not.toMatch(/cell-9|MuelleCellDown/)
      expect(
        incidentRows({ ok: false, reason: 'disabled', message: 'x' }),
      ).toEqual([])
      expect(incidentRows(null)).toEqual([])
    })
  })

  let app, root

  function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const events = []
    app = createApp({
      render: () =>
        h(component, { ...props, onAct: (key) => events.push(key) }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    return events
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    delete window.docoSupport
  })

  function door(capabilities) {
    const pagos = createPagos({
      read: vi.fn(),
      mutate: vi.fn(),
      navigate: vi.fn(),
      openSupport: () => true,
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: { billing: { is_trial: false, monthly_price_mxn: 499 } },
      invoices: [],
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      ...(capabilities ? { capabilities } : {}),
    }
    pagos.loading.value = false
    pagos.resolvePaymentState(pagos.boot.value.payment_state)
    return pagos
  }

  describe('Resumen’s blocks', () => {
    it('the outage shows only where Boat offers it, under the plan', async () => {
      state5.exportStatus.mockResolvedValue({ export: null, can_request: true })
      state5.seam.mockResolvedValue({
        ok: true,
        incidents: [
          {
            id: 'a1b2',
            kind: 'outage',
            title: 'Tu sistema no abre',
            detail: 'Tu sistema no abre o no termina de cargar.',
            status: 'open',
            started_at: '2026-11-11T11:58:00-07:00',
            cell: 'cell-9',
          },
        ],
      })
      mount(CuentaResumen, { door: door() })
      await flush()
      expect(state5.seam).not.toHaveBeenCalled()
      expect(root.querySelector('[data-testid="cuenta-fallas"]')).toBeNull()
      expect(
        root.querySelector('[data-testid="cuenta-verdict"]').textContent,
      ).toContain('All in order')
      app.unmount()
      root.remove()

      mount(CuentaResumen, { door: door(['incidents']) })
      await flush()
      expect(state5.seam).toHaveBeenCalledWith('my_incidents')
      const block = root.querySelector('[data-testid="cuenta-fallas"]')
      expect(block.textContent).toContain('Tu sistema no abre')
      expect(block.textContent).toContain('Since')
      expect(block.textContent).not.toContain('cell-9')
      // Right after the plan's header, which says no «Todo en orden» over it.
      expect(root.firstElementChild.children[1]).toBe(block)
      expect(root.querySelector('[data-testid="cuenta-verdict"]')).toBeNull()
      app.unmount()
      root.remove()

      // Fixed: «Ya quedó» under a plan that is in order again.
      state5.seam.mockResolvedValue({
        ok: true,
        incidents: [
          {
            id: 'a1b2',
            kind: 'outage',
            title: 'Tu sistema no abre',
            status: 'resolved',
            started_at: '2026-11-11T11:58:00-07:00',
            resolved_at: '2026-11-11T12:13:00-07:00',
          },
        ],
      })
      mount(CuentaResumen, { door: door(['incidents']) })
      await flush()
      expect(
        root.querySelector('[data-testid="cuenta-fallas"]').textContent,
      ).toContain('Fixed')
      expect(
        root.querySelector('[data-testid="cuenta-verdict"]').textContent,
      ).toContain('All in order')
    })

    it('«Tus reportes a soporte» opens doco’s «Mis reportes» where the shell has it', async () => {
      state5.exportStatus.mockResolvedValue({ export: null, can_request: true })
      mount(CuentaResumen, { door: door() })
      await flush()
      expect(root.querySelector('[data-testid="cuenta-reportes"]')).toBeNull()
      app.unmount()
      root.remove()

      const openReports = vi.fn()
      window.docoSupport = { openReports, openHelp: vi.fn() }
      mount(CuentaResumen, { door: door() })
      await flush()
      const row = root.querySelector('[data-testid="cuenta-reportes"]')
      expect(row.textContent).toContain('Your reports to support')
      row.querySelector('button').click()
      expect(openReports).toHaveBeenCalledTimes(1)
    })

    it('«Pedir mis datos» goes to «Preparando…»; the daily limit disables it with its sentence', async () => {
      state5.exportStatus.mockResolvedValue({ export: null, can_request: true })
      state5.requestExport.mockImplementation(async () => {
        state5.exportStatus.mockResolvedValue({
          export: RUNNING,
          can_request: false,
        })
        return { export: RUNNING, already_running: false }
      })
      mount(ExportarDatos)
      await flush()
      const block = root.querySelector('[data-testid="cuenta-datos"]')
      expect(block.dataset.state).toBe('none')
      block.querySelector('[data-testid="cuenta-datos-pedir"]').click()
      await flush()
      expect(state5.requestExport).toHaveBeenCalledTimes(1)
      expect(block.dataset.state).toBe('running')
      expect(block.textContent).toContain('Preparing…')
      // One spinner while it is prepared: the button's.
      expect(
        block.querySelectorAll('[data-spinner], .animate-spin'),
      ).toHaveLength(1)
      app.unmount()
      root.remove()

      state5.exportStatus.mockResolvedValue({
        export: {
          name: 'EXP-0006',
          failed: true,
          error: 'Se detuvo a la mitad.',
        },
        can_request: false,
        refusal: LIMIT,
      })
      mount(ExportarDatos)
      await flush()
      const limited = root.querySelector('[data-testid="cuenta-datos"]')
      expect(limited.dataset.state).toBe('failed')
      expect(limited.textContent).toContain('Se detuvo a la mitad.')
      const ask = limited.querySelector('[data-testid="cuenta-datos-pedir"]')
      expect(ask.disabled).toBe(true)
      expect(
        limited.querySelector('[data-testid="cuenta-datos-limite"]')
          .textContent,
      ).toContain(LIMIT)
      app.unmount()
      root.remove()

      // A ready copy at the limit: its download, no second ask, no limit line.
      state5.exportStatus.mockResolvedValue({
        export: READY,
        can_request: false,
        refusal: LIMIT,
      })
      mount(ExportarDatos)
      await flush()
      const ready = root.querySelector('[data-testid="cuenta-datos"]')
      expect(ready.dataset.state).toBe('ready')
      expect(ready.textContent).toContain('Download (zip)')
      expect(ready.textContent).toContain('2.4 MB')
      expect(
        ready.querySelector('[data-testid="cuenta-datos-otra"]'),
      ).toBeNull()
      expect(
        ready.querySelector('[data-testid="cuenta-datos-limite"]'),
      ).toBeNull()
    })
  })
})
