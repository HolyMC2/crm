<template>
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-surface-gray-1"
    data-empezar-page
  >
    <AppBar
      v-if="isPhone"
      back
      back-label="Hoy"
      title="Configurar tu negocio"
      :bell="false"
    />

    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-3xl space-y-5 px-4 pb-24 pt-4 lg:px-6">
        <header v-if="!isPhone" class="space-y-1">
          <h1 class="text-2xl font-semibold text-ink-gray-9">
            Configurar tu negocio
          </h1>
          <p class="text-sm text-ink-gray-7">
            Deja listo tu país, giro y operación en menos de cinco minutos.
          </p>
        </header>

        <div
          v-if="loadError"
          role="alert"
          class="rounded-7 border border-outline-red-2 bg-surface-red-1 p-4 text-sm text-ink-red-7"
          data-empezar-load-error
        >
          <p>{{ loadError }}</p>
          <Button
            class="mt-3 min-h-11"
            label="Reintentar"
            data-empezar-retry
            @click="loadCatalog"
          />
        </div>

        <div
          v-else-if="loading"
          role="status"
          aria-label="Cargando asistente de inicio"
          class="space-y-3"
          data-empezar-loading
        >
          <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-40 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <section
          v-else-if="completed"
          class="space-y-5 rounded-8 border border-outline-gray-2 bg-surface-base p-5"
          aria-labelledby="empezar-listo-titulo"
          data-empezar-exito
        >
          <div class="flex items-start gap-3">
            <span
              class="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface-green-1 text-ink-green-7"
              aria-hidden="true"
            >
              <span class="lucide-check size-5" />
            </span>
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <h2
                  id="empezar-listo-titulo"
                  class="text-lg font-semibold text-ink-gray-9"
                >
                  ¡Tu negocio quedó listo!
                </h2>
                <StatusChip
                  :label="completed.operation_tier_label || currentTier.label"
                  tone="green"
                  data-empezar-exito-tier
                />
              </div>
              <p class="text-sm text-ink-gray-7">
                {{ completed.company_name }} ya está configurado en
                {{ completed.country_name }} con moneda
                {{ completed.currency }}.
              </p>
            </div>
          </div>

          <div class="space-y-2">
            <h3 class="text-base font-medium text-ink-gray-9">
              Accesos rápidos para comenzar
            </h3>
            <div class="grid gap-3 sm:grid-cols-3" data-empezar-quick-links>
              <component
                :is="link.external ? 'a' : RouterLink"
                v-for="link in launchLinks"
                :key="link.route"
                v-bind="
                  link.external ? { href: link.route } : { to: link.route }
                "
                class="press flex min-h-20 flex-col justify-between rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-4 hover:bg-surface-gray-2"
                :data-quick-link="link.route"
              >
                <span class="text-base font-medium text-ink-gray-9">
                  {{ link.label }}
                </span>
                <span class="mt-1 text-sm text-ink-gray-7">
                  {{ link.description }}
                </span>
              </component>
            </div>
          </div>
        </section>

        <template v-else-if="catalog">
          <nav aria-label="Progreso de configuración" data-empezar-pasos>
            <ol class="grid grid-cols-3 gap-2">
              <li
                v-for="item in STEPS"
                :key="item.number"
                class="rounded-7 border px-3 py-2.5"
                :class="
                  step === item.number
                    ? 'border-outline-gray-4 bg-surface-base'
                    : step > item.number
                      ? 'border-outline-green-2 bg-surface-green-1'
                      : 'border-outline-gray-2 bg-surface-base'
                "
                :aria-current="step === item.number ? 'step' : undefined"
                :data-paso-indicador="item.number"
              >
                <span class="block text-xs font-medium text-ink-gray-7">
                  Paso {{ item.number }} de 3
                </span>
                <span class="block text-sm font-medium text-ink-gray-9">
                  {{ item.label }}
                </span>
              </li>
            </ol>
          </nav>

          <p
            v-if="stepError"
            role="alert"
            class="rounded-7 border border-outline-red-2 bg-surface-red-1 p-3 text-sm text-ink-red-7"
            data-empezar-step-error
          >
            {{ stepError }}
          </p>

          <section
            v-if="step === 1"
            class="space-y-5 rounded-8 border border-outline-gray-2 bg-surface-base p-5"
            aria-labelledby="paso-1-titulo"
            data-empezar-paso-1
          >
            <div class="space-y-1">
              <h2
                id="paso-1-titulo"
                class="text-lg font-semibold text-ink-gray-9"
              >
                País y empresa
              </h2>
              <p class="text-sm text-ink-gray-7">
                Ajustamos automáticamente tu moneda, impuestos y formatos según
                tu país.
              </p>
            </div>

            <div class="space-y-2">
              <span class="block text-sm font-medium text-ink-gray-9">
                ¿En qué país operas?
              </span>
              <div
                class="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
                role="radiogroup"
                aria-label="País de operación"
                data-country-grid
              >
                <button
                  v-for="country in catalog.countries"
                  :key="country.code"
                  type="button"
                  role="radio"
                  :aria-checked="form.country === country.code"
                  class="press flex min-h-16 flex-col items-start justify-between rounded-7 border p-3 text-left"
                  :class="
                    form.country === country.code
                      ? 'border-outline-gray-5 bg-surface-gray-2'
                      : 'border-outline-gray-2 bg-surface-base hover:bg-surface-gray-1'
                  "
                  :data-country-card="country.code"
                  @click="selectCountry(country)"
                >
                  <span class="text-sm font-semibold text-ink-gray-9">
                    {{ country.name }}
                  </span>
                  <span class="text-xs text-ink-gray-7">
                    {{ country.currency }} · {{ country.tax_id_label }}
                  </span>
                </button>
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <label class="block space-y-1.5">
                <span class="block text-sm font-medium text-ink-gray-9">
                  Nombre de tu negocio
                </span>
                <input
                  v-model="form.companyName"
                  type="text"
                  maxlength="140"
                  placeholder="Ej. Cafetería La Esquina"
                  class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9 placeholder:text-ink-gray-5 focus:border-outline-gray-5 focus:outline-none"
                  data-input-company
                  @input="stepError = ''"
                />
              </label>

              <label class="block space-y-1.5">
                <span class="block text-sm font-medium text-ink-gray-9">
                  Moneda principal
                </span>
                <select
                  v-model="form.currency"
                  class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9 focus:border-outline-gray-5 focus:outline-none"
                  data-select-currency
                >
                  <option
                    v-for="code in currencyOptions"
                    :key="code"
                    :value="code"
                  >
                    {{ code }}
                  </option>
                </select>
              </label>
            </div>

            <div class="space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <label
                  for="empezar-tax-id"
                  class="text-sm font-medium text-ink-gray-9"
                >
                  {{ selectedCountry?.tax_id_label || 'ID fiscal' }} (opcional)
                </label>
                <span class="text-xs text-ink-gray-7">
                  Ejemplo: {{ selectedCountry?.tax_id_hint || 'Opcional' }}
                </span>
              </div>
              <div class="flex gap-2">
                <input
                  id="empezar-tax-id"
                  v-model="form.taxId"
                  type="text"
                  :placeholder="selectedCountry?.tax_id_hint || 'Opcional'"
                  class="h-11 min-w-0 flex-1 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9 placeholder:text-ink-gray-5 focus:border-outline-gray-5 focus:outline-none"
                  data-input-tax-id
                  @input="onTaxIdInput"
                  @blur="validateTaxIdNow"
                />
                <button
                  v-if="form.taxId.trim()"
                  type="button"
                  class="press min-h-11 shrink-0 rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-2"
                  :disabled="taxStatus.checking"
                  data-validate-tax-btn
                  @click="validateTaxIdNow"
                >
                  {{ taxStatus.checking ? 'Revisando...' : 'Validar' }}
                </button>
              </div>
              <p
                v-if="taxStatus.state === 'valid'"
                class="text-sm text-ink-green-7"
                data-tax-valid
              >
                {{ selectedCountry?.tax_id_label || 'ID fiscal' }} válido:
                {{ taxStatus.normalized }}
              </p>
              <p
                v-else-if="taxStatus.state === 'invalid'"
                role="alert"
                class="text-sm text-ink-red-7"
                data-tax-invalid
              >
                {{ taxStatus.message }}
              </p>
            </div>

            <div class="flex justify-end pt-2">
              <button
                type="button"
                class="press min-h-11 rounded-6 bg-[var(--muelle-accent)] px-5 text-sm font-medium text-[var(--muelle-accent-ink)]"
                data-btn-next-1
                @click="goToStep2"
              >
                Continuar
              </button>
            </div>
          </section>

          <section
            v-else-if="step === 2"
            class="space-y-5 rounded-8 border border-outline-gray-2 bg-surface-base p-5"
            aria-labelledby="paso-2-titulo"
            data-empezar-paso-2
          >
            <div class="space-y-1">
              <h2
                id="paso-2-titulo"
                class="text-lg font-semibold text-ink-gray-9"
              >
                Tu giro y tamaño
              </h2>
              <p class="text-sm text-ink-gray-7">
                Activamos solo las herramientas que necesitas hoy y crecemos
                contigo cuando las ocupes.
              </p>
            </div>

            <div class="space-y-2">
              <span class="block text-sm font-medium text-ink-gray-9">
                ¿A qué se dedica tu negocio?
              </span>
              <div
                class="grid gap-2.5 sm:grid-cols-2"
                role="radiogroup"
                aria-label="Giro del negocio"
                data-vertical-grid
              >
                <button
                  v-for="vertical in catalog.verticals"
                  :key="vertical.code"
                  type="button"
                  role="radio"
                  :aria-checked="form.vertical === vertical.code"
                  class="press flex items-start gap-3 rounded-7 border p-3.5 text-left"
                  :class="
                    form.vertical === vertical.code
                      ? 'border-outline-gray-5 bg-surface-gray-2'
                      : 'border-outline-gray-2 bg-surface-base hover:bg-surface-gray-1'
                  "
                  :data-vertical-card="vertical.code"
                  @click="selectVertical(vertical.code)"
                >
                  <span
                    :class="[
                      vertical.icon || 'lucide-store',
                      'mt-0.5 size-5 shrink-0 text-ink-gray-8',
                    ]"
                    aria-hidden="true"
                  />
                  <span class="min-w-0 flex-1 space-y-0.5">
                    <span class="block text-sm font-semibold text-ink-gray-9">
                      {{ vertical.label }}
                    </span>
                    <span class="block text-sm text-ink-gray-7">
                      {{ vertical.description }}
                    </span>
                  </span>
                </button>
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div class="space-y-2">
                <span class="block text-sm font-medium text-ink-gray-9">
                  Personas en el equipo
                </span>
                <div
                  class="flex flex-wrap gap-2"
                  role="radiogroup"
                  aria-label="Tamaño del equipo"
                  data-team-size-group
                >
                  <button
                    v-for="size in catalog.team_sizes"
                    :key="size.code"
                    type="button"
                    role="radio"
                    :aria-checked="form.teamSize === size.code"
                    class="press min-h-11 rounded-full border px-3.5 text-sm font-medium"
                    :class="
                      form.teamSize === size.code
                        ? 'border-outline-gray-5 bg-surface-gray-2 text-ink-gray-9'
                        : 'border-outline-gray-2 bg-surface-base text-ink-gray-7 hover:bg-surface-gray-1'
                    "
                    :data-team-size="size.code"
                    @click="form.teamSize = size.code"
                  >
                    {{ size.label }}
                  </button>
                </div>
              </div>

              <div class="space-y-2">
                <span class="block text-sm font-medium text-ink-gray-9">
                  Sucursales activas
                </span>
                <div
                  class="flex flex-wrap gap-2"
                  role="radiogroup"
                  aria-label="Cantidad de sucursales"
                  data-branches-group
                >
                  <button
                    v-for="option in BRANCH_OPTIONS"
                    :key="option.value"
                    type="button"
                    role="radio"
                    :aria-checked="form.branches === option.value"
                    class="press min-h-11 rounded-full border px-3.5 text-sm font-medium"
                    :class="
                      form.branches === option.value
                        ? 'border-outline-gray-5 bg-surface-gray-2 text-ink-gray-9'
                        : 'border-outline-gray-2 bg-surface-base text-ink-gray-7 hover:bg-surface-gray-1'
                    "
                    :data-branch-pill="option.value"
                    @click="form.branches = option.value"
                  >
                    {{ option.label }}
                  </button>
                </div>
              </div>
            </div>

            <div
              class="rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-4"
              data-tier-preview
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-base font-medium text-ink-gray-9">
                  Nivel recomendado: {{ currentTier.label }}
                </h3>
                <StatusChip
                  :label="currentTier.label"
                  tone="blue"
                  data-tier-badge
                />
              </div>
              <p class="mt-1 text-sm text-ink-gray-7">
                {{ currentTier.description }}
              </p>
            </div>

            <div class="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                class="press min-h-11 rounded-6 border border-outline-gray-2 bg-surface-base px-4 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-1"
                data-btn-back-2
                @click="step = 1"
              >
                Atrás
              </button>
              <button
                type="button"
                class="press min-h-11 rounded-6 bg-[var(--muelle-accent)] px-5 text-sm font-medium text-[var(--muelle-accent-ink)]"
                data-btn-next-2
                @click="goToStep3"
              >
                Continuar
              </button>
            </div>
          </section>

          <section
            v-else
            class="space-y-5 rounded-8 border border-outline-gray-2 bg-surface-base p-5"
            aria-labelledby="paso-3-titulo"
            data-empezar-paso-3
          >
            <div class="space-y-1">
              <h2
                id="paso-3-titulo"
                class="text-lg font-semibold text-ink-gray-9"
              >
                Listo para operar
              </h2>
              <p class="text-sm text-ink-gray-7">
                Revisa tu resumen y activa tu espacio de trabajo con un toque.
              </p>
            </div>

            <dl
              class="divide-y divide-outline-gray-1 rounded-7 border border-outline-gray-2 bg-surface-gray-1 px-4"
              data-empezar-resumen
            >
              <div class="flex items-center justify-between gap-4 py-3 text-sm">
                <dt class="text-ink-gray-7">Negocio</dt>
                <dd class="font-medium text-ink-gray-9">
                  {{ form.companyName }}
                </dd>
              </div>
              <div class="flex items-center justify-between gap-4 py-3 text-sm">
                <dt class="text-ink-gray-7">País y moneda</dt>
                <dd class="font-medium text-ink-gray-9">
                  {{ selectedCountry?.name }} · {{ form.currency }}
                </dd>
              </div>
              <div
                v-if="form.taxId.trim()"
                class="flex items-center justify-between gap-4 py-3 text-sm"
              >
                <dt class="text-ink-gray-7">
                  {{ selectedCountry?.tax_id_label || 'ID fiscal' }}
                </dt>
                <dd class="font-medium text-ink-gray-9">
                  {{ taxStatus.normalized || form.taxId.trim() }}
                </dd>
              </div>
              <div class="flex items-center justify-between gap-4 py-3 text-sm">
                <dt class="text-ink-gray-7">Giro</dt>
                <dd class="font-medium text-ink-gray-9">
                  {{ selectedVertical?.label }}
                </dd>
              </div>
              <div class="flex items-center justify-between gap-4 py-3 text-sm">
                <dt class="text-ink-gray-7">Operación</dt>
                <dd class="font-medium text-ink-gray-9">
                  {{ currentTier.label }} · {{ form.branches }}
                  {{ form.branches === 1 ? 'sucursal' : 'sucursales' }}
                </dd>
              </div>
            </dl>

            <label class="block space-y-1.5">
              <span class="block text-sm font-medium text-ink-gray-9">
                Saldo inicial en caja (opcional, {{ form.currency }})
              </span>
              <input
                v-model="form.openingCash"
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9 placeholder:text-ink-gray-5 focus:border-outline-gray-5 focus:outline-none"
                data-input-opening-cash
              />
            </label>

            <div class="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                class="press min-h-11 rounded-6 border border-outline-gray-2 bg-surface-base px-4 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-1"
                :disabled="submitting"
                data-btn-back-3
                @click="step = 2"
              >
                Atrás
              </button>
              <button
                type="button"
                class="press min-h-11 rounded-6 bg-[var(--muelle-accent)] px-5 text-sm font-medium text-[var(--muelle-accent-ink)] disabled:opacity-60"
                :disabled="submitting"
                data-empezar-activar
                @click="submit"
              >
                {{ submitting ? 'Activando...' : 'Activar mi negocio' }}
              </button>
            </div>
          </section>
        </template>
      </div>
    </div>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import { AppBar, StatusChip } from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { loadShell } from '@/composables/muelleShell'
