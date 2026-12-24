<!--
  SocialStockHold — one switch per branch: a scheduled post whose products all ran out
  waits for a person instead of going out. It saves on the tap.
  Server: doco_marketing api/social_retry.py stock_settings / set_stock_hold.
-->
<template>
  <section v-if="shops.length" data-testid="social-stock-hold">
    <h3 class="mb-2 text-base-medium text-ink-gray-8">
      {{ __('Detener publicaciones de productos agotados') }}
    </h3>
    <ListGroup>
      <div v-for="s in shops" :key="s.name" class="px-4 py-1">
        <Switch
          :label="s.shop_name || s.name"
          :model-value="Boolean(s.on)"
          :disabled="!canEdit || saving[s.name]"
          :data-testid="`stock-hold-${s.name}`"
          @update:model-value="(on) => turn(s, on)"
        />
      </div>
    </ListGroup>
    <p v-if="problem" role="alert" class="mt-2 text-[0.8125rem] text-ink-red-6">
      {{ problem }}
    </p>
  </section>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { call } from 'frappe-ui'
import ListGroup from '@/components/ui/ListGroup.vue'
import Switch from '@/components/ui/Switch.vue'
import { errorText } from '@/utils/errorText'

const API = 'doco_marketing.api.social_retry.'
const shops = ref([])
const canEdit = ref(false)
const saving = reactive({})
const problem = ref('')

onMounted(async () => {
  try {
    const out = await call(`${API}stock_settings`)
    canEdit.value = Boolean(out?.can_edit)
    shops.value = out?.shops || []
  } catch {
    // An older server has no such switch: the rest of the page is still useful.
    shops.value = []
  }
})

async function turn(shop, on) {
  const before = shop.on
  shop.on = on ? 1 : 0
  saving[shop.name] = true
  problem.value = ''
  try {
    const out = await call(`${API}set_stock_hold`, {
      shop: shop.name,
      on: shop.on,
    })
    shop.on = out.on
  } catch (error) {
    shop.on = before
    problem.value = errorText(error, __('No se pudo guardar.'))
  } finally {
    delete saving[shop.name]
  }
}
</script>
