<template>
  <!-- «Ajustes del negocio» (crm.business_settings): what each app lists for
       the owner, by area, in plain words; then every other switch of the
       shop's settings, searchable. A tap saves; a refusal puts it back.
       ?ajuste=<key> brings that row (or the first «<key>:…», one per shop)
       into view, focuses it and washes it once in the accent (the shell's
       [data-fresh]) so the owner sees which switch it is: another page's
       «change it here». ?hoja=facturacion opens «Facturación electrónica»
       (the fiscal app's row, Primeros pasos and the Desk card link here). -->
  <div class="flex min-h-0 min-w-0 flex-1 flex-col" data-ajustes-negocio>
    <AppBar
      v-if="isPhone"
      v-model:search="query"
      v-model:search-open="searchOpen"
      :title="__('Business settings')"
      searchable
      :search-label="__('Search a setting')"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-3xl px-4 pb-10 pt-4 lg:px-6">
        <header v-if="!isPhone" class="mb-4 space-y-3">
          <h1 class="text-2xl font-semibold text-ink-gray-9">
            {{ __('Business settings') }}
          </h1>
          <input
            v-model="query"
            type="search"
            class="h-11 w-full rounded-6 border-0 bg-surface-gray-2 px-3 text-base text-ink-gray-9 placeholder:text-ink-gray-5 focus:ring-2 focus:ring-outline-gray-4"
            :placeholder="__('Search a setting')"
            :aria-label="__('Search a setting')"
            data-negocio-buscar
          />
        </header>
        <p
          v-if="problem"
          role="alert"
          class="mb-4 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-negocio-problema
        >
          {{ problem }}
          <Button
            v-if="!state"
            class="ml-2 min-h-11"
            :label="__('Retry')"
            @click="load"
          />
        </p>
        <div v-if="!state && !problem" role="status" class="space-y-3">
          <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>
        <template v-else-if="state">
          <!-- Permanent shop identity card: logo, phone, email and address (NegocioSheet). -->
          <section
            v-if="showIdentityCard"
            class="mb-6"
            aria-labelledby="negocio-identidad"
            data-negocio-identidad
          >
            <button
              type="button"
              class="press flex min-h-14 w-full items-center gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 px-4 py-3 text-left"
              data-testid="negocio-datos-abrir"
              @click="openNegocio"
            >
              <span
                class="flex size-10 shrink-0 items-center justify-center rounded-6 bg-surface-gray-2 text-ink-gray-7"
                aria-hidden="true"
              >
                <span class="lucide-store size-5" />
              </span>
              <span class="min-w-0 flex-1">
                <span
                  id="negocio-identidad"
                  class="block text-base font-semibold text-ink-gray-9"
                >
                  {{ __('Business details') }}
                </span>
                <span class="block text-sm text-ink-gray-6">
                  {{
                    __(
                      'Logo, phone, email and address for tickets, quotes and invoices',
                    )
                  }}
                </span>
              </span>
              <span
                class="lucide-chevron-right size-4 shrink-0 text-ink-gray-5"
                aria-hidden="true"
              />
            </button>
          </section>

          <!-- «Nivel de operación»: 4 tiers + per-user Vista Contador (1 tap, instant, reversible, zero data loss). -->
          <section
            v-if="showTierSection"
            class="mb-6 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-4"
            aria-labelledby="negocio-nivel-operacion"
            data-negocio="operation_tier"
            data-negocio-nivel
            :data-fresh="flashed === 'operation_tier' ? '' : undefined"
          >
            <div class="mb-3">
              <h2
                id="negocio-nivel-operacion"
                class="text-base font-semibold text-ink-gray-9"
              >
                Nivel de operación
              </h2>
              <p class="mt-0.5 text-sm text-ink-gray-6">
                Elige qué módulos salen al frente. Cambio en 1 toque,
                instantáneo, reversible y sin perder datos ni permisos.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-labelledby="negocio-nivel-operacion"
              class="grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              <button
                v-for="tier in tierCards"
                :key="tier.key"
                type="button"
                role="radio"
                :aria-checked="tierState.tier === tier.key"
                :disabled="!tierState.can_change || busy.has('operation_tier')"
                :data-tier="tier.key"
                class="press flex flex-col items-start gap-1.5 rounded-6 border p-3 text-left transition-colors disabled:opacity-50"
                :class="
                  tierState.tier === tier.key
                    ? 'border-[var(--muelle-accent)] bg-surface-base ring-1 ring-[var(--muelle-accent)]'
                    : 'border-outline-gray-2 bg-surface-base hover:border-outline-gray-3'
                "
                @click="pickTier(tier.key)"
              >
                <span class="flex w-full items-center justify-between gap-2">
                  <span class="text-sm font-semibold text-ink-gray-9">{{
                    tier.label
                  }}</span>
                  <span
                    v-if="tierState.tier === tier.key"
                    class="lucide-check size-4 flex-none text-[var(--muelle-accent)]"
                    aria-hidden="true"
                  />
                </span>
                <span class="text-xs leading-snug text-ink-gray-6">{{
                  tier.short
                }}</span>
                <span class="mt-0.5 flex flex-wrap gap-1">
                  <span
                    v-for="item in tier.surfaces"
                    :key="item"
                    class="rounded-full bg-surface-gray-2 px-2 py-0.5 text-[11px] font-medium text-ink-gray-7"
                  >
                    {{ item }}
                  </span>
                </span>
              </button>
            </div>
            <div
              class="mt-3 flex min-h-12 items-center gap-3 border-t border-outline-gray-1 pt-3"
              data-negocio-vista-contador
            >
              <label
                for="negocio-vista-contador"
                class="flex min-w-0 flex-1 flex-col"
              >
                <span class="text-sm font-medium text-ink-gray-9"
                  >Vista Contador (solo para mí)</span
                >
                <span class="text-xs text-ink-gray-6"
                  >Muestra Estados financieros, Pólizas, Cierre contable,
                  Balanza y Catálogo en cualquier nivel.</span
                >
              </label>
              <AjustesSwitch
                id="negocio-vista-contador"
                :model-value="Boolean(tierState.accountant_lens)"
                label="Vista Contador"
                :disabled="busy.has('accountant_lens')"
                @update:model-value="toggleAccountantLens"
              />
            </div>
          </section>

          <section
            v-if="shownShortcuts.length"
            class="mb-6"
            aria-labelledby="negocio-herramientas"
            data-negocio-herramientas
          >
            <h2
              id="negocio-herramientas"
              class="mb-1 text-base font-semibold text-ink-gray-7"
            >
              Configuración del negocio
            </h2>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="item in shownShortcuts"
                :key="item.key"
                :data-negocio-acceso="item.key"
              >
                <RouterLink
                  :to="item.to"
                  class="flex min-h-14 items-center gap-3 py-2"
                >
                  <span
                    class="flex size-9 shrink-0 items-center justify-center rounded-6 bg-surface-gray-2 text-ink-gray-7"
                    aria-hidden="true"
                  >
                    <span :class="[item.icon, 'size-4']" />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block text-base text-ink-gray-9">{{
                      item.label
                    }}</span>
                    <span class="block text-sm text-ink-gray-6">{{
                      item.help
                    }}</span>
                  </span>
                  <span
                    class="lucide-chevron-right size-4 shrink-0 text-ink-gray-5"
                    aria-hidden="true"
                  />
                </RouterLink>
              </li>
            </ul>
          </section>

          <section
            v-for="area in shownAreas"
            :key="area.key"
            class="mb-6"
            :aria-labelledby="`negocio-${area.key}`"
            :data-negocio-area="area.key"
          >
            <h2
              :id="`negocio-${area.key}`"
              class="mb-1 text-sm font-semibold text-ink-gray-7"
            >
              {{ area.label }}
            </h2>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="row in area.rows"
                :key="row.key"
                :data-negocio="row.key"
                :data-fresh="flashed === row.key ? '' : undefined"
                :class="flashed === row.key ? '-mx-2 rounded-5 px-2' : ''"
              >
                <component
                  :is="row.to ? 'RouterLink' : 'a'"
                  v-if="row.kind === 'screen'"
                  v-bind="row.to ? { to: row.to } : { href: row.href }"
                  class="flex min-h-14 items-center gap-3 py-2"
                >
                  <span class="min-w-0 flex-1">
                    <span class="block text-base text-ink-gray-9">{{
                      row.label
                    }}</span>
                    <span
                      v-if="row.help"
                      class="block text-sm text-ink-gray-6"
                      >{{ row.help }}</span
                    >
                  </span>
                  <span
                    class="lucide-chevron-right size-4 shrink-0 text-ink-gray-5"
                    aria-hidden="true"
                  />
                </component>
                <!-- The shop's colour: one tap recolours every Muelle app. -->
                <div
                  v-else-if="row.kind === 'palette'"
                  class="py-3"
                  data-negocio-color
                >
                  <span
                    :id="`negocio-${row.key}`"
                    class="block text-base text-ink-gray-9"
                    >{{ row.label }}</span
                  >
                  <div
                    role="radiogroup"
                    :aria-labelledby="`negocio-${row.key}`"
                    class="mt-1 flex flex-wrap gap-1"
                  >
                    <button
                      v-for="swatch in row.swatches"
                      :key="swatch.key"
                      type="button"
                      role="radio"
                      class="press flex size-12 items-center justify-center rounded-full disabled:opacity-50"
                      :aria-checked="colorOf(row) === swatch.accent"
                      :aria-label="swatch.label"
                      :title="swatch.label"
                      :disabled="!row.can_change || busy.has(row.key)"
                      :data-color="swatch.key"
                      @click="pickColor(row, swatch.accent)"
                    >
                      <span
                        class="negocio-swatch flex size-10 items-center justify-center rounded-full"
                        :style="swatchStyle(swatch.light, swatch.dark)"
                      >
                        <span
                          v-if="colorOf(row) === swatch.accent"
                          class="lucide-check size-5"
                          aria-hidden="true"
                        />
                      </span>
                    </button>
                    <label
                      class="press relative flex size-12 cursor-pointer items-center justify-center rounded-full"
                      :class="
                        !row.can_change || busy.has(row.key)
                          ? 'pointer-events-none opacity-50'
                          : ''
                      "
                      :title="__('Another colour')"
                      data-color="propio"
                    >
                      <input
                        type="color"
                        class="absolute inset-0 size-full cursor-pointer opacity-0"
                        :value="ownColor(row) || '#808080'"
                        :aria-label="__('Another colour')"
                        :disabled="!row.can_change || busy.has(row.key)"
                        @change="pickColor(row, $event.target.value)"
                      />
                      <span
                        v-if="ownColor(row)"
                        class="negocio-swatch flex size-10 items-center justify-center rounded-full"
                        :style="swatchStyle(ownColor(row))"
                      >
                        <span class="lucide-check size-5" aria-hidden="true" />
                      </span>
                      <span
                        v-else
                        class="flex size-10 items-center justify-center rounded-full border border-dashed border-outline-gray-3 text-ink-gray-7"
                      >
                        <span
                          class="lucide-palette size-5"
                          aria-hidden="true"
                        />
                      </span>
                    </label>
                  </div>
                </div>
                <!-- One choice among a few (a register's level), or a set
                     of options each on or off (the groups with variable
                     price): chips, a tap saves. -->
                <div
                  v-else-if="row.kind === 'select'"
                  class="py-2"
                  data-negocio-opciones
                >
                  <span
                    :id="`negocio-${row.key}`"
                    class="block text-base text-ink-gray-9"
                    >{{ row.label }}</span
                  >
                  <span
                    v-if="choiceSentence(row)"
                    class="block text-sm text-ink-gray-6"
                    >{{ choiceSentence(row) }}</span
                  >
                  <div
                    :role="row.multiple ? 'group' : 'radiogroup'"
                    :aria-labelledby="`negocio-${row.key}`"
                    class="mt-1 flex flex-wrap gap-x-2"
                  >
                    <button
                      v-for="option in row.options"
                      :key="option.value"
                      type="button"
                      :role="row.multiple ? 'checkbox' : 'radio'"
                      :aria-checked="chosen(row, option.value)"
                      :class="chipClass(chosen(row, option.value))"
                      class="disabled:opacity-50"
                      :disabled="
                        !row.can_change || option.disabled || busy.has(row.key)
                      "
                      :data-opcion="option.value"
                      @click="choose(row, option)"
                    >
                      {{ option.label }}
                    </button>
                  </div>
                </div>
                <div v-else class="flex min-h-14 items-center gap-3 py-2">
                  <label
                    :for="`negocio-${row.key}`"
                    class="flex min-w-0 flex-1 flex-col"
                  >
                    <span class="text-base text-ink-gray-9">{{
                      row.label
                    }}</span>
                    <span class="text-sm text-ink-gray-6">{{
                      sentence(row)
                    }}</span>
                  </label>
                  <AjustesSwitch
                    :id="`negocio-${row.key}`"
                    :model-value="row.value"
                    :label="row.label"
                    :disabled="!row.can_change || busy.has(row.key)"
                    @update:model-value="(value) => toggle(row, value)"
                  />
                </div>
              </li>
            </ul>
          </section>

          <section
            v-if="shownOtherAreas.length"
            class="mb-6"
            aria-labelledby="negocio-otras-areas"
            data-negocio-otras-areas
          >
            <h2
              id="negocio-otras-areas"
              class="mb-1 text-sm font-semibold text-ink-gray-7"
            >
              {{ __('Other configuration areas') }}
            </h2>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="area in shownOtherAreas"
                :key="area.key"
                :data-negocio-otra="area.key"
              >
                <RouterLink
                  :to="area.to"
                  class="flex min-h-14 items-center gap-3 py-2"
                >
                  <span
                    class="flex size-9 shrink-0 items-center justify-center rounded-6 bg-surface-gray-2 text-ink-gray-7"
                    aria-hidden="true"
                  >
                    <span :class="[area.icon, 'size-4']" />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block text-base text-ink-gray-9">{{
                      area.label
                    }}</span>
                    <span class="block text-sm text-ink-gray-6">{{
                      area.help
                    }}</span>
                  </span>
                  <span
                    class="lucide-chevron-right size-4 shrink-0 text-ink-gray-5"
                    aria-hidden="true"
                  />
                </RouterLink>
              </li>
            </ul>
          </section>

          <section
            v-if="advancedShown.length || !query"
            class="rounded-7 border border-outline-gray-1 px-3 py-1"
            aria-labelledby="negocio-todos"
            data-negocio-todos
          >
            <button
              id="negocio-todos"
              type="button"
              class="press flex min-h-12 w-full items-center gap-2 text-left text-sm font-medium text-ink-gray-6"
              :aria-expanded="advancedOpen"
              @click="showAll = !showAll"
            >
              <span class="flex-1">{{
                __('Advanced options ({0})', [advancedShown.length])
              }}</span>
              <span
                class="lucide-chevron-down size-4 transition-transform motion-reduce:transition-none"
                :class="advancedOpen ? 'rotate-180' : ''"
                aria-hidden="true"
              />
            </button>
            <p v-if="advancedOpen" class="mb-2 text-sm text-ink-gray-6">
              {{
                __(
                  'Each app’s own settings, with their own words. Change one when you know what it does.',
                )
              }}
            </p>
            <template v-if="advancedOpen">
              <div
                v-for="group in advancedGroups"
                :key="group.doctype"
                class="mb-4"
                :data-negocio-grupo="group.doctype"
              >
                <h3 class="text-sm font-medium text-ink-gray-7">
                  {{ group.label }}
                </h3>
                <ul class="divide-y divide-outline-gray-1">
                  <li
                    v-for="row in group.rows"
                    :key="row.key"
                    class="flex min-h-14 items-center gap-3 py-2"
                    :data-negocio="row.key"
                  >
                    <label
                      :for="`negocio-${row.key}`"
                      class="flex min-w-0 flex-1 flex-col"
                    >
                      <span class="text-base text-ink-gray-9">{{
                        row.label
                      }}</span>
                      <span
                        v-if="row.help"
                        class="line-clamp-3 text-sm text-ink-gray-6"
                        >{{ row.help }}</span
                      >
                    </label>
                    <AjustesSwitch
                      :id="`negocio-${row.key}`"
                      :model-value="row.value"
                      :label="row.label"
                      :disabled="!row.can_change || busy.has(row.key)"
                      @update:model-value="(value) => toggle(row, value)"
                    />
                  </li>
                </ul>
              </div>
            </template>
          </section>
          <p
            v-if="
              query &&
              !showIdentityCard &&
              !showTierSection &&
              !shownShortcuts.length &&
              !shownAreas.length &&
              !shownOtherAreas.length &&
              !advancedShown.length
            "
            class="py-6 text-center text-base text-ink-gray-6"
            data-negocio-vacio
          >
            {{ __('No setting matches «{0}».', [query]) }}
          </p>
        </template>
      </div>
    </div>
    <FacturacionSheet
      v-if="facturacionMounted"
      :open="hoja === HOJA_FACTURACION"
      @close="closeHoja"
      @changed="load"
    />
    <NegocioSheet
      v-if="negocioMounted"
      :open="negocioOpen"
      @close="negocioOpen = false"
      @saved="negocioSaved"
    />
  </div>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import { AppBar, chipClass } from '@/components/ui'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { errorText } from '@/utils/errorText'
