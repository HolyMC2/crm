import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import path from 'path'
import { VitePWA } from 'vite-plugin-pwa'
import { retainPreviousBuilds } from './scripts/retain-builds.mjs'
import { lucideSubset } from './scripts/lucide-subset.mjs'
import { kitControls } from './scripts/kit-controls.mjs'
import { translationKeys } from './scripts/translation-keys.mjs'
import { versionJson } from './scripts/version-json.mjs'

const STYLES = /\.(css|scss|sass|less|styl|stylus|pcss|postcss|sss)(\?|$)/

// The browsers crm has supported since Vite 5 (its 'modules' default). Vite 8
// defaults to Safari 16.4 / Chrome 111: its JS stops lowering syntax older
// Safari lacks, and Lightning CSS minifies `min-width`/`max-width` into range
// syntax (`width>=640px`), which Safari before 16.4 and Chrome before 104
// ignore, so phones on iOS 15 lose every breakpoint.
// scripts/verify-bundle-budget.mjs fails a build that ships range syntax.
const BROWSERS = ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14']
// Modules that stay in the entry chunk (see codeSplitting below).
const ENTRY_ONLY = /[\\/]src[\\/](main|router)\.js$/
// Vite's module for index.html: the entry chunk keeps it, so the page starts main.js
// from there and the boot chunk never names the app chunk.
const HTML_ENTRY = /\.html(?:$|\?)/

