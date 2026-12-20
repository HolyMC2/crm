<template>
  <!-- Pronóstico (doco pronostico/caja.py): what the bank and the cash
       boxes will hold each of the next 7 or 30 days, from what really comes
       in and goes out, where each peso comes from, the low point against the
       owner's floor, the month's sales at this pace against its goal, and the
       repeating expenses the owner answers once. The round and the assistant
       read the same numbers. Nothing here moves money. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-pronostico
  >
    <AppBar
      title="Pronóstico"
      context="Tu dinero"
      :back="{ name: 'Bancos', query: companyQuery }"
      back-label="Volver a Bancos"
      :loading="loading && !!data"
    >
      <template v-if="data?.can_edit" #actions>
        <button
          type="button"
          class="press grid size-10 place-items-center rounded-full text-ink-gray-7"
          aria-label="Ajustes del pronóstico"
          title="Ajustes del pronóstico"
          data-pronostico-ajustes
          @click="openSettings"
        >
          <span class="lucide-settings-2 size-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <p
      v-if="error"
      role="alert"
      class="mx-4 my-3 rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
      data-pronostico-problema
    >
      {{ error }}
    </p>
    <div
      v-else-if="!data"
      role="status"
      aria-label="Cargando…"
      class="space-y-3 px-4 py-4"
    >
      <div class="h-40 animate-pulse rounded-7 bg-surface-gray-2" />
      <div class="h-16 animate-pulse rounded-6 bg-surface-gray-2" />
    </div>

    <!-- Desktop is not a stretched phone: the amounts stay next to their names. -->
    <div v-else class="flex w-full flex-none flex-col lg:max-w-3xl">
      <div class="flex-none px-4 pt-2">
        <Segmented
          :model-value="shown"
          :options="DIAS"
          label="Días que mira"
          @update:model-value="pickDias"
        />
      </div>

      <!-- Where the money ends, its band, and the day it is lowest. -->
      <section
        class="mx-4 mt-3 flex-none rounded-7 bg-surface-gray-1 p-4"
        aria-label="Lo que tendrás"
        data-pronostico-hero
      >
        <p class="text-sm text-ink-gray-7">En {{ data.dias }} días</p>
        <p class="text-2xl font-semibold tabular-nums text-ink-gray-9">
          {{ fmt(data.final) }}
        </p>
        <p class="text-sm tabular-nums text-ink-gray-7">
          Hoy {{ fmt(data.apertura.monto) }}
          <template v-if="last">
            · entre {{ fmt(last.bajo) }} y {{ fmt(last.alto) }}
          </template>
        </p>
        <p
          v-if="data.falta"
          class="mt-2 text-base font-medium text-ink-red-7"
          data-pronostico-falta
        >
          Te faltan {{ fmt(data.falta.monto) }} {{ diaTexto(data.falta.fecha) }}
        </p>
        <p
          v-else-if="data.bajo"
          class="mt-2 text-sm text-ink-gray-8"
          data-pronostico-bajo
        >
          Lo más bajo: {{ fmt(data.bajo.saldo) }}
          {{ diaTexto(data.bajo.fecha) }}
        </p>
        <div
          class="relative mt-3 h-28"
          role="img"
          :aria-label="`Saldo de cada día; ${pisoTexto(data.piso, fmt)}`"
          data-pronostico-barras
        >
          <span
            v-if="chart.piso !== null"
            class="pointer-events-none absolute inset-x-0 border-t border-dashed border-outline-gray-4"
            :style="{ top: `${chart.piso}%` }"
            aria-hidden="true"
          />
          <span
            class="pointer-events-none absolute inset-x-0 border-t border-outline-gray-2"
            :style="{ top: `${chart.cero}%` }"
            aria-hidden="true"
          />
          <div class="absolute inset-0 flex gap-px">
            <div
              v-for="b in chart.bars"
              :key="b.fecha"
              class="relative h-full min-w-0 flex-1"
              :title="`${diaCorto(b.fecha)}: ${fmt(b.saldo)}`"
            >
              <span
                class="absolute inset-x-0 mx-auto max-w-6 rounded-t-[4px]"
                :class="b.debajo ? 'bg-surface-red-5' : 'bg-surface-gray-5'"
                :style="{ top: `${b.top}%`, height: `${b.height}%` }"
              />
            </div>
          </div>
        </div>
        <div
          class="mt-1 flex justify-between text-xs text-ink-gray-6"
          aria-hidden="true"
        >
          <span>{{ diaCorto(chart.bars[0]?.fecha) }}</span>
          <span>{{ pisoTexto(data.piso, fmt) }}</span>
          <span>{{ diaCorto(last?.fecha) }}</span>
        </div>
      </section>

      <ul
        v-if="data.avisos.length"
        class="mx-4 mt-3 flex-none space-y-1 rounded-7 bg-surface-amber-2 p-3 text-sm text-ink-amber-8"
        data-pronostico-avisos
      >
        <li v-for="(a, i) in data.avisos" :key="i">
          {{ a.texto }}
          <RouterLink
            v-if="a.to"
            :to="shellPath(a.to)"
            class="font-medium underline"
          >
            Ver
          </RouterLink>
        </li>
      </ul>

      <!-- Each source, what it brings or takes, and its lines on a tap. -->
      <ul
        class="mt-3 flex-none divide-y divide-outline-gray-1"
        aria-label="De dónde sale"
        data-pronostico-fuentes
      >
        <li v-for="src in data.fuentes" :key="src.fuente">
          <button
            type="button"
            class="state-layer flex min-h-11 w-full items-baseline gap-3 px-4 py-3 text-left"
            :aria-expanded="abierta === src.fuente"
            :data-pronostico-fuente="src.fuente"
            @click="abierta = abierta === src.fuente ? '' : src.fuente"
          >
            <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
              src.nombre
            }}</span>
            <span
              class="whitespace-nowrap text-sm tabular-nums"
              :class="src.base < 0 ? 'text-ink-gray-7' : 'text-ink-gray-9'"
              >{{ fuenteMonto(src, fmt) }}</span
            >
          </button>
          <ExpandTransition>
            <ul
              v-if="abierta === src.fuente"
              class="px-4 pb-3"
              :data-pronostico-lineas="src.fuente"
            >
              <li
                v-for="(ln, i) in src.lineas"
                :key="i"
                class="flex items-baseline gap-3 py-1 text-sm"
              >
                <span class="w-14 flex-none text-ink-gray-6">{{
                  diaCorto(ln.fecha)
                }}</span>
                <span class="min-w-0 flex-1 break-words text-ink-gray-8">{{
                  ln.etiqueta
                }}</span>
                <span class="whitespace-nowrap tabular-nums text-ink-gray-8"
                  >{{ ln.monto < 0 ? '−' : '+'
                  }}{{ fmt(Math.abs(ln.monto)) }}</span
                >
              </li>
              <li
                v-if="src.n > src.lineas.length"
                class="pt-1 text-sm text-ink-gray-6"
              >
                y {{ src.n - src.lineas.length }} más
              </li>
            </ul>
          </ExpandTransition>
        </li>
      </ul>

      <!-- The month's sales at this pace against its goal. -->
      <section
        v-if="data.ventas"
        class="mx-4 mt-4 flex-none rounded-7 bg-surface-gray-1 p-4"
        aria-label="Ventas del mes"
        data-pronostico-ventas
      >
        <div class="flex items-start justify-between gap-3">
          <p class="min-w-0 text-sm text-ink-gray-7">
            Ventas del mes: llevas {{ fmt(data.ventas.llevas) }}
          </p>
          <button
            v-if="data.can_edit && data.ventas.meta"
            type="button"
            class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-8"
            aria-label="Cambiar la meta del mes"
            title="Cambiar la meta del mes"
            data-pronostico-meta-editar
            @click="openMeta"
          >
            <span class="lucide-pencil size-4" aria-hidden="true" />
          </button>
        </div>
        <p class="text-lg font-semibold tabular-nums text-ink-gray-9">
          Cierras en {{ fmt(data.ventas.pronostico) }}
        </p>
        <template v-if="data.ventas.meta">
          <div
            class="mt-2 h-3 overflow-hidden rounded-full bg-surface-gray-3"
            role="progressbar"
            :aria-valuenow="pace"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-label="`Al ritmo de hoy llegas al ${pace} % de tu meta`"
          >
            <span
              class="block h-full rounded-full"
              :class="
                data.ventas.llega ? 'bg-surface-green-3' : 'bg-surface-amber-3'
              "
              :style="{ width: `${pace}%` }"
            />
          </div>
          <p class="mt-2 text-sm text-ink-gray-7" data-pronostico-meta>
            Meta {{ fmt(data.ventas.meta) }}
            <template v-if="!data.ventas.llega">
              · te faltan {{ fmt(data.ventas.falta) }}
            </template>
          </p>
        </template>
        <Button
          v-else-if="data.can_edit"
          class="mt-2 min-h-11"
          label="Poner meta del mes"
          data-pronostico-meta-poner
          @click="openMeta"
        />
      </section>

      <!-- The expenses that repeat each month: the owner answers once. -->
      <section
        v-if="data.recurrentes.length"
        class="mx-4 mt-4 flex-none rounded-7 bg-surface-gray-1"
        aria-label="Gastos que se repiten"
        data-pronostico-recurrentes
      >
        <ul class="divide-y divide-outline-gray-1">
          <li
            v-for="g in data.recurrentes"
            :key="g.cuenta"
            class="flex items-center gap-3 px-4 py-2"
            :data-pronostico-gasto="g.cuenta"
          >
            <span class="min-w-0 flex-1">
              <span class="block break-words text-base text-ink-gray-9">{{
                g.concepto
              }}</span>
              <span class="block text-sm tabular-nums text-ink-gray-7">{{
                gastoTexto(g, fmt)
              }}</span>
            </span>
            <template v-if="data.can_edit && g.estado === 'sugerido'">
              <Button
                class="min-h-11 flex-none"
                label="No"
                :data-pronostico-gasto-no="g.cuenta"
                @click="answer(g, 'descartado')"
              />
              <Button
                class="min-h-11 flex-none"
                label="Sí cuenta"
                :data-pronostico-gasto-si="g.cuenta"
                @click="answer(g, 'confirmado')"
              />
            </template>
            <button
              v-else-if="data.can_edit"
              type="button"
              class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-8"
              :aria-label="`Cambiar ${g.concepto}`"
              :title="`Cambiar ${g.concepto}`"
              :data-pronostico-gasto-editar="g.cuenta"
              @click="openGasto(g)"
            >
              <span class="lucide-pencil size-4" aria-hidden="true" />
            </button>
          </li>
        </ul>
        <p
          v-if="gastoProblem"
          role="alert"
          class="px-4 pt-1 text-sm text-ink-red-7"
        >
          {{ gastoProblem }}
        </p>
      </section>
      <div class="h-24 flex-none lg:h-10" aria-hidden="true" />
    </div>

    <!-- The owner's settings: warning, floor, which sources count. -->
    <BottomSheet
      v-model:open="prefs.open"
      title="Ajustes del pronóstico"
      layer="pronostico-ajustes"
      :dismissible="!prefsDirty"
    >
      <div class="space-y-4 pb-2" data-pronostico-ajustes-sheet>
        <Switch
          v-model="prefs.avisar"
          label="Avisarme antes de bajar del piso"
          data-pronostico-avisar
        />
        <Switch
          v-model="prefs.cuidar_colchon"
          label="El colchón es el piso"
          data-pronostico-colchon
        />
        <Field
          v-model="prefs.minimo"
          type="money"
          label="Saldo mínimo que quieres"
          :currency="data?.currency || undefined"
          data-pronostico-minimo
        />
        <ChipGroup
          v-model="prefs.fuentes"
          multiple
          label="Qué cuenta"
          :options="fuenteOpciones"
          testid="pronostico-fuentes"
        />
      </div>
      <template #actions>
        <!-- in the foot, so a sheet that comes back refused shows why at once -->
        <p
          v-if="prefs.problem"
          role="alert"
          class="text-sm text-ink-red-7"
          data-pronostico-ajustes-problema
        >
          {{ prefs.problem }}
        </p>
        <div class="flex gap-2">
          <Button
            class="min-h-11 flex-1"
            label="Cancelar"
            @click="prefs.open = false"
          />
          <Button
            class="min-h-11 flex-1"
            variant="solid"
            label="Guardar"
            :disabled="!prefsDirty"
            data-pronostico-guardar
            @click="saveSettings"
          />
        </div>
      </template>
    </BottomSheet>

    <!-- The month's sales goal (the budget's «Meta de ventas»). -->
    <BottomSheet
      v-model:open="goal.open"
      title="Meta de ventas del mes"
      layer="pronostico-meta"
    >
      <div class="pb-2" data-pronostico-meta-sheet>
        <Field
          v-model="goal.monto"
          type="money"
          label="Meta"
          :currency="data?.currency || undefined"
          :error="goal.problem"
          data-pronostico-meta-monto
        />
      </div>
      <template #actions>
        <div class="flex gap-2">
          <Button
            class="min-h-11 flex-1"
            label="Cancelar"
            @click="goal.open = false"
          />
          <Button
            class="min-h-11 flex-1"
            variant="solid"
            label="Guardar meta"
            data-pronostico-meta-guardar
            @click="saveGoal"
          />
        </div>
      </template>
    </BottomSheet>

    <!-- One repeating expense: how much and which day, or it does not count. -->
    <BottomSheet
      v-model:open="cost.open"
      :title="cost.concepto"
      layer="pronostico-gasto"
    >
      <div class="space-y-4 pb-2" data-pronostico-gasto-sheet>
        <Field
          v-model="cost.monto"
          type="money"
          label="Monto al mes"
          :currency="data?.currency || undefined"
          data-pronostico-gasto-monto
        />
        <Field
          v-model="cost.dia"
          type="number"
          label="Día del mes"
          data-pronostico-gasto-dia
        />
      </div>
      <template #actions>
        <p
          v-if="cost.problem"
          role="alert"
          class="text-sm text-ink-red-7"
          data-pronostico-gasto-problema
        >
          {{ cost.problem }}
        </p>
        <div class="flex gap-2">
          <Button
            class="min-h-11 flex-1"
            label="Ya no cuenta"
            data-pronostico-gasto-quitar
            @click="saveCost('descartado')"
          />
          <Button
            class="min-h-11 flex-1"
            variant="solid"
            label="Guardar"
            data-pronostico-gasto-guardar
            @click="saveCost('confirmado')"
          />
        </div>
      </template>
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  ChipGroup,
  ExpandTransition,
  Field,
  Segmented,
  Switch,
} from '@/components/ui'
import { errorText, money } from '@/components/bancos/bancos'
import { parseAmount } from '@/components/dinero/colchon'
import { booksSaidNo } from '@/components/dinero/porExplicar'
import {
  DIAS,
  barras,
  conMeta,
  diaCorto,
  diaTexto,
  fuenteMonto,
  gastoEnFuentes,
  gastoTexto,
  ordenGastos,
  paginaDe,
  pisoTexto,
  pronosticoApi,
  ritmoPct,
} from '@/components/dinero/pronostico'
import { useTapWrites } from '@/composables/useTapWrites'

