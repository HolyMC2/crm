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
      <!-- A decision answers at the tap: its receipt takes the row's place
           while the books save it, and the page reads once after a run. -->
      <ListGroup
        v-if="revisarItems.length"
        tag="ul"
        class="mx-4 mt-2 flex-none"
        aria-label="Por revisar"
        data-avisos-revisar
      >
        <template v-for="item in revisarItems" :key="item.key">
          <AvisoRecibo v-if="item.receipt" :receipt="item.receipt" />
          <AvisoRevisar
            v-else
            :aviso="item.row"
            :cuentas="cuentasConAvisos"
            :problem="problems[item.key]"
            :draft="drafts[item.key]"
            @decide="
              (accion, values, typed) => decide(item.row, accion, values, typed)
            "
            @retry="problems[item.key]?.retry?.()"
          />
        </template>
      </ListGroup>

      <!-- A notice the statement nearly matches (a tip, a conversion, a
           pre-authorization): one tap keeps the statement's row as the
           movement and takes the notice's own away. -->
      <ListGroup
        v-if="paresItems.length"
        tag="ul"
        class="mx-4 mt-4 flex-none"
        aria-label="Avisos que son una fila del estado"
        data-avisos-pares
      >
        <template v-for="item in paresItems" :key="item.key">
          <AvisoRecibo v-if="item.receipt" :receipt="item.receipt" />
          <li
            v-else
            class="space-y-2 px-4 py-3"
            :data-avisos-par="item.row.name"
          >
            <p class="text-base text-ink-gray-9">
              {{ parLine(item.row).title }}
            </p>
            <p class="line-clamp-2 text-sm text-ink-gray-6">
              {{ parLine(item.row).subtitle }}
            </p>
            <div
              v-if="problems[item.key]"
              role="alert"
              class="flex flex-wrap items-center gap-x-2 text-sm text-ink-red-7"
              data-aviso-problema
            >
              <p>{{ problems[item.key].text }}</p>
              <Button
                v-if="problems[item.key].retry"
                class="min-h-11"
                variant="subtle"
                label="Reintentar"
                data-aviso-reintentar
                @click="problems[item.key].retry()"
              />
            </div>
            <div class="flex flex-wrap gap-2">
              <Button
                class="min-h-11"
                label="Sí, es esa"
                data-avisos-par-si
                @click="responderPar(item.row, 'aceptar_par')"
              />
              <Button
                class="min-h-11"
                variant="ghost"
                label="No es esa"
                data-avisos-par-no
                @click="responderPar(item.row, 'rechazar_par')"
              />
            </div>
          </li>
        </template>
      </ListGroup>

      <ListGroup
        v-if="noAparecenItems.length"
        tag="ul"
        class="mx-4 mt-4 flex-none"
        aria-label="No están en tu estado de cuenta"
        data-avisos-no-aparecen
      >
        <template v-for="item in noAparecenItems" :key="item.key">
          <AvisoRecibo v-if="item.receipt" :receipt="item.receipt" />
          <li v-else class="space-y-2 px-4 py-3">
            <div class="flex items-center gap-3">
              <div class="min-w-0 flex-1">
                <p class="text-base text-ink-gray-9">
                  {{ Number(item.row.withdrawal) ? 'Salió' : 'Entró' }}
                  {{
                    money(
                      Number(item.row.withdrawal) || Number(item.row.deposit),
                    )
                  }}
                  · {{ dayText(item.row.date) }}
                </p>
                <p class="line-clamp-2 text-sm text-ink-gray-6">
                  No está en tu estado de cuenta · {{ item.row.description }}
                </p>
              </div>
              <!-- It cancels a movement the SPA cannot bring back: the
                   first tap asks, the second (within a few seconds) quits. -->
              <Button
                class="min-h-11 flex-none"
                :theme="armed === item.row.name ? 'red' : 'gray'"
                :label="armed === item.row.name ? '¿Quitar?' : 'Quitar'"
                :data-avisos-quitar="item.row.name"
                :data-avisos-quitar-armado="
                  armed === item.row.name ? '' : undefined
                "
                @click="quitar(item.row)"
              />
            </div>
            <div
              v-if="problems[item.key]"
              role="alert"
              class="flex flex-wrap items-center gap-x-2 text-sm text-ink-red-7"
              data-aviso-problema
            >
              <p>{{ problems[item.key].text }}</p>
              <Button
                v-if="problems[item.key].retry"
                class="min-h-11"
                variant="subtle"
                label="Reintentar"
                data-aviso-reintentar
                @click="problems[item.key].retry()"
              />
            </div>
          </li>
        </template>
      </ListGroup>

      <ListGroup
        tag="ul"
        class="mx-4 mt-4 flex-none"
        aria-label="Cuentas"
        data-avisos-cuentas
      >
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
      </ListGroup>

      <ListGroup
        tag="ul"
        class="mx-4 mt-4 flex-none"
        aria-label="Teléfonos"
        data-avisos-telefonos
      >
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
      </ListGroup>

      <ListGroup
        v-if="recientes.length"
        tag="ul"
        class="mx-4 mt-4 mb-8 flex-none"
        aria-label="Últimos avisos"
        data-avisos-recientes
      >
        <li v-for="a in recientes" :key="a.name">
          <ListRow
            :title="avisoLine(a)"
            :subtitle="avisoOrigen(a)"
            icon="lucide-bell"
            v-on="movible(a) ? { click: () => openMover(a) } : {}"
          >
            <template #trailing>
              <StatusChip
                :label="estadoWord(a.estado).label"
                :tone="estadoWord(a.estado).tone"
              />
            </template>
          </ListRow>
        </li>
      </ListGroup>
    </template>

    <TelefonoSheet
      v-if="qrMounted"
      v-model:open="qrOpen"
      :company="company"
      @paired="load({ quiet: true })"
    />
    <AvisoMoverSheet
      v-if="moverMounted"
      v-model:open="moverOpen"
      :company="company"
      :aviso="avisoMover"
      :cuentas="cuentasConAvisos"
      @moved="load({ quiet: true })"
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
import {
  computed,
  defineAsyncComponent,
  defineComponent,
  h,
  onBeforeUnmount,
  reactive,
  ref,
  watch,
} from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { Button } from 'frappe-ui'
import { AppBar, ListGroup, ListRow, StatusChip } from '@/components/ui'
import { useLiveList } from '@/composables/liveList'
import { useTapWrites } from '@/composables/useTapWrites'
import { formatDate } from '@/utils/display'
import { bancosApi, dayLabel, errorText, money } from './bancos'
import AvisoRevisar from './AvisoRevisar.vue'
import { parApi, parLine } from './estados'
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
const AvisoMoverSheet = defineAsyncComponent(
  () => import('./AvisoMoverSheet.vue'),
)

