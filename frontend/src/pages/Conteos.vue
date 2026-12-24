<template>
  <!-- «Conteos del día» (scanner_kit api.conteo.plan_dia): the owner turns the
       daily counts on, says who counts and how, and reads each person's day.
       One surface: off it is the proposal with «Encender», on it is the day
       and the same controls. Every tap saves, and the server answers the
       parts of the page it changed. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-conteos
  >
    <AppBar
      :title="__('Daily counts', null, CTX)"
      context="Inventario"
      :back="{ name: 'Inventario' }"
      :back-label="__('Back to Inventario', null, CTX)"
      :stack="false"
      :bell="phone"
      :loading="busy > 0"
    />

    <EmptyState
      v-if="denied"
      class="py-10"
      state="denied"
      :title="__('You cannot open the daily counts', null, CTX)"
      :message="denied"
    />
    <EmptyState
      v-else-if="failure && !home"
      class="py-10"
      state="error"
      :message="failure"
      :action="__('Retry', null, CTX)"
      data-conteos-falla
      @action="load"
    />
    <EmptyState
      v-else-if="!home"
      class="py-10"
      state="loading"
      :title="__('Opening the counts…', null, CTX)"
    />

    <template v-else>
      <main
        class="mx-auto grid w-full max-w-5xl gap-3 px-4 pb-6 pt-3 sm:px-6 lg:grid-cols-2 lg:items-start lg:gap-6"
      >
        <!-- The day: what the counts found, what waits for a decision, each person. -->
        <div class="flex min-w-0 flex-col gap-3">
          <KpiGrid v-if="home.on" data-conteos-cifras>
            <KpiTile
              v-if="cajas.per_shift"
              :label="__('Bins counted in 30 days', null, CTX)"
              :value="freshWords(cajas)"
              data-conteos-cajones-al-dia
            />
            <KpiTile
              v-if="cajas.per_shift && home.sees_money"
              :label="__('Adjusted alone this week', null, CTX)"
              :value="autoWords(cajas, settings.currency)"
              data-conteos-ajustado-solo
            />
            <KpiTile
              :label="__('Counted in 30 days', null, CTX)"
              :value="percentWords(home.kpis.coverage_pct)"
            />
            <KpiTile
              :label="__('Matches', null, CTX)"
              :value="percentWords(home.kpis.accuracy_pct)"
            />
          </KpiGrid>
          <!-- Differences are decided in Escáner, the one place they are. -->
          <a
            v-for="row in decide"
            :key="row.key"
            :href="row.href"
            class="press flex min-h-16 items-center gap-3 rounded-7 bg-surface-gray-1 py-2 pl-4 pr-3"
            :data-conteos-decidir="row.key"
          >
            <span
              class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-amber-2 text-ink-amber-8"
              aria-hidden="true"
            >
              <span class="lucide-circle-alert size-5" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="num block text-md font-medium text-ink-gray-9">{{
                row.title
              }}</span>
              <span
                v-if="row.queue"
                class="block truncate text-sm text-ink-gray-6"
                >{{ row.queue }}</span
              >
            </span>
            <span
              class="lucide-chevron-right size-5 flex-none text-ink-gray-7"
              aria-hidden="true"
            />
          </a>
          <!-- Nothing in stock anywhere: nobody can be put to count, and
               the way on is the first entry. -->
          <div
            v-if="nothingToCount"
            class="overflow-hidden rounded-7 bg-surface-gray-1"
            data-conteos-vacio
          >
            <ListRow
              icon="lucide-package-open"
              :title="__('Nothing in stock to count yet', null, CTX)"
              :subtitle="__('Record the first entry', null, CTX)"
              to="/inventario/entradas"
            />
          </div>
          <!-- Who counts, then everyone else folded behind one row: adding
               someone is the rare tap, the day is what the owner reads. -->
          <div
            v-else-if="home.people.length"
            class="flex flex-col gap-0.5 overflow-hidden rounded-7"
            data-conteos-personas
          >
            <ConteoPersona
              v-for="person in counters"
              :key="person.user"
              v-bind="personProps(person)"
              @toggle="togglePerson(person)"
              @set="(what, args, paint) => setPerson(person, what, args, paint)"
            />
            <template v-if="others.length">
              <button
                v-if="counters.length"
                type="button"
                class="state-layer flex min-h-16 w-full items-center gap-3 bg-surface-gray-1 py-2.5 pl-4 pr-4 text-left"
                :aria-expanded="String(adding)"
                data-conteos-agregar
                @click="adding = !adding"
              >
                <span
                  class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-3 text-ink-gray-8"
                  aria-hidden="true"
                >
                  <span
                    class="size-5"
                    :class="adding ? 'lucide-x' : 'lucide-plus'"
                  />
                </span>
                <span
                  class="min-w-0 flex-1 text-md font-medium text-ink-gray-9"
                  >{{ __('Add someone ({0})', [others.length], CTX) }}</span
                >
              </button>
              <ExpandTransition>
                <div v-if="adding" class="flex flex-col gap-0.5">
                  <ConteoPersona
                    v-for="person in others"
                    :key="person.user"
                    v-bind="personProps(person)"
                    @toggle="togglePerson(person)"
                    @set="
                      (what, args, paint) =>
                        setPerson(person, what, args, paint)
                    "
                  />
                </div>
              </ExpandTransition>
            </template>
          </div>
          <!-- Only who uses Escáner can count: with nobody, the way to give access. -->
          <div
            v-else
            class="overflow-hidden rounded-7 bg-surface-gray-1"
            data-conteos-nadie
          >
            <ListRow
              icon="lucide-users"
              :title="__('Nobody uses Escáner yet', null, CTX)"
              :subtitle="__('Give access in Equipo', null, CTX)"
              to="/equipo"
            />
          </div>
        </div>

        <!-- The plan: the size of a list, what goes first, the days, what
             happens with a difference, how a product is counted. -->
        <div class="flex min-w-0 flex-col gap-3">
          <p
            v-if="!home.can_edit"
            class="flex items-center gap-2 px-1 text-sm text-ink-gray-7"
            data-conteos-candado
          >
            <span class="lucide-lock size-4 flex-none" aria-hidden="true" />
            {{ __('Whoever runs every store changes this', null, CTX) }}
          </p>
          <div
            class="flex min-w-0 flex-col gap-3"
            :inert="home.can_edit ? undefined : true"
            data-conteos-plan
          >
            <!-- The whole shop's switch leads the plan; off, «Encender» takes
                 its place in the two-column layout. In one column the plan
                 sits under the team, so the button stays at the thumb. -->
            <section
              v-if="home.on"
              class="rounded-7 bg-surface-gray-1 px-4 py-2"
              data-conteos-encendido
            >
              <Switch
                :model-value="true"
                :label="__('Count every day', null, CTX)"
                :disabled="!home.can_edit"
                data-conteos-switch
                @update:model-value="turnOff"
              />
              <p
                v-if="errors.on"
                role="alert"
                class="pb-2 text-sm text-ink-red-7"
                data-conteos-error
              >
                {{ errors.on }}
              </p>
            </section>
            <div
              v-else-if="isWide && home.can_edit && !nothingToCount"
              class="flex flex-col gap-2"
            >
              <Button
                variant="solid"
                size="lg"
                class="min-h-12 w-full"
                :label="__('Turn on', null, CTX)"
                :loading="turningOn"
                data-conteos-encender
                @click="turnOn"
              />
              <p
                v-if="errors.on"
                role="alert"
                class="px-1 text-sm text-ink-red-7"
                data-conteos-error
              >
                {{ errors.on }}
              </p>
            </div>
            <section
              class="rounded-7 bg-surface-gray-1 p-3"
              data-conteos-tamano
            >
              <Segmented
                v-if="home.on"
                class="mb-3"
                :model-value="settings.unit"
                :options="unitOptions()"
                :label="__('List size', null, CTX)"
                @update:model-value="setUnit"
              />
              <p class="mb-1 px-1 text-xs font-medium text-ink-gray-6">
                {{ __('Per person', null, CTX) }}
              </p>
              <ConteoPaso
                wide
                :model-value="byProducts ? settings.products : settings.minutes"
                :bounds="byProducts ? PRODUCTS : MINUTES"
                :unit="byProducts ? '' : __('min', null, CTX)"
                :label="__('Per person', null, CTX)"
                @commit="setSize"
              />
              <p
                v-if="errors.size"
                role="alert"
                class="px-1 pt-1 text-sm text-ink-red-7"
              >
                {{ errors.size }}
              </p>
              <!-- What the size buys; with stock on nobody's list there is no figure. -->
              <p
                v-if="home.kpis.unassigned_products"
                class="flex min-h-9 items-center gap-2 px-1 pt-2 text-sm text-ink-amber-8"
                data-conteos-sin-nadie
              >
                <span
                  class="lucide-circle-alert size-4 flex-none"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1">{{
                  __('With nobody to count them', null, CTX)
                }}</span>
                <span class="num text-md font-semibold">{{
                  productWords(home.kpis.unassigned_products)
                }}</span>
              </p>
              <p
                v-else-if="cycle"
                class="flex min-h-9 items-center gap-2 px-1 pt-2 text-sm text-ink-gray-7"
                data-conteos-vuelta
              >
                <span
                  class="lucide-refresh-cw size-4 flex-none"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1">{{
                  __('Full pass', null, CTX)
                }}</span>
                <span class="num text-md font-semibold text-ink-gray-9">{{
                  cycle
                }}</span>
              </p>
            </section>

            <!-- Cajas del día: the cajones each person counts a shift; what
                 does not match another person recounts blind. -->
            <section
              class="rounded-7 bg-surface-gray-1 p-3"
              data-conteos-cajones
            >
              <div
                class="flex min-h-12 items-center justify-between gap-3 px-1"
              >
                <span class="min-w-0 flex-1 text-md text-ink-gray-9">{{
                  __('Bins per shift', null, CTX)
                }}</span>
                <ConteoPaso
                  :model-value="cajas.per_shift || 0"
                  :bounds="CAJONES"
                  unit=""
                  :label="__('Bins per shift', null, CTX)"
                  @commit="setCajones"
                />
              </div>
              <p
                v-if="errors.cajones"
                role="alert"
                class="px-1 pt-1 text-sm text-ink-red-7"
              >
                {{ errors.cajones }}
              </p>
            </section>

            <section
              class="rounded-7 bg-surface-gray-1 px-4 pb-4 pt-3"
              data-conteos-primero
            >
              <ChipGroup
                v-if="byProducts"
                :label="__('First', null, CTX)"
                :options="orderOptions()"
                :model-value="settings.order"
                testid="orden"
                @update:model-value="setOrder"
              />
              <ChipGroup
                v-else
                :label="__('First', null, CTX)"
                :options="ruleOptions()"
                :model-value="settings.rules"
                multiple
                testid="regla"
                @update:model-value="setRules"
              />
              <p
                v-if="errors.first"
                role="alert"
                class="pt-1 text-sm text-ink-red-7"
              >
                {{ errors.first }}
              </p>
            </section>

            <!-- The shop's own rest days: said only while they decide for
                 someone (nobody keeps shifts for at least one counter). -->
            <section
              v-if="settings.shows_days"
              class="rounded-7 bg-surface-gray-1 px-4 pb-4 pt-3"
              data-conteos-dias
            >
              <ChipGroup
                :label="__('Days', null, CTX)"
                :options="dayOptions()"
                :model-value="countingDays(settings.skip_weekdays)"
                multiple
                testid="dia"
                @update:model-value="setDays"
              />
              <p
                v-if="errors.days"
                role="alert"
                class="pt-1 text-sm text-ink-red-7"
              >
                {{ errors.days }}
              </p>
            </section>

            <!-- S47: a day someone gave a counter extra tasks, their list is smaller
                 (scanner_kit conteo/extra_work.py). -->
            <section
              v-if="
                settings.extra_work !== null &&
                settings.extra_work !== undefined
              "
              class="rounded-7 bg-surface-gray-1 px-4 py-2"
              data-conteos-extra
            >
              <Switch
                :model-value="Boolean(settings.extra_work)"
                :label="__('Less to count with extra tasks', null, CTX)"
                @update:model-value="setExtraWork"
              />
            </section>

            <section
              class="rounded-7 bg-surface-gray-1 px-3 pb-3 pt-3"
              data-conteos-diferencias
            >
              <p class="mb-1.5 px-1 text-xs font-medium text-ink-gray-6">
                {{ __('If it does not match', null, CTX) }}
              </p>
              <!-- Who is kept from the shop's money reads the choice and cannot change it. -->
              <p
                v-if="!home.sees_money"
                class="px-1 text-md font-medium text-ink-gray-9"
                data-conteos-diferencias-fijo
              >
                {{ differenceWords }}
              </p>
              <template v-else>
                <Segmented
                  :model-value="recounting ? 'recount' : 'review'"
                  :options="differenceOptions()"
                  :fit="roomy ? 'content' : 'equal'"
                  :label="__('If it does not match', null, CTX)"
                  @update:model-value="setDifferences"
                />
                <ExpandTransition>
                  <div
                    v-if="recounting"
                    class="flex min-h-12 items-center justify-between gap-3 px-1 pt-3"
                  >
                    <span class="min-w-0 flex-1 text-sm text-ink-gray-7">{{
                      __('Muelle adjusts alone up to', null, CTX)
                    }}</span>
                    <ConteoMonto
                      ref="capField"
                      :model-value="settings.cap"
                      :currency="settings.currency || ''"
                      :label="__('Muelle adjusts alone up to', null, CTX)"
                      :placeholder="
                        settings.no_cap && !askingCap
                          ? __('No ceiling', null, CTX)
                          : ''
                      "
                      :invalid="!!errors.differences"
                      data-conteos-tope
                      @commit="setCap"
                      @leave="leaveCap"
                    />
                  </div>
                </ExpandTransition>
              </template>
              <p
                v-if="errors.differences"
                role="alert"
                class="px-1 pt-1 text-sm text-ink-red-7"
                data-conteos-diferencias-error
              >
                {{ errors.differences }}
              </p>
            </section>

            <ConteoComo
              :settings="settings"
              :warehouses="home.warehouses"
              :sees-money="home.sees_money"
              :errors="errors"
              @save="saveShop"
              @store="setStore"
            />
            <ConteoGrupos
              v-if="home.groups.length"
              :groups="home.groups"
              :rules="settings.group_rules || []"
              :errors="errors"
              @set="setGroup"
            />
          </div>
        </div>
      </main>

      <!-- Off, in one column: the one filled button, in the thumb's reach. -->
      <div
        v-if="!isWide && !home.on && home.can_edit && !nothingToCount"
        data-conteos-pie
        class="sticky bottom-0 z-10 mt-auto bg-surface-base px-4 pb-3 pt-2 sm:px-6"
      >
        <p
          v-if="errors.on"
          role="alert"
          class="pb-2 text-sm text-ink-red-7"
          data-conteos-error
        >
          {{ errors.on }}
        </p>
        <Button
          variant="solid"
          size="lg"
          class="min-h-12 w-full"
          :label="__('Turn on', null, CTX)"
          :loading="turningOn"
          data-conteos-encender
          @click="turnOn"
        />
      </div>
    </template>
  </div>
