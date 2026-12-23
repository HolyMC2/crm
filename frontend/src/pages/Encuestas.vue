<template>
  <ModuleLayout
    title="Encuestas"
    :entries="entries"
    :active-key="view"
    @select="selectView"
  >
    <section
      v-if="guard"
      role="alert"
      class="mx-auto w-full max-w-xl space-y-4 p-6"
    >
      <h1 class="text-xl font-semibold">
        {{ __('Encuestas is not available') }}
      </h1>
      <p class="text-base text-ink-gray-7">{{ guard }}</p>
      <div class="flex flex-wrap gap-2">
        <Button :label="__('Retry permissions')" @click="retryBoot" />
        <Button :label="__('Copy access request')" @click="copyRequest" />
        <Button :label="__('Back', null, 'Encuestas')" @click="router.back()" />
      </div>
      <p v-if="copied" role="status" class="text-sm text-ink-gray-6">
        {{ copied }}
      </p>
    </section>
    <template v-else>
      <FormsEncuestasTabs />
      <PageHeader :title="viewLabel(view)" :subtitle="subtitle" :level="1">
        <template v-if="boot?.capabilities?.setup" #actions>
          <!-- One way into settings: a menu with both surveys. -->
          <Dropdown
            :options="[
              {
                label: __('Survey settings'),
                icon: LucideSettings,
                onClick: () => (setupOpen = true),
              },
              {
                label: __('“How did we do?” settings'),
                icon: LucideMessageCircle,
                onClick: () => (serviceSetupOpen = true),
              },
            ]"
          >
            <Button
              :icon-left="LucideSettings"
              :label="__('Settings', null, 'Encuestas')"
              class="min-h-11 sm:min-h-8"
              data-testid="encuestas-settings"
            />
          </Dropdown>
        </template>
      </PageHeader>
      <div
        v-if="backTo"
        class="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-5 bg-surface-green-2 px-3 py-2 text-sm text-ink-green-8 sm:mx-6"
        role="status"
      >
        <span class="min-w-0 flex-1">{{ __('Saved.') }}</span>
        <Button
          :label="__('Back to {0}', [backTo.label])"
          class="min-h-11 sm:min-h-8"
          @click="goBackTo"
        />
      </div>

      <!-- Both surveys off: one banner, one filled button, not two alarms. -->
      <div
        v-if="bothOff"
        role="status"
        class="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-5 bg-surface-amber-1 px-3 py-2 text-sm text-ink-amber-8 sm:mx-6"
        data-testid="encuestas-both-off"
      >
        <span class="w-full">{{
          __(
            'The surveys are off: nobody is asked after buying or after a conversation.',
            null,
            'Encuestas',
          )
        }}</span>
        <Button
          variant="solid"
          :label="__('Turn on the survey')"
          class="min-h-11 sm:min-h-8"
          @click="setupOpen = true"
        />
        <Button
          :label="__('Turn on “How did we do?”')"
          class="min-h-11 sm:min-h-8"
          @click="serviceSetupOpen = true"
        />
      </div>
      <div
        v-if="notice && !bothOff"
        role="status"
        class="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-5 bg-surface-amber-1 px-3 py-2 text-sm text-ink-amber-8 sm:mx-6"
      >
        <span class="w-full sm:w-auto sm:min-w-0 sm:flex-1">{{
          notice.reason
        }}</span>
        <Button
          v-if="notice.action === 'setup'"
          variant="solid"
          :label="__('Turn on the survey')"
          class="min-h-11 sm:min-h-8"
          @click="setupOpen = true"
        />
        <Button
          v-else-if="notice.action === 'request'"
          :label="__('Copy request for the owner')"
          class="min-h-11 sm:min-h-8"
          @click="copyOwnerRequest"
        />
      </div>
      <div
        v-if="serviceNotice && !bothOff"
        role="status"
        class="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-5 bg-surface-gray-2 px-3 py-2 text-sm text-ink-gray-8 sm:mx-6"
        data-testid="encuestas-service-notice"
      >
        <span class="w-full sm:w-auto sm:min-w-0 sm:flex-1">{{
          serviceNotice.reason
        }}</span>
        <Button
          v-if="serviceNotice.action === 'setup'"
          :label="__('Turn on “How did we do?”')"
          class="min-h-11 sm:min-h-8"
          @click="serviceSetupOpen = true"
        />
        <Button
          v-else
          :label="__('Copy request for the owner')"
          class="min-h-11 sm:min-h-8"
          @click="copyServiceRequest"
        />
      </div>
      <p
        v-if="copied"
        role="status"
        class="mx-4 mb-3 text-sm text-ink-gray-6 sm:mx-6"
      >
        {{ copied }}
      </p>

      <!-- No answers yet: one plain line instead of empty tiles and formulas. -->
      <p
        v-if="noAnswers"
        role="status"
        class="mx-4 mb-3 text-sm text-ink-gray-6 sm:mx-6"
        data-testid="encuestas-no-answers"
      >
        {{ __('No answers yet in this period.', null, 'Encuestas') }}
      </p>
      <section
        v-else
        class="mx-4 mb-3 grid grid-cols-3 gap-2 sm:mx-6 sm:grid-cols-5"
        :aria-label="__('Would they recommend you?')"
      >
        <div
          class="col-span-3 rounded-6 border border-outline-gray-2 p-3 sm:col-span-1"
        >
          <p class="text-sm text-ink-gray-6">{{ __('Recommendation') }}</p>
          <p
            class="text-3xl font-semibold text-ink-gray-9"
            data-testid="encuestas-score"
          >
            {{ recommendationText(summary) }}
          </p>
          <p class="text-xs text-ink-gray-6">
            {{
              summary?.few && summary?.answers
                ? __('Still few answers')
                : __('% happy minus % unhappy')
            }}
          </p>
        </div>
        <!-- «¿Cómo te atendimos?»: the share of 4–5 answers after a resolved conversation -->
        <div
          class="col-span-3 rounded-6 border border-outline-gray-2 p-3 sm:col-span-1"
        >
          <p class="text-sm text-ink-gray-6">{{ __('Satisfaction') }}</p>
          <p
            class="text-3xl font-semibold text-ink-gray-9"
            data-testid="encuestas-satisfaction"
          >
            {{ satisfactionText(summary) }}
          </p>
          <p class="text-xs text-ink-gray-6">
            {{
              summary?.satisfaction?.few && summary?.satisfaction?.answers
                ? __('Still few answers')
                : __('happy with the attention (4–5)')
            }}
          </p>
        </div>
        <button
          v-for="b in BUCKETS"
          :key="b.value"
          type="button"
          class="min-h-11 rounded-6 border border-outline-gray-2 p-3 text-left hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link"
          :data-testid="`encuestas-card-${b.value}`"
          @click="update(cardQuery(b.value))"
        >
          <p class="text-sm text-ink-gray-6">
            {{ bucketName(b.value) }}
          </p>
          <p class="text-2xl font-semibold text-ink-gray-9">
            {{ summary ? summary[b.value] : '—' }}
          </p>
        </button>
      </section>

      <div class="flex flex-wrap items-center gap-2 px-4 pb-3 sm:px-6">
        <FormControl
          class="h-11 w-full sm:hidden"
          type="select"
          :aria-label="__('List', null, 'Encuestas')"
          :model-value="view"
          :options="
            entries.map((e) => ({
              label: e.count ? `${e.label} (${e.count})` : e.label,
              value: e.value,
            }))
          "
          @update:model-value="selectView"
        />
        <FormControl
          v-model="search"
          class="min-w-0 flex-1 sm:max-w-xs [&_input]:min-h-11 sm:[&_input]:min-h-0"
          type="search"
          :placeholder="__('Search customer, sale or comment')"
          :aria-label="__('Search customer, sale or comment')"
        />
        <FormControl
          type="select"
          class="h-11 w-40 sm:h-auto"
          :aria-label="__('Period', null, 'Encuestas')"
          :model-value="String(period)"
          :options="
            PERIODS.map((d) => ({ label: periodLabel(d), value: String(d) }))
          "
          @update:model-value="(value) => update({ periodo: value })"
        />
        <FormControl
          v-if="view === 'todas'"
          type="select"
          class="h-11 w-44 sm:h-auto"
          :aria-label="__('Answer', null, 'Encuestas')"
          :model-value="bucket"
          :options="answerOptions(kind)"
          data-testid="encuestas-answer-filter"
          @update:model-value="(value) => update({ bucket: value })"
        />
        <div
          v-if="view === 'todas'"
          class="flex gap-1.5 overflow-x-auto"
          role="group"
          :aria-label="__('Question', null, 'Encuestas')"
        >
          <button
            v-for="k in kindChips"
            :key="k.value || 'all'"
            type="button"
            class="min-h-11 flex-none rounded-full px-3 text-sm sm:min-h-8"
            :class="
              kind === k.value
                ? 'bg-surface-gray-9 text-ink-base'
                : 'bg-surface-gray-2 text-ink-gray-8 hover:bg-surface-gray-3'
            "
            :aria-pressed="kind === k.value"
            :data-testid="`encuestas-kind-${k.value || 'all'}`"
            @click="update({ kind: k.value })"
          >
            {{ k.label }}
          </button>
        </div>
        <label
          v-if="view === 'seguimiento'"
          class="flex min-h-11 items-center gap-2 text-sm text-ink-gray-8"
        >
          <input
            type="checkbox"
            class="rounded-4"
            :checked="mine"
            @change="update({ mine: $event.target.checked ? '1' : '' })"
          />
          {{ __('Mine', null, 'Encuestas') }}
        </label>
      </div>
      <div
        v-if="problem"
        role="alert"
        class="mx-4 mb-3 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7 sm:mx-6"
      >
        <strong>{{ problem.title }}.</strong> {{ problem.detail }}
        <Button
          class="ml-2"
          :label="__('Retry', null, 'Encuestas')"
          @click="load()"
        />
      </div>
      <!-- The list scrolls with the page (one scroller: the module's own). -->
      <div ref="scroller" class="pb-6">
        <div
          v-if="loading && !rows.length"
          role="status"
          class="px-6 py-8 text-sm text-ink-gray-6"
        >
          {{ __('Loading answers…') }}
        </div>
        <div
          v-else-if="!rows.length"
          class="mx-auto max-w-md px-6 py-10 text-center text-ink-gray-7"
        >
          <p class="text-lg font-semibold">{{ emptyTitle }}</p>
          <p class="mt-1 text-sm">{{ emptyBody }}</p>
          <Button
            v-if="view !== 'todas' && !search"
            class="mt-4"
            :label="__('See all answers')"
            @click="update({ view: 'todas', bucket: '' })"
          />
        </div>
        <ul v-else class="divide-y divide-outline-gray-1">
          <li
            v-for="row in rows"
            :key="row.name"
            :data-fresh="live.fresh.value.has(row.name) ? '' : undefined"
          >
            <RouterLink
              :to="{ ...recordRoute(row.name), query: { list: listPath } }"
              class="flex min-h-14 items-start gap-3 px-4 py-3 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:px-6"
            >
              <span
                class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                :class="SCORE_CLASS[row.bucket]"
                :aria-label="scoreLabel(row.score, row.scale)"
                :title="scoreLabel(row.score, row.scale)"
                >{{ row.score }}</span
              >
              <span class="min-w-0 flex-1">
                <span class="block truncate font-medium text-ink-gray-9">
                  {{ row.customer_name }}
                </span>
                <span class="block truncate text-sm text-ink-gray-6">
                  {{
                    [
                      row.kind === 'service'
                        ? scoreLabel(row.score, row.scale)
                        : row.sale,
                      when(row.creation),
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  }}
                </span>
                <span
                  v-if="row.comment"
                  class="mt-0.5 block truncate text-sm text-ink-gray-8"
                  >{{ row.comment }}</span
                >
                <span class="mt-1 flex flex-wrap gap-1">
                  <Badge
                    v-if="row.kind === 'service'"
                    theme="blue"
                    :label="kindLabel('service')"
                    data-testid="encuestas-kind-chip"
                  />
                  <Badge
                    :theme="bucketTheme(row.bucket)"
                    :label="bucketLabel(row.bucket, row.kind)"
                  />
                  <Badge
                    v-if="row.bucket === 'detractor' || row.follow_up_status"
                    :theme="followUpTheme(row.follow_up_status)"
                    :label="followUpLabel(row.follow_up_status)"
                  />
                </span>
              </span>
            </RouterLink>
          </li>
        </ul>
        <div v-if="hasMore" class="px-4 py-4 sm:px-6">
          <Button
            :label="__('Load more', null, 'Encuestas')"
            :loading="loading"
            class="min-h-11 w-full sm:w-auto"
            @click="load(true)"
          />
        </div>
      </div>
    </template>
    <SetupDialog v-model="setupOpen" @saved="onSetupSaved" />
    <SetupDialog
      v-model="serviceSetupOpen"
      kind="service"
      @saved="onServiceSetupSaved"
    />
  </ModuleLayout>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Badge, Button, Dropdown, FormControl } from 'frappe-ui'
import { PageHeader } from '@/components/ui'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'
import SetupDialog from '@/components/encuestas/SetupDialog.vue'
import FormsEncuestasTabs from '@/components/encuestas/FormsEncuestasTabs.vue'
import {
  BUCKETS,
  KINDS,
  PERIODS,
  VIEWS,
  answerOptions,
  askNotice,
  bucketLabel,
  bucketName,
  bucketTheme,
  cardQuery,
  encuestasApi,
  encuestasBoot,
  followUpLabel,
  followUpTheme,
  kindLabel,
  loadEncuestasBoot,
  normalizeBucket,
  normalizeKind,
  normalizePeriod,
  normalizeView,
  periodLabel,
  problemOf,
  recommendationText,
  recordRoute,
  safeReturn,
  satisfactionText,
  scoreLabel,
  serviceAskNotice,
  viewLabel,
} from '@/composables/useEncuestas'
import LucideSettings from '~icons/lucide/settings'
import LucideMessageCircle from '~icons/lucide/message-circle'
import { createListCache } from '@/utils/listCache'
import { useLiveList } from '@/composables/liveList'

// Score chip colors from the shared palette (tokens only).
const SCORE_CLASS = {
  detractor: 'bg-surface-red-2 text-ink-red-8',
  passive: 'bg-surface-amber-2 text-ink-amber-8',
  promoter: 'bg-surface-green-2 text-ink-green-8',
}

const route = useRoute()
const router = useRouter()
const boot = encuestasBoot
const rows = ref([])
const counts = ref({})
const countCap = ref(100)
const hasMore = ref(false)
const loading = ref(false)
const problem = ref(null)
const copied = ref('')
const scroller = ref(null)
const summary = ref(null)
const setupOpen = ref(false)
const serviceSetupOpen = ref(false)
const view = computed(() => normalizeView(route.query.view))
const bucket = computed(() => normalizeBucket(route.query.bucket))
const kind = computed(() => normalizeKind(route.query.kind))
const period = computed(() => normalizePeriod(route.query.periodo))
// Nobody answered either survey in the period: the tiles would only show «—».
const noAnswers = computed(
  () =>
    Boolean(summary.value) &&
    !summary.value.answers &&
    !summary.value.satisfaction?.answers,
)
const mine = computed(() => route.query.mine === '1')
const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
const listPath = computed(() => route.fullPath)
const notice = computed(() =>
  askNotice(boot.value?.ask, boot.value?.capabilities),
)
const serviceNotice = computed(() =>
  serviceAskNotice(boot.value?.service_ask, boot.value?.capabilities),
)
// Both surveys are off and this worker can turn them on: one banner.
const bothOff = computed(
  () =>
    notice.value?.action === 'setup' && serviceNotice.value?.action === 'setup',
)
// «Todas»: every answer, or one question (after buying / after a conversation).
const kindChips = computed(() => [
  { value: '', label: __('All', null, 'Encuestas') },
  ...KINDS.map((k) => ({ value: k.value, label: kindLabel(k.value) })),
])
// Arrived from Conversaciones' «Configurar» (?setup=service&return_to=…): after
// saving, the way back to the conversation the worker was resolving.
const backTo = ref(null)
function goBackTo() {
  const to = backTo.value?.to
  if (!to) return
  if (to.startsWith('/crm/')) router.push(to.replace(/^\/crm(?=\/)/, ''))
  else window.location.assign(to)
}
let ticket = 0
let searchTimer = 0

function countLabel(value) {
  const count = counts.value[value]
  if (count === undefined || value === 'todas') return undefined
  return count > countCap.value ? `${countCap.value}+` : String(count)
}
const entries = computed(() =>
  VIEWS.map((v) => ({
    ...v,
    label: viewLabel(v.value),
    count: countLabel(v.value),
  })),
)
const guard = computed(() =>
  boot.value && !boot.value.enabled
    ? boot.value.reason ||
      __('Ask the owner for access to what customers answered.')
    : '',
)
const subtitle = computed(
  () =>
    ({
      atender: __(
        'Customers who answered 0 to 6 after buying, or 1 to 2 about how we treated them, longest waiting first. Call them before they go elsewhere.',
      ),
      seguimiento: __('Someone is already talking to these customers.'),
      todas: __('Every answer, newest first.'),
    })[view.value],
)
const emptyTitle = computed(() =>
  search.value
    ? __('No answers match')
    : view.value === 'atender'
      ? __('Nobody is waiting')
      : __('Nothing here', null, 'Encuestas'),
)
const emptyBody = computed(() =>
  search.value
    ? __('Try another customer, sale or word.')
    : view.value === 'atender'
      ? __('Unhappy customers show up here as soon as they answer.')
      : __('Answers arrive a few days after each sale, once customers reply.'),
)

function when(value) {
  if (!value) return ''
  const date = new Date(String(value).replace(' ', 'T'))
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
  }).format(date)
}