import { errorText } from '@/utils/errorText'

const ONBOARDING = 'abordo.onboarding_spa'

const STEPS = [
  { number: 1, label: 'País y empresa' },
  { number: 2, label: 'Tu giro y tamaño' },
  { number: 3, label: 'Listo para operar' },
]

const BRANCH_OPTIONS = [
  { value: 1, label: '1 sucursal' },
  { value: 2, label: '2 sucursales' },
  { value: 3, label: '3 o más' },
]

const DEFAULT_TIERS = {
  starter: {
    code: 'starter',
    label: 'Empezar',
    description: 'Operación ágil para arrancar hoy sin opciones de más.',
  },
  growing: {
    code: 'growing',
    label: 'En marcha',
    description: 'Equipo en crecimiento con permisos claros y seguimiento.',
  },
  multi_branch: {
    code: 'multi_branch',
    label: 'Cadena',
    description: 'Control por sucursal, traslados y resumen consolidado.',
  },
}

const DEFAULT_QUICK_LINKS = [
  {
    label: 'Ir a Hoy',
    route: '/hoy',
    description: 'Resumen diario y próximos pasos.',
    external: false,
  },
  {
    label: 'Abrir punto de venta',
    route: '/posapp/',
    description: 'Empieza a cobrar en mostrador.',
    external: true,
  },
  {
    label: 'Ver bancos y caja',
    route: '/bancos',
    description: 'Consulta tus saldos y movimientos.',
    external: false,
  },
]