// What a decision did, in the place of its row: what it asks while the books
// save it («Registrando…»), what it did once they answer («Registrado…»).
const AvisoRecibo = defineComponent({
  props: { receipt: { type: Object, required: true } },
  setup(p) {
    return () =>
      h(
        'li',
        {
          'data-avisos-recibo': p.receipt.name,
          'data-avisos-guardando': p.receipt.pending ? '' : undefined,
        },
        h(
          'div',
          { role: 'status', class: 'flex items-start gap-3 px-4 py-3' },
          [
            h('span', {
              class: p.receipt.pending
                ? 'lucide-loader-circle mt-0.5 size-5 flex-none animate-spin text-ink-gray-6 motion-reduce:animate-none'
                : 'lucide-check-circle-2 mt-0.5 size-5 flex-none text-ink-green-7',
              'aria-hidden': 'true',
            }),
            h(
              'p',
              { class: 'min-w-0 flex-1 break-words text-base text-ink-gray-8' },
              p.receipt.pending ? p.receipt.doing : p.receipt.done,
            ),
          ],
        ),
      )
  },
})

defineProps({ pane: { type: Boolean, default: false } })
// Taps close together share the one read after them.
const SETTLE_MS = 800
// The first «Quitar» asks; the second has this long to say yes, and a click
// sooner than SURE_MS after the first (a double click) is not a yes.
const ARMED_MS = 3000
const SURE_MS = 350
const LOST = 'No se pudo guardar.'
const route = useRoute()
const data = ref(null)
const loadError = ref('')
const company = ref(String(route.query.empresa || ''))
const quitandoTelefono = ref('')
const qrOpen = ref(false)
const qrMounted = ref(false)
watch(qrOpen, (open) => open && (qrMounted.value = true))
const cuentaOpen = ref(false)
const cuentaMounted = ref(false)
watch(cuentaOpen, (open) => open && (cuentaMounted.value = true))
const cuentaElegida = ref(null)
const moverOpen = ref(false)
const moverMounted = ref(false)
watch(moverOpen, (open) => open && (moverMounted.value = true))
const avisoMover = ref(null)
// Every decision of the page: it answers on screen at the tap, the books get
// them one by one, and one resumen read follows a run of taps.
const writes = useTapWrites({ settle: settleRead, settleMs: SETTLE_MS })
// the write generation the page on screen was read at
const painted = ref(0)
// bumps on a company change: an answer for the company before paints nothing
let epoch = 0
let unmounted = false
// what each decision did, kept where its row was: { key, name, group, at, doing, done, pending }
const receipts = reactive([])
// a row's refused or lost decision ({ text, retry, lost, done }) and the values it was sent with
const problems = reactive({})
const drafts = reactive({})
const armed = ref('')
let armedAt = 0
let disarmTimer = null
let receiptSeq = 0

