<!--
  Redes in one surface: Hoy (what needs this person now, and the days ahead), Calendario,
  Comentarios, Biblioteca and Resultados. The address says which view is on; the branch
  picked is one for all of them. A post opens in the right pane where there is room beside
  the calendar, in a dialog on a narrower desktop and in a sheet on a phone. «+» makes a
  post, the bolt holds everything else. This page owns the data (useSocialCalendar,
  useSocialToday) and the sheets; each view draws itself.
-->
<template>
  <div
    class="flex w-full min-w-0 flex-col bg-surface-base"
    :class="isMobile ? 'min-h-full' : 'relative h-full min-h-0 flex-1'"
    data-testid="redes"
  >
    <AppBar
      v-if="isMobile"
      :context="__('Redes')"
      :title="current.label"
      :scopes="VIEWS"
      :scope="vista"
      :scope-title="__('Redes')"
      :loading="reading"
      @update:scope="go"
    >
      <template #actions>
        <AccionesMenu
          phone
          :groups="actions"
          :subtitle="__('Redes')"
          @pick="act"
        />
      </template>
      <template v-if="shop && several" #active>
        <button
          type="button"
          :class="chipClass(true)"
          :aria-label="__('Quitar el filtro {0}', [shopLabel(shop)])"
          data-testid="shop-chip"
          @click="pickShop('')"
        >
          {{ shopLabel(shop) }}
          <span
            v-if="isManager"
            class="lucide-x -mr-1 size-4 flex-none"
            aria-hidden="true"
          />
        </button>
      </template>
    </AppBar>
    <header
      v-else
      class="flex flex-none flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-2 pt-4"
    >
      <h1 class="title-face text-3xl font-semibold text-ink-gray-9">
        {{ __('Redes') }}
      </h1>
      <div class="w-fit max-w-full">
        <Segmented
          :model-value="vista"
          :options="tabs"
          :label="__('Vistas de Redes')"
          fit="content"
          data-testid="redes-views"
          @update:model-value="go"
        />
      </div>
      <span
        v-if="reading"
        class="lucide-loader-circle size-5 flex-none animate-spin text-ink-gray-7 motion-reduce:animate-none"
        role="status"
        :aria-label="__('Cargando…')"
      />
      <div class="ml-auto flex items-center gap-1">
        <select
          v-if="several"
          :value="shop"
          class="h-10 max-w-52 truncate rounded-full border-0 bg-surface-gray-2 pl-4 pr-9 text-base text-ink-gray-9"
          :aria-label="__('Sucursal')"
          :title="__('Sucursal')"
          data-testid="shop-select"
          @change="pickShop($event.target.value)"
        >
          <option v-if="isManager" value="">
            {{ __('Todas las sucursales') }}
          </option>
          <option v-for="s in shopOptions" :key="s.name" :value="s.name">
            {{ s.shop_name }}
          </option>
        </select>
        <AccionesMenu :groups="actions" @pick="act" />
        <Button
          variant="solid"
          size="lg"
          icon-left="lucide-plus"
          :label="__('Nueva publicación')"
          data-testid="new-post"
          @click="openNewPost()"
        />
      </div>
    </header>

    <div ref="body" :class="isMobile ? '' : 'flex min-h-0 flex-1'">
      <div
        ref="main"
        class="min-w-0 flex-1"
        :class="isMobile ? '' : 'overflow-y-auto'"
      >
        <template v-if="vista === 'hoy' || vista === 'calendario'">
          <TeToca
            v-if="vista === 'hoy' && !roomy"
            v-bind="toca"
            class="pt-1"
            v-on="tocaDoes"
          />
          <CalendarTools
            v-if="vista === 'calendario'"
            v-model:cal-view="calView"
            v-model:statuses="filterStatuses"
            v-model:kinds="filterKinds"
            v-model:families="filterFamilies"
            :label="rangeLabel"
            :counts="filterCounts"
            class="pt-1"
            @shift="shift"
            @today="goToday"
          />
          <div
            v-if="cal.error"
            role="alert"
            class="mx-4 my-2 flex flex-wrap items-center gap-2 rounded-6 bg-surface-red-1 px-4 py-2 text-base text-ink-red-8"
          >
            <span class="flex-1">{{
              __('No se pudo cargar el calendario.')
            }}</span>
            <Button size="lg" :label="__('Reintentar')" @click="cal.reload()" />
          </div>
          <CalendarGrid
            :days="days"
            :posts-by-day="postsByDay"
            :agenda-days="agendaDays"
            :drafts="visibleDrafts"
            :cal-view="vista === 'hoy' ? 'weeks' : calView"
            :season-by-day="seasonByDay"
            :today-key="todayKey"
            :shop-label="branchName"
            :ahead="vista === 'hoy'"
            :opened="composing ? openName : ''"
            @open-new="openNewPost"
            @open-edit="openEditPost"
            @plan="planPost"
            @reschedule="({ post, dayKey }) => reschedulePost(post, dayKey)"
          />
        </template>
        <CommentsPanel
          v-else-if="vista === 'comentarios'"
          :shop="shop"
          :shop-label="branchName"
          @changed="(row) => today.refresh(row.name)"
          @open-post="(name) => openEditPost({ name })"
        />
        <LibraryPanel
          v-else-if="vista === 'biblioteca'"
          :shop="shop"
          :shop-label="branchName"
          :manager="isManager"
          @changed="changed"
          @open-post="(name) => openEditPost({ name })"
          @see-published="seePosts(['Published'])"
        />
        <MetricsPanel v-else :shop="shop" />
      </div>
      <!-- The post takes the place of «Te toca» while it is open. -->
      <aside
        v-show="paneOpen"
        class="min-h-0 flex-none border-l border-outline-gray-1"
        :class="composing ? 'w-[26rem] 2xl:w-[32rem]' : 'w-[22rem]'"
        :aria-label="composing ? __('Publicación') : __('Te toca')"
        data-testid="redes-pane"
      >
        <div
          v-if="roomy && vista === 'hoy'"
          v-show="!composing"
          class="h-full overflow-y-auto pb-6 pt-1"
        >
          <TeToca v-bind="toca" v-on="tocaDoes" />
        </div>
        <SocialComposer
          ref="composerRef"
          :shop="shop"
          :shop-options="shopOptions"
          :is-manager="isManager"
          :channels="channels"
          :off="today.off.value"
          :pane="roomy"
          @reload="changed"
          @decided="onDecided"
          @shown="(on) => (composing = on)"
        />
      </aside>
    </div>

    <Fab
      v-if="isMobile"
      icon="lucide-plus"
      :label="__('Nueva publicación')"
      :items="kindsOfNew"
      @pick="(key) => act({ key })"
    />

    <DraftSheet
      v-if="used.draft"
      v-model:open="sheets.draft"
      :shop="shop"
      :start="draftStart"
      @created="onDrafted"
    />
    <TallerDailySheet
      v-if="used.daily"
      v-model:open="sheets.daily"
      :shop-options="shopOptions"
      :initial-shop="shop"
      @saved="changed"
      @open-post="(name) => openEditPost({ name })"
    />
    <RecurringSheet
      v-if="used.rules"
      v-model:open="sheets.rules"
      :shop-options="shopOptions"
      :start="shop"
    />
    <BranchSheet
      v-if="used.branches"
      v-model:open="sheets.branches"
      :shop-options="shopOptions"
      :start="shop"
    />
    <LinkPageSheet
      v-if="used.enlaces"
      v-model:open="sheets.enlaces"
      :shop="shop"
    />
    <BottomSheet
      v-if="used.meta"
      v-model:open="sheets.meta"
      :title="__('Conexión con Meta')"
    >
      <SocialCaptureHealth :shop="shop" />
    </BottomSheet>
    <PostPlanSheet
      v-if="planned"
      v-model:open="sheets.plan"
      :post="planned"
      :shop-options="shopOptions"
      :duplicate="duplicatePost"
      @move="onMove"
      @duplicated="onDuplicated"
    />
  </div>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call as frappeCall, toast } from 'frappe-ui'
