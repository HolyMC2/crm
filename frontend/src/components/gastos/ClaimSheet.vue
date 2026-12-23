<template>
  <!-- The shared sheet (S1 ui/BottomSheet): handle, scrim, back closes it;
       the actions full width at the thumb, «Enviar» last. -->
  <BottomSheet
    :open="open"
    :title="title"
    :subtitle="employeeLine"
    @update:open="(value) => (value ? (open = true) : close())"
  >
    <div data-testid="claim-sheet">
      <div ref="panel" class="space-y-5" data-testid="claim-sheet-body">
        <!-- First, so a sheet that comes back refused says why in view. -->
        <ClaimGuard v-if="refusal" :guard="refusal" @action="onAction" />
        <div
          v-if="problem"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          <strong>{{ problem.title }}.</strong> {{ problem.detail }}
        </div>
        <p v-if="loading" role="status" class="text-sm text-ink-gray-6">
          {{ __('Loading…', null, 'Gastos') }}
        </p>
        <template v-else-if="options">
          <ClaimGuard
            v-if="options.guard && !options.employee && !people.length"
            :guard="options.guard"
          />
          <!-- Nothing can be filed while no expense type has its account: say it
               once, with who sets it up, instead of a dropdown of dead ends. -->
          <template v-else-if="setupBlocked">
            <ClaimGuard :guard="options.types_guard" />
            <p class="text-sm text-ink-gray-6">
              {{
                __(
                  'When your accountant sets up the expense types, this screen fills in as usual.',
                )
              }}
            </p>
          </template>
          <template v-else>
            <p
              v-if="resumed"
              role="status"
              class="rounded-6 bg-surface-gray-2 p-3 text-sm text-ink-gray-8"
            >
              {{
                __(
                  'We did not hear back about the expense you sent. Sending again checks that same expense; it is never filed twice.',
                )
              }}
            </p>

            <!-- Whose expense it is, for whoever may write one down for others. -->
            <ClaimPicker
              v-if="people.length"
              :model-value="form.employee"
              field="employee"
              :label="__('Who paid', null, 'Gastos')"
              :placeholder="__('Choose a person')"
              :search-label="__('Search person', null, 'Gastos')"
              :options="peopleOptions"
              @update:model-value="choosePerson"
            />

            <!-- The receipt: the camera on a phone, a file on a computer. -->
            <section
              class="rounded-7 bg-surface-gray-2 p-3"
              :aria-label="__('Receipt photo')"
              data-field="photo"
            >
              <p class="truncate px-1 text-sm text-ink-gray-7">
                {{ photoLine }}
              </p>
              <img
                v-if="preview"
                :src="preview"
                :alt="__('Receipt photo')"
                class="mt-2 h-40 w-full rounded-6 object-cover"
              />
              <div class="mt-2 flex flex-wrap gap-2">
                <label
                  class="press relative inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-base-medium text-[var(--muelle-on-secondary-container)] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-outline-gray-4"
                >
                  <LucideCamera class="h-4 w-4" />{{
                    form.photo || photos
                      ? __('Replace the photo')
                      : __('Take the receipt photo')
                  }}
                  <input
                    ref="camera"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    class="sr-only"
                    @change="pick"
                  />
                </label>
                <label
                  class="press relative inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-base text-ink-gray-8 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-outline-gray-4"
                >
                  <LucideUpload class="h-4 w-4" />{{ __('Choose a file') }}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    class="sr-only"
                    @change="pick"
                  />
                </label>
              </div>
              <p
                v-if="tried && missing.includes('photo')"
                role="alert"
                class="mt-2 px-1 text-sm text-ink-red-7"
              >
                {{ __('Take the photo of the receipt to send it.') }}
              </p>
            </section>

            <section class="space-y-3" :aria-label="__('The expense')">
              <ClaimPicker
                v-model="form.expense_type"
                field="expense_type"
                :label="__('Type of expense')"
                :placeholder="__('Choose a type')"
                :options="typeOptions"
              />
              <ClaimGuard v-if="typesToSetUp.length" :guard="typesSetupGuard" />
              <div class="grid grid-cols-2 gap-3">
                <Field
                  v-model="form.amount"
                  type="money"
                  data-field="amount"
                  :label="__('Amount ({0})', [options.currency])"
                  :currency="options.currency"
                />
                <Field
                  v-model="form.expense_date"
                  type="date"
                  data-field="expense_date"
                  :label="__('Date', null, 'Gastos')"
                />
              </div>
              <Field
                v-if="options.receipt_no"
                v-model="form.receipt_no"
                data-field="receipt_no"
                maxlength="120"
                autocomplete="off"
                :label="__('Receipt number (optional)')"
              />
              <Field
                v-model="form.description"
                data-field="description"
                maxlength="1000"
                :label="__('Note (optional)')"
              />
              <p v-if="others.length" class="px-4 text-sm text-ink-gray-7">
                {{
                  __('And {0} more lines for {1}', [
                    others.length,
                    money(othersTotal, options.currency),
                  ])
                }}
              </p>
            </section>

            <template v-if="options.employee">
              <ClaimGuard v-if="options.guard" :guard="options.guard" />
              <ClaimPicker
                v-else
                v-model="form.approver"
                field="approver"
                :label="__('Who approves it')"
                :placeholder="__('Choose a person')"
                :options="approverOptions"
                :hint="
                  own && options.approvers.length === 1
                    ? __('Only {0} can approve your expenses.', [
                        approverOptions[0]?.label,
                      ])
                    : ''
                "
              />
            </template>

            <p
              v-if="options.advance"
              class="flex items-start gap-2 rounded-6 bg-surface-gray-2 p-3 text-sm text-ink-gray-8"
            >
              <LucideWallet class="mt-0.5 h-4 w-4 flex-none text-ink-gray-6" />
              <span>
                {{ advanceLine }}
              </span>
            </p>
            <p
              v-if="tried && missing.length"
              role="alert"
              class="text-sm text-ink-red-7"
            >
              {{ __('Missing: {0}', [missingText]) }}
            </p>
          </template>
        </template>
      </div>
    </div>
    <template v-if="canAct" #actions>
      <Button
        class="min-h-11 w-full"
        variant="subtle"
        data-testid="claim-save"
        :label="__('Save as draft')"
        @click="submit(false)"
      />
      <Button
        variant="solid"
        class="min-h-11 w-full"
        :disabled="Boolean(options.guard)"
        data-testid="claim-send"
        :label="__('Send for approval')"
        @click="submit(true)"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import { BottomSheet, Field } from '@/components/ui'