import { scrollWithin } from '@/utils/scrollWithin'
import { applyShellAppearance, brandPalette } from '@/utils/shellAppearance'
import * as muelleShell from '@/composables/muelleShell'
import { canManageBusiness } from '@/utils/nativePlacesPalette'
import { OPERATION_TIER_META, OPERATION_TIERS } from '@/utils/shellLayout'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'
import { matchTokens } from '@/vendor/muelle-shell/contracts/search'

const loadShell = (...args) => muelleShell.loadShell(...args)

const API = 'crm.api.business_settings.'
const route = useRoute()
const router = useRouter()
// «Facturación electrónica» mounts on its first open (?hoja=facturacion).
const FacturacionSheet = defineAsyncComponent(
  () => import('@/components/ajustes/FacturacionSheet.vue'),
)
// «Datos de tu negocio» mounts on its first tap.
const NegocioSheet = defineAsyncComponent(
  () => import('@/components/primeros/NegocioSheet.vue'),
)
const HOJA_FACTURACION = 'facturacion'
const hoja = ref('')
const facturacionMounted = ref(false)
const negocioMounted = ref(false)
const negocioOpen = ref(false)
function openNegocio() {
  negocioMounted.value = true
  negocioOpen.value = true
}
function negocioSaved() {
  negocioOpen.value = false
  toast.success(__('Business details saved'))
  loadShell({ refresh: true })?.catch?.(() => {})
  load()
}
// A link (the row above, Primeros pasos, the Desk card) opens the sheet and
// leaves the address clean, so back and a reload do not open it again. The
// address is cleaned first: the kit closes every open sheet on a navigation.
async function followHoja() {
  if (route?.query?.hoja !== HOJA_FACTURACION) return
  const query = { ...route.query }
  delete query.hoja
  await router.replace({ query }).catch(() => {})
  facturacionMounted.value = true
  hoja.value = HOJA_FACTURACION
}
watch(() => route?.query?.hoja, followHoja, { immediate: true })
function closeHoja() {
  hoja.value = ''
}
const state = ref(null)
const problem = ref('')
const query = ref('')
const searchOpen = ref(false)
const showAll = ref(false)
const busy = reactive(new Set())

