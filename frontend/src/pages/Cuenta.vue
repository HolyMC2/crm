<template>
  <div
    ref="scroller"
    class="relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain"
  >
    <div
      v-if="pull || refreshing"
      class="flex items-end justify-center overflow-hidden text-ink-gray-6"
      :style="{ height: `${refreshing ? 48 : pull}px` }"
      aria-hidden="true"
    >
      <span
        class="lucide-refresh-cw mb-3 size-5"
        :class="refreshing ? 'animate-spin' : ''"
      />
    </div>
    <div
      ref="content"
      class="mx-auto w-full max-w-3xl px-4 pb-24 pt-1 sm:px-6 sm:pb-10 sm:pt-6"
    >
      <!-- On a phone the shell's bar carries the title. -->
      <header v-if="!phone" class="flex items-center gap-3 pb-4">
        <h1
          class="title-face min-w-0 flex-1 text-3xl font-semibold text-ink-gray-9"
        >
          {{ __('My account') }}
        </h1>
        <Button
          v-if="allowed && door.boot.value"
          variant="subtle"
          :loading="door.loading.value"
          :label="__('Check status', null, 'Cuenta')"
          @click="door.load()"
        >
          <template #prefix>
            <span class="lucide-refresh-cw size-4" aria-hidden="true" />
          </template>
        </Button>
      </header>

      <div
        v-if="!shellBoot"
        role="status"
        class="space-y-4 py-4"
        data-testid="cuenta-cargando"
      >
        <span class="sr-only">{{
          __('Loading your plan…', null, 'Cuenta')
        }}</span>
        <div class="h-10 w-64 animate-pulse rounded bg-surface-gray-2" />
        <div class="space-y-2 border-y border-outline-gray-1 py-4">
          <div class="h-6 w-48 animate-pulse rounded bg-surface-gray-2" />
          <div class="h-4 w-72 animate-pulse rounded bg-surface-gray-2" />
        </div>
        <div class="space-y-2 py-2">
          <div class="h-5 w-40 animate-pulse rounded bg-surface-gray-2" />
          <div class="h-12 w-full animate-pulse rounded bg-surface-gray-2" />
          <div class="h-12 w-full animate-pulse rounded bg-surface-gray-2" />
        </div>
      </div>
      <template v-else-if="!available">
        <EmptyState
          state="empty"
          :title="
            __('My account is not available on this site', null, 'Cuenta')
          "
          :message="
            __(
              'This site has no plan to show here. If you think that is wrong, ask support for help.',
              null,
              'Cuenta',
            )
          "
        />
        <CuentaPortabilidadCard v-if="canSeePortability" class="mt-6" />
      </template>
      <RefusalPane
        v-else-if="!allowed"
        module="cuenta"
        :label="__('My account')"
        :retry="retryAccess"
        :landing="landing"
        data-testid="cuenta-guardia"
      />
      <div
        v-else-if="door.loading.value && !door.boot.value"
        role="status"
        class="space-y-4 py-4"
        data-testid="cuenta-cargando"
      >
        <span class="sr-only">{{
          __('Loading your plan…', null, 'Cuenta')
        }}</span>
        <div class="h-10 w-64 animate-pulse rounded bg-surface-gray-2" />
        <div class="space-y-2 border-y border-outline-gray-1 py-4">
          <div class="h-6 w-48 animate-pulse rounded bg-surface-gray-2" />
          <div class="h-4 w-72 animate-pulse rounded bg-surface-gray-2" />
        </div>
        <div class="space-y-2 py-2">
          <div class="h-5 w-40 animate-pulse rounded bg-surface-gray-2" />
          <div class="h-12 w-full animate-pulse rounded bg-surface-gray-2" />
          <div class="h-12 w-full animate-pulse rounded bg-surface-gray-2" />
        </div>
      </div>
      <template v-else-if="door.error.value && !site">
        <section
          role="alert"
          class="space-y-3 py-6"
          data-testid="cuenta-sin-conexion"
        >
          <h2 class="text-xl font-semibold text-ink-gray-9">
            {{ __('We could not check your plan', null, 'Cuenta') }}
          </h2>
          <p class="text-base text-ink-gray-7">{{ door.error.value }}</p>
          <p
            v-if="door.paymentBlockReason.value"
            class="text-sm text-ink-gray-6"
            role="status"
          >
            {{ door.paymentBlockReason.value }}
          </p>
          <div class="flex flex-wrap gap-2">
            <Button
              variant="solid"
              class="min-h-11"
              :label="__('Check status', null, 'Cuenta')"
              @click="door.load()"
            />
            <Button
              class="min-h-11"
              :label="__('Ask support for help', null, 'Cuenta')"
              @click="door.contactSupport()"
            />
          </div>
          <p v-if="door.supportError.value" class="text-sm text-ink-red-7">
            {{ door.supportError.value }}
          </p>
        </section>
        <CuentaPortabilidadCard v-if="canSeePortability" class="mt-6" />
      </template>
      <template v-else-if="door.isProvisioning.value">
        <section class="space-y-3 py-6" data-testid="cuenta-preparando">
          <h2 class="text-xl font-semibold text-ink-gray-9">
            {{
              door.provisioningBroken.value
                ? __('Your site needs help', null, 'Cuenta')
                : __('We are preparing your site', null, 'Cuenta')
            }}
          </h2>
          <p class="text-base text-ink-gray-7" role="status">
            {{ door.provisioningMessage.value }}
          </p>
          <p
            v-if="door.error.value"
            class="text-sm text-ink-red-7"
            role="alert"
          >
            {{ door.error.value }}
          </p>
          <!-- A site being prepared only needs a re-check; a broken one leads with help. -->
          <div class="flex flex-wrap gap-2">
            <Button
              v-if="door.provisioningBroken.value && !door.error.value"
              variant="solid"
              class="min-h-11"
              :label="__('Ask support for help', null, 'Cuenta')"
              @click="door.contactSupport()"
            />
            <Button
              class="min-h-11"
              :loading="door.loading.value"
              :label="__('Check status', null, 'Cuenta')"
              @click="door.load()"
            />
            <Button
              v-if="door.error.value"
              class="min-h-11"
              :label="__('Ask support for help', null, 'Cuenta')"
              @click="door.contactSupport()"
            />
          </div>
          <p v-if="door.supportError.value" class="text-sm text-ink-red-7">
            {{ door.supportError.value }}
          </p>
        </section>
        <CuentaPortabilidadCard v-if="canSeePortability" class="mt-6" />
      </template>
      <template v-else-if="site">
        <!-- What the numbers below cannot be trusted to say: one row under a
             rule, red on the sentence only. -->
        <div
          v-if="door.error.value || door.invalidPaymentState.value"
          role="status"
          class="mb-4 space-y-2 border-b border-outline-gray-1 pb-4"
          data-testid="cuenta-no-confiable"
        >
          <p class="text-base text-ink-red-7">
            {{ door.error.value || door.paymentBlockReason.value }}
          </p>
          <div class="flex flex-wrap gap-2">
            <Button
              class="min-h-11"
              :label="__('Check status', null, 'Cuenta')"
              @click="door.load()"
            />
            <Button
              class="min-h-11"
              :label="__('Ask support for help', null, 'Cuenta')"
              @click="door.contactSupport()"
            />
          </div>
        </div>
        <!-- Back from paying a top-up (?recarga=): what Boat says of it. -->
        <p
          v-if="recarga.view.value"
          role="status"
          class="mb-4 flex items-center gap-2 text-base"
          :class="
            recarga.view.value.tone === 'credited'
              ? 'text-ink-green-8'
              : 'text-ink-gray-8'
          "
          data-testid="cuenta-recarga-estado"
        >
          <span
            :class="RETURN_ICON[recarga.view.value.tone]"
            class="size-5 flex-none"
            aria-hidden="true"
          />
          <span class="min-w-0">{{ recarga.view.value.text }}</span>
        </p>
        <!-- Three views of one account, and «Contactos» and «Historial» where
             Boat lists them. -->
        <div class="mb-4 max-w-full overflow-x-auto no-scrollbar">
          <Segmented
            fit="content"
            :model-value="tab"
            :options="tabs"
            :label="__('Sections of my account', null, 'Cuenta')"
            @update:model-value="openTab"
          />
        </div>
        <template v-if="tab === 'resumen'">
          <CuentaResumen :door="door" :actions="ACTIONS" @act="act" />
          <CuentaPortabilidadCard class="mt-6" />
        </template>
        <CuentaFacturacion
          v-else-if="tab === 'facturacion'"
          :door="door"
          @act="act"
        />
        <CuentaTienda
          v-else-if="tab === 'tienda'"
          :door="door"
          :open-storage="storageAsk"
          :open-addon="addonAsk"
          :invoicing="shellBoot?.user?.is_admin === true"
          @act="act"
          @storage-handled="storageAsk = 0"
          @addon-handled="addonAsk = ''"
        />
        <CuentaContactos v-else-if="tab === 'contactos'" :door="door" />
        <CuentaHistorial v-else-if="tab === 'historial'" :door="door" />
        <Button
          v-if="phone"
          variant="ghost"
          class="mt-6 min-h-11 w-full"
          :loading="door.loading.value"
          :label="__('Check status', null, 'Cuenta')"
          @click="door.load()"
        />
      </template>
      <template v-else-if="canSeePortability">
        <p
          role="status"
          class="rounded-lg border border-outline-gray-1 bg-surface-gray-1 px-4 py-3 text-sm text-ink-gray-7"
          data-testid="cuenta-sin-plan-aviso"
        >
          Este sitio no tiene un plan activo vinculado todavía. Tus contadores
          externos siguen sin costo y puedes exportar tus datos en cualquier
          momento.
        </p>
        <CuentaPortabilidadCard class="mt-6" />
      </template>
    </div>
    <ActivarSheet
      v-if="mounted.activar"
      :door="door"
      :open="
        door.activationOpen.value &&
        !door.loading.value &&
        !door.paymentHold.value
      "
      @close="closeActivation"
    />
    <RecargarSheet
      v-if="mounted.recargar"
      :door="door"
      :open="
        door.topupOpen.value && !door.loading.value && !door.paymentHold.value
      "
      @close="closeTopup"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import { EmptyState, Segmented } from '@/components/ui'
