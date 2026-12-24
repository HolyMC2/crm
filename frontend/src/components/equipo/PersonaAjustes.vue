<template>
  <!-- What the shop decided for this person, in one tonal group: puesto, pay,
       shop, what they may see and do, and how far they go on their own. Each
       row shows its value and changes in place. -->
  <ListGroup v-if="any" data-testid="equipo-ajustes">
    <div
      v-if="person.user"
      class="flex min-h-14 items-center gap-3 px-4 py-2"
      data-testid="equipo-puesto"
    >
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="text-sm text-[var(--muelle-on-surface-variant)]">{{
          __('Position', null, 'Equipo')
        }}</span>
        <span class="break-words text-base text-ink-gray-9">{{
          person.puesto || __('No position yet', null, 'Equipo')
        }}</span>
      </span>
      <button
        v-if="canPuesto"
        type="button"
        :class="PENCIL"
        :aria-label="__('Change position', null, 'Equipo')"
        :title="__('Change position', null, 'Equipo')"
        data-testid="equipo-puesto-cambiar"
        @click="openSheet('puesto')"
      >
        <span class="lucide-pencil size-5" aria-hidden="true" />
      </button>
    </div>

    <!-- «Sueldo»: where the company's pay setup has Muelle calculate or the
         aguinaldo on, for who may see pay. -->
    <div
      v-if="sueldoState !== 'off'"
      class="px-4 py-2"
      data-testid="equipo-sueldo"
    >
      <div class="flex min-h-11 items-center gap-3">
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="text-sm text-[var(--muelle-on-surface-variant)]">{{
            __('Pay', null, 'Equipo')
          }}</span>
          <span
            class="break-words text-base"
            :class="
              sueldoState === 'error' ? 'text-ink-red-7' : 'text-ink-gray-9'
            "
            data-testid="equipo-sueldo-actual"
            >{{
              sueldoState === 'error'
                ? __('Could not read their pay.', null, 'Equipo')
                : sueldoLine(sueldo)
            }}</span
          >
        </span>
        <button
          type="button"
          :class="PENCIL"
          :aria-label="sueldoAction"
          :title="sueldoAction"
          data-testid="equipo-sueldo-cambiar"
          @click="sueldoState === 'error' ? loadSueldo() : openSheet('sueldo')"
        >
          <span
            :class="[
              sueldoState === 'error'
                ? 'lucide-refresh-cw'
                : sinSueldo(sueldo)
                  ? 'lucide-plus'
                  : 'lucide-pencil',
              'size-5',
            ]"
            aria-hidden="true"
          />
        </button>
      </div>
      <p
        aria-live="polite"
        class="text-sm text-ink-green-8"
        data-testid="equipo-sueldo-dicho"
      >
        {{ said.sueldo }}
      </p>
    </div>

    <!-- «Tienda»: the shops this person works in and at what level (owner
         only, on a tenant with shops). Without one they read no stock. -->
    <div v-if="person.tiendas" class="px-4 py-2" data-testid="equipo-tienda">
      <div class="flex min-h-11 items-center gap-3">
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="text-sm text-[var(--muelle-on-surface-variant)]">{{
            __('Shop', null, 'Equipo')
          }}</span>
          <ul
            v-if="grants.length"
            class="flex min-w-0 flex-col gap-1"
            data-testid="equipo-tienda-actual"
          >
            <li
              v-for="g in grants"
              :key="g.shop"
              class="flex min-w-0 flex-col"
              :data-tienda="g.shop"
            >
              <span class="flex min-w-0 flex-wrap items-center gap-x-2">
                <span
                  class="break-words text-base text-ink-gray-9"
                  data-tienda-nombre
                  >{{ g.shop_label || g.shop }}</span
                >
                <StatusChip
                  v-if="g.is_default && grants.length"
                  :label="__('Main', null, 'Equipo')"
                  tone="neutral"
                  data-testid="equipo-tienda-principal"
                />
              </span>
              <span
                class="text-sm text-[var(--muelle-on-surface-variant)]"
                data-tienda-nivel
                >{{ shopLevelLabel(g.level) }}</span
              >
            </li>
          </ul>
          <span
            v-else-if="regions.length"
            class="break-words text-base text-ink-gray-9"
            data-testid="equipo-tienda-actual"
            >{{
              __('Runs the region {0}', [
                regions.map((r) => r.label).join(', '),
              ])
            }}</span
          >
          <span
            v-else-if="person.tiendas.can_change || !person.tiendas.reason"
            class="break-words text-base text-ink-gray-9"
            data-testid="equipo-tienda-actual"
            >{{ __('No shop: does not see stock or prices') }}</span
          >
        </span>
        <button
          v-if="person.tiendas.can_change"
          type="button"
          :class="PENCIL"
          :aria-label="tiendaAction"
          :title="tiendaAction"
          :aria-describedby="
            person.tiendas.reason ? 'equipo-tienda-motivo' : undefined
          "
          data-testid="equipo-tienda-cambiar"
          @click="openSheet('tienda')"
        >
          <span
            :class="[grants.length ? 'lucide-pencil' : 'lucide-plus', 'size-5']"
            aria-hidden="true"
          />
        </button>
      </div>
      <p
        v-if="person.tiendas.reason"
        id="equipo-tienda-motivo"
        class="text-sm text-[var(--muelle-on-surface-variant)]"
      >
        {{ person.tiendas.reason }}
      </p>
      <p
        aria-live="polite"
        class="text-sm text-ink-green-8"
        data-testid="equipo-tienda-dicho"
      >
        {{ said.tienda }}
      </p>
    </div>

    <AccesoSwitch
      v-for="item in access"
      :key="item.key"
      :item="item"
      :view="person[item.key]"
      :user="person.user"
      @update="(view) => emit('patch', { [item.key]: view })"
    />

    <!-- «Entrar con huella»: the devices that sign them in; the owner removes any. -->
    <div
      v-if="person.huella"
      class="flex min-h-14 items-center gap-3 px-4 py-2"
      data-testid="equipo-huella"
    >
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="text-sm text-[var(--muelle-on-surface-variant)]">{{
          __('Sign in with fingerprint', null, 'Perfil')
        }}</span>
        <span class="text-base text-ink-gray-9">{{
          devicesLine(person.huella.devices.length)
        }}</span>
      </span>
      <button
        type="button"
        :class="PENCIL"
        :aria-label="__('See their devices', null, 'Perfil')"
        :title="__('See their devices', null, 'Perfil')"
        data-testid="equipo-huella-ver"
        @click="openSheet('huella')"
      >
        <span class="lucide-pencil size-5" aria-hidden="true" />
      </button>
    </div>

    <!-- «Límites»: how far this person goes on their own, from the apps that
         enforce them; owner only. -->
    <div v-if="limits.length" class="px-4 py-2" data-testid="equipo-limites">
      <div
        v-for="row in limits"
        :key="row.provider + row.key"
        class="py-1"
        :data-limite="row.key"
      >
        <ChipGroup
          :model-value="row.value"
          :label="row.label"
          :options="row.choices"
          :clear-value="row.value"
          :testid="`equipo-limite-${row.key}`"
          @update:model-value="(value) => setLimit(row, value)"
        />
      </div>
      <p
        :role="said.limite?.error ? 'alert' : undefined"
        :aria-live="said.limite?.error ? undefined : 'polite'"
        class="text-sm"
        :class="said.limite?.error ? 'text-ink-red-7' : 'text-ink-green-8'"
        data-testid="equipo-limites-dicho"
      >
        {{ said.limite?.text }}
      </p>
    </div>

    <HuellaPersonaSheet
      v-if="opened.huella"
      v-model:open="open.huella"
      :user="person.user"
      :who="who"
      :devices="person.huella?.devices || []"
      @removed="(devices) => emit('patch', { huella: { devices } })"
    />
    <TiendaSheet
      v-if="opened.tienda && person.tiendas"
      v-model:open="open.tienda"
      :user="person.user"
      :who="who"
      :tiendas="person.tiendas"
      @saved="onTienda"
    />
    <SueldoSheet
      v-if="opened.sueldo && sueldoState === 'ready'"
      v-model:open="open.sueldo"
      :employee="employee"
      :who="who"
      :ajustes="sueldoAjustes"
      :pago="sueldo"
      @saved="onSueldo"
    />
    <PuestoSheet
      v-if="opened.puesto && canPuesto"
      v-model:open="open.puesto"
      :user="person.user"
      :who="who"
      :current="person.puesto || ''"
      @saved="emit('changed')"
    />
  </ListGroup>