</template>
<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useWindowSize } from '@vueuse/core'
import { toast } from 'frappe-ui'
import {
  AppBar,
  Button,
  ChipGroup,
  EmptyState,
  ExpandTransition,
  KpiGrid,
  KpiTile,
  ListRow,
  Segmented,
  Switch,
} from '@/components/ui'
import ConteoComo from '@/components/inventario/ConteoComo.vue'
import ConteoGrupos from '@/components/inventario/ConteoGrupos.vue'
import ConteoMonto from '@/components/inventario/ConteoMonto.vue'
import ConteoPaso from '@/components/inventario/ConteoPaso.vue'
import ConteoPersona from '@/components/inventario/ConteoPersona.vue'
import {
  CAJONES,
  CTX,
  MINUTES,
  PRODUCTS,
  PROPOSED_MINUTES,
  conteosApi,
  countingDays,
  autoWords,
  cajasRows,
  createWriter,
  cycleWords,
  dayOptions,
  decideRows,
  freshWords,
  differenceOptions,
  isDenied,
  orderOptions,
  percentWords,
  productWords,
  readFailure,
  refreshFailure,
  ruleOptions,
  toggleDay,
  turnOnArgs,
  unitOptions,
} from '@/components/inventario/conteos'
import { noteConteosDoor } from '@/components/inventario/conteosDoor'
import { isMobile as phone, isWide } from '@/composables/breakpoint'
import { createListCache, dropCachedList } from '@/utils/listCache'

