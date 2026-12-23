<template>
  <!-- The first setup, on the owner's phone: which business it is, then what
       it does. The button at the thumb says what is still missing, what was
       typed survives a call or a reload, and the end says what is not ready
       yet instead of saying all is. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-empezar-page
  >
    <AppBar
      :title="
        done ? done.company_name : __('Set up your business', null, 'Empezar')
      "
      :back="step === 2 && !done ? true : { path: '/hoy' }"
      :back-label="
        step === 2 && !done
          ? __('Back', null, 'Empezar')
          : __('Back to Hoy', null, 'Empezar')
      "
      :bell="false"
      @back="onBack"
    />
    <EmptyState
      v-if="loadError"
      role="alert"
      state="error"
      :title="__('The setup did not load', null, 'Empezar')"
      :message="loadError"
      :action="__('Try again', null, 'Empezar')"
      data-empezar-load-error
      @action="load"
    />
    <EmptyState
      v-else-if="!catalog"
      state="loading"
      :title="__('Loading…', null, 'Empezar')"
      data-empezar-loading
    />

    <div
      v-else-if="done"
      class="min-h-0 flex-1 overflow-y-auto"
      data-empezar-exito
    >
      <div class="mx-auto w-full max-w-xl space-y-4 px-4 pb-24 pt-2 sm:px-6">
        <div class="flex items-center gap-4">
          <span
            :class="[
              missing.length
                ? 'lucide-circle-alert text-ink-amber-8'
                : 'lucide-circle-check text-ink-green-8',
              'size-8 flex-none',
            ]"
            aria-hidden="true"
          />
          <p
            class="title-face min-w-0 flex-1 text-2xl font-semibold leading-tight text-ink-gray-9"
            data-empezar-titular
          >
            {{
              missing.length
                ? __('Almost ready', null, 'Empezar')
                : __('Your business is ready', null, 'Empezar')
            }}
          </p>
        </div>
        <ul
          v-if="missing.length"
          class="space-y-1 rounded-6 bg-surface-amber-1 px-4 py-3 text-base text-ink-amber-8"
          data-empezar-falta
        >
          <li v-for="line in missing" :key="line">{{ line }}</li>
        </ul>
        <p class="text-base text-ink-gray-7" data-empezar-exito-tier>
          {{
            __(
              '{0}, {1}. You start at the level «{2}».',
              [
                done.country_name,
                done.currency,
                done.operation_tier_label || tier.label,
              ],
              'Empezar',
            )
          }}
        </p>
        <ListGroup data-empezar-quick-links>
          <ListRow
            v-for="link in links"
            :key="link.route"
            :title="link.label"
            :subtitle="link.description"
            :icon="LINK_ICONS[link.route] || 'lucide-external-link'"
            :to="link.external ? null : link.route"
            :href="link.external ? link.route : ''"
            :data-quick-link="link.route"
          />
        </ListGroup>
      </div>
    </div>

    <template v-else>
      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto w-full max-w-xl space-y-4 px-4 pb-6 pt-1 sm:px-6">
          <ol
            class="flex gap-1"
            :aria-label="__('Step {0} of 2', [step], 'Empezar')"
            data-empezar-pasos
          >
            <li
              v-for="n in 2"
              :key="n"
              class="h-1.5 flex-1 rounded-full"
              :class="
                n <= step ? 'bg-[var(--muelle-accent)]' : 'bg-surface-gray-3'
              "
              :aria-current="n === step ? 'step' : undefined"
              :data-paso-indicador="n"
            />
          </ol>

          <div v-if="step === 1" class="space-y-3" data-empezar-paso-1>
            <Field
              v-model="form.companyName"
              :label="__('Name of your business', null, 'Empezar')"
              maxlength="140"
              autocomplete="organization"
              data-autofocus
              data-input-company
            />
            <Field
              :model-value="form.country"
              type="select"
              :label="__('Country', null, 'Empezar')"
              :options="
                catalog.countries.map((c) => ({ value: c.code, label: c.name }))
              "
              data-pais
              @update:model-value="selectCountry"
            />
            <Field
              v-model="form.currency"
              type="select"
              :label="__('Currency', null, 'Empezar')"
              :options="
                currencies.map((code) => ({
                  value: code,
                  label: currencyName(code),
                }))
              "
              data-select-currency
            />
            <Field
              v-model="form.taxId"
              :label="__('{0}, if you have it at hand', [taxLabel], 'Empezar')"
              :placeholder="country?.tax_id_hint || ''"
              autocapitalize="characters"
              autocomplete="off"
              :error="tax.state === 'bad' ? tax.message : ''"
              data-input-tax-id
              @update:model-value="onTaxId"
              @blur="checkTaxId"
            />
            <p
              v-if="tax.state === 'good'"
              class="flex items-center gap-2 px-4 text-sm text-ink-green-8"
              role="status"
              data-tax-valid
            >
              <span class="lucide-circle-check size-4" aria-hidden="true" />
              {{ __('{0} is well written', [tax.normalized], 'Empezar') }}
            </p>
          </div>

          <div v-else class="space-y-4" data-empezar-paso-2>
            <ListGroup
              role="radiogroup"
              :aria-label="__('What your business does', null, 'Empezar')"
              data-vertical-grid
            >
              <div v-for="kind in catalog.verticals" :key="kind.code">
                <ListRow
                  role="radio"
                  :aria-checked="String(form.vertical === kind.code)"
                  :selected="form.vertical === kind.code"
                  :icon="KIND_ICONS[kind.code] || 'lucide-store'"
                  :title="kind.label"
                  :subtitle="kind.description"
                  :subtitle-lines="2"
                  :data-vertical-card="kind.code"
                  @click="form.vertical = kind.code"
                />
              </div>
            </ListGroup>
            <ChipGroup
              v-model="form.teamSize"
              :label="__('How many people work in it', null, 'Empezar')"
              :options="
                catalog.team_sizes.map((s) => ({
                  value: s.code,
                  label: s.label,
                }))
              "
              :allow-empty="false"
              data-team-size-group
            />
            <ChipGroup
              v-model="form.branches"
              :label="__('How many branches', null, 'Empezar')"
              :options="BRANCHES"
              :allow-empty="false"
              data-branches-group
            />
            <p class="text-base text-ink-gray-7" data-tier-preview>
              {{ __('You start at the level «{0}».', [tier.label], 'Empezar') }}
              {{ tier.description }}
            </p>
          </div>
        </div>
      </div>
      <div
        class="flex-none space-y-2 bg-[var(--muelle-surface-container)] px-4 py-3"
      >
        <div class="mx-auto w-full max-w-xl space-y-2">
          <p
            v-if="problem"
            role="alert"
            class="text-base text-ink-red-7"
            data-empezar-step-error
          >
            {{ problem }}
          </p>
          <p
            v-else-if="step === 2"
            class="text-sm text-ink-gray-7"
            data-empezar-resumen
          >
            {{ summary }}
          </p>
          <button
            type="button"
            :class="[BTN.filled, 'w-full']"
            :disabled="!!lacks || sending"
            :data-btn-next-1="step === 1 ? '' : undefined"
            :data-empezar-activar="step === 2 ? '' : undefined"
            @click="step === 1 ? next() : finish()"
          >
            <span
              v-if="sending"
              class="lucide-loader-circle size-5 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            {{
              lacks ||
              (sending
                ? __('Setting it up…', null, 'Empezar')
                : step === 1
                  ? __('Continue', null, 'Empezar')
                  : __('Start with {0}', [form.companyName.trim()], 'Empezar'))
            }}
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  AppBar,
  ChipGroup,
  EmptyState,
  Field,
  ListGroup,
  ListRow,
} from '@/components/ui'
import { loadShell } from '@/composables/muelleShell'
import { BTN } from '@/documentos/tools'
import { errorText, saidNo } from '@/utils/errorText'
import { tenantLocale } from '@/utils/tenantFormat'