const tierCards = OPERATION_TIERS.map((key) => OPERATION_TIER_META[key])
const tierState = computed(() => state.value?.operation_tier || null)
const tierSearchText = [
  'Nivel de operación',
  'Vista Contador',
  'Contabilidad',
  ...tierCards.flatMap((tier) => [
    tier.label,
    tier.short,
    tier.detail,
    ...tier.surfaces,
  ]),
].join(' ')
const BUSINESS_SHORTCUTS = Object.freeze([
  Object.freeze({
    key: 'modulos',
    label: 'Módulos por giro',
    help: 'Activa solo los módulos y documentos que tu giro necesita.',
    icon: 'lucide-blocks',
    to: '/negocio/modulos',
  }),
  Object.freeze({
    key: 'integraciones',
    label: 'Integraciones y webhooks',
    help: 'Conecta llaves de acceso, avisos automáticos y asistentes externos.',
    icon: 'lucide-plug',
    to: '/negocio/integraciones',
  }),
  Object.freeze({
    key: 'terminales',
    label: 'Terminales de cobro',
    help: 'Empareja lectores de tarjeta y prueba su conexión antes de cobrar.',
    icon: 'lucide-credit-card',
    to: '/negocio/terminales',
  }),
  Object.freeze({
    key: 'empezar',
    label: 'Asistente de inicio',
    help: 'Deja listo tu país, giro y operación paso a paso.',
    icon: 'lucide-rocket',
    to: '/empezar',
  }),
])

