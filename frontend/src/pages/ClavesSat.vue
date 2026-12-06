<template>
  <!-- «Claves SAT»: the SAT product or service key of each product group
       (clavesSat.js over erpnext_mexico_compliance fiscal.claves_sat). A
       product without its own key is invoiced with its group's, so the key
       goes once per group. Each row shows the group's key, the one it
       inherits or the suggested one; ✓ takes the suggestion, the pencil
       opens the catalog, and one «Aplicar» sets every pick at once. -->
  <div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-claves-sat>
    <AppBar
      v-if="isPhone"
      v-model:search="query"
      v-model:search-open="searchOpen"
      back
      :back-label="__('Back')"
      :title="__('SAT keys', null, CTX)"
      :bell="false"
      searchable
      :search-label="__('Search a group', null, CTX)"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-3xl space-y-4 px-4 pb-28 pt-3 lg:px-6">
        <h1
          v-if="!isPhone"
          class="title-face text-2xl font-semibold text-ink-gray-9"
        >
          {{ __('SAT keys', null, CTX) }}
        </h1>
        <input
          v-if="!isPhone"
          v-model="query"
          type="search"
          class="ui-focus h-11 w-full max-w-xl rounded-full border-0 bg-surface-gray-2 px-4 text-base text-ink-gray-9"
          :placeholder="__('Search a group', null, CTX)"
          :aria-label="__('Search a group', null, CTX)"
          data-claves-buscar
        />

        <p
          v-if="problem"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          {{ problem }}
          <Button
            v-if="!data"
            class="ml-2 min-h-11"
            :label="__('Retry')"
            @click="load"
          />
        </p>

        <div v-if="!data && !problem" role="status" class="space-y-3">
          <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <EmptyState
          v-else-if="data && !data.disponible"
          state="error"
          :title="__('SAT keys by group are not ready yet', null, CTX)"
          :message="
            __('The system needs an update. Ask support for it.', null, CTX)
          "
        />

        <template v-else-if="data">
          <section data-claves-cobertura>
            <p class="text-sm text-ink-gray-7">
              <span class="num font-semibold text-ink-gray-9">{{
                cover.done.toLocaleString()
              }}</span>
              {{
                __(
                  'of {0} products have their key',
                  [cover.total.toLocaleString()],
                  CTX,
                )
              }}
            </p>
            <div
              class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-gray-2"
              aria-hidden="true"
            >
              <div
                class="h-full rounded-full bg-[var(--muelle-accent)] transition-[width] duration-300 motion-reduce:transition-none"
                :style="{ width: `${Math.round(cover.share * 100)}%` }"
              />
            </div>
            <p
              v-if="data.sin_grupo"
              class="mt-2 text-sm text-ink-gray-7"
              data-claves-sin-grupo
            >
              {{
                __(
                  '{0} products have no group: their key goes in each product.',
                  [data.sin_grupo.toLocaleString()],
                  CTX,
                )
              }}
            </p>
          </section>

          <div class="flex flex-wrap items-center gap-2">
            <ChipGroup
              v-model="view"
              :options="viewOptions"
              :clear-value="''"
              testid="claves-vista"
            />
            <Button
              v-if="canChange && sure.length"
              class="ml-auto min-h-11 sm:min-h-8"
              :label="__('Accept {0} suggested', [sure.length], CTX)"
              data-claves-aceptar-todas
              @click="acceptSure"
            />
          </div>

          <p
            v-if="!canChange"
            class="flex items-start gap-2 rounded-7 bg-surface-gray-2 p-3 text-sm text-ink-gray-7"
            data-claves-solo-lectura
          >
            <span
              class="lucide-lock mt-0.5 size-4 flex-none"
              aria-hidden="true"
            />
            {{
              __('Only who manages the products changes the keys.', null, CTX)
            }}
          </p>

          <EmptyState
            v-if="!rows.length"
            :title="
              query.trim()
                ? __('No group matches «{0}»', [query.trim()], CTX)
                : __('Every group has its key', null, CTX)
            "
          />
          <ListGroup v-else tag="ul" data-claves-grupos>
            <li
              v-for="row in rows"
              :key="row.grupo"
              class="flex items-center gap-2 py-2 pl-4 pr-2"
              :class="
                row.grupo in picks
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : ''
              "
              :data-claves-grupo="row.grupo"
            >
              <div class="min-w-0 flex-1">
                <p class="truncate text-base font-medium text-ink-gray-9">
                  {{ row.grupo }}
                </p>
                <p class="truncate text-sm text-ink-gray-7">
                  {{ subtitle(row) }}
                </p>
                <p
                  class="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm"
                  data-claves-clave
                >
                  <StatusChip
                    :label="keyChip(row).label"
                    :tone="keyChip(row).tone"
                  />
                  <span
                    v-if="rowKey(row, picks).clave"
                    class="min-w-0 truncate text-ink-gray-8"
                  >
                    <span class="num">{{ rowKey(row, picks).clave }}</span>
                    {{ rowKey(row, picks).descripcion }}
                  </span>
                </p>
              </div>
              <template v-if="canChange">
                <button
                  v-if="row.grupo in picks"
                  type="button"
                  class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:text-ink-gray-9"
                  :aria-label="__('Drop the change', null, CTX)"
                  :title="__('Drop the change', null, CTX)"
                  data-claves-deshacer
                  @click="picks = withoutPick(picks, row.grupo)"
                >
                  <span class="lucide-x size-4" aria-hidden="true" />
                </button>
                <button
                  v-else-if="rowKey(row, picks).kind === 'sugerida'"
                  type="button"
                  class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:text-ink-gray-9"
                  :aria-label="__('Accept the suggested key', null, CTX)"
                  :title="__('Accept the suggested key', null, CTX)"
                  data-claves-aceptar
                  @click="picks = withSuggestions(picks, [row])"
                >
                  <span class="lucide-check size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:text-ink-gray-9"
                  :aria-label="__('Change the key of {0}', [row.grupo], CTX)"
                  :title="__('Change the key of {0}', [row.grupo], CTX)"
                  data-claves-cambiar
                  @click="openSheet(row)"
                >
                  <span class="lucide-pencil size-4" aria-hidden="true" />
                </button>
              </template>
            </li>
          </ListGroup>
        </template>
      </div>
    </div>

    <BottomSheet
      v-if="sheetRow"
      v-model:open="sheetOpen"
      :title="__('Key of {0}', [sheetRow.grupo], CTX)"
      flush
      @closed="sheetRow = null"
    >
      <template #header>
        <div class="px-4 pb-2">
          <input
            v-model="catalogQuery"
            type="search"
            data-autofocus
            class="ui-focus h-11 w-full rounded-full border-0 bg-surface-gray-4 px-4 text-base text-ink-gray-9"
            :placeholder="__('Search by words or number', null, CTX)"
            :aria-label="__('Search by words or number', null, CTX)"
            data-claves-catalogo-buscar
          />
        </div>
      </template>
      <ul :aria-busy="searching" data-claves-catalogo>
        <li v-for="option in options" :key="option.clave">
          <ListRow
            :title="option.descripcion || option.clave"
            :subtitle="option.clave"
            :selected="chosen?.clave === option.clave"
            :data-claves-opcion="option.clave"
            @click="chosen = option"
          />
        </li>
        <li
          v-if="!options.length && !searching"
          class="px-4 py-3 text-sm text-ink-gray-7"
        >
          {{ __('No key found', null, CTX) }}
        </li>
      </ul>
      <template #actions>
        <Button
          v-if="sheetRow.clave"
          class="min-h-11 w-full"
          :label="__('Remove its key', null, CTX)"
          data-claves-quitar
          @click="pick(null)"
        />
        <Button
          class="min-h-11 w-full"
          variant="solid"
          :disabled="!chosen"
          :label="
            chosen
              ? __('Use {0}', [chosen.clave], CTX)
              : __('Pick a key', null, CTX)
          "
          data-claves-usar
          @click="pick(chosen)"
        />
      </template>
    </BottomSheet>

    <Fab
      v-if="canChange && pending.length"
      :label="
        applying
          ? __('Applying…', null, CTX)
          : pending.length === 1
            ? __('Apply to 1 group', null, CTX)
            : __('Apply to {0} groups', [pending.length], CTX)
      "
      icon="lucide-check"
      dock="extended"
      :disabled="applying"
      data-claves-aplicar
      @click="apply"
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  ChipGroup,
  EmptyState,
  Fab,
  ListGroup,
  ListRow,
  StatusChip,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { errorText } from '@/utils/errorText'