import { useElementSize } from '@vueuse/core'
import {
  AppBar,
  BottomSheet,
  Button,
  Fab,
  Segmented,
  chipClass,
} from '@/components/ui'
import AccionesMenu from '@/components/documentos/AccionesMenu.vue'
import CalendarGrid from '@/components/doco/social/CalendarGrid.vue'
import CalendarTools from '@/components/doco/social/CalendarTools.vue'
import SocialComposer from '@/components/doco/social/SocialComposer.vue'
import TeToca from '@/components/doco/social/TeToca.vue'
import { isMobile } from '@/composables/breakpoint'
import { activeSettingsPage, showSettings } from '@/composables/settings'
import { registerPageShortcuts } from '@/composables/shellKeyboard'
import { useSocialCalendar } from '@/composables/socialCalendar'
import { useDecidePost } from '@/composables/socialDecide'
import { useSocialToday } from '@/composables/socialToday'
import { confirmDialog } from '@/utils/dialogs'
import { errorText } from '@/utils/errorText'

const later = (load) => defineAsyncComponent(load)
const CommentsPanel = later(
  () => import('@/components/doco/social/CommentsPanel.vue'),
)
const LibraryPanel = later(
  () => import('@/components/doco/social/LibraryPanel.vue'),
)
const MetricsPanel = later(
  () => import('@/components/doco/social/MetricsPanel.vue'),
)
const DraftSheet = later(
  () => import('@/components/doco/social/DraftSheet.vue'),
)
const TallerDailySheet = later(
  () => import('@/components/doco/social/TallerDailySheet.vue'),
)
const RecurringSheet = later(
  () => import('@/components/doco/social/RecurringSheet.vue'),
)
const BranchSheet = later(
  () => import('@/components/doco/social/BranchSheet.vue'),
)
const LinkPageSheet = later(
  () => import('@/components/doco/social/LinkPageSheet.vue'),
)
const SocialCaptureHealth = later(
  () => import('@/components/SocialCaptureHealth.vue'),
)
const PostPlanSheet = later(
  () => import('@/components/doco/social/PostPlanSheet.vue'),
)

