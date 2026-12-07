// The memories a screen lists and what a tap does to them, over doco's memorias_api,
// as the session's person. `args()` are listar's arguments (one record, or Ajustes' filter).
import { errorText } from '@/utils/errorText'
import { call, toast } from 'frappe-ui'
import { reactive } from 'vue'
import { API, addPayload, editPayload } from './memoria'
import { pageRead } from '@/utils/recordPage'

export function useMemorias(args) {
  const state = reactive({
    rows: [],
    money: false,
    currency: '',
    canAddShop: false,
    loaded: false,
    error: '',
    sheetOpen: false,
    editing: null,
    saving: false,
    sheetError: '',
    forgetting: '',
  })

  async function load() {
    const params = args()
    if (!params) return
    try {
      // A record page's one read carries the first one (utils/recordPage).
      const hit = await pageRead(`${API}.listar`, params)
      const got = hit ? hit.data : await call(`${API}.listar`, params)
      Object.assign(state, {
        rows: got?.rows || [],
        money: Boolean(got?.money),
        currency: got?.currency || '',
        canAddShop: Boolean(got?.can_add_shop),
        error: '',
      })
    } catch (err) {
      state.rows = []
      state.error = errorText(err, __('Could not load the memories.'))
    } finally {
      state.loaded = true
    }
  }

  function openAdd() {
    Object.assign(state, { editing: null, sheetError: '', sheetOpen: true })
  }

  function openEdit(row) {
    Object.assign(state, { editing: row, sheetError: '', sheetOpen: true })
  }

  async function save(draft, record) {
    state.saving = true
    state.sheetError = ''
    try {
      if (state.editing) {
        await call(`${API}.editar`, editPayload(state.editing, draft))
        toast.success(__('Memory saved'))
      } else {
        const made = await call(`${API}.agregar`, addPayload(record, draft))
        toast.success(
          made?.downgraded
            ? __('Saved only for you: the owner keeps the shop’s memories')
            : __('Memory saved'),
        )
      }
      state.sheetOpen = false
      await load()
    } catch (err) {
      state.sheetError = errorText(err, __('Could not save. Try again.'))
    } finally {
      state.saving = false
    }
  }

  async function forget(row) {
    state.forgetting = row.name
    try {
      await call(`${API}.olvidar`, { memoria: row.name })
      toast.success(__('Memory deleted'))
      await load()
    } catch (err) {
      state.error = errorText(err, __('Could not delete it. Try again.'))
    } finally {
      state.forgetting = ''
    }
  }

  return { state, load, openAdd, openEdit, save, forget }
}
