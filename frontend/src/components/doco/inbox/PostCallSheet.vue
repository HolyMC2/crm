<!--
  Post-llamada (spec 4.4). A bottom sheet the inbox opens when a call the agent
  handled ends: it receives a `doco_marketing:call_ended` socket payload (the page
  wires the socket and calls `open(payload)` — see the mount patch in the S7
  report). The agent picks an outcome, optionally leaves a note and schedules a
  "call back tomorrow 9:00" follow-up, then Guardar/Omitir.

  Self-contained: emits nothing outside itself, drives its own open state, calls
  doco_marketing.api.postcall.log_outcome directly. «Guardar» closes the sheet at
  the tap and the outcome saves behind it; a refusal opens it again as chosen,
  with the reason. Reuses the .sheet-in entrance
  (index.css) — bottom sheet on mobile, floating card bottom-right on desktop.

  The note is rendered nowhere here (it's sent to the server, which escapes it);
  everything shown is our own controlled label text.
-->
<template>
  <div v-if="visible">
    <!-- backdrop: tap to dismiss (same as Omitir) -->
    <div class="fixed inset-0 z-40 bg-black/40" @click="skip" />

    <div
      ref="sheetEl"
      role="dialog"
      aria-modal="true"
      :aria-label="__('Llamada terminada')"
      tabindex="-1"
      class="sheet-in fixed inset-x-0 bottom-0 z-50 flex max-h-[85vh] flex-col overflow-y-auto rounded-t-8 bg-surface-base px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+16px)] shadow-[0_-8px_32px_rgba(0,0,0,.18)] sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[380px] sm:rounded-8 sm:pb-4"
      @keydown.esc="skip"
    >
      <div
        class="mx-auto mb-2.5 h-1 w-10 flex-none rounded-full bg-surface-gray-4 sm:hidden"
        aria-hidden="true"
      />

      <!-- header -->
      <div class="mb-2 flex items-start justify-between gap-2">
        <div>
          <div class="text-[0.84375rem] font-semibold text-ink-gray-8">
            {{ __('Llamada terminada') }}
          </div>
          <div class="mt-0.5 text-[0.71875rem] text-ink-gray-5">
            {{ directionLabel }} · {{ duration }} · {{ counterpart }}
          </div>
        </div>
        <button
          type="button"
          class="press flex size-7 flex-none items-center justify-center rounded-6 text-ink-gray-5 hover:bg-surface-gray-2"
          :aria-label="__('Omitir')"
          @click="skip"
        >
          ✕
        </button>
      </div>

      <!-- outcome chips -->
      <div
        class="mb-1 text-[0.65625rem] font-bold uppercase tracking-[.08em] text-ink-gray-4"
      >
        {{ __('Resultado') }}
      </div>
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="o in outcomes"
          :key="o.value"
          type="button"
          :aria-pressed="outcome === o.value"
          class="press inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[0.78125rem] font-medium"
          :class="
            outcome === o.value
              ? 'border-outline-blue-4 bg-surface-blue-2 text-ink-blue-9'
              : 'border-outline-gray-2 bg-surface-base text-ink-gray-7 hover:bg-surface-gray-2'
          "
          @click="outcome = o.value"
        >
          <span aria-hidden="true">{{ o.emoji }}</span
          >{{ __(o.label) }}
        </button>
      </div>

      <!-- note -->
      <label class="mt-3 block">
        <span class="text-[0.65625rem] font-medium text-ink-gray-5"
          >{{ __('Nota') }}
          <span class="text-ink-gray-4">({{ __('opcional') }})</span></span
        >
        <textarea
          v-model="note"
          rows="2"
          class="mt-1 w-full resize-none rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 py-1.5 text-[0.8125rem] text-ink-gray-8 placeholder:text-ink-gray-4 focus:border-outline-gray-3 focus:outline-none"
          :placeholder="__('¿Qué pasó en la llamada?')"
        />
      </label>

      <!-- follow-up task toggle -->
      <button
        type="button"
        class="press mt-2.5 flex w-full items-center justify-between rounded-7 border px-3 py-2.5 text-[0.78125rem] font-medium"
        :class="
          createTask
            ? 'border-outline-blue-4 bg-surface-blue-2 text-ink-blue-9'
            : 'border-outline-gray-2 bg-surface-base text-ink-gray-7 hover:bg-surface-gray-2'
        "
        role="switch"
        :aria-checked="createTask"
        @click="createTask = !createTask"
      >
        <span>📅 {{ __('Crear tarea para mañana 9:00') }}</span>
        <span class="flex size-4 flex-none items-center justify-center">{{
          createTask ? '✓' : ''
        }}</span>
      </button>

      <!-- a refused save comes back as chosen, with why, right over the buttons -->
      <p
        v-if="problem"
        role="alert"
        class="mt-3 text-[0.78125rem] text-ink-red-7"
        data-postcall-problema
      >
        {{ problem }}
      </p>

      <!-- actions -->
      <div class="mt-3.5 flex gap-2">
        <button
          type="button"
          class="press flex-1 rounded-7 border border-outline-gray-2 bg-surface-base py-2 text-[0.8125rem] font-semibold text-ink-gray-6 hover:bg-surface-gray-2"
          @click="skip"
        >
          {{ __('Omitir') }}
        </button>
        <button
          type="button"
          class="press flex-1 rounded-7 bg-surface-gray-10 py-2 text-[0.8125rem] font-semibold text-ink-base disabled:opacity-40"
          :disabled="!outcome"
          @click="save"
        >
          {{ __('Guardar') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, onBeforeUnmount, watch } from 'vue'
import { nextStepDialog, requestNextStep } from '@/composables/useNextStep'
import { useTapWrites } from '@/composables/useTapWrites'
import { errorText, saidNo } from '@/utils/errorText'
import { call, toast } from 'frappe-ui'
import {
  OUTCOMES,
  tomorrow9Epoch,
  formatCallDuration,
} from '@/utils/postcallOutcome'

const outcomes = OUTCOMES

const visible = ref(false)
const payload = ref(null)
const sheetEl = ref(null)
let _restoreFocus = null
const outcome = ref('')
const note = ref('')
const createTask = ref(false)
const problem = ref('')
// the sheet closes at the tap; its outcome saves behind it, one at a time
const writes = useTapWrites()
let alive = true
onBeforeUnmount(() => (alive = false))

const directionLabel = computed(() =>
  payload.value?.direction === 'Incoming' ? __('Entrante') : __('Saliente'),
)
const duration = computed(() => formatCallDuration(payload.value?.duration))
// Show the customer's number: the far end of the call (to on outgoing, from on incoming).
const counterpart = computed(() => {
  const p = payload.value
  if (!p) return ''
  return (p.direction === 'Incoming' ? p.from : p.to) || ''
})

// Called by the inbox page's `doco_marketing:call_ended` socket handler.
function open(callPayload) {
  if (!callPayload?.call_log) return
  show(callPayload, { outcome: '', note: '', createTask: false, problem: '' })
}

function show(callPayload, chosen) {
  payload.value = callPayload
  outcome.value = chosen.outcome
  note.value = chosen.note
  createTask.value = chosen.createTask
  problem.value = chosen.problem
  visible.value = true
  _restoreFocus = document.activeElement
  nextTick(() => sheetEl.value?.focus())
}

function close() {
  visible.value = false
  payload.value = null
  _restoreFocus?.focus?.()
  _restoreFocus = null
}

// Closing a call on a deal asks for the next dated step (unless this sheet
// just created one).
function askNextStep(ended, created) {
  if (!created && ended?.reference_doctype === 'CRM Deal')
    return requestNextStep({ deal: ended.reference_name, reason: 'call' })
}

// Resolves once «Próximo paso» is shut.
function nextStepShut() {
  if (!nextStepDialog.open) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = watch(
      () => nextStepDialog.open,
      (open) => {
        if (open) return
        stop()
        resolve()
      },
    )
  })
}

