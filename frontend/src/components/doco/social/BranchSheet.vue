<!--
  BranchSheet — «Sucursales» of Redes, for its managers: who plans the posts of each
  branch, and whether a post waits when its products run out (SocialStockHold). The rest
  of a branch (its account, its words) is in Ajustes. Server: doco_marketing
  api/social_today.get_people, api/social.assign_employee.
-->
<template>
  <BottomSheet
    :open="open"
    :title="__('Sucursales')"
    @update:open="(on) => emit('update:open', on)"
  >
    <div class="space-y-5">
      <ChipGroup
        v-if="shopOptions.length > 1"
        v-model="shop"
        :options="
          shopOptions.map((s) => ({ value: s.name, label: s.shop_name }))
        "
        :allow-empty="false"
        :label="__('Sucursal')"
        testid="branch"
      />
      <section :aria-label="__('Quién publica aquí')">
        <p class="mb-1.5 text-xs font-medium text-ink-gray-7">
          {{ __('Quién publica aquí') }}
        </p>
        <p v-if="problem" role="alert" class="mb-2 text-sm text-ink-red-7">
          {{ problem }}
        </p>
        <ListGroup v-if="people">
          <p
            v-if="!people.assigned.length"
            class="px-4 py-3 text-base text-ink-gray-7"
          >
            {{ __('Nadie todavía. Los gestores ven todas las sucursales.') }}
          </p>
          <div
            v-for="p in people.assigned"
            :key="p.user"
            class="flex min-h-12 items-center gap-3 pl-4 pr-1"
          >
            <span class="min-w-0 flex-1 truncate text-base text-ink-gray-9">{{
              p.full_name
            }}</span>
            <button
              type="button"
              class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7 disabled:opacity-40"
              :disabled="busy"
              :aria-label="__('Quitar a {0}', [p.full_name])"
              :title="__('Quitar')"
              data-testid="branch-remove"
              @click="change('unassign_employee', p)"
            >
              <span class="lucide-x size-5" aria-hidden="true" />
            </button>
          </div>
        </ListGroup>
        <Field
          v-if="people?.available.length"
          v-model="added"
          type="select"
          class="mt-2"
          :label="__('Agregar a alguien')"
          :disabled="busy"
          :options="[
            { value: '', label: __('Elige una persona') },
            ...people.available.map((p) => ({
              value: p.user,
              label: p.full_name,
            })),
          ]"
          data-testid="branch-add"
          @update:model-value="add"
        />
      </section>
      <SocialStockHold />
    </div>
  </BottomSheet>
</template>

<script setup>
import { nextTick, ref, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import { BottomSheet, ChipGroup, Field, ListGroup } from '@/components/ui'
import SocialStockHold from '@/components/Settings/SocialStockHold.vue'
import { TODAY } from '@/composables/socialToday'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  open: { type: Boolean, default: false },
  shopOptions: { type: Array, default: () => [] },
  /** The branch on screen, when there is one. */
  start: { type: String, default: '' },
})
const emit = defineEmits(['update:open'])

const shop = ref('')
const people = ref(null)
const problem = ref('')
const busy = ref(false)
const added = ref('')

watch(
  () => props.open,
  (open) => {
    if (open) shop.value = props.start || props.shopOptions[0]?.name || ''
  },
  { immediate: true },
)
watch([shop, () => props.open], ([, open]) => open && load(), {
  immediate: true,
})

async function load() {
  const asked = shop.value
  if (!asked) return
  problem.value = ''
  try {
    const answer = await call(`${TODAY}get_people`, { shop: asked })
    if (asked === shop.value) people.value = answer
  } catch (error) {
    if (asked !== shop.value) return
    people.value = null
    problem.value = errorText(error, __('No se pudo leer quién publica.'))
  }
}

async function change(method, person) {
  busy.value = true
  problem.value = ''
  try {
    await call(`doco_marketing.api.social.${method}`, {
      user: person.user,
      shop: shop.value,
    })
    toast.success(
      method === 'assign_employee'
        ? __('{0} ya publica aquí', [person.full_name])
        : __('{0} ya no publica aquí', [person.full_name]),
    )
    await load()
  } catch (error) {
    problem.value = errorText(error, __('No se pudo guardar.'))
  } finally {
    busy.value = false
  }
}
async function add(user) {
  const person = people.value?.available.find((p) => p.user === user)
  if (person) await change('assign_employee', person)
  await nextTick()
  added.value = ''
}
</script>
