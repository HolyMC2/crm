<template>
  <!-- «Facturación electrónica»: the owner turns on CFDI stamping here, step
       by step (facturacion.js). One step is open at a time; its one action
       sits in the sheet's foot. A change of who the invoices are issued to
       (tax details, CSD) waits for the owner's password once per session. -->
  <BottomSheet
    :open="open"
    :title="__('Electronic invoicing', null, CTX)"
    :dismissible="!busy"
    @update:open="(value) => !value && $emit('close')"
  >
    <template v-if="prep?.disponible" #header>
      <div class="flex flex-wrap items-center gap-2" data-fe-estado>
        <StatusChip
          v-if="mode"
          :label="mode.label"
          :tone="mode.tone"
          data-fe-modo
        />
        <span class="min-w-0 flex-1 text-sm text-ink-gray-7">{{
          prep.estado?.titulo
        }}</span>
      </div>
    </template>

    <div
      v-if="!problem && !ready && camino.state === 'cargando'"
      role="status"
      class="space-y-3 py-2"
      data-fe-cargando
    >
      <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
      <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
      <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
    </div>
    <p
      v-else-if="problem"
      role="alert"
      class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
      data-fe-problema
    >
      {{ problem }}
    </p>
    <div v-else class="space-y-3 pb-2">
      <p v-if="ready" class="text-sm text-ink-gray-6" data-fe-ayuda-cuenta>
        {{
          __(
            'These details are for invoices you issue to your customers.',
            null,
            CTX,
          )
        }}
        <RouterLink
          to="/cuenta?tab=facturacion"
          class="font-medium text-ink-gray-8 underline underline-offset-2"
          data-fe-link-cuenta
          @click="emit('close')"
        >
          {{ __('Manage Muelle subscription tax details', null, CTX) }}
        </RouterLink>
      </p>
      <ol class="space-y-2" data-fe-pasos>
        <li
          v-for="(step, index) in steps"
          :key="step.key"
          class="rounded-7 bg-surface-gray-1"
          :data-fe-paso="step.key"
          :data-fe-state="step.state"
        >
          <button
            type="button"
            class="state-layer flex min-h-14 w-full items-center gap-3 rounded-7 px-4 py-2 text-left disabled:cursor-default"
            :class="step.open || step.state === 'done' ? '' : 'opacity-70'"
            :aria-expanded="opened === step.key"
            :aria-controls="`fe-panel-${step.key}`"
            :disabled="!step.open"
            @click="toggleStep(step)"
          >
            <span
              class="flex size-8 flex-none items-center justify-center rounded-full text-sm font-medium"
              :class="
                step.state === 'done'
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : step.state === 'current'
                    ? 'bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
                    : 'bg-surface-gray-3 text-ink-gray-7'
              "
              aria-hidden="true"
            >
              <span v-if="step.state === 'done'" class="lucide-check size-4" />
              <span v-else class="num">{{ index + 1 }}</span>
            </span>
            <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
              step.label
            }}</span>
            <StatusChip :label="chipOf(step).label" :tone="chipOf(step).tone" />
          </button>

          <ExpandTransition>
            <div
              v-if="opened === step.key"
              :id="`fe-panel-${step.key}`"
              class="space-y-3 px-4 pb-4"
              :data-fe-panel="step.key"
            >
              <!-- The owner's password, once per session, before a change of
                 who the invoices are issued to. -->
              <div v-if="askingPassword" class="space-y-2" data-fe-confirmar>
                <Field
                  v-model="password"
                  type="password"
                  autocomplete="current-password"
                  :label="__('Your Muelle password', null, CTX)"
                  :error="passwordError"
                  data-autofocus
                  data-fe-password
                />
              </div>

              <!-- 0 · «Activar»: Boat's account and delivery (cfdiStep.js). -->
              <template v-if="step.key === 'activar'">
                <p
                  v-if="camino.text"
                  role="status"
                  class="flex items-center gap-2 text-base"
                  :class="CAMINO_INK[camino.tone]"
                  data-fe-camino
                >
                  <span
                    v-if="camino.waiting"
                    class="lucide-loader-circle size-5 flex-none animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                  <span class="min-w-0">{{ camino.text }}</span>
                </p>
                <Field
                  v-if="camino.askRfc"
                  v-model="activarRfc"
                  :label="__('RFC of your business', null, CTX)"
                  :error="activarRfcError"
                  :disabled="working"
                  autocapitalize="characters"
                  autocomplete="off"
                  spellcheck="false"
                  maxlength="15"
                  data-fe-activar-rfc
                />
                <p
                  v-if="camino.price"
                  class="num text-base text-ink-gray-9"
                  data-fe-precio
                >
                  {{ camino.price }}
                </p>
                <p
                  v-if="cfdi?.error.value"
                  role="alert"
                  class="text-sm text-ink-red-7"
                  data-fe-camino-error
                >
                  {{ cfdi.error.value }}
                </p>
              </template>

              <!-- 1 · Tax details: from the constancia or typed. -->
              <template v-else-if="step.key === 'datos'">
                <label
                  class="press inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-surface-gray-3 px-4 text-base text-ink-gray-8"
                  :class="
                    !canChange || busy ? 'pointer-events-none opacity-60' : ''
                  "
                  data-fe-constancia
                >
                  <span class="lucide-file-text size-4" aria-hidden="true" />
                  {{ __('Read my tax certificate', null, CTX) }}
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    class="sr-only"
                    :disabled="!canChange || busy"
                    @change="readConstancia"
                  />
                </label>
                <Field
                  v-model="form.rfc"
                  :label="__('RFC', null, CTX)"
                  :error="shownProblems.rfc"
                  :disabled="!canChange || !prep.datos.rfc_editable"
                  autocapitalize="characters"
                  spellcheck="false"
                  maxlength="15"
                  data-fe-rfc
                  @blur="touched.rfc = true"
                />
                <p
                  v-if="!prep.datos.rfc_editable"
                  class="px-4 text-sm text-ink-gray-7"
                  data-fe-rfc-fijo
                >
                  {{ __('Your RFC comes with your CSD.', null, CTX) }}
                </p>
                <Field
                  v-model="form.legal_name"
                  :label="__('Business name', null, CTX)"
                  :error="shownProblems.legal_name"
                  :disabled="!canChange"
                  maxlength="254"
                  data-fe-razon
                  @blur="touched.legal_name = true"
                />
                <Field
                  v-model="form.tax_system"
                  type="select"
                  :label="__('Tax regime', null, CTX)"
                  :placeholder="__('Choose your tax regime', null, CTX)"
                  :options="regimenes"
                  :error="shownProblems.tax_system"
                  :disabled="!canChange"
                  data-fe-regimen
                />
                <Field
                  v-model="form.zip"
                  :label="__('Postal code', null, CTX)"
                  :error="shownProblems.zip"
                  :disabled="!canChange"
                  inputmode="numeric"
                  autocomplete="postal-code"
                  maxlength="5"
                  data-fe-cp
                  @blur="touched.zip = true"
                />
                <template v-if="!prep.datos.con_direccion">
                  <Field
                    v-model="form.street"
                    :label="__('Street and number', null, CTX)"
                    :error="shownProblems.street"
                    :disabled="!canChange"
                    autocomplete="address-line1"
                    data-fe-calle
                    @blur="touched.street = true"
                  />
                  <Field
                    v-model="form.city"
                    :label="__('City', null, CTX)"
                    :error="shownProblems.city"
                    :disabled="!canChange"
                    autocomplete="address-level2"
                    data-fe-ciudad
                    @blur="touched.city = true"
                  />
                </template>
              </template>

              <!-- 2 · CSD: the .cer, the .key and its password, straight to the stamping service. -->
              <template v-else-if="step.key === 'csd'">
                <StatusChip
                  v-if="vence"
                  :label="vence.label"
                  :tone="vence.tone"
                  data-fe-csd-vence
                />
                <label
                  v-for="kind in ['cer', 'key']"
                  :key="kind"
                  class="press flex min-h-14 cursor-pointer items-center gap-3 rounded-6 bg-[var(--muelle-surface-container-highest)] px-4"
                  :class="
                    !canChange || busy ? 'pointer-events-none opacity-60' : ''
                  "
                  :data-fe-archivo="kind"
                >
                  <span
                    class="lucide-file-key size-5 text-ink-gray-7"
                    aria-hidden="true"
                  />
                  <span class="min-w-0 flex-1">
                    <span
                      class="block text-xs text-[var(--muelle-on-surface-variant)]"
                      >{{
                        kind === 'cer'
                          ? __('.cer file', null, CTX)
                          : __('.key file', null, CTX)
                      }}</span
                    >
                    <span class="block truncate text-base text-ink-gray-9">{{
                      csd[kind]?.name || __('Choose', null, CTX)
                    }}</span>
                  </span>
                  <input
                    type="file"
                    :accept="kind === 'cer' ? '.cer' : '.key'"
                    class="sr-only"
                    :disabled="!canChange || busy"
                    @change="(event) => pickCsd(kind, event)"
                  />
                </label>
                <p
                  v-for="kind in ['cer', 'key']"
                  v-show="csdShown[kind]"
                  :key="`${kind}-error`"
                  role="alert"
                  class="px-4 text-sm text-ink-red-7"
                >
                  {{ csdShown[kind] }}
                </p>
                <Field
                  v-model="csd.password"
                  type="password"
                  autocomplete="off"
                  :label="__('CSD password', null, CTX)"
                  :error="csdShown.password"
                  :disabled="!canChange"
                  data-fe-csd-password
                />
              </template>

              <!-- 3 · Carta Manifiesto: signed here with the e.firma, in the provider's frame. -->
              <template v-else-if="step.key === 'manifiesto'">
                <iframe
                  :src="prep.manifiesto_url"
                  :title="__('Carta Manifiesto', null, CTX)"
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
                  class="h-[70vh] w-full rounded-6 bg-white"
                  data-fe-manifiesto
                />
                <a
                  :href="prep.manifiesto_url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex min-h-11 items-center text-base text-ink-gray-8 underline"
                >
                  {{ __('Open it in another window', null, CTX) }}
                </a>
              </template>

              <!-- 4 · Probar: a test invoice in test mode; a check of the account live. -->
              <template v-else-if="step.key === 'probar'">
                <div
                  v-if="prueba"
                  class="flex items-center gap-2"
                  role="status"
                  data-fe-prueba
                >
                  <StatusChip
                    :label="prueba.text"
                    :tone="prueba.ok ? 'success' : 'danger'"
                  />
                  <span
                    v-if="prep.prueba?.cuando"
                    class="text-sm text-ink-gray-7"
                    >{{ formatWhen(prep.prueba.cuando) }}</span
                  >
                </div>
              </template>

              <!-- 5 · The stamping settings. -->
              <template v-else-if="step.key === 'ajustes'">
                <div class="flex min-h-14 items-center gap-3">
                  <label
                    for="fe-al-cobrar"
                    class="min-w-0 flex-1 text-base text-ink-gray-9"
                  >
                    {{ __('Stamp when you charge', null, CTX) }}
                  </label>
                  <AjustesSwitch
                    id="fe-al-cobrar"
                    :model-value="Boolean(prep.ajustes?.timbrar_al_cobrar)"
                    :label="__('Stamp when you charge', null, CTX)"
                    :disabled="!canChange || busy"
                    data-fe-al-cobrar
                    @update:model-value="
                      (value) => setAjuste('timbrar_al_cobrar', value)
                    "
                  />
                </div>
                <div class="flex min-h-14 items-center gap-3">
                  <label
                    for="fe-autofactura"
                    class="min-w-0 flex-1 text-base text-ink-gray-9"
                  >
                    {{ __('Self-invoicing for your customers', null, CTX) }}
                  </label>
                  <AjustesSwitch
                    id="fe-autofactura"
                    :model-value="Boolean(prep.ajustes?.autofactura)"
                    :label="__('Self-invoicing for your customers', null, CTX)"
                    :disabled="!canChange || busy"
                    data-fe-autofactura
                    @update:model-value="
                      (value) => setAjuste('autofactura', value)
                    "
                  />
                </div>
                <Field
                  v-if="series.length"
                  :model-value="prep.ajustes?.serie || ''"
                  type="select"
                  :label="__('Invoice series', null, CTX)"
                  :options="series"
                  :disabled="!canChange || busy || series.length < 2"
                  data-fe-serie
                  @update:model-value="(value) => setAjuste('serie', value)"
                />
                <!-- What a stamp needs from every product: its SAT key, set
                   per group in Productos › Claves SAT. -->
                <RouterLink
                  v-if="prep.claves"
                  :to="prep.claves.hoja"
                  class="press flex min-h-14 items-center gap-3 text-base text-ink-gray-9"
                  data-fe-claves
                  @click="emit('close')"
                >
                  <span class="min-w-0 flex-1">{{
                    __('SAT keys of your products', null, CTX)
                  }}</span>
                  <StatusChip
                    :label="
                      prep.claves.sin_clave
                        ? __(
                            '{0} without a key',
                            [prep.claves.sin_clave.toLocaleString()],
                            CTX,
                          )
                        : __('Complete', null, CTX)
                    "
                    :tone="prep.claves.sin_clave ? 'warning' : 'success'"
                  />
                  <span
                    class="lucide-chevron-right size-5 flex-none text-ink-gray-5"
                    aria-hidden="true"
                  />
                </RouterLink>
              </template>

              <p
                v-if="message && message.step === step.key"
                :role="message.ok ? 'status' : 'alert'"
                class="text-sm"
                :class="message.ok ? 'text-ink-gray-8' : 'text-ink-red-7'"
                data-fe-mensaje
              >
                {{ message.text }}
              </p>
            </div>
          </ExpandTransition>
        </li>
        <li
          v-if="ready && !canChange"
          class="px-1 text-sm text-ink-gray-7"
          data-fe-solo-dueno
        >
          {{ __('Only the owner changes electronic invoicing.', null, CTX) }}
        </li>
      </ol>
    </div>

    <template v-if="(ready ? canChange : true) && action" #actions>
      <Button
        v-if="action.secondary"
        class="min-h-11 w-full"
        :label="action.secondary.label"
        :disabled="busy"
        :data-fe-accion-2="action.secondary.key"
        @click="action.secondary.run"
      />
      <Button
        variant="solid"
        class="min-h-11 w-full"
        :label="action.label"
        :loading="working"
        :disabled="working || action.disabled"
        :data-fe-accion="action.key"
        data-dialog-submit
        @click="action.run"
      />
    </template>
  </BottomSheet>
  <CfdiStepSheet v-if="cfdi" :step="cfdi" />
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import {
  BottomSheet,
  ExpandTransition,
  Field,
  StatusChip,
} from '@/components/ui'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import { loadShell, shellBoot } from '@/composables/muelleShell'
import { appState } from '@/utils/crmCapabilities'
import { errorText } from '@/utils/errorText'
import { cuentaAllowed } from '@/utils/shellRoutes'
import {
  CTX,
  asksPassword,
  confirmarIdentidad,
  csdChip,
  csdProblems,
  currentStep,
  datosDraft,
  datosProblems,
  fromConstancia,
  guardarAjuste,
  guardarDatos,
  leerConstancia,
  loadPreparacion,
  modeChip,
  probar,
  pruebaLine,
  quitarCsd,
  regimenChoices,
  rfcProblem,
  roadView,
  serieOptions,
  stepChip,
  subirCsd,
} from './facturacion'