const API = 'abordo.onboarding_spa.'
const DRAFT = 'muelle:empezar'

const BRANCHES = [
  { value: 1, label: __('1 branch', null, 'Empezar') },
  { value: 2, label: __('2 branches', null, 'Empezar') },
  { value: 3, label: __('3 or more', null, 'Empezar') },
]
// Literal names: an icon class the server sends is never in the stylesheet.
const KIND_ICONS = {
  retail: 'lucide-store',
  services: 'lucide-briefcase',
  manufacturing: 'lucide-factory',
  field_service: 'lucide-wrench',
  healthcare: 'lucide-stethoscope',
  distribution: 'lucide-truck',
}
const LINK_ICONS = {
  '/hoy': 'lucide-sun',
  '/posapp': 'lucide-shopping-cart',
  '/posapp/': 'lucide-shopping-cart',
  '/bancos': 'lucide-landmark',
}
// A server that sends none still leaves the owner somewhere to go.
const LINKS = [
  { label: __('Go to Hoy', null, 'Empezar'), route: '/hoy', external: false },
  {
    label: __('Open the register', null, 'Empezar'),
    route: '/posapp/',
    external: true,
  },
  {
    label: __('See banks and cash', null, 'Empezar'),
    route: '/bancos',
    external: false,
  },
]

