<template>
  <!-- Efectivo (Shell-S14): the cash of the store's safes and who holds it.
       What waits on this worker first, then the safes with their balance,
       the bags by state, traslados, arqueos and change requests. Every step
       is POS Awesome's custody command; this page only reads and asks. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-efectivo
  >
    <AppBar
      title="Efectivo"
      context="Dinero"
      :count="waitingTotal || undefined"
      :scopes="safeScopes"
      :scope="scope"
      scope-title="Caja fuerte"
      searchable
      :search="search"
      :search-open="searchOpen"
      search-label="Buscar sello, persona o importe"
      :selectable="selectable"
      select-label="Seleccionar bolsas"
      :selecting="selecting"
      :selected-count="selected.size"
      @update:scope="pickScope"
      @update:search="(v) => (search = v)"
      @update:search-open="(v) => (searchOpen = v)"
      @start-select="selecting = true"
      @select-all="selectShown"
      @clear-selection="clearSelection"
    >
      <!-- A desk creates from the header; the phone docks it in the bar. -->
      <template v-if="isWide && sealable.length" #actions>
        <Button
          variant="solid"
          size="lg"
          class="mr-2"
          icon-left="lucide-package-plus"
          label="Sellar bolsa"
          data-efectivo-sellar
          @click="startSeal"
        />
      </template>
    </AppBar>

    <div class="mx-auto w-full max-w-3xl flex-1 lg:max-w-6xl">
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
        aria-label="Cargando efectivo…"
        class="space-y-3 px-4 py-4"
      >
        <div class="h-28 animate-pulse rounded-7 bg-surface-gray-2" />
        <div
          v-for="n in 4"
          :key="n"
          class="h-16 animate-pulse rounded-7 bg-surface-gray-2"
        />
      </div>
      <template v-else>
        <!-- A reload that failed keeps the screen and says so. -->
        <div
          v-if="reloadError"
          role="alert"
          class="mx-4 mt-2 flex items-center gap-3 rounded-6 bg-surface-red-1 py-2 pl-4 pr-2 text-sm text-ink-red-7"
          data-efectivo-reload-error
        >
          <p class="min-w-0 flex-1">{{ reloadError }}</p>
          <Button label="Reintentar" @click="load()" />
        </div>
        <EmptyState
          v-if="!safes.length && !stores.length"
          class="py-10"
          state="empty"
          title="Sin cajas fuertes a tu cargo"
          message="Cuando el encargado te dé acceso a la caja fuerte de tu tienda, aquí ves sus bolsas y lo que te toca."
        />
        <EmptyState
          v-else-if="searching && !shownWaiting.length && !foundBags.length"
          class="py-10"
          state="empty"
          :title="`Ninguna bolsa con «${search.trim()}»`"
          data-efectivo-sin-resultado
        />

        <!-- The page's views instead of a heading per block: everything, or
             one kind of work. A search shows only what it found. -->
        <FilterChips
          v-if="!searching && views.length > 2"
          v-model="view"
          :chips="views"
          label="Ver"
          class="pt-1"
          data-efectivo-vistas
        />

        <!-- Phone: one column in the order below (order-N). Desk: the cash and
             the safes on the left, the work (Te toca, bags, traslados) on the right.
             A search hides the left track, so what it found is one centred list. -->
        <div
          class="flex flex-col"
          :class="
            searching
              ? 'mx-auto w-full max-w-3xl'
              : 'lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-x-6'
          "
          data-efectivo-pistas
        >
          <div class="contents lg:block">
            <!-- Hero: the cash this worker answers for and where it sits. -->
            <div v-if="cash && !searching" class="order-1">
              <CashMap :map="cash" @pick="pickPart" />
              <div
                v-if="actionsInCard"
                class="mx-4 mt-2 flex flex-wrap gap-2"
                data-efectivo-acciones
              >
                <Button
                  v-for="a in safeActions(visibleSafes[0])"
                  :key="a.key"
                  size="lg"
                  :icon-left="a.icon"
                  :label="a.label"
                  :data-efectivo-action="a.key"
                  @click="a.run()"
                />
              </div>
            </div>
            <p
              v-else-if="safes.length && !searching"
              class="order-1 mx-4 mt-2 rounded-8 bg-surface-gray-1 p-4 text-sm text-ink-gray-7"
            >
              Los saldos de la caja fuerte los ve quien la cuida. Aquí ves tus
              bolsas y quién las tiene.
            </p>

            <!-- The safes: several are plain rows, a tap scopes the page to one
                 (its cash card then carries its actions); a single safe with no
                 card keeps its actions under its row. -->
            <section
              v-if="!searching && see('cajas') && safesShown"
              class="order-3 mt-4"
              aria-label="Cajas fuertes"
            >
              <ListGroup tag="ul" class="mx-4">
                <template v-if="visibleSafes.length > 1">
                  <li
                    v-for="safe in visibleSafes"
                    :key="safe.safe"
                    :data-safe="safe.safe"
                  >
                    <ListRow
                      :title="safe.title"
                      :subtitle="safeLine(safe)"
                      icon="lucide-vault"
                      @click="pickScope(safe.safe)"
                    >
                      <template v-if="known(safe.balance)" #trailing>
                        <span
                          class="num text-base font-semibold text-ink-gray-9"
                          >{{ money(safe.balance, safe.currency) }}</span
                        >
                      </template>
                    </ListRow>
                  </li>
                </template>
                <li v-else class="pb-3" :data-safe="visibleSafes[0].safe">
                  <ListRow
                    :title="visibleSafes[0].title"
                    :subtitle="safeLine(visibleSafes[0])"
                    icon="lucide-vault"
                  >
                    <template v-if="known(visibleSafes[0].balance)" #trailing>
                      <span
                        class="num text-base font-semibold text-ink-gray-9"
                        >{{
                          money(
                            visibleSafes[0].balance,
                            visibleSafes[0].currency,
                          )
                        }}</span
                      >
                    </template>
                  </ListRow>
                  <div class="flex flex-wrap gap-2 px-4" data-efectivo-acciones>
                    <Button
                      v-for="a in safeActions(visibleSafes[0])"
                      :key="a.key"
                      size="lg"
                      :icon-left="a.icon"
                      :label="a.label"
                      :data-efectivo-action="a.key"
                      @click="a.run()"
                    />
                  </div>
                </li>
              </ListGroup>
            </section>

            <!-- Cajas: each store's registers, managed on their own page. -->
            <section
              v-if="!searching && stores.length && see('cajas')"
              class="order-4 mt-4"
              aria-label="Cajas"
              data-efectivo-cajas
            >
              <ListGroup tag="ul" class="mx-4">
                <li v-for="store in stores" :key="store.name">
                  <ListRow
                    :title="store.store_name"
                    :subtitle="storeLine(store)"
                    :subtitle-tone="store.attention ? 'danger' : ''"
                    icon="lucide-store"
                    :to="{
                      name: 'EfectivoCajas',
                      query: { tienda: store.name },
                    }"
                  >
                    <template #trailing>
                      <span
                        class="num text-base font-semibold text-ink-gray-9"
                        >{{ store.registers }}</span
                      >
                    </template>
                  </ListRow>
                </li>
              </ListGroup>
            </section>

            <!-- Arqueos: recent safe counts and every count still waiting for review. -->
            <section
              v-if="!searching && arqueos.length && see('arqueos')"
              class="order-7 mt-4"
              aria-label="Arqueos"
            >
              <ListGroup tag="ul" class="mx-4">
                <li v-for="c in arqueos" :key="c.name">
                  <ListRow
                    :title="countTitle(c)"
                    :subtitle="
                      c.pending ||
                      countLine(c, c._safe, people, { difference: false })
                    "
                    :subtitle-lines="2"
                    :subtitle-tone="c.state === 'Exception' ? 'danger' : ''"
                    icon="lucide-calculator"
                    :to="
                      c.bag
                        ? { name: 'EfectivoBolsa', params: { name: c.bag } }
                        : null
                    "
                    @click="
                      !c.bag &&
                        !c.pending &&
                        c.state === 'Exception' &&
                        c._safe.can.review &&
                        open(
                          reviewCount(c, c._safe, people, sourceOf(c, c._safe)),
                        )
                    "
                  >
                    <template #trailing>
                      <span
                        class="num text-base font-semibold text-ink-gray-9"
                        >{{ money(c.amount, c._safe.currency) }}</span
                      >
                      <span
                        v-if="c.state === 'Exception' && c.difference"
                        class="num text-sm text-ink-red-7"
                        >{{ signed(c.difference, c._safe.currency) }}</span
                      >
                    </template>
                  </ListRow>
                </li>
              </ListGroup>
            </section>
          </div>

          <div class="contents lg:block">
            <!-- The bank trip and its slips: before the cash on a phone, first
                 in the work column on a desk. -->
            <div
              v-if="!searching && tripCards.length && see('te-toca')"
              class="order-0 mx-4 mt-2 space-y-3"
              data-efectivo-viajes
            >
              <ViajeCard
                v-for="card in tripCards"
                :key="card.key"
                v-bind="card.props"
                :kept="tripsKept[card.key] || null"
                @confirm="(v) => takeTrip(card, v)"
              />
            </div>
            <!-- Te toca: this worker's next steps, oldest first; a step that
                 covers several bags is one row that opens them. -->
            <section
              v-if="shownWaiting.length && see('te-toca')"
              class="order-2 mt-4 lg:mt-2"
              aria-label="Te toca"
              data-efectivo-waiting
            >
              <ListGroup tag="ul" class="mx-4">
                <li
                  v-for="row in shownWaiting"
                  :key="row.key"
                  class="flex items-center"
                  :data-waiting="row.action"
                  :data-waiting-kind="row.kind"
                >
                  <ListRow
                    class="min-w-0 flex-1"
                    :title="row.title"
                    :subtitle="row.subtitle"
                    :subtitle-lines="2"
                    :subtitle-tone="row.urgent ? 'danger' : ''"
                    :to="row.to"
                    @click="tapWaiting(row)"
                  >
                    <template #leading>
                      <span
                        class="grid size-10 flex-none place-items-center rounded-full bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]"
                        aria-hidden="true"
                      >
                        <span :class="[row.icon, 'size-5']" />
                      </span>
                    </template>
                    <template #trailing>
                      <span
                        class="num text-base font-semibold text-ink-gray-9"
                        >{{ row.amount }}</span
                      >
                    </template>
                  </ListRow>
                  <button
                    v-if="row.kind === 'request'"
                    type="button"
                    class="press mr-3 grid size-10 flex-none place-items-center rounded-full bg-surface-gray-2 text-ink-gray-7"
                    aria-label="No dar el cambio"
                    title="No dar el cambio"
                    @click="open(declineChange(row.request, row.safe, people))"
                  >
                    <span class="lucide-x size-5" aria-hidden="true" />
                  </button>
                </li>
              </ListGroup>
              <button
                v-if="!searching && waitingGrouped.length > shownWaiting.length"
                type="button"
                class="press mx-4 mt-1 inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-medium text-ink-gray-8"
                data-efectivo-more
                @click="allWaiting = true"
              >
                Ver los {{ waitingGrouped.length }}
                <span class="lucide-chevron-down size-4" aria-hidden="true" />
              </button>
            </section>

            <!-- Bags: chips by state, the ended ones folded at the foot; a
                 search lists every bag it found. A long press on one starts
                 choosing several. -->
            <section
              v-if="
                allBags.length &&
                see('bolsas') &&
                (!searching || foundBags.length)
              "
              ref="bagsSection"
              class="order-5 mt-4 scroll-mt-16"
              aria-label="Bolsas"
              data-efectivo-bags
            >
              <FilterChips
                v-if="!searching && bagChipRow.length > 2"
                v-model="bagView"
                :chips="bagChipRow"
                label="Bolsas"
                class="pb-2"
                data-efectivo-bolsas-chips
              />
              <p
                v-if="selecting && otherSafe"
                class="px-4 pb-2 text-sm text-ink-gray-6"
              >
                Eliges bolsas de {{ selectionSafe.title }}. Las de otra caja
                fuerte se manejan aparte.
              </p>
              <TransitionGroup
                v-if="listedBags.length"
                :key="searching ? 'buscar' : chipOn"
                tag="ul"
                name="ef-row"
                class="relative mx-4 flex flex-col gap-0.5 overflow-hidden rounded-7 [&>*]:bg-[var(--muelle-surface-container-low)]"
                data-ui-list-group
              >
                <BagRow
                  v-for="bag in listedBags"
                  :key="rowKey(bag)"
                  :class="bag.unsaved ? 'ef-now' : ''"
                  v-bind="rowOf(bag, mixed)"
                  @toggle="toggle(bag)"
                  @pointerdown="pressStart($event, bag)"
                  @pointermove="pressMove"
                  @pointerup="pressEnd"
                  @pointercancel="pressEnd"
                  @pointerleave="pressEnd"
                  @click.capture="afterLongPress"
                  @contextmenu="pressMenu"
                />
              </TransitionGroup>
              <p
                v-else-if="!searching"
                class="px-4 py-3 text-sm text-ink-gray-6"
              >
                {{ emptyBags }}
              </p>
              <!-- Ended bags fold at the foot (Tasks «Completadas»), opened in place. -->
              <div
                v-if="!searching && !chipOn && doneBags.length"
                class="px-4 pt-2"
              >
                <button
                  type="button"
                  class="state-layer flex min-h-12 w-full items-center gap-2 rounded-7 px-2 text-left text-base font-medium text-ink-gray-8"
                  :aria-expanded="String(doneOpen)"
                  aria-controls="efectivo-terminadas"
                  data-efectivo-terminadas
                  @click="doneOpen = !doneOpen"
                >
                  <span
                    class="lucide-chevron-right size-5 flex-none transition-transform duration-150"
                    :class="doneOpen ? 'rotate-90' : ''"
                    aria-hidden="true"
                  />
                  Terminadas
                  <span class="num font-normal">{{ doneBags.length }}</span>
                </button>
              </div>
              <ExpandTransition>
                <TransitionGroup
                  v-if="!searching && !chipOn && doneOpen && doneBags.length"
                  id="efectivo-terminadas"
                  tag="ul"
                  name="ef-row"
                  class="relative mx-4 mt-1 flex flex-col gap-0.5 overflow-hidden rounded-7 [&>*]:bg-[var(--muelle-surface-container-low)]"
                  data-ui-list-group
                >
                  <BagRow
                    v-for="bag in doneBags"
                    :key="rowKey(bag)"
                    v-bind="rowOf(bag, true)"
                    @toggle="toggle(bag)"
                    @pointerdown="pressStart($event, bag)"
                    @pointermove="pressMove"
                    @pointerup="pressEnd"
                    @pointercancel="pressEnd"
                    @pointerleave="pressEnd"
                    @click.capture="afterLongPress"
                    @contextmenu="pressMenu"
                  />
                </TransitionGroup>
              </ExpandTransition>
            </section>

            <!-- Traslados between the safe and the cajas. -->
            <section
              v-if="!searching && liveTransfers.length && see('bolsas')"
              class="order-6 mt-4"
              aria-label="Traslados"
            >
              <ListGroup tag="ul" class="mx-4">
                <li v-for="t in liveTransfers" :key="t.name">
                  <ListRow
                    :title="transferTitle(t)"
                    :subtitle="t.pending || transferLine(t, people)"
                    icon="lucide-arrow-left-right"
                    @click="transferStep(t)"
                  >
                    <template #trailing>
                      <span
                        class="num text-base font-semibold text-ink-gray-9"
                        >{{ transferAmount(t, t.currency) }}</span
                      >
                    </template>
                  </ListRow>
                </li>
              </ListGroup>
            </section>
          </div>
        </div>
        <div class="h-28 flex-none lg:h-12" aria-hidden="true" />
      </template>
    </div>

    <!-- The selection: how much it holds and what to do with all of it. -->
    <Transition name="ef-bar">
      <PowerBulkBar
        v-if="selected.size"
        :count="selected.size"
        :summary="`${bagsWord(selectedBags.length)} · ${money(selectedTotal, selectionSafe?.currency)}`"
        label="Bolsas elegidas"
        stacked
        :clearable="false"
        data-efectivo-bulk
      >
        <Button
          v-if="mainAction"
          variant="solid"
          class="min-h-12 flex-1 sm:min-h-8 sm:flex-none"
          :label="mainAction.label"
          data-efectivo-bulk-main
          @click="runBulk(mainAction)"
        />
        <Button
          v-if="bulk.length > (mainAction ? 1 : 0)"
          class="min-h-12 sm:min-h-8"
          :class="mainAction ? '' : 'flex-1 sm:flex-none'"
          :label="mainAction ? 'Más' : 'Qué hacer'"
          data-efectivo-bulk-more
          @click="actionsOpen = true"
        >
          <template #prefix>
            <span class="lucide-ellipsis size-4" aria-hidden="true" />
          </template>
        </Button>
      </PowerBulkBar>
    </Transition>
    <BottomSheet
      v-model:open="actionsOpen"
      :title="`Qué hacer con ${bagsWord(selectedBags.length)}`"
      flush
    >
      <ul class="divide-y divide-outline-gray-1" data-efectivo-bulk-actions>
        <li v-for="action in bulk" :key="action.key" :data-action="action.key">
          <ListRow
            :title="action.label"
            :subtitle="actionLine(action)"
            :icon="action.icon"
            @click="(actionsOpen = false), runBulk(action)"
          />
        </li>
      </ul>
    </BottomSheet>

    <!-- The phone docks «Sellar bolsa» in the bar; a desk has it in the header. -->
    <Fab
      v-if="!isWide && sealable.length && !selecting"
      label="Sellar bolsa"
      icon="lucide-package-plus"
      @click="startSeal"
    />

    <BottomSheet
      v-model:open="choosing"
      title="¿De qué caja fuerte sale?"
      flush
    >
      <ul class="divide-y divide-outline-gray-1">
        <li v-for="safe in sealable" :key="safe.safe">
          <ListRow
            :title="safe.title"
            :subtitle="
              safe.loose_balance === null
                ? ''
                : `Suelto ${money(safe.loose_balance, safe.currency)}`
            "
            icon="lucide-vault"
            @click="(choosing = false), open(sealBag(safe))"
          />
        </li>
      </ul>
    </BottomSheet>
    <StepHost :step="step" :take="take" @close="close" @done="afterStep" />
    <CajaFuerteSheet
      v-if="bolsasSafe"
      :open="bolsasOpen"
      :safe="bolsasSafe"
      @update:open="(v) => (bolsasOpen = v)"
      @saved="afterBolsas"
    />
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  ExpandTransition,
  Fab,
  FilterChips,
  ListGroup,
  ListRow,
} from '@/components/ui'
import BagRow from '@/components/efectivo/BagRow.vue'
import CashMap from '@/components/efectivo/CashMap.vue'
import StepHost from '@/components/efectivo/StepHost.vue'
import ViajeCard from '@/components/efectivo/ViajeCard.vue'
const CajaFuerteSheet = defineAsyncComponent(
  () => import('@/components/efectivo/CajaFuerteSheet.vue'),
)
import PowerBulkBar from '@/components/power/PowerBulkBar.vue'
import {
  bagsTotal,
  bagsWord,
  bulkActions,
  cashMap,
  errorText,
  homeRead,
  money,
  printLabels,
} from '@/components/efectivo/efectivo'
import {
  DONE_STATES,
  bagChip,
  bagChips,
  bagLine,
  bagMatches,
  chipStates,
  countLine,
  countSource,
  countTitle,
  groupWaiting,
  rowMatches,
  safeLine,
  transferAmount,
  transferLine,
  transferTitle,
  tripCards as buildTripCards,
  waitingRows,
} from '@/components/efectivo/home'
import {
  custodyWrites,
  hiddenKeys,
  homeReads,
  ownEcho,
  rowKey,
  useCustodySteps,
  withMarks,
} from '@/components/efectivo/alToque'
import {
  approveChange,
  authorize,
  confirmDeposit,
  confirmDeposits,
  countSafe,
  declineChange,
  depositBags,
  dispatchBag,
  dispatchBags,
  fundSafe,
  handTransfer,
  returnBags,
  returnFromBank,
  reviewCount,
  sealBag,
  sendOffsite,
  sendOffsiteBags,
  tripStep,
  unpackBag,
  unpackBags,
  verifyEach,
  verifyTogether,
} from '@/components/efectivo/steps'
import { isWide } from '@/composables/breakpoint'
import { sessionUser, useLiveList } from '@/composables/liveList'
import { shellBoot } from '@/composables/muelleShell'
import { useTween } from '@/composables/tween'
import { createListCache } from '@/utils/listCache'
import { scrollWithin } from '@/utils/scrollWithin'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'