import ClaimGuard from '@/components/gastos/ClaimGuard.vue'
import ClaimPicker from '@/components/gastos/ClaimPicker.vue'
import FilesUploadHandler from '@/components/FilesUploader/filesUploaderHandler'
import { OPEN_LAYER } from '@/composables/shellKeyboard'
import { amountIn } from '@/utils/reparto'
import {
  CLAIM,
  claimApproverOptions,
  claimMissing,
  claimProblem,
  claimRows,
  claimSaving,
  claimTypeOptions,
  claimTypesToSetUp,
  claimsApi,
  keepClaim,
  money,
  pendingOperation,
  resumeNewClaim,
  sendClaim,
  takeKeptClaim,
} from '@/composables/useGastosEmpleados'
import LucideCamera from '~icons/lucide/camera'
import LucideUpload from '~icons/lucide/upload'
import LucideWallet from '~icons/lucide/wallet'

// «Nuevo gasto» / «Enviar a aprobar»: save → photo → send, each replay-safe.
// It closes at the tap and the host shows the expense «Enviando…» while the
// steps run in the queue (claimSaving); a failed step opens it again as typed,
// photo included, with why.
const props = defineProps({
  name: { type: String, default: '' },
  // The record's own payload when editing (document, expenses, photos).
  claim: { type: Object, default: null },
})
const emit = defineEmits(['saved', 'sent'])
const router = useRouter()
const open = defineModel({ type: Boolean, default: false })
const panel = ref(null)
const camera = ref(null)
const options = ref(null)
const loading = ref(false)
const tried = ref(false)
const refusal = ref(null)
const problem = ref(null)
const resumed = ref(false)
const preview = ref('')
const uploaded = ref(false)
const claimName = ref('')
const modified = ref('')
const photos = ref(0)
let opener = null
let gone = false
onBeforeUnmount(() => (gone = true))
const form = reactive({
  employee: '',
  expense_type: '',
  amount: '',
  expense_date: '',
  receipt_no: '',
  description: '',
  approver: '',
  photo: null,
})

