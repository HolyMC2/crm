<template>
  <div class="flex h-full flex-col overflow-y-auto">
    <!-- Más › Configuración › Disparadores (Cuando -> Si -> Haz + recetas de equipo). -->
    <AppBar
      v-if="isPhone"
      back
      back-label="Más"
      title="Disparadores"
      :loading="loading || rulesLoading"
    >
      <template v-if="canManageRules && activeTab !== 'botones'" #actions>
        <Button
          variant="solid"
          size="md"
          class="min-h-11"
          icon-left="lucide-plus"
          :label="__('New rule')"
          data-new-rule
          @click="openNewRule()"
        />
      </template>
    </AppBar>

    <div class="mx-auto w-full max-w-5xl space-y-6 px-4 pb-24 pt-3">
      <header v-if="!isPhone" class="flex flex-wrap items-center gap-3">
        <h1 class="flex-1 text-xl font-semibold text-ink-gray-9">
          Disparadores
        </h1>
        <RouterLink
          v-if="isDesk"
          :to="{ path: '/automations' }"
          class="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-2"
        >
          <span class="lucide-workflow size-4" aria-hidden="true" />
          Flujos a la medida en Automatizaciones
        </RouterLink>
        <Button
          v-if="canManageRules && activeTab !== 'botones'"
          variant="solid"
          size="lg"
          class="min-h-11"
          icon-left="lucide-plus"
          :label="__('New rule')"
          data-new-rule
          @click="openNewRule()"
        />
      </header>

      <Segmented
        v-model="activeTab"
        :options="tabOptions"
        label="Sección de disparadores"
        data-testid="disparadores-tabs"
      />

      <BotonesSection v-if="activeTab === 'botones'" />

      <template v-else>
        <!-- 1-tap starter recipes -->
        <section
          v-if="starterRecipes.length"
          class="space-y-3"
          aria-labelledby="disparadores-recetas-rapidas"
          data-starter-recipes
        >
          <div class="space-y-0.5">
            <h2
              id="disparadores-recetas-rapidas"
              class="text-base font-semibold text-ink-gray-9"
            >
              {{ __('Start in one tap') }}
            </h2>
            <p class="text-sm text-ink-gray-6">
              {{
                __(
                  'Choose a ready rule, see how often it would have fired this week, and save.',
                )
              }}
            </p>
          </div>
          <ul class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            <li
              v-for="recipe in starterRecipes"
              :key="recipe.key"
              v-memo="[recipe, canManageRules]"
            >
              <button
                type="button"
                class="press flex h-full w-full flex-col items-start gap-2 rounded-6 bg-[var(--muelle-surface-container-low)] p-3.5 text-left"
                :disabled="!canManageRules"
                :data-recipe-card="recipe.key"
                @click="openFromRecipe(recipe)"
              >
                <div class="flex w-full items-start justify-between gap-2">
                  <span
                    class="min-w-0 flex-1 break-words text-base font-semibold text-ink-gray-9"
                  >
                    {{ recipe.title }}
                  </span>
                  <StatusChip
                    v-if="recipe.money_or_outbound"
                    :label="__('Review card')"
                    tone="warning"
                  />
                </div>
                <p class="break-words text-sm text-ink-gray-7">
                  {{ recipe.summary }}
                </p>
                <span
                  class="mt-auto inline-flex min-h-9 items-center gap-1 rounded-full bg-[var(--muelle-secondary-container)] px-3 text-xs font-medium text-[var(--muelle-on-secondary-container)]"
                >
                  <span class="lucide-sparkles size-3.5" aria-hidden="true" />
                  {{ __('Configure and preview') }}
                </span>
              </button>
            </li>
          </ul>
        </section>

        <!-- Custom Cuando -> Si -> Haz rules -->
        <section
          class="space-y-3"
          aria-labelledby="disparadores-tus-reglas"
          data-custom-rules
        >
          <h2
            id="disparadores-tus-reglas"
            class="text-base font-semibold text-ink-gray-9"
          >
            {{ __('Your rules') }}
          </h2>

          <EmptyState
            v-if="rulesLoading && !customRules.length"
            state="loading"
            :title="__('Loading rules…')"
          />
          <EmptyState
            v-else-if="rulesError && !customRules.length"
            state="error"
            :title="__('Could not load rules')"
            :message="rulesError"
            :action="__('Retry')"
            @action="loadRules"
          />
          <EmptyState
            v-else-if="!customRules.length"
            icon="lucide-zap"
            :title="__('No rules yet')"
            :message="
              __(
                'Pick a starter recipe above or create your first When, If, Do rule.',
              )
            "
          />

          <ul v-else class="grid gap-3 lg:grid-cols-2">
            <li
              v-for="rule in customRules"
              :key="rule.name"
              v-memo="[
                rule,
                isRuleEnabled(rule),
                Boolean(busyRules[rule.name]),
                canManageRules,
                ruleSummaries.get(rule.name),
              ]"
            >
              <article
                class="space-y-3 rounded-6 bg-[var(--muelle-surface-container-low)] p-4"
                :data-rule-card="rule.name"
              >
                <div class="flex items-start gap-3">
                  <div class="min-w-0 flex-1 space-y-1">
                    <h3
                      class="break-words text-base font-semibold text-ink-gray-9"
                    >
                      {{ rule.label }}
                    </h3>
                    <p class="break-words text-sm text-ink-gray-7">
                      {{ rule.evento_label }}
                    </p>
                  </div>
                  <Switch
                    :model-value="isRuleEnabled(rule)"
                    :disabled="!canManageRules || Boolean(busyRules[rule.name])"
                    :aria-label="`${isRuleEnabled(rule) ? __('Pause rule') : __('Activate rule')}: ${rule.label}`"
                    :data-rule-toggle="rule.name"
                    @update:model-value="(val) => onToggleRule(rule, val)"
                  />
                </div>

                <dl class="space-y-1 text-sm">
                  <div class="flex flex-wrap gap-1.5">
                    <dt class="font-medium text-ink-gray-6">{{ __('If:') }}</dt>
                    <dd class="min-w-0 break-words text-ink-gray-8">
                      {{ ruleSummaries.get(rule.name)?.condition || '' }}
                    </dd>
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    <dt class="font-medium text-ink-gray-6">{{ __('Do:') }}</dt>
                    <dd class="min-w-0 break-words text-ink-gray-8">
                      {{ ruleSummaries.get(rule.name)?.action || '' }}
                    </dd>
                  </div>
                </dl>

                <div class="flex flex-wrap items-center gap-2">
                  <StatusChip
                    :label="
                      rule.modo_ejecucion === MODE_APPROVAL_CARD
                        ? __('Proposes approval card')
                        : __('Automatic · up to {0}/day', [rule.tope_diario])
                    "
                    :tone="
                      rule.modo_ejecucion === MODE_APPROVAL_CARD
                        ? 'warning'
                        : 'info'
                    "
                  />
                  <span class="text-xs tabular-nums text-ink-gray-6">
                    {{
                      __('Today: {0}/{1}', [
                        rule.conteo_hoy || 0,
                        rule.tope_diario || 10,
                      ])
                    }}
                  </span>
                </div>

                <div
                  class="flex flex-wrap items-center gap-2 border-t border-outline-gray-1 pt-2.5"
                >
                  <Button
                    v-if="canManageRules"
                    variant="subtle"
                    size="md"
                    class="min-h-11"
                    :label="__('Edit')"
                    :data-rule-edit="rule.name"
                    @click="openEditRule(rule)"
                  />
                  <Button
                    variant="subtle"
                    size="md"
                    class="min-h-11"
                    icon-left="lucide-history"
                    :label="__('History')"
                    :data-rule-history="rule.name"
                    @click="historyRule = rule"
                  />
                </div>
              </article>
            </li>
          </ul>
        </section>

        <!-- Existing team recipes -->
        <section class="space-y-3 border-t border-outline-gray-1 pt-4">
          <div class="space-y-1">
            <h2 class="text-base font-semibold text-ink-gray-9">
              {{ __('Team alerts') }}
            </h2>
            <p class="text-sm text-ink-gray-7">
              Avisos automáticos para tu equipo cuando algo pasa en la tienda.
              Llegan a Avisos; al cliente no se le escribe desde aquí.
            </p>
            <p
              v-if="!manager && !loading && recipes.length"
              class="text-sm text-ink-gray-6"
            >
              Solo un encargado puede encenderlos o cambiar quién los recibe.
            </p>
          </div>

          <EmptyState
            v-if="loading && !recipes.length"
            state="loading"
            title="Cargando disparadores…"
          />
          <EmptyState
            v-else-if="error && !recipes.length"
            state="error"
            title="No se pudieron cargar los disparadores"
            :message="error"
            action="Reintentar"
            @action="load"
          />

          <ul class="grid gap-3 lg:grid-cols-2">
            <li v-for="recipe in recipes" :key="recipe.key">
              <RecipeCard
                :recipe="recipe"
                :can-edit="manager"
                :busy="busy === recipe.key"
                @toggle="(value) => save(recipe, { enabled: value ? 1 : 0 })"
                @days="(value) => save(recipe, { days: value })"
                @recipients="editing = recipe"
              />
            </li>
          </ul>
        </section>

        <!-- Shell D12: the system's own avisos, assignment rules and repeats. -->
        <AvisosSistema />
      </template>
    </div>

    <RuleBuilderSheet
      v-if="builderOpen"
      v-model:open="builderOpen"
      :initial="builderInitial"
      :catalog="catalog"
      :saving="savingRule"
      @save="onSaveRule"
    />

    <RuleHistorySheet
      v-if="historyRule"
      :open="Boolean(historyRule)"
      :rule="historyRule"
      @update:open="(value) => !value && (historyRule = null)"
    />

    <RecipientsSheet
      v-if="editing"
      :open="Boolean(editing)"
      :recipe="editing"
      :saving="busy === editing.key"
      @update:open="(value) => !value && (editing = null)"
      @save="(changes) => save(editing, changes, true)"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { useWindowSize } from '@vueuse/core'