const loading = ref(true)
const loadError = ref('')
const stepError = ref('')
const step = ref(1)
const submitting = ref(false)
const catalog = ref(null)
const completed = ref(null)

const form = reactive({
  country: '',
  companyName: '',
  currency: '',
  taxId: '',
  vertical: 'retail',
  teamSize: '1-3',
  branches: 1,
  openingCash: '',
})

const taxStatus = reactive({
  checking: false,
  state: 'idle',
  normalized: '',
  message: '',
})

let taxTimer = null
let activeRequestId = ''

const selectedCountry = computed(
  () =>
    catalog.value?.countries?.find((item) => item.code === form.country) ||
    catalog.value?.countries?.[0] ||
    null,
)

const selectedVertical = computed(
  () =>
    catalog.value?.verticals?.find((item) => item.code === form.vertical) ||
    catalog.value?.verticals?.[0] ||
    null,
)

const currencyOptions = computed(() => {
  const base = Array.isArray(catalog.value?.currencies)
    ? [...catalog.value.currencies]
    : []
  if (form.currency && !base.includes(form.currency)) {
    base.unshift(form.currency)
  }
  return base
})

const derivedTierKey = computed(() => {
  if (Number(form.branches) >= 2) return 'multi_branch'
  if (form.teamSize === '4-15' || form.teamSize === '16+') return 'growing'
  return 'starter'
})