// Answers close together share the forecast's read after them.
const SETTLE_MS = 400

const route = useRoute()
// The last read: what does not depend on the horizon, and each horizon it holds (`cortes`).
const page = ref(null)
// The horizon on screen: a tap flips it from what the page holds.
const shown = ref(null)
const loading = ref(false)
const error = ref('')
const abierta = ref('')
const gastoProblem = ref('')
const prefs = reactive({
  open: false,
  avisar: true,
  cuidar_colchon: true,
  minimo: '',
  fuentes: [],
  problem: '',
})
const goal = reactive({ open: false, monto: '', problem: '' })
const cost = reactive({
  open: false,
  cuenta: '',
  concepto: '',
  monto: '',
  dia: '',
  problem: '',
})
// Every answer of the page shows at the tap; the server gets them one by one,
// each without the forecast, and one read of it follows a run of them.
const writes = useTapWrites({
  settle: () => load({ quiet: true }),
  settleMs: SETTLE_MS,
})
// The horizon the next visit opens on, per company: the server's (`kept`), the
// owner's last tap (`wanted`); one write at a time, the last tap wins. `writes`
// counts them and `inflight` marks one on its way, so a read that began before
// or during one does not say what is kept.
const newHorizon = () => ({
  kept: null,
  wanted: null,
  queued: false,
  inflight: false,
  writes: 0,
})
let horizon = newHorizon()
// Writes whose answer never came: the read after the run says whether the server kept each.
const unanswered = []