const home = ref(null)
const failure = ref('')
const denied = ref('')
const errors = reactive({})
const busy = ref(0)
const openPerson = ref('')
// Everyone who does not count, unfolded under «Agregar a alguien».
const adding = ref(false)
const turningOn = ref(false)
// «Recuenta otra persona» was tapped and waits for its ceiling: nothing is
// saved until the amount is in, so Muelle never adjusts without one.
const askingCap = ref(false)
const capField = ref(null)

// The last page this person read, painted at once on the next visit while
// the fresh read runs; each answer keeps it current.
const pageCache = createListCache('conteos', () => [])
const writer = createWriter({
  page: home,
  errors,
  busy,
  onAnswer: (page) => {
    noteConteosDoor({ can_open: true, on: page.on })
    pageCache.save(pageCache.key(), page)
  },
})

// «Recuenta otra persona» on one line where the track has room for both
// choices; narrower, equal segments wrap their words instead of scrolling.
const { width: pageWidth } = useWindowSize()
const roomy = computed(() => pageWidth.value >= 380)

const settings = computed(() => home.value?.settings || {})
const byProducts = computed(() => settings.value.unit === 'products')
const cycle = computed(() => cycleWords(home.value?.kpis?.cycle_months))
const cajas = computed(() => home.value?.cajas || {})
const counters = computed(() =>
  (home.value?.people || []).filter((person) => person.counts),
)
const others = computed(() =>
  (home.value?.people || []).filter((person) => !person.counts),
)
// With nobody counting there is nothing to fold behind: the team shows, and
// stays open while the owner adds the first ones.
watch(
  () => home.value && !counters.value.length,
  (nobody) => {
    if (nobody) adding.value = true
  },
)
const decide = computed(() =>
  home.value?.on
    ? [...decideRows(home.value.decide), ...cajasRows(home.value.cajas)]
    : [],
)
const recounting = computed(
  () => askingCap.value || settings.value.differences === 'recount',
)
const differenceWords = computed(
  () =>
    differenceOptions().find(
      (option) => option.value === settings.value.differences,
    )?.label || '',
)

