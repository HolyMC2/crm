<template>
  <!-- A WhatsApp call, on any page: over everything while it rings, and on a
       phone one line above the bar while they talk, so the worker keeps using
       Muelle with the customer on the line. -->
  <Teleport to="body" :disabled="inline">
    <section
      v-if="live.phase"
      class="pointer-events-auto flex flex-col gap-3 bg-surface-gray-2 text-ink-gray-9"
      :class="
        inline
          ? 'flex-none px-3 py-2'
          : 'fixed bottom-2 z-[60] rounded-8 p-4 shadow-xl max-sm:inset-x-2 sm:bottom-4 sm:right-4 sm:w-80'
      "
      :aria-label="state"
      data-call-card
      :data-phase="live.phase"
    >
      <div class="flex min-w-0 items-center gap-3">
        <span
          class="flex size-11 flex-none items-center justify-center rounded-full bg-surface-gray-4 text-base-medium text-ink-gray-8"
          aria-hidden="true"
        >
          <span v-if="!initials(live.name)" class="lucide-user-round size-5" />
          {{ initials(live.name) }}
        </span>
        <component
          :is="live.to ? 'router-link' : 'div'"
          :to="live.to || undefined"
          class="min-w-0 flex-1"
        >
          <p class="title-face truncate text-lg font-semibold">{{ who }}</p>
          <p
            class="truncate text-p-sm text-[var(--muelle-on-surface-variant)]"
            aria-live="polite"
          >
            <span v-if="live.phase === 'talking'" class="num">{{ clock }}</span>
            <template v-else>{{ state }}</template>
            <template v-if="live.waiting.length">
              · {{ __('{0} waiting', [live.waiting.length], 'Call') }}
            </template>
          </p>
        </component>
        <template v-if="live.phase === 'talking'">
          <button
            type="button"
            class="press flex size-12 flex-none items-center justify-center rounded-full"
            :class="
              live.muted
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'bg-surface-gray-4 text-ink-gray-8'
            "
            :aria-pressed="String(live.muted)"
            :aria-label="__('Mute')"
            :title="__('Mute')"
            data-call-mute
            @click="mute"
          >
            <span
              class="size-5"
              :class="live.muted ? 'lucide-mic-off' : 'lucide-mic'"
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            class="press flex size-12 flex-none items-center justify-center rounded-full bg-surface-red-7 text-ink-base dark:text-ink-red-9"
            :aria-label="__('Hang Up')"
            :title="__('Hang Up')"
            data-call-hang-up
            @click="hangUp"
          >
            <span class="lucide-phone-off size-5" aria-hidden="true" />
          </button>
        </template>
        <button
          v-else-if="live.phase === 'refused' || live.phase === 'ended'"
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Close')"
          :title="__('Close')"
          @click="putAway"
        >
          <span class="lucide-x size-5" aria-hidden="true" />
        </button>
      </div>
      <p
        v-if="live.problem && live.phase !== 'ended'"
        role="alert"
        class="text-p-sm text-ink-red-7"
      >
        {{ live.problem }}
      </p>
      <div v-if="live.phase === 'ringing'" class="grid grid-cols-2 gap-2">
        <Button
          size="lg"
          theme="red"
          :label="__('Decline')"
          data-call-decline
          @click="decline"
        />
        <Button
          size="lg"
          variant="solid"
          theme="green"
          :label="__('Answer', null, 'Call')"
          :loading="live.busy"
          data-call-answer
          @click="answer"
        />
      </div>
      <Button
        v-else-if="live.phase === 'calling'"
        size="lg"
        variant="solid"
        theme="red"
        :label="__('Hang Up')"
        data-call-hang-up
        @click="hangUp"
      />
      <div v-else-if="live.phase === 'refused'" class="flex flex-col gap-2">
        <Button
          v-if="live.canAsk"
          size="lg"
          variant="solid"
          :label="__('Ask for permission in the chat')"
          :loading="live.busy"
          data-call-ask
          @click="ask"
        />
        <Button
          size="lg"
          :href="`tel:${live.number}`"
          :label="__('Call by phone')"
          data-call-phone
        />
      </div>
    </section>
  </Teleport>
</template>
<script setup>
import {
  computed,
  getCurrentInstance,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { Button } from 'frappe-ui'
import { initials } from '@/utils/display'
import { formatPhone } from '@/composables/crmFormat'
import {
  EVENT,
  answer,
  ask,
  catchUp,
  decline,
  hangUp,
  live,
  mute,
  onEvent,
  putAway,
} from '@/telephony/whatsappCall'

const props = defineProps({ phone: Boolean })

const { $socket } = getCurrentInstance().appContext.config.globalProperties
const inline = computed(() => props.phone && live.phase === 'talking')
const who = computed(
  () => live.name || formatPhone(live.number) || __('Customer'),
)

const now = ref(Date.now())
let ticking = 0
watch(
  () => live.phase === 'talking',
  (talking) => {
    clearInterval(ticking)
    now.value = Date.now()
    if (talking) ticking = setInterval(() => (now.value = Date.now()), 1000)
  },
  { immediate: true },
)
const minutes = (seconds) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
const clock = computed(() =>
  minutes(Math.max(0, Math.round((now.value - live.since) / 1000))),
)
const state = computed(
  () =>
    ({
      ringing: __('WhatsApp call'),
      calling: __('Calling on WhatsApp…'),
      talking: __('On a WhatsApp call'),
      refused: __('The call did not go out'),
      ended:
        live.problem ||
        (live.seconds
          ? __('Call ended · {0}', [minutes(live.seconds)])
          : __('Call ended')),
    })[live.phase] || '',
)

function backInSight() {
  if (document.visibilityState === 'visible') catchUp({ soon: true })
}
const reconnected = () => catchUp()
onMounted(() => {
  $socket.on(EVENT, onEvent)
  window.addEventListener('socket:reconnected', reconnected)
  document.addEventListener('visibilitychange', backInSight)
  catchUp()
})
onBeforeUnmount(() => {
  clearInterval(ticking)
  $socket.off(EVENT, onEvent)
  window.removeEventListener('socket:reconnected', reconnected)
  document.removeEventListener('visibilitychange', backInSight)
})
</script>
