<template>
  <!-- Avisos del banco: what waits for the owner first (notices to decide,
       movements the statement did not bring, a phone that needs them), then
       the accounts and how each one's notices arrive, the phones, and the
       latest notices. Beside the cards on desktop, a page on the phone. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-bancos-avisos-pagina
  >
    <AppBar
      :back="pane ? false : backTo"
      back-label="Volver a Bancos"
      context="Bancos"
      title="Avisos del banco"
      :bell="!pane"
      :stack="false"
    >
      <template v-if="pane" #actions>
        <RouterLink
          :to="backTo"
          class="flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
          aria-label="Cerrar avisos"
          title="Cerrar avisos"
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
      v-else-if="!data"
      role="status"
      aria-label="Cargando avisos…"
      class="space-y-3 px-4 py-4"
    >
      <div
        v-for="n in 4"
        :key="n"
        class="h-16 animate-pulse rounded-7 bg-surface-gray-2"
      />
    </div>

    <template v-else>
      <section
        v-if="porRevisar.length"
        class="mt-2"
        aria-label="Por revisar"
        data-avisos-revisar
      >
        <h2 class="px-4 pb-1 text-sm font-semibold text-ink-gray-7">
          Por revisar
        </h2>
        <ul class="divide-y divide-outline-gray-1">
          <AvisoRevisar
            v-for="a in porRevisar"
            :key="a.name"
            :aviso="a"
            :company="company"
            :cuentas="cuentasConAvisos"
            @done="load({ quiet: true })"
          />
        </ul>
      </section>

      <section
        v-if="noAparecen.length"
        class="mt-6"
        aria-label="No están en tu estado de cuenta"
        data-avisos-no-aparecen
      >
        <h2 class="px-4 pb-1 text-sm font-semibold text-ink-gray-7">
          No están en tu estado de cuenta
        </h2>
        <ul class="divide-y divide-outline-gray-1">
          <li
            v-for="m in noAparecen"
            :key="m.name"
            class="flex items-center gap-3 px-4 py-3"
          >
            <div class="min-w-0 flex-1">
              <p class="text-base text-ink-gray-9">
                {{ Number(m.withdrawal) ? 'Salió' : 'Entró' }}
                {{ money(Number(m.withdrawal) || Number(m.deposit)) }} ·
                {{ dayText(m.date) }}
              </p>
              <p class="line-clamp-1 text-sm text-ink-gray-6">
                {{ m.description }}
              </p>
            </div>
            <Button
              class="min-h-11 flex-none"
              label="Quitar"
              :loading="quitando === m.name"
              :disabled="!!quitando"
              @click="quitar(m.name)"
            />
          </li>
        </ul>
      </section>

      <section class="mt-6" aria-label="Cuentas" data-avisos-cuentas>
        <h2 class="px-4 pb-1 text-sm font-semibold text-ink-gray-7">Cuentas</h2>
        <ul class="divide-y divide-outline-gray-1">
          <li v-for="c in cuentas" :key="c.bank_account">
            <ListRow
              :title="c.nombre"
              :subtitle="cuentaLine(c, labels)"
              icon="lucide-landmark"
              @click="openCuenta(c)"
            >
              <template #trailing>
                <StatusChip
                  v-if="c.avisos && c.conexion?.enabled"
                  label="Al momento"
                  tone="success"
                />
                <span
                  v-else
                  class="lucide-chevron-right size-5 text-ink-gray-5"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
          </li>
        </ul>
      </section>

      <section class="mt-6" aria-label="Teléfonos" data-avisos-telefonos>
        <h2 class="px-4 pb-1 text-sm font-semibold text-ink-gray-7">
          Teléfonos
        </h2>
        <ul class="divide-y divide-outline-gray-1">
          <li v-for="t in telefonos" :key="t.name">
            <ListRow
              :title="t.nombre || 'Teléfono'"
              :subtitle="telefonoLine(t)"
              :subtitle-tone="telefonoNeeds(t) ? 'danger' : ''"
              :subtitle-lines="2"
              icon="lucide-smartphone"
            >
              <template #trailing>
                <Button
                  size="sm"
                  label="Quitar"
                  :loading="quitandoTelefono === t.name"
                  :disabled="!!quitandoTelefono"
                  @click.stop="quitarTelefono(t)"
                />
              </template>
            </ListRow>
          </li>
          <li>
            <ListRow
              :title="
                telefonos.length
                  ? 'Vincular otro teléfono'
                  : 'Vincular un teléfono'
              "
              subtitle="Android: lee los avisos de la app de tu banco"
              icon="lucide-qr-code"
              data-avisos-vincular
              @click="qrOpen = true"
            />
          </li>
        </ul>
      </section>

      <section
        v-if="recientes.length"
        class="mt-6 pb-8"
        aria-label="Últimos avisos"
        data-avisos-recientes
      >
        <h2 class="px-4 pb-1 text-sm font-semibold text-ink-gray-7">
          Últimos avisos
        </h2>
        <ul class="divide-y divide-outline-gray-1">
          <li v-for="a in recientes" :key="a.name">
            <ListRow
              :title="avisoLine(a)"
              :subtitle="avisoOrigen(a)"
              icon="lucide-bell"
            >
              <template #trailing>
                <StatusChip
                  :label="estadoWord(a.estado).label"
                  :tone="estadoWord(a.estado).tone"
                />
              </template>
            </ListRow>
          </li>
        </ul>
      </section>
    </template>

    <TelefonoSheet
      v-if="qrMounted"
      v-model:open="qrOpen"
      :company="company"
      @paired="load({ quiet: true })"
    />
    <AvisoCuentaSheet
      v-if="cuentaMounted"
      v-model:open="cuentaOpen"
      :company="company"
      :cuenta="cuentaElegida"
      :telefonos="telefonos"
      :buzones="data?.buzones || []"
      @saved="load({ quiet: true })"
    />
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { Button } from 'frappe-ui'
import { AppBar, ListRow, StatusChip } from '@/components/ui'
import { useLiveList } from '@/composables/liveList'
import { bancosApi, dayLabel, errorText, money } from './bancos'
import AvisoRevisar from './AvisoRevisar.vue'
import {
  LIVE_AVISOS,
  appLabels,
  avisoLine,
  avisoOrigen,
  avisosApi,
  cuentaLine,
  estadoWord,
  telefonoLine,
  telefonoNeeds,
} from './avisos'