const identitySearchText = computed(() =>
  [
    __('Business details'),
    __('Logo, phone, email and address for tickets, quotes and invoices'),
    'mi negocio logo telefono correo direccion rfc',
  ].join(' '),
)
const showIdentityCard = computed(() =>
  matchTokens(query.value, identitySearchText.value),
)

const OTHER_CONFIG_AREAS = computed(() => [
  {
    key: 'equipo',
    label: __('Team'),
    help: __('People, roles and access to your shop'),
    icon: 'lucide-users',
    to: '/equipo',
    visible: (boot) => moduleEnabled(boot, 'equipo'),
  },
  {
    key: 'tiendas',
    label: __('Stores'),
    help: __('Branches, registers and managers'),
    icon: 'lucide-store',
    to: '/tiendas',
    visible: (boot) => canManageBusiness(boot),
  },
  {
    key: 'impresion',
    label: __('Print formats'),
    help: __('Tickets, quotes and PDF templates'),
    icon: 'lucide-file-text',
    to: '/impresion',
    visible: (boot) => boot?.user?.is_admin === true,
  },
  {
    key: 'disparadores',
    label: __('Triggers'),
    help: __('Automatic rules and notices on shop events'),
    icon: 'lucide-zap',
    to: '/disparadores',
    visible: (boot) => canManageBusiness(boot),
  },
  {
    key: 'terminales',
    label: __('Payment terminals'),
    help: __('Card readers linked to your registers'),
    icon: 'lucide-credit-card',
    to: '/negocio/terminales',
    visible: (boot) => canManageBusiness(boot),
  },
  {
    key: 'modulos',
    label: __('Modules by industry'),
    help: __('Turn on the modules your shop needs'),
    icon: 'lucide-blocks',
    to: '/negocio/modulos',
    visible: (boot) => canManageBusiness(boot),
  },
  {
    key: 'autonomia',
    label: __('What Muelle does on its own'),
    help: __('Assistant limits, standing rules and approvals'),
    icon: 'lucide-sliders-horizontal',
    to: '/negocio/autonomia',
    visible: (boot) => canManageBusiness(boot),
  },
  {
    key: 'avisos',
    label: __('Team notices'),
    help: __('How mentions, tasks and alerts reach your team'),
    icon: 'lucide-bell',
    to: '/negocio/avisos',
    visible: (boot) => canManageBusiness(boot),
  },
])