// The purchase sheets load with the first «Activar».
const CfdiStepSheet = defineAsyncComponent(
  () => import('@/components/cuenta/CfdiStepSheet.vue'),
)

const props = defineProps({
  open: { type: Boolean, default: false },
})
// «changed»: a setting or a step moved; Ajustes del negocio reads its rows again.
const emit = defineEmits(['close', 'changed'])

const prep = ref(null)
const problem = ref('')
const busy = ref(false)
const opened = ref('')
const message = ref(null)
const form = reactive(datosDraft())
const touched = reactive({})
const csd = reactive({ cer: null, key: null, password: '' })
const csdTried = ref(false)
const askingPassword = ref(false)
const password = ref('')
const passwordError = ref('')
const FISCAL_APP = 'erpnext_mexico_compliance'
// The action waiting for the password; it runs again once the session is confirmed.
let retry = null

const canChange = computed(() => Boolean(prep.value?.puede_cambiar))
const mode = computed(() => modeChip(prep.value))
const steps = computed(() => roadView(prep.value))
// The business has its key: the fiscal app's steps take over.
const ready = computed(() => Boolean(prep.value?.disponible))
const vence = computed(() =>
  csdChip(prep.value?.estado, formatDay(prep.value?.estado?.csd_vence)),
)

// «Activar», while there is no key yet: the add-on, its delivery and the RFC.
const router = useRouter()
const cfdi = shallowRef(null)
const camino = computed(() => cfdi.value?.view.value || { state: 'cargando' })
const working = computed(() => busy.value || Boolean(cfdi.value?.busy.value))
const activarRfc = ref('')
const activarRfcTried = ref(false)
const activarRfcError = computed(() =>
  activarRfcTried.value ? rfcProblem(activarRfc.value) : '',
)
const CAMINO_INK = {
  neutral: 'text-ink-gray-8',
  warning: 'text-ink-amber-8',
  danger: 'text-ink-red-7',
  success: 'text-ink-green-8',
}
// The fiscal app may land on the site while this page is open; the boot's list
// of apps stays as it was.
let fiscalApp = false

