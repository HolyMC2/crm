import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import CamposPropios from '@/pages/CamposPropios.vue'
import CustomFieldsSection from '@/components/campos/CustomFieldsSection.vue'
import { clearCustomFieldsCache } from '@/composables/useCamposPropios'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  isMobile: null,
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
  toast: {
    success: (...args) => state.toastSuccess(...args),
    error: (...args) => state.toastError(...args),
  },
}))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  state.isMobile = ref(true)
  return { isMobile: state.isMobile }
})

vi.mock('@/components/ui', async () => {
  const { h: render } = await import('vue')
  return {
    AppBar: {
      props: ['title'],
      setup:
        (props, { slots }) =>
        () =>
          render('header', { 'data-appbar': '' }, [
            render('h1', props.title),
            slots.actions?.(),
          ]),
    },
    EmptyState: {
      props: ['title', 'detail', 'actionLabel'],
      emits: ['action'],
      setup:
        (props, { emit }) =>
        () =>
          render('div', { 'data-empty': '' }, [
            render('p', props.title),
            props.actionLabel
              ? render(
                  'button',
                  { type: 'button', onClick: () => emit('action') },
                  props.actionLabel,
                )
              : null,
          ]),
    },
    Fab: {
      props: ['label', 'icon', 'dock'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          render(
            'button',
            {
              type: 'button',
              'data-icon': props.icon,
              ...attrs,
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      emits: ['update:open'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? render('div', { 'data-ui-sheet': '', role: 'dialog' }, [
                render('h2', props.title),
                slots.default?.(),
                render(
                  'div',
                  { 'data-ui-sheet-actions': '' },
                  slots.actions?.(),
                ),
              ])
            : null,
    },
    Field: {
      inheritAttrs: false,
      props: [
        'modelValue',
        'label',
        'type',
        'options',
        'disabled',
        'error',
        'placeholder',
      ],
      emits: ['update:modelValue', 'blur'],
      setup:
        (props, { emit, attrs }) =>
        () => {
          if (props.type === 'select') {
            return render('label', { 'data-kit-field': '' }, [
              render('span', props.label),
              render(
                'select',
                {
                  ...attrs,
                  value: props.modelValue ?? '',
                  disabled: props.disabled,
                  onChange: (e) => emit('update:modelValue', e.target.value),
                },
                [
                  render('option', { value: '' }, props.placeholder || ''),
                  ...(props.options || []).map((o) =>
                    render('option', { value: o.value }, o.label),
                  ),
                ],
              ),
            ])
          }
          if (props.type === 'textarea') {
            return render('label', { 'data-kit-field': '' }, [
              render('span', props.label),
              render('textarea', {
                ...attrs,
                value: props.modelValue ?? '',
                disabled: props.disabled,
                onInput: (e) => emit('update:modelValue', e.target.value),
              }),
            ])
          }
          return render('label', { 'data-kit-field': '' }, [
            render('span', props.label),
            render('input', {
              ...attrs,
              type: props.type || 'text',
              value: props.modelValue ?? '',
              disabled: props.disabled,
              onInput: (e) =>
                emit(
                  'update:modelValue',
                  props.type === 'number' && e.target.value !== ''
                    ? Number(e.target.value)
                    : e.target.value,
                ),
              onBlur: (e) => emit('blur', e),
            }),
            props.error ? render('p', { role: 'alert' }, props.error) : null,
          ])
        },
    },
    Switch: {
      props: ['modelValue', 'label', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          render(
            'button',
            {
              ...attrs,
              type: 'button',
              role: 'switch',
              'aria-checked': String(Boolean(props.modelValue)),
              disabled: props.disabled,
              onClick: () =>
                !props.disabled && emit('update:modelValue', !props.modelValue),
            },
            props.label,
          ),
    },
  }
})

vi.mock('@/components/ui/MediaViewer.vue', async () => {
  const { h: render } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['open', 'items', 'title'],
      emits: ['update:open'],
      setup:
        (props, { slots, emit }) =>
        () =>
          props.open
            ? render('div', { 'data-ui-viewer': '', role: 'dialog' }, [
                render('h3', props.title),
                ...(props.items || []).map((item) =>
                  render('img', { src: item.url, 'data-ui-viewer-photo': '' }),
                ),
                render(
                  'div',
                  { 'data-ui-viewer-actions': '' },
                  slots.actions?.(),
                ),
                render(
                  'button',
                  {
                    type: 'button',
                    'data-ui-viewer-close': '',
                    onClick: () => emit('update:open', false),
                  },
                  'Cerrar',
                ),
              ])
            : null,
    },
  }
})

const SAMPLE_LIST = () => ({
  can_manage: true,
  max_per_doctype: 25,
  doctypes: [
    {
      doctype: 'Item',
      label: 'Producto',
      installed: true,
      readable: true,
      active_count: 2,
      max_fields: 25,
    },
    {
      doctype: 'Repair Order',
      label: 'Orden de taller',
      installed: true,
      readable: true,
      active_count: 0,
      max_fields: 25,
    },
  ],
  fieldtypes: [
    { value: 'Data', label: 'Texto' },
    { value: 'Int', label: 'Número entero' },
    { value: 'Float', label: 'Número decimal' },
    { value: 'Date', label: 'Fecha' },
    { value: 'Select', label: 'Lista de opciones' },
    { value: 'Check', label: 'Sí / No' },
    { value: 'Attach Image', label: 'Foto' },
  ],
  fields: [
    {
      name: 'Item-muelle_cf_imei',
      doctype: 'Item',
      doctype_label: 'Producto',
      fieldname: 'muelle_cf_imei',
      label: 'IMEI de garantía',
      fieldtype: 'Data',
      fieldtype_label: 'Texto',
      options: [],
      en_ficha: true,
      en_lista: true,
      en_ticket: true,
      en_mensajes: false,
      orden: 1,
      archived: false,
    },
    {
      name: 'Item-muelle_cf_foto_sello',
      doctype: 'Item',
      doctype_label: 'Producto',
      fieldname: 'muelle_cf_foto_sello',
      label: 'Foto del sello',
      fieldtype: 'Attach Image',
      fieldtype_label: 'Foto',
      options: [],
      en_ficha: true,
      en_lista: false,
      en_ticket: false,
      en_mensajes: false,
      orden: 2,
      archived: false,
    },
    {
      name: 'Item-muelle_cf_viejo',
      doctype: 'Item',
      doctype_label: 'Producto',
      fieldname: 'muelle_cf_viejo',
      label: 'Clave anterior',
      fieldtype: 'Data',
      fieldtype_label: 'Texto',
      options: [],
      en_ficha: true,
      en_lista: false,
      en_ticket: false,
      en_mensajes: false,
      orden: 3,
      archived: true,
    },
  ],
})

const flush = async () => {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('CamposPropios (/crm/negocio/campos)', () => {
  let app
  let host

  beforeEach(() => {
    clearCustomFieldsCache()
    state.call.mockReset()
    state.toastSuccess.mockReset()
    state.toastError.mockReset()
    if (state.isMobile) state.isMobile.value = true
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    app = null
    host = null
  })

  async function mountPage(listOverride = {}, initialUrl = '/negocio/campos') {
    state.call.mockResolvedValueOnce({ ...SAMPLE_LIST(), ...listOverride })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/negocio',
          name: 'AjustesNegocio',
          component: { render: () => null },
        },
        {
          path: '/negocio/campos',
          name: 'CamposPropios',
          component: CamposPropios,
        },
      ],
    })
    await router.push(initialUrl)
    await router.isReady()

    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(CamposPropios) })
    app.config.globalProperties.__ = (s, args) => {
      if (!Array.isArray(args)) return s
      return s.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ''))
    }
    app.use(router)
    app.mount(host)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-campos-registros]')).not.toBeNull()
    })
    return { router }
  }

  it('passes lucide-plus icon to mobile extended FAB and selects ?registro=<doctype> on mount and navigation', async () => {
    const { router } = await mountPage(
      {},
      '/negocio/campos?registro=Repair%20Order',
    )

    const fab = host.querySelector('[data-campos-agregar-phone]')
    expect(fab).not.toBeNull()
    expect(fab.getAttribute('data-icon')).toBe('lucide-plus')

    expect(
      host
        .querySelector('[data-registro="Repair Order"]')
        ?.getAttribute('aria-selected'),
    ).toBe('true')
    expect(
      host
        .querySelector('[data-registro="Item"]')
        ?.getAttribute('aria-selected'),
    ).toBe('false')

    // Navigating in-place to ?registro=Item updates the selected DocType tab automatically
    await router.push('/negocio/campos?registro=Item')
    await nextTick()
    expect(
      host
        .querySelector('[data-registro="Item"]')
        ?.getAttribute('aria-selected'),
    ).toBe('true')
    expect(
      host
        .querySelector('[data-registro="Repair Order"]')
        ?.getAttribute('aria-selected'),
    ).toBe('false')
  })

  it('owner creates a new custom field from phone FAB + docked BottomSheet Save in <= 4 taps', async () => {
    await mountPage()
    // Tap 1: open sheet from phone FAB
    host.querySelector('[data-campos-agregar-phone]').click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-campo-propio-form]')).not.toBeNull()
    })

    // Tap 2: type label
    const labelInput = host.querySelector('[data-campo-label]')
    labelInput.value = 'Color del equipo'
    labelInput.dispatchEvent(new Event('input'))
    await nextTick()

    // Tap 3: select Select fieldtype and enter options
    host.querySelector('[data-campo-tipo="Select"]').click()
    await nextTick()
    const optionsEl = host.querySelector('[data-campo-opciones]')
    optionsEl.value = 'Negro\nAzul\nBlanco'
    optionsEl.dispatchEvent(new Event('input'))
    await nextTick()

    // Tap 4: docked Save button
    const createdField = {
      name: 'Item-muelle_cf_color_del_equipo',
      doctype: 'Item',
      fieldname: 'muelle_cf_color_del_equipo',
      label: 'Color del equipo',
      fieldtype: 'Select',
      fieldtype_label: 'Lista de opciones',
      options: ['Negro', 'Azul', 'Blanco'],
      en_ficha: true,
      en_lista: false,
      en_ticket: false,
      en_mensajes: false,
      orden: 3,
      archived: false,
    }
    state.call.mockResolvedValueOnce({
      field: createdField,
      fields: [...SAMPLE_LIST().fields, createdField],
    })
    host
      .querySelector('[data-campo-propio-form]')
      .dispatchEvent(new Event('submit'))
    await flush()

    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.campos_propios.save_custom_field',
      expect.objectContaining({
        spec: expect.stringContaining('"label":"Color del equipo"'),
      }),
    )
    expect(
      host.querySelector('[data-campo-row="muelle_cf_color_del_equipo"]'),
    ).not.toBeNull()
    expect(state.toastSuccess).toHaveBeenCalled()
  })

  it('archives a field cleanly with two-tap confirmation without deleting data and allows reactivation', async () => {
    await mountPage()
    // Open edit sheet for active field
    host.querySelector('[data-campo-editar="muelle_cf_imei"]').click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-campo-archivar-pedir]')).not.toBeNull()
    })

    // First tap reveals confirmation explaining data is preserved
    host.querySelector('[data-campo-archivar-pedir]').click()
    await nextTick()
    expect(host.querySelector('[data-campo-archivar-confirmar]')).not.toBeNull()

    const afterArchive = SAMPLE_LIST().fields.map((f) =>
      f.fieldname === 'muelle_cf_imei' ? { ...f, archived: true } : f,
    )
    state.call.mockResolvedValueOnce({
      field: afterArchive[0],
      fields: afterArchive,
    })

    // Second tap confirms archive
    host.querySelector('[data-campo-archivar-confirmar]').click()
    await flush()

    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.campos_propios.archive_custom_field',
      { name: 'Item-muelle_cf_imei', archived: 1 },
    )
    expect(host.querySelector('[data-campo-row="muelle_cf_imei"]')).toBeNull()

    // Open Archived fold and reactivate
    host.querySelector('[data-campos-archivados-toggle]').click()
    await nextTick()
    expect(
      host.querySelector('[data-campo-archivado="muelle_cf_imei"]'),
    ).not.toBeNull()

    state.call.mockResolvedValueOnce({
      field: { ...afterArchive[0], archived: false },
      fields: SAMPLE_LIST().fields,
    })
    host.querySelector('[data-campo-reactivar="muelle_cf_imei"]').click()
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.campos_propios.archive_custom_field',
      { name: 'Item-muelle_cf_imei', archived: 0 },
    )
    expect(
      host.querySelector('[data-campo-row="muelle_cf_imei"]'),
    ).not.toBeNull()
  })

  it('reorders active fields optimistically and rolls back on server error', async () => {
    await mountPage()
    const rowsBefore = () =>
      [...host.querySelectorAll('[data-campo-row]')].map(
        (el) => el.dataset.campoRow,
      )
    expect(rowsBefore()).toEqual(['muelle_cf_imei', 'muelle_cf_foto_sello'])

    state.call.mockRejectedValueOnce(new Error('Sin conexión'))
    host.querySelector('[data-campo-bajar="muelle_cf_imei"]').click()
    await nextTick()
    // Optimistically swapped before server response settles
    expect(rowsBefore()).toEqual(['muelle_cf_foto_sello', 'muelle_cf_imei'])

    await flush()
    // Rolled back cleanly on refusal
    expect(rowsBefore()).toEqual(['muelle_cf_imei', 'muelle_cf_foto_sello'])
    expect(state.toastError).toHaveBeenCalled()
  })

  it('blocks non-owner staff from adding, editing, reordering, or archiving', async () => {
    await mountPage({ can_manage: false })
    expect(host.querySelector('[data-campos-solo-lectura]')).not.toBeNull()
    expect(host.querySelector('[data-campos-agregar-phone]')).toBeNull()
    expect(host.querySelector('[data-campo-subir="muelle_cf_imei"]')).toBeNull()
    expect(
      host.querySelector('[data-campo-editar="muelle_cf_imei"]').disabled,
    ).toBe(true)
    expect(host.querySelector('[data-campos-archivados]')).toBeNull()
  })
})