const data = computed(() => {
  const p = page.value
  if (!p) return null
  return { ...p, ...(p.cortes[shown.value] || p.cortes[p.dias]) }
})
const companyQuery = computed(() =>
  route.query.empresa ? { empresa: route.query.empresa } : {},
)
const fmt = (amount) => money(amount, data.value?.currency)
const last = computed(() => {
  const rows = data.value?.filas || []
  return rows.length ? rows[rows.length - 1] : null
})
const chart = computed(() =>
  barras(data.value?.filas, data.value?.piso?.monto || 0),
)
const pace = computed(() => ritmoPct(data.value?.ventas))
const fuenteOpciones = computed(() =>
  (data.value?.todas_las_fuentes || []).map((f) => ({
    value: f.fuente,
    label: f.nombre,
  })),
)
const prefsDirty = computed(() => {
  const a = data.value?.ajustes
  if (!a) return false
  const on = (data.value.todas_las_fuentes || [])
    .filter((f) => f.cuenta)
    .map((f) => f.fuente)
  return (
    prefs.avisar !== a.avisar ||
    prefs.cuidar_colchon !== a.cuidar_colchon ||
    (parseAmount(prefs.minimo) || 0) !== (a.minimo || 0) ||
    [...prefs.fuentes].sort().join() !== [...on].sort().join()
  )
})

