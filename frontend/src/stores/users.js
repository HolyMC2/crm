import { defineStore } from 'pinia'
import { createResource } from 'frappe-ui'
import { sessionStore } from './session'
import { computed, reactive } from 'vue'
import { useRouter } from 'vue-router'
import { afterFirstRoute } from '@/utils/prefetch'
import { shellBoot } from '@/composables/muelleShell'

export const usersStore = defineStore('crm-users', () => {
  const session = sessionStore()

  let usersByName = reactive({})
  const router = useRouter()

  // Fast initial fetch — returns only the ~few CRM users so the UI is
  // interactive immediately. Non-CRM user profile data is filled in
  // afterwards by the background `usersFull` fetch (and by `get_user_info`
  // for the race window before that lands).
  // `once`: the server sends the CRM users one time instead of the same rows
  // in both positions; a copy kept from an older answer still has both.
  const users = createResource({
    url: 'crm.api.session.get_users',
    params: { once: 1 },
    cache: 'crm-users',
    initialData: [],
    auto: true,
    transform([allUsers, crmUsers]) {
      allUsers = normalizeUsers(allUsers)
      crmUsers = crmUsers ? normalizeUsers(crmUsers) : allUsers
      for (let user of allUsers) {
        // The same object: a page that drew before the list holds it already.
        const known = usersByName[user.name]
        usersByName[user.name] = known ? Object.assign(known, user) : user
        if (user.name === 'Administrator') {
          usersByName[user.email] = usersByName[user.name]
        }
      }
      return { allUsers, crmUsers }
    },
    onError(error) {
      if (error && error.exc_type === 'AuthenticationError') {
        router.push('/login')
      }
    },
    onSuccess() {
      // Only a System Manager gets more than this list (get_users ignores
      // include_all for everyone else); other emails resolve on demand.
      if (isAdmin(session.user)) scheduleBackgroundFetch()
    },
  })

  // Background full-list fetch fired on browser idle. Only System Manager
  // sessions receive a larger payload here; for others the server returns
  // the same crm-users-only list. Populates usersByName so existing
  // getUser(email) call sites keep working for non-CRM emails (comment
  // authors, doc owners, email recipient typeahead, etc.).
  const usersFull = createResource({
    url: 'crm.api.session.get_users',
    params: { include_all: 1, once: 1 },
    cache: 'crm-users-full',
    auto: false,
    transform([allUsers]) {
      allUsers = normalizeUsers(allUsers)
      for (let user of allUsers) {
        // upgrade partial get_user_info so always full record is used
        const existing = usersByName[user.name]
        if (existing) {
          Object.assign(existing, user)
        } else {
          usersByName[user.name] = user
        }
      }
      return { allUsers }
    },
  })

  // The full list serves emails the first screen's own reads do not cover
  // (comment authors, document owners, recipient typeahead): it fetches once
  // the first route has settled and the browser is idle, not inside the
  // page's own read window.
  let backgroundFetchScheduled = false
  function scheduleBackgroundFetch() {
    if (backgroundFetchScheduled) return
    backgroundFetchScheduled = true
    afterFirstRoute(router, () => usersFull.fetch())
  }

  // Coalesced on-demand resolver. Used when getUser(email) is called for
  // an email that the fast fetch did not cover and the background full
  // fetch has not yet landed.
  const pendingResolves = new Set()
  let flushScheduled = false

  function queueResolve(email) {
    pendingResolves.add(email)
    if (flushScheduled) return
    flushScheduled = true
    queueMicrotask(flush)
  }

  async function flush() {
    // The list on its way brings most of them: ask only for who it left out.
    if (!users.fetched) await Promise.resolve(users.promise).catch(() => {})
    flushScheduled = false
    const listed = new Set(users.data?.allUsers?.map((user) => user.name))
    const batch = [...pendingResolves].filter((email) => !listed.has(email))
    pendingResolves.clear()
    if (!batch.length) return
    try {
      const r = createResource({
        url: 'crm.api.session.get_user_info',
        params: { users: batch },
        auto: false,
      })
      const records = await r.fetch()
      for (const u of normalizeUsers(records || [])) {
        usersByName[u.name] = { ...usersByName[u.name], ...u }
      }
    } catch (e) {
      // best-effort — the synthesized stub remains on failure
    }
  }

  // Until the list arrives, the signed-in person is who the shell's boot says:
  // a manager sees a manager's buttons from the first paint.
  function fromBoot(email) {
    const me = shellBoot.value?.user
    if (!me || me.name !== email || typeof me.manages_sales !== 'boolean')
      return null
    return {
      full_name: me.full_name?.trim() || email,
      user_image: me.image || null,
      role: me.is_admin
        ? 'System Manager'
        : me.manages_sales
          ? 'Sales Manager'
          : shellBoot.value.sales_access
            ? 'Sales User'
            : null,
    }
  }

  function getUser(email) {
    if (!email || email === 'sessionUser') {
      email = session.user
    }
    if (!usersByName[email]) {
      usersByName[email] = {
        name: email,
        email: email,
        full_name: email.split('@')[0],
        first_name: email.split('@')[0],
        last_name: '',
        user_image: null,
        role: null,
        ...fromBoot(email),
      }
      // Try to upgrade the stub via a batched fetch unless the full list
      // has already arrived.
      if (!usersFull.data) {
        queueResolve(email)
      }
    }
    return usersByName[email]
  }

  function isAdmin(email) {
    return getUser(email).role === 'System Manager'
  }

  function isManager(email) {
    return getUser(email).role === 'Sales Manager' || isAdmin(email)
  }

  function isWebsiteUser(email) {
    return getUser(email).user_type === 'Website User'
  }

  function isSalesUser(email) {
    return getUser(email).role === 'Sales User'
  }

  function isTelephonyAgent(email) {
    return getUser(email).is_telephony_agent
  }

  function getUserRole(email) {
    const user = getUser(email)
    if (user && user.role) {
      return user.role
    }
    return null
  }

  const isCrmUser = (user) => {
    user = user || session.user
    return users.data.crmUsers?.find((u) => u.name === user)
  }

  return {
    users,
    usersFull,
    allUsers: computed(() => usersFull.data?.allUsers || users.data?.allUsers),
    crmUsers: computed(() => users.data?.crmUsers),
    getUser,
    isAdmin,
    isManager,
    isSalesUser,
    isTelephonyAgent,
    getUserRole,
    isWebsiteUser,
    isCrmUser,
  }
})

function normalizeUsers(users) {
  return (users || []).filter(Boolean).map((user) => normalizeUser(user))
}

function normalizeUser(user) {
  const name = user.name || user.email || ''
  const email = user.email || name
  const fallbackName = name || email

  return {
    ...user,
    name,
    email,
    full_name: user.full_name?.trim() || fallbackName,
  }
}
