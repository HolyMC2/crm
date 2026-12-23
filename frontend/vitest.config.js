import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import path from 'path'
import { lucideSubset } from './scripts/lucide-subset.mjs'
import { kitControls } from './scripts/kit-controls.mjs'

// `~icons/*` is resolved by unplugin-icons inside the frappe-ui vite plugin,
// which vitest does not load; stub every icon as an empty component so
// modules that import lucide icons (navModel) can be unit-tested.
const stubIcons = {
  name: 'stub-icons',
  enforce: 'pre',
  resolveId: (id) => (id.startsWith('~icons/') ? '\0' + id : null),
  load: (id) =>
    id.startsWith('\0~icons/') ? 'export default { render: () => null }' : null,
}

// The land gate keeps the modules vitest compiles between runs (scripts/ci/local.sh sets the
// folder). vitest keys each on its path, its source and this config, so what also depends on
// another file is compiled every time: a component whose props or emits are an imported type.
const keptModules = process.env.CRM_VITEST_CACHE
const TYPED_BY_NAME = /define(?:Props|Emits|Model|Slots)<\s*[A-Z]/
const keepModules = {
  name: 'keep-modules',
  configureVitest: ({ experimental_defineCacheKeyGenerator: key }) =>
    key(({ id, sourceCode }) =>
      !id.includes('/node_modules/') && TYPED_BY_NAME.test(sourceCode)
        ? false
        : undefined,
    ),
}

export default defineConfig({
  // SFC and JSX transforms for component tests, as the build compiles them
  // (src/utils/dialogs.jsx); pure-JS unit tests are unaffected.
  plugins: [
    kitControls(__dirname),
    vue(),
    vueJsx(),
    stubIcons,
    lucideSubset(),
    ...(keptModules ? [keepModules] : []),
  ],
  test: {
    globals: true,
    pool: 'threads',
    environment: 'happy-dom',
    // Frames (the shell's app strip) stay blank instead of fetching their page.
    environmentOptions: {
      happyDOM: { settings: { disableIframePageLoading: true } },
    },
    root: __dirname,
    experimental: keptModules
      ? { fsModuleCache: true, fsModuleCachePath: keptModules }
      : {},
    // A file's first test (or its beforeEach) pays the cold import of the page it
    // mounts; on a loaded workstation that alone passed vitest's 5 s default.
    testTimeout: 20000,
    hookTimeout: 20000,
    setupFiles: ['./tests/setup.js'],
    // Console lines go straight out: sent through the worker's channel, one still
    // on its way when the worker closes reds a run where every test passed.
    disableConsoleIntercept: true,
    // Exercise the pinned resource client through Vite's resolution, as the
    // browser build does; its source imports use extensionless TS/JS paths.
    server: { deps: { inline: [/frappe-ui/] } },
    include: ['tests/**/*.test.js', 'src/**/*.test.js'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      reportsDirectory: './coverage',
      include: [
        'src/utils/fieldTransforms.js',
        'src/utils/scriptHelpers.js',
        'src/utils/expressions.js',
        'src/utils/renderFieldLayoutDialog.js',
        'src/composables/inbox.js',
        'src/composables/swipeBack.js',
        'src/composables/push.js',
      ],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      // frappe's `ui/` package, vendored (src/framework-ui/SOURCE.json).
      '@framework/ui': path.resolve(__dirname, 'src/framework-ui'),
      'frappe-ui-components': path.resolve(
        __dirname,
        'node_modules/frappe-ui/src/components',
      ),
    },
  },
})