function shellPath(to) {
  return String(to || '').replace(/^\/crm/, '') || '/'
}

// `horizonWrites`: the horizon writes when the read began, null when one was on
// its way or waiting then (the read cannot say what the server kept).
function paint(answer, horizonWrites) {
  // another company opens on its own horizon; until then the old one stays selected
  if (answer.company !== page.value?.company) shown.value = null
  page.value = paginaDe(answer)
  shown.value ??= page.value.dias
  if (horizonWrites === horizon.writes && !horizon.queued)
    horizon.kept = page.value.ajustes?.horizonte ?? null
  for (const w of unanswered.splice(0)) if (!w.kept(page.value)) w.say()
}

// A read the worker waits for (`waits`: a company's first, a horizon the page
// lacks) shows the bar's loader; the first also a problem, and asks for the
// company's own horizon (`first`). The read after a run of answers is silent,
// and paints only when no write started or ended since it began: that write's
// own run reads again.
let reads = 0
let waited = 0
async function load({ quiet = false, waits = !quiet, first = false } = {}) {
  const mine = ++reads
  const seen = waits ? ++waited : 0
  const from = writes.readFrom()
  const horizonWrites =
    horizon.inflight || horizon.queued ? null : horizon.writes
  if (seen) loading.value = true
  if (!quiet) error.value = ''
  try {
    const answer = await pronosticoApi('estado', {
      company: route.query.empresa || undefined,
      dias: (!first && shown.value) || undefined,
    })
    if (mine !== reads || (quiet && !writes.isFresh(from))) return
    paint(answer, horizonWrites)
  } catch (e) {
    if (!quiet && mine === reads) error.value = errorText(e)
  } finally {
    if (seen && seen === waited) loading.value = false
  }
}

