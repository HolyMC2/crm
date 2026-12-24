<!--
  MetricsPanel — «Resultados» of Redes: the posts of a period with their numbers,
  who wrote from each and how many bought, the branches, the followers and the
  best hours. The server (doco_marketing.api.social_reports.get_results) counts
  everything and decides who receives amounts: with no `money` in its answer the
  screen has no word about money.
-->
<template>
  <div class="min-h-full shrink-0 grow bg-surface-base pb-6">
    <div class="flex items-center gap-1 pr-2 pt-2">
      <FilterChips
        class="min-w-0 flex-1"
        :model-value="state.period"
        :chips="periodChips"
        :deselectable="false"
        :label="__('Periodo')"
        data-testid="results-period"
        @update:model-value="pickPeriod"
      />
      <span
        v-if="loading"
        class="lucide-loader-circle size-5 flex-none animate-spin text-ink-gray-5"
        role="status"
        :aria-label="__('Cargando…')"
      />
      <button
        type="button"
        class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 disabled:opacity-40"
        :disabled="!board?.posts?.length"
        :aria-label="__('Compartir resultados')"
        :title="__('Compartir resultados')"
        data-testid="results-share"
        @click="sharing = true"
      >
        <span class="lucide-share-2 size-5" aria-hidden="true" />
      </button>
    </div>

    <ExpandTransition>
      <div
        v-if="state.period === 'fechas'"
        class="flex flex-wrap gap-2 px-4 pb-2"
      >
        <label
          v-for="end in ENDS"
          :key="end.key"
          class="flex min-w-36 flex-1 flex-col rounded-6 bg-surface-gray-4 px-4 py-1.5 focus-within:ring-2 focus-within:ring-[var(--muelle-accent)] sm:max-w-52"
        >
          <span
            class="text-xs font-medium text-[var(--muelle-on-surface-variant)]"
            >{{ end.label() }}</span
          >
          <input
            v-model.lazy="state[end.key]"
            type="date"
            class="w-full border-0 bg-transparent p-0 text-base text-ink-gray-9 focus:ring-0"
            :data-testid="`results-${end.key}`"
          />
        </label>
      </div>
    </ExpandTransition>

    <EmptyState
      v-if="problem"
      state="error"
      :title="problem"
      :action="__('Volver a intentar')"
      @action="load"
    />
    <EmptyState v-else-if="!board" state="loading" />

    <div
      v-else
      class="space-y-4 px-4 pt-1 transition-opacity"
      :class="loading ? 'opacity-60' : ''"
    >
      <!-- Two per row on the narrowest phone too: one would push the list off it. -->
      <div
        v-if="posts.length"
        class="grid grid-cols-2 gap-2 large-text:grid-cols-1 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none"
      >
        <KpiTile
          v-for="tile in tiles"
          :key="tile.key"
          :label="tile.label"
          :value="tile.value"
          :pressed="order === tile.order"
          :class="tile.key === 'sold' ? 'col-span-full sm:col-auto' : ''"
          :data-testid="`results-kpi-${tile.key}`"
          @click="sortBy(tile.order)"
        />
      </div>

      <div
        v-if="posts.length"
        class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-7 bg-surface-gray-1 px-4 py-2"
        data-testid="results-rule"
      >
        <p class="min-w-56 flex-1 text-sm text-ink-gray-7">
          {{
            __(
              'Cuentan las facturas y tickets, sin lo devuelto, de quien escribió con el enlace de WhatsApp de la publicación y compró en los {0} días siguientes. Si escribió por varias, cuenta la última.',
              [board.days],
            )
          }}
          <span v-if="board.total.unseen" class="block text-ink-gray-9">{{
            board.total.unseen === 1
              ? __('Falta el importe de 1 venta que tu cuenta no puede abrir.')
              : __(
                  'Faltan los importes de {0} ventas que tu cuenta no puede abrir.',
                  [board.total.unseen],
                )
          }}</span>
        </p>
        <div
          role="group"
          class="flex flex-none gap-2"
          :aria-label="__('Días para que una compra cuente')"
        >
          <button
            v-for="days in board.windows"
            :key="days"
            type="button"
            :class="chipClass(state.days === days)"
            :aria-pressed="String(state.days === days)"
            :data-testid="`results-days-${days}`"
            @click="state.days = days"
          >
            {{ __('{0} días', [days]) }}
          </button>
        </div>
      </div>

      <LinkPageResults :query="query" />

      <Segmented
        v-model="view"
        class="sm:max-w-2xl"
        fit="content"
        :label="__('Resultados')"
        :options="views"
        data-testid="results-views"
      />

      <ResultsList
        v-if="view === 'posts' && posts.length"
        :rows="shown"
        :money="board.money"
        :metric="order"
        @open="(row) => (open = row)"
      />
      <EmptyState
        v-else-if="view === 'posts'"
        :title="__('Sin publicaciones en este periodo')"
        :action="state.period === '7' ? __('Ver 30 días') : ''"
        @action="pickPeriod('30')"
      />
      <ResultsList
        v-else-if="view === 'branches'"
        branches
        :rows="branches"
        :money="board.money"
        :metric="order"
      />
      <FollowersTrend
        v-else-if="view === 'followers'"
        :series="board.followers"
      />
      <SocialHeatmap v-else :shop="shop || null" />

      <Button
        v-if="view === 'posts' && posts.length > shown.length"
        class="min-h-11 w-full sm:w-auto"
        :label="__('Ver más publicaciones')"
        data-testid="results-more"
        @click="limit += PAGE"
      />
      <p
        v-if="view === 'posts' && board.capped"
        class="text-sm text-ink-gray-6"
      >
        {{
          __(
            'Son las {0} más recientes. Elige un periodo más corto para ver las demás.',
            [countText(board.posts.length)],
          )
        }}
      </p>
    </div>

    <PostResultSheet
      v-if="opened"
      :open="!!open"
      :post="open || last"
      :money="!!board?.money"
      @update:open="(on) => on || (open = null)"
    />
    <ShareResultsSheet
      v-if="shared"
      v-model:open="sharing"
      :query="query"
      :money="!!board?.money"
      :branches="(board?.branches || []).length > 1"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, toRef, watch } from 'vue'
