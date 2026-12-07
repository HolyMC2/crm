// The app's router, handed over by main.js before the app mounts.
//
// Modules that ship in the shared boot chunk read the router from here and
// never import '@/router'. The route table names the file of every page, so a
// static import would put those names into the boot chunk: one changed page
// would rename the boot chunk, and with it every page chunk that imports it,
// and phones would download the whole app again after each deploy. The table
// stays in the entry chunk, which nothing imports (vite.config.js, codeSplitting).
let current = null

export function setAppRouter(router) {
  current = router
}

export function appRouter() {
  return current
}