const route = useRoute()
const router = useRouter()
const data = ref(null)
const loadError = ref('')
const reloadError = ref('')
const search = ref('')
const searchOpen = ref(false)
const choosing = ref(false)
/** The bag chip that is on: '' is every open bag. */
const bagView = ref('')
const doneOpen = ref(false)
/** A typed search shows only what it found. */
const searching = computed(() => Boolean(search.value.trim()))

const people = computed(() => data.value?.people || {})
// Every custody step answers at the tap: the sheet closes, the rows wear what the
// worker asked until the read after the run (alToque.js useCustodySteps); the cash
// card keeps the books' figures until that read.
const { step, marks, open, close, later, take, painted } = useCustodySteps({
  settle: (only) => load({ only }),
  me: () => data.value?.user || '',
})
const baseSafes = computed(() => data.value?.safes || [])
const safes = computed(() => withMarks(baseSafes.value, marks.values()))
const stores = computed(() => data.value?.cajas?.stores || [])
/** «3 cajas, 1 abierta · 1 por atender» */
function storeLine(store) {
  const parts = [store.registers === 1 ? '1 caja' : `${store.registers} cajas`]
  if (store.open)
    parts.push(store.open === 1 ? '1 abierta' : `${store.open} abiertas`)
  const line = parts.join(', ')
  return store.attention ? `${line} · ${store.attention} por atender` : line
}
const scope = computed(() => String(route.query.caja || ''))
const safeScopes = computed(() =>
  safes.value.length > 1
    ? [
        { value: '', label: 'Todas las cajas fuertes' },
        ...safes.value.map((s) => ({ value: s.safe, label: s.title })),
      ]
    : [],
)
const inScope = (list) =>
  scope.value ? list.filter((s) => s.safe === scope.value) : list