// ── the view on, from the address ──
const route = useRoute()
const router = useRouter()
const VIEWS = [
  { value: 'hoy', label: __('Hoy'), icon: 'lucide-sun' },
  {
    value: 'calendario',
    label: __('Calendario'),
    icon: 'lucide-calendar-days',
  },
  {
    value: 'comentarios',
    label: __('Comentarios'),
    icon: 'lucide-message-circle',
  },
  { value: 'biblioteca', label: __('Biblioteca'), icon: 'lucide-library' },
  {
    value: 'resultados',
    label: __('Resultados'),
    icon: 'lucide-chart-column',
  },
]
const tabs = computed(() =>
  VIEWS.map(({ value, label }) => ({
    value,
    label,
    count: (value === 'hoy' && today.count.value) || undefined,
  })),
)
const vista = computed(() => route.params.vista || 'hoy')
const current = computed(() => VIEWS.find((view) => view.value === vista.value))
const go = (view) =>
  router.push({
    name: 'Social',
    params: { vista: view === 'hoy' ? '' : view },
  })
// A view starts at its top, whoever scrolls it: this page on a desktop, the frame on a phone.
const main = ref(null)
watch(vista, () => {
  if (main.value) main.value.scrollTop = 0
  const frame = main.value?.closest('.ventas-scroll')
  if (frame) frame.scrollTop = 0
})

// ── the data ──
const sc = useSocialCalendar({
  ahead: computed(() =>
    vista.value === 'hoy' ? (isMobile.value ? 'week' : 'weeks') : '',
  ),
})
const {
  calView,
  rangeLabel,
  days,
  shift,
  goToday,
  todayKey,
  cal,
  postsByDay,
  agendaDays,
  visibleDrafts,
  reschedulePost,
  movePost,
  duplicatePost,
  paintPost,
  seasonByDay,
  filterKinds,
  filterStatuses,
  filterFamilies,
  clearFilters,
  filterCounts,
  channels,
  isManager,
  shopOptions,
  shopLabel,
  shop,
  onShopChange,
} = sc
const today = useSocialToday(shop)
const several = computed(() => shopOptions.value.length > 1)
// A branch is named only while more than one is on screen.
const branchName = computed(() =>
  !shop.value && several.value ? shopLabel : null,
)
const reading = computed(
  () =>
    opening.value ||
    (cal.loading && ['hoy', 'calendario'].includes(vista.value)),
)
function changed() {
  cal.reload()
  today.load()
}
function pickShop(name) {
  // Somebody of one branch among several always has one on.
  if (!name && !isManager.value) return
  shop.value = name
  onShopChange()
}