let reading = 0
async function load() {
  const mine = ++reading
  const at = pageCache.key()
  if (!home.value) pageCache.paint((page) => writer.settle(page))
  failure.value = ''
  denied.value = ''
  const writes = writer.writes()
  try {
    const page = await conteosApi.home()
    if (mine !== reading) return
    // A tap answered while this read ran: its answer is newer, so read again.
    if (writer.writes() !== writes) {
      await writer.idle()
      if (mine === reading) load()
      return
    }
    writer.settle(page)
    pageCache.save(at, page)
    noteConteosDoor({ can_open: true, on: page.on })
  } catch (error) {
    if (mine !== reading) return
    if (isDenied(error)) {
      dropCachedList(at)
      home.value = null
      denied.value = readFailure(error)
    } else if (home.value)
      // The kept page stays on screen, and the owner reads that it is not today's.
      toast.error(refreshFailure(error), {
        duration: 10000,
        action: { label: __('Retry', null, CTX), onClick: load },
      })
    else failure.value = readFailure(error)
  }
}
onMounted(load)

// The page names the stores with something to count and the ones people have.
const nothingToCount = computed(
  () => home.value.people.length > 0 && !home.value.warehouses.length,
)
function personProps(person) {
  return {
    person,
    on: home.value.on,
    settings: home.value.settings,
    cajas: cajas.value.people?.[person.user] || null,
    groups: home.value.groups,
    warehouses: home.value.warehouses,
    open: openPerson.value === person.user,
    errors,
  }
}
function togglePerson(person) {
  openPerson.value = openPerson.value === person.user ? '' : person.user
}