const shownOtherAreas = computed(() => {
  const boot = Object.hasOwn(muelleShell, 'shellBoot')
    ? muelleShell.shellBoot?.value || null
    : null
  if (!boot) return []
  return OTHER_CONFIG_AREAS.value.filter(
    (area) =>
      area.visible(boot) &&
      matchTokens(query.value, `${area.label} ${area.help}`),
  )
})

const showTierSection = computed(
  () => Boolean(tierState.value) && matchTokens(query.value, tierSearchText),
)
const shownShortcuts = computed(() =>
  BUSINESS_SHORTCUTS.filter((item) =>
    matchTokens(query.value, `${item.label} ${item.help}`),
  ),
)

const matches = (row) =>
  matchTokens(
    query.value,
    [
      row.label,
      row.help,
      row.on,
      row.off,
      row.doctype_label,
      ...(row.options || []).map((option) => option.label),
    ].join(' '),
  )

const shownAreas = computed(() =>
  (state.value?.areas || [])
    .map((area) => ({
      ...area,
      rows: (state.value?.curated || []).filter(
        (row) => row.area === area.key && matches(row),
      ),
    }))
    .filter((area) => area.rows.length),
)
const advancedShown = computed(() =>
  (state.value?.advanced || []).filter(matches),
)
const advancedOpen = computed(
  () => showAll.value || Boolean(query.value.trim()),
)
const advancedGroups = computed(() => {
  const groups = new Map()
  for (const row of advancedShown.value) {
    if (!groups.has(row.doctype))
      groups.set(row.doctype, {
        doctype: row.doctype,
        label: row.doctype_label,
        rows: [],
      })
    groups.get(row.doctype).rows.push(row)
  }
  return [...groups.values()]
})