// The people an expense may be written down for; none for whoever files only
// their own, and none once the expense exists: its person does not change.
const people = computed(() => options.value?.people || [])
const companies = computed(() => new Set(people.value.map((p) => p.company)))
const peopleOptions = computed(() =>
  people.value.map((p) => ({
    value: p.name,
    label: p.mine
      ? __('{0} (me)', [p.employee_name], 'Gastos')
      : p.employee_name,
    meta: companies.value.size > 1 ? p.company : '',
  })),
)
const own = computed(() =>
  props.name
    ? Boolean(props.claim?.document?.mine)
    : options.value?.employee?.mine !== false,
)
const title = computed(() => {
  if (!props.name) return __('New expense')
  return own.value
    ? __('Your expense')
    : __('Expense of {0}', [props.claim?.document?.employee_name || ''])
})
const employeeLine = computed(() => {
  const employee = options.value?.employee
  if (!employee || people.value.length) return ''
  return [
    props.name && !own.value ? '' : employee.employee_name,
    employee.company,
  ]
    .filter(Boolean)
    .join(' · ')
})
const advanceLine = computed(() => {
  const { remaining, currency } = options.value.advance
  return own.value
    ? __(
        'You have an advance of {0} to settle: it is discounted from this expense when approved.',
        [money(remaining, currency)],
      )
    : __(
        '{0} has an advance of {1} to settle: it is discounted from this expense when approved.',
        [
          options.value.employee?.employee_name || '',
          money(remaining, currency),
        ],
      )
})
// An expense with several lines keeps the ones this sheet does not show.
const others = computed(() => props.claim?.expenses?.slice(1) || [])
const othersTotal = computed(() =>
  others.value.reduce((sum, line) => sum + Number(line.amount || 0), 0),
)
// No expense type has its account yet: the sheet stops at the setup guard.
const setupBlocked = computed(() => Boolean(options.value?.types_guard))
const typeOptions = computed(() => claimTypeOptions(options.value?.types))
const approverOptions = computed(() =>
  claimApproverOptions(options.value?.approvers),
)
const typesToSetUp = computed(() => claimTypesToSetUp(options.value?.types))
const typesSetupGuard = computed(() => ({
  code: 'types_partial',
  message: __(
    '{0} expense types still have no account in {1}: they cannot be used until someone sets them up.',
    [typesToSetUp.value.length, options.value?.employee?.company || ''],
  ),
  actions: [setupAction],
}))
const setupAction = {
  key: 'request_setup',
  what: 'types',
  label: __('Ask for it to be set up'),
}
const canAct = computed(
  () =>
    !loading.value &&
    Boolean(options.value) &&
    !setupBlocked.value &&
    (Boolean(options.value.employee || people.value.length) ||
      !options.value.guard),
)
const blocking = (sending) =>
  claimMissing(form, {
    photos: photos.value,
    sending,
    person: people.value.length > 0,
  })
const missing = computed(() => blocking(true))
const photoLine = computed(() => {
  if (form.photo) return form.photo.name
  if (photos.value)
    return __('Receipt photos on this expense: {0}', [photos.value])
  return __('No receipt photo yet')
})
const LABELS = {
  employee: 'who paid',
  expense_type: 'type of expense',
  amount: 'amount',
  expense_date: 'date',
  approver: 'who approves it',
  photo: 'receipt photo',
}
const missingText = computed(() =>
  missing.value.map((key) => __(LABELS[key])).join(', '),
)