import CuentaResumen from '@/components/cuenta/CuentaResumen.vue'
import CuentaPortabilidadCard from '@/components/cuenta/CuentaPortabilidadCard.vue'
import RefusalPane from '@/components/shell/RefusalPane.vue'
import { capable } from '@/components/cuenta/autoservicio'
import { planView } from '@/components/cuenta/cuenta'
import { createPagos } from '@/components/cuenta/pagos'
import {
  createRecargaReturn,
  topupReference,
} from '@/components/cuenta/recarga'
import { mutate, read, seam } from '@/components/cuenta/api'
import { isMobile } from '@/composables/breakpoint'
import {
  firstModuleRoute,
  loadShell,
  shellBoot,
} from '@/composables/muelleShell'
import { usePullRefresh } from '@/composables/usePullRefresh'
import { errorText } from '@/utils/errorText'
import { canManageBusiness } from '@/utils/nativePlacesPalette'
import { cuentaAllowed } from '@/utils/shellRoutes'

// Sheets mount on their first open; Facturación and Tienda load with their tab.
const ActivarSheet = defineAsyncComponent(
  () => import('@/components/cuenta/ActivarSheet.vue'),
)
const RecargarSheet = defineAsyncComponent(
  () => import('@/components/cuenta/RecargarSheet.vue'),
)
const CuentaFacturacion = defineAsyncComponent(
  () => import('@/components/cuenta/CuentaFacturacion.vue'),
)
const CuentaTienda = defineAsyncComponent(
  () => import('@/components/cuenta/CuentaTienda.vue'),
)
const CuentaHistorial = defineAsyncComponent(
  () => import('@/components/cuenta/CuentaHistorial.vue'),
)
const CuentaContactos = defineAsyncComponent(
  () => import('@/components/cuenta/CuentaContactos.vue'),
)