async function activate() {
  const isOwner = prep.value?.puede_cambiar !== false
  const { createCfdiStep } = await import('@/components/cuenta/cfdiStep')
  // A page opened straight on the sheet: who this person is comes with the boot.
  if (isOwner && !shellBoot.value) await loadShell().catch(() => {})
  cfdi.value ??= createCfdiStep({
    canBuy: () =>
      cuentaAllowed(shellBoot.value) &&
      shellBoot.value.account.available !== false,
    navigate: (to) => {
      emit('close')
      router.push(to)
    },
    arrived,
  })
  if (!props.open) return
  opened.value = 'activar'
  await cfdi.value.start({ isOwner })
  activarRfc.value ||= cfdi.value.negocio.value?.rfc || ''
}
onBeforeUnmount(() => cfdi.value?.dispose())

// Boat says it is delivered: true once the fiscal app has the key.
async function arrived() {
  let next
  try {
    next = await loadPreparacion()
  } catch {
    return false
  }
  if (!next?.disponible) return false
  fiscalApp = true
  apply(next)
  emit('changed')
  return true
}

// The RFC on screen, checked before anything else happens; null stops the tap.
function rfcToSave() {
  if (!camino.value.askRfc) return ''
  activarRfcTried.value = true
  return activarRfcError.value ? null : activarRfc.value
}
const ACTIVAR = {
  buy: () => {
    const rfc = rfcToSave()
    if (rfc !== null) cfdi.value.buy(rfc)
  },
  save: () => {
    const rfc = rfcToSave()
    if (rfc !== null) cfdi.value.retry(rfc)
  },
  retry: () => cfdi.value.retry(),
  resume: () => cfdi.value.resume(),
  check: () => cfdi.value.check(),
  help: () => cfdi.value.help(),
}
const regimenes = computed(() =>
  regimenChoices(prep.value?.regimenes, form.rfc),
)
const series = computed(() => serieOptions(prep.value?.ajustes))
const prueba = computed(() => pruebaLine(prep.value?.prueba, prep.value))
const problems = computed(() =>
  datosProblems(form, {
    conDireccion: Boolean(prep.value?.datos?.con_direccion),
    rfcEditable: Boolean(prep.value?.datos?.rfc_editable),
  }),
)
// A field says what is wrong once it was left, or after a save was tried.
const shownProblems = computed(() =>
  Object.fromEntries(
    Object.entries(problems.value).filter(
      ([field]) => touched[field] || touched.all,
    ),
  ),
)
const csdErrors = computed(() => csdProblems(csd))
const csdShown = computed(() => (csdTried.value ? csdErrors.value : {}))

