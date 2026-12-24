<!--
  A voice note in progress (voiceNote.js), over the bar it was started from:
  the time and the wave while the button is held, slide left to cancel and up to
  keep talking with the hands free; then it is being heard; then it is gone. A
  note Muelle could not hear waits here with «Reintentar».
-->
<template>
  <Transition
    enter-active-class="transition duration-150 ease-out motion-reduce:transition-none"
    enter-from-class="translate-y-2 opacity-0"
    leave-active-class="transition duration-100 motion-reduce:transition-none"
    leave-to-class="opacity-0"
  >
    <div
      v-if="voice.state"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex justify-center px-2 pb-[calc(env(safe-area-inset-bottom)+4px)]"
      data-testid="voice-note"
      :data-state="voice.state"
    >
      <div
        class="ui-inverse pointer-events-auto flex min-h-16 w-full max-w-md items-center gap-3 rounded-full py-1.5 pl-5 pr-2.5 shadow-lg"
        role="status"
        :aria-live="voice.state === 'failed' ? 'assertive' : 'polite'"
      >
        <template v-if="live">
          <span
            class="size-2.5 flex-none animate-pulse rounded-full bg-[var(--surface-red-5)] motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span class="num w-10 flex-none text-base">{{
            clock(voice.ms)
          }}</span>
          <span
            class="flex h-8 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden"
            aria-hidden="true"
            data-testid="voice-wave"
          >
            <span
              v-for="(level, index) in voice.wave"
              :key="index"
              class="w-[3px] flex-none rounded-full bg-current"
              :style="{ height: `${Math.round(4 + level * 26)}px` }"
            />
          </span>
          <template v-if="voice.state === 'locked'">
            <button
              type="button"
              class="press flex size-11 flex-none items-center justify-center rounded-full"
              :aria-label="__('Discard')"
              :title="__('Discard')"
              data-testid="voice-discard"
              @click="discardNote()"
            >
              <span class="lucide-trash-2 size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="press flex size-11 flex-none items-center justify-center rounded-full bg-surface-gray-10 text-ink-base"
              :aria-label="__('Send')"
              :title="__('Send')"
              data-testid="voice-send"
              @click="endNote()"
            >
              <span class="lucide-arrow-up size-5" aria-hidden="true" />
            </button>
          </template>
          <span
            v-else
            class="flex flex-none items-center gap-1 pr-3 text-sm"
            :class="{ 'font-medium': voice.cancelling }"
            data-testid="voice-hint"
          >
            <span
              :class="
                voice.cancelling ? 'lucide-trash-2' : 'lucide-chevron-left'
              "
              class="size-4"
              aria-hidden="true"
            />
            {{ voice.cancelling ? __('Let go to discard') : __('Cancel') }}
          </span>
        </template>
        <template v-else-if="voice.state === 'failed'">
          <span class="min-w-0 flex-1 text-sm" data-testid="voice-error">{{
            voice.error
          }}</span>
          <button
            v-if="voice.retryable"
            type="button"
            class="press min-h-11 flex-none rounded-full px-3 text-sm font-medium"
            data-testid="voice-retry"
            @click="retryNote()"
          >
            {{ __('Retry') }}
          </button>
          <button
            type="button"
            class="press flex size-11 flex-none items-center justify-center rounded-full"
            :aria-label="voice.retryable ? __('Discard') : __('Close')"
            :title="voice.retryable ? __('Discard') : __('Close')"
            data-testid="voice-close"
            @click="discardNote()"
          >
            <span class="lucide-x size-5" aria-hidden="true" />
          </button>
        </template>
        <template v-else>
          <span
            class="lucide-loader-circle size-5 flex-none animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 text-sm">{{
            voice.state === 'asking'
              ? __('Allow the microphone to talk to Muelle.')
              : noSignal
                ? __('No signal. Your note goes out when it returns.')
                : __('Listening to your note…')
          }}</span>
        </template>
      </div>
    </div>
  </Transition>
</template>

<script setup>
import { computed } from 'vue'
import { noSignal } from '@/utils/signal'
import { clock, discardNote, endNote, retryNote, voice } from './voiceNote'

const live = computed(() => ['recording', 'locked'].includes(voice.state))
</script>