// The other horizon is on screen at the tap; the choice is remembered for the
// next visit by a write that answers without the forecast.
function pickDias(value) {
  shown.value = value
  const p = page.value
  if (!p.cortes[value]) load({ quiet: true, waits: true }) // a server that answers one horizon
  if (!p.can_edit) return
  const h = horizon
  h.wanted = value
  if (h.queued) return
  h.queued = true
  writes.enqueue(async () => {
    h.queued = false
    const want = h.wanted
    if (want === h.kept) return
    h.writes++
    h.inflight = true
    try {
      await pronosticoApi('guardar', {
        company: p.company,
        cambios: { horizonte: want },
        pagina: 0,
      })
      h.kept = want
    } catch (e) {
      if (booksSaidNo(e))
        toast.error(`No se guardó «${want} días». ${errorText(e)}`)
    } finally {
      h.inflight = false
    }
  })
}

// One write of the page's queue, for the company it was tapped on: a refusal
// puts back what the tap showed (`undo`) and says why (`say`); a lost answer
// waits for the read after the run, which says whether the server kept it.
function write(p, task, { undo, say, kept, settleMs = SETTLE_MS }) {
  return writes.run(
    async () => {
      try {
        await task()
      } catch (e) {
        const text = errorText(e)
        const here = page.value?.company === p.company
        if (!booksSaidNo(e)) {
          if (here) unanswered.push({ kept, say: () => say(text) })
          return
        }
        if (here) {
          if (page.value === p) undo()
          say(text)
        } else toast.error(text)
      }
    },
    { settleMs },
  )
}