// What this opening saves under: the claim's name, or its own new-expense key.
let key = ''
// A refused send of a new expense opening the sheet again: its key.
let reopening = ''
let openSeq = 0
// «Es otro comprobante»: the receipt looks like one already written down and
// the person said it is another one; and what the refused tap was doing.
let another = false
let wasSending = true
watch(
  open,
  async (value) => {
    if (!value) return
    const mine = ++openSeq
    opener = document.activeElement
    tried.value = false
    // A send that failed after the sheet closed: as typed, photo included.
    const known = props.name || reopening
    const resume = known
      ? { key: known, kept: takeKeptClaim(known) }
      : resumeNewClaim()
    key = resume.key
    const back = resume.kept || null
    reopening = ''
    refusal.value = back?.refusal || null
    problem.value = back?.problem || null
    uploaded.value = back?.progress.uploaded || false
    claimName.value = back?.progress.claimName || props.name
    modified.value =
      back?.progress.modified || props.claim?.document?.modified || ''
    photos.value = back?.progress.photos ?? (props.claim?.photos?.length || 0)
    another = back?.another || false
    wasSending = back?.sending ?? true
    const line = props.claim?.expenses?.[0]
    // Only a save whose answer was lost and that is out of the queue is checked again.
    const pending = pendingOperation(`save:${claimName.value || key}`)
    resumed.value = Boolean(pending) && !back && !claimSaving.has(key)
    const kept = pending?.data?.rows?.[0]
    Object.assign(
      form,
      back?.form || {
        employee: pending?.data?.employee || '',
        expense_type: kept?.expense_type || line?.type || '',
        amount: kept?.amount ?? line?.amount ?? '',
        expense_date: kept?.expense_date || line?.date || '',
        receipt_no: kept?.receipt_no ?? line?.receipt_no ?? '',
        description: kept?.description ?? line?.description ?? '',
        approver: props.claim?.document?.approver || '',
        photo: null,
      },
    )
    setPreview(form.photo)
    options.value = null
    loading.value = true
    try {
      const loaded = await claimsApi('form_options', {
        name: claimName.value,
        ...(form.employee && !claimName.value
          ? { employee: form.employee }
          : {}),
      })
      if (mine !== openSeq) return
      options.value = loaded
      if (!form.employee && people.value.length)
        form.employee = loaded.employee?.name || ''
      if (!form.expense_date) form.expense_date = options.value.today || ''
      if (!form.approver) form.approver = options.value.approver || ''
    } catch (error) {
      if (mine !== openSeq) return
      options.value = null
      problem.value = claimProblem(error)
    } finally {
      if (mine === openSeq) loading.value = false
    }
  },
  { immediate: true },
)

// Another person: who approves it, the types of their company and their
// advance are read again; what was typed stays.
async function choosePerson(value) {
  if (value === form.employee) return
  form.employee = value
  form.approver = ''
  const mine = ++openSeq
  problem.value = null
  try {
    const loaded = await claimsApi('form_options', { employee: value })
    if (mine !== openSeq) return
    options.value = loaded
    form.approver ||= loaded.approver || ''
    if (!typeOptions.value.some((t) => t.value === form.expense_type))
      form.expense_type = ''
  } catch (error) {
    if (mine === openSeq) problem.value = claimProblem(error)
  }
}

function setPreview(file) {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value =
    file && file.type?.startsWith('image/') && typeof URL !== 'undefined'
      ? URL.createObjectURL(file)
      : ''
}
function pick(event) {
  const file = event.target.files?.[0]
  if (!file) return
  form.photo = file
  uploaded.value = false
  setPreview(file)
  event.target.value = ''
}

function close() {
  open.value = false
  nextTick(() => opener?.focus?.())
}

