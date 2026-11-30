<template>
  <!-- Más › Tiendas (doco erp_experience/tiendas.py, S50): the business's stores
       on one page for the owner: each store's registers, safes and the people
       who run it, with what each one moves through the assistant; the switch
       that lets the managers run their store through the assistant. A tap
       saves; a refusal puts it back. -->
  <div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-tiendas>
    <AppBar
      v-if="isPhone"
      back
      :back-label="__('More')"
      :title="__('Stores')"
      :bell="false"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-3xl space-y-5 px-4 pb-28 pt-3 lg:px-6">
        <h1 v-if="!isPhone" class="text-2xl font-semibold text-ink-gray-9">
          {{ __('Stores') }}
        </h1>
        <p
          v-if="problem"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          {{ problem }}
          <Button
            v-if="!page"
            class="ml-2 min-h-11"
            :label="__('Retry')"
            @click="load"
          />
        </p>
        <div v-if="!page && !problem" role="status" class="space-y-3">
          <div class="h-16 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-28 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <template v-else-if="page">
          <ListGroup data-tiendas-ajustes>
            <div class="px-4 py-2">
              <Switch
                :model-value="Boolean(page.ajustes.encargados_asistente)"
                :label="__('Managers through the assistant')"
                :disabled="busy.has('encargados_asistente')"
                data-tiendas-encargados
                @update:model-value="
                  (v) => save({ encargados_asistente: v ? 1 : 0 })
                "
              />
              <p class="pb-1 text-sm text-ink-gray-6" data-tiendas-estado>
                {{ managersLine }}
              </p>
            </div>
            <div class="px-4 py-2" data-tiendas-utilidad>
              <ChipRow
                :label="__('Shared expenses in the profit per store')"
                :options="[
                  { value: 'aparte', label: __('On their own line') },
                  { value: 'por_ventas', label: __('Spread by sales') },
                ]"
                :selected="[page.ajustes.gastos_compartidos || 'aparte']"
                testid="tiendas-gastos"
                @pick="(keys) => save({ gastos_compartidos: keys[0] })"
              />
              <div
                v-if="page.separar"
                class="flex flex-wrap items-center gap-3 py-2"
                data-tiendas-separar
              >
                <p class="min-w-0 flex-1 text-sm text-ink-gray-7">
                  {{
                    __(
                      'Some stores share one cost center, so their profit reads together.',
                    )
                  }}
                </p>
                <Button
                  class="min-h-11"
                  :label="__('Separate the profit per store')"
                  :loading="busy.has('separar')"
                  @click="separate"
                />
              </div>
            </div>
          </ListGroup>

          <EmptyState
            v-if="!page.tiendas.length"
            icon="lucide-store"
            :title="__('No stores yet')"
          />

          <ListGroup
            v-for="store in page.tiendas"
            :key="store.key"
            tag="ul"
            :aria-label="store.label"
            :data-tienda="store.key"
          >
            <li class="px-4 py-3">
              <span class="title-face block text-lg text-ink-gray-9">{{
                store.label
              }}</span>
              <span
                v-if="manyCompanies"
                class="block text-sm text-ink-gray-6"
                >{{ store.company }}</span
              >
              <span class="num block text-sm text-ink-gray-7" data-tienda-mes>{{
                monthLine(store)
              }}</span>
            </li>
            <li
              v-if="store.registros.length"
              class="flex min-h-12 items-center gap-3 px-4 py-2"
            >
              <span
                class="lucide-monitor size-4 flex-none text-ink-gray-6"
                aria-hidden="true"
              />
              <span
                class="min-w-0 flex-1 break-words text-base text-ink-gray-8"
              >
                {{ store.registros.join(', ') }}
              </span>
            </li>
            <li
              v-for="safe in store.cajas_fuertes"
              :key="safe.name"
              class="flex min-h-12 items-center gap-3 px-4 py-2"
            >
              <span
                class="lucide-vault size-4 flex-none text-ink-gray-6"
                aria-hidden="true"
              />
              <span
                class="min-w-0 flex-1 break-words text-base text-ink-gray-8"
              >
                {{ safe.title }}
              </span>
            </li>
            <li v-for="person in store.encargados" :key="person.user">
              <RouterLink
                v-if="person.employee"
                :to="`/equipo/persona/${encodeURIComponent(person.employee)}`"
                class="state-layer flex min-h-14 items-center gap-3 px-4 py-2"
                :data-tienda-encargado="person.user"
              >
                <span
                  class="lucide-user-round size-4 flex-none text-ink-gray-6"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1">
                  <span class="block break-words text-base text-ink-gray-9">{{
                    person.name
                  }}</span>
                  <span class="num block text-sm text-ink-gray-6">{{
                    reach(person, store.currency)
                  }}</span>
                </span>
                <span
                  class="lucide-chevron-right size-4 flex-none text-ink-gray-5"
                  aria-hidden="true"
                />
              </RouterLink>
              <div
                v-else
                class="flex min-h-14 items-center gap-3 px-4 py-2"
                :data-tienda-encargado="person.user"
              >
                <span
                  class="lucide-user-round size-4 flex-none text-ink-gray-6"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1">
                  <span class="block break-words text-base text-ink-gray-9">{{
                    person.name
                  }}</span>
                  <span class="num block text-sm text-ink-gray-6">{{
                    reach(person, store.currency)
                  }}</span>
                </span>
              </div>
            </li>
          </ListGroup>
        </template>
      </div>
    </div>
  </div>