const visibleSafes = computed(() => inScope(safes.value))
function pickScope(value) {
  router.replace({ query: { ...route.query, caja: value || undefined } })
}
const known = (n) => n !== null && n !== undefined

const cash = computed(() => {
  const map = cashMap(inScope(baseSafes.value))
  const coming = visibleSafes.value.reduce((n, s) => n + (s.funding || 0), 0)
  return map && coming
    ? { ...map, label: `Ingresando ${money(coming, map.currency)}…` }
    : map
})
const me = computed(() => data.value?.user)

/** The posting requests still to sign: one just signed leaves at once. */
const authorizations = computed(() => {
  const hidden = hiddenKeys(marks.values())
  return (data.value?.authorizations || []).filter(
    (a) => !hidden.has(`authorization:${a.name}`),
  )
})

// Te toca: every step on this worker (the title's count), shown with a step
// that covers several bags as one row; a search keeps the steps that are not
// a bag, since the bags it found are listed by their seal below.
const waiting = computed(() =>
  waitingRows(visibleSafes.value, {
    people: people.value,
    authorizations: authorizations.value,
    currencySafes: safes.value,
  }),
)
const tripCards = computed(() =>
  buildTripCards(visibleSafes.value, { people: people.value, me: me.value }),
)
const waitingTotal = computed(
  () => waiting.value.length + tripCards.value.length,
)
const waitingGrouped = computed(() =>
  searching.value
    ? waiting.value.filter(
        (row) => row.kind !== 'bag' && rowMatches(row, search.value),
      )
    : groupWaiting(waiting.value),
)
const allWaiting = ref(false)
const WAITING_SHOWN = 5
const shownWaiting = computed(() =>
  allWaiting.value || searching.value
    ? waitingGrouped.value
    : waitingGrouped.value.slice(0, WAITING_SHOWN),
)
/** A Te toca row's tap: its bags, its sheet, or (a link) nothing more. */
function tapWaiting(row) {
  if (row.kind === 'bags') openBagsOn(row.chip, row.state)
  else if (row.kind === 'count' && !row.to)
    open(
      reviewCount(
        row.count,
        row.safe,
        people.value,
        sourceOf(row.count, row.safe),
      ),
    )
  else if (row.kind === 'request')
    open(approveChange(row.request, row.safe, people.value))
  else if (row.kind === 'transfer')
    transferStep({ ...row.transfer, _safe: row.safe })
  else if (row.kind === 'authorization')
    open(authorize(row.authorization, people.value, row.currency))
}