const backTo = computed(() => ({
  name: 'Bancos',
  query: route.query.empresa ? { empresa: route.query.empresa } : {},
}))
const porRevisar = computed(() => data.value?.por_revisar || [])
const noAparecen = computed(() => data.value?.no_aparecen || [])
const pares = computed(() => data.value?.pares || [])
const cuentas = computed(() => data.value?.cuentas || [])
const telefonos = computed(() => data.value?.telefonos || [])
const recientes = computed(() => data.value?.recientes || [])
const labels = computed(() => appLabels(telefonos.value))
const cuentasConAvisos = computed(() =>
  cuentas.value
    .filter((c) => c.avisos && c.conexion?.enabled)
    .map((c) => ({ value: c.bank_account, label: c.nombre })),
)

// The rows a decision waits on, by group; a row's key is its group and name.
const GROUPS = {
  revisar: (r) => r?.por_revisar || [],
  pares: (r) => r?.pares || [],
  mov: (r) => r?.no_aparecen || [],
}
const keyOf = (group, name) => `${group}:${name}`
const waiting = (r, group, name) =>
  GROUPS[group](r).some((row) => row.name === name)

// A group as shown: rows a decision took off are gone, its receipt sits where the row was.
function withReceipts(group, rows) {
  const list = rows
    .map((row) => ({ key: keyOf(group, row.name), row }))
    .filter((item) => !writes.isHidden(item.key, painted.value))
  const own = receipts
    .filter((r) => r.group === group)
    .sort((a, b) => a.at - b.at)
  for (const receipt of own)
    list.splice(Math.min(receipt.at, list.length), 0, {
      key: receipt.key,
      receipt,
    })
  return list
}
const revisarItems = computed(() => withReceipts('revisar', porRevisar.value))
const paresItems = computed(() => withReceipts('pares', pares.value))
const noAparecenItems = computed(() => withReceipts('mov', noAparecen.value))
const itemsOf = {
  revisar: revisarItems,
  pares: paresItems,
  mov: noAparecenItems,
}

function dayText(day) {
  return dayLabel(day)
}

// A resumen read when `from` writes had ended: what a decision took off stays
// off until a read newer than its write, and a saved receipt whose row the
// books still list gives the row back.
function paint(result, from) {
  data.value = result
  painted.value = from
  writes.release(from)
  for (const receipt of [...receipts])
    if (
      !receipt.pending &&
      !writes.isHidden(keyOf(receipt.group, receipt.name), from) &&
      waiting(result, receipt.group, receipt.name)
    )
      dropReceipt(receipt)
  // a row the books no longer list takes its problem and typed values with it
  for (const held of [problems, drafts])
    for (const key of Object.keys(held)) {
      const cut = key.indexOf(':')
      if (!waiting(result, key.slice(0, cut), key.slice(cut + 1)))
        delete held[key]
    }
}

let sequence = 0
async function load({ quiet = false } = {}) {
  const mine = ++sequence
  const at = epoch
  const from = writes.readFrom()
  if (!quiet) loadError.value = ''
  try {
    if (!company.value) {
      const lista = await bancosApi('cuentas', {})
      company.value = lista.company || ''
    }
    const result = await avisosApi('resumen', { company: company.value })
    if (mine !== sequence || at !== epoch) return
    // a decision ended or started meanwhile: the read after its run paints
    if (quiet && !writes.isFresh(from)) return
    paint(result, from)
  } catch (error) {
    if (mine === sequence && !quiet) loadError.value = errorText(error)
  }
}
// After a run of decisions: one quiet read of the page.
function settleRead() {
  if (!unmounted && data.value) return load({ quiet: true })
}
watch(
  () => route.query.empresa,
  (empresa, before) => {
    if (empresa) company.value = String(empresa)
    if (before !== undefined && empresa !== before) leaveCompany()
    load()
  },
  { immediate: true },
)
useLiveList(LIVE_AVISOS, () => load({ quiet: true }), { minIntervalMs: 5000 })

// Another company or the page leaving: nothing it decided stays on screen; queued decisions still go.
function leaveCompany() {
  epoch++
  writes.reset()
  receipts.splice(0)
  for (const key of Object.keys(problems)) delete problems[key]
  for (const key of Object.keys(drafts)) delete drafts[key]
  disarm()
}
onBeforeUnmount(() => {
  unmounted = true
  leaveCompany()
})