</template>
<script setup>
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue'
import { ChipGroup, ListGroup, StatusChip } from '@/components/ui'
import AccesoSwitch from './AccesoSwitch.vue'
import { devicesLine } from '@/components/perfil/huella'
import { useTapWrites } from '@/composables/useTapWrites'
import {
  AJUSTES_GET,
  equipoApi,
  problemOf,
  shopGrants,
  shopLevelLabel,
  shopRegions,
  sinSueldo,
  sueldoLine,
  sueldoOf,
  sueldoShown,
  sueldosLeer,
} from '@/composables/useEquipo'

// Each sheet mounts on its first open.
const HuellaPersonaSheet = defineAsyncComponent(
  () => import('./HuellaPersonaSheet.vue'),
)
const TiendaSheet = defineAsyncComponent(() => import('./TiendaSheet.vue'))
const SueldoSheet = defineAsyncComponent(() => import('./SueldoSheet.vue'))
const PuestoSheet = defineAsyncComponent(() => import('./PuestoSheet.vue'))

const PENCIL =
  'press flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-3 text-ink-gray-8'

const props = defineProps({
  // get_person's answer
  person: { type: Object, required: true },
  employee: { type: String, required: true },
  who: { type: String, default: '' },
})
// `patch`: part of the person as the server sent it back; `changed`: read it again
const emit = defineEmits(['patch', 'changed'])

