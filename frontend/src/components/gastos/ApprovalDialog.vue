<template>
  <PowerSheet v-model="open" kind="approval" :title="title">
    <div class="space-y-4">
      <p v-if="reason" class="text-base text-ink-gray-7">{{ reason }}</p>
      <p v-if="loading" role="status" class="text-sm text-ink-gray-6">
        {{ __('Looking for who can help…') }}
      </p>
      <template v-else-if="options">
        <FormControl
          v-if="options.candidates.length"
          v-model="assignee"
          type="select"
          data-field="assignee"
          :label="__('Who should do it')"
          :options="[
            { label: __('Choose a person'), value: '' },
            ...options.candidates.map((c) => ({
              label: c.full_name,
              value: c.user,
            })),
          ]"
        />
        <p
          v-else-if="options.fallback_to?.length"
          class="rounded-6 bg-surface-gray-2 p-3 text-sm"
        >
          {{
            claim
              ? __(
                  'Nobody here can do it yet. It goes to {0}, with this expense attached.',
                  [options.fallback_to.join(', ')],
                )
              : __(
                  'Nobody here can do it yet. It goes to {0}, with this bill attached.',
                  [options.fallback_to.join(', ')],
                )
          }}
        </p>
        <p
          v-else
          role="alert"
          class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
        >
          {{
            __(
              'Nobody else on this site can do it: the request would come back to you. Resolve it here instead.',
            )
          }}
        </p>
        <p v-if="reachable" class="text-sm text-ink-gray-6">
          {{
            __(
              'It waits in their Pendientes, under To approve, and in their notifications until it is done.',
            )
          }}
        </p>
        <FormControl
          v-if="reachable"
          v-model="note"
          type="textarea"
          :label="__('Note (optional)')"
          :placeholder="__('E.g. the landlord asks for it before Friday')"
        />
      </template>
      <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <Button
        class="min-h-11 sm:min-h-8"
        :label="__('Close', null, 'Gastos')"
        @click="open = false"
      />
      <Button
        variant="solid"
        class="min-h-11 sm:min-h-8"
        data-testid="approval-send"
        :label="__('Send request')"
        :disabled="!reachable || (options.candidates.length && !assignee)"
        @click="send"
      />
    </template>
  </PowerSheet>
</template>
<script>
// A refused or unanswered ask, per record and step, for the next opening on
// it (this page or a later one): who, the note, why, the options read, and
// its request id while its answer is unknown.
const keptAsks = new Map()
const askKey = (ask) => `${ask.doctype}|${ask.name}|${ask.action}`
</script>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Button, FormControl, toast } from 'frappe-ui'
import PowerSheet from '@/components/power/PowerSheet.vue'
import { OPEN_LAYER } from '@/composables/shellKeyboard'
import {
  gastosApi,
  problemOf,
  requestId,
  sendAsk,
} from '@/composables/useGastos'

// «Pedir aprobación»: assign this exact bill to someone who can do the step
// (or the administrators), deduplicated by the server. It answers at the tap:
// the sheet closes with «Enviada a …» and the ask queues; a refusal opens it
// again with the person and the note kept, and why. An answer about a record
// the host no longer shows touches nothing on screen: a refusal is a toast
// that names it and opens it.
const props = defineProps({
  name: { type: String, required: true },
  action: { type: String, default: '' },
  reason: { type: String, default: '' },
  // A supplier bill by default; «De empleados» asks about an Expense Claim.
  doctype: { type: String, default: 'Purchase Invoice' },
  // Whom the record is about (the supplier, the employee), for a toast after the host moved on.
  label: { type: String, default: '' },
})
// `sent`: the server's answer, with the record's open asks (`assignments`).
const emit = defineEmits(['sent'])
const open = defineModel({ type: Boolean, default: false })
const router = useRouter()
const options = ref(null)
const loading = ref(false)
const assignee = ref('')
const note = ref('')
const problem = ref('')
// One request id per opening: a resend after a lost answer is the same ask.
let rid = requestId()
// An unanswered ask opened again: sent as it was, it keeps its request id.
let resend = null
let gone = false
onBeforeUnmount(() => (gone = true))

const claim = computed(() => props.doctype === 'Expense Claim')
// Someone other than the asker can receive it (a candidate or a named administrator).
const reachable = computed(
  () =>
    !!options.value &&
    (options.value.candidates.length > 0 ||
      options.value.fallback_to?.length > 0 ||
      // An older server without `fallback_to` still names «the administrators».
      (options.value.fallback_to === undefined && !!options.value.fallback)),
)
const title = computed(() =>
  claim.value
    ? {
        decide: __('Ask someone to approve this expense'),
        reimburse: __('Ask someone to reimburse this expense'),
        review: __('Ask the accountant to correct this expense'),
      }[props.action] || __('Ask for approval')
    : {
        pay: __('Ask someone to pay this bill'),
        submit: __('Ask someone to register this bill'),
        review: __('Ask for a review of this bill'),
      }[props.action] || __('Ask for approval'),
)