// ── the right pane ──
const NARROWEST_BESIDE = 900
const body = ref(null)
const { width } = useElementSize(body)
const roomy = computed(() => !isMobile.value && width.value >= NARROWEST_BESIDE)
const composing = ref(false)
const paneOpen = computed(
  () =>
    roomy.value &&
    (composing.value ||
      (vista.value === 'hoy' && (today.count.value > 0 || !today.data.value))),
)

// ── one post ──
const composerRef = ref(null)
const openName = ref('')
const opening = ref(false)
// In the pane the next post is one tap away: what was being written is not lost in silence.
function mayLeave() {
  if (!composerRef.value?.unsaved?.()) return true
  return new Promise((resolve) =>
    confirmDialog({
      title: __('¿Salir sin guardar?'),
      message: __('Se pierde lo que cambiaste en esta publicación.'),
      confirmLabel: __('Salir sin guardar'),
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    }),
  )
}
async function openNewPost(day) {
  if (!(await mayLeave())) return
  openName.value = ''
  composerRef.value?.openNew(day)
}
async function openEditPost(post) {
  if (!(await mayLeave())) return
  openName.value = post.name
  opening.value = true
  try {
    await composerRef.value?.openEdit(post)
  } catch (error) {
    toast.error(errorText(error, __('No se pudo abrir la publicación.')))
  } finally {
    opening.value = false
  }
}

// ?post=SP-… (Hoy, Pendientes, the Agenda, a notice) opens that post, then leaves
// the URL clean so back and a reload do not open it again.
async function followPost() {
  const name = route.query.post
  if (typeof name !== 'string' || !name) return
  const query = { ...route.query }
  delete query.post
  await router.replace({ params: route.params, query }).catch(() => {})
  await nextTick()
  openEditPost({ name })
}
onMounted(followPost)
watch(() => route.query.post, followPost)

// ── «Te toca» ──
const refusals = reactive({})
function onDecided(post) {
  paintPost(post)
  today.paint(post)
}
const { approve, reject } = useDecidePost({
  paint: onDecided,
  asked: (post) => delete refusals[post.name],
  refused: (post, why, said) => {
    refusals[post.name] = why
    said.problem(why)
  },
})
const STATES_OF = {
  fallo: ['Failed', 'Partially Published'],
  aprobar: ['Pending Approval'],
}
function seePosts(statuses) {
  clearFilters()
  filterStatuses.value = statuses
  go('calendario')
}
// One «Te toca» for its two places: over the days on a phone, in the pane beside them.
const toca = computed(() => ({
  groups: today.groups.value,
  count: today.count.value,
  waiting: !today.data.value && !today.problem.value,
  problem: today.problem.value,
  manager: Boolean(today.can.value.manage),
  shopLabel: branchName.value,
  refusals,
}))
const tocaDoes = {
  open: openEditPost,
  'open-new': openNewPost,
  plan: planPost,
  approve,
  reject,
  retry: today.load,
  changed,
  answered(row) {
    today.settle(row.name)
    today.refresh(row.name)
  },
  replaced(row) {
    changed()
    openEditPost(row)
  },
  'see-comments': () => go('comentarios'),
  'see-calendar': (group) => seePosts(STATES_OF[group.key] || []),
}

// ── «Mover a…» and «Duplicar» ──
const planned = ref(null)
function planPost(post) {
  planned.value = post
  sheets.plan = true
}
async function onMove({ post, when }) {
  await movePost(post, when)
  today.load()
}
function onDuplicated(made) {
  today.load()
  if (made.length > 1) {
    toast.success(__('{0} borradores creados, sin fecha', [made.length]))
    return
  }
  const [draft] = made
  toast.success(
    several.value
      ? __('Borrador creado en {0}, sin fecha', [shopLabel(draft.shop)])
      : __('Borrador creado, sin fecha'),
    { action: { label: __('Abrir'), onClick: () => openEditPost(draft) } },
  )
}
registerPageShortcuts(null, [
  { id: 'social.plan', keys: ['m'], description: __('Mover o duplicar') },
  {
    id: 'social.carry',
    keys: ['shift+←', 'shift+→', 'shift+↑', 'shift+↓'],
    description: __('Llevar la publicación a otro día'),
  },
])

// ── «+» and the bolt ──
// A sheet loads on its first opening and stays, so closing it can be seen.
const sheets = reactive({
  draft: false,
  daily: false,
  rules: false,
  branches: false,
  enlaces: false,
  meta: false,
  plan: false,
})
const used = reactive({})
watch(sheets, (now) => {
  for (const key of Object.keys(now)) used[key] ||= now[key]
})
const draftStart = ref('post')
const row = (key, icon, label, more) => ({
  key,
  icon,
  label,
  allowed: true,
  ...more,
})

