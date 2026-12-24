import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { dialog, Dialogs } from 'frappe-ui'
import {
  enterConfirms,
  firstField,
  nextField,
  onDialogKey,
  primaryOf,
  useDialogKeys,
} from '@/composables/dialogKeys'
import { registerPageKeys, useShellKeyboard } from '@/composables/shellKeyboard'
import { createRouter, createWebHistory } from 'vue-router'
import AccionesMenu from '@/components/documentos/AccionesMenu.vue'
import { recordActionsFor } from '@/documentos/acciones'
import { _resetSheetHistory } from '@/components/ui/sheetHistory'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'Button',
    'Dialog',
    'Dialogs',
    'ErrorMessage',
    'FormControl',
    'dialog',
  ]),
)

vi.mock('@/composables/useProductos', async (actual) => ({
  ...(await actual()),
  productosApi: vi.fn(async () => ({ ok: true })),
}))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true) }
})

describe('dialogs', () => {
  // src/utils/dialogs.jsx is the app's only JSX: Dialogs (mounted in App.vue)
  // renders every createDialog / confirmDialog / inputDialog through
  // @vitejs/plugin-vue-jsx, with object slots, onUpdate:open and v-html.
  let app

  let root

  let mod

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0))
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const dialogEl = () => document.body.querySelector('[role="dialog"]')

  beforeEach(async () => {
    vi.resetModules()
    mod = await import('@/utils/dialogs')
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ render: () => h(mod.Dialogs) })
    app.mount(root)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
  })

  describe('Dialogs', () => {
    it('renders the title, message, html and action of a dialog', async () => {
      const onClick = vi.fn()
      mod.createDialog({
        title: 'Borrar contacto',
        message: 'Se borra para todos',
        html: '<b data-testid="html">Ana López</b>',
        actions: [{ label: 'Borrar', onClick }],
      })
      await settle()
      expect(mod.isDialogOpen()).toBe(true)
      const dlg = dialogEl()
      expect(dlg.textContent).toContain('Borrar contacto')
      expect(dlg.querySelector('p').textContent).toBe('Se borra para todos')
      expect(dlg.querySelector('[data-testid="html"]').textContent).toBe(
        'Ana López',
      )
      ;[...dlg.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Borrar')
        .click()
      await settle()
      expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('the button of a confirm does the job and closes it', async () => {
      const press = async (label) => {
        ;[...dialogEl().querySelectorAll('button')]
          .find((b) => b.textContent.trim() === label)
          .click()
        await settle()
      }
      const onConfirm = vi.fn()
      const onCancel = vi.fn()
      mod.confirmDialog({
        title: '¿Quitar?',
        confirmLabel: 'Quitar',
        onConfirm,
        onCancel,
      })
      await settle()
      await press('Quitar')
      expect(onConfirm).toHaveBeenCalledTimes(1)
      expect(onCancel).not.toHaveBeenCalled()
      expect(mod.isDialogOpen()).toBe(false)
    })

    it('Escape closes a confirm dialog and runs its cancel path', async () => {
      const onConfirm = vi.fn()
      const onCancel = vi.fn()
      mod.confirmDialog({ title: '¿Archivar?', onConfirm, onCancel })
      await settle()
      dialogEl().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
      await settle()
      expect(dialogEl()).toBeNull()
      expect(mod.isDialogOpen()).toBe(false)
      expect(onCancel).toHaveBeenCalledTimes(1)
      expect(onConfirm).not.toHaveBeenCalled()
    })

    it('an input dialog submits the typed value on Enter and closes', async () => {
      const onConfirm = vi.fn()
      mod.inputDialog({
        title: 'Motivo',
        placeholder: 'Escribe el motivo',
        onConfirm,
      })
      await settle()
      const input = dialogEl().querySelector('input[type="text"]')
      expect(input.placeholder).toBe('Escribe el motivo')
      input.value = '  cliente canceló  '
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      )
      await settle()
      expect(onConfirm).toHaveBeenCalledWith('cliente canceló')
      expect(dialogEl()).toBeNull()
    })
  })
})