// The list's and the tiles' last answers paint at once on a visit or a filter
// change; a search is not kept.
const listCache = createListCache('encuestas', () =>
  search.value.trim()
    ? null
    : [view.value, bucket.value, kind.value, mine.value],
)
const summaryCache = createListCache('encuestas-resumen', () => [period.value])
function showPage(page) {
  hasMore.value = page.more
  counts.value = page.counts || {}
  countCap.value = page.count_cap || 100
}
function paintCached() {
  listCache.paint((page) => {
    rows.value = page.rows || []
    showPage(page)
    restoreScroll()
  })
  summaryCache.paint((answer) => (summary.value = answer.summary))
}

// `quiet` (a live refresh): the rows already shown are read again in place,
// and a failed read keeps them.
async function load(more = false, { quiet = false } = {}) {
  const current = ++ticket
  const listAt = more ? null : listCache.key()
  // The painted copy already holds the scroll; the read keeps it.
  const fromCache = quiet || (!more && listCache.showing())
  loading.value = !quiet
  if (!quiet) problem.value = null
  try {
    const page = await encuestasApi('queue', {
      view: view.value,
      bucket_name: bucket.value || null,
      kind: view.value === 'todas' ? kind.value || null : null,
      mine: mine.value ? 1 : 0,
      q: search.value.trim(),
      start: more ? rows.value.length : 0,
      page_length: quiet ? Math.max(30, rows.value.length) : 30,
    })
    if (current !== ticket) return
    rows.value = more ? [...rows.value, ...page.rows] : page.rows
    showPage(page)
    if (!more) listCache.save(listAt, page)
    if (!more && !fromCache) restoreScroll()
    problem.value = null
  } catch (error) {
    if (current === ticket && !quiet) problem.value = problemOf(error)
  } finally {
    if (current === ticket) loading.value = false
  }
}
async function loadSummary({ quiet = false } = {}) {
  const listAt = summaryCache.key()
  try {
    summary.value = await encuestasApi('summary', { days: period.value })
    summaryCache.save(listAt, { summary: summary.value })
  } catch {
    if (!quiet) summary.value = null
  }
}

