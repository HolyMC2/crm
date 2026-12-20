<template>
  <!-- «Entregar turno» (crm.handover): what is still open, built by Hoy,
       a note for the next person, and one tap to hand it over, pinned at
       the thumb (the sheet's #actions, Ctrl+↵). -->
  <BottomSheet
    :open="open"
    :title="__('Hand over the shift')"
    layer="entrega-turno"
    @update:open="(value) => !value && emit('close')"
  >
    <div ref="body" class="space-y-5 pb-2" data-handover-sheet>
      <!-- With the button pinned, a refusal shows beside it instead. -->
      <p
        v-if="problem && !state?.enabled"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-handover-problem
      >
        {{ problem }}
      </p>
      <div
        v-if="!state && !problem"
        role="status"
        :aria-label="__('Loading…')"
        class="space-y-3"
      >
        <div class="h-12 animate-pulse rounded-7 bg-surface-gray-2" />
        <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
      </div>
      <template v-else-if="state">
        <template v-if="state.enabled">
          <p
            v-if="!state.sections.length"
            class="rounded-7 bg-surface-gray-1 px-3 py-2 text-base text-ink-gray-8"
            data-handover-clear
          >
            {{ __('Nothing open to hand over. You can still leave a note.') }}
          </p>
          <section
            v-for="section in state.sections"
            :key="section.key"
            :aria-labelledby="`entrega-${section.key}`"
            :data-handover-section="section.key"
          >
            <h3
              :id="`entrega-${section.key}`"
              class="flex items-baseline gap-2 text-sm font-semibold text-ink-gray-7"
            >
              {{ section.title }}
              <span class="font-normal text-ink-gray-6">{{
                section.count
              }}</span>
            </h3>
            <ul class="mt-1 divide-y divide-outline-gray-1">
              <li v-for="(row, index) in section.rows" :key="index">
                <component
                  :is="row.to ? 'RouterLink' : row.href ? 'a' : 'div'"
                  v-bind="linkOf(row)"
                  class="flex min-h-12 flex-col justify-center py-1.5"
                >
                  <span class="text-base text-ink-gray-9 [text-wrap:balance]">{{
                    row.title
                  }}</span>
                  <span v-if="row.detail" class="text-sm text-ink-gray-6">{{
                    row.detail
                  }}</span>
                </component>
              </li>
            </ul>
            <p
              v-if="section.count > section.rows.length"
              class="mt-1 text-sm text-ink-gray-6"
            >
              {{ __('And {0} more', [section.count - section.rows.length]) }}
            </p>
          </section>
          <Field
            v-model="note"
            type="textarea"
            :label="__('Note for the next shift')"
            maxlength="1000"
            data-handover-note
          />
          <p v-if="lastText" class="text-sm text-ink-gray-6" data-handover-last>
            {{ lastText }}
          </p>
        </template>
        <p v-else class="text-base text-ink-gray-7" data-handover-off>
          {{ __('The shift handover is off in this shop.') }}
        </p>
        <div
          v-if="state.can_change"
          class="flex min-h-14 items-center gap-3 border-t border-outline-gray-1 pt-3"
        >
          <label
            for="entrega-switch"
            class="min-w-0 flex-1 text-base text-ink-gray-9"
            >{{ __('Ask for the shift handover') }}</label
          >
          <AjustesSwitch
            id="entrega-switch"
            :model-value="state.enabled"
            :label="__('Ask for the shift handover')"
            :disabled="busy"
            data-handover-switch
            @update:model-value="setEnabled"
          />
        </div>
      </template>
    </div>
    <template v-if="state?.enabled" #actions>
      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-handover-problem
      >
        {{ problem }}
      </p>
      <Button
        variant="solid"
        class="min-h-11 w-full"
        :loading="giving"
        :label="__('Hand over the shift')"
        data-handover-give
        @click="give"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { Button, call } from 'frappe-ui'
import { BottomSheet, Field } from '@/components/ui'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import { errorText } from '@/utils/errorText'
import { scrollWithin } from '@/utils/scrollWithin'
import { currentScope } from '@/composables/muelleShell'
import {
  HANDOVER_FRESH_MS,
  HOY_HOME,
  keptHandover,
  loadHoyHandover,
} from '@/composables/useHoy'

const props = defineProps({
  open: { type: Boolean, default: false },
  // A handover still on its way: the button waits for it.
  giving: { type: Boolean, default: false },
  // A refused handover opens the sheet again as typed ({ note, problem }).
  refused: { type: Object, default: null },
  // The last handover as Hoy knows it, the one just given included.
  last: { type: Object, default: undefined },
})
const emit = defineEmits(['close', 'give', 'changed'])

const API = 'crm.api.handover.'
const state = ref(null)
const problem = ref('')
const busy = ref(false)
const note = ref('')
const body = ref(null)

const lastText = computed(() => {
  const last = props.last === undefined ? state.value?.last : props.last
  if (!last) return ''
  return __('Last handover: {0}, {1}', [last.by_name, last.when])
})

function linkOf(row) {
  if (row.to)
    return {
      to: { path: row.to, query: { return_to: HOY_HOME, return_label: 'Hoy' } },
    }
  if (row.href) return { href: row.href }
  return {}
}

// What Hoy read at idle paints at once; an older copy is read again behind it.
async function read({ again = false } = {}) {
  const scope = currentScope()
  const kept = again ? null : keptHandover(scope)
  if (kept) state.value = kept.answer
  if (kept && Date.now() - kept.at < HANDOVER_FRESH_MS) return
  try {
    state.value = await loadHoyHandover(scope)
  } catch (error) {
    // The list on screen stays: the handover itself takes what is open when it is given.
    if (!state.value)
      problem.value = errorText(
        error,
        __('The handover could not open. Try again.'),
      )
  }
}
watch(
  () => props.open,
  (open) => {
    if (!open) return
    problem.value = props.refused?.problem || ''
    if (!props.refused) return read()
    note.value = props.refused.note
    showRefusal()
  },
  { immediate: true },
)
// Opened again while the handover was on its way: its refusal lands here.
watch(
  () => props.refused,
  (refused) => {
    if (!refused || !props.open) return
    problem.value = refused.problem
    if (!note.value) note.value = refused.note
    showRefusal()
  },
)

// A refusal keeps the note a second tap sends in view, unfocused so the
// keyboard stays down, and reads what is open again: a handover switched off
// since shows its off line instead of refusing every tap the same way.
async function showRefusal() {
  const reading = read({ again: true })
  await noteIntoView('auto')
  await reading
  if (state.value?.enabled === false) problem.value = ''
  else await noteIntoView('smooth')
}
async function noteIntoView(behavior) {
  await nextTick()
  const field = body.value
    ?.querySelector('[data-handover-note]')
    ?.closest('[data-kit-field]')
  if (field) scrollWithin(field, { block: 'nearest', behavior })
}

// The sheet closes at the tap: Hoy saves the handover, and a refusal opens it
// again as typed, with the reason beside the button.
function give() {
  if (props.giving) return
  problem.value = ''
  emit('give', note.value.trim())
  note.value = ''
}

async function setEnabled(value) {
  const before = state.value.enabled
  state.value = { ...state.value, enabled: value }
  busy.value = true
  problem.value = ''
  try {
    await call(API + 'save_settings', { changes: { handover: value } })
    emit('changed')
    await read({ again: true })
  } catch (error) {
    state.value = { ...state.value, enabled: before }
    problem.value = errorText(
      error,
      __('The handover was not saved. Try again.'),
    )
  } finally {
    busy.value = false
  }
}
</script>