const SHEETS = { tienda: false, sueldo: false, puesto: false, huella: false }
const opened = reactive({ ...SHEETS })
const open = reactive({ ...SHEETS })
// The last answer of each row, said under it.
const said = reactive({ tienda: '', sueldo: '', limite: null })
function openSheet(key) {
  if (key in said) said[key] = ''
  opened[key] = true
  open[key] = true
}

const ACCESS = [
  {
    key: 'billing',
    testid: 'equipo-facturacion',
    method: 'set_billing_access',
    label: __('Can see billing'),
  },
  {
    key: 'dinero',
    testid: 'equipo-dinero',
    method: 'set_money_access',
    label: __('Sees the money of the business'),
  },
  {
    key: 'fotos',
    testid: 'equipo-fotos',
    method: 'set_photo_access',
    label: __('Takes product photos'),
  },
  {
    key: 'caja',
    testid: 'equipo-caja',
    method: 'set_register_supervisor',
    label: __('Supervises the register'),
  },
]
const access = computed(() => ACCESS.filter((item) => props.person[item.key]))
const canPuesto = computed(() =>
  (props.person.actions || []).includes('change_puesto'),
)
const any = computed(
  () =>
    !!props.person.user ||
    !!props.person.tiendas ||
    sueldoState.value !== 'off' ||
    access.value.length > 0 ||
    limits.value.length > 0,
)

// ── «Tienda»
const grants = computed(() => shopGrants(props.person.tiendas))
const regions = computed(() => shopRegions(props.person.tiendas))
const tiendaAction = computed(() =>
  grants.value.length
    ? __('Change shop', null, 'Equipo')
    : __('Add to a shop', null, 'Equipo'),
)
function onTienda(answer) {
  if (answer?.tiendas !== undefined) emit('patch', { tiendas: answer.tiendas })
  said.tienda = answer?.message || ''
}

// ── «Límites»: every tap shows at once and its write waits its turn, so two
// limits set in a row both stay.
const limits = ref([])
const writes = useTapWrites()
let lastLimit = 0
watch(
  () => props.person.limites,
  (limites) => {
    limits.value = (limites?.rows || []).map((row) => ({ ...row }))
  },
  { immediate: true },
)
function setLimit(row, value) {
  if (value === row.value) return
  const before = row.value
  const mine = ++lastLimit
  row.value = value
  said.limite = null
  writes.run(async () => {
    try {
      const answer = await equipoApi('doco.erp_experience.equipo.set_limit', {
        user: props.person.user,
        provider: row.provider,
        key: row.key,
        value,
      })
      if (mine !== lastLimit) return
      if (answer?.limites) emit('patch', { limites: answer.limites })
      said.limite = { text: answer?.message || '', error: false }
    } catch (error) {
      if (row.value === value) row.value = before
      said.limite = { text: problemOf(error).detail, error: true }
    }
  })
}

// ── «Sueldo»: off (no row), ready (their pay read) or error (the read failed)
const sueldoState = ref('off')
const sueldoAjustes = ref(null)
const sueldo = ref(null)
const sueldoAction = computed(() => {
  if (sueldoState.value === 'error') return __('Try again', null, 'Equipo')
  return sinSueldo(sueldo.value)
    ? __('How much do they earn?', null, 'Equipo')
    : __('Change pay', null, 'Equipo')
})
let asked = 0
/** Their company's pay setup decides whether the row shows, then their pay is read. */
async function loadSueldo() {
  const ticket = ++asked
  const { employee } = props
  let ajustes = null
  try {
    ajustes = await equipoApi(AJUSTES_GET, {
      company: props.person.company || undefined,
    })
  } catch {
    // A shop without the pay setup, or someone it refuses: no row.
  }
  if (ticket !== asked) return
  sueldoAjustes.value = ajustes
  if (!sueldoShown(ajustes)) {
    sueldoState.value = 'off'
    return
  }
  try {
    const found = (await sueldosLeer([employee], equipoApi))[employee] || null
    if (ticket !== asked) return
    sueldo.value = found
    sueldoState.value = found ? 'ready' : 'off'
  } catch {
    if (ticket === asked) sueldoState.value = 'error'
  }
}
function onSueldo(answer) {
  const pago = sueldoOf(answer?.pago)
  if (pago) sueldo.value = pago
  said.sueldo = __('Pay saved.', null, 'Equipo')
}
watch([() => props.employee, () => props.person.company], loadSueldo, {
  immediate: true,
})
</script>
