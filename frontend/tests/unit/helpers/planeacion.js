// Mounts a page with the real kit and a real router; only
// the server's answers are made up (`answers`: endpoint suffix → value or fn).
import { createApp, h, nextTick } from 'vue'
import { RouterView, createMemoryHistory, createRouter } from 'vue-router'
import { vi } from 'vitest'

const blank = { render: () => h('div') }

export function refusal(message, { status = 403, type } = {}) {
  return Object.assign(new Error('request failed'), {
    status,
    exc_type: type || (status === 403 ? 'PermissionError' : 'ValidationError'),
    messages: [message],
  })
}

/** `call` answers from a table; an Error is thrown, a function gets the arguments. */
export function serve(call, answers) {
  call.mockImplementation(async (method, args) => {
    const key = Object.keys(answers).find((name) => method.endsWith(name))
    if (!key) throw new Error(`no answer for ${method}`)
    const answer =
      typeof answers[key] === 'function'
        ? await answers[key](args)
        : answers[key]
    if (answer instanceof Error) throw answer
    return structuredClone(answer)
  })
}

export async function settle(turns = 6) {
  for (let i = 0; i < turns; i += 1) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

export async function mountPage(page, { name, path, query = {} }) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path, name, component: page },
      ...['Bancos', 'BancosMonedas', 'AjustesNegocio', 'Cuenta']
        .filter((other) => other !== name)
        .map((other) => ({ path: `/${other}`, name: other, component: blank })),
      { path: '/catalogo/:cuenta', name: 'CatalogoCuenta', component: blank },
      { path: '/:rest(.*)*', name: 'Other', component: blank },
    ],
  })
  router.push({ path, query })
  await router.isReady()
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(RouterView) })
  app.config.globalProperties.__ = globalThis.__
  app.use(router)
  app.mount(host)
  await settle()
  return {
    router,
    unmount() {
      app.unmount()
      host.remove()
      document.body.innerHTML = ''
    },
  }
}

/** By test id anywhere on the page: a sheet is teleported to the body. */
export const at = (id) => document.querySelector(`[data-testid="${id}"]`)
export const all = (id) => [
  ...document.querySelectorAll(`[data-testid="${id}"]`),
]
export const text = (node) =>
  (node?.textContent || '').replace(/\s+/g, ' ').trim()

export async function click(target) {
  const node = typeof target === 'string' ? at(target) : target
  if (!node) throw new Error(`nothing to click: ${target}`)
  node.click()
  await settle()
}
/** A button, a chip or a segment by its words. */
export function button(words, root = document) {
  const found = [...root.querySelectorAll('button, a')].find((node) =>
    text(node).includes(words),
  )
  if (!found) throw new Error(`no button «${words}»`)
  return found
}
export async function write(target, value) {
  const node = typeof target === 'string' ? at(target) : target
  node.value = value
  node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input'))
  await settle(2)
}
/** Waits for a sheet that loads on demand. */
export const appears = (id) =>
  vi.waitFor(() => {
    const node = at(id)
    if (!node) throw new Error(`${id} is not on screen`)
    return node
  })
/** The arguments of every call to an endpoint. */
export const sent = (call, name) =>
  call.mock.calls.filter(([method]) => method.endsWith(name)).map(([, a]) => a)