// A refused outcome comes back as chosen, with why: after «Próximo paso» (asked
// at the tap) is shut, so one sheet shows at a time.
async function comeBack(ended, chosen, reason, asking) {
  await asking
  await nextStepShut()
  if (alive && !visible.value) show(ended, { ...chosen, problem: reason })
  else toast.error(reason)
}

function skip() {
  const ended = payload.value
  close()
  askNextStep(ended, false)
}

// Without an answer, the call log says whether the outcome was kept.
async function keptOn(callLog, chosen) {
  try {
    const row = await call('frappe.client.get_value', {
      doctype: 'CRM Call Log',
      filters: callLog,
      fieldname: 'doco_call_outcome',
    })
    return row?.doco_call_outcome === chosen
  } catch {
    return false
  }
}

// Closes at the tap and asks for the next step; the outcome saves behind them.
// A refusal opens the sheet again as it was chosen, with the server's reason.
function save() {
  if (!outcome.value || !payload.value || !visible.value) return
  const ended = payload.value
  const chosen = {
    outcome: outcome.value,
    note: note.value,
    createTask: createTask.value,
  }
  close()
  const asking = askNextStep(ended, chosen.createTask)
  return writes.run(
    async () => {
      try {
        await call('doco_marketing.api.postcall.log_outcome', {
          call: ended.call_log,
          outcome: chosen.outcome,
          note: chosen.note || undefined,
          create_task: chosen.createTask ? 1 : 0,
          task_due_epoch: chosen.createTask ? tomorrow9Epoch() : undefined,
        })
      } catch (e) {
        if (saidNo(e) || !(await keptOn(ended.call_log, chosen.outcome))) {
          comeBack(
            ended,
            chosen,
            errorText(e, __('No se pudo guardar')),
            asking,
          )
          return
        }
      }
      toast.success(
        chosen.createTask ? __('Guardado — tarea creada') : __('Guardado'),
      )
    },
    { settle: false },
  )
}

defineExpose({ open })
</script>