const TelefonoSheet = defineAsyncComponent(() => import('./TelefonoSheet.vue'))
const AvisoCuentaSheet = defineAsyncComponent(
  () => import('./AvisoCuentaSheet.vue'),
)

defineProps({ pane: { type: Boolean, default: false } })
const route = useRoute()
const data = ref(null)
const loadError = ref('')
const company = ref(String(route.query.empresa || ''))
const quitando = ref('')
const quitandoTelefono = ref('')
const qrOpen = ref(false)
const qrMounted = ref(false)
watch(qrOpen, (open) => open && (qrMounted.value = true))
const cuentaOpen = ref(false)
const cuentaMounted = ref(false)
watch(cuentaOpen, (open) => open && (cuentaMounted.value = true))
const cuentaElegida = ref(null)

const backTo = computed(() => ({
  name: 'Bancos',
  query: route.query.empresa ? { empresa: route.query.empresa } : {},
}))
const porRevisar = computed(() => data.value?.por_revisar || [])
const noAparecen = computed(() => data.value?.no_aparecen || [])
const cuentas = computed(() => data.value?.cuentas || [])
const telefonos = computed(() => data.value?.telefonos || [])
const recientes = computed(() => data.value?.recientes || [])
const labels = computed(() => appLabels(telefonos.value))
const cuentasConAvisos = computed(() =>
  cuentas.value
    .filter((c) => c.avisos && c.conexion?.enabled)
    .map((c) => ({ value: c.bank_account, label: c.nombre })),
)

function dayText(day) {
  return dayLabel(day)
}

let sequence = 0
async function load({ quiet = false } = {}) {
  const mine = ++sequence
  if (!quiet) loadError.value = ''
  try {
    if (!company.value) {
      const lista = await bancosApi('cuentas', {})
      company.value = lista.company || ''
    }
    const result = await avisosApi('resumen', { company: company.value })
    if (mine === sequence) data.value = result
  } catch (error) {
    if (mine === sequence && !quiet) loadError.value = errorText(error)
  }
}
watch(
  () => route.query.empresa,
  (empresa) => {
    if (empresa) company.value = String(empresa)
    load()
  },
  { immediate: true },
)
useLiveList(LIVE_AVISOS, () => load({ quiet: true }), { minIntervalMs: 5000 })

function openCuenta(c) {
  cuentaElegida.value = c
  cuentaOpen.value = true
}
async function quitar(name) {
  quitando.value = name
  try {
    await avisosApi('quitar_movimiento', {
      company: company.value,
      bank_transaction: name,
    })
    await load({ quiet: true })
  } catch (error) {
    loadError.value = errorText(error)
  } finally {
    quitando.value = ''
  }
}
async function quitarTelefono(t) {
  quitandoTelefono.value = t.name
  try {
    await avisosApi('quitar_telefono', {
      company: company.value,
      dispositivo: t.name,
    })
    await load({ quiet: true })
  } catch (error) {
    loadError.value = errorText(error)
  } finally {
    quitandoTelefono.value = ''
  }
}
</script>