function chipOf(step) {
  if (step.key === 'activar' && !ready.value) return camino.value.chip
  return stepChip(step.state)
}

function formatDay(value) {
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
}
function formatWhen(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
}

function apply(next, { follow = true } = {}) {
  if (!next) return
  prep.value = next
  Object.assign(form, datosDraft(next.datos))
  for (const key of Object.keys(touched)) delete touched[key]
  if (follow || !opened.value) opened.value = currentStep(next)
}

async function load(refresh = false) {
  problem.value = ''
  try {
    if (fiscalApp || appState(FISCAL_APP) !== 'missing') {
      const next = await loadPreparacion(refresh).catch((error) => {
        // The site's list of apps could not be read: the app may not be there.
        if (fiscalApp || appState(FISCAL_APP) === 'present') throw error
        return null
      })
      if (next?.disponible) return apply(next)
      prep.value = next
    }
    await activate()
  } catch (error) {
    problem.value = errorText(
      error,
      __('Electronic invoicing could not open. Try again.', null, CTX),
    )
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) return cfdi.value?.stop()
    message.value = null
    activarRfcTried.value = false
    askingPassword.value = false
    password.value = ''
    retry = null
    load()
  },
  { immediate: true },
)

function toggleStep(step) {
  if (!step.open) return
  opened.value = opened.value === step.key ? '' : step.key
  message.value = null
}