</template>
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { Button, call, toast } from 'frappe-ui'
import { AppBar, EmptyState, ListGroup, Switch } from '@/components/ui'
import ChipRow from '@/components/asistente/ChipRow.vue'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { errorText } from '@/utils/errorText'
import { formatMoney } from '@/utils/display'

const API = 'doco.erp_experience.tiendas.'
const page = ref(null)
const problem = ref('')
const busy = reactive(new Set())

const manyCompanies = computed(
  () => new Set((page.value?.tiendas || []).map((t) => t.company)).size > 1,
)
const managersLine = computed(() =>
  page.value?.ajustes?.encargados_asistente
    ? __(
        'Each manager does their store’s cash, waste, stock and team cards in their chat, up to their limits in Equipo; above them, it comes to you to approve.',
      )
    : __('Off: only you run the assistant’s cards.'),
)

function amount(value, currency) {
  if (value === null || value === undefined) return __('no limit')
  return formatMoney(value, currency)
}
function reach(person, currency) {
  if (person.tope_tarjeta === 0 || person.tope_dia === 0)
    return __('Moves no money through the assistant')
  return __('{0} per card, {1} a day', [
    amount(person.tope_tarjeta, currency),
    amount(person.tope_dia, currency),
  ])
}

function monthLine(store) {
  const line = __('This month: sales {0}, profit {1}', [
    formatMoney(store.ventas_mes, store.currency),
    formatMoney(store.utilidad_mes, store.currency),
  ])
  return store.comparte_centro
    ? `${line} · ${__('together with another store')}`
    : line
}

async function separate() {
  if (busy.has('separar')) return
  busy.add('separar')
  try {
    page.value = await call(API + 'separar_utilidad')
    toast.success(__('Each store now has its own profit.'))
  } catch (error) {
    toast.error(errorText(error, __('It was not saved. Try again.')))
  } finally {
    busy.delete('separar')
  }
}

async function load() {
  problem.value = ''
  try {
    page.value = await call(API + 'pagina')
  } catch (error) {
    problem.value = errorText(
      error,
      __('The stores could not open. Try again.'),
    )
  }
}
onMounted(load)

async function save(changes) {
  const key = Object.keys(changes)[0]
  const before = JSON.parse(JSON.stringify(page.value))
  page.value.ajustes[key] = changes[key]
  busy.add(key)
  try {
    page.value = await call(API + 'guardar', { cambios: changes })
  } catch (error) {
    page.value = before
    toast.error(errorText(error, __('It was not saved. Try again.')))
  } finally {
    busy.delete(key)
  }
}
</script>
