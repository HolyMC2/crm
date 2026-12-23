// Shared by the specs of the pages under Ventas › Suscripciones, Ciclo de
// venta, Descuentos and Proyectos › Rentabilidad: mounts one with the real kit
// and answers its calls by method.
import { createApp, h, nextTick } from 'vue'
import { RouterView, createMemoryHistory, createRouter } from 'vue-router'
import { vi } from 'vitest'

export async function flush() {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}

/** Waits for what an async sheet shows on its first open. */
export async function until(check) {
  await vi.waitFor(() => {
    if (!check())
      throw new Error(`${check} never held; on screen: ${text().slice(-240)}`)
  })
  await flush()
}

/** `others`: the named routes the page links to. */
export async function mountPage(page, name, path, others = []) {
  const blank = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      { path, name, component: page },
      { path: '/ventas', name: 'Ventas', component: blank },
      { path: '/proyectos', name: 'Proyectos', component: blank },
      ...others.map((other) => ({
        path: `/${other}/:employee?`,
        name: other,
        component: blank,
      })),
      { path: '/:rest(.*)*', component: blank },
    ],
  })
  router.push(path)
  await router.isReady()
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({ render: () => h(RouterView) })
  app.use(router)
  app.config.globalProperties.__ = window.__
  app.mount(root)
  await flush()
  return {
    router,
    root,
    end() {
      app.unmount()
      document.body.innerHTML = ''
    },
  }
}

export const $ = (selector) => document.body.querySelector(selector)
export const $$ = (selector) => [...document.body.querySelectorAll(selector)]
export const text = (selector = '') =>
  ((selector ? $(selector) : document.body)?.textContent || '')
    .replace(/\s+/g, ' ')
    .trim()
export async function tap(selector) {
  const el = $(selector)
  if (!el) throw new Error(`nothing to tap: ${selector}`)
  el.click()
  await flush()
}
export async function chip(label) {
  const el = $$('button').find((b) => b.textContent.trim().startsWith(label))
  if (!el) throw new Error(`no chip ${label}`)
  el.click()
  await flush()
}
export async function type(selector, value) {
  const el = $(selector)
  const field = el.matches('input,select,textarea')
    ? el
    : el.querySelector('input,select,textarea')
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
}
/** A promise and its two ends, to see what the page shows before the server answers. */
export function pending() {
  let resolve
  let reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
