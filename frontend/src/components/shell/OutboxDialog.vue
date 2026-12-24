<!-- The messages the server has not answered (composables/outbox.js): who each one
     is for, its words or its file, and why it has not gone. Discarding takes the bin and then
     «Discard» where the bin was. Opened from the phone's strip, the desk's top
     bar, and «Sign out» while something still waits. -->
<template>
  <BottomSheet
    v-model:open="outboxSheet.open"
    :title="title"
    :subtitle="
      outboxSheet.leaving
        ? __('Signing out deletes what has not been sent.')
        : ''
    "
    layer="outbox"
  >
    <ul class="divide-y divide-outline-gray-1" data-testid="outbox-queue">
      <li
        v-for="m in listed"
        :key="m._id"
        class="pb-3 pt-0.5"
        data-testid="outbox-message"
      >
        <!-- The bin shares the name's line: turning into «Discard» it moves nothing. -->
        <div class="flex items-center gap-2">
          <component
            :is="m.reference_name ? RouterLink : 'span'"
            v-bind="threadOf(m)"
            class="min-w-0 truncate text-md font-medium text-ink-gray-9"
            >{{ nameOf(m) }}</component
          >
          <span class="num flex-1 whitespace-nowrap text-sm text-ink-gray-6">{{
            formatDateTime(new Date(m._ts))
          }}</span>
          <span
            v-if="outboxSending === m._id || m._tab"
            class="-mr-3 flex size-11 flex-none items-center justify-center text-ink-gray-6"
            role="status"
            :aria-label="__('Sending…')"
            ><span
              class="lucide-loader-circle size-4 animate-spin"
              aria-hidden="true"
          /></span>
          <button
            v-else
            type="button"
            class="press flex h-11 flex-none items-center justify-center rounded-full text-sm font-medium"
            :class="
              armed === m._id
                ? 'bg-surface-red-2 px-3 text-ink-red-7'
                : '-mr-3 w-11 text-ink-gray-7'
            "
            :aria-label="
              armed === m._id
                ? undefined
                : __('Discard the message to {0}', [nameOf(m)])
            "
            :title="armed === m._id ? undefined : __('Discard')"
            data-testid="outbox-discard"
            @click="arm($event, m._id, () => discardOutbox(m._id))"
            @blur="armed = ''"
          >
            <template v-if="armed === m._id">{{ __('Discard') }}</template>
            <span v-else class="lucide-trash-2 size-4" aria-hidden="true" />
          </button>
        </div>
        <img
          v-if="m._file && m.content_type === 'image'"
          :src="m.attach || keptUrl(m._id)"
          :alt="__('Photo')"
          class="mb-1 size-20 rounded-5 object-cover"
        />
        <p
          v-else-if="m._file"
          class="flex min-w-0 items-center gap-2 text-base text-ink-gray-8"
          data-testid="outbox-file"
        >
          <span
            :class="m.content_type === 'audio' ? 'lucide-mic' : 'lucide-file'"
            class="size-4 flex-none"
            aria-hidden="true"
          />
          <span class="min-w-0 truncate">{{
            m.content_type === 'audio' ? __('Voice note') : m._file.name
          }}</span>
        </p>
        <p
          v-if="m.message"
          class="whitespace-pre-wrap break-words text-base text-ink-gray-8"
        >
          {{ m.message }}
        </p>
        <p
          v-if="m._held"
          class="break-words text-sm text-ink-red-7"
          data-testid="outbox-reason"
        >
          {{ m._reason || __('No answer came back.') }}
        </p>
      </li>
    </ul>
    <template #actions>
      <p v-if="noSignal" class="text-sm text-ink-gray-7">
        {{ __('Offline: they go out when the connection returns.') }}
      </p>
      <Button
        v-if="outboxSheet.leaving"
        variant="ghost"
        theme="red"
        class="min-h-11"
        :label="
          armed === 'all'
            ? __('Yes, delete and sign out')
            : __('Delete and sign out')
        "
        :disabled="outboxFlushing"
        data-testid="outbox-leave"
        @click="arm($event, 'all', leave)"
        @blur="armed = ''"
      />
      <Button
        variant="solid"
        class="min-h-11"
        :label="
          outboxFlushing
            ? __('Sending…')
            : outboxSheet.leaving
              ? __('Send and sign out')
              : __('Send now')
        "
        :loading="outboxFlushing"
        :disabled="noSignal"
        data-testid="outbox-send"
        @click="flushOutbox({ asked: true })"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Button } from 'frappe-ui'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import { formatPhone } from '@/composables/crmFormat'
import { sheetClosed } from '@/composables/leavePage'
import {
  discardOutbox,
  flushOutbox,
  outbox,
  outboxFlushing,
  outboxSending,
  outboxSheet,
  outboxWaiting,
} from '@/composables/outbox'
import { sessionStore } from '@/stores/session'
import { formatDateTime } from '@/utils/display'
import { keptUrl } from '@/utils/keptFiles'
import { noSignal } from '@/utils/signal'

const session = sessionStore()

// Signing out also takes the ones on their way right now.
const listed = computed(() =>
  outboxSheet.leaving ? outbox.value : outboxWaiting.value,
)
const title = computed(() =>
  listed.value.length === 1
    ? __('1 message waiting to send')
    : __('{0} messages waiting to send', [listed.value.length]),
)

// The person as the thread named them; one nobody has named reads as a phone number.
function nameOf(m) {
  if (m._for === 'muelle') return __('Muelle')
  if (/\p{L}/u.test(m._name || '')) return m._name
  return m.to ? formatPhone(m.to) : __('Customer')
}

// The conversation the message belongs to; a number with no record has none.
function threadOf(m) {
  if (!m.reference_name) return {}
  const query = { deal: m.reference_name, doctype: m.reference_doctype }
  return { to: { path: '/inbox', query } }
}

// The first tap arms, the second does it. A double tap on the bin is one mistake, not two taps.
const armed = ref('')
function arm(event, key, act) {
  if (armed.value !== key) armed.value = key
  else if (event.detail < 2) {
    armed.value = ''
    act()
  }
}

function leave() {
  outboxSheet.open = false
  sheetClosed().then(() => session.logout.submit())
}

// Nothing waits any more: the sheet has done its work, and a «Sign out» goes on.
watch(
  () => listed.value.length,
  (waiting) => {
    if (waiting || !outboxSheet.open) return
    if (outboxSheet.leaving) leave()
    else outboxSheet.open = false
  },
)
</script>