function dropReceipt(receipt) {
  const index = receipts.indexOf(receipt)
  if (index >= 0) receipts.splice(index, 1)
}

// Only a lost answer can have been saved after all: no connection, or a
// server fault. A 4xx is the books' reasoned «no».
function answerLost(error) {
  const status = Number(error?.status || 0)
  return !(status >= 400 && status < 500)
}

// After a decision whose answer never came, or a retry the books refused: read
// the page. → the read, or null when it got no answer either.
async function reread(at) {
  const from = writes.readFrom()
  let result
  try {
    result = await avisosApi('resumen', { company: company.value })
  } catch {
    return null
  }
  if (at !== epoch) return null
  paint(result, from)
  return result
}

/**
 * One decision: its receipt takes the row's place now, its write queues behind
 * the others, and a refusal puts the row back as it was sent, with the reason.
 * The answer may reword the receipt (`d.saved(answer)`). `retry`: a decision
 * after one whose answer never came; the books refuse a second decision on the
 * same row, so a refusal then is read first, and when the books kept the
 * earlier one the receipt says what they hold (`d.kept(read)`).
 */
function send(d, retry = false) {
  const key = keyOf(d.group, d.name)
  if (writes.pending.has(key)) return
  writes.pending.add(key)
  delete problems[key]
  delete drafts[key]
  const index = itemsOf[d.group].value.findIndex((item) => item.key === key)
  receipts.push({
    key: `recibo-${++receiptSeq}`,
    name: d.name,
    group: d.group,
    at: Math.max(0, index),
    doing: d.doing || d.done,
    done: d.done,
    pending: true,
  })
  const receipt = receipts[receipts.length - 1]
  writes.hide(key)
  const sentFor = company.value
  const at = epoch
  return writes.run(async () => {
    try {
      const answer = await d.write(sentFor)
      if (at !== epoch) return
      receipt.done = d.saved?.(answer) || d.done
      receipt.pending = false
      writes.leaves(key)
    } catch (error) {
      if (at !== epoch) return
      const lost = answerLost(error)
      const read = lost || retry ? await reread(at) : null
      if (at !== epoch) return
      if (read && !waiting(read, d.group, d.name)) {
        // the books kept it: the receipt stays, in their words
        receipt.done = d.kept?.(read) || d.done
        receipt.pending = false
        writes.leaves(key)
        return
      }
      dropReceipt(receipt)
      writes.show(key)
      if (d.draft) drafts[key] = d.draft
      problems[key] = lost
        ? { text: LOST, lost: true, done: d.done, retry: () => send(d, true) }
        : { text: errorText(error) }
    } finally {
      writes.pending.delete(key)
    }
  })
}

// «salió $480.00» from what the worker typed or the notice read.
function moneyLine(tipo, importe) {
  const amount = Math.abs(Number(importe) || 0)
  if (!tipo || !amount) return ''
  return `${tipo === 'Abono' ? 'entró' : 'salió'} ${money(amount)}`
}
function accountName(bankAccount) {
  return (
    cuentasConAvisos.value.find((c) => c.value === bankAccount)?.label || ''
  )
}
// A notice the books already hold in an account: «Ya estaba en BBVA Débito: salió $480.00».
function heldWords(row) {
  const where = accountName(row.bank_account) || 'Bancos'
  return `Ya estaba en ${where}: ${moneyLine(row.tipo, row.importe) || avisoLine(row)}`
}
// The receipt while the books save it and once they answer: «Registrando en
// BBVA Débito: salió $480.00», then «Registrado en BBVA Débito: salió $480.00».
function receiptWords(aviso, accion, values) {
  const tipo = values.tipo || aviso.tipo
  const what =
    moneyLine(tipo, values.importe ?? aviso.importe) || avisoLine(aviso)
  const where = accountName(values.bank_account)
  const said = (doing, done, place = '') => ({
    what,
    doing: `${doing}${place}: ${what}`,
    done: `${done}${place}: ${what}`,
  })
  switch (accion) {
    case 'registrar':
      return said('Registrando', 'Registrado', where ? ` en ${where}` : '')
    case 'asignar':
      return said('Asignando', 'Asignado', where ? ` a ${where}` : '')
    case 'nuevo':
      return said('Registrando', 'Registrado', ' como nuevo')
    default:
      return aviso.estado === 'Posible duplicado'
        ? {
            what,
            doing: 'Descartando: ya está en Bancos',
            done: 'Descartado: ya está en Bancos',
          }
        : said('Descartando', 'Descartado')
  }
}
const cents = (amount) => Math.round(Math.abs(Number(amount) || 0) * 100)
// What a row's decision whose answer never came asked for: «Asignado a …», or ''.
function lostDone(key) {
  return problems[key]?.lost ? problems[key].done : ''
}
// The books hold the notice as this decision asked: same direction, amount and account.
function heldAsAsked(row, values) {
  return (
    (!values.tipo || values.tipo === row.tipo) &&
    (values.importe == null || cents(values.importe) === cents(row.importe)) &&
    (!values.bank_account || values.bank_account === row.bank_account)
  )
}

