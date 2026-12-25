<template>
  <!-- Más › Tiendas (doco erp_experience/tiendas.py, S50): the business's stores
       on one page for the owner: each store's registers, safes and the people
       who run it, with what each one moves through the assistant; the switch
       that lets the managers run their store through the assistant. A tap
       saves; a refusal puts it back. A business without a store makes its
       first one here from what it already has (`primera`); ?crear=1 opens
       that sheet, which is also the one for every other store. -->
  <div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-tiendas>
    <AppBar
      v-if="isPhone"
      back
      :back-label="caller ? __('Back to {0}', [caller.label]) : __('More')"
      :title="__('Stores', null, 'Shell')"
      :bell="false"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-3xl space-y-5 px-4 pb-28 pt-3 lg:px-6">
        <div v-if="!isPhone">
          <a
            v-if="caller"
            :href="caller.to"
            class="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-gray-7 hover:text-ink-gray-9"
            data-tiendas-volver
            @click="goBack"
            ><span class="lucide-arrow-left size-4" aria-hidden="true" />{{
              __('Back to {0}', [caller.label])
            }}</a
          >
          <h1 class="text-2xl font-semibold text-ink-gray-9">
            {{ __('Stores', null, 'Shell') }}
          </h1>
        </div>
        <EmptyState
          v-if="failure"
          v-bind="failure"
          data-tiendas-error
          @action="load"
        />
        <div v-else-if="!page" role="status" class="space-y-3">
          <div class="h-16 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-28 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <template v-else>
          <EmptyState
            v-if="!page.tiendas.length"
            :title="
              page.primera
                ? __('Your first store is still to be created')
                : __('No stores yet')
            "
          />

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
            <div class="px-4 py-2">
              <Switch
                :model-value="Boolean(page.ajustes.mostrar_en_mis_negocios)"
                :label="__('Show this business in my other businesses')"
                :disabled="busy.has('mostrar_en_mis_negocios')"
                data-tiendas-negocios
                @update:model-value="
                  (v) => save({ mostrar_en_mis_negocios: v ? 1 : 0 })
                "
              />
              <p
                class="pb-1 text-sm text-ink-gray-6"
                data-tiendas-negocios-estado
              >
                {{ businessesLine }}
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
                <p class="min-w-0 flex-1 basis-60 text-sm text-ink-gray-7">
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

          <ListGroup
            v-for="store in page.tiendas"
            :key="store.key"
            tag="ul"
            :aria-label="store.label"
            :data-tienda="store.key"
          >
            <li class="flex items-start justify-between gap-3 px-4 py-3">
              <div class="min-w-0 flex-1">
                <span class="title-face block text-lg text-ink-gray-9">{{
                  store.label
                }}</span>
                <span
                  v-if="manyCompanies"
                  class="block text-sm text-ink-gray-6"
                  >{{ store.company }}</span
                >
                <span
                  class="num block text-sm text-ink-gray-7"
                  data-tienda-mes
                  >{{ monthLine(store) }}</span
                >
                <span
                  v-if="shopSummaryLine(store)"
                  class="num mt-0.5 block text-xs text-ink-gray-6"
                  data-tienda-ajustes-resumen
                >
                  {{ shopSummaryLine(store) }}
                </span>
              </div>
              <Button
                class="min-h-11 shrink-0"
                :label="__('Shop settings')"
                :data-tienda-ajustes-abrir="
                  store.shop_settings?.name || store.key
                "
                @click="
                  openSettingsSheet(store.shop_settings?.name || store.key)
                "
              />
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
    <!-- The one filled action: the first store, then others like it. -->
    <Fab
      v-if="page && (page.primera || page.tiendas.length)"
      :label="page.primera ? __('Create store') : __('Open another store')"
      icon="lucide-store"
      dock="extended"
      data-tiendas-abrir
      @click="openSheet"
    />
    <BottomSheet
      :open="sheet"
      :title="isFirst ? __('Create store') : __('Open another store')"
      :dismissible="!busy.has('abrir')"
      @update:open="(v) => !v && closeSheet()"
    >
      <div class="space-y-3" data-tiendas-abrir-hoja>
        <ChipRow
          v-if="page?.primera && page.tiendas.length"
          :options="[
            { value: 'primera', label: __('The one you already work') },
            { value: 'otra', label: __('A new one') },
          ]"
          :selected="[draft.cual]"
          testid="tiendas-abrir-cual"
          @pick="(keys) => start(keys[0])"
        />
        <Field
          v-model="draft.nombre"
          :label="
            isFirst ? __('Name of the store') : __('Name of the new store')
          "
          data-autofocus
          data-tiendas-abrir-nombre
          @update:model-value="preview = null"
        />
        <template v-if="isFirst">
          <Field
            v-if="companies.length > 1"
            :model-value="place.compania"
            type="select"
            :label="__('Company')"
            :options="companies"
            data-tiendas-abrir-compania
            @update:model-value="pickCompany"
          />
          <Field
            :model-value="draft.almacen"
            type="select"
            :label="__('Warehouse')"
            :options="warehouses"
            data-tiendas-abrir-almacen
            @update:model-value="pickWarehouse"
          />
        </template>
        <ChipRow
          v-if="!isFirst && page && page.tiendas.length > 1"
          :label="__('Like')"
          :options="
            page.tiendas.map((t) => ({ value: t.label, label: t.label }))
          "
          :selected="[draft.como]"
          testid="tiendas-abrir-como"
          @pick="(keys) => ((draft.como = keys[0]), (preview = null))"
        />
        <Field
          v-model="draft.encargado"
          :label="__('Who runs it')"
          data-tiendas-abrir-encargado
          @update:model-value="preview = null"
        />
        <dl
          v-if="isFirst"
          class="space-y-1 rounded-6 bg-surface-gray-1 p-3"
          data-tiendas-abrir-primera
        >
          <div
            v-for="fact in firstFacts"
            :key="fact.label"
            class="flex gap-2 text-sm"
          >
            <dt class="w-28 flex-none text-ink-gray-6">{{ fact.label }}</dt>
            <dd class="min-w-0 flex-1 break-words text-ink-gray-9">
              {{ fact.value }}
            </dd>
          </div>
        </dl>
        <ul
          v-if="preview?.ok"
          class="space-y-1 rounded-6 bg-surface-gray-1 p-3"
          data-tiendas-abrir-resumen
        >
          <li
            v-for="(value, key) in preview.summary"
            :key="key"
            class="flex gap-2 text-sm"
          >
            <span class="w-28 flex-none text-ink-gray-6">{{ key }}</span>
            <span class="min-w-0 flex-1 break-words text-ink-gray-9">{{
              value
            }}</span>
          </li>
          <li
            v-for="note in preview.plan.notes"
            :key="note"
            class="text-sm text-ink-gray-7"
          >
            {{ note }}
          </li>
        </ul>
        <Switch
          v-if="preview?.ok && preview.plan.entra"
          v-model="draft.entra"
          :label="
            __('{0} works in this shop in Mercado', [preview.plan.entra.nombre])
          "
          :description="shopLevelLabel(preview.plan.entra.level)"
          data-tiendas-abrir-entra
        />
        <p
          v-if="preview && !preview.ok"
          role="alert"
          class="text-sm text-ink-red-7"
          data-tiendas-abrir-error
        >
          {{ preview.message }}
        </p>
      </div>
      <template #actions>
        <Button
          variant="ghost"
          class="min-h-11"
          :label="__('Cancel')"
          :disabled="busy.has('abrir')"
          @click="closeSheet"
        />
        <Button
          variant="solid"
          class="min-h-11"
          :label="
            isFirst
              ? __('Create store')
              : preview?.ok
                ? __('Open the store')
                : __('Review', null, 'Tiendas')
          "
          :loading="busy.has('abrir') || busy.has('preparar')"
          :disabled="!draft.nombre.trim()"
          data-dialog-submit
          data-tiendas-abrir-boton
          @click="isFirst || preview?.ok ? openStore() : review()"
        />
      </template>
    </BottomSheet>
    <ShopSettingsSheet
      v-if="settingsSheet.mounted"
      v-model:open="settingsSheet.open"
      :shop-id="settingsSheet.shopId"
      :focus-goal="settingsSheet.focusGoal"
      @saved="load"
    />
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  Fab,
  Field,
  ListGroup,
  Switch,
} from '@/components/ui'
import ChipRow from '@/components/asistente/ChipRow.vue'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { shopLevelLabel } from '@/composables/useEquipo'
import { errorText } from '@/utils/errorText'
import { formatMoney } from '@/utils/display'
import { readFailure } from '@/utils/readFailure'
import { readReturn } from '@/vendor/muelle-shell/contracts'

