// The results board of Redes: its period, its words, and that a screen whose
// server sent no money has no word about money.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h as render, nextTick, reactive } from 'vue'

const h = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('../helpers/frappeUi.js')
  ).frappeUi(['call', 'createResource', 'toast'])),
  call: h.call,
}))
vi.mock('@/components/doco/social/SocialHeatmap.vue', () => ({
  default: { props: ['shop'], template: '<div data-testid="heatmap" />' },
}))
// It asks its own numbers; linkPage.test.js covers it.
vi.mock('@/components/doco/social/LinkPageResults.vue', () => ({
  default: { props: ['query'], template: '<div />' },
}))
vi.mock('@/composables/useTableWidth', async () => {
  const { ref } = await import('vue')
  return { useTableWidth: () => ref(true) }
})

import FollowersTrend from '@/components/doco/social/FollowersTrend.vue'
import MetricsPanel from '@/components/doco/social/MetricsPanel.vue'
import PostResultSheet from '@/components/doco/social/PostResultSheet.vue'
import ShareResultsSheet from '@/components/doco/social/ShareResultsSheet.vue'
import {
  networkWords,
  orderBy,
  periodRange,
  resultsFile,
  soldText,
} from '@/composables/socialResults'

const numbers = {
  reach: 1540,
  impressions: 2100,
  engagement: 60,
  link_clicks: 9,
}
const sold = (amount) => ({ amounts: [{ currency: 'MXN', amount }], unseen: 0 })
const post = (name, extra = {}) => ({
  name,
  title: `Post ${name}`,
  when: '2026-12-10 18:00:00',
  shop: 'S1',
  shop_name: 'Centro',
  channels: [
    { channel: 'FB Feed', permalink: 'https://facebook.com/1', reach: 1500 },
    { channel: 'IG Story', permalink: null, reach: 40 },
  ],
  ...numbers,
  wrote: 4,
  sales: 2,
  by_deal: 1,
  by_customer: 1,
  ...extra,
})
function board({ money = false, posts, ...extra } = {}) {
  const cash = money ? sold(4500) : {}
  const branch = { ...numbers, wrote: 4, sales: 2, posts: 1, ...cash }
  return {
    period: { from: '2026-11-25', to: '2026-12-24' },
    days: 30,
    windows: [7, 30, 90],
    money,
    total: { posts: 2, ...branch },
    branches: [
      { ...branch, shop: 'S1', shop_name: 'Centro' },
      { ...branch, shop: 'S2', shop_name: 'Norte', reach: 9 },
    ],
    posts: posts || [
      post('A', cash),
      post('B', { reach: null, wrote: null, sales: null }),
      post('C', { ...cash, reach: 9000, sales: 1 }),
    ],
    capped: false,
    followers: [],
    ...extra,
  }
}

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((done) => setTimeout(done))
  await nextTick()
}
const mounted = []
/** The component on the page, its props still changeable. */
function put(component, given = {}) {
  const props = reactive({ ...given })
  const el = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => render(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(el)
  mounted.push(() => (app.unmount(), el.remove()))
  return { el, props }
}
async function show(answer, given = {}) {
  h.call.mockResolvedValue(answer)
  const page = put(MetricsPanel, given)
  await flush()
  return page
}
const tid = ({ el }, id) => el.querySelector(`[data-testid="${id}"]`)
const tap = async (node) => (node.click(), await flush())
const chip = ({ el }, value) => tap(el.querySelector(`[data-chip="${value}"]`))
const asked = () => h.call.mock.calls.at(-1)

beforeEach(() => {
  while (mounted.length) mounted.pop()()
  h.call.mockReset()
  window.sysdefaults = { currency: 'MXN' }
  window.country_code = 'mx'
})

describe('the period and the words', () => {
  const today = new Date(2026, 11, 24)
  it('counts both ends of a period', () => {
    expect(periodRange('7', today)).toEqual({
      start: '2026-12-18',
      end: '2026-12-24',
    })
    expect(periodRange('30', today)).toEqual({
      start: '2026-11-25',
      end: '2026-12-24',
    })
    expect(periodRange('mes', today)).toEqual({
      start: '2026-12-01',
      end: '2026-12-24',
    })
    expect(periodRange('mes_anterior', new Date(2026, 0, 31))).toEqual({
      start: '2025-12-01',
      end: '2025-12-31',
    })
  })

  it('writes the money of each currency, and never a zero it cannot prove', () => {
    expect(soldText({ sales: 1, ...sold(1200) })).toBe('$1,200.00')
    expect(
      soldText({
        sales: 2,
        amounts: [...sold(1200).amounts, { currency: 'USD', amount: 5 }],
      }),
    ).toBe('$1,200.00 + USD 5.00')
    expect(soldText({ sales: 0, amounts: [], unseen: 0 })).toBe('$0.00')
    expect(soldText({ sales: 1, amounts: [], unseen: 1 })).toBe('—')
    expect(soldText({ sales: null })).toBe('—')
  })

  it('orders by a number with the unmeasured last, and names each network once', () => {
    const rows = [
      { n: 1, reach: null },
      { n: 2, reach: 0 },
      { n: 3, reach: 8 },
    ]
    expect(orderBy(rows, 'reach').map((r) => r.n)).toEqual([3, 2, 1])
    expect(orderBy(rows, '')).toEqual(rows)
    expect(
      networkWords([
        { channel: 'FB Feed' },
        { channel: 'FB Reel' },
        { channel: 'IG Story' },
      ]),
    ).toBe('Facebook, Instagram')
  })
})

describe('the board', () => {
  it('asks for the branch, the period and the days, and again when they change', async () => {
    const wrapper = await show(board(), { shop: 'S1' })
    expect(asked()[0]).toBe('doco_marketing.api.social_reports.get_results')
    expect(asked()[1]).toEqual({ shop: 'S1', ...periodRange('30'), days: 30 })
    await chip(wrapper, 'mes')
    expect(asked()[1]).toMatchObject(periodRange('mes'))
    await tap(tid(wrapper, 'results-days-7'))
    expect(asked()[1].days).toBe(7)
    wrapper.props.shop = ''
    await flush()
    expect(asked()[1]).not.toHaveProperty('shop')
  })

  it('own dates start from the period on screen', async () => {
    const wrapper = await show(board())
    const calls = h.call.mock.calls.length
    await chip(wrapper, 'fechas')
    await nextTick()
    expect(tid(wrapper, 'results-start').value).toBe(periodRange('30').start)
    expect(h.call.mock.calls.length - calls).toBeLessThanOrEqual(1)
    const start = tid(wrapper, 'results-start')
    start.value = '2026-12-01'
    start.dispatchEvent(new Event('change'))
    await flush()
    expect(asked()[1].start).toBe('2026-12-01')
  })

  it('without money there is no amount, no column and no word of it', async () => {
    const wrapper = await show(board())
    expect(wrapper.el.textContent).not.toMatch(/Vendido|\$/)
    expect(tid(wrapper, 'results-kpi-sold')).toBeNull()
    expect(tid(wrapper, 'results-kpi-sales').textContent).toContain('2')
  })

  it('with money it shows the tile and the column, and what is missing', async () => {
    const answer = board({ money: true })
    answer.total.unseen = 3
    const wrapper = await show(answer)
    expect(tid(wrapper, 'results-kpi-sold').textContent).toContain('$4,500')
    expect(tid(wrapper, 'results-table').textContent).toContain('$4,500.00')
    expect(tid(wrapper, 'results-rule').textContent).toContain(
      'Faltan los importes de 3 ventas',
    )
  })

  it('says what counts as a sale with the days it used', async () => {
    const wrapper = await show(board({ days: 7 }))
    expect(tid(wrapper, 'results-rule').textContent).toContain(
      'compró en los 7 días siguientes',
    )
  })

  it('a tile orders the posts, and pressed again gives the newest back', async () => {
    const wrapper = await show(board())
    const titles = () =>
      [...wrapper.el.querySelectorAll('tbody tr button')].map((b) =>
        b.textContent.trim(),
      )
    expect(titles()).toEqual(['Post A', 'Post B', 'Post C'])
    await tap(tid(wrapper, 'results-kpi-reach'))
    expect(titles()).toEqual(['Post C', 'Post A', 'Post B'])
    await tap(tid(wrapper, 'results-kpi-reach'))
    expect(titles()).toEqual(['Post A', 'Post B', 'Post C'])
  })

  it('offers the branches only when there are two, and the followers only when counted', async () => {
    let wrapper = await show(board())
    expect(tid(wrapper, 'results-views').textContent).toMatch(/Sucursales/)
    expect(tid(wrapper, 'results-views').textContent).not.toMatch(/Seguidores/)
    const one = board()
    one.branches.pop()
    wrapper = await show(one)
    expect(tid(wrapper, 'results-views').textContent).not.toMatch(/Sucursales/)
  })

  it('a failed read leaves no old numbers and offers to try again', async () => {
    const wrapper = await show(board())
    h.call.mockRejectedValue(
      Object.assign(new Error('x'), {
        messages: ['Elige un periodo de un año o menos.'],
      }),
    )
    await chip(wrapper, '7')
    await flush()
    expect(wrapper.el.textContent).toContain(
      'Elige un periodo de un año o menos.',
    )
    expect(tid(wrapper, 'results-table')).toBeNull()
  })

  it('a slow answer never replaces the one asked after it', async () => {
    const wrapper = await show(board())
    let late
    h.call.mockImplementationOnce(() => new Promise((done) => (late = done)))
    await chip(wrapper, '7')
    h.call.mockResolvedValue(board({ posts: [post('Z')] }))
    await chip(wrapper, 'mes')
    await flush()
    late(board({ posts: [post('OLD')] }))
    await flush()
    expect(wrapper.el.textContent).toContain('Post Z')
    expect(wrapper.el.textContent).not.toContain('Post OLD')
  })
})

const inBody = (id) => document.body.querySelector(`[data-testid="${id}"]`)

describe('one post', () => {
  const open = async (props) => {
    put(PostResultSheet, { open: true, ...props })
    await flush()
  }

  it('tells how its sales were told, and their money only with money', async () => {
    await open({ post: post('A') })
    expect(inBody('post-result-by_deal').textContent).toContain('1')
    expect(inBody('post-result-by_customer')).toBeTruthy()
    expect(inBody('post-result-sold')).toBeNull()
    expect(inBody('post-result').textContent).toContain('Instagram, historia')
    mounted.pop()()
    await open({ post: post('A', sold(80)), money: true })
    expect(inBody('post-result-sold').textContent).toContain('$80.00')
  })

  it('a post without the link says why it cannot tell', async () => {
    await open({ post: post('A', { wrote: null, sales: null }) })
    expect(inBody('post-result-unknown').textContent).toContain(
      'No salió con el enlace de WhatsApp',
    )
    expect(inBody('post-result-sales')).toBeNull()
  })
})

describe('the file', () => {
  const query = { shop: '', start: '2026-12-01', end: '2026-12-24', days: 30 }
  const answer = (over = {}) => ({
    ok: true,
    headers: new Headers({
      'content-type': 'application/pdf',
      'content-disposition': 'filename="Resultados.pdf"',
    }),
    blob: async () => new Blob(['%PDF']),
    ...over,
  })

  it('amounts are out until asked for, and never offered without money', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockResolvedValue(answer())
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const asks = () =>
      new URL(fetched.mock.calls.at(-1)[0], 'https://x').searchParams
    for (const money of [false, true]) {
      put(ShareResultsSheet, { open: true, query, money })
      await flush()
      expect(!!inBody('share-amounts')).toBe(money)
      inBody('share-pdf').click()
      await flush()
      expect(asks().get('amounts')).toBe('0')
      expect(asks().get('kind')).toBe('pdf')
      if (money) {
        inBody('share-amounts').click()
        await nextTick()
        inBody('share-posts').click()
        await flush()
        expect(asks().get('amounts')).toBe('1')
      }
      mounted.pop()()
    }
    fetched.mockRestore()
  })

  it('a refusal reads as the server said it', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      answer({
        ok: false,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          _server_messages: JSON.stringify([
            JSON.stringify({ message: 'No autorizado para esta sucursal.' }),
          ]),
        }),
      }),
    )
    await expect(resultsFile(query, 'pdf')).rejects.toMatchObject({
      messages: ['No autorizado para esta sucursal.'],
    })
    fetched.mockRestore()
  })
})

describe('the followers', () => {
  it('one chart per network, each with its change and its days', async () => {
    const wrapper = put(FollowersTrend, {
      series: [
        {
          network: 'facebook',
          now: 20010,
          change: 10,
          points: [
            { date: '2026-12-01', value: 20000 },
            { date: '2026-12-03', value: 20010 },
          ],
        },
        {
          network: 'instagram',
          now: 300,
          change: null,
          points: [{ date: '2026-12-03', value: 300 }],
        },
      ],
    })
    await flush()
    const fb = tid(wrapper, 'followers-facebook')
    expect(fb.textContent).toContain('+10 en el periodo')
    expect(fb.querySelector('path')).toBeTruthy()
    const left = () =>
      fb
        .querySelector('[role="img"]')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    left()
    left()
    await flush()
    expect(fb.querySelector('p').textContent).toContain('20,000')
    expect(tid(wrapper, 'followers-instagram').querySelector('path')).toBeNull()
  })
})