function openSettings() {
  const a = data.value.ajustes
  Object.assign(prefs, {
    open: true,
    avisar: a.avisar,
    cuidar_colchon: a.cuidar_colchon,
    minimo: a.minimo ? String(a.minimo) : '',
    fuentes: (data.value.todas_las_fuentes || [])
      .filter((f) => f.cuenta)
      .map((f) => f.fuente),
    problem: '',
  })
}

// The sheet closes at the tap with the settings in place and the sources left
// out gone from «De dónde sale»; the numbers come with the read after it.
function saveSettings() {
  const minimo = prefs.minimo === '' ? 0 : parseAmount(prefs.minimo)
  if (minimo === null || minimo < 0) {
    prefs.problem = 'Escribe el monto en números, por ejemplo 20000.'
    return
  }
  if (!prefsDirty.value) {
    prefs.open = false
    return
  }
  const p = page.value
  const on = Object.fromEntries(
    (p.todas_las_fuentes || []).map((f) => [
      f.fuente,
      prefs.fuentes.includes(f.fuente),
    ]),
  )
  const cambios = {
    avisar: prefs.avisar,
    cuidar_colchon: prefs.cuidar_colchon,
    minimo,
    fuentes: on,
  }
  const before = { ajustes: p.ajustes, todas: p.todas_las_fuentes }
  const removed = {}
  p.ajustes = {
    ...p.ajustes,
    avisar: cambios.avisar,
    cuidar_colchon: cambios.cuidar_colchon,
    minimo,
  }
  p.todas_las_fuentes = before.todas.map((f) => ({
    ...f,
    cuenta: on[f.fuente],
  }))
  for (const [dias, cut] of Object.entries(p.cortes)) {
    removed[dias] = cut.fuentes.filter((s) => on[s.fuente] === false)
    cut.fuentes = cut.fuentes.filter((s) => on[s.fuente] !== false)
  }
  prefs.problem = ''
  prefs.open = false
  const order = before.todas.map((f) => f.fuente)
  write(
    p,
    () => pronosticoApi('guardar', { company: p.company, cambios, pagina: 0 }),
    {
      settleMs: 0,
      undo: () => {
        Object.assign(p, {
          ajustes: before.ajustes,
          todas_las_fuentes: before.todas,
        })
        for (const [dias, cut] of Object.entries(p.cortes))
          cut.fuentes = [...cut.fuentes, ...(removed[dias] || [])].sort(
            (a, b) => order.indexOf(a.fuente) - order.indexOf(b.fuente),
          )
      },
      say: (text) => Object.assign(prefs, { open: true, problem: text }),
      kept: (now) =>
        ['avisar', 'cuidar_colchon', 'minimo'].every(
          (k) => now.ajustes?.[k] === cambios[k],
        ) &&
        (now.todas_las_fuentes || []).every((f) => f.cuenta === on[f.fuente]),
    },
  )
}

function openMeta() {
  Object.assign(goal, {
    open: true,
    monto: data.value.ventas?.meta ? String(data.value.ventas.meta) : '',
    problem: '',
  })
}

// The new goal shows at the tap; the same goal closes the sheet with no write.
function saveGoal() {
  const monto = parseAmount(goal.monto)
  if (monto === null || monto < 0) {
    goal.problem = 'Escribe la meta en números, por ejemplo 150000.'
    return
  }
  const p = page.value
  const before = p.ventas
  goal.problem = ''
  goal.open = false
  if ((before?.meta || 0) === monto) return
  const typed = goal.monto
  p.ventas = conMeta(before, monto)
  write(
    p,
    () => pronosticoApi('meta', { company: p.company, monto, pagina: 0 }),
    {
      settleMs: 0,
      undo: () => (p.ventas = before),
      say: (text) =>
        Object.assign(goal, { open: true, monto: typed, problem: text }),
      kept: (now) => (now.ventas?.meta || 0) === monto,
    },
  )
}