const AVISO_WRITES = {
  registrar: 'corregir_aviso',
  asignar: 'asignar_aviso',
  nuevo: 'registrar_aviso',
  descartar: 'descartar_aviso',
}
/** A notice of «Por revisar»: Registrar, Asignar, Es un movimiento nuevo or No es un movimiento. */
function decide(aviso, accion, values = {}, typed = null) {
  const method = AVISO_WRITES[accion]
  if (!method) return
  const { what, ...words } = receiptWords(aviso, accion, values)
  const before = lostDone(keyOf('revisar', aviso.name))
  send(
    {
      group: 'revisar',
      name: aviso.name,
      ...words,
      draft: typed,
      write: (forCompany) =>
        avisosApi(method, {
          company: forCompany,
          aviso: aviso.name,
          ...values,
        }),
      // the same movement came by the other channel
      saved: (answer) =>
        answer?.estado === 'Ya estaba' ? heldWords(answer) : '',
      // read after a lost answer: what the books hold may be another decision's
      kept: (read) => {
        const row = (read.recientes || []).find((r) => r.name === aviso.name)
        if (!row) {
          return before && before !== words.done && accion !== 'descartar'
            ? `Ya estaba decidido: ${what}`
            : ''
        }
        return row.estado === 'Ya estaba' ||
          accion === 'descartar' ||
          !heldAsAsked(row, values)
          ? heldWords(row)
          : ''
      },
    },
    !!before,
  )
}

function responderPar(par, method) {
  const amount = money(Math.abs(Number(par.importe) || 0))
  const done = `Aviso de ${amount}: ${method === 'aceptar_par' ? 'es la fila del estado' : 'no es esa fila'}`
  const before = lostDone(keyOf('pares', par.name))
  send(
    {
      group: 'pares',
      name: par.name,
      done,
      write: (forCompany) => parApi(method, forCompany, par.name),
      // the other answer after a lost one: the books may hold either
      kept: () =>
        before && before !== done
          ? `Aviso de ${amount}: ya estaba decidido`
          : '',
    },
    !!before,
  )
}

// «Quitar» cancels a movement the SPA cannot bring back: the first tap asks
// («¿Quitar?»), the second within a few seconds quits, any other tap forgets it.
function quitar(m) {
  if (armed.value !== m.name) {
    arm(m.name)
    return
  }
  if (Date.now() - armedAt < SURE_MS) return
  disarm()
  // the day the row showed tells apart two movements of the same amount
  const movement = `${Number(m.withdrawal) ? 'salió' : 'entró'} ${money(Number(m.withdrawal) || Number(m.deposit))}, ${formatDate(m.date, { weekday: true })}`
  send(
    {
      group: 'mov',
      name: m.name,
      doing: `Quitando: ${movement}`,
      done: `Quitado: ${movement}`,
      write: (forCompany) =>
        avisosApi('quitar_movimiento', {
          company: forCompany,
          bank_transaction: m.name,
        }),
    },
    !!problems[keyOf('mov', m.name)]?.lost,
  )
}
function arm(name) {
  disarm()
  armed.value = name
  armedAt = Date.now()
  disarmTimer = setTimeout(disarm, ARMED_MS)
  document.addEventListener('pointerdown', otherTap, true)
}
function disarm() {
  armed.value = ''
  clearTimeout(disarmTimer)
  disarmTimer = null
  document.removeEventListener('pointerdown', otherTap, true)
}
function otherTap(event) {
  if (!event.target?.closest?.('[data-avisos-quitar-armado]')) disarm()
}

/** A notice in Bancos can move while another account also receives notices. */
function movible(a) {
  return (
    a.estado === 'Registrado' &&
    cuentasConAvisos.value.some((c) => c.value !== a.bank_account)
  )
}
function openMover(a) {
  avisoMover.value = a
  moverOpen.value = true
}
function openCuenta(c) {
  cuentaElegida.value = c
  cuentaOpen.value = true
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