import { toast } from 'frappe-ui'
import {
  AppBar,
  Button,
  EmptyState,
  Segmented,
  StatusChip,
  Switch,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import RecipeCard from '@/components/disparadores/RecipeCard.vue'
import {
  errorText,
  guardarReceta,
  recetas,
} from '@/components/documentos/avisame'
import {
  MODE_APPROVAL_CARD,
  listRules,
  ruleActionSummary,
  ruleCatalogOptions,
  ruleConditionSummary,
  ruleRecipes,
  saveRule,
  toggleRule,
} from '@/components/disparadores/reglasApi'

const RuleBuilderSheet = defineAsyncComponent(
  () => import('@/components/disparadores/RuleBuilderSheet.vue'),
)
const RuleHistorySheet = defineAsyncComponent(
  () => import('@/components/disparadores/RuleHistorySheet.vue'),
)
const RecipientsSheet = defineAsyncComponent(
  () => import('@/components/disparadores/RecipientsSheet.vue'),
)
const AvisosSistema = defineAsyncComponent(
  () => import('@/components/automatizaciones/AvisosSistema.vue'),
)
const BotonesSection = defineAsyncComponent(
  () => import('@/components/disparadores/BotonesSection.vue'),
)

const activeTab = ref('reglas')
const tabOptions = [
  { value: 'reglas', label: 'Reglas' },
  { value: 'botones', label: 'Botones' },
]

const { width } = useWindowSize()
const isDesk = computed(() => width.value >= 1024)

// Team alerts state (existing)
const loading = ref(false)
const error = ref('')
const manager = ref(false)
const recipes = ref([])
const busy = ref('')
const editing = ref(null)

// Declarative rules state
const rulesLoading = ref(false)
const rulesError = ref('')
const canManageRules = ref(false)
const customRules = ref([])
const starterRecipes = ref([])
const catalog = ref({ events: [], operators: [], actions: [], webhooks: [] })
const builderOpen = ref(false)
const builderInitial = ref(null)
const savingRule = ref(false)
const busyRules = reactive({})
const optimisticEnabled = reactive({})
const historyRule = ref(null)

const ruleSummaries = computed(() => {
  const out = new Map()
  for (const rule of customRules.value) {
    out.set(rule.name, {
      condition: ruleConditionSummary(rule, catalog.value, __),
      action: ruleActionSummary(rule, catalog.value),
    })
  }
  return out
})

function isRuleEnabled(rule) {
  if (!rule) return false
  return rule.name in optimisticEnabled
    ? Boolean(optimisticEnabled[rule.name])
    : Boolean(rule.enabled)
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const data = await recetas()
    manager.value = Boolean(data?.manager)
    recipes.value = data?.recipes || []
  } catch (failure) {
    error.value = errorText(failure, 'Revisa tu conexión e intenta de nuevo.')
  } finally {
    loading.value = false
  }
}

