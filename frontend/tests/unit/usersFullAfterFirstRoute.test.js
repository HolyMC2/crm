// @vitest-environment node
// A System Manager's full user list fetches after the first route has settled,
// not inside the first screen's own read window; other roles never ask for it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reactive } from 'vue'

const api = vi.hoisted(() => ({
  resources: [],
  router: { isReady: () => Promise.resolve() },
  afterFirstRoute: vi.fn(),
}))
vi.mock('frappe-ui', () => ({
  createResource: (options) => {
    const resource = reactive({ ...options, data: null, fetch: vi.fn() })
    api.resources.push(resource)
    return resource
  },
}))
vi.mock('vue-router', () => ({ useRouter: () => api.router }))
vi.mock('@/stores/session', () => ({
  sessionStore: () => ({ user: 'ana@example.test' }),
}))
vi.mock('@/utils/prefetch', () => ({
  afterFirstRoute: (...args) => api.afterFirstRoute(...args),
}))

import { usersStore } from '@/stores/users'
import { shellBoot } from '@/composables/muelleShell'

const resource = (match) => api.resources.find(match)

function boot(role) {
  setActivePinia(createPinia())
  const store = usersStore()
  const users = resource(
    (r) => r.url === 'crm.api.session.get_users' && !r.params?.include_all,
  )
  const me = { name: 'ana@example.test', email: 'ana@example.test', role }
  users.data = users.transform([[me], [me]])
  users.onSuccess()
  return {
    store,
    full: resource((r) => r.params?.include_all === 1),
  }
}

beforeEach(() => {
  api.resources.length = 0
  api.afterFirstRoute.mockReset()
})

describe('the full user list', () => {
  it('waits for the first route for a System Manager, then fetches once', () => {
    const { full } = boot('System Manager')
    expect(api.afterFirstRoute).toHaveBeenCalledTimes(1)
    const [router, work] = api.afterFirstRoute.mock.calls[0]
    expect(router).toBe(api.router)
    expect(full.fetch).not.toHaveBeenCalled()
    work()
    expect(full.fetch).toHaveBeenCalledTimes(1)
  })

  // The same CRM users went out twice in every answer.
  it('asks for the CRM users once and reads them as both lists', () => {
    setActivePinia(createPinia())
    const store = usersStore()
    const users = resource(
      (r) => r.url === 'crm.api.session.get_users' && !r.params?.include_all,
    )
    expect(users.params).toEqual({ once: 1 })
    expect(resource((r) => r.params?.include_all === 1).params).toEqual({
      include_all: 1,
      once: 1,
    })
    const me = { name: 'ana@example.test', role: 'Sales User' }
    users.data = users.transform([[me]])
    expect(users.data.crmUsers).toEqual(users.data.allUsers)
    expect(store.isCrmUser('ana@example.test')).toBeTruthy()
    // A copy kept from the older answer (both lists) still reads.
    users.data = users.transform([[me], []])
    expect(users.data.crmUsers).toEqual([])
  })

  it('is never scheduled for a Sales User', () => {
    const { full } = boot('Sales User')
    expect(api.afterFirstRoute).not.toHaveBeenCalled()
    expect(full.fetch).not.toHaveBeenCalled()
  })
})

// The router no longer waits for the list, so a page may draw before it.
describe('before the list arrives', () => {
  const list = () =>
    resource(
      (r) => r.url === 'crm.api.session.get_users' && !r.params?.include_all,
    )
  const asked = () =>
    api.resources.filter((r) => r.url === 'crm.api.session.get_user_info')
  const ana = 'ana@example.test'

  afterEach(() => (shellBoot.value = null))

  it.each([
    [{ is_admin: true, manages_sales: true }, true, true],
    [{ is_admin: false, manages_sales: true }, true, false],
    [{ is_admin: false, manages_sales: false }, false, false],
  ])('I am who the boot says: %o', (user, manager, admin) => {
    setActivePinia(createPinia())
    shellBoot.value = {
      sales_access: true,
      user: { name: ana, full_name: 'Ana Test', ...user },
    }
    const store = usersStore()
    expect(store.getUser().full_name).toBe('Ana Test')
    expect(store.isManager()).toBe(manager)
    expect(store.isAdmin()).toBe(admin)
    // Someone else is nobody yet: a boot speaks for its own person only.
    expect(store.isManager('luis@example.test')).toBe(false)
  })

  it('asks by name only for who the list left out, once it is in', async () => {
    setActivePinia(createPinia())
    const store = usersStore()
    let arrives
    list().promise = new Promise((resolve) => (arrives = resolve))
    const early = store.getUser('luis@example.test')
    store.getUser('extern@example.test')
    await Promise.resolve()
    expect(asked()).toEqual([])
    list().data = list().transform([
      [{ name: 'luis@example.test', full_name: 'Luis Test' }],
    ])
    arrives()
    await vi.waitFor(() => expect(asked()).toHaveLength(1))
    expect(asked()[0].params).toEqual({ users: ['extern@example.test'] })
    // What a page took before the list is the same person after it.
    expect(early.full_name).toBe('Luis Test')
  })
})
