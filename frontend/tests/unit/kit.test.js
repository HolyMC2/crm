import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import Button, { buttonProps } from '@/components/ui/Button.vue'
import KitButton from '@/components/ui/Button.vue'
import Switch from '@/components/ui/Switch.vue'
import KitSwitch from '@/components/ui/Switch.vue'
import Field from '@/components/ui/Field.vue'
import ListGroup from '@/components/ui/ListGroup.vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ui from 'frappe-ui'
import RealButton from 'frappe-ui-components/Button/Button.vue'
import RealSwitch from 'frappe-ui-components/Switch/Switch.vue'

// The kit's Material 3 controls (components/ui: Button, Switch, Field,
// ListGroup), vendored from muelle/workspace/packages/ui@0.3.0.
describe('kitControls', () => {
  let app, host

  function mount(render) {
    host = document.createElement('div')
    document.body.appendChild(host)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:all(.*)', component: { render: () => null } }],
    })
    app = createApp({ render })
    app.use(router)
    app.mount(host)
    return host
  }

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  const tick = async () => {
    await nextTick()
    await nextTick()
  }

  describe('kit Button', () => {
    it('draws each variant as a pill: filled, tonal (the default), outlined, text', () => {
      mount(() => [
        h(Button, { variant: 'solid', label: 'Guardar' }),
        h(Button, { label: 'Ver' }),
        h(Button, { variant: 'outline', label: 'Filtrar' }),
        h(Button, { variant: 'ghost', label: 'Cancelar' }),
        h(Button, { variant: 'solid', theme: 'red', label: 'Borrar' }),
      ])
      const [solid, subtle, outline, ghost, red] =
        host.querySelectorAll('button')
      for (const b of [solid, subtle, outline, ghost])
        expect(b.className).toContain('rounded-full')
      expect(solid.className).toContain('bg-surface-gray-10')
      expect(subtle.className).toContain('--muelle-secondary-container')
      expect(subtle.dataset.kitButton).toBe('subtle')
      expect(outline.className).toContain('border')
      expect(ghost.className).not.toMatch(/\bbg-/)
      expect(red.className).toContain('bg-surface-red-7')
    })

    it('keeps frappe-ui’s heights per size', () => {
      mount(() =>
        ['xs', 'sm', 'md', 'lg'].map((size) =>
          h(Button, { size, label: size }),
        ),
      )
      expect(
        [...host.querySelectorAll('button')].map(
          (b) => b.className.match(/\bh-(\d+)\b/)[1],
        ),
      ).toEqual(['6', '7', '8', '10'])
    })

    it('spins while loading, takes no tap, and says it is busy', async () => {
      let taps = 0
      mount(() =>
        h(Button, { loading: true, label: 'Guardar', onClick: () => taps++ }),
      )
      const b = host.querySelector('button')
      expect(b.disabled).toBe(true)
      expect(b.getAttribute('aria-busy')).toBe('true')
      expect(b.querySelector('.lucide-loader-circle')).not.toBeNull()
      b.click()
      expect(taps).toBe(0)
    })

    it('an icon button keeps its label for screen readers and the tooltip as its title', () => {
      mount(() =>
        h(Button, { icon: 'lucide-trash', label: 'Borrar', tooltip: 'Borrar' }),
      )
      const b = host.querySelector('button')
      expect(b.className).toContain('size-7')
      expect(b.querySelector('.lucide-trash')).not.toBeNull()
      expect(b.querySelector('.sr-only').textContent).toBe('Borrar')
      expect(b.title).toBe('Borrar')
    })

    it('holds the pressed look while its menu is open, and links when given a route', async () => {
      mount(() => [
        h(Button, { label: 'Más', 'data-state': 'open' }),
        h(Button, { label: 'Abrir', route: '/hoy' }),
      ])
      await tick()
      expect(host.querySelector('button').className).toContain('12%')
      expect(host.querySelector('a').getAttribute('href')).toBe('/hoy')
    })
  })

  describe('kit Switch', () => {
    it('turns on a tap, with its label as a row and a check on', async () => {
      const on = ref(false)
      mount(() =>
        h(Switch, {
          modelValue: on.value,
          label: 'Bolsas al cerrar',
          size: 'sm',
          'onUpdate:modelValue': (v) => (on.value = v),
          'data-x': 'uno',
        }),
      )
      const control = host.querySelector('[role="switch"]')
      expect(control.getAttribute('aria-checked')).toBe('false')
      expect(control.dataset.x).toBe('uno')
      // a tap on the label turns it too
      host.querySelector('[data-kit-switch-row] span').click()
      await tick()
      expect(on.value).toBe(true)
      expect(control.getAttribute('aria-checked')).toBe('true')
      expect(control.querySelector('.lucide-check')).not.toBeNull()
      control.click()
      await tick()
      expect(on.value).toBe(false)
    })

    it('does nothing while disabled', async () => {
      const on = ref(false)
      mount(() =>
        h(Switch, {
          modelValue: on.value,
          disabled: true,
          'aria-label': 'Activo',
          'onUpdate:modelValue': (v) => (on.value = v),
        }),
      )
      const control = host.querySelector('[role="switch"]')
      expect(control.getAttribute('aria-label')).toBe('Activo')
      control.click()
      await tick()
      expect(on.value).toBe(false)
    })
  })

  describe('kit Field', () => {
    it('a filled field with its label inside, an error line and no hint', () => {
      mount(() =>
        h(Field, {
          modelValue: '15',
          label: 'Cambio',
          type: 'money',
          currency: 'EUR',
          error: 'Escribe un número',
        }),
      )
      const input = host.querySelector('input')
      expect(input.getAttribute('inputmode')).toBe('decimal')
      expect(input.getAttribute('aria-invalid')).toBe('true')
      expect(host.querySelector('label').textContent).toContain('Cambio')
      expect(host.textContent).toContain('€')
      const error = host.querySelector('[data-kit-field-error]')
      expect(error.getAttribute('role')).toBe('alert')
      expect(input.getAttribute('aria-describedby')).toBe(error.id)
      expect(host.querySelectorAll('p')).toHaveLength(1)
    })

    it('a number field hands back a number; a select its option', async () => {
      const value = ref('')
      const pick = ref('b')
      mount(() => [
        h(Field, {
          modelValue: value.value,
          type: 'number',
          label: 'Piezas',
          'onUpdate:modelValue': (v) => (value.value = v),
        }),
        h(Field, {
          modelValue: pick.value,
          type: 'select',
          label: 'Tienda',
          options: [
            { value: 'a', label: 'Centro' },
            { value: 'b', label: 'Norte' },
          ],
          'onUpdate:modelValue': (v) => (pick.value = v),
        }),
      ])
      const input = host.querySelector('input')
      input.value = '12'
      input.dispatchEvent(new Event('input'))
      expect(value.value).toBe(12)
      const select = host.querySelector('select')
      select.value = 'a'
      select.dispatchEvent(new Event('change'))
      expect(pick.value).toBe('a')
    })

    it('hands a page its control, to insert a variable at the caret', async () => {
      const field = ref(null)
      mount(() =>
        h(Field, {
          ref: field,
          modelValue: 'Hola ',
          label: 'Mensaje',
          type: 'textarea',
        }),
      )
      await tick()
      expect(field.value.input).toBe(host.querySelector('textarea'))
    })
  })

  describe('kit ListGroup', () => {
    it('stacks its children as tonal tiles in one rounded group', () => {
      mount(() =>
        h(ListGroup, { tag: 'ul' }, () => [h('li', 'uno'), h('li', 'dos')]),
      )
      const group = host.querySelector('[data-ui-list-group]')
      expect(group.tagName).toBe('UL')
      expect(group.className).toContain('rounded-7')
      expect(group.className).toContain('--muelle-surface-container-low')
      expect(group.querySelectorAll('li')).toHaveLength(2)
    })
  })

  describe('kit Fab docked with its word', () => {
    it('a record’s next step keeps its label in the bar and the search makes room', async () => {
      const { default: Fab } = await import('@/components/ui/Fab.vue')
      const { primaryDock, primaryDockExtended } = await import(
        '@/components/ui/primaryDock'
      )
      const bar = document.createElement('div')
      bar.id = 'shell-primary-action'
      document.body.appendChild(bar)
      primaryDock.value = true
      try {
        const shown = ref(true)
        mount(() =>
          shown.value
            ? h(Fab, {
                label: 'Llevar al banco',
                icon: 'lucide-truck',
                dock: 'extended',
              })
            : null,
        )
        await tick()
        const fab = bar.querySelector('[data-ui-fab]')
        expect(fab.textContent).toContain('Llevar al banco')
        expect(fab.className).toContain('px-5')
        expect(primaryDockExtended.value).toBe(1)
        shown.value = false
        await tick()
        expect(primaryDockExtended.value).toBe(0)
      } finally {
        primaryDock.value = false
        bar.remove()
      }
    })

    it('a word the bar has no room for docks as its icon, named, and the search keeps its pill', async () => {
      const { default: Fab } = await import('@/components/ui/Fab.vue')
      const { primaryDock, primaryDockExtended, primaryDockRoom } =
        await import('@/components/ui/primaryDock')
      const bar = document.createElement('div')
      bar.id = 'shell-primary-action'
      document.body.appendChild(bar)
      primaryDock.value = true
      primaryDockRoom.value = 40
      try {
        mount(() =>
          h(Fab, {
            label: 'Abrir otra tienda',
            icon: 'lucide-store',
            dock: 'extended',
          }),
        )
        await tick()
        let fab = bar.querySelector('[data-ui-fab]')
        expect(fab.className).not.toContain('px-5')
        expect(fab.getAttribute('aria-label')).toBe('Abrir otra tienda')
        expect(fab.getAttribute('title')).toBe('Abrir otra tienda')
        expect(primaryDockExtended.value).toBe(0)
        primaryDockRoom.value = 400
        await tick()
        fab = bar.querySelector('[data-ui-fab]')
        expect(fab.className).toContain('px-5')
        expect(fab.getAttribute('title')).toBeNull()
        expect(primaryDockExtended.value).toBe(1)
      } finally {
        primaryDock.value = false
        primaryDockRoom.value = Infinity
        bar.remove()
      }
    })

    it('the bar’s room: its width less padding, gaps and the other controls, the search as its icon', async () => {
      const { dockRoom } = await import('@/components/ui/primaryDock')
      const bar = document.createElement('div')
      bar.style.cssText =
        'display: flex; padding-left: 12px; padding-right: 8px; column-gap: 4px'
      bar.innerHTML =
        '<div id="shell-page-tools"></div>' +
        '<button data-k="search" style="flex-grow: 1"></button>' +
        '<button data-k="ask"></button><button data-k="scan"></button>' +
        '<button data-k="camera"></button><div id="shell-primary-action"></div>'
      document.body.appendChild(bar)
      // At 305 px the camera steps aside; the search pill is 220 px wide.
      const size = { search: [220, 48], ask: [48, 48], scan: [48, 48] }
      for (const el of bar.children) {
        const [width, height] = size[el.dataset.k] || [0, 0]
        Object.defineProperty(el, 'offsetWidth', { value: width })
        Object.defineProperty(el, 'offsetHeight', { value: height })
        el.getClientRects = () => (width ? [{ width }] : [])
      }
      Object.defineProperty(bar, 'clientWidth', { value: 305 })
      try {
        expect(dockRoom(bar)).toBe(305 - 12 - 8 - 3 * (48 + 4))
      } finally {
        bar.remove()
      }
    })

    it('a docked list’s search pill counts as its icon and a few letters, however squeezed', async () => {
      const { dockRoom } = await import('@/components/ui/primaryDock')
      const bar = document.createElement('div')
      bar.style.cssText =
        'display: flex; padding-left: 12px; padding-right: 8px; column-gap: 4px'
      bar.innerHTML =
        '<div id="shell-page-tools" style="flex-grow: 1; column-gap: 4px">' +
        '<div data-k="panel" style="flex-grow: 1; column-gap: 4px">' +
        '<label data-k="pill" class="dock-pill" style="flex-grow: 1"></label>' +
        '<button data-k="filter"></button></div></div>' +
        '<button data-k="ask"></button><div id="shell-primary-action"></div>'
      document.body.appendChild(bar)
      const size = {
        'shell-page-tools': [160, 48],
        panel: [160, 48],
        pill: [60, 48],
        filter: [48, 48],
        ask: [48, 48],
      }
      for (const el of bar.querySelectorAll('*')) {
        const [width, height] = size[el.id || el.dataset.k] || [0, 0]
        Object.defineProperty(el, 'offsetWidth', { value: width })
        Object.defineProperty(el, 'offsetHeight', { value: height })
        el.getClientRects = () => (width ? [{ width }] : [])
      }
      Object.defineProperty(bar, 'clientWidth', { value: 412 })
      try {
        const tools = 48 + 5 * 16 + 4 + 48
        expect(dockRoom(bar)).toBe(412 - 12 - 8 - (tools + 4) - (48 + 4))
      } finally {
        bar.remove()
      }
    })
  })

  describe('kit Fab with kinds', () => {
    async function docked(props) {
      const { default: Fab } = await import('@/components/ui/Fab.vue')
      const { primaryDock } = await import('@/components/ui/primaryDock')
      const bar = document.createElement('div')
      bar.id = 'shell-primary-action'
      document.body.appendChild(bar)
      primaryDock.value = true
      mount(() => h(Fab, props))
      await tick()
      return {
        bar,
        fab: bar.querySelector('[data-ui-fab]'),
        done: () => {
          primaryDock.value = false
          bar.remove()
        },
      }
    }

    it('a tap opens the kinds above it; a pick emits its key and closes; Escape closes', async () => {
      const picked = []
      const { bar, fab, done } = await docked({
        label: 'Crear',
        items: [
          { key: 'event', label: 'Evento', icon: 'lucide-calendar-plus' },
          { key: 'task', label: 'Tarea', icon: 'lucide-circle-check' },
        ],
        onPick: (key) => picked.push(key),
      })
      try {
        expect(fab.getAttribute('aria-haspopup')).toBe('menu')
        expect(fab.getAttribute('aria-expanded')).toBe('false')
        fab.click()
        await tick()
        expect(fab.getAttribute('aria-expanded')).toBe('true')
        expect(fab.getAttribute('aria-label')).toBe('Crear')
        expect(
          [...bar.querySelectorAll('[role="menuitem"]')].map((el) =>
            el.textContent.trim(),
          ),
        ).toEqual(['Evento', 'Tarea'])
        expect(bar.querySelector('[data-ui-fab-scrim]')).not.toBeNull()
        bar.querySelector('[data-ui-fab-item="task"]').click()
        await tick()
        expect(picked).toEqual(['task'])
        expect(fab.getAttribute('aria-expanded')).toBe('false')
        fab.click()
        await tick()
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await tick()
        expect(fab.getAttribute('aria-expanded')).toBe('false')
        expect(picked).toEqual(['task'])
      } finally {
        done()
      }
    })

    it('the arrows, Home and End move between the kinds', async () => {
      const { fab, done } = await docked({
        label: 'Crear',
        items: [
          { key: 'event', label: 'Evento' },
          { key: 'task', label: 'Tarea' },
          { key: 'visit', label: 'Cita' },
        ],
      })
      const key = (name) =>
        document.dispatchEvent(new KeyboardEvent('keydown', { key: name }))
      const focused = () => document.activeElement?.dataset?.uiFabItem
      try {
        fab.focus()
        fab.click()
        await tick()
        expect(focused()).toBe('event')
        key('ArrowUp')
        expect(focused()).toBe('visit')
        fab.focus()
        key('ArrowDown')
        expect(focused()).toBe('event')
        key('ArrowDown')
        expect(focused()).toBe('task')
        key('End')
        expect(focused()).toBe('visit')
        key('ArrowDown')
        expect(focused()).toBe('event')
        key('Home')
        expect(focused()).toBe('event')
        key('ArrowUp')
        expect(focused()).toBe('visit')
        key('Escape')
        await tick()
        expect(document.activeElement).toBe(fab)
        expect(fab.getAttribute('aria-expanded')).toBe('false')
      } finally {
        done()
      }
    })

    it('one kind is a plain Fab that picks it; a plain Fab runs its click once', async () => {
      const picked = []
      const one = await docked({
        label: 'Nuevo evento',
        items: [{ key: 'event', label: 'Evento' }],
        onPick: (key) => picked.push(key),
      })
      try {
        expect(one.fab.getAttribute('aria-haspopup')).toBeNull()
        one.fab.click()
        await tick()
        expect(picked).toEqual(['event'])
        expect(one.bar.querySelector('[role="menu"]')).toBeNull()
      } finally {
        one.done()
      }
      app.unmount()
      host.remove()
      let clicks = 0
      const plain = await docked({
        label: 'Nuevo pendiente',
        onClick: () => (clicks += 1),
      })
      try {
        plain.fab.click()
        await tick()
        expect(clicks).toBe(1)
      } finally {
        plain.done()
      }
    })

    it('one kind with a `to` is a link to it that still emits its pick', async () => {
      const picked = []
      const { fab, done } = await docked({
        label: 'Nueva cita',
        items: [{ key: 'visit', label: 'Cita', to: '/agenda/nueva' }],
        onPick: (key) => picked.push(key),
      })
      try {
        expect(fab.tagName).toBe('A')
        expect(fab.getAttribute('href')).toBe('/agenda/nueva')
        expect(fab.getAttribute('type')).toBeNull()
        fab.click()
        await tick()
        expect(picked).toEqual(['visit'])
      } finally {
        done()
      }
    })

    it('a floating extended Fab drops its word while its kinds are open', async () => {
      const { default: Fab } = await import('@/components/ui/Fab.vue')
      mount(() =>
        h(Fab, {
          label: 'Crear',
          items: [
            { key: 'event', label: 'Evento' },
            { key: 'task', label: 'Tarea' },
          ],
        }),
      )
      await tick()
      const fab = host.querySelector('[data-ui-fab]')
      expect(fab.textContent.trim()).toBe('Crear')
      expect(fab.className).toContain('px-5')
      fab.click()
      await tick()
      expect(fab.textContent.trim()).toBe('')
      expect(fab.className).toContain('w-14')
      expect(fab.getAttribute('aria-label')).toBe('Crear')
      expect(fab.getAttribute('aria-expanded')).toBe('true')
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      await tick()
      expect(fab.textContent.trim()).toBe('Crear')
    })
  })
})