function sentence(row) {
  if (row.value && row.on) return row.on
  if (!row.value && row.off) return row.off
  return row.help || ''
}

async function load() {
  problem.value = ''
  try {
    state.value = await call(API + 'page')
    await nextTick()
    reveal()
  } catch (error) {
    problem.value = errorText(
      error,
      __('The settings could not open. Try again.'),
    )
  }
}
onMounted(load)

// ?ajuste=<key>: the row another page sends the owner to change, washed once
// in the accent (the shell's [data-fresh]: 2.4 s, a still wash under reduced
// motion until the timer lifts it).
const FLASH_MS = 2400
const flashed = ref('')
let flashTimer = 0
onBeforeUnmount(() => window.clearTimeout(flashTimer))
function reveal() {
  const wanted =
    typeof route?.query?.ajuste === 'string' ? route.query.ajuste : ''
  if (!wanted) return
  if (wanted === 'operation_tier' && tierState.value) {
    const place = document.querySelector('[data-negocio="operation_tier"]')
    if (!place) return
    scrollWithin(place, { block: 'center' })
    const target =
      place.querySelector('[role="radio"][aria-checked="true"]') ||
      place.querySelector('[role="radio"]')
    target?.focus?.({ preventScroll: true })
    flashed.value = 'operation_tier'
    window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => (flashed.value = ''), FLASH_MS)
    return
  }
  const row = (state.value?.curated || []).find(
    (one) => one.key === wanted || one.key.startsWith(`${wanted}:`),
  )
  if (!row) return
  const place = [...document.querySelectorAll('[data-negocio]')].find(
    (el) => el.getAttribute('data-negocio') === row.key,
  )
  if (!place) return
  // only the page's own list scrolls: scrollIntoView also lifts the shell
  scrollWithin(place, { block: 'center' })
  // a choice row focuses its chosen option, else its first
  const target =
    place.querySelector('[role="radio"][aria-checked="true"]') ||
    place.querySelector('[role="switch"], a, [role="radio"], [role="checkbox"]')
  target?.focus?.({ preventScroll: true })
  flashed.value = row.key
  window.clearTimeout(flashTimer)
  flashTimer = window.setTimeout(() => (flashed.value = ''), FLASH_MS)
}