/** One of the shop's choices: the tap shows at once, and the answer repaints what it changed. */
function saveShop(what, args, paint) {
  return writer.write(
    what,
    (page) => paint?.(page.settings),
    () => conteosApi.save(args),
  )
}

async function turnOn() {
  if (turningOn.value) return
  turningOn.value = true
  await writer.write('on', null, () => conteosApi.save(turnOnArgs(home.value)))
  turningOn.value = false
}
function turnOff() {
  writer.write(
    'on',
    (page) => {
      page.on = false
    },
    () => conteosApi.save({ on: 0 }),
  )
}

function setExtraWork(on) {
  saveShop('extra_work', { extra_work: on ? 1 : 0 }, (s) => {
    s.extra_work = on
  })
}

function setSize(value) {
  saveShop(
    'size',
    byProducts.value ? { products: value } : { minutes: value },
    (s) => {
      if (byProducts.value) s.products = value
      else s.minutes = value
    },
  )
}
function setUnit(unit) {
  if (unit === settings.value.unit) return
  // Back to minutes: the proposal, which the stepper then moves.
  const minutes = unit === 'products' ? 0 : PROPOSED_MINUTES
  saveShop('size', { minutes }, (s) => {
    s.unit = unit
    s.minutes = minutes
  })
}
function setCajones(value) {
  writer.write(
    'cajones',
    (page) => {
      page.cajas = { ...(page.cajas || {}), per_shift: value }
    },
    () => conteosApi.save({ cajones: value }),
  )
}
function setRules(rules) {
  saveShop('first', { rules }, (s) => {
    s.rules = rules
  })
}
function setOrder(order) {
  // A second tap on the chosen one changes nothing: one of four always leads.
  if (!order || order === settings.value.order) return
  saveShop('first', { order }, (s) => {
    s.order = order
  })
}
function setDays(counting) {
  const before = countingDays(settings.value.skip_weekdays)
  const day =
    before.find((d) => !counting.includes(d)) ??
    counting.find((d) => !before.includes(d))
  if (day === undefined) return
  const skip = toggleDay(settings.value.skip_weekdays, day, {
    weekendOnly: settings.value.weekend_only,
  })
  saveShop('days', { skip_weekdays: skip }, (s) => {
    s.skip_weekdays = skip
  })
}

