// «Mensajes por revisar» and Redes' «Aprobar / Rechazar» at the tap: a decided
// card leaves at once with «Deshacer», the write waits out the undo window, its
// answer carries the counts (or the post), nothing is read again, and a refusal
// brings the card (or the composer) back with the reason. No network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

const api = vi.hoisted(() => ({
  calls: [],
  answer: async () => undefined,
}))
const toasts = vi.hoisted(() => ({ list: [], seq: 0 }))
const panel = vi.hoisted(() => (name) => ({
  default: { name, render: () => null },
}))

vi.mock('frappe-ui', async () => {
  const { h, reactive } = await import('vue')
  const call = (method, args) => {
    api.calls.push([method, args])
    return api.answer(method, args)
  }
  const shown =
    (kind) =>
    (message, opts = {}) => {
      const id = opts.id ?? ++toasts.seq
      toasts.list.push({ kind, message, opts, id })
      return id
    }
  const Shell = {
    props: ['open'],
    setup:
      (props, { slots }) =>
      () =>
        props.open ? h('div', { 'data-shell': '' }, slots.default?.()) : null,
  }
  return {
    Avatar: { props: ['label'], render: () => null },
    BottomSheet: Shell,
    Dialog: Shell,
    FileUploadHandler: class {},
    call,
    createResource(options) {
      const resource = reactive({
        data: null,
        loading: false,
        async reload() {
          resource.loading = true
          resource.error = null
          try {
            const data = await call(options.url, options.makeParams?.() || {})
            resource.data = data
            resource.loading = false
            options.onSuccess?.(data)
            return data
          } catch (err) {
            resource.error = err
            resource.loading = false
            options.onError?.(err)
            return null
          }
        },
        fetch() {
          return resource.reload()
        },
        setData(data) {
          resource.data = data
        },
      })
      if (options.auto) resource.reload()
      return resource
    },
    toast: {
      loading: shown('loading'),
      success: shown('success'),
      info: shown('info'),
      error: shown('error'),
      dismiss: (id) => toasts.list.push({ kind: 'dismiss', id }),
    },
  }
})
vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  return {
    RouterLink: {
      props: ['to'],
      setup:
        (props, { slots, attrs }) =>
        () =>
          h(
            'a',
            { ...attrs, 'data-to': JSON.stringify(props.to) },
            slots.default?.(),
          ),
    },
    useRoute: () => ({ query: {} }),
    useRouter: () => ({ push: vi.fn() }),
  }
})
vi.mock('@/stores/users', () => ({
  usersStore: () => ({ isManager: () => true }),
}))
vi.mock('@/composables/useAprobaciones', () => ({
  completeTo: (to) => to,
  goTo: vi.fn(),
  ownerReturn: () => null,
}))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true) }
})
vi.mock('@/components/ui', async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    Fab: { render: () => null },
  }
})
vi.mock('@/utils/dialogs', () => ({
  inputDialog: (opts) => opts.onConfirm('Otra foto'),
}))
vi.mock('@/components/doco/social/composer/VariantsPanel.vue', () =>
  panel('VariantsPanel'),
)
vi.mock('@/components/doco/social/composer/SuggestTimeButton.vue', () =>
  panel('SuggestTimeButton'),
)
vi.mock('@/components/doco/social/composer/MediaEditor.vue', () =>
  panel('MediaEditor'),
)
vi.mock('@/components/doco/social/composer/ReviewPanel.vue', () =>
  panel('ReviewPanel'),
)
vi.mock('@/components/doco/social/composer/TallerPhotosPanel.vue', () =>
  panel('TallerPhotosPanel'),
)
vi.mock('@/components/doco/social/composer/MusicPanel.vue', () =>
  panel('MusicPanel'),
)
vi.mock('@/components/doco/social/composer/preview/PostPreview.vue', () =>
  panel('PostPreview'),
)
vi.mock('@/components/doco/social/composer/ManualPublishPanel.vue', () =>
  panel('ManualPublishPanel'),
)