describe('dialogConfirmPending', () => {
  // frappe-ui 1.0.2 `dialog.confirm`: while `onConfirm` is pending the dialog
  // holds (Escape, overlay and the X all route through update:open → onCancel,
  // which returns early while loading), Cancel is disabled, and resolving
  // closes it. Rejecting shows the error and re-enables the buttons.
  let app

  let root

  async function settle() {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const buttons = () => [
    ...document.body.querySelectorAll('[role="dialog"] button'),
  ]

  const byText = (text) => buttons().find((b) => b.textContent.trim() === text)

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
  })

  describe('dialog.confirm with a pending onConfirm', () => {
    it('holds the dialog until the promise settles and ignores cancel meanwhile', async () => {
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({ render: () => h(Dialogs) })
      app.mount(root)
      let resolveConfirm
      let cancelled = 0
      dialog.confirm({
        title: 'Borrar',
        message: 'Seguro?',
        confirmLabel: 'Confirmar',
        cancelLabel: 'Cancelar',
        onConfirm: () => new Promise((r) => (resolveConfirm = r)),
        onCancel: () => cancelled++,
      })
      await settle()
      expect(document.body.querySelector('[role="dialog"]')).toBeTruthy()
      byText('Confirmar').click()
      await settle()
      expect(byText('Cancelar').disabled).toBe(true)
      // Escape / overlay / X all end in update:open=false
      document.body
        .querySelector('[role="dialog"]')
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        )
      await settle()
      expect(document.body.querySelector('[role="dialog"]')).toBeTruthy()
      expect(cancelled).toBe(0)
      resolveConfirm()
      await settle()
      expect(document.body.querySelector('[role="dialog"]')).toBeNull()
      expect(cancelled).toBe(0)
    })

    it('shows a rejected onConfirm inline and re-enables Cancel', async () => {
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({ render: () => h(Dialogs) })
      app.mount(root)
      let cancelled = 0
      dialog.confirm({
        title: 'Borrar',
        confirmLabel: 'Confirmar',
        cancelLabel: 'Cancelar',
        onConfirm: () => Promise.reject(new Error('No se pudo')),
        onCancel: () => cancelled++,
      })
      await settle()
      byText('Confirmar').click()
      await settle()
      const dlg = document.body.querySelector('[role="dialog"]')
      expect(dlg.textContent).toContain('No se pudo')
      expect(byText('Cancelar').disabled).toBe(false)
      byText('Cancelar').click()
      await settle()
      expect(cancelled).toBe(1)
    })
  })
})