async function loadRules() {
  rulesLoading.value = true
  rulesError.value = ''
  try {
    const [rulesRes, recipesRes, catalogRes] = await Promise.all([
      listRules(),
      ruleRecipes(),
      ruleCatalogOptions(),
    ])
    canManageRules.value = Boolean(rulesRes?.can_manage)
    customRules.value = rulesRes?.rules || []
    starterRecipes.value = recipesRes?.recipes || []
    catalog.value = catalogRes || {
      events: [],
      operators: [],
      actions: [],
      webhooks: [],
    }
  } catch (failure) {
    rulesError.value = errorText(
      failure,
      __('Check your connection and try again.'),
    )
  } finally {
    rulesLoading.value = false
  }
}

function openNewRule() {
  builderInitial.value = null
  builderOpen.value = true
}

function openFromRecipe(recipe) {
  if (!canManageRules.value) return
  builderInitial.value = { ...recipe, name: null }
  builderOpen.value = true
}

function openEditRule(rule) {
  if (!canManageRules.value) return
  builderInitial.value = { ...rule }
  builderOpen.value = true
}

async function onSaveRule(spec) {
  savingRule.value = true
  try {
    const saved = await saveRule(spec)
    const idx = customRules.value.findIndex((r) => r.name === saved.name)
    if (idx >= 0) customRules.value.splice(idx, 1, saved)
    else customRules.value.unshift(saved)
    builderOpen.value = false
    toast.success(__('Rule saved.'))
  } catch (failure) {
    toast.error(errorText(failure))
  } finally {
    savingRule.value = false
  }
}