import {
  Button,
  EmptyState,
  ExpandTransition,
  FilterChips,
  KpiTile,
  Segmented,
  chipClass,
} from '@/components/ui'
import FollowersTrend from '@/components/doco/social/FollowersTrend.vue'
import LinkPageResults from '@/components/doco/social/LinkPageResults.vue'
import ResultsList from '@/components/doco/social/ResultsList.vue'
import SocialHeatmap from '@/components/doco/social/SocialHeatmap.vue'
import {
  PERIODS,
  countText,
  orderBy,
  soldText,
  useSocialResults,
} from '@/composables/socialResults'
import { formatCurrency } from '@/utils/tenantFormat'

const PostResultSheet = defineAsyncComponent(
  () => import('@/components/doco/social/PostResultSheet.vue'),
)
const ShareResultsSheet = defineAsyncComponent(
  () => import('@/components/doco/social/ShareResultsSheet.vue'),
)

const props = defineProps({
  // The branch of the page's own picker; '' = every branch the person sees.
  shop: { type: String, default: '' },
})

const PAGE = 50
const ENDS = [
  { key: 'start', label: () => __('Desde') },
  { key: 'end', label: () => __('Hasta') },
]

const { state, board, loading, problem, query, load, pickPeriod } =
  useSocialResults(toRef(props, 'shop'))

const periodChips = computed(() =>
  PERIODS.map((value) => ({
    value,
    label: {
      7: __('7 días'),
      30: __('30 días'),
      mes: __('Este mes'),
      mes_anterior: __('Mes pasado'),
      fechas: __('Fechas'),
    }[value],
  })),
)

// A tile has no room for cents; the lists and the file keep them.
const wholeMoney = (amount, currency) =>
  formatCurrency(amount, currency, { decimals: 0 })
const total = computed(() => board.value?.total || {})
const tiles = computed(() => [
  {
    key: 'reach',
    order: 'reach',
    label: __('Alcance'),
    value: countText(total.value.reach),
  },
  {
    key: 'engagement',
    order: 'engagement',
    label: __('Interacciones'),
    value: countText(total.value.engagement),
  },
  {
    key: 'wrote',
    order: 'wrote',
    label: __('Escribieron'),
    value: countText(total.value.wrote),
  },
  {
    key: 'sales',
    order: 'sales',
    label: __('Ventas'),
    value: countText(total.value.sales),
  },
  ...(board.value?.money
    ? [
        {
          key: 'sold',
          order: 'sold',
          label: __('Vendido'),
          value: soldText(total.value, wholeMoney),
        },
      ]
    : []),
])

// A tile orders the lists by its number; pressed again, the newest come first.
const order = ref('')
const posts = computed(() => orderBy(board.value?.posts, order.value))
const branches = computed(() => orderBy(board.value?.branches, order.value))
const limit = ref(PAGE)
const shown = computed(() => posts.value.slice(0, limit.value))
watch(query, () => (limit.value = PAGE))
function sortBy(key) {
  order.value = order.value === key ? '' : key
  limit.value = PAGE
}

const view = ref('posts')
const views = computed(() => [
  { value: 'posts', label: __('Publicaciones'), count: posts.value.length },
  ...(branches.value.length > 1
    ? [
        {
          value: 'branches',
          label: __('Sucursales'),
          count: branches.value.length,
        },
      ]
    : []),
  ...(board.value?.followers?.length
    ? [{ value: 'followers', label: __('Seguidores') }]
    : []),
  { value: 'hours', label: __('Mejores horas') },
])
watch(views, (list) => {
  if (!list.some((v) => v.value === view.value)) view.value = 'posts'
})

// The sheet keeps the last post while it slides away.
const open = ref(null)
const last = ref(null)
const opened = ref(false)
watch(open, (post) => {
  if (!post) return
  last.value = post
  opened.value = true
})
const sharing = ref(false)
const shared = ref(false)
watch(sharing, (on) => (shared.value ||= on))
</script>