function say(step, ok, text) {
  message.value = text ? { step, ok, text } : null
}

// One write at a time. A refusal that waits for the password opens the password
// field and keeps `again` (the action itself, with what the owner typed or
// chose still on screen); «Confirmar» runs it once the session is confirmed.
async function run(step, work, again = null) {
  if (busy.value) return
  busy.value = true
  message.value = null
  try {
    const answer = await work()
    if (asksPassword(answer)) {
      askingPassword.value = true
      passwordError.value = ''
      retry = again
      return
    }
    return answer
  } catch (error) {
    say(
      step,
      false,
      errorText(error, __('It did not go through. Try again.', null, CTX)),
    )
  } finally {
    busy.value = false
  }
}

async function confirm() {
  if (busy.value || !password.value) {
    passwordError.value = password.value
      ? ''
      : __('Type your password.', null, CTX)
    return
  }
  busy.value = true
  let answer
  try {
    answer = await confirmarIdentidad(password.value)
  } catch (error) {
    answer = {
      ok: false,
      mensaje: errorText(
        error,
        __('It did not go through. Try again.', null, CTX),
      ),
    }
  } finally {
    busy.value = false
  }
  password.value = ''
  if (!answer?.ok) {
    passwordError.value =
      answer?.mensaje || __('That password is not right.', null, CTX)
    return
  }
  askingPassword.value = false
  passwordError.value = ''
  const again = retry
  retry = null
  await again?.()
}

