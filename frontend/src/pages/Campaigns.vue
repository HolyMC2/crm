<!--
  Campaigns list — FCRM redesign (handoff §5.5). Marketing automation surface,
  net-new (no upstream equivalent). Data via doco_marketing.api.campaigns.list_campaigns.
-->
<template>
  <div class="flex min-h-0 w-full flex-1 flex-col bg-surface-base">
    <!-- toolbar: title, mode toggle and type chips wrap on phones instead of
         forcing a 700px row; the actions drop to their own line when needed -->
    <div
      class="flex min-h-13 flex-none flex-wrap items-center justify-between gap-2 border-b border-outline-gray-1 px-5 py-2"
    >
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <span class="text-[0.9375rem] font-bold text-ink-gray-9">{{
          modeLabel
        }}</span>
        <span
          class="rounded-full bg-surface-gray-2 px-[9px] py-0.5 text-[0.71875rem] font-semibold text-ink-gray-6"
        >
          {{ rows.length }}
        </span>
        <!-- Campañas | Cadencias mode toggle (spec 4.2 completion) -->
        <div
          class="ml-1 flex items-center gap-0.5 rounded-full bg-surface-gray-2 p-0.5"
        >
          <button
            v-for="m in modeTabs"
            :key="m.key"
            class="press rounded-full px-3 py-[4px] text-[0.75rem] font-semibold"
            :class="
              mode === m.key
                ? 'bg-surface-base text-ink-gray-9 shadow-sm'
                : 'text-ink-gray-6'
            "
            :aria-pressed="mode === m.key"
            @click="setMode(m.key)"
          >
            {{ m.label }}
          </button>
        </div>
        <template v-if="mode === 'campaigns'">
          <div class="mx-1 h-4.5 w-px bg-outline-gray-2" />
          <button
            v-for="t in typeTabs"
            :key="t.key"
            class="rounded-full px-3 py-[5px] text-[0.75rem] font-semibold"
            :class="
              typeFilter === t.key
                ? 'bg-surface-gray-3 text-ink-gray-9'
                : 'bg-surface-gray-2 text-ink-gray-6'
            "
            :aria-pressed="typeFilter === t.key"
            @click="setType(t.key)"
          >
            {{ t.label }}
          </button>
        </template>
      </div>
      <div class="flex items-center gap-2">
        <button
          v-if="mode === 'campaigns'"
          class="rounded-6 border border-outline-gray-2 px-3 py-[7px] text-[0.78125rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
          @click="$router.push('/chatflows')"
        >
          🤖 {{ __('Flujos de bot') }}
        </button>
        <button
          v-if="mode === 'campaigns'"
          class="rounded-6 px-3.5 py-[7px] text-[0.78125rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]"
          @click="showNew = true"
        >
          + {{ __('Nueva campaña') }}
        </button>
        <button
          v-else
          class="rounded-6 px-3.5 py-[7px] text-[0.78125rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
          :disabled="creatingCadence"
          @click="createCadence"
        >
          + {{ creatingCadence ? __('Creando…') : __('Cadencia') }}
        </button>
      </div>
    </div>

    <!-- table header -->
    <div
      class="grid flex-none items-center border-b border-outline-gray-1 bg-surface-gray-1 px-5 text-[0.65625rem] font-semibold uppercase tracking-[.07em] text-ink-gray-6"
      :style="`grid-template-columns:${GRID};height:34px`"
    >
      <div>{{ mode === 'cadences' ? __('Cadencia') : __('Campaña') }}</div>
      <div v-if="!isMobile">{{ __('Tipo') }}</div>
      <div>{{ __('Estado') }}</div>
      <template v-if="!isMobile">
        <div v-if="mode === 'campaigns'">{{ __('Inscritos') }}</div>
        <div>{{ __('Apertura') }}</div>
        <div>{{ __('Clics') }}</div>
      </template>
      <div />
    </div>

    <!-- rows -->
    <div class="scb min-h-0 flex-1 overflow-y-auto">
      <div
        v-if="campaigns.loading && !rows.length"
        class="py-10 text-center text-xs text-ink-gray-4"
      >
        {{ __('Cargando…') }}
      </div>
      <div
        v-else-if="!rows.length"
        class="py-10 text-center text-xs text-ink-gray-4"
      >
        {{ emptyLabel }}
      </div>

      <div
        v-for="c in rows"
        :key="c.name"
        role="button"
        tabindex="0"
        class="grid cursor-pointer items-center border-b border-outline-gray-1 px-5 hover:bg-surface-gray-2"
        :style="`grid-template-columns:${GRID};min-height:54px`"
        @click="$router.push(`/campaigns/${c.name}`)"
        @keydown.enter.self="$router.push(`/campaigns/${c.name}`)"
      >
        <div class="min-w-0">
          <div class="truncate text-[0.8125rem] font-semibold text-ink-gray-9">
            {{ c.title }}
          </div>
          <div class="truncate text-[0.6875rem] text-ink-gray-4">
            <!-- phone: the type rides in the subtitle; its column and the metrics live on the detail page -->
            <span v-if="isMobile">{{ typeLabel(c.type) }} · </span
            >{{ mode === 'cadences' ? c.name : c.audience || c.name }}
          </div>
        </div>
        <div v-if="!isMobile">
          <span
            class="rounded-5 px-2 py-[3px] text-[0.6875rem] font-semibold"
            :class="typeChip(c.type)"
            >{{ typeLabel(c.type) }}</span
          >
        </div>
        <div>
          <span
            class="rounded-5 px-2 py-[3px] text-[0.6875rem] font-semibold"
            :class="statusChip(c.status)"
            >{{ campaignState(c.status) }}</span
          >
        </div>
        <template v-if="!isMobile">
          <div
            v-if="mode === 'campaigns'"
            class="text-[0.8125rem] font-semibold text-ink-gray-8"
          >
            {{ c.enrolled_count || 0 }}
          </div>
          <div><Bar :pct="c.open_rate" color="var(--muelle-accent)" /></div>
          <div><Bar :pct="c.click_rate" color="#2f6fed" /></div>
        </template>
        <Dropdown :options="rowMenu(c)" @click.stop>
          <button
            class="text-[0.875rem] text-ink-gray-4"
            :aria-label="__('Más acciones')"
            @click.stop
          >
            ···
          </button>
        </Dropdown>
      </div>
    </div>

    <!-- new campaign dialog -->
    <Dialog v-model="showNew" :title="__('Nueva campaña')">
      <template #default>
        <div class="flex flex-col gap-3">
          <FormControl
            v-model="form.title"
            :label="__('Título')"
            :placeholder="__('Reactivación clientes')"
          />
          <FormControl
            v-model="form.type"
            type="select"
            :label="__('Tipo')"
            :options="[
              { label: 'WhatsApp', value: 'whatsapp' },
              { label: 'Email', value: 'email' },
              { label: 'SMS', value: 'sms' },
              { label: 'Automatización', value: 'automation' },
            ]"
          />
        </div>
      </template>
      <template #actions>
        <Button
          variant="solid"
          :loading="creating"
          :disabled="!form.title.trim()"
          @click="createCampaign"
        >
          {{ __('Crear') }}
        </Button>
      </template>
    </Dialog>
  </div>