// The views: everything, or one kind of work; each chip says how many.
const view = ref('')
const views = computed(() =>
  [
    { value: '', label: 'Todo' },
    waitingTotal.value && {
      value: 'te-toca',
      label: 'Te toca',
      count: waitingTotal.value,
    },
    allBags.value.length && { value: 'bolsas', label: 'Bolsas' },
    arqueos.value.length && { value: 'arqueos', label: 'Arqueos' },
    (stores.value.length || safes.value.length > 1) && {
      value: 'cajas',
      label: 'Cajas',
    },
  ].filter(Boolean),
)
const see = (key) =>
  searching.value
    ? key === 'te-toca' || key === 'bolsas'
    : view.value === '' ||
      view.value === key ||
      !views.value.some((v) => v.value === view.value)

// The safes' own actions, each with its word: tonal pills.
function safeActions(safe) {
  if (!safe) return []
  return [
    safe.can.fund && {
      key: 'fund',
      label: 'Ingresar',
      icon: 'lucide-hand-coins',
      run: () => open(fundSafe(safe)),
    },
    safe.can.count_safe && {
      key: 'count',
      label: 'Contar',
      icon: 'lucide-calculator',
      run: () => open(countSafe(safe)),
    },
    configurable(safe) && {
      key: 'settings',
      label: 'Ajustes',
      icon: 'lucide-sliders-horizontal',
      run: () => openBolsas(safe),
    },
  ].filter(Boolean)
}
// One safe and its cash on screen: the safe's actions sit in the cash card and
// its repeated row goes.
const actionsInCard = computed(
  () =>
    Boolean(cash.value) &&
    visibleSafes.value.length === 1 &&
    safeActions(visibleSafes.value[0]).length > 0,
)
const safesShown = computed(
  () =>
    !actionsInCard.value &&
    (visibleSafes.value.length > 1 ||
      safeActions(visibleSafes.value[0]).length > 0),
)