const askFor = () => ({
  name: props.name,
  action: props.action,
  doctype: props.doctype,
})
const sameAsk = (a, b) =>
  !!a &&
  !!b &&
  ['name', 'action', 'doctype', 'assignee', 'note'].every(
    (key) => a[key] === b[key],
  )

watch(open, async (value) => {
  if (!value) return
  const asked = askFor()
  const back = keptAsks.get(askKey(asked))
  keptAsks.delete(askKey(asked))
  resend = back?.rid ? { rid: back.rid, typed: back.typed } : null
  rid = requestId()
  if (back) {
    // Refused or never answered: as typed, with why.
    options.value = back.options
    assignee.value = back.typed.assignee
    note.value = back.typed.note
    problem.value = back.problem
    return
  }
  options.value = null
  assignee.value = ''
  note.value = props.action === 'review' ? props.reason : ''
  problem.value = ''
  loading.value = true
  try {
    options.value = await gastosApi('approval_options', asked)
  } catch (error) {
    problem.value = problemOf(error).detail
  } finally {
    loading.value = false
  }
})

// Who the ask goes to: the person chosen, or the administrators it falls back to.
function recipients() {
  if (options.value.candidates.length)
    return (
      options.value.candidates.find((c) => c.user === assignee.value)
        ?.full_name || assignee.value
    )
  return (
    (options.value.fallback_to || []).join(', ') || __('the administrators')
  )
}

// The host still shows the record (and the step) this ask was about.
const stillHere = (typed) =>
  !gone &&
  ['name', 'action', 'doctype'].every((key) => typed[key] === props[key])

function send() {
  if (!reachable.value || (options.value.candidates.length && !assignee.value))
    return
  const typed = { ...askFor(), assignee: assignee.value, note: note.value }
  // An unanswered ask sent again as it was keeps its request id.
  const id = resend && sameAsk(resend.typed, typed) ? resend.rid : rid
  const read = options.value
  const who = recipients()
  const about = props.label
  resend = null
  const shown = toast(__('Sent to {0} · saving', [who]))
  open.value = false
  sendAsk(id, typed).then((answer) => {
    if (answer.status === 'done') {
      const result = answer.result
      // Another record's page reads its own asks; the toast names the record.
      const here = stillHere(typed)
      toast.success(sentLine(result, typed, here ? '' : about), { id: shown })
      if (here) emit('sent', result)
      return
    }
    toast.dismiss(shown)
    keptAsks.set(askKey(typed), {
      typed,
      options: read,
      problem: answer.problem.detail,
      rid: answer.status === 'unknown' ? id : null,
    })
    // Back as typed, unless the page moved on or another sheet is open.
    if (stillHere(typed) && !open.value && !document.querySelector(OPEN_LAYER))
      open.value = true
    else if (stillHere(typed)) toast.error(answer.problem.detail)
    else elsewhere(typed, about, answer)
  })
}

// The ask was about a record the page no longer shows: why, and the record
// one tap away (the sheet opens there as typed).
function elsewhere(typed, about, answer) {
  const isClaim = typed.doctype === 'Expense Claim'
  const lost = answer.status === 'unknown'
  const message = isClaim
    ? lost
      ? __("No answer yet about the request on {0}'s expense.", [about])
      : __("The request about {0}'s expense was not sent. {1}", [
          about,
          answer.problem.detail,
        ])
    : lost
      ? __('No answer yet about the request on the bill from {0}.', [about])
      : __('The request about the bill from {0} was not sent. {1}', [
          about,
          answer.problem.detail,
        ])
  toast.error(message, {
    action: {
      label: isClaim ? __('Open expense') : __('Open bill'),
      onClick: () =>
        router.push({
          name: isClaim ? 'GastoEmpleado' : 'GastoFactura',
          params: { name: typed.name },
        }),
    },
  })
}

// `about` names the record when the host has moved on to another one.
function sentLine(result, typed, about = '') {
  const who = (result.assigned || []).join(', ')
  const isClaim = typed.doctype === 'Expense Claim'
  if (about && isClaim)
    return result.created
      ? __("{0}'s expense: request sent to {1}.", [about, who])
      : __("{0}'s expense: {1} already has it in their pending list.", [
          about,
          who,
        ])
  if (about)
    return result.created
      ? __('Bill from {0}: request sent to {1}.', [about, who])
      : __('Bill from {0}: {1} already has it in their pending list.', [
          about,
          who,
        ])
  if (result.created) return __('Request sent to {0}.', [who])
  return isClaim
    ? __('{0} already has this expense in their pending list.', [who])
    : __('{0} already has this bill in their pending list.', [who])
}
</script>
