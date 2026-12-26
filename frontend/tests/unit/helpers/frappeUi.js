// Direct subpath loaders for `frappe-ui` exports so unit specs load only the
// real components and helpers their surface uses instead of compiling all ~60
// SFCs in the package barrel.
const loadConfig = () =>
  import('../../../node_modules/frappe-ui/src/utils/config.ts')
const loadDayjs = () =>
  import('../../../node_modules/frappe-ui/src/utils/dayjs.ts')
const loadResources = () =>
  import('../../../node_modules/frappe-ui/src/resources/index.ts')
const loadDatePicker = () => import('frappe-ui-components/DatePicker/index.ts')
const loadTabs = () => import('frappe-ui-components/Tabs/index.ts')
const loadFileUpload = () =>
  import('../../../node_modules/frappe-ui/src/utils/useFileUpload.ts')
const loadColorScheme = () =>
  import('../../../node_modules/frappe-ui/src/composables/useColorScheme.ts')

const LOADERS = {
  Avatar: () => import('frappe-ui-components/Avatar/index.ts'),
  Badge: () => import('frappe-ui-components/Badge/index.ts'),
  BottomSheet: () => import('frappe-ui-components/BottomSheet/index.ts'),
  Breadcrumbs: () => import('frappe-ui-components/Breadcrumbs/index.ts'),
  Button: () => import('frappe-ui-components/Button/index.ts'),
  Checkbox: () => import('frappe-ui-components/Checkbox/index.ts'),
  Combobox: () => import('frappe-ui-components/Combobox/index.ts'),
  DatePicker: loadDatePicker,
  DateRangePicker: loadDatePicker,
  DateTimePicker: loadDatePicker,
  Dialog: () => import('frappe-ui-components/Dialog/index.ts'),
  Dialogs: async () => ({
    Dialogs: (await import('frappe-ui-components/Dialogs.vue')).default,
  }),
  Dropdown: () => import('frappe-ui-components/Dropdown/index.ts'),
  Duration: () => import('frappe-ui-components/Duration/index.ts'),
  ErrorMessage: () => import('frappe-ui-components/ErrorMessage/index.ts'),
  FileUploader: () => import('frappe-ui-components/FileUploader/index.ts'),
  FormControl: () => import('frappe-ui-components/FormControl/index.ts'),
  FormLabel: () => import('frappe-ui-components/FormLabel/index.ts'),
  HoverCard: () => import('frappe-ui-components/HoverCard/index.ts'),
  ItemListRow: () => import('frappe-ui-components/ItemListRow/index.ts'),
  LoadingIndicator: () =>
    import('frappe-ui-components/LoadingIndicator/index.ts'),
  Password: () => import('frappe-ui-components/Password/index.ts'),
  Popover: () => import('frappe-ui-components/Popover/index.ts'),
  Rating: () => import('frappe-ui-components/Rating/index.ts'),
  Select: () => import('frappe-ui-components/Select/index.ts'),
  Switch: () => import('frappe-ui-components/Switch/index.ts'),
  Tabs: loadTabs,
  TabList: loadTabs,
  TabTrigger: loadTabs,
  TabPanel: loadTabs,
  Textarea: () => import('frappe-ui-components/Textarea/index.ts'),
  TextInput: () => import('frappe-ui-components/TextInput/index.ts'),
  TimePicker: () => import('frappe-ui-components/TimePicker/index.ts'),
  Tooltip: () => import('frappe-ui-components/Tooltip/index.ts'),
  ToastProvider: async () => ({
    ToastProvider: (
      await import('frappe-ui-components/Toast/ToastProvider.vue')
    ).default,
  }),
  toast: () =>
    import('../../../node_modules/frappe-ui/src/components/Toast/toast.ts'),
  dialog: () => import('../../../node_modules/frappe-ui/src/utils/dialog.ts'),
  call: async () => ({
    call: (await import('../../../node_modules/frappe-ui/src/utils/call.ts'))
      .default,
  }),
  frappeRequest: () =>
    import('../../../node_modules/frappe-ui/src/utils/frappeRequest.ts'),
  getConfig: loadConfig,
  setConfig: loadConfig,
  dayjs: loadDayjs,
  dayjsLocal: loadDayjs,
  debounce: async () => ({
    debounce: (
      await import('../../../node_modules/frappe-ui/src/utils/debounce.ts')
    ).default,
  }),
  FrappeUI: async () => ({
    FrappeUI: (
      await import('../../../node_modules/frappe-ui/src/utils/plugin.ts')
    ).default,
  }),
  FileUploadHandler: async () => ({
    FileUploadHandler: (
      await import(
        '../../../node_modules/frappe-ui/src/utils/fileUploadHandler.ts'
      )
    ).default,
  }),
  upload: loadFileUpload,
  UploadError: loadFileUpload,
  useFileUpload: loadFileUpload,
  usePageMeta: () =>
    import('../../../node_modules/frappe-ui/src/utils/pageMeta.ts'),
  useColorScheme: loadColorScheme,
  useResolvedColorScheme: loadColorScheme,
  createResource: loadResources,
  getCachedResource: loadResources,
  createListResource: loadResources,
  getCachedListResource: loadResources,
  createDocumentResource: loadResources,
  getCachedDocumentResource: loadResources,
  onDocUpdate: loadResources,
  resourcesPlugin: loadResources,
}

export async function frappeUi(names = [], overrides = {}) {
  const skip = new Set(Object.keys(overrides))
  const seen = new Set()
  const out = {}
  const needed = names.filter((name) => !skip.has(name))
  for (const name of needed) {
    if (!(name in LOADERS))
      throw new Error(`frappeUi helper: unknown export "${name}"`)
  }
  const mods = await Promise.all(
    needed.map((name) => {
      const load = LOADERS[name]
      if (seen.has(load)) return null
      seen.add(load)
      return load()
    }),
  )
  for (const mod of mods) {
    if (mod) Object.assign(out, mod)
  }
  return { ...out, ...overrides }
}