import WhatsAppQueue from '@/pages/WhatsAppQueue.vue'
import { isMobile } from '@/composables/breakpoint'
import SocialComposer from '@/components/doco/social/SocialComposer.vue'
import { useSocialCalendar } from '@/composables/socialCalendar'
import { UNDO_MS } from '@/utils/undoWindow'

const mounted = []
function mount(component, props = {}) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(el)
  mounted.push({ app, el })
  return el
}

afterEach(() => {
  mounted.splice(0).forEach(({ app, el }) => {
    app.unmount()
    el.remove()
  })
  vi.useRealTimers()
})

const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
const sent = (method) => api.calls.filter(([m]) => m.endsWith(method))
const lastToast = () => toasts.list.filter((t) => t.kind !== 'dismiss').at(-1)
const undoToast = () =>
  toasts.list.filter((t) => t.opts?.action?.label === 'Undo').at(-1)
const refusal = (message, status = 417) =>
  Object.assign(new Error(message), { messages: [message], status })

describe('Mensajes por revisar', () => {
  let queue
  let countsNow
  const row = (name, extra = {}) => ({
    name,
    status: 'Pendiente',
    to: '5215555550000',
    template: 'equipo_listo-',
    template_label: 'Equipo listo',
    reference_doctype: 'CRM Deal',
    reference_name: `DEAL-${name}`,
    preview: `Mensaje ${name}`,
    body_param: '{"1": "Test"}',
    creation: '2026-12-19 10:00:00',
    context: { customer_name: `Cliente ${name}` },
    variables: [{ index: 1, placeholder: '{{1}}', value: 'Test', field: '' }],
    ...extra,
  })

  beforeEach(() => {
    vi.useFakeTimers()
    api.calls = []
    toasts.list = []
    queue = [row('rev-a'), row('rev-b')]
    countsNow = { pendiente: 2, fallido: 0 }
    api.answer = async (method) => {
      if (method.endsWith('.get_queue')) return queue
      if (method.endsWith('.counts')) return countsNow
      if (method.endsWith('get_template_field_options'))
        return [{ value: 'first_name', label: 'Nombre' }]
      return undefined
    }
  })

  async function open() {
    const el = mount(WhatsAppQueue)
    await settle()
    return el
  }
  const cards = (el) =>
    [...el.querySelectorAll('[data-review-enviar]')].map((b) =>
      b.closest('[data-review-card]').textContent.includes('Mensaje rev-a')
        ? 'rev-a'
        : 'rev-b',
    )
  const chip = (el) =>
    [...el.querySelectorAll('[data-chip="Pendiente"] > span')]
      .map((s) => s.textContent.trim())
      .join(' ')

  it('«Enviar» leaves at the tap with «Enviando…» and «Deshacer», and sends after the window with no list read', async () => {
    const el = await open()
    expect(cards(el)).toEqual(['rev-a', 'rev-b'])
    api.answer = async (method, args) => {
      if (method.endsWith('.approve'))
        return {
          ...row(args.name),
          status: 'Enviado',
          counts: { pendiente: 1, fallido: 0 },
        }
      return undefined
    }
    el.querySelector('[data-review-enviar]').click()
    await nextTick()
    expect(cards(el)).toEqual(['rev-b'])
    expect(chip(el)).toBe('Por enviar 1')
    expect(lastToast()).toMatchObject({ kind: 'loading', message: 'Enviando…' })
    expect(lastToast().opts.action.label).toBe('Undo')
    await vi.advanceTimersByTimeAsync(UNDO_MS - 1)
    expect(sent('.approve')).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(sent('.approve')).toEqual([
      ['doco_marketing.api.review_queue.approve', { name: 'rev-a' }],
    ])
    expect(lastToast()).toMatchObject({
      kind: 'success',
      message: 'Mensaje enviado',
    })
    expect(sent('.get_queue')).toHaveLength(1)
    expect(sent('.counts')).toHaveLength(1)
    expect(cards(el)).toEqual(['rev-b'])
    expect(chip(el)).toBe('Por enviar 1')
  })

  it('«Deshacer» inside the window puts the card back and sends nothing', async () => {
    const el = await open()
    el.querySelector('[data-review-enviar]').click()
    await nextTick()
    undoToast().opts.action.onClick()
    await nextTick()
    expect(cards(el)).toEqual(['rev-a', 'rev-b'])
    expect(chip(el)).toBe('Por enviar 2')
    await vi.advanceTimersByTimeAsync(UNDO_MS * 2)
    expect(sent('.approve')).toEqual([])
  })

  it('«No enviar» takes two taps, then leaves with «Mensaje no enviado · Deshacer» and declines after the window', async () => {
    const el = await open()
    api.answer = async (method, args) =>
      method.endsWith('.reject')
        ? {
            ...row(args.name),
            status: 'Cancelado',
            counts: { pendiente: 1, fallido: 0 },
          }
        : undefined
    const no = () => el.querySelector('[data-review-no-enviar]')
    no().click()
    await nextTick()
    expect(no().textContent.trim()).toBe('Sí, no enviar')
    expect(cards(el)).toEqual(['rev-a', 'rev-b'])
    expect(toasts.list).toEqual([])
    // a double click is not a yes
    no().click()
    await nextTick()
    expect(cards(el)).toEqual(['rev-a', 'rev-b'])
    await vi.advanceTimersByTimeAsync(400)
    no().click()
    await nextTick()
    expect(cards(el)).toEqual(['rev-b'])
    expect(lastToast()).toMatchObject({
      kind: 'success',
      message: 'Mensaje no enviado',
    })
    expect(lastToast().opts.action.label).toBe('Undo')
    expect(sent('.reject')).toEqual([])
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(sent('.reject')).toEqual([
      ['doco_marketing.api.review_queue.reject', { name: 'rev-a' }],
    ])
  })

  it('«Editar variables» opens filled at the tap from the row, with no read', async () => {
    const el = await open()
    const before = api.calls.length
    el.querySelector('[data-review-variables]').click()
    await nextTick()
    expect(el.querySelector('input[type="text"]').value).toBe('Test')
    expect(api.calls.slice(before).map(([m]) => m)).not.toContain(
      'doco_marketing.api.review_queue.get_row_template_vars',
    )
    // the field choices were read once for the visit, behind the list
    expect(
      [...el.querySelectorAll('select option')].map((o) =>
        o.textContent.trim(),
      ),
    ).toContain('Nombre')
  })

  it('the edited values go with the send', async () => {
    const el = await open()
    api.answer = async (method, args) =>
      method.endsWith('.approve')
        ? { ...row(args.name), status: 'Enviado', counts: countsNow }
        : undefined
    el.querySelector('[data-review-variables]').click()
    await nextTick()
    const field = el.querySelector('input[type="text"]')
    field.value = 'Pablo'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    el.querySelector('[data-review-enviar]').click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(sent('.approve')[0][1]).toEqual({
      name: 'rev-a',
      body_param: { 1: 'Pablo' },
    })
  })

  it('a refused send brings the card back in its place with the reason and «Reintentar»', async () => {
    const el = await open()
    api.answer = async (method) => {
      if (method.endsWith('.approve'))
        throw refusal(
          'No se pudo revisar si el cliente acepta mensajes; inténtalo en un momento.',
        )
      return undefined
    }
    el.querySelector('[data-review-enviar]').click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(cards(el)).toEqual(['rev-a', 'rev-b'])
    expect(el.querySelector('[data-review-motivo]').textContent.trim()).toBe(
      'No se pudo revisar si el cliente acepta mensajes; inténtalo en un momento.',
    )
    expect(el.querySelector('[data-review-enviar]').textContent.trim()).toBe(
      'Reintentar',
    )
    expect(chip(el)).toBe('Por enviar 2')
    // the card says it: no toast over the list
    expect(toasts.list.at(-1)).toMatchObject({ kind: 'dismiss' })
  })

  it('a refusal sending again cannot change leaves «No enviar» as the way on', async () => {
    const el = await open()
    api.answer = async (method, args) => {
      if (method.endsWith('.approve'))
        throw Object.assign(
          refusal('El cliente pidió no recibir mensajes por este canal.'),
          { exc_type: 'NotSendable' },
        )
      if (method.endsWith('.reject'))
        return {
          ...row(args.name),
          status: 'Cancelado',
          counts: { pendiente: 1, fallido: 0 },
        }
      return undefined
    }
    const card = () =>
      [...el.querySelectorAll('[data-review-card]')].find((c) =>
        c.textContent.includes('Mensaje rev-a'),
      )
    card().querySelector('[data-review-enviar]').click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(
      card().querySelector('[data-review-motivo]').textContent.trim(),
    ).toBe('El cliente pidió no recibir mensajes por este canal.')
    expect(card().querySelector('[data-review-enviar]')).toBeNull()
    expect(card().querySelector('[data-review-variables]')).toBeNull()
    const no = () => card().querySelector('[data-review-no-enviar]')
    no().click()
    await vi.advanceTimersByTimeAsync(400)
    no().click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(sent('.approve')).toHaveLength(1)
    expect(sent('.reject')).toEqual([
      ['doco_marketing.api.review_queue.reject', { name: 'rev-a' }],
    ])
    expect(card()).toBeUndefined()
  })

  async function editFirst(el, value) {
    el.querySelector('[data-review-variables]').click()
    await nextTick()
    const field = el.querySelector('input[type="text"]')
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }

  it('the edited values come back with the card after «Deshacer» and go with the next «Enviar»', async () => {
    const el = await open()
    api.answer = async (method, args) =>
      method.endsWith('.approve')
        ? { ...row(args.name), status: 'Enviado', counts: countsNow }
        : undefined
    await editFirst(el, 'Pablo')
    el.querySelector('[data-review-enviar]').click()
    await nextTick()
    expect(cards(el)).toEqual(['rev-b'])
    undoToast().opts.action.onClick()
    await nextTick()
    expect(cards(el)).toEqual(['rev-a', 'rev-b'])
    expect(el.querySelector('input[type="text"]').value).toBe('Pablo')
    await vi.advanceTimersByTimeAsync(UNDO_MS * 2)
    expect(sent('.approve')).toEqual([])
    el.querySelector('[data-review-enviar]').click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(sent('.approve')).toEqual([
      [
        'doco_marketing.api.review_queue.approve',
        { name: 'rev-a', body_param: { 1: 'Pablo' } },
      ],
    ])
  })

  it('the edited values come back with a refused card and go with «Reintentar»', async () => {
    const el = await open()
    let tries = 0
    api.answer = async (method, args) => {
      if (!method.endsWith('.approve')) return undefined
      if (++tries === 1) throw refusal('Falta un valor del mensaje.')
      return { ...row(args.name), status: 'Enviado', counts: countsNow }
    }
    await editFirst(el, 'Pablo')
    el.querySelector('[data-review-enviar]').click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(el.querySelector('[data-review-motivo]').textContent.trim()).toBe(
      'Falta un valor del mensaje.',
    )
    expect(el.querySelector('input[type="text"]').value).toBe('Pablo')
    const retry = el.querySelector('[data-review-enviar]')
    expect(retry.textContent.trim()).toBe('Reintentar')
    retry.click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(sent('.approve').map(([, args]) => args)).toEqual([
      { name: 'rev-a', body_param: { 1: 'Pablo' } },
      { name: 'rev-a', body_param: { 1: 'Pablo' } },
    ])
    expect(cards(el)).toEqual(['rev-b'])
  })

  it('a lost answer goes again with the same arguments, and a send found already sent is done', async () => {
    const el = await open()
    let tries = 0
    api.answer = async (method, args) => {
      if (!method.endsWith('.approve')) return undefined
      if (++tries === 1) throw new TypeError('Failed to fetch')
      return {
        ...row(args.name),
        status: 'Enviado',
        counts: { pendiente: 1, fallido: 0 },
      }
    }
    el.querySelector('[data-review-enviar]').click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    await vi.advanceTimersByTimeAsync(1500)
    await settle()
    expect(sent('.approve').map(([, args]) => args)).toEqual([
      { name: 'rev-a' },
      { name: 'rev-a' },
    ])
    expect(cards(el)).toEqual(['rev-b'])
    expect(el.querySelector('[data-review-motivo]')).toBeNull()
    expect(lastToast()).toMatchObject({
      kind: 'success',
      message: 'Mensaje enviado',
    })
  })

  it('a server fault on a send is not sent again: the card comes back and the person decides', async () => {
    const el = await open()
    api.answer = async (method) => {
      if (method.endsWith('.approve'))
        throw Object.assign(new Error('Internal Server Error'), { status: 500 })
      return undefined
    }
    el.querySelector('[data-review-enviar]').click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    await vi.advanceTimersByTimeAsync(1500 + 4000)
    await settle()
    expect(sent('.approve')).toHaveLength(1)
    expect(cards(el)).toEqual(['rev-a', 'rev-b'])
    expect(el.querySelector('[data-review-motivo]').textContent.trim()).toBe(
      'No se pudo enviar',
    )
    expect(el.querySelector('[data-review-enviar]').textContent.trim()).toBe(
      'Reintentar',
    )
  })

  it('a server fault on «No enviar» goes again (a decline sends nothing)', async () => {
    const el = await open()
    let tries = 0
    api.answer = async (method, args) => {
      if (!method.endsWith('.reject')) return undefined
      if (++tries === 1)
        throw Object.assign(new Error('Bad Gateway'), { status: 502 })
      return {
        ...row(args.name),
        status: 'Cancelado',
        counts: { pendiente: 1, fallido: 0 },
      }
    }
    const no = () => el.querySelector('[data-review-no-enviar]')
    no().click()
    await vi.advanceTimersByTimeAsync(400)
    no().click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    await vi.advanceTimersByTimeAsync(1500)
    await settle()
    expect(sent('.reject')).toHaveLength(2)
    expect(cards(el)).toEqual(['rev-b'])
  })

  it('an answer that never comes brings the card back saying so', async () => {
    const el = await open()
    api.answer = async (method) => {
      if (method.endsWith('.approve')) throw new TypeError('Failed to fetch')
      return undefined
    }
    el.querySelector('[data-review-enviar]').click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    await vi.advanceTimersByTimeAsync(1500 + 4000)
    await settle()
    expect(sent('.approve')).toHaveLength(3)
    expect(cards(el)).toEqual(['rev-a', 'rev-b'])
    expect(el.querySelector('[data-review-motivo]').textContent.trim()).toBe(
      'No connection',
    )
  })
  it('shows the error state with Retry when get_queue fails, and recovers on retry', async () => {
    let fail = true
    api.answer = async (method) => {
      if (method.endsWith('.get_queue')) {
        if (fail) throw refusal('La cola no respondió.')
        return queue
      }
      if (method.endsWith('.counts')) return countsNow
      return undefined
    }
    const el = await open()
    const err = el.querySelector('[data-review-error]')
    expect(err).not.toBeNull()
    expect(err.textContent).toContain('La cola no respondió.')
    expect(el.textContent).not.toContain('Nothing to send')
    fail = false
    err.querySelector('button').click()
    await settle()
    expect(el.querySelector('[data-review-error]')).toBeNull()
    expect(cards(el)).toEqual(['rev-a', 'rev-b'])
  })
})