const currentTier = computed(() => {
  const tiers = catalog.value?.tiers || DEFAULT_TIERS
  return tiers[derivedTierKey.value] || DEFAULT_TIERS.starter
})

const launchLinks = computed(() =>
  completed.value?.quick_links?.length
    ? completed.value.quick_links
    : DEFAULT_QUICK_LINKS,
)

function resetTaxStatus() {
  taxStatus.checking = false
  taxStatus.state = 'idle'
  taxStatus.normalized = ''
  taxStatus.message = ''
}

function selectCountry(country) {
  form.country = country.code
  form.currency = country.currency
  stepError.value = ''
  resetTaxStatus()
  if (form.taxId.trim()) {
    validateTaxIdNow()
  }
}

function selectVertical(code) {
  form.vertical = code
  stepError.value = ''
}

function onTaxIdInput() {
  stepError.value = ''
  resetTaxStatus()
  if (taxTimer) clearTimeout(taxTimer)
  if (!form.taxId.trim()) return
  taxTimer = setTimeout(() => {
    validateTaxIdNow()
  }, 350)
}

async function validateTaxIdNow() {
  if (taxTimer) {
    clearTimeout(taxTimer)
    taxTimer = null
  }
  const value = form.taxId.trim()
  if (!value) {
    resetTaxStatus()
    return true
  }
  taxStatus.checking = true
  try {
    const res = await call(`${ONBOARDING}.validar_identificador_fiscal`, {
      country: form.country,
      tax_id: value,
    })
    if (res?.valid) {
      taxStatus.state = res.empty ? 'idle' : 'valid'
      taxStatus.normalized = res.normalized || value
      taxStatus.message = ''
      return true
    }
    taxStatus.state = 'invalid'
    taxStatus.normalized = ''
    taxStatus.message =
      res?.message || 'Revisa el formato de tu identificador fiscal.'
    return false
  } catch (error) {
    taxStatus.state = 'invalid'
    taxStatus.normalized = ''
    taxStatus.message = errorText(
      error,
      'No pudimos validar el identificador fiscal. Intenta de nuevo.',
    )
    return false
  } finally {
    taxStatus.checking = false
  }
}