const tagged = (key) =>
  visibleSafes.value.flatMap((safe) =>
    (safe[key] || []).map((row) => ({
      ...row,
      currency: safe.currency,
      _safe: safe,
    })),
  )
const allBags = computed(() => tagged('bags'))
const openBags = computed(() =>
  allBags.value.filter((b) => !DONE_STATES.includes(b.state)),
)
const doneBags = computed(() =>
  allBags.value.filter((b) => DONE_STATES.includes(b.state)),
)
/** «Todas», then a chip per state that holds bags; with one state the row adds nothing. */
const bagChipRow = computed(() => bagChips(openBags.value))
const chipOn = computed(() =>
  bagChipRow.value.length > 2 &&
  bagChipRow.value.some((c) => c.value === bagView.value)
    ? bagView.value
    : '',
)
const shownBags = computed(() =>
  chipOn.value
    ? openBags.value.filter((b) => chipStates(chipOn.value).includes(b.state))
    : openBags.value,
)
/** A search crosses the chips and the ended bags. */
const foundBags = computed(() =>
  allBags.value.filter((b) => bagMatches(b, search.value, people.value)),
)
const listedBags = computed(() =>
  searching.value ? foundBags.value : shownBags.value,
)
/** The state chip shows only where the list mixes states (a bag still being sealed has none yet). */
const mixed = computed(
  () =>
    new Set(listedBags.value.filter((b) => !b.unsaved).map((b) => b.state))
      .size > 1,
)
const emptyBags = computed(
  () =>
    ({
      unverified: 'Ninguna bolsa por verificar.',
      ready: 'Ninguna bolsa lista.',
      transit: 'Ninguna bolsa va rumbo al banco.',
      diff: 'Ninguna bolsa tiene diferencia.',
    })[chipOn.value] || 'No hay bolsas en la caja fuerte.',
)
const flash = ref('')
let flashTimer = 0
function rowOf(bag, mixedStates) {
  return {
    bag,
    line: bagLine(bag, people.value),
    chip: bag.pending
      ? { label: bag.pending, tone: 'neutral' }
      : bagChip(bag, mixedStates),
    selecting: selecting.value,
    selected: selected.value.has(bag.name),
    pickable: pickable(bag),
    flash: !!flash.value && flash.value === bag.state,
  }
}