function update(query) {
  const next = { ...route.query, ...query }
  for (const key of Object.keys(next)) if (!next[key]) delete next[key]
  router.replace({ query: next })
}
function selectView(value) {
  update({ view: normalizeView(value), bucket: '', mine: '', kind: '' })
}

const scrollKey = () => `muelle:encuestas:scroll:${route.fullPath}`
// The page's one scroller is the module's content area around this list.
let pageScroller = null
function findPageScroller() {
  let el = scroller.value?.parentElement
  while (el) {
    const overflow = getComputedStyle(el).overflowY
    if (overflow === 'auto' || overflow === 'scroll') return el
    el = el.parentElement
  }
  return null
}
function rememberScroll() {
  try {
    sessionStorage.setItem(scrollKey(), String(pageScroller?.scrollTop || 0))
  } catch {
    /* convenience only */
  }
}
function restoreScroll() {
  nextTick(() => {
    try {
      const top = Number(sessionStorage.getItem(scrollKey()) || 0)
      if (pageScroller && top) pageScroller.scrollTop = top
    } catch {
      /* convenience only */
    }
  })
}
watch(scroller, (el) => {
  pageScroller?.removeEventListener('scroll', rememberScroll)
  pageScroller = el ? findPageScroller() : null
  pageScroller?.addEventListener('scroll', rememberScroll, { passive: true })
})
onBeforeUnmount(() =>
  pageScroller?.removeEventListener('scroll', rememberScroll),
)