</template>

<script setup>
import { computed, h, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  Dropdown,
  Dialog,
  Button,
  FormControl,
  createResource,
  call as frappeCall,
  toast,
} from 'frappe-ui'
import { confirmDialog } from '@/utils/dialogs'
import { buildCadenceScaffold } from '@/utils/cadenceScaffold'
import { isMobile } from '@/composables/breakpoint'
import { campaignState } from '@/utils/marketingWords'

// Cadences drop the «Inscritos» (enrolled) column — they are 1:1, enrolled from
// the deal header, so an audience-size count is meaningless for them.
const GRID_CAMPAIGNS = '1fr 120px 110px 90px 130px 130px 26px'
const GRID_CADENCES = '1fr 120px 110px 130px 130px 26px'
// phone: name + status + menu; the fixed desktop tracks (606px) widened the page
const GRID_PHONE = 'minmax(0,1fr) 104px 26px'
const router = useRouter()

const mode = ref('campaigns') // 'campaigns' | 'cadences'
const modeTabs = [
  { key: 'campaigns', label: __('Campañas') },
  { key: 'cadences', label: __('Cadencias') },
]
const modeLabel = computed(() =>
  mode.value === 'cadences' ? __('Cadencias') : __('Campañas'),
)
const emptyLabel = computed(() =>
  mode.value === 'cadences' ? __('Sin cadencias') : __('Sin campañas'),
)
const GRID = computed(() =>
  isMobile.value
    ? GRID_PHONE
    : mode.value === 'cadences'
      ? GRID_CADENCES
      : GRID_CAMPAIGNS,
)

const typeFilter = ref(null)
const typeTabs = [
  { key: null, label: __('Todas') },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'email', label: 'Email' },
  { key: 'sms', label: 'SMS' },
  { key: 'automation', label: __('Automatización') },
]

const campaigns = createResource({
  url: 'doco_marketing.api.campaigns.list_campaigns',
  params: {},
  auto: true,
})
const rows = computed(() => campaigns.data || [])

// Compose the list params from the active mode + (campaigns-only) type filter.
function reloadList() {
  const params = {}
  if (mode.value === 'cadences') params.cadences = 1
  else if (typeFilter.value) params.type = typeFilter.value
  campaigns.submit(params)
}
function setMode(key) {
  if (mode.value === key) return
  mode.value = key
  reloadList()
}
function setType(key) {
  typeFilter.value = key
  reloadList()
}