const bagsSection = ref(null)
/** A part of the cash map, or a Te toca step, opens its bags: the chip, then the list in view. */
function openBagsOn(chip, state) {
  if (view.value !== '') view.value = 'bolsas'
  bagView.value = chip
  // The bags it meant light up once.
  flash.value = state
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => (flash.value = ''), 1600)
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  nextTick(
    () =>
      bagsSection.value &&
      scrollWithin(bagsSection.value, { behavior: still ? 'auto' : 'smooth' }),
  )
}
const pickPart = (part) => openBagsOn(part.view, part.key)

const liveTransfers = computed(() =>
  tagged('transfers').filter(
    (t) =>
      !['Completed', 'Cancelled', 'Returned', 'Received'].includes(t.state),
  ),
)
function transferStep(t) {
  const safe = t._safe
  if (
    !t.pending &&
    t.source_kind === 'Safe' &&
    ['Draft', 'Prepared'].includes(t.state) &&
    safe.can.prepare
  )
    open(handTransfer(t, safe))
}

const arqueos = computed(() =>
  tagged('counts')
    .filter((c) => c.state === 'Exception' || c.scope === 'Safe')
    .slice(0, 8),
)
/** Documentos opens the whole turn; without that module the turn still reads, unlinked. */
const corteLink = computed(() => moduleEnabled(shellBoot.value, 'documentos'))
const sourceOf = (c, safe) =>
  countSource(c, safe, people.value, { link: corteLink.value })