// https://vitejs.dev/config/
export default defineConfig(async () => {
  // Deploy-safe chunks: keep the previous builds' assets (scripts/retain-builds.mjs).
  const retain = retainPreviousBuilds()
  // Silent update: version.json names the chunk main.js runs from; open tabs
  // compare it with the one they booted from (@muelle/live-sync bundle
  // watcher in main.js) and move to a new build at a safe moment.
  const config = {
    plugins: [
      // frappe-ui's Button and Switch are the kit's (scripts/kit-controls.mjs)
      kitControls(__dirname),
      vue(),
      vueJsx(),
      retain,
      // translation-keys.json: the strings the server ships translations for.
      translationKeys(),
      // virtual:lucide-subset: the icons the source names, cut from the sprite.
      lucideSubset(),
      versionJson(path.resolve(__dirname, 'src/main.js')),
      VitePWA({
        registerType: 'autoUpdate',
        // The service-worker registration inline in the page, not one more
        // script request on every first load.
        injectRegister: 'inline',
        devOptions: {
          enabled: true,
        },
        // No precache (F22): the worker's scope is /assets/crm/frontend/, so it
        // never controls a /crm page and a precache only downloaded every
        // build (465 files, 3.04 MB gzip) on each first visit and deploy. The
        // HTTP cache serves the hashed assets. The worker carries the push
        // handlers; scripts/verify-pwa-build.mjs keeps the precache to the
        // web manifest the plugin always adds.
        includeManifestIcons: false,
        workbox: {
          // Web Push handlers — public/push-sw.js sits next to the generated
          // sw.js, so a bare relative import resolves in production. And what
          // another app shares with Muelle — public/recibido-sw.js.
          importScripts: ['push-sw.js', 'recibido-sw.js'],
          globPatterns: [],
          navigateFallback: null,
        },
        manifest: {
          display: 'standalone',
          name: 'Muelle',
          short_name: 'Muelle',
          // The app is the whole site: Taller, POS, Escáner, Clínica and the
          // Desk open in the Muelle window, not in a browser tab with an
          // address bar and an X. `id` pins the installed app to its first
          // start_url, so widening the scope never makes it a new app.
          id: '/crm',
          start_url: '/crm',
          scope: '/',
          lang: 'es',
          theme_color: '#0f6b78',
          background_color: '#ffffff',
          description: 'Contactos y trabajo diario en Muelle',
          // «Compartir › Muelle» on Android. The address is inside the
          // worker's scope, not the page's: public/recibido-sw.js answers it
          // and the server never takes this POST. iOS has no share target.
          share_target: {
            action: '/assets/crm/frontend/recibir',
            method: 'POST',
            enctype: 'multipart/form-data',
            params: {
              title: 'title',
              text: 'text',
              url: 'url',
              files: [
                {
                  name: 'files',
                  accept: [
                    'image/*',
                    'video/*',
                    'application/pdf',
                    '.pdf',
                    'text/xml',
                    'application/xml',
                    '.xml',
                  ],
                },
              ],
            },
          },
          shortcuts: [
            {
              name: 'Hoy',
              short_name: 'Hoy',
              url: '/crm/hoy',
              icons: [
                {
                  src: '/assets/crm/manifest/manifest-icon-192.maskable.png?v=crm-1',
                  sizes: '192x192',
                },
              ],
            },
            {
              name: 'Contactos',
              short_name: 'Contactos',
              url: '/crm/contactos',
              icons: [
                {
                  src: '/assets/crm/manifest/manifest-icon-192.maskable.png?v=crm-1',
                  sizes: '192x192',
                },
              ],
            },
            {
              name: 'Inbox',
              url: '/crm/inbox',
              icons: [
                {
                  src: '/assets/crm/manifest/manifest-icon-192.maskable.png?v=crm-1',
                  sizes: '192x192',
                },
              ],
            },
            {
              name: 'Leads',
              url: '/crm/leads',
              icons: [
                {
                  src: '/assets/crm/manifest/manifest-icon-192.maskable.png?v=crm-1',
                  sizes: '192x192',
                },
              ],
            },
          ],
          icons: [
            {
              src: '/assets/crm/manifest/manifest-icon-192.maskable.png?v=crm-1',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/assets/crm/manifest/manifest-icon-192.maskable.png?v=crm-1',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/assets/crm/manifest/manifest-icon-512.maskable.png?v=crm-1',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/assets/crm/manifest/manifest-icon-512.maskable.png?v=crm-1',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
        // frappe's `ui/` package, vendored (src/framework-ui/SOURCE.json).
        '@framework/ui': path.resolve(__dirname, 'src/framework-ui'),
        // Single-component entry points, so form/dialog widgets that the
        // first screen does not need can load lazily (src/utils/lazyGlobals.js).
        'frappe-ui-components': path.resolve(
          __dirname,
          'node_modules/frappe-ui/src/components',
        ),
      },
      // the editor packages must resolve to one copy each: tiptap imports
      // `@tiptap/pm/model` while prosemirror-state/transform/tables import bare
      // `prosemirror-model`, so a nested install of either throws "multiple
      // versions of prosemirror-model were loaded" on mention insert. Unlike
      // optimizeDeps (dev-only) this also applies to the production build.
      dedupe: [
        'vue',
        'vue-router',
        'frappe-ui',
        'dompurify',
        '@tiptap/core',
        '@tiptap/pm',
        '@tiptap/vue-3',
        'prosemirror-model',
        'prosemirror-state',
        'prosemirror-view',
        'prosemirror-transform',
      ],
    },
    build: {
      target: BROWSERS,
      // esbuild minifies CSS as Vite 5 did. Lightning CSS at these targets
      // adds lab() and display-p3 fallbacks under @supports to every oklch
      // colour: the global stylesheet grows from 66 to 94 KB gzip.
      cssMinify: 'esbuild',
      rolldownOptions: {
        output: {
          codeSplitting: {
            // Everything the entry imports statically ships as one chunk.
            // Automatic splitting cuts out each module the entry shares with
            // a lazy page, and the first load pays gzip once per file.
            // main.js and the route table stay in the entry chunk: the table
            // names every page's file, and page chunks import the boot chunk,
            // so a boot chunk holding it would take a new name with any page
            // change and rename every page with it (utils/appRouter.js).
            groups: [
              {
                name: 'app',
                test: ENTRY_ONLY,
                priority: 2,
                includeDependenciesRecursively: false,
              },
              {
                name: 'boot',
                tags: ['$initial'],
                test: (id) => !ENTRY_ONLY.test(id) && !HTML_ENTRY.test(id),
                priority: 1,
              },
            ],
            // Shared chunks under 8 KB of transformed source are copied into
            // the chunks that import them instead of loading as files of
            // their own. Rolldown's runtime keeps one instance of each copied
            // module and turns on strict execution order. Styles stay out so
            // no rule ships twice.
            experimentalInlineCommonChunks: {
              maxSize: 8 * 1024,
              exclude: STYLES,
            },
          },
        },
      },
    },
    optimizeDeps: {
      include: [
        'tailwind.config.js',
        'prosemirror-state',
        'prosemirror-view',
        'lowlight',
        'interactjs',
      ],
    },
    server: {
      fs: {
        // allow the bench `apps/` dir: sibling apps are served from there in dev.
        // frappe-ui itself comes from node_modules (1.0.2, no local link).
        allow: [path.resolve(__dirname, '../..')],
      },
    },
  }

  const frappeui = (await import('frappe-ui/vite')).default
  config.plugins.unshift(
    frappeui({
      frappeProxy: true,
      lucideIcons: true,
      jinjaBootData: true,
      buildConfig: {
        indexHtmlPath: '../crm/www/crm.html',
        // Never empty: tabs opened before this build still load its chunks.
        emptyOutDir: false,
        // Maps are hundreds of MB of extra output and build time. They are
        // opt-in for debugging a build (CRM_SOURCEMAP=1); retainPreviousBuilds
        // prunes the ones an older build left.
        sourcemap: process.env.CRM_SOURCEMAP === '1',
      },
    }),
  )

  return config
})