// ?tab= opens one (the keys of Mi plan's tabs, so its links and returns map 1:1).
const TABS = [
  { value: 'resumen', label: __('Summary', null, 'Cuenta') },
  { value: 'facturacion', label: __('Billing', null, 'Cuenta') },
  { value: 'tienda', label: __('Plan', null, 'Cuenta') },
]
// «Contactos» only where Boat takes more recipients (capability «contacts»).
const CONTACTS_TAB = {
  value: 'contactos',
  label: __('Contacts', null, 'Cuenta'),
}
// «Historial» only where Boat lists the account's changes (capability «history»).
const HISTORY_TAB = { value: 'historial', label: __('History', null, 'Cuenta') }
// The next steps this page opens from a notice or a health finding.
const ACTIONS = [
  'activate',
  'pay',
  'topup',
  'support',
  'plans',
  'seats',
  'storage',
  'addons',
  'card',
]

const route = useRoute()
const router = useRouter()
const phone = isMobile
const scroller = ref(null)
const mounted = reactive({ activar: false, recargar: false })
// A «Comprar más espacio» tap waiting for Tienda's Almacenamiento, which
// answers it once and hands it back (0), so a later visit opens nothing.
const storageAsk = ref(0)
// The add-on a link names (?servicio=), answered once the same way.
const addonAsk = ref('')