// Serialize Single DocType saves per doctype so toggling two adjacent
// switches on the same Settings doctype never triggers TimestampMismatchError.
const doctypeTails = new Map()
function enqueueDoc(doctype, task) {
  const key = doctype || '__default'
  const prev = doctypeTails.get(key) || Promise.resolve()
  const run = prev.then(task, task)
  doctypeTails.set(
    key,
    run.catch(() => {}),
  )
  return run
}

// The tap shows at once; the server's answer replaces it, a refusal puts it back.
function toggle(row, value) {
  if (busy.has(row.key)) return
  const before = row.value
  row.value = value
  busy.add(row.key)
  return enqueueDoc(row.doctype, async () => {
    try {
      const answer = await call(API + 'set_switch', {
        key: row.key,
        value: value ? 1 : 0,
      })
      row.value = Boolean(answer?.value)
      toast.success(
        row.value
          ? __('Turned on: {0}', [row.label])
          : __('Turned off: {0}', [row.label]),
      )
    } catch (error) {
      row.value = before
      toast.error(errorText(error, __('It did not change. Try again.')))
    } finally {
      busy.delete(row.key)
    }
  })
}

function chosen(row, value) {
  return row.multiple ? (row.value || []).includes(value) : row.value === value
}
// The chosen option's own words; a set of options says what the row does.
function choiceSentence(row) {
  if (row.multiple) return row.help || ''
  const option = (row.options || []).find((one) => one.value === row.value)
  return option?.help || row.help || ''
}

// The tap shows at once; the server's answer replaces it, a refusal puts it back.
function choose(row, option) {
  if (busy.has(row.key) || option.disabled || !row.can_change) return
  if (!row.multiple && row.value === option.value) return
  const before = row.multiple ? [...(row.value || [])] : row.value
  const on = row.multiple ? !before.includes(option.value) : undefined
  row.value = row.multiple
    ? on
      ? [...before, option.value]
      : before.filter((value) => value !== option.value)
    : option.value
  busy.add(row.key)
  return enqueueDoc(row.doctype, async () => {
    try {
      const answer = await call(API + 'set_choice', {
        key: row.key,
        value: option.value,
        ...(row.multiple ? { on: on ? 1 : 0 } : {}),
      })
      if (answer && 'value' in answer) row.value = answer.value
      const what = `${row.label}: ${option.label}`
      toast.success(
        !row.multiple
          ? __('Changed: {0}', [what])
          : on
            ? __('Turned on: {0}', [what])
            : __('Turned off: {0}', [what]),
      )
    } catch (error) {
      row.value = before
      toast.error(errorText(error, __('It did not change. Try again.')))
    } finally {
      busy.delete(row.key)
    }
  })
}