// Every dialog and sheet confirms from the keyboard (composables/dialogKeys.js):
// Enter from a one-line field, Ctrl+Enter from anywhere in it, the filled
// button pressed as if clicked; the shell's page keys wait under it.
describe('dialogKeys', async () => {
  const { productosApi } = await import('@/composables/useProductos')

  const { default: PriceDialog } = await import(
    '@/components/productos/PriceDialog.vue'
  )

  let root

  const mounted = []

  afterEach(() => {
    while (mounted.length) mounted.pop()()
    root?.remove()
    root = null
    document.body.innerHTML = ''
    vi.clearAllMocks()
  })

  // The markup reka renders for frappe-ui's Dialog and the kit's BottomSheet.
  function dialog(body, { foot = '', state = 'open' } = {}) {
    root = document.createElement('div')
    root.innerHTML = `<div role="dialog" data-state="${state}" tabindex="-1">
    <button id="close" aria-label="Cerrar">x</button>
    ${body}
    <div data-slot="actions">${foot}</div>
  </div>`
    document.body.append(root)
    const el = root.firstElementChild
    const confirm = el.querySelector('#confirm')
    const clicks = vi.fn()
    confirm?.addEventListener('click', clicks)
    return { el, confirm, clicks }
  }

  const FOOT = `<button data-kit-button="subtle" id="cancel">Cancelar</button>
  <button data-kit-button="solid" id="confirm">Confirmar precio</button>`

  function press(target, init = {}) {
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      ...init,
    })
    target.dispatchEvent(event)
    return { event, answered: onDialogKey(event, false) }
  }

  describe('Enter and Ctrl+Enter confirm a dialog', () => {
    it('Enter in a price field presses the filled button', () => {
      const { el, clicks } = dialog('<input type="number" id="price" />', {
        foot: FOOT,
      })
      const { event } = press(el.querySelector('#price'))
      expect(clicks).toHaveBeenCalledTimes(1)
      expect(event.defaultPrevented).toBe(true)
    })

    it('Shift+Enter in a one-line field confirms too; Alt+Enter does not', () => {
      const { el, clicks } = dialog('<input id="name" />', { foot: FOOT })
      press(el.querySelector('#name'), { shiftKey: true })
      press(el.querySelector('#name'), { altKey: true })
      expect(clicks).toHaveBeenCalledTimes(1)
    })

    it('Ctrl+Enter confirms from a textarea and from the dialog itself; Enter there keeps its meaning', () => {
      const { el, clicks } = dialog('<textarea id="note"></textarea>', {
        foot: FOOT,
      })
      const note = el.querySelector('#note')
      expect(press(note).answered).toBe(false)
      expect(press(el).answered).toBe(false)
      expect(clicks).not.toHaveBeenCalled()
      press(note, { ctrlKey: true })
      press(el, { ctrlKey: true })
      expect(clicks).toHaveBeenCalledTimes(2)
    })

    it('⌘↵ on Apple, never Ctrl+Enter there', () => {
      const { el, clicks } = dialog('<textarea id="note"></textarea>', {
        foot: FOOT,
      })
      const note = el.querySelector('#note')
      const ctrl = new KeyboardEvent('keydown', {
        key: 'Enter',
        ctrlKey: true,
        cancelable: true,
      })
      note.dispatchEvent(ctrl)
      expect(onDialogKey(ctrl, true)).toBe(false)
      const meta = new KeyboardEvent('keydown', {
        key: 'Enter',
        metaKey: true,
        cancelable: true,
      })
      note.dispatchEvent(meta)
      expect(onDialogKey(meta, true)).toBe(true)
      expect(clicks).toHaveBeenCalledTimes(1)
    })

    it('Ctrl+Enter with the focus left outside goes to the open dialog on top', () => {
      const { clicks } = dialog('<input id="a" />', { foot: FOOT })
      const outside = document.createElement('button')
      document.body.append(outside)
      press(outside, { ctrlKey: true })
      expect(clicks).toHaveBeenCalledTimes(1)
      // A plain Enter on the page under it is the page's.
      expect(press(outside).answered).toBe(false)
    })

    it('a search, a combobox, a datalist or an open list keeps its Enter', () => {
      const { el, clicks } = dialog(
        `<input type="search" id="s" />
       <input role="combobox" id="c" />
       <input aria-autocomplete="list" id="ac" />
       <input list="opts" id="l" />
       <input aria-expanded="true" id="x" />
       <div data-list-search><input id="ls" /></div>
       <div data-enter-keeps><input id="k" /></div>`,
        { foot: FOOT },
      )
      for (const id of ['s', 'c', 'ac', 'l', 'x', 'ls', 'k'])
        expect(press(el.querySelector(`#${id}`)).answered).toBe(false)
      expect(clicks).not.toHaveBeenCalled()
    })

    it('a dialog that answered Ctrl+Enter itself is left alone', () => {
      const { el, clicks } = dialog('<textarea id="note"></textarea>', {
        foot: FOOT,
      })
      const note = el.querySelector('#note')
      note.addEventListener('keydown', (event) => event.preventDefault())
      press(note, { ctrlKey: true })
      expect(clicks).not.toHaveBeenCalled()
    })

    it('while the button is disabled, Enter walks to the field still missing', () => {
      const { el, confirm, clicks } = dialog(
        `<input id="price" />
       <label><input type="checkbox" id="ack" /> Lo revisé</label>`,
        { foot: FOOT },
      )
      confirm.disabled = true
      const price = el.querySelector('#price')
      const ack = el.querySelector('#ack')
      const { event } = press(price)
      expect(event.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(ack)
      expect(nextField(el, price)).toBe(ack)
      // Checked, the button is ready, and Enter on the checkbox confirms.
      ack.checked = true
      confirm.disabled = false
      press(ack)
      expect(clicks).toHaveBeenCalledTimes(1)
    })

    it('a form that submits itself keeps its native Enter; Ctrl+Enter submits a form without a filled button', () => {
      const { el } = dialog(
        `<form id="f"><input id="a" /><button type="submit">Ir</button></form>
       <form id="g"><input id="b" /><textarea id="t"></textarea></form>`,
      )
      expect(press(el.querySelector('#a')).answered).toBe(false)
      const g = el.querySelector('#g')
      const submit = vi.fn((event) => event.preventDefault())
      g.addEventListener('submit', submit)
      press(el.querySelector('#t'), { ctrlKey: true })
      expect(submit).toHaveBeenCalledTimes(1)
    })

    it('the shell’s own layers answer their keys themselves', () => {
      const { el, clicks } = dialog('<input id="q" />', { foot: FOOT })
      el.setAttribute('data-shell-layer', 'palette')
      expect(press(el.querySelector('#q')).answered).toBe(false)
      el.setAttribute('data-shell-layer', 'precios-ajustar')
      press(el.querySelector('#q'))
      expect(clicks).toHaveBeenCalledTimes(1)
    })
  })

  describe('which button confirms', () => {
    it('the documentos sheets’ native filled button (BTN.filled) confirms too', () => {
      const { el } = dialog('<input id="c" />', {
        foot: `<button class="inline-flex min-h-12 rounded-full bg-surface-gray-10 px-5" id="send">Comentar</button>`,
      })
      const send = el.querySelector('#send')
      const clicks = vi.fn()
      send.addEventListener('click', clicks)
      press(el.querySelector('#c'))
      expect(clicks).toHaveBeenCalledTimes(1)
      // Disabled (no text yet): Enter stays put and says nothing.
      send.disabled = true
      expect(press(el.querySelector('#c')).event.defaultPrevented).toBe(true)
      expect(clicks).toHaveBeenCalledTimes(1)
    })

    it('a settings sheet whose blocks save on their own: the Save after the field, in its block', () => {
      const { el } = dialog(
        `<div id="clabe"><input id="c1" />
         <button data-kit-button="subtle">Cancelar</button>
         <button data-kit-button="solid" id="s1">Guardar CLABE</button></div>
       <div id="cuenta"><input id="c2" />
         <button data-kit-button="solid" id="s2">Agregar cuenta</button></div>`,
      )
      expect(primaryOf(el, el.querySelector('#c1')).id).toBe('s1')
      expect(primaryOf(el, el.querySelector('#c2')).id).toBe('s2')
      // From nowhere in particular nothing is guessed.
      expect(primaryOf(el)).toBe(null)
    })

    it('a filled button before the field is not its Save: the foot’s is', () => {
      const { el, confirm } = dialog(
        `<div><button data-kit-button="solid" id="camera">Abrir cámara</button>
         <input id="code" /></div>`,
        { foot: FOOT },
      )
      expect(primaryOf(el, el.querySelector('#code'))).toBe(confirm)
    })

    it('the one filled button; with two, the one in the foot; a marked one first', () => {
      const { el, confirm } = dialog('<input />', { foot: FOOT })
      expect(primaryOf(el)).toBe(confirm)
      const extra = document.createElement('button')
      extra.dataset.kitButton = 'solid'
      el.prepend(extra)
      expect(primaryOf(el)).toBe(confirm)
      const marked = document.createElement('button')
      marked.setAttribute('data-dialog-submit', '')
      el.append(marked)
      expect(primaryOf(el)).toBe(marked)
    })

    it('a nested dialog’s button belongs to it, not to the dialog under it', () => {
      const { el } = dialog(
        '<div role="dialog"><button data-kit-button="solid" id="inner">Sí</button></div>',
      )
      const inner = el.querySelector('#inner')
      expect(primaryOf(el)).toBe(null)
      expect(primaryOf(inner.closest('[role="dialog"]'))).toBe(inner)
    })

    it('Enter only counts in one-line fields and checkboxes', () => {
      const make = (html) => {
        const box = document.createElement('div')
        box.innerHTML = html
        return box.firstElementChild
      }
      expect(enterConfirms(make('<input />'))).toBe(true)
      expect(enterConfirms(make('<input type="number" />'))).toBe(true)
      expect(enterConfirms(make('<input type="checkbox" />'))).toBe(true)
      expect(enterConfirms(make('<input type="file" />'))).toBe(false)
      expect(enterConfirms(make('<textarea></textarea>'))).toBe(false)
      expect(enterConfirms(make('<button>x</button>'))).toBe(false)
      expect(enterConfirms(make('<select></select>'))).toBe(false)
    })
  })

  describe('the field a dialog opens on (desktop)', () => {
    it('its marked field, else its first field you type in, else none', () => {
      let { el } = dialog(
        '<input id="a" /><div data-autofocus><input id="b" /></div>',
      )
      expect(firstField(el).id).toBe('b')
      ;({ el } = dialog('<input id="a" /><textarea id="t"></textarea>'))
      expect(firstField(el).id).toBe('a')
      ;({ el } = dialog('<select id="s"></select><input id="a" />'))
      expect(firstField(el)).toBe(null)
      ;({ el } = dialog('<input id="a" readonly />'))
      expect(firstField(el)).toBe(null)
      ;({ el } = dialog('<input type="search" id="q" />'))
      expect(firstField(el).id).toBe('q')
    })
  })

  function mount(setup) {
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ setup, render: () => null })
    app.config.globalProperties.__ = (text) => text
    app.mount(host)
    const unmount = () => {
      if (!host.isConnected) return
      app.unmount()
      host.remove()
    }
    mounted.push(unmount)
    return unmount
  }

  const frames = () =>
    new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))

  describe('useDialogKeys in the shell', () => {
    it('focuses the first field, shows the key on the filled button, and Enter confirms', async () => {
      const unmount = mount(() => useDialogKeys({ fine: () => true }))
      await nextTick()
      const { el, confirm, clicks } = dialog(
        '<input type="number" id="price" />',
        { foot: FOOT },
      )
      el.querySelector('#close').focus()
      await frames()
      expect(document.activeElement.id).toBe('price')
      expect(confirm.dataset.keyHint).toBe('Ctrl+↵')
      expect(confirm.getAttribute('aria-keyshortcuts')).toBe('Control+Enter')
      document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      )
      expect(clicks).toHaveBeenCalledTimes(1)
      unmount()
    })

    it('a phone keeps the sheet’s own focus and shows no key', async () => {
      const unmount = mount(() => useDialogKeys({ fine: () => false }))
      await nextTick()
      const { el, confirm } = dialog('<input id="a" />', { foot: FOOT })
      el.focus()
      await frames()
      expect(document.activeElement).toBe(el)
      expect(confirm.dataset.keyHint).toBeUndefined()
      unmount()
    })

    it('a click or a key inside before the field arrives keeps the worker’s choice', async () => {
      mount(() => useDialogKeys({ fine: () => true }))
      await nextTick()
      for (const move of ['pointerdown', 'keydown']) {
        const { el } = dialog('<div id="later"></div>', { foot: FOOT })
        await frames()
        const cancel = el.querySelector('#cancel')
        cancel.focus()
        cancel.dispatchEvent(
          move === 'pointerdown'
            ? new PointerEvent('pointerdown', { bubbles: true })
            : new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
        )
        el.querySelector('#later').innerHTML = '<input id="a" />'
        await frames()
        expect(document.activeElement).toBe(cancel)
        root.remove()
      }
      // Untouched, the field that arrives with the data takes the focus.
      const { el } = dialog('<div id="later"></div>', { foot: FOOT })
      await frames()
      el.querySelector('#later').innerHTML = '<input id="a" />'
      await frames()
      expect(document.activeElement.id).toBe('a')
    })

    it('the shell’s page keys wait under an open dialog', async () => {
      const create = vi.fn()
      const unmount = mount(() => {
        useShellKeyboard({
          openPalette: vi.fn(),
          openHelp: vi.fn(),
          modules: ref([]),
          router: { push: vi.fn() },
        })
        registerPageKeys({ keys: { create } })
      })
      await nextTick()
      const c = () =>
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'c',
            bubbles: true,
            cancelable: true,
          }),
        )
      c()
      expect(create).toHaveBeenCalledTimes(1)
      dialog('<input />', { foot: FOOT })
      c()
      expect(create).toHaveBeenCalledTimes(1)
      unmount()
    })
  })

  describe('«Cambiar precio» from the keyboard', () => {
    const rows = [
      {
        price_list: 'Precio de venta',
        rate: 1050,
        currency: 'MXN',
        uom: 'Nos',
        stock_uom: 'Nos',
        can_write: true,
        warning_percent: 50,
      },
      {
        price_list: 'Precios Payjoy',
        rate: null,
        currency: 'MXN',
        uom: 'Nos',
        stock_uom: 'Nos',
        can_write: true,
        warning_percent: 50,
      },
    ]

    it('opens on the price, and Enter after 900 confirms it', async () => {
      const open = ref(false)
      const host = document.createElement('div')
      document.body.append(host)
      const app = createApp({
        setup() {
          useDialogKeys({ fine: () => true })
          return () =>
            h(PriceDialog, {
              item: 'MOD00526',
              rows,
              modelValue: open.value,
              'onUpdate:modelValue': (value) => (open.value = value),
              send: (args) => productosApi('change_price', args),
            })
        },
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(host)
      open.value = true
      await nextTick()
      await frames()
      await frames()
      const input = document.activeElement
      expect(input?.tagName).toBe('INPUT')
      expect(input.closest('[role="dialog"]')).not.toBe(null)
      // The price field opens the dialog: no sentence above it.
      expect(input.closest('[role="dialog"]').textContent).not.toContain(
        'Write the new price',
      )
      input.value = '900'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      )
      await vi.waitFor(() => expect(productosApi).toHaveBeenCalled())
      const [method, args] = productosApi.mock.calls[0]
      expect(method).toBe('change_price')
      expect(args.item).toBe('MOD00526')
      expect(JSON.stringify(args)).toContain('900')
      // Sent, closed at the tap: the page's queue has the answer.
      await vi.waitFor(() => expect(open.value).toBe(false))
      app.unmount()
      host.remove()
    })
  })
})