// The processor returns the owner to this panel and the section they paid from.
const door = createPagos({
  read,
  mutate,
  panel: 'cuenta',
  tab: () => tab.value,
})
onBeforeUnmount(door.dispose)

// Back from a top-up's payment page (capability «wallet_return»): Boat's word
// on that one top-up; once the money is in, the plan and the movements are
// read again. The address drops ?recarga= when the last word is said.
const RETURN_ICON = {
  checking: 'lucide-loader-circle animate-spin',
  credited: 'lucide-circle-check',
  processing: 'lucide-clock',
}
const recarga = createRecargaReturn({
  read: (reference) => seam('topup_state', { reference }),
  onCredited: async () => {
    await refresh()
    door.loadTxns({ reset: true })
  },
  onDone: () => dropQuery('recarga'),
})
onBeforeUnmount(recarga.dispose)

// An older boot has no `account`, and a site without a platform link has no
// plan to read (`available: false`): nothing to open there.
const available = computed(
  () =>
    shellBoot.value?.account !== undefined &&
    shellBoot.value.account?.available !== false,
)
const allowed = computed(() => cuentaAllowed(shellBoot.value))
const canSeePortability = computed(
  () => allowed.value || canManageBusiness(shellBoot.value),
)
// Where a person the plan is closed to keeps working.
const landing = computed(() => firstModuleRoute(shellBoot.value))
const site = computed(() => door.boot.value?.site || null)
// The tab track scrolls on a narrow phone and brings the chosen tab into
// sight when its options change; the web font landing after that widens the
// segments, so the options are handed over again once the fonts are ready.
const fontsReady = ref(0)
onMounted(() =>
  document.fonts?.ready.then(() => {
    fontsReady.value += 1
  }),
)
const tabs = computed(() => {
  void fontsReady.value
  return [
    ...TABS,
    ...(capable(door.boot.value, 'contacts') ? [CONTACTS_TAB] : []),
    ...(capable(door.boot.value, 'history') ? [HISTORY_TAB] : []),
  ]
})
const tab = computed(() =>
  tabs.value.some((item) => item.value === route.query.tab)
    ? route.query.tab
    : 'resumen',
)

function openTab(value) {
  router.replace({ query: { ...route.query, tab: value } })
}

async function refresh() {
  await door.load()
  // The read just refreshed doco's plan summary; the shell's notice follows it.
  if (door.boot.value && !door.error.value)
    loadShell({ refresh: true }).catch(() => {})
}
// A pull re-reads the plan, or the permission when the page is guarded; a
// check that could not run says so, as the pane's «Reintentar» does.
const { pull, refreshing } = usePullRefresh(scroller, () =>
  allowed.value
    ? refresh()
    : retryAccess().catch((error) =>
        toast.error(
          errorText(
            error,
            __(
              'We could not check your permissions. Retry once you are back online.',
            ),
          ),
        ),
      ),
)