async function readConstancia(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  const answer = await run('datos', () =>
    leerConstancia(prep.value.company, file),
  )
  if (!answer) return
  if (!answer.ok) return say('datos', false, answer.mensaje)
  Object.assign(
    form,
    fromConstancia(form, answer.datos, {
      rfcEditable: Boolean(prep.value?.datos?.rfc_editable),
    }),
  )
  touched.all = true
  say('datos', true, __('Check what we read and save it.', null, CTX))
}

async function saveDatos() {
  touched.all = true
  if (Object.keys(problems.value).length) return
  const answer = await run(
    'datos',
    () =>
      guardarDatos(prep.value.company, form, {
        conDireccion: Boolean(prep.value?.datos?.con_direccion),
      }),
    saveDatos,
  )
  if (!answer) return
  if (answer.problemas) {
    touched.all = true
    return say('datos', false, answer.mensaje)
  }
  if (answer.preparacion) apply(answer.preparacion)
  emit('changed')
  if (answer.ok) toast.success(answer.mensaje)
  else say('datos', false, answer.mensaje)
}

function pickCsd(kind, event) {
  csd[kind] = event.target.files?.[0] || null
}

async function uploadCsd() {
  csdTried.value = true
  if (Object.keys(csdErrors.value).length) return
  const files = { cer: csd.cer, key: csd.key, password: csd.password }
  const answer = await run(
    'csd',
    () => subirCsd(prep.value.company, files),
    uploadCsd,
  )
  if (!answer) return
  if (answer.clave === 'password') csd.password = ''
  if (!answer.ok) return say('csd', false, answer.mensaje)
  Object.assign(csd, { cer: null, key: null, password: '' })
  csdTried.value = false
  toast.success(
    answer.aviso ? `${answer.mensaje} ${answer.aviso}` : answer.mensaje,
  )
  emit('changed')
  await load()
}