describe('Mensajes por revisar on a computer', () => {
  const row = (name, extra = {}) => ({
    name,
    status: 'Pendiente',
    to: '5215555550000',
    template: 'equipo_listo-',
    template_label: 'Equipo listo',
    preview: `Mensaje ${name}`,
    creation: '2026-12-19 10:00:00',
    context: { customer_name: `Cliente ${name}` },
    ...extra,
  })
  let answer

  beforeEach(() => {
    vi.useFakeTimers()
    isMobile.value = false
    api.calls = []
    toasts.list = []
    answer = null
    api.answer = async (method, args) => {
      if (method.endsWith('.get_queue'))
        return args?.status === 'Fallido'
          ? [row('rev-d', { status: 'Fallido', error: 'x' })]
          : [row('rev-c')]
      if (method.endsWith('.counts')) return { pendiente: 1, fallido: 1 }
      return answer?.(method, args)
    }
  })
  afterEach(() => {
    isMobile.value = true
  })

  async function open(chipValue = null) {
    const el = mount(WhatsAppQueue)
    await settle()
    if (chipValue) {
      el.querySelector(`[data-chip="${chipValue}"]`).click()
      await settle()
    }
    return el
  }
  const card = (el, name) =>
    [...el.querySelectorAll('[data-review-card]')].find((c) =>
      c.textContent.includes(`Mensaje ${name}`),
    )

  it('uses the same three FilterChips, one filled «Decide one by one» pill, and no Actualizar button', async () => {
    const el = await open()
    const chipValues = [...el.querySelectorAll('[data-chip]')].map(
      (c) => c.dataset.chip,
    )
    expect(chipValues).toEqual(['Pendiente', 'Fallido', 'Enviado,Cancelado'])
    expect(el.textContent).not.toContain('Actualizar')
    expect(el.textContent).not.toContain('Todos')
    const mazo = el.querySelector('[data-inbox-mazo]')
    expect(mazo).not.toBeNull()
    expect(mazo.dataset.kitButton).toBe('solid')
    expect(
      card(el, 'rev-c').querySelector('[data-review-enviar]').dataset.kitButton,
    ).toBe('subtle')
  })

  it('a retry answered as it stands does not say «Mensaje enviado»', async () => {
    const el = await open('Fallido')
    answer = async (method, args) =>
      method.endsWith('.retry')
        ? { ...row(args.name), counts: { pendiente: 1, fallido: 0 } }
        : undefined
    card(el, 'rev-d').querySelector('[data-review-reintentar]').click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(sent('.retry')).toHaveLength(1)
    expect(toasts.list.map((t) => t.message)).not.toContain('Mensaje enviado')
    expect(toasts.list.at(-1)).toMatchObject({ kind: 'dismiss' })
  })
})