const PALETTE_KEYS = [
  'accent',
  'accent_light',
  'accent_light_ink',
  'accent_dark',
  'accent_dark_ink',
  'tone',
  'density',
  'adjusted',
]
function colorOf(row) {
  return row.stored?.accent || ''
}
// A colour of the shop's own: on when it is none of the swatches.
function ownColor(row) {
  const accent = colorOf(row)
  return accent && !row.swatches.some((s) => s.accent === accent) ? accent : ''
}
// A swatch is the colour as the shell paints it in each theme, with the ink
// that reads on it: a pale colour of the shop's own shows darkened on the
// light page, as it will be. A named colour brings its dark-mode pair.
function swatchStyle(light, dark) {
  const tokens = brandPalette(
    dark ? { accent: light, accent_light: light, accent_dark: dark } : light,
  )
  return {
    '--swatch-light': tokens.light['--muelle-accent'],
    '--swatch-dark': tokens.dark['--muelle-accent'],
    '--swatch-ink-light': tokens.light['--muelle-accent-ink'],
    '--swatch-ink-dark': tokens.dark['--muelle-accent-ink'],
  }
}

// The tap shows at once and recolours the shell with the server's answer; a
// refusal puts the swatch back. Tone and density go back as they are stored.
async function pickColor(row, accent) {
  if (busy.has(row.key) || colorOf(row) === accent) return
  const before = { ...row.stored }
  row.stored = { ...row.stored, accent }
  busy.add(row.key)
  try {
    const answer = await call(row.save, {
      accent,
      tone: before.tone,
      density: before.density,
    })
    const palette = Object.fromEntries(
      PALETTE_KEYS.map((key) => [key, answer?.[key]]),
    )
    row.palette = palette
    applyShellAppearance(palette)
  } catch (error) {
    row.stored = before
    toast.error(errorText(error, __('It did not change. Try again.')))
    return
  } finally {
    busy.delete(row.key)
  }
  // the next pages and the other apps' boot read the new colour too
  loadShell({ refresh: true })?.catch?.(() => {})
}

// 1-tap operational tier switch: optimistic, instant, reversible, zero data loss.
async function pickTier(tier) {
  const current = tierState.value
  if (
    !current ||
    !current.can_change ||
    busy.has('operation_tier') ||
    current.tier === tier
  )
    return
  const before = current.tier
  current.tier = tier
  busy.add('operation_tier')
  try {
    const answer = await call('crm.api.shell.set_operation_tier', { tier })
    current.tier = answer?.operation_tier || tier
    const label = OPERATION_TIER_META[current.tier]?.label || current.tier
    toast.success(`Nivel de operación: ${label}`)
  } catch (error) {
    current.tier = before
    toast.error(errorText(error, __('It did not change. Try again.')))
    return
  } finally {
    busy.delete('operation_tier')
  }
  loadShell({ refresh: true })?.catch?.(() => {})
}

// Per-user Accountant Lens switch: surfaces full accounting power tools on any tier.
async function toggleAccountantLens(value) {
  const current = tierState.value
  if (!current || busy.has('accountant_lens')) return
  const before = Boolean(current.accountant_lens)
  current.accountant_lens = Boolean(value)
  busy.add('accountant_lens')
  try {
    const answer = await call('crm.api.shell.set_accountant_lens', {
      enabled: value ? 1 : 0,
    })
    current.accountant_lens = Boolean(answer?.accountant_lens)
    toast.success(
      current.accountant_lens
        ? 'Vista Contador activada'
        : 'Vista Contador desactivada',
    )
  } catch (error) {
    current.accountant_lens = before
    toast.error(errorText(error, __('It did not change. Try again.')))
    return
  } finally {
    busy.delete('accountant_lens')
  }
  loadShell({ refresh: true })?.catch?.(() => {})
}
</script>
<style scoped>
.negocio-swatch {
  background: var(--swatch-light);
  color: var(--swatch-ink-light);
}
:root[data-theme='dark'] .negocio-swatch {
  background: var(--swatch-dark);
  color: var(--swatch-ink-dark);
}
</style>
