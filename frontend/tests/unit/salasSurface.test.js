// Salas in the SPA: a record's island opens (or starts) its room and comes
// back to the record; the composer sends text, «@» mentions and nothing else.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'

vi.mock('frappe-ui', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
  call: vi.fn(),
}))
vi.mock('@/composables/muelleShell', async () => {
  const { ref } = await import('vue')
  return {
    shellBoot: ref({
      salas: { enabled: true, doctypes: ['Repair Order'] },
      time_zone: 'America/Mazatlan',
      locale: 'es-MX',
    }),
  }
})
const calls = []
let answers = {}
vi.mock('@/salas/api', () => ({
  salasApi: vi.fn(async (method, args) => {
    calls.push([method, args])
    const answer = answers[method]
    if (answer instanceof Error) throw answer
    return typeof answer === 'function' ? answer(args) : answer
  }),
  uploadToRoom: vi.fn(),
  failedWith: (error, kind) =>
    new RegExp(kind).test(String(error?.exc_type || '')),
}))
vi.mock('@/components/assistant/AssistantMic.vue', () => ({
  default: { render: () => null },
}))

import SalaDoor from '@/components/salas/SalaDoor.vue'
import SalaComposer from '@/components/salas/SalaComposer.vue'
import { provideSalaRecord } from '@/salas/record'

const wait = async (ms = 20) => {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, ms))
  await nextTick()
}

let app, root, router

async function mount(component, props = {}, record = null) {
  router = createRouter({
    history: createWebHistory('/crm'),
    routes: [
      {
        path: '/documentos/tipo/:doctype/:name',
        component: { render: () => null },
      },
      { path: '/salas/:name', component: { render: () => null } },
    ],
  })
  router.push('/documentos/tipo/Repair%20Order/RO-1')
  await router.isReady()
  const Host = defineComponent({
    setup() {
      if (record) provideSalaRecord(record.doctype, record.name)
      return () => h(component, props)
    },
  })
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp(Host)
  app.use(router)
  app.mount(root)
  await wait()
}

beforeEach(() => {
  window.__ = (text) => text
  calls.length = 0
  answers = {}
})

afterEach(() => {
  app?.unmount()
  root?.remove()
})

describe('the record island’s room door', () => {
  it('shows only where rooms are on for that kind of record', async () => {
    await mount(SalaDoor, {}, { doctype: 'Purchase Order', name: 'PO-1' })
    expect(root.querySelector('[data-testid="sala-door"]')).toBeNull()
    expect(calls).toEqual([])
  })

  it('starts the room on the first tap and comes back to the record', async () => {
    answers.for_record = { enabled: true, rooms: [], can_open: true }
    answers.open_for_record = { room: 'SALA-00001' }
    await mount(SalaDoor, {}, { doctype: 'Repair Order', name: 'RO-1' })
    expect(calls[0]).toEqual([
      'for_record',
      { doctype: 'Repair Order', name: 'RO-1' },
    ])
    root.querySelector('[data-testid="sala-door"]').click()
    await wait()
    expect(calls.map((c) => c[0])).toContain('open_for_record')
    expect(router.currentRoute.value.path).toBe('/salas/SALA-00001')
    expect(router.currentRoute.value.query.de).toBe(
      '/documentos/tipo/Repair%20Order/RO-1',
    )
  })

  it('opens the person’s room straight away and shows what is new in it', async () => {
    answers.for_record = {
      enabled: true,
      rooms: [{ name: 'SALA-00002', member: true, unread: 3, status: 'Open' }],
      can_open: true,
    }
    await mount(SalaDoor, {}, { doctype: 'Repair Order', name: 'RO-1' })
    const door = root.querySelector('[data-testid="sala-door"]')
    expect(door.getAttribute('aria-label')).toBe('Sala, 3 mensajes nuevos')
    expect(
      root.querySelector('[data-testid="sala-door-count"]').textContent,
    ).toBe('3')
    door.click()
    await wait()
    expect(calls.map((c) => c[0])).not.toContain('open_for_record')
    expect(router.currentRoute.value.path).toBe('/salas/SALA-00002')
  })

  it('does not start a second room for someone who may not join', async () => {
    answers.for_record = {
      enabled: true,
      rooms: [{ name: 'SALA-00003', member: false, unread: 0 }],
      can_open: false,
    }
    await mount(SalaDoor, {}, { doctype: 'Repair Order', name: 'RO-1' })
    root.querySelector('[data-testid="sala-door"]').click()
    await wait()
    expect(calls.map((c) => c[0])).not.toContain('open_for_record')
    expect(router.currentRoute.value.path).toBe(
      '/documentos/tipo/Repair%20Order/RO-1',
    )
  })
})

describe('the room’s composer', () => {
  const members = [
    { user: 'ana@x', name: 'Ana López', me: true },
    { user: 'luis@x', name: 'Luis Pérez' },
  ]

  function type(text) {
    const input = root.querySelector('[data-testid="sala-input"]')
    input.value = text
    input.setSelectionRange(text.length, text.length)
    input.dispatchEvent(new Event('input'))
    return input
  }

  it('sends nothing while empty', async () => {
    await mount(SalaComposer, { room: 'SALA-1', members })
    expect(root.querySelector('[data-testid="sala-send"]').disabled).toBe(true)
  })

  it('mentions a coworker picked with «@» and sends text, mentions and an id', async () => {
    answers.post = (args) => ({ name: 'M1', body: args.body })
    await mount(SalaComposer, { room: 'SALA-1', members })
    type('@lu')
    await wait()
    const options = root.querySelectorAll(
      '[data-testid="sala-mentions"] [role="option"]',
    )
    expect([...options].map((o) => o.textContent.trim())).toEqual([
      'Luis Pérez',
    ])
    options[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await wait()
    const input = root.querySelector('[data-testid="sala-input"]')
    expect(input.value).toBe('@Luis Pérez ')
    type('@Luis Pérez ¿ya llegó la pantalla?')
    await wait()
    root
      .querySelector('[data-testid="sala-composer"]')
      .dispatchEvent(new Event('submit', { cancelable: true }))
    await wait()
    const post = calls.find((c) => c[0] === 'post')
    expect(post[1].room).toBe('SALA-1')
    expect(post[1].body).toBe('@Luis Pérez ¿ya llegó la pantalla?')
    expect(JSON.parse(post[1].mentions)).toEqual(['luis@x'])
    expect(JSON.parse(post[1].files)).toEqual([])
    expect(post[1].client_id).toBeTruthy()
    expect(input.value).toBe('')
  })

  it('drops a mention whose name was deleted from the text', async () => {
    answers.post = { name: 'M2' }
    await mount(SalaComposer, { room: 'SALA-1', members })
    type('@lu')
    await wait()
    root
      .querySelector('[data-testid="sala-mentions"] [role="option"]')
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await wait()
    type('ya no lo menciono')
    await wait()
    root
      .querySelector('[data-testid="sala-composer"]')
      .dispatchEvent(new Event('submit', { cancelable: true }))
    await wait()
    const post = calls.find((c) => c[0] === 'post')
    expect(JSON.parse(post[1].mentions)).toEqual([])
  })
})