// The record's bolt on a phone (AccionesMenu as a BottomSheet): a step with
// `href` loads another app (Escáner, Desk) only once the sheet's back over its
// history entry has landed, since that late back cancels a page load started
// before it. Every other step still runs inside the tap.
describe('accionesMenuLeave', () => {
  const SCAN = '/scan/inbound?source_doctype=Purchase+Invoice&source_name=PI-1'

  let app, root, picks, assign, realLocation, sheetEntryAtAssign

  const wait = async (ms = 30) => {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, ms))
    await nextTick()
  }

  beforeEach(async () => {
    window.__ = (text) => text
    picks = []
    sheetEntryAtAssign = []
    const router = createRouter({
      history: createWebHistory('/crm'),
      routes: [{ path: '/factura', component: { render: () => null } }],
    })
    router.push('/factura')
    await router.isReady()
    realLocation = window.location
    assign = vi.fn(() =>
      sheetEntryAtAssign.push(Boolean(window.history.state?.uiSheet)),
    )
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...realLocation, assign },
    })
    root = document.createElement('div')
    document.body.appendChild(root)
    const groups = recordActionsFor({
      steps: [
        { label: 'Pay', icon: 'lucide-wallet' },
        {
          label: 'Verify and put away',
          icon: 'lucide-scan-barcode',
          href: SCAN,
        },
        { label: 'Survey', icon: 'lucide-link', href: '/x', external: true },
      ],
    })
    app = createApp({
      render: () =>
        h(AccionesMenu, {
          groups,
          phone: true,
          onPick: (action) => picks.push(action.key),
        }),
    })
    app.use(router)
    app.config.globalProperties.__ = (text) => text
    app.mount(root)
    await wait()
  })

  afterEach(async () => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: realLocation,
    })
    _resetSheetHistory()
    await wait()
  })

  async function openBolt() {
    document.querySelector('[data-testid="documentos-acciones"]').click()
    await wait()
    expect(window.history.state?.uiSheet).toBeTruthy()
  }

  const row = (key) => document.querySelector(`[data-accion="${key}"]`)

  describe('the bolt sheet on a phone', () => {
    it('loads a step with href once the sheet has left history, and picks nothing', async () => {
      await openBolt()
      row('paso:1').click()
      await wait(80)
      expect(assign).toHaveBeenCalledOnce()
      expect(assign).toHaveBeenCalledWith(SCAN)
      expect(sheetEntryAtAssign).toEqual([false])
      expect(window.history.state?.uiSheet).toBeUndefined()
      expect(picks).toEqual([])
    })

    it('runs every other step inside the tap', async () => {
      await openBolt()
      row('paso:0').click()
      // Synchronously: a file picker or a new tab needs the tap's activation.
      expect(picks).toEqual(['paso:0'])
      await wait(80)
      expect(assign).not.toHaveBeenCalled()
      expect(window.history.state?.uiSheet).toBeUndefined()
    })

    it('leaves an external step to the page (a new tab, inside the tap)', async () => {
      await openBolt()
      row('paso:2').click()
      expect(picks).toEqual(['paso:2'])
      await wait(80)
      expect(assign).not.toHaveBeenCalled()
    })
  })
})