async function removeCsd() {
  const answer = await run(
    'csd',
    () => quitarCsd(prep.value.company),
    removeCsd,
  )
  if (!answer) return
  say('csd', Boolean(answer.ok), answer.mensaje)
  if (answer.ok) await load()
}

async function signed() {
  await run('manifiesto', async () => {
    await load(true)
    return {}
  })
  if (opened.value === 'manifiesto')
    say('manifiesto', false, prep.value?.estado?.detalle)
}

async function test() {
  const answer = await run('probar', () => probar(prep.value.company))
  if (!answer) return
  if (answer.preparacion) apply(answer.preparacion, { follow: answer.ok })
  if (answer.ok) {
    toast.success(answer.mensaje)
    emit('changed')
  } else say('probar', false, answer.mensaje)
}

async function setAjuste(clave, valor) {
  const value = clave === 'serie' ? valor : valor ? 1 : 0
  const answer = await run('ajustes', () =>
    guardarAjuste(prep.value.company, clave, value),
  )
  if (!answer) return
  apply(answer, { follow: false })
  emit('changed')
}

// The one action in the foot: the open step's (or «Confirmar» while the password is asked).
const action = computed(() => {
  if (!ready.value) {
    const next = camino.value.action
    if (!next || problem.value || opened.value !== 'activar') return null
    return { ...next, run: ACTIVAR[next.key] }
  }
  if (askingPassword.value)
    return { key: 'confirmar', label: __('Confirm', null, CTX), run: confirm }
  const accion = prep.value?.estado?.accion
  switch (opened.value) {
    case 'datos':
      return {
        key: 'datos',
        label: __('Save tax details', null, CTX),
        run: saveDatos,
      }
    case 'csd':
      if (prep.value?.modo !== 'live') return null
      return {
        key: 'csd',
        // «Subir CSD nuevo» when the server asks for the one that replaces it.
        label:
          accion?.tipo === 'csd' ? accion.label : __('Upload CSD', null, CTX),
        run: uploadCsd,
        secondary:
          accion?.tipo === 'quitar_csd'
            ? { key: 'quitar_csd', label: accion.label, run: removeCsd }
            : null,
      }
    case 'manifiesto':
      return {
        key: 'manifiesto',
        label: __('I signed it', null, CTX),
        run: signed,
      }
    case 'probar':
      return { key: 'probar', label: __('Test', null, CTX), run: test }
    default:
      return null
  }
})
</script>