describe('CustomFieldsSection (all 7 types + photo resize + MediaViewer + rollback)', () => {
  let app
  let host

  beforeEach(() => {
    clearCustomFieldsCache()
    state.call.mockReset()
    state.toastSuccess.mockReset()
    state.toastError.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    app = null
    host = null
  })

  const ALL_SEVEN_PAYLOAD = () => ({
    doctype: 'Item',
    name: 'ITEM-001',
    can_edit: true,
    can_manage: true,
    fields: [
      {
        fieldname: 'muelle_cf_texto',
        label: 'IMEI',
        fieldtype: 'Data',
        en_ficha: true,
      },
      {
        fieldname: 'muelle_cf_entero',
        label: 'Días garantía',
        fieldtype: 'Int',
        en_ficha: true,
      },
      {
        fieldname: 'muelle_cf_decimal',
        label: 'Peso kg',
        fieldtype: 'Float',
        en_ficha: true,
      },
      {
        fieldname: 'muelle_cf_fecha',
        label: 'Vence',
        fieldtype: 'Date',
        en_ficha: true,
      },
      {
        fieldname: 'muelle_cf_lista',
        label: 'Estado sello',
        fieldtype: 'Select',
        options: ['Intacto', 'Roto'],
        en_ficha: true,
      },
      {
        fieldname: 'muelle_cf_check',
        label: 'Incluye cargador',
        fieldtype: 'Check',
        en_ficha: true,
      },
      {
        fieldname: 'muelle_cf_foto',
        label: 'Foto del sello',
        fieldtype: 'Attach Image',
        en_ficha: true,
      },
    ],
    values: {
      muelle_cf_texto: 'ABC-123',
      muelle_cf_entero: 90,
      muelle_cf_decimal: 1.5,
      muelle_cf_fecha: '2026-12-31',
      muelle_cf_lista: 'Intacto',
      muelle_cf_check: 0,
      muelle_cf_foto: '/private/files/sello_inicial.jpg',
    },
  })

  async function mountSection(props = {}) {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { render: () => null } },
        { path: '/negocio/campos', component: { render: () => null } },
      ],
    })
    await router.push('/')
    await router.isReady()

    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      render: () =>
        h(CustomFieldsSection, {
          doctype: 'Item',
          name: 'ITEM-001',
          initialData: ALL_SEVEN_PAYLOAD(),
          ...props,
        }),
    })
    app.config.globalProperties.__ = (s, args) => {
      if (!Array.isArray(args)) return s
      return s.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ''))
    }
    app.use(router)
    app.mount(host)
    await flush()
  }

  it('renders and saves text, int, float, date, select, and check with optimistic toggle & rollback on error', async () => {
    await mountSection()
    // All 7 fields rendered
    for (const key of [
      'muelle_cf_texto',
      'muelle_cf_entero',
      'muelle_cf_decimal',
      'muelle_cf_fecha',
      'muelle_cf_lista',
      'muelle_cf_check',
      'muelle_cf_foto',
    ]) {
      expect(host.querySelector(`[data-cf-field="${key}"]`)).not.toBeNull()
    }

    // Check switch saves optimistically
    state.call.mockResolvedValueOnce({ values: { muelle_cf_check: 1 } })
    const toggle = host.querySelector('[data-cf-input="muelle_cf_check"]')
    toggle.click()
    await nextTick()
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await flush()
    expect(state.call).toHaveBeenCalledWith(
      'doco.erp_experience.campos_propios.save_record_custom_fields',
      {
        doctype: 'Item',
        name: 'ITEM-001',
        values: JSON.stringify({ muelle_cf_check: 1 }),
      },
    )

    // Select change saves immediately
    state.call.mockResolvedValueOnce({ values: { muelle_cf_lista: 'Roto' } })
    const select = host.querySelector('[data-cf-input="muelle_cf_lista"]')
    select.value = 'Roto'
    select.dispatchEvent(new Event('change'))
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.campos_propios.save_record_custom_fields',
      {
        doctype: 'Item',
        name: 'ITEM-001',
        values: JSON.stringify({ muelle_cf_lista: 'Roto' }),
      },
    )

    // Text blur rolls back when server refuses
    state.call.mockRejectedValueOnce({ messages: ['Sin permiso de escritura'] })
    const textInput = host.querySelector('[data-cf-input="muelle_cf_texto"]')
    textInput.value = 'NUEVO-999'
    textInput.dispatchEvent(new Event('input'))
    textInput.dispatchEvent(new Event('blur'))
    await flush()
    expect(textInput.value).toBe('ABC-123')
    expect(state.toastError).toHaveBeenCalled()
  })

  it('resizes uploaded photo via prepareImage (<=2000px), uploads attachment, and opens in-app MediaViewer (never a raw tab)', async () => {
    const rawFile = new File(['big-bytes'], 'camara.jpg', {
      type: 'image/jpeg',
    })
    const resizedFile = new File(['small'], 'camara_2000.jpg', {
      type: 'image/jpeg',
    })
    const preparePhoto = vi.fn().mockResolvedValue(resizedFile)
    const uploadPhoto = vi.fn().mockResolvedValue({
      file_url: '/private/files/camara_2000.jpg',
    })
    await mountSection({ preparePhoto, uploadPhoto })

    // Verify no target="_blank" link exists for the photo
    expect(host.querySelector('a[target="_blank"]')).toBeNull()

    // Pick a photo via camera input
    state.call.mockResolvedValueOnce({
      values: { muelle_cf_foto: '/private/files/camara_2000.jpg' },
    })
    const input = host.querySelector('[data-cf-camera-input="muelle_cf_foto"]')
    Object.defineProperty(input, 'files', {
      value: [rawFile],
      configurable: true,
    })
    input.dispatchEvent(new Event('change'))
    await flush()

    expect(preparePhoto).toHaveBeenCalledWith(rawFile, {
      maxSide: 2000,
      keepPng: false,
    })
    expect(uploadPhoto).toHaveBeenCalledWith({
      doctype: 'Item',
      name: 'ITEM-001',
      file: resizedFile,
      isPrivate: true,
    })
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.campos_propios.save_record_custom_fields',
      {
        doctype: 'Item',
        name: 'ITEM-001',
        values: JSON.stringify({
          muelle_cf_foto: '/private/files/camara_2000.jpg',
        }),
      },
    )

    // Tap thumbnail -> opens in-app MediaViewer
    host.querySelector('[data-cf-photo-open="muelle_cf_foto"]').click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-ui-viewer]')).not.toBeNull()
    })
    expect(
      host.querySelector('[data-ui-viewer-photo]').getAttribute('src'),
    ).toBe('/private/files/camara_2000.jpg')

    // Remove photo from MediaViewer actions
    state.call.mockResolvedValueOnce({ values: { muelle_cf_foto: '' } })
    host.querySelector('[data-cf-viewer-remove]').click()
    await flush()
    expect(
      host.querySelector('[data-cf-photo-open="muelle_cf_foto"]'),
    ).toBeNull()
  })

  it('respects read-only staff permissions (disables controls and hides manage link)', async () => {
    await mountSection({
      initialData: {
        ...ALL_SEVEN_PAYLOAD(),
        can_edit: false,
        can_manage: false,
      },
    })
    expect(host.querySelector('[data-cf-manage-link]')).toBeNull()
    expect(
      host.querySelector('[data-cf-camera-btn="muelle_cf_foto"]'),
    ).toBeNull()
    expect(
      host.querySelector('[data-cf-input="muelle_cf_texto"]').disabled,
    ).toBe(true)
    expect(
      host.querySelector('[data-cf-input="muelle_cf_check"]').disabled,
    ).toBe(true)
    // Staff can still view existing photo in MediaViewer
    expect(
      host.querySelector('[data-cf-photo-open="muelle_cf_foto"]'),
    ).not.toBeNull()
  })
})