function signed(n, currency) {
  const v = Number(n) || 0
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${money(Math.abs(v), currency)}`
}

// Seleccionar: several bags of one safe, one instruction (`batch.command`).
const selecting = ref(false)
const selected = ref(new Set())
const actionsOpen = ref(false)

// A trip card on the page leaves at the tap; a refusal brings it back as the worker left it.
const tripsKept = ref({})
function takeTrip(card, values) {
  tripsKept.value = { ...tripsKept.value, [card.key]: null }
  take(tripStep(card), values, {
    refused: (kept) =>
      (tripsKept.value = { ...tripsKept.value, [card.key]: kept }),
  })
  afterStep()
}
const BULK_CAN = [
  'verify',
  'dispatch',
  'confirm_bank',
  'transfer_safe',
  'unpack',
  'deposit',
]
const selectable = computed(
  () =>
    allBags.value.length > 1 &&
    visibleSafes.value.some((s) => BULK_CAN.some((key) => s.can[key])),
)
const selectedBags = computed(() =>
  allBags.value.filter((b) => selected.value.has(b.name)),
)
/** The first chosen bag names the safe: a batch moves the bags of one safe. */
const selectionSafe = computed(() => selectedBags.value[0]?._safe || null)
const pickable = (bag) =>
  !bag.pending &&
  !bag.unsaved &&
  (!selectionSafe.value || bag._safe.safe === selectionSafe.value.safe)
const otherSafe = computed(() => listedBags.value.some((b) => !pickable(b)))
function toggle(bag) {
  if (!pickable(bag)) return
  const next = new Set(selected.value)
  if (next.has(bag.name)) next.delete(bag.name)
  else next.add(bag.name)
  selected.value = next
}
function selectShown() {
  const first = listedBags.value.find(pickable)
  if (!first) return
  const safe = selectionSafe.value?.safe || first._safe.safe
  selected.value = new Set([
    ...selected.value,
    ...listedBags.value.filter((b) => b._safe.safe === safe).map((b) => b.name),
  ])
}
function clearSelection() {
  selected.value = new Set()
  selecting.value = false
  actionsOpen.value = false
}
/** The selection's total counts as bags join it. */
const selectedTotal = useTween(() => bagsTotal(selectedBags.value))

// A long press on a bag starts the selection with it (the phone's usual way
// into choosing several); the release that ends it neither opens the bag nor
// toggles it again, and the browser's link menu stays shut.
const LONG_PRESS_MS = 450
let pressTimer = 0
let pressAt = null
let longPressed = false
function pressStart(event, bag) {
  if (
    selecting.value ||
    !selectable.value ||
    !pickable(bag) ||
    event.button > 0
  )
    return
  longPressed = false
  pressAt = { x: event.clientX, y: event.clientY }
  clearTimeout(pressTimer)
  pressTimer = setTimeout(() => {
    pressAt = null
    longPressed = true
    selecting.value = true
    toggle(bag)
    navigator.vibrate?.(10)
  }, LONG_PRESS_MS)
}
function pressMove(event) {
  if (
    pressAt &&
    Math.hypot(event.clientX - pressAt.x, event.clientY - pressAt.y) > 10
  )
    pressEnd()
}
function pressEnd() {
  clearTimeout(pressTimer)
  pressAt = null
  // The row turned from a link into a button under the finger, so the
  // release may bring no click at all: stop guarding once it has passed.
  if (longPressed) setTimeout(() => (longPressed = false))
}
function afterLongPress(event) {
  if (!longPressed) return
  longPressed = false
  event.preventDefault()
  event.stopPropagation()
}
function pressMenu(event) {
  if (pressAt || longPressed) event.preventDefault()
}
const bulk = computed(() =>
  selectionSafe.value
    ? bulkActions(selectedBags.value, selectionSafe.value, me.value)
    : [],
)
/** The bar's button: the first step every chosen bag can take. */
const mainAction = computed(
  () =>
    bulk.value.find(
      (a) => a.key !== 'labels' && a.bags.length === selectedBags.value.length,
    ) || null,
)
function actionLine(action) {
  const n = selectedBags.value.length
  const amount = money(bagsTotal(action.bags), selectionSafe.value?.currency)
  return action.bags.length === n
    ? `${n === 1 ? 'La bolsa' : `Las ${n}`} · ${amount}`
    : `${action.bags.length} de las ${n} · ${amount}`
}
/** One bag takes its own sheet; several take the batch's. */
const SINGLE = {
  dispatch: (b, s, p, u) => dispatchBag(b, s, p, u),
  confirm_bank: (b, s, p) => confirmDeposit(b, s, p),
  return_bank: (b, s, p) => returnFromBank(b, s, p),
  transfer_safe: (b, s, p) => sendOffsite(b, s, p),
  unpack: (b, s) => unpackBag(b, s),
}
const SEVERAL = {
  verify_together: (bags, s, p) => verifyTogether(bags, s, p),
  verify_each: (bags, s, p) => verifyEach(bags, s, p),
  deposit: (bags, s) => depositBags(bags, s),
  dispatch: (bags, s, p, u) => dispatchBags(bags, s, p, u),
  confirm_bank: (bags, s, p) => confirmDeposits(bags, s, p),
  return_bank: (bags, s, p) => returnBags(bags, s, p),
  transfer_safe: (bags, s) => sendOffsiteBags(bags, s),
  unpack: (bags, s) => unpackBags(bags, s),
}
async function runBulk(action) {
  const safe = selectionSafe.value
  if (action.key === 'labels') {
    try {
      await printLabels(action.bags.map((b) => b.name))
    } catch (error) {
      toast.error(errorText(error))
    }
    return
  }
  const one = action.bags.length === 1 && SINGLE[action.key]
  open(
    one
      ? one(action.bags[0], safe, people.value, me.value)
      : SEVERAL[action.key](action.bags, safe, people.value, me.value),
  )
}

const sealable = computed(() => visibleSafes.value.filter((s) => s.can.prepare))
function startSeal() {
  if (sealable.value.length === 1) open(sealBag(sealable.value[0]))
  else choosing.value = true
}

// The safe's settings sheet (CajaFuerteSheet: bags at closing and the bank
// trip), mounted on first open; for whoever may configure either.
function configurable(safe) {
  return Boolean(
    safe?.bag_plan?.can_configure || safe?.bank_trip?.can_configure,
  )
}
const bolsasSafe = ref(null)
const bolsasOpen = ref(false)
function openBolsas(safe) {
  bolsasSafe.value = safe
  bolsasOpen.value = true
}
function afterBolsas(result) {
  if (result?.toast) toast.success(result.toast)
  load()
}

const listCache = createListCache('efectivo', () => [])
const fold = homeReads()
let started = 0
let wholeRead = 0
/** The home read; `only`: the safes a run of steps touched (their rows, the authorizations), the read after it. */
async function load({ only } = {}) {
  const mine = ++started
  if (!only) wholeRead = mine
  const at = listCache.key()
  const from = custodyWrites.readFrom()
  if (!only) listCache.paint((result) => (data.value = result))
  loadError.value = ''
  try {
    const result = await homeRead(only)
    // a newer read of every safe is on its way
    if (mine < wholeRead) return
    data.value = fold(data.value, result, mine)
    painted(from)
    reloadError.value = ''
    listCache.save(at, data.value)
  } catch (error) {
    if (mine !== started) return
    // On screen already: keep it, say why it may be old, offer the retry.
    if (data.value) reloadError.value = errorText(error)
    else loadError.value = errorText(error)
  }
}
function afterStep(result) {
  navigator.vibrate?.(10)
  clearSelection()
  // «Contar una por una» after a refused count of the pile, once this sheet has closed.
  if (result?.next) later(result.next, true)
}
watch(scope, () => (bagView.value = ''))
watch([scope, bagView], () => (selected.value = new Set()))
load()
// A cajero's drop, a teammate's verification or the bank run land without a reload.
useLiveList(
  [
    'POS Cash Bag',
    'POS Cash Count',
    'POS Cash Transfer',
    'POS Cash Change Request',
  ],
  () => load(),
  // This tab's own steps come back through the read after them.
  { me: () => (ownEcho() ? sessionUser() : '') },
)
defineExpose({ reload: () => load() })
</script>
<style scoped>
/* A bag that leaves its tab (verified, deposited, sent) slides out while the
   rest close the gap; one that arrives (a teammate's drop) settles in. */
.ef-row-move {
  transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ef-row-enter-active {
  transition:
    opacity 180ms ease-out,
    transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ef-row-leave-active {
  position: absolute;
  inset-inline: 0;
  transition:
    opacity 200ms ease-in,
    transform 220ms ease-in;
}
.ef-row-enter-from {
  opacity: 0;
  transform: translateY(-6px);
}
.ef-row-leave-to {
  opacity: 0;
  transform: translateX(24px);
}
/* A bag the worker just sealed is there at the tap: it does not fade in. */
.ef-row-enter-active.ef-now {
  transition: none;
}
.ef-row-enter-from.ef-now {
  opacity: 1;
  transform: none;
}
/* The selection's bar rises from the thumb and leaves the same way. */
.ef-bar-enter-active {
  transition: transform 240ms cubic-bezier(0.32, 0.72, 0, 1);
}
.ef-bar-leave-active {
  transition: transform 160ms ease-in;
}
.ef-bar-enter-from,
.ef-bar-leave-to {
  transform: translateY(100%);
}
@media (prefers-reduced-motion: reduce) {
  .ef-row-move,
  .ef-row-enter-active,
  .ef-row-leave-active,
  .ef-bar-enter-active,
  .ef-bar-leave-active {
    transition: opacity 120ms;
  }
  .ef-row-enter-from,
  .ef-row-leave-to,
  .ef-bar-enter-from,
  .ef-bar-leave-to {
    transform: none;
    opacity: 0;
  }
}
</style>