async function onSetupSaved() {
  await loadEncuestasBoot({ refresh: true })
}
async function onServiceSetupSaved() {
  await loadEncuestasBoot({ refresh: true })
  const to = safeReturn(route.query.return_to)
  if (to)
    backTo.value = {
      to,
      label:
        typeof route.query.return_label === 'string'
          ? route.query.return_label.slice(0, 40)
          : __('previous screen'),
    }
  if (route.query.setup) update({ setup: '' })
}
function copyServiceRequest() {
  return copyText(
    __(
      'Please turn on “How did we do?” in Encuestas (Muelle) so customers are asked after we resolve their conversation: {0}',
      [serviceNotice.value?.reason || ''],
    ),
  )
}
async function retryBoot() {
  await loadEncuestasBoot({ refresh: true })
  if (boot.value?.enabled) {
    load()
    loadSummary()
  }
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = __('Request copied. Share it with your manager.')
  } catch {
    copied.value = text
  }
}
function copyRequest() {
  return copyText(
    __(
      'I need access to Encuestas: read permission for Quality Feedback in my company so I can follow up on unhappy customers.',
    ),
  )
}
function copyOwnerRequest() {
  return copyText(
    __(
      'Please turn on the survey in Encuestas (Muelle) so customers are asked after they buy: {0}',
      [notice.value?.reason || ''],
    ),
  )
}