import {
  API,
  acceptable,
  changes,
  confidenceLabel,
  confidenceTone,
  coverage,
  needsKey,
  rowKey,
  visibleRows,
  withSuggestions,
  withoutPick,
} from '@/components/productos/clavesSat'

const CTX = 'Claves SAT'
const t = (text, replace) => __(text, replace, CTX)

const data = ref(null)
const problem = ref('')
const query = ref('')
const searchOpen = ref(false)
const view = ref('faltan')
const picks = ref({})
const applying = ref(false)
const sheetRow = ref(null)
const sheetOpen = ref(false)
const catalogQuery = ref('')
const found = ref([])
const searching = ref(false)
const chosen = ref(null)
let timer = null
let asked = 0

const grupos = computed(() => data.value?.grupos || [])
const canChange = computed(() => Boolean(data.value?.puede_cambiar))
const cover = computed(() => coverage(data.value?.cobertura))
const rows = computed(() =>
  visibleRows(grupos.value, view.value, query.value, picks.value),
)
const sure = computed(() => acceptable(rows.value, picks.value))
const pending = computed(() => changes(picks.value, grupos.value))
const viewOptions = computed(() => [
  { value: '', label: t('All') },
  {
    value: 'faltan',
    label: t('Without a key'),
    count: grupos.value.filter(needsKey).length || undefined,
  },
])
// The sheet's list: what the worker searched, or else the group's suggestion
// and the other keys it could be.
const options = computed(() => {
  if (catalogQuery.value.trim()) return found.value
  const row = sheetRow.value
  const out = []
  for (const c of [row?.sugerida, ...(row?.sugerida?.otras || [])]) {
    if (c?.clave && !out.some((o) => o.clave === c.clave)) out.push(c)
  }
  return out
})