describe('Redes: Aprobar y Rechazar', () => {
  const POST = {
    name: 'SP-0042',
    title: 'Fundas 2×1',
    shop: 'Centro',
    status: 'Pending Approval',
    scheduled_time: '2027-01-10 10:00:00',
    can_approve: 1,
    channels: [
      { channel: 'FB Feed', caption: 'Fundas 2×1', status: 'Pending' },
    ],
  }
  let painted

  beforeEach(() => {
    vi.useFakeTimers()
    api.calls = []
    toasts.list = []
    painted = []
    api.answer = async (method) =>
      method.endsWith('.get_post') ? { ...POST } : undefined
  })

  async function open() {
    const composer = ref(null)
    const el = mount(
      {
        render: () =>
          h(SocialComposer, {
            ref: composer,
            isManager: true,
            shopOptions: [{ name: 'Centro', shop_name: 'Centro' }],
            channels: ['FB Feed'],
            onDecided: (post) => painted.push({ ...post }),
            onReload: () => painted.push('reload'),
          }),
      },
      {},
    )
    await composer.value.openEdit({ name: POST.name })
    await nextTick()
    return el
  }

  it('«Aprobar» closes at the tap, paints «Programada», and paints the answer after the window with no calendar read', async () => {
    const el = await open()
    api.answer = async (method) =>
      method.endsWith('social.approve')
        ? {
            name: POST.name,
            status: 'Scheduled',
            channels: [{ channel: 'FB Feed', status: 'Scheduled' }],
          }
        : undefined
    el.querySelector('[data-composer-aprobar]').click()
    await nextTick()
    expect(el.querySelector('[data-shell]')).toBeNull()
    expect(painted).toEqual([{ name: POST.name, status: 'Scheduled' }])
    expect(lastToast()).toMatchObject({
      kind: 'loading',
      message: 'Aprobando…',
    })
    expect(sent('social.approve')).toEqual([])
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(sent('social.approve')).toEqual([
      ['doco_marketing.api.social.approve', { name: POST.name }],
    ])
    expect(painted.at(-1)).toMatchObject({
      status: 'Scheduled',
      channels: [{ status: 'Scheduled' }],
    })
    expect(painted).not.toContain('reload')
    expect(lastToast()).toMatchObject({
      kind: 'success',
      message: 'Aprobado y programado',
    })
  })

  it('«Deshacer» paints the post back and approves nothing', async () => {
    const el = await open()
    el.querySelector('[data-composer-aprobar]').click()
    await nextTick()
    undoToast().opts.action.onClick()
    await vi.advanceTimersByTimeAsync(UNDO_MS * 2)
    expect(painted.at(-1)).toEqual({
      name: POST.name,
      status: 'Pending Approval',
    })
    expect(sent('social.approve')).toEqual([])
  })

  it('«Rechazar» with its reason closes at the tap and declines after the window', async () => {
    const el = await open()
    api.answer = async (method) =>
      method.endsWith('social.reject')
        ? { name: POST.name, status: 'Cancelado', channels: [] }
        : undefined
    el.querySelector('[data-composer-rechazar]').click()
    await nextTick()
    expect(el.querySelector('[data-shell]')).toBeNull()
    expect(painted).toEqual([{ name: POST.name, status: 'Cancelado' }])
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(sent('social.reject')).toEqual([
      [
        'doco_marketing.api.social.reject',
        { name: POST.name, reason: 'Otra foto' },
      ],
    ])
  })

  it('a refusal paints the post back and reopens the composer with the reason', async () => {
    const el = await open()
    api.answer = async (method) => {
      if (method.endsWith('social.approve'))
        throw refusal('Solo un gestor puede aprobar.', 403)
      return undefined
    }
    el.querySelector('[data-composer-aprobar]').click()
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(painted.at(-1)).toEqual({
      name: POST.name,
      status: 'Pending Approval',
    })
    expect(el.querySelector('[data-composer-motivo]').textContent.trim()).toBe(
      'Solo un gestor puede aprobar.',
    )
    expect(el.querySelector('[data-composer-aprobar]')).not.toBeNull()
  })

  it('the calendar paints a decided post in place', () => {
    const sc = useSocialCalendar()
    sc.cal.setData({
      scheduled: [{ name: 'SP-0042', status: 'Pending Approval' }],
      drafts: [{ name: 'SP-0043', status: 'Pending Approval' }],
      mine: [],
    })
    expect(sc.pendingPosts.value.map((p) => p.name)).toEqual([
      'SP-0042',
      'SP-0043',
    ])
    sc.paintPost({ name: 'SP-0042', status: 'Scheduled' })
    expect(sc.pendingPosts.value.map((p) => p.name)).toEqual(['SP-0043'])
    expect(sc.cal.data.scheduled[0].status).toBe('Scheduled')
  })
})