watch(search, (value) => {
  window.clearTimeout(searchTimer)
  searchTimer = window.setTimeout(() => update({ q: value.trim() }), 250)
})
watch(
  () => [
    route.query.view,
    route.query.q,
    route.query.bucket,
    route.query.mine,
    route.query.kind,
  ],
  () => {
    if (route.name !== 'Encuestas' || !boot.value?.enabled) return
    paintCached()
    load()
  },
)
watch(
  () => route.query.periodo,
  () => {
    if (route.name === 'Encuestas' && boot.value?.enabled) loadSummary()
  },
)
// A response that comes in, or a follow-up a teammate closes, shows without a
// reload; a new response is marked for a moment.
const live = useLiveList(
  () => (boot.value?.enabled ? 'Quality Feedback' : ''),
  async () => {
    if (route.name !== 'Encuestas') return
    const before = rows.value.map((row) => row.name)
    await Promise.all([
      load(false, { quiet: true }),
      loadSummary({ quiet: true }),
    ])
    live.mark(
      before,
      rows.value.map((row) => row.name),
    )
  },
)
onMounted(async () => {
  // The last answers show before the boot and the reads even start.
  paintCached()
  await loadEncuestasBoot()
  if (!boot.value?.enabled) return
  load()
  loadSummary()
  // Conversaciones' «Configurar» opens the «¿Cómo te atendimos?» settings directly.
  if (route.query.setup === 'service' && boot.value?.capabilities?.setup)
    serviceSetupOpen.value = true
})
</script>
