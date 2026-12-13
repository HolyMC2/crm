<template>
  <!-- One bank login Syncfy brought (retired): the institution owns the
       header, its state in the hero, then the accounts it brought with the
       Bank Account each feeds and the movements that waited for a decision.
       The page only reads: while the connector is off the login is history,
       and while it runs a manager acts on it in the connector's Desk form. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-bancos-conexion
  >
    <AppBar
      :back="pane ? false : backTo"
      back-label="Volver a Bancos"
      context="Bancos"
      :title="conexion ? conexionBank(conexion) || 'Conexión' : 'Conexión'"
      :bell="!pane"
      :stack="false"
    >
      <template v-if="pane" #actions>
        <RouterLink
          :to="backTo"
          class="flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
          aria-label="Cerrar conexión"
          title="Cerrar conexión"
        >
          <span class="lucide-x size-6" aria-hidden="true" />
        </RouterLink>
      </template>
    </AppBar>

    <div
      v-if="loadError"
      role="alert"
      class="mx-4 my-3 space-y-3 rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
    >
      <p>{{ loadError }}</p>
      <Button label="Reintentar" @click="load()" />
    </div>
    <div
      v-else-if="!conexion"
      role="status"
      aria-label="Cargando conexión…"
      class="space-y-3 px-4 py-4"
    >
      <div class="h-28 animate-pulse rounded-7 bg-surface-gray-2" />
      <div
        v-for="n in 3"
        :key="n"
        class="h-16 animate-pulse rounded-7 bg-surface-gray-2"
      />
    </div>

    <template v-else>
      <!-- Hero: what state the login is in and why. -->
      <section
        class="px-4 pb-3 pt-2"
        aria-label="Estado"
        data-bancos-conexion-hero
      >
        <!-- Who logs in tells two logins at one bank apart: «Banco, usuario t**t». -->
        <p class="text-sm text-ink-gray-6" data-bancos-conexion-tipo>
          {{ [conexion.kind_word, conexion.user].filter(Boolean).join(', ') }}
        </p>
        <p
          class="title-face text-2xl font-semibold"
          :class="
            conexion.tone === 'needs' ? 'text-ink-amber-8' : 'text-ink-gray-9'
          "
          data-bancos-conexion-estado
        >
          {{ conexion.word }}
        </p>
        <p v-if="conexion.detail" class="mt-1 text-base text-ink-gray-8">
          {{ conexion.detail }}
        </p>
        <p v-if="refreshed" class="mt-1 text-sm text-ink-gray-6">
          {{ refreshed }}
        </p>
        <p v-if="conexion.asks_code" class="text-sm text-ink-gray-6">
          Este banco pide un código cada vez que sincronizas.
        </p>

        <a
          v-if="can.conectar"
          :href="deskHref"
          class="press mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-gray-2 px-4 text-base font-medium text-ink-gray-8"
          data-bancos-conexion-escritorio
        >
          <span class="lucide-external-link size-4" aria-hidden="true" />
          Administrar en el escritorio
        </a>

        <!-- The SAT login whose invoices went to Contador. -->
        <p
          v-if="conexion.kind === 'Tax' && conexion.feeds_contador"
          class="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-green-2 px-4 text-sm font-medium text-ink-green-8"
          data-bancos-conexion-sat
        >
          <span class="lucide-check-check size-4" aria-hidden="true" />
          Sus facturas llegan a Contador
        </p>
      </section>

      <!-- Accounts: each one feeds a Bank Account, or waits for one. -->
      <section
        v-if="cuentas.length"
        class="mt-2"
        aria-label="Cuentas"
        data-bancos-conexion-cuentas
      >
        <h2 class="px-4 pb-1 text-sm font-semibold text-ink-gray-7">Cuentas</h2>
        <ul class="divide-y divide-outline-gray-1">
          <!-- A linked account opens its Bank Account. -->
          <li
            v-for="account in cuentas"
            :key="account.name"
            :data-syncfy-account="account.name"
          >
            <ListRow
              :title="syncfyAccountTitle(account, conexion)"
              :subtitle="accountLine(account)"
              :subtitle-lines="2"
              :meta="
                account.balance === null
                  ? ''
                  : money(account.balance, account.currency || tenantCurrency())
              "
              :icon="
                account.type === 'Credit Card'
                  ? 'lucide-credit-card'
                  : 'lucide-wallet'
              "
              :to="
                account.cuenta
                  ? { name: 'BancoCuenta', params: { cuenta: account.cuenta } }
                  : undefined
              "
            />
          </li>
        </ul>
      </section>

      <!-- Movements that waited for a decision (Syncfy Transaction Held / Removed). -->
      <section
        v-if="revisar.length"
        class="mt-4"
        aria-label="Por revisar"
        data-bancos-conexion-revisar
      >
        <h2
          class="flex items-baseline gap-2 px-4 pb-1 text-sm font-semibold text-ink-gray-7"
        >
          <span>Por revisar</span>
          <span class="num font-medium text-ink-gray-6">{{
            revisar.length
          }}</span>
        </h2>
        <ul class="divide-y divide-outline-gray-1">
          <li
            v-for="row in revisar"
            :key="row.name"
            class="px-4 py-3"
            :data-syncfy-movimiento="row.name"
          >
            <div class="flex items-start gap-3">
              <div class="min-w-0 flex-1">
                <p class="break-words text-base text-ink-gray-9">
                  {{ row.title }}
                </p>
                <p class="text-sm text-ink-gray-6">
                  {{ dayText(row.date)
                  }}<template v-if="row.detail">, {{ row.detail }}</template>
                </p>
              </div>
              <p
                class="num whitespace-nowrap text-base font-semibold"
                :class="amountTone(row.amount)"
              >
                {{ signedMoney(row.amount, row.currency || tenantCurrency()) }}
              </p>
            </div>
            <p v-if="row.reason" class="mt-1 text-sm text-ink-amber-8">
              {{ row.reason }}
            </p>
            <!-- Contador held it: its review and its retry are Contador's,
                 for whoever holds its fiscal role. -->
            <template v-if="row.contador && !row.removed">
              <a
                v-if="can.contador"
                href="/contador/bancos"
                class="press mt-2 inline-flex min-h-11 items-center rounded-full bg-surface-gray-2 px-4 text-base font-medium text-ink-gray-8"
                data-bancos-revisar-contador
                >Revisar en Contador</a
              >
              <p
                v-else
                class="mt-1 text-sm text-ink-gray-6"
                data-bancos-revisar-contador-pide
              >
                Se revisa en Contador. Pide al área de contabilidad que lo vea.
              </p>
            </template>
          </li>
        </ul>
      </section>

      <div class="h-24 flex-none lg:h-10" aria-hidden="true" />
    </template>
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { Button } from 'frappe-ui'
import { AppBar, ListRow } from '@/components/ui'
import { useLiveList } from '@/composables/liveList'
import { formatDate } from '@/utils/display'
import { amountTone, bancosApi, errorText, money, signedMoney } from './bancos'
import {
  LIVE_CONEXIONES,
  conexionBank,
  countText,
  movementsWaiting,
  refreshedText,
  sameAccountName,
  syncfyAccountTitle,
  waitingText,
} from './conectados'
import { tenantCurrency } from '@/utils/tenantFormat'