// An expense moves at the tap: its row, its place among the others and its
// lines in «Gastos que se repiten», in every horizon the page holds.
function moveGasto(p, cuenta, antes, despues) {
  const g = p.recurrentes.find((r) => r.cuenta === cuenta)
  if (!g) return
  Object.assign(g, {
    estado: despues.estado,
    monto: despues.monto,
    dia: despues.dia,
  })
  p.recurrentes = ordenGastos(p.recurrentes)
  const counts = (p.todas_las_fuentes || []).find(
    (f) => f.fuente === 'recurrentes',
  )
  if (counts && !counts.cuenta) return
  for (const [dias, cut] of Object.entries(p.cortes))
    cut.fuentes = gastoEnFuentes(cut.fuentes, antes, despues, {
      hoy: p.hoy,
      dias: Number(dias),
      todas: p.todas_las_fuentes,
    })
}

function changeGasto(cuenta, cambio, say, settleMs = SETTLE_MS) {
  const p = page.value
  const g = p.recurrentes.find((r) => r.cuenta === cuenta)
  if (!g) return
  const antes = {
    concepto: g.concepto,
    estado: g.estado,
    monto: g.monto,
    dia: g.dia,
  }
  const despues = { ...antes, ...cambio }
  moveGasto(p, cuenta, antes, despues)
  const row = { cuenta, ...cambio }
  write(
    p,
    () =>
      pronosticoApi('guardar', {
        company: p.company,
        cambios: { gastos: [row] },
        pagina: 0,
      }),
    {
      settleMs,
      undo: () => moveGasto(p, cuenta, despues, antes),
      say,
      kept: (now) => {
        const it = now.recurrentes?.find((r) => r.cuenta === cuenta)
        return (
          it?.estado === despues.estado &&
          (despues.estado !== 'confirmado' ||
            (Number(it.monto) === Number(despues.monto) &&
              Number(it.dia) === Number(despues.dia)))
        )
      },
    },
  )
}

// «Sí cuenta» turns the row into a counted expense, «No» into one that does not.
function answer(g, estado) {
  gastoProblem.value = ''
  const cambio =
    estado === 'confirmado'
      ? { estado, monto: g.monto, dia: g.dia }
      : { estado }
  changeGasto(g.cuenta, cambio, (text) => (gastoProblem.value = text))
}

function openGasto(g) {
  Object.assign(cost, {
    open: true,
    cuenta: g.cuenta,
    concepto: g.concepto,
    monto: g.monto ? String(g.monto) : '',
    dia: g.dia ? String(g.dia) : '',
    problem: '',
  })
}

// The sheet closes at the tap; what it left unchanged writes nothing.
function saveCost(estado) {
  const cambio = { estado }
  if (estado === 'confirmado') {
    const monto = parseAmount(cost.monto)
    const dia = Number(cost.dia)
    if (!monto || monto <= 0 || !(dia >= 1 && dia <= 31)) {
      cost.problem = 'Escribe cuánto es al mes y qué día (1 a 31).'
      return
    }
    Object.assign(cambio, { monto, dia })
  }
  const g = page.value.recurrentes.find((r) => r.cuenta === cost.cuenta)
  const typed = { ...cost, problem: '' }
  cost.problem = ''
  cost.open = false
  const same =
    g?.estado === estado &&
    (estado !== 'confirmado' ||
      (Number(g.monto) === cambio.monto && Number(g.dia) === cambio.dia))
  if (!g || same) return
  changeGasto(
    cost.cuenta,
    cambio,
    (text) => Object.assign(cost, typed, { open: true, problem: text }),
    0,
  )
}

// Leaving: the writes still go, nothing is read after them.
onBeforeUnmount(() => writes.reset())

watch(
  () => route.query.empresa,
  () => {
    writes.reset()
    unanswered.length = 0
    horizon = newHorizon()
    load({ first: true })
  },
  { immediate: true },
)
</script>
