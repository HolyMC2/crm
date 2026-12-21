<template>
  <!-- One refusal for every guard (the shell's blocked module, Not Permitted,
       Mi cuenta): why, then the way on. The server's fix or the worker's own
       landing is the one filled button; asking for access and retrying are
       tonal beside it. Without either, «Reintentar» (else «Pedir acceso»)
       is the one filled. -->
  <EmptyState
    :state="state"
    :title="title"
    :message="reason || (state === 'denied' ? copy.reason : '')"
    data-testid="refusal"
  >
    <Button
      v-if="resolve"
      variant="solid"
      class="min-h-11"
      :label="resolve.label"
      @click="router.push(resolve.route)"
    />
    <Button
      v-if="landing"
      :variant="resolve ? 'subtle' : 'solid'"
      class="min-h-11"
      :label="__('Go to {0}', [landing.label])"
      @click="router.push(landing.to)"
    />
    <Button
      v-if="asksAccess"
      :variant="lit === 'ask' ? 'solid' : 'subtle'"
      class="min-h-11"
      :label="__('Ask for access')"
      @click="copyRequest"
    />
    <Button
      v-if="retry"
      :variant="lit === 'retry' ? 'solid' : 'subtle'"
      class="min-h-11"
      :label="__('Retry')"
      :loading="retrying"
      @click="runRetry"
    />
    <Button
      v-if="state === 'error' && canReport()"
      variant="subtle"
      class="min-h-11"
      :label="__('Report problem')"
      data-testid="refusal-report"
      @click="reportProblem"
    />
    <p v-if="detail" class="w-full text-xs text-ink-gray-6">
      {{ __('Detail') }}: {{ detail }}
    </p>
    <p v-if="note" role="status" class="w-full text-sm text-ink-gray-7">
      {{ note }}
    </p>
  </EmptyState>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import EmptyState from '@/components/ui/EmptyState.vue'
import { hostedModules } from '@/composables/muelleShell'
import { errorText } from '@/utils/errorText'
import { refusalCopy } from '@/utils/refusalCopy'

const props = defineProps({
  /** The refused module's key («gastos», «cuenta»…); its words come from utils/refusalCopy.js. */
  module: { type: String, default: '' },
  /** The module's name, when the rail has none for the key (an account page). */
  label: { type: String, default: '' },
  /** 'denied' (a permission) or 'error' (the module failed on the server). */
  state: { type: String, default: 'denied' },
  /** The server's own reason, before the table's. */
  reason: { type: String, default: '' },
  detail: { type: String, default: '' },
  asksAccess: { type: Boolean, default: true },
  /** async () => true once the access arrived; without it no «Reintentar». */
  retry: { type: Function, default: null },
  /** The server's fix: { label, route }. */
  resolve: { type: Object, default: null },
  /** Where the worker keeps working: { label, to }. */
  landing: { type: Object, default: null },
})

const router = useRouter()
const note = ref('')
const retrying = ref(false)

const name = computed(
  () =>
    props.label ||
    hostedModules.find((meta) => meta.key === props.module)?.label ||
    '',
)
const copy = computed(() => refusalCopy(props.module, name.value))
// The one filled button when there is neither a fix nor a landing.
const lit = computed(() => {
  if (props.resolve || props.landing) return ''
  if (props.retry) return 'retry'
  return props.asksAccess ? 'ask' : ''
})
const title = computed(
  () =>
    (props.state === 'denied' && copy.value.title) ||
    (props.state === 'denied'
      ? __('You do not have access to {0}', [name.value])
      : __('We could not open {0}', [name.value])),
)

const canReport = () =>
  typeof window !== 'undefined' &&
  typeof window.docoSupport?.openReport === 'function'

function reportProblem() {
  const description = [title.value, props.reason, props.detail]
    .filter(Boolean)
    .join(' — ')
  window.docoSupport?.openReport?.({ description })
}

async function copyRequest() {
  const text = copy.value.request
  try {
    await navigator.clipboard.writeText(text)
    note.value = copy.value.copied
  } catch {
    note.value = text
  }
}

// A retry that found nothing new answers for the refusal on screen once the
// fresh boot has re-rendered it: the access still missing, or a module that
// still fails on the server (no request to share there).
async function runRetry() {
  note.value = ''
  retrying.value = true
  try {
    if (await props.retry()) return
    await nextTick()
    note.value = props.asksAccess
      ? copy.value.missing
      : __('{0} still does not open. Retry in a moment.', [name.value])
  } catch (error) {
    note.value = errorText(
      error,
      __(
        'We could not check your permissions. Retry once you are back online.',
      ),
    )
  } finally {
    retrying.value = false
  }
}
</script>