function focusField(key) {
  const node = panel.value?.querySelector(
    `[data-field="${key}"] button, [data-field="${key}"] input, [data-field="${key}"] select, [data-field="${key}"]`,
  )
  node?.scrollIntoView?.({ block: 'nearest' })
  node?.focus?.()
}

function onAction(action) {
  if (action.key === 'take_photo') camera.value?.click()
  else if (action.key === 'next') close()
  else if (action.key === 'another') {
    another = true
    submit(wasSending)
  } else if (action.key === 'open_claim') {
    // «Nuevo gasto» goes on with this one, as typed.
    keepClaim(key, {
      form: { ...form },
      progress: progressNow(),
      sending: wasSending,
    })
    router.push({ name: 'GastoEmpleado', params: { name: action.name } })
  }
}
const progressNow = () => ({
  claimName: claimName.value,
  modified: modified.value,
  uploaded: uploaded.value,
  photos: photos.value,
})

async function upload(name, file) {
  const handler = new FilesUploadHandler()
  try {
    await handler.upload(file, {
      fileObj: file,
      private: true,
      folder: 'Home/Attachments',
      doctype: CLAIM,
      docname: name,
    })
  } catch (error) {
    // The uploader rejects with Frappe's text (e.g. a file too large) or nothing.
    throw typeof error === 'string' ? { message: error } : error
  }
}

// «Guardar» or «Enviar a aprobar» at the tap: the sheet closes and the steps
// run in the queue; refused, it opens again as typed with why.
function submit(sending) {
  if (loading.value) return
  tried.value = true
  refusal.value = null
  problem.value = null
  const first = blocking(sending)[0]
  if (first) return focusField(first)
  wasSending = sending
  const sent = key
  const typed = { ...form }
  const progress = progressNow()
  const other = another
  const type = typeOptions.value.find((t) => t.value === typed.expense_type)
  const person =
    people.value.find((p) => p.name === typed.employee) ||
    options.value?.employee
  const shown = {
    kind: sending ? 'send' : 'save',
    type_label: type?.label || typed.expense_type,
    amount: amountIn(typed.amount),
    currency: options.value?.currency || '',
    employee_name: person?.employee_name || '',
    mine: person?.mine !== false,
    date: typed.expense_date,
    note: String(typed.description || '').trim(),
  }
  const outcome = sendClaim(sent, {
    rows: claimRows(typed, others.value),
    employee: people.value.length ? typed.employee : '',
    another: other,
    approver: typed.approver,
    photo: typed.photo,
    upload: (name) => upload(name, typed.photo),
    sending,
    progress,
    shown,
  })
  close()
  outcome.then((answer) => {
    const result = answer.result
    if (answer.status === 'done' && result?.ok) {
      if (gone) return toast.success(result.message)
      return emit(sending ? 'sent' : 'saved', result, shown)
    }
    keepClaim(sent, {
      form: typed,
      progress,
      sending,
      another: other,
      refusal: answer.status === 'done' ? result : null,
      problem: answer.status === 'done' ? null : answer.problem,
    })
    // Back as typed with why, unless the host moved on or another sheet is
    // open; a new expense then waits for the next «Nuevo gasto».
    if (gone || open.value || document.querySelector(OPEN_LAYER))
      return toast.error(notSent(answer, shown, sent.startsWith('new:')))
    reopening = sent.startsWith('new:') ? sent : ''
    open.value = true
  })
}

// A send the sheet cannot show again: the toast names the expense and says
// why, or that its answer is still to come.
function notSent(answer, shown, isNew) {
  const what = `${shown.type_label} ${money(shown.amount, shown.currency)}`
  if (answer.status === 'unknown')
    return isNew
      ? __('No answer yet about {0}. «New expense» continues it.', [what])
      : __('No answer yet about {0}.', [what])
  const why =
    (answer.status === 'done'
      ? answer.result?.message
      : answer.problem?.detail) || ''
  return shown.kind === 'send'
    ? __('{0} was not sent for approval. {1}', [what, why])
    : __('{0} was not saved. {1}', [what, why])
}
</script>
