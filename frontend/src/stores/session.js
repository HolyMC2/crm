import { defineStore } from 'pinia'
import { createResource } from 'frappe-ui'
import { appRouter } from '@/utils/appRouter'
import { ref, computed } from 'vue'
import { safeIntendedRoute } from '@/utils/shellRoutes'
import { clearRecordCache } from '@/utils/recordCache'

export const sessionStore = defineStore('crm-session', () => {
  function sessionUser() {
    let cookies = new URLSearchParams(document.cookie.split('; ').join('&'))
    let _sessionUser = cookies.get('user_id')
    if (_sessionUser === 'Guest') {
      _sessionUser = null
    }
    return _sessionUser
  }

  let user = ref(sessionUser())
  const isLoggedIn = computed(() => !!user.value)

  const login = createResource({
    url: 'login',
    onError() {
      throw new Error(__('Invalid Email or Password'))
    },
    onSuccess() {
      user.value = sessionUser()
      login.reset()
      appRouter().replace({ path: '/' })
    },
  })

  const logout = createResource({
    url: 'logout',
    async onSuccess() {
      // purge the inbox cold-start cache (customer names/phones/last messages) —
      // must not survive logout on a shared device. Keys are per-user namespaced
      // (doco-inbox-queue-*, see composables/inbox.js) — sweep them all.
      try {
        for (const k of Object.keys(localStorage)) {
          if (
            k.startsWith('doco-inbox-queue-') ||
            // composer field memory: recipients / subjects / captions typed before
            k.startsWith('doco-composer-memory:') ||
            // saved views / column layouts — their search terms can hold customer
            // names/phones, same shared-terminal class
            k.startsWith('doco_leads_') ||
            k.startsWith('doco_deals_') ||
            // command-palette recents (record titles) — shell, per user
            k.startsWith('muelle:palette-recent:') ||
            // the last shell boot (name, puesto, modules) — shell, per user
            k.startsWith('muelle:boot:') ||
            // the last Hoy answer (today's tasks and avisos) — shell, per user
            k.startsWith('muelle:hoy:') ||
            // the last answer of each shell list (rows, counts) — per user
            k.startsWith('muelle:list:')
          )
            localStorage.removeItem(k)
        }
      } catch (e) {
        /* storage unavailable — nothing to purge */
      }
      // list back-navigation state (utils/listViewState) holds the search box
      try {
        for (const k of Object.keys(sessionStorage)) {
          if (
            k.startsWith('crm_list_state:') ||
            k.startsWith('muelle:') ||
            k.startsWith('contactos:') ||
            k.startsWith('muelle_contactos')
          )
            sessionStorage.removeItem(k)
        }
      } catch {
        /* storage unavailable — nothing to purge */
      }
      // This person's replies that never left; whoever else used this device keeps theirs.
      await import('@/composables/outbox')
        .then((m) => m.forgetOutbox())
        .catch(() => 0)
      // On demand: utils/contactos is ~4 KB gzip the entry chunk never needs.
      await import('@/utils/contactos')
        .then((m) => m.purgeContact360Cache())
        .catch(() => 0)
      // The product list Ctrl+K ranks on this device (names, groups, barcodes).
      await import('@/utils/productIndex')
        .then((m) => m.forgetProductIndex())
        .catch(() => 0)
      // The record pages' last copies (deals, contacts, documents, products).
      await clearRecordCache()
      user.value = null
      const intended = safeIntendedRoute(
        window.location.pathname + window.location.search,
      )
      window.location.href =
        '/login?redirect-to=' + encodeURIComponent(intended)
    },
  })

  return {
    user,
    isLoggedIn,
    login,
    logout,
  }
})
