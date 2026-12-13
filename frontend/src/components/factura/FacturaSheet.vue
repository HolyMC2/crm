<template>
  <!-- One sheet for a sale's invoice. «Timbrar» and «Corregir factura» share
       the receptor's form (the corrected invoice replaces this one in the SAT
       in the same step); «Cancelar» asks why in plain words and sends a
       mistake that is redone to «Corregir»; «Reenviar» asks for the mail. -->
  <BottomSheet
    :open="open"
    :title="copy.title"
    :subtitle="copy.subtitle"
    :dismissible="!busy"
    @update:open="(value) => !busy && emit('update:open', value)"
  >
    <div
      v-if="loading"
      role="status"
      :aria-label="__('Loading')"
      class="space-y-2 pb-2"
    >
      <div class="skel h-14 rounded-6" />
      <div class="skel h-14 rounded-6" />
      <div class="skel h-14 rounded-6" />
    </div>
    <div v-else-if="!ctx" role="alert" class="pb-2 text-base text-ink-red-7">
      {{ error }}
      <button type="button" :class="[BTN.tonal, 'mt-2']" @click="load">
        {{ __('Retry', null, CTX) }}
      </button>
    </div>
    <form
      v-else-if="isForm"
      class="space-y-2 pb-2"
      novalidate
      data-testid="factura-form"
      @submit.prevent="submit"
    >
      <Field
        v-model="form.tax_id"
        :label="__('RFC', null, CTX)"
        :error="shown.tax_id"
        required
        autocapitalize="characters"
        autocomplete="off"
        maxlength="13"
        data-autofocus
        data-testid="factura-rfc"
        @update:model-value="onRfc"
      />
      <Field
        v-model="form.customer_name"
        :label="__('Name on the invoice', null, CTX)"
        :error="shown.customer_name"
        required
        autocomplete="off"
        data-testid="factura-nombre"
      />
      <Field
        v-model="form.tax_regime"
        type="select"
        :label="__('Tax regime', null, CTX)"
        :options="regimes"
        :placeholder="__('Choose', null, CTX)"
        :error="shown.tax_regime"
        required
        data-testid="factura-regimen"
      />
      <Field
        v-model="form.zip_code"
        :label="__('Postal code', null, CTX)"
        :error="shown.zip_code"
        required
        inputmode="numeric"
        maxlength="5"
        data-testid="factura-cp"
      />
      <Field
        v-model="form.mx_cfdi_use"
        type="select"
        :label="__('What the invoice is for', null, CTX)"
        :options="uses"
        :placeholder="__('Choose', null, CTX)"
        :error="shown.mx_cfdi_use"
        required
        data-testid="factura-uso"
      />
      <Field
        v-if="payments.length"
        v-model="form.mx_payment_mode"
        type="select"
        :label="__('How it was paid', null, CTX)"
        :options="payments"
        :placeholder="__('Choose', null, CTX)"
        :error="shown.mx_payment_mode"
        required
        data-testid="factura-forma"
      />
      <Field
        v-if="mode === 'timbrar' && ctx.relacion"
        v-model="form.mx_return_relationship"
        type="select"
        :label="__('What this credit note returns', null, CTX)"
        :options="ctx.relacion.options"
        data-testid="factura-relacion"
      />
    </form>
    <div
      v-else-if="mode === 'cancelar'"
      role="radiogroup"
      :aria-label="copy.title"
      class="pb-2"
    >
      <div class="flex flex-col gap-0.5 overflow-hidden rounded-7">
        <button
          v-for="reason in ctx.motivos"
          :key="reason.code"
          type="button"
          role="radio"
          :aria-checked="motive === reason.code"
          class="state-layer flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left text-base"
          :class="
            motive === reason.code
              ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
              : 'bg-[var(--muelle-surface-container-low)] text-ink-gray-9'
          "
          :data-motivo="reason.code"
          @click="motive = reason.code"
        >
          <span class="min-w-0 flex-1">{{ reason.label }}</span>
          <span
            v-if="motive === reason.code"
            class="lucide-check size-5 flex-none"
            aria-hidden="true"
          />
        </button>
        <button
          v-if="cfdi?.puede?.corregir"
          type="button"
          class="state-layer flex min-h-14 w-full items-center gap-3 bg-[var(--muelle-surface-container-low)] px-4 py-2 text-left text-base text-ink-gray-9"
          data-testid="factura-ir-a-corregir"
          @click="emit('mode', 'corregir')"
        >
          <span class="min-w-0 flex-1">{{
            __('It has a mistake and must be redone', null, CTX)
          }}</span>
          <span
            class="lucide-chevron-right size-4 flex-none text-ink-gray-5"
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
    <form v-else class="pb-2" novalidate @submit.prevent="submit">
      <Field
        v-model="email"
        type="email"
        :label="__('Email', null, CTX)"
        :error="
          tried && !emailOk ? __('Type the email address.', null, CTX) : ''
        "
        required
        autocomplete="email"
        data-autofocus
        data-testid="factura-correo"
      />
    </form>
    <p
      v-if="ctx && error"
      role="alert"
      class="pb-2 text-base text-ink-red-7"
      data-testid="factura-error"
    >
      {{ error }}
    </p>
    <template v-if="ctx" #actions>
      <!-- With the button, never under the list: on a short phone the list scrolls and this must not. -->
      <p
        v-if="mode === 'cancelar' && consequence"
        role="status"
        :class="[
          'text-sm',
          chosen.alcance === 'venta'
            ? 'rounded-6 bg-surface-amber-1 p-3 text-ink-amber-8'
            : 'px-1 text-ink-gray-7',
        ]"
        :data-alcance="chosen.alcance"
        data-testid="factura-consecuencia"
      >
        {{ consequence }}
      </p>
      <button
        type="button"
        :class="mode === 'cancelar' ? BTN.danger : BTN.filled"
        :disabled="busy || (mode === 'cancelar' && !motive)"
        data-dialog-submit
        data-testid="factura-confirmar"
        @click="submit"
      >
        <span
          v-if="busy"
          class="lucide-loader-circle size-5 animate-spin"
          aria-hidden="true"
        />
        {{ copy.confirm }}
      </button>
      <button
        type="button"
        :class="BTN.text"
        :disabled="busy"
        @click="emit('update:open', false)"
      >
        {{ __('Back', null, CTX) }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import { BottomSheet, Field } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { errorText } from '@/utils/errorText'
import {
  CTX,
  cancelConsequence,
  cancelInvoice,
  cancelLabel,
  correct,
  findByRfc,
  hasProblems,
  isGenericRfc,
  loadContext,
  normRfc,
  paymentOptions,
  problems,
  regimeOptions,
  resend,
  stamp,
  startForm,
  useOptions,
} from './factura'

const props = defineProps({
  open: { type: Boolean, default: false },
  // 'timbrar' | 'corregir' | 'cancelar' | 'reenviar'
  mode: { type: String, default: 'timbrar' },
  name: { type: String, required: true },
  /** The ticket's `cfdi` block: its state and what this person may do. */
  cfdi: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'mode', 'done', 'reload'])

const ctx = ref(null)
const loading = ref(false)
const busy = ref(false)
const tried = ref(false)
const error = ref('')
const motive = ref('')
const email = ref('')
const form = reactive(startForm(null))

const isForm = computed(
  () => props.mode === 'timbrar' || props.mode === 'corregir',
)
const chosen = computed(
  () => (ctx.value?.motivos || []).find((r) => r.code === motive.value) || null,
)
const consequence = computed(() => cancelConsequence(chosen.value))
const copy = computed(
  () =>
    ({
      timbrar: {
        title: __('Stamp the invoice', null, CTX),
        subtitle: props.name,
        confirm: __('Stamp', null, CTX),
        done: __('Invoice stamped', null, CTX),
      },
      corregir: {
        title: __('Correct the invoice', null, CTX),
        subtitle: __(
          'The corrected invoice is issued and this one is cancelled in the SAT.',
          null,
          CTX,
        ),
        confirm: __('Correct the invoice', null, CTX),
        done: __('Invoice corrected', null, CTX),
      },
      cancelar: {
        title: __('Why is it cancelled?', null, CTX),
        subtitle: props.name,
        confirm: cancelLabel(chosen.value),
        done: __('Cancellation requested', null, CTX),
      },
      reenviar: {
        title: __('Send the invoice by email', null, CTX),
        subtitle: props.name,
        confirm: __('Send', null, CTX),
        done: __('Invoice sent', null, CTX),
      },
    })[props.mode],
)
const regimes = computed(() => regimeOptions(ctx.value, form.tax_id))
const uses = computed(() => useOptions(ctx.value, form))
const payments = computed(() => paymentOptions(ctx.value))
const found = computed(() => problems(form, ctx.value))
const shown = computed(() =>
  tried.value
    ? found.value
    : Object.fromEntries(Object.keys(found.value).map((key) => [key, ''])),
)
const emailOk = computed(() => /^\S+@\S+\.\S+$/.test(email.value.trim()))

async function load() {
  loading.value = true
  error.value = ''
  tried.value = false
  motive.value = ''
  try {
    const read = await loadContext(props.name)
    Object.assign(form, startForm(read))
    email.value = read.correo || ''
    ctx.value = read
  } catch (e) {
    ctx.value = null
    error.value = errorText(e, __('Could not read the invoice.', null, CTX))
  } finally {
    loading.value = false
  }
}

/** A sale to the general public takes the data of whoever asks for the invoice: a known RFC fills the rest. */
async function onRfc(value) {
  const rfc = normRfc(value)
  if (props.mode !== 'timbrar' || ctx.value?.receptor?.customer) return
  form.customer = null
  if (rfc.length < 12 || isGenericRfc(rfc)) return
  const known = await findByRfc(rfc).catch(() => null)
  if (!known || normRfc(form.tax_id) !== rfc) return
  Object.assign(form, {
    customer: known.customer,
    customer_name: form.customer_name || known.customer_name || '',
    tax_regime: form.tax_regime || known.tax_regime || '',
    zip_code: form.zip_code || known.zip_code || '',
    mx_cfdi_use: form.mx_cfdi_use || known.mx_cfdi_use || '',
  })
}

function send() {
  if (props.mode === 'timbrar') return stamp(props.name, form, ctx.value)
  if (props.mode === 'corregir') return correct(props.name, form, ctx.value)
  if (props.mode === 'cancelar') return cancelInvoice(props.name, motive.value)
  return resend(props.name, email.value)
}

async function submit() {
  if (busy.value) return
  tried.value = true
  error.value = ''
  if (isForm.value && hasProblems(found.value)) return
  if (props.mode === 'cancelar' && !motive.value) return
  if (props.mode === 'reenviar' && !emailOk.value) return
  busy.value = true
  try {
    const state = await send()
    toast.success(
      props.mode === 'corregir' && state?.correccion?.etapa
        ? __(
            'The corrected invoice was issued; the SAT is cancelling the other one.',
            null,
            CTX,
          )
        : copy.value.done,
    )
    emit('done', state)
    emit('update:open', false)
  } catch (e) {
    error.value = errorText(
      e,
      __('It could not be done. Try again.', null, CTX),
    )
    // A correction can fail after its corrected invoice was issued: the ticket knows where it stands.
    if (props.mode === 'corregir') emit('reload')
  } finally {
    busy.value = false
  }
}

// The ticket read again shows a correction under way: what can be asked of it is on the ticket, not in this form.
watch(
  () => props.cfdi?.correccion?.etapa,
  (stage) => {
    if (!stage || !props.open || props.mode !== 'corregir') return
    if (error.value) toast.error(error.value)
    emit('update:open', false)
  },
)

watch(
  () => [props.open, props.name],
  ([open]) => open && load(),
  { immediate: true },
)
watch(
  () => props.mode,
  () => {
    tried.value = false
    error.value = ''
  },
)
</script>