// What the server writes by itself is a manager's to ask for.
const written = computed(() =>
  isManager.value
    ? [
        row('ia', 'lucide-sparkles', __('Escribirla con IA')),
        row('catalogo', 'lucide-images', __('Con fotos del catálogo')),
        ...(several.value
          ? [row('todas', 'lucide-store', __('Un borrador para cada sucursal'))]
          : []),
      ]
    : [],
)
const kindsOfNew = computed(() => [
  row('nueva', 'lucide-pencil', __('Nueva publicación')),
  ...written.value,
])
const actions = computed(() =>
  [
    {
      key: 'crear',
      title: __('Crear'),
      // On a phone they are in «+».
      items: isMobile.value ? [] : written.value,
    },
    {
      key: 'ver',
      title: __('Sucursal'),
      items:
        isMobile.value && several.value
          ? [
              row(
                'sucursal',
                'lucide-store',
                shop.value ? shopLabel(shop.value) : __('Todas las sucursales'),
                {
                  options: [
                    ...(isManager.value
                      ? [{ value: '', label: __('Todas las sucursales') }]
                      : []),
                    ...shopOptions.value.map((s) => ({
                      value: s.name,
                      label: s.shop_name,
                    })),
                  ].map((o) => ({ ...o, selected: o.value === shop.value })),
                },
              ),
            ]
          : [],
    },
    {
      key: 'comentarios',
      title: __('Comentarios'),
      items: [
        row('consulta', 'lucide-message-square', __('Anotar una consulta')),
        row('meta', 'lucide-plug', __('Conexión con Meta')),
      ],
    },
    {
      key: 'configurar',
      title: __('Configurar'),
      items: isManager.value
        ? [
            row('repiten', 'lucide-repeat', __('Publicaciones que se repiten')),
            row('diaria', 'lucide-wrench', __('Publicación diaria del taller')),
            row('sucursales', 'lucide-users', __('Sucursales y quién publica')),
            row('enlaces', 'lucide-link', __('Página de enlaces')),
            ...(today.can.value.set_up
              ? [row('ajustes', 'lucide-settings', __('Ajustes de Redes'))]
              : []),
          ]
        : [],
    },
  ].filter((group) => group.items.length),
)
const ACTS = {
  nueva: () => openNewPost(),
  ia: () => openDraft('post'),
  catalogo: () => openDraft('catalog'),
  todas: draftForAll,
  sucursal: ({ value }) => pickShop(value || ''),
  consulta: () => router.push('/inquiries?capture=1'),
  meta: () => (sheets.meta = true),
  repiten: () => (sheets.rules = true),
  diaria: () => (sheets.daily = true),
  sucursales: () => (sheets.branches = true),
  enlaces: () => (sheets.enlaces = true),
  ajustes: () => {
    activeSettingsPage.value = __('Social (redes)')
    showSettings.value = true
  },
}
const act = (action) => ACTS[action.key]?.(action)

function openDraft(start) {
  draftStart.value = start
  sheets.draft = true
}
function onDrafted(made) {
  sheets.draft = false
  changed()
  toast.success(
    made.names?.length > 1
      ? __('{0} borradores creados', [made.names.length])
      : __('Borrador creado'),
  )
  openEditPost({ name: made.name })
}
let drafting = false
async function draftForAll() {
  if (drafting) return
  drafting = true
  toast.info(__('Escribiendo un borrador para cada sucursal…'))
  try {
    const made = await frappeCall('doco_marketing.api.social.bulk_draft', {
      signal: 'new_arrivals',
      channels: JSON.stringify(['FB Feed']),
    })
    const n = (made.drafted || []).length
    if (n)
      toast.success(
        n === 1
          ? __('1 borrador por aprobar')
          : __('{0} borradores por aprobar', [n]),
      )
    if ((made.skipped || []).length)
      toast.info(
        __('Sin productos o sin texto para {0}', [
          made.skipped.map(shopLabel).join(', '),
        ]),
      )
    changed()
  } catch (error) {
    toast.error(errorText(error, __('No se pudieron escribir los borradores')))
  } finally {
    drafting = false
  }
}
</script>