async function onToggleRule(rule, nextEnabled) {
  if (!rule || !canManageRules.value || busyRules[rule.name]) return
  const desired = Boolean(nextEnabled)
  optimisticEnabled[rule.name] = desired
  busyRules[rule.name] = true
  try {
    const updated = await toggleRule(rule.name, desired)
    const idx = customRules.value.findIndex((r) => r.name === rule.name)
    if (idx >= 0) {
      customRules.value[idx] = {
        ...customRules.value[idx],
        ...(updated || {}),
        enabled:
          updated && 'enabled' in updated ? Boolean(updated.enabled) : desired,
      }
    }
    delete optimisticEnabled[rule.name]
    toast.success(desired ? __('Rule resumed.') : __('Rule paused.'))
  } catch (failure) {
    delete optimisticEnabled[rule.name]
    toast.error(errorText(failure))
  } finally {
    delete busyRules[rule.name]
  }
}

async function save(recipe, changes, closeSheet = false) {
  if (!recipe || !manager.value) return
  busy.value = recipe.key
  const index = recipes.value.findIndex((row) => row.key === recipe.key)
  const before = recipes.value[index]
  if ('enabled' in changes)
    recipes.value[index] = { ...before, enabled: Boolean(changes.enabled) }
  try {
    recipes.value[index] = await guardarReceta(recipe.key, changes)
    if (closeSheet) editing.value = null
    if ('enabled' in changes)
      toast.success(
        changes.enabled
          ? `Encendido: ${recipe.title.toLowerCase()}.`
          : 'Apagado.',
      )
  } catch (failure) {
    recipes.value[index] = before
    toast.error(errorText(failure))
  } finally {
    busy.value = ''
  }
}

onMounted(() => {
  load()
  loadRules()
})
</script>