const API = 'doco.erp_experience.tiendas.'
const ShopSettingsSheet = defineAsyncComponent(
  () => import('@/components/tiendas/ShopSettingsSheet.vue'),
)
const route = useRoute()
const router = useRouter()
const page = ref(null)
const failure = ref(null)
const busy = reactive(new Set())
const settingsSheet = reactive({
  mounted: false,
  open: false,
  shopId: '',
  focusGoal: false,
})

function openSettingsSheet(shopId = '', { focusGoal = false } = {}) {
  settingsSheet.mounted = true
  settingsSheet.shopId = shopId || ''
  settingsSheet.focusGoal = Boolean(focusGoal)
  settingsSheet.open = true
}

function shopSummaryLine(store) {
  const s = store?.shop_settings
  if (!s) return ''
  const parts = []
  if (s.default_price_list)
    parts.push(__('Price list: {0}', [s.default_price_list]))
  if (s.monthly_sales_target > 0)
    parts.push(
      __('Monthly goal: {0}', [
        formatMoney(s.monthly_sales_target, s.currency || store.currency),
      ]),
    )
  return parts.join(' · ')
}

// Who sent the owner here (Resultados, Mercado), for the way back.
const caller = computed(() =>
  readReturn(new URLSearchParams(route.query), { acceptLegacy: false }),
)
function goBack(event) {
  const { to } = caller.value
  if (!to.startsWith('/crm/') || event.metaKey || event.ctrlKey) return
  event.preventDefault()
  router.push(to.slice(4))
}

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