const TYPE_META = {
  whatsapp: ['WhatsApp', 'var(--muelle-accent)', 'var(--muelle-accent-soft)'],
  email: ['Email', '#2f6fed', '#eaf1fe'],
  sms: ['SMS', '#7b3fa0', '#f3e9fb'],
  automation: ['Auto', '#b9790a', '#fdf6e9'],
}
function typeLabel(t) {
  return TYPE_META[t]?.[0] || t
}
// native subtle Badge pairings (theme-aware) — bound via :class
const TYPE_CHIP = {
  whatsapp: 'text-ink-green-8 bg-surface-green-2',
  email: 'text-ink-blue-9 bg-surface-blue-1',
  sms: 'text-ink-violet-8 bg-surface-violet-2',
  automation: 'text-ink-amber-9 bg-surface-amber-1',
}
function typeChip(t) {
  return TYPE_CHIP[t] || 'text-ink-gray-6 bg-surface-gray-2'
}
const STATUS_CHIP = {
  Active: 'text-ink-green-8 bg-surface-green-2',
  Paused: 'text-ink-amber-9 bg-surface-amber-1',
  Draft: 'text-ink-gray-6 bg-surface-gray-2',
  Completed: 'text-ink-blue-9 bg-surface-blue-1',
}
function statusChip(s) {
  return STATUS_CHIP[s] || 'text-ink-gray-6 bg-surface-gray-2'
}

const Bar = (props) =>
  h('div', { class: 'flex items-center gap-1.5' }, [
    h(
      'div',
      { class: 'h-1.5 rounded-1 bg-surface-gray-3', style: 'width:54px' },
      [
        h('div', {
          class: 'h-full rounded-1',
          style: `width:${Math.min(100, props.pct || 0)}%;background:${props.color}`,
        }),
      ],
    ),
    h(
      'span',
      { class: 'text-[0.6875rem] text-ink-gray-5' },
      `${props.pct || 0}%`,
    ),
  ])
Bar.props = ['pct', 'color']

function rowMenu(c) {
  const items = [
    { label: __('Abrir'), onClick: () => router.push(`/campaigns/${c.name}`) },
  ]
  // status-aware: Draft→Activar, Active→Pausar, Paused→Reanudar (Completed: none)
  if (c.status === 'Active')
    items.push({
      label: __('Pausar'),
      onClick: () => setStatus(c.name, 'Paused'),
    })
  else if (c.status === 'Paused')
    items.push({
      label: __('Reanudar'),
      onClick: () => setStatus(c.name, 'Active'),
    })
  else if (c.status === 'Draft')
    items.push({
      label: __('Activar'),
      onClick: () => setStatus(c.name, 'Active'),
    })
  items.push({ label: __('Eliminar'), onClick: () => deleteCampaign(c.name) })
  return items
}
async function setStatus(name, status) {
  await frappeCall('doco_marketing.api.campaigns.set_status', { name, status })
  toast.success(__('Estado actualizado'))
  campaigns.reload()
}
function deleteCampaign(name) {
  confirmDialog({
    title: __('Eliminar campaña'),
    message: __('¿Eliminar esta campaña?'),
    confirmLabel: __('Eliminar'),
    onConfirm: async () => {
      await frappeCall('frappe.client.delete', {
        doctype: 'CRM Campaign',
        name,
      })
      toast.success(__('Campaña eliminada'))
      campaigns.reload()
    },
  })
}

// new campaign
const showNew = ref(false)
const creating = ref(false)
const form = ref({ title: '', type: 'whatsapp' })
async function createCampaign() {
  if (!form.value.title.trim() || creating.value) return
  creating.value = true
  try {
    const res = await frappeCall('doco_marketing.api.campaigns.save_campaign', {
      payload: JSON.stringify({
        title: form.value.title.trim(),
        type: form.value.type,
        status: 'Draft',
      }),
    })
    showNew.value = false
    form.value = { title: '', type: 'whatsapp' }
    router.push(`/campaigns/${res.name}`)
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo crear'))
  } finally {
    creating.value = false
  }
}

// new cadence — a Draft campaign flagged is_cadence=1 with a día-1/3/7 scaffold
// (wait+send pairs, blank template slots). Opens straight in the editor so the
// operator fills templates then activates; no dialog needed (title/type fixed).
const creatingCadence = ref(false)
async function createCadence() {
  if (creatingCadence.value) return
  creatingCadence.value = true
  try {
    const res = await frappeCall('doco_marketing.api.campaigns.save_campaign', {
      payload: JSON.stringify({
        title: __('Cadencia de seguimiento'),
        type: 'whatsapp',
        status: 'Draft',
        is_cadence: 1,
        enrollment_trigger: 'manual',
        steps: buildCadenceScaffold(),
      }),
    })
    router.push(`/campaigns/${res.name}`)
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo crear la cadencia'))
  } finally {
    creatingCadence.value = false
  }
}
</script>
