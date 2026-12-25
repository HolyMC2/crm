import { computed, ref } from 'vue'
import { call, toast } from 'frappe-ui'
import * as muelleShell from '@/composables/muelleShell'
import { errorText } from '@/utils/errorText'

export const ALL_SHOPS = '__all__'
export const SHOP_SETTINGS_API = 'doco.erp_experience.tiendas_ajustes.'

// Local override written immediately when the worker switches shops so every
// mounted component updates in 1 tap before the background boot refresh returns.
const localContext = ref(null)
export const switchingShop = ref(false)
export const shopSwitchRevision = ref(0)

export const shopContext = computed(
  () =>
    localContext.value || muelleShell.shellBoot?.value?.shop_context || null,
)

export const authorizedShops = computed(() => shopContext.value?.shops || [])

// Multi-shop picker is shown ONLY when the worker has access to >1 shop.
export const hasMultipleShops = computed(() => authorizedShops.value.length > 1)

export const activeShop = computed(() => shopContext.value?.active_shop || '')

export function labelForShop(shopId, shops = authorizedShops.value) {
  if (!shopId || shopId === ALL_SHOPS) return __('All shops')
  const hit = (shops || []).find((row) => row.name === shopId)
  return hit?.label || hit?.shop_name || shopId
}

export const activeShopLabel = computed(() => {
  if (!shopContext.value) return ''
  return (
    shopContext.value.active_label ||
    labelForShop(activeShop.value, authorizedShops.value)
  )
})

export async function refreshShopContext() {
  const ctx = await call(`${SHOP_SETTINGS_API}get_shop_context`)
  localContext.value = ctx
  if (muelleShell.shellBoot?.value) {
    muelleShell.shellBoot.value = {
      ...muelleShell.shellBoot.value,
      shop_context: ctx,
    }
  }
  return ctx
}

export async function selectSessionShop(shop) {
  if (switchingShop.value) return null
  switchingShop.value = true
  try {
    const ctx = await call(`${SHOP_SETTINGS_API}set_session_shop`, { shop })
    localContext.value = ctx
    if (muelleShell.shellBoot?.value) {
      muelleShell.shellBoot.value = {
        ...muelleShell.shellBoot.value,
        shop_context: ctx,
      }
    }
    shopSwitchRevision.value += 1
    // Refresh the cached shell boot in the background so scope-dependent modules stay in sync.
    muelleShell.loadShell?.({ refresh: true })?.catch?.(() => {})
    return ctx
  } catch (error) {
    toast.error(
      errorText(error, __('The active shop could not be changed. Try again.')),
    )
    throw error
  } finally {
    switchingShop.value = false
  }
}

export function listShopSettings() {
  return call(`${SHOP_SETTINGS_API}list_shops`)
}

export function saveShopSettings(shop, values) {
  return call(`${SHOP_SETTINGS_API}save_shop_settings`, { shop, values })
}

export function resetShopContextForTests() {
  localContext.value = null
  switchingShop.value = false
  shopSwitchRevision.value = 0
}
