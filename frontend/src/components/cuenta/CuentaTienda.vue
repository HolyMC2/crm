<template>
  <!-- Tienda: the plans in the cycle this site pays (the current one marked;
       a change is a request Muelle confirms; a monthly plan asks support for
       the yearly cycle, which a plan request cannot carry) and the add-ons,
       each switch with its price and, when Boat cannot deliver it, why it
       stays off; one turned off that still runs through the month it paid
       says when it turns off, with «Reanudar». Every change opens one confirm
       sheet that names the price and its cycle. Where Boat offers them
       (bootstrap capabilities): users and cajas and the free apps on top, and
       a plan or cycle change that reads Boat's quote and applies at once.
       With «stamp_packages» the CFDI row says its package and this month's
       stamps, «Cambiar paquete» opens Boat's packages and quote, and turning
       CFDI on opens that same sheet. Rows and rules. -->
  <div class="space-y-8">
    <!-- What Boat lets the owner change alone (capabilities «seats»,
         «storage_blocks», «apps», «storefront_address»): the quick jobs
         first, then the plans and add-ons. -->
    <UsuariosCajas
      v-if="caps.seats"
      :door="door"
      @act="(key) => $emit('act', key)"
    />
    <Almacenamiento
      v-if="caps.storage"
      :door="door"
      :open-request="openStorage"
      @act="(key) => $emit('act', key)"
      @handled="$emit('storage-handled')"
    />
    <Aplicaciones
      v-if="caps.apps"
      :door="door"
      @act="(key) => $emit('act', key)"
    />
    <!-- The online store's address and «Enciende tu tienda» (capability
         «storefront_address»). -->
    <TiendaEnLinea
      v-if="caps.storefrontAddress"
      @act="(key) => $emit('act', key)"
    />
    <section v-if="store" aria-labelledby="cuenta-planes">
      <!-- «Ver planes» scrolls here: clear of the phone's bar. -->
      <h2
        id="cuenta-planes"
        class="title-face scroll-mt-16 pb-1 text-xl font-semibold text-ink-gray-9"
      >
        {{ __('Plans', null, 'Cuenta') }}
      </h2>
      <p
        v-if="requested"
        role="status"
        class="mt-3 text-base text-ink-gray-8"
        data-testid="plan-solicitado"
      >
        {{
          __(
            'You asked for {0}. It applies when Muelle confirms it.',
            [requested],
            'Cuenta',
          )
        }}
      </p>
      <ul class="divide-y divide-outline-gray-1" data-testid="cuenta-planes">
        <li
          v-for="plan in plans"
          :key="plan.name"
          class="py-4"
          :data-current="plan.current ? 'true' : undefined"
        >
          <div class="flex items-start gap-3">
            <p class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <span class="text-lg font-semibold text-ink-gray-9">{{
                plan.display
              }}</span>
              <span
                v-if="plan.current"
                class="inline-flex h-6 items-center rounded-full bg-[var(--muelle-accent)] px-2 text-xs font-medium text-[var(--muelle-accent-ink)]"
                >{{ __('Your plan', null, 'Cuenta') }}</span
              >
              <StatusChip
                v-else-if="plan.popular"
                :label="__('Most popular', null, 'Cuenta')"
                tone="neutral"
              />
            </p>
            <div class="shrink-0 text-right">
              <p class="num text-xl font-semibold text-ink-gray-9">
                {{ plan.price }}
              </p>
              <p class="text-xs text-ink-gray-6">{{ plan.per }}</p>
            </div>
          </div>
          <ul
            v-if="plan.features.length"
            class="mt-1 space-y-0.5 text-sm text-ink-gray-7"
          >
            <li
              v-for="feature in plan.features"
              :key="feature"
              class="flex gap-2"
            >
              <span
                class="lucide-check mt-0.5 size-4 flex-none text-ink-gray-5"
                aria-hidden="true"
              />
              <span class="min-w-0">{{ feature }}</span>
            </li>
          </ul>
          <p v-if="plan.note" class="mt-1 text-sm text-ink-gray-6">
            {{ plan.note }}
          </p>
          <!-- A change Boat scheduled for the period's end, under the plan it
               leaves, with the way to keep this one. -->
          <div
            v-if="plan.current && scheduled"
            role="status"
            class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2"
            data-testid="plan-programado"
          >
            <div class="min-w-0 flex-1 basis-48">
              <p class="text-base text-ink-gray-8">{{ scheduled.text }}</p>
              <p v-if="scheduled.waits" class="text-sm text-ink-gray-6">
                {{ scheduled.waits }}
              </p>
            </div>
            <Button
              variant="subtle"
              class="min-h-11 max-sm:w-full"
              :label="__('Cancel the scheduled change', null, 'Cuenta')"
              :disabled="blocked"
              data-testid="plan-programado-cancelar"
              @click="askChange(plan, cycle, { undo: true })"
            />
          </div>
          <!-- The yearly cycle for the plan this site pays monthly: Boat
               switches it when it offers plan changes; else Muelle does, so
               the step is a support request written for them. -->
          <div
            v-if="plan.yearly && !(caps.planChange && scheduled?.cycle)"
            class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2"
          >
            <!-- Boat quotes the yearly price in the sheet; no figure of ours. -->
            <p class="min-w-0 flex-1 basis-48 text-sm text-ink-gray-7">
              {{
                caps.planChange
                  ? __(
                      'Pay once a year instead of every month; you see the amount before you confirm.',
                      null,
                      'Cuenta',
                    )
                  : plan.yearly
              }}
            </p>
            <Button
              v-if="caps.planChange"
              variant="subtle"
              class="min-h-11 max-sm:w-full"
              :label="__('Pay yearly', null, 'Cuenta')"
              :disabled="blocked"
              data-testid="plan-anual"
              @click="askChange(plan, 'Anual')"
            />
            <Button
              v-else
              variant="subtle"
              class="min-h-11 max-sm:w-full"
              :label="__('Ask for the yearly cycle', null, 'Cuenta')"
              data-testid="plan-anual"
              @click="askYearly(plan)"
            />
          </div>
          <p
            v-if="plan.yearly && !caps.planChange && door.supportError.value"
            class="mt-2 text-sm text-ink-red-7"
            role="alert"
          >
            {{ door.supportError.value }}
          </p>
          <Button
            v-if="
              caps.planChange && plan.current && annual && !scheduled?.cycle
            "
            variant="subtle"
            class="mt-3 min-h-11 max-sm:w-full"
            :label="__('Pay monthly', null, 'Cuenta')"
            :disabled="blocked"
            data-testid="plan-mensual"
            @click="askChange(plan, 'Mensual')"
          />
          <p
            v-if="plan.requested"
            class="mt-2 text-sm font-medium text-ink-gray-8"
          >
            {{ __('Change requested', null, 'Cuenta') }}
          </p>
          <p
            v-else-if="caps.planChange && scheduled?.plan === plan.name"
            class="mt-2 text-sm font-medium text-ink-gray-8"
            data-testid="plan-programado-destino"
          >
            {{
              scheduled.on
                ? __('Scheduled for {0}', [scheduled.on], 'Cuenta')
                : __('Change scheduled', null, 'Cuenta')
            }}
          </p>
          <!-- On a trial with Boat's activation_choice, picking a plan opens
               ActivarSheet pre-selected to that plan instead of a manual ticket. -->
          <Button
            v-else-if="!plan.current && isTrial && caps.activationChoice"
            variant="subtle"
            class="mt-3 min-h-11 max-sm:w-full"
            :label="__('Change to this plan', null, 'Cuenta')"
            :disabled="blocked"
            data-testid="plan-cambiar"
            @click="$emit('act', 'activate', { plan: plan.name, cycle })"
          />
          <!-- With Boat's plan change, Boat's quote and an instant change;
               without it, a request Muelle confirms. -->
          <Button
            v-else-if="!plan.current && caps.planChange"
            variant="subtle"
            class="mt-3 min-h-11 max-sm:w-full"
            :label="__('Change to this plan', null, 'Cuenta')"
            :disabled="blocked"
            data-testid="plan-cambiar"
            @click="askChange(plan, cycle)"
          />
          <Button
            v-else-if="!plan.current"
            variant="subtle"
            class="mt-3 min-h-11 max-sm:w-full"
            :label="__('Change to this plan', null, 'Cuenta')"
            :disabled="blocked || Boolean(store.requested_plan)"
            data-testid="plan-cambiar"
            @click="ask(planConfirm(plan))"
          />
        </li>
      </ul>
    </section>

    <section
      v-if="store && addons.length"
      aria-labelledby="cuenta-complementos"
    >
      <h2
        id="cuenta-complementos"
        class="title-face scroll-mt-16 pb-1 text-xl font-semibold text-ink-gray-9"
      >
        {{ __('Add-ons', null, 'Cuenta') }}
      </h2>
      <ul
        class="divide-y divide-outline-gray-1"
        data-testid="cuenta-complementos"
      >
        <li
          v-for="row in addons"
          :key="row.key"
          class="flex items-start gap-3 py-3"
          :data-fresh="washed === row.key ? '' : undefined"
        >
          <div class="min-w-0 flex-1">
            <p class="text-base font-medium text-ink-gray-9">{{ row.name }}</p>
            <!-- A bought add-on says how its delivery stands (Boat's
                 `delivery`) instead of «Activo» from the moment it is bought. -->
            <p
              v-if="row.delivery"
              class="text-sm"
              :class="DELIVERY_INK[row.delivery.tone]"
              :data-state="row.delivery.state"
              :data-testid="`complemento-entrega-${row.key}`"
            >
              {{ row.delivery.label }}
            </p>
            <p
              v-else
              class="text-sm"
              :class="row.active ? 'text-ink-green-8' : 'text-ink-gray-8'"
              :data-testid="
                row.endsOn ? `complemento-se-apaga-${row.key}` : undefined
              "
            >
              {{ row.price }}
            </p>
            <!-- CFDI sold as a package says its package instead of «Se mide
                 por timbre». -->
            <p
              v-if="row.meter && !stampsFor(row) && !packsFor(row)?.balance"
              class="text-sm text-ink-gray-6"
            >
              {{ row.meter }}
            </p>
            <!-- CFDI prepaid 1-year stamp balance (capability «stamp_packs»). -->
            <p
              v-if="packsFor(row)?.balance"
              class="num text-sm font-medium text-ink-gray-8"
              data-testid="timbres-prepago-saldo"
            >
              {{ packsFor(row).balance }}
            </p>
            <!-- CFDI with Boat's stamp packages: the package, this month's
                 stamps, a smaller one scheduled, and «Cambiar paquete». -->
            <template v-if="stampsFor(row)">
              <p
                v-if="stampsFor(row).package"
                class="text-sm text-ink-gray-8"
                data-testid="timbres-paquete"
              >
                {{ stampsFor(row).package }}
              </p>
              <p
                v-if="stampsFor(row).use"
                class="text-sm"
                :class="
                  stampsFor(row).warn ? 'text-ink-amber-8' : 'text-ink-gray-6'
                "
                data-testid="timbres-uso-mes"
              >
                {{ stampsFor(row).use }}
              </p>
              <p
                v-if="stampsFor(row).scheduled"
                class="text-sm text-ink-gray-7"
                data-testid="timbres-programado"
              >
                {{ stampsFor(row).scheduled }}
              </p>
              <p v-if="stampsFor(row).waits" class="text-sm text-ink-gray-6">
                {{ stampsFor(row).waits }}
              </p>
            </template>
            <div
              v-if="
                stampsFor(row)?.held ||
                (row.key === STAMPS_ADDON && caps.stampPacks)
              "
              class="mt-2 flex flex-wrap gap-2"
            >
              <Button
                v-if="row.key === STAMPS_ADDON && caps.stampPacks"
                variant="subtle"
                class="min-h-11 max-sm:w-full"
                :label="__('Buy stamps', null, 'Cuenta')"
                :disabled="blocked"
                data-testid="timbres-comprar"
                @click="askStamps('packs')"
              />
              <Button
                v-if="stampsFor(row)?.held"
                variant="subtle"
                class="min-h-11 max-sm:w-full"
                :label="__('Change package', null, 'Cuenta')"
                :disabled="blocked"
                data-testid="timbres-cambiar"
                @click="askStamps('monthly')"
              />
            </div>
            <Button
              v-if="invoicing && row.key === STAMPS_ADDON && row.active"
              variant="subtle"
              class="mt-2 min-h-11 max-sm:w-full"
              :label="__('Open electronic invoicing', null, 'Cuenta')"
              data-testid="complemento-facturacion"
              @click="$emit('act', 'invoicing')"
            />
            <Button
              v-if="row.delivery?.help"
              variant="subtle"
              class="mt-2 min-h-11 max-sm:w-full"
              :label="__('Ask support for help', null, 'Cuenta')"
              :data-testid="`complemento-ayuda-${row.key}`"
              @click="askDeliveryHelp(row)"
            />
            <p
              v-if="row.reason"
              :id="`cuenta-complemento-${row.key}`"
              class="text-sm text-ink-gray-7"
            >
              {{ row.reason }}
            </p>
          </div>
          <!-- Turned off, still running through the month it paid (Boat's
               «addon_keeps_cycle»): «Se apaga el 30 nov», and «Reanudar»
               where its switch was. -->
          <Button
            v-if="row.endsOn"
            variant="subtle"
            class="min-h-11 shrink-0"
            :label="__('Resume', null, 'Cuenta')"
            :aria-label="row.resumeLabel"
            :disabled="blocked"
            :data-testid="`complemento-reanudar-${row.key}`"
            @click="ask(addonConfirm(row.addon, { isTrial, resume: true }))"
          />
          <AjustesSwitch
            v-else
            :model-value="row.active"
            :label="row.switchLabel"
            :disabled="blocked || !row.available"
            :aria-describedby="
              row.reason ? `cuenta-complemento-${row.key}` : undefined
            "
            :data-testid="`complemento-${row.key}`"
            @update:model-value="toggle(row)"
          />
        </li>
      </ul>
    </section>

    <p
      v-if="store && blocked && !door.loading.value"
      class="text-sm text-ink-gray-6"
      role="status"
    >
      {{ door.paymentActionReason.value }}
    </p>
    <!-- Support asked from a block above (Boat's «pide ayuda» step) without a
         support window on this site; the yearly row says it in place. -->
    <p
      v-if="door.supportError.value && !yearlyAsks"
      class="text-sm text-ink-red-7"
      role="alert"
    >
      {{ door.supportError.value }}
    </p>

    <ConfirmarSheet
      v-if="sheetMounted"
      :open="Boolean(pending) && !door.loading.value && !door.paymentHold.value"
      :confirm="pending"
      :busy="running"
      :disabled="blocked"
      :reason="blocked && !running ? door.paymentActionReason.value : ''"
      :error="error"
      @close="close"
      @confirm="run"
    />
    <TimbresSheet
      v-if="stampsMounted"
      :door="door"
      :open="stampsOpen && !door.loading.value && !door.paymentHold.value"
      :initial-mode="stampsMode"
      :turning-on="stampsTurningOn"
      :debounce-ms="debounceMs"
      @close="stampsOpen = false"
      @act="stampsAct"
      @done="stampsDone"
      @off="stampsOpen = false"
    />
    <CambioPlanSheet
      v-if="changeMounted"
      :door="door"
      :open="
        Boolean(changing) && !door.loading.value && !door.paymentHold.value
      "
      :target="changing"
      @close="changing = null"
      @act="actFromSheet"
      @request="requestInstead"
      @done="changed"
    />
    <EmptyState
      v-if="!store"
      state="empty"
      :title="__('The store is not available right now.', null, 'Cuenta')"
      :message="
        __(
          'Check the status in a moment; your plan and add-ons stay as they are.',
          null,
          'Cuenta',
        )
      "
      :action="__('Check status', null, 'Cuenta')"
      @action="door.load()"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { Button, toast } from 'frappe-ui'
import { EmptyState, StatusChip } from '@/components/ui'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import { seam } from './api'
import { capable, failureText, refusalView } from './autoservicio'
import { planDoneText, scheduledPlanView } from './cambioPlan'
import { planView } from './cuenta'
import {
  addonConfirm,
  addonPurchase,
  addonRows,
  planConfirm,
  planRows,
  requestedName,
} from './tienda'
import { STAMPS_ADDON, stampPacksRow, stampsRow } from './timbres'

// The confirm sheets mount on their first open; the self-service blocks only
// where Boat offers them.
const ConfirmarSheet = defineAsyncComponent(
  () => import('./ConfirmarSheet.vue'),
)
const CambioPlanSheet = defineAsyncComponent(
  () => import('./CambioPlanSheet.vue'),
)
const UsuariosCajas = defineAsyncComponent(() => import('./UsuariosCajas.vue'))
const Almacenamiento = defineAsyncComponent(
  () => import('./Almacenamiento.vue'),
)
const Aplicaciones = defineAsyncComponent(() => import('./Aplicaciones.vue'))
const TimbresSheet = defineAsyncComponent(() => import('./TimbresSheet.vue'))
const TiendaEnLinea = defineAsyncComponent(() => import('./TiendaEnLinea.vue'))

const props = defineProps({
  /** The page's payment door (pagos.js createPagos). */
  door: { type: Object, required: true },
  /** Raised by the page to open «Almacenamiento»'s sheet on one more block; «storage-handled» says it was answered, so the page drops it. */
  openStorage: { type: Number, default: 0 },
  /** The add-on a link names (its service_key, or «cfdi»): its row washes once and, when it can be bought, its purchase sheet opens; «addon-handled» says it was answered. */
  openAddon: { type: String, default: '' },
  /** Whether this person finishes CFDI in «Facturación electrónica» (the business's owner): its row links there, and turning it on goes there («act» with «invoicing»). */
  invoicing: { type: Boolean, default: false },
  /** How long the stamp package sheet waits after a choice before asking Boat. */
  debounceMs: { type: Number, default: 300 },
})
const emit = defineEmits(['act', 'storage-handled', 'addon-handled'])

// The prices of the cycle this site pays (meters.billing.billing_cycle): a plan
// request carries the plan, never the cycle.
const site = computed(() => planView(props.door.boot.value))
const annual = computed(() => site.value.annual)
const store = computed(() => props.door.boot.value?.store || null)
const isTrial = computed(() => site.value.isTrial)
const plans = computed(() => planRows(store.value, { annual: annual.value }))
const addons = computed(() =>
  addonRows(store.value, { resume: caps.value.keepsCycle }),
)
const requested = computed(() => requestedName(store.value))
const blocked = computed(() => props.door.paymentActionsBlocked())
// What Boat has on for this site (bootstrap.capabilities); none on an older Boat.
const caps = computed(() => {
  const data = props.door.boot.value
  return {
    seats: capable(data, 'seats'),
    storage: capable(data, 'storage_blocks'),
    apps: capable(data, 'apps'),
    // Boat's plan change refuses a trial (activation comes first): a trial
    // keeps the request it always had unless activation_choice is enabled.
    planChange: capable(data, 'plan_change') && !isTrial.value,
    activationChoice: capable(data, 'activation_choice'),
    // An add-on turned off keeps running through the month it paid; «Reanudar».
    keepsCycle: capable(data, 'addon_keeps_cycle'),
    // CFDI's stamp package: «Cambiar paquete» and turning it on over Boat's quote.
    stampPackages: capable(data, 'stamp_packages'),
    // CFDI prepaid 1-year stamp packs: flexible quantity quote and purchase.
    stampPacks: capable(data, 'stamp_packs'),
    // The online store's address, then «Enciende tu tienda».
    storefrontAddress: capable(data, 'storefront_address'),
  }
})
// The CFDI row's package and this month's stamps (bootstrap.stamp_packages).
const stampsState = computed(() =>
  caps.value.stampPackages
    ? stampsRow(props.door.boot.value?.stamp_packages)
    : null,
)
const stampPacksState = computed(() =>
  caps.value.stampPacks
    ? stampPacksRow(props.door.boot.value?.stamp_packs)
    : null,
)
const stampsFor = (row) => (row.key === STAMPS_ADDON ? stampsState.value : null)
const packsFor = (row) =>
  row.key === STAMPS_ADDON ? stampPacksState.value : null
const stampsMounted = ref(false)
const stampsOpen = ref(false)
const stampsMode = ref('')
const stampsTurningOn = ref(false)
function askStamps(initialMode = '', { turningOn = false } = {}) {
  if (props.door.paymentActionsBlocked()) return
  stampsMode.value = initialMode
  stampsTurningOn.value = turningOn
  stampsMounted.value = true
  stampsOpen.value = true
}
// Turning CFDI on with Boat's packages opens the stamp sheet; every other
// switch is one confirm (tienda.js addonPurchase).
function toggle(row) {
  const opens = addonPurchase(row, {
    stampPackages: caps.value.stampPackages,
    isTrial: isTrial.value,
    keepsCycle: caps.value.keepsCycle,
  })
  if (opens.sheet === 'stamps') askStamps('monthly', { turningOn: true })
  else ask(opens.confirm)
}
// The ink of each delivery tone (tienda.js addonDelivery).
const DELIVERY_INK = {
  neutral: 'text-ink-gray-8',
  warning: 'text-ink-amber-8',
  danger: 'text-ink-red-7',
  success: 'text-ink-green-8',
}
function askDeliveryHelp(row) {
  props.door.contactSupport(
    __('I need help to finish turning on {0}.', [row.name], 'Cuenta'),
  )
}
// The row a link sent the owner to, washed once (the shell's [data-fresh]: 2.4 s).
const WASH_MS = 2400
const washed = ref('')
let washTimer = 0
onBeforeUnmount(() => clearTimeout(washTimer))
function answerLink() {
  const wanted = props.openAddon
  if (!wanted) return
  const key = wanted === 'cfdi' ? STAMPS_ADDON : wanted
  const row = addons.value.find((one) => one.key === key)
  if (row) {
    washed.value = key
    clearTimeout(washTimer)
    washTimer = setTimeout(() => (washed.value = ''), WASH_MS)
    if (!row.active && !row.endsOn && row.available && !blocked.value)
      toggle(row)
  }
  emit('addon-handled')
}
// This tab is a chunk of its own: the link may be waiting when it mounts.
onMounted(answerLink)
watch(() => props.openAddon, answerLink)
function stampsAct(key) {
  stampsOpen.value = false
  emit('act', key)
}
async function stampsDone(out, said = '') {
  stampsOpen.value = false
  toast.success(said || out?.note || __('Change saved', null, 'Cuenta'))
  if (stampsTurningOn.value && props.invoicing) return emit('act', 'invoicing')
  await props.door.load()
}
const cycle = computed(() => (annual.value ? 'Anual' : 'Mensual'))
// The yearly row of a site without Boat's plan change shows support's error itself.
const yearlyAsks = computed(
  () => !caps.value.planChange && plans.value.some((plan) => plan.yearly),
)

// A plan or cycle change Boat scheduled (a cheaper plan, a cycle switch): Boat
// has no read of it alone; its quote for today's plan and cycle names it, and
// that quote is also the way to cancel it.
const scheduled = ref(null)
let scheduleTurn = 0
async function readScheduled() {
  const mine = ++scheduleTurn
  const current = plans.value.find((plan) => plan.current)
  if (!caps.value.planChange || !current) {
    scheduled.value = null
    return
  }
  try {
    const out = await seam('plan_change_quote', {
      target_plan: current.name,
      cycle: cycle.value,
    })
    if (mine === scheduleTurn)
      scheduled.value = scheduledPlanView(out, plans.value)
  } catch {
    // Only the line goes; the plans and their buttons stay.
    if (mine === scheduleTurn) scheduled.value = null
  }
}
watch(
  () => props.door.boot.value,
  (boot) => boot && readScheduled(),
  { immediate: true },
)

const sheetMounted = ref(false)
const pending = ref(null)
const running = ref(false)
const error = ref('')
// A payment or delivery hold drops a pending confirm (Mi plan's resolvePaymentState).
watch(
  () => props.door.paymentHold.value,
  (held) => {
    if (held && !running.value) pending.value = null
  },
)

function askYearly(plan) {
  props.door.contactSupport(
    __(
      'I want to switch my plan {0} to the yearly cycle.',
      [plan.display],
      'Cuenta',
    ),
  )
}
// Boat's quote for a plan or cycle, then the change itself (plan_change).
const changeMounted = ref(false)
const changing = ref(null)
// `undo`: today's plan and cycle, which Boat answers by cancelling what it scheduled.
function askChange(plan, inCycle, { undo = false } = {}) {
  if (props.door.paymentActionsBlocked()) return
  changeMounted.value = true
  changing.value = {
    plan: plan.name,
    display: plan.display,
    cycle: inCycle,
    undo,
  }
}
async function changed(out) {
  changing.value = null
  toast.success(planDoneText(out))
  await props.door.load()
}
function actFromSheet(key) {
  changing.value = null
  emit('act', key)
}
// Boat sends this change to Muelle (request_plan): the request it always was.
// A request carries the plan, never the cycle: the cycle goes to support.
function requestInstead(target) {
  changing.value = null
  const plan = plans.value.find((row) => row.name === target?.plan)
  if (!plan) return
  if (!plan.current) ask(planConfirm(plan))
  else if (target.cycle === 'Anual') askYearly(plan)
  else
    props.door.contactSupport(
      __(
        'I want to switch my plan {0} to the monthly cycle.',
        [plan.display],
        'Cuenta',
      ),
    )
}
function ask(confirm) {
  if (props.door.paymentActionsBlocked()) return
  error.value = ''
  sheetMounted.value = true
  pending.value = confirm
}
function close() {
  if (running.value) return
  pending.value = null
  error.value = ''
}
async function run() {
  const confirm = pending.value
  if (!confirm || running.value) return
  running.value = true
  error.value = ''
  const out =
    confirm.kind === 'plan'
      ? await props.door.requestPlan(confirm.target)
      : confirm.action === 'resume'
        ? await resumeAddon(confirm.addon)
        : await props.door.toggleAddon(confirm.addon, confirm.action)
  running.value = false
  if (!out.ok) {
    error.value = out.error || ''
    if (confirm.action === 'resume') pending.value = afterRefusedResume(confirm)
    return
  }
  pending.value = null
  toast.success(out.note || doneText(confirm))
  if (
    props.invoicing &&
    confirm.action === 'activate' &&
    confirm.addon?.service_key === STAMPS_ADDON
  )
    emit('act', 'invoicing')
}
// Boat's «Reanudar» (resume_addon): the add-on is on again, nothing charged
// now; the account is read again, after a refusal too (one that already
// ended comes back with its switch). Same answer shape as door.toggleAddon.
async function resumeAddon(addon) {
  if (props.door.paymentActionsBlocked() || !addon?.service_key)
    return { ok: false }
  try {
    const out = await seam('resume_addon', { service_key: addon.service_key })
    if (out?.ok !== true) {
      const refused = refusalView(out).text
      await props.door.load()
      return { ok: false, error: refused }
    }
    await props.door.load()
    return {
      ok: true,
      note: typeof out.message === 'string' ? out.message : '',
    }
  } catch (failure) {
    return { ok: false, error: failureText(failure) }
  }
}
// A «Reanudar» Boat refused because the add-on's last day passed: the account
// read again shows it off with its switch, so the sheet becomes that switch's
// «Activar» (a new activation, its price read back) under Boat's words. One
// still running (refused for another reason, such as the invoice run) keeps
// its «Reanudar» to try again.
function afterRefusedResume(confirm) {
  const fresh = addons.value.find(
    (row) => row.key === confirm.addon?.service_key,
  )
  if (!fresh || fresh.endsOn || fresh.active || !fresh.available) return confirm
  return addonConfirm(fresh.addon, {
    isTrial: isTrial.value,
    keepsCycle: caps.value.keepsCycle,
  })
}
function doneText(confirm) {
  if (confirm.kind === 'plan') return __('Change requested', null, 'Cuenta')
  if (confirm.action === 'resume') return __('Add-on resumed', null, 'Cuenta')
  return confirm.action === 'cancel'
    ? __('Add-on turned off', null, 'Cuenta')
    : __('Add-on turned on', null, 'Cuenta')
}
</script>