async function goToStep2() {
  stepError.value = ''
  if (!form.country) {
    stepError.value = 'Elige el país donde opera tu negocio.'
    return
  }
  if (!form.companyName.trim()) {
    stepError.value = 'Escribe el nombre de tu negocio para continuar.'
    return
  }
  if (form.taxId.trim()) {
    const ok = await validateTaxIdNow()
    if (!ok) {
      stepError.value =
        taxStatus.message || 'Corrige el identificador fiscal o déjalo vacío.'
      return
    }
  }
  step.value = 2
}

function goToStep3() {
  stepError.value = ''
  if (!form.vertical) {
    stepError.value = 'Elige el giro que mejor describe tu negocio.'
    return
  }
  step.value = 3
}

function nextRequestId() {
  if (activeRequestId) return activeRequestId
  activeRequestId =
    globalThis.crypto?.randomUUID?.() ||
    `inicio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  return activeRequestId
}

async function submit() {
  stepError.value = ''
  const rawCash =
    form.openingCash === '' || form.openingCash === null
      ? 0
      : Number(form.openingCash)
  if (!Number.isFinite(rawCash) || rawCash < 0) {
    stepError.value = 'El saldo inicial en caja no puede ser negativo.'
    return
  }
  submitting.value = true
  const cleanCompany = form.companyName.trim()
  const cleanTaxId = form.taxId.trim()
  const requestId = nextRequestId()
  try {
    const result = await call(`${ONBOARDING}.completar_inicio_rapido`, {
      company_name: cleanCompany,
      country: form.country,
      currency: form.currency,
      vertical: form.vertical,
      team_size: form.teamSize,
      branches: form.branches,
      tax_id: cleanTaxId,
      opening_cash: rawCash,
      request_id: requestId,
    })
    completed.value = result
    activeRequestId = ''
    loadShell({ refresh: true })?.catch?.(() => {})
    toast.success('Tu negocio quedó listo para operar.')
  } catch (error) {
    stepError.value = errorText(
      error,
      'No pudimos activar tu negocio. Revisa tus datos e intenta otra vez.',
    )
    toast.error(stepError.value)
  } finally {
    submitting.value = false
  }
}

async function loadCatalog() {
  loading.value = true
  loadError.value = ''
  try {
    const data = await call(`${ONBOARDING}.obtener_catalogo_inicio`)
    catalog.value = data
    const firstCountry = data?.countries?.[0]
    const current = data?.current || {}
    const initialCountry =
      data?.countries?.find((item) => item.code === current.country) ||
      firstCountry
    if (initialCountry) {
      form.country = initialCountry.code
      form.currency = current.currency || initialCountry.currency
    }
    if (current.company_name && !form.companyName) {
      form.companyName = current.company_name
    }
    if (current.tax_id && !form.taxId) {
      form.taxId = current.tax_id
    }
    if (data?.verticals?.length && !form.vertical) {
      form.vertical = data.verticals[0].code
    }
  } catch (error) {
    loadError.value = errorText(
      error,
      'No pudimos cargar el asistente de inicio. Intenta otra vez.',
    )
  } finally {
    loading.value = false
  }
}

onMounted(loadCatalog)

onBeforeUnmount(() => {
  if (taxTimer) clearTimeout(taxTimer)
})
</script>