async function setDifferences(choice) {
  delete errors.differences
  if (choice === 'review') {
    askingCap.value = false
    if (settings.value.differences !== 'review')
      saveShop('differences', { differences: 'review' }, (s) => {
        s.differences = 'review'
      })
    return
  }
  if (settings.value.differences === 'recount') return
  // With a ceiling stored the choice saves on the tap; without one the field
  // opens for it and the choice goes with the amount.
  if (settings.value.cap) {
    saveShop('differences', { differences: 'recount' }, (s) => {
      s.differences = 'recount'
    })
    return
  }
  askingCap.value = true
  await nextTick()
  capField.value?.focus()
}
// Left empty, the choice was never made: the control shows what is stored.
function leaveCap(amount) {
  if (askingCap.value && !amount) askingCap.value = false
}
async function setCap(amount) {
  if (!amount) return
  const choosing = askingCap.value
  const args = choosing
    ? { differences: 'recount', cap: amount }
    : { cap: amount }
  const saved = await saveShop('differences', args, (s) => {
    s.cap = amount
    s.no_cap = false
    if (choosing) s.differences = 'recount'
  })
  // Saved, the stored choice shows it; refused, the choice goes back with the reason.
  if (choosing) askingCap.value = false
  return saved
}

function setPerson(person, what, args, paint) {
  const user = person.user
  // Switched off, their row closes: there is nothing left to set on it.
  if (what === 'counts' && !args.counts && openPerson.value === user)
    openPerson.value = ''
  writer.write(
    `p:${user}:${what}`,
    (page) => {
      const me = page.people.find((row) => row.user === user)
      if (me) paint?.(me)
    },
    () => conteosApi.setPerson(user, args),
  )
}
function setGroup(group, treatment, paint) {
  writer.write(
    `g:${group}`,
    (page) => paint?.(page.settings),
    () => conteosApi.setGroup(group, treatment),
  )
}
function setStore(name, args, paint) {
  writer.write(
    `w:${name}`,
    (page) => {
      const store = page.warehouses.find((row) => row.name === name)
      if (store) paint?.(store)
    },
    () => conteosApi.setWarehouse(name, args),
  )
}
</script>