const props = defineProps({
  /** The Syncfy Connection's name (its credential id), from the route. */
  name: { type: String, required: true },
  pane: { type: Boolean, default: false },
})
const route = useRoute()
const data = ref(null)
const loadError = ref('')

const conexion = computed(() => data.value?.conexion || null)
const can = computed(() => data.value?.can || {})
const cuentas = computed(() =>
  (conexion.value?.accounts || []).filter((a) => a.type !== 'Tax'),
)
const revisar = computed(() => data.value?.revisar || [])
// A login only syncs while the connector runs; off, its last refresh is history.
const refreshed = computed(() =>
  conexion.value?.status === 'Disconnected' || !conexion.value?.enabled
    ? ''
    : refreshedText(conexion.value),
)
// While the connector runs, its own form acts on the login (sync, code, link, disconnect).
const deskHref = computed(
  () => `/app/syncfy-connection/${encodeURIComponent(props.name)}`,
)
const backTo = computed(() => ({
  name: 'Bancos',
  query: route.query.empresa ? { empresa: route.query.empresa } : {},
}))

function accountLine(account) {
  if (account.relink) return 'Contador dejó de recibirla'
  if (!account.linked) {
    const held = Number(account.waiting?.sin_enlazar) || 0
    if (!held) return 'Sin enlazar'
    // Off, nothing will bring them in: they stay with what Syncfy brought.
    if (!conexion.value?.enabled)
      return `Sin enlazar, ${countText(held)} ${held === 1 ? 'movimiento no entró' : 'movimientos no entraron'} a Bancos`
    return `Sin enlazar, ${movementsWaiting(held)}`
  }
  const waiting = waitingText({ revisar: account.waiting?.revisar })
  // An account created from this one carries its name; the row's title says it already.
  const target = sameAccountName(
    account.cuenta_label,
    syncfyAccountTitle(account, conexion.value),
  )
    ? 'su cuenta en Bancos'
    : account.cuenta_label
  const feeds = target
    ? `Llega a ${target}${account.contador ? ' (Contador)' : ''}`
    : 'Enlazada'
  return waiting ? `${feeds}, ${waiting}` : feeds
}
function dayText(day) {
  const text = formatDate(day, { weekday: true })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

let sequence = 0
async function load({ quiet = false } = {}) {
  const mine = ++sequence
  if (!quiet) loadError.value = ''
  try {
    const result = await bancosApi('conexion', { conexion: props.name })
    if (mine === sequence) data.value = result
  } catch (error) {
    if (mine === sequence && !quiet) loadError.value = errorText(error)
  }
}
watch(
  () => props.name,
  () => {
    data.value = null
    load()
  },
  { immediate: true },
)
// While the connector runs, its poller and webhook move the login; the page follows them.
useLiveList(LIVE_CONEXIONES, () => load({ quiet: true }), {
  minIntervalMs: 5000,
})

defineExpose({ reload: load })
</script>