// frappe-ui's Button and Switch are the kit's (scripts/kit-controls.mjs, in
// vite.config.js and vitest.config.js): crm's `import { Button, Switch } from
// 'frappe-ui'` is the kit's Material control; every other name is frappe-ui's.
describe('kitAlias', () => {
  const here = dirname(fileURLToPath(import.meta.url))

  describe('the frappe-ui alias', () => {
    it('gives the kit Button and Switch and frappe-ui for the rest', () => {
      expect(ui.Button).toBe(KitButton)
      expect(ui.Switch).toBe(KitSwitch)
      expect(ui.Button).not.toBe(RealButton)
      expect(ui.Switch).not.toBe(RealSwitch)
      for (const name of ['Dialog', 'Dropdown', 'FormControl', 'call', 'toast'])
        expect(ui[name], name).toBeTruthy()
    })

    it('takes every prop of frappe-ui 1.0.2’s Button with the same defaults', () => {
      const source = readFileSync(
        resolve(
          here,
          '../../node_modules/frappe-ui/src/components/Button/types.ts',
        ),
        'utf8',
      )
      const start = source.indexOf('export const buttonProps')
      const block = source.slice(start, source.indexOf('\n}\n', start))
      const names = [...block.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1])
      expect(names.length).toBeGreaterThan(10)
      expect(Object.keys(buttonProps).sort()).toEqual([...names].sort())
      for (const [name, value] of [
        ['theme', 'gray'],
        ['size', 'sm'],
        ['variant', 'subtle'],
        ['type', 'button'],
      ])
        expect(buttonProps[name].default, name).toBe(value)
    })

    it('is the same swap in the build and in the tests', () => {
      for (const file of ['vite.config.js', 'vitest.config.js']) {
        const config = readFileSync(resolve(here, '../..', file), 'utf8')
        expect(config, file).toContain('kitControls(__dirname)')
      }
    })
  })
})