// Mi plan offers «Activar plan» only on a trial. A link (Hoy's card, the
// shell's notice) can be older than the plan just read: on a plan already
// paid it opens nothing and leaves the address clean.
async function openActivation(options) {
  if (!planView(door.boot.value).isTrial) return dropQuery('activar')
  mounted.activar = true
  await door.openActivation(options)
}
// A sheet opened from a link (?activar=1, ?recargar=1) leaves the address clean.
function dropQuery(key) {
  if (route.query[key] === undefined) return
  const query = { ...route.query }
  delete query[key]
  router.replace({ query })
}
function closeActivation() {
  door.closeActivation()
  dropQuery('activar')
}
function closeTopup() {
  door.closeTopup()
  dropQuery('recargar')
}
// «Ver planes», «Ver usuarios y cajas», «Comprar más espacio», «Ver
// complementos» and «Ver tarjetas» land on their section. With Boat's
// self-service on, Tienda opens on users and apps, and those blocks grow as
// Boat answers (seconds on a slow line), and a closing sheet hands focus
// back to the control that opened it, which scrolls to it: while the page's
// content changes size or takes that focus, the section is put back under
// the bar, for 8 s at most, and the owner's first touch, wheel or key lets go
// of it.
const SECTION = {
  plans: 'cuenta-planes',
  seats: 'cuenta-usuarios',
  storage: 'cuenta-almacenamiento',
  addons: 'cuenta-complementos',
  card: 'cuenta-tarjetas',
  // «Dirección de tu tienda» (TiendaEnLinea): Diseño del sitio's «Elegir mi
  // dirección» links here as ?tab=tienda&seccion=direccion.
  direccion: 'cuenta-direccion',
}
const content = ref(null)
let stopReveal = null
function revealSection(id) {
  stopReveal?.()
  const place = () =>
    document.getElementById(id)?.scrollIntoView?.({ block: 'start' })
  const box = scroller.value
  const events = ['pointerdown', 'wheel', 'keydown']
  let observer = null
  let poll = 0
  let timer = 0
  // The browser scrolls to a focused control after its focus events.
  const refocus = () => setTimeout(place, 0)
  const stop = () => {
    observer?.disconnect()
    clearInterval(poll)
    clearTimeout(timer)
    box?.removeEventListener('focusin', refocus)
    for (const name of events) {
      box?.removeEventListener(name, stop)
      window.removeEventListener(name, stop)
    }
    if (stopReveal === stop) stopReveal = null
  }
  stopReveal = stop
  box?.addEventListener('focusin', refocus)
  for (const name of events) {
    box?.addEventListener(name, stop, { passive: true })
    if (name === 'keydown') window.addEventListener(name, stop)
  }
  if (typeof ResizeObserver === 'function' && content.value) {
    observer = new ResizeObserver(place)
    observer.observe(content.value)
  } else poll = setInterval(place, 150)
  // Already on Tienda nothing may change size: place it once anyway.
  setTimeout(place, 0)
  timer = setTimeout(stop, 8000)
}
onBeforeUnmount(() => stopReveal?.())
function act(key, payload) {
  if (key === 'activate') return openActivation(payload)
  if (key === 'pay') openTab('facturacion')
  else if (key === 'card') {
    openTab('facturacion')
    revealSection(SECTION.card)
  } else if (
    key === 'plans' ||
    key === 'seats' ||
    key === 'addons' ||
    key === 'direccion'
  ) {
    openTab('tienda')
    revealSection(SECTION[key])
  } else if (key === 'storage') {
    // «Comprar más espacio»: Almacenamiento opens its sheet on one more block.
    openTab('tienda')
    revealSection(SECTION.storage)
    storageAsk.value += 1
  } else if (key === 'resume') openTab('resumen')
  else if (key === 'topup') {
    mounted.recargar = true
    door.openTopup()
  } else if (key === 'support') door.contactSupport()
  // «Facturación electrónica»: what is left of turning CFDI on is done there.
  else if (key === 'invoicing')
    router.push({ path: '/negocio', query: { hoja: 'facturacion' } })
}

// ?seccion=addons&servicio=<service_key, or cfdi>: Plan on its add-ons and the
// one named, in one navigation that also leaves the address clean.
async function openAddons() {
  const { servicio } = route.query
  const query = { ...route.query, tab: 'tienda' }
  delete query.seccion
  delete query.servicio
  await router.replace({ query })
  revealSection(SECTION.addons)
  addonAsk.value = typeof servicio === 'string' ? servicio : ''
}

// The first read once the boot says this person may open the account, then
// the way back from a top-up (?recarga=), and Hoy's «Activar» (?activar=1) or
// Boat's top-up link (?recargar=1) opens its sheet when nothing holds payments.
let started = false
let ready = false
watch(
  allowed,
  async (yes) => {
    if (!yes || started) return
    started = true
    await refresh()
    if (!site.value || door.error.value) return
    if (capable(door.boot.value, 'wallet_return')) {
      const reference = topupReference(route.query)
      if (reference) recarga.start(reference)
      else dropQuery('recarga')
    }
    ready = true
    if (route.query.activar !== undefined) openActivation()
    else if (route.query.recargar !== undefined) act('topup')
    else followSection()
  },
  { immediate: true },
)
// ?seccion= names a block of Plan, in the address the page starts with or one
// that arrives while it is open.
function followSection() {
  if (route.query.seccion === 'direccion') {
    // Diseño del sitio's «Elegir mi dirección»: the block, then a clean address.
    act('direccion')
    dropQuery('seccion')
  } else if (route.query.seccion === 'addons') openAddons()
}
watch(
  () => route.query.seccion,
  (section) => section && ready && followSection(),
)

// The guard's «Reintentar»: true once a fresh boot lets this person in.
async function retryAccess() {
  await loadShell({ refresh: true })
  return allowed.value
}
</script>