const businessesLine = computed(() =>
  page.value?.ajustes?.mostrar_en_mis_negocios
    ? __(
        'Your other businesses on Muelle see this one’s sales, profit, cash and stock in their assistant.',
      )
    : __('Off: your other businesses do not see this one.'),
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

let writeTail = Promise.resolve()
function enqueueWrite(task) {
  const run = writeTail.then(task, task)
  writeTail = run.catch(() => {})
  return run
}

function separate() {
  if (busy.has('separar')) return
  busy.add('separar')
  return enqueueWrite(async () => {
    try {
      page.value = await call(API + 'separar_utilidad')
      toast.success(__('Each store now has its own profit.'))
    } catch (error) {
      toast.error(errorText(error, __('It was not saved. Try again.')))
    } finally {
      busy.delete('separar')
    }
  })
}

const OPEN = 'doco.erp_experience.abrir_tienda.'
const sheet = ref(false)
const preview = ref(null)
const draft = reactive({
  cual: 'otra',
  nombre: '',
  como: '',
  encargado: '',
  almacen: '',
  // Whoever runs the new store enters it in Mercado: asked in the review, on.
  entra: true,
})

// The first store (`page.primera`): the server fills the sheet with what the
// business has, so it opens whole and one tap creates it.
const isFirst = computed(
  () => Boolean(page.value?.primera) && draft.cual === 'primera',
)
const places = computed(() => page.value?.primera?.lugares || [])
const place = computed(
  () => places.value.find((p) => p.almacen === draft.almacen) || {},
)
const companies = computed(() =>
  [...new Set(places.value.map((p) => p.compania))].map((name) => ({
    value: name,
    label: name,
  })),
)
const warehouses = computed(() =>
  places.value
    .filter((p) => p.compania === place.value.compania)
    .map((p) => ({ value: p.almacen, label: p.nombre })),
)
const firstFacts = computed(() => {
  const { juntas, equipo, precios } = page.value.primera
  const others = places.value.filter(
    (p) => p.almacen !== draft.almacen && p.cajas.length,
  )
  return [
    {
      label: __('Register', null, 'Tiendas'),
      value:
        (place.value.cajas || []).join(', ') ||
        __('{0} (new)', [
          draft.nombre.trim() || __('Register', null, 'Tiendas'),
        ]),
    },
    juntas &&
      others.length && {
        label: __('They go in too'),
        value: others.map((p) => p.tienda).join(', '),
      },
    equipo && { label: __('Your team'), value: equipo },
    precios && {
      label: __('Prices'),
      value: __(
        'A sale no longer saves a missing price: you set them in Products.',
      ),
    },
  ].filter(Boolean)
})
/** The name offered for a place: the business's, or the store's own when it works several. */
function suggested(almacen) {
  const { nombre, juntas, almacen: usual, lugares } = page.value.primera
  const at = lugares.find((p) => p.almacen === almacen)
  return juntas && almacen !== usual ? at?.tienda || nombre : nombre
}
function pickWarehouse(almacen) {
  if (draft.nombre === suggested(draft.almacen))
    draft.nombre = suggested(almacen)
  draft.almacen = almacen
  preview.value = null
}
function pickCompany(name) {
  pickWarehouse(places.value.find((p) => p.compania === name).almacen)
}

function start(cual) {
  draft.cual = cual
  draft.encargado = ''
  draft.como = page.value?.tiendas?.[0]?.label || ''
  draft.almacen = page.value?.primera?.almacen || ''
  draft.nombre = isFirst.value ? page.value.primera.nombre : ''
  draft.entra = true
  preview.value = null
}
function openSheet() {
  start(page.value?.primera ? 'primera' : 'otra')
  sheet.value = true
}
function closeSheet() {
  if (busy.has('abrir')) return
  sheet.value = false
}
function args() {
  if (isFirst.value)
    return {
      nombre: draft.nombre.trim(),
      encargado: draft.encargado.trim() || null,
      almacen: draft.almacen,
      primera: 1,
    }
  return {
    nombre: draft.nombre.trim(),
    como: draft.como || null,
    encargado: draft.encargado.trim() || null,
  }
}
async function review() {
  if (busy.has('preparar') || !draft.nombre.trim()) return
  busy.add('preparar')
  try {
    preview.value = await call(OPEN + 'preparar', args())
  } catch (error) {
    preview.value = {
      ok: false,
      message: errorText(error, __('It could not be checked. Try again.')),
    }
  } finally {
    busy.delete('preparar')
  }
}
async function openStore() {
  if (busy.has('abrir')) return
  busy.add('abrir')
  try {
    const asked = preview.value?.plan?.entra
      ? { entra: draft.entra ? 1 : 0 }
      : {}
    page.value = await call(OPEN + 'abrir', { ...args(), ...asked })
    const left = page.value.abierta?.notas || []
    toast.success(
      [__('{0} is open.', [draft.nombre.trim()]), ...left].join(' '),
    )
    busy.delete('abrir')
    closeSheet()
  } catch (error) {
    preview.value = {
      ok: false,
      message: errorText(error, __('It was not opened. Try again.')),
    }
  } finally {
    busy.delete('abrir')
  }
}

async function load() {
  failure.value = null
  try {
    page.value = await call(API + 'pagina')
  } catch (error) {
    failure.value = readFailure(error)
    return
  }
  if (route.query.ajustes || route.query.meta) {
    const query = { ...route.query }
    const targetShop =
      typeof query.ajustes === 'string' && query.ajustes !== '1'
        ? query.ajustes
        : ''
    const focusGoal = Boolean(query.meta)
    delete query.ajustes
    delete query.meta
    await router.replace({ query })
    openSettingsSheet(targetShop, { focusGoal })
    return
  }
  if (!route.query.crear) return
  const query = { ...route.query }
  delete query.crear
  // A navigation closes the sheets that are open: the address first.
  await router.replace({ query })
  if (page.value.primera || page.value.tiendas.length) openSheet()
}
onMounted(load)

function save(changes) {
  const key = Object.keys(changes)[0]
  busy.add(key)
  return enqueueWrite(async () => {
    const before = JSON.parse(JSON.stringify(page.value))
    page.value.ajustes[key] = changes[key]
    try {
      page.value = await call(API + 'guardar', { cambios: changes })
    } catch (error) {
      page.value = before
      toast.error(errorText(error, __('It was not saved. Try again.')))
    } finally {
      busy.delete(key)
    }
  })
}
</script>