function subtitle(row) {
  const parts = []
  if (row.faltan)
    parts.push(t('{0} without a key', [row.faltan.toLocaleString()]))
  else if (row.articulos)
    parts.push(t('{0} products', [row.articulos.toLocaleString()]))
  else parts.push(t('Nothing for sale yet'))
  if (row.servicio) parts.push(t('Services'))
  if (row.padre) parts.push(t('in {0}', [row.padre]))
  return parts.join(', ')
}

function keyChip(row) {
  const key = rowKey(row, picks.value)
  if (key.kind === 'elegida') return { label: t('To apply'), tone: 'info' }
  if (key.kind === 'quitar') return { label: t('Remove'), tone: 'warning' }
  if (key.kind === 'propia') return { label: t('Set'), tone: 'success' }
  if (key.kind === 'sugerida')
    return {
      label: confidenceLabel(key.confianza, t),
      tone: confidenceTone(key.confianza),
    }
  if (key.kind === 'heredada')
    return { label: t('From {0}', [key.de]), tone: 'neutral' }
  return { label: t('No key'), tone: 'neutral' }
}

async function load() {
  problem.value = ''
  try {
    data.value = await call(API + 'resumen')
  } catch (error) {
    problem.value = errorText(error, __('Check your connection and try again.'))
  }
}

function acceptSure() {
  picks.value = withSuggestions(picks.value, sure.value)
}

function openSheet(row) {
  sheetRow.value = row
  catalogQuery.value = ''
  found.value = []
  chosen.value = null
  sheetOpen.value = true
}

function pick(option) {
  const row = sheetRow.value
  if (!row) return
  picks.value = {
    ...picks.value,
    [row.grupo]: option
      ? { clave: option.clave, descripcion: option.descripcion }
      : { clave: null, descripcion: null },
  }
  sheetOpen.value = false
}

async function searchCatalog() {
  const text = catalogQuery.value.trim()
  if (text.length < 2) {
    found.value = []
    searching.value = false
    return
  }
  const ask = (asked += 1)
  searching.value = true
  try {
    const answer = await call(API + 'buscar', { texto: text })
    if (ask === asked) found.value = answer || []
  } catch (error) {
    if (ask === asked) problem.value = errorText(error)
  } finally {
    if (ask === asked) searching.value = false
  }
}

watch(catalogQuery, () => {
  clearTimeout(timer)
  timer = setTimeout(searchCatalog, 250)
})

async function apply() {
  if (applying.value || !pending.value.length) return
  applying.value = true
  const count = pending.value.length
  try {
    await call(API + 'aplicar', { cambios: JSON.stringify(pending.value) })
    picks.value = {}
    toast.success(
      count === 1
        ? t('Key set for 1 group')
        : t('Keys set for {0} groups', [count]),
    )
    await load()
  } catch (error) {
    toast.error(errorText(error, __('Check your connection and try again.')))
  } finally {
    applying.value = false
  }
}

onMounted(load)
onBeforeUnmount(() => clearTimeout(timer))
onBeforeRouteLeave(() => {
  if (!pending.value.length || applying.value) return true
  return window.confirm(t('Leave without applying the keys?'))
})
</script>
