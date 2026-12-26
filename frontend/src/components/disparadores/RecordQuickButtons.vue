<template>
  <section
    v-if="visibleButtons.length || lastReceipt || error"
    class="min-w-0 max-w-full space-y-2"
    :aria-label="__('Custom buttons', null, CTX)"
    data-testid="record-quick-buttons"
  >
    <!-- Tonal pills only (max 3): never filled primary so the screen's single primary action stays clear. -->
    <div
      v-if="visibleButtons.length"
      class="flex max-w-full flex-wrap items-center gap-2"
      data-testid="record-quick-buttons-row"
    >
      <button
        v-for="btn in visibleButtons"
        :key="btn.name"
        type="button"
        class="press inline-flex min-h-11 min-w-11 max-w-full items-center gap-2 rounded-full border px-3.5 py-2 text-left text-sm font-medium transition-colors large-text:whitespace-normal disabled:opacity-60"
        :class="
          busyId === btn.name
            ? 'border-[var(--muelle-on-secondary-container)]/30 bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
            : 'border-outline-gray-1 bg-[var(--muelle-surface-container)] text-ink-gray-9 hover:bg-[var(--muelle-surface-container-high)]'
        "
        :disabled="Boolean(busyId)"
        :aria-busy="busyId === btn.name ? 'true' : 'false'"
        :title="btn.summary || btn.label"
        :data-testid="`quick-btn-${btn.name}`"
        data-quick-button-pill="tonal"
        @click="onTap(btn)"
      >
        <span
          :class="[iconClass(btn.icono), 'size-4 flex-none']"
          aria-hidden="true"
        />
        <span class="min-w-0 break-words leading-tight">
          {{
            busyId === btn.name
              ? __('Running…', null, CTX)
              : pendingConfirm?.name === btn.name
                ? __('Confirm: {0}', [btn.label], CTX)
                : btn.label
          }}
        </span>
        <span
          v-if="btn.has_money_or_outbound && busyId !== btn.name"
          class="lucide-shield-check size-3.5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
      </button>
      <button
        v-if="pendingConfirm"
        type="button"
        class="press inline-flex min-h-11 min-w-11 items-center rounded-full px-3 text-sm font-medium text-ink-gray-6 hover:bg-surface-gray-2"
        data-testid="quick-btn-cancel-confirm"
        @click="pendingConfirm = null"
      >
        {{ __('Cancel', null, CTX) }}
      </button>
    </div>

    <!-- Optimistic / live receipt with 1-tap Undo when reversible. -->
    <div
      v-if="lastReceipt"
      role="status"
      aria-live="polite"
      class="flex flex-wrap items-center justify-between gap-2 rounded-6 border border-outline-gray-1 bg-[var(--muelle-surface-container)] px-3 py-2 text-sm text-ink-gray-9"
      data-testid="quick-btn-receipt"
    >
      <span class="flex min-w-0 flex-1 items-center gap-2">
        <span
          class="lucide-check-circle-2 size-4 flex-none text-ink-gray-7"
          aria-hidden="true"
        />
        <span class="min-w-0 break-words">
          {{ lastReceipt.receipt || __('Done.', null, CTX) }}
        </span>
      </span>
      <div class="flex flex-none items-center gap-1.5">
        <button
          v-if="lastReceipt.undo_token"
          type="button"
          class="press inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-[var(--muelle-secondary-container)] px-3.5 text-sm font-semibold text-[var(--muelle-on-secondary-container)] disabled:opacity-60"
          :disabled="undoing"
          data-testid="quick-btn-undo"
          @click="onUndo"
        >
          {{ undoing ? __('Undoing…', null, CTX) : __('Undo', null, CTX) }}
        </button>
        <button
          type="button"
          class="press inline-flex size-11 items-center justify-center rounded-full text-ink-gray-6 hover:bg-surface-gray-2"
          :aria-label="__('Dismiss notice', null, CTX)"
          data-testid="quick-btn-dismiss"
          @click="dismissReceipt"
        >
          <span class="lucide-x size-4" aria-hidden="true" />
        </button>
      </div>
    </div>

    <p
      v-if="error"
      role="alert"
      class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
      data-testid="quick-btn-error"
    >
      {{ error }}
    </p>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { toast } from 'frappe-ui'
import {
  MAX_RECORD_BUTTONS,
  useRecordButtons,
} from '@/composables/useRecordButtons'

const CTX = 'Botones'

const ICON_CLASSES = Object.freeze({
  zap: 'lucide-zap',
  'check-circle-2': 'lucide-check-circle-2',
  bell: 'lucide-bell',
  'clipboard-check': 'lucide-clipboard-check',
  'message-circle': 'lucide-message-circle',
  send: 'lucide-send',
  receipt: 'lucide-receipt',
  'sticky-note': 'lucide-sticky-note',
  'user-check': 'lucide-user-check',
  'shopping-bag': 'lucide-shopping-bag',
})

const props = defineProps({
  doctype: { type: String, required: true },
  name: { type: String, required: true },
  /** Optional custom callbacks for unit tests. */
  fetcher: { type: Function, default: undefined },
  executor: { type: Function, default: undefined },
  undoer: { type: Function, default: undefined },
})

const emit = defineEmits(['executed', 'undone'])
const pendingConfirm = ref(null)

const {
  buttons,
  error,
  busyId,
  lastReceipt,
  undoing,
  execute,
  undo,
  dismissReceipt,
} = useRecordButtons(
  () => props.doctype,
  () => props.name,
  {
    ...(props.fetcher ? { fetcher: props.fetcher } : {}),
    ...(props.executor ? { executor: props.executor } : {}),
    ...(props.undoer ? { undoer: props.undoer } : {}),
  },
)

const visibleButtons = computed(() =>
  buttons.value.slice(0, MAX_RECORD_BUTTONS),
)

function iconClass(key) {
  return ICON_CLASSES[String(key || '').toLowerCase()] || 'lucide-zap'
}

async function onTap(btn) {
  if (!btn || busyId.value) return
  if (btn.requires_confirmation && pendingConfirm.value?.name !== btn.name) {
    pendingConfirm.value = btn
    return
  }
  const confirmed = pendingConfirm.value?.name === btn.name
  pendingConfirm.value = null
  const receipt = await execute(btn, { confirmMoney: confirmed })
  if (receipt) {
    emit('executed', receipt)
    if (toast?.success && receipt.receipt) {
      toast.success(receipt.receipt)
    }
  }
}

async function onUndo() {
  const result = await undo()
  if (result) {
    emit('undone', result)
    if (toast?.success && result.receipt) {
      toast.success(result.receipt)
    }
  }
}
</script>