const catalog = ref(null)
const loadError = ref('')
const problem = ref('')
const step = ref(1)
const sending = ref(false)
const done = ref(null)
const form = reactive({
  country: '',
  companyName: '',
  currency: '',
  taxId: '',
  vertical: '',
  teamSize: '1-3',
  branches: 1,
})
// 'idle' | 'good' | 'bad'. Without an answer it stays idle: the server looks again at the end.
const tax = reactive({ state: 'idle', normalized: '', message: '' })

const country = computed(
  () => catalog.value?.countries?.find((c) => c.code === form.country) || null,
)
const taxLabel = computed(
  () => country.value?.tax_id_label || __('Tax ID', null, 'Empezar'),
)
const currencies = computed(() => {
  const list = [...(catalog.value?.currencies || [])]
  if (form.currency && !list.includes(form.currency))
    list.unshift(form.currency)
  return list
})
function currencyName(code) {
  try {
    const name = new Intl.DisplayNames([tenantLocale()], {
      type: 'currency',
    }).of(code)
    return name && name !== code ? `${code}, ${name}` : code
  } catch {
    return code
  }
}
const tier = computed(() => {
  const key =
    Number(form.branches) >= 2
      ? 'multi_branch'
      : form.teamSize === '1-3'
        ? 'starter'
        : 'growing'
  return catalog.value?.tiers?.[key] || { label: '', description: '' }
})
const summary = computed(() =>
  [
    form.companyName.trim(),
    country.value?.name,
    form.currency,
    tax.normalized || form.taxId.trim(),
    // What it assumes until the owner says otherwise.
    catalog.value?.team_sizes?.find((s) => s.code === form.teamSize)?.label,
    BRANCHES.find((b) => b.value === form.branches)?.label,
  ]
    .filter(Boolean)
    .join(', '),
)
const missing = computed(() => done.value?.readiness_warnings || [])
const links = computed(() =>
  done.value?.quick_links?.length ? done.value.quick_links : LINKS,
)
/** What the button is waiting for, in its own words. */
const lacks = computed(() => {
  if (step.value === 1) {
    if (!form.companyName.trim()) return __('Write its name', null, 'Empezar')
    if (!form.country) return __('Choose the country', null, 'Empezar')
    if (tax.state === 'bad')
      return __(
        'Correct the {0} or leave it empty',
        [taxLabel.value],
        'Empezar',
      )
    return ''
  }
  return form.vertical
    ? ''
    : __('Choose what your business does', null, 'Empezar')
})

function selectCountry(code) {
  form.country = code
  form.currency = country.value?.currency || form.currency
  checkTaxId()
}
let typing = null
function onTaxId() {
  Object.assign(tax, { state: 'idle', normalized: '', message: '' })
  clearTimeout(typing)
  typing = setTimeout(checkTaxId, 600)
}
let taxTicket = 0
async function checkTaxId() {
  clearTimeout(typing)
  const mine = ++taxTicket
  const value = form.taxId.trim()
  Object.assign(tax, { state: 'idle', normalized: '', message: '' })
  if (!value) return
  try {
    const got = await call(`${API}validar_identificador_fiscal`, {
      country: form.country,
      tax_id: value,
    })
    if (mine !== taxTicket) return
    if (got?.valid)
      Object.assign(tax, {
        state: got.empty ? 'idle' : 'good',
        normalized: got.normalized || value,
      })
    else
      Object.assign(tax, {
        state: 'bad',
        message:
          got?.message ||
          __('Look at it again: it is not well written.', null, 'Empezar'),
      })
  } catch {
    // No answer is not a wrong number: it goes on, and it is looked at again at the end.
  }
}

async function next() {
  problem.value = ''
  if (form.taxId.trim() && tax.state === 'idle') await checkTaxId()
  if (!lacks.value) step.value = 2
}
function onBack(event) {
  if (step.value !== 2 || done.value) return
  event?.preventDefault?.()
  problem.value = ''
  step.value = 1
}

// The same setup sent again after a lost answer carries the same id.
let sent = { key: '', id: '' }
async function finish() {
  if (lacks.value || sending.value) return
  problem.value = ''
  sending.value = true
  const args = {
    company_name: form.companyName.trim(),
    country: form.country,
    currency: form.currency,
    vertical: form.vertical,
    team_size: form.teamSize,
    branches: form.branches,
    tax_id: form.taxId.trim(),
  }
  const key = JSON.stringify(args)
  if (sent.key !== key)
    sent = {
      key,
      id:
        globalThis.crypto?.randomUUID?.() ||
        `inicio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    }
  try {
    done.value = await call(`${API}completar_inicio_rapido`, {
      ...args,
      request_id: sent.id,
    })
    forget()
    loadShell({ refresh: true })?.catch?.(() => {})
  } catch (error) {
    problem.value = errorText(
      error,
      saidNo(error)
        ? __(
            'It was not set up. Look at what you wrote and try again.',
            null,
            'Empezar',
          )
        : __(
            'No connection. What you wrote is kept: try again.',
            null,
            'Empezar',
          ),
    )
  } finally {
    sending.value = false
  }
}

// A phone call or a reload in the middle loses nothing.
function keep() {
  if (!catalog.value || done.value) return
  try {
    localStorage.setItem(DRAFT, JSON.stringify({ ...form, step: step.value }))
  } catch {
    // Private mode: it is just not kept.
  }
}
function forget() {
  try {
    localStorage.removeItem(DRAFT)
  } catch {
    // Nothing was kept.
  }
}
function kept() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT) || 'null') || {}
  } catch {
    return {}
  }
}
watch([form, step], keep)

async function load() {
  loadError.value = ''
  try {
    const got = await call(`${API}obtener_catalogo_inicio`)
    const now = got?.current || {}
    const mine = kept()
    const known = (code) => got.countries.find((c) => c.code === code)
    const start = known(mine.country) || known(now.country) || got.countries[0]
    Object.assign(form, {
      country: start?.code || '',
      currency: mine.currency || now.currency || start?.currency || '',
      companyName: mine.companyName ?? now.company_name ?? '',
      taxId: mine.taxId ?? now.tax_id ?? '',
      vertical: got.verticals.some((v) => v.code === mine.vertical)
        ? mine.vertical
        : '',
      teamSize: mine.teamSize || got.team_sizes[0]?.code || '1-3',
      branches: mine.branches || 1,
    })
    step.value = mine.step === 2 && form.companyName.trim() ? 2 : 1
    catalog.value = got
  } catch (error) {
    loadError.value = errorText(
      error,
      __('The server did not answer.', null, 'Empezar'),
    )
  }
}
onMounted(load)
onBeforeUnmount(() => clearTimeout(typing))
</script>
